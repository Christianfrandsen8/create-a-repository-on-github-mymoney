// Rental business: its own tab for the rentals from the udlejning tables (src/rental.js and
// friends). An overview page with the key figures, and deep dives picked from the page menu at the
// top (rentalPagePick: the page's name with ▾, a panel of rows, sticky; swipe between pages; state.rentalPage):
//   overview  Overblik: the top KPIs, Nøgletal per year (cash and the VSO result), Status today
//             (restgæld, the lease, the next regulation, anskaffelsessum) and the rental's Opgaver
//   report    Årsrapport: the VSO year by year after tax, and what goes to Skat against what was
//             reported (src/rentalReport.js); then Skat (VSO): the Tax tab's VSO card for a year
//             picked here, and the ejendomsskat per year
//   check     Faktisk mod forventet (src/rentalCheck.js), then Pengestrøm, Resultat (kontant) and
//             Posteringer (src/rentalCashView.js)
//   loans     Lån og værdi: restgæld, friværdi, belåningsgrad, each loan's status, charts and plan;
//             then Værdi from the area index and the anskaffelsessum
//   lease     Lejemål and the Årlige opgaver (NPI regulation, varmeregnskab, the loans' statements)
// The old pages tax, cash and value open the page that now holds them (MERGED).
// Several rentals: a pill per rental above the page dropdown (state.rentalView). In Danish, tables
// and charts only, no prose (CLAUDE.md); every row on the overview opens its deep dive.

import { rentalModel, rentalTopCard, leaseCard, loanCard, valueCard, costsCard } from './rentalView.js';
import { rentalCashHtml, rentalCashYears, rentalItems } from './rentalCashView.js';
import { rentalCheck } from './rentalCheck.js';
import { monthBars, postingsList, sumByMonth, pairBars } from './postingsDive.js';
import { RENTAL_CATEGORIES } from './rentalCash.js';
import { rentalJobsCard } from './rentalJobsView.js';
import { rentalJobs } from './rentalJobs.js';
import { mortgageChartsBlock } from './mortgageView.js';
import { mortgageSchedule, scheduleByYear } from './mortgage.js';
import { rentalVso } from './taxes.js';
import { vsoCard } from './taxView.js';
import { ejendomsskatFor } from './ejendomsskat.js';
import { rentalReport, reportCard, reportedCard } from './rentalReport.js';
import { VSO_WITHDRAWAL_RATE } from './rentalTax.js';
import { tradeBook } from './tradeBook.js';

/** Whose business it is: the tab shows only this owner's rentals and has no person filter. */
export const RENTAL_OWNER = 'Christian';

// The deep dives: id, name, what it holds (a short label, shown small in the page menu) and an icon.
const ICONS = {
  check: '<path d="M4 12l4 4 8-9"/><path d="M14 17h6M17 14v6"/>',
  report: '<path d="M6 3h12v18H6z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  overview: '<path d="M4 19h16M7 16v-5M12 16V6M17 16v-7"/>',
  cash: '<path d="M4 7h16v10H4z"/><circle cx="12" cy="12" r="2.5"/><path d="M7 10v4M17 10v4"/>',
  loans: '<path d="M4 11l8-6 8 6"/><path d="M6 10v9h12v-9"/><path d="M12 16.5v-5M10.2 13h3.6"/>',
  tax: '<path d="M6 18L18 6"/><circle cx="7.5" cy="7.5" r="2"/><circle cx="16.5" cy="16.5" r="2"/>',
  lease: '<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>',
  value: '<path d="M4 17l5-5 4 3 7-8"/><path d="M15 7h5v5"/>',
};
export const RENTAL_PAGES = [
  ['overview', 'Overblik', 'Nøgletal, status, opgaver'],
  ['report', 'Årsrapport', 'År for år, efter skat, Skat (VSO)'],
  ['check', 'Faktisk mod forventet', 'Forventet, pengestrøm, posteringer'],
  ['loans', 'Lån og værdi', 'Restgæld, plan, værdi, anskaffelse'],
  ['lease', 'Lejemål', 'Husleje, regulering, varmeregnskab'],
];
// Pages merged into another (Christian, 2026-12-12: fewer pages): an old id opens the page holding it.
const MERGED = { tax: 'report', cash: 'check', value: 'loans' };

/**
 * The page menu at the top: the open page's name as a heading with ▾; tapping opens a panel with
 * every page as a row (icon, name, what it holds), like the app's own menu. A <details>, so it
 * needs no script: picking a page (data-subview) redraws the tab, which closes it. The heading row
 * (with the page's year dropdown at the right) stays at the top under the app's title bar while the
 * page scrolls (Christian, 2026-12-12: easier to move between pages), and a swipe left or right on
 * the page goes to the next or previous page (main.js, data-rental-swipe = "previous|next").
 */
export function rentalPagePick(page, aside = '') {
  const cur = RENTAL_PAGES.find(([id]) => id === page) || RENTAL_PAGES[0];
  const icon = (id) => `<span class="nav-row-icon" aria-hidden="true"><svg viewBox="0 0 24 24">${ICONS[id]}</svg></span>`;
  const at = RENTAL_PAGES.indexOf(cur);
  const near = (i) => (RENTAL_PAGES[i] ? RENTAL_PAGES[i][0] : '');
  return `<div class="rb-head" data-rental-swipe="${near(at - 1)}|${near(at + 1)}"><details class="rb-pick">
      <summary><span class="rb-pick-name">${esc(cur[1])}</span><span class="rb-pick-caret" aria-hidden="true">▾</span></summary>
      <nav class="rb-pick-panel" aria-label="Sider">${RENTAL_PAGES.map(
        ([id, label, sub]) =>
          `<button type="button" class="nav-row rb-pick-row${id === cur[0] ? ' active' : ''}" data-subview="rentalpage:${id}"${id === cur[0] ? ' aria-current="page"' : ''}>${icon(id)}<span class="nav-row-text"><strong>${esc(label)}</strong><small>${esc(sub)}</small></span></button>`
      ).join('')}</nav>
    </details>${aside}</div>`;
}

/** A compact year dropdown at the right of the page menu (sets state via data-subview-select). */
export function yearPick(key, years, year) {
  if (years.length < 2) return '';
  return `<label class="sc-period rb-year"><span class="sr-only">År</span><select data-subview-select>${[...years]
    .reverse()
    .map((y) => `<option value="${key}:${y}"${y === year ? ' selected' : ''}>${y}</option>`)
    .join('')}</select></label>`;
}

/** The page shown: state.rentalPage when it is one of the pages, else the overview. */
export const rentalPageOf = (state) => {
  const id = MERGED[state && state.rentalPage] || (state && state.rentalPage);
  return RENTAL_PAGES.some(([p]) => p === id) ? id : 'overview';
};

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const kr = (v) => {
  const r = Math.round(Number(v) || 0);
  return `${r < 0 ? '−' : ''}${Math.abs(r).toLocaleString('en-US')}`;
};
const day = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().map(Number).join('.') : '');
const YEARS_SHOWN = 3;

/** A row label that opens a deep dive. */
const go = (label, page) => `<button type="button" class="sc-link rb-go" data-subview="rentalpage:${MERGED[page] || page}">${label} <span aria-hidden="true">›</span></button>`;

/** The rental's VSO result (rubrik 149, the whole property) for a year, or null (not VSO, no data). */
function vsoResult(name, year, vso) {
  for (const p of vso(year)) {
    const r = p.rentals.find((x) => x.ejendom === name);
    if (r) return r.result;
  }
  return null;
}

/**
 * The overview's Nøgletal: per year (the last ones with postings or a VSO figure) the cash figures
 * and the VSO result. Pure, so it can be tested: cashYears from rentalCashYears, vso(year) as
 * taxes.js rentalVso.
 */
export function rentalKeyFigures(name, cashYears, vso, thisYear, check = null) {
  const years = new Set(cashYears.map((y) => y.year));
  for (let y = thisYear; y >= thisYear - 6; y -= 1) if (vsoResult(name, y, vso)) years.add(y);
  const shown = [...years].filter((y) => y <= thisYear).sort((a, b) => a - b).slice(-YEARS_SHOWN);
  return shown.map((year) => {
    const c = cashYears.find((y) => y.year === year) || null;
    const v = vsoResult(name, year, vso);
    return {
      year,
      rent: c ? c.rent : null,
      afterLoan: c ? c.afterLoan : null,
      result: c ? c.result : null,
      vso: v ? { amount: v.amount, est: v.est } : null,
      check: check ? check(year) : null,
    };
  });
}

function keyFiguresCard(rows) {
  if (!rows.length) return '';
  const cell = (v, est = false) => (v == null ? '<td class="num muted">–</td>' : `<td class="num${v < 0 ? ' neg' : ''}">${kr(v)}</td>`);
  const line = (label, page, pick, cls = '') =>
    `<tr class="${cls}"><td>${go(label, page)}</td>${rows.map(pick).join('')}</tr>`;
  return `
    <section class="card">
      <h2 class="card-title">Nøgletal</h2>
      <p class="card-subtitle">kr</p>
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th></th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}</tr></thead>
        <tbody>
          ${line('Lejeindtægt', 'cash', (r) => cell(r.rent))}
          ${line('Efter lån', 'cash', (r) => cell(r.afterLoan))}
          ${line('Resultat (kontant)', 'cash', (r) => cell(r.result), 'mg-housing-total')}
          ${rows.some((r) => r.check != null) ? line('Forskel mod forventet', 'check', (r) => cell(r.check)) : ''}
          ${rows.some((r) => r.vso) ? line('Resultat VSO (149)', 'tax', (r) => cell(r.vso && r.vso.amount, r.vso && r.vso.est)) : ''}
        </tbody>
      </table></div>
    </section>`;
}

function statusCard({ s, own, d }) {
  const c = s.current;
  const rows = [];
  if (own.length) {
    rows.push([go('Restgæld', 'loans'), `${kr(d.debt)}`]);
    if (d.ltvPct != null) rows.push([go('Belåningsgrad', 'loans'), `${d.ltvPct.toFixed(0)} %`]);
  }
  if (c) {
    rows.push([go('Husleje + aconto pr. md.', 'lease'), kr(c.monthly)]);
    if (c.regulation) rows.push([go('Næste regulering', 'lease'), `${day(c.regulation)}${c.regulated ? ` · ${kr(c.regulated.kr)}` : ''}`]);
    rows.push([go('Depositum', 'lease'), kr(c.deposit)]);
    if (c.prepaid) rows.push([go('Forudbetalt leje', 'lease'), kr(c.prepaid)]);
  } else if (s.leases.length) {
    rows.push([go('Lejer', 'lease'), '–']);
  }
  if (s.costs.total) rows.push([go('Anskaffelsessum', 'value'), kr(s.costs.total)]);
  if (!rows.length) return '';
  return `
    <section class="card">
      <h2 class="card-title">Status</h2>
      <div class="table-wrap"><table class="tx-table mg-table"><tbody>${rows
        .map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`)
        .join('')}</tbody></table></div>
    </section>`;
}

/** The rental's open jobs (rentalJobs tasks), as on Overview → Opgaver; '' when there are none. */
function tasksCard(name, book, loans) {
  const tasks = rentalJobs(book, loans).tasks.filter((t) => t.target.includes(`data-rental-view="${name}"`));
  if (!tasks.length) return '';
  return `
    <section class="card">
      <h2 class="card-title">Opgaver</h2>
      <div class="ov-tasks">${tasks
        .map(
          (t) => `<button type="button" class="ov-task" ${t.target}${t.goto ? ` data-goto="${esc(t.goto)}"` : ''}><span><strong${t.overdue ? ' class="ops-due"' : ''}>${esc(t.label)}</strong></span><span aria-hidden="true">›</span></button>`
        )
        .join('')}</div>
    </section>`;
}

/** Ejendomsskat per year for the rental (grundskyld and the billet's posts). */
function propertyTaxCard(taxBook, years) {
  const list = years.map((y) => ejendomsskatFor(taxBook, y)).filter(Boolean);
  if (!list.length) return '';
  const posts = [...new Set(list.flatMap((t) => t.posts))];
  return `
    <section class="card">
      <h2 class="card-title">Ejendomsskat</h2>
      <p class="card-subtitle">kr</p>
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th></th>${list.map((t) => `<th class="num">${t.year}</th>`).join('')}</tr></thead>
        <tbody>${posts
          .map((p) => `<tr><td>${esc(p)}</td>${list.map((t) => `<td class="num">${t.byPost[p] ? kr(t.byPost[p]) : '–'}</td>`).join('')}</tr>`)
          .join('')}</tbody>
        <tfoot><tr class="mg-housing-total"><td>I alt</td>${list.map((t) => `<td class="num">${kr(t.total)}</td>`).join('')}</tr></tfoot>
      </table></div>
    </section>`;
}

/**
 * One rental loan: the Lån page's two charts (ydelse pr. år, restgæld) and the plan per year folded.
 * Not the home's status card: a rental's interest is a business cost in the VSO, not a rentefradrag.
 */
function loanDetailCard(loan, today) {
  const rows = mortgageSchedule(loan);
  if (!rows.length) return '';
  const years = scheduleByYear(rows);
  const thisYear = Number(today.slice(0, 4));
  return `
    <section class="card mg-overview">
      <h2 class="card-title">${esc(loan.name)}</h2>
      <p class="card-subtitle">${[loan.lender, loan.number].filter(Boolean).map(esc).join(' · ')}</p>
      ${mortgageChartsBlock(loan, rows, today)}
      <details class="tx-detail mg-plan">
        <summary>Pr. år</summary>
        <div class="table-wrap"><table class="tx-table mg-table">
          <thead><tr><th></th><th class="num">Ydelse</th><th class="num">Rente og bidrag</th><th class="num">Afdrag</th><th class="num">Restgæld</th></tr></thead>
          <tbody>${years
            .map((y) => `<tr${y.year === thisYear ? ' class="mg-now"' : ''}><td>${y.year}</td><td class="num">${kr(y.total)}</td><td class="num">${kr(y.interest + y.contribution)}</td><td class="num">${kr(y.repayment)}</td><td class="num">${kr(y.balance)}</td></tr>`)
            .join('')}</tbody>
        </table></div>
      </details>
    </section>`;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];

/**
 * Faktisk mod forventet (rentalCheck): per line of the rental account what the facts say against what
 * came through the account, for a year picked in the year dropdown (state.rentalCheckYear, default this year).
 * Each line taps open to its months, its expected parts and its postings. ✓ within 1 kr; a line with no
 * fact shows only faktisk.
 */
function checkPage(property, book, loans, taxBook, state, thisYear) {
  const flow = rentalItems(property, book);
  if (!flow) return { aside: '', html: '<section class="card"><p class="esp-empty">Ingen posteringer</p></section>' };
  const years = [...new Set(flow.items.map((it) => Number(it.dato.slice(0, 4))))].sort((a, b) => a - b);
  const year = years.includes(Number(state.rentalCheckYear)) ? Number(state.rentalCheckYear) : years.at(-1);
  const c = rentalCheck(flow.items, flow.ctx, year, { loans, taxBook: taxBook || null });
  const aside = yearPick('rentalcheck', years, year);
  const v = (x) => (x == null ? '<span class="num muted">–</span>' : `<span class="num${x < 0 ? ' neg' : ''}">${kr(x)}</span>`);
  const d = (x) => (x == null ? '<span class="num"></span>' : Math.abs(x) < 1 ? '<span class="num pos">✓</span>' : `<span class="num ${x < 0 ? 'neg' : 'pos'}">${x > 0 ? '+' : ''}${kr(x)}</span>`);
  const cells = (x) => `<td class="num${x < 0 ? ' neg' : ''}">${kr(x)}</td>`;
  const dcell = (x) => (Math.abs(x) < 1 ? '<td class="num pos">✓</td>' : `<td class="num ${x < 0 ? 'neg' : 'pos'}">${x > 0 ? '+' : ''}${kr(x)}</td>`);
  const tbl = (head, rows) => `<div class="table-wrap"><table class="tx-table mg-table">${head.length ? `<thead><tr>${head.map((h, k) => `<th${k ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead>` : ''}<tbody>${rows.join('')}</tbody></table></div>`;
  // A line taps open to its deep dive: per month (the lease's lines), what the expected figure is made
  // of (the loans' terms, the billet's posts) and every posting behind the actual figure.
  // The year's months up to the account's last posting: the bars of each line's deep dive.
  const lastMonth = c.partial && c.coveredTo && String(c.coveredTo).startsWith(`${year}-`) ? Number(String(c.coveredTo).slice(5, 7)) : 12;
  const yearMonths = Array.from({ length: lastMonth }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`);
  // Faktisk per month, as a positive figure (a cost line's money out turned positive), with the
  // expected figure dashed: the lease's due per month, or the loans' terms in their months.
  const chartOf = (r) => {
    // Rent and aconto: forventet and faktisk side by side per month, a month that differs in red.
    if (r.months.length) return pairBars(r.months.map((x) => ({ month: x.ym, expected: x.expected, actual: x.actual })), { fmt: kr });
    const dir = (r.actual || r.expected || 0) < 0 ? -1 : 1;
    const due = new Map(r.months.map((x) => [x.ym, x.expected]));
    for (const x of r.plan) if (x.date) due.set(String(x.date).slice(0, 7), (due.get(String(x.date).slice(0, 7)) || 0) + x.kr);
    const bars = sumByMonth(r.postings, yearMonths).map((b) => ({ month: b.month, kr: b.kr * dir, budget: due.has(b.month) ? due.get(b.month) * dir : 0 }));
    return bars.some((b) => Math.abs(b.kr) >= 0.5) ? monthBars(bars, { overIsBad: dir < 0, fmt: kr }) : '';
  };
  // A posting's category, picked by hand (udlejning_kategori), as on Pengestrøm og posteringer.
  const catSelect = (x) =>
    x.key
      ? `<select class="rc-pick" data-rental-cat data-key="${esc(x.key)}" data-guess="${esc(x.guess || '')}" aria-label="Kategori">${RENTAL_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === x.category ? ' selected' : ''}>${esc(c.label)}${c.id === x.guess ? ' ·' : ''}</option>`).join('')}</select>`
      : '';
  const detail = (r) => {
    const parts = [chartOf(r)];
    if (r.months.length) {
      parts.push(`<h4 class="rc-sub">Pr. måned</h4>${tbl(['', 'Forventet', 'Faktisk', 'Forskel'], r.months.map((x) => `<tr><td>${MONTHS[Number(x.ym.slice(5, 7)) - 1]}</td>${cells(x.expected)}${cells(x.actual)}${dcell(x.diff)}</tr>`))}`);
    }
    if (r.plan.length) {
      parts.push(`<h4 class="rc-sub">Forventet</h4>${tbl([], r.plan.map((x) => `<tr><td>${esc([x.date ? day(x.date) : '', x.label].filter(Boolean).join(' · '))}${x.paid ? ' ✓' : ''}</td>${cells(x.kr)}</tr>`))}`);
    }
    parts.push(
      r.postings.length
        ? `<h4 class="rc-sub">Posteringer</h4>${postingsList(r.postings.map((x) => ({ ...x, edit: catSelect(x) })), kr)}`
        : '<p class="esp-empty">Ingen posteringer</p>'
    );
    return parts.join('');
  };
  const line = (r) => `<details class="rc-line" id="rc-${esc(r.id)}"${state.rentalCheckOpen === r.id ? ' open' : ''}>
      <summary><span class="rc-name">${esc(r.label)} <span class="rc-chev" aria-hidden="true">›</span></span>${v(r.expected)}${v(r.actual)}${d(r.diff)}</summary>
      <div class="rc-detail">${detail(r)}</div>
    </details>`;
  const known = c.rows.filter((r) => r.expected != null);
  const rest = c.rows.filter((r) => r.expected == null);
  return { aside, html: `
    <section class="card">
      <h2 class="card-title">Pr. post</h2>
      <p class="card-subtitle">kr${c.partial && c.coveredTo ? ` · til ${day(c.coveredTo)}` : ''}</p>
      <div class="rc-grid rc-headrow"><span></span><span class="num">Forventet</span><span class="num">Faktisk</span><span class="num">Forskel</span></div>
      ${known.map(line).join('')}
      <div class="rc-grid rc-total"><span>I alt</span>${v(c.total.expected)}${v(c.total.actual)}${d(c.total.diff)}</div>
      ${rest.length ? `<h3 class="rt-sub">Uden forventet</h3>${rest.map(line).join('')}` : ''}
    </section>` };
}

/** The years the VSO figures exist for this rental, oldest first. */
function vsoYears(name, thisYear, vso) {
  const out = [];
  for (let y = thisYear - 8; y <= thisYear; y += 1) if (vsoResult(name, y, vso)) out.push(y);
  return out;
}

/**
 * One rental's page. ctx: { book (rentalBook), loans (loanBook.rentalLoans), propertyTax
 * (loanBook.rentalPropertyTax), state, picker (the rentals' pills, or ''), today }.
 */
export function rentalBusinessHtml(property, { book, loans = [], propertyTax = {}, state = {}, picker = '', today = new Date() }) {
  const page = rentalPageOf(state);
  const name = property.ejendom;
  const m = rentalModel(property, book, { date: today, loans });
  const thisYear = today.getFullYear();
  const iso = today.toISOString().slice(0, 10);
  const memo = new Map();
  const vso = (y) => {
    if (!memo.has(y)) memo.set(y, rentalVso(y, { today }));
    return memo.get(y);
  };
  const head = `${picker}${rentalPagePick(page)}`;

  // A section of a page that holds two of the old pages: its name, with its own year dropdown.
  const section = (title, aside = '') => `<div class="rb-section"><h2 class="rb-section-name">${esc(title)}</h2>${aside}</div>`;

  if (page === 'check') {
    // Faktisk mod forventet, then the account's Pengestrøm, Resultat (kontant) and Posteringer.
    const c = checkPage(property, book, m.own, propertyTax[name], state, thisYear);
    const cash = rentalCashHtml(property, book);
    return `${picker}${rentalPagePick(page, c.aside)}${c.html}${cash ? `${section('Pengestrøm')}${cash}` : ''}`;
  }
  if (page === 'report') {
    // Årsrapport from the first VSO year to next year (the next one from the lease and the loans'
    // plan), then Skat (VSO) for a year picked in its own dropdown, and the ejendomsskat.
    const years = [];
    for (let y = thisYear - 8; y <= thisYear + 1; y += 1) years.push(y);
    const report = rentalReport({ name, owner: RENTAL_OWNER, years, vso, skat: tradeBook.skat || [], typed: (state.household || {}).forskud || {} });
    // Husleje and aconto, faktisk against forventet per year (as on Faktisk mod forventet), for the
    // Indtægter row's udregning; years up to this one.
    const flow = rentalItems(property, book);
    if (flow) {
      report.checks = {};
      for (const y of report.years.filter((y) => y <= thisYear)) {
        const c = rentalCheck(flow.items, flow.ctx, y, { loans: m.own, taxBook: propertyTax[name] || null });
        report.checks[y] = Object.fromEntries(c.rows.filter((r) => r.expected != null).map((r) => [r.id, { expected: r.expected, actual: r.actual }]));
      }
    }
    const taxYears = vsoYears(name, thisYear, vso);
    const year = taxYears.includes(Number(state.rentalTaxYear)) ? Number(state.rentalTaxYear) : taxYears.filter((y) => y < thisYear).at(-1) ?? taxYears.at(-1);
    const taxBook = propertyTax[name];
    return `${head}${reportCard(report, VSO_WITHDRAWAL_RATE)}${reportedCard(report)}${
      year != null ? `${section('Skat (VSO)', yearPick('rentaltax', taxYears, year))}${vsoCard(state, year)}` : ''
    }${taxBook ? propertyTaxCard(taxBook, taxYears.length ? taxYears : [thisYear]) : ''}`;
  }
  if (page === 'loans') {
    // The loans (restgæld, friværdi, each loan's charts and plan), then Værdi and Anskaffelsessum.
    const loanHtml = m.own.length ? `${loanCard(m.own, m.d, m.s.value)}${m.own.map((l) => loanDetailCard(l, iso)).join('')}` : '';
    return `${head}${loanHtml}${m.own.length ? section('Værdi') : ''}${valueCard(m.s)}${costsCard(m.s)}`;
  }
  if (page === 'lease') {
    return `${head}${leaseCard(m.s) || '<section class="card"><p class="esp-empty">Intet lejemål</p></section>'}${rentalJobsCard(property, book, loans)}`;
  }
  const flow = rentalItems(property, book);
  const check = flow ? (y) => rentalCheck(flow.items, flow.ctx, y, { loans: m.own, taxBook: propertyTax[name] || null }).total.diff : null;
  return `${head}${rentalTopCard(property, m)}${keyFiguresCard(rentalKeyFigures(name, rentalCashYears(property, book), vso, thisYear, check))}${statusCard(m)}${tasksCard(name, book, loans)}`;
}
