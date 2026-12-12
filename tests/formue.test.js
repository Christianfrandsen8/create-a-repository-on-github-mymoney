import test from 'node:test';
import assert from 'node:assert/strict';
import { formueRows } from '../src/householdViews.js';

test('Formue: joint items split 50/50, friværdi = boligværdi − lån, pension left out', () => {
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
  assert.equal(f.Janne.pension, undefined);
  assert.equal(f.Janne.total, 300000 + 70000 + 2400000);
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

test('Formue: investments after the tax owed if all were sold today', async () => {
  const { liquidationTaxCore } = await import('../src/taxes.js');
  // Janne: 10,000 share income this year + 20,000 gain not taxed yet, limit 61,000 → 27 %;
  // the Demant shares (100,000, §7P full value) on top: 31,000 at 27 % + 69,000 at 42 %.
  const t = liquidationTaxCore({ income: { Janne: 10000 }, unrealised: { Janne: 20000, Christian: -5000 }, ask: { Janne: 1700 }, demantValue: 100000, threshold: 61000 });
  assert.equal(t.Janne, 30000 * 0.27 + 1700);
  assert.equal(t.Christian, 0);
  assert.equal(Math.round(t.Joint), Math.round(31000 * 0.27 + 69000 * 0.42));
  const f = formueRows({ properties: [], pensions: [], savings: [] }, { Joint: 100000, Janne: 50000 }, [], t);
  assert.equal(Math.round(f.Total.investments), Math.round(150000 - t.Janne - t.Joint));
  assert.equal(Math.round(f.Christian.investments), Math.round(50000 - t.Joint / 2));
});
