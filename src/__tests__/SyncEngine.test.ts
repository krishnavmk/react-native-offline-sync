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
        'sync_last_time_anonymous_todos',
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
      await storage.setItem('sync_last_time_anonymous_todos', String(timestamp));

      const engine = new SyncEngine([createMockEntityConfig('todos')], { storage });
      const time = await engine.getLastSyncTime('todos');
      expect(time).toBe(timestamp);
    });
  });

  describe('Phase 1 regression tests', () => {
    it('T-101: should surface pushPending errors instead of swallowing them', async () => {
      const failingConfig = createMockEntityConfig('todos', [
        { id: '1', title: 'Todo 1', sync_status: 'pending', retry_count: 0 },
      ]);
      failingConfig.pushToRemote = jest.fn(async () => {
        throw new Error('Server 500');
      });

      const engine = new SyncEngine([failingConfig]);
      await expect(engine.pushPending('user-1')).rejects.toThrow('Push failed for 1 entity(s)');
    });

    it('T-101: should surface pullLatest errors instead of swallowing them', async () => {
      const failingConfig = createMockEntityConfig('todos');
      failingConfig.pullFromRemote = jest.fn(async () => {
        throw new Error('Pull 503');
      });

      const engine = new SyncEngine([failingConfig]);
      await expect(engine.pullLatest('user-1')).rejects.toThrow('Pull failed for 1 entity(s)');
    });

    it('T-102: should isolate lastSyncTime checkpoints per userId', async () => {
      const storage = createMockStorage();
      await storage.setItem('sync_last_time_user-A_todos', '1700000000000');

      const todosConfig = createMockEntityConfig('todos');
      const engine = new SyncEngine([todosConfig], { storage });

      await engine.pullLatest('user-B');

      const pullCall = (todosConfig.pullFromRemote as jest.Mock).mock.calls[0];
      expect(pullCall[0].getTime()).toBe(0);
      expect(pullCall[1]).toBe('user-B');
    });

    it('T-103: should use serverTimestamp / max record updatedAt instead of skewed client clock', async () => {
      const storage = createMockStorage();
      const serverTs = '2025-01-01T00:00:00.000Z';
      const todosConfig = createMockEntityConfig('todos');
      todosConfig.pullFromRemote = jest.fn(async () => ({
        records: [{ id: 'r1', title: 'Remote', updatedAt: '2024-12-31T23:59:00.000Z' }],
        serverTimestamp: serverTs,
      }));

      const engine = new SyncEngine([todosConfig], { storage });
      await engine.pullLatest('user-1');

      const saved = await engine.getLastSyncTime('todos', 'user-1');
      expect(saved).toBe(new Date(serverTs).getTime());
    });

    it('T-104: should pass conflictStrategy from SyncEngineOptions and EntitySyncConfig', async () => {
      const todosConfig = createMockEntityConfig('todos', [
        {
          id: '1',
          title: 'Local Title',
          updatedAt: '2024-01-01T00:00:00Z',
          sync_status: 'pending',
          retry_count: 0,
        },
      ]);
      todosConfig.pullFromRemote = jest.fn(async () => [
        {
          id: '1',
          title: 'Remote Title',
          updatedAt: '2024-06-01T00:00:00Z',
        },
      ]);

      const engine = new SyncEngine([todosConfig], { conflictStrategy: 'manual' });
      await engine.pullLatest('user-1');

      const stored = await todosConfig.getLocalRecord('1');
      expect(stored?.sync_status).toBe('conflict');
      expect(stored?.conflict_data).toEqual(expect.objectContaining({ title: 'Remote Title' }));
    });
  });

  describe('Phase 2 regression tests', () => {
    it('T-203: should bound entity sync execution by concurrency option', async () => {
      let active = 0;
      let maxActive = 0;

      const makeSlowEntity = (name: string) => {
        const cfg = createMockEntityConfig(name, [
          { id: '1', title: 'Item', sync_status: 'pending', retry_count: 0 },
        ]);
        cfg.pushToRemote = jest.fn(async (recs) => {
          active += 1;
          maxActive = Math.max(maxActive, active);
          await new Promise(r => setTimeout(r, 20));
          active -= 1;
          return { success: recs.map(r => r.id), failed: [] };
        });
        return cfg;
      };

      const engine = new SyncEngine(
        [makeSlowEntity('e1'), makeSlowEntity('e2'), makeSlowEntity('e3'), makeSlowEntity('e4')],
        { concurrency: 2 }
      );
      await engine.pushPending('user-1');

      expect(maxActive).toBeLessThanOrEqual(2);
    });

    it('T-206: retryFailed should reset failed records back to pending', async () => {
      const failedRecord: TestRecord = { id: 'f1', title: 'Failed', sync_status: 'failed', retry_count: 5 };
      const cfg = createMockEntityConfig('todos', [failedRecord]);
      cfg.getFailedRecords = jest.fn(async () =>
        failedRecord.sync_status === 'failed' ? [failedRecord] : []
      );
      cfg.updateLocalRecord = jest.fn(async (_id, data) => {
        Object.assign(failedRecord, data);
      });

      const engine = new SyncEngine([cfg]);
      const count = await engine.retryFailed('user-1');

      expect(count).toBe(1);
      expect(failedRecord.sync_status).toBe('pending');
      expect(failedRecord.retry_count).toBe(0);
    });
  });
});
