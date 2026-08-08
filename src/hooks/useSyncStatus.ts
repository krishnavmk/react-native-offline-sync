import { useEffect, useState } from 'react';
import { SyncManager, syncManager } from '../core/SyncManager';

export function useSyncStatus() {
  const [status, setStatus] = useState(syncManager.getStatus());

  useEffect(() => {
    // In a real implementation, SyncManager would emit events on state changes.
    // For now, we poll or rely on consumers to trigger re-renders if needed.
    const interval = setInterval(() => {
      setStatus(syncManager.getStatus());
    }, 1000);
    return () => clearInterval(interval);
  }, []);

  return {
    isSyncing: status.isSyncing,
    currentPriority: status.currentPriority,
    runningTask: status.runningTask,
  };
}
