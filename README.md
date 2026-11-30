# @krishnavm/react-native-offline-sync 📡

> An **offline-first data synchronization library** for React Native & Expo. Automatically caches your data mutations when the device goes offline using any storage adapter and syncs them back to your server with configurable conflict resolution (Last-Write-Wins, per-field merge, or manual resolution) when the network is restored.

[![npm version](https://img.shields.io/npm/v/@krishnavm/react-native-offline-sync.svg)](https://www.npmjs.com/package/@krishnavm/react-native-offline-sync)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## ⚡ Core Features (v2)

| Feature | Details |
|---|---|
| 🔄 **Backend Agnostic** | Provide your own `pushToRemote` and `pullFromRemote` callbacks. Use with REST, Supabase, Firebase, GraphQL, etc. |
| 🚀 **Storage Agnostic** | Bring your own local storage (Expo SQLite, MMKV, AsyncStorage, WatermelonDB). See [Storage Adapter Recipes](docs/STORAGE_ADAPTERS.md). |
| 🔀 **Conflict Resolution** | Last-Write-Wins (default), per-field merge (`fieldTimestamps`), or `'manual'` mode with `useSyncConflicts()`. |
| 📡 **Network Lifecycle** | Uses `@react-native-community/netinfo` with optional `pingUrl` reachability probing and `AppState` foreground/background awareness. |
| 🚄 **Priority Queue** | True `SyncPriority` ordering (`CRITICAL` > `MANUAL_SYNC` > `AUTO_SYNC`), event-driven `useSyncStatus()`, and exponential backoff with jitter. |
| 🔑 **Idempotency & Concurrency** | CSPRNG `idempotency_key` generation, push `batchSize` chunking, and mid-push local edit protection. |
| 📄 **Paginated Pull** | `pullFromRemotePaginated` with cycle protection and authoritative `serverTimestamp` checkpoints to prevent clock-skew data loss. |
| 👤 **Multi-User Isolation** | Checkpoints scoped per `userId` and automatic cancellation of pending tasks on account switch/logout. |
| 🔌 **Pluggable Logger** | Replace the default logger with your own (e.g. Sentry, Crashlytics) via `setLogger()`. |

---

## 📦 Installation

```bash
npm install @krishnavm/react-native-offline-sync @react-native-community/netinfo
```

*(Note: Since this library relies on the `@react-native-community/netinfo` native module, Expo users will need to create a development build).*

---

## 🚀 Quick Start (v2)

### 1. Define your Entity Sync Config

```tsx
import { EntitySyncConfig, SyncableRecord } from '@krishnavm/react-native-offline-sync';

interface Todo extends SyncableRecord {
  title: string;
  completed: boolean;
}

const todoConfig: EntitySyncConfig<Todo> = {
  entityName: 'todos',
  conflictStrategy: 'last-write-wins', // or 'field-level' | 'manual'
  batchSize: 50,

  // Local Database Operations (e.g. Expo SQLite, MMKV)
  getPendingRecords: async (userId) => localDb.getPendingTodos(userId),
  getLocalRecord: async (id, userId) => localDb.getTodo(id, userId),
  insertLocalRecord: async (data, userId) => localDb.insertTodo(data, userId),
  updateLocalRecord: async (id, data, userId) => localDb.updateTodo(id, data, userId),

  // Remote API Operations (e.g. REST, Supabase, Firebase)
  pushToRemote: async (records, userId) => {
    const success: string[] = [];
    const failed: string[] = [];
    const errors: Record<string, { status?: number; message?: string; retryAfterMs?: number }> = {};

    for (const record of records) {
      const res = await fetch(`https://api.example.com/todos/${record.id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': record.idempotency_key ?? '',
        },
        body: JSON.stringify(record),
      });
      if (res.ok) {
        success.push(record.id);
      } else {
        failed.push(record.id);
        errors[record.id] = { status: res.status, message: `HTTP ${res.status}` };
      }
    }
    return { success, failed, errors };
  },

  pullFromRemote: async (since, userId) => {
    const res = await fetch(`https://api.example.com/todos?updatedAfter=${since.toISOString()}`);
    return res.json(); // { records: Todo[], serverTimestamp: string } or Todo[]
  },
};
```

### 2. Initialize the Sync Engine & Provider

```tsx
import { SyncEngine, SyncProvider } from '@krishnavm/react-native-offline-sync';

const syncEngine = new SyncEngine([todoConfig], {
  storage: checkpointStorage, // MMKV or AsyncStorage StorageAdapter
  concurrency: 3,
});

export default function App() {
  return (
    <SyncProvider engine={syncEngine} userId="user-123" pingUrl="https://api.example.com/health">
      <YourApp />
    </SyncProvider>
  );
}
```

### 3. Use the React Hooks

```tsx
import {
  useSyncEngine,
  useSyncStatus,
  useSyncQueue,
  useIsConnected,
} from '@krishnavm/react-native-offline-sync';
import { View, Text, Button } from 'react-native';

export function SyncStatusWidget() {
  const isConnected = useIsConnected();
  const { isSyncing } = useSyncStatus();
  const { queueLength } = useSyncQueue();
  const { triggerSync } = useSyncEngine();

  return (
    <View>
      <Text>Network: {isConnected ? 'Online' : 'Offline'}</Text>
      <Text>Status: {isSyncing ? 'Syncing...' : 'Idle'} ({queueLength} pending)</Text>
      <Button title="Force Sync" onPress={() => triggerSync('manual')} />
    </View>
  );
}
```

---

## 📚 Guides

- [Storage Adapter Recipes](docs/STORAGE_ADAPTERS.md) — Expo SQLite, MMKV, AsyncStorage, and encryption responsibilities.
- [Backend Integration Guides](docs/BACKEND_GUIDES.md) — REST, Supabase, Firebase Firestore, and server requirements.
- [Troubleshooting Guide](docs/TROUBLESHOOTING.md) — Expo Dev Builds, clock skew, `401` refresh, and `./core` headless imports.

---

## 🔀 Conflict Resolution

Configure `conflictStrategy` per entity (`EntitySyncConfig.conflictStrategy`) or globally (`SyncEngineOptions.conflictStrategy`):
- `'last-write-wins'` *(default)* — compares `updatedAt` timestamps.
- `'field-level'` — merges per-field when both records carry `fieldTimestamps` (falls back to LWW otherwise).
- `'manual'` — stores the remote snapshot in `conflict_data` and marks `sync_status: 'conflict'` for UI resolution via `useSyncConflicts(engine)`.

---

## 🔄 Retry, Backoff & Recovery

Failed push attempts use **exponential backoff with jitter** (`retryConfig`), respect `429` `retryAfterMs`, pause on `401`/`403` auth errors, and fast-fail permanent `4xx` errors. Reset permanently failed records with:

```ts
await syncEngine.retryFailed(userId);
```

---

## 🤝 Migrating from v1

> ⚠️ **Breaking change in v2**: The `useOfflineSync` hook is **deprecated** and will **throw** if `addMutation()` is called. Migrate to `EntitySyncConfig` + `SyncEngine` as shown in the Quick Start above.

---

## 🤝 Support & Consulting

- **Community:** Open a [GitHub Issue](https://github.com/krishnavmk/react-native-offline-sync/issues) for bugs or questions.
- **Commercial Support:** Need custom storage adapters (SQLite/SQLCipher/WatermelonDB), backend integration (REST/Supabase/NestJS/FastAPI), or an offline-first architecture review? See [SUPPORT.md](SUPPORT.md).

---

## 📄 License

MIT © Krishna
