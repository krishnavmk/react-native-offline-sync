export type SyncStatus = 'pending' | 'synced' | 'failed' | 'conflict';
export type SyncMode = 'push-pull' | 'push-only' | 'pull-only';
export type SyncReason = 'manual' | 'auto' | 'reconnect' | 'background' | 'record-write';

export interface SyncableRecord {
  id: string;
  createdAt?: string;
  updatedAt?: string;
  sync_status?: SyncStatus;
  retry_count?: number;
  last_error?: string | null;
  deleted_at?: string | null;
  isDeleted?: number | boolean;
}

export interface StorageAdapter {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
}

export interface EntitySyncConfig<T extends SyncableRecord> {
  entityName: string;
  /** Fetch local records that need to be pushed (sync_status != 'synced') */
  getPendingRecords: (userId?: string) => Promise<T[]>;
  /** Fetch a single local record by ID */
  getLocalRecord: (id: string) => Promise<T | null>;
  /** Insert a record locally */
  insertLocalRecord: (data: T) => Promise<any>;
  /** Update a record locally */
  updateLocalRecord: (id: string, data: Partial<T>) => Promise<any>;
  /** 
   * Push an array of records to your remote backend. 
   * Should return the IDs of successfully pushed and failed records.
   */
  pushToRemote: (records: T[]) => Promise<{ success: string[]; failed: string[] }>;
  /** 
   * Pull changes from the remote backend that occurred after the given date.
   */
  pullFromRemote: (since: Date, userId?: string) => Promise<T[]>;
}
