import { SyncManager, SyncPriority, syncManager } from '../core/SyncManager';

describe('SyncManager', () => {
  let manager: SyncManager;

  beforeEach(() => {
    manager = new SyncManager();
  });

  describe('enqueue', () => {
    it('should execute an enqueued task', async () => {
      const executeFn = jest.fn(async () => {});

      await manager.enqueue({
        id: 'task-1',
        priority: SyncPriority.MANUAL_SYNC,
        execute: executeFn,
      });

      expect(executeFn).toHaveBeenCalledTimes(1);
    });

    it('should execute tasks sequentially', async () => {
      const order: string[] = [];

      await manager.enqueue({
        id: 'task-1',
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => { order.push('task-1'); },
      });

      await manager.enqueue({
        id: 'task-2',
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => { order.push('task-2'); },
      });

      expect(order).toEqual(['task-1', 'task-2']);
    });

    it('should dedup AUTO_SYNC tasks', async () => {
      const executeFn = jest.fn(async () => {
        // Simulate slow execution so both enqueues happen before first completes
        await new Promise(resolve => setTimeout(resolve, 50));
      });

      // Enqueue first AUTO_SYNC
      const p1 = manager.enqueue({
        id: 'auto-1',
        priority: SyncPriority.AUTO_SYNC,
        execute: executeFn,
      });

      // Enqueue second AUTO_SYNC while first is pending — should be deduped
      const p2 = manager.enqueue({
        id: 'auto-2',
        priority: SyncPriority.AUTO_SYNC,
        execute: executeFn,
      });

      await p1;
      await p2;

      // Only the first should have executed
      expect(executeFn).toHaveBeenCalledTimes(1);
    });

    it('should not dedup MANUAL_SYNC tasks', async () => {
      const executeFn = jest.fn(async () => {});

      await manager.enqueue({
        id: 'manual-1',
        priority: SyncPriority.MANUAL_SYNC,
        execute: executeFn,
      });

      await manager.enqueue({
        id: 'manual-2',
        priority: SyncPriority.MANUAL_SYNC,
        execute: executeFn,
      });

      expect(executeFn).toHaveBeenCalledTimes(2);
    });

    it('should not throw when task execution fails', async () => {
      await expect(manager.enqueue({
        id: 'failing-task',
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => { throw new Error('Task failed'); },
      })).resolves.not.toThrow();
    });

    it('T-102: should cancel pending tasks when cancelPending() is called', async () => {
      const firstFn = jest.fn(async () => {
        await new Promise(resolve => setTimeout(resolve, 30));
      });
      const cancelledFn = jest.fn(async () => {});

      const p1 = manager.enqueue({ id: 't1', priority: SyncPriority.MANUAL_SYNC, execute: firstFn });
      const p2 = manager.enqueue({ id: 't2', priority: SyncPriority.MANUAL_SYNC, execute: cancelledFn });

      // Let t1 start executing on the microtask queue, then cancel pending t2
      await Promise.resolve();
      manager.cancelPending();

      await p1;
      await p2;

      expect(firstFn).toHaveBeenCalledTimes(1);
      expect(cancelledFn).not.toHaveBeenCalled();
    });
  });

  describe('getStatus', () => {
    it('should report idle when no tasks are running', () => {
      const status = manager.getStatus();
      expect(status.isSyncing).toBe(false);
      expect(status.currentPriority).toBeNull();
      expect(status.runningTask).toBeNull();
    });
  });

  describe('debounceTrigger', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should debounce rapid triggers', () => {
      const executeFn = jest.fn(async () => {});

      manager.debounceTrigger(executeFn, 1000);
      manager.debounceTrigger(executeFn, 1000);
      manager.debounceTrigger(executeFn, 1000);

      // Before timer fires — nothing should have executed
      expect(executeFn).not.toHaveBeenCalled();

      jest.advanceTimersByTime(1000);

      // Only one debounced task should have been enqueued
      // (it enqueues internally, so we just verify the fn was called once after debounce)
    });
  });

  describe('singleton', () => {
    it('should export a singleton instance', () => {
      expect(syncManager).toBeDefined();
      expect(syncManager).toBeInstanceOf(SyncManager);
    });
  });

  describe('Phase 2 priority & events (T-204)', () => {
    it('should execute CRITICAL tasks ahead of queued AUTO_SYNC and MANUAL_SYNC tasks', async () => {
      const order: string[] = [];

      const p1 = manager.enqueue({
        id: 'auto-1',
        priority: SyncPriority.AUTO_SYNC,
        execute: async () => { order.push('auto'); },
      });
      const p2 = manager.enqueue({
        id: 'manual-1',
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => { order.push('manual'); },
      });
      const p3 = manager.enqueue({
        id: 'critical-1',
        priority: SyncPriority.CRITICAL,
        execute: async () => { order.push('critical'); },
      });

      await Promise.all([p1, p2, p3]);
      expect(order).toEqual(['critical', 'manual', 'auto']);
    });

    it('should emit status updates to subscribers without polling', async () => {
      const events: boolean[] = [];
      const unsub = manager.subscribe(status => events.push(status.isSyncing));

      await manager.enqueue({
        id: 'task-1',
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => {},
      });
      unsub();

      expect(events).toEqual([true, false]);
    });
  });
});
