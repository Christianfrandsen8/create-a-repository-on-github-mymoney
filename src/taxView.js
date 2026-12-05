// Tax tab, all tax in one place, for the tax year chosen at the top:
//  1. Tax <year>: what each person pays, once a year after the year ends, with the tab's one
//     chart: all the tax built up source by source (shares, then the aktiesparekonto).
//  2. Taxation of shares: share income per source (Demant sales, normal accounts, other share
//     income) and the tax on it at 27/42%.
//  3. Aktiesparekonto: 17% of the year's gain.
//  4. Tax buffer: where the money for the tax comes from (current year only).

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

/** An amount without the currency (each card names it once in its subtitle), with a real minus sign. */
const plain = (v, ccy, o) => formatCurrency(v, ccy, o).replace(/ [A-Z]{3}$/, '').replace(/^-/, '−');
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
 * One person's share income and tax per source (each source taxed on top of the ones before it,
 * so it gets the rate that is left), the detail behind a tap.
 */
function personBlock(p, ccy, showName) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const money = (v, o) => esc(plain(Math.round(dkk(v)), ccy, o));
  const sources = p.sources
    .map(
      (s) =>
        `<tr class="tx-source"><td>${esc(s.label)}<span>${esc(s.platform || s.note || '')}</span></td><td class="num">${money(s.amount, { showSign: true })}</td><td class="num">${money(s.tax)}<span>${esc(rateLabel(s.amount, s.tax))}</span></td></tr>`
    )
    .join('');
  const detail = p.sources
    .flatMap((s) =>
      s.rows.map(
        (r) =>
          `<tr class="tx-sub"><td>${esc(r.label)}${
            r.id ? ` <button type="button" class="icon-btn danger" data-share-income-delete="${esc(r.id)}" aria-label="Delete ${esc(r.label)}">×</button>` : ''
          }<span>${esc([s.platform ? s.label : '', r.sub].filter(Boolean).join(' · '))}</span></td><td class="num">${money(r.amount, { showSign: true })}</td><td class="num">${money(r.tax)}</td></tr>`
      )
    )
    .join('');
  const effective = p.total > 0 ? (p.tax / p.total) * 100 : 0;
  return `
    ${showName ? `<h3 class="tb-limit-owner">${esc(p.owner)}</h3>` : ''}
    <table class="tb-limit tx-table">
      <thead><tr><td></td><td class="num">Share income</td><td class="num">Tax</td></tr></thead>
      <tbody>${sources}</tbody>
      <tfoot>
        <tr><td>Total</td><td class="num">${money(p.total, { showSign: true })}</td><td class="num"><strong>${money(p.tax)}</strong>${p.total > 0 ? `<span>${effective.toFixed(1)}% on average</span>` : ''}</td></tr>
      </tfoot>
    </table>
    <details class="esp-details tx-detail">
      <summary>Each sale and account line</summary>
      <table class="tb-limit tx-table"><tbody>${detail}</tbody></table>
    </details>`;
}

/**
 * The one chart of the card: the tax built up to the total. One person: a bar per piece of
 * share income when they fit a phone, else per source. More people: a bar per person and source,
 * each taxed within that person's own limit.
 */
function taxChart(people, askPeople, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const owners = [...new Set([...people, ...askPeople].map((p) => p.owner))];
  const one = owners.length === 1;
  const name = (owner, label) => (one ? label : `${owner} ${label}`);
  const ask = (owner, detailed) =>
    askPeople
      .filter((a) => a.owner === owner)
      .flatMap((a) => (detailed ? a.accounts.map((x) => ({ gain: x.gain, label: a.accounts.length > 1 ? x.name : 'Aktiespare- konto' })) : [{ gain: a.gain, label: 'Aktiespare- konto' }]))
      .map((x) => ({ label: name(owner, x.label), tax: (Math.max(0, x.gain) * ASK_TAX) / 100 }));
  const shares = (owner) => people.find((p) => p.owner === owner);
  // Per person: a bar per Demant sale or other income and one per account, then the
  // aktiesparekonto; per source if that is too many bars for a phone.
  const detailed = owners.flatMap((o) => [
    ...(shares(o)?.sources || []).flatMap((s) => (s.platform ? [{ label: name(o, s.label), tax: s.tax }] : s.rows.map((r) => ({ label: name(o, r.bar), tax: r.tax })))),
    ...ask(o, true),
  ]);
  const bars =
    detailed.length <= 6
      ? detailed
      : owners.flatMap((o) => [...(shares(o)?.sources || []).map((s) => ({ label: name(o, s.label), tax: s.tax })), ...ask(o, false)]);
  const steps = [];
  let acc = 0;
  for (const b of bars) {
    steps.push({ label: b.label, kind: 'change', from: dkk(acc), to: dkk(acc + b.tax), cls: b.tax >= 0 ? 'tb-wf-down' : 'tb-wf-up' });
    acc += b.tax;
  }
  // The total as the table under the chart has it: each person's share tax and ASK tax rounded.
  const total = owners.reduce((t, o) => t + Math.round(shares(o)?.tax || 0) + askPeople.filter((x) => x.owner === o).reduce((u, x) => u + Math.round(x.tax), 0), 0);
  steps.push({ label: total < 0 ? 'Tax value' : 'Tax', kind: 'total', from: 0, to: dkk(total) });
  // One person over the limit: mark the tax at which the 27% limit is used up (the share
  // bars come first); above it, share income is taxed at 42%.
  const p = one ? shares(owners[0]) : null;
  const mark = p && p.total > p.threshold ? { value: dkk((p.threshold * SHARE_TAX_LOW) / 100), label: `${SHARE_TAX_LOW}% limit used` } : null;
  return waterfall(steps, ccy, { mark });
}

const ownerOf = (state) => (state.filters && state.filters.owner) || 'ALL';
const shownPeople = (state) => TAX_PEOPLE.filter((o) => ownerOf(state) === 'ALL' || ownerOf(state) === o);
const badge = (estimated) =>
  estimated ? '<span class="status-badge tx-estimated">Estimated</span>' : '<span class="status-badge executed">Final</span>';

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

/** Card: the year's tax per person and when it is paid (once a year, after the year ends). */
function summaryCard(state, year, estimated, ccy) {
  const money = (v, o) => esc(plain(Math.round(convertCurrency(v, 'DKK', ccy)), ccy, o));
  const people = taxSummary(state, year).filter((t) => shownPeople(state).includes(t.owner) && (t.total || t.shareIncome || t.askGain));
  if (!people.length) return '';
  const many = people.length > 1;
  const blocks = people
    .map(
      (t) => `
      ${many ? `<h3 class="tb-limit-owner">${esc(t.owner)}</h3>` : ''}
      <table class="tb-limit tx-table">
        <tbody>
          <tr><td>Shares<span>27/42%, with the tax return in spring ${year + 1}</span></td><td class="num">${money(t.shareTax)}</td></tr>
          <tr><td>Aktiesparekonto<span>17%, the bank takes it from the account early ${year + 1}</span></td><td class="num">${money(t.askTax)}</td></tr>
        </tbody>
        <tfoot><tr><td>${many ? `${esc(t.owner)} in all` : 'In all'}</td><td class="num"><strong>${money(t.shareTax + t.askTax)}</strong></td></tr></tfoot>
      </table>
      ${Math.abs(t.interest) >= 100 ? `<p class="tb-note">Interest ${money(t.interest)} is capital income, taxed with the rest of ${esc(t.owner)}'s income: not counted here.</p>` : ''}`
    )
    .join('');
  const all = people.reduce((x, t) => x + t.shareTax + t.askTax, 0);
  const shown = shownPeople(state);
  const chart = taxChart(
    shareTaxYear(state, year).filter((p) => shown.includes(p.owner) && p.sources.length),
    askTaxYear(state, year).filter((p) => shown.includes(p.owner) && p.accounts.length),
    ccy
  );
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">Tax ${year}${many ? `: ${money(all)}` : ''}</h1>
          <p class="card-subtitle">${many ? 'Per person, paid' : `${esc(people[0].owner)}, paid`} once a year after the year ends · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      ${chart}
      ${blocks}
    </section>`;
}

/** Card: taxation of shares for the chosen year. */
function sharesCard(state, year, estimated, ccy) {
  const owner = ownerOf(state);
  const people = shareTaxYear(state, year).filter((p) => shownPeople(state).includes(p.owner) && p.sources.length);
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Taxation of shares</h2>
          <p class="card-subtitle">${people.length === 1 ? `${esc(people[0].owner)}, built up` : 'Built up'} source by source · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      ${
        people.length
          ? people.map((p) => personBlock(p, ccy, people.length > 1)).join('')
          : `<p class="esp-empty">No share income${owner !== 'ALL' ? ` for ${esc(owner)}` : ''} in ${year}.</p>`
      }
      <p class="tb-note">Each source is taxed on top of the ones before it: 27% up to the limit (${esc(plain(people[0]?.threshold || 0, ccy))}), 42% above. Shares count when sold, ETFs every year on their change in value${
        estimated ? ', at the latest prices until the year ends' : ''
      }.</p>
      ${shareIncomeForm()}
    </section>`;
}

/** Card: aktiesparekonto, 17% of the year's gain: one line per account. */
function askCard(state, year, estimated, ccy) {
  const money = (v, o) => esc(plain(Math.round(convertCurrency(v, 'DKK', ccy)), ccy, o));
  const people = askTaxYear(state, year).filter((p) => shownPeople(state).includes(p.owner) && p.accounts.length);
  if (!people.length) return '';
  const many = people.length > 1;
  const rows = people
    .flatMap((p) =>
      p.accounts.map(
        (a) =>
          `<tr><td>${esc(many ? `${p.owner} · ${a.name}` : a.name)}<span>${esc(a.platform)}</span></td><td class="num">${money(a.gain, { showSign: true })}</td><td class="num"><strong>${money(
            (Math.max(0, a.gain) * ASK_TAX) / 100
          )}</strong><span>${a.gain < 0 ? 'loss carried forward' : `${ASK_TAX}%`}</span></td></tr>`
      )
    )
    .join('');
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Aktiesparekonto</h2>
          <p class="card-subtitle">${ASK_TAX}% of the year's gain, sold or not · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      <table class="tb-limit tx-table">
        <thead><tr><td></td><td class="num">Gain</td><td class="num">Tax</td></tr></thead>
        <tbody>${rows}</tbody>
      </table>
      <p class="tb-note">A loss is carried forward against later gains.</p>
    </section>`;
}

/** Card: where the money for this year's tax comes from (an ETF outside the ASK, ASK cash). */
function bufferCard(state, year, ccy) {
  const money = (v) => esc(plain(Math.round(convertCurrency(v, 'DKK', ccy)), ccy));
  const people = planPeople(normalizeInvestPlan(state.investPlan));
  const tax = taxSummary(state, year);
  const rows = planHoldings(state.holdings || [], 'DKK');
  const buffer = bufferSuggestion({ rows, tax, askCash: Object.fromEntries(people.map((p) => [p.owner, p.askCash])) }).filter((b) => shownPeople(state).includes(b.owner));
  if (!buffer.length) return '';
  return `
    <section class="card">
      <h2 class="card-title">Tax buffer</h2>
      <p class="card-subtitle">Keep the money for the tax in an ETF outside the ASK: it is taxed every year already, so selling it adds no tax · ${esc(ccy)}</p>
      <ul class="esp-activity tx-buffer">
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
  const yearNav = `<nav class="hh-tabs tx-years" aria-label="Tax year">${years
    .map((y) => `<button type="button" class="filter-pill ${y === year ? 'active' : ''}" data-subview="tax:${y}" aria-pressed="${y === year}">${y}</button>`)
    .join('')}</nav>`;
  container.innerHTML = `${yearNav}<div class="hh-subview">${summaryCard(state, year, estimated, ccy)}${sharesCard(state, year, estimated, ccy)}${askCard(
    state,
    year,
    estimated,
    ccy
  )}${year === now.getFullYear() ? bufferCard(state, year, ccy) : ''}</div>`;
}
