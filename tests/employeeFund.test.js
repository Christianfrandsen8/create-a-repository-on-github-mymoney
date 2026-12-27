import { test } from 'node:test';
import assert from 'node:assert/strict';
import { bonusPlan, capitalIncomeTax, fundPlan, fundTax, normalizeFund } from '../src/employeeFund.js';
import { normalizeInvestPlan } from '../src/investmentPlan.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

test('the fund settings: defaults, saved values, nonsense ignored', () => {
  assert.deepEqual(normalizeFund(), { owner: 'Christian', usd: 30000, rate: 7.0009, limitPct: 25, keep: 65000, bonusUsd: 100000, bonusTaxPct: 55 });
  assert.equal(normalizeFund({ usd: 0 }).usd, 0);
  assert.equal(normalizeFund({ usd: '', rate: -1, limitPct: 100 }).limitPct, 25);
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

test('share of all investments against the limit', () => {
  const p = fundPlan({ usd: 1000, rate: 7, limitPct: 25 }, { otherInvestments: 21000, pct: 24 });
  near(p.share, 0.25);
  assert.equal(p.overLimit, false);
  near(p.maxKr, 7000);
  assert.equal(fundPlan({ usd: 1001, rate: 7, limitPct: 25 }, { otherInvestments: 21000, pct: 24 }).overLimit, true);
});

test('January: the savings down to what is kept, the rest Christian\'s; each owns what they paid', () => {
  const at = (fund, savings = 140000) => fundPlan({ usd: 30000, rate: 7, ...fund }, { savings, pct: 24 });
  const p = at({ keep: 65000 });
  assert.deepEqual([p.fromSavings, p.bridge, p.savingsLeft], [75000, 135000, 65000]);
  assert.deepEqual(p.paid, { Janne: 37500, Christian: 172500 });
  near(p.ownership.Janne + p.ownership.Christian, 1);
  assert.equal(at({ keep: 200000 }).bridge, 210000);
  assert.deepEqual(at({ keep: 0 }, 300000).ownership, { Janne: 0.5, Christian: 0.5 });
  assert.equal(at({ usd: 0 }).ownership.Janne, 0);
});

test('the bonus: the bridge, the loan, the ASK, then what is left', () => {
  const at = (bonusUsd, x) => bonusPlan({ bonusUsd, rate: 7, bonusTaxPct: 55 }, x);
  const x = { bridge: 135000, loan: 22000, askRoom: 150000 };
  const b = at(100000, x);
  assert.deepEqual([b.gross, b.net].map(Math.round), [700000, 315000]);
  assert.deepEqual([b.toRental, b.toLoan, b.toAsk, b.left].map(Math.round), [135000, 22000, 150000, 8000]);
  const small = at(40000, x);
  assert.deepEqual([small.toRental, small.toLoan, small.toAsk, small.left].map(Math.round), [126000, 0, 0, 0]);
  assert.equal(at(0, { ...x, askRoom: -5 }).toAsk, 0);
});
