import NetInfo, { NetInfoSubscription } from '@react-native-community/netinfo';
import { Platform } from 'react-native';

export interface NetworkObserverOptions {
  onOnline: () => void;
  onOffline: () => void;
  pingUrl?: string; // e.g. 'https://www.google.com/favicon.ico'
}

export class NetworkObserver {
  private isOnline = false;
  private unsubscribeNetInfo?: NetInfoSubscription;
  private options: NetworkObserverOptions;
  private debounceTimer: any = null;

  constructor(options: NetworkObserverOptions) {
    this.options = options;
  }

  async checkReachability(): Promise<boolean> {
    if (Platform.OS === 'web' && typeof navigator !== 'undefined') {
      if (!navigator.onLine) return false;
    }

    if (!this.options.pingUrl) return true;

    try {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const response = await fetch(this.options.pingUrl, { method: 'HEAD', signal: controller.signal });
      clearTimeout(timeoutId);
      return response.ok;
    } catch {
      return false;
    }
  }

  start() {
    this.unsubscribeNetInfo = NetInfo.addEventListener(state => {
      const online = !!state.isConnected && !!state.isInternetReachable;
      this.handleStateChange(online);
    });

    // Check initial state
    NetInfo.fetch().then(state => {
      this.handleStateChange(!!state.isConnected && !!state.isInternetReachable);
    });

    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.addEventListener('online', () => this.handleStateChange(true));
      window.addEventListener('offline', () => this.handleStateChange(false));
    }
  }

  private handleStateChange(online: boolean) {
    if (this.debounceTimer) clearTimeout(this.debounceTimer);

    this.debounceTimer = setTimeout(async () => {
      let trulyOnline = online;
      if (online && this.options.pingUrl) {
        trulyOnline = await this.checkReachability();
      }

      if (trulyOnline !== this.isOnline) {
        this.isOnline = trulyOnline;
        if (trulyOnline) {
          this.options.onOnline();
        } else {
          this.options.onOffline();
        }
      }
      this.debounceTimer = null;
    }, 1000); // 1s debounce
  }

  stop() {
    if (this.unsubscribeNetInfo) {
      this.unsubscribeNetInfo();
    }
    if (Platform.OS === 'web' && typeof window !== 'undefined') {
      window.removeEventListener('online', () => this.handleStateChange(true));
      window.removeEventListener('offline', () => this.handleStateChange(false));
    }
  }

  get isCurrentlyOnline() {
    return this.isOnline;
  }
}
