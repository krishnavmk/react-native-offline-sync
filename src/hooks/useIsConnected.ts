import { useNetInfo } from '@react-native-community/netinfo';

export function useIsConnected() {
  const netInfo = useNetInfo();
  return !!netInfo.isConnected && !!netInfo.isInternetReachable;
}
