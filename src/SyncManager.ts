import NetInfo, { NetInfoSubscription } from '@react-native-community/netinfo';

export interface StorageAdapter {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
}

export type SyncFn = (mutations: any[]) => Promise<boolean>;

export interface SyncOptions {
  storage: StorageAdapter;
  storageKey?: string;
  retry?: boolean | number;
}

export interface QueueItem {
  id: string;
  type: string;
  payload: any;
  timestamp: number;
}

type Listener = () => void;

class SyncManager {
  private isInitialized = false;
  private syncFnRef: SyncFn = async () => false;
  private storage?: StorageAdapter;
  private storageKey = 'react-native-offline-sync-queue';
  private queue: QueueItem[] = [];
  private isSyncing = false;
  private isOnline = false;
  private unsubscribeNetInfo?: NetInfoSubscription;
  private listeners: Set<Listener> = new Set();

  setSyncFn(fn: SyncFn) {
    this.syncFnRef = fn;
  }

  async init(syncFn: SyncFn, options: SyncOptions) {
    this.setSyncFn(syncFn);
    this.storage = options.storage;
    if (options.storageKey) {
      this.storageKey = options.storageKey;
    }

    if (this.isInitialized) return;
    this.isInitialized = true;

    // Load initial queue from storage
    await this.loadQueue();

    // Listen to network changes
    this.unsubscribeNetInfo = NetInfo.addEventListener((state) => {
      const online = !!state.isConnected && !!state.isInternetReachable;
      if (online && !this.isOnline) {
        this.isOnline = true;
        this.processQueue();
      } else {
        this.isOnline = online;
      }
    });

    // Check initial network state
    NetInfo.fetch().then((state) => {
      this.isOnline = !!state.isConnected && !!state.isInternetReachable;
      if (this.isOnline) {
        this.processQueue();
      }
    });
  }

  subscribe(listener: Listener) {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notifyListeners() {
    this.listeners.forEach((l) => l());
  }

  getQueue() {
    return this.queue;
  }

  async addMutation(type: string, payload: any) {
    const item: QueueItem = {
      id: Math.random().toString(36).substring(2, 9),
      type,
      payload,
      timestamp: Date.now(),
    };
    this.queue.push(item);
    await this.saveQueue();
    this.notifyListeners();
    this.processQueue();
  }

  private async loadQueue() {
    if (!this.storage) return;
    try {
      const data = await this.storage.getItem(this.storageKey);
      if (data) {
        this.queue = JSON.parse(data);
        this.notifyListeners();
      }
    } catch (e) {
      console.error('Failed to load sync queue', e);
    }
  }

  private async saveQueue() {
    if (!this.storage) return;
    try {
      await this.storage.setItem(this.storageKey, JSON.stringify(this.queue));
    } catch (e) {
      console.error('Failed to save sync queue', e);
    }
  }

  private async processQueue() {
    if (this.isSyncing || !this.isOnline || this.queue.length === 0) return;
    
    this.isSyncing = true;
    
    try {
      // Process items one by one (or batch them if preferred, but we'll do batch here based on syncFn API)
      // The original API expected an array of mutations: [{ type, payload }]
      const mutationsToSync = this.queue.map(item => ({ type: item.type, payload: item.payload }));
      
      const success = await this.syncFnRef(mutationsToSync);
      
      if (success) {
        // Clear queue on success
        this.queue = [];
        await this.saveQueue();
        this.notifyListeners();
      }
    } catch (e) {
      console.error('Sync failed', e);
    } finally {
      this.isSyncing = false;
    }
  }
}

export const syncManager = new SyncManager();
