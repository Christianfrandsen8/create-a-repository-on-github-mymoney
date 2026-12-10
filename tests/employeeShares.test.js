import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeEmployeePlanSummary,
  createDemoEmployeePlan,
  analyzeHistory,
  buildForwardPlan,
  buildSellAdvice,
  computeNormalInvestor,
  normalizeHistory,
  sellNowQuote,
  planSaleSplit,
  computeShareIncomeTax,
  createDefaultEmployeePlan,
  getDuePurchases,
  getMonthlyContribution,
  getNetCost,
  getNextPurchase,
  getPurchaseDate,
  getPurchaseShares,
  getShareTaxThreshold,
  normalizeEmployeePlan,
  parseLocaleNumber,
  parseMonthCell,
  parsePlanHistory,
  pickOpeningPrice,
  withDemoIfEmpty,
} from '../src/employeeShares.js';
import * as esp from '../src/employeeShares.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

function planWith(overrides = {}) {
  const plan = createDefaultEmployeePlan();
  plan.settings = { ...plan.settings, ...overrides };
  return plan;
}

test('monthly contribution and net cost', () => {
  close(getMonthlyContribution({ grossMonthlySalary: 50000, contributionPct: 10 }), 5000);
  close(getMonthlyContribution({}), 0);
  close(getNetCost(5000, 42), 2900);
});

test('purchase date is the 8th, or the next trading day (Monday) on weekends', () => {
  assert.equal(getPurchaseDate(2026, 12, {}), '2026-12-08'); // Tuesday
  assert.equal(getPurchaseDate(2026, 11, {}), '2026-11-09'); // 8th is a Sunday
  assert.equal(getPurchaseDate(2025, 2, {}), '2025-02-10'); // 8th is a Saturday
  assert.equal(getPurchaseDate(2026, 11, { weekendRule: 'tenth' }), '2026-11-09'); // old setting is ignored
});

test('share tax threshold per year falls back to the latest known year', () => {
  assert.equal(getShareTaxThreshold(2025, {}), 67500);
  assert.equal(getShareTaxThreshold(2026, {}), 79400);
  assert.equal(getShareTaxThreshold(2027, {}), 95000);
  assert.equal(getShareTaxThreshold(2030, {}), 113300);
  assert.equal(getShareTaxThreshold(2027, { shareTaxThresholds: { 2027: 90000 } }), 90000);
  assert.equal(getShareTaxThreshold(2026, { marriedDoubleThreshold: true }), 158800);
});

test('share income tax uses low rate up to threshold and high rate above', () => {
  const opts = { lowPct: 27, highPct: 42, threshold: 79400 };
  close(computeShareIncomeTax(50000, opts), 13500);
  close(computeShareIncomeTax(100000, opts), 79400 * 0.27 + 20600 * 0.42);
  close(computeShareIncomeTax(-500, opts), 0);
});

test('purchase shares fall back to amount / price', () => {
  close(getPurchaseShares({ amount: 1000, price: 250 }), 4);
  close(getPurchaseShares({ amount: 1000, price: 250, shares: 3.9 }), 3.9);
});

test('normalizeEmployeePlan fills defaults and migrates the single threshold', () => {
  assert.deepEqual(normalizeEmployeePlan(undefined), createDefaultEmployeePlan());
  const old = normalizeEmployeePlan({ settings: { contributionPct: 5, shareTaxThreshold: 80000 } });
  assert.equal(old.settings.contributionPct, 5);
  assert.equal(old.settings.shareTaxThresholds[2026], 80000);
  assert.equal(old.settings.shareTaxThreshold, undefined);
  assert.deepEqual(old.sales, []);
});

test('sales use the average cost method and year-based share income tax', () => {
  const plan = planWith({ currentPrice: 300, salaryMarginalTaxPct: 50 });
  plan.purchases = [
    { date: '2026-01-08', amount: 2000, shares: 10, price: 200 },
    { date: '2026-02-10', amount: 2000, shares: 10, price: 200 },
  ];
  plan.sales = [{ date: '2026-03-15', shares: 5, price: 250 }];
  const s = computeEmployeePlanSummary(plan, { today: new Date('2026-06-01T12:00:00') });
  close(s.cashNotPaidOut, 2000);
  close(s.sharesHeld, 15);
  close(s.avgNetCost, 100);
  close(s.saleValue, 1250);
  close(s.realisedTax, 1250 * 0.27);
  close(s.realisedProfit, 1250 - 1250 * 0.27 - 500);
  close(s.marketValue, 4500);
  // Selling the rest this year: 4,500 more share income, still under the threshold.
  close(s.thisYear.tax, 4500 * 0.27);
  close(s.thisYear.profit, 4500 * 0.73 - 1500);
  close(s.totalProfit, s.realisedProfit + s.nextYear.profit);
  close(s.costOfSold, 500);
  close(s.realisedRoiPct, ((1250 - 1250 * 0.27 - 500) / 500) * 100);
  close(s.costOfSold + s.nextYear.netCost, s.cashNotPaidOut);
});

test('cannot sell more shares than held', () => {
  const plan = planWith({ currentPrice: 100 });
  plan.purchases = [{ date: '2026-01-08', amount: 1000, shares: 10 }];
  plan.sales = [{ date: '2026-02-01', shares: 15, price: 100 }];
  const s = computeEmployeePlanSummary(plan);
  close(s.sharesSold, 10);
  close(s.sharesHeld, 0);
  assert.equal(s.sales[0].oversold, true);
});

test('cap status respects the broad-plan setting', () => {
  const at = (pct, broadPlan = false) =>
    computeEmployeePlanSummary(planWith({ contributionPct: pct, broadPlan })).capStatus;
  assert.equal(at(10), 'ok');
  assert.equal(at(15), 'needs-broad-plan');
  assert.equal(at(15, true), 'ok');
  assert.equal(at(25, true), 'above-broad-cap');
});

test('next purchase and due purchases follow the purchase-day rule', () => {
  const settings = { grossMonthlySalary: 40000, contributionPct: 10 };
  assert.equal(getNextPurchase(settings, new Date('2026-12-03T12:00:00')).date, '2026-12-08');
  assert.equal(getNextPurchase(settings, new Date('2026-12-09T12:00:00')).date, '2027-01-08');

  const plan = planWith(settings);
  plan.purchases = [{ date: '2026-10-08', amount: 4000, shares: 20 }];
  const due = getDuePurchases(plan, new Date('2027-01-05T12:00:00'));
  assert.deepEqual(
    due.map((d) => d.date),
    ['2026-11-09', '2026-12-08']
  );
  close(due[0].amount, 4000);
  assert.deepEqual(getDuePurchases(planWith(settings), new Date()), []);
});

test('pickOpeningPrice returns the open on or after the date', () => {
  const day = (iso) => Date.parse(`${iso}T08:00:00Z`) / 1000;
  const payload = {
    chart: {
      result: [
        {
          meta: { gmtoffset: 3600 },
          timestamp: [day('2026-12-07'), day('2026-12-08'), day('2026-12-09')],
          indicators: { quote: [{ open: [300, 310.5, 320], close: [301, 311, 321] }] },
        },
      ],
    },
  };
  assert.deepEqual(pickOpeningPrice(payload, '2026-12-08'), { date: '2026-12-08', price: 310.5 });
  assert.equal(pickOpeningPrice(payload, '2026-12-10'), null);
  assert.equal(pickOpeningPrice({}, '2026-12-08'), null);
});

test('parses Danish and plain number formats', () => {
  assert.equal(parseLocaleNumber('40.000'), 40000);
  assert.equal(parseLocaleNumber('12,34'), 12.34);
  assert.equal(parseLocaleNumber('1.234,5'), 1234.5);
  assert.equal(parseLocaleNumber('150.5'), 150.5);
  assert.equal(parseLocaleNumber('48,20%'), 48.2);
  assert.ok(Number.isNaN(parseLocaleNumber('')));
});

test('parses month cells', () => {
  assert.deepEqual(parseMonthCell('feb-25'), { year: 2025, month: 2, day: null });
  assert.deepEqual(parseMonthCell('maj-26'), { year: 2026, month: 5, day: null });
  assert.deepEqual(parseMonthCell('okt-26'), { year: 2026, month: 10, day: null });
  assert.deepEqual(parseMonthCell('2026-11-10'), { year: 2026, month: 11, day: 10 });
  assert.equal(parseMonthCell('Date'), null);
});

test('imports rows pasted from the Monthly log sheet', () => {
  const pasted = [
    'feb-25\t2025\t40.000\t4.000\t2.320\t20,00\t200\t\t\t',
    'sep-26\t2026\t40.000\t4.000\t2.320\t16,00\t250\t100\t260\t26.000',
    'nov-26\t2026\t42.000\t4.200\t2.436\t\t\t\t\t',
  ].join('\n');
  const { purchases, sales, skipped } = parsePlanHistory(pasted, {});
  assert.equal(purchases.length, 2);
  assert.equal(purchases[0].date, '2025-02-10');
  close(purchases[0].amount, 4000);
  close(purchases[0].shares, 20);
  close(purchases[0].grossSalary, 40000);
  assert.equal(sales.length, 1);
  close(sales[0].shares, 100);
  close(sales[0].price, 260);
  assert.deepEqual(skipped, ['2026-11-09']);
});

test('imports a file with a header row in any column order', () => {
  const file = [
    'Date\tGross salary\tContribution\tShares bought\tBuy price\tShares sold\tSell price',
    '2026-11-10\t42000\t4200\t14.12345\t297.3801\t\t',
    '2026-10-08\t40000\t4000\t15.5\t258.0645\t50\t300',
  ].join('\n');
  const { purchases, sales } = parsePlanHistory(file, {});
  assert.equal(purchases.length, 2);
  close(purchases[0].price, 297.3801);
  close(purchases[1].shares, 15.5);
  assert.equal(sales[0].date, '2026-10-08');
  close(sales[0].price, 300);
});

test('a price that reads as thousands falls back to contribution / shares', () => {
  const { purchases } = parsePlanHistory(
    'Date\tContribution\tShares bought\tBuy price\n2026-10-08\t4000\t12.5\t320.000',
    {}
  );
  close(purchases[0].price, 4000 / 12.5);
});

test('an empty plan shows example figures until cleared or set up', () => {
  const demo = withDemoIfEmpty(undefined);
  assert.equal(demo.isDemo, true);
  assert.equal(demo.purchases.length, 23);
  const s = computeEmployeePlanSummary(demo, { today: new Date('2026-12-01T12:00:00') });
  assert.ok(s.sharesHeld > 0);
  assert.ok(s.totalProfit > 0);

  assert.equal(withDemoIfEmpty({ demoCleared: true }).isDemo, false);
  assert.equal(withDemoIfEmpty({ settings: { grossMonthlySalary: 40000 } }).isDemo, false);
  const real = { purchases: [{ date: '2026-01-08', amount: 1000, shares: 5 }] };
  assert.equal(withDemoIfEmpty(real).isDemo, false);
  assert.equal(createDemoEmployeePlan().sales.length, 1);
});

test('average buy price, timeline and sell planner', () => {
  const plan = planWith({ currentPrice: 200, salaryMarginalTaxPct: 50, shareTaxThresholds: { 2026: 10000 } });
  plan.purchases = [
    { date: '2026-01-08', amount: 2000, shares: 20, price: 100 },
    { date: '2026-02-10', amount: 3000, shares: 20, price: 150 },
  ];
  plan.sales = [{ date: '2026-03-15', shares: 10, price: 160 }];
  const today = new Date('2026-06-01T12:00:00');
  const s = computeEmployeePlanSummary(plan, { today });
  close(s.avgBuyPrice, 125);
  close(s.avgNetCost, 62.5);
  assert.equal(s.series.length, 4);
  close(s.series[1].value, 40 * 150);
  close(s.series[3].value, 30 * 200);

  // 1,600 realised; 8,400 of low-rate room left = 42 shares, but only 30 held.
  const split = planSaleSplit(plan, 30, { today });
  close(split.taxThis, 6000 * 0.27);
  close(split.taxNext, 0);
  const advice = buildSellAdvice(plan, { today });
  close(advice.lowRoom, 30);
  close(advice.recommended.tax, 6000 * 0.27);
  assert.equal(advice.spread.length, 1);

  // Nothing left at the low rate: wait for next year.
  plan.sales = [{ date: '2026-03-15', shares: 10, price: 1000 }];
  const advice2 = buildSellAdvice(plan, { today });
  close(advice2.lowRoom, 0);
  close(advice2.recommended.taxThis, 0);
  assert.ok(advice2.allNow.tax > advice2.allNext.tax);
});

test('normal investor comparison, forward plan and sell-now quote', () => {
  const plan = planWith({
    currentPrice: 200,
    salaryMarginalTaxPct: 50,
    grossMonthlySalary: 20000,
    contributionPct: 10,
    shareTaxThresholds: { 2026: 10000, 2027: 10000, 2028: 10000 },
  });
  plan.purchases = [
    { date: '2026-01-08', amount: 2000, shares: 20, price: 100 },
    { date: '2026-02-10', amount: 2000, shares: 20, price: 100 },
  ];
  const today = new Date('2026-06-01T12:00:00');
  const s = computeEmployeePlanSummary(plan, { today });

  // A normal investor gets half the shares (50 % salary tax) for the same 2,000 cash.
  const n = computeNormalInvestor(plan, { today, summary: s });
  const normalGain = 20 * 200 - 2000;
  close(n.unrealisedProfit, normalGain - normalGain * 0.27);
  close(n.advantage, s.totalProfit - n.totalProfit);
  assert.ok(n.advantage > 0);

  // 2,000 a month, sell up to the 10,000 threshold each year at 200 a share.
  const f = buildForwardPlan(plan, { today, years: 2, summary: s });
  assert.equal(f.rows[0].purchases, 7); // Jun–Dec 2026
  close(f.rows[1].boughtValue, 24000);
  close(f.rows[1].sellValue, 10000);
  close(f.yearlyExcess, 14000);

  const q = sellNowQuote(plan, 10, { today, summary: s });
  close(q.value, 2000);
  close(q.tax, 2000 * 0.27);
  close(q.realCost, 10 * 50);
});

test('price history: peaks, trend and moving average', () => {
  const points = [];
  for (let i = 0; i < 120; i += 1) {
    const d = new Date(Date.UTC(2022, 0, 3 + i * 7)).toISOString().slice(0, 10);
    const close = 100 * 1.002 ** i + (i === 40 ? 60 : 0) + (i === 90 ? 50 : 0);
    points.push({ date: d, close });
  }
  const a = analyzeHistory(points);
  assert.deepEqual(a.peaks.map((p) => p.index), [40, 90]);
  assert.equal(a.high.date, points[90].date);
  assert.ok(a.trendPctPerYear > 5 && a.trendPctPerYear < 20);
  assert.equal(a.ma[24], null);
  assert.ok(a.ma[25] > 0);
  const payload = {
    chart: { result: [{ timestamp: [1700000000, 1700604800], indicators: { quote: [{ close: [10, null] }] } }] },
  };
  assert.deepEqual(normalizeHistory(payload), [{ date: '2023-11-14', close: 10 }]);
});

test('profit over time ends at the total profit', () => {
  const plan = planWith({ currentPrice: 300, salaryMarginalTaxPct: 50 });
  plan.purchases = [
    { date: '2026-01-08', amount: 2000, shares: 20, price: 100 },
    { date: '2026-02-10', amount: 2000, shares: 10, price: 200 },
  ];
  plan.sales = [{ date: '2026-03-15', shares: 10, price: 250 }];
  const s = computeEmployeePlanSummary(plan, { today: new Date('2026-06-01T12:00:00') });
  const last = s.series[s.series.length - 1];
  close(last.profit, s.totalProfit);
  close(last.realised, s.realisedProfit);
  assert.equal(s.series[0].realised, 0);
  close(s.series[2].realised, s.realisedProfit);
});

test('break-even: how far the share can fall before the plan loses to taking the salary', () => {
  const o = { contribution: 9794, salaryTaxPct: 42, lowPct: 27, highPct: 42, threshold: 79400 };
  // Flat price, sold after a year: 117,528 sold a year, 31.9 % tax, against 5,680.52 a month.
  const flat = esp.returnVsShare({ ...o, shareReturnPct: 0, holdYears: 1 });
  close(flat.netCost, 5680.52);
  close(flat.yearlySale, 117528);
  close(flat.annualReturnPct, 17.47, 0.01);
  close(esp.breakEvenShareReturn({ ...o, holdYears: 1 }), -17.47, 0.01);
  close(esp.returnVsShare({ ...o, shareReturnPct: -17.47, holdYears: 1 }).annualReturnPct, 0, 0.02);
  // With a target: the share return that gives a 5 % return on net cost.
  const bench = esp.breakEvenShareReturn({ ...o, holdYears: 1 }, 5);
  close(esp.returnVsShare({ ...o, shareReturnPct: bench, holdYears: 1 }).annualReturnPct, 5, 0.01);
  // Holding longer spreads the one-off tax advantage over more years.
  close(esp.breakEvenShareReturn({ ...o, holdYears: 3 }), -6.2, 0.01);
  // All at the high rate (no threshold): the tax advantage disappears, break-even at 0 %.
  close(esp.breakEvenShareReturn({ ...o, threshold: 0, holdYears: 1 }), 0, 0.01);
});

test('annualized return over the last years of a price history', () => {
  const points = [
    { date: '2021-12-01', close: 100 },
    { date: '2023-12-01', close: 110 },
    { date: '2025-12-01', close: 121 },
    { date: '2026-12-01', close: 133.1 },
  ];
  close(esp.annualizedReturnPct(points, 1, new Date('2026-12-01T12:00:00Z')), 10, 0.1);
  close(esp.annualizedReturnPct(points, 5, new Date('2026-12-01T12:00:00Z')), 5.88, 0.05);
  assert.equal(esp.annualizedReturnPct(points, 10, new Date('2026-12-01T12:00:00Z')), null);
});

test('historical years replay the schedule on real daily prices', () => {
  // A share that rises 10 % a year, priced every calendar day from 2019 to mid-2022.
  const daily = [];
  const start = Date.UTC(2019, 0, 1);
  for (let d = 0; d < 365 * 3.5; d += 1) {
    const date = new Date(start + d * 86400000).toISOString().slice(0, 10);
    daily.push({ date, open: 100 * 1.1 ** (d / 365) });
  }
  const o = { contribution: 9794, salaryTaxPct: 42, lowPct: 27, highPct: 42, threshold: 79400 };
  const years = esp.historicalYears(daily, { ...o, holdYears: 1 });
  // The year the data starts in is skipped; 2020 is the only year whose purchases and sales are all in the data.
  assert.deepEqual(years.map((y) => [y.year, y.soldIn]), [[2020, 2021]]);
  close(years[0].shareReturnPct, 10, 0.1);
  // On the same footing as the break-even calculation.
  close(years[0].yourReturnPct, esp.returnVsShare({ ...o, shareReturnPct: years[0].shareReturnPct }).annualReturnPct, 1e-6);
  assert.deepEqual(esp.historicalYears(daily.slice(0, 200), o), []);
});

test('sellTiming: sell immediately and invest, or hold Demant a year', () => {
  const o = { contribution: 9794, salaryTaxPct: 42, lowPct: 27, highPct: 42, threshold: 79400 };
  const t = esp.sellTiming({ ...o, demantPct: 0, marketPct: 7 });
  close(t.yearCost, 68166.24, 0.01);
  close(t.now.kept, 80076.24, 0.01); // 117,528 sold at once, 37,452 share tax
  close(t.now.gain, 5605.34, 0.01);
  close(t.now.gainTax, 2354.24, 0.01); // the gain lands above the threshold: 42 %
  close(t.hold.end, 80076.24, 0.01); // Demant unchanged: the same as selling at once, without the market gain
  // Both gains are taxed at 42 % here, but holding puts 117,528 to work instead of 80,076.
  close(t.breakEvenDemantPct, 7 * (80076.24 / 117528), 0.01);
  const up = esp.sellTiming({ ...o, demantPct: 10, marketPct: 7 });
  assert.ok(up.hold.end > up.now.end);
});
