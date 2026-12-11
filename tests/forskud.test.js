import test from 'node:test';
import assert from 'node:assert/strict';
import { forskudMatches, forskudRows, wageForYear } from '../src/forskud.js';
import { salaryContribution, salaryFor } from '../src/demantTransactions.js';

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
  assert.deepEqual(by['201'].cells.Janne, { amount: 650000, est: true, skat: null });
  assert.equal(by['201'].cells.Christian, undefined);
  assert.equal(by['483'].cells.Janne.amount, 140000);
  assert.equal(by['483'].cells.Janne.skat, 100000);
  assert.ok(forskudMatches(by['483'].cells.Christian.amount, by['483'].cells.Christian.skat));
  assert.ok(!forskudMatches(by['483'].cells.Janne.amount, by['483'].cells.Janne.skat));
  assert.deepEqual(by['502'].cells.Janne, { amount: 28000, est: true, skat: null });
  assert.equal(by['345'].cells.Janne.amount, 12000);
  assert.equal(by['501'].cells.Janne.amount, 800);
  assert.equal(by['218'].cells.Christian.amount, 20000);
  assert.deepEqual(by.Grundskyld.cells.Janne, { amount: 3000, est: true, skat: null });
  assert.equal(by['Ejendomsværdiskat'], undefined);
});
