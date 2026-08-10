import { EntitySyncService } from './EntitySyncService';
import { SyncMode, StorageAdapter, EntitySyncConfig } from './types';

export interface SyncEngineOptions {
  storage?: StorageAdapter;
  concurrency?: number;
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
      this.services.set(config.entityName, new EntitySyncService(config));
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

  async getLastSyncTime(entityName: string): Promise<number> {
    if (!this.storage) return 0;
    const key = `sync_last_time_${entityName}`;
    const val = await this.storage.getItem(key);
    return val ? parseInt(val, 10) : 0;
  }

  private async setLastSyncTime(entityName: string, time: number): Promise<void> {
    if (!this.storage) return;
    const key = `sync_last_time_${entityName}`;
    await this.storage.setItem(key, time.toString());
  }

  async pushPending(userId?: string): Promise<void> {
    // Push entities concurrently but bounded by concurrency limit (simpler version uses Promise.all for now)
    const promises = Array.from(this.services.values()).map(service => service.pushPending(userId));
    await Promise.allSettled(promises);
  }

  async pullLatest(userId?: string, force: boolean = false): Promise<void> {
    const promises = Array.from(this.services.values()).map(async service => {
      const sinceTime = force ? 0 : await this.getLastSyncTime(service.entityName);
      const sinceDate = new Date(sinceTime);
      
      const pullStartTime = Date.now();
      await service.pullLatest(sinceDate, userId);
      await this.setLastSyncTime(service.entityName, pullStartTime);
    });

    await Promise.allSettled(promises);
  }

  async sync(userId?: string, options?: { force?: boolean; mode?: SyncMode }): Promise<void> {
    const mode = options?.mode || 'push-pull';
    const force = options?.force || false;

    if (mode === 'push-only' || mode === 'push-pull') {
      await this.pushPending(userId);
    }

    if (mode === 'pull-only' || mode === 'push-pull') {
      await this.pullLatest(userId, force);
    }
  }
}
