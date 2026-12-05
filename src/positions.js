// Holdings worked out from the trades in the database (view all_transactions).
//
// Everything comes from the trades except the price of open positions, which is live:
// quantity, cost, average cost, realised gain, costs (commission and currency conversion),
// dividends, interest and cash. Sign rule of the view: amount = cash in (+) / out (-) of the
// account in DKK, costs included; quantity always positive; fees positive.
//
// Cost uses the average-cost method (gennemsnitsmetoden), as Danish share tax does:
// a sale takes its share of the average cost, the rest is realised gain.

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v) || 0);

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
      if (ccy && ccy !== 'DKK') symbols.add(`${ccy}DKK=X`);
    }
  }
  return [...symbols].sort();
}

/** Yahoo chart payload -> { price, previousClose, currency, time } in main units (GBp -> GBP). */
export function parseQuote(payload) {
  const meta = payload?.chart?.result?.[0]?.meta;
  let price = Number(meta?.regularMarketPrice);
  let prev = Number(meta?.chartPreviousClose ?? meta?.previousClose);
  let currency = meta?.currency || null;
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
    time: meta?.regularMarketTime ? meta.regularMarketTime * 1000 : null,
  };
}

/** DKK per unit of `ccy` from the quotes; null when missing. */
export function fxToDkk(ccy, quotes) {
  if (!ccy || ccy === 'DKK') return { rate: 1, previous: 1 };
  const q = quotes[`${ccy}DKK=X`];
  if (!q) return null;
  return { rate: q.price, previous: q.previousClose || q.price };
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
    const positions = acc.positions.map((p) => {
      const q = p.yahoo ? quotes[p.yahoo] : null;
      const ccy = (q && q.currency) || p.priceCurrency || 'DKK';
      const fx = fxToDkk(ccy, quotes);
      let price = null;
      let marketValue = p.cost;
      let dayChange = 0;
      if (q && fx) {
        price = q.price;
        marketValue = p.quantity * q.price * fx.rate;
        if (q.previousClose) dayChange = marketValue - p.quantity * q.previousClose * fx.previous;
        if (q.time > quoteTime) quoteTime = q.time;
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
