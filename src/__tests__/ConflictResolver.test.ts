import { ConflictResolver, ConflictResult } from '../core/ConflictResolver';
import { SyncableRecord } from '../core/types';

interface TestRecord extends SyncableRecord {
  title: string;
  description: string;
  priority: number;
}

function makeRecord(overrides: Partial<TestRecord> = {}): TestRecord {
  return {
    id: 'rec-1',
    title: 'Original',
    description: 'A description',
    priority: 1,
    updatedAt: '2024-01-01T00:00:00Z',
    sync_status: 'pending',
    retry_count: 0,
    last_error: null,
    ...overrides,
  };
}

describe('ConflictResolver', () => {
  describe('last-write-wins', () => {
    it('should pick local when local is newer', () => {
      const local = makeRecord({ updatedAt: '2024-06-01T00:00:00Z', title: 'Local Title' });
      const remote = makeRecord({ updatedAt: '2024-01-01T00:00:00Z', title: 'Remote Title' });

      const result = ConflictResolver.resolve(local, remote, 'last-write-wins');

      expect(result.merged).toBe(local);
      expect(result.localWins.length).toBeGreaterThan(0);
      expect(result.remoteWins).toEqual([]);
      expect(result.unresolved).toEqual([]);
    });

    it('should pick remote when remote is newer', () => {
      const local = makeRecord({ updatedAt: '2024-01-01T00:00:00Z', title: 'Local Title' });
      const remote = makeRecord({ updatedAt: '2024-06-01T00:00:00Z', title: 'Remote Title' });

      const result = ConflictResolver.resolve(local, remote, 'last-write-wins');

      expect(result.merged).toBe(remote);
      expect(result.localWins).toEqual([]);
      expect(result.remoteWins.length).toBeGreaterThan(0);
    });

    it('should pick local when timestamps are equal', () => {
      const local = makeRecord({ title: 'Local Title' });
      const remote = makeRecord({ title: 'Remote Title' });

      const result = ConflictResolver.resolve(local, remote, 'last-write-wins');

      expect(result.merged).toBe(local);
    });
  });

  describe('field-level with fieldTimestamps', () => {
    it('should merge per-field when both have fieldTimestamps', () => {
      const local = makeRecord({
        title: 'Local Title',
        description: 'Local Desc',
        priority: 3,
        fieldTimestamps: {
          title: '2024-06-01T00:00:00Z',       // local title is newer
          description: '2024-01-01T00:00:00Z',  // local desc is older
          priority: '2024-06-01T00:00:00Z',     // local priority is newer
        },
      });

      const remote = makeRecord({
        title: 'Remote Title',
        description: 'Remote Desc',
        priority: 1,
        fieldTimestamps: {
          title: '2024-01-01T00:00:00Z',       // remote title is older
          description: '2024-06-01T00:00:00Z',  // remote desc is newer
          priority: '2024-01-01T00:00:00Z',     // remote priority is older
        },
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');

      expect(result.merged.title).toBe('Local Title');
      expect(result.merged.description).toBe('Remote Desc');
      expect(result.merged.priority).toBe(3);
      expect(result.localWins).toContain('title');
      expect(result.localWins).toContain('priority');
      expect(result.remoteWins).toContain('description');
      expect(result.unresolved).toEqual([]);
    });

    it('should preserve merged fieldTimestamps', () => {
      const local = makeRecord({
        title: 'Local Title',
        fieldTimestamps: { title: '2024-06-01T00:00:00Z' },
      });

      const remote = makeRecord({
        title: 'Remote Title',
        fieldTimestamps: { title: '2024-01-01T00:00:00Z' },
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');

      expect(result.merged.fieldTimestamps).toBeDefined();
      expect(result.merged.fieldTimestamps!.title).toBe('2024-06-01T00:00:00Z');
    });

    it('should handle fields present in only one record', () => {
      const local = makeRecord({
        title: 'Local Title',
        fieldTimestamps: {
          title: '2024-06-01T00:00:00Z',
        },
      });

      const remote = makeRecord({
        title: 'Remote Title',
        description: 'Remote Only Desc',
        fieldTimestamps: {
          title: '2024-01-01T00:00:00Z',
          description: '2024-06-01T00:00:00Z',
        },
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');

      // Local title wins (newer timestamp)
      expect(result.merged.title).toBe('Local Title');
    });
  });

  describe('field-level without fieldTimestamps (degraded LWW)', () => {
    it('should fall back to record-level LWW when fieldTimestamps are missing', () => {
      const local = makeRecord({
        updatedAt: '2024-06-01T00:00:00Z',
        title: 'Local Title',
      });
      const remote = makeRecord({
        updatedAt: '2024-01-01T00:00:00Z',
        title: 'Remote Title',
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');

      // Should degrade to LWW — local is newer, so local wins entirely
      expect(result.merged).toBe(local);
      expect(result.localWins.length).toBeGreaterThan(0);
    });

    it('should fall back when only one side has fieldTimestamps', () => {
      const local = makeRecord({
        updatedAt: '2024-01-01T00:00:00Z',
        title: 'Local Title',
        fieldTimestamps: { title: '2024-06-01T00:00:00Z' },
      });
      const remote = makeRecord({
        updatedAt: '2024-06-01T00:00:00Z',
        title: 'Remote Title',
        // no fieldTimestamps
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');

      // Should degrade to LWW — remote updatedAt is newer
      expect(result.merged).toBe(remote);
    });
  });

  describe('manual', () => {
    it('should return all fields as unresolved', () => {
      const local = makeRecord({ title: 'Local Title' });
      const remote = makeRecord({ title: 'Remote Title' });

      const result = ConflictResolver.resolve(local, remote, 'manual');

      expect(result.merged).toBe(local);
      expect(result.localWins).toEqual([]);
      expect(result.remoteWins).toEqual([]);
      expect(result.unresolved.length).toBeGreaterThan(0);
      expect(result.unresolved).toContain('title');
    });
  });

  describe('defaults', () => {
    it('should use last-write-wins when no strategy is specified', () => {
      const local = makeRecord({ updatedAt: '2024-06-01T00:00:00Z' });
      const remote = makeRecord({ updatedAt: '2024-01-01T00:00:00Z' });

      const result = ConflictResolver.resolve(local, remote);

      expect(result.merged).toBe(local);
    });
  });

  describe('Phase 2 edge cases (T-202)', () => {
    it('should handle invalid updatedAt strings safely without NaN bias', () => {
      const local = makeRecord({ updatedAt: 'not-a-date', title: 'Local' });
      const remote = makeRecord({ updatedAt: '2024-01-01T00:00:00Z', title: 'Remote' });

      const result = ConflictResolver.resolve(local, remote, 'last-write-wins');
      expect(result.merged).toBe(remote);
    });

    it('should not overwrite defined remote fields with undefined local fields when local lacks fieldTimestamp', () => {
      const local = makeRecord({
        title: 'Local Title',
        description: undefined as any,
        fieldTimestamps: { title: '2024-06-01T00:00:00Z' },
      });
      const remote = makeRecord({
        title: 'Remote Title',
        description: 'Remote Desc',
        fieldTimestamps: { title: '2024-01-01T00:00:00Z', description: '2024-02-01T00:00:00Z' },
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');
      expect(result.merged.title).toBe('Local Title');
      expect(result.merged.description).toBe('Remote Desc');
    });

    it('should preserve local-only defined field when remote field is undefined without fieldTimestamp', () => {
      const local = makeRecord({
        title: 'Local Title',
        description: 'Local Only',
        fieldTimestamps: { title: '2024-06-01T00:00:00Z', description: '2024-02-01T00:00:00Z' },
      });
      const remote = makeRecord({
        title: 'Remote Title',
        description: undefined as any,
        fieldTimestamps: { title: '2024-01-01T00:00:00Z' },
      });

      const result = ConflictResolver.resolve(local, remote, 'field-level');
      expect(result.merged.description).toBe('Local Only');
    });
  });
});
