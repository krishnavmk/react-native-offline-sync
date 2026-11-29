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

export interface SyncManagerStatus {
  isSyncing: boolean;
  currentPriority: SyncPriority | null;
  runningTask: string | null;
}

interface QueuedTask {
  task: SyncTask;
  seq: number;
  resolve: () => void;
}

export class SyncManager {
  private waiting: QueuedTask[] = [];
  private isProcessing = false;
  private isSyncing = false;
  private currentPriority: SyncPriority | null = null;
  private runningTask: string | null = null;
  private debounceTimer: any = null;
  private seqCounter = 0;
  private listeners = new Set<(status: SyncManagerStatus) => void>();

  /**
   * Subscribe to sync status transitions (replaces polling).
   */
  subscribe(listener: (status: SyncManagerStatus) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    const status = this.getStatus();
    this.listeners.forEach(listener => listener(status));
  }

  /**
   * Cancel all pending (not-yet-started) queued tasks and clear any debounce timer.
   * Useful on user logout or account switch so stale tasks do not run.
   */
  cancelPending(): void {
    const cancelled = this.waiting.splice(0, this.waiting.length);
    cancelled.forEach(item => item.resolve());
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
  }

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
   * Enqueue a new sync task ordered by SyncPriority (highest first, FIFO within same priority).
   * Drops duplicate AUTO_SYNC if one is already waiting in the queue.
   */
  enqueue(task: SyncTask): Promise<void> {
    if (
      task.priority === SyncPriority.AUTO_SYNC &&
      this.waiting.some(item => item.task.priority === SyncPriority.AUTO_SYNC)
    ) {
      return Promise.resolve();
    }

    return new Promise<void>(resolve => {
      this.waiting.push({ task, seq: this.seqCounter++, resolve });
      this.waiting.sort((a, b) => {
        if (b.task.priority !== a.task.priority) {
          return b.task.priority - a.task.priority;
        }
        return a.seq - b.seq;
      });

      if (!this.isProcessing) {
        Promise.resolve().then(() => this.processQueue());
      }
    });
  }

  private async processQueue(): Promise<void> {
    if (this.isProcessing) return;
    this.isProcessing = true;

    try {
      while (this.waiting.length > 0) {
        const next = this.waiting.shift()!;
        const { task, resolve } = next;

        this.isSyncing = true;
        this.currentPriority = task.priority;
        this.runningTask = task.id;
        this.notify();

        try {
          await task.execute();
        } catch (error: any) {
          getLogger().error(`[SyncManager] Task failed: ${task.id}`, error.message || error);
        } finally {
          this.isSyncing = false;
          this.currentPriority = null;
          this.runningTask = null;
          this.notify();
          resolve();
        }
      }
    } finally {
      this.isProcessing = false;
    }
  }

  getStatus(): SyncManagerStatus {
    return {
      isSyncing: this.isSyncing,
      currentPriority: this.currentPriority,
      runningTask: this.runningTask
    };
  }
}

export const syncManager = new SyncManager();
