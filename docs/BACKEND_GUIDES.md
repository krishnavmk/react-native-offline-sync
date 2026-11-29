# Backend Integration Guides

The library is backend-agnostic. Your `pushToRemote` and `pullFromRemote` / `pullFromRemotePaginated` callbacks connect it to any API.

---

## Minimum Server Requirements

To guarantee reliable synchronization without duplicates or missed updates, your backend should provide:
1. **Idempotency:** Deduplicate mutations using `record.idempotency_key` (e.g. unique index or idempotency table with TTL).
2. **Authoritative Server Timestamps:** Return `serverTimestamp` on pull responses so checkpoints are immune to client clock skew.
3. **Soft Deletes (Tombstones):** Return deleted records with `isDeleted: true` (or `deleted_at`) during incremental pulls instead of hard-deleting rows immediately.
4. **Multi-User Authorization:** Enforce `userId` ownership from the authenticated token on the server (never trust client-supplied `userId` alone).

---

## 1. REST API Integration

```ts
import { EntitySyncConfig, PushResult, SyncableRecord } from '@krishnavm/react-native-offline-sync';

interface Todo extends SyncableRecord {
  title: string;
  completed: boolean;
}

export const restRemoteHandlers: Pick<
  EntitySyncConfig<Todo>,
  'pushToRemote' | 'pullFromRemotePaginated' | 'pullFromRemote'
> = {
  pushToRemote: async (records): Promise<PushResult> => {
    const success: string[] = [];
    const failed: string[] = [];
    const errors: PushResult['errors'] = {};

    for (const record of records) {
      const res = await fetch(`https://api.example.com/todos/${record.id}`, {
        method: record.isDeleted ? 'DELETE' : 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'Idempotency-Key': record.idempotency_key ?? '',
        },
        body: record.isDeleted ? undefined : JSON.stringify(record),
      });

      if (res.ok) {
        success.push(record.id);
      } else {
        failed.push(record.id);
        const retryAfterSec = Number(res.headers.get('Retry-After'));
        errors[record.id] = {
          status: res.status,
          message: `HTTP ${res.status}`,
          retryAfterMs: Number.isFinite(retryAfterSec) ? retryAfterSec * 1000 : undefined,
        };
      }
    }

    return { success, failed, errors };
  },

  pullFromRemote: async (since) => {
    const res = await fetch(`https://api.example.com/todos?updatedAfter=${since.toISOString()}`);
    if (!res.ok) throw new Error(`Pull failed: HTTP ${res.status}`);
    // Expected JSON: { records: Todo[], serverTimestamp: string }
    return res.json();
  },

  pullFromRemotePaginated: async (since, cursor) => {
    const params = new URLSearchParams({ updatedAfter: since.toISOString(), limit: '100' });
    if (cursor) params.set('cursor', cursor);
    const res = await fetch(`https://api.example.com/todos?${params.toString()}`);
    if (!res.ok) throw new Error(`Paginated pull failed: HTTP ${res.status}`);
    // Expected JSON: { records: Todo[], nextCursor?: string, serverTimestamp?: string }
    return res.json();
  },
};
```

---

## 2. Supabase (PostgREST) Integration

```ts
import { SupabaseClient } from '@supabase/supabase-js';
import { EntitySyncConfig, SyncableRecord } from '@krishnavm/react-native-offline-sync';

export function createSupabaseRemote<T extends SyncableRecord>(
  supabase: SupabaseClient,
  table: string
): Pick<EntitySyncConfig<T>, 'pushToRemote' | 'pullFromRemote' | 'pullFromRemotePaginated'> {
  return {
    pushToRemote: async (records, userId) => {
      const success: string[] = [];
      const failed: string[] = [];
      const errors: Record<string, { message: string; status?: number }> = {};

      for (const record of records) {
        const { error, status } = await supabase
          .from(table)
          .upsert({ ...record, user_id: userId }, { onConflict: 'id' });

        if (error) {
          failed.push(record.id);
          errors[record.id] = { message: error.message, status };
        } else {
          success.push(record.id);
        }
      }

      return { success, failed, errors };
    },

    pullFromRemote: async (since, userId) => {
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('user_id', userId)
        .gte('updated_at', since.toISOString())
        .order('updated_at', { ascending: true });

      if (error) throw error;
      return { records: (data ?? []) as T[], serverTimestamp: new Date().toISOString() };
    },

    pullFromRemotePaginated: async (since, cursor, userId) => {
      const pageSize = 100;
      const offset = cursor ? parseInt(cursor, 10) : 0;
      const { data, error } = await supabase
        .from(table)
        .select('*')
        .eq('user_id', userId)
        .gte('updated_at', since.toISOString())
        .order('updated_at', { ascending: true })
        .range(offset, offset + pageSize - 1);

      if (error) throw error;
      const records = (data ?? []) as T[];
      return {
        records,
        nextCursor: records.length === pageSize ? String(offset + pageSize) : undefined,
      };
    },
  };
}
```

---

## 3. Firebase Firestore Integration

When using Firestore with this library, use soft deletes (`isDeleted: true`) so incremental pulls can propagate deletions to other devices, and scope queries by `userId`.
