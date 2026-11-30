# Troubleshooting Guide

## 1. Expo Go Fails to Load `@react-native-community/netinfo`
`@react-native-community/netinfo` is a native module not bundled in Expo Go. Use an **Expo Development Build**:
```bash
npx expo run:ios
# or
npx expo run:android
```

## 2. Duplicate Writes or Missed Pulls (Clock Skew)
- **Duplicate writes on retry:** Ensure your backend deduplicates mutations using `record.idempotency_key` (sent on every push).
- **Missed pull updates:** Return `serverTimestamp` from `pullFromRemote` / `pullFromRemotePaginated` so checkpoints do not rely on the mobile device's local clock. Use `>=` (inclusive) on `updatedAfter` server queries.

## 3. Mid-Push Local Edits Marked as `'synced'`
`EntitySyncService` checks whether `updatedAt` or `local_version` changed while `pushToRemote` was in flight. Always bump `updatedAt = new Date().toISOString()` (and/or increment `local_version`) whenever a local mutation occurs.

## 4. Handling `401` / `403` Auth Expiry
When `pushToRemote` returns `errors[id] = { status: 401 }` (or `403`), the engine pauses immediately without burning `retry_count` toward `'failed'`. Refresh your auth token and call `triggerSync('manual')` (or `engine.sync(userId)`).

## 5. Monorepo / Example Metro Version Mismatch
If you develop in a monorepo where root `node_modules` has a different `react` or `react-native` version than your app, configure `resolver.blockList` and `resolver.extraNodeModules` in `metro.config.js` (see `example/metro.config.js`).

## 6. Headless Node / SSR / Worker Usage
Import the pure-JS core subpath without pulling in `react-native`:
```ts
import { SyncEngine } from '@krishnavm/react-native-offline-sync/core';
```
