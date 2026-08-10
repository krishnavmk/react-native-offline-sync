import { getLogger } from './Logger';

export interface SyncObserver {
  onSyncComplete?: (recordCount: number, durationMs: number) => void;
  onSyncError?: (type: string, error: Error, context: Record<string, any>) => void;
  onConflictDetected?: (entityName: string, fields: string[]) => void;
}

class SyncObservability {
  private observer?: SyncObserver;

  setObserver(observer: SyncObserver) {
    this.observer = observer;
  }

  reportComplete(recordCount: number, durationMs: number) {
    if (this.observer?.onSyncComplete) {
      this.observer.onSyncComplete(recordCount, durationMs);
    }
  }

  reportError(type: string, error: Error, context: Record<string, any> = {}) {
    getLogger().error(`[SyncObservability] ${type}:`, error.message || error);
    if (this.observer?.onSyncError) {
      this.observer.onSyncError(type, error, context);
    }
  }

  reportConflict(entityName: string, fields: string[]) {
    if (this.observer?.onConflictDetected) {
      this.observer.onConflictDetected(entityName, fields);
    }
  }
}

export const syncObservability = new SyncObservability();

