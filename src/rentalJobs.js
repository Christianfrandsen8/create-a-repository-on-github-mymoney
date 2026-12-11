// A rental's recurring jobs (Opgaver and Weekly and monthly operations on the Overview tab) and its
// part of Formue. Pure functions on rentalBook (src/rentalBook.js) and the rentals' loans
// (loanBook.rentalLoans); nothing is stored.
//
//  - NPI regulation (lejemaal.regulering 'nettoprisindeks'): once a year on the 1st of
//    `regulering_maaned`. The rent × NPI(index month this year) ÷ NPI(index month the year before)
//    (`regulatedRent`). The job opens on the 1st of the month after the index month (Danmarks
//    Statistik publishes the month's figure around the 10th of the next) and must reach the tenant
//    before the regulation day (deadline = the day before). Done once lejemaal_husleje has a row
//    from the regulation day.
//  - Heat/water settlement (varmeregnskab): accounting years of 12 months from
//    `varmeregnskab_start`, cut to the lease. The settlement must reach the tenant within 4 months
//    after the year ends (deadline = the last day of the 4th month after). Done once every aconto
//    type of that year has a lejemaal_aconto_afregning row with `sendt`.
//  - Year-end loan statements: in January the lender sends each loan's årsopgørelse for the year
//    before (rente, bidrag, restgæld 31.12). Open from 1 January to 30 April (before the tax
//    return); done once each rental loan's last term of that year is registered as paid
//    (laan_betalinger), so the year's restgæld is the bank's.
//  - Formue: a rental's value estimate (`rentalSummary`) minus its loans' restgæld (`rentalDebt`),
//    split by the owners' shares (ejendomsejer). Loans are left out while there is no estimate, as
//    for the home.

import { inForce, nextRegulation, regulatedRent, rentalSummary } from './rental.js';
import { mortgageSchedule } from './mortgage.js';
import { mortgageDebt } from './household.js';

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const pad = (n) => String(n).padStart(2, '0');
const addDays = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const addYears = (iso, n) => `${Number(iso.slice(0, 4)) + n}${iso.slice(4)}`;
/** The last day of the month `n` months after the month of `iso`. */
const monthEnd = (iso, n = 0) => {
  const d = new Date(Date.UTC(Number(iso.slice(0, 4)), Number(iso.slice(5, 7)) - 1 + n + 1, 0, 12));
  return d.toISOString().slice(0, 10);
};
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

const activeLeases = (book, name, today) =>
  (book.leases || []).filter((l) => l.ejendom === name && l.start_dato <= today && (!l.slut_dato || l.slut_dato >= today));

// ---------- NPI regulation ----------

/**
 * The lease's coming NPI regulation: { day, opens, deadline, done, open, rent, calc, indexMonth,
 * indexYear }. calc: regulatedRent(...) or null while a month's NPI is missing.
 */
export function regulationJob(lease, book, today) {
  const day = nextRegulation(lease, addDays(today, -1)); // the regulation day itself still counts
  if (!day || !lease.indeks_maaned) return null;
  const y = Number(day.slice(0, 4));
  const im = Number(lease.indeks_maaned);
  const indexYear = im < Number(day.slice(5, 7)) ? y : y - 1;
  const opens = addDays(monthEnd(`${indexYear}-${pad(im)}-01`), 1);
  const rents = (book.rent || []).filter((r) => r.lejemaal_id === lease.id);
  const done = rents.some((r) => r.gaelder_fra === day);
  const before = inForce(rents, addDays(day, -1));
  const rent = before ? num(before.beloeb_md) : 0;
  const calc = regulatedRent(rent, lease, day, book.npi || []);
  return { lease, day, opens, deadline: addDays(day, -1), done, open: !done && today >= opens, rent, calc, indexMonth: im, indexYear };
}

// ---------- Heat/water settlement ----------

/** The aconto paid in [from, to]: each month's aconto in force, by the days of the month inside. */
export function acontoPaid(rows, type, from, to) {
  const own = (rows || []).filter((r) => r.type === type);
  let total = 0;
  let y = Number(from.slice(0, 4));
  let m = Number(from.slice(5, 7));
  for (;;) {
    const first = `${y}-${pad(m)}-01`;
    if (first > to) break;
    const last = `${y}-${pad(m)}-${pad(daysInMonth(y, m))}`;
    const a = from > first ? from : first;
    const b = to < last ? to : last;
    const r = inForce(own, a);
    const days = (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5 + 1;
    if (r) total += (num(r.beloeb_md) * days) / daysInMonth(y, m);
    if (++m > 12) (m = 1), y++;
  }
  return Math.round(total * 100) / 100;
}

/**
 * The lease's heat/water accounting years that have ended (and the one running, last), each
 * { from, to, end, deadline, types, settled: { type: row }, done, ended, overdue }.
 */
export function settlementPeriods(lease, book, today) {
  if (!lease.varmeregnskab_start) return [];
  const acontoRows = (book.aconto || []).filter((r) => r.lejemaal_id === lease.id);
  const rows = (book.settlements || []).filter((r) => r.lejemaal_id === lease.id);
  let s = lease.varmeregnskab_start;
  while (s > lease.start_dato) s = addYears(s, -1);
  while (addYears(s, 1) <= lease.start_dato) s = addYears(s, 1);
  const out = [];
  for (let guard = 0; guard < 50; guard++) {
    const end = addDays(addYears(s, 1), -1);
    const from = s < lease.start_dato ? lease.start_dato : s;
    const to = lease.slut_dato && lease.slut_dato < end ? lease.slut_dato : end;
    if (from > to) break;
    const types = [...new Set(acontoRows.filter((r) => r.gaelder_fra <= to && num(r.beloeb_md) > 0).map((r) => r.type))].sort();
    const settled = {};
    for (const t of types) {
      const hit = rows.find((r) => r.type === t && r.sendt && r.periode_fra <= to && r.periode_til >= from);
      if (hit) settled[t] = hit;
    }
    const deadline = monthEnd(end, 4);
    const ended = to < today;
    const done = types.length > 0 && types.every((t) => settled[t]);
    out.push({ from, to, end, deadline, types, settled, done: done || !types.length, ended, overdue: ended && !done && types.length > 0 && deadline < today });
    if (!ended || (lease.slut_dato && to >= lease.slut_dato)) break;
    s = addYears(s, 1);
  }
  return out;
}

// ---------- Year-end loan statements ----------

/** { year, opens, deadline, open, loans: [{ loan, date, balance, done }], done } or null without loans. */
export function loanStatementJob(loans, today) {
  const year = Number(today.slice(0, 4)) - 1;
  const yearEnd = `${year}-12-31`;
  const list = (loans || [])
    .filter((l) => l.payoutDate && l.payoutDate <= yearEnd)
    .map((l) => {
      let rows = [];
      try {
        rows = mortgageSchedule(l);
      } catch {
        rows = [];
      }
      const last = rows.filter((r) => r.date <= yearEnd).pop() || null;
      return { loan: l, date: last ? last.date : null, balance: last ? last.balance : null, done: !!(last && last.paid) };
    });
  if (!list.length) return null;
  const opens = `${year + 1}-01-01`;
  const deadline = `${year + 1}-04-30`;
  const done = list.every((x) => x.done);
  return { year, opens, deadline, open: !done && today >= opens && today <= deadline, loans: list, done };
}

// ---------- All jobs ----------

const fmtKr = (v) => Math.round(num(v)).toLocaleString('en-US');
const dm = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/**
 * Every rental's jobs for Opgaver and Weekly and monthly operations.
 * Returns { tasks: [{ id, label, where, target, goto }], ops: [{ id, freq, label, when, next, status, ok, target }] }.
 */
export function rentalJobs(book, rentalLoans, today = new Date().toISOString().slice(0, 10)) {
  const tasks = [];
  const ops = [];
  if (!book || !book.ready) return { tasks, ops };
  const rentals = (book.properties || []).filter((p) => p.type === 'udlejning');
  for (const p of rentals) {
    const name = p.ejendom;
    const target = `data-tab="rental" data-rental-view="${name}" data-rental-page="lease"`;
    const where = `Rental business › ${name}`;
    for (const lease of activeLeases(book, name, today)) {
      const r = lease.regulering === 'nettoprisindeks' ? regulationJob(lease, book, today) : null;
      if (r) {
        const indexLabel = `NPI ${MONTHS[r.indexMonth - 1]}. ${r.indexYear}`;
        if (r.open) {
          tasks.push({
            id: `npi-${lease.id}`,
            label: r.calc ? `Varsl husleje ${fmtKr(r.calc.kr)} kr fra ${dm(r.day)} senest ${dm(r.deadline)}` : `Indtast ${indexLabel} og varsl ny husleje`,
            where,
            target,
            goto: 'rentalRegulation',
            overdue: today > r.deadline,
          });
        }
        ops.push({
          id: `npi-${lease.id}`,
          freq: 'Årligt',
          label: 'NPI-regulering',
          when: `Varsel før ${dm(r.day)}`,
          next: r.done ? r.day : r.open ? r.deadline : r.opens,
          status: r.done ? '✓' : r.open ? (r.calc ? `${fmtKr(r.calc.kr)} kr` : 'NPI mangler') : `${fmtKr(r.rent)} kr`,
          ok: r.done ? true : r.open ? false : null,
          target: `${target} data-goto="rentalRegulation"`,
        });
      }
      const periods = settlementPeriods(lease, book, today);
      if (periods.length) {
        const due = periods.filter((x) => x.ended && !x.done);
        const first = due[0] || periods[periods.length - 1];
        if (due.length) {
          tasks.push({
            id: `varme-${lease.id}`,
            label: `Send varmeregnskab ${dm(first.from)}.${first.from.slice(2, 4)}–${dm(first.to)}.${first.to.slice(2, 4)} senest ${dm(first.deadline)}.${first.deadline.slice(0, 4)}${due.length > 1 ? ` +${due.length - 1}` : ''}`,
            where,
            target,
            goto: 'rentalSettlement',
            overdue: due.some((x) => x.overdue),
          });
        }
        ops.push({
          id: `varme-${lease.id}`,
          freq: 'Årligt',
          label: 'Varmeregnskab',
          when: `Senest ${dm(first.deadline)}`,
          next: first.deadline,
          status: due.length ? `${due.length} mangler` : '✓',
          ok: due.length ? false : true,
          target: `${target} data-goto="rentalSettlement"`,
        });
      }
    }
    const loans = (rentalLoans || []).filter((l) => l.ejendom === name);
    const j = loanStatementJob(loans, today);
    if (j) {
      const missing = j.loans.filter((x) => !x.done).length;
      if (j.open) tasks.push({ id: `laan-aar-${name}`, label: `Indtast lånenes årsopgørelse ${j.year} (${missing})`, where, target, goto: 'rentalLoanStatements', overdue: false });
      const inWindow = today >= j.opens && today <= j.deadline;
      ops.push({
        id: `laan-aar-${name}`,
        freq: 'Årligt',
        label: 'Lånenes årsopgørelser',
        when: 'Januar',
        next: inWindow ? j.deadline : `${Number(today.slice(0, 4)) + 1}-01-31`,
        status: inWindow ? (missing ? `${missing} mangler` : '✓') : j.done ? '✓' : '–',
        ok: inWindow ? !missing : null,
        target: `${target} data-goto="rentalLoanStatements"`,
      });
    }
  }
  return { tasks, ops };
}

// ---------- Formue ----------

/**
 * Each rental's part of Formue: [{ name, value, debt, owners: [{ owner, share }] }]. Without a
 * value estimate the rental counts nothing (its loans are left out, as for the home).
 */
export function rentalFormue(book, rentalLoans, today = new Date().toISOString().slice(0, 10)) {
  if (!book || !book.ready) return [];
  return (book.properties || [])
    .filter((p) => p.type === 'udlejning')
    .map((p) => {
      const s = rentalSummary(p, book, new Date(`${today}T12:00:00Z`));
      const value = s.value || 0;
      const loans = (rentalLoans || []).filter((l) => l.ejendom === p.ejendom);
      const debt = value > 0 ? mortgageDebt(loans, today).reduce((t, d) => t + Math.max(0, num(d.balance)), 0) : 0;
      const owners = (book.owners || [])
        .filter((o) => o.ejendom === p.ejendom && o.fra <= today && (!o.til || o.til >= today))
        .map((o) => ({ owner: o.ejer, share: num(o.andel) }));
      return { name: p.ejendom, value, debt, owners };
    })
    .filter((r) => r.value > 0);
}
