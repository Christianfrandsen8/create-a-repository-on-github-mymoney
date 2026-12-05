// The trades from the database (view all_transactions) and the live prices of open positions.
// Views read `tradeBook`; main.js fills it (loadTradeBook, refreshQuotes).

import {
  buildPositions,
  mergeHoldings,
  parseQuote,
  quoteParams,
  quoteSymbols,
  usesUsExtendedPrice,
  valuePositions,
} from './positions.js';

export const tradeBook = {
  accounts: null, // buildPositions(...) result, null until loaded
  quotes: {}, // yahoo symbol -> { price, previousClose, currency, time }
  quotesAt: 0,
  error: '',
  quoteError: '',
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
  const rows = [];
  const PAGE = 1000;
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from('all_transactions')
      .select('*')
      .order('trade_date', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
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
