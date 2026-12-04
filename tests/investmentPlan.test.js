import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountKind,
  addSnapshot,
  allocation,
  bufferSuggestion,
  classifySleeve,
  employeeSalesInYear,
  monthlyPlan,
  planHoldings,
  pmiAdvice,
  pmiSignal,
  sellIdeas,
  taxOwed,
  taxYear,
} from '../src/investmentPlan.js';

const h = (o) => ({ quantity: 1, currency: 'DKK', accountType: 'Hovedkonto', assetType: 'Stocks', platform: 'Saxo Bank', ...o });

const holdings = [
  h({ id: 'a', name: 'Nasdaq 100 UCITS ETF', assetType: 'ETF', accountType: 'Aktiesparekonto', avgCost: 900, currentPrice: 1000 }),
  h({ id: 'b', name: 'Some Shipping Co', accountType: 'Aktiesparekonto', avgCost: 600, currentPrice: 500 }),
  h({ id: 'c', name: 'Gold Producers UCITS ETF', assetType: 'ETF', avgCost: 200, currentPrice: 250 }),
  h({ id: 'd', name: 'Utility Co', avgCost: 300, currentPrice: 200 }),
  h({ id: 'e', name: 'World Index ETF', assetType: 'ETF', avgCost: 400, currentPrice: 420 }),
  h({ id: 'f', name: 'Employer shares', platform: 'EquatePlus', avgCost: 1, currentPrice: 9999 }),
];

test('sleeves, account kinds and employee shares left out', () => {
  assert.equal(classifySleeve({ name: 'VanEck Crypto and Blockchain Innovators' }), 'crypto');
  assert.equal(classifySleeve({ name: 'iShares Gold Producers' }), 'commodities');
  assert.equal(classifySleeve({ name: 'NVIDIA Corp.' }), 'tech');
  assert.equal(classifySleeve({ name: 'NVIDIA Corp.', sleeve: 'other' }), 'other');
  assert.equal(accountKind({ accountType: 'Aktiesparekonto' }), 'ask');
  assert.equal(accountKind({ accountType: 'ASK' }), 'ask');
  assert.equal(accountKind({ accountType: 'Månedsopsparing' }), 'monthly');
  const rows = planHoldings(holdings);
  assert.equal(rows.length, 5);
  assert.equal(rows[0].owner, 'Janne');
});

test('allocation measures gaps against the whole portfolio', () => {
  const a = allocation(planHoldings(holdings));
  assert.equal(a.total, 2370);
  const tech = a.sleeves.find((s) => s.id === 'tech');
  assert.equal(tech.value, 1000);
  assert.equal(tech.gap, 1185 - 1000);
  assert.equal(a.sleeves.find((s) => s.id === 'other').value, 1120);
});

test('PMI phases follow level and direction', () => {
  const series = (vals) => vals.map((value, i) => ({ month: `2026-0${i + 1}`, value }));
  assert.equal(pmiSignal(series([47, 48, 49, 51])).phase, 2);
  assert.equal(pmiSignal(series([58, 57, 56, 54])).phase, 3);
  assert.equal(pmiSignal(series([52, 50, 49, 47])).phase, 4);
  assert.equal(pmiSignal(series([42, 43, 44, 46])).phase, 1);
  assert.equal(pmiSignal(series([50, 47, 45, 44])).signal, 'buy');
  assert.equal(pmiSignal(series([57, 59, 60, 61])).signal, 'sell');
  assert.equal(pmiAdvice(pmiSignal(series([57, 59, 60, 61]))).lumpMonths, 6);
  assert.equal(pmiAdvice(pmiSignal(series([50, 47, 45, 44]))).lumpMonths, 1);
  assert.equal(pmiSignal([]), null);
  // Invalid rows are dropped; a later entry for the same month wins.
  assert.equal(pmiSignal([{ month: '2026-01', value: 50 }, { month: '2026-01', value: 52 }, { month: 'x', value: 1 }]).latest.value, 52);
});

test('monthly plan: restricted people first, ASK while there is room', () => {
  const rows = [
    { sleeve: 'tech', value: 1000 },
    { sleeve: 'crypto', value: 0 },
    { sleeve: 'commodities', value: 0 },
  ];
  const plan = monthlyPlan({
    rows,
    year: 2026,
    people: [
      { owner: 'A', monthly: 1000, askDeposited: 174200 },
      { owner: 'B', monthly: 1000, lumpSum: 3000, sleeves: ['tech'], askDeposited: 0 },
    ],
  });
  const [a, b] = plan.people;
  assert.equal(b.amount, 4000);
  assert.deepEqual(b.buys.map((x) => x.sleeve), ['tech']);
  assert.ok(b.buys[0].idea.broad);
  assert.equal(b.toAsk, 4000);
  // A fills crypto and commodities, which B cannot buy.
  assert.deepEqual(a.buys.map((x) => x.sleeve).sort(), ['commodities', 'crypto']);
  assert.equal(a.toAsk, 0);
  assert.equal(a.toDepot, 1000);
  assert.equal(plan.total, 5000);
});

test('tax owed: share income bands, ASK 17%, prepaid', () => {
  assert.equal(taxYear(2026).threshold, 79400);
  assert.equal(taxYear(2030).threshold, taxYear(2027).threshold);
  const rows = planHoldings(holdings);
  const [t] = taxOwed({
    rows,
    year: 2026,
    people: [{ owner: 'Janne', employeeSales: 100000, realisedDepot: 1000, realisedAsk: 500, prepaid: 2000 }],
  });
  // Depot ETFs: gold +50, world +20 = 70.
  assert.equal(t.depotEtfGain, 70);
  assert.equal(t.shareIncome, 101070);
  assert.equal(t.shareTax, Math.round(79400 * 0.27 + (101070 - 79400) * 0.42));
  assert.equal(t.marginal, 42);
  // ASK: +100 and −100 on holdings + 500 realised.
  assert.equal(t.askTax, Math.round(500 * 0.17));
  assert.equal(t.personalOwed, t.shareTax - 2000);
});

test('employee sales in a year use the full sale value', () => {
  const plan = { sales: [{ date: '2026-03-01', shares: 10, price: 50 }, { date: '2025-03-01', shares: 1, price: 1 }] };
  assert.equal(employeeSalesInYear(plan, 2026), 500);
});

test('buffer prefers an ETF outside the strategy and flags ASK cash', () => {
  const rows = planHoldings(holdings);
  const tax = [{ owner: 'Janne', personalOwed: 300, askTax: 100, total: 400 }];
  const [b] = bufferSuggestion({ rows, tax, askCash: { Janne: 40 } });
  assert.equal(b.etf.name, 'World Index ETF');
  assert.equal(b.covered, true);
  assert.equal(b.askCashShort, 60);
});

test('sell ideas: harvest losses late in the year, switch inside the ASK, wait for January', () => {
  const rows = planHoldings([
    ...holdings,
    h({ id: 'g', name: 'Winner Co', avgCost: 100, currentPrice: 200 }),
  ]);
  const alloc = allocation(rows);
  const tax = [{ owner: 'Janne', marginal: 42 }];
  const ideas = sellIdeas({ rows, tax, year: 2026, month: 12, alloc });
  assert.deepEqual(ideas.map((i) => i.kind), ['harvest', 'switch', 'wait']);
  assert.equal(ideas[0].holding.name, 'Utility Co');
  assert.equal(ideas[0].saving, 42);
  assert.equal(sellIdeas({ rows, tax, year: 2026, month: 3, alloc }).filter((i) => i.kind === 'harvest').length, 0);
});

test('snapshots keep one per day', () => {
  let s = addSnapshot([], { date: '2026-01-02', value: 10, cost: 9 });
  s = addSnapshot(s, { date: '2026-01-01', value: 8, cost: 8 });
  s = addSnapshot(s, { date: '2026-01-02', value: 11, cost: 9 });
  assert.deepEqual(s.map((x) => x.value), [8, 11]);
});
