// Tax tab, all tax in one place:
//  1. Taxation of shares: share income per person built up from its sources (Demant sales,
//     normal accounts, other share income) to the tax at 27/42%, with the one chart.
//  2. Aktiesparekonto: 17% of the year's gain.
//  3. Tax buffer: where the money for the tax comes from (current year only).

import { convertCurrency, formatCurrency } from './calculations.js';
import { tradeBook } from './tradeBook.js';
import { ASK_TAX, SHARE_TAX_LOW, SHARE_TAX_HIGH, bufferSuggestion, normalizeInvestPlan, planHoldings, planPeople } from './investmentPlan.js';
import { TAX_PEOPLE, askTaxYear, shareTaxYear, taxSummary, taxYears } from './taxes.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** An amount without the currency, which the card names once in its subtitle. */
const plain = (v, ccy, o) => formatCurrency(v, ccy, o).replace(/ [A-Z]{3}$/, '');
const todayIso = () => new Date().toISOString().slice(0, 10);
/**
 * Waterfall left to right, as the profit waterfall in the Saxo view: sources float from the
 * running total, totals are dark bars from zero. Labels wrap at the space onto two lines.
 * Totals show the exact amount, changes a rounded one. `mark` (optional): a dashed line at
 * { value, label }, e.g. where the 27% limit is used up.
 */
export function waterfall(steps, ccy, { mark = null } = {}) {
  const W = 340;
  const H = 230;
  const top = 24; // room for value labels
  const bottom = 34; // two lines of labels
  const vals = [...steps.flatMap((s) => [s.from, s.to]), ...(mark ? [mark.value] : [])];
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const y = (v) => top + ((max - v) / span) * (H - top - bottom);
  const slot = W / steps.length;
  const bw = Math.min(44, slot * 0.62);
  const short = (v, sign) => plain(Math.round(v), ccy, { compact: Math.abs(v) >= 10000, showSign: sign });
  const body = steps
    .map((s, i) => {
      const x = i * slot + (slot - bw) / 2;
      const cx = (x + bw / 2).toFixed(1);
      const y1 = Math.min(y(s.from), y(s.to));
      const h = Math.max(2, Math.abs(y(s.from) - y(s.to)));
      const delta = s.to - s.from;
      const cls = s.cls || (s.kind === 'total' ? 'tb-wf-total' : delta < 0 ? 'tb-wf-down' : 'tb-wf-up');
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
        <text class="tb-wf-value tx-wf-value" x="${cx}" y="${labelY.toFixed(1)}">${esc(s.kind === 'total' ? plain(Math.round(value), ccy) : short(value, true))}</text>
        <text class="tb-wf-label tx-wf-label${s.kind === 'total' ? ' tx-wf-strong' : ''}" x="${cx}" y="${H - bottom + 16}">${label}</text>`;
    })
    .join('');
  // The mark's label goes above the line in the first column with no bar near it.
  const markLabel = () => {
    const pad = span * 0.1;
    const i = steps.findIndex((s) => mark.value < Math.min(s.from, s.to) - pad || mark.value > Math.max(s.from, s.to) + pad);
    const cx = i < 0 ? W / 2 : i * slot + slot / 2;
    return `<text class="tx-wf-mark-label" x="${cx.toFixed(1)}" y="${(y(mark.value) - 5).toFixed(1)}">${esc(mark.label)}</text>`;
  };
  return `
    <svg class="tb-wf" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(steps.map((s) => `${s.label} ${formatCurrency(s.kind === 'total' ? s.to : s.to - s.from, ccy)}`).join(', '))}">
      <line class="esp-chart-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" />
      ${mark ? `<line class="tx-wf-mark" x1="0" x2="${W}" y1="${y(mark.value).toFixed(1)}" y2="${y(mark.value).toFixed(1)}" />` : ''}
      ${body}
      ${mark ? markLabel() : ''}
    </svg>`;
}

/** The rate band(s) a piece of share income was taxed in, from its tax and amount. */
function rateLabel(amount, tax) {
  if (Math.abs(amount) < 0.5) return '';
  const r = (tax / amount) * 100;
  if (Math.abs(r - SHARE_TAX_LOW) < 0.05) return `${SHARE_TAX_LOW}%`;
  if (Math.abs(r - SHARE_TAX_HIGH) < 0.05) return `${SHARE_TAX_HIGH}%`;
  return `${SHARE_TAX_LOW}/${SHARE_TAX_HIGH}%`;
}

/**
 * Tax built up source by source: each piece of share income is taxed on top of the ones before
 * it, so it gets the rate that is left (27% while the limit lasts, then 42%). The pieces add up
 * to the year's tax.
 */
function personBlock(p, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const money = (v, o) => esc(plain(Math.round(dkk(v)), ccy, o));
  const line = (cls, label, sub, amount, tax, id = null) =>
    `<tr class="${cls}"><td>${esc(label)}${
      id ? ` <button type="button" class="icon-btn danger" data-share-income-delete="${esc(id)}" aria-label="Delete ${esc(label)}">×</button>` : ''
    }${sub ? `<span>${esc(sub)}</span>` : ''}</td><td class="num">${money(amount, { showSign: true })}</td><td class="num">${money(tax)}<span>${esc(rateLabel(amount, tax))}</span></td></tr>`;
  const rows = p.sources
    .map((s) => line('tx-source', s.label, s.platform || '', s.amount, s.tax) + s.rows.map((r) => line('tx-sub', r.label, r.sub, r.amount, r.tax, r.id)).join(''))
    .join('');
  const effective = p.total > 0 ? (p.tax / p.total) * 100 : 0;
  return `
    <h3 class="tb-limit-owner">${esc(p.owner)}</h3>
    <table class="tb-limit tx-table">
      <thead><tr><td></td><td class="num">Share income</td><td class="num">Tax</td></tr></thead>
      <tbody>${rows}</tbody>
      <tfoot>
        <tr><td>Total</td><td class="num">${money(p.total, { showSign: true })}</td><td class="num"><strong>${money(p.tax)}</strong>${p.total > 0 ? `<span>${effective.toFixed(1)}% on average</span>` : ''}</td></tr>
        <tr><td colspan="3" class="tx-limit-line">${p.high ? `27% on the first ${money(p.threshold)} (the limit), 42% on the remaining ${money(p.total - p.threshold)}` : `27% on all of it; the limit is ${money(p.threshold)}`}</td></tr>
      </tfoot>
    </table>`;
}

/**
 * The one chart of the card: the tax built up to the total. One person: a bar per piece of
 * share income when they fit a phone, else per source. More people: a bar per person and source,
 * each taxed within that person's own limit.
 */
function taxChart(people, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const one = people.length === 1;
  const name = (p, label) => (one ? label : `${p.owner} ${label}`);
  // A bar per Demant sale or other income, one per account; per source if that is too many.
  const detailed = people.flatMap((p) =>
    p.sources.flatMap((s) => (s.platform ? [{ label: name(p, s.label), tax: s.tax }] : s.rows.map((r) => ({ label: name(p, r.bar), tax: r.tax }))))
  );
  const bars = detailed.length <= 6 ? detailed : people.flatMap((p) => p.sources.map((s) => ({ label: name(p, s.label), tax: s.tax })));
  const steps = [];
  let acc = 0;
  for (const b of bars) {
    steps.push({ label: b.label, kind: 'change', from: dkk(acc), to: dkk(acc + b.tax), cls: b.tax >= 0 ? 'tb-wf-down' : 'tb-wf-up' });
    acc += b.tax;
  }
  steps.push({ label: acc < 0 ? 'Tax value' : 'Tax', kind: 'total', from: 0, to: dkk(acc) });
  // One person over the limit: mark the tax at which the 27% limit is used up; above it, 42%.
  const p = people[0];
  const mark = one && p.total > p.threshold ? { value: dkk((p.threshold * SHARE_TAX_LOW) / 100), label: `${SHARE_TAX_LOW}% limit used` } : null;
  return waterfall(steps, ccy, { mark });
}

const ownerOf = (state) => (state.filters && state.filters.owner) || 'ALL';
const shownPeople = (state) => TAX_PEOPLE.filter((o) => ownerOf(state) === 'ALL' || ownerOf(state) === o);

/** The form for share income the app does not see by itself (another bank, an old fund, ...). */
function shareIncomeForm() {
  if (!tradeBook.shareIncomeReady) return '';
  return `<details class="esp-details">
      <summary>Add other share income</summary>
      <form class="tb-limit-form" data-share-income-form>
        <div class="form-field"><label>Person</label><select name="owner">${TAX_PEOPLE.map((o) => `<option>${esc(o)}</option>`).join('')}</select></div>
        <div class="form-field"><label>Date</label><input name="date" type="date" required value="${esc(todayIso())}" /></div>
        <div class="form-field"><label>What</label><input name="source" required placeholder="e.g. Sale at Nordnet, dividend" /></div>
        <div class="form-field"><label>Amount (loss as minus)</label><input name="amount" type="number" step="0.01" required inputmode="decimal" /></div>
        <button type="submit" class="btn btn-primary btn-sm">Add</button>
      </form>
    </details>`;
}

/** Card: taxation of shares for the chosen year, with the one chart. */
function sharesCard(state, year, years, estimated, ccy) {
  const owner = ownerOf(state);
  const people = shareTaxYear(state, year).filter((p) => shownPeople(state).includes(p.owner) && p.sources.length);
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">Taxation of shares</h1>
          <p class="card-subtitle">Tax on share income per person, built up source by source · ${esc(ccy)}</p>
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
          ? taxChart(people, ccy) + people.map((p) => personBlock(p, ccy)).join('')
          : `<p class="esp-empty">No share income${owner !== 'ALL' ? ` for ${esc(owner)}` : ''} in ${year}.</p>`
      }
      <p class="tb-note">Each source is taxed on top of the ones before it: 27% up to the limit, 42% above. Shares are taxed when sold, ETFs and funds every year on their change in value.${
        estimated ? ' Estimated: the year is not over, so ETFs are at the latest prices.' : ''
      }</p>
      ${shareIncomeForm()}
    </section>`;
}

/** Card: aktiesparekonto, 17% of the year's gain. */
function askCard(state, year, estimated, ccy) {
  const money = (v, o) => esc(plain(Math.round(convertCurrency(v, 'DKK', ccy)), ccy, o));
  const people = askTaxYear(state, year).filter((p) => shownPeople(state).includes(p.owner) && p.accounts.length);
  if (!people.length) return '';
  const body = people
    .map(
      (p) => `
      <h3 class="tb-limit-owner">${esc(p.owner)}</h3>
      <table class="tb-limit tx-table">
        <thead><tr><td></td><td class="num">Gain</td><td class="num">Tax</td></tr></thead>
        <tbody>${p.accounts
          .map((a) => `<tr class="tx-sub"><td>${esc(a.name)}<span>${esc(a.platform)}</span></td><td class="num">${money(a.gain, { showSign: true })}</td><td class="num"></td></tr>`)
          .join('')}</tbody>
        <tfoot><tr><td>Total</td><td class="num">${money(p.gain, { showSign: true })}</td><td class="num"><strong>${money(p.tax)}</strong><span>${
          p.gain < 0 ? 'loss carried forward' : `${ASK_TAX}%`
        }</span></td></tr></tfoot>
      </table>`
    )
    .join('');
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Aktiesparekonto ${year}</h2>
          <p class="card-subtitle">${ASK_TAX}% of the year's gain, sold or not · ${esc(ccy)}</p>
        </div>
        ${estimated ? '<span class="status-badge tx-estimated">Estimated</span>' : '<span class="status-badge executed">Final</span>'}
      </div>
      ${body}
      <p class="tb-note">The bank takes the tax from the account early the year after. A loss is carried forward against later gains.</p>
    </section>`;
}

/** Card: where the money for this year's tax comes from (an ETF outside the ASK, ASK cash). */
function bufferCard(state, year, ccy) {
  const money = (v) => esc(plain(Math.round(convertCurrency(v, 'DKK', ccy)), ccy));
  const settings = normalizeInvestPlan(state.investPlan);
  const people = planPeople(settings);
  const prepaid = Object.fromEntries(people.map((p) => [p.owner, p.prepaid]));
  const tax = taxSummary(state, year, { prepaid });
  const rows = planHoldings(state.holdings || [], 'DKK');
  const buffer = bufferSuggestion({ rows, tax, askCash: Object.fromEntries(people.map((p) => [p.owner, p.askCash])) }).filter((b) => shownPeople(state).includes(b.owner));
  if (!buffer.length) return '';
  return `
    <section class="card">
      <h2 class="card-title">Tax buffer</h2>
      <p class="card-subtitle">Keep the money for the tax in an ETF outside the ASK: it is taxed every year already, so selling it adds no tax · ${esc(ccy)}</p>
      <ul class="esp-activity">
        ${buffer
          .map(
            (b) => `<li><div><strong>${esc(b.owner)}: ${money(b.personalOwed)}</strong><span>${
              b.etf ? `Sell from ${esc(b.etf.name)} (${money(b.etf.value)}) when the tax is due` : 'Buy a broad ETF outside the ASK, e.g. an MSCI World ETF, and build it up'
            }</span>${b.shortfall > 0 ? `<span class="neg">Short ${money(b.shortfall)}: put part of the monthly money here</span>` : ''}${
              b.askCashShort > 0 ? `<span class="neg">ASK: keep ${money(b.askTax)} in cash for the tax (short ${money(b.askCashShort)})</span>` : ''
            }</div><div class="esp-activity-right"><strong class="${b.covered && !b.askCashShort ? 'pos' : 'neg'}">${b.covered && !b.askCashShort ? 'Covered' : 'Top up'}</strong></div></li>`
          )
          .join('')}
      </ul>
    </section>`;
}

export function renderTaxView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const now = new Date();
  const years = taxYears(state, now);
  const year = years.includes(Number(state.taxYear)) ? Number(state.taxYear) : now.getFullYear();
  const estimated = year >= now.getFullYear();
  container.innerHTML = `<div class="hh-subview">${sharesCard(state, year, years, estimated, ccy)}${askCard(state, year, estimated, ccy)}${
    year === now.getFullYear() ? bufferCard(state, year, ccy) : ''
  }</div>`;
}
