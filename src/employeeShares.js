/**
 * Employee share purchase plan (e.g. EquatePlus) calculations.
 *
 * Models a Danish salary-swap plan under ligningslovens § 7 P: a percentage of the
 * gross monthly salary buys company shares before income tax. The shares are later
 * taxed as share income (aktieindkomst) when sold.
 *
 * Pure functions only — no DOM — so they run in the browser and in Node tests.
 * All tax figures are editable estimates, not tax advice.
 */

export const EMPLOYEE_PLAN_PLATFORM = 'EquatePlus';
export const EMPLOYEE_PLAN_ACCOUNT_TYPE = 'Employee Shares (§7P)';

/** § 7 P caps: 10 % of annual salary, or 20 % if the plan is open to ≥ 80 % of employees. */
export const SECTION_7P_BASE_CAP_PCT = 10;
export const SECTION_7P_BROAD_CAP_PCT = 20;

export function createDefaultEmployeePlan() {
  return {
    settings: {
      companyName: '',
      ticker: '',
      owner: 'Joint',
      currency: 'DKK',
      grossMonthlySalary: 0,
      contributionPct: 10,
      purchaseDay: 25,
      currentPrice: 0,
      // Marginal tax on salary (incl. AM-bidrag) that the plan lets you skip.
      salaryMarginalTaxPct: 42,
      // Danish share income (aktieindkomst), 2026 levels.
      shareTaxLowPct: 27,
      shareTaxHighPct: 42,
      shareTaxThreshold: 79400,
      marriedDoubleThreshold: false,
    },
    purchases: [],
    holdingId: '',
  };
}

/** Merge stored plan data over defaults so older saves keep working. */
export function normalizeEmployeePlan(plan) {
  const defaults = createDefaultEmployeePlan();
  if (!plan || typeof plan !== 'object') return defaults;
  return {
    settings: { ...defaults.settings, ...(plan.settings || {}) },
    purchases: Array.isArray(plan.purchases) ? plan.purchases : [],
    holdingId: plan.holdingId || '',
  };
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

export function getMonthlyContribution(settings = {}) {
  return Math.max(0, num(settings.grossMonthlySalary)) * (Math.max(0, num(settings.contributionPct)) / 100);
}

/**
 * Danish share income tax: low rate up to the threshold, high rate above it.
 * Negative income returns 0 (loss offsetting is out of scope).
 */
export function computeShareIncomeTax(amount, { lowPct = 27, highPct = 42, threshold = 79400, married = false } = {}) {
  const income = Math.max(0, num(amount));
  const limit = Math.max(0, num(threshold)) * (married ? 2 : 1);
  const lowPart = Math.min(income, limit);
  const highPart = Math.max(0, income - limit);
  return lowPart * (num(lowPct) / 100) + highPart * (num(highPct) / 100);
}

/** Shares bought for a purchase; uses explicit shares when given, otherwise amount / price. */
export function getPurchaseShares(purchase) {
  const explicit = num(purchase.shares);
  if (explicit > 0) return explicit;
  const price = num(purchase.price);
  return price > 0 ? num(purchase.amount) / price : 0;
}

/**
 * Full plan summary: contributions, position, cap check and an estimate of what
 * the plan is worth after tax compared with buying the same shares from net salary.
 */
export function computeEmployeePlanSummary(plan) {
  const { settings, purchases } = normalizeEmployeePlan(plan);
  const monthlyContribution = getMonthlyContribution(settings);
  const annualContribution = monthlyContribution * 12;
  const contributionPct = num(settings.contributionPct);

  let capStatus = 'ok';
  if (contributionPct > SECTION_7P_BROAD_CAP_PCT) capStatus = 'above-broad-cap';
  else if (contributionPct > SECTION_7P_BASE_CAP_PCT) capStatus = 'needs-broad-plan';

  const sorted = [...purchases].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  let totalInvested = 0;
  let totalShares = 0;
  for (const p of sorted) {
    totalInvested += Math.max(0, num(p.amount));
    totalShares += getPurchaseShares(p);
  }
  const avgPrice = totalShares > 0 ? totalInvested / totalShares : 0;
  const lastPurchasePrice = sorted.length ? num(sorted[sorted.length - 1].price) : 0;
  const currentPrice = num(settings.currentPrice) > 0 ? num(settings.currentPrice) : lastPurchasePrice;
  const currentValue = totalShares * currentPrice;
  const gain = currentValue - totalInvested;
  const returnPct = totalInvested > 0 ? (gain / totalInvested) * 100 : 0;

  const taxOpts = {
    lowPct: settings.shareTaxLowPct,
    highPct: settings.shareTaxHighPct,
    threshold: settings.shareTaxThreshold,
    married: Boolean(settings.marriedDoubleThreshold),
  };

  // Plan route: the whole sale value is share income (no taxed cost basis).
  const planTaxIfSold = computeShareIncomeTax(currentValue, taxOpts);
  const planNetIfSold = currentValue - planTaxIfSold;

  // Comparison: take the same gross amount as salary, pay income tax, buy the same shares.
  const marginal = Math.min(100, Math.max(0, num(settings.salaryMarginalTaxPct))) / 100;
  const regularInvested = totalInvested * (1 - marginal);
  const regularValue = currentValue * (1 - marginal);
  const regularTaxIfSold = computeShareIncomeTax(Math.max(0, regularValue - regularInvested), taxOpts);
  const regularNetIfSold = regularValue - regularTaxIfSold;

  return {
    currency: settings.currency || 'DKK',
    monthlyContribution,
    annualContribution,
    contributionPct,
    capStatus,
    purchaseCount: sorted.length,
    purchases: sorted.map((p) => ({ ...p, shares: getPurchaseShares(p) })),
    totalInvested,
    totalShares,
    avgPrice,
    currentPrice,
    currentValue,
    gain,
    returnPct,
    salaryTaxAvoided: totalInvested * marginal,
    planTaxIfSold,
    planNetIfSold,
    regularNetIfSold,
    planAdvantage: planNetIfSold - regularNetIfSold,
  };
}
