import { syncObservability } from '../core/SyncObservability';
import { syncRegistry } from '../core/SyncInvalidationRegistry';
import { setLogger, setLogLevel, getLogger, SyncLogger } from '../core/Logger';
import { NetworkObserver } from '../core/NetworkObserver';
import { SyncLifecycle } from '../core/SyncLifecycle';
import { SyncMediator } from '../core/SyncMediator';
import NetInfo from '@react-native-community/netinfo';
import { AppState } from 'react-native';

describe('Core Subsystems', () => {
  describe('Logger', () => {
    afterEach(() => {
      setLogLevel('warn');
    });

    it('should allow replacing and restoring custom logger', () => {
      const original = getLogger();
      const custom: SyncLogger = {
        debug: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn(),
      };

      setLogger(custom);
      expect(getLogger()).toBe(custom);
      getLogger().info('hello');
      expect(custom.info).toHaveBeenCalledWith('hello');

      setLogger(original);
      setLogLevel('debug');
      getLogger().debug('dbg');
      getLogger().info('inf');
    });
  });

  describe('SyncObservability', () => {
    it('should forward complete, error, and conflict events to observer', () => {
      const observer = {
        onSyncComplete: jest.fn(),
        onSyncError: jest.fn(),
        onConflictDetected: jest.fn(),
      };
      syncObservability.setObserver(observer);

      syncObservability.reportComplete(5, 120);
      expect(observer.onSyncComplete).toHaveBeenCalledWith(5, 120);

      const err = new Error('boom');
      syncObservability.reportError('push', err, { entityName: 'todos' });
      expect(observer.onSyncError).toHaveBeenCalledWith('push', err, { entityName: 'todos' });

      syncObservability.reportConflict('todos', ['title']);
      expect(observer.onConflictDetected).toHaveBeenCalledWith('todos', ['title']);

      syncObservability.setObserver({});
    });
  });

  describe('SyncInvalidationRegistry', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should debounce invalidations and flush suppressed entities', () => {
      const reload = jest.fn();
      const unsub = syncRegistry.registerInvalidator('todos', reload);

      syncRegistry.setSuppressInvalidations(true);
      syncRegistry.invalidateEntity('todos');
      jest.advanceTimersByTime(500);
      expect(reload).not.toHaveBeenCalled();

      syncRegistry.setSuppressInvalidations(false);
      jest.advanceTimersByTime(300);
      expect(reload).toHaveBeenCalledTimes(1);

      unsub();
      syncRegistry.invalidateEntity('todos');
      jest.advanceTimersByTime(300);
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });

  describe('NetworkObserver', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should notify onOnline after debounce and clean up on stop()', async () => {
      const onOnline = jest.fn();
      const onOffline = jest.fn();
      const unsubMock = jest.fn();
      (NetInfo.addEventListener as jest.Mock).mockReturnValueOnce(unsubMock);
      (NetInfo.fetch as jest.Mock).mockResolvedValueOnce({
        isConnected: true,
        isInternetReachable: true,
      });

      const observer = new NetworkObserver({ onOnline, onOffline });
      observer.start();
      await Promise.resolve();
      jest.advanceTimersByTime(1000);

      expect(onOnline).toHaveBeenCalledTimes(1);
      expect(observer.isCurrentlyOnline).toBe(true);

      observer.stop();
      expect(unsubMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('SyncLifecycle', () => {
    it('should trigger onForeground and onBackground on AppState transitions', () => {
      let handler: ((state: string) => void) | undefined;
      const removeMock = jest.fn();
      (AppState.addEventListener as jest.Mock).mockImplementationOnce((_evt: string, cb: any) => {
        handler = cb;
        return { remove: removeMock };
      });

      const onForeground = jest.fn();
      const onBackground = jest.fn();
      const lifecycle = new SyncLifecycle({ onForeground, onBackground });
      lifecycle.start();

      handler?.('background');
      expect(onBackground).toHaveBeenCalledTimes(1);

      handler?.('active');
      expect(onForeground).toHaveBeenCalledTimes(1);

      lifecycle.stop();
      expect(removeMock).toHaveBeenCalledTimes(1);
    });
  });

  describe('SyncMediator', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });

    afterEach(() => {
      jest.useRealTimers();
    });

    it('should coordinate auth login/logout, manual triggers, and destroy cleanup', () => {
      let authCb: ((uid: string | null) => void) | undefined;
      const unsub = jest.fn();
      const onSyncNeeded = jest.fn();
      const onSyncStop = jest.fn();

      const mediator = new SyncMediator({
        onSyncNeeded,
        onSyncStop,
        subscribeAuth: (cb) => {
          authCb = cb;
          return unsub;
        },
      });

      mediator.init();
      mediator.init(); // idempotent

      authCb?.('user-1');
      jest.advanceTimersByTime(0);
      expect(onSyncNeeded).toHaveBeenCalledWith('user-1', 'manual');

      mediator.triggerSync('auto');
      expect(onSyncNeeded).toHaveBeenCalledWith('user-1', 'auto');

      authCb?.(null);
      expect(onSyncStop).toHaveBeenCalledTimes(1);

      mediator.stopSync();
      expect(onSyncStop).toHaveBeenCalledTimes(2);

      mediator.destroy();
      expect(unsub).toHaveBeenCalledTimes(1);
    });
  });
});
