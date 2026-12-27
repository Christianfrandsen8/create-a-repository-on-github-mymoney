// The fund at Christian's work ("Qube fund") in the 2027 strategy (Janne, 2026-12-27). Pure functions.
//
// It is a part of its own beside the 50/25/25 (it is neither tech, crypto nor commodities), with no
// limit on its share: they want as much in it as they are allowed, at high risk (Janne, 2026-12-27).
// Not in an aktiesparekonto: aktiesparekontoloven § 5 wants papers traded on a regulated market or
// MTF, or a share-based fund on Skat's list.
//
// Tax, ASSUMING the fund is an ordinary investeringsselskab (aktieavancebeskatningsloven § 19) that is
// not on Skat's list of share-based funds: the year's change in value is kapitalindkomst every year
// (lager), a loss is deductible. The legal form is not confirmed yet; another form is taxed otherwise.
// The gain first eats the owner's own interest deduction (kommune- + kirkeskat, + 8 % on the first
// 50,000 kr of negative kapitalindkomst); only what is left above 0 is taxed as positive
// kapitalindkomst: about 37 % up to the bundfradrag, 42 % above it.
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
  // from Christian's rental money until the bonus is paid in April (Janne, 2026-12-27).
  keep: 0,
  // Sell every Demant share in January 2027; false = the fallback, his rental money instead.
  sellDemant: true,
  bonusUsd: 100000,
  // AM-bidrag 8 %, then about 50.4 % at the topskat margin: about 54 %; 55 to be on the safe side.
  bonusTaxPct: 55,
  // A year, on what Janne borrows from Christian for her half of the April purchase: the rate of
  // Jannes lån til Christian (familyLoan.js), so the same both ways. Not agreed between them yet.
  loanPct: 6,
};

export const FUND_RETURNS = [20, 8, 0, -15];

/** Positive net kapitalindkomst (2026 figures): the rates and the bundfradrag per person. */
export const POSITIVE_CAPITAL = { lowPct: 37, highPct: 42, allowance: 55000 };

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
    bonusUsd: pick('bonusUsd', (n) => n >= 0),
    bonusTaxPct: pick('bonusTaxPct', (n) => n >= 0 && n <= 100),
    loanPct: pick('loanPct', (n) => n >= 0 && n <= 100),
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
 * Christian's bonus in April, kr. First back to his rental account (the bridge for the fund), then
 * his aktiesparekonto up to the cap (17 %; Janne, 2026-12-27: fill the ASK, and Qube rather than the
 * normal account). What is left: `more` = in the fund, Jannes lån runs on by the month; `capped` =
 * he may not put more in: the rest of Jannes lån, and then left.
 */
export function bonusPlan(fund, { bridge = 0, loan = 0, askRoom = 0 }) {
  const f = normalizeFund(fund);
  const gross = f.bonusUsd * f.rate;
  const tax = (gross * f.bonusTaxPct) / 100;
  const net = gross - tax;
  const toRental = Math.min(net, Math.max(0, bridge));
  const toAsk = Math.min(net - toRental, Math.max(0, askRoom));
  const rest = net - toRental - toAsk;
  const toLoan = Math.min(rest, Math.max(0, loan));
  return {
    gross,
    tax,
    net,
    toRental,
    toAsk,
    more: { toFund: rest, toLoan: 0, left: 0 },
    capped: { toFund: 0, toLoan, left: rest - toLoan },
  };
}

/**
 * The tax still to pay for 2026 and 2027 against what pays it, kr: `y2026` (the Tax tab's share tax of
 * both), the Demant sale and the fund at +20 %, against the ETFs outside the ASK (Janne, 2026-12-27:
 * they pay the yearly tax) and what is set aside from the Demant sale. `left` < 0 = short.
 */
export function taxCover({ y2026 = 0, demant = 0, fund = 0, etf = 0 }) {
  const total = y2026 + demant + fund;
  return { y2026, demant, fund, total, etf, setAside: demant, left: etf + demant - total };
}

/**
 * They stay half each after the April purchase, paid with Christian's bonus (Janne, 2026-12-27): she
 * borrows her half from him, plus what she still owes from January (`owes`), less what he still owes
 * her on Jannes lån til Christian (`credit`), which is then settled. No repayments planned: settled
 * when they get fællesøkonomi. `interest27` = May–December 2027, simple interest.
 */
export function fundLoan({ purchase = 0, owes = 0, credit = 0, pct = 0 }) {
  const half = purchase / 2;
  const offset = Math.min(half + owes, Math.max(0, credit));
  const debt = half + owes - offset;
  return { half, owes, offset, debt, creditLeft: Math.max(0, credit) - offset, interest27: (debt * pct * 8) / 1200, afterYear: debt * (1 + pct / 100) };
}

/**
 * The first month of 2027 ('YYYY-MM') an ASK has no room left: `room` on 1 January, `monthly` each
 * month and `lump` kr in `lumpMonth`. null when it is not filled that year.
 */
export function askFullMonth({ room, monthly = 0, lump = 0, lumpMonth = 4, year = 2027 }) {
  let left = room;
  for (let m = 1; m <= 12; m += 1) {
    left -= monthly + (m === lumpMonth ? lump : 0);
    if (left < 1) return `${year}-${String(m).padStart(2, '0')}`;
  }
  return null;
}

/**
 * Each person's part of the fund's tax for 2027 at a return, kr: what they own from January counts
 * the whole year, the bonus money from May, half each. Christian gets the bill; Janne owes him her part.
 */
export function fundTaxShares({ owned, bonus = 0, returnPct = 20 }, rates) {
  const gain = (p) => ((owned[p] + (bonus * 4) / 12) * returnPct) / 100;
  const all = gain('Janne') + gain('Christian');
  const tax = fundTax(all, rates);
  return { Janne: all ? (tax * gain('Janne')) / all : 0, Christian: all ? (tax * gain('Christian')) / all : 0, total: tax };
}
