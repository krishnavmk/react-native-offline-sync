// Core
export * from './core/types';
export { ConflictResolver, ConflictStrategy, ConflictResult } from './core/ConflictResolver';
export { EntitySyncService } from './core/EntitySyncService';
export { SyncEngine, SyncEngineOptions } from './core/SyncEngine';
export { SyncManager, syncManager, SyncPriority, SyncTask } from './core/SyncManager';
export { NetworkObserver, NetworkObserverOptions } from './core/NetworkObserver';
export { SyncLifecycle, SyncLifecycleOptions } from './core/SyncLifecycle';
export { SyncMediator, SyncMediatorConfig } from './core/SyncMediator';
export { syncRegistry } from './core/SyncInvalidationRegistry';
export { syncObservability, SyncObserver } from './core/SyncObservability';
export { setLogger, setLogLevel, getLogger, SyncLogger, LogLevel } from './core/Logger';

// React
export { SyncProvider, SyncContext, useSyncEngine, SyncProviderProps } from './SyncProvider';
export { useIsConnected } from './hooks/useIsConnected';
export { useSyncStatus } from './hooks/useSyncStatus';
export { useSyncQueue } from './hooks/useSyncQueue';
export { useSyncConflicts, SyncConflict } from './hooks/useSyncConflicts';

// Compat (v1) — deprecated, throws at runtime
export { useOfflineSync, LegacySyncFn, LegacySyncOptions } from './compat/useOfflineSync';

