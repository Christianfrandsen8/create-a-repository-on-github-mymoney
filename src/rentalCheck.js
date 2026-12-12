// Rental business → Faktisk mod forventet: each line of the rental account against what the facts
// say it should be, per year (pure; the view is in rentalBusinessView.js). Cash signs: income +,
// costs −; Forskel = faktisk − forventet (+ is better than expected).
//   Husleje, Aconto  the lease: the rent / aconto in force each day ÷ the days of its month
//                    (monthlyDue), the months up to the account's last posting in the current year
//   Lån              the loans' plan: every term's ydelse (rente + bidrag + afdrag) in the year; the
//                    account pays monthly transfers, so only whole years compare, and in the current
//                    year the plan's year × the months covered ÷ 12 (≈)
//   Ejendomsskat     the billet's lines in the ejendomsskat table (grundskyld goes through the
//                    owner's own skat since 2024, so it is not paid from the account)
//   the rest         ejerforening, forsikring, vedligehold, … have no fact in the tables: faktisk only
// Months: husleje + aconto per month, forventet against faktisk, so a missing or short payment shows.

import { cashFlow, monthlyDue } from './rentalCash.js';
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
 * est }], months: [{ ym, expected, actual, diff }], total: { expected, actual, diff } (the lines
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
  let rentDue = 0;
  let acontoDue = 0;
  for (let m = 1; m <= monthsCovered; m += 1) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    const due = monthDue(ctx, ym);
    rentDue += due.rent;
    acontoDue += due.aconto;
    const got = line(['husleje', 'aconto'], flows.filter((p) => p.period === ym));
    if (due.rent + due.aconto > 0 || Math.abs(got) >= 0.5) months.push({ ym, expected: due.rent + due.aconto, actual: got, diff: got - (due.rent + due.aconto) });
  }

  // The loans' plan in the year (paid terms as the bank charged them, the rest planned).
  let loanPlan = 0;
  let loanEst = false;
  for (const loan of loans) {
    const rows = mortgageSchedule(loan).filter((r) => r.date.startsWith(`${year}-`));
    loanPlan += rows.reduce((t, r) => t + r.total, 0);
    loanEst = loanEst || rows.some((r) => !r.paid);
  }
  if (partial) loanPlan = (loanPlan * monthsCovered) / 12;

  // The billet's lines (not grundskyld through the owner's skat).
  const tax = taxBook ? ejendomsskatFor(taxBook, year) : null;
  const billet = tax ? tax.lines.filter((l) => l.via === 'billet').reduce((t, l) => t + num(l.amount), 0) : 0;

  const row = (id, label, expected, actual, est = false) => ({ id, label, expected, actual, diff: expected == null ? null : actual - expected, est });
  const rows = [
    row('husleje', 'Husleje', rentDue, line(['husleje'])),
    row('aconto', 'Aconto', acontoDue, line(['aconto'])),
    loans.length ? row('laan', 'Lån (ydelse)', -loanPlan, line(LOAN), loanEst || partial) : null,
    row('ejendomsskat', 'Ejendomsskat (billet)', tax ? -billet * (partial ? monthsCovered / 12 : 1) : null, line(['ejendomsskat']), Boolean(tax && (tax.estimate || partial))),
    ...OTHER.map((id) => row(id, LABELS[id], null, line([id]))),
  ].filter((r) => r && (Math.abs(r.actual) >= 0.5 || (r.expected != null && Math.abs(r.expected) >= 0.5)));
  const known = rows.filter((r) => r.expected != null);
  const expected = known.reduce((t, r) => t + r.expected, 0);
  const actual = known.reduce((t, r) => t + r.actual, 0);
  return { year, coveredTo, partial, rows, months, total: { expected, actual, diff: actual - expected } };
}
