/**
 * Household areas next to the investments: spending, properties, pension and Airbnb.
 * Pure functions only (no DOM), so they run in the browser and in Node tests.
 */

import { mortgageSchedule } from './mortgage.js';

export const OWNERS = ['Joint', 'Janne', 'Christian'];

export const SPENDING_CATEGORIES = [
  'Mortgage',
  'Housing',
  'Utilities',
  'Food & groceries',
  'Transport',
  'Car',
  'Sports',
  'Beauty',
  'Clothes',
  'Insurance',
  'Subscriptions',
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
    airbnb: [],
    airbnbMonths: [],
    airbnbReviews: [],
    bankAccounts: {},
    bankOverrides: {},
    postMoves: {},
    postCuts: {},
    housingSplits: [],
    trips: [],
    spendCategories: [],
    categoryNames: {},
    hiddenCategories: [],
    categoryIcons: {},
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
    // Fields without their own rule below (privateOneOffs, overviewWage, spendCategories, ...) are kept as stored.
    ...src,
    properties,
    pensions: Array.isArray(src.pensions) ? src.pensions : [],
    spending: Array.isArray(src.spending) ? src.spending : [],
    airbnb: Array.isArray(src.airbnb) ? src.airbnb : [],
    // Airbnb's earnings report per month and listing (older years without booking details).
    airbnbMonths: Array.isArray(src.airbnbMonths) ? src.airbnbMonths : [],
    // Rating and number of reviews, typed in now and then: [{ date, rating, count }].
    airbnbReviews: Array.isArray(src.airbnbReviews) ? src.airbnbReviews : [],
    // Bank accounts (Jyske): account number -> { owner: Janne/Christian/Joint, role }.
    bankAccounts: src.bankAccounts && typeof src.bankAccounts === 'object' ? src.bankAccounts : {},
    // Postings moved to another category by hand: 'konto|noegle' -> category id.
    bankOverrides: src.bankOverrides && typeof src.bankOverrides === 'object' ? src.bankOverrides : {},
    // Budget account postings moved by hand to a post/line of Fælles udgifter: 'konto|noegle' -> 'post|line'.
    postMoves: src.postMoves && typeof src.postMoves === 'object' ? src.postMoves : {},
    // "Del op": parts of one posting sent elsewhere: 'konto|noegle' -> [{ to: 'post|line', kr }].
    postCuts: src.postCuts && typeof src.postCuts === 'object' ? src.postCuts : {},
    // The ejerforening payment split into lines from a month on: [{ from: 'YYYY-MM', parts: { line: kr } }].
    housingSplits: Array.isArray(src.housingSplits) ? src.housingSplits : [],
    // Trips: spending in the period counts as Holiday: [{ id, name, from, to }].
    trips: Array.isArray(src.trips) ? src.trips : [],
    // Own categories for unbudgeted private spending: [{ id: 'x-…', label }].
    spendCategories: Array.isArray(src.spendCategories) ? src.spendCategories : [],
    // Built-in categories renamed: id -> name.
    categoryNames: src.categoryNames && typeof src.categoryNames === 'object' ? src.categoryNames : {},
    // Built-in categories deleted (their postings count as Fornøjelser og andet): [id].
    hiddenCategories: Array.isArray(src.hiddenCategories) ? src.hiddenCategories : [],
    // Icons picked for categories (src/categoryIcons.js): id -> icon name.
    categoryIcons: src.categoryIcons && typeof src.categoryIcons === 'object' ? src.categoryIcons : {},
  };
}

// ---------- Savings accounts (bank balances counted in Formue) ----------

/**
 * Savings accounts typed in on the Formue card: [{ id, name, owner, balance, date }]
 * (household.savings). Until something is typed, the joint Jyske savings account with the
 * balance Janne gave on 2026-12-11. Joint accounts are split 50/50 in Formue.
 */
export const DEFAULT_SAVINGS = [
  { id: 'jyske-faelles', name: 'Fælles opsparing (Jyske Bank)', owner: 'Joint', balance: 140000, date: '2026-12-11' },
];

export function savingsAccounts(h) {
  const stored = h && Array.isArray(h.savings) ? h.savings : null;
  return (stored || DEFAULT_SAVINGS).map((a) => ({ ...a }));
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

/**
 * The home's realkreditlån today, from the same payment plan as the Lån page (mortgageSchedule):
 * restgæld after the last term that has ended by `today` (paid as the bank charged it, else the
 * plan's figure, `estimate`), or the hovedstol before the first term.
 * loans: loanFromDb(...) rows (loanBook.loans). Returns [{ id, name, balance, date, estimate }].
 */
export function mortgageDebt(loans = [], today = new Date().toISOString().slice(0, 10)) {
  return loans.map((loan) => {
    const rows = mortgageSchedule(loan);
    const past = rows.filter((r) => r.date <= today);
    const row = past[past.length - 1] || null;
    return {
      id: loan.id,
      name: loan.name || 'Realkreditlån',
      balance: row ? row.balance : num(loan.principal),
      date: row ? row.date : null,
      estimate: !!row && !row.paid,
    };
  });
}

/**
 * The property's facts from the `ejendom` table (purchase price, size) over the app state's own
 * fields; the app state is used while the table is missing or has no row. dbRow: an ejendom row.
 */
export function withPropertyFacts(p, dbRow) {
  if (!dbRow) return p;
  return {
    ...p,
    purchasePrice: dbRow.koebspris != null ? Number(dbRow.koebspris) : p.purchasePrice,
    purchaseDate: dbRow.koebsdato || p.purchaseDate || null,
    areaM2: dbRow.areal_m2 != null ? Number(dbRow.areal_m2) : p.areaM2,
  };
}

/** Price per m² of a property: the sell price ÷ its size (0 without both). */
export const pricePerM2 = (p) => (num(p.areaM2) > 0 && num(p.value) > 0 ? num(p.value) / num(p.areaM2) : 0);

/**
 * mortgages: mortgageDebt(...) for the home; they count as its debt next to loans typed in by hand
 * (the realkreditlån lives in the database, not in the property's own `loans`).
 */
export function propertySummary(p, mortgages = []) {
  const loans = Array.isArray(p.loans) ? p.loans : [];
  // Until a sell price is typed in, the friværdi is unknown: the realkreditlån is left out rather
  // than putting the whole restgæld into net worth as negative equity.
  const value = Math.max(0, num(p.value));
  const priced = value > 0;
  const dbDebt = p.kind === 'home' && priced ? mortgages.reduce((t, m) => t + Math.max(0, num(m.balance)), 0) : 0;
  const debt = loans.reduce((t, l) => t + Math.max(0, num(l.balance)), 0) + dbDebt;
  const loanPayments = loans.reduce((t, l) => t + Math.max(0, num(l.monthlyPayment)), 0);
  const rent = p.kind === 'rental' ? Math.max(0, num(p.monthlyRent)) : 0;
  const costs = Math.max(0, num(p.monthlyCosts));
  const interestMonthly = loans.reduce((t, l) => t + (Math.max(0, num(l.balance)) * num(l.ratePct)) / 100 / 12, 0);
  // Price increase since purchase (the home: purchase price typed in once on the Friværdi card).
  const purchasePrice = Math.max(0, num(p.purchasePrice));
  const gain = purchasePrice > 0 && value > 0 ? value - purchasePrice : 0;
  return {
    value,
    purchasePrice,
    gain,
    gainPct: purchasePrice > 0 && value > 0 ? (gain / purchasePrice) * 100 : null,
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
export function householdOverview({ household, investmentsByOwner = {}, airbnbToday = new Date(), owner = 'ALL', mortgages = [] }) {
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
    const s = propertySummary(p, mortgages);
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
