import { AppState, AppStateStatus, Platform } from 'react-native';

export interface SyncLifecycleOptions {
  onForeground: () => void;
  onBackground: () => void;
}

export class SyncLifecycle {
  private options: SyncLifecycleOptions;
  private currentAppState: AppStateStatus;
  private appStateSub?: any;

  constructor(options: SyncLifecycleOptions) {
    this.options = options;
    this.currentAppState = AppState.currentState;
  }

  start() {
    this.appStateSub = AppState.addEventListener('change', this.handleAppStateChange);

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  stop() {
    if (this.appStateSub) {
      this.appStateSub.remove();
    }
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }
  }

  private handleAppStateChange = (nextAppState: AppStateStatus) => {
    if (
      this.currentAppState.match(/inactive|background/) &&
      nextAppState === 'active'
    ) {
      this.options.onForeground();
    } else if (
      this.currentAppState === 'active' &&
      nextAppState.match(/inactive|background/)
    ) {
      this.options.onBackground();
    }
    this.currentAppState = nextAppState;
  };

  private handleVisibilityChange = () => {
    if (document.visibilityState === 'visible') {
      this.options.onForeground();
    } else {
      this.options.onBackground();
    }
  };
}
