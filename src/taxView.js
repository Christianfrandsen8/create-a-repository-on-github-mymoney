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
 * Waterfall left to right, as the profit waterfall in the Saxo view: sources float from the
 * running total, totals are dark bars from zero. Labels wrap at the space onto two lines.
 */
function waterfall(steps, ccy) {
  const W = 340;
  const H = 230;
  const top = 24; // room for value labels
  const bottom = 34; // two lines of labels
  const vals = steps.flatMap((s) => [s.from, s.to]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const y = (v) => top + ((max - v) / span) * (H - top - bottom);
  const slot = W / steps.length;
  const bw = Math.min(44, slot * 0.62);
  const short = (v, sign) => formatCurrency(Math.round(v), ccy, { compact: Math.abs(v) >= 10000, showSign: sign });
  const body = steps
    .map((s, i) => {
      const x = i * slot + (slot - bw) / 2;
      const cx = (x + bw / 2).toFixed(1);
      const y1 = Math.min(y(s.from), y(s.to));
      const h = Math.max(2, Math.abs(y(s.from) - y(s.to)));
      const delta = s.to - s.from;
      const cls = s.kind === 'total' ? 'tb-wf-total' : delta < 0 ? 'tb-wf-down' : 'tb-wf-up';
      const value = s.kind === 'total' ? s.to : delta;
      const up = s.kind === 'total' ? s.to >= 0 : delta >= 0;
      const labelY = up ? y1 - 6 : y1 + h + 14;
      const next = steps[i + 1];
      const link = next
        ? `<line class="tb-wf-link" x1="${(x + bw).toFixed(1)}" x2="${((i + 1) * slot + (slot - bw) / 2).toFixed(1)}" y1="${y(s.to).toFixed(1)}" y2="${y(s.to).toFixed(1)}" />`
        : '';
      const words = s.label.split(' ');
      const lines = words.length > 1 ? [words[0], words.slice(1).join(' ')] : words;
      const label = lines.map((l, j) => `<tspan x="${cx}" dy="${j ? 13 : 0}">${esc(l)}</tspan>`).join('');
      return `
        <rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4"><title>${esc(s.label)} ${esc(formatCurrency(value, ccy, { showSign: s.kind !== 'total' }))}</title></rect>
        ${link}
        <text class="tb-wf-value tx-wf-value" x="${cx}" y="${labelY.toFixed(1)}">${esc(short(value, s.kind !== 'total'))}</text>
        <text class="tb-wf-label tx-wf-label${s.kind === 'total' ? ' tx-wf-strong' : ''}" x="${cx}" y="${H - bottom + 16}">${label}</text>`;
    })
    .join('');
  return `
    <svg class="tb-wf" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(steps.map((s) => `${s.label} ${formatCurrency(s.kind === 'total' ? s.to : s.to - s.from, ccy)}`).join(', '))}">
      <line class="esp-chart-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" />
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
