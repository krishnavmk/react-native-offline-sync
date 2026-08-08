import { useEffect, useState } from 'react';
import { useNetInfo } from '@react-native-community/netinfo';
import { useMutation } from '@tanstack/react-query';
import { syncManager, SyncFn, SyncOptions, queryClient } from './SyncManager';

export function useIsConnected() {
  const netInfo = useNetInfo();
  // If netInfo is null on first render, we default to false or true. Usually false until we know.
  return !!netInfo.isConnected && !!netInfo.isInternetReachable;
}

export function useSyncQueue() {
  const [queueLength, setQueueLength] = useState(0);

  useEffect(() => {
    // Monitor mutation cache size
    const unsubscribe = queryClient.getMutationCache().subscribe(() => {
      const mutations = queryClient.getMutationCache().getAll();
      const pendingMutations = mutations.filter(m => m.state.status === 'pending' || m.state.isPaused);
      setQueueLength(pendingMutations.length);
    });
    return unsubscribe;
  }, []);

  return queueLength;
}

export function useOfflineSync(syncFn: SyncFn, options?: SyncOptions) {
  useEffect(() => {
    syncManager.init(syncFn, options);
  }, [syncFn, options]);

  const { mutate } = useMutation<boolean, Error, { type: string, payload: any }>({
    mutationKey: ['offline-sync'],
  }, queryClient);

  const addMutation = (type: string, payload: any) => {
    mutate({ type, payload });
  };

  return { addMutation };
}

export { syncManager, queryClient };
export type { SyncFn, SyncOptions } from './SyncManager';
