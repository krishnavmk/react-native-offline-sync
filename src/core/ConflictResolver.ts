import { SyncableRecord } from './types';
import { getLogger } from './Logger';

export type ConflictStrategy = 'last-write-wins' | 'field-level' | 'manual';

export interface ConflictResult<T> {
  merged: T;
  localWins: string[];
  remoteWins: string[];
  unresolved: string[];
}

export class ConflictResolver {
  private static parseTimestamp(ts?: string): number {
    if (!ts) return 0;
    const ms = new Date(ts).getTime();
    return Number.isFinite(ms) ? ms : 0;
  }

  /**
   * Resolves a conflict between a local record and a remote record.
   *
   * - `'last-write-wins'`: Compares `updatedAt` timestamps; the newer record wins entirely.
   * - `'field-level'`: If both records carry `fieldTimestamps`, each field is resolved
   *   independently by comparing its per-field timestamp. When `fieldTimestamps` is
   *   absent on either side, this degrades to record-level LWW (with a warning).
   * - `'manual'`: Returns the local record as-is with all fields marked unresolved.
   */
  static resolve<T extends SyncableRecord>(
    local: T,
    remote: T,
    strategy: ConflictStrategy = 'last-write-wins'
  ): ConflictResult<T> {
    if (strategy === 'manual') {
      return { merged: local, localWins: [], remoteWins: [], unresolved: Object.keys(local) };
    }

    const localTime = ConflictResolver.parseTimestamp(local.updatedAt);
    const remoteTime = ConflictResolver.parseTimestamp(remote.updatedAt);

    if (strategy === 'last-write-wins') {
      if (localTime >= remoteTime) {
        return { merged: local, localWins: Object.keys(local), remoteWins: [], unresolved: [] };
      } else {
        return { merged: remote, localWins: [], remoteWins: Object.keys(remote), unresolved: [] };
      }
    }

    // Field-level merge
    const logger = getLogger();
    const hasFieldTimestamps = local.fieldTimestamps && remote.fieldTimestamps;

    if (!hasFieldTimestamps) {
      // Degrade to record-level LWW when per-field timestamps are unavailable
      logger.warn(
        `[ConflictResolver] field-level strategy requested for record "${local.id}" but ` +
        `fieldTimestamps missing on one or both sides — falling back to record-level LWW. ` +
        `Populate fieldTimestamps on your SyncableRecords for true per-field merge.`
      );

      if (localTime >= remoteTime) {
        return { merged: local, localWins: Object.keys(local), remoteWins: [], unresolved: [] };
      } else {
        return { merged: remote, localWins: [], remoteWins: Object.keys(remote), unresolved: [] };
      }
    }

    // True per-field merge using fieldTimestamps
    const merged: any = { ...remote, ...local };
    const localWins: string[] = [];
    const remoteWins: string[] = [];
    const unresolved: string[] = [];
    const mergedFieldTimestamps: Record<string, string> = {};

    // Sync metadata fields that should not be field-level compared
    const metaFields = new Set([
      'id', 'createdAt', 'updatedAt', 'sync_status', 'retry_count', 'last_error',
      'fieldTimestamps', 'next_retry_at', 'idempotency_key', 'conflict_data', 'local_version',
    ]);

    const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);

    keys.forEach((key) => {
      if (metaFields.has(key)) return;

      const localVal = (local as any)[key];
      const remoteVal = (remote as any)[key];

      if (localVal === remoteVal) {
        // No conflict — use either value
        merged[key] = localVal;
        const lft = local.fieldTimestamps?.[key];
        const rft = remote.fieldTimestamps?.[key];
        const lftMs = ConflictResolver.parseTimestamp(lft);
        const rftMs = ConflictResolver.parseTimestamp(rft);
        mergedFieldTimestamps[key] = (lft && rft)
          ? (lftMs >= rftMs ? lft : rft)
          : (lft || rft || new Date().toISOString());
      } else if (localVal === undefined && remoteVal !== undefined && !local.fieldTimestamps?.[key]) {
        // Field only exists on remote and local has no explicit timestamp for it
        merged[key] = remoteVal;
        remoteWins.push(key);
        if (remote.fieldTimestamps?.[key]) {
          mergedFieldTimestamps[key] = remote.fieldTimestamps[key];
        }
      } else if (remoteVal === undefined && localVal !== undefined && !remote.fieldTimestamps?.[key]) {
        // Field only exists on local and remote has no explicit timestamp for it
        merged[key] = localVal;
        localWins.push(key);
        if (local.fieldTimestamps?.[key]) {
          mergedFieldTimestamps[key] = local.fieldTimestamps[key];
        }
      } else {
        // Values differ — compare per-field timestamps
        const localFieldTime = ConflictResolver.parseTimestamp(local.fieldTimestamps![key]);
        const remoteFieldTime = ConflictResolver.parseTimestamp(remote.fieldTimestamps![key]);

        if (localFieldTime >= remoteFieldTime) {
          merged[key] = localVal;
          localWins.push(key);
          mergedFieldTimestamps[key] = local.fieldTimestamps![key] || new Date().toISOString();
        } else {
          merged[key] = remoteVal;
          remoteWins.push(key);
          mergedFieldTimestamps[key] = remote.fieldTimestamps![key] || new Date().toISOString();
        }
      }
    });

    merged.updatedAt = localTime >= remoteTime
      ? (local.updatedAt || remote.updatedAt)
      : (remote.updatedAt || local.updatedAt);
    merged.fieldTimestamps = mergedFieldTimestamps;

    return { merged, localWins, remoteWins, unresolved };
  }
}

