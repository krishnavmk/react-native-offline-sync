// Mock for @react-native-community/netinfo
export default {
  addEventListener: jest.fn(() => jest.fn()),
  fetch: jest.fn(() => Promise.resolve({ isConnected: true, isInternetReachable: true })),
};

export const useNetInfo = jest.fn(() => ({
  isConnected: true,
  isInternetReachable: true,
}));
