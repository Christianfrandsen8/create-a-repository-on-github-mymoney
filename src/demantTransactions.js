// Demant employee-share trades stored in the demant_transactions table.
//
// New trades always go through the database function add_demant_transaction,
// the same function scripts/demant_transactions.py uses, so both follow the same rules.

const round = (n, d) => Math.round(Number(n) * 10 ** d) / 10 ** d;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** True for ids of rows in the database (local estimates use other ids). */
export function isStoredId(id) {
  return UUID_RE.test(String(id || ''));
}

/**
 * Table rows -> the purchases and sales the Employee Shares tab works with.
 * Pending rows (added automatically, not yet approved) are kept apart and don't count.
 */
export function rowsToPlan(rows) {
  const purchases = [];
  const sales = [];
  const pending = [];
  for (const r of rows) {
    const shares = Number(r.shares);
    const amount = Number(r.amount);
    const price = shares > 0 ? amount / shares : 0;
    if (r.status === 'pending') {
      pending.push({ id: r.id, date: r.date, type: r.type, shares, amount, price, currency: r.currency });
    } else if (r.type === 'buy') {
      purchases.push({ id: r.id, date: r.date, amount, shares, price, source: 'stored' });
    } else {
      sales.push({ id: r.id, date: r.date, shares, price, amount });
    }
  }
  return { purchases, sales, pending };
}

/** A purchase as entered in the tab (amount + shares, or amount + price) -> trade fields. */
export function purchaseToTrade({ date, amount, shares, price }, currency = 'DKK') {
  const amt = Number(amount) || 0;
  let n = Number(shares) || 0;
  if (!(n > 0) && Number(price) > 0) n = amt / Number(price);
  return { date, type: 'buy', shares: round(n, 5), amount: round(amt || n * Number(price || 0), 2), currency };
}

export function saleToTrade({ date, shares, price, amount }, currency = 'DKK') {
  const n = Number(shares) || 0;
  const amt = amount !== undefined && amount !== '' ? Number(amount) : n * Number(price || 0);
  return { date, type: 'sell', shares: round(n, 5), amount: round(amt, 2), currency };
}

/** Buys before sells on the same date, so a same-day sale can use that day's purchase. */
export function sortTrades(trades) {
  return [...trades].sort((a, b) => String(a.date).localeCompare(String(b.date)) || (a.type === 'buy' ? -1 : 1));
}

// ---- Database calls (need the signed-in Supabase client) ---------------------

export async function fetchTrades(sb) {
  const { data, error } = await sb
    .from('demant_transactions')
    .select('id, date, type, shares, amount, currency, status')
    .order('date')
    .order('type');
  if (error) throw new Error(error.message);
  return data;
}

/** The one way to add a trade. Resolves { id, created }; created is false for a duplicate. */
export async function addTrade(sb, { date, type, shares, amount, currency = 'DKK', status = 'approved' }) {
  const { data, error } = await sb.rpc('add_demant_transaction', {
    p_date: date,
    p_type: type,
    p_shares: shares,
    p_amount: amount,
    p_currency: currency,
    p_status: status,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Approves a pending trade, with the (possibly corrected) date, shares and amount. */
export async function approveTrade(sb, id, { date, shares, amount }) {
  const { data, error } = await sb.rpc('approve_demant_transaction', {
    p_id: id,
    p_date: date || null,
    p_shares: shares,
    p_amount: amount,
  });
  if (error) throw new Error(error.message);
  return data;
}

/** Rejecting a pending trade deletes it. */
export async function deleteTrade(sb, id) {
  const { error } = await sb.from('demant_transactions').delete().eq('id', id);
  if (error) throw new Error(error.message);
}

export async function deleteAllTrades(sb) {
  const { error } = await sb.from('demant_transactions').delete().not('id', 'is', null);
  if (error) throw new Error(error.message);
}

/** Adds many trades in date order. Returns { created, existing }. Stops at the first refusal. */
export async function addTrades(sb, trades) {
  let created = 0;
  let existing = 0;
  for (const t of sortTrades(trades)) {
    const result = await addTrade(sb, t);
    if (result && result.created) created += 1;
    else existing += 1;
  }
  return { created, existing };
}
