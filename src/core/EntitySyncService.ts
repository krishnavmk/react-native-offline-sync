import { ConflictResolver, ConflictStrategy } from './ConflictResolver';
import { EntitySyncConfig, SyncableRecord, RetryConfig } from './types';
import { getLogger } from './Logger';

/** Generate a simple UUID v4 (crypto not available in all RN environments). */
function generateIdempotencyKey(): string {
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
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
        await this.config.updateLocalRecord(record.id, {
          idempotency_key: key,
        } as any);
        (record as any).idempotency_key = key;
      }
    }

    try {
      const result = await this.config.pushToRemote(eligibleRecords);
      
      // Mark successful records as synced
      for (const id of result.success) {
        await this.config.updateLocalRecord(id, { 
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
          next_retry_at: null,
        } as any);
      }

      // Increment retry counts for failed records with backoff
      for (const id of result.failed) {
        const local = await this.config.getLocalRecord(id);
        if (local) {
          const retries = (local.retry_count || 0) + 1;
          const isFinalFailure = retries >= this.retryConfig.maxRetries;
          await this.config.updateLocalRecord(id, {
            sync_status: isFinalFailure ? 'failed' : 'pending',
            retry_count: retries,
            last_error: 'Sync failed',
            next_retry_at: isFinalFailure ? null : this.computeNextRetryAt(retries),
          } as any);
        }
      }
    } catch (e: any) {
      // pushToRemote threw instead of returning { success, failed }.
      // We cannot know which records landed server-side. Bump retries on all
      // eligible records — the idempotency_key on each record protects against
      // duplicate writes on retry (assuming backend honors it).
      logger.error(
        `[EntitySyncService] pushToRemote threw for "${this.entityName}". ` +
        `All ${eligibleRecords.length} eligible records will have retries bumped. ` +
        `If your backend is not idempotent, some records may be duplicated on retry. ` +
        `Consider returning { success, failed } instead of throwing.`,
        e.message
      );

      for (const record of eligibleRecords) {
        const retries = (record.retry_count || 0) + 1;
        const isFinalFailure = retries >= this.retryConfig.maxRetries;
        await this.config.updateLocalRecord(record.id, {
          sync_status: isFinalFailure ? 'failed' : 'pending',
          retry_count: retries,
          last_error: e.message || 'Sync failed',
          next_retry_at: isFinalFailure ? null : this.computeNextRetryAt(retries),
        } as any);
      }
      throw e;
    }
  }

  /**
   * Pulls latest changes from remote backend and updates local DB.
   * Uses paginated pull if `pullFromRemotePaginated` is provided.
   */
  async pullLatest(since: Date, userId?: string): Promise<void> {
    const logger = getLogger();

    try {
      if (this.config.pullFromRemotePaginated) {
        // Paginated pull — loop through pages to avoid OOM on large result sets
        let cursor: string | undefined;
        do {
          const page = await this.config.pullFromRemotePaginated(since, cursor, userId);
          await this.processRemoteRecords(page.records);
          cursor = page.nextCursor;
        } while (cursor);
      } else {
        // Non-paginated pull (original behavior)
        const remoteRecords = await this.config.pullFromRemote(since, userId);
        await this.processRemoteRecords(remoteRecords);
      }
    } catch (e: any) {
      logger.error(`[EntitySyncService] Pull failed for "${this.entityName}":`, e.message);
      throw e;
    }
  }

  /**
   * Process a batch of remote records — insert new ones, detect conflicts, merge.
   */
  private async processRemoteRecords(remoteRecords: T[]): Promise<void> {
    for (const remote of remoteRecords) {
      const local = await this.config.getLocalRecord(remote.id);

      if (!local) {
        // It's a new record from remote, insert it
        await this.config.insertLocalRecord({
          ...remote,
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
        });
        continue;
      }

      // If local is pending, we have a conflict
      if (local.sync_status === 'pending') {
        const { merged, unresolved } = ConflictResolver.resolve(local, remote, this.conflictStrategy);
        
        if (unresolved.length > 0) {
          await this.config.updateLocalRecord(local.id, { sync_status: 'conflict' } as any);
        } else {
          // Apply merged result and keep it pending to push back the resolution
          await this.config.updateLocalRecord(local.id, { ...merged, sync_status: 'pending' } as any);
        }
      } else {
        // Local is synced or failed, remote wins
        await this.config.updateLocalRecord(local.id, {
          ...remote,
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
        } as any);
      }
    }
  }
}

