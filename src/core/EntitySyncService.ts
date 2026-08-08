import { ConflictResolver, ConflictStrategy } from './ConflictResolver';
import { EntitySyncConfig, SyncableRecord } from './types';

export class EntitySyncService<T extends SyncableRecord> {
  private config: EntitySyncConfig<T>;
  private conflictStrategy: ConflictStrategy;

  constructor(config: EntitySyncConfig<T>, conflictStrategy: ConflictStrategy = 'last-write-wins') {
    this.config = config;
    this.conflictStrategy = conflictStrategy;
  }

  get entityName() {
    return this.config.entityName;
  }

  /**
   * Pushes pending local changes to the remote backend.
   */
  async pushPending(userId?: string): Promise<void> {
    const pendingRecords = await this.config.getPendingRecords(userId);
    if (!pendingRecords || pendingRecords.length === 0) {
      return;
    }

    try {
      const result = await this.config.pushToRemote(pendingRecords);
      
      // Mark successful records as synced
      for (const id of result.success) {
        await this.config.updateLocalRecord(id, { 
          sync_status: 'synced',
          retry_count: 0,
          last_error: null 
        } as any);
      }

      // Increment retry counts for failed records
      for (const id of result.failed) {
        const local = await this.config.getLocalRecord(id);
        if (local) {
          const retries = (local.retry_count || 0) + 1;
          await this.config.updateLocalRecord(id, {
            sync_status: retries >= 5 ? 'failed' : 'pending',
            retry_count: retries,
            last_error: 'Sync failed'
          } as any);
        }
      }
    } catch (e: any) {
      console.log(`[EntitySyncService] Push failed for ${this.entityName}:`, e.message);
      // Increment retries for all pending
      for (const record of pendingRecords) {
        const retries = (record.retry_count || 0) + 1;
        await this.config.updateLocalRecord(record.id, {
          sync_status: retries >= 5 ? 'failed' : 'pending',
          retry_count: retries,
          last_error: e.message || 'Sync failed'
        } as any);
      }
      throw e;
    }
  }

  /**
   * Pulls latest changes from remote backend and updates local DB.
   */
  async pullLatest(since: Date, userId?: string): Promise<void> {
    try {
      const remoteRecords = await this.config.pullFromRemote(since, userId);

      for (const remote of remoteRecords) {
        const local = await this.config.getLocalRecord(remote.id);

        if (!local) {
          // It's a new record from remote, insert it
          await this.config.insertLocalRecord({
            ...remote,
            sync_status: 'synced',
            retry_count: 0,
            last_error: null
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
            last_error: null
          } as any);
        }
      }
    } catch (e: any) {
      console.log(`[EntitySyncService] Pull failed for ${this.entityName}:`, e.message);
      throw e;
    }
  }
}
