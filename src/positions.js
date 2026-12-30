// Holdings worked out from the trades in the database (view all_transactions).
//
// Everything comes from the trades except the price of open positions, which is live:
// quantity, cost, average cost, realised gain, costs (commission and currency conversion),
// dividends, interest and cash. Sign rule of the view: amount = cash in (+) / out (-) of the
// account in DKK, costs included; quantity always positive; fees positive.
//
// Cost uses the average-cost method (gennemsnitsmetoden), as Danish share tax does:
// a sale takes its share of the average cost, the rest is realised gain.
//
// Values follow the platform's own method, so totals match its app (checked against Saxo):
//   - foreign holdings are valued after the platform's currency fee (Saxo: 0.25%), i.e. what the
//     owner would get in DKK; PLATFORM_FX_FEE
//   - US shares use the price one hour after the New York close (17:00 New York time), including
//     after-hours trading, as Saxo does; usesUsExtendedPrice / parseQuote

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

/** Currency fee each platform deducts when it values foreign holdings in DKK. */
export const PLATFORM_FX_FEE = { 'Saxo Bank': 0.0025 };

/**
 * Currencies Yahoo quotes against DKK with too few decimals (JPYDKK=X = 0.0429): their rate is
 * read the other way round (DKKJPY=X = 23.273) and inverted.
 */
const INVERTED_FX = new Set(['JPY', 'KRW', 'HUF', 'ISK', 'INR', 'IDR', 'CZK', 'THB', 'PHP', 'TRY', 'ZAR', 'MXN', 'CNY']);

/** Yahoo symbol of the rate between `ccy` and DKK. */
export function fxSymbol(ccy) {
  return INVERTED_FX.has(ccy) ? `DKK${ccy}=X` : `${ccy}DKK=X`;
}

/** US listings have no exchange suffix on Yahoo (NVDA, GOOGL); FX pairs and indices are left out. */
export function usesUsExtendedPrice(yahoo) {
  return Boolean(yahoo) && !/[.=^]/.test(yahoo);
}

/** Saxo exchange codes -> Yahoo Finance suffixes. */
const EXCHANGE_SUFFIX = {
  xcse: '.CO', // Copenhagen
  xsto: '.ST', // Stockholm
  xosl: '.OL', // Oslo
  xhel: '.HE', // Helsinki
  xetr: '.DE', // Xetra
  xfra: '.F', // Frankfurt
  xlon: '.L', // London
  xams: '.AS', // Amsterdam
  xpar: '.PA', // Paris
  xbru: '.BR', // Brussels
  xmil: '.MI', // Milan
  xmad: '.MC', // Madrid
  xswx: '.SW', // SIX Swiss
  xvtx: '.SW',
  xtks: '.T', // Tokyo
  xhkg: '.HK', // Hong Kong
  xasx: '.AX', // Australia
  xtse: '.TO', // Toronto
  xnas: '', // Nasdaq
  xnys: '', // NYSE
  arcx: '', // NYSE Arca
  bats: '',
};

/** 'NVDA:xnas' -> 'NVDA', 'DSV:xcse' -> 'DSV.CO', 'DEMANT.CO' stays. Null when unknown. */
export function yahooSymbol(symbol) {
  const s = String(symbol || '').trim();
  if (!s) return null;
  const m = s.match(/^([^:]+):([a-z0-9]+)$/i);
  if (!m) return s.toUpperCase();
  const suffix = EXCHANGE_SUFFIX[m[2].toLowerCase()];
  if (suffix === undefined) return null;
  return `${m[1].toUpperCase().replace(/\s+/g, '-')}${suffix}`;
}

const TYPE_ORDER = { deposit: 0, transfer: 1, buy: 2, dividend: 3, interest: 3, other: 3, fee: 3, tax: 3, sell: 4, withdrawal: 5 };

function byDate(a, b) {
  return (
    String(a.trade_date || '').localeCompare(String(b.trade_date || '')) ||
    (TYPE_ORDER[a.type] ?? 3) - (TYPE_ORDER[b.type] ?? 3)
  );
}

const securityKey = (r) => r.isin || r.symbol || r.security_name || '';

function newPosition(r) {
  return {
    key: securityKey(r),
    name: r.security_name || r.symbol || r.isin || 'Unknown',
    isin: r.isin || null,
    symbol: r.symbol || null,
    yahoo: yahooSymbol(r.symbol),
    priceCurrency: r.price_currency || null,
    assetType: r.asset_type || null,
    quantity: 0,
    cost: 0, // DKK, costs included, for the shares still held
    realised: 0,
    dividends: 0,
    fees: 0,
    fxCost: 0,
    bought: 0, // DKK paid for all buys, for the average buy price
    boughtQty: 0,
    trades: 0,
    lastPrice: null, // last trade price, in priceCurrency
  };
}

function newAccount(r) {
  return {
    id: r.account_id || `${r.owner}|${r.platform}|${r.account}`,
    owner: r.owner || 'Joint',
    platform: r.platform || '',
    name: r.account || '',
    type: r.account_type || 'other',
    cash: 0,
    deposits: 0, // net: deposits - withdrawals
    transfersIn: 0, // value of shares moved in from elsewhere: put in, like a deposit
    dividends: 0,
    interest: 0,
    otherIncome: 0, // e.g. Saxo's fee for lending out shares, paid to the owner
    fees: 0,
    fxCost: 0,
    realised: 0,
    rows: 0,
    positions: [],
    closed: [],
    trades: [],
  };
}

/**
 * Rows of all_transactions -> accounts with their positions, oldest trade first.
 * Accounts with only cash keep an empty positions list.
 */
export function buildPositions(rows = []) {
  const accounts = new Map();
  const positions = new Map();
  for (const r of [...rows].sort(byDate)) {
    const acc = accounts.get(newAccount(r).id) || newAccount(r);
    accounts.set(acc.id, acc);
    const amount = num(r.amount);
    const qty = Math.abs(num(r.quantity));
    acc.rows += 1;
    acc.cash += amount;
    acc.fees += num(r.fees);
    acc.fxCost += num(r.fx_cost);
    acc.trades.push(r);

    const hasSecurity = Boolean(securityKey(r)) && ['buy', 'sell', 'transfer', 'dividend'].includes(r.type);
    let pos = null;
    if (hasSecurity) {
      const pk = `${acc.id}|${securityKey(r)}`;
      pos = positions.get(pk);
      if (!pos) {
        pos = newPosition(r);
        pos.account = acc;
        positions.set(pk, pos);
      }
      if (!pos.priceCurrency && r.price_currency) pos.priceCurrency = r.price_currency;
      if (!pos.assetType && r.asset_type) pos.assetType = r.asset_type;
      if (!pos.yahoo && r.symbol) pos.yahoo = yahooSymbol(r.symbol);
      pos.fees += num(r.fees);
      pos.fxCost += num(r.fx_cost);
    }

    switch (r.type) {
      case 'deposit':
      case 'withdrawal':
        acc.deposits += amount;
        break;
      case 'interest':
        acc.interest += amount;
        break;
      case 'dividend':
        acc.dividends += amount;
        if (pos) pos.dividends += amount;
        break;
      case 'buy':
        if (!pos) break;
        pos.quantity += qty;
        pos.cost += -amount;
        pos.bought += -amount;
        pos.boughtQty += qty;
        pos.trades += 1;
        if (r.price) pos.lastPrice = num(r.price);
        break;
      case 'transfer': {
        // Shares moved in from elsewhere: no cash; cost = the transfer price.
        if (!pos) break;
        const value = qty * num(r.price) * (num(r.fx_rate) || 1);
        acc.transfersIn += value;
        pos.quantity += qty;
        pos.cost += value;
        pos.bought += value;
        pos.boughtQty += qty;
        pos.trades += 1;
        if (r.price) pos.lastPrice = num(r.price);
        break;
      }
      case 'sell': {
        if (!pos) break;
        const avg = pos.quantity > 0 ? pos.cost / pos.quantity : 0;
        const sold = Math.min(qty, pos.quantity);
        const costSold = avg * sold;
        const gain = amount - costSold;
        pos.realised += gain;
        acc.realised += gain;
        pos.quantity -= sold;
        pos.cost -= costSold;
        pos.trades += 1;
        if (r.price) pos.lastPrice = num(r.price);
        if (pos.quantity < 1e-9) {
          pos.quantity = 0;
          pos.cost = 0;
        }
        break;
      }
      default:
        acc.otherIncome += amount;
    }
  }

  for (const pos of positions.values()) {
    pos.avgCost = pos.quantity > 0 ? pos.cost / pos.quantity : 0;
    pos.avgBuy = pos.boughtQty > 0 ? pos.bought / pos.boughtQty : 0;
    // Sold out: everything bought is sold, so the gain is measured on all the money paid (costs included).
    pos.realisedPct = pos.quantity === 0 && pos.bought > 0 ? (pos.realised / pos.bought) * 100 : null;
    (pos.quantity > 0 ? pos.account.positions : pos.account.closed).push(pos);
  }
  const list = [...accounts.values()];
  for (const acc of list) {
    acc.trades.reverse(); // newest first for display
    acc.positions.sort((a, b) => b.cost - a.cost);
  }
  return list;
}

/** Yahoo symbols to ask for: open positions and their currencies against DKK. */
export function quoteSymbols(accounts) {
  const symbols = new Set();
  for (const acc of accounts) {
    for (const p of acc.positions) {
      if (p.yahoo) symbols.add(p.yahoo);
      const ccy = p.priceCurrency;
      if (ccy && ccy !== 'DKK') symbols.add(fxSymbol(ccy));
    }
  }
  return [...symbols].sort();
}

/** Yahoo chart parameters for a symbol: US shares need the intraday bars with after-hours trading. */
export function quoteParams(yahoo) {
  return usesUsExtendedPrice(yahoo) ? { range: '1d', interval: '5m', includePrePost: 'true' } : { range: '1d' };
}

/**
 * The price at 17:00 New York time (one hour after the close), or the latest one before that:
 * the close of the last 5-minute bar that starts before the regular session's end + 1 hour.
 */
export function extendedPrice(result) {
  const end = Number(result?.meta?.currentTradingPeriod?.regular?.end);
  const times = result?.timestamp || [];
  const closes = result?.indicators?.quote?.[0]?.close || [];
  if (!end || !times.length) return null;
  const cutoff = end + 3600;
  let price = null;
  let time = null;
  for (let i = 0; i < times.length; i += 1) {
    if (times[i] >= cutoff) break;
    if (Number(closes[i]) > 0) {
      price = Number(closes[i]);
      time = times[i] + 300;
    }
  }
  return price ? { price, time: Math.min(time, cutoff) * 1000 } : null;
}

/**
 * Yahoo chart payload -> { price, previousClose, currency, time } in main units (GBp -> GBP).
 * With `extended`, the price is the one at 17:00 New York time (see extendedPrice).
 */
export function parseQuote(payload, { extended = false } = {}) {
  const result = payload?.chart?.result?.[0];
  const meta = result?.meta;
  let price = Number(meta?.regularMarketPrice);
  let prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
  let currency = meta?.currency || null;
  let time = meta?.regularMarketTime ? meta.regularMarketTime * 1000 : null;
  if (extended) {
    const ext = extendedPrice(result);
    if (ext) {
      price = ext.price;
      time = ext.time;
    }
  }
  if (!(price > 0)) return null;
  if (currency === 'GBp' || currency === 'GBX') {
    price /= 100;
    prev /= 100;
    currency = 'GBP';
  } else if (currency === 'ILA') {
    price /= 100;
    prev /= 100;
    currency = 'ILS';
  }
  return {
    price,
    previousClose: prev > 0 ? prev : null,
    currency,
    time,
  };
}

/**
 * DKK per unit of `ccy` from the quotes, less the platform's currency fee; null when missing.
 * `fee` = 0.0025 values a USD holding at 99.75% of the market rate, as Saxo does.
 */
export function fxToDkk(ccy, quotes, fee = 0) {
  if (!ccy || ccy === 'DKK') return { rate: 1, previous: 1 };
  const sym = fxSymbol(ccy);
  const q = quotes[sym];
  if (!q) return null;
  const inverted = sym.startsWith('DKK');
  const rate = inverted ? 1 / q.price : q.price;
  const prevRaw = q.previousClose || q.price;
  const previous = inverted ? 1 / prevRaw : prevRaw;
  return { rate: rate * (1 - fee), previous: previous * (1 - fee) };
}

/**
 * Adds live values to the open positions and totals to each account.
 * A position without a live price is valued at cost and marked `stale`.
 */
export function valuePositions(accounts, quotes = {}) {
  return accounts.map((acc) => {
    let value = 0;
    let cost = 0;
    let today = 0;
    let missing = 0;
    let quoteTime = 0;
    let fxExitFee = 0;
    const fee = PLATFORM_FX_FEE[acc.platform] || 0;
    const positions = acc.positions.map((p) => {
      const q = p.yahoo ? quotes[p.yahoo] : null;
      const ccy = (q && q.currency) || p.priceCurrency || 'DKK';
      const fx = fxToDkk(ccy, quotes, fee);
      let price = null;
      let marketValue = p.cost;
      let dayChange = 0;
      if (q && fx) {
        price = q.price;
        marketValue = p.quantity * q.price * fx.rate;
        if (q.previousClose) dayChange = marketValue - p.quantity * q.previousClose * fx.previous;
        if (q.time > quoteTime) quoteTime = q.time;
        // The currency fee taken off the value: what selling and converting to DKK would cost.
        if (ccy !== 'DKK' && fee > 0) fxExitFee += (marketValue * fee) / (1 - fee);
      } else {
        missing += 1;
      }
      value += marketValue;
      cost += p.cost;
      today += dayChange;
      const gain = marketValue - p.cost;
      return {
        ...p,
        price,
        priceCurrency: ccy,
        fxRate: fx ? fx.rate : null,
        value: marketValue,
        gain,
        gainPct: p.cost > 0 ? (gain / p.cost) * 100 : 0,
        dayChange,
        stale: price === null,
      };
    });
    const cashCounts = acc.type !== 'employee_shares';
    return {
      ...acc,
      positions,
      value,
      cost,
      gain: value - cost,
      today,
      missing,
      quoteTime, // newest trade time among the live prices (ms), 0 when none
      fxExitFee, // currency fee already taken off the value of foreign holdings
      total: value + (cashCounts ? acc.cash : 0),
    };
  });
}

/**
 * Valued positions -> holdings in the app's usual shape (DKK), so the Overview, net worth and
 * the Plan read them like any other holding. Employee shares stay with their own tab.
 */
export function positionsToHoldings(valued, { skipTypes = ['employee_shares'] } = {}) {
  const out = [];
  for (const acc of valued) {
    if (skipTypes.includes(acc.type)) continue;
    for (const p of acc.positions) {
      out.push({
        id: `tx:${acc.id}:${p.key}`,
        name: p.name,
        ticker: p.yahoo || p.symbol || '',
        platform: acc.platform,
        accountType: acc.name,
        assetType: /etf/i.test(p.assetType || '') ? 'ETF' : p.assetType || 'Stock',
        owner: acc.owner,
        quantity: p.quantity,
        avgCost: p.avgCost,
        currentPrice: p.quantity > 0 ? p.value / p.quantity : 0,
        currency: 'DKK',
        dailyChangePct: p.value - p.dayChange > 0 ? (p.dayChange / (p.value - p.dayChange)) * 100 : 0,
        notes: p.isin ? `ISIN ${p.isin}` : '',
        fromTrades: true,
      });
    }
  }
  return out;
}

/** Platform/owner pairs the trades cover: their typed-in holdings are replaced. */
export function coveredAccounts(valued, { skipTypes = ['employee_shares'] } = {}) {
  return new Set(valued.filter((a) => !skipTypes.includes(a.type)).map((a) => `${a.platform}|${a.owner}`));
}

/** The app's holdings with those of covered platforms replaced by the ones from trades. */
export function mergeHoldings(holdings = [], valued = []) {
  if (!valued.length) return holdings;
  const covered = coveredAccounts(valued);
  const kept = holdings.filter((h) => !covered.has(`${h.platform}|${h.owner || 'Joint'}`));
  return [...kept, ...positionsToHoldings(valued)];
}

/**
 * Label for the day's change: 'Today' when the newest live price is from today, else
 * 'Last trading day' with that day (weekends, holidays, before the markets open).
 */
export function dayChangeLabel(quoteTime, now = new Date()) {
  if (!quoteTime) return { label: 'Today', day: '' };
  const d = new Date(quoteTime);
  if (d.toDateString() === now.toDateString()) return { label: 'Today', day: '' };
  return { label: 'Last trading day', day: d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) };
}

// ---------- Profit over time ----------
//
// Profit of an account on a day = value of its holdings + cash − what was put in (deposits,
// withdrawals and shares moved in). It equals realised + unrealised profit, costs included.
// Realised = gains on sales (average cost) + dividends + interest + other income.

/** Yahoo symbols whose daily closes the history needs: every security ever held and its currency. */
export function historySymbols(rows = []) {
  const symbols = new Set();
  for (const r of rows) {
    if (r.quantity === null || r.quantity === undefined || r.account_type === 'employee_shares') continue;
    const y = yahooSymbol(r.symbol);
    if (y) symbols.add(y);
    if (r.price_currency && r.price_currency !== 'DKK') symbols.add(fxSymbol(r.price_currency));
  }
  return [...symbols].sort();
}

/** Yahoo chart payload (daily) -> { currency, points: [[isoDate, close], ...] } in main units. */
export function parseHistory(payload) {
  const result = payload?.chart?.result?.[0];
  const times = result?.timestamp || [];
  const closes = result?.indicators?.quote?.[0]?.close || [];
  let currency = result?.meta?.currency || null;
  const offset = Number(result?.meta?.gmtoffset) || 0;
  let scale = 1;
  if (currency === 'GBp' || currency === 'GBX') {
    scale = 0.01;
    currency = 'GBP';
  } else if (currency === 'ILA') {
    scale = 0.01;
    currency = 'ILS';
  }
  const points = [];
  for (let i = 0; i < times.length; i += 1) {
    const c = Number(closes[i]);
    if (!(c > 0)) continue;
    const date = new Date((times[i] + offset) * 1000).toISOString().slice(0, 10);
    if (points.length && points[points.length - 1][0] === date) points[points.length - 1][1] = c * scale;
    else points.push([date, c * scale]);
  }
  // Yahoo often leaves the latest day's bar empty (European listings): take the latest price.
  const last = Number(result?.meta?.regularMarketPrice);
  const lastTime = Number(result?.meta?.regularMarketTime);
  if (last > 0 && lastTime) {
    const date = new Date((lastTime + offset) * 1000).toISOString().slice(0, 10);
    if (!points.length || points[points.length - 1][0] < date) points.push([date, last * scale]);
    else if (points[points.length - 1][0] === date) points[points.length - 1][1] = last * scale;
  }
  return { currency, points };
}

/** Last close on or before `date` (YYYY-MM-DD), or null. */
export function closeAt(series, date) {
  const pts = series?.points;
  if (!pts || !pts.length || pts[0][0] > date) return null;
  let lo = 0;
  let hi = pts.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (pts[mid][0] <= date) lo = mid;
    else hi = mid - 1;
  }
  return pts[lo][1];
}

function fxAt(ccy, history, date) {
  if (!ccy || ccy === 'DKK') return 1;
  const sym = fxSymbol(ccy);
  const c = closeAt(history[sym], date);
  if (!c) return null;
  return sym.startsWith('DKK') ? 1 / c : c;
}

/** One account's figures on a day, from its trades up to then and that day's closes. */
function accountOnDay(acc, history, date) {
  const fee = PLATFORM_FX_FEE[acc.platform] || 0;
  let value = 0;
  let fxExit = 0;
  for (const p of acc.positions) {
    const series = p.yahoo ? history[p.yahoo] : null;
    const close = closeAt(series, date);
    const ccy = (series && series.currency) || p.priceCurrency || 'DKK';
    const fx = fxAt(ccy, history, date);
    if (close && fx) {
      const market = p.quantity * close * fx;
      const foreign = ccy !== 'DKK' && fee > 0;
      value += foreign ? market * (1 - fee) : market;
      if (foreign) fxExit += market * fee;
    } else {
      value += p.cost;
    }
  }
  return {
    profit: value + acc.cash - acc.deposits - acc.transfersIn,
    realised: acc.realised + acc.dividends + acc.interest + acc.otherIncome,
    fxExit, // currency fee if the foreign holdings were sold that day
    invested: acc.deposits + acc.transfersIn, // put in so far, for the return in % over a period
  };
}

/**
 * Daily profit per account from the first trade to the last close in `history`
 * ({ symbol: { currency, points } }). Employee-share accounts are left out.
 * Returns [{ id, name, type, platform, owner, points: [{ date, profit, realised }] }].
 */
export function profitHistory(rows = [], history = {}) {
  const own = rows.filter((r) => r.account_type !== 'employee_shares' && r.trade_date);
  if (!own.length) return [];
  const sorted = [...own].sort(byDate);
  const first = sorted[0].trade_date;
  const dates = new Set(sorted.map((r) => r.trade_date));
  for (const s of Object.values(history)) for (const [d] of s.points || []) if (d >= first) dates.add(d);
  const days = [...dates].sort();
  const out = new Map();
  let i = 0;
  for (const date of days) {
    while (i < sorted.length && sorted[i].trade_date <= date) i += 1;
    for (const acc of buildPositions(sorted.slice(0, i))) {
      if (!out.has(acc.id)) {
        out.set(acc.id, { id: acc.id, name: acc.name, type: acc.type, platform: acc.platform, owner: acc.owner, points: [] });
      }
      out.get(acc.id).points.push({ date, ...accountOnDay(acc, history, date) });
    }
  }
  return [...out.values()];
}

/** Share income tax on a year's total: 27% up to the threshold, 42% above; a net loss at 27%. */
export function shareIncomeTax(total, { threshold = 0, lowPct = 27, highPct = 42 } = {}) {
  if (total <= 0) return (total * lowPct) / 100;
  const low = Math.min(total, threshold);
  return (low * lowPct + (total - low) * highPct) / 100;
}

/**
 * Tax on a profit if it were all taxed now. Aktiesparekonto: 17%. Other accounts: share income
 * on top of `used`, the owner's share income already realised that year elsewhere (e.g. Demant
 * sales), so only what is left of the 27% limit is taxed low. A loss gives a tax value at the
 * rate it saves (it can be set off), so after-tax losses are smaller than the loss itself.
 */
export function taxOnProfit(type, profit, { threshold = 0, used = 0, askPct = 17, lowPct = 27, highPct = 42 } = {}) {
  if (type === 'employee_shares') return 0;
  if (type === 'ask') return (profit * askPct) / 100;
  const opts = { threshold, lowPct, highPct };
  const base = Math.max(0, used);
  return shareIncomeTax(base + profit, opts) - shareIncomeTax(base, opts);
}

/** Tax options for an owner on a day: `taxOptions` is an object, or a function (owner, date) -> object. */
const optionsFor = (taxOptions, owner, date) => (typeof taxOptions === 'function' ? taxOptions(owner, date) : taxOptions);

/**
 * Accounts' daily profit -> one series after tax: [{ date, profit, realised }] summed over the
 * accounts, each taxed by its own type. `live` (optional) replaces today's point with live values.
 */
export function profitAfterTaxSeries(accounts, taxOptions = {}, live = null) {
  const byDate = new Map();
  for (const acc of accounts) {
    for (const p of acc.points) {
      const row = byDate.get(p.date) || { date: p.date, profit: 0, realised: 0 };
      const opts = optionsFor(taxOptions, acc.owner, p.date);
      row.profit += p.profit - taxOnProfit(acc.type, p.profit, opts);
      row.realised += p.realised - taxOnProfit(acc.type, p.realised, opts);
      byDate.set(p.date, row);
    }
  }
  if (live) {
    const row = { date: live.date, profit: 0, realised: 0 };
    for (const a of live.accounts) {
      const opts = optionsFor(taxOptions, a.owner, live.date);
      row.profit += a.profit - taxOnProfit(a.type, a.profit, opts);
      row.realised += a.realised - taxOnProfit(a.type, a.realised, opts);
    }
    byDate.set(live.date, row);
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Where the profit went, from the valued accounts (live prices):
 *   gross   profit before any costs
 *   fees    commission + currency conversion paid on trades + currency fee if sold now
 *   tax     taxOnProfit on the profit after fees (negative for a loss: a tax value)
 *   net     gross − fees − tax
 * Profit after fees = value + cash − what was put in, as in the profit chart.
 */
export function pnlBreakdown(valued, taxOptions = {}, today = new Date().toISOString().slice(0, 10)) {
  const accounts = valued
    .filter((a) => a.type !== 'employee_shares')
    .map((a) => {
      const profit = a.total - a.deposits - a.transfersIn;
      const commission = a.fees - a.fxCost;
      const fees = a.fees + (a.fxExitFee || 0);
      const tax = taxOnProfit(a.type, profit, optionsFor(taxOptions, a.owner, today));
      return {
        id: a.id,
        name: a.name,
        type: a.type,
        owner: a.owner,
        gross: profit + fees,
        commission,
        fxPaid: a.fxCost,
        fxExit: a.fxExitFee || 0,
        fees,
        profit,
        tax,
        net: profit - tax,
      };
    });
  const sum = (k) => accounts.reduce((t, a) => t + a[k], 0);
  return {
    accounts,
    gross: sum('gross'),
    commission: sum('commission'),
    fxPaid: sum('fxPaid'),
    fxExit: sum('fxExit'),
    fees: sum('fees'),
    profit: sum('profit'),
    tax: sum('tax'),
    net: sum('net'),
  };
}

/**
 * First day of a period, as the Yahoo buttons (1D, 1W, 1M, 3M, 6M, YTD, 1Y, 5Y, MAX) count it:
 * the day the change is measured from. Null for MAX (from the first trade).
 */
export function periodStart(id, today = new Date()) {
  const iso = (d) => new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())).toISOString().slice(0, 10);
  const back = (days) => iso(new Date(today.getFullYear(), today.getMonth(), today.getDate() - days));
  switch (id) {
    case '1D': return back(1);
    case '1W': return back(7);
    case '1M': return back(30);
    case '3M': return back(90);
    case '6M': return back(180);
    case 'YTD': return `${today.getFullYear() - 1}-12-31`;
    case '1Y': return back(365);
    case '5Y': return back(1825);
    default: return null;
  }
}

/**
 * Return before tax since `start` (YYYY-MM-DD, e.g. 31 Dec of last year for year to date), for
 * valued accounts (live prices) and their profitHistory(...): kr = profit now − profit at start,
 * the same profit as the Total KPI. % by the simple Dietz method: kr ÷ (value at start + half the
 * money put in since), so monthly deposits count as if made mid-period and are not return.
 * An account opened after `start` counts from zero. pct is null when there is no capital.
 */
export function periodReturn(live = [], history = [], start) {
  let profit = 0;
  let base = 0;
  let flow = 0;
  for (const a of live) {
    const invested = (a.deposits || 0) + (a.transfersIn || 0);
    let b = null;
    for (const p of history.find((h) => h.id === a.id)?.points || []) {
      if (p.date > start) break;
      b = p;
    }
    const bProfit = b ? b.profit : 0;
    const bInvested = b ? b.invested || 0 : 0;
    profit += a.total - invested - bProfit;
    base += bProfit + bInvested;
    flow += invested - bInvested;
  }
  const capital = base + flow / 2;
  return { profit, pct: capital > 0 ? (profit / capital) * 100 : null };
}

/** Today's change of valued accounts' holdings, kr and % of yesterday's value. */
export function dayReturn(live = []) {
  const change = live.reduce((t, a) => t + (a.today || 0), 0);
  const before = live.reduce((t, a) => t + (a.value || 0), 0) - change;
  return { change, pct: before > 0 ? (change / before) * 100 : null };
}

/**
 * A series of { date, profit, realised } seen from `start`: the last point on or before `start`
 * becomes zero and the later points are the change since then. Before the first point, or with
 * no start (MAX), the series is unchanged (profit counts from zero at the first trade).
 */
export function rebaseSeries(series, start) {
  if (!start || !series.length || series[0].date > start) return series;
  let i = 0;
  while (i + 1 < series.length && series[i + 1].date <= start) i += 1;
  const base = series[i];
  return series.slice(i).map((p) => ({ ...p, profit: p.profit - base.profit, realised: p.realised - base.realised }));
}

/**
 * The breakdown (gross, fees, tax, net) for the period after `start` (YYYY-MAY-DD, null = all):
 * the change between the last day on or before `start` and today (live).
 *   history  profitHistory(...) accounts (daily, before tax)
 *   live     pnlBreakdown(...).accounts (today, live prices)
 *   rows     all_transactions rows, for the fees paid in the period
 * Tax is the change in tax-if-sold, so net matches the profit chart for the same period.
 */
export function periodPnl({ history = [], live = [], rows = [], start = null, taxOptions = {}, today = new Date().toISOString().slice(0, 10) }) {
  const accounts = live.map((a) => {
    const points = history.find((h) => h.id === a.id)?.points || [];
    let base = null;
    if (start && points.length && points[0].date <= start) {
      for (const p of points) if (p.date <= start) base = p;
    }
    const b = base || { date: null, profit: 0, fxExit: 0 };
    let commission = 0;
    let fxPaid = 0;
    for (const r of rows) {
      const id = r.account_id || `${r.owner}|${r.platform}|${r.account}`;
      if (id !== a.id || (b.date && !(r.trade_date > b.date))) continue;
      commission += num(r.fees) - num(r.fx_cost);
      fxPaid += num(r.fx_cost);
    }
    const profit = a.profit - b.profit;
    const fxExit = a.fxExit - (b.fxExit || 0);
    const fees = commission + fxPaid + fxExit;
    const tax =
      taxOnProfit(a.type, a.profit, optionsFor(taxOptions, a.owner, today)) -
      (b.date ? taxOnProfit(a.type, b.profit, optionsFor(taxOptions, a.owner, b.date)) : 0);
    return { id: a.id, name: a.name, type: a.type, gross: profit + fees, commission, fxPaid, fxExit, fees, profit, tax, net: profit - tax };
  });
  const sum = (k) => accounts.reduce((t, a) => t + a[k], 0);
  return {
    accounts,
    gross: sum('gross'),
    commission: sum('commission'),
    fxPaid: sum('fxPaid'),
    fxExit: sum('fxExit'),
    fees: sum('fees'),
    profit: sum('profit'),
    tax: sum('tax'),
    net: sum('net'),
  };
}

/**
 * Share income already realised outside the trade accounts, per owner and day, for the 27% limit.
 * entries: [{ owner, date, amount }] (e.g. Demant sales, rows of the share_income table).
 * Returns (owner, date) -> the owner's total from 1 January of that year up to and including `date`.
 */
export function shareIncomeUsed(entries = []) {
  return (owner, date) => {
    const year = String(date).slice(0, 4);
    let used = 0;
    for (const e of entries) {
      if (e.owner === owner && String(e.date).slice(0, 4) === year && String(e.date) <= String(date)) used += num(e.amount);
    }
    return used;
  };
}

/** ETFs and funds are taxed every year on their change in value (lager); shares only when sold. */
export function isLagerTaxed(pos) {
  return /etf|fund|fond/i.test(String(pos.assetType || '')) || /\betf\b|ucits/i.test(String(pos.name || ''));
}

/** Unrealised gain of the open lager-taxed positions on `date`, at that day's closes (no exit fee). */
function lagerGainOn(acc, history, date) {
  let gain = 0;
  for (const p of acc.positions) {
    if (!isLagerTaxed(p)) continue;
    const series = p.yahoo ? history[p.yahoo] : null;
    const close = closeAt(series, date);
    const fx = fxAt((series && series.currency) || p.priceCurrency || 'DKK', history, date);
    if (close && fx) gain += p.quantity * close * fx - p.cost;
  }
  return gain;
}

/**
 * Share income of each normal account (type 'depot') in a tax year, by the Danish rules:
 *   sold       gains and losses on shares sold that year (realisation)
 *   etfs       ETFs and funds: the year's change in value, sold or not (lager)
 *   dividends  dividends received that year
 * plus `interest`, which is capital income (taxed with the rest of the income), not share income.
 * A year not over yet counts up to `today`, at the last closes in `history`.
 * Returns [{ id, name, platform, owner, sold, etfs, dividends, total, interest }].
 */
export function depotShareIncome(rows = [], year, { history = {}, today = new Date().toISOString().slice(0, 10) } = {}) {
  const startDate = `${year - 1}-12-31`;
  const endDate = `${year}-12-31` < today ? `${year}-12-31` : today;
  const own = rows.filter((r) => r.account_type === 'depot' && r.trade_date);
  const start = new Map(buildPositions(own.filter((r) => r.trade_date <= startDate)).map((a) => [a.id, a]));
  const realisedBy = (acc, lager) =>
    acc ? [...acc.positions, ...acc.closed].filter((p) => isLagerTaxed(p) === lager).reduce((t, p) => t + p.realised, 0) : 0;
  return buildPositions(own.filter((r) => r.trade_date <= endDate)).map((acc) => {
    const before = start.get(acc.id);
    const sold = realisedBy(acc, false) - realisedBy(before, false);
    const etfs =
      realisedBy(acc, true) - realisedBy(before, true) + lagerGainOn(acc, history, endDate) - (before ? lagerGainOn(before, history, startDate) : 0);
    const dividends = acc.dividends - (before ? before.dividends : 0);
    const interest = acc.interest - (before ? before.interest : 0);
    return { id: acc.id, name: acc.name, platform: acc.platform, owner: acc.owner, sold, etfs, dividends, total: sold + etfs + dividends, interest };
  });
}

/**
 * The share income tax of one person's year, step by step: 27% on what is within the limit,
 * 42% on the rest. A net loss gives a tax value at 27% (negative `low`).
 */
export function shareTaxSteps(total, threshold, { lowPct = 27, highPct = 42 } = {}) {
  const low = total <= 0 ? (total * lowPct) / 100 : (Math.min(total, threshold) * lowPct) / 100;
  const high = total > threshold ? ((total - threshold) * highPct) / 100 : 0;
  return { low, high, tax: low + high, net: total - low - high };
}

/** An account's profit on `date` at that day's closes, no exit fee: value + cash − what was put in. */
function profitOn(acc, history, date) {
  let value = 0;
  for (const p of acc.positions) {
    const series = p.yahoo ? history[p.yahoo] : null;
    const close = closeAt(series, date);
    const fx = fxAt((series && series.currency) || p.priceCurrency || 'DKK', history, date);
    value += close && fx ? p.quantity * close * fx : p.cost;
  }
  return value + acc.cash - acc.deposits - acc.transfersIn;
}

/**
 * Gain of each aktiesparekonto (type 'ask') in a tax year: everything is taxed on its change in
 * value (lager), so the gain is the profit at the end of the year less the profit at its start.
 * A year not over yet counts up to `today`. Returns [{ id, name, platform, owner, gain }].
 */
export function askYearGain(rows = [], year, { history = {}, today = new Date().toISOString().slice(0, 10) } = {}) {
  const startDate = `${year - 1}-12-31`;
  const endDate = `${year}-12-31` < today ? `${year}-12-31` : today;
  const own = rows.filter((r) => r.account_type === 'ask' && r.trade_date);
  const start = new Map(buildPositions(own.filter((r) => r.trade_date <= startDate)).map((a) => [a.id, a]));
  return buildPositions(own.filter((r) => r.trade_date <= endDate)).map((acc) => {
    const before = start.get(acc.id);
    const gain = profitOn(acc, history, endDate) - (before ? profitOn(before, history, startDate) : 0);
    return { id: acc.id, name: acc.name, platform: acc.platform, owner: acc.owner, gain };
  });
}
