# Storage Adapter Recipes

`@krishnavm/react-native-offline-sync` is storage-agnostic and keeps zero hard dependencies on any database library. Below are production-ready patterns for **Expo SQLite**, **MMKV**, and **AsyncStorage**.

---

## 1. Checkpoint `StorageAdapter` (MMKV or AsyncStorage)

`SyncEngine` uses `StorageAdapter` to persist per-user, per-entity incremental pull checkpoints (`sync_last_time_<userId>_<entityName>`).

### MMKV Checkpoint Adapter (`react-native-mmkv`)

```ts
import { createMMKV } from 'react-native-mmkv';
import { StorageAdapter } from '@krishnavm/react-native-offline-sync';

const mmkv = createMMKV({ id: 'sync-checkpoints' });

export const mmkvCheckpointStorage: StorageAdapter = {
  getItem: (key) => mmkv.getString(key) ?? null,
  setItem: (key, value) => { mmkv.set(key, value); },
  removeItem: (key) => { mmkv.remove(key); },
};
```

### AsyncStorage Checkpoint Adapter

```ts
import AsyncStorage from '@react-native-async-storage/async-storage';
import { StorageAdapter } from '@krishnavm/react-native-offline-sync';

export const asyncCheckpointStorage: StorageAdapter = {
  getItem: (key) => AsyncStorage.getItem(key),
  setItem: (key, value) => AsyncStorage.setItem(key, value),
  removeItem: (key) => AsyncStorage.removeItem(key),
};
```

---

## 2. Expo SQLite (`expo-sqlite`) — Recommended for Production

For >500 records or multi-user apps, use SQLite with indexed `user_id` and `sync_status` columns.

```ts
import * as SQLite from 'expo-sqlite';
import { EntitySyncConfig, SyncableRecord } from '@krishnavm/react-native-offline-sync';

export interface Todo extends SyncableRecord {
  user_id: string;
  title: string;
  completed: boolean;
}

export async function initTodoTable(db: SQLite.SQLiteDatabase) {
  await db.execAsync(`
    CREATE TABLE IF NOT EXISTS todos (
      id TEXT PRIMARY KEY NOT NULL,
      user_id TEXT NOT NULL,
      title TEXT NOT NULL,
      completed INTEGER NOT NULL DEFAULT 0,
      updated_at TEXT,
      sync_status TEXT NOT NULL DEFAULT 'pending',
      retry_count INTEGER NOT NULL DEFAULT 0,
      last_error TEXT,
      next_retry_at TEXT,
      idempotency_key TEXT,
      conflict_data TEXT,
      is_deleted INTEGER NOT NULL DEFAULT 0
    );
    CREATE INDEX IF NOT EXISTS idx_todos_user_status ON todos (user_id, sync_status);
  `);
}

function mapRow(row: any): Todo {
  return {
    id: row.id,
    user_id: row.user_id,
    title: row.title,
    completed: Boolean(row.completed),
    updatedAt: row.updated_at,
    sync_status: row.sync_status,
    retry_count: row.retry_count,
    last_error: row.last_error,
    next_retry_at: row.next_retry_at,
    idempotency_key: row.idempotency_key,
    conflict_data: row.conflict_data ? JSON.parse(row.conflict_data) : null,
    isDeleted: Boolean(row.is_deleted),
  };
}

export function createTodoSqliteConfig(
  db: SQLite.SQLiteDatabase,
  remote: Pick<EntitySyncConfig<Todo>, 'pushToRemote' | 'pullFromRemote' | 'pullFromRemotePaginated'>
): EntitySyncConfig<Todo> {
  return {
    entityName: 'todos',
    batchSize: 50,
    conflictStrategy: 'last-write-wins',

    getPendingRecords: async (userId = 'anonymous') => {
      const rows = await db.getAllAsync(
        `SELECT * FROM todos WHERE user_id = ? AND sync_status = 'pending' ORDER BY updated_at ASC`,
        [userId]
      );
      return rows.map(mapRow);
    },

    getFailedRecords: async (userId = 'anonymous') => {
      const rows = await db.getAllAsync(
        `SELECT * FROM todos WHERE user_id = ? AND sync_status = 'failed'`,
        [userId]
      );
      return rows.map(mapRow);
    },

    getConflictRecords: async (userId = 'anonymous') => {
      const rows = await db.getAllAsync(
        `SELECT * FROM todos WHERE user_id = ? AND sync_status = 'conflict'`,
        [userId]
      );
      return rows.map(mapRow);
    },

    getLocalRecord: async (id, userId = 'anonymous') => {
      const row = await db.getFirstAsync(
        `SELECT * FROM todos WHERE id = ? AND user_id = ?`,
        [id, userId]
      );
      return row ? mapRow(row) : null;
    },

    insertLocalRecord: async (data, userId = 'anonymous') => {
      await db.runAsync(
        `INSERT OR REPLACE INTO todos
          (id, user_id, title, completed, updated_at, sync_status, retry_count, last_error, next_retry_at, idempotency_key, conflict_data, is_deleted)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          data.id,
          data.user_id || userId,
          data.title,
          data.completed ? 1 : 0,
          data.updatedAt ?? new Date().toISOString(),
          data.sync_status ?? 'pending',
          data.retry_count ?? 0,
          data.last_error ?? null,
          data.next_retry_at ?? null,
          data.idempotency_key ?? null,
          data.conflict_data ? JSON.stringify(data.conflict_data) : null,
          data.isDeleted ? 1 : 0,
        ]
      );
    },

    updateLocalRecord: async (id, data, userId = 'anonymous') => {
      const existing = await db.getFirstAsync(`SELECT * FROM todos WHERE id = ? AND user_id = ?`, [id, userId]);
      if (!existing) return;
      const merged = { ...mapRow(existing), ...data };
      await db.runAsync(
        `UPDATE todos SET
          title = ?, completed = ?, updated_at = ?, sync_status = ?, retry_count = ?,
          last_error = ?, next_retry_at = ?, idempotency_key = ?, conflict_data = ?, is_deleted = ?
         WHERE id = ? AND user_id = ?`,
        [
          merged.title,
          merged.completed ? 1 : 0,
          merged.updatedAt ?? new Date().toISOString(),
          merged.sync_status ?? 'pending',
          merged.retry_count ?? 0,
          merged.last_error ?? null,
          merged.next_retry_at ?? null,
          merged.idempotency_key ?? null,
          merged.conflict_data ? JSON.stringify(merged.conflict_data) : null,
          merged.isDeleted ? 1 : 0,
          id,
          userId,
        ]
      );
    },

    ...remote,
  };
}
```

---

## 3. Encryption Responsibilities

The library stores plain JS/JSON objects in your adapter. For sensitive data or PII:
- **MMKV:** Pass an `encryptionKey` to `createMMKV({ id: '...', encryptionKey: '...' })`.
- **SQLite:** Use SQLCipher or encrypt sensitive columns before writing to local storage.
