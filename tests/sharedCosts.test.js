import test from 'node:test';
import assert from 'node:assert/strict';
import { SHARED_TABLE, actualPerMonth, budgetByLine, loanParts, periodMonths, placeOf, sharedCostsTable, wholeMonths } from '../src/sharedCosts.js';

// Made-up postings and budget lines.
const p = (dato, tekst, beloeb, extra = {}) => ({ dato, tekst, beloeb, section: '1A', ...extra });
const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

test('placeOf puts a posting on its post and line, car insurance under Bil', () => {
  const a = SHARED_TABLE[0];
  assert.deepEqual(placeOf(a, { tekst: 'NETFLIX.COM' }), { post: 'Streaming', line: 'Netflix' });
  assert.deepEqual(placeOf(a, { tekst: 'Tryg bilforsikring' }), { post: 'Bil', line: 'Forsikring' });
  assert.deepEqual(placeOf(a, { tekst: 'Tryg', hovedkategori: 'Forsikringer' }), { post: 'Forsikringer', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'E/F Eksempelgade a conto varme' }), { post: 'Boligudgifter', line: 'A/C varme' });
  assert.deepEqual(placeOf(a, { tekst: 'Something else' }), { post: 'Øvrige', line: '' });
});

test('wholeMonths and periodMonths', () => {
  assert.deepEqual(wholeMonths({ a: { fra: '2026-08-15', til: '2026-12-06' } }), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(periodMonths(months, 'last'), ['2026-11']);
  assert.equal(periodMonths(months, '12').length, 11);
});

test('a yearly payment is the same monthly amount in every period', () => {
  const rows = [p('2026-03-02', 'Rejseforsikring', -1200)];
  for (const period of ['all', 'last', '12']) assert.equal(actualPerMonth(rows, months, periodMonths(months, period)).perMonth, 100);
  const quarterly = ['2026-02-01', '2026-05-01', '2026-08-01', '2026-11-01'].map((d) => p(d, 'Ejerafgift', -900));
  assert.equal(actualPerMonth(quarterly, months, ['2026-10']).perMonth, 300);
  const monthly = months.map((m) => p(`${m}-05`, 'Netflix', -189));
  assert.equal(actualPerMonth(monthly, months, ['2026-11']).perMonth, 189);
});

test('budgetByLine splits Fælles 50/50 and adds per-person lines', () => {
  const lines = [
    { post: 'Streaming', line: 'Netflix', owner: 'Fælles', monthly: 200, from: '2026-01-01' },
    { post: 'El', line: 'El', owner: 'Janne', monthly: 300, from: '2026-01-01' },
    { post: 'El', line: 'El', owner: 'Christian', monthly: 500, from: '2026-01-01' },
  ];
  const b = budgetByLine(lines, '2026-12-01');
  assert.deepEqual([b.get('Streaming|Netflix').Janne, b.get('Streaming|Netflix').Christian], [100, 100]);
  assert.deepEqual([b.get('El|').Janne, b.get('El|').Christian, b.get('El|').total], [300, 500, 800]);
});

test('loanParts: budget from the next 12 months of the plan, split from paid terms', () => {
  const schedule = [
    { date: '2026-09-30', interest: 6000, contribution: 1000, repayment: 3000, paid: true },
    { date: '2026-12-31', interest: 6000, contribution: 1000, repayment: 3000 },
    { date: '2027-03-31', interest: 6000, contribution: 1000, repayment: 3000 },
    { date: '2027-06-30', interest: 6000, contribution: 1000, repayment: 3000 },
    { date: '2027-09-30', interest: 6000, contribution: 1000, repayment: 3000 },
  ];
  const l = loanParts([{ owner: 'Fælles', schedule }], '2026-12-07');
  assert.equal(l.budget.Rente, 2000);
  assert.equal(l.share.Afdrag, 0.3);
});

test('sharedCostsTable adds up per post and section', () => {
  const postings = [
    ...months.map((m) => p(`${m}-05`, 'NETFLIX', -189)),
    p('2026-03-02', 'Rejseforsikring Tryg', -1200),
    ...months.map((m) => ({ dato: `${m}-10`, tekst: 'NETTO', beloeb: -3000, section: '1B' })),
  ];
  const lines = [
    { post: 'Streaming', line: 'Netflix', owner: 'Fælles', monthly: 200, from: '2026-01-01' },
    { post: 'Indkøb', line: 'Indkøb', owner: 'Janne', monthly: 1500, from: '2026-01-01' },
    { post: 'Indkøb', line: 'Indkøb', owner: 'Christian', monthly: 2250, from: '2026-01-01' },
  ];
  const t = sharedCostsTable({ postings, months: { '1A': months, '1B': months }, period: 'last', lines, today: '2026-12-07' });
  const a = t.sections[0];
  const streaming = a.posts.find((x) => x.post === 'Streaming');
  assert.equal(streaming.actual, 189);
  assert.equal(streaming.lines.find((l) => l.label === 'Netflix').diff, 11);
  assert.equal(a.posts.find((x) => x.post === 'Forsikringer').lines.find((l) => l.label === 'Rejse').actual, 100);
  const food = t.sections[1].posts[0];
  assert.deepEqual([food.budget.Janne, food.budget.Christian, food.budget.total, food.actual], [1500, 2250, 3750, 3000]);
  assert.equal(t.actual, 189 + 100 + 3000);
});

test('review fixes: Netflix filed under internet by the bank, petrol, bank fees, a new subscription', () => {
  const a = SHARED_TABLE[0];
  assert.deepEqual(placeOf(a, { tekst: 'NETFLIX.COM', kategori: 'Telefon, internet, streaming og TV' }), { post: 'Streaming', line: 'Netflix' });
  assert.deepEqual(placeOf(a, { tekst: 'Q8 SERVICE - 8017' }), { post: 'Bil', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'Gebyr overførsel' }), { post: 'Øvrige', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'Administrationsgebyr E/F' }), { post: 'Boligudgifter', line: 'Admin gebyr' });
  // Paid for the first time last month: not taken for a yearly bill.
  const fresh = actualPerMonth([p('2026-11-03', 'New thing', -100)], months, ['2026-11']);
  assert.equal(fresh.periodic, false);
  assert.equal(fresh.perMonth, 100);
});

test('budget lines the table has no place for count under Øvrige and are named', () => {
  const lines = [{ post: 'Ejerforening og fællesudgifter', line: 'Fællesudgifter', owner: 'Fælles', monthly: 4000, from: '2026-01-01' }];
  const t = sharedCostsTable({ postings: [], months: { '1A': months, '1B': months }, lines, today: '2026-12-07' });
  assert.deepEqual(t.strayLines, ['Ejerforening og fællesudgifter: Fællesudgifter']);
  assert.equal(t.sections[0].posts.find((x) => x.post === 'Øvrige').budget.total, 4000);
  assert.equal(t.budget.total, 4000);
});
