// Properties → a rental: what actually went through its bank account. Three cards, in Danish,
// tables and one chart, no prose (the logic is in src/rentalCash.js):
//   Pengestrøm         per year (columns) and line, with the months folded under each year and a
//                      chart of the monthly result after the loan (last 24 months)
//   Resultat (kontant) per year: lejeindtægt − driftsudgifter − renter og bidrag
//   Posteringer        folded: every posting with its category, a dropdown to correct it
//                      (saved to udlejning_kategori by main.js, `data-rental-cat`)

import { CASH_LINES, RENTAL_CATEGORIES, cashFlow, categorizeRental } from './rentalCash.js';
import { rentalCashBook, rentalContext } from './rentalCashBook.js';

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
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const YEARS_SHOWN = 4;

const sumLines = (p, ids) => ids.reduce((t, id) => t + (p.lines[id] || 0), 0);
const DRIFT_COSTS = ['ejerforening', 'ejendomsskat', 'forsikring', 'vedligehold', 'administration', 'bank', 'andet'];
const LOAN = ['renter', 'afdrag', 'ydelse'];
const OTHER = ['koeb', 'forbedring', 'depositum', 'forudbetalt', 'ejer'];
const label = (id) => (CASH_LINES.find((l) => l.id === id) || {}).label || id;

/** Rows of the year table: [{ label, values, cls }] for the periods given. */
function flowRows(periods) {
  const used = (ids) => ids.filter((id) => periods.some((p) => Math.abs(p.lines[id] || 0) >= 0.5));
  const line = (id, cls = '') => ({ label: label(id), values: periods.map((p) => p.lines[id] || 0), cls });
  const total = (text, fn, cls = 'mg-housing-total') => ({ label: text, values: periods.map(fn), cls });
  return [
    ...used(['husleje', 'aconto']).map((id) => line(id)),
    ...used(DRIFT_COSTS).map((id) => line(id)),
    total('Drift', (p) => p.drift),
    ...used(LOAN).map((id) => line(id)),
    total('Efter lån', (p) => p.drift + p.loan),
    ...used(OTHER).map((id) => line(id, 'muted')),
    total('Kontoen i alt', (p) => p.net),
  ];
}

function table(head, rows) {
  return `<div class="table-wrap"><table class="tx-table mg-table">
      <thead><tr><th></th>${head.map((h) => `<th class="num">${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${rows
        .map((r) => `<tr class="${r.cls || ''}"><td>${esc(r.label)}</td>${r.values.map((v) => `<td class="num${v < 0 ? ' neg' : ''}">${kr(v)}</td>`).join('')}</tr>`)
        .join('')}</tbody>
    </table></div>`;
}

/** Bars of the monthly result after the loan, last 24 months: up = surplus, down = deficit. */
function monthChart(months) {
  const pts = months.slice(-24);
  if (pts.length < 2) return '';
  const W = 320, H = 120, P = 6, B = 14;
  const vals = pts.map((p) => p.drift + p.loan);
  const hi = Math.max(1, ...vals), lo = Math.min(0, ...vals);
  const y = (v) => P + ((hi - v) / (hi - lo || 1)) * (H - P - B);
  const band = (W - 2 * P) / pts.length;
  const bars = pts
    .map((p, i) => {
      const v = vals[i];
      const top = y(Math.max(0, v)), bottom = y(Math.min(0, v));
      return `<rect class="${v >= 0 ? 'rc-pos' : 'rc-neg'}" x="${(P + i * band + 1).toFixed(1)}" y="${top.toFixed(1)}" width="${Math.max(1, band - 2).toFixed(1)}" height="${Math.max(0.5, bottom - top).toFixed(1)}"><title>${esc(monthLabel(p.period))}: ${kr(v)}</title></rect>`;
    })
    .join('');
  return `
      <svg viewBox="0 0 ${W} ${H}" class="hh-loan-svg" role="img" aria-label="Efter lån pr. måned">
        <line x1="${P}" x2="${W - P}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" class="rc-zero" />
        ${bars}
      </svg>
      <div class="hh-loan-axis"><span>${esc(monthLabel(pts[0].period))}</span><span>Efter lån pr. md.</span><span>${esc(monthLabel(pts[pts.length - 1].period))}</span></div>`;
}

function flowCard(items, ctx) {
  const years = cashFlow(items, ctx, 'year').slice(-YEARS_SHOWN);
  const months = cashFlow(items, ctx, 'month');
  const last = items[items.length - 1];
  const monthsOf = (y) => months.filter((m) => m.period.startsWith(y.period));
  return `
    <section class="card">
      <h2 class="card-title">Pengestrøm</h2>
      <p class="card-subtitle">kr · til ${esc(day(last.dato))}</p>
      ${monthChart(months)}
      ${table(years.map((y) => y.period), flowRows(years))}
      ${[...years]
        .reverse()
        .map((y) => {
          const ms = monthsOf(y);
          return `<details class="esp-details"><summary>${esc(y.period)} pr. måned</summary>${table(
            ['Husleje', 'Drift', 'Lån', 'Efter lån'],
            ms.map((m) => ({
              label: monthLabel(m.period),
              values: [sumLines(m, ['husleje', 'aconto']), m.drift, m.loan, m.drift + m.loan],
            }))
          )}</details>`;
        })
        .join('')}
    </section>`;
}

function resultCard(items, ctx) {
  const years = cashFlow(items, ctx, 'year').slice(-YEARS_SHOWN);
  const rows = [
    { label: 'Lejeindtægt', values: years.map((y) => sumLines(y, ['husleje', 'aconto'])) },
    { label: 'Driftsudgifter', values: years.map((y) => sumLines(y, DRIFT_COSTS)) },
    { label: 'Renter og bidrag', values: years.map((y) => (y.termsKnown ? (y.interest || 0) + (y.lines.renter || 0) : sumLines(y, ['renter', 'ydelse']))) },
    { label: 'Resultat', values: years.map((y) => y.result), cls: 'mg-housing-total' },
  ];
  return `
    <section class="card">
      <h2 class="card-title">Resultat (kontant)</h2>
      ${table(years.map((y) => y.period), rows)}
    </section>`;
}

function postingsCard(items) {
  const options = (it) =>
    RENTAL_CATEGORIES.map((c) => `<option value="${c.id}"${c.id === it.category ? ' selected' : ''}>${esc(c.label)}${c.id === it.guess ? ' ·' : ''}</option>`).join('');
  const unsure = items.filter((it) => it.unsure).length;
  const byCat = RENTAL_CATEGORIES.map((c) => ({ c, rows: items.filter((it) => it.category === c.id) })).filter((g) => g.rows.length);
  return `
    <details class="card esp-details" id="rentalPostings">
      <summary class="card-title">Posteringer <small class="muted">${items.length}${unsure ? ` · ${unsure} ?` : ''}</small></summary>
      ${byCat
        .map(
          (g) => `<details class="esp-details"${g.c.id === 'andet' ? ' open' : ''}><summary>${esc(g.c.label)} <small class="muted">${g.rows.length} · ${kr(g.rows.reduce((t, r) => t + r.beloeb, 0))}</small></summary>
          <div class="table-wrap"><table class="tx-table mg-table"><tbody>${[...g.rows]
            .reverse()
            .map(
              (it) => `<tr><td>${esc(day(it.dato))}<br><small class="muted">${esc(it.tekst)}</small></td><td class="num${it.beloeb < 0 ? ' neg' : ''}">${kr(it.beloeb)}</td>
              <td><select class="rc-pick" data-rental-cat data-key="${esc(it.key)}" data-guess="${esc(it.guess)}" aria-label="Kategori">${options(it)}</select>${it.picked ? ' ✎' : it.unsure ? ' ?' : ''}</td></tr>`
            )
            .join('')}</tbody></table></div></details>`
        )
        .join('')}
    </details>`;
}

/** The rental's cash cards, or '' while its account has no postings. property: an ejendom row. */
export function rentalCashHtml(property, book, cash = rentalCashBook) {
  if (!cash.ready) return '';
  const ctx = rentalContext(property, book, cash);
  if (!ctx.konti.size) return '';
  const items = categorizeRental(ctx.postings, ctx);
  if (!items.length) {
    return `<section class="card"><h2 class="card-title">Pengestrøm</h2><p class="esp-empty">Ingen posteringer · ${esc([...ctx.konti].join(', '))}</p></section>`;
  }
  return flowCard(items, ctx) + resultCard(items, ctx) + postingsCard(items);
}


/**
 * The cash figures per year for the Rental business overview: [{ year, rent (husleje + aconto),
 * drift (rent less running costs), afterLoan (drift less the loan's money), result (Resultat
 * (kontant), as resultCard) }], oldest first; [] while the account has no postings.
 */
export function rentalCashYears(property, book, cash = rentalCashBook) {
  if (!cash.ready) return [];
  const ctx = rentalContext(property, book, cash);
  const items = categorizeRental(ctx.postings, ctx);
  if (!items.length) return [];
  return cashFlow(items, ctx, 'year').map((y) => ({
    year: Number(y.period),
    rent: sumLines(y, ['husleje', 'aconto']),
    drift: y.drift,
    afterLoan: y.drift + y.loan,
    result: y.result,
  }));
}

/** The rental's categorised postings and their context ({ items, ctx }), or null without postings. */
export function rentalItems(property, book, cash = rentalCashBook) {
  if (!cash.ready) return null;
  const ctx = rentalContext(property, book, cash);
  const items = categorizeRental(ctx.postings, ctx);
  return items.length ? { items, ctx } : null;
}
