// Tax figures for the household, worked out once from the trades and the share income, and used
// by the Tax tab and the investment plan (marginal rate, tax buffer, sell ideas).

import { tradeBook, valuedAccounts } from './tradeBook.js';
import { askYearGain, depotShareIncome, isLagerTaxed, shareIncomeTax, shareTaxSteps } from './positions.js';
import { computeHoldingMetrics } from './calculations.js';
import { ASK_TAX, SHARE_TAX_HIGH, SHARE_TAX_LOW, taxYear } from './investmentPlan.js';
import { INVESTMENT_ACCOUNTS } from './household.js';
import { airbnbMonths, airbnbTaxYear } from './airbnb.js';
import { airbnbSource } from './airbnbDb.js';
import { DEFAULT_DEDUCTION, mortgageSchedule, scheduleByYear, taxRatesFor } from './mortgage.js';
import { loanBook } from './loanBook.js';
import { ejendomsskatForOwner } from './ejendomsskat.js';
import { rentalBook } from './rentalBook.js';
import { vsoYear } from './rentalTax.js';
import { fundTax, normalizeFund } from './employeeFund.js';
import { qubeBook, qubeYearGain } from './qubeFund.js';
import { benefitParts, forskudFields, forskudRows, wageBreakdown, withLastYear } from './forskud.js';
import { salaryContribution, salaryFor } from './demantTransactions.js';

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
  // From November the next year's forskudsopgørelse is open.
  if (now.getMonth() >= 10) years.add(now.getFullYear() + 1);
  for (const r of tradeBook.rows) if (['depot', 'ask'].includes(r.account_type) && yearOf(r.trade_date)) years.add(yearOf(r.trade_date));
  for (const e of otherShareIncome(state)) if (yearOf(e.date)) years.add(yearOf(e.date));
  const ab = airbnbSource(state);
  for (const r of airbnbMonths(ab.bookings, ab.months)) years.add(Number(r.month.slice(0, 4)));
  for (const loan of loanBook.loans) for (const y of scheduleByYear(mortgageSchedule(loan))) if (y.year <= now.getFullYear()) years.add(y.year);
  // Years a rental was under virksomhedsskatteordningen and owned (rentalTax.js).
  if (rentalBook.ready) {
    for (const s of rentalBook.taxScheme || []) {
      if (s.ordning !== 'VSO') continue;
      for (let y = yearOf(s.gaelder_fra); y && y <= now.getFullYear(); y += 1) years.add(y);
    }
  }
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
 * The tax still owed on the investments if everything were sold today, kr by owner
 * (Janne, Christian, Joint), for Formue's Investeringer after tax. Per person:
 *   - share income: this year's so far (shareTaxYear: Demant sales, normal accounts with their
 *     ETFs on lager, dividends, share_income), plus the gain not yet taxed on the shares in the
 *     normal accounts (bought price → today; ETFs are already in this year's figure), plus the
 *     Demant shares at their full value for the employee (§7P: the sale value is share income),
 *     taxed 27 % up to the limit, then 42 %;
 *   - the aktiesparekonto: this year's 17 % (lager; earlier years are paid).
 *   - the Qube fund: this year's gain as Christian's kapitalindkomst (lager, employeeFund.js), Joint, as they pay half each.
 * This year's tax is paid after the year ends, so it is still owed and counts here too.
 * The Demant part (with and without the shares) is Joint, like the shares in Formue.
 * A net loss gives no tax back here (it only carries forward), so each figure is at least 0.
 */
export function liquidationTaxCore({ income = {}, unrealised = {}, ask = {}, demantValue = 0, employee = 'Janne', threshold = 0 }) {
  const opts = { threshold, lowPct: SHARE_TAX_LOW, highPct: SHARE_TAX_HIGH };
  const out = { Janne: 0, Christian: 0, Joint: 0 };
  for (const p of TAX_PEOPLE) {
    const base = (Number(income[p]) || 0) + (Number(unrealised[p]) || 0);
    const own = Math.max(0, shareIncomeTax(base, opts));
    out[p] = own + Math.max(0, Number(ask[p]) || 0);
    if (p === employee && demantValue > 0) out.Joint = Math.max(0, shareIncomeTax(base + demantValue, opts)) - own;
  }
  return out;
}

export function liquidationTax(state, { today = todayIso() } = {}) {
  const year = Number(today.slice(0, 4));
  const income = {};
  for (const s of shareTaxYear(state, year, { today })) income[s.owner] = s.total;
  const ask = {};
  for (const a of askTaxYear(state, year, { today })) ask[a.owner] = a.tax;
  const unrealised = {};
  const add = (o, v) => {
    if (TAX_PEOPLE.includes(o)) unrealised[o] = (unrealised[o] || 0) + v;
  };
  // Shares in the normal accounts with trades: gain from the bought price to today.
  for (const acc of valuedAccounts()) {
    if (acc.type !== 'depot') continue;
    for (const pos of acc.positions) if (!isLagerTaxed(pos)) add(acc.owner, Number(pos.gain) || 0);
  }
  // Holdings typed in by hand (no trades) are taxed as shares in a normal account.
  let demantValue = 0;
  for (const h of state.holdings || []) {
    const m = computeHoldingMetrics(h, 'DKK');
    if (h.platform === 'EquatePlus') demantValue += m.marketValue;
    else if (!h.fromTrades) add(h.owner, m.unrealizedGain);
  }
  const employee = INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus')?.owner || 'Janne';
  const out = liquidationTaxCore({ income, unrealised, ask, demantValue, employee, threshold: taxYear(year).threshold });
  out.Joint += Math.max(0, qubeTax(state, today).now);
  return out;
}

/**
 * Christian's tax on the Qube fund, kr: at his rate: `now` on this year's gain so far, `years` = [{ year, kr }] for
 * those that are over (from the first purchase). A loss gives a negative tax: what it is worth as a deduction.
 */
export function qubeTax(state, today = todayIso()) {
  const book = qubeBook(state.household);
  const year = Number(today.slice(0, 4));
  const of = (y, day) => {
    const his = mortgageDeductionYear(y)?.people.find((p) => p.owner === 'Christian');
    return fundTax(qubeYearGain(book, day), { interest: his ? his.cost : 0, pct: his ? his.pct : DEFAULT_DEDUCTION.basePct });
  };
  const years = [];
  for (let y = book.purchases.length ? yearOf(book.purchases[0].date) : year; y < year; y += 1) years.push({ year: y, kr: of(y, `${y}-12-31`) });
  return { years, now: of(year, today) };
}

/**
 * The fund in one tax year, kr: { gain, tax, pct, planned }, kapitalindkomst on lager at Christian's rate. `planned`:
 * the plan's January 2027 purchase at +20 %, until the real one is typed in. null = nothing in the fund that year.
 */
export function qubeTaxYear(state, year, today = todayIso()) {
  const book = qubeBook(state.household);
  const planned = !book.purchases.length;
  const plan = normalizeFund(state.investPlan && state.investPlan.fund);
  const end = `${year}-12-31`;
  if (planned ? year !== 2027 || !(plan.usd > 0) || !state.investPlan : yearOf(book.purchases[0].date) > year) return null;
  const gain = planned ? (((plan.usd * plan.rate * 11) / 12) * 20) / 100 : qubeYearGain(book, today < end ? today : end);
  const tax = fundTax(gain, qubeRates(year));
  return { gain, tax, pct: gain ? (tax / gain) * 100 : 0, planned };
}

/** What fundTax needs of Christian's in `year` (2027 at the earliest): his half of the home loans' interest and his rates. */
export function qubeRates(year) {
  const { basePct, extraPct, extraLimit } = DEFAULT_DEDUCTION;
  const his = mortgageDeductionYear(Math.max(year, 2027))?.people.find((p) => p.owner === 'Christian');
  return { interest: his ? his.cost : 0, pct: his ? his.pct : basePct, extraPct, extraLimit };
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
  const ab = airbnbSource(state);
  return airbnbTaxYear(ab.bookings, ab.months, year, { basis });
}

/**
 * Rentefradrag on the household's loans in a year, per person. A joint loan (Fælles) is paid half
 * each; a loan in one name is that person's. Each person deducts their interest and contribution
 * at their own kommuneskat + kirkeskat (tax_rates), plus 8% on the first 50,000 kr of negative
 * kapitalindkomst (the loans are assumed to be all of it). Paid terms use the bank's figures.
 * Returns null for a year without terms, else
 * { year, cost, terms, limit, loans: [name], people: [{ owner, cost, pct, rateYear, fallback, base, extraBase, extraPct, extra, total }], total }.
 */
export function mortgageDeductionYear(year, taxRateRows = tradeBook.taxRates, loans = loanBook.loans) {
  const d = DEFAULT_DEDUCTION;
  const costs = Object.fromEntries(TAX_PEOPLE.map((o) => [o, 0]));
  let terms = 0;
  const names = [];
  for (const loan of loans || []) {
    const y = scheduleByYear(mortgageSchedule(loan)).find((x) => x.year === year);
    if (!y) continue;
    names.push(loan.name);
    terms = Math.max(terms, y.terms);
    const people = loan.people || TAX_PEOPLE;
    for (const o of people) costs[o] += y.interestAndContribution / people.length;
  }
  if (!names.length) return null;
  const rates = taxRateRows ? taxRatesFor(taxRateRows, TAX_PEOPLE, d.basePct) : null;
  const used = rates ? rates.used(year) : TAX_PEOPLE.map((owner) => ({ owner, pct: d.basePct, year: null, fallback: true }));
  const rows = used.map((u) => {
    const cost = costs[u.owner];
    const base = (cost * u.pct) / 100;
    const extraBase = Math.min(cost, d.extraLimit);
    const extra = (extraBase * d.extraPct) / 100;
    return { owner: u.owner, cost, pct: u.pct, rateYear: u.year, fallback: u.fallback, base, extraBase, extraPct: d.extraPct, extra, total: base + extra };
  });
  return {
    year,
    cost: rows.reduce((t, r) => t + r.cost, 0),
    terms,
    limit: d.extraLimit,
    loans: names,
    people: rows,
    total: rows.reduce((t, r) => t + r.total, 0),
  };
}

/**
 * The rentals under virksomhedsskatteordningen for a year, per owner (rentalTax.js vsoYear):
 * rubrik 111 overskud før renter, 117 renteudgifter, 149 the result, and the årsopgørelse's figures.
 * Loans: loanBook.rentalLoans by their ejendom; grundskyld: loanBook.rentalPropertyTax[ejendom];
 * postings: the rental account's postings with their category (rentalPostings: rows, categoryOf, and
 * partsOf for a posting split over categories, e.g. postingParts), when there are any.
 */
export const rentalPostings = { rows: [], categoryOf: () => null, partsOf: null };

export function rentalVso(year, { book = rentalBook, loans = loanBook.rentalLoans || [], propertyTax = loanBook.rentalPropertyTax || {}, skat = tradeBook.skat, postings = rentalPostings, today = new Date() } = {}) {
  if (!book || !book.ready) return [];
  const accountsOf = (property) => new Set((book.accounts || []).filter((a) => a.ejendom === property.ejendom).map((a) => a.konto));
  return vsoYear(year, {
    book,
    postingsFor: (property) => {
      const own = accountsOf(property);
      return (postings.rows || []).filter((r) => own.has(r.konto_nummer));
    },
    categoryOf: postings.categoryOf,
    partsOf: postings.partsOf || null,
    loansFor: (property) => (loans || []).filter((l) => l.ejendom === property.ejendom),
    propertyTaxFor: (property) => propertyTax[property.ejendom] || null,
    skat: skat || [],
    today,
  });
}

/**
 * The forskudsopgørelse for a year, per person: what to type in each field (see forskud.js).
 * salaries: the demant_salaries rows (employeeUi.salaries), or null to use the plan's settings.
 * A year that has not started takes the shares and Airbnb figures of the year before.
 */
export function forskudsopgoerelse(state, year, opts = {}) {
  const rows = forskudYear(state, year, opts);
  const last = forskudYear(state, year - 1, { ...opts, kilde: 'årsopgørelse', typed: false });
  const older = forskudYear(state, year - 2, { ...opts, kilde: 'årsopgørelse', typed: false, appFigures: false });
  return withLastYear(rows, last, year - 1, older, year - 2);
}

/** One year's rows (forskud.js forskudRows) from the app's data. */
function forskudYear(state, year, { people = TAX_PEOPLE, salaries = null, propertyTax = loanBook.propertyTax, skat = tradeBook.skat, now = new Date(), kilde = 'forskudsopgørelse', typed = true, appFigures = true } = {}) {
  const current = now.getFullYear();
  const basis = year > current ? current : year;
  const employee = INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus')?.owner || 'Janne';
  const wages = {};
  const plan = state.employeePlan;
  // The person's own pension through work (household.pensionPct = { person: % }): paid before tax and
  // AM-bidrag, so it comes off the løn in felt 201.
  const pensionPct = (p) => Number((((state.household || {}).pensionPct) || {})[p]) || 0;
  const pensionPart = (p, gross) => (pensionPct(p) ? [{ label: `Egen pension ${String(pensionPct(p)).replace('.', ',')} %`, amount: -Math.round((gross * pensionPct(p)) / 100) }] : []);
  const helpers = { salaryFor, contribution: salaryContribution };
  const kr = (v) => String(Math.round(v)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  let list = [];
  if (appFigures && plan && !plan.isDemo) {
    const s = plan.settings || {};
    list = salaries && salaries.length
      ? salaries
      : Number(s.grossMonthlySalary) > 0
        ? [{ validFrom: '2000-01-01', grossSalary: Number(s.grossMonthlySalary), contributionPct: Number(s.contributionPct) || 0 }]
        : [];
    const w = wageBreakdown(list, year, helpers);
    if (w) {
      const parts = [
        { label: `Demant-løn, ${w.months} mdr.`, amount: w.gross },
        { label: '§7P-aktier (bruttoløn)', amount: -w.contribution },
        ...benefitParts(employee, year, w.months),
        ...pensionPart(employee, w.gross),
      ];
      wages[employee] = { amount: parts.reduce((a, x) => a + x.amount, 0), est: year > current || !(salaries && salaries.length), parts };
    }
  }
  // Løn typed in on the card (household.forskudWage[year][person] = { monthly, bonus }): månedsløn × 12
  // + årlig bonus, for the employee minus the §7P purchase at the year's contribution %. Wins over the rest.
  const typedWage = (appFigures && typed && ((state.household && state.household.forskudWage) || {})[year]) || {};
  for (const p of people) {
    const t = typedWage[p];
    if (!t || !(Number(t.monthly) > 0 || Number(t.bonus) > 0)) continue;
    const monthly = Number(t.monthly) || 0;
    const bonus = Number(t.bonus) || 0;
    const parts = [{ label: `Månedsløn 12 × ${kr(monthly)}`, amount: monthly * 12 }];
    if (bonus) parts.push({ label: 'Bonus', amount: bonus });
    parts.push(...benefitParts(p, year));
    parts.push(...pensionPart(p, monthly * 12 + bonus));
    const pct = p === employee ? Number(salaryFor(list, `${year}-12-08`)?.contributionPct) || 0 : 0;
    if (pct) parts.push({ label: `§7P-aktier ${String(pct).replace('.', ',')} %`, amount: -12 * Math.round((monthly * pct) / 100) });
    wages[p] = { amount: parts.reduce((a, x) => a + x.amount, 0), est: false, parts, typed: { monthly, bonus } };
  }
  // Realkreditrenter: rente and bidrag of each loan's terms in the year, split between its owners.
  const mortgage = appFigures ? mortgageDeductionYear(year) : null;
  if (mortgage) {
    for (const m of mortgage.people) {
      m.parts = [];
      for (const loan of loanBook.loans || []) {
        const y = scheduleByYear(mortgageSchedule(loan)).find((x) => x.year === year);
        const owners = loan.people || TAX_PEOPLE;
        if (!y || !owners.includes(m.owner)) continue;
        const share = owners.length > 1 ? ` ½` : '';
        m.parts.push({ label: `${loan.name}: rente, ${y.terms} terminer${share}`, amount: y.interest / owners.length });
        m.parts.push({ label: `${loan.name}: bidrag${share}`, amount: y.contribution / owners.length });
      }
    }
  }
  return forskudRows({
    people,
    year,
    wages,
    mortgage,
    shares: appFigures ? shareTaxYear(state, basis) : [],
    sharesYear: basis,
    rentals: appFigures ? airbnbTax(state, basis) : [],
    rentalsYear: basis,
    business: appFigures ? rentalVso(year, { today: now }) : [],
    propertyTax: appFigures ? Object.fromEntries(people.map((p) => [p, propertyTax ? ejendomsskatForOwner(propertyTax, year, p) : null])) : {},
    skat: skat || [],
    typed: typed ? ((state.household && state.household.forskud) || {})[year] || {} : {},
    kilde,
    keepAll: true,
    fields: forskudFields((state.household || {}).forskudFields),
  });
}
