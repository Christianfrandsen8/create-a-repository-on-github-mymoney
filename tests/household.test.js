import test from 'node:test';
import assert from 'node:assert/strict';

import {
  airbnbSummary,
  createDefaultHousehold,
  filterHousehold,
  householdOverview,
  monthlyAmount,
  mortgageDebt,
  pricePerM2,
  sellPriceFromForm,
  withPropertyFacts,
  normalizeHousehold,
  pensionSummary,
  propertySummary,
  spendingSummary,
} from '../src/household.js';

const close = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≈ ${b}`);

test('the three properties always exist, stored values are kept', () => {
  const h = normalizeHousehold({ properties: [{ id: 'home', value: 4000000 }], pensions: [{ id: 'p1' }] });
  assert.deepEqual(h.properties.map((p) => p.id), ['home', 'sydhavnen', 'osterbro']);
  assert.equal(h.properties[0].value, 4000000);
  assert.equal(h.properties[0].owner, 'Joint');
  assert.equal(h.properties[1].owner, 'Christian');
  assert.deepEqual(h.properties[0].loans, []);
  assert.equal(h.pensions.length, 1);
  assert.deepEqual(normalizeHousehold(undefined), createDefaultHousehold());
});

test('property equity, loan to value and monthly cash flow', () => {
  const rental = propertySummary({
    kind: 'rental',
    value: 3000000,
    monthlyRent: 15000,
    monthlyCosts: 3000,
    loans: [
      { balance: 1500000, ratePct: 4, monthlyPayment: 7000 },
      { balance: 500000, ratePct: 5, monthlyPayment: 3000 },
    ],
  });
  close(rental.debt, 2000000);
  close(rental.equity, 1000000);
  close(rental.loanToValuePct, (2 / 3) * 100);
  close(rental.monthlyCashFlow, 15000 - 3000 - 10000);
  close(rental.grossYieldPct, 6);
  close(rental.interestMonthly, (1500000 * 0.04 + 500000 * 0.05) / 12);

  const home = propertySummary({ kind: 'home', value: 1000, monthlyRent: 500, loans: [] });
  close(home.rent, 0);
});

test('spending per month by category and owner', () => {
  const items = [
    { category: 'Food & groceries', amount: 6000, owner: 'Joint' },
    { category: 'Insurance', amount: 12000, frequency: 'yearly', owner: 'Janne' },
    { category: 'Transport', amount: 1500, frequency: 'quarterly', owner: 'Christian' },
  ];
  close(monthlyAmount(items[1]), 1000);
  const s = spendingSummary(items);
  close(s.monthly, 7500);
  close(s.yearly, 90000);
  assert.equal(s.categories[0].category, 'Food & groceries');
  close(s.byOwner.Janne, 1000);
});

test('pension totals per owner', () => {
  const s = pensionSummary([
    { owner: 'Janne', balance: 300000, monthlyContribution: 4000 },
    { owner: 'Christian', balance: 200000, monthlyContribution: 3000 },
    { owner: 'Janne', balance: 50000 },
  ]);
  close(s.total, 550000);
  close(s.byOwner.Janne, 350000);
  close(s.monthly, 7000);
});

test('Airbnb income this year, per night, upcoming and the last 12 months', () => {
  const today = new Date('2026-12-04T12:00:00');
  const s = airbnbSummary(
    [
      { checkIn: '2026-07-10', nights: 4, payout: 6000 },
      { checkIn: '2026-12-20', nights: 2, payout: 3000 },
      { checkIn: '2025-08-01', nights: 3, payout: 4000 },
    ],
    { today }
  );
  close(s.yearIncome, 9000);
  close(s.perNight, 1500);
  close(s.upcomingIncome, 3000);
  assert.equal(s.upcomingCount, 1);
  assert.equal(s.months.length, 12);
  assert.equal(s.months[11].key, '2026-12');
  close(s.monthlyAverage, 9000 / 12);
});

test('household net worth per person', () => {
  const household = normalizeHousehold({
    properties: [
      { id: 'home', value: 4000000, monthlyCosts: 2000, loans: [{ balance: 3000000, monthlyPayment: 12000 }] },
      { id: 'sydhavnen', value: 2000000, monthlyRent: 10000, monthlyCosts: 1000, loans: [{ balance: 1500000, monthlyPayment: 6000 }] },
    ],
    pensions: [{ owner: 'Janne', balance: 300000, monthlyContribution: 4000 }],
    spending: [{ amount: 10000 }],
  });
  const o = householdOverview({ household, investmentsByOwner: { Janne: 100000, Christian: 50000 } });
  close(o.netWorth, 150000 + 1000000 + 500000 + 300000);
  const janne = o.people.find((p) => p.owner === 'Janne');
  const christian = o.people.find((p) => p.owner === 'Christian');
  const joint = o.people.find((p) => p.owner === 'Joint');
  close(janne.total, 400000);
  close(christian.total, 50000 + 500000);
  close(joint.total, 1000000);
  close(o.monthly.housingCost, 14000);
  close(o.monthly.rentalCashFlow, 3000);
  close(o.monthly.spending, 10000);
});

test('owner filter keeps only that person, Airbnb follows the property', () => {
  const h = normalizeHousehold({
    pensions: [{ owner: 'Janne', balance: 1 }, { owner: 'Christian', balance: 2 }],
    spending: [{ owner: 'Joint', amount: 3 }],
    airbnb: [{ propertyId: 'home', payout: 4 }, { propertyId: 'sydhavnen', payout: 5 }],
  });
  const c = filterHousehold(h, 'Christian');
  assert.deepEqual(c.properties.map((p) => p.id), ['sydhavnen', 'osterbro']);
  assert.equal(c.pensions.length, 1);
  assert.equal(c.spending.length, 0);
  assert.deepEqual(c.airbnb.map((b) => b.payout), [5]);
  assert.equal(filterHousehold(h, 'ALL'), h);
  assert.equal(h.properties[0].name, 'Our Home ♥️');
  assert.equal(normalizeHousehold({ properties: [{ id: 'home', name: 'Home' }] }).properties[0].name, 'Our Home ♥️');

  const o = householdOverview({ household: h, investmentsByOwner: { Janne: 10, Christian: 20 }, owner: 'Janne' });
  assert.deepEqual(o.people.map((p) => p.owner), ['Janne']);
  assert.equal(o.investments, 10);
});

test('mortgageDebt: restgæld after the last term that has ended, ≈ when only planned', () => {
  const loan = {
    id: 'l1', name: 'Realkreditlån', principal: 1000000, firstTermEnd: '2026-03-31', terms: 120, termsPerYear: 4,
    rates: [{ from: '2026-01-01', annualPct: 4 }],
    paid: [{ date: '2026-03-31', total: 15000, interest: 10000, contribution: 0, repayment: 5000, balance: 995000 }],
  };
  assert.deepEqual(mortgageDebt([loan], '2026-05-01'), [{ id: 'l1', name: 'Realkreditlån', balance: 995000, date: '2026-03-31', estimate: false }]);
  const [planned] = mortgageDebt([loan], '2026-07-15');
  assert.equal(planned.date, '2026-06-30');
  assert.equal(planned.estimate, true);
  assert.ok(planned.balance < 995000);
  assert.equal(mortgageDebt([loan], '2026-01-01')[0].balance, 1000000);
});

test('propertySummary: the home friværdi = sell price − realkreditlån, left out until priced', () => {
  const m = [{ balance: 3000000 }];
  const home = { id: 'home', kind: 'home', value: 5000000, loans: [] };
  assert.equal(propertySummary(home, m).equity, 2000000);
  assert.equal(propertySummary({ ...home, value: 0 }, m).debt, 0);
  assert.equal(propertySummary({ ...home, kind: 'rental' }, m).debt, 0);
  const o = householdOverview({ household: { properties: [home] }, mortgages: m });
  assert.equal(o.propertyEquity, 2000000);
});

test('sellPriceFromForm: a changed kr/m² works the sell price out, else the typed price stays', () => {
  assert.deepEqual(sellPriceFromForm({ value: 0, areaM2: 120, m2Price: 82000, m2PriceShown: 0 }), { value: 9840000, areaM2: 120 });
  assert.deepEqual(sellPriceFromForm({ value: 10000000, areaM2: 120, m2Price: 82000, m2PriceShown: 82000 }), { value: 10000000, areaM2: 120 });
  assert.deepEqual(sellPriceFromForm({ value: 9000000, areaM2: 0, m2Price: 82000, m2PriceShown: 0 }), { value: 9000000, areaM2: 0 });
  assert.equal(pricePerM2({ value: 9840000, areaM2: 120 }), 82000);
});

test('propertySummary: price increase since purchase', () => {
  const s = propertySummary({ id: 'home', kind: 'home', value: 9900000, purchasePrice: 9000000, loans: [] });
  assert.equal(s.gain, 900000);
  close(s.gainPct, 10);
  assert.equal(propertySummary({ id: 'home', kind: 'home', value: 9900000, loans: [] }).gainPct, null);
});

test('withPropertyFacts: the ejendom table wins over the app state', () => {
  const p = withPropertyFacts({ id: 'home', purchasePrice: 1, areaM2: 2 }, { koebspris: '9200000', koebsdato: '2025-11-01', areal_m2: '120.00' });
  assert.deepEqual([p.purchasePrice, p.purchaseDate, p.areaM2], [9200000, '2025-11-01', 120]);
  assert.equal(withPropertyFacts({ purchasePrice: 5 }, undefined).purchasePrice, 5);
});
