import { SyncableRecord } from './types';

export type ConflictStrategy = 'last-write-wins' | 'field-level' | 'manual';

export interface ConflictResult<T> {
  merged: T;
  localWins: string[];
  remoteWins: string[];
  unresolved: string[];
}

export class ConflictResolver {
  /**
   * Resolves a conflict between a local record and a remote record.
   * If last-write-wins is used, it simply compares the `updatedAt` timestamps.
   * If field-level is used, it attempts to merge field by field.
   */
  static resolve<T extends SyncableRecord>(
    local: T,
    remote: T,
    strategy: ConflictStrategy = 'last-write-wins'
  ): ConflictResult<T> {
    if (strategy === 'manual') {
      return { merged: local, localWins: [], remoteWins: [], unresolved: Object.keys(local) };
    }

    const localTime = new Date(local.updatedAt || 0).getTime();
    const remoteTime = new Date(remote.updatedAt || 0).getTime();

    if (strategy === 'last-write-wins') {
      if (localTime >= remoteTime) {
        return { merged: local, localWins: Object.keys(local), remoteWins: [], unresolved: [] };
      } else {
        return { merged: remote, localWins: [], remoteWins: Object.keys(remote), unresolved: [] };
      }
    }

    // Field-level merge
    const merged: any = { ...remote, ...local };
    const localWins: string[] = [];
    const remoteWins: string[] = [];
    const unresolved: string[] = [];

    // Since we don't track per-field timestamps in this simple version, 
    // we use the record's updatedAt to decide which side "wins" the field if they differ.
    // In a real CRDT or per-field tracker, we'd check timestamps per field.
    // For now, if the values differ, the newer record's field wins.
    const keys = new Set([...Object.keys(local), ...Object.keys(remote)]);

    keys.forEach((key) => {
      const localVal = (local as any)[key];
      const remoteVal = (remote as any)[key];

      if (localVal === remoteVal) {
        // No conflict
        merged[key] = localVal;
      } else {
        if (localTime >= remoteTime) {
          merged[key] = localVal;
          localWins.push(key as string);
        } else {
          merged[key] = remoteVal;
          remoteWins.push(key as string);
        }
      }
    });

    return { merged, localWins, remoteWins, unresolved };
  }
}
