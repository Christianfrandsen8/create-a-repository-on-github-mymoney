// The trades from the database (view all_transactions) and the live prices of open positions.
// Views read `tradeBook`; main.js fills it (loadTradeBook, refreshQuotes).

import { fetchAll } from './fetchAll.js';
import { loadManualTradeIds } from './tradeEntry.js';
import {
  buildPositions,
  historySymbols,
  mergeHoldings,
  parseHistory,
  parseQuote,
  quoteParams,
  quoteSymbols,
  usesUsExtendedPrice,
  valuePositions,
} from './positions.js';

export const tradeBook = {
  rows: [], // all_transactions rows, `manual` set on the ones typed in by hand
  accounts: null, // buildPositions(...) result, null until loaded
  history: {}, // yahoo symbol -> { currency, points: [[date, close]] }, daily closes since the first trade
  historyAt: 0,
  quotes: {}, // yahoo symbol -> { price, previousClose, currency, time }
  quotesAt: 0,
  error: '',
  quoteError: '',
  ideaQuotes: {}, // ISIN -> { symbol, price, previousClose, currency, time, at }: plan buys not held yet
  shareIncome: [], // rows of the share_income table (other share income, for the 27% limit)
  shareIncomeReady: false, // false until the table could be read (e.g. not created yet)
  taxRates: null, // rows of the tax_rates table (kommuneskat, kirkeskat), null until it can be read
  skat: null, // rows of the skatteopgoerelse table (the årsopgørelse's rubrikker), null until it can be read
  period: 'MAX', // profit chart: 1D, 1W, 1M, 3M, 6M, YTD, 1Y, 5Y or MAX, as the Yahoo buttons
  busy: false,
};

const QUOTE_CACHE_KEY = 'mymoney_trade_quotes_v2';
const QUOTE_MAX_AGE_MS = 10 * 60 * 1000;

try {
  const cached = JSON.parse(localStorage.getItem(QUOTE_CACHE_KEY) || 'null');
  if (cached && cached.quotes) {
    tradeBook.quotes = cached.quotes;
    tradeBook.quotesAt = cached.at || 0;
  }
} catch {
  // No cache yet, or storage blocked.
}

/** Accounts with live values, or [] before the trades are loaded. */
export function valuedAccounts() {
  return tradeBook.accounts ? valuePositions(tradeBook.accounts, tradeBook.quotes) : [];
}

/** Trade accounts of one platform (e.g. 'Saxo Bank'), for its Investments view. */
export function platformAccounts(platform, owner = 'ALL') {
  return valuedAccounts().filter((a) => a.platform === platform && (owner === 'ALL' || a.owner === owner));
}

/**
 * The state the views draw from: holdings of accounts that have trades are worked out from
 * those trades (with live prices) instead of the typed-in ones.
 */
export function withTradeHoldings(state) {
  const valued = valuedAccounts();
  if (!valued.length) return state;
  return { ...state, holdings: mergeHoldings(state.holdings || [], valued) };
}

/** Reads all_transactions with the signed-in client and rebuilds the positions. */
export async function loadTradeBook(sb) {
  const [{ data, error }, manualIds] = await Promise.all([
    fetchAll(sb, 'all_transactions', '*', (q) => q.order('trade_date', { ascending: true })),
    loadManualTradeIds(sb),
    loadShareIncome(sb),
    loadTaxRates(sb),
    loadSkatteopgoerelse(sb),
  ]);
  if (error) throw new Error(error.message);
  const rows = (data || []).map((r) => (r.source_table === 'transactions' && manualIds.has(String(r.id)) ? { ...r, manual: true } : r));
  tradeBook.rows = rows;
  tradeBook.accounts = buildPositions(rows);
  tradeBook.error = '';
  return tradeBook.accounts;
}

/**
 * Live prices for the open positions and their currencies, at most every 10 minutes
 * unless forced. `fetchQuote(symbol, params)` returns a Yahoo chart payload.
 */
export async function refreshQuotes(fetchQuote, { force = false } = {}) {
  if (!tradeBook.accounts || tradeBook.busy) return false;
  const symbols = quoteSymbols(tradeBook.accounts);
  const missing = symbols.some((s) => !tradeBook.quotes[s]);
  if (!force && !missing && Date.now() - tradeBook.quotesAt < QUOTE_MAX_AGE_MS) return false;
  tradeBook.busy = true;
  const failed = [];
  try {
    const results = await Promise.all(
      symbols.map(async (s) => {
        try {
          return [s, parseQuote(await fetchQuote(s, quoteParams(s)), { extended: usesUsExtendedPrice(s) })];
        } catch {
          return [s, null];
        }
      })
    );
    for (const [s, q] of results) {
      if (q) tradeBook.quotes[s] = q;
      else failed.push(s);
    }
    tradeBook.quotesAt = Date.now();
    tradeBook.quoteError = failed.length ? `No live price for ${failed.join(', ')}` : '';
    try {
      localStorage.setItem(QUOTE_CACHE_KEY, JSON.stringify({ at: tradeBook.quotesAt, quotes: tradeBook.quotes }));
    } catch {
      // Storage full or blocked: keep them in memory only.
    }
  } finally {
    tradeBook.busy = false;
  }
  return true;
}

const IDEA_CACHE_KEY = 'mymoney_idea_quotes_v1';

try {
  const cached = JSON.parse(localStorage.getItem(IDEA_CACHE_KEY) || 'null');
  if (cached && typeof cached === 'object') tradeBook.ideaQuotes = cached;
} catch {
  // No cache yet, or storage blocked.
}

/** Yahoo symbol for an ISIN from a Yahoo search result: a Xetra listing (EUR) first, then Amsterdam, London, Milan. */
export function symbolFromSearch(payload) {
  const symbols = (payload?.quotes || []).map((q) => q.symbol).filter(Boolean);
  for (const suffix of ['.DE', '.AS', '.L', '.MI']) {
    const hit = symbols.find((x) => x.endsWith(suffix));
    if (hit) return hit;
  }
  return symbols[0] || '';
}

/**
 * Live prices for securities in this month's plan that aren't held yet (no position, so no
 * symbol): the ISIN is looked up once on Yahoo, the price at most every 10 minutes.
 * `search(isin)` returns a Yahoo search payload, `fetchQuote(symbol, params)` a chart payload.
 */
export async function refreshIdeaQuotes(isins, search, fetchQuote) {
  const due = [...new Set(isins.filter(Boolean))].filter((i) => !tradeBook.ideaQuotes[i] || Date.now() - (tradeBook.ideaQuotes[i].at || 0) >= QUOTE_MAX_AGE_MS);
  if (!due.length) return false;
  await Promise.all(
    due.map(async (isin) => {
      try {
        const symbol = tradeBook.ideaQuotes[isin]?.symbol || symbolFromSearch(await search(isin));
        if (!symbol) return;
        const q = parseQuote(await fetchQuote(symbol, quoteParams(symbol)), { extended: usesUsExtendedPrice(symbol) });
        if (q) tradeBook.ideaQuotes[isin] = { ...q, symbol, at: Date.now() };
      } catch {
        // No price this time; the row shows without one.
      }
    })
  );
  try {
    localStorage.setItem(IDEA_CACHE_KEY, JSON.stringify(tradeBook.ideaQuotes));
  } catch {
    // Storage full or blocked: keep them in memory only.
  }
  return true;
}

const HISTORY_CACHE_KEY = 'mymoney_trade_history_v1';
const HISTORY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

try {
  const cached = JSON.parse(localStorage.getItem(HISTORY_CACHE_KEY) || 'null');
  if (cached && cached.history) {
    tradeBook.history = cached.history;
    tradeBook.historyAt = cached.at || 0;
  }
} catch {
  // No cache yet, or storage blocked.
}

/**
 * Daily closes for every security ever held and its currency, from a week before the first
 * trade, at most every 6 hours unless forced. `fetchChart(symbol, params)` returns a Yahoo payload.
 */
export async function refreshHistory(fetchChart, { force = false } = {}) {
  const rows = tradeBook.rows.filter((r) => r.account_type !== 'employee_shares');
  if (!rows.length) return false;
  const symbols = historySymbols(rows);
  const missing = symbols.some((s) => !tradeBook.history[s]);
  if (!force && !missing && Date.now() - tradeBook.historyAt < HISTORY_MAX_AGE_MS) return false;
  const first = rows.map((r) => r.trade_date).filter(Boolean).sort()[0];
  const period1 = Math.floor(Date.parse(`${first}T00:00:00Z`) / 1000) - 7 * 86400;
  const period2 = Math.floor(Date.now() / 1000);
  const results = await Promise.all(
    symbols.map(async (s) => {
      try {
        const series = parseHistory(await fetchChart(s, { interval: '1d', period1: String(period1), period2: String(period2) }));
        return [s, series.points.length ? series : null];
      } catch {
        return [s, null];
      }
    })
  );
  for (const [s, series] of results) if (series) tradeBook.history[s] = series;
  tradeBook.historyAt = Date.now();
  try {
    localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ at: tradeBook.historyAt, history: tradeBook.history }));
  } catch {
    // Storage full or blocked: keep it in memory only.
  }
  return true;
}

/** Rows of the tax_rates table; null when the table isn't there (yet), so the code's rates apply. */
export async function loadTaxRates(sb) {
  const { data, error } = await sb.from('tax_rates').select('*').order('year', { ascending: true });
  tradeBook.taxRates = error
    ? null
    : (data || []).map((r) => ({ ...r, year: Number(r.year), kommuneskat_pct: Number(r.kommuneskat_pct), kirkeskat_pct: Number(r.kirkeskat_pct) }));
  return tradeBook.taxRates;
}

/** Rows of the skatteopgoerelse table (rubrikker from the årsopgørelse); null when it isn't there (yet). */
export async function loadSkatteopgoerelse(sb) {
  const { data, error } = await sb.from('skatteopgoerelse').select('*').order('aar', { ascending: true });
  tradeBook.skat = error ? null : (data || []).map((r) => ({ ...r, aar: Number(r.aar), vaerdi: Number(r.vaerdi) }));
  return tradeBook.skat;
}

/** Saves one rubrik from a person's årsopgørelse or forskudsopgørelse; the same person, year, rubrik and document is replaced. */
export async function saveSkatteopgoerelse(sb, row) {
  const { error } = await sb.from('skatteopgoerelse').upsert(row, { onConflict: 'person,aar,rubrik,kilde_type' });
  if (error) throw new Error(`Tallet fra årsopgørelsen kunne ikke gemmes: ${error.message}`);
}

/** Rows of the share_income table; an empty list when the table isn't there (yet). */
export async function loadShareIncome(sb) {
  const { data, error } = await sb.from('share_income').select('*').order('date', { ascending: true });
  tradeBook.shareIncomeReady = !error;
  tradeBook.shareIncome = error ? [] : (data || []).map((r) => ({ ...r, amount: Number(r.amount) }));
  return tradeBook.shareIncome;
}

export async function addShareIncome(sb, { owner, date, source, amount, note = null }) {
  const { error } = await sb.from('share_income').insert({ owner, date, source, amount, note });
  if (error) throw new Error(error.message);
  return loadShareIncome(sb);
}

export async function deleteShareIncome(sb, id) {
  const { error } = await sb.from('share_income').delete().eq('id', id);
  if (error) throw new Error(error.message);
  return loadShareIncome(sb);
}
