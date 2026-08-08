import { useEffect } from 'react';
import { SyncEngine } from '../core/SyncEngine';
import { StorageAdapter } from '../core/types';

export type LegacySyncFn = (mutations: any[]) => Promise<boolean>;

export interface LegacySyncOptions {
  storage: StorageAdapter;
  storageKey?: string;
  retry?: boolean | number;
}

/**
 * v1 compatibility wrapper.
 * Under the hood, this sets up a minimal SyncEngine for a single generic "mutation" entity.
 */
export function useOfflineSync(syncFn: LegacySyncFn, options: LegacySyncOptions) {
  // Setup a legacy compatibility engine
  // This is a stub showing how the old API would map to the new engine structure
  
  const addMutation = (type: string, payload: any) => {
    // Legacy generic push
  };

  return { addMutation };
}
