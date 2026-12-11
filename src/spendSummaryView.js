// Household spending → Overview, first card: Forbrug, the high-level card (src/spendSummary.js). Table: one row per group,
// Janne / Christian / Total (faktisk) and Budget, kr a month, › into the page with the details;
// Engangsudgifter below the total, not counted in it. Folded below, closed by default: Pr. måned, the
// total per month stacked by group, the budget dashed (tap a month to read it). Own period (state.spendPeriod).

import { bankBook } from './bankBook.js';
import { sharedCostsModel } from './sharedCostsView.js';
import { SPEND_GROUPS, holidayFund, spendSummary } from './spendSummary.js';
import { computeHoldingMetrics } from './calculations.js';
import { periodPick } from './viewPick.js';
import { iconFor, iconHtml } from './categoryIcons.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const MONTHS_DA = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthDa = (ym) => `${MONTHS_DA[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const span = (months) => (months.length ? `${monthDa(months[0])}${months.length > 1 ? `–${monthDa(months.at(-1))}` : ''}` : '');
const cls = (id) => `fo-c${SPEND_GROUPS.findIndex((g) => g.id === id)}`;

/** The group's name as a button that opens its page (and jumps to its card on the Overview page). */
// With the group's icon in front (src/categoryIcons.js); the chart's legend keeps the coloured dots.
const name = (r, h = {}) =>
  `<button type="button" class="fo-name" data-tab="spending" data-spending-view="${esc(r.page)}"${r.goto ? ` data-goto="${esc(r.goto)}"` : ''}>${iconHtml(iconFor(h, r.id, r.label))}${esc(r.label)}<span aria-hidden="true">›</span></button>`;

function summaryTable(s, h = {}) {
  const row = (r, rowCls, label) =>
    `<tr class="${rowCls}"><th scope="row">${label}</th><td class="num">${kr(r.Janne)}</td><td class="num">${kr(r.Christian)}</td><td class="num">${kr(r.total)}</td><td class="num">${r.budget ? kr(r.budget) : '–'}</td></tr>`;
  return `<div class="table-wrap"><table class="tx-table sc-table fo-table">
      <thead>
        <tr><th></th><th class="num sc-group" colspan="3">Faktisk</th><th class="num">Budget</th></tr>
        <tr><th></th><th class="num">Janne</th><th class="num">Christian</th><th class="num">Total</th><th class="num">Total</th></tr>
      </thead>
      <tbody>
        ${s.rows.map((r) => row(r, 'sc-post sc-single', name(r, h))).join('')}
        ${row(s.total, 'sc-total', 'I alt forbrug')}
        ${Math.abs(s.oneOff.total) >= 0.5 ? row({ ...s.oneOff, budget: 0 }, 'sc-line fo-oneoff', name({ id: 'oneOff', label: 'Engangsudgifter', page: 'private' }, h)) : ''}
      </tbody>
    </table></div>`;
}

const W = 340;
const H = 180;
const PAD = { l: 44, r: 8, t: 8, b: 22 };
function niceStep(max, lines = 3) {
  const raw = max / lines;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) || mag * 10;
}

/** The total per month, stacked by group, with the total budget dashed. */
function summaryChart(s) {
  const rows = s.series;
  if (!rows.length) return '';
  const budget = s.total.budget;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const max = Math.max(budget, ...rows.map((r) => r.total), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v) => PAD.t + plotH - (Math.max(0, v) / top) * plotH;
  const band = plotW / rows.length;
  const barW = Math.max(4, Math.min(22, band * 0.68));
  const used = SPEND_GROUPS.filter((g) => rows.some((r) => Math.abs(r.parts[g.id] || 0) >= 0.5));
  const textFor = (r) =>
    `<strong>${monthDa(r.month)}</strong>: ${kr(r.total)} kr${used
      .filter((g) => Math.abs(r.parts[g.id] || 0) >= 0.5)
      .map((g) => ` · ${esc(g.label)} ${kr(r.parts[g.id])}`)
      .join('')}${budget ? ` · budget ${kr(budget)}` : ''}`;
  let grid = '';
  for (let v = 0; v <= top + 0.5; v += step) {
    grid += `<line class="mg-grid${v === 0 ? ' mg-base' : ''}" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="mg-axis" x="${PAD.l - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${kr(v)}</text>`;
  }
  const every = Math.ceil(rows.length / 6);
  const bars = rows
    .map((r, i) => {
      const x = PAD.l + i * band + (band - barW) / 2;
      let base = 0;
      const segs = used
        .map((g) => {
          const v = Math.max(0, r.parts[g.id] || 0);
          const y0 = y(base);
          const y1 = y(base + v);
          base += v;
          const hgt = Math.max(0, y0 - y1 - 1);
          return hgt > 0.2 ? `<rect class="mg-fill ${cls(g.id)}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${hgt.toFixed(1)}"/>` : '';
        })
        .join('');
      const label = i % every === 0 || i === rows.length - 1 ? `<text class="mg-axis" x="${(x + barW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${MONTHS_DA[Number(r.month.slice(5, 7)) - 1]}</text>` : '';
      return `<g>${segs}${label}<rect class="mg-hit" x="${(PAD.l + i * band).toFixed(1)}" y="${PAD.t}" width="${band.toFixed(1)}" height="${plotH}" data-mg-text="${esc(textFor(r))}"/></g>`;
    })
    .join('');
  const budgetLine = budget ? `<line class="hs-budget" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(budget).toFixed(1)}" y2="${y(budget).toFixed(1)}"/>` : '';
  const legend = `<ul class="mg-chart-legend hs-legend">${used.map((g) => `<li><i class="mg-dot ${cls(g.id)}"></i>${esc(g.label)}</li>`).join('')}${budget ? '<li><i class="mg-key-line mg-key-dash"></i>Budget</li>' : ''}</ul>`;
  const last = rows.at(-1);
  return `<figure class="mg-chart">
      ${legend}
      <p class="mg-chart-read" data-mg-read data-mg-default="${esc(textFor(last))}">${textFor(last)}</p>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Forbrug pr. måned fra ${esc(monthDa(rows[0].month))} til ${esc(monthDa(last.month))}, delt på grupper.">${grid}${bars}${budgetLine}</svg>
    </figure>`;
}

/** The Forbrug card (Household spending → Forbrug). */
export function spendSummaryCard(state, today = new Date().toISOString().slice(0, 10)) {
  if (!bankBook.ready) return '';
  const model = sharedCostsModel(state, today, 'spendPeriod');
  const s = spendSummary(model);
  // The table always; the months folded below it (closed by default).
  const chart = summaryChart(s);
  return `<section class="card sc-card" id="spendSummary">
      <h2 class="card-title">Forbrug</h2>
      <p class="card-subtitle">Kr./md.${s.months.length ? ` · ${esc(span(s.months))}` : ''}</p>
      <div class="sc-toolbar">${periodPick('spendPeriod', model.period)}</div>
      ${summaryTable(s, state.household || {})}
      ${chart ? `<details class="tx-detail fo-months"><summary>Pr. måned</summary>${chart}</details>` : ''}
    </section>`;
}

/** Market value in DKK of the Demant employee shares (EquatePlus holdings). */
function demantValue(state) {
  return (state.holdings || []).filter((h) => h.platform === 'EquatePlus').reduce((t, h) => t + (computeHoldingMetrics(h, 'DKK').marketValue || 0), 0);
}

/** Feriekasse (holidayFund): the Demant shares as holiday money against this year's holidays, kr, 50/50. */
export function holidayFundCard(state, today = new Date().toISOString().slice(0, 10)) {
  if (!bankBook.ready) return '';
  const model = sharedCostsModel(state, today, 'spendPeriod');
  const f = holidayFund({ items: model.items, demantValue: demantValue(state), today });
  const labels = {
    demant: '<button type="button" class="fo-name" data-tab="investments" data-investments-view="equateplus">Demant-aktier (før skat)<span aria-hidden="true">›</span></button>',
    spent: `<button type="button" class="fo-name" data-tab="spending" data-spending-view="private">Ferie brugt ${esc(f.year)}<span aria-hidden="true">›</span></button>`,
    left: 'Tilbage',
  };
  const row = (r) =>
    `<tr class="${r.id === 'left' ? 'sc-total' : 'sc-post sc-single'}"><th scope="row">${labels[r.id]}</th><td class="num">${kr(r.Janne)}</td><td class="num">${kr(r.Christian)}</td><td class="num">${kr(r.total)}</td></tr>`;
  return `<section class="card sc-card" id="holidayFund">
      <h2 class="card-title">Feriekasse</h2>
      <p class="card-subtitle">Kr. · ${esc(f.year)} til dato</p>
      <div class="table-wrap"><table class="tx-table sc-table fo-table">
        <thead><tr><th></th><th class="num">Janne</th><th class="num">Christian</th><th class="num">Total</th></tr></thead>
        <tbody>${f.rows.map(row).join('')}</tbody>
      </table></div>
    </section>`;
}
