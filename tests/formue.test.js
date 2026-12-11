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

test('Formue: the joint Jyske savings count 50/50 until other balances are typed', () => {
  const household = { properties: [], pensions: [] };
  const f = formueRows(household, {}, []);
  assert.equal(f.Total.savings, 140000);
  assert.equal(f.Janne.savings, 70000);
  assert.equal(f.Christian.total, 70000);
  const typed = formueRows({ ...household, savings: [{ id: 'jyske-faelles', owner: 'Joint', balance: 150000 }, { id: 'x', owner: 'Janne', balance: 10000 }] }, {}, []);
  assert.equal(typed.Total.savings, 160000);
  assert.equal(typed.Janne.savings, 85000);
  assert.equal(typed.Christian.savings, 75000);
});
