# Offline Sync Example App

This is a sample React Native Expo application that demonstrates how to integrate and use the `@krishnavm/react-native-offline-sync` library.

## Features Demonstrated

- **Offline Queueing**: Turn off your Wi-Fi/Cellular data and try adding tasks. They will instantly be added to the queue via `react-native-mmkv` and reflected in the UI.
- **Auto-Sync**: Turn your Wi-Fi/Cellular data back on. The app detects the connection and automatically processes the queued tasks.
- **Optimistic UI**: The app updates immediately, showing tasks as 'pending' (⏳) until they are confirmed 'synced' (✅) by the mock backend.

## How to Run

1. **Install Dependencies**:
   ```bash
   # From the repository root
   npm install

   # Then navigate to the example directory
   cd example
   npm install
   ```

2. **Run the App**:
   Because the library relies on native modules (`react-native-mmkv` and `@react-native-community/netinfo`), you cannot use Expo Go. You must run a development build:

   ```bash
   # For iOS
   npx expo run:ios

   # For Android
   npx expo run:android
   ```

3. **Test Offline Capabilities**:
   - Add a few tasks while connected. They should turn green (synced) almost instantly.
   - Disable internet access on your simulator or device.
   - Add more tasks. You will see the network banner change to "Offline" and the items queue up.
   - Re-enable internet access. Watch the banner change to "Online" and the queue automatically drain as the items sync.
