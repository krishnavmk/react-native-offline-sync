import { useState, useEffect, useContext, useCallback } from 'react';
import { SyncContext } from '../SyncProvider';
import { SyncEngine } from '../core/SyncEngine';
import { syncManager } from '../core/SyncManager';
import { getLogger } from '../core/Logger';

export function useSyncQueue(engineOverride?: SyncEngine, userIdOverride?: string) {
  const ctx = useContext(SyncContext);
  const engine = engineOverride ?? ctx?.engine;
  const userId = userIdOverride ?? ctx?.userId;

  const [queueLength, setQueueLength] = useState(0);
  const [pendingIds, setPendingIds] = useState<string[]>([]);

  const refreshQueue = useCallback(async () => {
    if (!engine) return;
    try {
      const ids: string[] = [];
      for (const entityName of engine.getEntityNames()) {
        const config = engine.getEntityConfig(entityName);
        if (!config) continue;
        const pending = await config.getPendingRecords(userId);
        for (const rec of pending) {
          ids.push(rec.id);
        }
      }
      setQueueLength(ids.length);
      setPendingIds(ids);
    } catch (e: any) {
      getLogger().error('[useSyncQueue] Failed to refresh queue:', e?.message || e);
    }
  }, [engine, userId]);

  useEffect(() => {
    refreshQueue();
    const unsub = syncManager.subscribe(status => {
      if (!status.isSyncing) {
        refreshQueue();
      }
    });
    return unsub;
  }, [refreshQueue]);

  return { queueLength, pendingIds, refreshQueue };
}
