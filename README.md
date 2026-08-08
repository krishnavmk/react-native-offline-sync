# @krishnavm/react-native-offline-sync 📡

> An **offline-first data synchronization library** for React Native & Expo. Automatically caches your data mutations when the device goes offline using `react-native-mmkv` and syncs them back to your server via a custom generic callback when the network is restored.

[![npm version](https://img.shields.io/npm/v/@krishnavm/react-native-offline-sync.svg)](https://www.npmjs.com/package/@krishnavm/react-native-offline-sync)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## ⚡ Core Features

| Feature | iOS | Android | Web |
|---|---|---|---|
| 🔄 **Backend Agnostic** | ✅ Yes | ✅ Yes | ✅ Yes |
| 🚀 **Storage Agnostic** | ✅ BYO Storage (e.g. MMKV) | ✅ BYO Storage (e.g. MMKV) | ✅ BYO Storage (e.g. MMKV) |
| 📡 **Automatic Network Detection** | ✅ `@react-native-community/netinfo` | ✅ `@react-native-community/netinfo` | ✅ `@react-native-community/netinfo` |
| ✨ **Optimistic UI Ready** | ✅ Seamless React Hooks | ✅ Seamless React Hooks | ✅ Seamless React Hooks |

---

## 📦 Installation

```bash
# 1. Install the core library and NetInfo (required for network detection)
npm install @krishnavm/react-native-offline-sync @react-native-community/netinfo

# 2. Install your preferred storage adapter (e.g., MMKV)
npm install react-native-mmkv

# For iOS, don't forget to pod install
cd ios && pod install
```

*(Note: Since this library relies on the `@react-native-community/netinfo` native module, and potentially others depending on your storage adapter, Expo users will need to create a development build via `npx expo run:ios` or `npx expo run:android`).*

---

## 🚀 Quick Start

### 1. Initialize the Sync Engine

Pass your custom sync function (e.g., an API call) to the `useOfflineSync` hook.

```tsx
import React from 'react';
import { View, Text, Button } from 'react-native';
import { useOfflineSync, useIsConnected, useSyncQueue } from '@krishnavm/react-native-offline-sync';
import { createMMKV } from 'react-native-mmkv';

const storage = createMMKV({ id: 'app.todos' });

// Your custom API call that hits your Node.js backend, Supabase, etc.
const myApiSync = async (mutations) => {
  for (const mutation of mutations) {
    switch (mutation.type) {
      case 'CREATE_ITEM':
        await fetch('/api/items', { method: 'POST', body: JSON.stringify(mutation.payload) });
        break;
      case 'UPDATE_ITEM':
        await fetch(`/api/items/${mutation.payload.id}`, { method: 'PUT', body: JSON.stringify(mutation.payload) });
        break;
      case 'DELETE_ITEM':
        await fetch(`/api/items/${mutation.payload.id}`, { method: 'DELETE' });
        break;
    }
  }
  return true; // Return true to clear the queue once processed
};

export default function App() {
  const { addMutation } = useOfflineSync(myApiSync, {
    storage: {
      getItem: (key) => storage.getString(key) || null,
      setItem: (key, value) => storage.set(key, value)
    }
  });
  const isConnected = useIsConnected(); // true or false
  const { queueLength } = useSyncQueue(); // Number of items waiting to sync
  
  const handleSaveData = (item) => {
    // 1. Update your UI optimistically here...
    
    // 2. Add to the offline queue (will sync instantly if online!)
    addMutation('CREATE_ITEM', item);
  };

  return (
    <View>
      <Text>{isConnected ? 'Online' : 'Offline'}</Text>
      <Text>Queue length: {queueLength}</Text>
      <Button title="Save" onPress={() => handleSaveData({ name: 'Krishna' })} />
    </View>
  );
}
```


---

## 🧠 How it works

1. **Online**: If the user has internet, `addMutation` instantly triggers your `syncFn` and clears the queue on success.
2. **Offline**: If the user loses internet, `addMutation` saves the payload into your configured storage adapter (e.g., `react-native-mmkv`'s blazing fast synchronous storage). 
3. **Reconnection**: The moment the device reconnects to Wi-Fi/Cellular, the Network Observer detects it, grabs the queued mutations, and automatically fires your `syncFn` to process the backlog!

---

## 🤝 Contributing

We welcome contributions! To get started:
1. Clone the repository.
2. Run `npm install` in the root to install dependencies.
3. Check out the [example app README](./example/README.md) for instructions on running the demo!

See the [CONTRIBUTING.md](CONTRIBUTING.md) for more details.

---

## 📄 License

MIT © Krishna
