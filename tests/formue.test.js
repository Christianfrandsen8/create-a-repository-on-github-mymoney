import test from 'node:test';
import assert from 'node:assert/strict';
import { formueRows } from '../src/householdViews.js';

test('Formue: joint items split 50/50, friværdi = boligværdi − lån', () => {
  const household = {
    properties: [{ id: 'h', kind: 'home', owner: 'Joint', value: 12800000, loans: [] }],
    pensions: [{ id: 'p', owner: 'Janne', balance: 100000 }],
  };
  const f = formueRows(household, { Joint: 400000, Janne: 100000, Christian: 500000 }, [{ balance: 8000000 }]);
  assert.equal(f.Total.investments, 1000000);
  assert.equal(f.Janne.investments, 300000);
  assert.equal(f.Christian.investments, 700000);
  assert.equal(f.Total.equity, 4800000);
  assert.equal(f.Janne.equity, 2400000);
  assert.equal(f.Janne.pension, 100000);
  assert.equal(f.Total.total, f.Janne.total + f.Christian.total);
});
