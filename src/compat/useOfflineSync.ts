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
 *
 * **Deprecated**: This hook is not implemented in v2 and will throw if used.
 * Migrate to the v2 `EntitySyncConfig` + `SyncEngine` pattern.
 * See the README migration guide for details.
 *
 * @deprecated Use `SyncEngine` with `EntitySyncConfig` instead.
 */
export function useOfflineSync(_syncFn: LegacySyncFn, _options: LegacySyncOptions) {
  const addMutation = (_type: string, _payload: any): never => {
    throw new Error(
      '[react-native-offline-sync] useOfflineSync.addMutation() is not implemented in v2. ' +
      'This hook exists only as a migration placeholder. ' +
      'Please migrate to EntitySyncConfig + SyncEngine. See README for the migration guide.'
    );
  };

  return { addMutation };
}

