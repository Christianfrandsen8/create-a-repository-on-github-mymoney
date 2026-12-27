import { test } from 'node:test';
import assert from 'node:assert/strict';
import { askFullMonth, bonusPlan, capitalIncomeTax, demantSale, fundLoan, fundPlan, fundTax, fundTaxShares, fundYears, normalizeFund, taxPlan } from '../src/employeeFund.js';
import { normalizeInvestPlan } from '../src/investmentPlan.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

test('the fund settings: defaults, saved values, nonsense ignored', () => {
  assert.deepEqual(normalizeFund(), { owner: 'Christian', usd: 30000, rate: 7.0009, keep: 0, sellDemant: true, bonusUsd: 100000, bonusTaxPct: 55, loanPct: 6, taxEtf: null });
  assert.equal(normalizeFund({ usd: 0 }).usd, 0);
  assert.equal(normalizeFund({ usd: '', rate: -1 }).rate, 7.0009);
  assert.equal(normalizeInvestPlan({ fund: { usd: 50000 } }).fund.usd, 50000);
});

test('a gain within the interest costs the lost deduction, a loss adds to it', () => {
  const r = { interest: 160000, pct: 24 };
  near(fundTax(40000, r), 9600);
  near(fundTax(-30000, r), -7200);
  near(fundTax(0, r), 0);
});

test('a gain past the interest: the 8 % part goes, then 37 % and 42 %', () => {
  near(capitalIncomeTax(-10000, { pct: 24 }), -3200);
  near(fundTax(30000, { interest: 10000, pct: 24 }), 3200 + 7400);
  near(capitalIncomeTax(65000, { pct: 24 }), 55000 * 0.37 + 10000 * 0.42);
});

test('share of all investments, and a year after tax', () => {
  near(fundPlan({ usd: 1000, rate: 7 }, { otherInvestments: 21000 }).share, 0.25);
  const [up, , flat, down] = fundYears(100000, { interest: 160000, pct: 24 });
  assert.deepEqual([up.net, flat.net, down.net].map(Math.round), [15200, 0, -11400]);
});

test('January: the savings down to what is kept, the rest Christian\'s; owned half each', () => {
  const at = (fund, savings = 140000) => fundPlan({ usd: 30000, rate: 7, ...fund }, { savings });
  const p = at({ keep: 65000 });
  assert.deepEqual([p.fromSavings, p.bridge, p.savingsLeft], [75000, 135000, 65000]);
  assert.deepEqual(p.paid, { Janne: 37500, Christian: 172500 });
  assert.deepEqual([p.owned.Janne, p.owned.Christian, p.owes], [105000, 105000, 67500]);
  assert.equal(at({ keep: 200000 }).bridge, 210000);
  assert.equal(at({ keep: 0 }, 300000).owes, 0);
  assert.equal(at({ usd: 0 }).owned.Janne, 0);
});

test('the bonus: the bridge, the ASK, then the fund or the loan', () => {
  const at = (bonusUsd, x) => bonusPlan({ bonusUsd, rate: 7, bonusTaxPct: 55 }, x);
  const x = { bridge: 70000, loan: 22000, askRoom: 159300 };
  const b = at(100000, x);
  assert.deepEqual([b.net, b.toRental, b.toAsk].map(Math.round), [315000, 70000, 159300]);
  assert.equal(Math.round(b.more.toFund), 85700);
  assert.deepEqual([b.capped.toFund, b.capped.toLoan, b.capped.left].map(Math.round), [0, 22000, 63700]);
  const small = at(20000, x);
  assert.deepEqual([small.toRental, small.toAsk, small.more.toFund].map(Math.round), [63000, 0, 0]);
  assert.equal(at(100000, { ...x, askRoom: -5 }).toAsk, 0);
});

test('the month an ASK is full', () => {
  assert.equal(askFullMonth({ room: 179300, monthly: 5000, lump: 159300 }), '2027-04');
  assert.equal(askFullMonth({ room: 5100, monthly: 5000 }), '2027-02');
  assert.equal(askFullMonth({ room: 0, monthly: 0 }), '2027-01');
  assert.equal(askFullMonth({ room: 179300, monthly: 5000 }), null);
});

test('the tax on the fund by who owns it: January money all year, the bonus from May', () => {
  const t = fundTaxShares({ owned: { Janne: 60000, Christian: 60000 }, bonus: 90000 }, { interest: 160000, pct: 25 });
  assert.deepEqual([t.Janne, t.Christian, t.total].map(Math.round), [4500, 4500, 9000]);
});

test('all Demant sold: taxed whole as share income, 27 % up to the limit and 42 % above', () => {
  const s = demantSale(113885, { threshold: 89600 });
  assert.deepEqual([s.gross, s.tax, s.net].map(Math.round), [113885, 34392, 79493]);
  near(demantSale(1000, { threshold: 89600, used: 89600 }).tax, 420);
  assert.deepEqual(demantSale(0, { threshold: 89600 }), { gross: 0, tax: 0, net: 0 });
});

test('January with Demant sold: no rental money, the rest to the ASKs up to their room', () => {
  const at = (demant, askRoom) => fundPlan({ usd: 30000, rate: 7 }, { savings: 140000, demant, askRoom });
  const p = at(80000, { Janne: 3000, Christian: 179300 });
  assert.deepEqual([p.fromSavings, p.fromDemant, p.bridge, p.owes], [140000, 70000, 0, 0]);
  assert.deepEqual(p.toAsk, { Janne: 3000, Christian: 5000 });
  assert.equal(p.savingsLeft, 2000);
  const short = at(50000, {});
  assert.deepEqual([short.bridge, short.owes, short.savingsLeft], [20000, 10000, 0]);
  assert.equal(normalizeFund({ sellDemant: false }).sellDemant, false);
});

test('the tax: her ETF first, then his rental money; Demant half each, the difference owed', () => {
  const t = taxPlan({ y2026: 55000, christian26: 27500, demant: 34000, fund: 14000, etf: 40000 });
  assert.deepEqual([t.etf26, t.rental26, t.etf27, t.rental27], [40000, 15000, 0, 14000]);
  assert.deepEqual(t.share26, { Janne: 27500, Christian: 27500 });
  assert.deepEqual([t.credit26, t.credit27], [12500, -7000]);
  const few = taxPlan({ y2026: 55000, christian26: 27500, etf: 10000 });
  assert.deepEqual([few.rental26, few.credit26], [45000, -17500]);
  assert.equal(taxPlan({ y2026: 10000, christian26: 5000, fund: 4000, etf: 40000 }).etf27, 4000);
});

test("Janne's loan for her half of April's purchase, less what Christian still owes her", () => {
  const l = fundLoan({ purchase: 160000, credit: 20000, pct: 6 });
  assert.deepEqual([l.half, l.offset, l.debt, l.creditLeft], [80000, 20000, 60000, 0]);
  near(l.interest27, 2400);
  near(l.afterYear, 63600);
  assert.equal(fundLoan({ purchase: 160000, owes: 35000, credit: 20000 }).debt, 95000);
  assert.deepEqual([fundLoan({ purchase: 20000, credit: 15000 }).debt, fundLoan({ purchase: 20000, credit: 15000 }).creditLeft], [0, 5000]);
});
