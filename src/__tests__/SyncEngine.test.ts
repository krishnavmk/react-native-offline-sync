import { SyncEngine } from '../core/SyncEngine';
import { EntitySyncConfig, SyncableRecord, StorageAdapter } from '../core/types';

interface TestRecord extends SyncableRecord {
  title: string;
}

function createMockStorage(): StorageAdapter {
  const data = new Map<string, string>();
  return {
    getItem: jest.fn(async (key: string) => data.get(key) || null),
    setItem: jest.fn(async (key: string, value: string) => { data.set(key, value); }),
    removeItem: jest.fn(async (key: string) => { data.delete(key); }),
  };
}

function createMockEntityConfig(name: string, records: TestRecord[] = []): EntitySyncConfig<TestRecord> {
  const store = new Map<string, TestRecord>();
  records.forEach(r => store.set(r.id, r));

  return {
    entityName: name,
    getPendingRecords: jest.fn(async () =>
      Array.from(store.values()).filter(r => r.sync_status === 'pending')
    ),
    getLocalRecord: jest.fn(async (id: string) => store.get(id) || null),
    insertLocalRecord: jest.fn(async (data: TestRecord) => { store.set(data.id, data); }),
    updateLocalRecord: jest.fn(async (id: string, data: Partial<TestRecord>) => {
      const existing = store.get(id);
      if (existing) store.set(id, { ...existing, ...data });
    }),
    pushToRemote: jest.fn(async (recs: TestRecord[]) => ({
      success: recs.map(r => r.id),
      failed: [],
    })),
    pullFromRemote: jest.fn(async () => []),
  };
}

describe('SyncEngine', () => {
  describe('constructor', () => {
    it('should register entity services', () => {
      const config = createMockEntityConfig('todos');
      const engine = new SyncEngine([config]);

      expect(engine.getService('todos')).toBeDefined();
      expect(engine.getService('nonexistent')).toBeUndefined();
    });

    it('should expose entity names', () => {
      const engine = new SyncEngine([
        createMockEntityConfig('todos'),
        createMockEntityConfig('notes'),
      ]);

      expect(engine.getEntityNames()).toEqual(['todos', 'notes']);
    });

    it('should expose entity configs', () => {
      const config = createMockEntityConfig('todos');
      const engine = new SyncEngine([config]);

      expect(engine.getEntityConfig('todos')).toBe(config);
    });
  });

  describe('pushPending', () => {
    it('should push pending records for all entities', async () => {
      const todosConfig = createMockEntityConfig('todos', [
        { id: '1', title: 'Todo 1', sync_status: 'pending', retry_count: 0 },
      ]);
      const notesConfig = createMockEntityConfig('notes', [
        { id: '2', title: 'Note 1', sync_status: 'pending', retry_count: 0 },
      ]);

      const engine = new SyncEngine([todosConfig, notesConfig]);
      await engine.pushPending();

      expect(todosConfig.pushToRemote).toHaveBeenCalled();
      expect(notesConfig.pushToRemote).toHaveBeenCalled();
    });
  });

  describe('pullLatest', () => {
    it('should pull for all entities from last sync time', async () => {
      const storage = createMockStorage();
      const todosConfig = createMockEntityConfig('todos');
      const engine = new SyncEngine([todosConfig], { storage });

      await engine.pullLatest();

      expect(todosConfig.pullFromRemote).toHaveBeenCalledWith(
        expect.any(Date),
        undefined
      );
    });

    it('should persist last sync time after pull', async () => {
      const storage = createMockStorage();
      const todosConfig = createMockEntityConfig('todos');
      const engine = new SyncEngine([todosConfig], { storage });

      await engine.pullLatest();

      expect(storage.setItem).toHaveBeenCalledWith(
        'sync_last_time_todos',
        expect.any(String)
      );
    });

    it('should use time=0 on force pull', async () => {
      const storage = createMockStorage();
      // Pre-seed a last sync time
      await storage.setItem('sync_last_time_todos', String(Date.now()));

      const todosConfig = createMockEntityConfig('todos');
      const engine = new SyncEngine([todosConfig], { storage });

      await engine.pullLatest(undefined, true);

      // The since date should be epoch (time=0)
      const pullCall = (todosConfig.pullFromRemote as jest.Mock).mock.calls[0];
      expect(pullCall[0].getTime()).toBe(0);
    });
  });

  describe('sync', () => {
    it('should push and pull in push-pull mode (default)', async () => {
      const config = createMockEntityConfig('todos');
      const engine = new SyncEngine([config]);

      await engine.sync('user-1');

      expect(config.getPendingRecords).toHaveBeenCalled();
      expect(config.pullFromRemote).toHaveBeenCalled();
    });

    it('should only push in push-only mode', async () => {
      const config = createMockEntityConfig('todos');
      const engine = new SyncEngine([config]);

      await engine.sync('user-1', { mode: 'push-only' });

      expect(config.getPendingRecords).toHaveBeenCalled();
      expect(config.pullFromRemote).not.toHaveBeenCalled();
    });

    it('should only pull in pull-only mode', async () => {
      const config = createMockEntityConfig('todos', [
        { id: '1', title: 'Todo', sync_status: 'pending', retry_count: 0 },
      ]);
      const engine = new SyncEngine([config]);

      await engine.sync('user-1', { mode: 'pull-only' });

      expect(config.pushToRemote).not.toHaveBeenCalled();
      expect(config.pullFromRemote).toHaveBeenCalled();
    });
  });

  describe('getLastSyncTime', () => {
    it('should return 0 when no storage', async () => {
      const engine = new SyncEngine([createMockEntityConfig('todos')]);
      const time = await engine.getLastSyncTime('todos');
      expect(time).toBe(0);
    });

    it('should return stored time', async () => {
      const storage = createMockStorage();
      const timestamp = Date.now();
      await storage.setItem('sync_last_time_todos', String(timestamp));

      const engine = new SyncEngine([createMockEntityConfig('todos')], { storage });
      const time = await engine.getLastSyncTime('todos');
      expect(time).toBe(timestamp);
    });
  });
});
