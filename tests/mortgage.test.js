import test from 'node:test';
import assert from 'node:assert/strict';
import { OSTERBRO_LOAN, annuityPayment, mortgageSchedule, rateOn, scheduleByYear } from '../src/mortgage.js';
import { mortgageScheduleCard } from '../src/mortgageView.js';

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

test('the Østerbro schedule matches the spreadsheet term by term', () => {
  const rows = mortgageSchedule(OSTERBRO_LOAN);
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
  near(rows[1].deduction, 14821.675785681478, 1e-6, 'deduction');
});

test('the Østerbro loan is paid off exactly; totals match the spreadsheet', () => {
  const rows = mortgageSchedule(OSTERBRO_LOAN);
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  near(sum('repayment'), 8241000, 1e-6, 'repaid');
  assert.equal(rows[rows.length - 1].balance, 0);
  assert.equal(rows[rows.length - 1].date, '2056-12-31');
  // Excel C6 / C9 (it leaves a few kroner in tail rows; the last term here pays what is left).
  near(sum('total'), 13050245.914820306, 5, 'total paid');
  near(sum('interestAndContribution'), 4809245.91482028, 5, 'interest and contribution');
});

test('scheduleByYear sums each calendar year', () => {
  const y2026 = scheduleByYear(mortgageSchedule(OSTERBRO_LOAN)).find((y) => y.year === 2026);
  assert.equal(y2026.terms, 4);
  near(y2026.interest, 185751.89, 0.01);
  near(y2026.contribution, 55986, 1e-9);
  near(y2026.repayment, 201961.86, 0.01);
  near(y2026.balance, 8002742.04, 0.01);
});

test('mortgageScheduleCard shows years and every term, in Danish', () => {
  const html = mortgageScheduleCard(OSTERBRO_LOAN, '2026-12-06');
  assert.match(html, /betalingsplan/);
  assert.match(html, /<td>12\.2026<\/td>/);
  assert.match(html, /110\.794/);
  assert.match(html, /Restgæld/);
  assert.match(html, /udbetalt 1\.11\.2025/);
});
