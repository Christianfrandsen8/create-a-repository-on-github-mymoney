// Tax figures for the household, worked out once from the trades and the share income, and used
// by the Tax tab and the investment plan (marginal rate, tax buffer, sell ideas).

import { tradeBook } from './tradeBook.js';
import { askYearGain, depotShareIncome, shareIncomeTax, shareTaxSteps } from './positions.js';
import { ASK_TAX, SHARE_TAX_HIGH, SHARE_TAX_LOW, taxYear } from './investmentPlan.js';
import { INVESTMENT_ACCOUNTS, normalizeHousehold } from './household.js';
import { airbnbMonths, airbnbTaxYear } from './airbnb.js';

export const TAX_PEOPLE = ['Janne', 'Christian'];

const todayIso = () => new Date().toISOString().slice(0, 10);
const yearOf = (d) => Number(String(d || '').slice(0, 4)) || null;
const fmtDate = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';

/**
 * Share income realised outside the trade accounts, for the 27% limit: Demant sales (the
 * employee's, from the Employee Shares tab) and the rows of the share_income table.
 */
export function otherShareIncome(state) {
  const employee = INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus')?.owner || 'Janne';
  const plan = state.employeePlan;
  const demant = (plan && !plan.isDemo ? plan.sales || [] : []).map((x) => ({
    owner: employee,
    date: x.date,
    source: 'Demant sale',
    amount: Number(x.amount) || (Number(x.shares) || 0) * (Number(x.price) || 0),
    auto: true,
  }));
  return [...demant, ...tradeBook.shareIncome.map((r) => ({ ...r, auto: false }))].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );
}

/** Years with any taxed income, and the current year; newest first. */
export function taxYears(state, now = new Date()) {
  const years = new Set([now.getFullYear()]);
  for (const r of tradeBook.rows) if (['depot', 'ask'].includes(r.account_type) && yearOf(r.trade_date)) years.add(yearOf(r.trade_date));
  for (const e of otherShareIncome(state)) if (yearOf(e.date)) years.add(yearOf(e.date));
  const h = normalizeHousehold(state.household);
  for (const r of airbnbMonths(h.airbnb, h.airbnbMonths)) years.add(Number(r.month.slice(0, 4)));
  return [...years].sort((a, b) => b - a);
}

/**
 * Share income per person in a year, by source, each piece taxed on top of the ones before it
 * (so it gets the rate that is left: 27% while the limit lasts, then 42%).
 * Returns [{ owner, sources: [{ label, platform?, amount, tax, rows: [{ label, bar, sub, amount, tax, id?, auto }] }],
 *            total, threshold, low, high, tax, net }].
 */
export function shareTaxYear(state, year, { today = todayIso() } = {}) {
  const entries = otherShareIncome(state);
  const depots = depotShareIncome(tradeBook.rows, year, { history: tradeBook.history, today });
  const { threshold } = taxYear(year);
  const opts = { threshold, lowPct: SHARE_TAX_LOW, highPct: SHARE_TAX_HIGH };
  return TAX_PEOPLE.map((owner) => {
    const sources = [];
    const mine = entries.filter((e) => e.owner === owner && yearOf(e.date) === year);
    const sum = (list) => list.reduce((t, x) => t + x.amount, 0);
    const demant = mine.filter((e) => e.auto);
    const other = mine.filter((e) => !e.auto);
    if (demant.length) {
      sources.push({ label: 'Demant', note: '§7P: the full sale value', amount: sum(demant), rows: demant.map((e) => ({ label: 'Demant sale', bar: `Demant ${fmtDate(e.date)}`, sub: fmtDate(e.date), amount: e.amount, auto: true })) });
    }
    for (const a of depots.filter((d) => d.owner === owner)) {
      const rows = [
        { label: 'Shares sold', bar: 'Shares sold', sub: 'gain or loss on sale', amount: a.sold },
        { label: 'ETFs and funds', bar: 'ETFs', sub: 'change in value over the year', amount: a.etfs },
        { label: 'Dividends', bar: 'Dividends', sub: '', amount: a.dividends },
      ].filter((r) => Math.abs(r.amount) >= 0.5);
      if (rows.length) sources.push({ label: a.name, platform: a.platform, amount: a.total, rows });
    }
    if (other.length) {
      sources.push({
        label: 'Other',
        amount: sum(other),
        rows: other.map((e) => ({ id: e.id, label: e.source, bar: String(e.source).slice(0, 14), sub: [fmtDate(e.date), e.note].filter(Boolean).join(' · '), amount: e.amount })),
      });
    }
    let run = 0;
    for (const s of sources) {
      s.tax = 0;
      for (const r of s.rows) {
        r.tax = shareIncomeTax(run + r.amount, opts) - shareIncomeTax(run, opts);
        run += r.amount;
        s.tax += r.tax;
      }
    }
    const total = sum(sources);
    const interest = depots.filter((d) => d.owner === owner).reduce((t, d) => t + d.interest, 0);
    return { owner, sources, total, threshold, interest, ...shareTaxSteps(total, threshold, opts) };
  });
}

/**
 * Aktiesparekonto per person in a year: 17% of the year's gain (lager). A loss gives no tax;
 * it is carried forward to later years. Returns [{ owner, accounts: [{ name, platform, gain }], gain, tax }].
 */
export function askTaxYear(state, year, { today = todayIso() } = {}) {
  const accounts = askYearGain(tradeBook.rows, year, { history: tradeBook.history, today });
  return TAX_PEOPLE.map((owner) => {
    const mine = accounts.filter((a) => a.owner === owner);
    const gain = mine.reduce((t, a) => t + a.gain, 0);
    return { owner, accounts: mine, gain, tax: (Math.max(0, gain) * ASK_TAX) / 100 };
  });
}

/**
 * One line per person: share tax and ASK tax for the year, both paid once a year after it
 * (share tax with the tax return, ASK tax taken by the bank). Used by the Tax tab and the plan.
 */
export function taxSummary(state, year) {
  const ask = askTaxYear(state, year);
  return shareTaxYear(state, year).map((s) => {
    const a = ask.find((x) => x.owner === s.owner);
    const owed = Math.round(Math.max(0, s.tax));
    return {
      owner: s.owner,
      threshold: s.threshold,
      shareIncome: Math.round(s.total),
      shareTax: Math.round(s.tax),
      askGain: Math.round(a.gain),
      askTax: Math.round(a.tax),
      marginal: s.total > s.threshold ? SHARE_TAX_HIGH : SHARE_TAX_LOW,
      lowRoomLeft: Math.round(Math.max(0, s.threshold - s.total)),
      interest: Math.round(s.interest),
      personalOwed: owed,
      total: owed + Math.round(a.tax),
    };
  });
}

/**
 * Airbnb: tax on renting out the home you live in, per person for the year (see airbnb.js).
 * basis 'gross' = what guests paid, before Airbnb's fee.
 */
export function airbnbTax(state, year, { basis = 'gross' } = {}) {
  const h = normalizeHousehold(state.household);
  return airbnbTaxYear(h.airbnb, h.airbnbMonths, year, { basis });
}
