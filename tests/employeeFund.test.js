import { test } from 'node:test';
import assert from 'node:assert/strict';
import { capitalIncomeTax, fundPlan, fundTax, normalizeFund } from '../src/employeeFund.js';
import { normalizeInvestPlan } from '../src/investmentPlan.js';

const near = (a, b) => assert.ok(Math.abs(a - b) < 0.01, `${a} ≠ ${b}`);

test('the fund settings: defaults, saved values, nonsense ignored', () => {
  assert.deepEqual(normalizeFund(), { owner: 'Christian', usd: 30000, rate: 7.0009, limitPct: 33, bonus: 0, keep: 0 });
  assert.equal(normalizeFund({ usd: 0 }).usd, 0);
  assert.equal(normalizeFund({ usd: '', rate: -1, limitPct: 100 }).limitPct, 33);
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

test('paid from the joint savings: what is missing and what is left', () => {
  const at = (savings) => fundPlan({ usd: 30000, rate: 7 }, { savings, pct: 24 });
  assert.deepEqual([at(140000).fromSavings, at(140000).missing, at(140000).savingsLeft], [140000, 70000, 0]);
  assert.deepEqual([at(250000).fromSavings, at(250000).missing, at(250000).savingsLeft], [210000, 0, 40000]);
});

test('the bonus pays first, then the savings down to what is kept', () => {
  const at = (fund) => fundPlan({ usd: 30000, rate: 7, ...fund }, { savings: 140000, pct: 24 });
  const of = (p) => [p.fromBonus, p.fromSavings, p.missing, p.savingsLeft];
  assert.deepEqual(of(at({ bonus: 120000, keep: 65000 })), [120000, 75000, 15000, 65000]);
  assert.deepEqual(of(at({ bonus: 300000 })), [210000, 0, 0, 140000]);
  assert.deepEqual(of(at({ keep: 200000 })), [0, 0, 210000, 140000]);
});
