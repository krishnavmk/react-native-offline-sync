# @krishnavm/react-native-offline-sync 📡

> An **offline-first data synchronization library** for React Native & Expo. Automatically caches your data mutations when the device goes offline using `react-native-mmkv` and syncs them back to your server via a custom generic callback when the network is restored.

[![npm version](https://img.shields.io/npm/v/@krishnavm/react-native-offline-sync.svg)](https://www.npmjs.com/package/@krishnavm/react-native-offline-sync)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## ⚡ Core Features

| Feature | iOS | Android |
|---|---|---|
| 🔄 **Backend Agnostic** | ✅ Works with Node.js, Supabase, Firebase, etc. | ✅ Works with Node.js, Supabase, Firebase, etc. |
| 🚀 **Zero Config Offline Queue** | ✅ Powered by `react-native-mmkv` | ✅ Powered by `react-native-mmkv` |
| 📡 **Automatic Network Detection** | ✅ Powered by `@react-native-community/netinfo` | ✅ Powered by `@react-native-community/netinfo` |
| ✨ **Optimistic UI Ready** | ✅ Seamless React Hooks | ✅ Seamless React Hooks |

---

## 📦 Installation

```bash
# npm
npm install @krishnavm/react-native-offline-sync react-native-mmkv @react-native-community/netinfo @tanstack/react-query

# yarn
yarn add @krishnavm/react-native-offline-sync react-native-mmkv @react-native-community/netinfo @tanstack/react-query

# iOS pod install
cd ios && pod install
```

*(Note: Since this library relies on native modules (`mmkv` and `netinfo`), if you are using Expo, you will need to create a development build via `npx expo run:ios` or `npx expo run:android`).*

---

## 🚀 Quick Start

### 1. Initialize the Sync Engine

Pass your custom sync function (e.g., an API call) to the `useOfflineSync` hook.

```tsx
import React from 'react';
import { View, Text, Button } from 'react-native';
import { useOfflineSync, useIsConnected, useSyncQueue } from '@krishnavm/react-native-offline-sync';

// Your custom API call that hits your Node.js backend, Supabase, etc.
const myApiSync = async (mutations) => {
  try {
    const response = await fetch('https://api.mybackend.com/sync', {
      method: 'POST',
      body: JSON.stringify({ mutations }),
    });
    return response.ok; // Return true to clear the queue
  } catch (error) {
    return false; // Return false to keep mutations in the queue for later
  }
};

export default function App() {
  // You can also pass optional config: useOfflineSync(myApiSync, { retry: 3 })
  const { addMutation } = useOfflineSync(myApiSync);
  const isConnected = useIsConnected(); // true or false
  const pendingItems = useSyncQueue(); // Number of items waiting to sync
  
  const handleSaveData = (data) => {
    // 1. Update your UI optimistically here...
    
    // 2. Add to the offline queue (will sync instantly if online!)
    addMutation('CREATE_USER', data);
  };

  return (
    <View>
      <Text>{isConnected ? 'Online' : 'Offline'}</Text>
      <Text>Queue length: {pendingItems}</Text>
      <Button title="Save" onPress={() => handleSaveData({ name: 'Krishna' })} />
    </View>
  );
}
```

---

## 🧠 How it works

1. **Online**: If the user has internet, `addMutation` instantly triggers your `syncFn` and clears the queue on success.
2. **Offline**: If the user loses internet, `addMutation` saves the payload into `react-native-mmkv`'s blazing fast synchronous storage. 
3. **Reconnection**: The moment the device reconnects to Wi-Fi/Cellular, the Network Observer detects it, grabs the queued mutations, and automatically fires your `syncFn` to process the backlog!

---

## 🤝 Contributing

We welcome contributions! To get started:
1. Clone the repository.
2. Run `npm install` in the root to install dependencies.
3. Run `cd example && npm install` to install example app dependencies.
4. Use `npx expo run:ios` or `npx expo run:android` in the example folder to test your changes.

See the [CONTRIBUTING.md](CONTRIBUTING.md) for more details.

---

## 📄 License

MIT © Krishna
