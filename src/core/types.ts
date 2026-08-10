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
  /**
   * Per-field timestamps for true field-level conflict resolution.
   * Keys are field names, values are ISO timestamps of when that field was last modified.
   * When present, the 'field-level' conflict strategy will compare timestamps per field
   * instead of using the record-level `updatedAt`.
   */
  fieldTimestamps?: Record<string, string>;
  /**
   * ISO timestamp indicating when this record is eligible for its next retry attempt.
   * Set automatically by the sync engine using exponential backoff after failed pushes.
   */
  next_retry_at?: string | null;
  /**
   * Client-generated idempotency key for safe retries.
   * Auto-generated (UUID) before the first push attempt and persisted so that
   * subsequent retries carry the same key. Backends can use this to deduplicate writes.
   */
  idempotency_key?: string | null;
}

export interface StorageAdapter {
  getItem: (key: string) => Promise<string | null> | string | null;
  setItem: (key: string, value: string) => Promise<void> | void;
  removeItem: (key: string) => Promise<void> | void;
}

export interface RetryConfig {
  /** Maximum number of retry attempts before marking as 'failed'. Defaults to 5. */
  maxRetries?: number;
  /** Base delay in milliseconds for exponential backoff. Defaults to 1000 (1s). */
  baseDelayMs?: number;
  /** Maximum delay cap in milliseconds. Defaults to 300000 (5 min). */
  maxDelayMs?: number;
}

export interface PaginatedPullResult<T> {
  records: T[];
  /** If present, indicates more pages are available. Pass to the next call. */
  nextCursor?: string;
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
   * 
   * **Important**: Prefer returning `{ success, failed }` over throwing.
   * If this function throws, the engine must assume ALL records failed,
   * which may cause duplicate writes on retry unless the backend is idempotent.
   * Each record will have an `idempotency_key` set before pushing — use it
   * server-side for deduplication.
   */
  pushToRemote: (records: T[]) => Promise<{ success: string[]; failed: string[] }>;
  /** 
   * Pull changes from the remote backend that occurred after the given date.
   * If your result set can be large, implement `pullFromRemotePaginated` instead
   * to avoid OOM on low-end devices.
   */
  pullFromRemote: (since: Date, userId?: string) => Promise<T[]>;
  /**
   * Optional paginated alternative to `pullFromRemote`.
   * When provided, the engine will loop through pages automatically.
   * Takes precedence over `pullFromRemote`.
   */
  pullFromRemotePaginated?: (since: Date, cursor?: string, userId?: string) => Promise<PaginatedPullResult<T>>;
  /**
   * Optional: query local records that are in 'conflict' status.
   * Used by the `useSyncConflicts` hook to surface conflicts for UI resolution.
   */
  getConflictRecords?: (userId?: string) => Promise<T[]>;
  /**
   * Retry configuration for exponential backoff on failed pushes.
   */
  retryConfig?: RetryConfig;
}
