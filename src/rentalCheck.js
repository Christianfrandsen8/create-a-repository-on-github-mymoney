// Rental business → Faktisk mod forventet: each line of the rental account against what the facts
// say it should be, per year (pure; the view is in rentalBusinessView.js). Cash signs: income +,
// costs −; Forskel = faktisk − forventet (+ is better than expected).
//   Husleje, Aconto  the lease: the rent / aconto in force each day ÷ the days of its month
//                    (monthlyDue), the months up to the account's last posting in the current year
//   Lån              the loans' plan: every term's ydelse (rente + bidrag + afdrag) in the year; the
//                    account pays monthly transfers, so only whole years compare, and in the current
//                    year the plan's year × the months covered ÷ 12
//   Ejendomsskat     the billet's lines in the ejendomsskat table (grundskyld goes through the
//                    owner's own skat since 2024, so it is not paid from the account)
//   the rest         ejerforening, forsikring, vedligehold, … have no fact in the tables: faktisk only
// Months: husleje + aconto per month, forventet against faktisk, so a missing or short payment shows.

import { cashFlow, monthlyDue, postingParts } from './rentalCash.js';
import { mortgageSchedule } from './mortgage.js';
import { ejendomsskatFor } from './ejendomsskat.js';

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** What the lease gives for a month ('YYYY-MM'), day by day: { rent, aconto }. */
export function monthDue(ctx, ym) {
  const [y, m] = ym.split('-').map(Number);
  const n = daysIn(y, m);
  let rent = 0;
  let aconto = 0;
  for (let d = 1; d <= n; d += 1) {
    const due = monthlyDue(ctx, `${ym}-${String(d).padStart(2, '0')}`);
    if (!due.lease || (due.lease.slut_dato && due.lease.slut_dato < `${ym}-${String(d).padStart(2, '0')}`)) continue;
    if (due.lease.start_dato > `${ym}-${String(d).padStart(2, '0')}`) continue;
    rent += due.rent / n;
    aconto += due.aconto / n;
  }
  return { rent, aconto };
}

const LOAN = ['renter', 'afdrag', 'ydelse'];
const OTHER = ['ejerforening', 'forsikring', 'vedligehold', 'administration', 'bank', 'andet'];
const LABELS = { ejerforening: 'Ejerforening', forsikring: 'Forsikring', vedligehold: 'Vedligehold', administration: 'Administration', bank: 'Bank', andet: 'Andet' };

/**
 * One year: { year, coveredTo, partial, rows: [{ id, label, expected (null = no fact), actual, diff,
 * est, months, plan, postings }], months: [{ ym, expected, actual, diff }], total: { expected, actual, diff } (the lines
 * with a fact) }. items: categorizeRental's postings; ctx: rentalContext; loans: the rental's loans
 * (loanFromDb); taxBook: its ejendomsskat book or null.
 */
export function rentalCheck(items, ctx, year, { loans = [], taxBook = null } = {}) {
  const coveredTo = items.length ? items[items.length - 1].dato.slice(0, 10) : null;
  const lastYm = coveredTo && coveredTo.startsWith(`${year}-`) ? coveredTo.slice(0, 7) : `${year}-12`;
  const partial = lastYm < `${year}-12`;
  const monthsCovered = Number(lastYm.slice(5, 7));
  const flows = cashFlow(items, ctx, 'month').filter((p) => p.period.startsWith(`${year}-`));
  const line = (ids, from = flows) => from.reduce((t, p) => t + ids.reduce((s, id) => s + (p.lines[id] || 0), 0), 0);

  // The lease, month by month up to the last month covered.
  const months = [];
  const monthsOf = { husleje: [], aconto: [] };
  let rentDue = 0;
  let acontoDue = 0;
  for (let m = 1; m <= monthsCovered; m += 1) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    const due = monthDue(ctx, ym);
    rentDue += due.rent;
    acontoDue += due.aconto;
    const inMonth = flows.filter((p) => p.period === ym);
    const got = line(['husleje', 'aconto'], inMonth);
    if (due.rent + due.aconto > 0 || Math.abs(got) >= 0.5) months.push({ ym, expected: due.rent + due.aconto, actual: got, diff: got - (due.rent + due.aconto) });
    for (const [id, exp] of [['husleje', due.rent], ['aconto', due.aconto]]) {
      const a = line([id], inMonth);
      if (exp > 0 || Math.abs(a) >= 0.5) monthsOf[id].push({ ym, expected: exp, actual: a, diff: a - exp });
    }
  }

  // Every posting of the year with its parts per line (a rent payment splits into husleje and aconto).
  const posted = items
    .filter((it) => it.dato.startsWith(`${year}-`))
    .map((it) => ({ it, parts: postingParts(it, ctx) }));
  const postingsOf = (ids) =>
    posted
      .map(({ it, parts }) => ({ dato: it.dato, tekst: it.tekst || '', key: it.key, guess: it.guess, category: it.category, kr: parts.filter((x) => ids.includes(x.line)).reduce((t, x) => t + x.kr, 0) }))
      .filter((x) => Math.abs(x.kr) >= 0.005)
      .reverse();

  // The loans' plan in the year (paid terms as the bank charged them, the rest planned).
  let loanPlan = 0;
  let loanEst = false;
  const terms = [];
  for (const loan of loans) {
    const rows = mortgageSchedule(loan).filter((r) => r.date.startsWith(`${year}-`));
    loanPlan += rows.reduce((t, r) => t + r.total, 0);
    loanEst = loanEst || rows.some((r) => !r.paid);
    for (const r of rows) terms.push({ label: loans.length > 1 ? loan.name : '', date: r.date, kr: -r.total, paid: !!r.paid });
  }
  terms.sort((a, b) => a.date.localeCompare(b.date));
  if (partial) loanPlan = (loanPlan * monthsCovered) / 12;

  // The billet's lines (not grundskyld through the owner's skat).
  const tax = taxBook ? ejendomsskatFor(taxBook, year) : null;
  const billet = tax ? tax.lines.filter((l) => l.via === 'billet').reduce((t, l) => t + num(l.amount), 0) : 0;

  // Each row carries its drill-down: months (expected against actual per month, the lease's lines),
  // plan (what the expected figure is made of) and postings (what came through the account).
  const row = (id, label, expected, ids, est = false, extra = {}) => {
    const actual = line(ids);
    return { id, label, expected, actual, diff: expected == null ? null : actual - expected, est, months: [], plan: [], postings: postingsOf(ids), ...extra };
  };
  const billetLines = tax ? tax.lines.filter((l) => l.via === 'billet').map((l) => ({ label: l.post, date: null, kr: -num(l.amount) })) : [];
  const rows = [
    row('husleje', 'Husleje', rentDue, ['husleje'], false, { months: monthsOf.husleje }),
    row('aconto', 'Aconto', acontoDue, ['aconto'], false, { months: monthsOf.aconto }),
    loans.length ? row('laan', 'Lån (ydelse)', -loanPlan, LOAN, loanEst || partial, { plan: terms }) : null,
    row('ejendomsskat', 'Ejendomsskat (billet)', tax ? -billet * (partial ? monthsCovered / 12 : 1) : null, ['ejendomsskat'], Boolean(tax && (tax.estimate || partial)), { plan: billetLines }),
    ...OTHER.map((id) => row(id, LABELS[id], null, [id])),
  ].filter((r) => r && (Math.abs(r.actual) >= 0.5 || (r.expected != null && Math.abs(r.expected) >= 0.5)));
  const known = rows.filter((r) => r.expected != null);
  const expected = known.reduce((t, r) => t + r.expected, 0);
  const actual = known.reduce((t, r) => t + r.actual, 0);
  return { year, coveredTo, partial, rows, months, total: { expected, actual, diff: actual - expected } };
}
