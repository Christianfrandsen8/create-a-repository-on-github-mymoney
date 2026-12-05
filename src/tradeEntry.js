// Register a trade from the Plan's to-do list: one row in the transactions table
// (source 'manual'), so the platform views and the Plan pick it up like an imported trade.

import { INVESTMENT_ACCOUNTS } from './household.js';

const num = (v) => {
  const n = Number(String(v ?? '').replace(/\s/g, '').replace(',', '.'));
  return Number.isFinite(n) ? n : NaN;
};

/** Platform each person invests through (Janne: Saxo Bank, Christian: Nordnet). */
export function platformFor(owner) {
  const acc = INVESTMENT_ACCOUNTS.find((a) => a.owner === owner && a.id !== 'equateplus');
  return acc ? acc.platform : '';
}

/** The person's open accounts that can hold trades, the plan's kind first. */
export function accountChoices(accounts = [], owner, kind) {
  const wanted = kind === 'ask' ? 'ask' : 'depot';
  return accounts
    .filter((a) => a.owner === owner && !a.closed && ['ask', 'depot'].includes(a.account_type))
    .sort((a, b) => (a.account_type === wanted ? -1 : 0) - (b.account_type === wanted ? -1 : 0) || a.name.localeCompare(b.name));
}

/** The account to create when the person has none of that kind yet (e.g. Christian's Nordnet ASK). */
export function newAccountFor(owner, kind) {
  const ask = kind === 'ask';
  return { owner, platform: platformFor(owner), name: ask ? 'Aktiesparekonto' : 'Depot', account_type: ask ? 'ask' : 'depot', currency: 'DKK' };
}

/**
 * Checks the typed-in numbers. Returns { errors: [...], values } with numbers parsed
 * (Danish comma decimals allowed).
 */
export function checkTradeForm(form) {
  const errors = [];
  const values = {
    type: form.type === 'sell' ? 'sell' : 'buy',
    date: String(form.date || ''),
    name: String(form.name || '').trim(),
    isin: String(form.isin || '').trim().toUpperCase(),
    symbol: String(form.symbol || '').trim(),
    quantity: num(form.quantity),
    price: form.price === '' || form.price == null ? null : num(form.price),
    priceCurrency: String(form.priceCurrency || '').trim().toUpperCase() || null,
    amount: num(form.amount),
    fees: form.fees === '' || form.fees == null ? 0 : num(form.fees),
    assetType: String(form.assetType || '').trim() || null,
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.push('Choose the trade date.');
  if (!values.name && !values.isin) errors.push('Enter the name or ISIN.');
  if (values.isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(values.isin)) errors.push('The ISIN should be 12 characters, e.g. IE00B53SZB19.');
  if (!(values.quantity > 0)) errors.push('Enter the number of shares.');
  if (!(values.amount > 0)) errors.push('Enter the total in DKK, costs included.');
  if (values.price != null && !(values.price > 0)) errors.push('The price must be above 0, or left empty.');
  if (!(values.fees >= 0)) errors.push('Costs must be 0 or more.');
  if (values.priceCurrency && !/^[A-Z]{3}$/.test(values.priceCurrency)) errors.push('Currency is three letters, e.g. EUR.');
  if (values.fees > values.amount) errors.push('Costs cannot be more than the total.');
  return { errors, values };
}

/**
 * The transactions row, following the table's sign rule: amount is cash in (+) or out (−) of
 * the account in DKK with costs included (buy −, sell +); quantity and fees are positive.
 */
export function buildTradeRow(values, account) {
  const amount = Math.abs(values.amount);
  return {
    source: 'manual',
    account_id: account.id,
    platform: account.platform,
    owner: account.owner,
    account: account.name,
    trade_date: values.date,
    settle_date: values.date,
    type: values.type,
    security_name: values.name || values.isin,
    symbol: values.symbol || null,
    isin: values.isin || null,
    quantity: Math.abs(values.quantity),
    price: values.price,
    price_currency: values.priceCurrency,
    amount: values.type === 'buy' ? -amount : amount,
    currency: 'DKK',
    fees: Math.abs(values.fees || 0),
    asset_type: values.assetType,
    description: 'Added in MyMoney from the Plan',
  };
}

export async function loadAccounts(sb) {
  const { data, error } = await sb.from('accounts').select('*').order('created_at', { ascending: true });
  if (error) throw new Error(error.message);
  return data || [];
}

export async function createAccount(sb, account) {
  const { data, error } = await sb.from('accounts').insert(account).select().single();
  if (error) throw new Error(error.message);
  return data;
}

export async function saveTrade(sb, row) {
  const { error } = await sb.from('transactions').insert(row);
  if (error) throw new Error(error.message);
}
