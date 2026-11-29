import { useEffect, useState } from 'react';
import { syncManager } from '../core/SyncManager';

export function useSyncStatus() {
  const [status, setStatus] = useState(() => syncManager.getStatus());

  useEffect(() => {
    setStatus(syncManager.getStatus());
    return syncManager.subscribe(setStatus);
  }, []);

  return {
    isSyncing: status.isSyncing,
    currentPriority: status.currentPriority,
    runningTask: status.runningTask,
  };
}
