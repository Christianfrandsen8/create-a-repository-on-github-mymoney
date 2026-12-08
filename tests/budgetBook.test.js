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

test('lastEdited: the latest saved row that passes the test; lastEditedText in Danish time', async () => {
  const { lastEdited, lastEditedText } = await import('../src/budgetBook.js');
  const saved = [
    { post: 'El', linje: 'El', konto: 'budget', ejer: 'Fælles', oprettet: '2026-12-01T10:00:00Z' },
    { post: 'Streaming', linje: 'Netflix', konto: 'budget', ejer: 'Janne', oprettet: '2026-12-08T12:40:00Z' },
    { post: 'Frisør', linje: 'Frisør', konto: 'private', ejer: 'Janne', oprettet: '2026-12-09T07:05:00+00:00' },
    { post: 'Gammel', linje: 'Gammel', konto: 'budget', ejer: 'Fælles' },
  ];
  const shared = lastEdited(saved, (r) => r.konto !== 'private');
  assert.equal(shared.post, 'Streaming');
  assert.equal(lastEditedText(shared), 'Sidst rettet 8. dec. 2026 kl. 13.40 · Streaming: Netflix');
  assert.equal(lastEditedText(lastEdited(saved, (r) => r.konto === 'private')), 'Sidst rettet 9. dec. 2026 kl. 08.05 · Frisør');
  assert.equal(lastEdited(saved, (r) => r.ejer === 'Christian'), null);
  assert.equal(lastEditedText(null), 'Ikke rettet i appen endnu');
});

test('saveBudgetLines stamps every row with the time of saving', async () => {
  const { saveBudgetLines } = await import('../src/budgetBook.js');
  let sent = null;
  const sb = {
    from: () => ({
      upsert: async (rows) => ((sent = rows), { error: null }),
      select: () => ({ order: async () => ({ data: [], error: null }) }),
    }),
  };
  await saveBudgetLines(sb, [{ post: 'El', linje: 'El', ejer: 'Janne', beloeb_md: 300 }], new Date('2026-12-08T12:40:00Z'));
  assert.equal(sent[0].oprettet, '2026-12-08T12:40:00.000Z');
  assert.equal(sent[0].beloeb_md, 300);
});
