import type { ConflictStrategy } from './ConflictResolver';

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
  /**
   * Snapshot of the conflicting remote record stored during 'manual' conflict resolution
   * so that UI hooks can compare local vs remote and apply remote if chosen.
   */
  conflict_data?: Record<string, any> | null;
  /**
   * Optional monotonic local edit counter. When incremented on local mutations,
   * the sync engine uses it alongside `updatedAt` to detect concurrent edits made
   * while a push is in flight (even within the same millisecond).
   */
  local_version?: number;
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
  /** Optional authoritative server timestamp (ISO string or epoch ms) for incremental pull checkpoints. */
  serverTimestamp?: string | number;
}

export interface PullResult<T> {
  records: T[];
  /** Optional authoritative server timestamp (ISO string or epoch ms) for incremental pull checkpoints. */
  serverTimestamp?: string | number;
}

export interface PushErrorDetail {
  message?: string;
  /** Optional HTTP status code (e.g. 401, 403, 409, 429, 500). */
  status?: number;
  /** Optional Retry-After delay in milliseconds (e.g. from 429 response header). */
  retryAfterMs?: number;
  /** If true (or 4xx other than 408/429), mark record 'failed' immediately without retrying. */
  permanent?: boolean;
}

export interface PushResult {
  success: string[];
  failed: string[];
  /** Optional per-record error metadata keyed by record ID. */
  errors?: Record<string, PushErrorDetail>;
}

export interface EntitySyncConfig<T extends SyncableRecord> {
  entityName: string;
  /** Conflict resolution strategy for this entity. Overrides SyncEngineOptions.conflictStrategy. */
  conflictStrategy?: ConflictStrategy;
  /** Maximum number of records sent in a single pushToRemote call. If omitted, pushes all eligible records at once. */
  batchSize?: number;
  /** Fetch local records that need to be pushed (sync_status != 'synced') */
  getPendingRecords: (userId?: string) => Promise<T[]>;
  /** Optional: query local records in 'failed' status for retryFailed(). */
  getFailedRecords?: (userId?: string) => Promise<T[]>;
  /** Fetch a single local record by ID */
  getLocalRecord: (id: string, userId?: string) => Promise<T | null>;
  /** Insert a record locally */
  insertLocalRecord: (data: T, userId?: string) => Promise<any>;
  /** Update a record locally */
  updateLocalRecord: (id: string, data: Partial<T>, userId?: string) => Promise<any>;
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
  pushToRemote: (records: T[], userId?: string) => Promise<PushResult>;
  /** 
   * Pull changes from the remote backend that occurred after the given date.
   * May return `T[]` or `{ records: T[], serverTimestamp?: string | number }`.
   * If your result set can be large, implement `pullFromRemotePaginated` instead
   * to avoid OOM on low-end devices.
   */
  pullFromRemote: (since: Date, userId?: string) => Promise<T[] | PullResult<T>>;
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
