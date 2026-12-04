// Investments → Plan: the 50/25/25 strategy, this month's buys, tax owed, the tax buffer,
// sell ideas and the PMI business-cycle signal. Mobile first.

import { computeHoldingMetrics, formatCurrency, formatPercent } from './calculations.js';
import { INVESTMENT_ACCOUNTS } from './household.js';
import {
  CYCLE_ASSETS,
  CYCLE_MATRIX,
  DEMO_HOLDING_IDS,
  ETF_IDEAS,
  PMI_PHASES,
  SLEEVES,
  OTHER_SLEEVE,
  allocation,
  bufferSuggestion,
  employeeSalesInYear,
  monthlyPlan,
  normalizeInvestPlan,
  planHoldings,
  planPeople,
  pmiAdvice,
  parsePlanImport,
  pmiSignal,
  sellIdeas,
  taxOwed,
  taxYear,
} from './investmentPlan.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const sleeveOf = (id) => [...SLEEVES, OTHER_SLEEVE].find((s) => s.id === id) || OTHER_SLEEVE;
const monthName = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

function kpiMoney(v, ccy, { sign = false } = {}) {
  const n = Number(v) || 0;
  const prefix = sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${prefix}${esc(whole(Math.abs(n)))}<small>${esc(ccy)}</small>`;
}

const kpi = (label, value, sub = '', valueCls = '', boxCls = '') =>
  `<div class="esp-kpi ${boxCls}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${valueCls}">${value}</strong>${
    sub ? `<span class="esp-kpi-sub">${sub}</span>` : ''
  }</div>`;

// ---------- Charts ----------

/** The business cycle as a wave (40 → 60 → 40), with a dot at the latest PMI. */
function cycleWave(sig) {
  const W = 340;
  const H = 150;
  const top = 18;
  const bottom = 118;
  const yOf = (v) => bottom - ((v - 40) / 20) * (bottom - top);
  const pts = [];
  for (let i = 0; i <= 80; i += 1) {
    const x = i / 80;
    pts.push(`${(x * W).toFixed(1)},${yOf(50 - 10 * Math.cos(2 * Math.PI * x)).toFixed(1)}`);
  }
  let dot = '';
  if (sig) {
    const v = Math.min(59.9, Math.max(40.1, sig.latest.value));
    const base = Math.acos((50 - v) / 10) / (2 * Math.PI);
    const x = sig.phase <= 2 ? base : 1 - base;
    const cx = x * W;
    const cy = yOf(50 - 10 * Math.cos(2 * Math.PI * x));
    dot = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" class="ip-wave-halo"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" class="ip-wave-dot"/>`;
  }
  const phaseLabels = [1, 2, 3, 4]
    .map((p) => `<text x="${((p - 0.5) / 4) * W}" y="${H - 6}" text-anchor="middle" class="ip-wave-phase ${sig && sig.phase === p ? 'is-now' : ''}">${p} ${esc(PMI_PHASES[p].label)}</text>`)
    .join('');
  return `
    <svg class="ip-wave" viewBox="0 0 ${W} ${H}" role="img" aria-label="Business cycle; we are in phase ${sig ? sig.phase : '?'}">
      <line x1="0" x2="${W}" y1="${yOf(50)}" y2="${yOf(50)}" class="ip-wave-axis"/>
      <text x="${W}" y="${yOf(50) - 4}" text-anchor="end" class="ip-wave-tick">50</text>
      <text x="${W / 2}" y="${top - 6}" text-anchor="middle" class="ip-wave-mark">Sell</text>
      <text x="${W - 4}" y="${bottom + 14}" text-anchor="end" class="ip-wave-mark">Buy</text>
      <polyline points="${pts.join(' ')}" class="ip-wave-line"/>
      ${dot}
      ${phaseLabels}
    </svg>`;
}

/** The book's matrix: which assets tend to rise or fall in each phase; this phase highlighted. */
function cycleMatrix(sig) {
  const now = sig ? sig.phase : 0;
  const head = [1, 2, 3, 4].map((p) => `<th scope="col" class="${p === now ? 'is-now' : ''}">${esc(PMI_PHASES[p].label)}</th>`).join('');
  const body = CYCLE_ASSETS.map(
    (a) => `<tr class="${a.sleeve ? 'is-ours' : ''}"><th scope="row">${esc(a.label)}</th>${[1, 2, 3, 4]
      .map((p) => {
        const up = CYCLE_MATRIX[p][a.id] > 0;
        return `<td class="${p === now ? 'is-now' : ''} ${up ? 'up' : 'down'}" aria-label="${up ? 'up' : 'down'}">${up ? '↑' : '↓'}</td>`;
      })
      .join('')}</tr>`
  ).join('');
  return `<table class="ip-matrix"><thead><tr><td></td>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** The last 12 PMI readings with the 45 / 50 / 60 lines. */
function pmiBars(readings) {
  const list = readings.slice(-12);
  if (!list.length) return '';
  const W = 340;
  const H = 120;
  const lo = 35;
  const hi = 65;
  const y = (v) => H - 18 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - 26);
  const left = 44;
  const step = (W - left) / list.length;
  const bars = list
    .map((r, i) => {
      const x = left + i * step + step * 0.2;
      const w = step * 0.6;
      const y0 = y(50);
      const y1 = y(r.value);
      const cls = r.value < 45 ? 'buy' : r.value > 60 ? 'sell' : r.value >= 50 ? 'up' : 'down';
      return `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, Math.abs(y1 - y0)).toFixed(1)}" rx="2" class="ip-pmi-bar ${cls}"><title>${esc(monthName(r.month))}: ${r.value}</title></rect>
        ${i % 3 === list.length % 3 || i === list.length - 1 ? `<text x="${(x + w / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="ip-wave-tick">${esc(new Date(`${r.month}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short' }))}</text>` : ''}`;
    })
    .join('');
  const line = (v, label) =>
    `<line x1="${left - 4}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="ip-pmi-line l${v}"/><text x="0" y="${y(v) + 3}" class="ip-wave-tick">${label}</text>`;
  return `<svg class="ip-pmi" viewBox="0 0 ${W} ${H}" role="img" aria-label="PMI the last 12 months">${line(60, '60 sell')}${line(50, '50')}${line(45, '45 buy')}${bars}</svg>`;
}

/** Value and money put in over time, from the daily snapshots. */
function returnChart(snapshots, ccy) {
  if (snapshots.length < 2) return '';
  const W = 340;
  const H = 140;
  const xs = snapshots.map((s) => new Date(`${s.date}T12:00:00`).getTime());
  const minX = xs[0];
  const spanX = Math.max(1, xs[xs.length - 1] - minX);
  const vals = snapshots.flatMap((s) => [s.value, s.cost]);
  const minY = Math.min(...vals) * 0.98;
  const maxY = Math.max(...vals) * 1.02;
  const px = (t) => ((t - minX) / spanX) * W;
  const py = (v) => H - 16 - ((v - minY) / Math.max(1, maxY - minY)) * (H - 26);
  const path = (key) => snapshots.map((s, i) => `${i ? 'L' : 'M'}${px(xs[i]).toFixed(1)},${py(s[key]).toFixed(1)}`).join(' ');
  const area = `${path('value')} L${W},${H - 16} L0,${H - 16} Z`;
  const first = snapshots[0].date;
  const last = snapshots[snapshots.length - 1].date;
  return `
    <svg class="ip-return" viewBox="0 0 ${W} ${H}" role="img" aria-label="Value and money invested over time">
      <path d="${area}" class="ip-return-area"/>
      <path d="${path('cost')}" class="ip-return-cost"/>
      <path d="${path('value')}" class="ip-return-value"/>
      <text x="0" y="${H - 2}" class="ip-wave-tick">${esc(first)}</text>
      <text x="${W}" y="${H - 2}" text-anchor="end" class="ip-wave-tick">${esc(last)}</text>
    </svg>
    <p class="ip-legend"><span class="ip-key value"></span>Value <span class="ip-key cost"></span>Money put in (${esc(ccy)})</p>`;
}

// ---------- View ----------

export function renderPlanView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const owner = (state.filters && state.filters.owner) || 'ALL';
  const settings = normalizeInvestPlan(state.investPlan);
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const allRows = planHoldings(state.holdings || [], ccy);
  const people = planPeople(settings).filter((p) => owner === 'ALL' || p.owner === owner);
  const rows = owner === 'ALL' ? allRows : allRows.filter((r) => r.owner === owner);

  const alloc = allocation(rows);
  const sig = pmiSignal(settings.pmi);
  const advice = pmiAdvice(sig);
  // Shared economy: tax is per person (not married), but money is placed for the household as a whole.
  const everyone = planPeople(settings);
  const plOwner = (INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus') || {}).owner || 'Janne';
  const taxAll = taxOwed({
    rows: allRows,
    year,
    people: everyone.map((p) => ({ ...p, employeeSales: p.owner === plOwner ? employeeSalesInYear(state.employeePlan, year) : 0 })),
  });
  const marginal = Object.fromEntries(taxAll.map((t) => [t.owner, t.marginal]));
  const plan = monthlyPlan({ rows: allRows, people: everyone, pmi: sig, year, marginal });
  const shown = (o) => owner === 'ALL' || o === owner;
  const tax = taxAll.filter((t) => shown(t.owner));
  const buffer = bufferSuggestion({ rows: allRows, tax: taxAll, askCash: Object.fromEntries(everyone.map((p) => [p.owner, p.askCash])) }).filter((b) => shown(b.owner));
  const ideas = sellIdeas({ rows: allRows, tax: taxAll, year, month, pmi: sig, alloc: allocation(allRows), people: everyone }).filter((i) => shown(i.holding.owner));
  const value = rows.reduce((t, r) => t + r.value, 0);
  const cost = rows.reduce((t, r) => t + r.cost, 0);
  const gain = value - cost;
  const nextTax = taxYear(year + 1);
  const thisTax = taxYear(year);
  const snapshots = owner === 'ALL' ? settings.snapshots : [];

  const hero = `
    <section class="card">
      <h1 class="card-title">Our plan</h1>
      <p class="card-subtitle">50% tech · 25% crypto · 25% commodities, long term. Employee shares are kept apart.</p>
      <div class="esp-kpis">
        ${kpi('Invested now', kpiMoney(value, ccy), `Money put in ${money(cost)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Return', kpiMoney(gain, ccy, { sign: true }), cost > 0 ? esc(formatPercent((gain / cost) * 100)) : '', gain >= 0 ? 'pos' : 'neg')}
        ${kpi('Each month', kpiMoney(people.reduce((t, p) => t + p.monthly, 0), ccy), people.map((p) => `${esc(p.owner)} ${money(p.monthly)}`).join(' · '))}
      </div>
      ${
        snapshots.length >= 2
          ? returnChart(snapshots, ccy)
          : `<p class="esp-empty">The return chart fills in from today: the app saves the value each day you open it.</p>`
      }
    </section>`;

  const cycle = `
    <section class="card ip-cycle">
      <div class="ip-cycle-head">
        <div>
          <h2 class="card-title">Business cycle</h2>
          <p class="card-subtitle">ISM Manufacturing PMI${sig ? `, ${esc(monthName(sig.latest.month))}` : ''}</p>
        </div>
        ${sig ? `<strong class="ip-pmi-now">${esc(sig.latest.value.toFixed(1))}</strong>` : ''}
      </div>
      ${cycleWave(sig)}
      <div class="ip-signal ip-signal-${sig ? sig.signal : 'none'}">
        <strong>${esc(advice.title)}</strong>
        <p>${esc(advice.text)}</p>
        ${sig ? `<p class="ip-phase-facts">Phase ${sig.phase}: growth ${esc(sig.phaseInfo.growth)} · rates ${esc(sig.phaseInfo.rates)} · inflation ${esc(sig.phaseInfo.inflation)}</p>` : ''}
      </div>
      <h3 class="ip-sub">Assets through the cycle</h3>
      ${cycleMatrix(sig)}
      <p class="ip-note">${
        sig
          ? `New money this phase: ${SLEEVES.map((x) => `${Math.round(plan.targets[x.id] * 100)}% ${esc(x.label.toLowerCase())}`).join(' · ')}. The long-term target stays 50/25/25; the tilt only steers new money, nothing is sold for it.`
          : ''
      }</p>
      ${sig ? pmiBars(sig.readings) : ''}
      <details class="esp-details">
        <summary>Add a month</summary>
        <p class="esp-empty">ISM publishes the figure on the first business day of each month at ismworld.org.</p>
        <form class="esp-form ip-inline-form" data-plan-form="pmi">
          <label>Month<input type="month" name="month" required value="${esc(`${year}-${String(month).padStart(2, '0')}`)}"></label>
          <label>PMI<input type="number" name="value" step="0.1" min="20" max="80" required inputmode="decimal" placeholder="52.3"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </form>
      </details>
    </section>`;

  const total = alloc.total || 1;
  const strategy = `
    <section class="card">
      <h2 class="card-title">Strategy split</h2>
      <p class="card-subtitle">Now against the target. Gaps are filled with new money first.</p>
      <div class="ip-stack" role="img" aria-label="Current split">
        ${alloc.sleeves.filter((s) => s.value > 0).map((s) => `<span style="width:${((s.value / total) * 100).toFixed(2)}%;background:${s.color}"></span>`).join('')}
        <i class="ip-target" style="left:50%"></i><i class="ip-target" style="left:75%"></i>
      </div>
      <ul class="ip-sleeves">
        ${alloc.sleeves
          .filter((s) => s.id !== 'other' || s.value > 0)
          .map(
            (s) => `<li>
              <span class="ip-swatch" style="background:${s.color}"></span>
              <div><strong>${esc(s.label)}</strong><span>${s.id === 'other' ? 'Sell over time and move into the plan' : `Target ${Math.round(s.target * 100)}%`}</span></div>
              <div class="esp-activity-right"><strong>${Math.round(s.pct * 100)}%</strong><span>${money(s.value)}${
                s.id !== 'other' && Math.abs(s.gap) >= 1 ? ` · ${s.gap > 0 ? 'short' : 'over'} ${money(Math.abs(s.gap))}` : ''
              }</span></div>
            </li>`
          )
          .join('')}
      </ul>
    </section>`;

  const accountName = (acc) => `${acc.owner}'s ${acc.kind === 'ask' ? 'aktiesparekonto' : 'normal account'}`;
  const monthCards = plan.accounts
    .filter((acc) => shown(acc.owner))
    .map(
      (acc) => `<article class="ip-person">
        <header><strong>${esc(accountName(acc))}</strong><span>${money(acc.amount)}</span></header>
        <p class="ip-where">Taxed at ${acc.rate}%${acc.kind === 'ask' ? ' each year' : ' (share income)'}</p>
        <ul class="ip-buys">
          ${acc.buys
            .map(
              (b) => `<li><span class="ip-swatch" style="background:${sleeveOf(b.sleeve).color}"></span><div><strong>${money(b.amount)} ${esc(sleeveOf(b.sleeve).label.toLowerCase())}</strong>${
                b.idea ? `<span>e.g. ${esc(b.idea.name)}</span>` : ''
              }</div></li>`
            )
            .join('')}
        </ul>
      </article>`
    )
    .join('');
  const lump = plan.contributions.filter((c) => c.lumpNow > 0);
  const moneyIn = `<p class="ip-where">${plan.contributions.map((c) => `${esc(c.owner)} ${money(c.amount)}`).join(' · ')}${
    plan.transfers.length ? `<br><strong>Move ${plan.transfers.map((t) => `${money(t.amount)} from ${esc(t.from)} to ${esc(t.to)}`).join(', ')}</strong>` : ''
  }</p>${
    lump.length
      ? `<p class="ip-note">${lump.map((c) => `${money(c.lumpNow)} of ${esc(c.owner)}'s lump sum this month, ${money(c.lumpLeft)} over the next ${plan.lumpMonths - 1} months`).join('; ')} (PMI: ${esc(advice.title.toLowerCase())}).</p>`
      : ''
  }`;

  const thisMonth = `
    <section class="card">
      <h2 class="card-title">This month's buys</h2>
      <p class="card-subtitle">${money(plan.total)} for the household, placed where it is taxed least: ASK first (cap ${money(thisTax.askCap)} in ${thisTax.year}${
        nextTax.year > thisTax.year ? `, ${money(nextTax.askCap)} from ${nextTax.year}` : ''
      }), then the normal account of whoever pays 27%.</p>
      ${moneyIn}
      ${
        plan.switches.total > 0 && shown(plan.switches.sells[0]?.holding.owner)
          ? `<article class="ip-person ip-switch">
        <header><strong>Switch inside ${esc(plan.switches.sells[0].holding.owner)}'s aktiesparekonto</strong><span>${money(plan.switches.total)}</span></header>
        <p class="ip-where">No new money and no extra tax: sell inside the ASK and buy there instead.</p>
        <ul class="ip-buys">
          ${plan.switches.sells.map((x) => `<li><span class="ip-swatch" style="background:${sleeveOf(x.from).color}"></span><div><strong>Sell ${money(x.amount)} ${esc(x.holding.name)}</strong></div></li>`).join('')}
          ${['tech', 'crypto', 'commodities']
            .filter((k) => plan.switches.buys[k] >= 1)
            .map((k) => `<li><span class="ip-swatch" style="background:${sleeveOf(k).color}"></span><div><strong>Buy ${money(plan.switches.buys[k])} ${esc(sleeveOf(k).label.toLowerCase())}</strong><span>e.g. ${esc(ETF_IDEAS[k][0].name)}</span></div></li>`)
            .join('')}
        </ul>
        <p class="ip-note">A one-off: it moves the holdings outside the plan into the plan.</p>
      </article>`
          : ''
      }
      <div class="ip-people">${monthCards || '<p class="esp-empty">Nothing for this person this month.</p>'}</div>
      ${
        plan.waiting.length
          ? `<p class="ip-note">${esc(plan.waiting.map((id) => sleeveOf(id).label).join(' and '))} waits: only a normal account taxed at 42% could take it this month. It is bought again when there is ASK room${
              nextTax.askCap > thisTax.askCap ? ` (the cap rises to ${money(nextTax.askCap)} on 1 January)` : ''
            }.</p>`
          : ''
      }
    </section>`;

  const taxCards = tax
    .map(
      (t) => `<article class="ip-tax">
        <header><strong>${esc(t.owner)}</strong><span class="ip-tax-total">${money(t.total)}</span></header>
        <dl>
          ${t.employeeSales ? `<div><dt>Employee shares sold</dt><dd>${money(t.employeeSales)}</dd></div>` : ''}
          ${t.realisedDepot ? `<div><dt>Gains on sales, normal account</dt><dd>${money(t.realisedDepot)}</dd></div>` : ''}
          ${t.depotEtfGain ? `<div><dt>ETFs, change this year</dt><dd>${money(t.depotEtfGain)}</dd></div>` : ''}
          <div><dt>Share income</dt><dd>${money(t.shareIncome)}</dd></div>
          <div><dt>Share tax (27% / 42%)</dt><dd>${money(t.shareTax)}</dd></div>
          ${t.prepaid ? `<div><dt>Already paid</dt><dd>−${money(t.prepaid)}</dd></div>` : ''}
          <div><dt>ASK tax 17% (bank takes it in February)</dt><dd>${money(t.askTax)}</dd></div>
        </dl>
        <p class="ip-note">${
          t.marginal === 42
            ? `Above the 27% limit of ${money(t.threshold)}: more share income this year costs 42%.`
            : `${money(t.lowRoomLeft)} left at 27% this year.`
        }</p>
      </article>`
    )
    .join('');

  const taxSection = `
    <section class="card">
      <h2 class="card-title">Tax for ${year}${tax.length > 1 ? `: ${money(tax.reduce((t, x) => t + x.total, 0))}` : ''}</h2>
      <p class="card-subtitle">Estimate of what falls due with the tax return in spring ${year + 1}.${
        nextTax.year > year ? ` From ${nextTax.year} the 27% limit is ${money(nextTax.threshold)}${nextTax.agreed ? ' (agreed in the finance deal)' : ''}.` : ''
      }</p>
      <div class="ip-people">${taxCards}</div>
    </section>`;

  const bufferSection = buffer.length
    ? `<section class="card">
      <h2 class="card-title">Tax buffer</h2>
      <p class="card-subtitle">Keep the tax money invested in an ETF outside the ASK. ETFs are taxed on their gain each year, so selling one to pay the tax adds no new tax.</p>
      <ul class="esp-activity">
        ${buffer
          .map(
            (b) => `<li><div><strong>${esc(b.owner)}: ${money(b.personalOwed)}</strong><span>${
              b.etf ? `Sell from ${esc(b.etf.name)} (${money(b.etf.value)}) when the tax is due` : 'Buy a broad ETF outside the ASK, e.g. an MSCI World ETF, and build it up'
            }</span>${b.shortfall > 0 ? `<span class="neg">Short ${money(b.shortfall)}: put part of the monthly money here</span>` : ''}${
              b.askCashShort > 0 ? `<span class="neg">ASK: keep ${money(b.askTax)} in cash for February (short ${money(b.askCashShort)})</span>` : ''
            }</div><div class="esp-activity-right"><strong class="${b.covered && !b.askCashShort ? 'pos' : 'neg'}">${b.covered && !b.askCashShort ? 'Covered' : 'Top up'}</strong></div></li>`
          )
          .join('')}
      </ul>
    </section>`
    : '';

  const ideaSection = `
    <section class="card">
      <h2 class="card-title">Ideas to sell</h2>
      ${
        ideas.length
          ? `<ul class="esp-activity ip-ideas">${ideas
              .map(
                (i) => `<li class="ip-idea-${i.kind}"><div><strong>${esc(i.title)}</strong><span>${esc(i.text)}</span></div><div class="esp-activity-right"><strong>${money(i.amount)}</strong>${
                  i.saving ? `<span class="pos">saves ${money(i.saving)}</span>` : ''
                }</div></li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">Nothing to sell right now.</p>'
      }
    </section>`;

  const etfs = `
    <details class="card esp-details ip-etfs">
      <summary>ETF ideas per part</summary>
      ${SLEEVES.map(
        (s) => `<h3><span class="ip-swatch" style="background:${s.color}"></span>${esc(s.label)}</h3><ul>${ETF_IDEAS[s.id]
          .map((e) => `<li>${esc(e.name)} <small>${esc(e.isin)}${e.broad ? ' · broad' : ''}</small></li>`)
          .join('')}</ul>`
      ).join('')}
      <p class="ip-note">Crypto and commodities are held through ETFs of companies (miners, blockchain firms), so they count as share income or go in the ASK. Check every ETF on Skat's positive list (skat.dk, "aktiebaserede investeringsselskaber") before buying.</p>
    </details>`;

  const settingsForms = people
    .map(
      (p) => `<form class="esp-form" data-plan-form="person">
        <input type="hidden" name="owner" value="${esc(p.owner)}">
        <h3>${esc(p.owner)}</h3>
        <div class="form-grid">
          <label>Each month<input type="number" name="monthly" step="100" min="0" inputmode="numeric" value="${esc(p.monthly)}"></label>
          <label>Lump sum to invest<input type="number" name="lumpSum" step="1000" min="0" inputmode="numeric" value="${esc(p.lumpSum)}"></label>
          <label>Put into the ASK so far<input type="number" name="askDeposited" step="100" min="0" inputmode="numeric" value="${esc(p.askDeposited)}"></label>
          <label>Cash in the ASK<input type="number" name="askCash" step="100" min="0" inputmode="numeric" value="${esc(p.askCash)}"></label>
          <label>Realised gain this year, ASK<input type="number" name="realisedAsk" step="1" inputmode="numeric" value="${esc(p.realisedAsk)}"></label>
          <label>Realised gain this year, normal account<input type="number" name="realisedDepot" step="1" inputmode="numeric" value="${esc(p.realisedDepot)}"></label>
          <label>ETF gain already taxed before this year<input type="number" name="depotEtfGainAtStart" step="1" inputmode="numeric" value="${esc(p.depotEtfGainAtStart)}"></label>
          <label>Share tax already paid<input type="number" name="prepaid" step="100" min="0" inputmode="numeric" value="${esc(p.prepaid)}"></label>
          <fieldset class="ip-buys-choice"><legend>Buys</legend>${SLEEVES.map(
            (x) => `<label class="ip-check"><input type="checkbox" name="buys" value="${x.id}" ${p.buys.includes(x.id) ? 'checked' : ''}> ${esc(x.label)}</label>`
          ).join('')}</fieldset>
          <label class="ip-check"><input type="checkbox" name="broadOnly" ${p.broadOnly ? 'checked' : ''}> Broad ETFs only</label>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Save ${esc(p.owner)}</button>
      </form>`
    )
    .join('');

  const settingsSection = `
    <details class="card esp-details">
      <summary>Settings</summary>
      <p class="esp-empty">Holdings come from the Saxo Bank and Nordnet tabs. Set the account to "Aktiesparekonto" for ASK holdings.</p>
      ${settingsForms}
    </details>`;

  container.innerHTML = `${importCard(ccy)}${demoCard(state, ccy)}${hero}${cycle}${thisMonth}${strategy}${taxSection}${bufferSection}${ideaSection}${etfs}${settingsSection}
    <p class="ip-disclaimer">Estimates to plan with, not financial or tax advice. The PMI rules are rules of thumb from past cycles.</p>`;
}

/** A pending one-tap import: shows exactly what will be saved before anything is written. */
function importCard(ccy) {
  let raw = null;
  try {
    raw = sessionStorage.getItem('mymoney_pending_plan_import');
  } catch {
    raw = null;
  }
  if (!raw) return '';
  const data = parsePlanImport(raw);
  if (!data) return `<section class="card ip-import"><h2 class="card-title">The import link could not be read</h2><button type="button" class="btn btn-sm" data-plan-import="dismiss">Dismiss</button></section>`;
  const money = (v) => esc(formatCurrency(v, ccy));
  const total = data.holdings.reduce((t, h) => t + h.quantity * h.currentPrice, 0);
  const settings = Object.entries(data.people)
    .map(([who, p]) => `${esc(who)}: ${Object.entries(p).map(([k, v]) => `${esc(k)} ${esc(typeof v === 'number' ? whole(v) : v)}`).join(', ')}`)
    .join('<br>');
  return `<section class="card ip-import">
    <h2 class="card-title">Save these holdings?</h2>
    <p class="card-subtitle">Replaces ${esc(data.owner)}'s holdings at ${esc(data.platform)} with ${data.holdings.length} holdings worth ${money(total)}.</p>
    <ul class="esp-activity">${data.holdings
      .map((h) => `<li><div><strong>${esc(h.name)}</strong><span>${esc(h.accountType)} · ${esc(h.assetType)} · ${esc(whole(h.quantity))}</span></div><div class="esp-activity-right"><strong>${money(h.quantity * h.currentPrice)}</strong><span>cost ${money(h.quantity * h.avgCost)}</span></div></li>`)
      .join('')}</ul>
    ${settings ? `<p class="ip-note">Plan settings: ${settings}</p>` : ''}
    <div class="ip-import-actions">
      <button type="button" class="btn btn-primary" data-plan-import="save">Save</button>
      <button type="button" class="btn" data-plan-import="dismiss">Dismiss</button>
    </div>
  </section>`;
}

/** The example holdings from the app's first start; they are not real and can be removed in one tap. */
function demoCard(state, ccy) {
  const demo = (state.holdings || []).filter((h) => DEMO_HOLDING_IDS.includes(h.id));
  if (!demo.length) return '';
  const money = (v) => esc(formatCurrency(v, ccy));
  return `<section class="card ip-import">
    <h2 class="card-title">Remove the example holdings?</h2>
    <p class="card-subtitle">These came with the app and are not yours. The plan already leaves them out; removing them also clears them from the Nordnet tab and the overview.</p>
    <ul class="esp-activity">${demo
      .map((h) => `<li><div><strong>${esc(h.name)}</strong><span>${esc(h.platform)} · ${esc(h.owner)}</span></div><div class="esp-activity-right"><strong>${money(computeHoldingMetrics(h, ccy).marketValue)}</strong></div></li>`)
      .join('')}</ul>
    <div class="ip-import-actions"><button type="button" class="btn btn-primary" data-remove-demo>Remove ${demo.length} example holdings</button></div>
  </section>`;
}

/** Today's value and money put in, for the return chart. */
export function planSnapshot(state) {
  const rows = planHoldings(state.holdings || [], state.displayCurrency || 'DKK');
  return {
    date: new Date().toISOString().slice(0, 10),
    value: rows.reduce((t, r) => t + r.value, 0),
    cost: rows.reduce((t, r) => t + r.cost, 0),
  };
}
