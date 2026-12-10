import test from 'node:test';
import assert from 'node:assert/strict';
import { dayReturn, periodReturn } from '../src/positions.js';
import { monthTrades, monthlyPlan, planHoldings, sellIdeas, allocation } from '../src/investmentPlan.js';

globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
const { symbolFromSearch } = await import('../src/tradeBook.js');

test('year to date: profit since 31 Dec, % on start value plus half the money put in', () => {
  // 31 Dec: 10,000 put in, worth 11,000 (profit 1,000). Since then 2,000 more put in; now worth 14,000.
  const live = [{ id: 'x', total: 14000, deposits: 12000, transfersIn: 0 }];
  const history = [{ id: 'x', points: [
    { date: '2025-12-30', profit: 900, invested: 10000 },
    { date: '2025-12-31', profit: 1000, invested: 10000 },
    { date: '2026-03-01', profit: 1500, invested: 12000 },
  ] }];
  const r = periodReturn(live, history, '2025-12-31');
  assert.equal(r.profit, 1000); // 14,000 − 12,000 − 1,000
  assert.equal(Math.round(r.pct * 100) / 100, 8.33); // 1,000 ÷ (11,000 + 1,000)
});

test('an account opened this year counts from zero', () => {
  const r = periodReturn([{ id: 'n', total: 5500, deposits: 5000, transfersIn: 0 }], [{ id: 'n', points: [{ date: '2026-02-01', profit: 0, invested: 5000 }] }], '2025-12-31');
  assert.equal(r.profit, 500);
  assert.equal(r.pct, 20); // 500 ÷ (0 + 5,000 / 2)
});

test('today: change of the holdings in kr and % of yesterday', () => {
  const r = dayReturn([{ today: 100, value: 10100 }, { today: -50, value: 950 }]);
  assert.equal(r.change, 50);
  assert.equal(Math.round(r.pct * 1000) / 1000, Math.round((50 / 11000) * 100 * 1000) / 1000);
  assert.equal(dayReturn([]).pct, null);
});

test('month trades: the plan steps, buys under 500 folded into the largest', () => {
  const rows = planHoldings([{ id: 'g', name: 'Alphabet Inc.', platform: 'Saxo Bank', accountType: 'Hovedkonto', assetType: 'Stock', quantity: 1, avgCost: 12000, currentPrice: 10000, currency: 'DKK' }]);
  // ASK full: the plan buys in the normal account, and a loss sale may be suggested.
  const people = [{ owner: 'Janne', monthly: 4200, lumpSum: 0, askDeposited: 174200 }];
  const plan = monthlyPlan({ rows, people, year: 2026, month: 12 });
  const ideas = sellIdeas({ rows, tax: [], year: 2026, month: 12, alloc: allocation(rows), people });
  const trades = monthTrades({ plan, ideas, people });
  const buys = trades.filter((t) => t.step === 'buy');
  assert.equal(buys.reduce((t, x) => t + x.amount, 0), 4200);
  // Room left in the ASK: Google is kept (Janne, 2026-12-10).
  const room = [{ ...people[0], askDeposited: 0 }];
  assert.equal(monthTrades({ plan, ideas: sellIdeas({ rows, tax: [], year: 2026, month: 12, alloc: allocation(rows), people: room }), people: room }).filter((t) => t.step === 'harvest').length, 0);
  assert.ok(buys.every((t) => t.amount >= 500));
  const sell = trades.find((t) => t.step === 'harvest');
  assert.equal(sell.name, 'Alphabet Inc.');
  assert.equal(sell.type, 'sell');
  assert.equal(sell.id, 'harvest-g');
});

test('ISIN search: a Xetra listing first', () => {
  assert.equal(symbolFromSearch({ quotes: [{ symbol: 'CNDX.L' }, { symbol: 'SXRV.DE' }] }), 'SXRV.DE');
  assert.equal(symbolFromSearch({ quotes: [{ symbol: 'ABC' }] }), 'ABC');
  assert.equal(symbolFromSearch({}), '');
});

test('short names for the plan table', async () => {
  const { shortName } = await import('../src/householdViews.js');
  assert.equal(shortName('DSV A/S'), 'DSV');
  assert.equal(shortName('iShares Core MSCI EM IMI UCITS ETF'), 'MSCI EM IMI');
  assert.equal(shortName('UBS Core MSCI World UCITS ETF hCHF'), 'MSCI World');
  assert.equal(shortName('iShares NASDAQ 100 UCITS ETF (Acc)'), 'NASDAQ 100');
  assert.equal(shortName('Japan Exchange Group Inc.'), 'Japan Exchange');
  assert.equal(shortName('VanEck Crypto and Blockchain Innovators UCITS ETF'), 'Crypto');
});
