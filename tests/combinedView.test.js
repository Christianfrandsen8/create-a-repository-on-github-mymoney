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

test('overall return: trade accounts, typed-in holdings and Demant before tax, counted once', async () => {
  const { overallReturn } = await import('../src/combinedView.js');
  const rows = combinedRows([
    { id: 't', name: 'From trades', platform: 'Saxo Bank', accountType: 'Aktiesparekonto', fromTrades: true, quantity: 1, avgCost: 100, currentPrice: 150, currency: 'DKK', assetType: 'ETF' },
    { id: 'n', name: 'Typed in', platform: 'Nordnet', accountType: 'Aktiesparekonto', quantity: 2, avgCost: 100, currentPrice: 90, currency: 'DKK', assetType: 'ETF' },
  ]);
  const accounts = [
    { platform: 'Saxo Bank', owner: 'Janne', name: 'Aktiesparekonto', type: 'ask', total: 1200, deposits: 1000, transfersIn: 0, realised: 120, dividends: 20, interest: 0, otherIncome: 0, cost: 900 },
    { platform: 'EquatePlus', owner: 'Joint', name: 'Demant', type: 'employee_shares', total: 9999, deposits: 0, transfersIn: 0, realised: 0, dividends: 0, interest: 0, otherIncome: 0, cost: 0 },
  ];
  const r = overallReturn({ rows, accounts });
  const saxo = r.platforms.find((p) => p.platform === 'Saxo Bank');
  assert.deepEqual([saxo.total, saxo.realised, saxo.unrealised], [200, 140, 60]);
  const nordnet = r.platforms.find((p) => p.platform === 'Nordnet');
  assert.deepEqual([nordnet.total, nordnet.realised, nordnet.unrealised], [-20, 0, -20]);
  assert.equal(r.total, 180);
  // No plan given and no Demant holding here: EquatePlus is not listed.
  assert.equal(r.platforms.some((p) => p.platform === 'EquatePlus'), false);
  assert.equal(overallReturn({ rows, accounts, owner: 'Christian' }).total, -20);
});
