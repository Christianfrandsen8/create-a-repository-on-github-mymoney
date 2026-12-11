import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cashFlow, categorizeRental, guessRental, postingParts, rentalCategoryOf } from '../src/rentalCash.js';
import { rentalContext } from '../src/rentalCashBook.js';
import { rentalCashHtml } from '../src/rentalCashView.js';

// Made-up figures only.
const K = '0000 1111111';
const ctx = {
  leases: [{ id: 'L1', ejendom: 'Testvej', lejere: 'Anna Prøve', start_dato: '2024-01-01', slut_dato: null }],
  husleje: [{ lejemaal_id: 'L1', gaelder_fra: '2024-01-01', beloeb_md: 9000 }],
  aconto: [{ lejemaal_id: 'L1', type: 'varme', gaelder_fra: '2024-01-01', beloeb_md: 1000 }],
  depositum: [{ lejemaal_id: 'L1', dato: '2023-12-20', beloeb: 30000 }],
  forudbetalt: [],
  owners: [{ ejendom: 'Testvej', ejer: 'Ejersen', andel: 1 }],
  loans: [],
  loanPayments: [{ bank_konto: K, bank_noegle: 'n-loan', rente: 2000, bidrag: 500, afdrag: 1500, ydelse: 4000 }],
};
const p = (noegle, dato, tekst, beloeb) => ({ konto_nummer: K, noegle, dato, tekst, beloeb });
const rows = [
  p('n1', '2024-01-02', 'Indbetaling', 10000),
  p('n2', '2024-01-05', 'BS E/F TESTVEJ', -2500),
  p('n-loan', '2024-01-02', 'Ydelse', -4000),
  p('n3', '2023-12-21', 'Indbetaling', 30000),
  p('n4', '2024-01-10', 'Overførsel fra Ejersen', 5000),
  p('n5', '2024-02-01', 'Prøve husleje feb', 10000),
  p('n6', '2024-02-03', 'Ukendt butik', -300),
  p('n7', '2024-02-04', 'Realkredit termin', -4000),
  p('n8', '2024-02-28', 'Til 1234 555666', -3000),
  { ...p('n9', '2024-02-28', 'Til 1234 777888', -2000), hovedkategori: 'Lån og gæld', kategori: 'Forbrugslån' },
];

test('guesses from the lease, the linked loan payment, owners and text', () => {
  const cat = (n) => guessRental(rows.find((r) => r.noegle === n), ctx).category;
  assert.equal(cat('n1'), 'husleje'); // one month of rent + aconto
  assert.equal(cat('n2'), 'ejerforening');
  assert.equal(cat('n-loan'), 'laan');
  assert.equal(cat('n3'), 'depositum'); // same amount as the deposit row, within a week
  assert.equal(cat('n4'), 'ejer');
  assert.equal(cat('n5'), 'husleje');
  assert.deepEqual(guessRental(rows.find((r) => r.noegle === 'n6'), ctx), { category: 'andet', unsure: true });
  assert.equal(cat('n7'), 'laan');
  assert.equal(guessRental(rows.find((r) => r.noegle === 'n8'), { ...ctx, loans: [{ laanenummer: '555666' }] }).category, 'laan');
  assert.equal(cat('n9'), 'laan'); // the bank's own category
});

test('a pick wins over the guess', () => {
  const items = categorizeRental(rows, { ...ctx, picks: [{ bank_konto: K, bank_noegle: 'n6', kategori: 'vedligehold' }] });
  const it = items.find((x) => x.noegle === 'n6');
  assert.equal(it.category, 'vedligehold');
  assert.equal(it.guess, 'andet');
  assert.ok(it.picked);
  assert.equal(rentalCategoryOf(items)({ konto_nummer: K, noegle: 'n6' }), 'vedligehold');
});

test('rent is split into husleje and aconto, a linked loan payment into interest and afdrag', () => {
  const items = categorizeRental(rows, ctx);
  assert.deepEqual(postingParts(items.find((x) => x.noegle === 'n1'), ctx), [
    { line: 'husleje', kr: 9000 },
    { line: 'aconto', kr: 1000 },
  ]);
  assert.deepEqual(postingParts(items.find((x) => x.noegle === 'n-loan'), ctx), [
    { line: 'renter', kr: -2500 },
    { line: 'afdrag', kr: -1500 },
  ]);
  assert.deepEqual(postingParts(items.find((x) => x.noegle === 'n7'), ctx), [{ line: 'ydelse', kr: -4000 }]);
});

test('cash flow and the result on a cash basis', () => {
  const items = categorizeRental(rows.filter((r) => !['n8', 'n9'].includes(r.noegle)), ctx);
  const [y23, y24] = cashFlow(items, ctx, 'year');
  assert.equal(y23.result, 0); // only the deposit
  assert.equal(y23.net, 30000);
  // 20,000 in − 2,500 E/F − 300 andet − 2,500 interest − 4,000 unsplit ydelse (≈)
  assert.equal(y24.result, 20000 - 2500 - 300 - 2500 - 4000);
  assert.ok(y24.approx);
  assert.equal(y24.drift, 20000 - 2500 - 300);
  assert.equal(y24.loan, -8000);
  assert.equal(y24.owner, 5000);
  assert.equal(y24.net, 20000 - 2500 - 300 - 8000 + 5000);
  assert.deepEqual(cashFlow(items, ctx, 'month').map((m) => m.period), ['2023-12', '2024-01', '2024-02']);
});

test('the cards: empty account, then figures', () => {
  const book = { leases: ctx.leases, rent: ctx.husleje, aconto: ctx.aconto, deposit: ctx.depositum, prepaid: [], owners: ctx.owners, improvements: [] };
  const property = { ejendom: 'Testvej' };
  const cash = { ready: true, accounts: [{ ejendom: 'Testvej', konto: K }], postings: [], picks: [], loanPayments: ctx.loanPayments, loans: [] };
  assert.match(rentalCashHtml(property, book, cash), /Ingen posteringer/);
  const full = { ...cash, postings: rows };
  assert.equal(rentalContext(property, book, full).postings.length, rows.length);
  const html = rentalCashHtml(property, book, full);
  assert.match(html, /Pengestrøm/);
  assert.match(html, /Resultat \(kontant\)/);
  assert.match(html, /data-rental-cat/);
  assert.doesNotMatch(html, /2024 ≈/);
  assert.equal(rentalCashHtml(property, book, { ...cash, ready: false }), '');
});

test('a payment the deposit and prepaid rows point at is split, the rest is rent', () => {
  const c = {
    ...ctx,
    depositum: [{ lejemaal_id: 'L1', dato: '2024-01-01', beloeb: 30000, bank_konto: K, bank_noegle: 'd1' }],
    forudbetalt: [{ lejemaal_id: 'L1', dato: '2024-01-01', beloeb: 10000, bank_konto: K, bank_noegle: 'd1' }],
  };
  const [it] = categorizeRental([p('d1', '2024-01-02', 'Indbetaling', 45000)], c);
  assert.equal(it.category, 'depositum');
  assert.deepEqual(postingParts(it, c), [
    { line: 'depositum', kr: 30000 },
    { line: 'forudbetalt', kr: 10000 },
    { line: 'husleje', kr: 4500 },
    { line: 'aconto', kr: 500 },
  ]);
  const out = categorizeRental([p('d2', '2024-06-01', 'Tbt. depositum', -40000)], {
    ...c,
    depositum: [{ dato: '2024-06-01', beloeb: -30000, bank_konto: K, bank_noegle: 'd2' }],
    forudbetalt: [{ dato: '2024-06-01', beloeb: -10000, bank_konto: K, bank_noegle: 'd2' }],
  });
  assert.equal(guessRental(p('x', '2024-06-01', 'Lån til ven', -5000), ctx).category, 'andet'); // a bare "lån" is owner money, picked by hand
  assert.equal(guessRental(p('x', '2024-06-01', 'Tilbageføring af lån', 5000), ctx).category, 'andet');
  assert.equal(out[0].category, 'depositum');
});

test('the Tax tab gets each posting split into categories', async () => {
  const { rentalTaxPostings } = await import('../src/rentalCashBook.js');
  const book = { properties: [{ ejendom: 'Testvej', type: 'udlejning' }], leases: ctx.leases, rent: ctx.husleje, aconto: ctx.aconto, deposit: [], prepaid: [], owners: ctx.owners, improvements: [] };
  const cash = { ready: true, accounts: [{ ejendom: 'Testvej', konto: K }], postings: rows, picks: [], loanPayments: ctx.loanPayments, loans: [] };
  const t = rentalTaxPostings(book, cash);
  assert.equal(t.rows.length, rows.length);
  const rent = t.rows.find((r) => r.noegle === 'n1');
  assert.deepEqual(t.partsOf(rent), [{ category: 'husleje', amount: 9000 }, { category: 'aconto', amount: 1000 }]);
  assert.deepEqual(t.partsOf(t.rows.find((r) => r.noegle === 'n-loan')).map((p) => p.category), ['laan', 'laan']);
  assert.equal(t.categoryOf(rent), 'husleje');
});

test('with the loans\' terms the result takes their interest, not the transfers', () => {
  const c = { ...ctx, loans: [{ id: 'A', laanenummer: '555666' }], loanPayments: [{ laan_id: 'A', termin: '2024-03-31', rente: 1200, bidrag: 0, afdrag: 1800, ydelse: 3000 }] };
  const items = categorizeRental([p('m1', '2024-01-02', 'Indbetaling', 10000), p('m2', '2024-01-30', 'Til 1234 555666', -1000), p('m3', '2024-02-28', 'Til 1234 555666', -1000), p('m4', '2024-03-30', 'Til 1234 555666', -1000)], c);
  const [y] = cashFlow(items, c, 'year');
  assert.equal(y.loan, -3000);
  assert.equal(y.result, 10000 - 1200);
  assert.ok(y.termsKnown && !y.approx);
});
