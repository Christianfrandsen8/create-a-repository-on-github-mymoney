import test from 'node:test';
import assert from 'node:assert/strict';
import { accountChoices, buildTradeRow, checkTradeForm, newAccountFor, platformFor } from '../src/tradeEntry.js';

const accounts = [
  { id: 'a1', owner: 'Janne', platform: 'Saxo Bank', name: 'Hovedkonto', account_type: 'depot', closed: false },
  { id: 'a2', owner: 'Janne', platform: 'Saxo Bank', name: 'Aktiesparekonto', account_type: 'ask', closed: false },
  { id: 'a3', owner: 'Janne', platform: 'Saxo Bank', name: 'Old', account_type: 'depot', closed: true },
  { id: 'a4', owner: 'Joint', platform: 'EquatePlus', name: 'Demant', account_type: 'employee_shares', closed: false },
];

test('accounts: the plan kind first, closed and employee accounts left out', () => {
  assert.deepEqual(accountChoices(accounts, 'Janne', 'ask').map((a) => a.id), ['a2', 'a1']);
  assert.deepEqual(accountChoices(accounts, 'Janne', 'depot').map((a) => a.id), ['a1', 'a2']);
  assert.deepEqual(accountChoices(accounts, 'Christian', 'ask'), []);
  assert.equal(platformFor('Christian'), 'Nordnet');
  assert.deepEqual(newAccountFor('Christian', 'ask'), { owner: 'Christian', platform: 'Nordnet', name: 'Aktiesparekonto', account_type: 'ask', currency: 'DKK' });
});

test('the form: Danish decimals, required fields, sensible limits', () => {
  const ok = checkTradeForm({ type: 'buy', date: '2026-12-08', name: 'Test ETF', isin: 'ie00b53szb19', quantity: '12,5', price: '1.020,5'.replace('.', ''), priceCurrency: 'eur', amount: '9876,5', fees: '29' });
  assert.deepEqual(ok.errors, []);
  assert.equal(ok.values.quantity, 12.5);
  assert.equal(ok.values.isin, 'IE00B53SZB19');
  assert.equal(ok.values.priceCurrency, 'EUR');
  const bad = checkTradeForm({ type: 'buy', date: '', name: '', isin: 'XX', quantity: '0', amount: '', fees: '-1' });
  assert.equal(bad.errors.length, 5);
  assert.ok(checkTradeForm({ type: 'sell', date: '2026-12-08', name: 'X', quantity: '1', amount: '10', fees: '20' }).errors.some((e) => /more than the total/.test(e)));
});

test('the row follows the sign rule: buy negative, sell positive, fees positive', () => {
  const { values } = checkTradeForm({ type: 'buy', date: '2026-12-08', name: 'Test ETF', isin: 'IE00B53SZB19', quantity: '10', amount: '5000', fees: '29' });
  const buy = buildTradeRow(values, accounts[1]);
  assert.equal(buy.amount, -5000);
  assert.equal(buy.fees, 29);
  assert.equal(buy.quantity, 10);
  assert.equal(buy.source, 'manual');
  assert.equal(buy.account_id, 'a2');
  assert.equal(buy.owner, 'Janne');
  assert.equal(buy.account, 'Aktiesparekonto');
  const sell = buildTradeRow({ ...values, type: 'sell' }, accounts[0]);
  assert.equal(sell.amount, 5000);
  assert.equal(sell.type, 'sell');
});
