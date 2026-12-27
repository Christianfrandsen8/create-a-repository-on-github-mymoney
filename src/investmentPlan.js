// Investment plan: the household's long-term strategy (50% tech, 25% crypto, 25% commodities),
// where each month's money should go, the tax owed for the year, a tax buffer, sell ideas
// and the ISM Manufacturing PMI as a business-cycle signal.
// Pure functions only; the view is in investmentPlanView.js.

import { INVESTMENT_ACCOUNTS } from './household.js';
import { computeHoldingMetrics } from './calculations.js';
import { normalizeFund } from './employeeFund.js';

export const SLEEVES = [
  { id: 'tech', label: 'Tech', target: 0.5, color: '#3f5e78' },
  { id: 'crypto', label: 'Crypto', target: 0.25, color: '#c28a3a' },
  { id: 'commodities', label: 'Commodities', target: 0.25, color: '#7d8f5a' },
];
export const OTHER_SLEEVE = { id: 'other', label: 'Other', target: 0, color: '#b8aa9a' };

/**
 * Danish tax figures per year. threshold = 27% limit on share income (per person, not married);
 * askCap = deposit cap on an aktiesparekonto, by the law in force (skat.dk: 179,300 in 2027). A cap
 * only agreed on (askCapAgreed) is not used: a deposit above the cap costs 3 % a year.
 */
export const TAX_YEARS = {
  2025: { threshold: 67500, askCap: 166200 },
  2026: { threshold: 79400, askCap: 174200 },
  // Threshold from the 2027 finance and tax agreement. When the ASK law is passed (a bill is expected
  // in February 2027), move askCapAgreed to askCap.
  2027: { threshold: 89600, askCap: 179300, askCapAgreed: 257300 },
  // From 2028 the ASK cap counts what you have put in, not the account's value.
  2028: { threshold: 113300, askCap: 334300, agreed: true, capOnDeposits: true },
  2029: { threshold: 113300, askCap: 514600, agreed: true, capOnDeposits: true },
};

/**
 * How much of the ASK cap a person has used. Until 2027 the cap counts the account's value at
 * 1 January plus what is put in during the year; from 2028 it counts what has been put in.
 * p.askUsed (set by the projection) wins; otherwise askDeposited is the best estimate.
 */
export function askUsedOf(p) {
  return p.askUsed != null ? num(p.askUsed) : num(p.askDeposited);
}
export const SHARE_TAX_LOW = 27;
export const SHARE_TAX_HIGH = 42;
export const ASK_TAX = 17;

/** Where the tax buffer is built from now on: a Nasdaq-100 ETF in the normal account (counts as tech). */
export const BUFFER_ETF = { name: 'iShares NASDAQ 100 UCITS ETF (Acc)', isin: 'IE00B53SZB19' };
const isBufferEtf = (r) => /nasdaq/i.test(r.name || '');

/** Example ETFs per sleeve. Always check Skat's positive list before buying. */
export const ETF_IDEAS = {
  tech: [
    { name: 'iShares NASDAQ 100 UCITS ETF (Acc)', isin: 'IE00B53SZB19', broad: true },
    { name: 'Invesco EQQQ NASDAQ-100 UCITS ETF', isin: 'IE0032077012', broad: true },
    { name: 'SPDR MSCI World Technology UCITS ETF', isin: 'IE00BYTRRD19', broad: true },
  ],
  crypto: [
    { name: 'VanEck Crypto and Blockchain Innovators UCITS ETF', isin: 'IE00BMDKNW35', broad: false },
    { name: 'Invesco CoinShares Global Blockchain UCITS ETF', isin: 'IE00BGBN6P67', broad: false },
  ],
  // Metals the AI build-out needs (power grids, data centres, batteries), held through miners.
  commodities: [
    { name: 'iShares Copper Miners UCITS ETF', isin: 'IE00063FT9K6', broad: false },
    { name: 'iShares Lithium & Battery Producers UCITS ETF', isin: 'IE000WDG5795', broad: false },
    { name: 'Global X Copper Miners UCITS ETF', isin: 'IE0003Z9E2Y3', broad: false },
    { name: 'Xtrackers MSCI World Materials UCITS ETF 1C', isin: 'IE00BM67HS53', broad: true },
  ],
};

/**
 * How a part is split across ETFs for someone who buys thematic ETFs: commodities are
 * 70% copper and 30% lithium. Broad-only buyers get the first broad ETF instead.
 */
export const SLEEVE_MIX = {
  commodities: [
    { isin: 'IE00063FT9K6', share: 0.7 },
    { isin: 'IE000WDG5795', share: 0.3 },
  ],
};

/**
 * Principle: ETFs in the ASK (taxed on lager there anyway), single shares in normal accounts,
 * where shares are only taxed when sold. Examples per part for a normal account.
 */
export const STOCK_IDEAS = {
  tech: { name: 'single shares, e.g. Microsoft, NVIDIA, Alphabet, Apple, Amazon, Meta', isin: '' },
  crypto: { name: 'single shares, e.g. Coinbase', isin: '' },
  commodities: { name: 'single shares, e.g. Freeport-McMoRan (copper), Albemarle (lithium)', isin: '' },
};

/** The ETFs to buy for an amount in a part: [{ idea, amount }]. In a normal account: single shares. */
export function splitBuy(sleeve, amount, broadOnly = false, kind = 'ask') {
  if (kind === 'depot') return [{ idea: STOCK_IDEAS[sleeve] || null, amount: round(amount) }];
  const ideas = ETF_IDEAS[sleeve] || [];
  if (broadOnly) {
    const idea = ideas.find((e) => e.broad) || ideas[0] || null;
    return [{ idea, amount: round(amount) }];
  }
  const mix = SLEEVE_MIX[sleeve];
  if (!mix) return [{ idea: ideas[0] || null, amount: round(amount) }];
  const parts = mix.map((m) => ({ idea: ideas.find((e) => e.isin === m.isin) || null, amount: round(amount * m.share) }));
  // Keep the total exact after rounding.
  parts[0].amount += round(amount) - parts.reduce((t, x) => t + x.amount, 0);
  return parts.filter((x) => x.amount >= 1);
}

export function taxYear(year) {
  const known = Object.keys(TAX_YEARS).map(Number).sort((a, b) => a - b);
  let pick = known[0];
  for (const y of known) if (y <= year) pick = y;
  return { year: pick, ...TAX_YEARS[pick] };
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round = (v) => Math.round(num(v));

const SLEEVE_PATTERNS = [
  ['crypto', /crypto|krypto|blockchain|bitcoin|ethereum|coinshares/i],
  ['commodities', /gold|guld|silver|sølv|miner|mining|commodit|råvar|metal|material|energy|oil|uranium|copper|kobber|lithium|battery/i],
  ['tech', /tech|nasdaq|nvidia|alphabet|google|microsoft|apple|amazon|meta platforms|tesla|semicon|robot|automation|software/i],
];

/** Strategy sleeve for a holding: its own `sleeve` field, else a guess from name and ticker. */
export function classifySleeve(holding) {
  if (holding.sleeve && [...SLEEVES, OTHER_SLEEVE].some((s) => s.id === holding.sleeve)) return holding.sleeve;
  const text = `${holding.name || ''} ${holding.ticker || ''}`;
  for (const [id, re] of SLEEVE_PATTERNS) if (re.test(text)) return id;
  return 'other';
}

/** 'ask' (aktiesparekonto), 'monthly' (månedsopsparing) or 'depot' (normal account). */
export function accountKind(holding) {
  const t = String(holding.accountType || '');
  if (/aktiespare|^ask\b|\bask\b/i.test(t)) return 'ask';
  if (/måneds|maaneds|monthly/i.test(t)) return 'monthly';
  return 'depot';
}

/** ETFs and funds are taxed every year on their value change (lager); shares only when sold. */
export function isLagerTaxed(holding) {
  return /etf|fund|fond/i.test(String(holding.assetType || '')) || /\betf\b|ucits/i.test(String(holding.name || ''));
}

export function holdingOwner(holding) {
  const account = INVESTMENT_ACCOUNTS.find((a) => a.platform === holding.platform);
  return account ? account.owner : holding.owner || 'Joint';
}

const isEmployeeShares = (h) => h.platform === 'EquatePlus';

/** Example holdings from the app's first start (sampleData.js); never real, so left out of the plan. */
export const DEMO_HOLDING_IDS = [
  'hold-nordnet-global',
  'hold-nordnet-norge',
  'hold-nordnet-novo',
  'hold-ibkr-vwce',
  'hold-ibkr-msft',
  'hold-kron-global',
  'hold-kron-bonds',
  'hold-coinbase-btc',
  'hold-savings-buffer',
];
export const isDemoHolding = (h) => DEMO_HOLDING_IDS.includes(h.id);

/** Holdings with value, cost, owner, sleeve and account kind; employee shares left out. */
export function planHoldings(holdings = [], ccy = 'DKK') {
  return holdings
    .filter((h) => !isEmployeeShares(h) && !isDemoHolding(h))
    .map((h) => {
      const m = computeHoldingMetrics(h, ccy);
      return {
        id: h.id,
        name: h.name,
        ticker: h.ticker || '',
        isin: h.isin || (String(h.notes || '').match(/ISIN\s+([A-Z]{2}[A-Z0-9]{9}\d)/) || [])[1] || '',
        quantity: Number(h.quantity) || 0,
        platform: h.platform,
        owner: holdingOwner(h),
        sleeve: classifySleeve(h),
        kind: accountKind(h),
        lager: isLagerTaxed(h),
        value: m.marketValue,
        cost: m.costBasis,
        gain: m.unrealizedGain,
        returnPct: m.returnPct,
      };
    });
}

/** Current split across the sleeves against the 50/25/25 target. */
export function allocation(rows) {
  const total = rows.reduce((t, r) => t + r.value, 0);
  const inStrategy = rows.filter((r) => r.sleeve !== 'other').reduce((t, r) => t + r.value, 0);
  const sleeves = [...SLEEVES, OTHER_SLEEVE].map((s) => {
    const value = rows.filter((r) => r.sleeve === s.id).reduce((t, r) => t + r.value, 0);
    return {
      ...s,
      value,
      pct: total > 0 ? value / total : 0,
      // The gap is measured on the whole portfolio, so money outside the strategy counts as "to move".
      targetValue: total * s.target,
      gap: total * s.target - value,
    };
  });
  return { total, inStrategy, sleeves };
}

// ---------- PMI ----------

/** ISM Manufacturing PMI readings sorted by month: [{ month: '2026-11', value: 55.4 }]. */
export function normalizePmi(readings = []) {
  const byMonth = new Map();
  for (const r of readings || []) {
    const month = String(r.month || '').slice(0, 7);
    const value = Number(r.value);
    if (/^\d{4}-\d{2}$/.test(month) && Number.isFinite(value) && value > 0 && value < 100) byMonth.set(month, value);
  }
  return [...byMonth.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([month, value]) => ({ month, value }));
}

/** ISM Manufacturing PMI, public monthly figures (released the first business day of the next month). */
export const DEFAULT_PMI = [
  ['2025-12', 47.9], ['2026-01', 52.6], ['2026-02', 52.4], ['2026-03', 52.7], ['2026-04', 52.7], ['2026-05', 54.0],
  ['2026-06', 53.3], ['2026-07', 55.6], ['2026-08', 54.6], ['2026-09', 54.5], ['2026-10', 55.5], ['2026-11', 55.4],
].map(([month, value]) => ({ month, value }));

/** The four phases of the business cycle as read from the PMI. */
export const PMI_PHASES = {
  1: { label: 'Early cycle', growth: 'up', rates: 'down', inflation: 'down', text: 'PMI below 50 and rising: growth is returning, rates and inflation are falling.' },
  2: { label: 'Expansion', growth: 'up, slowing', rates: 'flat', inflation: 'flat', text: 'PMI above 50 and rising: the economy grows, but the pace is slowing as the peak nears.' },
  3: { label: 'Slowdown', growth: 'down', rates: 'up', inflation: 'up', text: 'PMI above 50 and falling: growth slows while rates and inflation rise.' },
  4: { label: 'Recession', growth: 'down', rates: 'down', inflation: 'down', text: 'PMI below 50 and falling: the economy shrinks. The bottom is the buy point.' },
};

/**
 * How asset classes tend to do in each phase (up = 1, down = -1), from the matrix
 * "Investering gennem konjunkturcyklusser" in the book the owners use:
 * early cycle (growth low but improving), expansion (high and rising),
 * slowdown (high but falling), recession (low and falling).
 */
export const CYCLE_ASSETS = [
  { id: 'stocks', label: 'Stocks (tech)', sleeve: 'tech' },
  { id: 'crypto', label: 'Crypto', sleeve: 'crypto' },
  { id: 'commodities', label: 'Commodities', sleeve: 'commodities' },
  { id: 'bonds', label: 'Bonds' },
  { id: 'cash', label: 'Cash' },
  { id: 'property', label: 'Property' },
];
export const CYCLE_MATRIX = {
  1: { stocks: 1, crypto: 1, commodities: -1, bonds: -1, cash: -1, property: 1 },
  2: { stocks: 1, crypto: 1, commodities: 1, bonds: -1, cash: -1, property: 1 },
  3: { stocks: -1, crypto: -1, commodities: 1, bonds: 1, cash: 1, property: -1 },
  4: { stocks: -1, crypto: -1, commodities: -1, bonds: 1, cash: 1, property: -1 },
};

/**
 * Split for NEW money in each phase: the long-term 50/25/25 tilted toward what the matrix favours.
 * Early cycle: big tech and bitcoin. Expansion: everything works. Slowdown: gold and
 * other commodities hold up. Recession: back to the base split, with lump sums spread out.
 * Holdings are never sold to follow the tilt; it only steers new money.
 */
export const PHASE_TARGETS = {
  1: { tech: 0.55, crypto: 0.3, commodities: 0.15 },
  2: { tech: 0.5, crypto: 0.25, commodities: 0.25 },
  3: { tech: 0.45, crypto: 0.15, commodities: 0.4 },
  4: { tech: 0.5, crypto: 0.25, commodities: 0.25 },
};

export function targetsFor(sig) {
  const base = Object.fromEntries(SLEEVES.map((s) => [s.id, s.target]));
  return sig ? { ...base, ...PHASE_TARGETS[sig.phase] } : base;
}

/**
 * Business-cycle signal from the PMI. Below 45 has historically come before upturns (buy signal),
 * above 60 before downturns (sell signal); in between the plan just runs.
 * The phase uses the level (50 = growth or not) and the direction against the three months before.
 */
export function pmiSignal(readings, { buyBelow = 45, sellAbove = 60 } = {}) {
  const list = normalizePmi(readings);
  if (!list.length) return null;
  const latest = list[list.length - 1];
  const earlier = list.slice(-4, -1);
  const base = earlier.length ? earlier.reduce((t, r) => t + r.value, 0) / earlier.length : latest.value;
  const change = latest.value - base;
  const direction = Math.abs(change) < 0.3 ? 'flat' : change > 0 ? 'rising' : 'falling';
  const growing = latest.value >= 50;
  const phase = growing ? (direction === 'falling' ? 3 : 2) : direction === 'rising' ? 1 : 4;
  const signal = latest.value < buyBelow ? 'buy' : latest.value > sellAbove ? 'sell' : 'neutral';
  return { latest, change, direction, phase, phaseInfo: PMI_PHASES[phase], signal, readings: list, buyBelow, sellAbove };
}

/** What the PMI signal means for the plan: a headline, one line, and how many months to spread a lump sum over. */
export function pmiAdvice(sig) {
  if (!sig) return { title: 'Add the latest PMI', text: 'Enter the ISM Manufacturing PMI each month to get a business-cycle signal.', lumpMonths: 1 };
  const v = sig.latest.value;
  if (sig.signal === 'buy')
    return {
      title: 'Buy signal',
      text: `PMI ${v} is below ${sig.buyBelow}. Historically an upturn has followed: invest lump sums now and keep the monthly plan.`,
      lumpMonths: 1,
    };
  if (sig.signal === 'sell')
    return {
      title: 'Sell signal',
      text: `PMI ${v} is above ${sig.sellAbove}. Historically a downturn has followed: spread lump sums over 6 months, fill the tax buffer first and consider taking some profit.`,
      lumpMonths: 6,
    };
  if (sig.phase === 3)
    return {
      title: 'Late in the cycle',
      text: `PMI ${v} is falling from a high level. Keep the monthly plan, spread lump sums over 6 months and keep the tax buffer full.`,
      lumpMonths: 6,
    };
  if (sig.phase === 4)
    return {
      title: 'Getting close to a buy point',
      text: `PMI ${v} is falling below 50. Keep buying monthly; a reading under ${sig.buyBelow} has historically been the time to add more.`,
      lumpMonths: 3,
    };
  return {
    title: 'No signal: keep to the plan',
    text: `PMI ${v} is between ${sig.buyBelow} and ${sig.sellAbove}. Keep the monthly plan and spread lump sums over 3 months.`,
    lumpMonths: 3,
  };
}

// ---------- Monthly plan ----------

/**
 * Switches inside an ASK: holdings outside the 50/25/25 plan are sold and the money buys the
 * missing parts inside the same ASK. That costs no extra tax and needs no new money.
 * Parts that only some people can hold (crypto, when Christian buys only broad ETFs) come first.
 * Tech is never switched out: an ASK is taxed at 17% whoever owns it, so moving tech from one
 * ASK to the other would only cost trading fees.
 */
export function askSwitchPlan({ rows, people, year, targets, extra = 0, waitForProfit = [] }) {
  const waiting = new Set(waitForProfit);
  const after = rows.reduce((t, r) => t + r.value, 0) + extra;
  const have = (id) => rows.filter((r) => r.sleeve === id).reduce((t, r) => t + r.value, 0);
  const need = Object.fromEntries(SLEEVES.map((s) => [s.id, Math.max(0, after * targets[s.id] - have(s.id))]));
  const allowedBy = (p) => (p.sleeves?.length ? p.sleeves : SLEEVES.map((s) => s.id));
  const sells = [];
  const buys = { tech: 0, crypto: 0, commodities: 0 };
  const switchable = (r) => r.kind === 'ask' && r.sleeve === 'other' && !(waiting.has(r.id) && r.gain < 0);
  const owners = [...new Set(rows.filter(switchable).map((r) => r.owner))];
  for (const owner of owners) {
    const person = people.find((p) => p.owner === owner);
    const mine = person ? allowedBy(person) : SLEEVES.map((s) => s.id);
    const othersCan = new Set(people.filter((p) => p.owner !== owner).flatMap(allowedBy));
    // Parts only this person can hold come first; parts others can hold too share by their gaps.
    const groups = [mine.filter((x) => !othersCan.has(x)), mine.filter((x) => othersCan.has(x))];
    for (const r of rows.filter((x) => x.owner === owner && switchable(x)).sort((a, b) => b.value - a.value)) {
      let left = r.value;
      for (const group of groups) {
        const gapSum = group.reduce((t, id) => t + need[id], 0);
        if (gapSum <= 0 || left <= 0) continue;
        const use = Math.min(left, gapSum);
        for (const id of group) {
          const x = (use * need[id]) / gapSum;
          buys[id] += x;
          need[id] -= x;
        }
        left -= use;
      }
      if (r.value - left >= 1) sells.push({ holding: r, amount: round(r.value - left), from: 'other', loss: r.gain < 0 });
    }
  }
  return { sells, buys, total: round(buys.tech + buys.crypto + buys.commodities) };
}

/**
 * Where this month's money goes, for the household as one economy. All money is pooled and placed
 * where it is taxed least: ASKs with deposit room first (17%), then normal accounts by the owner's
 * current share-tax rate (27% before 42%). Someone who buys only broad ETFs (Christian) gets tech;
 * crypto and commodities go to accounts that allow them. Gaps against 50/25/25 are filled first.
 * people: [{ owner, monthly, lumpSum, sleeves?, askDeposited }]; marginal: { owner: 27 | 42 }
 * overflowToFund (Janne, 2026-12-27): nothing new in the normal accounts. Each person's money goes to
 * their own ASK while it has room, the rest is set aside for the Qube fund (`toFund`), so nobody ends
 * up owing the other for a month's buys.
 */
export function monthlyPlan({ rows, people: everyone, pmi = null, year = new Date().getFullYear(), month = new Date().getMonth() + 1, marginal = {}, waitForProfit = [], overflowToFund = false }) {
  const lumpMonths = pmiAdvice(pmi).lumpMonths;
  // People start investing from their start month ('2027-01'); before that they put in nothing.
  const ym = `${year}-${String(month).padStart(2, '0')}`;
  const people = everyone.filter((p) => !p.startMonth || ym >= p.startMonth);
  const notYet = everyone.filter((p) => p.startMonth && ym < p.startMonth).map((p) => ({ owner: p.owner, from: p.startMonth }));
  // Measured on the whole portfolio, like the split card: holdings outside the strategy
  // are meant to move into it over time.
  const portfolioValue = rows.reduce((t, r) => t + r.value, 0);
  const cap = taxYear(year).askCap;
  const toFund = [];
  const contributions = people.map((p) => {
    const lump = num(p.lumpSum);
    const lumpNow = lump > 0 ? lump / lumpMonths : 0;
    let amount = num(p.monthly) + lumpNow;
    if (overflowToFund) {
      const over = Math.max(0, amount - Math.max(0, cap - askUsedOf(p)));
      if (over >= 1) toFund.push({ owner: p.owner, amount: round(over) });
      amount -= over;
    }
    return { owner: p.owner, amount, lumpNow, lumpLeft: lump - lumpNow };
  });
  const total = contributions.reduce((t, c) => t + c.amount, 0);
  const after = portfolioValue + total;
  const targets = targetsFor(pmi);
  const need = {};
  for (const s of SLEEVES) {
    const have = rows.filter((r) => r.sleeve === s.id).reduce((t, r) => t + r.value, 0);
    need[s.id] = Math.max(0, after * targets[s.id] - have);
  }
  // Parts bought by switching inside an ASK need no new money.
  const switches = askSwitchPlan({ rows, people, year, targets, extra: total, waitForProfit });
  for (const s of SLEEVES) need[s.id] = Math.max(0, need[s.id] - switches.buys[s.id]);

  const all = SLEEVES.map((s) => s.id);
  const accounts = [];
  for (const p of people) {
    const allowed = p.sleeves?.length ? p.sleeves : all;
    const room = Math.max(0, cap - askUsedOf(p));
    if (room > 0) accounts.push({ owner: p.owner, kind: 'ask', rate: ASK_TAX, room, allowed, broadOnly: Boolean(p.broadOnly), buys: {} });
    if (!overflowToFund) accounts.push({ owner: p.owner, kind: 'depot', rate: marginal[p.owner] || SHARE_TAX_LOW, room: Infinity, allowed, broadOnly: Boolean(p.broadOnly), buys: {} });
  }
  accounts.sort((x, y) => x.rate - y.rate || (x.kind === 'ask' ? -1 : 1));

  const cheap = accounts.filter((acc) => acc.rate < SHARE_TAX_HIGH);
  // Only a 42% account open in December while the ASK cap rises on 1 January: keep the money
  // for January instead (a few weeks' wait for 17% instead of 42%).
  const capRises = taxYear(year + 1).askCap > cap;
  if (!cheap.length && total > 0 && month === 12 && capRises) {
    return {
      total: round(total),
      lumpMonths,
      targets,
      switches,
      waiting: [],
      notYet,
      holdBack: contributions.filter((c) => c.amount >= 1).map((c) => ({ owner: c.owner, amount: round(c.amount), until: `${year + 1}-01` })),
      contributions: contributions.map((c) => ({ ...c, amount: round(c.amount), lumpNow: round(c.lumpNow), lumpLeft: round(c.lumpLeft) })),
      accounts: [],
      transfers: [],
      toFund,
    };
  }
  const usable = cheap.length ? cheap : accounts;
  const share = Object.fromEntries(contributions.map((c) => [c.owner, total > 0 ? c.amount / total : 0]));
  const place = (sleeve, amount) => {
    let left = amount;
    const fits = usable.filter((acc) => acc.allowed.includes(sleeve));
    // Accounts with the same tax rate (e.g. both ASKs) share by each owner's contribution.
    const rates = [...new Set(fits.map((acc) => `${acc.rate}|${acc.kind}`))];
    for (const key of rates) {
      for (let pass = 0; pass < 3 && left > 0.005; pass += 1) {
        const group = fits.filter((acc) => `${acc.rate}|${acc.kind}` === key && acc.room > 0.005);
        if (!group.length) break;
        const w = group.reduce((t, acc) => t + (share[acc.owner] || 0), 0);
        const start = left;
        for (const acc of group) {
          const want = w > 0 ? (start * (share[acc.owner] || 0)) / w : start / group.length;
          const x = Math.min(want, acc.room, left);
          if (x <= 0) continue;
          acc.buys[sleeve] = (acc.buys[sleeve] || 0) + x;
          acc.room -= x;
          left -= x;
        }
        if (Math.abs(start - left) < 0.005) break;
      }
    }
    return amount - left;
  };

  const needSum = Object.values(need).reduce((t, v) => t + v, 0);
  let placed = 0;
  if (needSum > 0) {
    const scale = Math.min(1, total / needSum);
    for (const s of SLEEVES) placed += place(s.id, need[s.id] * scale);
  }
  // The rest by the target split; parts no low-tax account can hold this month are spread
  // over the parts that can (e.g. crypto waits until there is ASK room again).
  let leftover = total - placed;
  for (let round2 = 0; round2 < 3 && leftover > 0.5; round2 += 1) {
    const open = SLEEVES.filter((s) => usable.some((acc) => acc.allowed.includes(s.id) && acc.room > 0));
    const w = open.reduce((t, s) => t + targets[s.id], 0);
    if (!w) break;
    let got = 0;
    for (const s of open) got += place(s.id, (leftover * targets[s.id]) / w);
    leftover -= got;
  }

  const out = accounts
    .map((acc) => {
      // Round each buy, then fix the largest so the account total stays a whole, exact sum.
      const raw = Object.values(acc.buys).reduce((t, v) => t + v, 0);
      const keys = Object.keys(acc.buys).filter((k) => acc.buys[k] >= 1);
      if (keys.length) {
        const big = keys.reduce((a, b) => (acc.buys[a] >= acc.buys[b] ? a : b));
        const others = keys.filter((k) => k !== big).reduce((t, k) => t + round(acc.buys[k]), 0);
        acc.buys[big] = round(raw) - others;
      }
      const buys = Object.entries(acc.buys)
        .filter(([, v]) => v >= 1)
        .map(([sleeve, v]) => ({ sleeve, amount: round(v), idea: (ETF_IDEAS[sleeve] || []).find((e) => !acc.broadOnly || e.broad) || null, parts: splitBuy(sleeve, v, acc.broadOnly, acc.kind) }));
      return { owner: acc.owner, kind: acc.kind, rate: acc.rate, amount: buys.reduce((t, b) => t + b.amount, 0), buys };
    })
    .filter((acc) => acc.amount > 0);

  // Who moves money to whom, so each account gets what the plan puts there.
  const balance = contributions.map((c) => ({
    owner: c.owner,
    diff: out.filter((acc) => acc.owner === c.owner).reduce((t, acc) => t + acc.amount, 0) - c.amount,
  }));
  const transfers = [];
  const givers = balance.filter((b) => b.diff < -0.5).map((b) => ({ ...b, diff: -b.diff }));
  for (const r of balance.filter((b) => b.diff > 0.5)) {
    let needIn = r.diff;
    for (const g of givers) {
      const x = Math.min(needIn, g.diff);
      if (x >= 1) transfers.push({ from: g.owner, to: r.owner, amount: round(x) });
      g.diff -= x;
      needIn -= x;
    }
  }

  return {
    total: round(total),
    lumpMonths,
    targets,
    switches,
    waiting: overflowToFund ? [] : SLEEVES.filter((s) => !usable.some((acc) => acc.allowed.includes(s.id))).map((s) => s.id),
    notYet,
    holdBack: [],
    contributions: contributions.map((c) => ({ ...c, amount: round(c.amount), lumpNow: round(c.lumpNow), lumpLeft: round(c.lumpLeft) })),
    accounts: out,
    transfers,
    toFund,
  };
}

/**
 * This month's trades in the order of the month's list: the buys per account (buys under 500 are
 * not worth a trade and are folded into the account's largest), the switches inside the ASK (the
 * sells, then the buys with that money) and the loss sales before 31 December.
 * Each: { id, step: 'buy' | 'switch-sell' | 'switch-buy' | 'harvest', owner, kind, type, sleeve,
 * name, isin, amount, holding?, loss?, saving? }. The ids are the ones the month's ticks are saved under.
 */
export function monthTrades({ plan, ideas = [], people = [] }) {
  const out = [];
  for (const acc of plan.accounts) {
    const parts = acc.buys.flatMap((b) => b.parts.map((part) => ({ b, part: { ...part } })));
    const biggest = parts.reduce((a, x) => (!a || x.part.amount > a.part.amount ? x : a), null);
    for (const x of parts) if (x !== biggest && x.part.amount < 500) { biggest.part.amount += x.part.amount; x.part.amount = 0; }
    for (const b of acc.buys) {
      for (const part of parts.filter((x) => x.b === b && x.part.amount > 0).map((x) => x.part)) {
        out.push({
          id: `buy-${acc.owner}-${acc.kind}-${b.sleeve}-${part.idea ? part.idea.isin : ''}`,
          step: 'buy',
          owner: acc.owner,
          kind: acc.kind,
          type: 'buy',
          sleeve: b.sleeve,
          idea: part.idea,
          name: part.idea && part.idea.isin ? part.idea.name : '',
          isin: part.idea ? part.idea.isin : '',
          amount: part.amount,
        });
      }
    }
  }
  const sw = plan.switches;
  if (sw.total > 0 && sw.sells.length) {
    const who = sw.sells[0].holding.owner;
    for (const x of sw.sells) {
      out.push({ id: `switch-sell-${who}-${x.holding.id}`, step: 'switch-sell', owner: who, kind: 'ask', type: 'sell', sleeve: 'other', holding: x.holding, name: x.holding.name, isin: x.holding.isin, amount: x.amount, loss: x.loss });
    }
    const whoBroad = Boolean(people.find((p) => p.owner === who)?.broadOnly);
    for (const k of SLEEVES.map((s) => s.id).filter((x) => sw.buys[x] >= 1)) {
      for (const part of splitBuy(k, sw.buys[k], whoBroad)) {
        out.push({ id: `switch-buy-${who}-${k}-${part.idea ? part.idea.isin : ''}`, step: 'switch-buy', owner: who, kind: 'ask', type: 'buy', sleeve: k, idea: part.idea, name: part.idea ? part.idea.name : '', isin: part.idea ? part.idea.isin : '', amount: part.amount });
      }
    }
  }
  for (const i of ideas.filter((x) => x.kind === 'harvest')) {
    out.push({ id: `harvest-${i.holding.id}`, step: 'harvest', owner: i.holding.owner, kind: 'depot', type: 'sell', sleeve: i.holding.sleeve, holding: i.holding, name: i.holding.name, isin: i.holding.isin, amount: round(i.holding.value), saving: i.saving });
  }
  return out;
}

// ---------- Tax ----------

/**
 * Tax buffer: an ETF outside the ASK to sell from when the tax falls due. An ETF on lager
 * has already been taxed on its gains each year, so selling it adds no new tax. ASK tax is
 * taken from the ASK's own cash, so that cash should cover it.
 */
export function bufferSuggestion({ rows, tax, askCash = {} }) {
  return tax
    .filter((t) => t.total > 0)
    .map((t) => {
      // Shared economy: any ETF outside an ASK can pay the tax; the owner's own and those outside the strategy first.
      const candidates = rows
        .filter((r) => r.kind !== 'ask' && r.lager)
        .sort(
          (a, b) =>
            (a.owner === t.owner ? -1 : 0) - (b.owner === t.owner ? -1 : 0) ||
            (a.sleeve === 'other' ? -1 : 0) - (b.sleeve === 'other' ? -1 : 0) ||
            b.value - a.value
        );
      const etf = candidates[0] || null;
      const cash = num(askCash[t.owner]);
      return {
        owner: t.owner,
        personalOwed: t.personalOwed,
        askTax: t.askTax,
        etf,
        covered: etf ? etf.value >= t.personalOwed : t.personalOwed === 0,
        shortfall: round(Math.max(0, t.personalOwed - (etf ? etf.value : 0))),
        askCashShort: round(Math.max(0, t.askTax - cash)),
      };
    });
}

/**
 * What selling a share and buying it back costs, round trip: Saxo's currency fee 0.25% each way
 * on foreign shares plus commission, taken as 0.6% of the value and at least 60 kr.
 */
export const HARVEST_COST = { pct: 0.006, min: 60 };
export const harvestCost = (value) => Math.max(HARVEST_COST.min, num(value) * HARVEST_COST.pct);

/**
 * Sell ideas, newest thinking first:
 * - ASK holdings outside the strategy: switch inside the ASK (no extra tax, the ASK is taxed on lager).
 * - Shares outside the ASK with a loss: sell before 31 December to set the loss against this year's share income,
 *   once the owner's ASK is full, when the tax saved beats the trading costs and unless marked keep.
 * - Shares outside the ASK with a gain while above the 27% limit: wait to January if next year's limit is higher.
 * - PMI sell signal: take some profit from the biggest winner into the buffer.
 */
export function sellIdeas({ rows, tax, year, month, pmi = null, alloc, people = [], waitForProfit = [], keep = [] }) {
  const ideas = [];
  // Loss sales wait until the owner's ASK is full and the money goes to single shares in the
  // normal account (Janne, 2026-12-10). An owner without plan settings is not held back.
  const askFull = (owner) => {
    const p = people.find((x) => x.owner === owner);
    return !p || askUsedOf(p) >= taxYear(year).askCap;
  };
  const monthlyIn = people.reduce((t, p) => t + num(p.monthly), 0);
  const switchPlan = askSwitchPlan({ rows, people, year, targets: targetsFor(pmi), extra: monthlyIn, waitForProfit });
  for (const r of rows.filter((x) => waitForProfit.includes(x.id) && x.kind === 'ask' && x.sleeve === 'other' && x.gain < 0)) {
    ideas.push({
      kind: 'hold',
      holding: r,
      title: `Waiting for ${r.name} to be in plus`,
      text: `Now ${Math.round(r.returnPct ?? 0)}%. It is switched into the plan once it is in plus. Inside an ASK the wait has no tax effect either way.`,
      amount: round(r.value),
    });
  }
  const switched = new Set();
  for (const x of switchPlan.sells) {
    switched.add(x.holding.id);
    ideas.push({
      kind: 'switch',
      holding: x.holding,
      title: `Switch ${x.holding.name}`,
      text: `Outside the 50/25/25 plan. Sell inside ${x.holding.owner}'s ASK and buy ${Object.entries(switchPlan.buys)
        .filter(([, v]) => v >= 1)
        .map(([k]) => k)
        .join(' and ')} there: the switch costs no extra tax.`,
      amount: x.amount,
    });
  }
  const under = [...(alloc?.sleeves || [])].filter((s) => s.id !== 'other').sort((a, b) => b.gap - a.gap)[0];
  const next = taxYear(year + 1);
  const thisYear = taxYear(year);
  for (const r of rows) {
    const t = tax.find((x) => x.owner === r.owner);
    if (r.kind === 'ask' && r.sleeve === 'other' && r.value > 0 && !switched.has(r.id) && !(waitForProfit.includes(r.id) && r.gain < 0)) {
      ideas.push({
        kind: 'switch',
        holding: r,
        title: `Switch ${r.name}`,
        text: `Outside the 50/25/25 plan. Sell inside the ASK and buy ${under ? under.label.toLowerCase() : 'the plan'}: the switch itself costs no extra tax.`,
        amount: round(r.value),
      });
    }
    if (r.kind !== 'ask' && !r.lager && r.gain < 0 && month >= 9 && !keep.includes(r.id) && askFull(r.owner)) {
      const rate = t ? t.marginal : SHARE_TAX_LOW;
      // Only worth it when the tax saved beats selling and buying back (HARVEST_COST).
      if ((-r.gain * rate) / 100 <= harvestCost(r.value)) continue;
      ideas.push({
        kind: 'harvest',
        holding: r,
        title: `Sell ${r.name} before 31 Dec`,
        text: `The loss of ${round(-r.gain).toLocaleString('en-US')} counts against this year's share income at ${rate}% (saves about ${round(-r.gain * rate / 100).toLocaleString('en-US')}). Buy back later or move the money to the plan.`,
        amount: round(r.value),
        saving: round((-r.gain * rate) / 100),
      });
    }
    if (r.kind !== 'ask' && !r.lager && r.gain > 0 && t && t.marginal === SHARE_TAX_HIGH && next.threshold > thisYear.threshold && month >= 9) {
      ideas.push({
        kind: 'wait',
        holding: r,
        title: `Wait to sell ${r.name}`,
        text: `This year it would be taxed at 42%. From 1 January the 27% limit is ${next.threshold.toLocaleString('en-US')}${next.agreed ? ' (agreed)' : ''}.`,
        amount: round(r.value),
      });
    }
  }
  // ETFs in a normal account are taxed every year at the share-income rate. Once the tax buffer
  // has paid this year's tax, sell the rest (no new tax: the gain is already taxed) and put it in
  // the ASK if there is room this year or next.
  for (const t of tax) {
    const etfs = rows.filter((r) => r.owner === t.owner && r.kind !== 'ask' && r.lager && !isBufferEtf(r));
    const surplus = etfs.reduce((x, r) => x + r.value, 0) - num(t.personalOwed);
    const person = people.find((p) => p.owner === t.owner);
    // Next year's room: until 2027 the cap is measured on the ASK's value at 1 January.
    const next = taxYear(year + 1);
    const askValue = rows.filter((r) => r.owner === t.owner && r.kind === 'ask').reduce((x, r) => x + r.value, 0);
    const roomNext = Math.max(0, next.askCap - (next.capOnDeposits ? num(person?.askDeposited) : askValue));
    if (surplus >= 1000 && roomNext > 0) {
      ideas.push({
        kind: 'move',
        holding: etfs.sort((a, b) => a.value - b.value)[0],
        title: `Move ${t.owner}'s ETFs from the normal account to the ASK`,
        text: `${etfs.map((r) => r.name).join(' and ')} are taxed every year at ${t.marginal}% there. Keep ${round(t.personalOwed).toLocaleString('en-US')} for the tax in spring, then sell the rest (no new tax, the gain is already taxed) and put it in the ASK at 17%.`,
        amount: round(Math.min(surplus, roomNext)),
      });
    }
  }
  if (pmi?.signal === 'sell') {
    const winner = rows.filter((r) => r.gain > 0).sort((a, b) => b.gain - a.gain)[0];
    if (winner)
      ideas.push({
        kind: 'profit',
        holding: winner,
        title: `Take some profit in ${winner.name}`,
        text: 'The PMI gives a sell signal. Moving part of the biggest winner to the tax buffer locks in some of the gain.',
        amount: round(winner.gain),
      });
  }
  const order = { harvest: 0, switch: 1, move: 2, hold: 3, wait: 4, profit: 5 };
  return ideas.sort((a, b) => order[a.kind] - order[b.kind] || b.amount - a.amount);
}

// ---------- Return over time ----------

/** Adds today's value and cost to the snapshot list (one per day, latest wins). */
export function addSnapshot(snapshots = [], { date, value, cost }) {
  const list = (snapshots || []).filter((s) => s.date !== date);
  list.push({ date, value: round(value), cost: round(cost) });
  return list.sort((a, b) => a.date.localeCompare(b.date)).slice(-800);
}

// ---------- Saved settings ----------

const PERSON_DEFAULTS = {
  buys: null,
  startMonth: '',
  monthly: 0,
  lumpSum: 0,
  broadOnly: false,
  askDeposited: 0,
  askCash: 0,
  realisedDepot: 0,
  realisedAsk: 0,
  depotEtfGainAtStart: 0,
  prepaid: 0,
};

/** The plan's saved settings, with defaults for anything missing. PMI figures merge with the built-in list. */
export function normalizeInvestPlan(plan = {}) {
  const p = plan && typeof plan === 'object' ? plan : {};
  const people = p.people && typeof p.people === 'object' ? { ...p.people } : {};
  // Version 1 had a 100,000 lump sum for Christian as a default; it was dropped.
  if ((Number(p.version) || 1) < 2 && people.Christian && Number(people.Christian.lumpSum) === 100000) {
    people.Christian = { ...people.Christian, lumpSum: 0 };
  }
  // Version 3: Christian may buy any ETF (also thematic and crypto ETFs), not only broad ones.
  if ((Number(p.version) || 1) < 3 && people.Christian) {
    people.Christian = { ...people.Christian, broadOnly: false, buys: null };
  }
  // Version 4: Christian starts investing in January 2027.
  if ((Number(p.version) || 1) < 4 && people.Christian && !people.Christian.startMonth) {
    people.Christian = { ...people.Christian, startMonth: '2027-01' };
  }
  const person = (owner, defaults) => {
    const out = { ...PERSON_DEFAULTS, ...defaults, ...(people[owner] || {}) };
    for (const k of Object.keys(PERSON_DEFAULTS)) if (!['broadOnly', 'buys', 'startMonth'].includes(k)) out[k] = num(out[k]);
    out.startMonth = /^\d{4}-\d{2}$/.test(String(out.startMonth || '')) ? out.startMonth : '';
    out.broadOnly = Boolean(out.broadOnly);
    const ids = SLEEVES.map((x) => x.id);
    const chosen = Array.isArray(out.buys) ? out.buys.filter((x) => ids.includes(x)) : null;
    out.buys = chosen && chosen.length ? chosen : defaults.buys || ids;
    return out;
  };
  return {
    version: 4,
    people: {
      Janne: person('Janne', { monthly: 5000 }),
      Christian: person('Christian', { monthly: 5000, startMonth: '2027-01' }),
    },
    fund: normalizeFund(p.fund),
    pmi: normalizePmi([...DEFAULT_PMI, ...(Array.isArray(p.pmi) ? p.pmi : [])]),
    snapshots: Array.isArray(p.snapshots) ? p.snapshots.filter((s) => s && s.date) : [],
    // Holdings (ids) to keep until they are in plus instead of switching them now.
    waitForProfit: Array.isArray(p.waitForProfit) ? p.waitForProfit.map(String) : [],
    keep: Array.isArray(p.keep) ? p.keep.map(String) : [],
    // Ticked to-do steps per month: { '2026-12': ['move-Janne-Christian', ...] }; last 12 months kept.
    done: Object.fromEntries(
      Object.entries(p.done && typeof p.done === 'object' ? p.done : {})
        .filter(([k, v]) => /^\d{4}-\d{2}$/.test(k) && Array.isArray(v))
        .sort((a, b) => a[0].localeCompare(b[0]))
        .slice(-12)
    ),
  };
}

/** People in the plan's input format; `sleeves` lists the parts a person buys (empty = all). */
export function planPeople(settings) {
  return Object.entries(settings.people).map(([owner, s]) => ({
    owner,
    ...s,
    sleeves: s.buys.length < SLEEVES.length ? s.buys : [],
  }));
}

// ---------- One-tap import ----------

/**
 * Data handed over in a link (#plan-import=<base64url JSON>), so it never sits in the repo.
 * Shape: { platform, owner, holdings: [{ name, accountType, assetType, quantity, avgCost, currentPrice }], people: { Janne: {...} } }
 * Returns null when the payload is not valid.
 */
export function parsePlanImport(encoded) {
  try {
    const b64 = String(encoded || '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    const json = new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)));
    const data = JSON.parse(json);
    const platform = String(data.platform || '').trim();
    const owner = String(data.owner || '').trim();
    if (!platform || !owner || !Array.isArray(data.holdings)) return null;
    const holdings = data.holdings
      .map((h) => ({
        name: String(h.name || '').trim(),
        ticker: String(h.ticker || '').trim(),
        accountType: String(h.accountType || '').trim(),
        assetType: String(h.assetType || 'Stocks'),
        quantity: num(h.quantity),
        avgCost: num(h.avgCost),
        currentPrice: num(h.currentPrice),
        currency: String(h.currency || 'DKK'),
      }))
      .filter((h) => h.name && h.quantity > 0 && h.currentPrice > 0);
    if (!holdings.length) return null;
    const people = {};
    for (const [who, patch] of Object.entries(data.people || {})) {
      if (patch && typeof patch === 'object') {
        people[who] = Object.fromEntries(Object.entries(patch).filter(([k]) => k in PERSON_DEFAULTS && k !== 'buys' && k !== 'startMonth').map(([k, v]) => [k, k === 'broadOnly' ? Boolean(v) : num(v)]));
      }
    }
    return { platform, owner, holdings, people };
  } catch {
    return null;
  }
}

/** base64url JSON for parsePlanImport (used to make the link). */
export function encodePlanImport(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// ---------- Where the plan takes us in 12 months ----------

const ACCOUNT_KEYS = (rows) => [...new Set(rows.map((r) => `${r.owner}|${r.kind === 'ask' ? 'ask' : 'depot'}`))];

function snapshotOf(rows) {
  const live = rows.filter((r) => r.value >= 1);
  const total = live.reduce((t, r) => t + r.value, 0);
  const sleeves = Object.fromEntries([...SLEEVES, OTHER_SLEEVE].map((s) => [s.id, live.filter((r) => r.sleeve === s.id).reduce((t, r) => t + r.value, 0)]));
  const accounts = ACCOUNT_KEYS(live).map((key) => {
    const [owner, kind] = key.split('|');
    const hs = live.filter((r) => r.owner === owner && (r.kind === 'ask' ? 'ask' : 'depot') === kind);
    return { owner, kind, value: hs.reduce((t, r) => t + r.value, 0), holdings: hs.map((r) => ({ name: r.name, sleeve: r.sleeve, value: round(r.value) })).sort((a, b) => b.value - a.value) };
  });
  return { total: round(total), sleeves, accounts };
}

/**
 * Runs the plan month by month for 12 months, with no market movement, so it shows where the
 * money goes rather than a forecast of returns: this month's switches and loss sales, every
 * month's buys, the spring tax paid from the buffer, then ETFs left in normal accounts moved
 * to the ASK. people: planPeople(...); tax: taxOwed(...) for this year. deposits: money put in on top of
 * the monthly amounts, { 'YYYY-MM': { owner: kr } } (January 2027: what is left of the Demant sale).
 */
export function projectYear({ rows, people, pmi = null, year, month, marginal = {}, tax = [], waitForProfit = [], keep = [], overflowToFund = false, deposits = {} }) {
  let state = rows.map((r) => ({ ...r }));
  const deposited = Object.fromEntries(people.map((p) => [p.owner, num(p.askDeposited)]));
  // ASK cap use: in the first year askDeposited is the estimate; from the next 1 January
  // (until 2027) it is the ASK's value that day plus what is put in during the year.
  const used = Object.fromEntries(people.map((p) => [p.owner, num(p.askDeposited)]));
  const extra = Object.fromEntries(people.map((p) => [p.owner, 0]));
  const events = { newMoney: 0, invested: 0, switched: 0, harvested: 0, taxPaid: 0, moved: 0, heldBack: 0, toFund: 0, deposited: 0 };
  const buy = (owner, kind, sleeve, amount, name) => {
    if (amount < 1) return;
    let r = state.find((x) => x.owner === owner && x.kind === kind && x.sleeve === sleeve && x.name === name);
    if (!r) {
      r = { id: `p-${owner}-${kind}-${sleeve}-${name}`, name, owner, kind, sleeve, lager: kind === 'ask' || !/single shares/.test(name), value: 0, cost: 0, gain: 0 };
      state.push(r);
    }
    r.value += amount;
    r.cost += amount;
  };
  // This month's loss sales in normal accounts (the same ones the sell ideas suggest): the money
  // is invested again next month.
  const harvest = new Set(
    sellIdeas({ rows, tax, year, month, pmi, alloc: allocation(rows), people, waitForProfit, keep })
      .filter((i) => i.kind === 'harvest')
      .map((i) => i.holding.id)
  );
  for (const r of state.filter((x) => harvest.has(x.id))) {
    extra[r.owner] = (extra[r.owner] || 0) + r.value;
    events.harvested += r.value;
    r.value = 0;
  }
  let y = year;
  let m = month;
  for (let i = 0; i < 12; i += 1) {
    const ym = `${y}-${String(m).padStart(2, '0')}`;
    events.newMoney += people.filter((p) => !p.startMonth || ym >= p.startMonth).reduce((t, p) => t + num(p.monthly), 0);
    for (const [owner, kr] of Object.entries(deposits[ym] || {})) {
      extra[owner] = (extra[owner] || 0) + num(kr);
      events.deposited += num(kr);
    }
    if (i > 0 && m === 1) {
      for (const p of people) {
        used[p.owner] = taxYear(y).capOnDeposits
          ? deposited[p.owner]
          : state.filter((r) => r.owner === p.owner && r.kind === 'ask').reduce((t, r) => t + r.value, 0);
      }
    } else if (taxYear(y).capOnDeposits) {
      for (const p of people) used[p.owner] = deposited[p.owner];
    }
    const ppl = people.map((p) => ({ ...p, askDeposited: deposited[p.owner], askUsed: used[p.owner], monthly: num(p.monthly) + (extra[p.owner] || 0) }));
    for (const k of Object.keys(extra)) extra[k] = 0;
    const plan = monthlyPlan({ rows: state.filter((r) => r.value >= 1), people: ppl, pmi, year: y, month: m, marginal, waitForProfit, overflowToFund });
    events.toFund += plan.toFund.reduce((t, x) => t + x.amount, 0);
    if (i === 0) {
      for (const x of plan.switches.sells) {
        const r = state.find((z) => z.id === x.holding.id);
        if (r) r.value = Math.max(0, r.value - x.amount);
      }
      const switcher = plan.switches.sells[0]?.holding.owner;
      const broad = Boolean(people.find((p) => p.owner === switcher)?.broadOnly);
      for (const [k, v] of Object.entries(plan.switches.buys)) for (const part of splitBuy(k, v, broad)) buy(switcher, 'ask', k, part.amount, part.idea ? part.idea.name : k);
      events.switched = plan.switches.total;
    }
    for (const acc of plan.accounts) {
      if (acc.kind === 'ask') {
        deposited[acc.owner] += acc.amount;
        used[acc.owner] += acc.amount;
      }
      events.invested += acc.amount;
      for (const b of acc.buys) for (const part of b.parts) buy(acc.owner, acc.kind, b.sleeve, part.amount, part.idea ? part.idea.name : b.sleeve);
    }
    for (const h of plan.holdBack || []) {
      extra[h.owner] = (extra[h.owner] || 0) + h.amount;
      events.heldBack += h.amount;
    }
    if (m === 3) {
      // Spring: this year's personal tax is paid from ETFs in the normal account (the buffer).
      for (const t of tax) {
        let left = num(t.personalOwed);
        const buffer = state
          .filter((r) => r.owner === t.owner && r.kind !== 'ask' && r.lager && r.value > 0)
          .sort((a, b) => (a.sleeve === 'other' ? -1 : 0) - (b.sleeve === 'other' ? -1 : 0) || b.value - a.value);
        for (const r of buffer) {
          const x = Math.min(r.value, left);
          r.value -= x;
          left -= x;
        }
        events.taxPaid += num(t.personalOwed) - left;
      }
    }
    if (m === 4) {
      // After the tax: ETFs left in normal accounts (not the Nasdaq buffer) move to the ASK.
      for (const r of state.filter((x) => x.kind !== 'ask' && x.lager && x.value > 0 && !isBufferEtf(x))) {
        // Holdings in a normal account are only moved into free ASK room, never into the fund.
        const free = taxYear(y).askCap - used[r.owner] - num(people.find((p) => p.owner === r.owner)?.monthly) - (extra[r.owner] || 0);
        const x = overflowToFund ? Math.min(r.value, Math.max(0, free)) : r.value;
        extra[r.owner] = (extra[r.owner] || 0) + x;
        events.moved += x;
        r.value -= x;
      }
    }
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  // Money still held back at the end goes uninvested; count it as cash so totals add up.
  const cash = Object.values(extra).reduce((t, v) => t + v, 0);
  const endMonth = `${y}-${String(m === 1 ? 12 : m - 1).padStart(2, '0')}`;
  return {
    now: snapshotOf(rows),
    later: snapshotOf(state),
    events: Object.fromEntries(Object.entries(events).map(([k, v]) => [k, round(v)])),
    cash: round(cash),
    endMonth: m === 1 ? `${y - 1}-12` : endMonth,
    deposited: Object.fromEntries(Object.entries(deposited).map(([k, v]) => [k, round(v)])),
  };
}
