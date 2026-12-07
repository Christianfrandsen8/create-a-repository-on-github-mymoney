import test from 'node:test';
import assert from 'node:assert/strict';
import { DEFAULT_BUDGET, BUDGET_SOURCES, budgetNeed, nextMonths, paidInMonth, loanBudgetByMonth, loanBudgetTerms, budgetOf, budgetVsActual, itemBars, spendingByMonth, spendingItem, spendingOverview, withoutRoundTrips } from '../src/spendingOverview.js';

const K = '5096 1973596';
const row = (dato, tekst, beloeb, hovedkategori, kategori) => ({ konto_nummer: K, dato, tekst, beloeb, hovedkategori, kategori });

test('spendingItem: housing buckets, text, category, main category; money in and savings are not spending', () => {
  assert.equal(spendingItem(row('2026-01-01', 'BS JYSKE REALKREDIT', -1, 'Bolig', 'Realkreditlån')), 'Realkreditlån');
  assert.equal(spendingItem(row('2026-01-01', 'BS E/F KIRSTEINSGADE 4', -1, 'Bolig', 'Ejerforening og fællesudgifter')), 'Ejerforening og fællesudgifter');
  assert.equal(spendingItem(row('2026-01-01', 'Indbo Tryg Forsikring', -1, 'Forsikringer', 'Forsikringer (Andet)')), 'Indboforsikring');
  assert.equal(spendingItem(row('2026-01-01', 'BS TRYG', -1, 'Forsikringer', 'Forsikringer (Andet)')), 'Forsikringer');
  assert.equal(spendingItem(row('2026-01-01', 'Netflix', -89, 'Andet', 'Anden udgift')), 'Streaming');
  assert.equal(spendingItem(row('2026-01-19', 'Advokatregning', -9825, 'Andet', 'Anden udgift')), 'Engangsudgifter');
  assert.equal(spendingItem(row('2026-01-01', 'Spotify', -149, 'Medier', 'Film, musik, apps og software')), 'Streaming');
  assert.equal(spendingItem(row('2026-01-01', 'BS FASTSPEED APS', -1, 'Medier', 'Telefon, internet, streaming og TV')), 'Internet og telefon');
  assert.equal(spendingItem(row('2026-01-01', 'Faste udgifter CF', 1, 'Indtægter', 'Anden indtægt')), null);
  assert.equal(spendingItem(row('2026-01-01', 'Opsparing Ung', -1, 'Opsparing og investering', 'Opsparing')), null);
});

test('withoutRoundTrips: money out and back the same day is dropped', () => {
  const rows = [
    row('2026-06-01', 'Lønkonto', -10000, 'Andet', 'Anden udgift'),
    row('2026-06-01', 'Lønkonto', 10000, 'Indtægter', 'Anden indtægt'),
    row('2026-06-01', 'Netflix', -89, 'Andet', 'Anden udgift'),
    row('2026-06-02', 'X', 89, 'Indtægter', 'Anden indtægt'),
  ];
  assert.deepEqual(withoutRoundTrips(rows).map((r) => r.tekst), ['Netflix', 'X']);
});

test('spendingOverview: the last 12 whole months, per item a month, largest first', () => {
  const rows = [
    row('2025-11-10', 'BS E/F KIRSTEINSGADE 4', -9000, 'Bolig', 'Ejerforening og fællesudgifter'), // before the period
    ...Array.from({ length: 12 }, (_, i) => {
      const m = ((11 + i) % 12) + 1;
      const y = i === 0 ? 2025 : 2026;
      return row(`${y}-${String(m).padStart(2, '0')}-01`, 'BS E/F KIRSTEINSGADE 4', -4700, 'Bolig', 'Ejerforening og fællesudgifter');
    }),
    row('2026-03-31', 'BS JYSKE REALKREDIT', -111000, 'Bolig', 'Realkreditlån'),
    row('2026-01-26', 'Ejendomsskat', -151.83, 'Bolig', 'Ejendomsskat'),
    row('2026-12-01', 'Netflix', -89, 'Andet', 'Anden udgift'), // after the last whole month
    row('2026-05-01', 'Faste udgifter CF', 21369, 'Indtægter', 'Anden indtægt'),
  ];
  const o = spendingOverview(rows, '2026-12-06');
  assert.equal(o.from, '2025-12-01');
  assert.equal(o.to, '2026-11-30');
  assert.equal(o.months, 12);
  assert.deepEqual(o.items.map((i) => i.label), ['Realkreditlån', 'Ejerforening og fællesudgifter', 'Ejendomsskat (billet)']);
  assert.equal(o.items[0].perMonth, 111000 / 12);
  assert.equal(o.items[1].perMonth, 4700);
  assert.ok(Math.abs(o.paidIn - 21369 / 12) < 1e-9);
  assert.equal(spendingOverview([], '2026-12-06'), null);
});

test('budget: the spreadsheet\'s until one is saved; budget against actual per item', () => {
  assert.equal(budgetOf({}), DEFAULT_BUDGET);
  assert.deepEqual(budgetOf({ El: 700 }), { El: 700 });
  const total = Object.values(DEFAULT_BUDGET).reduce((t, v) => t + v, 0);
  assert.ok(Math.abs(total - (45006.61 + 666.67 + 250)) < 0.01, `${total}`); // Budgetkonto + el and internet
  const o = { items: [{ label: 'Realkreditlån', perMonth: 33647 }, { label: 'Andet', perMonth: 819 }] };
  const v = budgetVsActual(o, { Realkreditlån: 36975, El: 667 });
  // Largest actual first.
  assert.deepEqual(v.rows.map((r) => [r.label, r.budget, r.actual, r.diff]), [
    ['Realkreditlån', 36975, 33647, 3328],
    ['Andet', 0, 819, -819],
    ['El', 667, 0, 667],
  ]);
  assert.equal(v.diff, 36975 + 667 - 33647 - 819);
});

test('spendingByMonth and itemBars: per month, or per year with the budget × the months shown', () => {
  const rows = [
    row('2025-12-30', 'BS JYSKE REALKREDIT', -70000, 'Bolig', 'Realkreditlån'),
    row('2026-03-31', 'BS JYSKE REALKREDIT', -111000, 'Bolig', 'Realkreditlån'),
    row('2026-03-02', 'Netflix', -89, 'Andet', 'Anden udgift'),
    row('2026-03-02', 'Faste udgifter CF', 21000, 'Indtægter', 'Anden indtægt'),
  ];
  const s = spendingByMonth(rows, '2026-04-15');
  assert.deepEqual(s.months, ['2025-12', '2026-01', '2026-02', '2026-03']);
  assert.deepEqual(s.byItem.Realkreditlån, [70000, 0, 0, 111000]);
  assert.deepEqual(s.byItem.Streaming, [0, 0, 0, 89]);
  assert.deepEqual(spendingByMonth(rows, '2026-04-15', 2).months, ['2026-02', '2026-03']);
  assert.deepEqual(itemBars(s, 'Realkreditlån', 37000).map((b) => [b.label, b.actual, b.budget]), [
    ['2025-12', 70000, 37000], ['2026-01', 0, 37000], ['2026-02', 0, 37000], ['2026-03', 111000, 37000],
  ]);
  assert.deepEqual(itemBars(s, 'Realkreditlån', 37000, 'year').map((b) => [b.label, b.actual, b.budget, b.months]), [
    ['2025', 70000, 37000, 1], ['2026', 111000, 111000, 3],
  ]);
  assert.deepEqual(itemBars(s, 'El', 600).map((b) => b.actual), [0, 0, 0, 0]);
});

test('loanBudgetByMonth: each term\'s ydelse over the months it covers, the first from the payout', () => {
  const schedule = [
    { date: '2025-12-31', total: 70852.72 }, // payout 1.11.2025: November and December
    { date: '2026-03-31', total: 111055.07 },
    { date: '2026-06-30', total: 120000 }, // a new rate: a new ydelse
  ];
  const b = loanBudgetByMonth([{ schedule, payoutDate: '2025-11-01' }], ['2025-11', '2025-12', '2026-01', '2026-03', '2026-04', '2026-07']);
  const near = (a, e) => assert.ok(Math.abs(a - e) < 1e-6, `${a} ≠ ${e}`);
  [70852.72 / 2, 70852.72 / 2, 111055.07 / 3, 111055.07 / 3, 40000, 0].forEach((e, i) => near(b[i], e));
});

test('the sources: every spreadsheet budget line is named; the loan terms behind the budget; postings per item', () => {
  for (const [label, v] of Object.entries(DEFAULT_BUDGET)) {
    const sum = BUDGET_SOURCES[label].reduce((t, x) => t + Number(x.match(/([\d.]+,\d{2})$/)[1].replace(/\./g, '').replace(',', '.')), 0);
    assert.ok(Math.abs(sum - v) < 0.01, `${label}: ${sum} ≠ ${v}`);
  }
  const schedule = [{ date: '2025-12-31', total: 70852.72, paid: true }, { date: '2026-03-31', total: 111055.07 }];
  assert.deepEqual(loanBudgetTerms([{ schedule, payoutDate: '2025-11-01' }], ['2025-12', '2026-01']), [
    { date: '2025-12-31', total: 70852.72, covered: 2, shown: 1, paid: true },
    { date: '2026-03-31', total: 111055.07, covered: 3, shown: 1, paid: false },
  ]);
  const o = spendingOverview([row('2026-01-19', 'Advokatregning', -9825, 'Andet', 'Anden udgift')], '2026-01-31');
  assert.deepEqual(o.items[0].rows.map((r) => r.tekst), ['Advokatregning']);
});

test('budgetNeed: the loan from the plan for the coming months plus the rest × 12; paidInMonth', () => {
  assert.deepEqual(nextMonths('2026-11', 3), ['2026-12', '2027-01', '2027-02']);
  const need = budgetNeed({ Realkreditlån: 36975, El: 667, Streaming: 338 }, [40000, 41000, 42000], ['2026-12', '2027-01', '2027-02']);
  assert.deepEqual(need.items, [{ label: 'Realkreditlån', total: 123000 }, { label: 'El', total: 2001 }, { label: 'Streaming', total: 1014 }]);
  assert.equal(need.year, 126015);
  assert.equal(need.perMonth, 42005);
  assert.equal(budgetNeed({ El: 100 }, null, nextMonths('2026-11')).year, 1200);
  const rows = [
    row('2026-11-02', 'Faste udgifter CF', 21369, 'Indtægter', 'Anden indtægt'),
    row('2026-11-02', 'Faste udgifter - Janne', 21369, 'Indtægter', 'Anden indtægt'),
    row('2026-11-05', 'Lønkonto', 10000, 'Indtægter', 'Anden indtægt'),
    row('2026-11-05', 'Lønkonto', -10000, 'Andet', 'Anden udgift'),
  ];
  assert.equal(paidInMonth(rows, '2026-11'), 42738);
});
