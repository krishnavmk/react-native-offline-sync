import { EntitySyncService } from '../core/EntitySyncService';
import { EntitySyncConfig, SyncableRecord } from '../core/types';

interface TestRecord extends SyncableRecord {
  title: string;
}

type MockConfig = EntitySyncConfig<TestRecord>;

function createMockConfig(overrides: Partial<MockConfig> = {}): MockConfig {
  const store = new Map<string, TestRecord>();

  return {
    entityName: 'test-entity',
    getPendingRecords: jest.fn(async () => {
      return Array.from(store.values()).filter(r => r.sync_status === 'pending');
    }),
    getLocalRecord: jest.fn(async (id: string) => store.get(id) || null),
    insertLocalRecord: jest.fn(async (data: TestRecord) => { store.set(data.id, data); }),
    updateLocalRecord: jest.fn(async (id: string, data: Partial<TestRecord>) => {
      const existing = store.get(id);
      if (existing) store.set(id, { ...existing, ...data });
    }),
    pushToRemote: jest.fn(async (records: TestRecord[]) => ({
      success: records.map(r => r.id),
      failed: [],
    })),
    pullFromRemote: jest.fn(async () => []),
    ...overrides,
  };
}

function seedStore(config: MockConfig, records: TestRecord[]) {
  // Use insertLocalRecord to seed the store
  for (const r of records) {
    (config.insertLocalRecord as jest.Mock)(r);
  }
}

describe('EntitySyncService', () => {
  describe('pushPending', () => {
    it('should push pending records and mark them as synced', async () => {
      const config = createMockConfig();
      seedStore(config, [
        { id: '1', title: 'Todo 1', sync_status: 'pending', retry_count: 0 },
      ]);

      const service = new EntitySyncService(config);
      await service.pushPending();

      expect(config.pushToRemote).toHaveBeenCalledTimes(1);
      expect(config.updateLocalRecord).toHaveBeenCalledWith('1', expect.objectContaining({
        sync_status: 'synced',
        retry_count: 0,
      }));
    });

    it('should skip records with no pending status', async () => {
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => []),
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      expect(config.pushToRemote).not.toHaveBeenCalled();
    });

    it('should increment retry count and set backoff on failed records', async () => {
      const testRecord = { id: '1', title: 'Todo 1', sync_status: 'pending' as const, retry_count: 0 };
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [testRecord]),
        getLocalRecord: jest.fn(async (id: string) => id === '1' ? testRecord : null),
        pushToRemote: jest.fn(async () => ({
          success: [],
          failed: ['1'],
        })),
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      // Should have been called with retry update (second call after idempotency key)
      const retryCalls = (config.updateLocalRecord as jest.Mock).mock.calls.filter(
        (call: any[]) => call[0] === '1' && call[1].retry_count !== undefined
      );
      expect(retryCalls.length).toBeGreaterThanOrEqual(1);
      const retryCall = retryCalls[retryCalls.length - 1];
      expect(retryCall[1]).toMatchObject({
        sync_status: 'pending',
        retry_count: 1,
        last_error: 'Sync failed',
      });

      // Should have next_retry_at set (backoff)
      expect(retryCall[1].next_retry_at).toBeDefined();
      expect(new Date(retryCall[1].next_retry_at).getTime()).toBeGreaterThan(Date.now());
    });

    it('should mark as failed after max retries', async () => {
      const testRecord = { id: '1', title: 'Todo 1', sync_status: 'pending' as const, retry_count: 4 };
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [testRecord]),
        getLocalRecord: jest.fn(async (id: string) => id === '1' ? testRecord : null),
        pushToRemote: jest.fn(async () => ({
          success: [],
          failed: ['1'],
        })),
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      const retryCalls = (config.updateLocalRecord as jest.Mock).mock.calls.filter(
        (call: any[]) => call[0] === '1' && call[1].retry_count !== undefined
      );
      expect(retryCalls.length).toBeGreaterThanOrEqual(1);
      const retryCall = retryCalls[retryCalls.length - 1];
      expect(retryCall[1]).toMatchObject({
        sync_status: 'failed',
        retry_count: 5,
      });
    });

    it('should skip records still in backoff window', async () => {
      const futureTime = new Date(Date.now() + 60000).toISOString();
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [
          {
            id: '1',
            title: 'Todo 1',
            sync_status: 'pending' as const,
            retry_count: 1,
            next_retry_at: futureTime,
          },
        ]),
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      expect(config.pushToRemote).not.toHaveBeenCalled();
    });

    it('should auto-generate idempotency key before pushing', async () => {
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [
          { id: '1', title: 'Todo 1', sync_status: 'pending' as const, retry_count: 0 },
        ]),
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      // Should have set idempotency_key on the record before push
      expect(config.updateLocalRecord).toHaveBeenCalledWith('1', expect.objectContaining({
        idempotency_key: expect.any(String),
      }));

      // The pushed records should have the idempotency key
      const pushCall = (config.pushToRemote as jest.Mock).mock.calls[0][0];
      expect(pushCall[0].idempotency_key).toBeDefined();
    });

    it('should bump all retries on pushToRemote throw (with error log)', async () => {
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [
          { id: '1', title: 'Todo 1', sync_status: 'pending' as const, retry_count: 0 },
          { id: '2', title: 'Todo 2', sync_status: 'pending' as const, retry_count: 0 },
        ]),
        pushToRemote: jest.fn(async () => {
          throw new Error('Network error');
        }),
      });

      const service = new EntitySyncService(config);
      await expect(service.pushPending()).rejects.toThrow('Network error');

      // Both records should have retries bumped
      const updateCalls = (config.updateLocalRecord as jest.Mock).mock.calls.filter(
        (call: any[]) => call[1].retry_count === 1
      );
      // 2 for idempotency keys + 2 for retry bumps
      expect(updateCalls.length).toBe(2);
    });

    it('should respect custom retryConfig', async () => {
      const testRecord = { id: '1', title: 'Todo 1', sync_status: 'pending' as const, retry_count: 2 };
      const config = createMockConfig({
        getPendingRecords: jest.fn(async () => [testRecord]),
        getLocalRecord: jest.fn(async (id: string) => id === '1' ? testRecord : null),
        pushToRemote: jest.fn(async () => ({
          success: [],
          failed: ['1'],
        })),
        retryConfig: { maxRetries: 3 },
      });

      const service = new EntitySyncService(config);
      await service.pushPending();

      const retryCalls = (config.updateLocalRecord as jest.Mock).mock.calls.filter(
        (call: any[]) => call[0] === '1' && call[1].retry_count !== undefined
      );
      expect(retryCalls.length).toBeGreaterThanOrEqual(1);
      const retryCall = retryCalls[retryCalls.length - 1];
      expect(retryCall[1]).toMatchObject({
        sync_status: 'failed',
        retry_count: 3,
      });
    });
  });

  describe('pullLatest', () => {
    it('should insert new remote records as synced', async () => {
      const config = createMockConfig({
        pullFromRemote: jest.fn(async () => [
          { id: 'r1', title: 'Remote Todo', updatedAt: '2024-06-01T00:00:00Z' } as TestRecord,
        ]),
        getLocalRecord: jest.fn(async () => null),
      });

      const service = new EntitySyncService(config);
      await service.pullLatest(new Date(0));

      expect(config.insertLocalRecord).toHaveBeenCalledWith(expect.objectContaining({
        id: 'r1',
        sync_status: 'synced',
      }));
    });

    it('should detect conflict when local is pending', async () => {
      const config = createMockConfig({
        pullFromRemote: jest.fn(async () => [
          { id: '1', title: 'Remote Title', updatedAt: '2024-06-01T00:00:00Z' } as TestRecord,
        ]),
        getLocalRecord: jest.fn(async () => ({
          id: '1',
          title: 'Local Title',
          updatedAt: '2024-01-01T00:00:00Z',
          sync_status: 'pending' as const,
          retry_count: 0,
        })),
      });

      const service = new EntitySyncService(config);
      await service.pullLatest(new Date(0));

      // Should have resolved the conflict (LWW default) and kept pending
      expect(config.updateLocalRecord).toHaveBeenCalledWith('1', expect.objectContaining({
        sync_status: 'pending',
      }));
    });

    it('should overwrite synced local records with remote', async () => {
      const config = createMockConfig({
        pullFromRemote: jest.fn(async () => [
          { id: '1', title: 'Updated Remote', updatedAt: '2024-06-01T00:00:00Z' } as TestRecord,
        ]),
        getLocalRecord: jest.fn(async () => ({
          id: '1',
          title: 'Old Local',
          sync_status: 'synced' as const,
          retry_count: 0,
        })),
      });

      const service = new EntitySyncService(config);
      await service.pullLatest(new Date(0));

      expect(config.updateLocalRecord).toHaveBeenCalledWith('1', expect.objectContaining({
        title: 'Updated Remote',
        sync_status: 'synced',
      }));
    });

    it('should use paginated pull when pullFromRemotePaginated is provided', async () => {
      const pullPaginated = jest.fn()
        .mockResolvedValueOnce({
          records: [{ id: '1', title: 'Page 1' } as TestRecord],
          nextCursor: 'cursor-2',
        })
        .mockResolvedValueOnce({
          records: [{ id: '2', title: 'Page 2' } as TestRecord],
          nextCursor: undefined,
        });

      const config = createMockConfig({
        pullFromRemotePaginated: pullPaginated,
        getLocalRecord: jest.fn(async () => null),
      });

      const service = new EntitySyncService(config);
      await service.pullLatest(new Date(0));

      expect(pullPaginated).toHaveBeenCalledTimes(2);
      expect(config.insertLocalRecord).toHaveBeenCalledTimes(2);
      // pullFromRemote should NOT be called
      expect(config.pullFromRemote).not.toHaveBeenCalled();
    });
  });
});
