import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef } from 'react';
import { SyncEngine } from './core/SyncEngine';
import { NetworkObserver } from './core/NetworkObserver';
import { SyncLifecycle } from './core/SyncLifecycle';
import { syncManager, SyncPriority } from './core/SyncManager';

interface SyncContextValue {
  engine: SyncEngine;
  userId?: string;
  triggerSync: (reason: string) => void;
}

export const SyncContext = createContext<SyncContextValue | null>(null);

export interface SyncProviderProps {
  engine: SyncEngine;
  userId?: string;
  /** Optional URL used by NetworkObserver to verify internet reachability (HEAD request). */
  pingUrl?: string;
  children: React.ReactNode;
}

export function SyncProvider({ engine, userId, pingUrl, children }: SyncProviderProps) {
  const activeUserIdRef = useRef<string | undefined>(userId);
  activeUserIdRef.current = userId;

  useEffect(() => {
    const effectUserId = userId;

    const networkObserver = new NetworkObserver({
      pingUrl,
      onOnline: () => {
        if (effectUserId && activeUserIdRef.current === effectUserId) {
          syncManager.enqueue({
            id: `network_reconnect_${Date.now()}`,
            priority: SyncPriority.AUTO_SYNC,
            execute: async () => {
              if (activeUserIdRef.current !== effectUserId) return;
              await engine.sync(effectUserId, { reason: 'reconnect' });
            }
          });
        }
      },
      onOffline: () => {}
    });

    const lifecycle = new SyncLifecycle({
      onForeground: () => {
        if (effectUserId && activeUserIdRef.current === effectUserId) {
          syncManager.enqueue({
            id: `app_foreground_${Date.now()}`,
            priority: SyncPriority.AUTO_SYNC,
            execute: async () => {
              if (activeUserIdRef.current !== effectUserId) return;
              await engine.sync(effectUserId, { reason: 'background' });
            }
          });
        }
      },
      onBackground: () => {}
    });

    networkObserver.start();
    lifecycle.start();

    return () => {
      syncManager.cancelPending();
      networkObserver.stop();
      lifecycle.stop();
    };
  }, [engine, userId, pingUrl]);

  const triggerSync = useCallback((reason: string) => {
    const currentUserId = activeUserIdRef.current;
    if (currentUserId) {
      syncManager.enqueue({
        id: `manual_trigger_${Date.now()}`,
        priority: SyncPriority.MANUAL_SYNC,
        execute: async () => {
          if (activeUserIdRef.current !== currentUserId) return;
          await engine.sync(currentUserId, { reason });
        }
      });
    }
  }, [engine]);

  const contextValue = useMemo(
    () => ({ engine, userId, triggerSync }),
    [engine, userId, triggerSync]
  );

  return (
    <SyncContext.Provider value={contextValue}>
      {children}
    </SyncContext.Provider>
  );
}

export function useSyncEngine() {
  const context = useContext(SyncContext);
  if (!context) {
    throw new Error('useSyncEngine must be used within a SyncProvider');
  }
  return context;
}
