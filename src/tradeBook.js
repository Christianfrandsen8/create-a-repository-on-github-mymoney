// The trades from the database (view all_transactions) and the live prices of open positions.
// Views read `tradeBook`; main.js fills it (loadTradeBook, refreshQuotes).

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
  rows: [], // all_transactions rows
  accounts: null, // buildPositions(...) result, null until loaded
  history: {}, // yahoo symbol -> { currency, points: [[date, close]] }, daily closes since the first trade
  historyAt: 0,
  quotes: {}, // yahoo symbol -> { price, previousClose, currency, time }
  quotesAt: 0,
  error: '',
  quoteError: '',
  shareIncome: [], // rows of the share_income table (other share income, for the 27% limit)
  shareIncomeReady: false, // false until the table could be read (e.g. not created yet)
  taxRates: null, // per person and year from the aarsopgoerelse table: { owner, year, kommuneskat_pct, kirkeskat_pct, renteudgifter }; null until it can be read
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
  tradeBook.rows = rows;
  await loadShareIncome(sb);
  await loadTaxRates(sb);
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

/** The årsopgørelse's items the app uses (post names in the aarsopgoerelse table). */
export const AARSOPG_POSTS = {
  kommuneskat_pct: { post: 'Kommuneskat', rubrik: null, enhed: '%' },
  kirkeskat_pct: { post: 'Kirkeskat', rubrik: null, enhed: '%' },
  renteudgifter: { post: 'Renteudgifter realkredit', rubrik: '41', enhed: 'kr' },
};

/**
 * Long rows of aarsopgoerelse (ejer, aar, post, vaerdi) → one record per person and year with the
 * items the app uses; a year with neither kommuneskat nor kirkeskat gets no rates (the person's
 * latest earlier year is used for those), but keeps its renteudgifter.
 */
export function taxYearsFromRows(rows = []) {
  const byKey = new Map();
  for (const r of rows || []) {
    const key = `${r.ejer}|${r.aar}`;
    if (!byKey.has(key)) byKey.set(key, { owner: r.ejer, year: Number(r.aar), renteudgifter: null });
    const rec = byKey.get(key);
    for (const [field, def] of Object.entries(AARSOPG_POSTS)) if (r.post === def.post) rec[field] = Number(r.vaerdi);
  }
  return [...byKey.values()].sort((a, b) => a.year - b.year || a.owner.localeCompare(b.owner));
}

/** The person-years that carry rates (for the rentefradrag). */
export const rateYears = (taxYears) => (taxYears || []).filter((r) => Number.isFinite(r.kommuneskat_pct));

/** The aarsopgoerelse table, one record per person and year; null when it isn't there (yet), so the code's rates apply. */
export async function loadTaxRates(sb) {
  const { data, error } = await sb.from('aarsopgoerelse').select('*').order('aar', { ascending: true });
  tradeBook.taxRates = error ? null : taxYearsFromRows(data || []);
  return tradeBook.taxRates;
}

/** Saves one person's year from the årsopgørelse: one aarsopgoerelse row per item given; same person, year and item is replaced. */
export async function saveTaxYear(sb, { owner, year, ...values }) {
  const rows = Object.entries(values)
    .filter(([field, v]) => AARSOPG_POSTS[field] && Number.isFinite(v))
    .map(([field, v]) => ({ ejer: owner, aar: year, ...AARSOPG_POSTS[field], vaerdi: v, kilde: `Årsopgørelse ${year}` }));
  if (!rows.length) return;
  const { error } = await sb.from('aarsopgoerelse').upsert(rows, { onConflict: 'ejer,aar,post' });
  if (error) throw new Error(`Tallene fra årsopgørelsen kunne ikke gemmes: ${error.message}`);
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
