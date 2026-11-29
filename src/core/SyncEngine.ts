import { EntitySyncService } from './EntitySyncService';
import { ConflictStrategy } from './ConflictResolver';
import { SyncMode, StorageAdapter, EntitySyncConfig } from './types';
import { syncObservability } from './SyncObservability';

export interface SyncEngineOptions {
  storage?: StorageAdapter;
  concurrency?: number;
  /** Default conflict resolution strategy for all entities (defaults to 'last-write-wins'). */
  conflictStrategy?: ConflictStrategy;
}

export class SyncEngine {
  private services: Map<string, EntitySyncService<any>> = new Map();
  private configs: Map<string, EntitySyncConfig<any>> = new Map();
  private storage?: StorageAdapter;
  private concurrency: number;

  constructor(entities: EntitySyncConfig<any>[], options?: SyncEngineOptions) {
    this.storage = options?.storage;
    this.concurrency = options?.concurrency || 3;

    entities.forEach(config => {
      const strategy = config.conflictStrategy ?? options?.conflictStrategy ?? 'last-write-wins';
      this.services.set(config.entityName, new EntitySyncService(config, strategy));
      this.configs.set(config.entityName, config);
    });
  }

  getService(entityName: string): EntitySyncService<any> | undefined {
    return this.services.get(entityName);
  }

  getEntityConfig(entityName: string): EntitySyncConfig<any> | undefined {
    return this.configs.get(entityName);
  }

  getEntityNames(): string[] {
    return Array.from(this.services.keys());
  }

  private getCheckpointKey(entityName: string, userId?: string): string {
    const scope = userId || 'anonymous';
    return `sync_last_time_${scope}_${entityName}`;
  }

  async getLastSyncTime(entityName: string, userId?: string): Promise<number> {
    if (!this.storage) return 0;
    const key = this.getCheckpointKey(entityName, userId);
    const val = await this.storage.getItem(key);
    return val ? parseInt(val, 10) : 0;
  }

  private async setLastSyncTime(entityName: string, time: number, userId?: string): Promise<void> {
    if (!this.storage) return;
    const key = this.getCheckpointKey(entityName, userId);
    await this.storage.setItem(key, time.toString());
  }

  private async runWithConcurrency<R>(
    items: EntitySyncService<any>[],
    worker: (service: EntitySyncService<any>) => Promise<R>
  ): Promise<PromiseSettledResult<R>[]> {
    const results: PromiseSettledResult<R>[] = new Array(items.length);
    let nextIndex = 0;
    const workerCount = Math.min(Math.max(1, this.concurrency), items.length);

    const runners = Array.from({ length: workerCount }, async () => {
      while (nextIndex < items.length) {
        const idx = nextIndex++;
        try {
          const value = await worker(items[idx]);
          results[idx] = { status: 'fulfilled', value };
        } catch (reason) {
          results[idx] = { status: 'rejected', reason };
        }
      }
    });

    await Promise.all(runners);
    return results;
  }

  async pushPending(userId?: string): Promise<void> {
    const services = Array.from(this.services.values());
    const results = await this.runWithConcurrency(services, service => service.pushPending(userId));

    const errors: Error[] = [];
    results.forEach((result, idx) => {
      if (result.status === 'rejected') {
        const entityName = services[idx].entityName;
        const err = result.reason instanceof Error ? result.reason : new Error(String(result.reason));
        syncObservability.reportError('push', err, { entityName, userId });
        errors.push(err);
      }
    });

    if (errors.length > 0) {
      throw new AggregateError(errors, `Push failed for ${errors.length} entity(s): ${errors.map(e => e.message).join('; ')}`);
    }
  }

  async pullLatest(userId?: string, force: boolean = false): Promise<void> {
    const services = Array.from(this.services.values());
    const results = await this.runWithConcurrency(services, async service => {
      const sinceTime = force ? 0 : await this.getLastSyncTime(service.entityName, userId);
      const sinceDate = new Date(sinceTime);

      const serverWatermark = await service.pullLatest(sinceDate, userId);
      if (serverWatermark !== undefined) {
        await this.setLastSyncTime(service.entityName, serverWatermark, userId);
      } else if (sinceTime === 0) {
        // Initial empty pull: establish baseline only when no prior checkpoint existed
        await this.setLastSyncTime(service.entityName, Date.now(), userId);
      }
    });

    const errors: Error[] = [];
    results.forEach((result, idx) => {
      if (result.status === 'rejected') {
        const entityName = services[idx].entityName;
        const err = result.reason instanceof Error ? result.reason : new Error(String(result.reason));
        syncObservability.reportError('pull', err, { entityName, userId });
        errors.push(err);
      }
    });

    if (errors.length > 0) {
      throw new AggregateError(errors, `Pull failed for ${errors.length} entity(s): ${errors.map(e => e.message).join('; ')}`);
    }
  }

  /**
   * Reset 'failed' records back to 'pending' for a specific entity or all entities.
   * Returns total number of records reset.
   */
  async retryFailed(userId?: string, entityName?: string): Promise<number> {
    if (entityName) {
      const service = this.services.get(entityName);
      return service ? service.retryFailed(userId) : 0;
    }

    let total = 0;
    for (const service of this.services.values()) {
      total += await service.retryFailed(userId);
    }
    return total;
  }

  async sync(userId?: string, options?: { force?: boolean; mode?: SyncMode; reason?: string }): Promise<void> {
    const startTime = Date.now();
    const mode = options?.mode || 'push-pull';
    const force = options?.force || false;

    if (mode === 'push-only' || mode === 'push-pull') {
      await this.pushPending(userId);
    }

    if (mode === 'pull-only' || mode === 'push-pull') {
      await this.pullLatest(userId, force);
    }

    syncObservability.reportComplete(this.services.size, Date.now() - startTime);
  }
}
