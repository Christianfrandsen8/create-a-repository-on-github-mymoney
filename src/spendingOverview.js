// Household spending from the bank: what the budget account paid per item, as an average per month
// over the last 12 whole months the exports cover. Shown at the top of Household spending (Both).

import { HOUSING_BUCKETS } from './mortgage.js';

/** Bank main categories that are not spending: money in, and savings moved out. */
const NOT_SPENDING = ['Indtægter', 'Opsparing og investering'];

/** Items by the posting's text, before the bank's category (e.g. Netflix sits under Anden udgift). */
const TEXT_ITEMS = [{ label: 'Streaming', match: /netflix|spotify|yousee|hbo|viaplay|disney|tv\s*2\s*play/i }];

/** Items by the bank's category (kategori), when the text says nothing. */
const CATEGORY_ITEMS = {
  Realkreditlån: 'Realkreditlån',
  'Telefon, internet, streaming og TV': 'Internet og telefon',
  'Film, musik, apps og software': 'Streaming',
};

/** Items by the bank's main category (hovedkategori), last. */
// Andet (Anden udgift) is one-offs, e.g. the lawyer's bill when buying the home; Netflix is matched by its text first.
const MAIN_ITEMS = { Forsikringer: 'Forsikringer', Transport: 'Bil og transport', Andet: 'Engangsudgifter' };

/** The spending item of a bank posting, or null when it is not spending. */
export function spendingItem(r) {
  const text = r.tekst || '';
  const housing = HOUSING_BUCKETS.find((b) => b.match(r));
  // Only the billet is paid from the account; grundskyld and ejendomsværdiskat are deducted from the wages.
  if (housing) return housing.label === 'Ejendomsskat' ? 'Ejendomsskat (billet)' : housing.label;
  if (NOT_SPENDING.includes(r.hovedkategori)) return null;
  const t = TEXT_ITEMS.find((x) => x.match.test(text));
  if (t) return t.label;
  if (CATEGORY_ITEMS[r.kategori]) return CATEGORY_ITEMS[r.kategori];
  if (MAIN_ITEMS[r.hovedkategori]) return MAIN_ITEMS[r.hovedkategori];
  return r.kategori || r.hovedkategori || 'Andet';
}

const cents = (v) => Math.round(Number(v) * 100);

/**
 * Drops money that went in and out again: a posting and one of the opposite amount on the same day
 * and account (e.g. 10,000 to the lønkonto and back, a refunded insurance).
 */
export function withoutRoundTrips(rows) {
  const open = new Map();
  const drop = new Set();
  rows.forEach((r, i) => {
    const v = cents(r.beloeb);
    if (!v) return;
    const back = `${r.konto_nummer}|${r.dato}|${-v}`;
    const list = open.get(back);
    if (list && list.length) {
      drop.add(list.shift());
      drop.add(i);
      return;
    }
    const key = `${r.konto_nummer}|${r.dato}|${v}`;
    open.set(key, [...(open.get(key) || []), i]);
  });
  return rows.filter((_, i) => !drop.has(i));
}

const monthEnd = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

/**
 * Average spending per month and item over the last `months` whole months up to coveredTo.
 * rows: [{ konto_nummer, dato, tekst, beloeb, hovedkategori, kategori }]
 * Returns null without postings in the period, else
 * { from, to, months, items: [{ label, perMonth, total, count, rows }] (largest first), total, paidIn }
 * with rows the item's bank postings.
 * with paidIn the money put in per month (Indtægter). Only what the accounts paid: grundskyld and
 * ejendomsværdiskat are deducted from the wages and are not in it (the billet is).
 */
export function spendingOverview(rows, coveredTo, { months = 12 } = {}) {
  if (!coveredTo || !rows || !rows.length) return null;
  const [cy, cm] = coveredTo.split('-').map(Number);
  // The last whole month covered.
  let [ty, tm] = coveredTo === monthEnd(cy, cm) ? [cy, cm] : cm === 1 ? [cy - 1, 12] : [cy, cm - 1];
  const to = monthEnd(ty, tm);
  let fy = ty;
  let fm = tm - months + 1;
  while (fm < 1) {
    fm += 12;
    fy -= 1;
  }
  const first = rows.map((r) => String(r.dato)).sort()[0];
  let from = `${fy}-${String(fm).padStart(2, '0')}-01`;
  if (first > from) from = `${first.slice(0, 7)}-01`;
  if (from > to) return null;
  const n = (ty - Number(from.slice(0, 4))) * 12 + (tm - Number(from.slice(5, 7))) + 1;
  const inPeriod = withoutRoundTrips(rows.filter((r) => r.dato >= from && r.dato <= to));
  const items = new Map();
  let paidIn = 0;
  for (const r of inPeriod) {
    const v = Number(r.beloeb) || 0;
    if (r.hovedkategori === 'Indtægter') {
      paidIn += v;
      continue;
    }
    const label = spendingItem(r);
    if (!label) continue;
    const it = items.get(label) || { label, total: 0, count: 0, rows: [] };
    it.total -= v;
    it.count += 1;
    it.rows.push(r);
    items.set(label, it);
  }
  const list = [...items.values()]
    .filter((it) => Math.abs(it.total) >= 0.5)
    .map((it) => ({ ...it, perMonth: it.total / n }))
    .sort((a, b) => b.perMonth - a.perMonth);
  if (!list.length) return null;
  return { from, to, months: n, items: list, total: list.reduce((t, it) => t + it.perMonth, 0), paidIn: paidIn / n };
}

/**
 * The budget for the budget account per item, kr a month, from the spreadsheet "Økonomi ved
 * lejlighedskøb" (sheets Budgetkonto, Boligudgifter, Andre faste udgifter). Used until a budget is
 * saved in the app (state.household.budget). Boligskat is left out: it is deducted from the wages.
 */
export const DEFAULT_BUDGET = {
  Realkreditlån: 36974.98, // ydelse før skat
  'Ejerforening og fællesudgifter': 6972.92, // ejerforeningsbidrag 3,689.17 + a/c varme 1,133.75 + adm.gebyr fælleslån 2,150
  El: 666.67,
  'Internet og telefon': 250,
  Forsikringer: 528.12, // rejse 308.87 + person 219.25
  Indboforsikring: 192.59,
  Streaming: 338, // YouSee og Netflix 189 + Spotify 149
};

/** Where each spreadsheet budget line comes from (sheet: line, kr a month). */
export const BUDGET_SOURCES = {
  Realkreditlån: ['Overblik: Ydelse før skat 36.974,98'],
  'Ejerforening og fællesudgifter': ['Boligudgifter: Ejerforeningsbidrag 3.689,17', 'Boligudgifter: A/C Varme 1.133,75', 'Boligudgifter: Administrationsgebyr fælleslån 2.150,00'],
  El: ['Boligudgifter: El 666,67'],
  'Internet og telefon': ['Boligudgifter: Internet 250,00'],
  Forsikringer: ['Andre faste udgifter: Rejseforsikring 308,87', 'Andre faste udgifter: Personforsikring 219,25'],
  Indboforsikring: ['Andre faste udgifter: Indboforsikring 192,59'],
  Streaming: ['Andre faste udgifter: Streaming (YouSee, Netflix) 189,00', 'Andre faste udgifter: Spotify 149,00'],
};

/** The budget in use: the saved one, else the spreadsheet's. */
export const budgetOf = (saved) => (saved && typeof saved === 'object' && Object.keys(saved).length ? saved : DEFAULT_BUDGET);

/**
 * Budget against actual per item, kr a month. overview: spendingOverview(...); budget: { item: kr a month }.
 * Returns { rows: [{ label, budget, actual, diff }] (largest actual first), budget, actual, diff }
 * with diff = budget − actual (positive: under budget).
 */
export function budgetVsActual(overview, budget) {
  const actual = new Map((overview ? overview.items : []).map((it) => [it.label, it.perMonth]));
  const labels = [...new Set([...Object.keys(budget || {}), ...actual.keys()])];
  const rows = labels
    .map((label) => {
      const b = Number((budget || {})[label]) || 0;
      const a = actual.get(label) || 0;
      return { label, budget: b, actual: a, diff: b - a };
    })
    .filter((r) => Math.abs(r.budget) >= 0.5 || Math.abs(r.actual) >= 0.5)
    .sort((x, y) => y.actual - x.actual || y.budget - x.budget);
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  return { rows, budget: sum('budget'), actual: sum('actual'), diff: sum('diff') };
}

/**
 * What each item cost per whole month, from the first month with postings to the last whole month
 * covered (at most the last `max` months).
 * Returns null without postings, else { months: ['YYYY-MM'], byItem: { label: [kr per month] } }.
 */
export function spendingByMonth(rows, coveredTo, max = 24) {
  if (!coveredTo || !rows || !rows.length) return null;
  const [cy, cm] = coveredTo.split('-').map(Number);
  const [ty, tm] = coveredTo === monthEnd(cy, cm) ? [cy, cm] : cm === 1 ? [cy - 1, 12] : [cy, cm - 1];
  const last = `${ty}-${String(tm).padStart(2, '0')}`;
  const first = rows.map((r) => String(r.dato).slice(0, 7)).sort()[0];
  if (first > last) return null;
  const months = [];
  for (let [y, m] = first.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}` <= last; m === 12 ? ((m = 1), (y += 1)) : (m += 1)) {
    months.push(`${y}-${String(m).padStart(2, '0')}`);
  }
  const shown = months.slice(-max);
  const index = new Map(shown.map((m, i) => [m, i]));
  const byItem = {};
  for (const r of withoutRoundTrips(rows.filter((x) => index.has(String(x.dato).slice(0, 7))))) {
    if (r.hovedkategori === 'Indtægter') continue;
    const label = spendingItem(r);
    if (!label) continue;
    (byItem[label] ||= shown.map(() => 0))[index.get(String(r.dato).slice(0, 7))] -= Number(r.beloeb) || 0;
  }
  return { months: shown, byItem };
}

/**
 * One item's bars: per month (budget a month) or per year (the months shown in that year, budget ×
 * those months). Returns [{ key, label, actual, budget, months }].
 */
export function itemBars(series, label, monthlyBudget, period = 'month') {
  const values = (series && series.byItem[label]) || (series ? series.months.map(() => 0) : []);
  if (!series) return [];
  const budgetAt = (i) => (Array.isArray(monthlyBudget) ? Number(monthlyBudget[i]) || 0 : Number(monthlyBudget) || 0);
  if (period !== 'year') return series.months.map((m, i) => ({ key: m, label: m, actual: values[i], budget: budgetAt(i), months: 1 }));
  const years = new Map();
  series.months.forEach((m, i) => {
    const y = m.slice(0, 4);
    const it = years.get(y) || { key: y, label: y, actual: 0, budget: 0, months: 0 };
    it.actual += values[i];
    it.budget += budgetAt(i);
    it.months += 1;
    years.set(y, it);
  });
  return [...years.values()];
}

/** The loans' item in the budget: its ydelse from the payment plan, not a fixed amount. */
export const LOAN_ITEM = 'Realkreditlån';

const ymAdd = (ym, k) => {
  const [y, m] = ym.split('-').map(Number);
  const t = y * 12 + (m - 1) + k;
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`;
};

/**
 * The loans' budget per month: each term's ydelse (rente, bidrag and afdrag, at the rate that
 * applies) spread over the months it covers (a quarter; the first term from the payout month).
 * loans: [{ schedule: mortgageSchedule(loan), payoutDate }]; months: ['YYYY-MM'].
 * Returns kr per month, aligned with months.
 */
export function loanBudgetByMonth(loans, months) {
  const out = months.map(() => 0);
  const index = new Map(months.map((m, i) => [m, i]));
  for (const { schedule, payoutDate } of loans || []) {
    let start = payoutDate ? String(payoutDate).slice(0, 7) : null;
    for (const r of schedule || []) {
      const end = String(r.date).slice(0, 7);
      const from = start && start <= end ? start : ymAdd(end, -2);
      const covered = [];
      for (let m = from; m <= end; m = ymAdd(m, 1)) covered.push(m);
      for (const m of covered) if (index.has(m)) out[index.get(m)] += r.total / covered.length;
      start = ymAdd(end, 1);
    }
  }
  return out;
}

/**
 * The terms behind the loans' budget in the given months: [{ date, total, covered, shown }] with
 * covered the months the term covers and shown how many of them are in `months`.
 */
export function loanBudgetTerms(loans, months) {
  const shownSet = new Set(months);
  const out = [];
  for (const { schedule, payoutDate } of loans || []) {
    let start = payoutDate ? String(payoutDate).slice(0, 7) : null;
    for (const r of schedule || []) {
      const end = String(r.date).slice(0, 7);
      const from = start && start <= end ? start : ymAdd(end, -2);
      let covered = 0;
      let shown = 0;
      for (let m = from; m <= end; m = ymAdd(m, 1)) {
        covered += 1;
        if (shownSet.has(m)) shown += 1;
      }
      if (shown) out.push({ date: r.date, total: r.total, covered, shown, paid: !!r.paid });
      start = ymAdd(end, 1);
    }
  }
  return out;
}

/** The 12 months after `ym` ('YYYY-MM'). */
export const nextMonths = (ym, n = 12) => Array.from({ length: n }, (_, i) => ymAdd(ym, i + 1));

/**
 * What the budget account needs over the given months: the loans' ydelse from the payment plan
 * (loanPerMonth, aligned with the months) plus every other budget item a month × the months.
 * Returns { year, perMonth, items: [{ label, total }] }.
 */
export function budgetNeed(budget, loanPerMonth, months) {
  const n = months.length || 1;
  const items = Object.entries(budget || {})
    .filter(([label]) => !(loanPerMonth && label === LOAN_ITEM))
    .map(([label, v]) => ({ label, total: (Number(v) || 0) * n }));
  if (loanPerMonth) items.unshift({ label: LOAN_ITEM, total: loanPerMonth.reduce((t, v) => t + v, 0) });
  const year = items.reduce((t, it) => t + it.total, 0);
  return { year, perMonth: year / n, items };
}

/** Money paid into the accounts (Indtægter) in one month ('YYYY-MM'), money out and back dropped. */
export function paidInMonth(rows, ym) {
  return withoutRoundTrips((rows || []).filter((r) => String(r.dato).slice(0, 7) === ym))
    .filter((r) => r.hovedkategori === 'Indtægter')
    .reduce((t, r) => t + (Number(r.beloeb) || 0), 0);
}
