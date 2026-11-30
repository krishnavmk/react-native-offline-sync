import { ConflictResolver, ConflictStrategy } from './ConflictResolver';
import { EntitySyncConfig, SyncableRecord, RetryConfig, PushResult } from './types';
import { getLogger } from './Logger';
import { syncObservability } from './SyncObservability';
import { syncRegistry } from './SyncInvalidationRegistry';

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** Generate a UUID v4 using CSPRNG when available, with a salted fallback. */
function generateIdempotencyKey(): string {
  const cryptoObj: any = typeof globalThis !== 'undefined' ? (globalThis as any).crypto : undefined;
  if (cryptoObj?.randomUUID) {
    return cryptoObj.randomUUID();
  }
  if (cryptoObj?.getRandomValues) {
    const bytes = new Uint8Array(16);
    cryptoObj.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = ((Math.random() * 16) ^ (Date.now() & 0xf)) & 0xf;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function sanitizeRemoteRecord<T extends SyncableRecord>(raw: unknown): T | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return null;
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.id !== 'string' || obj.id.length === 0) {
    return null;
  }
  const clean: Record<string, unknown> = {};
  for (const key of Object.keys(obj)) {
    if (!DANGEROUS_KEYS.has(key)) {
      clean[key] = obj[key];
    }
  }
  return clean as T;
}

const DEFAULT_RETRY_CONFIG: Required<RetryConfig> = {
  maxRetries: 5,
  baseDelayMs: 1000,
  maxDelayMs: 300_000, // 5 minutes
};

export class EntitySyncService<T extends SyncableRecord> {
  private config: EntitySyncConfig<T>;
  private conflictStrategy: ConflictStrategy;
  private retryConfig: Required<RetryConfig>;

  constructor(config: EntitySyncConfig<T>, conflictStrategy: ConflictStrategy = 'last-write-wins') {
    this.config = config;
    this.conflictStrategy = conflictStrategy;
    this.retryConfig = {
      ...DEFAULT_RETRY_CONFIG,
      ...config.retryConfig,
    };
  }

  get entityName() {
    return this.config.entityName;
  }

  private callGetLocalRecord(id: string, userId?: string): Promise<T | null> {
    return userId !== undefined ? this.config.getLocalRecord(id, userId) : this.config.getLocalRecord(id);
  }

  private callInsertLocalRecord(data: T, userId?: string): Promise<any> {
    return userId !== undefined ? this.config.insertLocalRecord(data, userId) : this.config.insertLocalRecord(data);
  }

  private callUpdateLocalRecord(id: string, data: Partial<T>, userId?: string): Promise<any> {
    return userId !== undefined ? this.config.updateLocalRecord(id, data, userId) : this.config.updateLocalRecord(id, data);
  }

  private callPushToRemote(records: T[], userId?: string): Promise<PushResult> {
    return userId !== undefined ? this.config.pushToRemote(records, userId) : this.config.pushToRemote(records);
  }

  /**
   * Reset all 'failed' records back to 'pending' so they can be retried.
   * Requires `getFailedRecords` (or `getPendingRecords` returning failed records).
   */
  async retryFailed(userId?: string): Promise<number> {
    const failed = this.config.getFailedRecords
      ? await this.config.getFailedRecords(userId)
      : (await this.config.getPendingRecords(userId)).filter(r => r.sync_status === 'failed');

    for (const record of failed) {
      await this.callUpdateLocalRecord(record.id, {
        sync_status: 'pending',
        retry_count: 0,
        last_error: null,
        next_retry_at: null,
      } as any, userId);
    }
    return failed.length;
  }

  /**
   * Compute the next retry timestamp using exponential backoff with jitter.
   */
  private computeNextRetryAt(retryCount: number): string {
    const delay = Math.min(
      this.retryConfig.baseDelayMs * Math.pow(2, retryCount),
      this.retryConfig.maxDelayMs
    );
    // Add ±25% jitter to prevent thundering herd
    const jitter = delay * (0.75 + Math.random() * 0.5);
    return new Date(Date.now() + jitter).toISOString();
  }

  /**
   * Pushes pending local changes to the remote backend.
   * - Skips records that are still in their backoff window (next_retry_at > now).
   * - Auto-generates idempotency keys for records missing one.
   */
  async pushPending(userId?: string): Promise<void> {
    const logger = getLogger();
    const allPending = await this.config.getPendingRecords(userId);
    if (!allPending || allPending.length === 0) {
      return;
    }

    // Filter out records still in their backoff window
    const now = Date.now();
    const eligibleRecords = allPending.filter((record) => {
      if (record.next_retry_at) {
        const retryAt = new Date(record.next_retry_at).getTime();
        if (retryAt > now) {
          logger.debug(
            `[EntitySyncService] Skipping "${record.id}" — in backoff until ${record.next_retry_at}`
          );
          return false;
        }
      }
      return true;
    });

    if (eligibleRecords.length === 0) {
      logger.debug(`[EntitySyncService] All pending records for "${this.entityName}" are in backoff`);
      return;
    }

    // Ensure every record has an idempotency key before pushing
    for (const record of eligibleRecords) {
      if (!record.idempotency_key) {
        const key = generateIdempotencyKey();
        await this.callUpdateLocalRecord(record.id, {
          idempotency_key: key,
        } as any, userId);
        (record as any).idempotency_key = key;
      }
    }

    const batchSize = this.config.batchSize && this.config.batchSize > 0
      ? this.config.batchSize
      : eligibleRecords.length;

    let anyUpdated = false;

    for (let i = 0; i < eligibleRecords.length; i += batchSize) {
      const batch = eligibleRecords.slice(i, i + batchSize);
      const snapshots = new Map<string, { updatedAt?: string; idempotency_key?: string | null; local_version?: number }>();
      for (const r of batch) {
        snapshots.set(r.id, {
          updatedAt: r.updatedAt,
          idempotency_key: r.idempotency_key,
          local_version: r.local_version,
        });
      }

      try {
        const result = await this.callPushToRemote(batch, userId);

        // Mark successful records as synced unless modified locally while push was in flight
        for (const id of result.success) {
          const snap = snapshots.get(id);
          const currentLocal = await this.callGetLocalRecord(id, userId);
          if (
            currentLocal &&
            snap &&
            (currentLocal.updatedAt !== snap.updatedAt ||
              currentLocal.local_version !== snap.local_version)
          ) {
            logger.debug(
              `[EntitySyncService] Record "${id}" was modified locally during push; keeping 'pending'.`
            );
            continue;
          }

          await this.callUpdateLocalRecord(id, {
            sync_status: 'synced',
            retry_count: 0,
            last_error: null,
            next_retry_at: null,
          } as any, userId);
          anyUpdated = true;
        }

        // Handle failed records with HTTP status / Retry-After / permanent error awareness
        for (const id of result.failed) {
          const errDetail = result.errors?.[id];
          if (errDetail?.status === 401 || errDetail?.status === 403) {
            const authErr: any = new Error(errDetail.message || `Authentication error (${errDetail.status})`);
            authErr.isAuthError = true;
            syncObservability.reportError('auth', authErr, {
              entityName: this.entityName,
              recordId: id,
              status: errDetail.status,
              userId,
            });
            throw authErr;
          }

          const local = await this.callGetLocalRecord(id, userId);
          if (local) {
            const isPermanent = Boolean(
              errDetail?.permanent ||
              (errDetail?.status !== undefined &&
                errDetail.status >= 400 &&
                errDetail.status < 500 &&
                errDetail.status !== 408 &&
                errDetail.status !== 429)
            );
            const retries = (local.retry_count || 0) + 1;
            const isFinalFailure = isPermanent || retries >= this.retryConfig.maxRetries;
            const nextRetryAt = isFinalFailure
              ? null
              : errDetail?.retryAfterMs !== undefined
                ? new Date(Date.now() + errDetail.retryAfterMs).toISOString()
                : this.computeNextRetryAt(retries);

            await this.callUpdateLocalRecord(id, {
              sync_status: isFinalFailure ? 'failed' : 'pending',
              retry_count: retries,
              last_error: errDetail?.message || 'Sync failed',
              next_retry_at: nextRetryAt,
            } as any, userId);
            anyUpdated = true;
          }
        }
      } catch (e: any) {
        if (e?.isAuthError) {
          throw e;
        }
        // pushToRemote threw instead of returning { success, failed }.
        logger.error(
          `[EntitySyncService] pushToRemote threw for "${this.entityName}". ` +
          `All ${batch.length} eligible records in batch will have retries bumped. ` +
          `If your backend is not idempotent, some records may be duplicated on retry. ` +
          `Consider returning { success, failed } instead of throwing.`,
          e.message
        );

        for (const record of batch) {
          const retries = (record.retry_count || 0) + 1;
          const isFinalFailure = retries >= this.retryConfig.maxRetries;
          await this.callUpdateLocalRecord(record.id, {
            sync_status: isFinalFailure ? 'failed' : 'pending',
            retry_count: retries,
            last_error: e.message || 'Sync failed',
            next_retry_at: isFinalFailure ? null : this.computeNextRetryAt(retries),
          } as any, userId);
        }
        throw e;
      }
    }

    if (anyUpdated) {
      syncRegistry.invalidateEntity(this.entityName);
    }
  }

  private parseTimestampMs(value?: string | number): number | undefined {
    if (value === undefined || value === null) return undefined;
    const ms = typeof value === 'number' ? value : new Date(value).getTime();
    return Number.isFinite(ms) ? ms : undefined;
  }

  private getMaxRecordTimestamp(records: T[], currentMax?: number): number | undefined {
    let max = currentMax;
    for (const r of records) {
      if (!r || typeof r !== 'object') continue;
      const ts = this.parseTimestampMs(r.updatedAt);
      if (ts !== undefined && (max === undefined || ts > max)) {
        max = ts;
      }
    }
    return max;
  }

  /**
   * Pulls latest changes from remote backend and updates local DB.
   * Uses paginated pull if `pullFromRemotePaginated` is provided.
   * Returns an authoritative server checkpoint timestamp (in ms) when available.
   */
  async pullLatest(since: Date, userId?: string): Promise<number | undefined> {
    const logger = getLogger();
    let serverTimestampMs: number | undefined;
    let maxRecordMs: number | undefined;

    try {
      if (this.config.pullFromRemotePaginated) {
        // Paginated pull — loop through pages with cycle & max-page protection
        let cursor: string | undefined;
        const seenCursors = new Set<string>();
        const maxPages = 1000;
        let pageCount = 0;
        do {
          if (pageCount >= maxPages) {
            throw new Error(`[EntitySyncService] Paginated pull exceeded maxPages (${maxPages}) for "${this.entityName}"`);
          }
          pageCount += 1;
          const page = await this.config.pullFromRemotePaginated(since, cursor, userId);
          await this.processRemoteRecords(page.records, userId);
          maxRecordMs = this.getMaxRecordTimestamp(page.records, maxRecordMs);
          const pageServerTs = this.parseTimestampMs(page.serverTimestamp);
          if (pageServerTs !== undefined) {
            serverTimestampMs = pageServerTs;
          }
          if (page.nextCursor !== undefined) {
            if (seenCursors.has(page.nextCursor)) {
              throw new Error(`[EntitySyncService] Duplicate pagination cursor "${page.nextCursor}" for "${this.entityName}"`);
            }
            seenCursors.add(page.nextCursor);
          }
          cursor = page.nextCursor;
        } while (cursor);
      } else {
        // Non-paginated pull (original behavior, plus optional PullResult wrapper)
        const response = await this.config.pullFromRemote(since, userId);
        const remoteRecords = Array.isArray(response) ? response : response.records;
        if (!Array.isArray(response)) {
          serverTimestampMs = this.parseTimestampMs(response.serverTimestamp);
        }
        await this.processRemoteRecords(remoteRecords, userId);
        maxRecordMs = this.getMaxRecordTimestamp(remoteRecords, maxRecordMs);
      }

      return serverTimestampMs ?? maxRecordMs;
    } catch (e: any) {
      logger.error(`[EntitySyncService] Pull failed for "${this.entityName}":`, e.message);
      throw e;
    }
  }

  /**
   * Process a batch of remote records — validate, sanitize, insert new ones, detect conflicts, merge.
   */
  private async processRemoteRecords(remoteRecords: T[], userId?: string): Promise<void> {
    const logger = getLogger();
    let processedCount = 0;

    for (const rawRemote of remoteRecords) {
      const remote = sanitizeRemoteRecord<T>(rawRemote);
      if (!remote) {
        logger.warn(`[EntitySyncService] Skipping malformed remote record in "${this.entityName}"`);
        continue;
      }

      processedCount += 1;
      const local = await this.callGetLocalRecord(remote.id, userId);

      if (!local) {
        // It's a new record from remote, insert it
        await this.callInsertLocalRecord({
          ...remote,
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
          conflict_data: null,
        }, userId);
        continue;
      }

      // If local is pending, we have a conflict
      if (local.sync_status === 'pending') {
        const { merged, unresolved } = ConflictResolver.resolve(local, remote, this.conflictStrategy);
        
        if (unresolved.length > 0) {
          syncObservability.reportConflict(this.entityName, unresolved);
          await this.callUpdateLocalRecord(local.id, {
            sync_status: 'conflict',
            conflict_data: remote,
          } as any, userId);
        } else {
          // Apply merged result and keep it pending to push back the resolution
          await this.callUpdateLocalRecord(local.id, {
            ...merged,
            sync_status: 'pending',
            conflict_data: null,
          } as any, userId);
        }
      } else {
        // Local is synced or failed, remote wins
        await this.callUpdateLocalRecord(local.id, {
          ...remote,
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
          conflict_data: null,
        } as any, userId);
      }
    }

    if (processedCount > 0) {
      syncRegistry.invalidateEntity(this.entityName);
    }
  }
}

