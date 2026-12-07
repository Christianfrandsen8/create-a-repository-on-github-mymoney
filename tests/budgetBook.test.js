import test from 'node:test';
import assert from 'node:assert/strict';
import { budgetByPost, budgetLines, budgetOn } from '../src/budgetBook.js';

// Made-up lines in the table's own columns.
const rows = [
  { post: 'El', linje: 'El', kategori: 'housing', konto: 'budget', ejer: 'Fælles', beloeb_md: '600', gaelder_fra: '2026-12-01', kilde: 'Regneark' },
  { post: 'El', linje: 'El', kategori: 'housing', konto: 'budget', ejer: 'Fælles', beloeb_md: '900', gaelder_fra: '2027-02-01', kilde: 'Rettet i appen' },
  { post: 'Streaming', linje: 'Spotify', kategori: 'subscriptions', konto: 'budget', ejer: 'Fælles', beloeb_md: '149', gaelder_fra: '2026-12-01' },
  { post: 'Streaming', linje: 'Spotify', kategori: 'subscriptions', konto: 'budget', ejer: 'Fælles', beloeb_md: '0', gaelder_fra: '2027-01-01' },
  { post: 'Frisør', linje: 'Frisør', kategori: 'private', konto: 'private', ejer: 'Janne', beloeb_md: '300', gaelder_fra: '2026-12-01' },
];

test('budgetLines maps the columns and sorts by date', () => {
  const lines = budgetLines([rows[1], rows[0]]);
  assert.deepEqual(lines.map((l) => [l.post, l.line, l.category, l.account, l.owner, l.monthly, l.from, l.source]), [
    ['El', 'El', 'housing', 'budget', 'Fælles', 600, '2026-12-01', 'Regneark'],
    ['El', 'El', 'housing', 'budget', 'Fælles', 900, '2027-02-01', 'Rettet i appen'],
  ]);
});

test('budgetOn: the latest line per post, line and owner on the day; none before the first', () => {
  const lines = budgetLines(rows);
  assert.deepEqual(budgetOn(lines, '2026-11-30'), []);
  assert.deepEqual(budgetOn(lines, '2026-12-15').map((l) => [l.line, l.monthly]), [['El', 600], ['Spotify', 149], ['Frisør', 300]]);
  assert.deepEqual(budgetOn(lines, '2027-02-01').map((l) => [l.line, l.monthly]), [['El', 900], ['Spotify', 0], ['Frisør', 300]]);
});

test('budgetByPost: the average over the months, each month at its own lines; one account only', () => {
  const lines = budgetLines(rows);
  const b = budgetByPost(lines, ['2026-12', '2027-01', '2027-02'], 'budget');
  assert.equal(b.byPost.El, (600 + 600 + 900) / 3);
  assert.equal(b.byPost.Streaming, 149 / 3);
  assert.equal(b.byPost['Frisør'], undefined);
  assert.deepEqual(b.lines.map((l) => [l.line, l.monthly]), [['El', 900], ['Spotify', 0]]);
  assert.equal(budgetByPost(lines, ['2026-12']).byPost['Frisør'], 300);
});
