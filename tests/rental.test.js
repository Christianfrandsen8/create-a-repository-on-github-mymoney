import test from 'node:test';
import assert from 'node:assert/strict';
import { costLines, inForce, nextRegulation, quarterStart, rentalModel, rentalNameFor, valueEstimate } from '../src/rental.js';

const E = 'Rental A';
const L1 = 'lease-2023';
const L2 = 'lease-2024';
const book = {
  properties: [{ ejendom: E, type: 'udlejning', koebspris: 2000000, koebsdato: '2023-05-01', areal_m2: 48, prisomraade: '2100 København Ø' }],
  owners: [{ ejendom: E, ejer: 'Janne', andel: 1, fra: '2023-05-01', til: null }],
  taxScheme: [{ ejendom: E, gaelder_fra: '2023-05-01', ordning: 'VSO' }],
  accounts: [{ ejendom: E, konto: '0000 1234567', fra: '2023-04-26', til: null }],
  tinglysning: [{ ejendom: E, dokument: 'skøde', dato: '2023-04-26', grundlag: 2000000, fast_afgift: 1850, sats: 0.6, variabel_afgift: 12000 }],
  advokat: [{ ejendom: E, dato: '2023-04-26', beloeb: 4688, ydelse: 'Køb' }],
  gebyr: [
    { ejendom: E, gebyr: 'Dokumentgebyr, variabelt lån', beloeb: 1500 },
    { ejendom: E, gebyr: 'Dokumentgebyr, fastlån', beloeb: 1500 },
    { ejendom: E, gebyr: 'Ejerskiftegebyr', beloeb: 2500 },
  ],
  refusion: [{ ejendom: E, dato: '2023-05-16', beloeb: 500 }],
  forbedring: [],
  leases: [
    { id: L1, ejendom: E, lejere: 'A', start_dato: '2023-05-17', slut_dato: '2024-05-16', regulering: 'ingen' },
    { id: L2, ejendom: E, lejere: 'B', start_dato: '2024-05-17', slut_dato: null, regulering: 'nettoprisindeks', regulering_maaned: 5, indeks_maaned: 3, foerste_regulering: '2025-05-01', opsigelse_mdr: 3 },
  ],
  husleje: [
    { lejemaal_id: L1, gaelder_fra: '2023-05-17', beloeb_md: 10000 },
    { lejemaal_id: L2, gaelder_fra: '2024-05-17', beloeb_md: 10200 },
    { lejemaal_id: L2, gaelder_fra: '2025-05-01', beloeb_md: 10400 },
    { lejemaal_id: L2, gaelder_fra: '2026-05-01', beloeb_md: 10550 },
  ],
  aconto: [
    { lejemaal_id: L2, type: 'varme', gaelder_fra: '2024-05-17', beloeb_md: 300 },
    { lejemaal_id: L2, type: 'vand', gaelder_fra: '2024-05-17', beloeb_md: 200 },
  ],
  depositum: [
    { lejemaal_id: L1, dato: '2023-05-01', beloeb: 30000 },
    { lejemaal_id: L1, dato: '2024-05-13', beloeb: -29500 },
    { lejemaal_id: L1, dato: '2024-05-13', beloeb: -500 },
    { lejemaal_id: L2, dato: '2024-03-25', beloeb: 30600 },
  ],
  forudbetalt: [
    { lejemaal_id: L1, dato: '2023-05-01', beloeb: 10000 },
    { lejemaal_id: L1, dato: '2024-05-13', beloeb: -10000 },
    { lejemaal_id: L2, dato: '2024-03-25', beloeb: 10200 },
  ],
  priceIndex: [
    { omraade: '2100 København Ø', kvartal: '2023-01-01', kr_m2: 52945 },
    { omraade: '2100 København Ø', kvartal: '2023-04-01', kr_m2: 55040 },
    { omraade: '2100 København Ø', kvartal: '2026-04-01', kr_m2: 84400 },
    { omraade: '2200 København N', kvartal: '2026-04-01', kr_m2: 99999 },
  ],
};

test('quarterStart maps a date to its quarter', () => {
  assert.equal(quarterStart('2023-05-01'), '2023-04-01');
  assert.equal(quarterStart('2026-12-11'), '2026-10-01');
  assert.equal(quarterStart('2024-01-31'), '2024-01-01');
});

test('inForce takes the latest row on or before the day', () => {
  const rows = book.husleje.filter((r) => r.lejemaal_id === L2);
  assert.equal(inForce(rows, '2026-04-30').beloeb_md, 10400);
  assert.equal(inForce(rows, '2026-05-01').beloeb_md, 10550);
  assert.equal(inForce(rows, '2024-01-01'), null);
});

test('value follows the area m² price from the takeover quarter', () => {
  const v = valueEstimate(book.properties[0], book.priceIndex);
  assert.equal(v.at.krM2, 55040);
  assert.equal(v.latest.krM2, 84400);
  assert.equal(v.value, 3067000);
  assert.ok(Math.abs(v.change - 0.5334) < 0.0001);
});

test('purchase costs add up, and the deed fee checks out', () => {
  const c = costLines(E, book);
  assert.equal(c.purchase, 13850 + 4688 + 1500 + 1500 + 2500 + 500);
  const deed = c.lines.find((l) => l.group === 'Tinglysning');
  assert.equal(deed.amount, 13850);
  assert.equal(deed.check, true);
});

test('next regulation: each 1 May, not before the first one', () => {
  const lease = book.leases[1];
  assert.equal(nextRegulation(lease, '2026-12-11'), '2027-05-01');
  assert.equal(nextRegulation(lease, '2027-05-01'), '2027-05-01');
  assert.equal(nextRegulation(lease, '2024-06-01'), '2025-05-01');
  assert.equal(nextRegulation(book.leases[0], '2023-06-01'), null);
});

test('rentalModel: the current lease with rent, aconto and what is held', () => {
  const m = rentalModel(E, book, '2026-12-11');
  assert.equal(m.current.lease.id, L2);
  assert.equal(m.current.rent, 10550);
  assert.deepEqual(m.current.aconto, { varme: 300, vand: 200 });
  assert.equal(m.current.total, 11050);
  assert.equal(m.current.deposit, 30600);
  assert.equal(m.current.prepaid, 10200);
  assert.equal(m.leases.find((l) => l.lease.id === L1).deposit, 0);
  assert.equal(m.taxScheme, 'VSO');
  assert.equal(m.account, '0000 1234567');
  assert.deepEqual(m.owners, [{ owner: 'Janne', share: 1 }]);
  assert.equal(m.acquisition, 2024538);
  assert.equal(rentalModel('Nowhere', book), null);
});

test('rentalNameFor: own field first, else the one rental row for Østerbro', () => {
  const rows = [{ ejendom: E }];
  assert.equal(rentalNameFor({ id: 'osterbro', kind: 'rental' }, rows), E);
  assert.equal(rentalNameFor({ id: 'sydhavnen', kind: 'rental' }, rows), null);
  assert.equal(rentalNameFor({ id: 'sydhavnen', kind: 'rental', ejendom: E }, rows), E);
  assert.equal(rentalNameFor({ id: 'osterbro', kind: 'rental' }, [...rows, { ejendom: 'Rental B' }]), null);
  assert.equal(rentalNameFor({ id: 'home', kind: 'home' }, rows), null);
});
