import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_DEDUCTION,
  annuityPayment,
  LOAN_HOUSING_LABEL,
  averageHousing,
  firstTermShare,
  loanFromDb,
  loanWithTaxRates,
  matchLoanPayments,
  mortgageSchedule,
  rateOn,
  scheduleByYear,
  taxRatesFor,
  termCount,
} from '../src/mortgage.js';

// The loan as first set up in code (spreadsheet stub + the bank letter's reset in 2027).
const HOUSEHOLD_LOAN = {
  id: 'realkredit',
  name: 'Realkreditlån',
  principal: 8241000,
  payoutDate: '2025-11-01',
  firstTermEnd: '2025-12-31',
  terms: 117,
  termsPerYear: 4,
  contributionRate: 0.00172175,
  rates: [
    { from: '2026-01-01', annualPct: 2.28496 },
    { from: '2027-01-01', annualPct: 3.43292, reset: true, balance: 8002741.3 },
  ],
  stub: { share: 62 / 92, ratePerTerm: 0.018002 / 4, repayment: 36296.1 },
  deduction: DEFAULT_DEDUCTION,
};

// The same loan as rows of laan, laan_satser and laan_betalinger.
const LAAN = {
  id: 'L1',
  navn: 'Realkreditlån',
  laangiver: 'Jyske Realkredit',
  ejer: 'Fælles',
  hovedstol: 8241000,
  udbetalt: '2025-11-01',
  foerste_termin: '2025-12-31',
  sidste_termin: '2054-12-31',
  terminer_pr_aar: 4,
  laanetype: 'annuitet',
  bank_konto: '1234 5678901',
  bank_kategori: 'Realkreditlån',
};
const SATSER = [
  ['2025-11-01', 1.8002],
  ['2026-01-01', 2.28496],
  ['2027-01-01', 3.43292],
].map(([gaelder_fra, rentesats]) => ({ laan_id: 'L1', gaelder_fra, rentesats: String(rentesats), bidragssats: '0.6887' }));
const BETALINGER = [
  ['2025-12-31', 70852.72, 24994.51, 9562.11, 36296.1, 8204703.9],
  ['2026-03-31', 111055.07, 46868.55, 14126.45, 50060.07, 8154643.83],
  ['2026-06-30', 110968.88, 46582.59, 14040.26, 50346.03, 8104297.8],
  ['2026-09-30', 110882.19, 46294.99, 13953.57, 50633.63, 8053664.17],
].map(([termin, ydelse, rente, bidrag, afdrag, restgaeld], i) => ({
  laan_id: 'L1',
  termin,
  ydelse,
  rente,
  bidrag,
  afdrag,
  restgaeld,
  bank_konto: '1234 5678901',
  bank_noegle: `k${i}`,
}));
const bankRow = (dato, beloeb, noegle, extra = {}) => ({ konto_nummer: '1234 5678901', noegle, dato, beloeb, kategori: 'Realkreditlån', ...extra });
import { taxChecks, taxCheckCard, paymentChecks, paymentCheckBlock, mortgageChartsBlock, loanDetailsCard, loanPaymentsCard, loanPostings, loanRatesCard, loanStatusBlock, mortgageScheduleCard } from '../src/mortgageView.js';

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
  assert.match(html, /<summary>Betalingsplan<\/summary>/);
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
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const m = mortgageDeductionYear(2027, rows, [loan]);
  near(m.cost, 327180.44, 0.5);
  const c = m.people.find((p) => p.owner === 'Christian');
  const j = m.people.find((p) => p.owner === 'Janne');
  near(c.cost, m.cost / 2, 0.01);
  near(c.base, (m.cost / 2) * 0.2419, 0.01);
  near(j.base, (m.cost / 2) * 0.2339, 0.01);
  near(c.extra, 4000, 1e-9);
  assert.equal(c.rateYear, 2025);
  assert.deepEqual(m.loans, ['Realkreditlån']);
  // 2026 uses the bank's figures for the paid terms.
  const m26 = mortgageDeductionYear(2026, rows, [loan]);
  near(m26.cost, 60995 + 60622.85 + 60248.56 + 59872.15, 0.5);
  // A loan in one name is all that person's.
  const own = loanFromDb({ ...LAAN, id: 'L2', ejer: 'Janne' }, SATSER.map((r) => ({ ...r, laan_id: 'L2' })), []);
  const both = mortgageDeductionYear(2027, rows, [loan, own]);
  assert.ok(both.people.find((p) => p.owner === 'Janne').cost > both.people.find((p) => p.owner === 'Christian').cost);
  assert.equal(mortgageDeductionYear(2060, rows, [loan]), null);
});

test('mortgageDeductionYear reproduces the årsopgørelse 2025: rubrik 41 17,278 each', async () => {
  globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };
  const { mortgageDeductionYear } = await import('../src/taxes.js');
  const rows = ['Christian', 'Janne'].map((owner) => ({ owner, year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0.8 }));
  const m = mortgageDeductionYear(2025, rows, [loanFromDb(LAAN, SATSER, BETALINGER)]);
  near(m.cost, 24994.51 + 9562.11, 0.01);
  for (const p of m.people) {
    near(p.cost, 17278.31, 0.01);
    assert.equal(Math.round(p.cost), 17278); // rubrik 41 on both årsopgørelser (this loan's part)
    near(p.base, 4198.63, 0.01); // × 24.3 %
    near(p.extra, 1382.26, 0.01); // 8 % nedslag
  }
});

test('loanFromDb: paid terms as the bank charged them, then the plan from the last balance', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  assert.equal(termCount('2025-12-31', '2054-12-31'), 117);
  const rows = mortgageSchedule(loan);
  assert.equal(rows.length, 117);
  assert.equal(rows.at(-1).date, '2054-12-31');
  assert.equal(rows.at(-1).balance, 0);
  assert.deepEqual(rows.slice(0, 4).map((r) => r.paid), [true, true, true, true]);
  assert.equal(rows[4].paid, undefined);
  near(rows[3].balance, 8053664.17, 1e-6);
  // 12.2026 from the plan: the bank's fixed payment before bidrag carried on, to the øre.
  near(rows[4].total, 110795.02, 0.005);
  near(rows[4].balance, 8002741.3, 0.005); // the restgæld Jyske's letter of 24.11.2026 starts from
});

test('firstTermShare: days from the payout out of a full term', () => {
  assert.equal(firstTermShare('2025-11-01', '2025-12-31'), 60 / 92);
  assert.equal(firstTermShare('2025-10-30', '2025-12-31'), 62 / 92); // what Jyske charged
  assert.equal(firstTermShare('2025-09-30', '2025-12-31'), 1);
  assert.equal(firstTermShare(null, '2025-12-31'), 1);
});

test('loanFromDb without paid terms: a shorter first term, its repayment an estimate', () => {
  const loan = loanFromDb({ ...LAAN, udbetalt: '2025-10-30' }, SATSER, []);
  const rows = mortgageSchedule(loan);
  assert.equal(rows.length, 117);
  assert.equal(rows[0].stub, true);
  assert.equal(rows[0].estimate, true);
  // Interest and contribution as the bank charged them (24,994.51 and 9,562.11).
  near(rows[0].interest, 24994.51, 0.01);
  near(rows[0].contribution, 9562.11, 0.01);
  // The bank's repayment was 36,296.10: the estimate is within 0.5%.
  near(rows[0].repayment, 36296.1, 200);
  assert.equal(rows[1].stub, undefined);
  assert.equal(rows[1].estimate, undefined);
  assert.equal(rows.at(-1).date, '2054-12-31');
  near(rows.at(-1).balance, 0, 1e-6);
  // A loan paid out on a term start has no stub.
  assert.equal(mortgageSchedule(loanFromDb({ ...LAAN, udbetalt: '2025-09-30' }, SATSER, []))[0].stub, undefined);
});

test('matchLoanPayments: the bank payment for the next term, split the way the bank does it', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const rows = [
    bankRow('2026-12-30', -110795.02, 'new'),
    bankRow('2026-09-30', -110882.19, 'k3'), // already registered
    bankRow('2026-12-01', -4617.97, 'other', { kategori: 'Ejerforening' }),
    bankRow('2026-12-30', 500, 'refund'), // money in: not a payment
  ];
  const m = matchLoanPayments(loan, rows);
  assert.equal(m.length, 1);
  assert.deepEqual(
    { ...m[0] },
    {
      laan_id: 'L1',
      termin: '2026-12-31',
      ydelse: 110795.02,
      rente: 46005.75,
      bidrag: 13866.4,
      afdrag: 50922.87,
      restgaeld: 8002741.3,
      betalt_dato: '2026-12-30',
      bank_konto: '1234 5678901',
      bank_noegle: 'new',
      kilde: 'Budgetkonto',
    }
  );
  // Another account, or too far from a term end, does not count.
  assert.equal(matchLoanPayments(loan, [{ ...rows[0], konto_nummer: '9' }]).length, 0);
  assert.equal(matchLoanPayments(loan, [bankRow('2026-11-01', -110795.02, 'early')]).length, 0);
});

test('with 12.2026 registered, 2027 matches the bank letter to the øre', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const paid = [...BETALINGER, ...matchLoanPayments(loan, [bankRow('2026-12-30', -110795.02, 'new')])];
  const rows = mortgageSchedule(loanFromDb(LAAN, SATSER, paid));
  const y = scheduleByYear(rows).find((x) => x.year === 2027);
  near(y.total, 500655.17, 0.01);
  near(y.interestAndContribution, 327180.44, 0.01);
  near(y.repayment, 173474.73, 0.01);
  near(y.balance, 7829266.57, 0.01);
  const t = rows.filter((r) => r.date.startsWith('2027'));
  assert.equal(t[0].reset, true);
  near(t[0].total, 125275, 1e-6);
});

test('a new rate in laan_satser gives a new payment over the terms left; skøn is marked', () => {
  const satser = [...SATSER, { laan_id: 'L1', gaelder_fra: '2028-01-01', rentesats: '3.0', bidragssats: '0.6887', skoen: true }];
  const rows = mortgageSchedule(loanFromDb(LAAN, satser, BETALINGER));
  const t28 = rows.find((r) => r.date === '2028-03-31');
  assert.equal(t28.reset, true);
  assert.equal(t28.estimate, true);
  assert.equal(rows.at(-1).date, '2054-12-31');
  assert.equal(rows.at(-1).balance, 0);
});

test('afdragsfri: interest only in the period, then repaid by the end', () => {
  const satser = [...SATSER, { laan_id: 'L1', gaelder_fra: '2028-01-01', rentesats: '3.43292', bidragssats: '0.6887', afdragsfri: true }, { laan_id: 'L1', gaelder_fra: '2030-01-01', rentesats: '3.43292', bidragssats: '0.6887' }];
  const rows = mortgageSchedule(loanFromDb(LAAN, satser, BETALINGER));
  const t = rows.filter((r) => r.date.startsWith('2028') || r.date.startsWith('2029'));
  assert.ok(t.every((r) => Math.abs(r.repayment) < 1e-6));
  assert.equal(rows.at(-1).date, '2054-12-31');
  assert.equal(rows.at(-1).balance, 0);
});

test('loan status: the next term per month (as the bank\'s app shows it) and how much is paid off', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const html = loanStatusBlock(loan, mortgageSchedule(loan), '2026-12-06');
  // Jyske's app on 6.12.2026: 36.932 a month = afdrag 16.974 + bidrag 4.622 + rente 15.335.
  assert.match(html, /data-mg-center-value>36\.932</);
  for (const [part, v] of [['Afdrag', '16.974'], ['Bidrag', '4.622'], ['Rente', '15.335']]) assert.match(html, new RegExp(`data-mg-seg="${part}" data-mg-value="${v.replace('.', '\\.')}"`));
  assert.match(html, /Afdraget<\/span><strong>187\.336 kr/);
  assert.match(html, /Restgæld <strong>8\.053\.664 kr<\/strong> efter 9\.2026/);
  assert.match(html, /113 terminer tilbage/);
});

test('loan status: rentefradrag on the next term at the year\'s average rate', () => {
  const { loan } = loanWithTaxRates(loanFromDb(LAAN, SATSER, BETALINGER), ['Christian', 'Janne'].map((owner) => ({ owner, year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0.8 })));
  const rows = mortgageSchedule(loan);
  const html = loanStatusBlock(loan, rows, '2026-12-06');
  const y = rows.filter((r) => r.date.startsWith('2026'));
  const sum = (k) => y.reduce((t, r) => t + r[k], 0);
  const next = rows.find((r) => r.date === '2026-12-31');
  const ded = ((next.interest + next.contribution) * sum('deduction')) / sum('interestAndContribution');
  const kr0 = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  assert.ok(html.includes(`<span>Rentefradrag</span><strong>−${kr0(ded / 3)}</strong>`));
  assert.ok(html.includes(`<span>Efter rentefradrag</span><strong>${kr0((next.total - ded) / 3)}</strong>`));
});

test('averageHousing: the next 12 months and the whole loan, the loan after rentefradrag without afdrag', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const acc = LAAN.bank_konto;
  const bank = (dato, kategori, beloeb, tekst = '', hovedkategori = 'Bolig') => ({ konto_nummer: acc, dato, kategori, beloeb, tekst, hovedkategori });
  const monthly = ['2025-12-01', '2026-01-02', '2026-02-02', '2026-03-02', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-03', '2026-09-01'];
  const rows = [
    // First fællesudgift with the one-off ejerskiftegebyr, covered by two deposits filed elsewhere.
    bank('2025-11-10', 'Ejerforening og fællesudgifter', -12499.65, 'Ejerudg. + varme A/C + Ejerskift'),
    bank('2025-11-10', 'Renter og gebyrer', 3975, 'Ejerskiftegebyr', 'Lån og gæld'),
    bank('2025-11-10', 'Renter og gebyrer', 3975, 'Ejerskiftegebyr', 'Lån og gæld'),
    ...monthly.map((d) => bank(d, 'Ejerforening og fællesudgifter', -4549.65, 'BS E/F')),
    bank('2026-10-01', 'Ejerforening og fællesudgifter', -4549.65, 'BS E/F'), // after the last paid term
    bank('2026-07-20', 'Forsikringer (Andet)', -2311.05, 'Indbo Tryg Forsikring', 'Forsikringer'),
    bank('2026-07-20', 'Forsikringer (Andet)', -1853.24, 'Tryg Forsikring: Rejse', 'Forsikringer'), // not housing
    bank('2026-01-19', 'Anden udgift', -9825, 'Advokatregning', 'Andet'), // not housing
    { ...bank('2026-05-01', 'El', -999), konto_nummer: 'other' }, // another account
  ];
  const sched = mortgageSchedule(loan);
  const h = averageHousing(loan, sched, rows, '2026-12-06');
  // Other costs: their average from the payout month to the last paid term (9.2026): 11 months.
  assert.equal(h.from, '2025-11-01');
  assert.equal(h.to, '2026-09-30');
  assert.equal(h.months, 11);
  assert.deepEqual(h.ahead.parts.map((p) => p.label), [LOAN_HOUSING_LABEL, 'Ejerforening og fællesudgifter', 'Indboforsikring']);
  near(h.ahead.parts[1].perMonth, 4549.65); // the ejerskiftegebyr netted off
  near(h.ahead.parts[2].perMonth, 2311.05 / 11);
  // Next 12 months from the last whole month covered (11.2026): terms 12.2026 to 9.2027.
  assert.equal(h.aheadFrom, '2026-12-01');
  assert.equal(h.aheadTo, '2027-11-30');
  const plan = sched.filter((r) => r.date > '2026-11-30' && r.date <= '2027-11-30');
  assert.equal(plan.length, 4);
  near(h.ahead.parts[0].perMonth, plan.reduce((t, r) => t + r.costAfterTax, 0) / 12);
  near(h.ahead.repayment, plan.reduce((t, r) => t + r.repayment, 0) / 12);
  // The whole loan: 11.2025 to 12.2054, 350 months; rente and bidrag after rentefradrag, no afdrag.
  assert.equal(h.lifeTo, '2054-12-31');
  assert.equal(h.lifeMonths, 350);
  near(h.life.parts[0].perMonth, sched.reduce((t, r) => t + r.costAfterTax, 0) / 350);
  near(h.life.repayment, 8241000 / 350, 0.01); // all of the loan is paid back
  near(h.life.parts[1].perMonth, 4549.65);
  near(h.life.total, h.life.parts.reduce((t, p) => t + p.perMonth, 0));
  assert.equal(averageHousing(loan, [], [], null), null);
});

test('loans from the database mimic the bank 1:1: every 2027 term as in the letter, to the øre', () => {
  const rows = mortgageSchedule(loanFromDb(LAAN, SATSER, BETALINGER));
  const t = rows.filter((r) => r.date.startsWith('2027'));
  const letter = [
    [125275.0, 82460.65, 42814.35, 7959926.95],
    [125201.28, 82019.48, 43181.8, 7916745.15],
    [125126.94, 81574.54, 43552.4, 7873192.75],
    [125051.95, 81125.77, 43926.18, 7829266.57],
  ];
  letter.forEach(([total, rb, repayment, balance], i) => {
    assert.equal(t[i].total.toFixed(2), total.toFixed(2), `ydelse ${t[i].date}`);
    assert.equal(t[i].interestAndContribution.toFixed(2), rb.toFixed(2), `renter og bidrag ${t[i].date}`);
    assert.equal(t[i].repayment.toFixed(2), repayment.toFixed(2), `afdrag ${t[i].date}`);
    assert.equal(t[i].balance.toFixed(2), balance.toFixed(2), `restgæld ${t[i].date}`);
  });
  const y = scheduleByYear(rows).find((x) => x.year === 2027);
  assert.equal(y.total.toFixed(2), '500655.17');
  assert.equal(y.interestAndContribution.toFixed(2), '327180.44');
  assert.equal(y.repayment.toFixed(2), '173474.73');
  // Every term in øre; the loan still ends at exactly 0 in 12.2054.
  for (const r of rows) assert.equal(Math.round(r.balance * 100) / 100, r.balance);
  assert.equal(rows.at(-1).date, '2054-12-31');
  assert.equal(rows.at(-1).balance, 0);
});

// A line from a document in the ejendomsskat table.
const ejs = (aar, ejer, post, beloeb, extra = {}) => ({ ejendom: 'Hjem', aar, ejer, post, kilde_type: 'årsopgørelse', beloeb: String(beloeb), ...extra });
const OWNERS = [
  { ejer: 'Christian', andel: '0.5000', fra: '2025-11-01' },
  { ejer: 'Janne', andel: '0.5000', fra: '2025-11-01' },
];
// The 2025 årsopgørelser: taken over 1.11.2025, 60 days, 50 % each.
const P25 = { start_periode: '2025-11-01', slut_periode: '2025-12-31' };
const ROWS25 = ['Christian', 'Janne'].flatMap((who) => [
  ejs(2025, who, 'Grundskyld', 1780.92, { ...P25, grundlag: 4190400 }),
  ejs(2025, who, 'Ejendomsværdiskat', 2853.62, { ...P25, grundlag: 6714400 }),
]);
const BILLET26 = ejs(2026, 'Fælles', 'Rottebekæmpelse', 151.83, { kilde_type: 'billet', start_periode: '2026-01-01', slut_periode: '2026-12-31' });

test('ejendomsskat: calculated from the base, rates, days and share reproduces the årsopgørelse to the øre', async () => {
  const E = await import('../src/ejendomsskat.js');
  assert.equal(E.days360('2025-11-01', '2025-12-31'), 60);
  assert.equal(E.days360('2026-01-01', '2026-12-31'), 360);
  assert.equal(E.days360('2026-02-01', '2026-02-28'), 30);
  near(E.yearlyTax('Ejendomsværdiskat', 6714400, 2025), 34243.44);
  near(E.yearlyTax('Grundskyld', 4190400, 2025), 21371.04);
  near(E.yearlyTax('Ejendomsværdiskat', 10_200_000, 2025), (9_200_000 * 5.1 + 1_000_000 * 14) / 1000); // above the limit
  const book = E.ejendomsskatBook([...ROWS25, BILLET26], { owners: E.ejendomsejere(OWNERS) });
  const y25 = E.ejendomsskatFor(book, 2025);
  // The documents are used; each has its calculation next to it, equal to the øre.
  assert.equal(y25.calculated, false);
  for (const l of y25.lines) near(l.amount, l.calc);
  near(y25.grundskyld, 3561.84);
  near(y25.vaerdiskat, 5707.24);
  near(y25.perMonth, (3561.84 + 5707.24) / 2);
  assert.deepEqual(y25.posts, ['Grundskyld', 'Ejendomsværdiskat']); // the 2026 billet is not carried back
  // 2026 without årsopgørelse: calculated on 2025's base for the whole year, the billet from the table.
  const y26 = E.ejendomsskatFor(book, 2026);
  assert.equal(y26.calculated, true);
  near(y26.grundskyld, 21371.04);
  near(y26.vaerdiskat, 34243.44);
  assert.deepEqual(y26.people.filter((p) => p.owner !== 'Fælles').map((p) => [p.owner, Math.round(p.byPost.Grundskyld * 100) / 100]), [['Christian', 10685.52], ['Janne', 10685.52]]);
  near(y26.billet, 151.83);
  assert.match(y26.lines.find((l) => l.calculated).source, /årsopgørelse 2025/);
  // 2027: the billet carried from 2026, the taxes calculated.
  const y27 = E.ejendomsskatFor(book, 2027);
  assert.deepEqual(y27.carriedFrom, [2026]);
  near(y27.total, 21371.04 + 34243.44 + 151.83);
  // Before the takeover nothing.
  assert.equal(E.ejendomsskatFor(book, 2024), null);
  near(E.ejendomsskatPerMonth(book, '2025-01-01', '2025-12-31'), (3561.84 + 5707.24) / 12);
  assert.deepEqual(E.ejendomsskatYearRange(book, 2026), [2025, 2026]);
});

test('ejendomsskat: the årsopgørelse beats the forskudsopgørelse, a document beats the calculation, a valuation gives the base', async () => {
  const E = await import('../src/ejendomsskat.js');
  const owners = E.ejendomsejere(OWNERS);
  const forskud = ['Christian', 'Janne'].map((who) => ejs(2026, who, 'Grundskyld', 11000, { kilde_type: 'forskudsopgørelse', grundlag: 4313725 }));
  const aars = ejs(2026, 'Janne', 'Grundskyld', 10900, { grundlag: 4274510 });
  const book = E.ejendomsskatBook([...ROWS25, ...forskud, aars], { owners });
  const y26 = E.ejendomsskatFor(book, 2026);
  const g = y26.lines.filter((l) => l.post === 'Grundskyld');
  assert.deepEqual(g.map((l) => [l.owner, l.kind, l.amount]), [['Janne', 'årsopgørelse', 10900], ['Christian', 'forskudsopgørelse', 11000]]);
  // The base that year comes from the årsopgørelse first.
  assert.equal(E.grundlagFor(book, 2026, 'Grundskyld').value, 4274510);
  near(g[0].calc, (4274510 * 5.1) / 1000 / 2);
  // Ejendomsværdiskat 2026 has no document: calculated on 2025's base.
  assert.equal(y26.lines.filter((l) => l.post === 'Ejendomsværdiskat').every((l) => l.calculated), true);
  // A Fælles document for the whole home covers both owners' shares.
  const faelles = E.ejendomsskatFor(E.ejendomsskatBook([...ROWS25, ejs(2026, 'Fælles', 'Ejendomsværdiskat', 34000)], { owners }), 2026);
  assert.deepEqual(faelles.lines.filter((l) => l.post === 'Ejendomsværdiskat').map((l) => [l.owner, l.amount]), [['Fælles', 34000]]);
  // Without documents: a valuation for the tax year (value − 20 %), else the latest valuation.
  const vur = E.ejendomsvurderinger([
    { vurderingsaar: 2022, status: 'endelig', ejendomsvaerdi: 8534000, grundvaerdi: 5991000, skatteaar: 2024 },
    { vurderingsaar: 2026, status: 'foreløbig', ejendomsvaerdi: 9000000, grundvaerdi: 6000000, skatteaar: 2027 },
  ]);
  const vbook = E.ejendomsskatBook([], { owners, valuations: vur });
  assert.deepEqual(E.grundlagFor(vbook, 2027, 'Ejendomsværdiskat'), { value: 7200000, from: 'vurdering 2026 (foreløbig) − 20 %' });
  assert.equal(E.grundlagFor(vbook, 2025, 'Grundskyld').value, 5991000 * 0.8);
  near(E.ejendomsskatFor(vbook, 2027).vaerdiskat, (7200000 * 5.1) / 1000);
});

test('ejendomsskat: without owners, documents are carried to years without (a part year scaled to 12 months)', async () => {
  const E = await import('../src/ejendomsskat.js');
  const book = E.ejendomsskatBook([
    ejs(2025, 'Fælles', 'Grundskyld', 400, { start_periode: '2025-11-01' }),
    ejs(2025, 'Fælles', 'Ejendomsværdiskat', 2000, { start_periode: '2025-11-01' }),
  ]);
  assert.equal(E.ejendomsskatFor(book, 2025).perMonth, 1200);
  const y26 = E.ejendomsskatFor(book, 2026);
  assert.equal(y26.carried, true);
  assert.equal(y26.scaled, true);
  assert.equal(y26.total, 14400);
  assert.equal(E.ejendomsskatPerMonth(book, '2025-11-01', '2026-10-31'), 1200);
  assert.equal(E.ejendomsskatPerMonth(E.ejendomsskatBook([]), '2025-11-01', '2026-10-31'), null);
  // A period that ends early (sold 30.6): only January–June count.
  const sold = E.ejendomsskatBook([ejs(2030, 'Fælles', 'Grundskyld', 3600, { start_periode: '2030-01-01', slut_periode: '2030-06-30' })]);
  assert.equal(E.ejendomsskatPerMonth(sold, '2030-01-01', '2030-12-31'), 300);
});

test('ejendomsskat in the husleje: the facts replace the bank posting, which only counts while the table has no billet', async () => {
  const E = await import('../src/ejendomsskat.js');
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const acc = LAAN.bank_konto;
  const rows = [
    { konto_nummer: acc, dato: '2026-01-26', kategori: 'Ejendomsskat', hovedkategori: 'Bolig', tekst: 'Ejendomsskat', beloeb: -151.83 },
    { konto_nummer: acc, dato: '2026-02-02', kategori: 'Ejerforening og fællesudgifter', hovedkategori: 'Bolig', tekst: 'BS E/F', beloeb: -4549.65 },
  ];
  const sched = mortgageSchedule(loan);
  const fees = 151.83 / 11;
  const without = averageHousing(loan, sched, rows, '2026-12-06');
  near(without.ahead.parts.find((p) => p.label === 'Ejendomsskat').perMonth, fees);
  const owners = E.ejendomsejere(OWNERS);
  const noBillet = E.ejendomsskatBook(ROWS25, { owners });
  assert.equal(E.hasBilletLines(noBillet), false);
  const h = averageHousing(loan, sched, rows, '2026-12-06', { propertyTax: noBillet });
  const tax = h.ahead.parts.filter((p) => p.label === 'Ejendomsskat');
  assert.equal(tax.length, 1);
  assert.equal(tax[0].fromTable, true);
  const full = (21371.04 + 34243.44) / 12;
  near(tax[0].perMonth, full + fees); // 12.2026–11.2027, all calculated whole years, plus the bank's billet
  const withBillet = E.ejendomsskatBook([...ROWS25, BILLET26], { owners });
  const hb = averageHousing(loan, sched, rows, '2026-12-06', { propertyTax: withBillet });
  near(hb.ahead.parts.find((p) => p.label === 'Ejendomsskat').perMonth, full + 151.83 / 12);
  // Whole loan: 11.2025–12.2054 (350 months), Nov–Dec 2025 from the årsopgørelse.
  near(hb.life.parts.find((p) => p.label === 'Ejendomsskat').perMonth, (3561.84 + 5707.24 + 348 * (full + 151.83 / 12)) / 350);
  near(hb.ahead.total, hb.ahead.parts.reduce((t, p) => t + p.perMonth, 0));
});

test('ejendomsskatCard: the year picked, a chart building the tax up, the logic in short; forms folded', async () => {
  const { ejendomsskatCard } = await import('../src/ejendomsskatView.js');
  const E = await import('../src/ejendomsskat.js');
  const bank = [{ dato: '2026-01-26', kategori: 'Ejendomsskat', beloeb: -151.83 }];
  const empty = ejendomsskatCard({ bankRows: bank, today: '2026-12-07' });
  assert.match(empty, /Ingen tal endnu/);
  assert.match(empty, /Budgetkontoen har betalt ejendomsskattebilletten: 2026 152 kr/);
  assert.match(empty, /<details class="tx-detail" open>\s*<summary>Tilføj en linje fra et dokument/);
  assert.match(empty, /<details class="tx-detail" open>\s*<summary>Tilføj eller ret en ejer/);
  assert.match(empty, /<details class="tx-detail" open>\s*<summary>Tilføj eller ret en vurdering/);
  const book = E.ejendomsskatBook([...ROWS25, BILLET26], {
    owners: E.ejendomsejere(OWNERS),
    valuations: E.ejendomsvurderinger([{ vurderingsaar: 2022, status: 'endelig', ejendomsvaerdi: 8534000, grundvaerdi: 5991000, skatteaar: 2024 }]),
  });
  assert.doesNotMatch(ejendomsskatCard({ book, today: '2026-12-07' }), /<li><strong>I alt/);
  // The current year by default: 2026, calculated.
  const y26 = ejendomsskatCard({ book, bankRows: bank, today: '2026-12-07' });
  assert.match(y26, /data-subview="ejendomsskat:2025" aria-pressed="false">2025<\/button><button type="button" class="filter-pill active" data-subview="ejendomsskat:2026" aria-pressed="true">2026/);
  assert.match(y26, /<h2 class="card-title">Ejendomsskat 2026 ≈<\/h2>/);
  assert.match(y26, /<svg class="tb-wf"/);
  // Both: one bar per post, the household's lines joined.
  assert.equal((y26.match(/class="tb-wf-down ejs-wf-est"/g) || []).length, 2); // grundskyld and værdiskat, calculated
  assert.equal((y26.match(/class="tb-wf-down"/g) || []).length, 1); // the billet, from a document
  assert.doesNotMatch(y26, /<tspan[^>]*>(Christian|Janne)<\/tspan>/);
  assert.match(y26, />\+21\.371<\/text>/);
  assert.match(y26, /<strong>Grundskyld<\/strong> beregnet \(grundlag fra årsopgørelse 2025\): 4\.190\.400 × 5,1 ‰ × 360\/360 = <strong>21\.371,04<\/strong> \(10\.685,52 hver\)\./);
  assert.match(y26, /<strong>Ejendomsværdiskat<\/strong> beregnet \(grundlag fra årsopgørelse 2025\): 6\.714\.400 × 5,1 ‰ × 360\/360 = <strong>34\.243,44<\/strong> \(17\.121,72 hver\)\./);
  assert.match(y26, /<strong>Rottebekæmpelse<\/strong> 151,83 på ejendomsskattebillet; budgetkontoen betalte 151,83 ✓\./);
  // 2025 picked: from the årsopgørelser, checked against the calculation.
  const y25 = ejendomsskatCard({ book, year: 2025, bankRows: bank, today: '2026-12-07' });
  assert.match(y25, /<h2 class="card-title">Ejendomsskat 2025<\/h2>/);
  assert.match(y25, /· 1\.11–31\.12<\/p>/);
  assert.doesNotMatch(y25, /ejs-wf-est/);
  assert.match(y25, /<strong>Grundskyld<\/strong> fra årsopgørelse: 4\.190\.400 × 5,1 ‰ × 60\/360 = <strong>3\.561,84<\/strong> \(1\.780,92 hver\) ✓ \(beregningen giver det samme\)\./);
  assert.match(y25, /Grundlag 2025: ejendomsværdiskat 6\.714\.400 kr \(fra årsopgørelse 2025\)/);
  assert.match(y25, /<td>2022<\/td><td>endelig<\/td><td class="num">8\.534\.000<\/td><td class="num">5\.991\.000<\/td><td>skat 2024<\/td>/);
  assert.match(y25, /Ejere: Christian 50 % fra 1\.11\.2025 · Janne 50 % fra 1\.11\.2025/);
  // One person (the person filter): their own lines and half the joint billet, no names on the bars.
  const E2 = await import('../src/ejendomsskat.js');
  const janne = E2.ejendomsskatForOwner(book, 2026, 'Janne');
  near(janne.total, 10685.52 + 17121.72 + 151.83 / 2);
  assert.deepEqual(janne.people.map((p) => p.owner), ['Janne']);
  assert.equal(E2.ejendomsskatForOwner(book, 2026, 'ALL').total, E2.ejendomsskatFor(book, 2026).total);
  const j26 = ejendomsskatCard({ book, owner: 'Janne', bankRows: bank, today: '2026-12-07' });
  assert.match(j26, /<h2 class="card-title">Ejendomsskat 2026 ≈ · Janne<\/h2>/);
  assert.doesNotMatch(j26.slice(0, j26.indexOf('<details')), /Christian/);
  assert.match(j26, /<tspan[^>]*>Grundskyld<\/tspan>/);
  assert.match(j26, /= <strong>10\.685,52<\/strong>\./);
  assert.match(j26, /<strong>Rottebekæmpelse<\/strong> 151,83 på ejendomsskattebillet, Jannes andel 50 % = <strong>75,92<\/strong>; budgetkontoen betalte 151,83 ✓\./);
  // A year outside the range falls back to the current year.
  assert.match(ejendomsskatCard({ book, year: 2019, today: '2026-12-07' }), /Ejendomsskat 2026 ≈/);
  assert.equal(ejendomsskatCard({ ready: false }), '');
  // In the Tax tab the tab's year picks it: no year buttons of its own.
  assert.match(y25, /ejs-years/);
  const inTax = ejendomsskatCard({ book, year: 2025, pills: false, today: '2026-12-07' });
  assert.doesNotMatch(inTax, /ejs-years/);
  assert.match(inTax, /Ejendomsskat 2025/);
});

test('Ejendomsskat card is in the Tax tab, not under Household spending', async () => {
  const { loanBook } = await import('../src/loanBook.js');
  const { renderTaxView } = await import('../src/taxView.js');
  const { renderSpendingView } = await import('../src/householdViews.js');
  loanBook.propertyTaxReady = true;
  const state = { displayCurrency: 'DKK', household: {}, filters: { owner: 'ALL' } };
  const tax = { innerHTML: '' };
  renderTaxView(tax, state);
  assert.match(tax.innerHTML, /Taxation of shares[\s\S]*card-title">Ejendomsskat/);
  const spending = { innerHTML: '' };
  renderSpendingView(spending, state);
  assert.doesNotMatch(spending.innerHTML, /card-title">Ejendomsskat/);
  loanBook.propertyTaxReady = false;
});

test('Mortgage page: every bank posting with its term, the ones not registered, and edit forms', () => {
  const paid = BETALINGER.map((b, i) => ({ ...b, id: `p${i}` }));
  const loan = loanFromDb(LAAN, SATSER.map((r, i) => ({ ...r, id: `r${i}` })), paid);
  const postings = [
    bankRow('2025-12-30', -70852.72, 'k0', { tekst: 'Jyske Realkredit' }),
    bankRow('2026-03-30', -111055.07, 'k1', { tekst: 'Jyske Realkredit' }),
    bankRow('2026-06-30', -110968.88, 'k2', { tekst: 'Jyske Realkredit' }),
    bankRow('2026-09-30', -110882.19, 'k3', { tekst: 'Jyske Realkredit' }),
    bankRow('2026-12-30', -110795.0, 'k4', { tekst: 'Jyske Realkredit' }),
    bankRow('2026-10-02', 120, 'k5', { tekst: 'Tilbageført gebyr' }),
    { ...bankRow('2026-10-02', -50, 'x'), konto_nummer: 'other' },
  ];
  assert.equal(loanPostings(loan, postings).length, 6);
  const unmatched = matchLoanPayments(loan, postings);
  assert.equal(unmatched.length, 1);
  const html = loanPaymentsCard(loan, postings, unmatched);
  assert.match(html, /Faktiske posteringer/);
  assert.match(html, /Termin 9\.2026/);
  assert.match(html, /data-loan-payment-delete="p3"/);
  assert.match(html, /ikke registreret/);
  assert.match(html, /data-loan-register="L1"/);
  assert.match(html, /Andre posteringer i kategorien \(1\)/);
  assert.match(html, /Tilbageført gebyr/);
  assert.equal((html.match(/data-loan-payment-form/g) || []).length, 5); // 4 terms + add
  const rates = loanRatesCard(loan);
  assert.match(rates, /data-loan-rate-delete="r2"/);
  assert.match(rates, /Tilføj ny sats/);
  assert.match(loanDetailsCard(loan), /name="bank_kategori" value="Realkreditlån"/);
});

test('Mortgage charts: one stacked bar per year and the restgæld from payout to the last term', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const rows = mortgageSchedule(loan);
  const html = mortgageChartsBlock(loan, rows, '2026-12-08');
  const years = new Set(rows.map((r) => r.date.slice(0, 4))).size;
  assert.equal((html.match(/class="mg-hit"/g) || []).length, years * 2);
  assert.match(html, /Ydelse pr\. år/);
  assert.match(html, /Restgæld <strong>8\.053\.664 kr<\/strong> efter termin 9\.2026/);
  assert.match(html, /<strong>2026<\/strong>: ydelse/);
  assert.doesNotMatch(html, /NaN/);
});

test('Plan vs bank: each paid term against the plan as it stood before it was paid', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const postings = BETALINGER.map((b, i) => bankRow(b.termin, -b.ydelse + (i === 3 ? -5 : 0), `k${i}`));
  const checks = paymentChecks(loan, postings, []);
  assert.equal(checks.length, 4);
  assert.ok(Math.abs(checks[1].diff) < 1); // 3.2026 matches the plan
  assert.ok(Math.abs(checks[3].diff - 5) < 1); // the bank took 5 kr more than the term
  const html = paymentCheckBlock(loan, postings, []);
  assert.match(html, /plan mod banken/);
  assert.match(html, /2 af 4 terminer afviger/);
});

test('Skat: rente og bidrag per year and person against rubrik 41 on the årsopgørelse', () => {
  const loan = loanFromDb(LAAN, SATSER, BETALINGER);
  const year = scheduleByYear(mortgageSchedule(loan)).find((y) => y.year === 2025);
  const half = year.interestAndContribution / 2;
  const rows = [
    { owner: 'Christian', year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0.8, renteudgifter: half.toFixed(2) },
    { owner: 'Janne', year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0, renteudgifter: (half + 100).toFixed(2) },
    { owner: 'Janne', year: 2024, kommuneskat_pct: 23.5, kirkeskat_pct: 0, renteudgifter: null },
  ];
  const checks = taxChecks([loan], rows);
  assert.equal(checks.length, 2);
  assert.ok(Math.abs(checks[0].skat - checks[0].app) < 1);
  assert.ok(Math.abs(checks[1].skat - checks[1].app - 100) < 1);
  const html = taxCheckCard([loan], rows);
  assert.match(html, /1 af 2 tal afviger/);
  assert.match(html, /data-tax-year-form/);
  assert.match(html, /name="kommuneskat_pct" value="23.5"/);
  assert.match(taxCheckCard([loan], null), /kan ikke læses/);
});

test('aarsopgoerelse long rows → one record per person and year; years without rates are skipped for the fradrag', async () => {
  const { taxYearsFromRows } = await import('../src/tradeBook.js');
  const rows = [
    { ejer: 'Christian', aar: 2025, rubrik: null, post: 'Kommuneskat', vaerdi: '23.500', enhed: '%' },
    { ejer: 'Christian', aar: 2025, rubrik: null, post: 'Kirkeskat', vaerdi: '0.800', enhed: '%' },
    { ejer: 'Christian', aar: 2025, rubrik: '41', post: 'Renteudgifter realkredit', vaerdi: '17278.310', enhed: 'kr' },
    { ejer: 'Christian', aar: 2026, rubrik: '41', post: 'Renteudgifter realkredit', vaerdi: '120000', enhed: 'kr' },
    { ejer: 'Janne', aar: 2025, rubrik: null, post: 'Kommuneskat', vaerdi: '23.5', enhed: '%' },
  ];
  const years = taxYearsFromRows(rows);
  assert.deepEqual(years[0], { owner: 'Christian', year: 2025, renteudgifter: 17278.31, kommuneskat_pct: 23.5, kirkeskat_pct: 0.8 });
  assert.equal(years.length, 3);
  // 2026 has only rubrik 41: the rates for 2026 come from 2025.
  const rates = taxRatesFor(years, ['Christian', 'Janne']);
  assert.deepEqual(rates.used(2026).map((u) => [u.owner, u.year, u.pct]), [['Christian', 2025, 24.3], ['Janne', 2025, 23.5]]);
  assert.equal(taxChecks([loanFromDb(LAAN, SATSER, BETALINGER)], years).length, 2);
});
