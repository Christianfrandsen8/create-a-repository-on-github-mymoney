import test from 'node:test';
import assert from 'node:assert/strict';
import { SHARED_TABLE, sharedCostsTable } from '../src/sharedCosts.js';
import { EF_LINE, HOUSING_POST, efPayments, housingByMonth, moveOptions, moveTarget, placeShared, readSplit, splitOn } from '../src/housing.js';

const a = SHARED_TABLE[0];
const ef = (dato, beloeb) => ({ key: `B|${dato}`, dato, tekst: 'BS E/F EKSEMPELGADE 4', beloeb, hovedkategori: 'Bolig', kategori: 'Ejerforening og fællesudgifter', section: '1A' });

test('splitOn takes the latest split from the month or before', () => {
  const splits = [{ from: '2026-05', parts: { 'A/C varme': 500 } }, { from: '2026-01', parts: { 'A/C varme': 400 } }];
  assert.equal(splitOn(splits, '2025-12-01'), null);
  assert.equal(splitOn(splits, '2026-04-30').from, '2026-01');
  assert.equal(splitOn(splits, '2026-05-01').from, '2026-05');
});

test('the ejerforening payment is cut into its lines from the split month, the rest is Ejerforeningsbidrag', () => {
  const splits = [{ from: '2026-05', parts: { 'A/C varme': 1134, 'Admin gebyr': 100 } }];
  const out = placeShared(a, [ef('2026-04-01', -4822.92), ef('2026-05-01', -4617.97)], { splits });
  assert.equal(out.length, 4);
  assert.deepEqual(out[0].place, { post: HOUSING_POST, line: EF_LINE });
  assert.equal(out[0].beloeb, -4822.92);
  const may = out.slice(1);
  assert.deepEqual(may.map((p) => [p.place.line, p.beloeb]), [['A/C varme', -1134], ['Admin gebyr', -100], [EF_LINE, -3383.97]]);
  assert.equal(may[0].parentKey, 'B|2026-05-01');
  assert.equal(may[2].splitFrom, 4617.97);
  // The total stays the bank's.
  assert.equal(Math.round(may.reduce((t, p) => t + p.beloeb, 0) * 100) / 100, -4617.97);
  assert.equal(efPayments(out).map((p) => p.change).join(), '0,-204.95');
});

test('a payment smaller than the split is left whole', () => {
  const out = placeShared(a, [ef('2026-05-01', -500)], { splits: [{ from: '2026-01', parts: { 'A/C varme': 1134 } }] });
  assert.equal(out.length, 1);
  assert.ok(out[0].splitTooBig);
});

test('a move typed in the app wins over the rules, and a move that does not fit is ignored', () => {
  const p = { key: 'B|x', dato: '2026-01-26', tekst: 'Skorstensfejer', beloeb: -151.83, hovedkategori: 'Bolig' };
  assert.deepEqual(placeShared(a, [p])[0].place, { post: 'Øvrige', line: '' });
  const moved = placeShared(a, [p], { moves: { 'B|x': 'Boligudgifter|' } })[0];
  assert.deepEqual(moved.place, { post: HOUSING_POST, line: '' });
  assert.ok(moved.moved);
  assert.equal(moveTarget(a, 'Ydelse|Rente'), null); // not into the loan
  assert.equal(moveTarget(a, 'Nope|'), null);
  assert.ok(moveOptions(a).some((o) => o.value === 'Boligudgifter|A/C varme'));
  assert.ok(!moveOptions(a).some((o) => o.value.startsWith('Ydelse')));
});

test('the ejendomsskattebillet goes to Boligudgifter → Ejendomsskat', () => {
  const p = { key: 'B|y', dato: '2026-01-26', tekst: 'Ejendomsskat', beloeb: -151.83, kategori: 'Ejendomsskat', hovedkategori: 'Bolig' };
  assert.deepEqual(placeShared(a, [p])[0].place, { post: HOUSING_POST, line: 'Ejendomsskat' });
});

test('the table counts the split pieces on their lines', () => {
  const splits = [{ from: '2026-01', parts: { 'A/C varme': 1000 } }];
  const postings = placeShared(a, [ef('2026-01-02', -4500), ef('2026-02-02', -4500)], { splits });
  const t = sharedCostsTable({ postings, months: { '1A': ['2026-01', '2026-02'] }, period: 'all', today: '2026-03-01', structure: [a] });
  const post = t.sections[0].posts.find((p) => p.post === HOUSING_POST);
  assert.equal(post.actual, 4500);
  assert.equal(post.lines.find((l) => l.label === 'A/C varme').actual, 1000);
  assert.equal(post.lines.find((l) => l.label === EF_LINE).actual, 3500);
  const months = housingByMonth(post.postings, ['2026-01', '2026-02']);
  assert.deepEqual(months[1], { month: '2026-02', total: 4500, lines: { 'A/C varme': 1000, [EF_LINE]: 3500 } });
});

test('readSplit checks the form', () => {
  assert.ok(readSplit('', {}).error);
  assert.ok(readSplit('2026-05', { 'A/C varme': '-1' }).error);
  assert.deepEqual(readSplit('2026-05', { 'A/C varme': '1134,5', 'Fælleslån': '', 'Admin gebyr': '0' }), { from: '2026-05', parts: { 'A/C varme': 1134.5 } });
});

test('Del op: the ejerskiftegebyr as a one-off, the rest a normal E/F payment', async () => {
  const { ONE_OFF, ejerskifteSuggestion, readCuts } = await import('../src/housing.js');
  const nov = { key: 'B|n', konto_nummer: 'B', dato: '2025-11-10', tekst: 'Ejerudg. + varme A/C + Ejerskift', beloeb: -12499.65, section: '1A' };
  const fee = { konto_nummer: 'B', dato: '2025-11-10', tekst: 'Ejerskiftegebyr', beloeb: 3975 };
  const hint = ejerskifteSuggestion(nov, [fee, { ...fee }]);
  assert.deepEqual(hint, { to: `${ONE_OFF}|`, kr: 7950 });
  assert.deepEqual(readCuts([{ to: hint.to, kr: '7950' }, { to: '', kr: '' }], 12499.65), { cuts: [hint] });
  assert.ok(readCuts([{ to: hint.to, kr: '20000' }], 12499.65).error);
  const out = placeShared(a, [nov], { cuts: { 'B|n': [hint] }, moves: { 'B|n': `${HOUSING_POST}|${EF_LINE}` } });
  assert.deepEqual(out.map((p) => [p.place.post, p.place.line, p.beloeb]), [
    [ONE_OFF, '', -7950],
    [HOUSING_POST, EF_LINE, -4549.65],
  ]);
  assert.equal(out[1].cutFrom, 12499.65);
  // One-offs are left out of the table by the caller; the payment history shows the rest.
  assert.equal(efPayments(out)[0].amount, 4549.65);
});

test('an ejerskifte payment is cut by the app itself, unless a cut of [] is saved', async () => {
  const { ONE_OFF } = await import('../src/housing.js');
  const nov = { key: 'B|n', konto_nummer: 'B', dato: '2025-11-10', tekst: 'Ejerudg. + varme A/C + Ejerskift', beloeb: -12499.65, section: '1A' };
  const fee = { konto_nummer: 'B', dato: '2025-11-10', tekst: 'Ejerskiftegebyr', beloeb: 3975 };
  const items = [fee, { ...fee }];
  const out = placeShared(a, [nov], { items });
  assert.deepEqual(out.map((p) => [p.place.post, p.place.line, p.beloeb]), [
    [ONE_OFF, '', -7950],
    [HOUSING_POST, EF_LINE, -4549.65],
  ]);
  const whole = placeShared(a, [nov], { items, cuts: { 'B|n': [] } });
  assert.equal(whole.length, 1);
  assert.deepEqual(whole[0].place, { post: HOUSING_POST, line: 'A/C varme' });
});
