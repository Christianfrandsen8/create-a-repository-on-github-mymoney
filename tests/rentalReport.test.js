import test from 'node:test';
import assert from 'node:assert/strict';
import { rentalReport, reportCard, reportedCard } from '../src/rentalReport.js';

// A made-up rental, 100 % one owner: vso(year) shaped like taxes.js rentalVso.
const fig = (amount, extra = {}) => ({ amount, est: false, parts: [], ...extra });
const vsoOf = (data) => (year) => {
  const d = data[year];
  if (!d) return [];
  const o = { owner: 'Ejer', share: 1, profit: fig(d.income - d.costs, { income: d.income, costs: d.costs, parts: [{ label: 'Husleje', amount: d.income }, { label: 'Ejerforening · 100 %', amount: -d.costs }] }), interest: fig(d.interest, { parts: [{ label: 'Lån: rente, 4 terminer', amount: d.interest }] }), result: fig(d.income - d.costs - d.interest) };
  return [{ owner: 'Ejer', profit: o.profit, interest: o.interest, result: o.result, rentals: [{ ejendom: 'Testvej', owners: [o] }] }];
};
const data = { 2024: { income: 100000, costs: 20000, interest: 30000 }, 2025: { income: 110000, costs: 20000, interest: 40000 }, 2026: { income: 50000, costs: 20000, interest: 40000 } };

test('årsrapport: after tax and running totals per year', () => {
  const r = rentalReport({ name: 'Testvej', owner: 'Ejer', years: [2023, 2024, 2025, 2026], vso: vsoOf(data) });
  assert.deepEqual(r.years, [2024, 2025, 2026]);
  const [a, b, c] = r.rows;
  assert.equal(a.income, 100000);
  assert.equal(a.costs, 20000);
  assert.equal(a.result, 50000);
  assert.equal(a.tax, 11000);
  assert.equal(a.after, 39000);
  assert.equal(a.extra, 14000);
  assert.equal(a.personal, 25000);
  assert.equal(b.taxTotal, 11000 + 11000);
  assert.equal(b.extraTotal, 14000 + 14000);
  // A loss pays no tax and the running totals stay.
  assert.equal(c.result, -10000);
  assert.equal(c.tax, 0);
  assert.equal(c.taxTotal, 22000);
  assert.equal(c.reported.forskud.profit.felt, '221');
});

test('årsrapport: reported figures from the årsopgørelse and TastSelv', () => {
  const skat = [
    { person: 'Ejer', aar: 2024, kilde_type: 'årsopgørelse', rubrik: '111', vaerdi: '80000' },
    { person: 'Ejer', aar: 2024, kilde_type: 'årsopgørelse', rubrik: '117', vaerdi: '-30000' },
    { person: 'Ejer', aar: 2024, kilde_type: 'årsopgørelse', rubrik: '149', vaerdi: '-52000' },
    { person: 'Ejer', aar: 2025, kilde_type: 'forskudsopgørelse', rubrik: '117', vaerdi: '-35000' },
  ];
  const typed = { 2025: { Ejer: { 221: 90000 } } };
  const r = rentalReport({ name: 'Testvej', owner: 'Ejer', years: [2024, 2025], vso: vsoOf(data), skat, typed });
  const [a, b] = r.rows;
  assert.deepEqual(a.reported.aars[111], { app: 80000, skat: 80000, kilde: 'Årsopg.' });
  assert.deepEqual(a.reported.aars[117], { app: 30000, skat: 30000, kilde: 'Årsopg.' });
  assert.deepEqual(a.reported.aars[149], { app: 50000, skat: 52000, kilde: 'Årsopg.' });
  assert.equal(a.reported.forskud.profit.skat, null);
  assert.equal(b.reported.forskud.profit.skat, 90000);
  assert.equal(b.reported.forskud.profit.kilde, 'TastSelv');
  assert.equal(b.reported.forskud[488].kilde, 'Forskudsopg.');
  assert.equal(b.reported.forskud[488].skat, 35000);
});

test('årsrapport: every row taps open to its udregning, the years lined up by part', () => {
  const r = rentalReport({ name: 'Testvej', owner: 'Ejer', years: [2024, 2025], vso: vsoOf(data) });
  assert.deepEqual(r.rows[0].parts.costs, [{ label: 'Ejerforening', amount: -20000 }]);
  assert.deepEqual(r.rows[1].parts.interest, [{ label: 'Lån: rente', amount: 40000 }]);
  const html = reportCard(r, 0.5);
  for (const key of ['income', 'costs', 'profit', 'interest', 'result', 'tax', 'after', 'extra', 'personal', 'monthly', 'taxTotal', 'extraTotal']) {
    assert.ok(html.includes(`data-rr-row="${key}"`), key);
    assert.ok(html.includes(`data-rr-of="${key}" hidden`), key);
  }
  assert.ok(html.includes('<td>Ejerforening</td><td class="num neg">−20,000</td><td class="num neg">−20,000</td>'));
  const rep = reportedCard(r);
  for (const key of ['r111', 'r117', 'r149', 'f221', 'f488']) assert.ok(rep.includes(`data-rr-row="${key}"`), key);
  assert.ok(!html.includes('≈') && !rep.includes('≈'));
});

test('årsrapport: Husleje opens to faktisk against forventet', () => {
  const r = rentalReport({ name: 'Testvej', owner: 'Ejer', years: [2024, 2025], vso: vsoOf(data) });
  r.checks = { 2024: { husleje: { expected: 100000, actual: 100000 } }, 2025: { husleje: { expected: 112000, actual: 110000 } } };
  const html = reportCard(r, 0.5);
  assert.ok(html.includes('data-rr-of="income" data-rr-row="income-husleje"'));
  assert.ok(html.includes('data-rental-check="2025:husleje"'));
  assert.ok(html.includes('<td>Forventet</td><td class="num">100,000</td><td class="num">112,000</td>'));
  assert.ok(html.includes('<td>Forskel</td><td class="num">0 <span class="pos">✓</span></td><td class="num neg">−2,000</td>'));
});

test('pairBars: forventet and faktisk per month, a month off in red', async () => {
  const { pairBars } = await import('../src/postingsDive.js');
  const html = pairBars([{ month: '2025-01', expected: 10000, actual: 10000 }, { month: '2025-02', expected: 10000, actual: 8000 }]);
  assert.equal((html.match(/class="sc-tx-col off"/g) || []).length, 1);
  assert.ok(html.includes('<small>✓</small>'));
  assert.ok(html.includes('−2k'));
  assert.ok(html.includes('i class="act over"'));
});
