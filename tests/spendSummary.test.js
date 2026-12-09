import test from 'node:test';
import assert from 'node:assert/strict';
import { plainPerMonth, spendSummary } from '../src/spendSummary.js';

const months = ['2026-09', '2026-10', '2026-11'];
const p = (dato, beloeb, owner = 'Joint') => ({ dato, beloeb, owner });
const post = (name, actual, budget, postings = [], extra = {}) => ({ post: name, label: name, actual, budget: { total: budget }, postings, lines: [], ...extra });

function model() {
  return {
    period: '12',
    table: {
      sections: [
        {
          id: '1A',
          allMonths: months,
          posts: [post('Ydelse', 12000, 12000, [], { loan: true }), post('Boligudgifter', 3000, 3200, [p('2026-10-05', -3000)]), post('El', 600, 500, [p('2026-11-02', -600)])],
          actual: 15600,
          budget: { total: 15700 },
        },
        { id: '1B', allMonths: months, posts: [post('Indkøb', 5000, 6000, [p('2026-09-03', -5000)])], actual: 5000, budget: { total: 6000 } },
      ],
    },
    priv: { sections: [{ id: '2A', allMonths: months, posts: [post('Telefon', 300, 300, [p('2026-11-01', -200, 'Janne')])], actualBy: { Janne: 200, Christian: 100 }, budget: { total: 300 } }] },
    unbudgeted: { actualBy: { Janne: 1000, Christian: 2000 } },
    rest: [p('2026-10-10', -900, 'Christian')],
    sharedOneOffs: [p('2026-10-01', -3000)],
    privateOneOffs: [p('2026-11-01', -1500, 'Janne')],
    privMonths: months,
    loans: [],
  };
}

test('Forbrug: groups split 50/50 for joint money, per person for private, one-offs apart', () => {
  const s = spendSummary(model());
  const by = Object.fromEntries(s.rows.map((r) => [r.id, r]));
  assert.equal(by.loan.total, 12000);
  assert.equal(by.loan.Janne, 6000);
  assert.equal(by.housing.budget, 3200);
  assert.equal(by.fixed.total, 600);
  assert.equal(by.food.Christian, 2500);
  assert.deepEqual([by.privBudget.Janne, by.privBudget.Christian], [200, 100]);
  assert.equal(by.privOther.total, 3000);
  assert.equal(by.privOther.budget, 0);
  assert.equal(s.total.total, 12000 + 3000 + 600 + 5000 + 300 + 3000);
  assert.equal(s.total.budget, 12000 + 3200 + 500 + 6000 + 300);
  // 3000 joint over 3 months = 1000 (500 each); Janne's 1500 over 3 months = 500.
  assert.deepEqual([s.oneOff.Janne, s.oneOff.Christian], [1000, 500]);
  assert.deepEqual(s.months, months);
  const oct = s.series.find((r) => r.month === '2026-10');
  assert.equal(oct.parts.housing, 3000);
  assert.equal(oct.parts.privOther, 900);
  assert.equal(oct.total, 3900);
});

test('plainPerMonth: as paid, outside the months left out', () => {
  assert.equal(plainPerMonth([p('2026-01-05', -100), p('2025-12-01', -999)], ['2026-01', '2026-02']), 50);
  assert.equal(plainPerMonth([], []), 0);
});
