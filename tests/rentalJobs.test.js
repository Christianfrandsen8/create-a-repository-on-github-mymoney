import test from 'node:test';
import assert from 'node:assert/strict';
import { acontoPaid, loanStatementJob, regulationJob, rentalFormue, rentalJobs, settlementPeriods } from '../src/rentalJobs.js';
import { regulatedRent } from '../src/rental.js';
import { loanFromDb } from '../src/mortgage.js';
import { formueRows } from '../src/householdViews.js';
import { overviewTasks, operationsRows } from '../src/sharedCostsView.js';
import { rentalBook } from '../src/rentalBook.js';

// Made-up figures only.
const lease = {
  id: 'L1',
  ejendom: 'R',
  start_dato: '2024-05-17',
  slut_dato: null,
  regulering: 'nettoprisindeks',
  regulering_maaned: 5,
  indeks_maaned: 3,
  foerste_regulering: '2025-05-01',
  varmeregnskab_start: '2024-02-01',
};
const book = () => ({
  ready: true,
  properties: [{ ejendom: 'R', type: 'udlejning', koebspris: '2000000', koebsdato: '2023-05-01', prisomraade: 'Z' }],
  owners: [{ ejendom: 'R', ejer: 'Christian', andel: '1', fra: '2023-05-01', til: null }],
  priceIndex: [
    { omraade: 'Z', kvartal: '2023-04-01', kr_m2: '50000' },
    { omraade: 'Z', kvartal: '2026-04-01', kr_m2: '55000' },
  ],
  leases: [lease],
  rent: [
    { lejemaal_id: 'L1', gaelder_fra: '2024-05-17', beloeb_md: '9000' },
    { lejemaal_id: 'L1', gaelder_fra: '2026-05-01', beloeb_md: '10000' },
  ],
  aconto: [
    { lejemaal_id: 'L1', type: 'varme', gaelder_fra: '2024-05-17', beloeb_md: '310' },
    { lejemaal_id: 'L1', type: 'vand', gaelder_fra: '2024-05-17', beloeb_md: '200' },
  ],
  settlements: [],
  npi: [
    { basis: '2015=100', maaned: '2026-03-01', vaerdi: '120' },
    { basis: '2025=100', maaned: '2026-03-01', vaerdi: '100' },
    { basis: '2025=100', maaned: '2027-03-01', vaerdi: '102' },
  ],
});

test('NPI: never mixes bases; takes the newest base with both months', () => {
  const r = regulatedRent(10000, lease, '2027-05-01', book().npi);
  assert.equal(r.kr, 10200);
  assert.equal(r.index.basis, '2025=100');
  assert.equal(regulatedRent(10000, lease, '2027-05-01', [{ basis: '2015=100', maaned: '2026-03-01', vaerdi: '120' }, { basis: '2025=100', maaned: '2027-03-01', vaerdi: '102' }]), null);
});

test('NPI job: opens after the index month, deadline the day before, done once the new rent is saved', () => {
  const b = book();
  const before = regulationJob(lease, b, '2027-02-10');
  assert.equal(before.day, '2027-05-01');
  assert.equal(before.opens, '2027-04-01');
  assert.equal(before.open, false);
  const now = regulationJob(lease, b, '2027-04-12');
  assert.equal(now.open, true);
  assert.equal(now.deadline, '2027-04-30');
  assert.equal(now.rent, 10000);
  assert.equal(now.calc.kr, 10200);
  b.rent.push({ lejemaal_id: 'L1', gaelder_fra: '2027-05-01', beloeb_md: '10200' });
  const done = regulationJob(lease, b, '2027-04-20');
  assert.equal(done.done, true);
  assert.equal(done.open, false);
  // On the regulation day itself the job is still that day's.
  assert.equal(regulationJob(lease, b, '2027-05-01').day, '2027-05-01');
});

test('Heat/water: accounting years cut to the lease, deadline 4 months after the year', () => {
  const b = book();
  const p = settlementPeriods(lease, b, '2025-06-15');
  assert.equal(p.length, 2);
  assert.deepEqual([p[0].from, p[0].to, p[0].deadline], ['2024-05-17', '2025-01-31', '2025-05-31']);
  assert.deepEqual(p[0].types, ['vand', 'varme']);
  assert.equal(p[0].overdue, true);
  assert.equal(p[1].ended, false);
  b.settlements.push(
    { lejemaal_id: 'L1', type: 'varme', periode_fra: '2024-05-17', periode_til: '2025-01-31', sendt: '2025-05-20' },
    { lejemaal_id: 'L1', type: 'vand', periode_fra: '2024-05-17', periode_til: '2025-01-31', sendt: '2025-05-20' }
  );
  assert.equal(settlementPeriods(lease, b, '2025-06-15')[0].done, true);
  // 15 of May's 31 days, then June–January in full.
  assert.equal(acontoPaid(b.aconto, 'varme', '2024-05-17', '2025-01-31'), Math.round((310 * 15 / 31 + 310 * 8) * 100) / 100);
});

const loan = (paid) =>
  Object.assign(
    loanFromDb(
      { id: 'X', navn: 'Lån', ejer: 'Christian', hovedstol: '1000000', udbetalt: '2023-05-01', foerste_termin: '2023-06-30', sidste_termin: '2053-03-31', terminer_pr_aar: 4, laanetype: 'annuitet' },
      [{ laan_id: 'X', gaelder_fra: '2023-05-01', rentesats: '4', bidragssats: '0.5' }],
      paid ? [{ laan_id: 'X', termin: '2025-12-31', ydelse: '15000', rente: '9000', bidrag: '1100', afdrag: '4900', restgaeld: '900000' }] : []
    ),
    { ejendom: 'R' }
  );

test('Year-end loan statements: open 1.1–30.4, done once the last term of the year is paid', () => {
  const open = loanStatementJob([loan(false)], '2026-01-20');
  assert.equal(open.year, 2025);
  assert.equal(open.open, true);
  assert.equal(open.done, false);
  const done = loanStatementJob([loan(true)], '2026-01-20');
  assert.equal(done.done, true);
  assert.equal(done.loans[0].balance, 900000);
  assert.equal(loanStatementJob([loan(false)], '2026-06-01').open, false);
  assert.equal(loanStatementJob([], '2026-01-20'), null);
});

test('Rental jobs: tasks and yearly operations rows', () => {
  const { tasks, ops } = rentalJobs(book(), [loan(false)], '2027-04-12');
  assert.deepEqual(tasks.map((t) => t.goto).sort(), ['rentalLoanStatements', 'rentalRegulation', 'rentalSettlement']);
  assert.match(tasks.find((t) => t.goto === 'rentalRegulation').label, /10,200 kr fra 1\.5 senest 30\.4/);
  assert.equal(ops.length, 3);
  assert.ok(ops.every((o) => o.freq === 'Årligt' && o.target.includes('data-tab="rental" data-rental-view="R"')));
  const npi = ops.find((o) => o.label === 'NPI-regulering');
  assert.equal(npi.ok, false);
  assert.equal(npi.next, '2027-04-30');
});

test('Opgaver and operations carry the rental jobs', () => {
  Object.assign(rentalBook, book());
  try {
    const tasks = overviewTasks({ household: {} }, '2027-04-12').filter((t) => t.group === 'rental');
    assert.equal(tasks.length, 2);
    const ops = operationsRows({ household: {} }, '2027-04-12').filter((r) => r.freq === 'Årligt');
    assert.ok(ops.some((r) => r.label === 'Varmeregnskab'));
  } finally {
    rentalBook.ready = false;
  }
});

test('Formue: the rental value ≈ minus its loans for its owner', () => {
  const r = rentalFormue(book(), [loan(true)], '2026-01-20');
  assert.equal(r.length, 1);
  assert.equal(r[0].value, 2200000);
  assert.equal(r[0].debt, 900000);
  const f = formueRows({ properties: [], pensions: [], savings: [] }, {}, [], {}, r);
  assert.equal(f.Christian.rental, 1300000);
  assert.equal(f.Janne.rental, 0);
  assert.equal(f.Total.total, 1300000);
  // No value estimate: nothing counts, not even the loans.
  const none = book();
  none.priceIndex = [];
  assert.deepEqual(rentalFormue(none, [loan(true)], '2026-01-20'), []);
});
