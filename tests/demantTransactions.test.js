import test from 'node:test';
import assert from 'node:assert/strict';
import {
  addTrades,
  isStoredId,
  purchaseToTrade,
  rowsToPlan,
  saleToTrade,
  sortTrades,
} from '../src/demantTransactions.js';

test('table rows become purchases and sales with the price derived from amount / shares', () => {
  const plan = rowsToPlan([
    { id: '3f6c1a2e-9b4d-4c8e-a1f7-2d5b8e0c9a41', date: '2026-02-10', type: 'buy', shares: '13.12336', amount: '3750.00', currency: 'DKK' },
    { id: '8b2d4e7a-1c3f-4a5b-9d6e-7f8a9b0c1d2e', date: '2026-03-16', type: 'sell', shares: '10.00000', amount: '2950.00', currency: 'DKK' },
  ]);
  assert.equal(plan.purchases.length, 1);
  assert.equal(plan.purchases[0].source, 'stored');
  assert.equal(plan.purchases[0].shares, 13.12336);
  assert.equal(Number(plan.purchases[0].price.toFixed(2)), 285.75);
  assert.deepEqual(plan.sales.map((s) => [s.shares, s.price, s.amount]), [[10, 295, 2950]]);
});

test('purchase and sale forms map to trades the database function accepts', () => {
  assert.deepEqual(purchaseToTrade({ date: '2026-02-10', amount: '3750', shares: 13.123364, price: 0 }), {
    date: '2026-02-10', type: 'buy', shares: 13.12336, amount: 3750, currency: 'DKK',
  });
  // Only the price given: shares = amount / price
  assert.equal(purchaseToTrade({ date: '2026-02-10', amount: 3750, shares: '', price: 300 }).shares, 12.5);
  assert.deepEqual(saleToTrade({ date: '2026-03-16', shares: 10, price: 295 }, 'DKK'), {
    date: '2026-03-16', type: 'sell', shares: 10, amount: 2950, currency: 'DKK',
  });
});

test('trades are added in date order with buys before same-day sells', async () => {
  const calls = [];
  const sb = {
    async rpc(name, params) {
      calls.push([name, params.p_date, params.p_type]);
      assert.equal(params.p_status, 'approved');
      return { data: { id: 'x', created: params.p_type === 'buy' }, error: null };
    },
  };
  const result = await addTrades(sb, [
    { date: '2026-03-10', type: 'sell', shares: 1, amount: 1 },
    { date: '2026-03-10', type: 'buy', shares: 1, amount: 1 },
    { date: '2026-02-10', type: 'buy', shares: 1, amount: 1 },
  ]);
  assert.deepEqual(calls, [
    ['add_demant_transaction', '2026-02-10', 'buy'],
    ['add_demant_transaction', '2026-03-10', 'buy'],
    ['add_demant_transaction', '2026-03-10', 'sell'],
  ]);
  assert.deepEqual(result, { created: 2, existing: 1 });
  assert.equal(sortTrades([]).length, 0);
});

test('pending rows are kept apart from the purchases and sales that count', () => {
  const plan = rowsToPlan([
    { id: 'a', date: '2026-10-08', type: 'buy', shares: '28.40335', amount: '9129.00', currency: 'DKK', status: 'approved' },
    { id: 'b', date: '2026-11-10', type: 'buy', shares: '25.99374', amount: '9129.00', currency: 'DKK', status: 'pending' },
  ]);
  assert.deepEqual(plan.purchases.map((p) => p.id), ['a']);
  assert.deepEqual(plan.pending.map((p) => [p.id, p.type, p.shares, p.amount]), [['b', 'buy', 25.99374, 9129]]);
});

test('only database ids count as stored', () => {
  assert.ok(isStoredId('3f6c1a2e-9b4d-4c8e-a1f7-2d5b8e0c9a41'));
  assert.ok(!isStoredId('esp-1a2b3c4d'));
});
