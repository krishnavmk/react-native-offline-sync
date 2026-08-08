import { QueryClient } from '@tanstack/react-query';
import { persistQueryClient } from '@tanstack/react-query-persist-client';
import { mmkvPersister } from './Persister';
import { setupNetworkObserver } from './NetworkObserver';

// Create a global QueryClient for managing the offline mutation queue
export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      gcTime: 1000 * 60 * 60 * 24, // 24 hours
    },
    mutations: {
      retry: true, // Retry indefinitely or until it succeeds
    },
  },
});

// Sync function type matching the original user API
export type SyncFn = (mutations: any[]) => Promise<boolean>;

export interface SyncOptions {
  retry?: boolean | number;
}

class SyncManager {
  private isInitialized = false;
  private syncFnRef: SyncFn = async () => false;

  setSyncFn(fn: SyncFn) {
    this.syncFnRef = fn;
  }

  init(syncFn: SyncFn, options?: SyncOptions) {
    this.setSyncFn(syncFn);
    
    if (this.isInitialized) return;
    this.isInitialized = true;

    // Initialize network observer
    setupNetworkObserver();

    // Set a global mutation default that uses the developer's syncFn
    queryClient.setMutationDefaults(['offline-sync'], {
      mutationFn: async (payload: any) => {
        // The original API sent an array of mutations, we'll wrap the payload to match it
        const success = await this.syncFnRef([payload]);
        if (!success) {
          throw new Error('Sync failed, will retry');
        }
        return true;
      },
      retry: options?.retry ?? true,
    });

    // Start persisting the query client
    persistQueryClient({
      queryClient,
      persister: mmkvPersister,
      maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
    });
    
    // Automatically resume any paused mutations when initialized
    queryClient.resumePausedMutations();
  }
}

export const syncManager = new SyncManager();
