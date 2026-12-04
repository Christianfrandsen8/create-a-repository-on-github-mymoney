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
export const DEFAULT_SHARE_TAX_THRESHOLDS = { 2025: 67500, 2026: 79400 };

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
      // If the purchase day falls on a weekend: 'tenth' = buy on the 10th, 'next' = next weekday.
      weekendRule: 'tenth',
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
 * Purchase date for a month: the purchase day (default the 8th). If that is a
 * Saturday or Sunday, the 10th ('tenth') or the next weekday ('next').
 */
export function getPurchaseDate(year, month, { purchaseDay = 8, weekendRule = 'tenth' } = {}) {
  const day = Math.min(28, Math.max(1, Math.round(num(purchaseDay)) || 8));
  const d = new Date(Date.UTC(year, month - 1, day));
  const dow = d.getUTCDay();
  if (dow === 6 || dow === 0) {
    if (weekendRule === 'next') {
      d.setUTCDate(d.getUTCDate() + (dow === 6 ? 2 : 1));
    } else {
      d.setUTCDate(day + 2);
    }
  }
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
  let sharesBought = 0;
  let sharesSold = 0;
  let totalContribution = 0;
  let cashNotPaidOut = 0;
  let costOfSold = 0;
  let saleValue = 0;
  const incomeByYear = {};
  const purchaseRows = [];
  const saleRows = [];

  for (const ev of events) {
    if (ev.kind === 'buy') {
      const shares = getPurchaseShares(ev.item);
      const amount = Math.max(0, num(ev.item.amount));
      const netCost = getNetCost(amount, marginalPct);
      sharesHeld += shares;
      sharesBought += shares;
      costHeld += netCost;
      totalContribution += amount;
      cashNotPaidOut += netCost;
      purchaseRows.push({ ...ev.item, shares, amount, netCost, price: getPurchasePrice(ev.item) });
    } else {
      const requested = Math.max(0, num(ev.item.shares));
      const shares = Math.min(requested, sharesHeld);
      const avg = sharesHeld > 0 ? costHeld / sharesHeld : 0;
      const value = shares * Math.max(0, num(ev.item.price));
      const cost = avg * shares;
      sharesHeld -= shares;
      costHeld -= cost;
      sharesSold += shares;
      costOfSold += cost;
      saleValue += value;
      const y = yearOf(ev.date);
      incomeByYear[y] = (incomeByYear[y] || 0) + value;
      saleRows.push({ ...ev.item, shares, value, netCostOfShares: cost, oversold: requested > shares + 1e-9 });
    }
  }
  if (sharesHeld < 1e-9) {
    sharesHeld = 0;
    costHeld = 0;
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
