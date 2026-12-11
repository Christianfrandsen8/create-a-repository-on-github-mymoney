import test from 'node:test';
import assert from 'node:assert/strict';
import { nextRegulation, purchaseCosts, quarterOf, regulatedRent, rentalSummary, rentalsFor, valueEstimate } from '../src/rental.js';

const property = { ejendom: 'Udl', type: 'udlejning', koebspris: '1000000', koebsdato: '2021-05-01', prisomraade: 'X', areal_m2: '48' };
const book = {
  properties: [property, { ejendom: 'Hjem', type: 'hjem' }],
  owners: [{ ejendom: 'Udl', ejer: 'A', andel: '1', fra: '2021-05-01', til: null }],
  priceIndex: [
    { omraade: 'X', kvartal: '2021-01-01', kr_m2: '40000' },
    { omraade: 'X', kvartal: '2021-04-01', kr_m2: '50000' },
    { omraade: 'X', kvartal: '2024-04-01', kr_m2: '60000' },
  ],
  leases: [
    { id: 'a', ejendom: 'Udl', start_dato: '2021-05-17', slut_dato: '2022-05-16', regulering: 'ingen' },
    { id: 'b', ejendom: 'Udl', start_dato: '2022-05-17', slut_dato: null, regulering: 'nettoprisindeks', regulering_maaned: 5, indeks_maaned: 3, foerste_regulering: '2023-05-01', opsigelse_mdr: 3 },
  ],
  rent: [
    { lejemaal_id: 'a', gaelder_fra: '2021-05-17', beloeb_md: '9000' },
    { lejemaal_id: 'b', gaelder_fra: '2022-05-17', beloeb_md: '9500' },
    { lejemaal_id: 'b', gaelder_fra: '2023-05-01', beloeb_md: '9700' },
    { lejemaal_id: 'b', gaelder_fra: '2024-05-01', beloeb_md: '10000' },
  ],
  aconto: [
    { lejemaal_id: 'b', type: 'varme', gaelder_fra: '2022-05-17', beloeb_md: '300' },
    { lejemaal_id: 'b', type: 'vand', gaelder_fra: '2022-05-17', beloeb_md: '200' },
  ],
  deposit: [
    { lejemaal_id: 'a', dato: '2021-05-01', beloeb: '27000' },
    { lejemaal_id: 'a', dato: '2022-05-13', beloeb: '-27000' },
    { lejemaal_id: 'b', dato: '2022-03-25', beloeb: '30000' },
  ],
  prepaid: [{ lejemaal_id: 'b', dato: '2022-03-25', beloeb: '9500' }],
  registration: [{ ejendom: 'Udl', dokument: 'skøde', grundlag: '1000000', fast_afgift: '1000', sats: '0.6', variabel_afgift: '6000' }],
  lawyer: [{ ejendom: 'Udl', beloeb: '4000', ydelse: 'Køb' }],
  fees: [{ ejendom: 'Udl', gebyr: 'Ejerskiftegebyr', beloeb: '2000', fradrag_ved_salg: true }],
  refunds: [{ ejendom: 'Udl', beloeb: '500.50' }],
  improvements: [],
  taxScheme: [{ ejendom: 'Udl', gaelder_fra: '2021-05-01', ordning: 'VSO' }],
  npi: [],
};

test('quarterOf', () => {
  assert.equal(quarterOf('2021-05-01'), '2021-04-01');
  assert.equal(quarterOf('2026-12-31'), '2026-10-01');
});

test('value from the area index: koebspris × latest ÷ takeover quarter', () => {
  const e = valueEstimate(property, book.priceIndex);
  assert.equal(e.base.kvartal, '2021-04-01');
  assert.equal(e.value, Math.round((1000000 * 60000) / 50000));
});

test('the lease in force, deposit and prepaid held, next regulation', () => {
  const s = rentalSummary(property, book, new Date('2026-12-11T12:00:00Z'));
  assert.equal(s.current.lease.id, 'b');
  assert.equal(s.current.rent, 10000);
  assert.equal(s.current.monthly, 10000 + 500);
  assert.equal(s.current.deposit, 30000);
  assert.equal(s.current.prepaid, 9500);
  assert.equal(s.current.regulation, '2027-05-01');
  assert.equal(s.current.regulated, null); // no index yet
  assert.equal(s.leases[1].deposit, 0);
  assert.equal(s.scheme, 'VSO');
  assert.ok(Math.abs(s.grossYieldPct - (10000 * 12 * 100) / s.value) < 1e-9);
});

test('next regulation respects the first one and the month', () => {
  const lease = book.leases[1];
  assert.equal(nextRegulation(lease, '2022-06-01'), '2023-05-01');
  assert.equal(nextRegulation(lease, '2026-04-30'), '2026-05-01');
  assert.equal(nextRegulation(lease, '2026-05-01'), '2027-05-01');
  assert.equal(nextRegulation(book.leases[0], '2021-06-01'), null);
});

test('regulated rent from the net price index of the index month', () => {
  const npi = [{ maaned: '2026-03-01', vaerdi: '100' }, { maaned: '2027-03-01', vaerdi: '102' }];
  const r = regulatedRent(10000, book.leases[1], '2027-05-01', npi);
  assert.equal(r.kr, Math.round(10000 * 1.02));
});

test('anskaffelsessum adds every cost line', () => {
  const c = purchaseCosts(property, book);
  assert.equal(c.total, 1000000 + 7000 + 4000 + 2000 + 500.5);
});

test('rentalsFor filters by owner', () => {
  assert.equal(rentalsFor(book, 'ALL').length, 1);
  assert.equal(rentalsFor(book, 'A').length, 1);
  assert.equal(rentalsFor(book, 'B').length, 0);
});

test('loans are split by property: the home pages only see the home loans', async () => {
  const { loadLoans, loanBook } = await import('../src/loanBook.js');
  const rows = {
    laan: [
      { id: 'h', navn: 'Home', hovedstol: '100000', udbetalt: '2020-01-01', foerste_termin: '2020-03-31', sidste_termin: '2049-12-31', terminer_pr_aar: 4 },
      { id: 'r', navn: 'Rental', ejendom: 'Udl', hovedstol: '50000', udbetalt: '2020-01-01', foerste_termin: '2020-01-31', sidste_termin: '2027-12-31', terminer_pr_aar: 12 },
    ],
  };
  const q = (table) => {
    const res = { data: rows[table] || [], error: null };
    const chain = { select: () => chain, order: () => chain, or: () => chain, in: () => chain, then: (f, r) => Promise.resolve(res).then(f, r) };
    return chain;
  };
  await loadLoans({ from: q });
  assert.deepEqual(loanBook.loans.map((l) => l.id), ['h']);
  assert.deepEqual(loanBook.rentalLoans.map((l) => l.id), ['r']);
  assert.equal(loanBook.rentalLoans[0].ejendom, 'Udl');
});

test('rental debt: friværdi and belåningsgrad from the loans', async () => {
  const { rentalDebt } = await import('../src/rentalView.js');
  const loan = { id: 'x', name: 'L', principal: 40000, payoutDate: '2030-01-01', firstTermEnd: '2030-03-31', lastTermEnd: '2059-12-31', termsPerYear: 4, type: 'annuitet', rates: [{ from: '2030-01-01', annualPct: 4, contributionPct: 0 }], paid: [] };
  const d = rentalDebt([loan], 100000, '2026-01-01'); // before the first term: the whole principal
  assert.equal(d.debt, 40000);
  assert.equal(d.equity, 60000);
  assert.equal(d.ltvPct, 40);
});
