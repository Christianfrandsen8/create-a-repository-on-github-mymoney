// Tax tab. First card: taxation of shares, the share income of each person built up from its
// sources (Demant sales, other share income, normal accounts) down to the tax at 27/42%.

import { convertCurrency, formatCurrency } from './calculations.js';
import { tradeBook } from './tradeBook.js';
import { depotShareIncome, shareTaxSteps } from './positions.js';
import { SHARE_TAX_HIGH, SHARE_TAX_LOW, taxYear } from './investmentPlan.js';
import { otherShareIncome } from './householdViews.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const PEOPLE = ['Janne', 'Christian'];
const todayIso = () => new Date().toISOString().slice(0, 10);
const fmtDate = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
const yearOf = (d) => Number(String(d || '').slice(0, 4)) || null;

/** Years with any share income source, and the current year; newest first. */
export function taxYears(state, now = new Date()) {
  const years = new Set([now.getFullYear()]);
  for (const r of tradeBook.rows) if (r.account_type === 'depot' && yearOf(r.trade_date)) years.add(yearOf(r.trade_date));
  for (const e of otherShareIncome(state)) if (yearOf(e.date)) years.add(yearOf(e.date));
  return [...years].sort((a, b) => b - a);
}

/**
 * One person's share income in a year, by source, and the tax on it.
 * Returns { owner, sources: [{ label, amount, rows: [{ label, sub, amount }] }], total, threshold, low, high, tax, net }.
 */
function personYear(owner, year, entries, depots) {
  const sources = [];
  const mine = entries.filter((e) => e.owner === owner && yearOf(e.date) === year);
  const demant = mine.filter((e) => e.auto);
  const other = mine.filter((e) => !e.auto);
  const sum = (list) => list.reduce((t, x) => t + x.amount, 0);
  if (demant.length) {
    sources.push({ label: 'Demant', amount: sum(demant), rows: demant.map((e) => ({ label: 'Demant sale', sub: fmtDate(e.date), amount: e.amount })) });
  }
  for (const a of depots.filter((d) => d.owner === owner)) {
    const rows = [
      { label: 'Shares sold', sub: 'gain or loss on sale', amount: a.sold },
      { label: 'ETFs and funds', sub: 'change in value over the year', amount: a.etfs },
      { label: 'Dividends', sub: '', amount: a.dividends },
    ].filter((r) => Math.abs(r.amount) >= 0.5);
    if (rows.length) sources.push({ label: a.name, platform: a.platform, amount: a.total, rows });
  }
  if (other.length) {
    sources.push({ label: 'Other', amount: sum(other), rows: other.map((e) => ({ label: e.source, sub: fmtDate(e.date), amount: e.amount })) });
  }
  const total = sum(sources);
  const { threshold } = taxYear(year);
  return { owner, sources, total, threshold, ...shareTaxSteps(total, threshold, { lowPct: SHARE_TAX_LOW, highPct: SHARE_TAX_HIGH }) };
}

/**
 * Horizontal waterfall, one row per step, so long source names fit a phone:
 * sources float from the running total, totals are dark bars from zero.
 */
function waterfall(steps, ccy) {
  const W = 340;
  const row = 30;
  const labelW = 104;
  const valueW = 74;
  const x0 = labelW + 4;
  const x1 = W - valueW - 6;
  const H = steps.length * row + 4;
  const vals = steps.flatMap((s) => [s.from, s.to]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const x = (v) => x0 + ((v - min) / span) * (x1 - x0);
  const bh = 18;
  const short = (v, sign) => formatCurrency(Math.round(v), ccy, { compact: Math.abs(v) >= 100000, showSign: sign });
  const body = steps
    .map((s, i) => {
      const yTop = i * row + (row - bh) / 2;
      const left = Math.min(x(s.from), x(s.to));
      const w = Math.max(2, Math.abs(x(s.to) - x(s.from)));
      const delta = s.to - s.from;
      const cls = s.kind === 'total' ? 'tb-wf-total' : delta < 0 ? 'tb-wf-down' : 'tb-wf-up';
      const value = s.kind === 'total' ? s.to : delta;
      const next = steps[i + 1];
      const link = next
        ? `<line class="tb-wf-link" x1="${x(s.to).toFixed(1)}" x2="${x(s.to).toFixed(1)}" y1="${(yTop + bh).toFixed(1)}" y2="${((i + 1) * row + (row - bh) / 2).toFixed(1)}" />`
        : '';
      return `
        <text class="tx-wf-label${s.kind === 'total' ? ' tx-wf-strong' : ''}" x="0" y="${(yTop + bh / 2 + 4).toFixed(1)}">${esc(s.label)}</text>
        <rect class="${cls}" x="${left.toFixed(1)}" y="${yTop.toFixed(1)}" width="${w.toFixed(1)}" height="${bh}" rx="4"><title>${esc(s.label)} ${esc(formatCurrency(value, ccy, { showSign: s.kind !== 'total' }))}</title></rect>
        ${link}
        <text class="tx-wf-value${s.kind === 'total' ? ' tx-wf-strong' : ''}" x="${W}" y="${(yTop + bh / 2 + 4).toFixed(1)}">${esc(short(value, s.kind !== 'total'))}</text>`;
    })
    .join('');
  const zero = x(0).toFixed(1);
  return `
    <svg class="tb-wf tx-wf" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(steps.map((s) => `${s.label} ${formatCurrency(s.kind === 'total' ? s.to : s.to - s.from, ccy)}`).join(', '))}">
      <line class="esp-chart-zero" x1="${zero}" x2="${zero}" y1="0" y2="${H}" />
      ${body}
    </svg>`;
}

function personBlock(p, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const money = (v, o) => esc(formatCurrency(Math.round(dkk(v)), ccy, o));
  const steps = [];
  let run = 0;
  for (const s of p.sources) {
    steps.push({ label: s.label, kind: 'change', from: dkk(run), to: dkk(run + s.amount) });
    run += s.amount;
  }
  steps.push({ label: 'Share income', kind: 'total', from: 0, to: dkk(p.total) });
  steps.push({ label: p.total < 0 ? 'Tax value 27%' : 'Tax 27%', kind: 'change', from: dkk(p.total), to: dkk(p.total - p.low) });
  if (p.high) steps.push({ label: 'Tax 42%', kind: 'change', from: dkk(p.total - p.low), to: dkk(p.net) });
  steps.push({ label: 'After tax', kind: 'total', from: 0, to: dkk(p.net) });
  const rows = p.sources
    .map(
      (s) => `
        <tr class="tx-source"><td>${esc(s.label)}${s.platform ? `<span>${esc(s.platform)}</span>` : ''}</td><td class="num">${money(s.amount, { showSign: true })}</td></tr>
        ${s.rows.map((r) => `<tr class="tx-sub"><td>${esc(r.label)}${r.sub ? `<span>${esc(r.sub)}</span>` : ''}</td><td class="num">${money(r.amount, { showSign: true })}</td></tr>`).join('')}`
    )
    .join('');
  const within = Math.min(Math.max(p.total, 0), p.threshold);
  return `
    <h3 class="tb-limit-owner">${esc(p.owner)}</h3>
    ${waterfall(steps, ccy)}
    <table class="tb-limit tx-table">
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td>Share income</td><td class="num"><strong>${money(p.total, { showSign: true })}</strong></td></tr>
        <tr><td>27%${p.total > 0 ? ` on ${money(within)}` : ''}<span>${p.total > p.threshold ? 'the limit' : `limit ${money(p.threshold)}`}</span></td><td class="num">${money(-p.low, { showSign: true })}</td></tr>
        ${p.high ? `<tr><td>42% on ${money(p.total - p.threshold)}<span>above the limit</span></td><td class="num">${money(-p.high, { showSign: true })}</td></tr>` : ''}
        <tr><td>${p.tax < 0 ? 'Tax value' : 'Tax'}</td><td class="num"><strong>${money(Math.abs(p.tax))}</strong></td></tr>
      </tfoot>
    </table>`;
}

/** Card: taxation of shares for the chosen year, one waterfall per person. */
function sharesCard(state, year, ccy) {
  const now = new Date();
  const estimated = year >= now.getFullYear();
  const owner = (state.filters && state.filters.owner) || 'ALL';
  const entries = otherShareIncome(state);
  const depots = depotShareIncome(tradeBook.rows, year, { history: tradeBook.history, today: todayIso() });
  const people = PEOPLE.filter((o) => owner === 'ALL' || owner === o)
    .map((o) => personYear(o, year, entries, depots))
    .filter((p) => p.sources.length);
  const years = taxYears(state, now);
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">Taxation of shares</h1>
          <p class="card-subtitle">Share income per person: 27% up to the limit, 42% above</p>
        </div>
        ${estimated ? '<span class="status-badge tx-estimated">Estimated</span>' : '<span class="status-badge executed">Final</span>'}
      </div>
      <nav class="hh-tabs tx-years" aria-label="Tax year">
        ${years
          .map((y) => `<button type="button" class="filter-pill ${y === year ? 'active' : ''}" data-subview="tax:${y}" aria-pressed="${y === year}">${y}</button>`)
          .join('')}
      </nav>
      ${
        people.length
          ? people.map((p) => personBlock(p, ccy)).join('')
          : `<p class="esp-empty">No share income${owner !== 'ALL' ? ` for ${esc(owner)}` : ''} in ${year}.</p>`
      }
      <p class="tb-note">Shares are taxed when sold, ETFs and funds every year on their change in value. Aktiesparekonto is taxed on its own (17%).${
        estimated ? ' Estimated: the year is not over, so ETFs are at the latest prices.' : ''
      }</p>
    </section>`;
}

export function renderTaxView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const years = taxYears(state);
  const year = years.includes(Number(state.taxYear)) ? Number(state.taxYear) : new Date().getFullYear();
  container.innerHTML = `<div class="hh-subview">${sharesCard(state, year, ccy)}</div>`;
}
