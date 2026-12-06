import test from 'node:test';
import assert from 'node:assert/strict';
import { HOUSEHOLD_LOAN, annuityPayment, mortgageSchedule, rateOn, scheduleByYear, taxRatesFor } from '../src/mortgage.js';
import { mortgageScheduleCard } from '../src/mortgageView.js';

// The spreadsheet as it was: contribution rounded, no reset in 2027 (the payment kept, 2.6388%).
const EXCEL_LOAN = {
  ...HOUSEHOLD_LOAN,
  terms: undefined, // no end date: the fixed payment runs until the loan is repaid
  payment: annuityPayment(8204704, 0.0228496 / 4, 116),
  roundContribution: true,
  deduction: undefined,
  deductionRate: 0.243,
  rates: [{ from: '2026-01-01', annualPct: 2.28496 }, { from: '2027-01-01', annualPct: 2.6388 }],
};

const near = (a, b, tol = 0.01, msg = '') => assert.ok(Math.abs(a - b) <= tol, `${msg} ${a} ≠ ${b}`);

test('annuityPayment matches the spreadsheet (Realkreditlån C25)', () => {
  near(annuityPayment(8204704, 0.0228496 / 4, 116), 96928.43576769094, 1e-6);
  assert.equal(annuityPayment(1200, 0, 12), 100);
});

test('rateOn picks the latest rate in force', () => {
  const rates = [{ from: '2026-01-01', annualPct: 2 }, { from: '2027-01-01', perTerm: 0.01 }];
  assert.equal(rateOn(rates, '2026-06-30'), 0.005);
  assert.equal(rateOn(rates, '2027-03-31'), 0.01);
  assert.equal(rateOn(rates, '2025-12-31'), 0.005);
});

test('the schedule matches the spreadsheet term by term', () => {
  const rows = mortgageSchedule(EXCEL_LOAN);
  // Excel "Realkreditlån" rows 70–75: [Ydelse før bidrag, Bidrag, Samlet ydelse, Rente, Afdrag, Restgæld]
  const excel = [
    ['2025-12-31', 61290.60511956521, 9562.112918478262, 70852.71803804347, 24994.50511956522, 36296.1, 8204703.9],
    ['2026-03-31', 96928.43576769094, 14126, 111054.43576769094, 46868.550558359995, 50059.88520933095, 8154644.014790669],
    ['2026-06-30', 96928.43576769094, 14040, 110968.43576769094, 46582.58847009021, 50345.84729760073, 8104298.167493069],
    ['2026-09-30', 96928.43576769094, 13954, 110882.43576769094, 46294.9928519874, 50633.44291570354, 8053664.724577365],
    ['2026-12-31', 96928.43576769094, 13866, 110794.43576769094, 46005.754372675736, 50922.68139501521, 8002742.043182351],
    ['2027-03-31', 96928.43576769094, 13779, 110707.43576769094, 52794.089258873966, 44134.346508816976, 7958607.696673534],
  ];
  excel.forEach(([date, payment, contribution, total, interest, repayment, balance], i) => {
    const r = rows[i];
    assert.equal(r.date, date);
    near(r.payment, payment, 1e-6, `payment ${date}`);
    near(r.contribution, contribution, 1e-6, `contribution ${date}`);
    near(r.total, total, 1e-6, `total ${date}`);
    near(r.interest, interest, 1e-6, `interest ${date}`);
    near(r.repayment, repayment, 1e-6, `repayment ${date}`);
    near(r.balance, balance, 1e-6, `balance ${date}`);
  });
  assert.equal(rows[0].stub, true);
  near(rows[1].deduction, 14821.675785681478, 1e-6, 'deduction'); // the spreadsheet's 24.3%
});

test('the spreadsheet loan is paid off exactly; totals match the spreadsheet', () => {
  const rows = mortgageSchedule(EXCEL_LOAN);
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  near(sum('repayment'), 8241000, 1e-6, 'repaid');
  assert.equal(rows[rows.length - 1].balance, 0);
  assert.equal(rows[rows.length - 1].date, '2056-12-31');
  // Excel C6 / C9 (it leaves a few kroner in tail rows; the last term here pays what is left).
  near(sum('total'), 13050245.914820306, 5, 'total paid');
  near(sum('interestAndContribution'), 4809245.91482028, 5, 'interest and contribution');
});

test('scheduleByYear sums each calendar year', () => {
  const y2026 = scheduleByYear(mortgageSchedule(EXCEL_LOAN)).find((y) => y.year === 2026);
  assert.equal(y2026.terms, 4);
  near(y2026.interest, 185751.89, 0.01);
  near(y2026.contribution, 55986, 1e-9);
  near(y2026.repayment, 201961.86, 0.01);
  near(y2026.balance, 8002742.04, 0.01);
});

test('2026: interest and contribution match what the bank charged', () => {
  const rows = mortgageSchedule(HOUSEHOLD_LOAN).filter((r) => r.date.startsWith('2026'));
  [60995, 60622.85, 60248.56, 59872.15].forEach((paid, i) => near(rows[i].interestAndContribution, paid, 0.015, rows[i].date));
});

test('2027: the rate reset matches the bank letter of 24.11.2026 to the øre', () => {
  const rows = mortgageSchedule(HOUSEHOLD_LOAN);
  const t = rows.filter((r) => r.date.startsWith('2027'));
  // Jyske Realkredit: [Ydelse før skat, Renter og bidrag, Afdrag, Restgæld]
  const bank = [
    [125275.0, 82460.65, 42814.35, 7959926.95],
    [125201.28, 82019.48, 43181.8, 7916745.15],
    [125126.94, 81574.54, 43552.4, 7873192.75],
    [125051.95, 81125.77, 43926.18, 7829266.57],
  ];
  bank.forEach(([total, rb, repayment, balance], i) => {
    near(t[i].total, total, 0.015, `total ${t[i].date}`);
    near(t[i].interestAndContribution, rb, 0.015, `renter og bidrag ${t[i].date}`);
    near(t[i].repayment, repayment, 0.015, `afdrag ${t[i].date}`);
    near(t[i].balance, balance, 0.015, `restgæld ${t[i].date}`);
  });
  assert.equal(t[0].reset, true);
  const y = scheduleByYear(rows).find((x) => x.year === 2027);
  near(y.total, 500655.17, 0.02);
  near(y.interestAndContribution, 327180.44, 0.02);
  near(y.repayment, 173474.73, 0.02);
  // Still 117 terms, the last in 12.2054 as in the bank's plan.
  assert.equal(rows.length, 117);
  assert.equal(rows.at(-1).date, '2054-12-31');
  assert.equal(rows.at(-1).balance, 0);
});

test('mortgageScheduleCard shows years and every term, in Danish', () => {
  const html = mortgageScheduleCard(HOUSEHOLD_LOAN, '2026-12-06');
  assert.match(html, /betalingsplan/);
  assert.match(html, /<td>12\.2026<\/td>/);
  assert.match(html, /125\.275/);
  assert.match(html, /Restgæld/);
  assert.match(html, /udbetalt 1\.11\.2025/);
});

test('rentefradrag: 24.19% on all, plus 8% on the first 50,000 kr each per year', () => {
  const y = scheduleByYear(mortgageSchedule(HOUSEHOLD_LOAN)).find((x) => x.year === 2027);
  near(y.deduction, y.interestAndContribution * 0.2419 + 100000 * 0.08, 0.01);
  // The first term of the year takes the whole 8% (82,460 < 100,000), the second the rest.
  const t = mortgageSchedule(HOUSEHOLD_LOAN).filter((r) => r.date.startsWith('2027'));
  near(t[0].deduction, t[0].interestAndContribution * 0.3219, 0.01);
  near(t[2].deduction, t[2].interestAndContribution * 0.2419, 0.01);
  // The bank's after-tax figure is the 24.19% part only.
  near(t[0].total - t[0].interestAndContribution * 0.2419, 105327.77, 0.02);
});

test('taxRatesFor: each person their own year, else the latest earlier, else the fallback', () => {
  const rows = [
    { owner: 'Christian', year: 2025, kommuneskat_pct: 23.39, kirkeskat_pct: 0.8 },
    { owner: 'Christian', year: 2027, kommuneskat_pct: 23.39, kirkeskat_pct: 0 },
  ];
  const r = taxRatesFor(rows, ['Christian', 'Janne'], 24.19);
  near(r.pctFor(2026)[0], 24.19, 1e-9);
  near(r.pctFor(2027)[0], 23.39, 1e-9);
  near(r.pctFor(2024)[0], 24.19, 1e-9); // before the first row: the earliest
  assert.equal(r.used(2026)[1].fallback, true);
});

test('the deduction uses the average of the two people\'s rates', () => {
  const rows = [
    { owner: 'Christian', year: 2025, kommuneskat_pct: 23.39, kirkeskat_pct: 0.8 },
    { owner: 'Janne', year: 2025, kommuneskat_pct: 23.39, kirkeskat_pct: 0 },
  ];
  const r = taxRatesFor(rows);
  const loan = { ...HOUSEHOLD_LOAN, deduction: { ...HOUSEHOLD_LOAN.deduction, basePctFor: r.pctFor } };
  const y = scheduleByYear(mortgageSchedule(loan)).find((x) => x.year === 2027);
  near(y.deduction, y.interestAndContribution * 0.2379 + 100000 * 0.08, 0.01);
});

test('mortgageDeductionYear: half each, own rate, 8% on the first 50,000 each', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { mortgageDeductionYear } = await import('../src/taxes.js');
  const rows = [
    { owner: 'Christian', year: 2025, kommuneskat_pct: 23.39, kirkeskat_pct: 0.8 },
    { owner: 'Janne', year: 2025, kommuneskat_pct: 23.39, kirkeskat_pct: 0 },
  ];
  const m = mortgageDeductionYear(2027, rows);
  near(m.cost, 327180.44, 0.02);
  const c = m.people.find((p) => p.owner === 'Christian');
  const j = m.people.find((p) => p.owner === 'Janne');
  near(c.cost, 163590.22, 0.01);
  near(c.base, 163590.22 * 0.2419, 0.01);
  near(j.base, 163590.22 * 0.2339, 0.01);
  near(c.extra, 4000, 1e-9);
  assert.equal(c.rateYear, 2025);
  // Same total as the schedule's own deduction.
  const loan = { ...HOUSEHOLD_LOAN, deduction: { ...HOUSEHOLD_LOAN.deduction, basePctFor: taxRatesFor(rows).pctFor } };
  near(m.total, scheduleByYear(mortgageSchedule(loan)).find((x) => x.year === 2027).deduction, 0.01);
  assert.equal(mortgageDeductionYear(2060, rows), null);
});
