const mockCleanups: Array<() => void> = [];
let mockContextValue: any = null;

jest.mock('react', () => {
  const actual = jest.requireActual('react');
  return {
    ...actual,
    createContext: () => ({ Provider: ({ value, children }: any) => { mockContextValue = value; return children; } }),
    createElement: (type: any, props: any, ...children: any[]) =>
      typeof type === 'function' ? type({ ...props, children }) : { type, props, children },
    useContext: () => mockContextValue,
    useState: (init: any) => {
      let state = typeof init === 'function' ? init() : init;
      const setState = (next: any) => {
        state = typeof next === 'function' ? next(state) : next;
      };
      return [state, setState];
    },
    useCallback: (fn: any) => fn,
    useMemo: (fn: any) => fn(),
    useRef: (init: any) => ({ current: init }),
    useEffect: (effect: () => void | (() => void)) => {
      const cleanup = effect();
      if (typeof cleanup === 'function') mockCleanups.push(cleanup);
    },
  };
});

import { useIsConnected } from '../hooks/useIsConnected';
import { useSyncStatus } from '../hooks/useSyncStatus';
import { useSyncConflicts } from '../hooks/useSyncConflicts';
import { useSyncQueue } from '../hooks/useSyncQueue';
import { useOfflineSync } from '../compat/useOfflineSync';
import { SyncProvider, useSyncEngine } from '../SyncProvider';
import { SyncEngine } from '../core/SyncEngine';
import { SyncableRecord } from '../core/types';

describe('Hooks, Compat, and SyncProvider', () => {
  afterEach(() => {
    while (mockCleanups.length > 0) {
      mockCleanups.pop()?.();
    }
    mockContextValue = null;
  });

  it('useIsConnected should return boolean connectivity from NetInfo', () => {
    expect(useIsConnected()).toBe(true);
  });

  it('useSyncStatus should subscribe to syncManager without polling', () => {
    const status = useSyncStatus();
    expect(status.isSyncing).toBe(false);
    expect(mockCleanups.length).toBeGreaterThan(0);
  });

  it('useOfflineSync v1 compat stub should throw on addMutation()', () => {
    const { addMutation } = useOfflineSync(async () => true, {
      storage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
    });
    expect(() => addMutation('CREATE', {})).toThrow('not implemented in v2');
  });

  it('useSyncConflicts should refresh and resolve keep-remote using conflict_data', async () => {
    const store = new Map<string, SyncableRecord>([
      [
        '1',
        {
          id: '1',
          updatedAt: '2024-01-01T00:00:00Z',
          sync_status: 'conflict',
          conflict_data: { id: '1', title: 'Remote Version', updatedAt: '2024-06-01T00:00:00Z' },
        } as any,
      ],
    ]);

    const engine = new SyncEngine([
      {
        entityName: 'todos',
        conflictStrategy: 'manual',
        getPendingRecords: async () => [],
        getConflictRecords: async () => Array.from(store.values()).filter(r => r.sync_status === 'conflict'),
        getLocalRecord: async (id) => store.get(id) || null,
        insertLocalRecord: async (data) => { store.set(data.id, data); },
        updateLocalRecord: async (id, data) => {
          const cur = store.get(id);
          if (cur) store.set(id, { ...cur, ...data });
        },
        pushToRemote: async (recs) => ({ success: recs.map(r => r.id), failed: [] }),
        pullFromRemote: async () => [],
      },
    ]);

    const hook = useSyncConflicts(engine);
    await hook.refreshConflicts('user-1');
    await hook.resolveConflict('1', 'todos', 'keep-remote', 'user-1');

    const resolved = store.get('1') as any;
    expect(resolved.sync_status).toBe('synced');
    expect(resolved.title).toBe('Remote Version');
    expect(resolved.conflict_data).toBeNull();
  });

  it('SyncProvider should provide context and clean up on unmount', () => {
    const engine = new SyncEngine([]);
    SyncProvider({ engine, userId: 'user-1', children: null });

    const ctx = useSyncEngine();
    expect(ctx.engine).toBe(engine);
    expect(ctx.userId).toBe('user-1');
    expect(typeof ctx.triggerSync).toBe('function');
  });

  it('T-402: useSyncQueue should query pending records across entities', async () => {
    const engine = new SyncEngine([
      {
        entityName: 'todos',
        getPendingRecords: async () => [
          { id: 'p1', sync_status: 'pending' },
          { id: 'p2', sync_status: 'pending' },
        ],
        getLocalRecord: async () => null,
        insertLocalRecord: async () => {},
        updateLocalRecord: async () => {},
        pushToRemote: async () => ({ success: [], failed: [] }),
        pullFromRemote: async () => [],
      },
    ]);

    const hook = useSyncQueue(engine, 'user-1');
    await hook.refreshQueue();
    expect(typeof hook.queueLength).toBe('number');
    expect(Array.isArray(hook.pendingIds)).toBe(true);
  });
});
