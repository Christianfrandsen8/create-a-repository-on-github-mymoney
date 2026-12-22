import test from 'node:test';
import assert from 'node:assert/strict';
import { accountChoices, buildTradeRow, buildTradeUpdate, checkTradeForm, newAccountFor, platformFor, tradeFormValues, updateTrade } from '../src/tradeEntry.js';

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

test('numbers: thousands marks are read, an unclear share count or price is refused', () => {
  const form = (over) => checkTradeForm({ type: 'sell', date: '2026-12-22', name: 'X', quantity: '100', amount: '9500', ...over });
  for (const amount of ['223.000,00', '223,000.00', '223.000', '223,000', '223 000', '223000']) assert.equal(form({ amount }).values.amount, 223000, amount);
  assert.equal(form({ amount: '1.223.000' }).values.amount, 1223000);
  assert.equal(form({ amount: '9500,5' }).values.amount, 9500.5);
  assert.equal(form({ price: '2.230,00' }).values.price, 2230);
  assert.equal(form({ price: '0.123' }).values.price, 0.123);
  assert.equal(form({ quantity: '1,234' }).values.quantity, 1.234);
  assert.match(form({ price: '2.230' }).errors.join(), /Price: leave out/);
  assert.match(form({ quantity: '1.000' }).errors.join(), /shares: leave out/);
  assert.equal(form({ amount: '12abc' }).errors.length, 1);
});

test('editing: the stored trade fills the form and only the shown columns change', async () => {
  const row = { id: 7, type: 'sell', trade_date: '2026-12-22', settle_date: '2026-12-24', security_name: 'Test KK', isin: null, symbol: '1234:xtks', quantity: 100, price: 2230.125, price_currency: 'JPY', amount: 223, fees: 0 };
  const form = tradeFormValues(row);
  assert.equal(form.price, '2230,125');
  const same = checkTradeForm(form);
  assert.deepEqual(same.errors, []);
  assert.equal(same.values.price, 2230.125);
  const { values } = checkTradeForm({ ...form, amount: '9500', fees: '60' });
  const changes = buildTradeUpdate(values, accounts[1], row);
  assert.equal(changes.amount, 9500);
  assert.equal(changes.fees, 60);
  for (const key of ['source', 'description', 'asset_type', 'settle_date']) assert.ok(!(key in changes), key);
  assert.equal(buildTradeUpdate({ ...values, date: '2026-12-21' }, accounts[1], row).settle_date, '2026-12-21');

  const calls = [];
  const db = (data) => {
    const q = { update: (c) => (calls.push(['update', c]), q), eq: (...a) => (calls.push(a), q), select: async () => ({ data, error: null }) };
    return { from: () => q };
  };
  await updateTrade(db([{ id: 7 }]), 7, changes);
  assert.deepEqual(calls.slice(1), [['id', 7], ['source', 'manual']]);
  await assert.rejects(updateTrade(db([]), 7, changes), /not found/);
});
