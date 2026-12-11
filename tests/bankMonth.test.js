import test from 'node:test';
import assert from 'node:assert/strict';
import { insertSql, labelNew, lit, overridesFor, overridesSql, totalsByCategory } from '../src/bankMonth.js';

const row = (konto, dato, tekst, beloeb, noegle, extra = {}) => ({ konto_nummer: konto, konto_navn: extra.navn || 'Lønkonto', dato, tekst, beloeb, noegle, ...extra });
const household = { bankAccounts: { 'A 1': { owner: 'Christian', role: 'salary' } } };

test('labelNew gives the new postings the app’s category; picked labels win and are marked', () => {
  const known = [row('A 1', '2026-11-30', 'Netto', -50, 'old')];
  const fresh = [row('A 1', '2026-12-02', 'VD 1 NETTO KBH', -120, 'n1'), row('A 1', '2026-12-03', 'Overførsel XYZ ApS', -999, 'n2')];
  const out = labelNew(fresh, known, household, { 'A 1|n2': 'gifts' });
  assert.equal(out.length, 2);
  assert.equal(out[0].category, 'food');
  assert.equal(out[0].unsure, false);
  assert.equal(out[1].category, 'gifts');
  assert.equal(out[1].guess, 'private');
  assert.equal(out[1].changed, true);
  assert.deepEqual(overridesFor(out), { 'A 1|n2': 'gifts' });
  // Without a pick, the app's fallback is flagged for a look.
  assert.equal(labelNew(fresh, known, household)[1].unsure, true);
});

test('totalsByCategory sums money out and in per category', () => {
  const t = totalsByCategory([{ category: 'food', beloeb: -10 }, { category: 'food', beloeb: -5 }, { category: 'income', beloeb: 100 }]);
  assert.deepEqual(t[0], { category: 'income', count: 1, out: 0, in: 100 });
  assert.deepEqual(t[1], { category: 'food', count: 2, out: 15, in: 0 });
});

test('the SQL quotes text and skips postings already stored', () => {
  assert.equal(lit("O'Brien"), "'O''Brien'");
  assert.equal(lit(null), 'null');
  const q = insertSql({ id: 'u', fileName: 'f.csv', period: { fra: '2026-12-01', til: '2026-12-31' }, accounts: ['A 1'], rows: [row('A 1', '2026-12-02', "it's", -1.5, 'k')], total: 3 });
  assert.match(q, /'it''s'/);
  assert.match(q, /-1\.50/);
  assert.match(q, /on conflict \(konto_nummer, noegle\) do nothing/);
  assert.match(q, /3, 1, 2\)/);
  assert.equal(overridesSql({}), '');
  assert.match(overridesSql({ 'A 1|k': 'gifts' }), /bankOverrides/);
});
