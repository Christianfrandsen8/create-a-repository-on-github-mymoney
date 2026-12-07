import test from 'node:test';
import assert from 'node:assert/strict';
import { spendingItem, spendingOverview, withoutRoundTrips } from '../src/spendingOverview.js';
import { ejendomsejere, ejendomsskatBook } from '../src/ejendomsskat.js';

const K = '5096 1973596';
const row = (dato, tekst, beloeb, hovedkategori, kategori) => ({ konto_nummer: K, dato, tekst, beloeb, hovedkategori, kategori });

test('spendingItem: housing buckets, text, category, main category; money in and savings are not spending', () => {
  assert.equal(spendingItem(row('2026-01-01', 'BS JYSKE REALKREDIT', -1, 'Bolig', 'Realkreditlån')), 'Realkreditlån');
  assert.equal(spendingItem(row('2026-01-01', 'BS E/F KIRSTEINSGADE 4', -1, 'Bolig', 'Ejerforening og fællesudgifter')), 'Ejerforening og fællesudgifter');
  assert.equal(spendingItem(row('2026-01-01', 'Indbo Tryg Forsikring', -1, 'Forsikringer', 'Forsikringer (Andet)')), 'Indboforsikring');
  assert.equal(spendingItem(row('2026-01-01', 'BS TRYG', -1, 'Forsikringer', 'Forsikringer (Andet)')), 'Forsikringer');
  assert.equal(spendingItem(row('2026-01-01', 'Netflix', -89, 'Andet', 'Anden udgift')), 'Streaming');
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

test('spendingOverview: the last 12 whole months, per item a month, largest first; ejendomsskat from the table', () => {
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
  assert.deepEqual(o.items.map((i) => i.label), ['Realkreditlån', 'Ejerforening og fællesudgifter', 'Ejendomsskat']);
  assert.equal(o.items[0].perMonth, 111000 / 12);
  assert.equal(o.items[1].perMonth, 4700);
  assert.ok(Math.abs(o.paidIn - 21369 / 12) < 1e-9);
  // With the table: grundskyld and ejendomsværdiskat over the wages plus the billet line.
  const book = ejendomsskatBook(
    [
      { aar: 2025, ejer: 'Fælles', post: 'Grundskyld', kilde_type: 'årsopgørelse', beloeb: 1200, start_periode: '2025-11-01', slut_periode: '2025-12-31' },
      { aar: 2026, ejer: 'Fælles', post: 'Rottebekæmpelse', kilde_type: 'billet', beloeb: 151.83 },
    ],
    { owners: ejendomsejere([{ ejer: 'Christian', andel: 0.5, fra: '2025-11-01' }, { ejer: 'Janne', andel: 0.5, fra: '2025-11-01' }]) }
  );
  const t = spendingOverview(rows, '2026-12-06', { propertyTax: book }).items.find((i) => i.label === 'Ejendomsskat');
  assert.ok(t.perMonth > 151.83 / 12, 'grundskyld counted');
  assert.equal(spendingOverview([], '2026-12-06'), null);
});
