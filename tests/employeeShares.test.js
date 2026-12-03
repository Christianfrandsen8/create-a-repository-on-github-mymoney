import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeEmployeePlanSummary,
  computeShareIncomeTax,
  createDefaultEmployeePlan,
  getMonthlyContribution,
  getPurchaseShares,
  normalizeEmployeePlan,
} from '../src/employeeShares.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('monthly contribution is gross salary times contribution percent', () => {
  close(getMonthlyContribution({ grossMonthlySalary: 50000, contributionPct: 10 }), 5000);
  close(getMonthlyContribution({ grossMonthlySalary: 0, contributionPct: 10 }), 0);
  close(getMonthlyContribution({}), 0);
});

test('share income tax uses low rate up to threshold and high rate above', () => {
  const opts = { lowPct: 27, highPct: 42, threshold: 79400 };
  close(computeShareIncomeTax(50000, opts), 13500);
  close(computeShareIncomeTax(100000, opts), 79400 * 0.27 + 20600 * 0.42);
  close(computeShareIncomeTax(100000, { ...opts, married: true }), 27000);
  close(computeShareIncomeTax(-500, opts), 0);
});

test('purchase shares fall back to amount / price', () => {
  close(getPurchaseShares({ amount: 1000, price: 250 }), 4);
  close(getPurchaseShares({ amount: 1000, price: 250, shares: 3.9 }), 3.9);
  close(getPurchaseShares({ amount: 1000, price: 0 }), 0);
});

test('normalizeEmployeePlan fills defaults for missing or partial data', () => {
  const empty = normalizeEmployeePlan(undefined);
  assert.deepEqual(empty, createDefaultEmployeePlan());
  const partial = normalizeEmployeePlan({ settings: { contributionPct: 5 } });
  assert.equal(partial.settings.contributionPct, 5);
  assert.equal(partial.settings.shareTaxThreshold, 79400);
  assert.deepEqual(partial.purchases, []);
});

test('plan summary totals purchases and compares with buying from net salary', () => {
  const plan = {
    settings: {
      grossMonthlySalary: 40000,
      contributionPct: 10,
      currentPrice: 120,
      salaryMarginalTaxPct: 40,
      shareTaxLowPct: 27,
      shareTaxHighPct: 42,
      shareTaxThreshold: 79400,
    },
    purchases: [
      { id: 'b', date: '2026-02-25', amount: 4000, price: 100 },
      { id: 'a', date: '2026-01-25', amount: 4000, price: 80 },
    ],
  };
  const s = computeEmployeePlanSummary(plan);
  close(s.monthlyContribution, 4000);
  close(s.annualContribution, 48000);
  assert.equal(s.capStatus, 'ok');
  assert.equal(s.purchases[0].id, 'a');
  close(s.totalInvested, 8000);
  close(s.totalShares, 50 + 40);
  close(s.currentValue, 90 * 120);
  close(s.salaryTaxAvoided, 3200);
  close(s.planTaxIfSold, 10800 * 0.27);
  close(s.planNetIfSold, 10800 * 0.73);
  // Regular route: 60 % of the value, tax only on the gain.
  const regularValue = 10800 * 0.6;
  const regularGain = regularValue - 8000 * 0.6;
  close(s.regularNetIfSold, regularValue - regularGain * 0.27);
  close(s.planAdvantage, s.planNetIfSold - s.regularNetIfSold);
});

test('cap status flags contributions above the § 7 P limits', () => {
  const at = (pct) => computeEmployeePlanSummary({ settings: { contributionPct: pct } }).capStatus;
  assert.equal(at(10), 'ok');
  assert.equal(at(15), 'needs-broad-plan');
  assert.equal(at(25), 'above-broad-cap');
});

test('current price falls back to the latest purchase price', () => {
  const s = computeEmployeePlanSummary({
    settings: { currentPrice: 0 },
    purchases: [{ date: '2026-03-25', amount: 1000, price: 200 }],
  });
  close(s.currentPrice, 200);
  close(s.currentValue, 1000);
});
