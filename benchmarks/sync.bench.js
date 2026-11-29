const { performance } = require('perf_hooks');
const { SyncEngine } = require('../lib/core/SyncEngine');

function makeRecords(count) {
  const now = new Date().toISOString();
  return Array.from({ length: count }, (_, i) => ({
    id: `rec-${i}`,
    title: `Record ${i}`,
    payload: 'x'.repeat(128),
    updatedAt: now,
    sync_status: 'pending',
    retry_count: 0,
    idempotency_key: `key-${i}`,
  }));
}

async function runBenchmark(count) {
  const store = new Map();
  for (const r of makeRecords(count)) {
    store.set(r.id, r);
  }

  const config = {
    entityName: 'bench',
    batchSize: 500,
    getPendingRecords: async () => Array.from(store.values()).filter((r) => r.sync_status === 'pending'),
    getLocalRecord: async (id) => store.get(id) || null,
    insertLocalRecord: async (data) => { store.set(data.id, data); },
    updateLocalRecord: async (id, data) => {
      const cur = store.get(id);
      if (cur) store.set(id, { ...cur, ...data });
    },
    pushToRemote: async (recs) => ({ success: recs.map((r) => r.id), failed: [] }),
    pullFromRemote: async () => [],
  };

  const engine = new SyncEngine([config]);
  const memBefore = process.memoryUsage().heapUsed;
  const t0 = performance.now();
  await engine.pushPending('bench-user');
  const durationMs = performance.now() - t0;
  const memDeltaMB = (process.memoryUsage().heapUsed - memBefore) / (1024 * 1024);

  return { count, durationMs: Math.round(durationMs), memDeltaMB: Number(memDeltaMB.toFixed(2)) };
}

(async () => {
  const results = [];
  for (const n of [100, 1000, 10000, 100000]) {
    results.push(await runBenchmark(n));
  }
  console.table(results);
})();
