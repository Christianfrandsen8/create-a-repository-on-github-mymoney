import { addSnapshot, normalizeInvestPlan, normalizePmi } from './investmentPlan.js';
import {
  DEFAULT_PLATFORMS,
  convertCurrency,
  getMonthKey,
  toISODate,
} from './calculations.js';
import { createSampleState } from './sampleData.js';
import { createDefaultHousehold, normalizeHousehold, savingsAccounts } from './household.js';
import { familyLoanPayments } from './familyLoan.js';
import {
  DEMO_SALARY_SETTINGS,
  EMPLOYEE_PLAN_ACCOUNT_TYPE,
  EMPLOYEE_PLAN_PLATFORM,
  computeEmployeePlanSummary,
  createDefaultEmployeePlan,
  normalizeEmployeePlan,
  withDemoIfEmpty,
} from './employeeShares.js';

const STORAGE_KEY = 'mymoney_household_portfolio_v1';

function generateId(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function getStorage() {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage;
    }
  } catch {
    return null;
  }
  return null;
}

const DEMO_MEMBER_RENAMES = { Emma: 'Janne', Liam: 'Christian' };

/**
 * Saves made before the demo members were renamed still say Emma and Liam.
 * Rename them only when the member list is exactly the old demo list.
 */
function renameDemoMembers(state) {
  const members = state.householdMembers || [];
  if (members.length !== 3 || members.join('|') !== 'Joint|Emma|Liam') return;
  const rename = (name) => DEMO_MEMBER_RENAMES[name] || name;
  state.householdMembers = members.map(rename);
  for (const list of [state.holdings, state.schedules]) {
    for (const item of list || []) item.owner = rename(item.owner);
  }
  if (state.employeePlan?.settings) {
    state.employeePlan.settings.owner = rename(state.employeePlan.settings.owner);
  }
  if (state.filters && DEMO_MEMBER_RENAMES[state.filters.owner]) {
    state.filters.owner = rename(state.filters.owner);
  }
}

/** The app's tabs; older saves may point at tabs that no longer exist. */
const HOUSEHOLD_TABS = ['overview', 'spending', 'investments', 'properties', 'rental', 'pension', 'airbnb', 'tax'];

function tabFromSave(tab) {
  if (tab === 'employee') return 'investments';
  return HOUSEHOLD_TABS.includes(tab) ? tab : 'overview';
}

/** Only Both (ALL), Janne and Christian are offered at the top; anything else becomes Both. */
function ownerFilterOnly(filters = {}) {
  const owner = ['ALL', 'Janne', 'Christian'].includes(filters.owner) ? filters.owner : 'ALL';
  return { filters: { platform: 'ALL', search: '', ...filters, owner } };
}

function normalizeState(parsed) {
  renameDemoMembers(parsed);
  return {
    ...createSampleState(),
    ...parsed,
    filters: {
      platform: 'ALL',
      owner: 'ALL',
      search: '',
      ...(parsed.filters || {}),
    },
    projection: {
      years: 10,
      annualReturnPct: 7.5,
      ...(parsed.projection || {}),
    },
    watchlist: Array.isArray(parsed.watchlist)
      ? parsed.watchlist
      : ['NVDA', 'NOVO-B.CO', '^GSPC', 'VWCE.DE', 'BTC-USD'],
    employeePlan: withDemoIfEmpty(parsed.employeePlan),
    household: normalizeHousehold(parsed.household),
    investPlan: normalizeInvestPlan(parsed.investPlan),
    activeTab: tabFromSave(parsed.activeTab),
    ...ownerFilterOnly(parsed.filters),
  };
}

export class PortfolioStore {
  constructor(initialState = null) {
    this.listeners = new Set();
    this.state = initialState || this.load();
    this.syncEmployeePlanHolding();
  }

  load() {
    const storage = getStorage();
    if (storage) {
      try {
        const raw = storage.getItem(STORAGE_KEY);
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && Array.isArray(parsed.holdings) && Array.isArray(parsed.schedules)) {
            return normalizeState(parsed);
          }
        }
      } catch {
        // Fallback to sample state if localStorage JSON is malformed
      }
    }
    return createSampleState();
  }

  save() {
    const storage = getStorage();
    if (storage) {
      try {
        storage.setItem(STORAGE_KEY, JSON.stringify(this.state));
      } catch {
        // Ignore quota errors cleanly
      }
    }
  }

  /** Replaces the whole state (e.g. with the copy from the database). */
  replaceState(newState) {
    if (!newState || !Array.isArray(newState.holdings) || !Array.isArray(newState.schedules)) return;
    this.state = normalizeState(newState);
    this.syncEmployeePlanHolding();
    this.notify();
  }

  subscribe(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  notify() {
    this.save();
    for (const fn of this.listeners) {
      fn(this.state);
    }
  }

  getState() {
    return this.state;
  }

  getAllPlatforms() {
    const set = new Set(DEFAULT_PLATFORMS);
    for (const p of this.state.customPlatforms || []) set.add(p);
    for (const h of this.state.holdings) if (h.platform) set.add(h.platform);
    for (const s of this.state.schedules) if (s.platform) set.add(s.platform);
    return Array.from(set);
  }

  getAllOwners() {
    const set = new Set(this.state.householdMembers || ['Joint']);
    for (const h of this.state.holdings) if (h.owner) set.add(h.owner);
    for (const s of this.state.schedules) if (s.owner) set.add(s.owner);
    return Array.from(set);
  }

  setDisplayCurrency(currency) {
    this.state.displayCurrency = currency;
    this.notify();
  }

  setTimeframe(timeframe) {
    this.state.timeframe = timeframe;
    this.notify();
  }

  setActiveTab(tab) {
    this.state.activeTab = tab;
    this.notify();
  }

  /** Which account (Investments) or property (Properties) is open. */
  setSubView(key, id) {
    if (key === 'investments') this.state.investmentsView = id;
    if (key === 'properties') this.state.propertyView = id;
    if (key === 'rental') this.state.rentalView = id;
    if (key === 'rentalpage') {
      this.state.rentalPage = id;
      this.state.rentalCheckOpen = null;
    }
    if (key === 'rentaltax') this.state.rentalTaxYear = Number(id);
    if (key === 'rentalcheck') this.state.rentalCheckYear = Number(id);
    if (key === 'tax') this.state.taxYear = Number(id);
    if (key === 'ejendomsskat') this.state.propertyTaxYear = Number(id);
    if (key === 'spendperiod') this.state.spendingPeriod = id;
    if (key === 'spending') this.state.spendingView = id;
    if (key === 'loan') this.state.loanView = id;
    this.notify();
  }

  // ---- Investment plan ----

  getInvestPlan() {
    this.state.investPlan = normalizeInvestPlan(this.state.investPlan);
    return this.state.investPlan;
  }

  /** Change one person's plan settings (monthly amount, lump sum, tax inputs). */
  updatePlanPerson(owner, patch) {
    const plan = this.getInvestPlan();
    if (!plan.people[owner]) return;
    plan.people[owner] = { ...plan.people[owner], ...patch };
    this.state.investPlan = normalizeInvestPlan(plan);
    this.notify();
  }

  /** Change the fund at Christian's work in the plan (dollars, exchange rate, Demant sale, bonus). */
  updatePlanFund(patch) {
    const plan = this.getInvestPlan();
    this.state.investPlan = normalizeInvestPlan({ ...plan, fund: { ...plan.fund, ...patch } });
    this.notify();
  }

  /**
   * Replace one owner's holdings on a platform with imported ones and apply plan settings.
   * Used by the one-tap import link after the user has seen the list and tapped Save.
   */
  applyPlanImport({ platform, owner, holdings, people }) {
    this.ensureMemberAndPlatform(owner, platform);
    this.state.holdings = this.state.holdings.filter((h) => !(h.platform === platform && (h.owner || 'Joint') === owner));
    for (const h of [...holdings].reverse()) {
      this.state.holdings.unshift({
        id: generateId('hold'),
        ticker: '',
        notes: '',
        dailyChangePct: 0,
        ...h,
        ticker: (h.ticker || '').toUpperCase(),
        platform,
        owner,
      });
    }
    const plan = this.getInvestPlan();
    for (const [who, patch] of Object.entries(people || {})) {
      if (plan.people[who]) plan.people[who] = { ...plan.people[who], ...patch };
    }
    this.state.investPlan = normalizeInvestPlan(plan);
    this.notify();
  }

  /** Remove holdings by id (the example holdings, after the user taps Remove). */
  removeHoldings(ids) {
    const set = new Set(ids);
    this.state.holdings = this.state.holdings.filter((h) => !set.has(h.id));
    this.notify();
  }

  /** Keep a holding until it is in plus instead of switching it now (or undo that). */
  toggleWaitForProfit(id) {
    const plan = this.getInvestPlan();
    const list = new Set(plan.waitForProfit || []);
    if (list.has(id)) list.delete(id);
    else list.add(id);
    plan.waitForProfit = [...list];
    this.notify();
  }

  /** Keep a holding: no loss sale is suggested for it (tap again to allow it). */
  toggleKeep(id) {
    const plan = this.getInvestPlan();
    const list = new Set(plan.keep || []);
    if (list.has(id)) list.delete(id);
    else list.add(id);
    plan.keep = [...list];
    this.notify();
  }

  /** Tick or untick a step in the month's to-do list. */
  togglePlanStep(month, id) {
    const plan = this.getInvestPlan();
    const list = new Set(plan.done[month] || []);
    if (list.has(id)) list.delete(id);
    else list.add(id);
    plan.done = { ...plan.done, [month]: [...list] };
    this.notify();
  }

  /** Add or correct a month's ISM Manufacturing PMI. */
  addPmiReading(month, value) {
    const plan = this.getInvestPlan();
    plan.pmi = normalizePmi([...plan.pmi, { month, value: Number(value) }]);
    this.notify();
  }

  /** Today's value and cost for the return chart. Saved quietly (no re-render). */
  recordPlanSnapshot(snapshot) {
    const plan = this.getInvestPlan();
    const last = plan.snapshots[plan.snapshots.length - 1];
    if (last && last.date === snapshot.date && last.value === Math.round(snapshot.value) && last.cost === Math.round(snapshot.cost)) return false;
    plan.snapshots = addSnapshot(plan.snapshots, snapshot);
    this.save();
    return true;
  }

  // ---- Household: spending, properties, pension, Airbnb ----

  getHousehold() {
    this.state.household = normalizeHousehold(this.state.household);
    return this.state.household;
  }

  /** Add or update an item in 'spending', 'pensions' or 'airbnb'. */
  upsertHouseholdItem(list, item) {
    const h = this.getHousehold();
    if (!Array.isArray(h[list])) return null;
    const entry = { ...item, id: item.id || generateId(list.slice(0, 3)) };
    const idx = h[list].findIndex((x) => x.id === entry.id);
    if (idx >= 0) h[list][idx] = { ...h[list][idx], ...entry };
    else h[list].push(entry);
    this.notify();
    return entry;
  }

  /**
   * Airbnb import: bookings replace earlier ones with the same id (confirmation code), months
   * replace the same month and listing. Typed-in bookings are kept.
   */
  importAirbnb({ bookings = [], months = [] } = {}) {
    const h = this.getHousehold();
    const ids = new Set(bookings.map((b) => b.id));
    h.airbnb = [...h.airbnb.filter((b) => !ids.has(b.id)), ...bookings];
    const keys = new Set(months.map((m) => `${m.month}|${m.propertyId}`));
    h.airbnbMonths = [...h.airbnbMonths.filter((m) => !keys.has(`${m.month}|${m.propertyId}`)), ...months];
    this.notify();
  }

  /** After the Airbnb data has been moved to the database tables. */
  clearAirbnbLocal() {
    const h = this.getHousehold();
    h.airbnb = [];
    h.airbnbMonths = [];
    h.airbnbReviews = [];
    this.notify();
  }

  /** Whose a bank account is and what it is for (Spending tab). */
  setBankAccount(nr, patch) {
    const h = this.getHousehold();
    h.bankAccounts = { ...h.bankAccounts, [nr]: { ...(h.bankAccounts[nr] || {}), ...patch } };
    this.notify();
  }

  /** Move one bank posting to another category; '' puts it back to the app's own guess. */
  setBankOverride(key, category) {
    const h = this.getHousehold();
    const next = { ...h.bankOverrides };
    if (category) next[key] = category;
    else delete next[key];
    h.bankOverrides = next;
    this.notify();
  }

  /** Privatudgifter: mark a salary-account posting as a one-off (left out of the monthly figures), or unmark it. */
  setPrivateOneOff(key, on) {
    const h = this.getHousehold();
    const next = { ...(h.privateOneOffs || {}) };
    if (on) next[key] = true;
    else delete next[key];
    h.privateOneOffs = next;
    this.notify();
  }

  /**
   * Save many picks at once (pendingMoves.js): `labels` = { key: category | 'oneoff' } from
   * Privatudgifter, `moves` = { key: 'post|line' | '' } from Boligudgifter. One notify, one sync.
   */
  applyPostingChoices({ labels = {}, moves = {} } = {}) {
    const h = this.getHousehold();
    const overrides = { ...h.bankOverrides };
    const oneOffs = { ...(h.privateOneOffs || {}) };
    // Privatudgifter values: 'oneoff'; '2a:post|line' = a budgeted (2A) line; '-:category' = a
    // category for a posting that was on a 2A line (it leaves 2A); 'category' = a category.
    const privateMoves = { ...(h.privateMoves || {}) };
    for (const [key, value] of Object.entries(labels)) {
      if (value === 'oneoff') {
        oneOffs[key] = true;
        continue;
      }
      delete oneOffs[key];
      if (value.startsWith('2a:')) {
        privateMoves[key] = value.slice(3);
        continue;
      }
      let category = value;
      if (value.startsWith('-:')) {
        privateMoves[key] = '-';
        category = value.slice(2);
      } else delete privateMoves[key];
      if (category) overrides[key] = category;
      else delete overrides[key];
    }
    h.privateMoves = privateMoves;
    const postMoves = { ...(h.postMoves || {}) };
    for (const [key, target] of Object.entries(moves)) {
      if (target) postMoves[key] = target;
      else delete postMoves[key];
    }
    h.bankOverrides = overrides;
    h.privateOneOffs = oneOffs;
    h.postMoves = postMoves;
    this.notify();
  }

  /** Add an own category for unbudgeted private spending; returns its id (the same name twice gives the same one). */
  addSpendCategory(label) {
    const h = this.getHousehold();
    const name = String(label || '').trim().slice(0, 40);
    if (!name) return null;
    const slug = name.toLowerCase().normalize('NFKD').replace(/[^a-z0-9æøå]+/g, '-').replace(/^-|-$/g, '') || 'kategori';
    const id = `x-${slug}`;
    if (!h.spendCategories.some((c) => c.id === id)) h.spendCategories = [...h.spendCategories, { id, label: name }];
    this.notify();
    return id;
  }

  /** Rename a category: an own one's label, or a built-in one's name (household.categoryNames; empty = its own name again). */
  renameSpendCategory(id, label) {
    const h = this.getHousehold();
    const name = String(label || '').trim().slice(0, 40);
    if (h.spendCategories.some((c) => c.id === id)) {
      if (name) h.spendCategories = h.spendCategories.map((c) => (c.id === id ? { ...c, label: name } : c));
    } else {
      const next = { ...h.categoryNames };
      if (name) next[id] = name;
      else delete next[id];
      h.categoryNames = next;
    }
    this.notify();
  }

  /**
   * Delete a category: an own one is removed, a built-in one hidden (household.hiddenCategories; its
   * postings then count as Fornøjelser og andet). Postings moved to it by hand go back to the app's guess.
   */
  removeSpendCategory(id) {
    const h = this.getHousehold();
    if (h.spendCategories.some((c) => c.id === id)) h.spendCategories = h.spendCategories.filter((c) => c.id !== id);
    else if (!h.hiddenCategories.includes(id)) h.hiddenCategories = [...h.hiddenCategories, id];
    h.bankOverrides = Object.fromEntries(Object.entries(h.bankOverrides || {}).filter(([, cat]) => cat !== id));
    this.notify();
  }

  /** Pick a category's icon (household.categoryIcons; empty = its default again). */
  setCategoryIcon(id, icon) {
    const h = this.getHousehold();
    const next = { ...(h.categoryIcons || {}) };
    if (icon) next[id] = icon;
    else delete next[id];
    h.categoryIcons = next;
    this.notify();
  }

  /** Bring a deleted built-in category back. */
  restoreSpendCategory(id) {
    const h = this.getHousehold();
    h.hiddenCategories = h.hiddenCategories.filter((x) => x !== id);
    this.notify();
  }

  /** Move a budget account posting to a post/line of Fælles udgifter ('post|line'); '' puts it back. */
  setPostMove(key, target) {
    const h = this.getHousehold();
    const next = { ...(h.postMoves || {}) };
    if (target) next[key] = target;
    else delete next[key];
    h.postMoves = next;
    this.notify();
  }

  /** "Del op": parts of one posting sent elsewhere ([{ to, kr }]); [] keeps it whole, null goes back to the app. */
  setPostCuts(key, cuts) {
    const h = this.getHousehold();
    const next = { ...(h.postCuts || {}) };
    // [] keeps the posting whole (also turns off the app's own suggestion); null forgets it.
    if (Array.isArray(cuts)) next[key] = cuts;
    else delete next[key];
    h.postCuts = next;
    this.notify();
  }

  /** Save the ejerforening payment's split from a month (replaces that month's), or remove it. */
  saveHousingSplit(split, { remove = false } = {}) {
    const h = this.getHousehold();
    const rest = (h.housingSplits || []).filter((s) => s.from !== split.from);
    h.housingSplits = remove ? rest : [...rest, split].sort((a, b) => a.from.localeCompare(b.from));
    this.notify();
  }

  /** Formue: the savings accounts' balances, kr by account id (household.savings); the day typed is kept. */
  saveSavingsBalances(balances, today = new Date().toISOString().slice(0, 10)) {
    const h = this.getHousehold();
    h.savings = savingsAccounts(h).map((a) => {
      if (!(a.id in balances)) return a;
      const kr = Math.max(0, Math.round(Number(balances[a.id]) || 0));
      return kr === Math.round(Number(a.balance) || 0) ? a : { ...a, balance: kr, date: today };
    });
    this.notify();
  }

  /** Overblik: the løn efter skat and the monthly investments typed in, kr a month per person (0 = not typed). */
  saveOverviewInputs({ wage = {}, invest = null, loanRepay = null }) {
    const h = this.getHousehold();
    const clean = (o) => ({ Janne: Math.max(0, Number(o.Janne) || 0), Christian: Math.max(0, Number(o.Christian) || 0) });
    h.overviewWage = clean(wage);
    // Christian's monthly afdrag to Janne (kr); an empty field keeps the saved one, 0 stops it.
    if (loanRepay !== null && loanRepay !== '' && Number.isFinite(Number(loanRepay))) h.overviewLoan = Math.max(0, Math.round(Number(loanRepay)));
    if (invest) h.monthlyInvest = clean(invest);
    this.notify();
  }

  /**
   * Jannes lån til Christian: what was paid for a month, kr ('YYYY-MM'; null removes it, so the month
   * counts the monthly amount). The first save starts from the sheet's payments (familyLoanPayments).
   */
  saveFamilyLoanPayment(month, kr) {
    const h = this.getHousehold();
    if (!/^\d{4}-\d{2}$/.test(String(month))) return;
    const payments = familyLoanPayments(h);
    if (kr == null || kr === '' || !Number.isFinite(Number(kr))) delete payments[month];
    else payments[month] = Math.max(0, Math.round(Number(kr) * 100) / 100);
    h.familyLoan = { ...(h.familyLoan || {}), payments };
    this.notify();
  }

  /** Investments → Qube: add a purchase, a value of the holding or a repayment (household.qubeFund, qubeFund.js). */
  addQubeRow(kind, row) {
    if (!['purchases', 'values', 'repaid'].includes(kind)) return;
    const h = this.getHousehold();
    const fund = h.qubeFund || {};
    const id = `q-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    h.qubeFund = { ...fund, [kind]: [...(fund[kind] || []), { ...row, id }] };
    this.notify();
  }

  /** Investments → Qube: the purchases of a year are reported to Skat. */
  markQubeReported(year) {
    const h = this.getHousehold();
    const fund = h.qubeFund || {};
    h.qubeFund = { ...fund, reported: [...new Set([...(fund.reported || []), Number(year)])] };
    this.notify();
  }

  deleteQubeRow(kind, id) {
    const h = this.getHousehold();
    const fund = h.qubeFund || {};
    if (!Array.isArray(fund[kind])) return;
    h.qubeFund = { ...fund, [kind]: fund[kind].filter((r) => r.id !== id) };
    this.notify();
  }

  /** Forskudsopgørelse: what a TastSelv field says now for a person and year (household.forskud); null removes it. */
  saveForskud(year, person, felt, kr) {
    const h = this.getHousehold();
    const all = { ...(h.forskud || {}) };
    const y = { ...(all[year] || {}) };
    const mine = { ...(y[person] || {}) };
    if (kr == null || !Number.isFinite(Number(kr))) delete mine[felt];
    else mine[felt] = Math.round(Number(kr));
    y[person] = mine;
    all[year] = y;
    h.forskud = all;
    this.notify();
  }

  /** Forskudsopgørelse: add a TastSelv field to the card (household.forskudFields), or remove it with remove: true. */
  saveForskudField(felt, post, { remove = false } = {}) {
    const h = this.getHousehold();
    const rest = (h.forskudFields || []).filter((f) => String(f.felt) !== String(felt));
    h.forskudFields = remove ? rest : [...rest, { felt: String(felt), post: String(post || '').trim() || `Felt ${felt}` }].sort((a, b) => Number(a.felt) - Number(b.felt));
    this.notify();
  }

  /** Forskudsopgørelse: månedsløn and årlig bonus typed in for a person and year (household.forskudWage); both 0 removes it. */
  saveForskudWage(year, person, monthly, bonus, pensionPct = null) {
    const h = this.getHousehold();
    // The person's own pension % through work, kept for every year (household.pensionPct).
    if (pensionPct != null) {
      const pct = Math.max(0, Math.min(100, Number(pensionPct) || 0));
      const next = { ...(h.pensionPct || {}) };
      if (pct) next[person] = pct;
      else delete next[person];
      h.pensionPct = next;
    }
    const all = { ...(h.forskudWage || {}) };
    const y = { ...(all[year] || {}) };
    const m = Math.max(0, Math.round(Number(monthly) || 0));
    const b = Math.max(0, Math.round(Number(bonus) || 0));
    if (m || b) y[person] = { monthly: m, bonus: b };
    else delete y[person];
    all[year] = y;
    h.forskudWage = all;
    this.notify();
  }

  /** Add or replace a trip (same id), or remove it with remove: true. */
  saveTrip(trip, { remove = false } = {}) {
    const h = this.getHousehold();
    const rest = h.trips.filter((t) => t.id !== trip.id);
    h.trips = remove ? rest : [...rest, trip].sort((a, b) => String(a.from).localeCompare(String(b.from)));
    this.notify();
  }

  addAirbnbReview(review) {
    const h = this.getHousehold();
    const same = (r) => r.date === review.date && (r.propertyId || 'home') === (review.propertyId || 'home');
    h.airbnbReviews = [...h.airbnbReviews.filter((r) => !same(r)), review].sort((a, b) => a.date.localeCompare(b.date));
    this.notify();
  }

  deleteHouseholdItem(list, id) {
    const h = this.getHousehold();
    if (!Array.isArray(h[list])) return;
    h[list] = h[list].filter((x) => x.id !== id);
    this.notify();
  }

  updateProperty(id, patch) {
    const h = this.getHousehold();
    const p = h.properties.find((x) => x.id === id);
    if (!p) return;
    Object.assign(p, patch);
    this.notify();
  }

  addPropertyLoan(propertyId, loan) {
    const h = this.getHousehold();
    const p = h.properties.find((x) => x.id === propertyId);
    if (!p) return;
    p.loans = [...(p.loans || []), { ...loan, id: generateId('loan') }];
    this.notify();
  }

  deletePropertyLoan(propertyId, loanId) {
    const h = this.getHousehold();
    const p = h.properties.find((x) => x.id === propertyId);
    if (!p) return;
    p.loans = (p.loans || []).filter((l) => l.id !== loanId);
    this.notify();
  }

  setFilters(partialFilters) {
    this.state.filters = {
      ...this.state.filters,
      ...partialFilters,
    };
    this.notify();
  }

  setProjectionSettings(partialProjection) {
    this.state.projection = {
      ...this.state.projection,
      ...partialProjection,
    };
    this.notify();
  }

  getWatchlist() {
    return Array.isArray(this.state.watchlist) ? this.state.watchlist : [];
  }

  isWatchlisted(symbol) {
    const target = String(symbol || '').trim().toUpperCase();
    return this.getWatchlist().some((s) => s.toUpperCase() === target);
  }

  toggleWatchlist(symbol) {
    const clean = String(symbol || '').trim().toUpperCase();
    if (!clean) return false;
    if (!Array.isArray(this.state.watchlist)) this.state.watchlist = [];
    const exists = this.state.watchlist.some((s) => s.toUpperCase() === clean);
    if (exists) {
      this.state.watchlist = this.state.watchlist.filter((s) => s.toUpperCase() !== clean);
    } else {
      this.state.watchlist.unshift(clean);
    }
    this.notify();
    return !exists;
  }

  addHouseholdMember(name) {
    const trimmed = (name || '').trim();
    if (!trimmed) return;
    if (!this.state.householdMembers.includes(trimmed)) {
      this.state.householdMembers.push(trimmed);
      this.notify();
    }
  }

  addCustomPlatform(platform) {
    const trimmed = (platform || '').trim();
    if (!trimmed) return;
    if (!this.state.customPlatforms) this.state.customPlatforms = [];
    if (!this.state.customPlatforms.includes(trimmed)) {
      this.state.customPlatforms.push(trimmed);
      this.notify();
    }
  }

  upsertHolding(holdingData) {
    const platform = (holdingData.platform || '').trim() || 'Other';
    const owner = (holdingData.owner || '').trim() || 'Joint';
    this.ensureMemberAndPlatform(owner, platform);

    const normalized = {
      id: holdingData.id || generateId('hold'),
      name: (holdingData.name || '').trim(),
      ticker: (holdingData.ticker || '').trim().toUpperCase(),
      platform,
      accountType: (holdingData.accountType || '').trim() || 'Standard Account',
      assetType: holdingData.assetType || 'Stocks',
      owner,
      quantity: Math.max(0, Number(holdingData.quantity) || 0),
      avgCost: Math.max(0, Number(holdingData.avgCost) || 0),
      currentPrice: Math.max(0, Number(holdingData.currentPrice) || 0),
      currency: holdingData.currency || this.state.displayCurrency,
      dailyChangePct: Number(holdingData.dailyChangePct) || 0,
      notes: (holdingData.notes || '').trim(),
    };

    const idx = this.state.holdings.findIndex((h) => h.id === normalized.id);
    if (idx >= 0) {
      this.state.holdings[idx] = normalized;
    } else {
      this.state.holdings.unshift(normalized);
    }
    this.notify();
    return normalized;
  }

  deleteHolding(holdingId) {
    this.state.holdings = this.state.holdings.filter((h) => h.id !== holdingId);
    // Unlink any schedules pointing to the deleted holding
    this.state.schedules = this.state.schedules.map((s) =>
      s.holdingId === holdingId ? { ...s, holdingId: '' } : s
    );
    this.notify();
  }

  updateHoldingPrice(holdingId, newPrice, dailyChangePct = null) {
    const holding = this.state.holdings.find((h) => h.id === holdingId);
    if (!holding) return null;
    const price = Math.max(0, Number(newPrice) || 0);
    if (dailyChangePct !== null && Number.isFinite(Number(dailyChangePct))) {
      holding.dailyChangePct = Number(dailyChangePct);
    } else if (holding.currentPrice > 0) {
      holding.dailyChangePct = Number(
        (((price - holding.currentPrice) / holding.currentPrice) * 100).toFixed(2)
      );
    }
    holding.currentPrice = price;
    this.notify();
    return holding;
  }

  upsertSchedule(scheduleData) {
    const platform = (scheduleData.platform || '').trim() || 'Other';
    const owner = (scheduleData.owner || '').trim() || 'Joint';
    this.ensureMemberAndPlatform(owner, platform);

    const normalized = {
      id: scheduleData.id || generateId('sched'),
      title: (scheduleData.title || '').trim(),
      ticker: (scheduleData.ticker || '').trim().toUpperCase(),
      holdingId: scheduleData.holdingId || '',
      platform,
      accountType: (scheduleData.accountType || '').trim() || 'Standard Account',
      owner,
      amount: Math.max(0, Number(scheduleData.amount) || 0),
      currency: scheduleData.currency || this.state.displayCurrency,
      frequency: scheduleData.frequency || 'monthly',
      dayOfMonth: Math.max(1, Math.min(28, Number(scheduleData.dayOfMonth) || 15)),
      specificDate: scheduleData.specificDate || '',
      autoExecute: Boolean(scheduleData.autoExecute),
      active: scheduleData.active !== undefined ? Boolean(scheduleData.active) : true,
      notes: (scheduleData.notes || '').trim(),
    };

    const idx = this.state.schedules.findIndex((s) => s.id === normalized.id);
    if (idx >= 0) {
      this.state.schedules[idx] = normalized;
    } else {
      this.state.schedules.push(normalized);
    }
    this.notify();
    return normalized;
  }

  toggleScheduleActive(scheduleId) {
    const item = this.state.schedules.find((s) => s.id === scheduleId);
    if (!item) return;
    item.active = !item.active;
    this.notify();
  }

  deleteSchedule(scheduleId) {
    this.state.schedules = this.state.schedules.filter((s) => s.id !== scheduleId);
    this.notify();
  }

  /**
   * Mark a scheduled investment as executed for the current month and optionally
   * apply the purchase to its linked holding (updating quantity and average cost).
   */
  executeSchedule(scheduleId, { updateHolding = true, now = new Date() } = {}) {
    const item = this.state.schedules.find((s) => s.id === scheduleId);
    if (!item) return null;

    const monthKey = getMonthKey(now);
    const alreadyLogged = this.state.executionLog.some(
      (log) => log.scheduleId === scheduleId && log.monthKey === monthKey
    );

    const logEntry = {
      id: generateId('exec'),
      scheduleId: item.id,
      monthKey,
      executedAt: toISODate(now),
      amount: item.amount,
      currency: item.currency,
      title: item.title,
      platform: item.platform,
    };

    if (!alreadyLogged) {
      this.state.executionLog.unshift(logEntry);
    }

    if (updateHolding && item.holdingId) {
      const holding = this.state.holdings.find((h) => h.id === item.holdingId);
      if (holding && holding.currentPrice > 0) {
        const contributionInHoldingCcy = convertCurrency(
          item.amount,
          item.currency,
          holding.currency
        );
        const addedUnits = contributionInHoldingCcy / holding.currentPrice;
        const oldCostTotal = holding.quantity * holding.avgCost;
        const newQty = holding.quantity + addedUnits;
        if (newQty > 0) {
          holding.avgCost = Number(((oldCostTotal + contributionInHoldingCcy) / newQty).toFixed(4));
          holding.quantity = Number(newQty.toFixed(6));
        }
      }
    }

    if (item.frequency === 'once') {
      item.active = false;
    }

    this.notify();
    return logEntry;
  }

  undoMonthExecution(scheduleId, now = new Date()) {
    const monthKey = getMonthKey(now);
    this.state.executionLog = this.state.executionLog.filter(
      (log) => !(log.scheduleId === scheduleId && log.monthKey === monthKey)
    );
    this.notify();
  }

  ensureMemberAndPlatform(owner, platform) {
    if (owner && !this.state.householdMembers.includes(owner)) {
      this.state.householdMembers.push(owner);
    }
    if (platform && !DEFAULT_PLATFORMS.includes(platform)) {
      if (!this.state.customPlatforms) this.state.customPlatforms = [];
      if (!this.state.customPlatforms.includes(platform)) {
        this.state.customPlatforms.push(platform);
      }
    }
  }

  // ---- Employee share plan (EquatePlus) ----

  getEmployeePlan() {
    this.state.employeePlan = normalizeEmployeePlan(this.state.employeePlan);
    return this.state.employeePlan;
  }

  updateEmployeePlanSettings(partialSettings) {
    const plan = this.getEmployeePlan();
    plan.settings = { ...plan.settings, ...partialSettings };
    if (plan.settings.owner) this.ensureMemberAndPlatform(plan.settings.owner, EMPLOYEE_PLAN_PLATFORM);
    this.syncEmployeePlanHolding();
    this.notify();
  }

  setEmployeeSharePrice(price, atIso = new Date().toISOString()) {
    const value = Number(price);
    if (!(value > 0)) return;
    const plan = this.getEmployeePlan();
    plan.settings.currentPrice = value;
    plan.settings.currentPriceAt = atIso;
    this.syncEmployeePlanHolding();
    this.notify();
  }

  normalizeEmployeePurchase({ date, amount, price, shares, grossSalary, source }) {
    const entry = {
      id: generateId('esp'),
      date: date || toISODate(new Date()),
      amount: Math.max(0, Number(amount) || 0),
      price: Math.max(0, Number(price) || 0),
      source: source || 'manual',
    };
    const explicitShares = Number(shares);
    if (Number.isFinite(explicitShares) && explicitShares > 0) entry.shares = explicitShares;
    const salary = Number(grossSalary);
    if (Number.isFinite(salary) && salary > 0) entry.grossSalary = salary;
    return entry;
  }

  addEmployeePurchase(data) {
    const plan = this.getEmployeePlan();
    const entry = this.normalizeEmployeePurchase(data);
    plan.purchases.push(entry);
    this.syncEmployeePlanHolding();
    this.notify();
    return entry;
  }

  addEmployeePurchases(list) {
    if (!list.length) return [];
    const plan = this.getEmployeePlan();
    const entries = list.map((d) => this.normalizeEmployeePurchase(d));
    plan.purchases.push(...entries);
    this.syncEmployeePlanHolding();
    this.notify();
    return entries;
  }

  /**
   * Database mode: purchases and sales come from the demant_transactions table.
   * Automatic estimates newer than the last stored purchase are kept until the
   * real trade is stored.
   */
  setEmployeeTransactions({ purchases = [], sales = [], pending = [] }) {
    const plan = this.getEmployeePlan();
    const lastStored = purchases.reduce((max, p) => (String(p.date) > max ? String(p.date) : max), '');
    const estimates = plan.isDemo
      ? []
      : plan.purchases.filter((p) => p.source === 'auto' && String(p.date) > lastStored);
    if (purchases.length || sales.length) {
      // Real trades from the database replace the example figures, salary included:
      // the real salary and contribution % are set in Plan Settings.
      if (plan.isDemo) {
        const example =
          Number(plan.settings.grossMonthlySalary) === DEMO_SALARY_SETTINGS.grossMonthlySalary &&
          Number(plan.settings.contributionPct) === DEMO_SALARY_SETTINGS.contributionPct;
        if (example) plan.settings = { ...plan.settings, grossMonthlySalary: 0, contributionPct: 0 };
      }
      plan.isDemo = false;
      plan.demoCleared = true;
    } else if (plan.isDemo) {
      return;
    }
    plan.purchases = [...purchases, ...estimates];
    plan.sales = sales;
    plan.pending = pending;
    this.syncEmployeePlanHolding();
    this.notify();
  }

  /** Drop the example figures and start with an empty plan. */
  startEmptyEmployeePlan() {
    const plan = this.getEmployeePlan();
    this.state.employeePlan = {
      ...createDefaultEmployeePlan(),
      settings: { ...createDefaultEmployeePlan().settings, owner: plan.settings.owner },
      holdingId: plan.holdingId,
      demoCleared: true,
    };
    this.syncEmployeePlanHolding();
    this.notify();
  }

  deleteEmployeePurchase(purchaseId) {
    const plan = this.getEmployeePlan();
    plan.purchases = plan.purchases.filter((p) => p.id !== purchaseId);
    this.syncEmployeePlanHolding();
    this.notify();
  }

  addEmployeeSale({ date, shares, price }) {
    const plan = this.getEmployeePlan();
    const entry = {
      id: generateId('ess'),
      date: date || toISODate(new Date()),
      shares: Math.max(0, Number(shares) || 0),
      price: Math.max(0, Number(price) || 0),
    };
    plan.sales.push(entry);
    this.syncEmployeePlanHolding();
    this.notify();
    return entry;
  }

  deleteEmployeeSale(saleId) {
    const plan = this.getEmployeePlan();
    plan.sales = plan.sales.filter((s) => s.id !== saleId);
    this.syncEmployeePlanHolding();
    this.notify();
  }

  /**
   * Load history parsed from the spreadsheet. With replace, earlier purchases and
   * sales are dropped first. Salary and contribution % follow the latest row.
   */
  importEmployeeHistory({ purchases = [], sales = [] }, { replace = true } = {}) {
    const plan = this.getEmployeePlan();
    const newPurchases = purchases.map((p) => this.normalizeEmployeePurchase({ ...p, source: 'import' }));
    const newSales = sales.map((s) => ({
      id: generateId('ess'),
      date: s.date,
      shares: Math.max(0, Number(s.shares) || 0),
      price: Math.max(0, Number(s.price) || 0),
    }));
    // Example data is always replaced, never mixed with real history.
    if (plan.isDemo) replace = true;
    plan.isDemo = false;
    plan.purchases = replace ? newPurchases : [...plan.purchases, ...newPurchases];
    plan.sales = replace ? newSales : [...plan.sales, ...newSales];

    const latest = [...plan.purchases]
      .filter((p) => p.grossSalary > 0 && p.amount > 0)
      .sort((a, b) => String(a.date).localeCompare(String(b.date)))
      .pop();
    if (latest) {
      plan.settings.grossMonthlySalary = latest.grossSalary;
      plan.settings.contributionPct = Number(((latest.amount / latest.grossSalary) * 100).toFixed(3));
    }
    this.syncEmployeePlanHolding();
    this.notify();
    return { purchases: newPurchases.length, sales: newSales.length };
  }

  /**
   * Keep one holding on the EquatePlus platform in step with the plan,
   * so the shares count in the overview, allocation and projections.
   * Cost basis is the net cost (cash you gave up), averaged.
   */
  syncEmployeePlanHolding() {
    const plan = this.getEmployeePlan();
    const summary = computeEmployeePlanSummary(plan);
    const { settings } = plan;
    const existing = this.state.holdings.find((h) => h.id === plan.holdingId);

    if (summary.sharesHeld <= 0) {
      if (existing) {
        this.state.holdings = this.state.holdings.filter((h) => h.id !== existing.id);
      }
      plan.holdingId = '';
      return;
    }

    const owner = (settings.owner || '').trim() || 'Joint';
    this.ensureMemberAndPlatform(owner, EMPLOYEE_PLAN_PLATFORM);
    const holding = {
      id: existing ? existing.id : generateId('hold'),
      name: (settings.companyName || '').trim() || 'Company shares',
      ticker: (settings.ticker || '').trim().toUpperCase(),
      platform: EMPLOYEE_PLAN_PLATFORM,
      accountType: EMPLOYEE_PLAN_ACCOUNT_TYPE,
      assetType: 'Stocks',
      owner,
      quantity: summary.sharesHeld,
      avgCost: summary.avgNetCost,
      currentPrice: summary.currentPrice,
      currency: settings.currency || 'DKK',
      dailyChangePct: existing ? existing.dailyChangePct || 0 : 0,
      notes: 'Synced from the Employee Shares tab. Cost = net cost after salary tax saved.',
    };
    if (existing) {
      Object.assign(existing, holding);
    } else {
      this.state.holdings.unshift(holding);
      plan.holdingId = holding.id;
    }
  }

  resetToSampleData() {
    this.state = createSampleState();
    this.notify();
  }

  clearAllData() {
    this.state = {
      displayCurrency: this.state.displayCurrency || 'DKK',
      timeframe: '1Y',
      activeTab: this.state.activeTab || 'overview',
      filters: { platform: 'ALL', owner: 'ALL', search: '' },
      householdMembers: ['Joint'],
      customPlatforms: [],
      holdings: [],
      schedules: [],
      executionLog: [],
      projection: { years: 10, annualReturnPct: 7.5 },
      watchlist: [],
      employeePlan: { ...createDefaultEmployeePlan(), demoCleared: true },
      household: createDefaultHousehold(),
    };
    this.notify();
  }

  exportJSON() {
    return JSON.stringify(
      {
        exportedAt: new Date().toISOString(),
        app: 'MyMoney',
        version: 1,
        data: this.state,
      },
      null,
      2
    );
  }

  importJSON(jsonText) {
    const parsed = JSON.parse(jsonText);
    const payload = parsed && parsed.data ? parsed.data : parsed;
    if (!payload || !Array.isArray(payload.holdings) || !Array.isArray(payload.schedules)) {
      throw new Error('Invalid MyMoney backup file: missing holdings or schedules.');
    }
    this.state = {
      ...createSampleState(),
      ...payload,
      filters: { platform: 'ALL', owner: 'ALL', search: '' },
      employeePlan: normalizeEmployeePlan(payload.employeePlan),
      household: normalizeHousehold(payload.household),
    };
    this.notify();
  }

  exportHoldingsCSV() {
    const headers = [
      'Name',
      'Ticker',
      'Platform',
      'AccountType',
      'AssetType',
      'Owner',
      'Quantity',
      'AvgCost',
      'CurrentPrice',
      'Currency',
      'DailyChangePct',
      'Notes',
    ];
    const escapeCell = (val) => {
      const str = String(val ?? '');
      if (str.includes(',') || str.includes('"') || str.includes('\n')) {
        return `"${str.replace(/"/g, '""')}"`;
      }
      return str;
    };
    const rows = this.state.holdings.map((h) =>
      [
        h.name,
        h.ticker,
        h.platform,
        h.accountType,
        h.assetType,
        h.owner,
        h.quantity,
        h.avgCost,
        h.currentPrice,
        h.currency,
        h.dailyChangePct,
        h.notes,
      ]
        .map(escapeCell)
        .join(',')
    );
    return [headers.join(','), ...rows].join('\n');
  }
}
