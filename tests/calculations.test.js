import test from 'node:test';
import assert from 'node:assert/strict';

import {
  computeHoldingMetrics,
  computePortfolioSummary,
  computeScheduleSummary,
  convertCurrency,
  filterHoldings,
  generatePerformanceSeries,
  getMonthlyEquivalent,
  getNextExecutionDate,
  projectPortfolioGrowth,
} from '../src/calculations.js';
import { PortfolioStore } from '../src/store.js';
import { createSampleState } from '../src/sampleData.js';

test('convertCurrency converts accurately via EUR reference rates', () => {
  assert.equal(convertCurrency(100, 'NOK', 'NOK'), 100);
  const eurToNok = convertCurrency(100, 'EUR', 'NOK');
  assert.ok(eurToNok > 1100 && eurToNok < 1250);
  const roundTrip = convertCurrency(eurToNok, 'NOK', 'EUR');
  assert.ok(Math.abs(roundTrip - 100) < 1e-9);
});

test('computeHoldingMetrics computes market value, cost basis, return, and daily change', () => {
  const metrics = computeHoldingMetrics(
    {
      id: 'h1',
      name: 'Test ETF',
      platform: 'Interactive Brokers',
      assetType: 'ETF',
      owner: 'Joint',
      quantity: 10,
      avgCost: 100,
      currentPrice: 120,
      currency: 'EUR',
      dailyChangePct: 2,
    },
    'EUR'
  );

  assert.equal(metrics.marketValue, 1200);
  assert.equal(metrics.costBasis, 1000);
  assert.equal(metrics.unrealizedGain, 200);
  assert.equal(metrics.returnPct, 20);
  // Previous value was 1200 / 1.02 = 1176.470588..., dailyChange ~ 23.5294
  assert.ok(Math.abs(metrics.dailyChange - (1200 - 1200 / 1.02)) < 1e-6);
});

test('computePortfolioSummary aggregates platforms, asset types, owners, and cash', () => {
  const holdings = [
    {
      id: '1',
      name: 'Global Index',
      platform: 'Nordnet',
      assetType: 'Index Fund',
      owner: 'Janne',
      quantity: 100,
      avgCost: 100,
      currentPrice: 150,
      currency: 'NOK',
      dailyChangePct: 1,
    },
    {
      id: '2',
      name: 'Cash Buffer',
      platform: 'High-Yield Savings',
      assetType: 'Cash / Savings',
      owner: 'Joint',
      quantity: 5000,
      avgCost: 1,
      currentPrice: 1,
      currency: 'NOK',
      dailyChangePct: 0,
    },
  ];

  const summary = computePortfolioSummary(holdings, 'NOK');
  assert.equal(summary.totalValue, 20000);
  assert.equal(summary.totalCostBasis, 15000);
  assert.equal(summary.totalGain, 5000);
  assert.equal(summary.cashValue, 5000);
  assert.equal(summary.investedValue, 15000);
  assert.equal(summary.byPlatform.length, 2);
  assert.equal(summary.byPlatform[0].label, 'Nordnet');
  assert.equal(summary.byPlatform[0].sharePct, 75);
});

test('filterHoldings filters by platform, owner, and search query', () => {
  const state = createSampleState();
  const nordnetOnly = filterHoldings(state.holdings, { platform: 'Nordnet', owner: 'ALL' });
  assert.ok(nordnetOnly.length > 0);
  assert.ok(nordnetOnly.every((h) => h.platform === 'Nordnet'));

  const searchBtc = filterHoldings(state.holdings, { search: 'btc' });
  assert.equal(searchBtc.length, 1);
  assert.equal(searchBtc[0].ticker, 'BTC');
});

test('schedule monthly equivalents and execution date calculations work accurately', () => {
  const weekly = { active: true, amount: 1000, currency: 'NOK', frequency: 'weekly' };
  const quarterly = { active: true, amount: 3000, currency: 'NOK', frequency: 'quarterly' };
  const paused = { active: false, amount: 5000, currency: 'NOK', frequency: 'monthly' };

  assert.ok(Math.abs(getMonthlyEquivalent(weekly, 'NOK') - (1000 * 52) / 12) < 1e-6);
  assert.equal(getMonthlyEquivalent(quarterly, 'NOK'), 1000);
  assert.equal(getMonthlyEquivalent(paused, 'NOK'), 0);

  const ref = new Date(2026, 4, 18); // May 18, 2026
  const nextOn15 = getNextExecutionDate({ frequency: 'monthly', dayOfMonth: 15 }, ref);
  assert.equal(nextOn15.getMonth(), 5); // June
  assert.equal(nextOn15.getDate(), 15);

  const nextOn25 = getNextExecutionDate({ frequency: 'monthly', dayOfMonth: 25 }, ref);
  assert.equal(nextOn25.getMonth(), 4); // May
  assert.equal(nextOn25.getDate(), 25);
});

test('computeScheduleSummary tracks executed vs remaining monthly targets', () => {
  const now = new Date(2026, 11, 3);
  const schedules = [
    {
      id: 's1',
      title: 'Plan A',
      platform: 'Nordnet',
      owner: 'Joint',
      amount: 4000,
      currency: 'NOK',
      frequency: 'monthly',
      dayOfMonth: 1,
      active: true,
    },
    {
      id: 's2',
      title: 'Plan B',
      platform: 'Interactive Brokers',
      owner: 'Joint',
      amount: 6000,
      currency: 'NOK',
      frequency: 'monthly',
      dayOfMonth: 20,
      active: true,
    },
  ];
  const logs = [{ id: 'e1', scheduleId: 's1', monthKey: '2026-12' }];
  const summary = computeScheduleSummary(schedules, logs, 'NOK', now);

  assert.equal(summary.monthlyCommitment, 10000);
  assert.equal(summary.executedThisMonthAmount, 4000);
  assert.equal(summary.remainingThisMonthAmount, 6000);
  assert.equal(summary.thisMonthProgressPct, 40);
});

test('PortfolioStore supports adding custom platform holdings, executing schedules, and JSON/CSV export', () => {
  const store = new PortfolioStore(createSampleState());
  const customHolding = store.upsertHolding({
    name: 'Saxo S&P 500',
    ticker: 'CSPX',
    platform: 'Saxo Bank',
    assetType: 'ETF',
    owner: 'Maya',
    quantity: 10,
    avgCost: 500,
    currentPrice: 550,
    currency: 'USD',
  });

  assert.ok(store.getAllPlatforms().includes('Saxo Bank'));
  assert.ok(store.getAllOwners().includes('Maya'));
  assert.equal(store.getState().holdings[0].id, customHolding.id);

  // Execute schedule linked to Nordnet Global Index and verify units increase
  const targetBefore = store.getState().holdings.find((h) => h.id === 'hold-nordnet-global');
  const qtyBefore = targetBefore.quantity;
  store.executeSchedule('sched-nordnet-global', {
    updateHolding: true,
    now: new Date(2026, 11, 3),
  });
  const targetAfter = store.getState().holdings.find((h) => h.id === 'hold-nordnet-global');
  assert.ok(targetAfter.quantity > qtyBefore);

  // Export and re-import JSON
  const json = store.exportJSON();
  const csv = store.exportHoldingsCSV();
  assert.ok(csv.includes('Saxo Bank'));

  const freshStore = new PortfolioStore();
  freshStore.clearAllData();
  assert.equal(freshStore.getState().holdings.length, 0);
  freshStore.importJSON(json);
  assert.ok(freshStore.getState().holdings.some((h) => h.platform === 'Saxo Bank'));
});

test('projectPortfolioGrowth and generatePerformanceSeries produce anchored curves', () => {
  const proj = projectPortfolioGrowth({
    startingValue: 100000,
    monthlyContribution: 5000,
    annualReturnPct: 7,
    years: 10,
  });
  assert.equal(proj.points.length, 11);
  assert.equal(proj.finalContributed, 100000 + 5000 * 120);
  assert.ok(proj.finalValue > proj.finalContributed);

  const series = generatePerformanceSeries(500000, 400000, 2500, '1Y');
  assert.equal(series[series.length - 1].value, 500000);
  assert.equal(series[series.length - 1].costBasis, 400000);
});

test('PortfolioStore.applyPostingChoices saves many category picks with one notify', () => {
  const store = new PortfolioStore(createSampleState());
  const h = store.getHousehold();
  h.bankOverrides = { 'a|1': 'food' };
  h.privateOneOffs = { 'a|2': true };
  let calls = 0;
  store.subscribe(() => calls++);
  store.applyPostingChoices({
    labels: { 'a|1': 'oneoff', 'a|2': 'gifts', 'a|3': 'health' },
    moves: { 'b|1': 'bolig|varme', 'b|2': '' },
  });
  const after = store.getHousehold();
  assert.equal(calls, 1);
  assert.deepEqual(after.privateOneOffs, { 'a|1': true });
  assert.deepEqual(after.bankOverrides, { 'a|1': 'food', 'a|2': 'gifts', 'a|3': 'health' });
  assert.deepEqual(after.postMoves, { 'b|1': 'bolig|varme' });
});

test('PortfolioStore.applyPostingChoices: a 2A line, and a category that takes a posting out of 2A', () => {
  const store = new PortfolioStore(createSampleState());
  store.getHousehold().privateMoves = { 'a|9': 'Frisør|' };
  store.applyPostingChoices({ labels: { 'a|1': '2a:Transport|Diesel', 'a|2': '-:gifts', 'a|9': 'health' } });
  const h = store.getHousehold();
  assert.deepEqual(h.privateMoves, { 'a|1': 'Transport|Diesel', 'a|2': '-' });
  assert.equal(h.bankOverrides['a|2'], 'gifts');
  assert.equal(h.bankOverrides['a|9'], 'health');
  assert.equal(h.bankOverrides['a|1'], undefined);
});
