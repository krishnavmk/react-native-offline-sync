import { useState } from 'react';
import { SyncableRecord } from '../core/types';

export interface SyncConflict {
  id: string;
  entityName: string;
  local: SyncableRecord;
  remote: SyncableRecord;
}

export function useSyncConflicts() {
  const [conflicts, setConflicts] = useState<SyncConflict[]>([]);

  const resolveConflict = async (id: string, resolution: 'keep-local' | 'keep-remote') => {
    // In a full implementation, this would update the local record's sync_status
    // based on the chosen resolution and trigger a push if keeping local.
    setConflicts(prev => prev.filter(c => c.id !== id));
  };

  const resolveAll = async (resolution: 'keep-local' | 'keep-remote') => {
    for (const conflict of conflicts) {
      await resolveConflict(conflict.id, resolution);
    }
  };

  return { conflicts, resolveConflict, resolveAll };
}
