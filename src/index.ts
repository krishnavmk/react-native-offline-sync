import { useEffect, useState } from 'react';
import { useNetInfo } from '@react-native-community/netinfo';
import { syncManager, SyncFn, SyncOptions } from './SyncManager';

export function useIsConnected() {
  const netInfo = useNetInfo();
  // If netInfo is null on first render, we default to false or true. Usually false until we know.
  return !!netInfo.isConnected && !!netInfo.isInternetReachable;
}

export function useSyncQueue() {
  const [queueLength, setQueueLength] = useState(syncManager.getQueue().length);
  const [pendingIds, setPendingIds] = useState<string[]>([]);

  useEffect(() => {
    // Monitor queue size
    const unsubscribe = syncManager.subscribe(() => {
      const q = syncManager.getQueue();
      setQueueLength(q.length);
      setPendingIds(q.map(i => i.payload?.id).filter(Boolean));
    });
    return unsubscribe;
  }, []);

  return { queueLength, pendingIds };
}

export function useOfflineSync(syncFn: SyncFn, options: SyncOptions) {
  useEffect(() => {
    syncManager.init(syncFn, options);
  }, [syncFn, options]);

  const addMutation = (type: string, payload: any) => {
    syncManager.addMutation(type, payload);
  };

  return { addMutation };
}

export { syncManager };
export type { SyncFn, SyncOptions, StorageAdapter } from './SyncManager';
