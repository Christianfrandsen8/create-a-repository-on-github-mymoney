/**
 * Household areas next to the investments: spending, properties, pension and Airbnb.
 * Pure functions only (no DOM), so they run in the browser and in Node tests.
 */

export const OWNERS = ['Joint', 'Janne', 'Christian'];

export const SPENDING_CATEGORIES = [
  'Mortgage',
  'Housing',
  'Utilities',
  'Insurance',
  'Subscriptions',
  'Food & groceries',
  'Transport',
  'Car',
  'Sports',
  'Beauty',
  'Clothes',
  'Children',
  'Leisure',
  'Travel',
  'Other',
];

export const INVESTMENT_ACCOUNTS = [
  { id: 'equateplus', label: 'EquatePlus', owner: 'Janne', platform: 'EquatePlus' },
  { id: 'saxo', label: 'Saxo Bank', owner: 'Janne', platform: 'Saxo Bank' },
  { id: 'nordnet', label: 'Nordnet', owner: 'Christian', platform: 'Nordnet' },
];

export function createDefaultProperties() {
  return [
    { id: 'home', name: 'Our Home ♥️', owner: 'Joint', kind: 'home', value: 0, monthlyCosts: 0, monthlyRent: 0, loans: [] },
    { id: 'sydhavnen', name: 'Rental Sydhavnen', owner: 'Christian', kind: 'rental', value: 0, monthlyCosts: 0, monthlyRent: 0, loans: [] },
    { id: 'osterbro', name: 'Rental Østerbro', owner: 'Christian', kind: 'rental', value: 0, monthlyCosts: 0, monthlyRent: 0, loans: [] },
  ];
}

export function createDefaultHousehold() {
  return {
    properties: createDefaultProperties(),
    pensions: [],
    spending: [],
    budget: {},
    airbnb: [],
    airbnbMonths: [],
    airbnbReviews: [],
    bankAccounts: {},
    bankOverrides: {},
    trips: [],
  };
}

const num = (v) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};

/** Merge stored household data over defaults; the three properties always exist. */
export function normalizeHousehold(data) {
  const defaults = createDefaultHousehold();
  const src = data && typeof data === 'object' ? data : {};
  const stored = Array.isArray(src.properties) ? src.properties : [];
  const properties = defaults.properties.map((p) => {
    const found = stored.find((s) => s && s.id === p.id);
    if (!found) return p;
    const name = found.name && found.name !== 'Home' ? found.name : p.name;
    return { ...p, ...found, name, loans: Array.isArray(found.loans) ? found.loans : [] };
  });
  for (const extra of stored) {
    if (extra && extra.id && !properties.some((p) => p.id === extra.id)) {
      properties.push({ ...extra, loans: Array.isArray(extra.loans) ? extra.loans : [] });
    }
  }
  return {
    properties,
    pensions: Array.isArray(src.pensions) ? src.pensions : [],
    spending: Array.isArray(src.spending) ? src.spending : [],
    // Budget for the budget account: { item: kr a month } (empty: the spreadsheet's, see spendingOverview.js).
    budget: src.budget && typeof src.budget === 'object' && !Array.isArray(src.budget) ? src.budget : {},
    airbnb: Array.isArray(src.airbnb) ? src.airbnb : [],
    // Airbnb's earnings report per month and listing (older years without booking details).
    airbnbMonths: Array.isArray(src.airbnbMonths) ? src.airbnbMonths : [],
    // Rating and number of reviews, typed in now and then: [{ date, rating, count }].
    airbnbReviews: Array.isArray(src.airbnbReviews) ? src.airbnbReviews : [],
    // Bank accounts (Jyske): account number -> { owner: Janne/Christian/Joint, role }.
    bankAccounts: src.bankAccounts && typeof src.bankAccounts === 'object' ? src.bankAccounts : {},
    // Postings moved to another category by hand: 'konto|noegle' -> category id.
    bankOverrides: src.bankOverrides && typeof src.bankOverrides === 'object' ? src.bankOverrides : {},
    // Trips: spending in the period counts as Holiday: [{ id, name, from, to }].
    trips: Array.isArray(src.trips) ? src.trips : [],
  };
}

// ---------- Owner filter (Both / Janne / Christian; Both includes joint items) ----------

/** Only what belongs to `owner`; Airbnb bookings follow the owner of their property. */
export function filterHousehold(h, owner = 'ALL') {
  if (!owner || owner === 'ALL') return h;
  const mine = (x) => (x.owner || 'Joint') === owner;
  const properties = h.properties.filter(mine);
  const ids = new Set(properties.map((p) => p.id));
  return {
    properties,
    pensions: h.pensions.filter(mine),
    spending: h.spending.filter(mine),
    airbnb: h.airbnb.filter((b) => ids.has(b.propertyId || 'home')),
  };
}

// ---------- Properties ----------

export function propertySummary(p) {
  const loans = Array.isArray(p.loans) ? p.loans : [];
  const debt = loans.reduce((t, l) => t + Math.max(0, num(l.balance)), 0);
  const loanPayments = loans.reduce((t, l) => t + Math.max(0, num(l.monthlyPayment)), 0);
  const value = Math.max(0, num(p.value));
  const rent = p.kind === 'rental' ? Math.max(0, num(p.monthlyRent)) : 0;
  const costs = Math.max(0, num(p.monthlyCosts));
  const interestMonthly = loans.reduce((t, l) => t + (Math.max(0, num(l.balance)) * num(l.ratePct)) / 100 / 12, 0);
  return {
    value,
    debt,
    equity: value - debt,
    loanToValuePct: value > 0 ? (debt / value) * 100 : 0,
    loanPayments,
    interestMonthly,
    costs,
    rent,
    // What the property costs or earns you each month, loans included.
    monthlyCashFlow: rent - costs - loanPayments,
    grossYieldPct: value > 0 && rent > 0 ? ((rent * 12) / value) * 100 : 0,
  };
}

// ---------- Spending ----------

export function monthlyAmount(item) {
  const amount = Math.max(0, num(item.amount));
  if (item.frequency === 'yearly') return amount / 12;
  if (item.frequency === 'quarterly') return amount / 3;
  return amount;
}

/** How a budget line is split, like the spreadsheet: { Janne, Christian } as fractions. Joint
 *  lines use janneSharePct (Janne's part in %, default 50). */
export function budgetShares(item = {}) {
  if (item.owner === 'Janne') return { Janne: 1, Christian: 0 };
  if (item.owner === 'Christian') return { Janne: 0, Christian: 1 };
  const pct = Number(item.janneSharePct);
  const j = Number.isFinite(pct) && pct >= 0 && pct <= 100 && String(item.janneSharePct ?? '') !== '' ? pct / 100 : 0.5;
  return { Janne: j, Christian: 1 - j };
}

/** The budget as the spreadsheet shows it: per category and line, kr a month for Total, Janne, Christian. */
export function budgetTable(items = []) {
  const groups = new Map();
  const total = { total: 0, Janne: 0, Christian: 0 };
  for (const it of items) {
    const m = monthlyAmount(it);
    const sh = budgetShares(it);
    const line = { item: it, total: m, Janne: m * sh.Janne, Christian: m * sh.Christian };
    const cat = it.category || 'Other';
    const g = groups.get(cat) || { category: cat, lines: [], total: 0, Janne: 0, Christian: 0 };
    g.lines.push(line);
    for (const k of ['total', 'Janne', 'Christian']) {
      g[k] += line[k];
      total[k] += line[k];
    }
    groups.set(cat, g);
  }
  const order = (c) => (SPENDING_CATEGORIES.indexOf(c) < 0 ? 99 : SPENDING_CATEGORIES.indexOf(c));
  const list = [...groups.values()].sort((a, b) => order(a.category) - order(b.category));
  for (const g of list) g.lines.sort((a, b) => b.total - a.total);
  return { groups: list, total };
}

export function spendingSummary(items = []) {
  const byCategory = {};
  const byOwner = {};
  let monthly = 0;
  for (const it of items) {
    const m = monthlyAmount(it);
    monthly += m;
    const cat = it.category || 'Other';
    byCategory[cat] = (byCategory[cat] || 0) + m;
    const owner = it.owner || 'Joint';
    byOwner[owner] = (byOwner[owner] || 0) + m;
  }
  const categories = Object.entries(byCategory)
    .map(([category, amount]) => ({ category, amount, pct: monthly > 0 ? (amount / monthly) * 100 : 0 }))
    .sort((a, b) => b.amount - a.amount);
  return { monthly, yearly: monthly * 12, categories, byOwner };
}

// ---------- Pension ----------

export function pensionSummary(items = []) {
  const byOwner = {};
  let total = 0;
  let monthly = 0;
  for (const p of items) {
    const balance = Math.max(0, num(p.balance));
    total += balance;
    monthly += Math.max(0, num(p.monthlyContribution));
    const owner = p.owner || 'Joint';
    byOwner[owner] = (byOwner[owner] || 0) + balance;
  }
  return { total, monthly, byOwner };
}

// ---------- Airbnb ----------

const isoToday = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

/** Bookings: payout is what lands in your account after Airbnb's fees. */
export function airbnbSummary(bookings = [], { today = new Date() } = {}) {
  const year = String(today.getFullYear());
  const todayIso = isoToday(today);
  let yearIncome = 0;
  let yearNights = 0;
  let upcomingIncome = 0;
  let upcomingCount = 0;
  const months = [];
  for (let i = 11; i >= 0; i -= 1) {
    const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
    months.push({ key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`, income: 0, nights: 0 });
  }
  for (const b of bookings) {
    const date = String(b.checkIn || '');
    const payout = Math.max(0, num(b.payout));
    const nights = Math.max(0, num(b.nights));
    if (date.startsWith(year)) {
      yearIncome += payout;
      yearNights += nights;
    }
    if (date > todayIso) {
      upcomingIncome += payout;
      upcomingCount += 1;
    }
    const m = months.find((x) => x.key === date.slice(0, 7));
    if (m) {
      m.income += payout;
      m.nights += nights;
    }
  }
  const last12 = months.reduce((t, m) => t + m.income, 0);
  return {
    year: Number(year),
    yearIncome,
    yearNights,
    perNight: yearNights > 0 ? yearIncome / yearNights : 0,
    upcomingIncome,
    upcomingCount,
    months,
    monthlyAverage: last12 / 12,
  };
}

// ---------- Household overview ----------

/**
 * Net worth and monthly flows across the whole household.
 * `investmentsByOwner` is the market value of holdings per owner, already in the display currency.
 */
export function householdOverview({ household, investmentsByOwner = {}, airbnbToday = new Date(), owner = 'ALL' }) {
  const h = filterHousehold(normalizeHousehold(household), owner);
  if (owner !== 'ALL') {
    investmentsByOwner = Object.fromEntries(Object.entries(investmentsByOwner).filter(([o]) => o === owner));
  }
  const owners = new Set(OWNERS);
  Object.keys(investmentsByOwner).forEach((o) => owners.add(o));
  h.properties.forEach((p) => owners.add(p.owner || 'Joint'));
  h.pensions.forEach((p) => owners.add(p.owner || 'Joint'));

  const rows = {};
  for (const o of owners) rows[o] = { owner: o, investments: 0, propertyEquity: 0, pension: 0, total: 0 };

  for (const [o, v] of Object.entries(investmentsByOwner)) rows[o].investments += num(v);

  let propertyValue = 0;
  let propertyDebt = 0;
  let rentalCashFlow = 0;
  let housingCost = 0;
  for (const p of h.properties) {
    const s = propertySummary(p);
    rows[p.owner || 'Joint'].propertyEquity += s.equity;
    propertyValue += s.value;
    propertyDebt += s.debt;
    if (p.kind === 'rental') rentalCashFlow += s.monthlyCashFlow;
    else housingCost += s.loanPayments + s.costs;
  }

  const pension = pensionSummary(h.pensions);
  for (const [o, v] of Object.entries(pension.byOwner)) rows[o].pension += v;

  for (const r of Object.values(rows)) r.total = r.investments + r.propertyEquity + r.pension;
  const people = Object.values(rows).filter(
    (r) => (owner === 'ALL' || r.owner === owner) && (r.total !== 0 || OWNERS.includes(r.owner))
  );

  const investments = people.reduce((t, r) => t + r.investments, 0);
  const propertyEquity = propertyValue - propertyDebt;
  const spending = spendingSummary(h.spending);
  const airbnb = airbnbSummary(h.airbnb, { today: airbnbToday });

  return {
    netWorth: investments + propertyEquity + pension.total,
    investments,
    propertyValue,
    propertyDebt,
    propertyEquity,
    pension: pension.total,
    people,
    monthly: {
      spending: spending.monthly,
      housingCost,
      rentalCashFlow,
      airbnbAverage: airbnb.monthlyAverage,
      pensionContributions: pension.monthly,
    },
  };
}
