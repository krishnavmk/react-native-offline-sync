import { useState, useCallback } from 'react';
import { SyncableRecord } from '../core/types';
import { SyncEngine } from '../core/SyncEngine';
import { getLogger } from '../core/Logger';

export interface SyncConflict {
  id: string;
  entityName: string;
  local: SyncableRecord;
  remote: SyncableRecord;
}

/**
 * Hook to surface and resolve records in 'conflict' status.
 *
 * Requires the SyncEngine instance and that entity configs implement
 * `getConflictRecords` for the hook to discover conflicted records.
 */
export function useSyncConflicts(engine?: SyncEngine) {
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);
  const [isLoading, setIsLoading] = useState(false);

  /**
   * Refresh the conflict list by querying all registered entities
   * that have `getConflictRecords` implemented.
   */
  const refreshConflicts = useCallback(async (userId?: string) => {
    if (!engine) {
      getLogger().warn('[useSyncConflicts] No SyncEngine provided — cannot query conflicts.');
      return;
    }

    setIsLoading(true);
    try {
      const allConflicts: SyncConflict[] = [];
      const entityNames = engine.getEntityNames();

      for (const entityName of entityNames) {
        const service = engine.getService(entityName);
        const config = engine.getEntityConfig(entityName);
        if (!service || !config?.getConflictRecords) continue;

        const conflictRecords = await config.getConflictRecords(userId);
        for (const record of conflictRecords) {
          allConflicts.push({
            id: record.id,
            entityName,
            local: record,
            remote: (record.conflict_data as SyncableRecord) || record,
          });
        }
      }

      setConflicts(allConflicts);
    } catch (e: any) {
      getLogger().error('[useSyncConflicts] Failed to refresh conflicts:', e.message);
    } finally {
      setIsLoading(false);
    }
  }, [engine]);

  /**
   * Resolve a single conflict by choosing a side.
   * Updates the local record's sync_status back to 'pending' (keep-local)
   * or 'synced' (keep-remote), then removes it from the conflict list.
   */
  const resolveConflict = useCallback(async (
    id: string,
    entityName: string,
    resolution: 'keep-local' | 'keep-remote',
    userId?: string
  ) => {
    if (!engine) return;

    const config = engine.getEntityConfig(entityName);
    if (!config) {
      getLogger().warn(`[useSyncConflicts] No config found for entity "${entityName}"`);
      return;
    }

    try {
      if (resolution === 'keep-local') {
        // Mark as pending so it gets pushed to remote on next sync
        await config.updateLocalRecord(id, {
          sync_status: 'pending',
          conflict_data: null,
        } as any, userId);
      } else {
        // Apply the stored remote snapshot if available, otherwise fall back to local record
        const conflict = conflicts.find(c => c.id === id && c.entityName === entityName);
        const localRecord = conflict?.local ?? (await config.getLocalRecord(id, userId));
        const remotePayload =
          conflict && conflict.remote !== conflict.local
            ? conflict.remote
            : (localRecord?.conflict_data as SyncableRecord | undefined);

        await config.updateLocalRecord(id, {
          ...(remotePayload || {}),
          sync_status: 'synced',
          retry_count: 0,
          last_error: null,
          conflict_data: null,
        } as any, userId);
      }

      setConflicts(prev => prev.filter(c => !(c.id === id && c.entityName === entityName)));
    } catch (e: any) {
      getLogger().error(`[useSyncConflicts] Failed to resolve conflict for "${id}":`, e.message);
    }
  }, [engine, conflicts]);

  /**
   * Resolve all conflicts with the same resolution strategy.
   */
  const resolveAll = useCallback(async (resolution: 'keep-local' | 'keep-remote', userId?: string) => {
    for (const conflict of conflicts) {
      await resolveConflict(conflict.id, conflict.entityName, resolution, userId);
    }
  }, [conflicts, resolveConflict]);

  return { conflicts, isLoading, refreshConflicts, resolveConflict, resolveAll };
}

