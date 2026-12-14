import test from 'node:test';
import assert from 'node:assert/strict';
import { RENTAL_PAGES, rentalBusinessHtml, rentalKeyFigures, rentalPageOf } from '../src/rentalBusinessView.js';

const result = (name, amount, est = false) => [{ owner: 'A', rentals: [{ ejendom: name, result: { amount, est } }] }];

test('key figures: the last three years with postings or a VSO result, cash and VSO side by side', () => {
  const cash = [
    { year: 2022, rent: 1, drift: 1, afterLoan: 1, result: 1 },
    { year: 2024, rent: 100, drift: 80, afterLoan: 20, result: 50 },
    { year: 2025, rent: 120, drift: 90, afterLoan: 30, result: 60 },
  ];
  const vso = (y) => (y === 2025 ? result('R', 70) : y === 2026 ? result('R', 40, true) : y === 2023 ? result('Other', 5) : []);
  const rows = rentalKeyFigures('R', cash, vso, 2026);
  assert.deepEqual(rows.map((r) => r.year), [2024, 2025, 2026]);
  assert.equal(rows[0].vso, null);
  assert.deepEqual(rows[1], { year: 2025, rent: 120, afterLoan: 30, result: 60, vso: { amount: 70, est: false }, check: null });
  assert.deepEqual(rows[2], { year: 2026, rent: null, afterLoan: null, result: null, vso: { amount: 40, est: true }, check: null });
});

test('the page shown: a known page, else the overview', () => {
  assert.equal(rentalPageOf({ rentalPage: 'loans' }), 'loans');
  assert.equal(rentalPageOf({ rentalPage: 'nope' }), 'overview');
  assert.equal(rentalPageOf({}), 'overview');
  assert.deepEqual(RENTAL_PAGES.map(([id]) => id), ['overview', 'report', 'check', 'loans', 'lease']);
  // The merged pages' old ids open the page that holds them now.
  assert.equal(rentalPageOf({ rentalPage: 'tax' }), 'report');
  assert.equal(rentalPageOf({ rentalPage: 'cash' }), 'check');
  assert.equal(rentalPageOf({ rentalPage: 'value' }), 'loans');
});

test('every page renders with the page menu, and the overview links to its deep dives', () => {
  const property = { ejendom: 'R', type: 'udlejning', koebspris: '1000000', koebsdato: '2021-05-01', prisomraade: 'X' };
  const book = {
    ready: true,
    properties: [property],
    owners: [{ ejendom: 'R', ejer: 'A', andel: '1', fra: '2021-05-01', til: null }],
    priceIndex: [
      { omraade: 'X', kvartal: '2021-04-01', kr_m2: '50000' },
      { omraade: 'X', kvartal: '2024-04-01', kr_m2: '60000' },
    ],
    leases: [{ id: 'b', ejendom: 'R', start_dato: '2022-05-17', slut_dato: null, regulering: 'ingen' }],
    rent: [{ lejemaal_id: 'b', gaelder_fra: '2022-05-17', beloeb_md: '9500' }],
    aconto: [],
    deposit: [{ lejemaal_id: 'b', dato: '2022-03-25', beloeb: '30000' }],
    prepaid: [],
    taxScheme: [],
    accounts: [],
  };
  const today = new Date('2026-06-15T12:00:00Z');
  for (const [id] of RENTAL_PAGES) {
    const html = rentalBusinessHtml(property, { book, state: { rentalPage: id }, today });
    assert.match(html, /<details class="rb-pick">/);
    assert.match(html, new RegExp(`rb-pick-row active" data-subview="rentalpage:${id}"`));
    assert.equal((html.match(/rb-pick-row/g) || []).length, RENTAL_PAGES.length);
    // A swipe goes to the neighbouring pages; none before the first or after the last.
    const i = RENTAL_PAGES.findIndex(([p]) => p === id);
    const near = (j) => (RENTAL_PAGES[j] ? RENTAL_PAGES[j][0] : '');
    assert.match(html, new RegExp(`data-rental-swipe="${near(i - 1)}\\|${near(i + 1)}"`));
  }
  const overview = rentalBusinessHtml(property, { book, state: {}, today });
  assert.match(overview, /data-subview="rentalpage:lease">Depositum/);
  assert.match(overview, /data-subview="rentalpage:loans">Anskaffelsessum/);
  assert.match(overview, /1,200,000/);
});

test('Faktisk mod forventet: each line opens to a chart per month and its postings', async () => {
  const { rentalCashBook } = await import('../src/rentalCashBook.js');
  const property = { ejendom: 'R', type: 'udlejning', koebspris: '1000000', koebsdato: '2021-05-01', prisomraade: 'X' };
  const book = {
    ready: true, properties: [property], owners: [], priceIndex: [],
    leases: [{ id: 'b', ejendom: 'R', start_dato: '2022-05-01', slut_dato: null, regulering: 'ingen' }],
    rent: [{ lejemaal_id: 'b', gaelder_fra: '2022-05-01', beloeb_md: '1000' }],
    aconto: [], deposit: [], prepaid: [], taxScheme: [], accounts: [],
  };
  Object.assign(rentalCashBook, {
    ready: true,
    accounts: [{ ejendom: 'R', konto: 'K' }],
    postings: [
      { konto_nummer: 'K', dato: '2026-01-02', tekst: 'Leje', beloeb: '1000', noegle: 'a' },
      { konto_nummer: 'K', dato: '2026-02-02', tekst: 'Leje', beloeb: '1000', noegle: 'b' },
    ],
    picks: [], loanPayments: [], loans: [],
  });
  const html = rentalBusinessHtml(property, { book, state: { rentalPage: 'check', rentalCheckYear: 2026 }, today: new Date('2026-03-15T12:00:00Z') });
  Object.assign(rentalCashBook, { ready: false, accounts: [], postings: [] });
  assert.match(html, /sc-tx-chart/);
  assert.match(html, /pair-chart/); // rent: forventet and faktisk side by side
  assert.match(html, /2 posteringer/);
  // Each posting can be given another category, as on Pengestrøm og posteringer.
  assert.match(html, /sc-tx-editable/);
  assert.match(html, /data-rental-cat/);
});
