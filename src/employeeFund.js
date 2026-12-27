// The fund at Christian's work ("Qube fund") in the 2027 strategy (Janne, 2026-12-27). Pure functions.
//
// It is a part of its own beside the 50/25/25 (it is neither tech, crypto nor commodities), with no
// limit on its share: they want as much in it as they are allowed, at high risk (Janne, 2026-12-27).
// Not in an aktiesparekonto: aktiesparekontoloven § 5 wants papers traded on a regulated market or
// MTF, or a share-based fund on Skat's list.
//
// Tax: kapitalindkomst on lager (Janne, 2026-12-27): the year's change in value is taxed every year, a loss is
// deductible; rubrik 422 on the årsopgørelse (foreign investeringsselskab).
// The gain first eats the owner's own interest deduction (kommune- + kirkeskat, + 8 % on the first
// 50,000 kr of negative kapitalindkomst, personskatteloven § 11); only what is left above 0 is taxed as
// positive kapitalindkomst: about 37 % up to the bundfradrag, 42 % above it. So the rate is about 24 % as long
// as Christian's interest less the gain stays above 50,000 kr (his half for 2027: about 164,000), 32 % on
// the part that brings it from 50,000 to 0. Expected from 2028 (agreed, not passed, December 2026): no deduction
// for negative kapitalindkomst above 150,000 kr for a single person; add it here once it is law.
// A loss can only be deducted when Skat was told about the purchase by 1 July of the year after it
// (Den juridiske vejledning C.B.4.3.4): 1 July 2028 for what is bought in 2027.
//
// The fund is Q4U, a Cayman Islands LLC for QRT's employees (the subscription agreement; Janne,
// 2026-12-27), so it is in Christian's name and taxed at his rate, on his bill. Between the two of
// them everything is half each, the tax too: what he laid out for Janne's half, and her half of the tax
// until she has paid it, is her debt to him in a gældsbrev (Janne, 2026-12-27). The money is not a buffer: 5–8 months
// from notice to payout, so no tax or bill in the plan is paid from it.
//
// The Demant shares are all sold in January 2027 to help pay for it, and the fund is owned half each from
// the start (Janne, 2026-12-27). If they can't be sold then, Christian's rental money pays instead.

import { shareIncomeTax } from './positions.js';

export const DEFAULT_FUND = {
  owner: 'Christian',
  usd: 30000,
  // Nationalbanken, 23 December 2026: 7.0009 kr per dollar.
  rate: 7.0009,
  // Bought in January 2027: the joint savings down to `keep` (kr; 0: an ETF is the buffer), the rest
  // from Christian's rental money. Only January's 30,000 USD is planned (Janne, 2026-12-27).
  keep: 0,
  // Sell every Demant share in January 2027; false = the fallback, his rental money instead.
  sellDemant: true,
  // A year, on what Janne owes Christian for her half (only when he pays more than his): the rate of
  // Jannes lån til Christian (familyLoan.js), so the same both ways. Not agreed between them yet.
  loanPct: 6,
  // What her ETF outside the ASK gave for the 2026 tax, kr; null = today's value (type it once sold).
  taxEtf: null,
};

/**
 * What the 30,000 USD goes into (QRT Investor Relations, 27 December 2026): share of it, how often one can
 * leave, and the months from giving notice to the money is paid out (8 weeks after the exit day).
 */
export const FUND_CLASSES = [
  { id: 'torusM', label: 'Torus M', pct: 30, exit: 'Quarterly', wait: '5–8' },
  { id: 'torusMLV', label: 'Torus ML-V', pct: 30, exit: 'Quarterly', wait: '5–8' },
  { id: 'daoC', label: 'Dao C', pct: 15, exit: 'Monthly', wait: '5–6' },
  { id: 'qubeCV', label: 'Qube C-V', pct: 12.5, exit: 'Monthly', wait: '5–6' },
  { id: 'qubeC2', label: 'Qube C2', pct: 12.5, exit: 'Monthly', wait: '5–6' },
];

/** The trade dates known (QRT's mail): documents and dollars received at Citco by. Add new ones here. */
export const FUND_DATES = [
  { trade: '2027-02-01', documents: '2027-01-22', money: '2027-01-25' },
  { trade: '2027-03-01', documents: '2027-02-19', money: '2027-02-22' },
];

/** The first trade date whose documents can still be sent on `today`; null when none is known. */
export const nextFundDate = (today) => FUND_DATES.find((d) => d.documents >= today) || null;

/** The trade date to count down to: the first not yet passed, also between its deadlines; else null. */
export const comingFundDate = (today) => FUND_DATES.find((d) => d.trade >= today) || null;

export const FUND_RETURNS = [20, 8, 0, -15];

/** Positive net kapitalindkomst (2027 figures): the rates and the bundfradrag per person. */
export const POSITIVE_CAPITAL = { lowPct: 37, highPct: 42, allowance: 56600 };

export function normalizeFund(fund) {
  const f = fund && typeof fund === 'object' ? fund : {};
  const pick = (key, ok) => {
    const n = Number(f[key]);
    return f[key] != null && f[key] !== '' && Number.isFinite(n) && ok(n) ? n : DEFAULT_FUND[key];
  };
  return {
    owner: DEFAULT_FUND.owner,
    usd: pick('usd', (n) => n >= 0),
    rate: pick('rate', (n) => n > 0),
    keep: pick('keep', (n) => n >= 0),
    sellDemant: typeof f.sellDemant === 'boolean' ? f.sellDemant : DEFAULT_FUND.sellDemant,
    loanPct: pick('loanPct', (n) => n >= 0 && n <= 100),
    taxEtf: pick('taxEtf', (n) => n >= 0),
  };
}

/** Tax on a person's net kapitalindkomst; negative = the value of the deduction. */
export function capitalIncomeTax(net, { pct, extraPct = 8, extraLimit = 50000 }) {
  if (net <= 0) return (net * pct) / 100 - (Math.min(-net, extraLimit) * extraPct) / 100;
  const { lowPct, highPct, allowance } = POSITIVE_CAPITAL;
  return (Math.min(net, allowance) * lowPct + Math.max(0, net - allowance) * highPct) / 100;
}

/** The extra tax a year's gain (or loss) in the fund gives, on top of the owner's interest. */
export function fundTax(gain, { interest = 0, ...rates }) {
  return capitalIncomeTax(gain - interest, rates) - capitalIncomeTax(-interest, rates);
}

/** One year at each return on `kr` in the fund: gain, tax and what is left, kr. */
export function fundYears(kr, { interest = 0, pct, extraPct, extraLimit, returns = FUND_RETURNS }) {
  return returns.map((returnPct) => {
    const gain = (kr * returnPct) / 100;
    const tax = fundTax(gain, { interest, pct, ...(extraPct != null ? { extraPct } : {}), ...(extraLimit != null ? { extraLimit } : {}) });
    return { returnPct, gain, tax, net: gain - tax };
  });
}

/**
 * Every Demant share sold, kr. §7P: the whole price is Janne's share income (nothing to deduct), on top
 * of `used`, her other share income that year. The tax is set aside before the rest is split half each
 * (both pay half of the purchases), so nobody owes the other for it.
 */
export function demantSale(value, { threshold = 0, used = 0 } = {}) {
  const gross = Math.max(0, Number(value) || 0);
  const tax = shareIncomeTax(used + gross, { threshold }) - shareIncomeTax(used, { threshold });
  return { gross, tax, net: gross - tax };
}

/**
 * The purchase in January, kr: who pays it, who owns it, and its share of all investments. Paid with
 * the joint savings, then the Demant shares after tax (`demant`), then Christian's rental money
 * (`bridge`). Owned half each whoever paid: Janne owes Christian her half of the bridge (`owes`).
 * What is left of the Demant money goes to the aktiesparekonti, half each, up to each one's `askRoom`.
 */
export function fundPlan(fund, { otherInvestments = 0, savings = 0, demant = 0, askRoom = {} }) {
  const f = normalizeFund(fund);
  const kr = f.usd * f.rate;
  const all = otherInvestments + kr;
  const saved = Math.max(0, savings);
  const fromSavings = Math.min(kr, Math.max(0, saved - f.keep));
  const fromDemant = Math.min(kr - fromSavings, Math.max(0, demant));
  const bridge = kr - fromSavings - fromDemant;
  const spare = Math.max(0, demant) - fromDemant;
  const ask = (p) => Math.min(spare / 2, Math.max(0, askRoom[p] || 0));
  const toAsk = { Janne: ask('Janne'), Christian: ask('Christian') };
  const joint = (fromSavings + fromDemant) / 2;
  return {
    ...f,
    kr,
    share: all > 0 ? kr / all : 0,
    fromSavings,
    fromDemant,
    bridge,
    paid: { Janne: joint, Christian: joint + bridge },
    owned: { Janne: kr / 2, Christian: kr / 2 },
    owes: bridge / 2,
    toAsk,
    savingsLeft: saved - fromSavings + spare - toAsk.Janne - toAsk.Christian,
  };
}

/**
 * Skat's interest on restskat for 2026: 4.0 % a year from 1 January 2027 to the day it is paid, not
 * deductible (SKM2026.594.SKTST); after 1 July 2027 a 6 % surcharge instead. Skat registers a payment
 * 2–3 weekdays after it is made, so it is paid by 25 June and counted to the 28th (178 days).
 */
export const TAX_DELAY_2026 = { pct: 4, days: 178 };

/**
 * The tax for 2026 and 2027 and who pays it, kr (Janne, 2026-12-27: a higher risk profile). 2026's is
 * paid in June 2027 with its interest, shared as the tax, so the money stays invested until then. Janne's ETFs outside the ASK
 * (`etf`) pay first, the rest comes from Christian's rental money, so no share is sold at a loss. The
 * tax on the Demant shares is half each (`christian26` = his part of 2026's), and so is the fund's
 * (on Christian's bill); the
 * tax on the Demant sale is set aside before the split, so nobody owes for it.
 * `credit26` = what she paid above her own part in 2026: he owes her that (negative: she owes him).
 * `credit27` = the same for the fund's tax, paid in December 2027.
 */
export function taxPlan({ y2026: tax26 = 0, christian26: his26 = 0, demant = 0, fund = 0, etf = 0 }) {
  const factor = 1 + (TAX_DELAY_2026.pct / 100) * (TAX_DELAY_2026.days / 365);
  const y2026 = tax26 * factor;
  const christian26 = his26 * factor;
  const etf26 = Math.min(etf, y2026);
  const etf27 = Math.min(etf - etf26, fund);
  return {
    tax26,
    interest26: y2026 - tax26,
    y2026,
    demant,
    fund,
    etf26,
    etf27,
    rental26: y2026 - etf26,
    rental27: fund - etf27,
    share26: { Janne: y2026 - christian26, Christian: christian26 },
    credit26: christian26 - (y2026 - etf26),
    credit27: etf27 - fund / 2,
  };
}

/**
 * The fund's tax for 2027 at a return, kr, on Christian's bill: the first purchase counts from the trade
 * date 1 February (11 months).
 */
export function fundTax2027({ kr, returnPct = 20 }, rates) {
  return fundTax((((kr * 11) / 12) * returnPct) / 100, rates);
}
