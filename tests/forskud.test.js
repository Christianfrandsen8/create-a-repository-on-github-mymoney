import test from 'node:test';
import assert from 'node:assert/strict';
import { forskudFields, forskudMatches, forskudRows, wageForYear, withLastYear } from '../src/forskud.js';
import { salaryContribution, salaryFor } from '../src/demantTransactions.js';

// The figures of a cell, without its parts and sources (checked on their own).
const core = (c) => c && Object.fromEntries(Object.entries(c).filter(([k]) => !['parts', 'lastParts', 'skatFrom'].includes(k)));

test('wageForYear: each month the gross salary minus the §7P purchase', () => {
  const salaries = [
    { validFrom: '2026-01-01', grossSalary: 60000, contributionPct: 10 },
    { validFrom: '2027-04-01', grossSalary: 62000, contributionPct: 10 },
  ];
  const w = wageForYear(salaries, 2027, { salaryFor, contribution: salaryContribution });
  assert.equal(w, 3 * 54000 + 9 * 55800);
  assert.equal(wageForYear([], 2027, { salaryFor, contribution: salaryContribution }), null);
});

test('forskudRows: fields per person, estimates and the saved forskudsopgørelse', () => {
  const rows = forskudRows({
    people: ['Janne', 'Christian'],
    year: 2027,
    wages: { Janne: { amount: 650000, est: true } },
    mortgage: { people: [{ owner: 'Janne', cost: 140000.4 }, { owner: 'Christian', cost: 140000.4 }] },
    shares: [
      {
        owner: 'Janne',
        sources: [
          { label: 'Demant', rows: [{ label: 'Demant sale', amount: 30000 }] },
          { label: 'Saxo', rows: [{ label: 'Shares sold', amount: -2000 }, { label: 'ETFs and funds', amount: 12000 }, { label: 'Dividends', amount: 800 }] },
        ],
      },
    ],
    sharesYear: 2026,
    rentals: [{ owner: 'Christian', income: 20000 }],
    rentalsYear: 2026,
    propertyTax: {
      Janne: { lines: [{ via: 'loen', post: 'Grundskyld', amount: 3000, calculated: true }, { via: 'billet', post: 'Rottebekæmpelse', amount: 50 }] },
    },
    skat: [
      { person: 'Christian', aar: 2027, rubrik: '41', vaerdi: -139800, kilde_type: 'forskudsopgørelse' },
      { person: 'Janne', aar: 2027, rubrik: '41', vaerdi: -100000, kilde_type: 'forskudsopgørelse' },
      { person: 'Janne', aar: 2026, rubrik: '11', vaerdi: 1, kilde_type: 'forskudsopgørelse' },
    ],
  });
  const by = Object.fromEntries(rows.map((r) => [r.felt || r.post, r]));
  assert.deepEqual(core(by['201'].cells.Janne), { amount: 650000, est: true, skat: null });
  assert.equal(by['201'].cells.Christian, undefined);
  assert.equal(by['483'].cells.Janne.amount, 140000);
  assert.equal(by['483'].cells.Janne.skat, 100000);
  assert.ok(forskudMatches(by['483'].cells.Christian.amount, by['483'].cells.Christian.skat));
  assert.ok(!forskudMatches(by['483'].cells.Janne.amount, by['483'].cells.Janne.skat));
  assert.deepEqual(core(by['502'].cells.Janne), { amount: 28000, est: true, skat: null });
  assert.equal(by['345'].cells.Janne.amount, 12000);
  assert.equal(by['501'].cells.Janne.amount, 800);
  assert.equal(by['218'].cells.Christian.amount, 20000);
  assert.deepEqual(core(by.Grundskyld.cells.Janne), { amount: 3000, est: true, skat: null });
  assert.equal(by['Ejendomsværdiskat'], undefined);
});

test('forskudRows: the TastSelv fields are always there; typed figures are what SKAT says', () => {
  const rows = forskudRows({ people: ['Christian'], year: 2027, typed: { Christian: { 417: 47232, 483: 120869 } }, mortgage: { people: [{ owner: 'Christian', cost: 163593 }] } });
  assert.deepEqual(rows.map((r) => r.felt), ['201', '347', '483', '417', '429', '221', '435', '237', '488']);
  const by = Object.fromEntries(rows.map((r) => [r.felt, r]));
  assert.deepEqual(core(by['417'].cells.Christian), { amount: null, est: false, skat: 47232 });
  assert.deepEqual(core(by['483'].cells.Christian), { amount: 163593, est: false, skat: 120869 });
  assert.equal(by['221'].cells.Christian, undefined);
  assert.deepEqual(by['221'].always, ['Christian']);
});

test('withLastYear: last year beside the suggestion; a field without an app figure takes it', () => {
  const year = forskudRows({ people: ['Christian'], year: 2027, mortgage: { people: [{ owner: 'Christian', cost: 163593 }] }, typed: { Christian: { 429: 0 } } });
  const last = forskudRows({ people: ['Christian'], year: 2026, mortgage: { people: [{ owner: 'Christian', cost: 120500 }] }, kilde: 'årsopgørelse', skat: [{ person: 'Christian', aar: 2026, rubrik: '51', vaerdi: -46000, kilde_type: 'årsopgørelse' }] });
  const older = forskudRows({ people: ['Christian'], year: 2025, kilde: 'årsopgørelse', skat: [{ person: 'Christian', aar: 2025, rubrik: '11', vaerdi: 1400000, kilde_type: 'årsopgørelse' }] });
  const rows = withLastYear(year, last, 2026, older, 2025);
  const by = Object.fromEntries(rows.map((r) => [r.felt, r.cells.Christian]));
  assert.deepEqual(core(by['483']), { amount: 163593, est: false, skat: null, last: 120500, lastYear: 2026 });
  assert.deepEqual(core(by['417']), { amount: 46000, est: true, skat: null, last: 46000, lastYear: 2026 });
  assert.deepEqual(core(by['201']), { amount: 1400000, est: true, skat: null, last: 1400000, lastYear: 2025 });
  assert.deepEqual(core(by['429']), { amount: null, est: false, skat: 0 });
});

test('forskud parts: each figure says where it comes from', () => {
  const rows = forskudRows({
    people: ['Christian'],
    year: 2027,
    wages: { Christian: { amount: 1400000, parts: [{ label: 'Månedsløn 12 × 100.000', amount: 1200000 }, { label: 'Bonus', amount: 200000 }] } },
    skat: [{ person: 'Christian', aar: 2027, rubrik: '41', vaerdi: -120869, kilde_type: 'forskudsopgørelse' }],
    mortgage: { people: [{ owner: 'Christian', cost: 163590, parts: [{ label: 'Lån: rente', amount: 140000 }, { label: 'Lån: bidrag', amount: 23590 }] }] },
  });
  const by = Object.fromEntries(rows.map((r) => [r.felt, r.cells.Christian]));
  assert.deepEqual(by['201'].parts.map((x) => x.amount), [1200000, 200000]);
  assert.equal(by['483'].parts.length, 2);
  assert.equal(by['483'].skatFrom, 'Forskudsopgørelse 2027, rubrik 41');
  const last = forskudRows({ people: ['Christian'], year: 2026, kilde: 'årsopgørelse', keepAll: true, skat: [{ person: 'Christian', aar: 2026, rubrik: '51', vaerdi: -46000, kilde_type: 'årsopgørelse' }] });
  const merged = withLastYear(forskudRows({ people: ['Christian'], year: 2027, keepAll: true }), last, 2026);
  const c = merged.find((r) => r.felt === '417').cells.Christian;
  assert.deepEqual(c.parts, [{ label: 'Som 2026', amount: 46000 }]);
  assert.deepEqual(c.lastParts, [{ label: 'Årsopgørelse 2026, rubrik 51', amount: 46000 }]);
});

test('forskudFields: fields added on the card come after the built-in ones, always shown', () => {
  const fields = forskudFields([{ felt: '460', post: 'Håndværkerfradrag' }, { felt: '483', post: 'dublet' }, { felt: 'x' }]);
  const own = fields.filter((f) => f.custom);
  assert.deepEqual(own.map((f) => [f.felt, f.post, f.always]), [['460', 'Håndværkerfradrag', true]]);
  const rows = forskudRows({ people: ['Janne'], year: 2027, fields, typed: { Janne: { 460: 12000 } } });
  assert.equal(rows.find((r) => r.felt === '460').cells.Janne.skat, 12000);
});

test('benefitParts: Janne’s fri telefon counts in felt 201 from 2026', async () => {
  const { benefitParts } = await import('../src/forskud.js');
  assert.deepEqual(benefitParts('Janne', 2026), [{ label: 'Fri telefon m.m., 12 mdr.', amount: 3500 }]);
  assert.deepEqual(benefitParts('Janne', 2026, 11), [{ label: 'Fri telefon m.m., 11 mdr.', amount: 3208 }]);
  assert.deepEqual(benefitParts('Janne', 2025), []);
  assert.deepEqual(benefitParts('Christian', 2026), []);
});
