import { SyncEngine } from '../core/SyncEngine';
import { StorageAdapter, EntitySyncConfig, SyncableRecord } from '../core/types';

function runStorageAdapterContractTests(name: string, createAdapter: () => StorageAdapter) {
  describe(`StorageAdapter contract: ${name}`, () => {
    it('supports setItem, getItem, removeItem lifecycle', async () => {
      const adapter = createAdapter();
      expect(await adapter.getItem('missing')).toBeNull();

      await adapter.setItem('k1', 'v1');
      expect(await adapter.getItem('k1')).toBe('v1');

      await adapter.removeItem('k1');
      expect(await adapter.getItem('k1')).toBeNull();
    });
  });
}

function createInMemoryStorage(): StorageAdapter {
  const map = new Map<string, string>();
  return {
    getItem: async (k) => map.get(k) ?? null,
    setItem: async (k, v) => { map.set(k, v); },
    removeItem: async (k) => { map.delete(k); },
  };
}

runStorageAdapterContractTests('InMemoryAsyncStorage', createInMemoryStorage);

describe('Failure-Injection & Contract Tests (T-302)', () => {
  interface Item extends SyncableRecord {
    title: string;
  }

  it('should not advance pull checkpoint when paginated pull fails on page 2', async () => {
    const storage = createInMemoryStorage();
    const store = new Map<string, Item>();

    const config: EntitySyncConfig<Item> = {
      entityName: 'items',
      getPendingRecords: async () => [],
      getLocalRecord: async (id) => store.get(id) ?? null,
      insertLocalRecord: async (data) => { store.set(data.id, data); },
      updateLocalRecord: async (id, data) => {
        const cur = store.get(id);
        if (cur) store.set(id, { ...cur, ...data });
      },
      pushToRemote: async (recs) => ({ success: recs.map(r => r.id), failed: [] }),
      pullFromRemote: async () => [],
      pullFromRemotePaginated: jest.fn()
        .mockResolvedValueOnce({
          records: [{ id: '1', title: 'Page 1', updatedAt: '2025-01-01T00:00:00Z' }],
          nextCursor: 'p2',
        })
        .mockRejectedValueOnce(new Error('Network dropped on page 2')),
    };

    const engine = new SyncEngine([config], { storage });
    await expect(engine.pullLatest('user-1')).rejects.toThrow('Pull failed');

    // Checkpoint must remain 0 so page 2 is retried on next sync
    expect(await engine.getLastSyncTime('items', 'user-1')).toBe(0);
  });

  it('should propagate local persistence error when updateLocalRecord fails after remote push', async () => {
    const config: EntitySyncConfig<Item> = {
      entityName: 'items',
      getPendingRecords: async () => [
        { id: '1', title: 'Unsynced', sync_status: 'pending', retry_count: 0, idempotency_key: 'k1' },
      ],
      getLocalRecord: async () => null,
      insertLocalRecord: async () => {},
      updateLocalRecord: jest.fn(async () => {
        throw new Error('Disk full');
      }),
      pushToRemote: async (recs) => ({ success: recs.map(r => r.id), failed: [] }),
      pullFromRemote: async () => [],
    };

    const engine = new SyncEngine([config]);
    await expect(engine.pushPending('user-1')).rejects.toThrow('Push failed');
  });
});
