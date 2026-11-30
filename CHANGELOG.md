# Changelog

All notable changes to `@krishnavm/react-native-offline-sync` are documented in this file.

## [2.1.1] - 2026-11-30

### Added
- Headless `./core` subpath export (`@krishnavm/react-native-offline-sync/core`) for Node, SSR, and worker environments without `react-native`.
- Optional `local_version` monotonic counter on `SyncableRecord` for same-millisecond mid-push concurrency detection.
- `docs/TROUBLESHOOTING.md` and `SUPPORT.md`.
- Unit tests for `SyncMediator` and `local_version` concurrency guard.

### Changed
- Updated `example/App.js` to use `syncRegistry.registerInvalidator`, `useSyncQueue`, and `serverTimestamp`.

## [2.1.0] - 2026-11-29

### Fixed
- **SyncEngine error propagation:** `pushPending()` and `pullLatest()` no longer swallow entity failures via `Promise.allSettled`; errors are reported to `syncObservability` and surfaced via `AggregateError`.
- **Multi-user isolation:** Scoped incremental pull checkpoints (`sync_last_time_<userId>_<entityName>`), passed `userId` to `pushToRemote` and local CRUD callbacks, and cancelled stale `SyncManager` tasks on account switch/unmount.
- **Clock-skew protection:** Incremental pull checkpoints now advance using `serverTimestamp` or the maximum pulled record `updatedAt` instead of client `Date.now()`.
- **Conflict strategy configuration:** Exposed `conflictStrategy` on `SyncEngineOptions` and `EntitySyncConfig`.
- **Manual conflict resolution:** Persisted conflicting remote snapshots in `conflict_data` and fixed `useSyncConflicts().resolveConflict(..., 'keep-remote')` to apply the remote record.
- **Mid-push concurrency protection:** Prevented local edits made while `pushToRemote` is in flight from being overwritten as `'synced'`.
- **ConflictResolver edge cases:** Added safe `NaN` timestamp parsing and avoided overwriting defined remote fields with `undefined` local fields.
- **Lifecycle & memory leaks:** Fixed `NetworkObserver` web `online`/`offline` listener removal, cleared `debounceTimer` in `stop()`, and memoized `SyncProvider` context values.
- **npm packaging:** Excluded `src/__tests__` and `src/__mocks__` from `lib/` via `tsconfig.build.json` and added `package.json` `exports`.

### Added
- True `SyncPriority` ordering and `subscribe()` events in `SyncManager` (removing 1s polling in `useSyncStatus`).
- Implemented `useSyncQueue()` hook.
- CSPRNG `generateIdempotencyKey()` (`crypto.randomUUID` / `crypto.getRandomValues`).
- Structured `PushResult.errors` handling (`401`/`403` auth pause, `429` `retryAfterMs`, permanent `4xx` fast-fail) and `SyncEngine.retryFailed()`.
- Push `batchSize` chunking, paginated pull cycle/max-page protection, and remote payload sanitization against malformed records and prototype pollution.
- Bounded `concurrency` worker pool in `SyncEngine` and `syncRegistry` invalidation wiring.
- Storage adapter recipes (`docs/STORAGE_ADAPTERS.md`), backend guides (`docs/BACKEND_GUIDES.md`), 100–100k benchmarks (`benchmarks/sync.bench.js`), and expanded test suite (72 tests, >90% core line coverage).

## [2.0.1] - 2026-08-10

- Initial v2 release with `EntitySyncConfig`, `SyncEngine`, `SyncProvider`, exponential backoff, idempotency keys, `fieldTimestamps` merge, and `pullFromRemotePaginated`.
