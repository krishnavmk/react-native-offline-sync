# @krishnavm/react-native-offline-sync 📡

> An **offline-first data synchronization library** for React Native & Expo. Automatically caches your data mutations when the device goes offline using any storage adapter and syncs them back to your server with field-level conflict resolution when the network is restored.

[![npm version](https://img.shields.io/npm/v/@krishnavm/react-native-offline-sync.svg)](https://www.npmjs.com/package/@krishnavm/react-native-offline-sync)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## ⚡ Core Features (v2)

| Feature | Details |
|---|---|
| 🔄 **Backend Agnostic** | Provide your own `pushToRemote` and `pullFromRemote` callbacks. Use with REST, Supabase, Firebase, GraphQL, etc. |
| 🚀 **Storage Agnostic** | Bring your own local storage (e.g. SQLite, MMKV, WatermelonDB). |
| 🔀 **Conflict Resolution** | Field-level merge or Last-Write-Wins out of the box. |
| 📡 **Network Lifecycle** | Uses `@react-native-community/netinfo` with reachability probing and AppState foreground/background awareness. |
| 🚄 **Priority Queue** | Debounced auto-sync, critical manual sync, and exponential backoff for failed retries. |

---

## 📦 Installation

```bash
npm install @krishnavm/react-native-offline-sync @react-native-community/netinfo
```

*(Note: Since this library relies on the `@react-native-community/netinfo` native module, Expo users will need to create a development build).*

---

## 🚀 Quick Start (v2)

### 1. Define your Entity Sync Config

The engine is built around typed entities. Define how to read/write locally, and how to push/pull remotely.

```tsx
import { EntitySyncConfig, SyncableRecord } from '@krishnavm/react-native-offline-sync';

interface Todo extends SyncableRecord {
  title: string;
  completed: boolean;
}

const todoConfig: EntitySyncConfig<Todo> = {
  entityName: 'todos',
  
  // Local Database Operations (e.g. SQLite, MMKV)
  getPendingRecords: async () => localDb.getPendingTodos(),
  getLocalRecord: async (id) => localDb.getTodo(id),
  insertLocalRecord: async (data) => localDb.insertTodo(data),
  updateLocalRecord: async (id, data) => localDb.updateTodo(id, data),
  
  // Remote API Operations (e.g. REST, Supabase, Firebase)
  pushToRemote: async (records) => {
    const success = [];
    const failed = [];
    for (const record of records) {
      try {
        await api.post('/todos', record);
        success.push(record.id);
      } catch {
        failed.push(record.id);
      }
    }
    return { success, failed };
  },
  
  pullFromRemote: async (since, userId) => {
    return await api.get(`/todos?updatedAfter=${since.toISOString()}`);
  }
};
```

### 2. Initialize the Sync Engine & Provider

```tsx
import { SyncEngine, SyncProvider } from '@krishnavm/react-native-offline-sync';

const syncEngine = new SyncEngine([todoConfig]);

export default function App() {
  return (
    <SyncProvider engine={syncEngine} userId="user-123">
      <YourApp />
    </SyncProvider>
  );
}
```

### 3. Use the React Hooks

```tsx
import { useSyncEngine, useSyncStatus, useIsConnected } from '@krishnavm/react-native-offline-sync';
import { View, Text, Button } from 'react-native';

export function SyncStatusWidget() {
  const isConnected = useIsConnected();
  const { isSyncing } = useSyncStatus();
  const { triggerSync } = useSyncEngine();

  return (
    <View>
      <Text>Network: {isConnected ? 'Online' : 'Offline'}</Text>
      <Text>Status: {isSyncing ? 'Syncing...' : 'Idle'}</Text>
      <Button title="Force Sync" onPress={() => triggerSync('manual')} />
    </View>
  );
}
```

---

## 🤝 Migrating from v1

If you are migrating from v1, you can still use the legacy `useOfflineSync` hook, which wraps the new engine under the hood:

```tsx
import { useOfflineSync } from '@krishnavm/react-native-offline-sync';

const { addMutation } = useOfflineSync(async (mutations) => {
  // your old sync logic
}, { storage: myStorageAdapter });
```

However, we strongly recommend migrating to the v2 `EntitySyncConfig` pattern for full conflict resolution and retry support!

---

## 📄 License

MIT © Krishna
