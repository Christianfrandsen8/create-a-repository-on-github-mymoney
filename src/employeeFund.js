// The fund at Christian's work ("Qube fund") in the 2027 strategy (Janne, 2026-12-27). Pure functions.
//
// It is a part of its own beside the 50/25/25 (it is neither tech, crypto nor commodities), with a
// limit on its share of all investments, Demant included: salary and savings hang on one employer.
// Not in an aktiesparekonto: aktiesparekontoloven § 5 wants papers traded on a regulated market or
// MTF, or a share-based fund on Skat's list.
//
// Tax, ASSUMING the fund is an ordinary investeringsselskab (aktieavancebeskatningsloven § 19) that is
// not on Skat's list of share-based funds: the year's change in value is kapitalindkomst every year
// (lager), a loss is deductible. The legal form is not confirmed yet; another form is taxed otherwise.
// The gain first eats the owner's own interest deduction (kommune- + kirkeskat, + 8 % on the first
// 50,000 kr of negative kapitalindkomst); only what is left above 0 is taxed as positive
// kapitalindkomst: about 37 % up to the bundfradrag, 42 % above it.

export const DEFAULT_FUND = {
  owner: 'Christian',
  usd: 30000,
  // Nationalbanken, 23 December 2026: 7.0009 kr per dollar.
  rate: 7.0009,
  limitPct: 33,
  // Paid with Christian's bonus after tax, the rest from the joint savings (Janne, 2026-12-27), kr;
  // keep = what stays in the savings. 0 until typed in.
  bonus: 0,
  keep: 0,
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
    limitPct: pick('limitPct', (n) => n > 0 && n < 100),
    bonus: pick('bonus', (n) => n >= 0),
    keep: pick('keep', (n) => n >= 0),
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

/**
 * The fund against the other investments (kr): its value, its share of everything, the most it may
 * be within the limit with today's other investments, and one year at each return.
 */
export function fundPlan(fund, { otherInvestments = 0, savings = 0, interest = 0, pct, extraPct, extraLimit, returns = FUND_RETURNS }) {
  const f = normalizeFund(fund);
  const kr = f.usd * f.rate;
  const all = otherInvestments + kr;
  const limit = f.limitPct / 100;
  const saved = Math.max(0, savings);
  const fromBonus = Math.min(kr, f.bonus);
  const fromSavings = Math.min(kr - fromBonus, Math.max(0, saved - f.keep));
  const share = all > 0 ? kr / all : 0;
  return {
    ...f,
    kr,
    share,
    overLimit: share > limit,
    maxKr: (otherInvestments * limit) / (1 - limit),
    fromBonus,
    fromSavings,
    missing: kr - fromBonus - fromSavings,
    savingsLeft: saved - fromSavings,
    dollarDrop: -kr * 0.1,
    years: returns.map((returnPct) => {
      const gain = (kr * returnPct) / 100;
      const tax = fundTax(gain, { interest, pct, ...(extraPct != null ? { extraPct } : {}), ...(extraLimit != null ? { extraLimit } : {}) });
      return { returnPct, gain, tax, net: gain - tax };
    }),
  };
}
