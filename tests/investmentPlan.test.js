import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountKind,
  addSnapshot,
  allocation,
  bufferSuggestion,
  classifySleeve,
  monthlyPlan,
  planHoldings,
  pmiAdvice,
  pmiSignal,
  sellIdeas,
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

test('monthly plan pools household money and keeps it out of 42% accounts', () => {
  const rows = [
    { sleeve: 'tech', value: 1000 },
    { sleeve: 'crypto', value: 0 },
    { sleeve: 'commodities', value: 0 },
  ];
  const plan = monthlyPlan({
    rows,
    year: 2026,
    marginal: { A: 42, B: 27 },
    people: [
      { owner: 'A', monthly: 1000, askDeposited: 174200 },
      { owner: 'B', monthly: 1000, lumpSum: 3000, sleeves: ['tech'], broadOnly: true, askDeposited: 174200 - 1500 },
    ],
  });
  assert.equal(plan.total, 5000);
  const get = (o, k) => plan.accounts.find((a) => a.owner === o && a.kind === k);
  // B's ASK (17%) first, then B's normal account (27%); A's normal account (42%) is not used.
  assert.equal(get('B', 'ask').amount, 1500);
  assert.ok(get('B', 'ask').buys[0].idea.broad);
  assert.equal(get('B', 'depot').amount, 3500);
  assert.equal(get('A', 'depot'), undefined);
  // Crypto and commodities only fit A's 42% account, so they wait for ASK room.
  assert.deepEqual(plan.waiting, ['crypto', 'commodities']);
  assert.deepEqual(plan.transfers, [{ from: 'A', to: 'B', amount: 1000 }]);
});

test('ASK switches: only holdings outside the plan, into parts only that person can hold first', () => {
  const rows = planHoldings([
    h({ id: 'x', name: 'World Tech ETF', assetType: 'ETF', accountType: 'Aktiesparekonto', avgCost: 900, currentPrice: 1000 }),
    h({ id: 'y', name: 'Shipping Co', accountType: 'Aktiesparekonto', avgCost: 300, currentPrice: 300 }),
  ]);
  const people = [
    { owner: 'Janne', sleeves: [], askDeposited: 174200, monthly: 100 },
    { owner: 'Christian', sleeves: ['tech', 'commodities'], askDeposited: 0, monthly: 100 },
  ];
  const ideas = sellIdeas({ rows, tax: [], year: 2026, month: 6, alloc: allocation(rows), people });
  // Tech is never switched between ASKs; Shipping goes to crypto, which only Janne can hold.
  assert.deepEqual(ideas.map((i) => [i.holding.name, i.amount]), [['Shipping Co', 300]]);
  const plan = monthlyPlan({ rows, people, year: 2026, marginal: { Janne: 42, Christian: 27 } });
  assert.equal(plan.switches.buys.crypto, 300);
  // New money: Christian's ASK buys commodities; nothing goes to Janne's 42% account.
  assert.deepEqual(plan.accounts.map((a) => [a.owner, a.kind]), [['Christian', 'ask']]);
  assert.ok(plan.accounts[0].buys.find((b) => b.sleeve === 'commodities').amount > 150);
  assert.deepEqual(plan.waiting, ['crypto']);
});

test('demo holdings and demo employee plans are left out; the old lump sum default is dropped', async () => {
  const { normalizeInvestPlan } = await import('../src/investmentPlan.js');
  assert.equal(planHoldings([h({ id: 'hold-nordnet-global', name: 'x', avgCost: 1, currentPrice: 1 })]).length, 0);
  assert.equal(normalizeInvestPlan({ people: { Christian: { lumpSum: 100000 } } }).people.Christian.lumpSum, 0);
  assert.equal(normalizeInvestPlan({ version: 2, people: { Christian: { lumpSum: 100000 } } }).people.Christian.lumpSum, 100000);
});

test('tax years: the 27% limit per year, the latest known for later years', () => {
  assert.equal(taxYear(2026).threshold, 79400);
  assert.equal(taxYear(2030).threshold, taxYear(2029).threshold);
  assert.equal(taxYear(2030).askCap, taxYear(2029).askCap);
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
    h({ id: 'u', name: 'Big Loser', avgCost: 3000, currentPrice: 2000 }),
  ]);
  const alloc = allocation(rows);
  const tax = [{ owner: 'Janne', marginal: 42 }];
  const ideas = sellIdeas({ rows, tax, year: 2026, month: 12, alloc });
  assert.deepEqual(ideas.map((i) => i.kind), ['harvest', 'switch', 'wait']);
  // Utility Co's loss saves 42, less than selling and buying back costs (60): not suggested.
  assert.equal(ideas[0].holding.name, 'Big Loser');
  assert.equal(ideas[0].saving, 420);
  assert.equal(sellIdeas({ rows, tax, year: 2026, month: 12, alloc, keep: ['u'] }).filter((i) => i.kind === 'harvest').length, 0);
  // While the owner's ASK has room, no loss sale is suggested.
  const people = [{ owner: 'Janne', monthly: 0, askDeposited: 0 }];
  assert.equal(sellIdeas({ rows, tax, year: 2026, month: 12, alloc, people }).filter((i) => i.kind === 'harvest').length, 0);
  const full = [{ owner: 'Janne', monthly: 0, askDeposited: 174200 }];
  assert.equal(sellIdeas({ rows, tax, year: 2026, month: 12, alloc, people: full }).filter((i) => i.kind === 'harvest').length, 1);
  assert.equal(sellIdeas({ rows, tax, year: 2026, month: 3, alloc }).filter((i) => i.kind === 'harvest').length, 0);
});

test('snapshots keep one per day', () => {
  let s = addSnapshot([], { date: '2026-01-02', value: 10, cost: 9 });
  s = addSnapshot(s, { date: '2026-01-01', value: 8, cost: 8 });
  s = addSnapshot(s, { date: '2026-01-02', value: 11, cost: 9 });
  assert.deepEqual(s.map((x) => x.value), [8, 11]);
});

test('import links round-trip and drop bad rows', async () => {
  const { encodePlanImport, parsePlanImport } = await import('../src/investmentPlan.js');
  const enc = encodePlanImport({
    platform: 'Saxo Bank',
    owner: 'Janne',
    holdings: [
      { name: 'Ørsted test', accountType: 'Hovedkonto', assetType: 'Stocks', quantity: 2, avgCost: 10, currentPrice: 9 },
      { name: '', quantity: 1, currentPrice: 1 },
    ],
    people: { Janne: { askCash: 5, unknown: 1 } },
  });
  const d = parsePlanImport(enc);
  assert.equal(d.holdings.length, 1);
  assert.equal(d.holdings[0].name, 'Ørsted test');
  assert.deepEqual(d.people, { Janne: { askCash: 5 } });
  assert.equal(parsePlanImport('not-json'), null);
});

test('the cycle phase tilts the split for new money only', async () => {
  const { targetsFor, PHASE_TARGETS } = await import('../src/investmentPlan.js');
  for (const t of Object.values(PHASE_TARGETS)) assert.ok(Math.abs(t.tech + t.crypto + t.commodities - 1) < 1e-9);
  assert.equal(targetsFor(null).tech, 0.5);
  const rows = [{ sleeve: 'tech', value: 0 }, { sleeve: 'crypto', value: 0 }, { sleeve: 'commodities', value: 0 }];
  const people = [{ owner: 'A', monthly: 1000, askDeposited: 0 }];
  const series = (vals) => vals.map((value, i) => ({ month: `2026-0${i + 1}`, value }));
  const late = monthlyPlan({ rows, people, year: 2026, pmi: pmiSignal(series([58, 57, 56, 54])) });
  const byS = Object.fromEntries(late.accounts[0].buys.map((b) => [b.sleeve, b.amount]));
  assert.deepEqual(byS, { tech: 450, crypto: 150, commodities: 400 });
});

test('commodities split into copper and lithium; broad-only buyers get one broad ETF', async () => {
  const { splitBuy } = await import('../src/investmentPlan.js');
  const parts = splitBuy('commodities', 1001);
  assert.deepEqual(parts.map((x) => x.idea.name), ['iShares Copper Miners UCITS ETF', 'iShares Lithium & Battery Producers UCITS ETF']);
  assert.equal(parts.reduce((t, x) => t + x.amount, 0), 1001);
  assert.equal(parts[1].amount, 300);
  const broad = splitBuy('commodities', 500, true);
  assert.equal(broad.length, 1);
  assert.ok(broad[0].idea.broad);
  assert.equal(splitBuy('tech', 100)[0].amount, 100);
  assert.equal(classifySleeve({ name: 'iShares Lithium & Battery Producers' }), 'commodities');
});

test('Christian buys any ETF; equal-rate ASKs share by contribution; normal accounts get single shares', async () => {
  const { normalizeInvestPlan, splitBuy } = await import('../src/investmentPlan.js');
  const c = normalizeInvestPlan({ version: 2, people: { Christian: { broadOnly: true, buys: ['tech'] } } }).people.Christian;
  assert.equal(c.broadOnly, false);
  assert.deepEqual(c.buys, ['tech', 'crypto', 'commodities']);
  const rows = [{ sleeve: 'tech', value: 0 }];
  const plan = monthlyPlan({ rows, year: 2027, people: [{ owner: 'A', monthly: 3000, askDeposited: 0 }, { owner: 'B', monthly: 1000, askDeposited: 0 }] });
  const amt = (o) => plan.accounts.find((a) => a.owner === o).amount;
  assert.equal(amt('A'), 3000);
  assert.equal(amt('B'), 1000);
  assert.deepEqual(plan.transfers, []);
  assert.match(splitBuy('tech', 100, false, 'depot')[0].idea.name, /single shares/);
});

test('ETFs in a normal account beyond the tax buffer are suggested moved to the ASK', () => {
  const rows = planHoldings([h({ id: 'e', name: 'World Index ETF', assetType: 'ETF', avgCost: 100, currentPrice: 100, quantity: 50 })]);
  const ideas = sellIdeas({ rows, tax: [{ owner: 'Janne', personalOwed: 1000, marginal: 42 }], year: 2026, month: 12, alloc: allocation(rows), people: [{ owner: 'Janne', askDeposited: 174200 }] });
  const move = ideas.find((i) => i.kind === 'move');
  assert.equal(move.amount, 4000);
});

test('a person starts in their start month; in December money waits for the new ASK cap', () => {
  const rows = [{ sleeve: 'tech', value: 1000 }];
  const people = [
    { owner: 'Janne', monthly: 5000, askDeposited: 174200 },
    { owner: 'Christian', monthly: 5000, askDeposited: 0, startMonth: '2027-01' },
  ];
  const dec = monthlyPlan({ rows, people, year: 2026, month: 12, marginal: { Janne: 42 } });
  assert.deepEqual(dec.notYet, [{ owner: 'Christian', from: '2027-01' }]);
  assert.deepEqual(dec.holdBack, [{ owner: 'Janne', amount: 5000, until: '2027-01' }]);
  assert.equal(dec.accounts.length, 0);
  const jan = monthlyPlan({ rows, people, year: 2027, month: 1, marginal: { Janne: 42 } });
  assert.equal(jan.total, 10000);
  assert.deepEqual(jan.accounts.map((a) => [a.owner, a.kind, a.amount]).sort(), [['Christian', 'ask', 5000], ['Janne', 'ask', 5000]]);
});

test('wait for profit keeps a losing ASK holding out of the switches until it is in plus', () => {
  const rows = planHoldings([
    h({ id: 'dsv', name: 'Shipping Co', accountType: 'Aktiesparekonto', avgCost: 400, currentPrice: 300 }),
    h({ id: 'jx', name: 'Exchange Co', accountType: 'Aktiesparekonto', avgCost: 100, currentPrice: 120 }),
  ]);
  const people = [{ owner: 'Janne', askDeposited: 174200, monthly: 0 }];
  const all = sellIdeas({ rows, tax: [], year: 2026, month: 6, alloc: allocation(rows), people });
  assert.equal(all.filter((i) => i.kind === 'switch').length, 2);
  const waiting = sellIdeas({ rows, tax: [], year: 2026, month: 6, alloc: allocation(rows), people, waitForProfit: ['dsv'] });
  assert.deepEqual(waiting.map((i) => [i.kind, i.holding.id]), [['switch', 'jx'], ['hold', 'dsv']]);
});

test('projectYear adds up: start + money in − tax', async () => {
  const { projectYear } = await import('../src/investmentPlan.js');
  const rows = planHoldings([
    h({ id: 'a', name: 'World Tech ETF', assetType: 'ETF', accountType: 'Aktiesparekonto', avgCost: 900, currentPrice: 1000, quantity: 10 }),
    h({ id: 'b', name: 'World Index ETF', assetType: 'ETF', avgCost: 100, currentPrice: 100, quantity: 30 }),
  ]);
  const people = [
    { owner: 'Janne', monthly: 1000, askDeposited: 174200 },
    { owner: 'Christian', monthly: 1000, askDeposited: 0, startMonth: '2027-01' },
  ];
  const tax = [{ owner: 'Janne', personalOwed: 2000 }];
  const p = projectYear({ rows, people, year: 2026, month: 12, marginal: { Janne: 42 }, tax });
  assert.equal(p.now.total, 13000);
  // 12 × 1,000 (Janne) + 11 × 1,000 (Christian from January) − 2,000 tax.
  assert.equal(p.later.total + p.cash, 13000 + 12000 + 11000 - 2000);
  assert.equal(p.events.taxPaid, 2000);
  assert.equal(p.events.newMoney, 23000);
  assert.equal(p.events.moved, 1000);
  assert.equal(p.endMonth, '2027-11');
  assert.ok(p.later.accounts.every((a) => a.kind === 'ask'));
});

test('2027 limits and the value-based ASK cap in the projection', async () => {
  const { projectYear } = await import('../src/investmentPlan.js');
  assert.equal(taxYear(2027).threshold, 89600);
  assert.equal(taxYear(2027).askCap, 179300); // the law in force; 257,300 is only agreed
  assert.equal(taxYear(2028).askCap, 334300);
  // Janne's ASK is worth 175,000 at 1 January 2027: only 4,300 of room that year.
  const rows = planHoldings([h({ id: 'a', name: 'World Tech ETF', assetType: 'ETF', accountType: 'Aktiesparekonto', avgCost: 1000, currentPrice: 1000, quantity: 175 })]);
  const people = [
    { owner: 'Janne', monthly: 5000, askDeposited: 174200 },
    { owner: 'Christian', monthly: 5000, askDeposited: 0, startMonth: '2027-01' },
  ];
  const p = projectYear({ rows, people, year: 2026, month: 12, marginal: { Janne: 42 }, tax: [] });
  const janneAsk = p.later.accounts.find((a) => a.owner === 'Janne' && a.kind === 'ask').value;
  assert.equal(janneAsk, 175000 + 4300);
  // The rest of the shared money goes to Christian's ASK.
  assert.equal(p.later.accounts.find((a) => a.owner === 'Christian' && a.kind === 'ask').value, 12 * 5000 + 11 * 5000 - 4300);
});

test('overflowToFund: own ASK first, the rest set aside, nothing in normal accounts or between the two', () => {
  const rows = [{ sleeve: 'tech', value: 1000 }];
  const people = [
    { owner: 'Janne', monthly: 5000, askDeposited: 179300 - 2000 },
    { owner: 'Christian', monthly: 5000, askDeposited: 0 },
  ];
  const p = monthlyPlan({ rows, people, year: 2027, month: 1, overflowToFund: true });
  assert.deepEqual(p.toFund, [{ owner: 'Janne', amount: 3000 }]);
  assert.deepEqual(p.accounts.map((a) => [a.owner, a.kind, a.amount]).sort(), [['Christian', 'ask', 5000], ['Janne', 'ask', 2000]]);
  assert.deepEqual(p.transfers, []);
  const full = monthlyPlan({ rows, people: people.map((x) => ({ ...x, askDeposited: 179300 })), year: 2027, month: 6, overflowToFund: true });
  assert.equal(full.accounts.length, 0);
  assert.equal(full.toFund.reduce((t, x) => t + x.amount, 0), 10000);
  assert.deepEqual(full.waiting, []);
});

test('projectYear: a one-off deposit goes in in its month, up to the ASK cap, the rest is set aside', async () => {
  const { projectYear } = await import('../src/investmentPlan.js');
  const people = [
    { owner: 'Janne', monthly: 0, askDeposited: 0 },
    { owner: 'Christian', monthly: 0, askDeposited: 0 },
  ];
  const p = projectYear({ rows: [], people, year: 2026, month: 12, overflowToFund: true, deposits: { '2027-01': { Janne: 10000, Christian: 200000 } } });
  assert.equal(p.events.deposited, 210000);
  assert.equal(p.later.accounts.find((a) => a.owner === 'Janne').value, 10000);
  assert.equal(p.later.accounts.find((a) => a.owner === 'Christian').value, taxYear(2027).askCap);
  assert.equal(p.events.toFund, 200000 - taxYear(2027).askCap);
});
