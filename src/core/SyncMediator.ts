import { SyncReason } from './types';

export interface SyncMediatorConfig {
  /** Called when sync should start (login, app foreground, reconnect) */
  onSyncNeeded: (userId: string, reason: SyncReason) => void;
  /** Called when sync should stop (logout, app background) */
  onSyncStop: () => void;
  /** Subscribe to auth state changes. Should call the provided callback with userId or null when auth state changes. Should return an unsubscribe function. */
  subscribeAuth: (callback: (userId: string | null) => void) => () => void;
}

export class SyncMediator {
  private config: SyncMediatorConfig;
  private initialized = false;
  private authUnsub?: () => void;
  private currentUserId: string | null = null;

  constructor(config: SyncMediatorConfig) {
    this.config = config;
  }

  init() {
    if (this.initialized) return;
    this.initialized = true;

    this.authUnsub = this.config.subscribeAuth((userId) => {
      this.currentUserId = userId;
      if (userId) {
        // We delay the start slightly to ensure auth state is fully propagated
        setTimeout(() => {
          this.config.onSyncNeeded(userId, 'manual');
        }, 0);
      } else {
        this.config.onSyncStop();
      }
    });
  }

  triggerSync(reason: SyncReason) {
    if (this.currentUserId) {
      this.config.onSyncNeeded(this.currentUserId, reason);
    }
  }

  stopSync() {
    this.config.onSyncStop();
  }

  destroy() {
    if (this.authUnsub) {
      this.authUnsub();
    }
    this.initialized = false;
  }
}
