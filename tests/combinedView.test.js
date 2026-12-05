import test from 'node:test';
import assert from 'node:assert/strict';
import { byPart, byPlatform, combinedRows } from '../src/combinedView.js';

const h = (o) => ({ quantity: 1, currency: 'DKK', assetType: 'ETF', ...o });
const holdings = [
  h({ id: '1', name: 'World Tech ETF', platform: 'Saxo Bank', accountType: 'Aktiesparekonto', avgCost: 900, currentPrice: 1000 }),
  h({ id: '2', name: 'Copper Miners ETF', platform: 'Nordnet', accountType: 'Aktiesparekonto', avgCost: 500, currentPrice: 400 }),
  h({ id: '3', name: 'Demant', platform: 'EquatePlus', assetType: 'Stocks', avgCost: 200, currentPrice: 300 }),
  h({ id: '4', name: 'Something else', platform: 'Coinbase', avgCost: 1, currentPrice: 1 }),
];

test('combined: the three platforms only, owners from the platform, employee shares apart', () => {
  const rows = combinedRows(holdings);
  assert.equal(rows.length, 3);
  assert.deepEqual(rows.map((r) => [r.platform, r.owner, r.part]), [
    ['Saxo Bank', 'Janne', 'tech'],
    ['Nordnet', 'Christian', 'commodities'],
    ['EquatePlus', 'Janne', 'employee'],
  ]);
  assert.deepEqual(combinedRows(holdings, 'Christian').map((r) => r.id), ['2']);
  const p = byPlatform(rows);
  assert.deepEqual(p.map((x) => x.platform), ['EquatePlus', 'Saxo Bank', 'Nordnet']);
  assert.equal(p.find((x) => x.platform === 'Nordnet').gain, -100);
  const parts = byPart(rows);
  assert.equal(Math.round(parts.reduce((t, x) => t + x.pct, 0) * 100), 100);
  assert.ok(parts.some((x) => x.id === 'employee'));
});
