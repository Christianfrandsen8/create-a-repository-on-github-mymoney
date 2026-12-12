import test from 'node:test';
import assert from 'node:assert/strict';
import { leaseAcontoYear, leaseRentYear, rentalOwners, rentalTaxYear, schemeFor, vsoMatches, vsoYear } from '../src/rentalTax.js';
import { forskudRows } from '../src/forskud.js';
import { ejendomsejere, ejendomsskatBook } from '../src/ejendomsskat.js';

// Made-up figures only: the repo is public.
const property = { ejendom: 'Testvej', type: 'udlejning', koebsdato: '2023-05-01' };
const book = {
  ready: true,
  properties: [property],
  owners: [{ ejendom: 'Testvej', ejer: 'Christian', andel: '1.0', fra: '2023-05-01', til: null }],
  taxScheme: [{ ejendom: 'Testvej', gaelder_fra: '2023-05-01', ordning: 'VSO' }],
  leases: [{ id: 'L1', ejendom: 'Testvej', start_dato: '2024-01-01', slut_dato: null }],
  rent: [
    { lejemaal_id: 'L1', gaelder_fra: '2024-01-01', beloeb_md: '10000' },
    { lejemaal_id: 'L1', gaelder_fra: '2025-07-01', beloeb_md: '11000' },
  ],
};
const today = new Date('2026-12-11T12:00:00Z');

test('schemeFor and rentalOwners read the dated rows', () => {
  assert.equal(schemeFor(book.taxScheme, 'Testvej', 2022), null);
  assert.equal(schemeFor(book.taxScheme, 'Testvej', 2023), 'VSO');
  assert.deepEqual(rentalOwners(book.owners, 'Testvej', 2025), [{ owner: 'Christian', share: 1 }]);
  assert.deepEqual(rentalOwners(book.owners, 'Testvej', 2022), []);
});

test('leaseRentYear: the rent in force day by day, part months pro rata', () => {
  assert.equal(Math.round(leaseRentYear(book.leases, book.rent, 2025)), 6 * 10000 + 6 * 11000);
  const half = [{ id: 'L2', ejendom: 'Testvej', start_dato: '2026-04-16', slut_dato: null }];
  const rent = [{ lejemaal_id: 'L2', gaelder_fra: '2026-04-16', beloeb_md: '3000' }];
  assert.equal(Math.round(leaseRentYear(half, rent, 2026)), 1500 + 8 * 3000);
});

test('rentalTaxYear: postings give 111, loans 117, the result 149', () => {
  const postings = [
    { dato: '2025-01-03', beloeb: 11000, kat: 'husleje' },
    { dato: '2025-02-03', beloeb: 11000, kat: 'husleje' },
    { dato: '2025-02-10', beloeb: -2000, kat: 'ejerforening' },
    { dato: '2025-03-10', beloeb: -500, kat: 'forsikring' },
    { dato: '2025-03-12', beloeb: -9000, kat: 'laan' }, // from the loan tables instead
    { dato: '2025-04-01', beloeb: 20000, kat: 'depositum' }, // the tenant's money
    { dato: '2025-05-01', beloeb: -30000, kat: 'forbedring' }, // anskaffelsessum, not a cost
    { dato: '2025-06-01', beloeb: -1200, kat: 'ejendomsskat' },
  ];
  const r = rentalTaxYear({ year: 2025, property, book, postings, categoryOf: (p) => p.kat, loans: [], today });
  assert.equal(r.basis, 'postings');
  assert.equal(r.profit.amount, 22000 - 2000 - 500 - 1200);
  assert.equal(r.profit.est, false);
  assert.equal(r.interest.amount, 0);
  assert.equal(r.result.amount, r.profit.amount);
  assert.equal(r.owners[0].owner, 'Christian');
});

test('rentalTaxYear: the table grundskyld replaces its postings; a year with no postings uses the lease (≈)', () => {
  const propertyTax = ejendomsskatBook(
    [
      { ejendom: 'Testvej', aar: 2025, ejer: 'Christian', post: 'Grundskyld', kilde_type: 'årsopgørelse', beloeb: 1400 },
      { ejendom: 'Testvej', aar: 2025, ejer: 'Christian', post: 'Rottebekæmpelse', kilde_type: 'billet', beloeb: 100 },
    ],
    { owners: ejendomsejere(book.owners) }
  );
  const postings = [
    { dato: '2025-01-03', beloeb: 11000, kat: 'husleje' },
    { dato: '2025-06-01', beloeb: -1200, kat: 'ejendomsskat' },
    { dato: '2025-06-02', beloeb: -800, kat: 'vedligehold' },
  ];
  const y25 = rentalTaxYear({ year: 2025, property, book, postings, categoryOf: (p) => p.kat, propertyTax, today });
  assert.equal(y25.profit.amount, 11000 - 1500 - 800);
  // Grundskyld through skat only (no billet row): the account's billet postings still count.
  const viaSkat = ejendomsskatBook([{ ejendom: 'Testvej', aar: 2025, ejer: 'Christian', post: 'Grundskyld', kilde_type: 'årsopgørelse', beloeb: 1400 }], { owners: ejendomsejere(book.owners) });
  const y25b = rentalTaxYear({ year: 2025, property, book, postings, categoryOf: (p) => p.kat, propertyTax: viaSkat, today });
  assert.equal(y25b.profit.amount, 11000 - 1400 - 1200 - 800);
  const y26 = rentalTaxYear({ year: 2026, property, book, postings, categoryOf: (p) => p.kat, today });
  assert.equal(y26.basis, 'lease');
  assert.equal(y26.costsFrom, 2025);
  // Maintenance is a one-off: not carried into the year without postings.
  assert.equal(Math.round(y26.profit.amount), 12 * 11000 - 1200);
  assert.equal(y26.profit.est, true);
});

test('rentalTaxYear: not VSO or not owned → null', () => {
  assert.equal(rentalTaxYear({ year: 2022, property, book, today }), null);
  const personal = { ...book, taxScheme: [{ ejendom: 'Testvej', gaelder_fra: '2023-05-01', ordning: 'personlig' }] };
  assert.equal(rentalTaxYear({ year: 2025, property, book: personal, today }), null);
});

test('vsoYear: per owner, checked against the årsopgørelse (117 and 149 stored negative)', () => {
  const skat = [
    { person: 'Christian', aar: 2025, rubrik: '111', vaerdi: '126000', kilde_type: 'årsopgørelse' },
    { person: 'Christian', aar: 2025, rubrik: '149', vaerdi: '-90000', kilde_type: 'årsopgørelse' },
  ];
  const [c] = vsoYear(2025, { book, skat, today });
  assert.equal(c.owner, 'Christian');
  assert.equal(c.checks['111'].app, 126000);
  assert.equal(c.checks['111'].skat, 126000);
  assert.ok(vsoMatches(c.checks['111'].app, c.checks['111'].skat));
  assert.equal(c.checks['149'].skat, 90000);
  assert.equal(c.checks['117'].skat, null);
});

test('forskudRows: VSO figures fill 221 and 488, a loss goes in 435', () => {
  const fig = (amount, est = false) => ({ amount, est, parts: [{ label: 'x', amount }] });
  const rows = forskudRows({ people: ['Christian'], year: 2027, business: [{ owner: 'Christian', profit: fig(100000, true), interest: fig(30000) }] });
  const cell = (id) => rows.find((r) => r.id === id)?.cells.Christian;
  assert.equal(cell('business').amount, 100000);
  assert.equal(cell('business').est, true);
  assert.equal(cell('businessInterest').amount, 30000);
  const loss = forskudRows({ people: ['Christian'], year: 2027, business: [{ owner: 'Christian', profit: fig(-5000), interest: fig(0) }] });
  assert.equal(loss.find((r) => r.id === 'businessLoss').cells.Christian.amount, 5000);
  assert.equal(loss.find((r) => r.id === 'business').cells.Christian, undefined);
});

test('Tax tab: the Udlejning card and the forskud business fields come from the rental tables', async () => {
  const { rentalBook } = await import('../src/rentalBook.js');
  const { tradeBook } = await import('../src/tradeBook.js');
  const { renderTaxView } = await import('../src/taxView.js');
  const { forskudsopgoerelse } = await import('../src/taxes.js');
  const saved = { ...rentalBook };
  Object.assign(rentalBook, book, { accounts: [] });
  const skatBefore = tradeBook.skat;
  tradeBook.skat = [{ person: 'Christian', aar: 2025, rubrik: '111', vaerdi: '126000', kilde_type: 'årsopgørelse' }];
  try {
    const state = { displayCurrency: 'DKK', household: {}, filters: { owner: 'ALL' }, taxYear: 2025 };
    const tax = { innerHTML: '' };
    renderTaxView(tax, state);
    assert.match(tax.innerHTML, /Udlejning \(virksomhedsordning\) 2025/);
    assert.match(tax.innerHTML, />111<[\s\S]*126\.000[\s\S]*✓/);
    const rows = forskudsopgoerelse(state, 2027, { people: ['Christian'], now: today });
    const c = rows.find((r) => r.id === 'business').cells.Christian;
    assert.equal(c.amount, 12 * 11000);
    assert.equal(c.est, true);
  } finally {
    Object.assign(rentalBook, saved);
    tradeBook.skat = skatBefore;
  }
});

test('rentalTaxYear: a posting split by partsOf counts each part (deposit out, rent in)', () => {
  const postings = [{ dato: '2025-01-02', beloeb: 40000 }];
  const partsOf = () => [
    { category: 'depositum', amount: 30000 },
    { category: 'husleje', amount: 10000 },
  ];
  const r = rentalTaxYear({ year: 2025, property, book, postings, partsOf, today });
  assert.equal(r.basis, 'postings');
  assert.equal(r.profit.amount, 10000);
});

test('leaseAcontoYear: each aconto type in force day by day, 0 stops it', () => {
  const aconto = [
    { lejemaal_id: 'L1', type: 'varme', gaelder_fra: '2024-01-01', beloeb_md: '500' },
    { lejemaal_id: 'L1', type: 'vand', gaelder_fra: '2024-01-01', beloeb_md: '100' },
    { lejemaal_id: 'L1', type: 'vand', gaelder_fra: '2025-07-01', beloeb_md: '0' },
  ];
  assert.equal(Math.round(leaseAcontoYear(book.leases, aconto, 2025)), 12 * 500 + 6 * 100);
});

test('rentalTaxYear: in the takeover year the billet is left out and the account’s postings count', () => {
  const propertyTax = ejendomsskatBook(
    [
      { ejendom: 'Testvej', aar: 2023, ejer: 'Christian', post: 'Grundskyld', kilde_type: 'billet', beloeb: 3000 },
      { ejendom: 'Testvej', aar: 2023, ejer: 'Christian', post: 'Rottebekæmpelse', kilde_type: 'billet', beloeb: 20 },
    ],
    { owners: ejendomsejere(book.owners) }
  );
  const postings = [
    { dato: '2023-06-03', beloeb: 9000, kat: 'husleje' },
    { dato: '2023-07-31', beloeb: -1500, kat: 'ejendomsskat' },
  ];
  const r = rentalTaxYear({ year: 2023, property, book, postings, categoryOf: (p) => p.kat, propertyTax, today });
  assert.equal(r.profit.amount, 9000 - 1500);
  // A whole year owned: the billet replaces the postings.
  const owned = { ...book, owners: [{ ...book.owners[0], fra: '2022-05-01' }] };
  const r2 = rentalTaxYear({ year: 2023, property, book: owned, postings, categoryOf: (p) => p.kat, propertyTax, today });
  assert.equal(r2.profit.amount, 9000 - 3020);
});

test('vsoAfterTax: virksomhedsskat on the result, the rest of the marginal tax on taking it out, totals over the years', async () => {
  const { vsoAfterTax } = await import('../src/rentalTax.js');
  const t = vsoAfterTax([{ year: 2025, amount: 20000 }, { year: 2024, amount: 10000 }, { year: 2023, amount: -5000 }]);
  assert.equal(t.year, 2025);
  assert.equal(Math.round(t.tax), 4400);
  assert.equal(Math.round(t.after), 15600);
  assert.equal(Math.round(t.extra), 5600);
  assert.equal(Math.round(t.personal), 10000);
  assert.equal(Math.round(t.taxTotal), 6600);
  assert.equal(Math.round(t.extraTotal), 8400);
});

test('ejendomsskat: the rabat on the last whole-year document is carried on in kr', async () => {
  const { ejendomsskatFor, yearlyTax } = await import('../src/ejendomsskat.js');
  const full = yearlyTax('Grundskyld', 1000000, 2026);
  const tb = ejendomsskatBook(
    [{ ejendom: 'Testvej', aar: 2026, ejer: 'Christian', post: 'Grundskyld', kilde_type: 'forskudsopgørelse', beloeb: full - 1000, grundlag: 1000000, start_periode: '2026-01-01', slut_periode: '2026-12-31' }],
    { owners: ejendomsejere(book.owners) }
  );
  const line = ejendomsskatFor(tb, 2027).lines.find((l) => l.post === 'Grundskyld');
  assert.equal(line.calculated, true);
  assert.equal(Math.round(line.amount), Math.round(yearlyTax('Grundskyld', 1000000, 2027) - 1000));
});
