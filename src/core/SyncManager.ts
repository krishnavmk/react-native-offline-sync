import { getLogger } from './Logger';

export enum SyncPriority {
  AUTO_SYNC = 0,
  MANUAL_SYNC = 1,
  CRITICAL = 2,
}

export interface SyncTask {
  id: string;
  priority: SyncPriority;
  execute: () => Promise<void>;
}

export class SyncManager {
  private queue: Promise<void> = Promise.resolve();
  private isSyncing = false;
  private currentPriority: SyncPriority | null = null;
  private runningTask: string | null = null;
  private pendingPriorities: SyncPriority[] = [];
  private debounceTimer: any = null;

  /**
   * Trigger a debounced sync process.
   * Useful for batching multiple rapid local changes into one sync session.
   */
  debounceTrigger(executeSync: () => Promise<void>, delay = 5000): void {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);

    this.debounceTimer = setTimeout(() => {
      this.enqueue({
        id: `debounced_sync_${Date.now()}`,
        priority: SyncPriority.AUTO_SYNC,
        execute: executeSync
      });
      this.debounceTimer = null;
    }, delay);
  }

  /**
   * Enqueue a new sync task.
   * Drops duplicate AUTO_SYNC if one is already waiting in the queue.
   */
  enqueue(task: SyncTask): Promise<void> {
    if (task.priority === SyncPriority.AUTO_SYNC && this.pendingPriorities.includes(SyncPriority.AUTO_SYNC)) {
      return Promise.resolve();
    }

    this.pendingPriorities.push(task.priority);

    this.queue = this.queue.then(async () => {
      const idx = this.pendingPriorities.indexOf(task.priority);
      if (idx !== -1) this.pendingPriorities.splice(idx, 1);

      this.isSyncing = true;
      this.currentPriority = task.priority;
      this.runningTask = task.id;

      try {
        await task.execute();
      } catch (error: any) {
        getLogger().error(`[SyncManager] Task failed: ${task.id}`, error.message || error);
      } finally {
        this.isSyncing = false;
        this.currentPriority = null;
        this.runningTask = null;
      }
    });

    return this.queue;
  }

  getStatus() {
    return {
      isSyncing: this.isSyncing,
      currentPriority: this.currentPriority,
      runningTask: this.runningTask
    };
  }
}

export const syncManager = new SyncManager();
