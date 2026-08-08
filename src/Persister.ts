import { PersistedClient, Persister } from '@tanstack/react-query-persist-client';
import { storage } from './Storage';

const MMKV_PERSISTER_KEY = 'REACT_QUERY_OFFLINE_CACHE';

export const mmkvPersister: Persister = {
  persistClient: async (client: PersistedClient) => {
    storage.set(MMKV_PERSISTER_KEY, JSON.stringify(client));
  },
  restoreClient: async () => {
    const cacheStr = storage.getString(MMKV_PERSISTER_KEY);
    if (!cacheStr) {
      return undefined;
    }
    try {
      return JSON.parse(cacheStr) as PersistedClient;
    } catch (e) {
      return undefined;
    }
  },
  removeClient: async () => {
    storage.remove(MMKV_PERSISTER_KEY);
  },
};
