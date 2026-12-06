import test from 'node:test';
import assert from 'node:assert/strict';
import { coverage, missingDays, parseJyskeCsv, periodFromFileName, splitDuplicates, uploadDue } from '../src/bankImport.js';

// Made-up rows in the layout of a Jyske Bank export.
const HEAD = 'Dato;Tekst;Beløb;Saldo;Afstemt;Kontonummer;Kontonavn;Hovedkategori;Kategori;Kommentar';
const csv = (...lines) => [HEAD, ...lines, ''].join('\n');
const ACC = '1234 5678901;Budget';
const FILE = csv(
  `30.09.2026;BS JYSKE REALKREDIT;-110.882,19;89,21;;${ACC};Bolig;Realkreditlån;`,
  `01.09.2026;Faste udgifter;21.369,00;113.589,37;;${ACC};Indtægter;Anden indtægt;`,
  `10.11.2025;Gebyr;3.975,00;56.051,00;;${ACC};Lån og gæld;Renter og gebyrer;`,
  `10.11.2025;Gebyr;3.975,00;50.355,00;;${ACC};Lån og gæld;Renter og gebyrer;`,
  `10.11.2025;Ens;1,00;1,00;;${ACC};Andet;Anden udgift;`,
  `10.11.2025;Ens;1,00;1,00;;${ACC};Andet;Anden udgift;`
);

test('periodFromFileName reads the period Jyske puts in the file name', () => {
  assert.deepEqual(periodFromFileName('Fælles_budgetkonto_2024-11-01-2026-12-06.csv'), { fra: '2024-11-01', til: '2026-12-06' });
  assert.equal(periodFromFileName('export.csv'), null);
});

test('parseJyskeCsv reads Danish dates and amounts; equal-looking rows stay apart', () => {
  const p = parseJyskeCsv(FILE, 'Budget_2025-11-01-2026-12-06.csv');
  assert.deepEqual(p.errors, []);
  assert.equal(p.rows.length, 6);
  assert.deepEqual(p.period, { fra: '2025-11-01', til: '2026-12-06' });
  const r = p.rows[0];
  assert.equal(r.dato, '2026-09-30');
  assert.equal(r.beloeb, -110882.19);
  assert.equal(r.saldo, 89.21);
  assert.equal(r.kategori, 'Realkreditlån');
  assert.equal(r.konto_nummer, '1234 5678901');
  // Two fees on the same day differ in balance; truly identical rows get #2.
  assert.equal(new Set(p.rows.map((x) => x.noegle)).size, 6);
  assert.match(p.rows[5].noegle, /#2$/);
  assert.deepEqual(p.accounts, [{ konto_nummer: '1234 5678901', konto_navn: 'Budget', rows: 6 }]);
});

test('parseJyskeCsv: without a period in the file name, the dates of the rows are used', () => {
  assert.deepEqual(parseJyskeCsv(FILE, 'x.csv').period, { fra: '2025-11-10', til: '2026-09-30' });
});

test('parseJyskeCsv refuses other files and rows outside the period', () => {
  assert.match(parseJyskeCsv('a;b\n1;2', 'x.csv').errors[0], /Jyske Bank/);
  assert.match(parseJyskeCsv(FILE, 'B_2026-01-01-2026-12-06.csv').errors[0], /uden for perioden/);
  assert.equal(parseJyskeCsv('', 'x.csv').errors.length, 1);
});

test('the same posting in an overlapping export is a duplicate', () => {
  const a = parseJyskeCsv(FILE, 'B_2025-11-01-2026-12-06.csv');
  const existing = new Set(a.rows.slice(0, 2).map((r) => `${r.konto_nummer}|${r.noegle}`));
  const { fresh, duplicates } = splitDuplicates(a.rows, existing);
  assert.equal(duplicates.length, 2);
  assert.equal(fresh.length, 4);
});

test('missingDays refuses a file that starts after the day after the last day covered', () => {
  const covered = coverage([{ fra: '2025-11-01', til: '2026-10-31', konti: ['1234 5678901'] }]);
  const p = (fra, til) => ({ period: { fra, til }, accounts: [{ konto_nummer: '1234 5678901', konto_navn: 'Budget' }] });
  assert.deepEqual(missingDays(p('2026-11-01', '2026-11-30'), covered), []);
  assert.deepEqual(missingDays(p('2026-10-15', '2026-11-30'), covered), []);
  assert.deepEqual(missingDays(p('2026-11-05', '2026-11-30'), covered), [
    { konto_nummer: '1234 5678901', konto_navn: 'Budget', fra: '2026-11-01', til: '2026-11-04' },
  ]);
  // A new account has nothing to join up with.
  assert.deepEqual(missingDays(p('2026-11-05', '2026-11-30'), {}), []);
});

test('uploadDue asks from the 1st for the month before', () => {
  const covered = { a: '2026-11-30', b: '2026-12-06' };
  assert.equal(uploadDue(covered, '2026-12-20'), null);
  assert.deepEqual(uploadDue(covered, '2027-01-01'), {
    until: '2026-12-31',
    accounts: [
      { konto_nummer: 'a', til: '2026-11-30' },
      { konto_nummer: 'b', til: '2026-12-06' },
    ],
  });
  assert.deepEqual(uploadDue({}, '2026-12-06'), { until: '2026-11-30', accounts: [] });
});
