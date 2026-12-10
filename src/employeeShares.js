/**
 * Employee share purchase plan (e.g. Demant shares via EquatePlus) calculations.
 *
 * Models a Danish salary-swap plan under ligningslovens § 7 P:
 * - every month a percentage of gross salary buys company shares at market open;
 * - the cash you actually give up ("net cost") is the contribution minus the salary
 *   tax you would otherwise have paid;
 * - when shares are sold, the full sale value is share income (aktieindkomst), taxed
 *   per calendar year at a low rate up to that year's threshold and a high rate above;
 * - profit uses the average cost method on net cost.
 *
 * Pure functions only — no DOM — so they run in the browser and in Node tests.
 * All tax figures are editable estimates, not tax advice.
 */

export const EMPLOYEE_PLAN_PLATFORM = 'EquatePlus';
export const EMPLOYEE_PLAN_ACCOUNT_TYPE = 'Employee Shares (§7P)';

/** § 7 P caps: 10 % of annual salary, or 20 % if the plan is open to ≥ 80 % of employees. */
export const SECTION_7P_BASE_CAP_PCT = 10;
export const SECTION_7P_BROAD_CAP_PCT = 20;

/** Share income thresholds (progressionsgrænse) for a single person. */
// 2027 and 2028 from the 2027 finance and tax agreement (as TAX_YEARS in investmentPlan.js).
export const DEFAULT_SHARE_TAX_THRESHOLDS = { 2025: 67500, 2026: 79400, 2027: 95000, 2028: 113300 };

export function createDefaultEmployeePlan() {
  return {
    settings: {
      companyName: 'Demant',
      ticker: 'DEMANT',
      marketSymbol: 'DEMANT.CO',
      owner: 'Joint',
      currency: 'DKK',
      grossMonthlySalary: 0,
      contributionPct: 15,
      purchaseDay: 8,
      autoPurchases: true,
      broadPlan: false,
      currentPrice: 0,
      currentPriceAt: '',
      salaryMarginalTaxPct: 42,
      shareTaxLowPct: 27,
      shareTaxHighPct: 42,
      shareTaxThresholds: { ...DEFAULT_SHARE_TAX_THRESHOLDS },
      marriedDoubleThreshold: false,
    },
    purchases: [],
    sales: [],
    holdingId: '',
  };
}

/** Merge stored plan data over defaults so older saves keep working. */
export function normalizeEmployeePlan(plan) {
  const defaults = createDefaultEmployeePlan();
  if (!plan || typeof plan !== 'object') return defaults;
  const settings = { ...defaults.settings, ...(plan.settings || {}) };
  settings.shareTaxThresholds = {
    ...DEFAULT_SHARE_TAX_THRESHOLDS,
    ...((plan.settings && plan.settings.shareTaxThresholds) || {}),
  };
  // Version 1 stored a single threshold.
  if (plan.settings && Number(plan.settings.shareTaxThreshold) > 0 && !plan.settings.shareTaxThresholds) {
    settings.shareTaxThresholds[2026] = Number(plan.settings.shareTaxThreshold);
  }
  delete settings.shareTaxThreshold;
  return {
    settings,
    purchases: Array.isArray(plan.purchases) ? plan.purchases : [],
    sales: Array.isArray(plan.sales) ? plan.sales : [],
    holdingId: plan.holdingId || '',
    // Database mode: trades added automatically that wait for approval in the app.
    pending: Array.isArray(plan.pending) ? plan.pending : [],
    isDemo: Boolean(plan.isDemo),
    demoCleared: Boolean(plan.demoCleared),
  };
}

/** Made-up example prices, one per month from January 2025. */
const DEMO_PRICES = [
  238, 231, 244, 252, 249, 261, 270, 258, 247, 255, 266, 274,
  262, 251, 243, 259, 271, 283, 290, 302, 296, 311, 318,
];

/**
 * Example plan with invented figures, shown until the user imports their own
 * history or chooses to start empty. None of these numbers belong to anyone.
 */
/** Salary settings used only by the example plan. */
export const DEMO_SALARY_SETTINGS = { grossMonthlySalary: 52000, contributionPct: 10 };

export function createDemoEmployeePlan() {
  const plan = createDefaultEmployeePlan();
  plan.isDemo = true;
  plan.settings = {
    ...plan.settings,
    ...DEMO_SALARY_SETTINGS,
    currentPrice: 0,
  };
  plan.purchases = DEMO_PRICES.map((price, i) => {
    const year = 2025 + Math.floor(i / 12);
    const month = (i % 12) + 1;
    const grossSalary = year === 2026 && month >= 4 ? 52000 : 48000;
    const amount = grossSalary * 0.1;
    return {
      id: `demo-esp-${i + 1}`,
      date: getPurchaseDate(year, month, plan.settings),
      grossSalary,
      amount,
      price,
      shares: Math.round((amount / price) * 100000) / 100000,
      source: 'import',
    };
  });
  plan.sales = [{ id: 'demo-ess-1', date: '2026-06-15', shares: 150, price: 268 }];
  return plan;
}

/** Use the example plan when nothing has been set up yet. */
export function withDemoIfEmpty(plan) {
  const normalized = normalizeEmployeePlan(plan);
  const empty =
    !normalized.purchases.length &&
    !normalized.sales.length &&
    !(Number(normalized.settings.grossMonthlySalary) > 0);
  if (empty && !normalized.demoCleared) return createDemoEmployeePlan();
  return normalized;
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

const pad = (n) => String(n).padStart(2, '0');

export function getMonthlyContribution(settings = {}) {
  return Math.max(0, num(settings.grossMonthlySalary)) * (Math.max(0, num(settings.contributionPct)) / 100);
}

export function getNetCost(amount, salaryMarginalTaxPct = 42) {
  const m = Math.min(100, Math.max(0, num(salaryMarginalTaxPct))) / 100;
  return Math.max(0, num(amount)) * (1 - m);
}

/**
 * Purchase date for a month: the purchase day (default the 8th), or the next trading day
 * when that is a Saturday or Sunday (the Monday). A market holiday is handled when the
 * opening price is looked up: the first day with a price is the purchase day.
 */
export function getPurchaseDate(year, month, { purchaseDay = 8 } = {}) {
  const day = Math.min(28, Math.max(1, Math.round(num(purchaseDay)) || 8));
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay();
  if (dow === 6) d.setUTCDate(day + 2);
  if (dow === 0) d.setUTCDate(day + 1);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

export function getShareTaxThreshold(year, settings = {}) {
  const table = { ...DEFAULT_SHARE_TAX_THRESHOLDS, ...(settings.shareTaxThresholds || {}) };
  const years = Object.keys(table)
    .map(Number)
    .filter((y) => Number.isFinite(y) && num(table[y]) > 0)
    .sort((a, b) => a - b);
  let threshold = 0;
  for (const y of years) {
    if (y <= year) threshold = num(table[y]);
  }
  if (!threshold && years.length) threshold = num(table[years[0]]);
  return threshold * (settings.marriedDoubleThreshold ? 2 : 1);
}

/** Share income tax on a year's total share income. */
export function computeShareIncomeTax(amount, { lowPct = 27, highPct = 42, threshold = 79400 } = {}) {
  const income = Math.max(0, num(amount));
  const limit = Math.max(0, num(threshold));
  const lowPart = Math.min(income, limit);
  const highPart = Math.max(0, income - limit);
  return lowPart * (num(lowPct) / 100) + highPart * (num(highPct) / 100);
}

function taxForYear(year, income, settings) {
  return computeShareIncomeTax(income, {
    lowPct: settings.shareTaxLowPct,
    highPct: settings.shareTaxHighPct,
    threshold: getShareTaxThreshold(year, settings),
  });
}

/** Shares bought for a purchase; uses explicit shares when given, otherwise amount / price. */
export function getPurchaseShares(purchase) {
  const explicit = num(purchase.shares);
  if (explicit > 0) return explicit;
  const price = num(purchase.price);
  return price > 0 ? num(purchase.amount) / price : 0;
}

export function getPurchasePrice(purchase) {
  const price = num(purchase.price);
  if (price > 0) return price;
  const shares = num(purchase.shares);
  return shares > 0 ? num(purchase.amount) / shares : 0;
}

const yearOf = (iso) => Number(String(iso).slice(0, 4)) || new Date().getFullYear();

/**
 * Full plan summary, following the household spreadsheet:
 * holding, "if you sell the remaining shares this year / next year", and the whole plan.
 */
export function computeEmployeePlanSummary(plan, { today = new Date() } = {}) {
  const { settings, purchases, sales } = normalizeEmployeePlan(plan);
  const currentYear = today.getFullYear();
  const marginalPct = settings.salaryMarginalTaxPct;

  const events = [
    ...purchases.map((p) => ({ kind: 'buy', date: String(p.date || ''), item: p })),
    ...sales.map((s) => ({ kind: 'sell', date: String(s.date || ''), item: s })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'buy' ? -1 : 1));

  let sharesHeld = 0;
  let costHeld = 0;
  let grossHeld = 0;
  const timeline = [];
  let sharesBought = 0;
  let sharesSold = 0;
  let totalContribution = 0;
  let cashNotPaidOut = 0;
  let costOfSold = 0;
  let saleValue = 0;
  const incomeByYear = {};
  const purchaseRows = [];
  const saleRows = [];
  // Realised profit after tax so far: sales minus their real cost minus each year's share tax.
  const realisedSoFar = () =>
    saleValue -
    costOfSold -
    Object.entries(incomeByYear).reduce((t, [y, income]) => t + taxForYear(Number(y), income, settings), 0);

  for (const ev of events) {
    if (ev.kind === 'buy') {
      const shares = getPurchaseShares(ev.item);
      const amount = Math.max(0, num(ev.item.amount));
      const netCost = getNetCost(amount, marginalPct);
      sharesHeld += shares;
      sharesBought += shares;
      costHeld += netCost;
      grossHeld += amount;
      totalContribution += amount;
      cashNotPaidOut += netCost;
      const buyPrice = getPurchasePrice(ev.item);
      purchaseRows.push({ ...ev.item, shares, amount, netCost, price: buyPrice });
      timeline.push({ date: ev.date, price: buyPrice, shares: sharesHeld, cost: costHeld, realised: realisedSoFar() });
    } else {
      const requested = Math.max(0, num(ev.item.shares));
      const shares = Math.min(requested, sharesHeld);
      const avg = sharesHeld > 0 ? costHeld / sharesHeld : 0;
      const value = shares * Math.max(0, num(ev.item.price));
      const cost = avg * shares;
      const grossAvg = sharesHeld > 0 ? grossHeld / sharesHeld : 0;
      sharesHeld -= shares;
      costHeld -= cost;
      grossHeld -= grossAvg * shares;
      sharesSold += shares;
      costOfSold += cost;
      saleValue += value;
      const y = yearOf(ev.date);
      incomeByYear[y] = (incomeByYear[y] || 0) + value;
      saleRows.push({ ...ev.item, shares, value, netCostOfShares: cost, oversold: requested > shares + 1e-9 });
      timeline.push({ date: ev.date, price: num(ev.item.price), shares: sharesHeld, cost: costHeld, realised: realisedSoFar() });
    }
  }
  if (sharesHeld < 1e-9) {
    sharesHeld = 0;
    costHeld = 0;
    grossHeld = 0;
  }

  const realisedTax = Object.entries(incomeByYear).reduce(
    (sum, [y, income]) => sum + taxForYear(Number(y), income, settings),
    0
  );
  const realisedProfit = saleValue - realisedTax - costOfSold;

  const lastPrice = purchaseRows.length ? purchaseRows[purchaseRows.length - 1].price : 0;
  const currentPrice = num(settings.currentPrice) > 0 ? num(settings.currentPrice) : lastPrice;
  const marketValue = sharesHeld * currentPrice;
  const avgNetCost = sharesHeld > 0 ? costHeld / sharesHeld : 0;
  const avgBuyPrice = sharesHeld > 0 ? grossHeld / sharesHeld : 0;
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  // Profit over time: realised so far + what the shares held then would give after tax if
  // sold the following year (the same rule as the unrealised profit KPI).
  const unrealisedAt = (dateIso, value, cost) => {
    const y = yearOf(dateIso) + 1;
    // Points in the past ignore sales that came later; today's point matches the KPI.
    const already = y > currentYear ? incomeByYear[y] || 0 : 0;
    return value - (taxForYear(y, already + value, settings) - taxForYear(y, already, settings)) - cost;
  };
  const series = timeline.map((t) => {
    const value = t.shares * t.price;
    const unrealised = unrealisedAt(t.date, value, t.cost);
    return { date: t.date, value, cost: t.cost, price: t.price, realised: t.realised, unrealised, profit: t.realised + unrealised };
  });
  if (series.length && currentPrice > 0) {
    const realised = saleValue - costOfSold - Object.entries(incomeByYear).reduce((t, [y, income]) => t + taxForYear(Number(y), income, settings), 0);
    const unrealised = unrealisedAt(todayIso, marketValue, costHeld);
    series.push({ date: todayIso, value: marketValue, cost: costHeld, price: currentPrice, realised, unrealised, profit: realised + unrealised });
  }

  const scenario = (year) => {
    const already = incomeByYear[year] || 0;
    const threshold = getShareTaxThreshold(year, settings);
    const tax = taxForYear(year, already + marketValue, settings) - taxForYear(year, already, settings);
    const net = marketValue - tax;
    const profit = net - costHeld;
    return {
      year,
      alreadyRealised: already,
      threshold,
      thresholdLeft: Math.max(0, threshold - already),
      tax,
      net,
      netCost: costHeld,
      profit,
      returnPct: costHeld > 0 ? (profit / costHeld) * 100 : 0,
    };
  };
  const thisYear = scenario(currentYear);
  const nextYear = scenario(currentYear + 1);

  const totalProfit = realisedProfit + nextYear.profit;
  const monthlyContribution = getMonthlyContribution(settings);
  const contributionPct = num(settings.contributionPct);

  let capStatus = 'ok';
  if (contributionPct > SECTION_7P_BROAD_CAP_PCT) capStatus = 'above-broad-cap';
  else if (contributionPct > SECTION_7P_BASE_CAP_PCT && !settings.broadPlan) capStatus = 'needs-broad-plan';

  const next = getNextPurchase(settings, today);

  return {
    currency: settings.currency || 'DKK',
    monthlyContribution,
    monthlyNetCost: getNetCost(monthlyContribution, marginalPct),
    contributionPct,
    capStatus,
    nextPurchase: {
      ...next,
      amount: monthlyContribution,
      estimatedShares: currentPrice > 0 ? monthlyContribution / currentPrice : 0,
    },
    purchases: purchaseRows,
    sales: saleRows,
    purchaseCount: purchaseRows.length,
    saleCount: saleRows.length,
    sharesBought,
    sharesSold,
    sharesHeld,
    currentPrice,
    avgNetCost,
    avgBuyPrice,
    salaryTaxPct: num(marginalPct),
    series,
    marketValue,
    totalContribution,
    salaryTaxAvoided: totalContribution - cashNotPaidOut,
    cashNotPaidOut,
    saleValue,
    incomeByYear,
    realisedTax,
    realisedProfit,
    costOfSold,
    realisedRoiPct: costOfSold > 0 ? (realisedProfit / costOfSold) * 100 : 0,
    thisYear,
    nextYear,
    totalProfit,
    roiPct: cashNotPaidOut > 0 ? (totalProfit / cashNotPaidOut) * 100 : 0,
  };
}

export function getNextPurchase(settings = {}, today = new Date()) {
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  let y = today.getFullYear();
  let m = today.getMonth() + 1;
  for (let i = 0; i < 3; i += 1) {
    const date = getPurchaseDate(y, m, settings);
    if (date > todayIso) return { date };
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return { date: getPurchaseDate(y, m, settings) };
}

/**
 * Months whose purchase date has passed but have no purchase logged yet, counted from the
 * month after the latest logged purchase. Used to add purchases automatically.
 */
export function getDuePurchases(plan, today = new Date()) {
  const { settings, purchases } = normalizeEmployeePlan(plan);
  if (!purchases.length) return [];
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const months = new Set(purchases.map((p) => String(p.date).slice(0, 7)));
  const latest = [...months].sort().pop();
  let [y, m] = latest.split('-').map(Number);
  const amount = getMonthlyContribution(settings);
  const due = [];
  for (let i = 0; i < 24; i += 1) {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    const date = getPurchaseDate(y, m, settings);
    if (date > todayIso) break;
    if (!months.has(date.slice(0, 7))) {
      due.push({ date, amount, grossSalary: num(settings.grossMonthlySalary) });
    }
  }
  return due;
}

/** Opening price on (or the first trading day after) a date, from a Yahoo daily chart payload. */
export function pickOpeningPrice(payload, dateIso) {
  const result = payload?.chart?.result?.[0];
  if (!result) return null;
  const ts = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const opens = quote.open || [];
  const closes = quote.close || [];
  for (let i = 0; i < ts.length; i += 1) {
    const day = new Date((ts[i] + (num(result.meta?.gmtoffset) || 0)) * 1000).toISOString().slice(0, 10);
    if (day < dateIso) continue;
    const open = num(opens[i]) || num(closes[i]);
    if (open > 0) return { date: day, price: open };
  }
  return null;
}

// ---------- Import from the household spreadsheet ----------

const DANISH_MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, maj: 5, may: 5, jun: 6, jul: 7, aug: 8,
  sep: 9, okt: 10, oct: 10, nov: 11, dec: 12,
};

/** Parse numbers written Danish-style ("40.000", "12,34") or plain ("150.5"). */
export function parseLocaleNumber(raw) {
  if (raw === null || raw === undefined) return NaN;
  let s = String(raw).replace(/[\s ]|kr\.?|dkk|%/gi, '').trim();
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) {
    s = s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (s.includes(',')) {
    s = s.replace(',', '.');
  } else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? n : NaN;
}

/** "feb-25", "Feb 2025", "2025-02" or "2025-02-10" → { year, month, day|null }. */
export function parseMonthCell(raw) {
  const s = String(raw || '').trim().toLowerCase();
  let m = s.match(/^(\d{4})-(\d{1,2})(?:-(\d{1,2}))?$/);
  if (m) return { year: Number(m[1]), month: Number(m[2]), day: m[3] ? Number(m[3]) : null };
  m = s.match(/^(\d{1,2})[./-](\d{1,2})[./-](\d{2,4})$/);
  if (m) {
    const year = Number(m[3]) < 100 ? 2000 + Number(m[3]) : Number(m[3]);
    return { year, month: Number(m[2]), day: Number(m[1]) };
  }
  m = s.match(/^([a-zæøå]{3})[a-zæøå.]*[\s-]*'?(\d{2,4})$/);
  if (m && DANISH_MONTHS[m[1]]) {
    const year = Number(m[2]) < 100 ? 2000 + Number(m[2]) : Number(m[2]);
    return { year, month: DANISH_MONTHS[m[1]], day: null };
  }
  return null;
}

const COLUMN_MATCHERS = [
  ['date', /^(date|dato|month|måned)/],
  ['salary', /(gross|salary|løn)/],
  ['contribution', /(contribution|bidrag|indbetal)/],
  ['sharesSold', /(sold|solgt)/],
  ['sellPrice', /(sell|salgs)/],
  ['sharesBought', /(shares|aktier|antal)/],
  ['buyPrice', /(buy|price|kurs|købs)/],
];

/** Default column order of the "Monthly log" sheet (A..I). */
const SHEET_LAYOUT = {
  date: 0, salary: 2, contribution: 3, sharesBought: 5, buyPrice: 6, sharesSold: 7, sellPrice: 8,
};

function detectColumns(cells) {
  const map = {};
  cells.forEach((cell, idx) => {
    const text = String(cell || '').toLowerCase().trim();
    if (!text) return;
    for (const [key, re] of COLUMN_MATCHERS) {
      if (map[key] === undefined && re.test(text)) {
        if (key === 'sharesBought' && /(sold|solgt)/.test(text)) continue;
        if (key === 'buyPrice' && /(sell|salgs|implied)/.test(text) && !/buy|købs/.test(text)) continue;
        map[key] = idx;
        break;
      }
    }
  });
  return map.date !== undefined ? map : null;
}

/**
 * Parse rows copied from the spreadsheet (tab-separated) or a CSV/TSV file into
 * purchases and sales. Rows without shares or price (future months) are skipped.
 */
export function parsePlanHistory(text, settings = {}) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.replace(/\s+$/, ''))
    .filter((l) => l.trim());
  const delimiter = lines.some((l) => l.includes('\t')) ? '\t' : lines.some((l) => l.includes(';')) ? ';' : ',';
  let columns = null;
  const purchases = [];
  const sales = [];
  const skipped = [];

  for (const line of lines) {
    const cells = line.split(delimiter).map((c) => c.trim().replace(/^"|"$/g, ''));
    const header = detectColumns(cells);
    if (header && !parseMonthCell(cells[header.date])) {
      columns = header;
      continue;
    }
    const col = columns || SHEET_LAYOUT;
    const when = parseMonthCell(cells[col.date]);
    if (!when) continue;
    const date = when.day
      ? `${when.year}-${pad(when.month)}-${pad(when.day)}`
      : getPurchaseDate(when.year, when.month, settings);

    const get = (key) => (col[key] === undefined ? NaN : parseLocaleNumber(cells[col[key]]));
    const salary = get('salary');
    const contribution = get('contribution');
    const shares = get('sharesBought');
    let price = get('buyPrice');
    if (contribution > 0 && shares > 0) {
      // "320.000" can be read as 320,000 (Danish thousands). Trust contribution ÷ shares when they disagree.
      const implied = contribution / shares;
      if (!(price > 0) || Math.abs(price - implied) / implied > 0.05) price = implied;
    }

    if (shares > 0 && (contribution > 0 || price > 0)) {
      purchases.push({
        date,
        grossSalary: salary > 0 ? salary : 0,
        amount: contribution > 0 ? contribution : shares * price,
        shares,
        price: price > 0 ? price : contribution / shares,
        source: 'import',
      });
    } else if (contribution > 0) {
      skipped.push(date);
    }

    const sold = get('sharesSold');
    const sellPrice = get('sellPrice');
    if (sold > 0 && sellPrice > 0) {
      sales.push({ date, shares: sold, price: sellPrice, source: 'import' });
    }
  }

  return { purchases, sales, skipped };
}

// ---------- Sell planner ----------

/**
 * Tax and net proceeds if `sharesThisYear` are sold this year and the rest next year,
 * at today's price, given share income already realised this year.
 */
export function planSaleSplit(plan, sharesThisYear, { today = new Date(), summary = null } = {}) {
  const { settings } = normalizeEmployeePlan(plan);
  const sum = summary || computeEmployeePlanSummary(plan, { today });
  const year = today.getFullYear();
  const price = sum.currentPrice;
  const held = sum.sharesHeld;
  const x = Math.min(held, Math.max(0, num(sharesThisYear)));
  const already = sum.incomeByYear[year] || 0;
  const valueThis = x * price;
  const valueNext = (held - x) * price;
  const taxThis = taxForYear(year, already + valueThis, settings) - taxForYear(year, already, settings);
  const alreadyNext = sum.incomeByYear[year + 1] || 0;
  const taxNext = taxForYear(year + 1, alreadyNext + valueNext, settings) - taxForYear(year + 1, alreadyNext, settings);
  const net = valueThis + valueNext - taxThis - taxNext;
  return {
    sharesThisYear: x,
    sharesNextYear: held - x,
    valueThis,
    valueNext,
    taxThis,
    taxNext,
    tax: taxThis + taxNext,
    net,
    profit: net - sum.thisYear.netCost,
    effectiveTaxPct: valueThis + valueNext > 0 ? ((taxThis + taxNext) / (valueThis + valueNext)) * 100 : 0,
  };
}

/** Shares that fit in this year's remaining low-rate room at today's price. */
export function sharesAtLowRateThisYear(summary) {
  const price = summary.currentPrice;
  if (!(price > 0)) return 0;
  return Math.min(summary.sharesHeld, summary.thisYear.thresholdLeft / price);
}

/**
 * Advice for this year vs next year, plus a plan that keeps every year's sale
 * inside the low-rate threshold (at today's price, ignoring price changes).
 */
export function buildSellAdvice(plan, { today = new Date() } = {}) {
  const { settings } = normalizeEmployeePlan(plan);
  const summary = computeEmployeePlanSummary(plan, { today });
  const year = today.getFullYear();
  const price = summary.currentPrice;
  const held = summary.sharesHeld;
  const lowRoom = sharesAtLowRateThisYear(summary);
  const recommended = planSaleSplit(plan, lowRoom, { today, summary });
  const allNow = planSaleSplit(plan, held, { today, summary });
  const allNext = planSaleSplit(plan, 0, { today, summary });

  const spread = [];
  let left = held;
  let y = year;
  if (lowRoom > 0) {
    spread.push({ year: y, shares: lowRoom });
    left -= lowRoom;
  }
  for (let i = 0; i < 15 && left > 1e-9 && price > 0; i += 1) {
    y += 1;
    const already = summary.incomeByYear[y] || 0;
    const room = Math.max(0, getShareTaxThreshold(y, settings) - already) / price;
    const shares = Math.min(left, room);
    if (shares <= 0) break;
    spread.push({ year: y, shares });
    left -= shares;
  }
  const spreadRows = spread.map((r) => ({
    ...r,
    value: r.shares * price,
    tax: r.shares * price * (num(settings.shareTaxLowPct) / 100),
  }));
  const spreadTax = spreadRows.reduce((t, r) => t + r.tax, 0);

  return {
    year,
    price,
    held,
    lowRoom,
    recommended,
    allNow,
    allNext,
    savingVsAllNow: allNow.tax - recommended.tax,
    spread: spreadRows,
    spreadTax,
    spreadSavingVsAllNext: allNext.tax - spreadTax,
    thresholdLeft: summary.thisYear.thresholdLeft,
    lowPct: num(settings.shareTaxLowPct),
    highPct: num(settings.shareTaxHighPct),
  };
}

// ---------- Advantage over a normal investor ----------

/**
 * What a normal investor (not employed at the company) would have made with the same
 * cash out of pocket: each month they get the contribution as salary, pay salary tax,
 * and buy shares at the same price with what is left. Only their gain is share income.
 * The employee route is the plan itself, where the full sale value is share income.
 */
export function computeNormalInvestor(plan, { today = new Date(), summary = null } = {}) {
  const { settings, purchases } = normalizeEmployeePlan(plan);
  const sum = summary || computeEmployeePlanSummary(plan, { today });
  const factor = 1 - Math.min(100, Math.max(0, num(settings.salaryMarginalTaxPct))) / 100;
  const year = today.getFullYear();

  const events = [
    ...purchases.map((p) => ({ kind: 'buy', date: String(p.date || ''), item: p })),
    ...sum.sales.map((s) => ({ kind: 'sell', date: String(s.date || ''), item: s })),
  ].sort((a, b) => a.date.localeCompare(b.date) || (a.kind === 'buy' ? -1 : 1));

  let shares = 0;
  let cost = 0;
  let saleValue = 0;
  let costOfSold = 0;
  const gainByYear = {};
  for (const ev of events) {
    if (ev.kind === 'buy') {
      shares += getPurchaseShares(ev.item) * factor;
      cost += Math.max(0, num(ev.item.amount)) * factor;
    } else {
      const sold = Math.min(shares, num(ev.item.shares) * factor);
      const avg = shares > 0 ? cost / shares : 0;
      const value = sold * num(ev.item.price);
      shares -= sold;
      cost -= avg * sold;
      saleValue += value;
      costOfSold += avg * sold;
      const y = yearOf(ev.date);
      gainByYear[y] = (gainByYear[y] || 0) + (value - avg * sold);
    }
  }
  const realisedTax = Object.entries(gainByYear).reduce(
    (t, [y, gain]) => t + taxForYear(Number(y), Math.max(0, gain), settings),
    0
  );
  const realisedProfit = saleValue - costOfSold - realisedTax;

  const value = shares * sum.currentPrice;
  const gain = value - cost;
  const next = year + 1;
  const already = Math.max(0, gainByYear[next] || 0);
  const unrealisedTax = Math.max(0, gain) > 0
    ? taxForYear(next, already + gain, settings) - taxForYear(next, already, settings)
    : 0;
  const unrealisedProfit = gain - unrealisedTax;
  const totalProfit = realisedProfit + unrealisedProfit;

  return {
    realisedProfit,
    unrealisedProfit,
    totalProfit,
    roiPct: sum.cashNotPaidOut > 0 ? (totalProfit / sum.cashNotPaidOut) * 100 : 0,
    advantage: sum.totalProfit - totalProfit,
    realisedAdvantage: sum.realisedProfit - realisedProfit,
    unrealisedAdvantage: sum.nextYear.profit - unrealisedProfit,
  };
}

// ---------- Selling with purchases that keep coming ----------

/** Selling `shares` now: this year's share income tax on top of what is already realised. */
export function sellNowQuote(plan, shares, { today = new Date(), summary = null } = {}) {
  const { settings } = normalizeEmployeePlan(plan);
  const sum = summary || computeEmployeePlanSummary(plan, { today });
  const year = today.getFullYear();
  const n = Math.min(sum.sharesHeld, Math.max(0, num(shares)));
  const value = n * sum.currentPrice;
  const already = sum.incomeByYear[year] || 0;
  const tax = taxForYear(year, already + value, settings) - taxForYear(year, already, settings);
  const threshold = getShareTaxThreshold(year, settings);
  const lowPart = Math.max(0, Math.min(value, threshold - already));
  return {
    shares: n,
    value,
    tax,
    net: value - tax,
    realCost: n * sum.avgNetCost,
    profit: value - tax - n * sum.avgNetCost,
    lowPart,
    highPart: value - lowPart,
    effectivePct: value > 0 ? (tax / value) * 100 : 0,
  };
}

/**
 * Year-by-year plan that assumes the monthly purchases continue and that every year
 * you sell up to that year's low-rate threshold, at today's price.
 * `contributionFor(dateIso)` gives the amount for a purchase date (salary x %).
 */
export function buildForwardPlan(
  plan,
  { today = new Date(), years = 4, summary = null, contributionFor = null } = {}
) {
  const { settings } = normalizeEmployeePlan(plan);
  const sum = summary || computeEmployeePlanSummary(plan, { today });
  const price = sum.currentPrice;
  const todayIso = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const amountFor = contributionFor || (() => getMonthlyContribution(settings));
  const known = new Set(sum.purchases.map((p) => String(p.date).slice(0, 7)));
  const lowPct = num(settings.shareTaxLowPct);
  const highPct = num(settings.shareTaxHighPct);

  let holding = sum.sharesHeld;
  const rows = [];
  for (let i = 0; i < years; i += 1) {
    const y = today.getFullYear() + i;
    let boughtValue = 0;
    let purchases = 0;
    for (let m = 1; m <= 12; m += 1) {
      const date = getPurchaseDate(y, m, settings);
      if (date <= todayIso || known.has(date.slice(0, 7))) continue;
      boughtValue += num(amountFor(date));
      purchases += 1;
    }
    const boughtShares = price > 0 ? boughtValue / price : 0;
    holding += boughtShares;
    const threshold = getShareTaxThreshold(y, settings);
    const room = Math.max(0, threshold - (sum.incomeByYear[y] || 0));
    const sellValue = Math.min(room, holding * price);
    const sellShares = price > 0 ? sellValue / price : 0;
    holding -= sellShares;
    rows.push({
      year: y,
      purchases,
      boughtValue,
      boughtShares,
      threshold,
      room,
      sellValue,
      sellShares,
      tax: sellValue * (lowPct / 100),
      holdingShares: holding,
      holdingValue: holding * price,
    });
  }

  const fullYear = rows.find((r) => r.purchases === 12) || rows[rows.length - 1];
  const yearlyBuy = fullYear ? fullYear.boughtValue : 0;
  const yearlyThreshold = fullYear ? fullYear.threshold : 0;
  return {
    price,
    rows,
    yearlyBuy,
    yearlyThreshold,
    yearlyExcess: Math.max(0, yearlyBuy - yearlyThreshold),
    lowPct,
    highPct,
    thisYearRoom: rows[0] ? rows[0].room : 0,
  };
}

// ---------- Share price history (e.g. 5 years of weekly closes) ----------

/** Yahoo chart payload -> [{ date, close }], oldest first. */
export function normalizeHistory(payload) {
  const result = payload?.chart?.result?.[0];
  if (!result) return [];
  const ts = result.timestamp || [];
  const closes = result.indicators?.quote?.[0]?.close || [];
  const points = [];
  for (let i = 0; i < ts.length; i += 1) {
    const close = num(closes[i]);
    if (close > 0) points.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), close });
  }
  return points;
}

/**
 * Peaks, troughs, a moving average and the overall trend of a price history.
 * Peaks are the highest close within `window` points on each side, at least 10 %
 * above the lowest close in that span.
 */
export function analyzeHistory(points, { window = 13, maPeriod = 26 } = {}) {
  if (!Array.isArray(points) || points.length < 3) return null;
  const closes = points.map((p) => p.close);
  let hi = 0;
  let lo = 0;
  closes.forEach((c, i) => {
    if (c > closes[hi]) hi = i;
    if (c < closes[lo]) lo = i;
  });

  const peaks = [];
  for (let i = 0; i < closes.length; i += 1) {
    const from = Math.max(0, i - window);
    const to = Math.min(closes.length - 1, i + window);
    const span = closes.slice(from, to + 1);
    if (closes[i] === Math.max(...span) && closes[i] >= Math.min(...span) * 1.1) {
      if (!peaks.length || i - peaks[peaks.length - 1].index > window) {
        peaks.push({ index: i, date: points[i].date, close: closes[i] });
      }
    }
  }

  const ma = closes.map((_, i) => {
    if (i + 1 < maPeriod) return null;
    const slice = closes.slice(i + 1 - maPeriod, i + 1);
    return slice.reduce((a, b) => a + b, 0) / maPeriod;
  });

  // Least squares on log price against time in years.
  const t0 = Date.parse(points[0].date);
  const xs = points.map((p) => (Date.parse(p.date) - t0) / (365.25 * 86400000));
  const ys = closes.map((c) => Math.log(c));
  const n = xs.length;
  const mx = xs.reduce((a, b) => a + b, 0) / n;
  const my = ys.reduce((a, b) => a + b, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i += 1) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
  }
  const slope = sxx > 0 ? sxy / sxx : 0;
  const intercept = my - slope * mx;
  const trend = xs.map((x) => Math.exp(intercept + slope * x));

  const current = closes[closes.length - 1];
  return {
    high: { date: points[hi].date, close: closes[hi] },
    low: { date: points[lo].date, close: closes[lo] },
    current,
    fromHighPct: (current / closes[hi] - 1) * 100,
    fromLowPct: (current / closes[lo] - 1) * 100,
    peaks,
    ma,
    trend,
    trendPctPerYear: (Math.exp(slope) - 1) * 100,
    vsTrendPct: (current / trend[trend.length - 1] - 1) * 100,
  };
}

// ---------- When does the plan stop paying off? ----------

/**
 * Your yearly return after tax for a given yearly return on the share, with the
 * monthly schedule continuing in steady state: every month `contribution` of gross
 * salary buys shares, each purchase is sold after `holdYears`, so each year you sell
 * about twelve purchases. That year's sale value is all share income (low rate up to
 * the threshold, high rate above). Compared with taking the contribution as salary:
 * contribution x (1 - salary tax), which is what the plan really costs you.
 */
export function returnVsShare({
  contribution,
  shareReturnPct,
  holdYears = 1,
  salaryTaxPct = 42,
  lowPct = 27,
  highPct = 42,
  threshold = 79400,
}) {
  const c = Math.max(0, num(contribution));
  const h = Math.max(0.25, num(holdYears) || 1);
  const growth = Math.max(0, 1 + num(shareReturnPct) / 100) ** h;
  const netCost = getNetCost(c, salaryTaxPct);
  const yearlySale = 12 * c * growth;
  const tax = computeShareIncomeTax(yearlySale, { lowPct, highPct, threshold });
  const netPerPurchase = (yearlySale - tax) / 12;
  const ratio = netCost > 0 ? netPerPurchase / netCost : 0;
  return {
    contribution: c,
    netCost,
    saleValue: c * growth,
    yearlySale,
    tax,
    effectiveTaxPct: yearlySale > 0 ? (tax / yearlySale) * 100 : 0,
    netPerPurchase,
    gainPerPurchase: netPerPurchase - netCost,
    annualReturnPct: ratio > 0 ? (ratio ** (1 / h) - 1) * 100 : -100,
  };
}

/**
 * Sell immediately or hold Demant a year? One year of purchases under today's tax scheme.
 * hold: every purchase is sold a year later, after Demant's return.
 * now:  every purchase is sold at once (the sale equals the purchase); what is left after share tax
 *       is invested for the year at the market's return before tax, and that gain is taxed as share
 *       income on top of the year's Demant sales.
 * breakEvenDemantPct is the Demant return at which both give the same.
 */
export function sellTiming({ contribution, salaryTaxPct = 42, lowPct = 27, highPct = 42, threshold = 79400, demantPct = 0, marketPct = 0 }) {
  const c = Math.max(0, num(contribution));
  const yearCost = 12 * getNetCost(c, salaryTaxPct);
  const tax = (v) => computeShareIncomeTax(v, { lowPct, highPct, threshold });
  const sale = 12 * c;
  const holdFor = (r) => {
    const holdSale = sale * Math.max(0, 1 + num(r) / 100);
    return { sale: holdSale, tax: tax(holdSale), kept: holdSale - tax(holdSale) };
  };
  const nowKept = sale - tax(sale);
  const gain = nowKept * (num(marketPct) / 100);
  const gainTax = tax(sale + gain) - tax(sale);
  const nowEnd = nowKept + gain - gainTax;
  const hold = holdFor(demantPct);
  const pct = (v) => (yearCost > 0 ? ((v - yearCost) / yearCost) * 100 : 0);
  let lo = -99.9;
  let hi = 500;
  let breakEvenDemantPct = null;
  if (holdFor(hi).kept >= nowEnd && holdFor(lo).kept <= nowEnd) {
    for (let k = 0; k < 80; k += 1) {
      const mid = (lo + hi) / 2;
      if (holdFor(mid).kept < nowEnd) lo = mid;
      else hi = mid;
    }
    breakEvenDemantPct = (lo + hi) / 2;
  }
  return {
    yearCost,
    hold: { ...hold, end: hold.kept, pct: pct(hold.kept) },
    now: { sale, tax: tax(sale), kept: nowKept, gain, gainTax, end: nowEnd, pct: pct(nowEnd) },
    breakEvenDemantPct,
  };
}

/**
 * The share's yearly return at which the plan gives exactly what the salary would have (0 % after tax),
 * or, with targetPct, the share return needed for that return on net cost (e.g. a 5 % benchmark).
 */
export function breakEvenShareReturn(options, targetPct = 0) {
  let lo = -99.9;
  let hi = 200;
  if (returnVsShare({ ...options, shareReturnPct: hi }).annualReturnPct < targetPct) return null;
  for (let i = 0; i < 80; i += 1) {
    const mid = (lo + hi) / 2;
    if (returnVsShare({ ...options, shareReturnPct: mid }).annualReturnPct < targetPct) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

/** Yearly price return over the last `years` of a [{ date, close }] history (oldest first). */
export function annualizedReturnPct(points, years, today = new Date()) {
  if (!Array.isArray(points) || points.length < 2) return null;
  const last = points[points.length - 1];
  const target = new Date(today);
  target.setFullYear(target.getFullYear() - years);
  const targetIso = target.toISOString().slice(0, 10);
  const first = points.find((p) => String(p.date) >= targetIso);
  if (!first || first === last || String(points[0].date) > targetIso) return null;
  const span = (Date.parse(last.date) - Date.parse(first.date)) / (365.25 * 86400000);
  if (!(span > 0.5) || !(num(first.close) > 0)) return null;
  return ((num(last.close) / num(first.close)) ** (1 / span) - 1) * 100;
}

/** Yahoo daily chart payload -> [{ date, open }], oldest first (open, or close when open is missing). */
export function normalizeDailyOpens(payload) {
  const result = payload?.chart?.result?.[0];
  if (!result) return [];
  const ts = result.timestamp || [];
  const quote = result.indicators?.quote?.[0] || {};
  const points = [];
  for (let i = 0; i < ts.length; i += 1) {
    const open = num(quote.open?.[i]) || num(quote.close?.[i]);
    if (open > 0) points.push({ date: new Date(ts[i] * 1000).toISOString().slice(0, 10), open });
  }
  return points;
}

/**
 * The current schedule replayed on the share's real history, one result per calendar year:
 * that year's 12 monthly purchases (purchase day, or the next trading day, at the opening
 * price), each sold `holdYears` later on the same month's purchase day. The sales all fall
 * in one calendar year, so they are taxed together with that year's threshold.
 *   shareReturnPct: the share's yearly price change on that year's purchases (average of the 12
 *                   purchases, from purchase to sale), so it lines up with returnVsShare's break-even
 *   yourReturnPct:  your yearly return after all tax, against taking the money as salary
 * Only years whose sales have all happened are included.
 */
export function historicalYears(daily, options) {
  const { contribution, holdYears = 1, purchaseDay = 8 } = options;
  const h = Math.max(1, Math.round(num(holdYears)) || 1);
  if (!Array.isArray(daily) || daily.length < 300 || !(num(contribution) > 0)) return [];
  const dates = daily.map((p) => p.date);
  const lastDate = dates[dates.length - 1];
  // First trading day on or after a date (binary search), or null when beyond the data.
  const openOn = (iso) => {
    let lo = 0;
    let hi = dates.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (dates[mid] < iso) lo = mid + 1;
      else hi = mid;
    }
    if (lo >= dates.length || dates[lo] > addDays(iso, 7)) return null;
    return daily[lo];
  };
  const firstYear = Number(dates[0].slice(0, 4)) + 1;
  const lastYear = Number(lastDate.slice(0, 4)) - h;
  const c = num(contribution);
  const netCost = 12 * getNetCost(c, options.salaryTaxPct);
  const years = [];
  for (let y = firstYear; y <= lastYear; y += 1) {
    let saleValue = 0;
    let complete = true;
    for (let m = 1; m <= 12; m += 1) {
      const buy = openOn(getPurchaseDate(y, m, { purchaseDay }));
      const sale = openOn(getPurchaseDate(y + h, m, { purchaseDay }));
      if (!buy || !sale) {
        complete = false;
        break;
      }
      saleValue += c * (sale.open / buy.open);
    }
    if (!complete) continue;
    const tax = computeShareIncomeTax(saleValue, options);
    const ratio = (saleValue - tax) / netCost;
    years.push({
      year: y,
      soldIn: y + h,
      shareReturnPct: ((saleValue / (12 * c)) ** (1 / h) - 1) * 100,
      yourReturnPct: ratio > 0 ? (ratio ** (1 / h) - 1) * 100 : -100,
      saleValue,
      tax,
      gain: saleValue - tax - netCost,
    });
  }
  return years;
}

function addDays(iso, days) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
