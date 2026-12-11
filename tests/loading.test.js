import test from 'node:test';
import assert from 'node:assert/strict';
import { cacheKey } from '../src/queryCache.js';
import { fetchAll } from '../src/fetchAll.js';

test('cacheKey: only database reads are cached, never app_state or writes', () => {
  const url = 'https://x.supabase.co/rest/v1/bank_transaktioner?select=*';
  assert.ok(cacheKey(url, { method: 'GET', headers: { Range: '0-999' } }).includes('0-999'));
  assert.notEqual(cacheKey(url, { headers: { Range: '0-999' } }), cacheKey(url, { headers: { Range: '1000-1999' } }));
  assert.equal(cacheKey(url, { method: 'POST' }), null);
  assert.equal(cacheKey('https://x.supabase.co/rest/v1/app_state?select=state', {}), null);
  assert.equal(cacheKey('https://x.supabase.co/auth/v1/token', {}), null);
  assert.equal(cacheKey('https://x.supabase.co/storage/v1/object/a', {}), null);
});

// A tiny query builder over an array, enough for fetchAll.
function fakeClient(rows, { count = true } = {}) {
  const calls = [];
  return {
    calls,
    from: () => {
      const q = {
        withCount: false,
        select(_cols, opts) {
          q.withCount = Boolean(opts?.count) && count;
          return q;
        },
        order: () => q,
        range(a, b) {
          calls.push([a, b]);
          return Promise.resolve({ data: rows.slice(a, b + 1), error: null, count: q.withCount ? rows.length : null });
        },
      };
      return q;
    },
  };
}

test('fetchAll: reads every page, the rest at once when the count is known', async () => {
  const rows = Array.from({ length: 2500 }, (_, i) => ({ i }));
  const sb = fakeClient(rows);
  const { data, error } = await fetchAll(sb, 't', '*', (q) => q, 1000);
  assert.equal(error, null);
  assert.deepEqual(data.map((r) => r.i), rows.map((r) => r.i));
  assert.deepEqual(sb.calls, [[0, 999], [1000, 1999], [2000, 2999]]);
});

test('fetchAll: without a count it pages on one by one', async () => {
  const rows = Array.from({ length: 2000 }, (_, i) => ({ i }));
  const { data } = await fetchAll(fakeClient(rows, { count: false }), 't', '*', (q) => q, 1000);
  assert.equal(data.length, 2000);
  const few = await fetchAll(fakeClient(rows.slice(0, 5)), 't', '*', (q) => q, 1000);
  assert.equal(few.data.length, 5);
});
