// Tax tab, all tax in one place, for the tax year chosen at the top:
//  1. Taxation of shares: the tab's one chart, building the tax up source by source (Demant
//     sales, normal accounts, other share income at 27/42%, then the aktiesparekonto at 17% as
//     its own bar), and per person a table of the same. Paid once a year after the year ends.
//  2. Rental income (Airbnb): deduction, 40% tax-free, the rest capital income, per person.
//  3. Udlejning (virksomhedsordning): the rentals under VSO, rubrik 111, 117, 149 against the
//     årsopgørelse (src/rentalTax.js), in Danish.
//  3b. Mortgage interest (rentefradrag).
//  4. Ejendomsskat (property tax, src/ejendomsskatView.js) for the tab's year and the person filter.
//  5. Tax buffer: where the money for the tax comes from (current year only).
//  0. For the current and coming years, first: the forskudsopgørelse, what to type in each of SKAT's
//     fields per person (src/forskud.js), in Danish.

import { convertCurrency, formatCurrency } from './calculations.js';
import { tradeBook } from './tradeBook.js';
import { ASK_TAX, SHARE_TAX_LOW, SHARE_TAX_HIGH, bufferSuggestion, normalizeInvestPlan, planHoldings, planPeople } from './investmentPlan.js';
import { TAX_PEOPLE, airbnbTax, rentalVso, askTaxYear, forskudsopgoerelse, mortgageDeductionYear, qubeTaxYear, shareTaxYear, taxSummary, taxYears } from './taxes.js';
import { forskudMatches } from './forskud.js';
import { VSO_WITHDRAWAL_RATE, vsoAfterTax, vsoMatches } from './rentalTax.js';
import { personStories } from './sharedCostsView.js';
import { CAPITAL_TAX_MAX, RENTAL_TAXFREE_SHARE } from './airbnb.js';
import { loanBook } from './loanBook.js';
import { ejendomsskatCard } from './ejendomsskatView.js';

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
 * { value, label }, e.g. where the 27% limit is used up. `format` (optional): (value, { total, sign })
 * → text, to write the amounts another way (e.g. Danish).
 */
export function waterfall(steps, ccy, { mark = null, format = null } = {}) {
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
  const short = (v, sign) => (format ? format(v, { total: false, sign }) : plain(Math.round(v), ccy, { compact: Math.abs(v) >= 10000, showSign: sign }));
  const whole = (v) => (format ? format(v, { total: true, sign: false }) : plain(Math.round(v), ccy));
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
        <text class="tb-wf-value tx-wf-value" x="${cx}" y="${labelY.toFixed(1)}">${esc(s.kind === 'total' ? whole(value) : short(value, true))}</text>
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
 * One person's tax on shares: share income per source (each taxed on top of the ones before it,
 * so it gets the rate that is left), then the aktiesparekonto on its own at 17%. `p` (shares)
 * or `a` (aktiesparekonto) may be missing. The detail behind a tap.
 */
function personBlock(p, a, ccy, showName, year) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const money = (v, o) => esc(plain(Math.round(dkk(v)), ccy, o));
  const sourcesList = p ? p.sources : [];
  const sources = sourcesList
    .map(
      (s) =>
        `<tr class="tx-source"><td>${esc(s.label)}<span>${esc(s.platform || s.note || '')}</span></td><td class="num">${money(s.amount, { showSign: true })}</td><td class="num">${money(s.tax)}<span>${esc(rateLabel(s.amount, s.tax))}</span></td></tr>`
    )
    .join('');
  const detail = sourcesList
    .flatMap((s) =>
      s.rows.map(
        (r) =>
          `<tr class="tx-sub"><td>${esc(r.label)}${
            r.id ? ` <button type="button" class="icon-btn danger" data-share-income-delete="${esc(r.id)}" aria-label="Delete ${esc(r.label)}">×</button>` : ''
          }<span>${esc([s.platform ? s.label : '', r.sub].filter(Boolean).join(' · '))}</span></td><td class="num">${money(r.amount, { showSign: true })}</td><td class="num">${money(r.tax)}</td></tr>`
      )
    )
    .join('');
  const shareTax = p ? Math.round(p.tax) : 0;
  const effective = p && p.total > 0 ? (p.tax / p.total) * 100 : 0;
  const subtotal = p
    ? `<tr class="tx-subtotal"><td>Share income<span>with the tax return, spring ${year + 1}</span></td><td class="num">${money(p.total, { showSign: true })}</td><td class="num"><strong>${money(p.tax)}</strong>${
        p.total > 0 ? `<span>${effective.toFixed(1)}% on average</span>` : ''
      }</td></tr>`
    : '';
  const askTax = a ? a.accounts.reduce((t, x) => t + Math.round((Math.max(0, x.gain) * ASK_TAX) / 100), 0) : 0;
  const ask = a
    ? a.accounts
        .map(
          (x) =>
            `<tr class="tx-ask"><td>${esc(x.name)}<span>gain sold or not · the bank takes it early ${year + 1}</span></td><td class="num">${money(x.gain, { showSign: true })}</td><td class="num"><strong>${money(
              (Math.max(0, x.gain) * ASK_TAX) / 100
            )}</strong><span>${x.gain < 0 ? 'loss carried forward' : `${ASK_TAX}%`}</span></td></tr>`
        )
        .join('')
    : '';
  return `
    ${showName ? `<h3 class="tb-limit-owner">${esc((p || a).owner)}</h3>` : ''}
    <table class="tb-limit tx-table">
      <thead><tr><td></td><td class="num">Income</td><td class="num">Tax</td></tr></thead>
      <tbody>${sources}${subtotal}${ask}</tbody>
      <tfoot>
        <tr><td>Tax in all</td><td class="num"></td><td class="num"><strong>${money(shareTax + askTax)}</strong></td></tr>
      </tfoot>
    </table>
    ${
      detail
        ? `<details class="esp-details tx-detail">
      <summary>Each sale and account line</summary>
      <table class="tb-limit tx-table"><tbody>${detail}</tbody></table>
    </details>`
        : ''
    }`;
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

/**
 * Card: taxation of shares for the chosen year, the first thing on the tab: the one chart
 * (the tax built up source by source, the aktiesparekonto as its own bar), then per person the
 * share income per source and the aktiesparekonto.
 */
function sharesCard(state, year, estimated, ccy) {
  const owner = ownerOf(state);
  const shown = shownPeople(state);
  const shares = shareTaxYear(state, year).filter((p) => shown.includes(p.owner) && p.sources.length);
  const asks = askTaxYear(state, year).filter((p) => shown.includes(p.owner) && p.accounts.length);
  const owners = shown.filter((o) => shares.some((p) => p.owner === o) || asks.some((a) => a.owner === o));
  const many = owners.length > 1;
  const interest = taxSummary(state, year).filter((t) => owners.includes(t.owner) && Math.abs(t.interest) >= 100);
  const threshold = shares[0]?.threshold || 0;
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">Taxation of shares</h1>
          <p class="card-subtitle">${many || !owners.length ? '' : `${esc(owners[0])}, `}paid once a year after the year ends · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      ${
        owners.length
          ? taxChart(shares, asks, ccy) +
            owners
              .map((o) => personBlock(shares.find((p) => p.owner === o), asks.find((a) => a.owner === o), ccy, many, year))
              .join('')
          : `<p class="esp-empty">No tax on shares${owner !== 'ALL' ? ` for ${esc(owner)}` : ''} in ${year}.</p>`
      }
      <p class="tb-note">Each source is taxed on top of the ones before it, 27% up to the limit${
        threshold ? ` (${esc(plain(threshold, ccy))})` : ''
      } and 42% above; shares count when sold, ETFs every year on their change in value${
        estimated ? ', at the latest prices until the year ends' : ''
      }. Aktiesparekonto: 17% on its own; a loss is carried forward.${interest
        .map((t) => ` Interest ${esc(plain(t.interest, ccy))} (${esc(t.owner)}) is capital income, taxed with the rest of the income.`)
        .join('')}</p>
      ${shareIncomeForm()}
    </section>`;
}

const pctLabel = (v) => `${+Number(v).toFixed(2)}%`;

/** Card: the tax deduction (rentefradrag) on the household's mortgage in the chosen year. */
function mortgageCard(state, year, estimated, ccy) {
  const m = mortgageDeductionYear(year);
  if (!m) return '';
  const people = m.people.filter((p) => shownPeople(state).includes(p.owner));
  if (!people.length) return '';
  const many = people.length > 1;
  const cols = many ? [...people, { owner: 'Both', cost: m.cost, base: m.people.reduce((t, p) => t + p.base, 0), extra: m.people.reduce((t, p) => t + p.extra, 0), total: m.total, sum: true }] : people;
  const same = (k) => people.every((p) => p[k] === people[0][k]);
  const cell = (v) => `<td class="num">${esc(plain(v, ccy))}</td>`;
  const row = (label, k, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${label}</td>${cols.map((c) => cell(c[k])).join('')}</tr>`;
  const baseLabel = same('pct') ? `Kommune- and kirkeskat ${pctLabel(people[0].pct)}` : 'Kommune- and kirkeskat (own rate)';
  const p0 = people[0];
  const ratesFrom = people
    .map((p) => (p.fallback ? `${esc(p.owner)}: standard ${pctLabel(p.pct)}, not in tax_rates` : p.rateYear !== year ? `${esc(p.owner)}: ${pctLabel(p.pct)} from ${p.rateYear}` : ''))
    .filter(Boolean);
  return `
    <section class="card" id="taxMortgage">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Mortgage interest (rentefradrag)</h2>
          <p class="card-subtitle">${esc(m.loans.join(', '))}, ${m.terms} ${m.terms === 1 ? 'term' : 'terms'} in ${year}${many ? ', half each' : `, ${esc(p0.owner)}'s half`} · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      <table class="tb-limit tx-table">
        ${many ? `<thead><tr><td></td>${cols.map((c) => `<td class="num">${esc(c.owner)}</td>`).join('')}</tr></thead>` : ''}
        <tbody>
          ${row('Interest and bidrag (rubrik 41)', 'cost')}
          ${row(baseLabel, 'base')}
          ${row(`${pctLabel(p0.extraPct)} on the first ${esc(plain(m.limit, ccy))}`, 'extra')}
          ${row('Deduction', 'total', 'tx-subtotal')}
        </tbody>
      </table>
      <p class="tb-note">The deduction is the tax saved: it lowers the tax on your other income. Each of you deducts half of the interest and bidrag at your own kommune- and kirkeskat (from the årsopgørelse, table tax_rates), plus ${pctLabel(p0.extraPct)} on the first ${esc(plain(m.limit, ccy))} of negative capital income each; other loans would share that limit.${
        estimated ? ' Terms not paid yet use the payment plan.' : ''
      }${ratesFrom.length ? ` Rates: ${ratesFrom.join('; ')}.` : ''} Paid terms use the bank's figures. The interest and bidrag per person is this loan's part of rubrik 41 on the årsopgørelse; other loans and negative capital income are not in the app.</p>
    </section>`;
}

/** Card: the Qube fund's tax for the year (kapitalindkomst, lager): on Christian's årsopgørelse, half each between them. */
function qubeCard(state, year, estimated, ccy) {
  const q = qubeTaxYear(state, year);
  if (!q) return '';
  const row = (label, v, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${label}</td><td class="num">${esc(plain(convertCurrency(v, 'DKK', ccy), ccy))}</td></tr>`;
  return `
    <section class="card" id="taxQube">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Qube</h2>
          <p class="card-subtitle">Kapitalindkomst, lager · Christian’s rubrik 422 · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      <table class="tb-limit tx-table">
        <tbody>
          ${row(q.planned ? 'Gain, plan at +20%' : 'Gain in the year', q.gain)}
          ${row(`Tax${q.gain ? ` ${pctLabel(q.pct)}` : ''}`, q.tax, 'tx-subtotal')}
          ${row('Janne, half', q.tax / 2)}
          ${row('Christian, half', q.tax / 2)}
        </tbody>
      </table>
    </section>`;
}

/** Card: Airbnb income for the year per person: income, deduction, 40% tax-free, taxable. */
function rentalCard(state, year, estimated, ccy) {
  const shown = shownPeople(state);
  const people = airbnbTax(state, year).filter((p) => shown.includes(p.owner));
  if (!people.length) return '';
  const many = people.length > 1;
  const rows = people
    .map(
      (p) => `<div class="tx-rental">
        ${many ? `<h3>${esc(p.owner)}</h3>` : ''}
        <dl class="tx-rental-rows">
          <div><dt>Rental income${p.listings.length ? ` (${esc(p.listings.map((l) => `${l.label}${l.share < 1 ? ` ${Math.round(l.share * 100)}%` : ''}`).join(', '))})` : ''}</dt><dd>${esc(plain(p.income, ccy))}</dd></div>
          <div><dt>Deduction${p.listings.some((l) => l.share < 1) ? ' (your share)' : ''}</dt><dd>−${esc(plain(p.deduction, ccy))}</dd></div>
          <div><dt>40% of the rest is tax-free</dt><dd>−${esc(plain(p.above * RENTAL_TAXFREE_SHARE, ccy))}</dd></div>
          <div class="tx-rental-total"><dt>Taxable capital income</dt><dd>${esc(plain(p.taxable, ccy))}</dd></div>
        </dl>
        <p class="tb-note">${
          p.taxable > 0
            ? `Tax up to about ${esc(plain(p.taxMax, ccy))} (capital income, at most ${CAPITAL_TAX_MAX}%). Goes in rubrik 37.`
            : `Below the deduction: no tax. ${esc(plain(Math.max(0, p.listings.reduce((t, l) => t + l.share, 0) * p.deductionFull - p.income), ccy))} of room left this year.`
        }</p>
      </div>`
    )
    .join('');
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">Rental income (Airbnb)</h2>
          <p class="card-subtitle">Renting out the home you live in · ${esc(ccy)}</p>
        </div>
        ${badge(estimated)}
      </div>
      ${rows}
      <p class="tb-note">One deduction per home (${esc(plain(people[0].deductionFull, ccy))} in ${year}), split by ownership. Counted on what guests paid, before Airbnb's fee; check against the amount Airbnb reports to Skat in your tax return. Cleaning and Airbnb's fee cannot be deducted.</p>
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

const daKr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

/**
 * Card: the forskudsopgørelse for the year: one row per field in TastSelv (felt, post) and per
 * person the amount to type; ≈ an estimate (another year's figure or today's salary); ✓ when the
 * forskudsopgørelse saved in the app (skatteopgoerelse) already says so, else what it says, grey.
 * Grundskyld and ejendomsværdiskat SKAT works out itself: shown under their own heading to check.
 */
function forskudCard(state, year, salaries) {
  // Its own Janne/Christian circles (state.forskudPerson), one person at a time; first the tab's person filter.
  const shown = shownPeople(state);
  const who = TAX_PEOPLE.includes(state.forskudPerson) ? state.forskudPerson : shown.length === 1 ? shown[0] : 'Janne';
  const people = [who];
  const rows = forskudsopgoerelse(state, year, { people, salaries });
  if (!rows.length) return '';
  const last = year - 1;
  const cell = (c) => {
    if (!c || (c.amount == null && c.skat == null)) return '<td class="num">—</td>';
    if (c.amount == null) return `<td class="num">✎ ${esc(daKr(c.skat))}</td>`;
    const value = daKr(c.amount);
    const mark = c.skat == null ? '' : forskudMatches(c.amount, c.skat) ? ' <span class="pos">✓</span>' : `<span class="fs-skat">nu ${daKr(c.skat)}</span>`;
    return `<td class="num">${esc(value)}${mark}</td>`;
  };
  const lastCell = (c) =>
    c && c.last != null
      ? `<td class="num fs-last">${esc(daKr(c.last))}${c.lastYear !== last ? `<span class="fs-skat">${c.lastYear}</span>` : ''}</td>`
      : '<td class="num fs-last">—</td>';
  // What a tapped row opens: the parts behind the Forslag, behind last year's figure, and what TastSelv
  // says now; on the løn row (201) also the form for månedsløn and bonus.
  const partsList = (title, parts) =>
    parts && parts.length
      ? `<div class="fs-parts"><div class="fs-parts-title">${esc(title)}</div>${parts
          .map((x) => `<div><span>${esc(x.label)}</span><span>${esc(daKr(x.amount))}</span></div>`)
          .join('')}${parts.length > 1 ? `<div class="fs-parts-sum"><span>I alt</span><span>${esc(daKr(parts.reduce((t, x) => t + x.amount, 0)))}</span></div>` : ''}</div>`
      : '';
  const wageForm = (p) => {
    const t = ((((state.household || {}).forskudWage || {})[year] || {})[p]) || {};
    const v = (x) => (Number(x) > 0 ? Number(x).toLocaleString('en-US') : '');
    return `<form class="tb-limit-form fs-wage-form" data-forskud-wage-form="${year}">
        <input type="hidden" name="person" value="${esc(p)}" />
        <div class="form-field"><label>Månedsløn</label><input name="monthly" inputmode="numeric" data-thousands value="${esc(v(t.monthly))}" /></div>
        <div class="form-field"><label>Bonus pr. år</label><input name="bonus" inputmode="numeric" data-thousands value="${esc(v(t.bonus))}" /></div>
        <div class="form-field"><label>Egen pension %</label><input name="pension" inputmode="decimal" value="${esc(String((((state.household || {}).pensionPct) || {})[p] || '').replace('.', ','))}" /></div>
        <button type="submit" class="btn btn-primary btn-sm">Beregn</button>
      </form>`;
  };
  const detail = (r, p) => {
    const c = r.cells[p] || {};
    const now = c.skat != null ? [{ label: c.skatFrom || 'TastSelv', amount: c.skat }] : [];
    const body = partsList('Forslag', c.parts) + partsList(String(c.lastYear || last), c.lastParts) + partsList('Nu', now);
    // What TastSelv says now for this field, typed in right here (household.forskud).
    const typedNow = (((((state.household || {}).forskud || {})[year] || {})[p]) || {})[r.felt];
    const nowForm = r.felt
      ? `<form class="fs-now-form" data-forskud-form="${year}">
          <input type="hidden" name="person" value="${esc(p)}" /><input type="hidden" name="felt" value="${esc(r.felt)}" />
          <label>TastSelv nu</label><input name="kr" inputmode="numeric" data-thousands value="${esc(typedNow != null ? Number(typedNow).toLocaleString('en-US') : '')}" />
          <button type="submit" class="btn btn-secondary btn-sm">Gem</button>
          ${r.custom ? `<button type="button" class="btn btn-secondary btn-sm" data-forskud-field-remove="${esc(r.felt)}">Fjern felt</button>` : ''}
        </form>`
      : '';
    return `${body}${r.id === 'wage' ? wageForm(p) : nowForm}`;
  };
  const table = (p) => {
    const mine = rows.filter((r) => r.always === true || (Array.isArray(r.always) && r.always.includes(p)) || r.cells[p]);
    const line = (r) => {
      const key = `${p}|${r.id}`;
      const open = state.forskudOpen === key;
      return `<tr class="fs-row${open ? ' open' : ''}" data-fs-row="${esc(key)}"><td class="fs-felt">${esc(r.felt)}</td><td>${esc(r.post)} <span class="fs-chev">›</span></td>${cell(r.cells[p])}${lastCell(r.cells[p])}</tr>
        <tr class="fs-detail"${open ? '' : ' hidden'}><td></td><td colspan="3">${detail(r, p)}</td></tr>`;
    };
    const checks = mine.filter((r) => r.check);
    const business = mine.filter((r) => r.group === 'business');
    const own = mine.filter((r) => r.custom);
    const sub = (title) => `<tr class="tb-limit-head"><td></td><td colspan="3">${title}</td></tr>`;
    return `
      ${people.length > 1 ? `<h3 class="fs-person">${esc(p)}</h3>` : ''}
      <table class="tb-limit tx-table fs-table">
        <thead><tr><td class="fs-felt">Felt</td><td></td><td class="num">Forslag</td><td class="num">${last}</td></tr></thead>
        <tbody>
          ${mine.filter((r) => !r.check && !r.group && !r.custom).map(line).join('')}
          ${own.length ? sub('Egne felter') + own.map(line).join('') : ''}
          ${business.length ? sub('Virksomhed') + business.map(line).join('') : ''}
          ${checks.length ? sub('Beregnes af SKAT') + checks.map(line).join('') : ''}
        </tbody>
      </table>`;
  };
  return `
    <section class="card" id="forskud">
      <h2 class="card-title">Forskudsopgørelse ${year}</h2>
      <p class="card-subtitle">kr pr. år · TastSelv</p>
      ${personStories(who, 'forskud-person')}
      ${people.map(table).join('')}
      <p class="tb-note fs-legend">› tryk for kilde · ✓ som i TastSelv · ✎ fra TastSelv</p>
      <details class="esp-details">
        <summary>Tilføj felt</summary>
        <form class="tb-limit-form" data-forskud-field-form>
          <div class="form-field"><label>Felt</label><input name="felt" inputmode="numeric" required pattern="\\d{1,4}" /></div>
          <div class="form-field"><label>Navn</label><input name="post" required /></div>
          <button type="submit" class="btn btn-primary btn-sm">Tilføj</button>
        </form>
      </details>
    </section>`;
}

/**
 * Card: the rentals under virksomhedsskatteordningen for the year, per owner: rubrik 111 overskud før
 * renter, 117 renteudgifter and 149 the result, the app's figure against the årsopgørelse (✓ within
 * 1 % or 1,000 kr; a difference in red: rubrik 111 may also hold other business income). Each row taps
 * open to its parts, as on the forskudsopgørelse card (state.forskudOpen, key 'vso|…').
 */
export function vsoCard(state, year) {
  const shown = shownPeople(state);
  const people = rentalVso(year).filter((p) => shown.includes(p.owner));
  if (!people.length) return '';
  const rows = [
    { rubrik: '111', key: 'profit', post: 'Overskud før renter' },
    { rubrik: '117', key: 'interest', post: 'Renteudgifter' },
    { rubrik: '149', key: 'result', post: 'Resultat', sum: true },
  ];
  const parts = (list) =>
    `<div class="fs-parts">${list.map((x) => `<div><span>${esc(x.label)}</span><span>${esc(daKr(x.amount))}</span></div>`).join('')}${
      list.length > 1 ? `<div class="fs-parts-sum"><span>I alt</span><span>${esc(daKr(list.reduce((t, x) => t + x.amount, 0)))}</span></div>` : ''
    }</div>`;
  const table = (p) => {
    const line = (r) => {
      const fig = p[r.key];
      const c = p.checks[r.rubrik];
      const key = `vso|${p.owner}|${r.rubrik}`;
      const open = state.forskudOpen === key;
      const skat = c.skat == null ? '<td class="num fs-last">—</td>' : `<td class="num fs-last">${esc(daKr(c.skat))}${vsoMatches(c.app, c.skat) ? ' <span class="pos">✓</span>' : ''}</td>`;
      const diff = c.skat != null && !vsoMatches(c.app, c.skat) ? `<td class="num neg">${esc(daKr(c.app - c.skat))}</td>` : '<td class="num"></td>';
      return `<tr class="fs-row${open ? ' open' : ''}${r.sum ? ' tx-subtotal' : ''}" data-fs-row="${esc(key)}"><td class="fs-felt">${r.rubrik}</td><td>${esc(r.post)} <span class="fs-chev">›</span></td><td class="num">${esc(daKr(fig.amount))}</td>${skat}${diff}</tr>
        <tr class="fs-detail"${open ? '' : ' hidden'}><td></td><td colspan="4">${parts(fig.parts)}</td></tr>`;
    };
    // After tax: every VSO year up to this one (the totals are what is kept in the business so far).
    const results = [];
    for (let y = year - 30; y <= year; y += 1) {
      const r = y === year ? p : rentalVso(y).find((x) => x.owner === p.owner);
      if (r) results.push({ year: y, amount: r.result.amount });
    }
    const t = vsoAfterTax(results);
    const pct = (x) => `${Math.round(x * 100)} %`;
    const plain = (label, kr, cls = '') => `<tr class="${cls}"><td class="fs-felt"></td><td>${esc(label)}</td><td class="num">${esc(daKr(kr))}</td><td></td><td></td></tr>`;
    const after = t
      ? [
          plain(`VSO-skat ${pct(t.rate)}`, -t.tax),
          plain('Efter skat i VSO', t.after, 'tx-subtotal'),
          plain(`Skat ved hævning (${pct(VSO_WITHDRAWAL_RATE)} − ${pct(t.rate)})`, -t.extra),
          plain('Efter skat ved hævning', t.personal, 'tx-subtotal'),
          plain(`VSO-skat i alt ${results[0].year}–${year}`, t.taxTotal),
          plain(`Skat ved hævning i alt ${results[0].year}–${year}`, t.extraTotal),
        ].join('')
      : '';
    return `
      ${people.length > 1 ? `<h3 class="fs-person">${esc(p.owner)}</h3>` : ''}
      <table class="tb-limit tx-table fs-table">
        <thead><tr><td class="fs-felt">Rubrik</td><td></td><td class="num">App</td><td class="num">Årsopg.</td><td class="num">Forskel</td></tr></thead>
        <tbody>${rows.map(line).join('')}${after}</tbody>
      </table>`;
  };
  const names = [...new Set(people.flatMap((p) => p.rentals.map((r) => r.ejendom)))];
  return `
    <section class="card" id="vso">
      <h2 class="card-title">Udlejning (virksomhedsordning) ${year}</h2>
      <p class="card-subtitle">${esc(names.join(', '))}${people.length === 1 ? ` · ${esc(people[0].owner)}` : ''} · kr</p>
      ${people.map(table).join('')}
      <p class="tb-note fs-legend">› tryk for kilde · ✓ som årsopgørelsen</p>
    </section>`;
}

export function renderTaxView(container, state, employeeUi = null) {
  const ccy = state.displayCurrency || 'DKK';
  const now = new Date();
  const years = taxYears(state, now);
  const year = years.includes(Number(state.taxYear)) ? Number(state.taxYear) : now.getFullYear();
  const estimated = year >= now.getFullYear();
  const yearNav = `<nav class="hh-tabs tx-years" aria-label="Tax year">${years
    .map((y) => `<button type="button" class="filter-pill ${y === year ? 'active' : ''}" data-subview="tax:${y}" aria-pressed="${y === year}">${y}</button>`)
    .join('')}</nav>`;
  container.innerHTML = `${yearNav}<div class="hh-subview">${year >= now.getFullYear() ? forskudCard(state, year, employeeUi && employeeUi.salaries) : ''}${sharesCard(state, year, estimated, ccy)}${qubeCard(state, year, estimated, ccy)}${rentalCard(state, year, estimated, ccy)}${vsoCard(state, year)}${mortgageCard(state, year, estimated, ccy)}${ejendomsskatCard({
    ready: loanBook.propertyTaxReady,
    book: loanBook.propertyTax,
    year,
    owner: ownerOf(state),
    bankRows: loanBook.housing,
    pills: false,
  })}${
    year === now.getFullYear() ? bufferCard(state, year, ccy) : ''
  }</div>`;
}
