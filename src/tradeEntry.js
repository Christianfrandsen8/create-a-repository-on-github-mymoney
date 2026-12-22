// Register a trade from the Plan's to-do list: one row in the transactions table
// (source 'manual'), so the platform views and the Plan pick it up like an imported trade.
// The same form corrects a trade typed in earlier (Edit in an account's Transactions).

import { INVESTMENT_ACCOUNTS } from './household.js';

/**
 * A typed number, the Danish or the English way: '223.000,50', '223,000.50', '223000,5'. With both
 * marks the last one is the decimal mark; a mark used more than once separates thousands.
 */
const num = (v) => {
  let s = String(v ?? '').replace(/\s/g, '');
  const mark = s.lastIndexOf(',') > s.lastIndexOf('.') ? ',' : '.';
  const other = mark === ',' ? '.' : ',';
  s = s.split(other).join('');
  const parts = s.split(mark);
  s = parts.length > 2 ? parts.join('') : parts.join('.');
  return /^-?(\d+\.?\d*|\.\d+)$/.test(s) ? Number(s) : NaN;
};

/** '2.230': one dot before three digits, so either 2230 or 2.23. */
const unclear = (v) => /^[1-9]\d{0,2}\.\d{3}$/.test(String(v ?? '').replace(/\s/g, ''));

/** Kroner have two decimals at most, so one mark before three digits separates thousands. */
const kroner = (v) => {
  const s = String(v ?? '').replace(/\s/g, '');
  return /^[1-9]\d{0,2}[.,]\d{3}$/.test(s) ? Number(s.replace(/[.,]/, '')) : num(s);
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
 * (see num, unclear and kroner for how they are read).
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
    amount: kroner(form.amount),
    fees: form.fees === '' || form.fees == null ? 0 : kroner(form.fees),
    assetType: String(form.assetType || '').trim() || null,
  };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(values.date)) errors.push('Choose the trade date.');
  if (!values.name && !values.isin) errors.push('Enter the name or ISIN.');
  if (values.isin && !/^[A-Z]{2}[A-Z0-9]{9}\d$/.test(values.isin)) errors.push('The ISIN should be 12 characters, e.g. IE00B53SZB19.');
  if (unclear(form.quantity)) errors.push('Number of shares: leave out the thousands dot, and use a comma for decimals.');
  else if (!(values.quantity > 0)) errors.push('Enter the number of shares.');
  if (!(values.amount > 0)) errors.push('Enter the total in DKK, costs included.');
  if (unclear(form.price)) errors.push('Price: leave out the thousands dot, and use a comma for decimals.');
  else if (values.price != null && !(values.price > 0)) errors.push('The price must be above 0, or left empty.');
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

/** A stored trade as the form's texts: decimals with a comma, amount without its sign. */
export function tradeFormValues(row) {
  const text = (v) => (v === null || v === undefined || v === '' ? '' : String(Math.abs(Number(v))).replace('.', ','));
  return {
    type: row.type,
    date: row.trade_date || '',
    name: row.security_name || '',
    isin: row.isin || '',
    symbol: row.symbol || '',
    quantity: text(row.quantity),
    price: text(row.price),
    priceCurrency: row.price_currency || '',
    amount: text(row.amount),
    fees: Number(row.fees) ? text(row.fees) : '',
  };
}

/**
 * The columns to change on a stored trade. What the form doesn't show (asset type, description)
 * is left as it is, and the settlement date only follows when the trade date changes.
 */
export function buildTradeUpdate(values, account, row) {
  const { source, description, asset_type, settle_date, ...changes } = buildTradeRow(values, account);
  return values.date === row.trade_date ? changes : { ...changes, settle_date };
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

/** Saves a corrected trade. Only trades typed in by hand can change; imported ones stay as the bank's file. */
export async function updateTrade(sb, id, changes) {
  const { data, error } = await sb.from('transactions').update(changes).eq('id', id).eq('source', 'manual').select('id');
  if (error) throw new Error(error.message);
  if (!data || !data.length) throw new Error('The trade was not found.');
}

/** Ids of the trades typed in by hand (the all_transactions view doesn't carry the source). */
export async function loadManualTradeIds(sb) {
  const { data, error } = await sb.from('transactions').select('id').eq('source', 'manual');
  return new Set(error ? [] : (data || []).map((r) => String(r.id)));
}
