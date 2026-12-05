// Views for the household structure: Overview, Household spending, Investments
// (EquatePlus, Saxo Bank, Nordnet), Properties, Pension and Airbnb.
// Mobile first: stacked lists and cards, no tables.

import { computeHoldingMetrics, convertCurrency, formatCurrency, formatPercent, getPlatformColor } from './calculations.js';
import { platformAccounts, tradeBook, valuedAccounts } from './tradeBook.js';
import {
  dayChangeLabel,
  periodPnl,
  periodStart,
  pnlBreakdown,
  profitAfterTaxSeries,
  profitHistory,
  rebaseSeries,
  shareIncomeTax,
  shareIncomeUsed,
} from './positions.js';
import { INSTRUMENT_TIMEFRAMES } from './marketData.js';
import { ASK_TAX, SHARE_TAX_HIGH, SHARE_TAX_LOW, taxYear } from './investmentPlan.js';
import { renderEmployeeSharesView } from './employeeSharesView.js';
import { renderPlanView } from './investmentPlanView.js';
import {
  INVESTMENT_ACCOUNTS,
  OWNERS,
  SPENDING_CATEGORIES,
  airbnbSummary,
  filterHousehold,
  householdOverview,
  monthlyAmount,
  normalizeHousehold,
  pensionSummary,
  propertySummary,
  spendingSummary,
} from './household.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtDate = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Large number, small currency, so it fits a narrow KPI box. */
function kpiMoney(v, ccy, { sign = false } = {}) {
  const n = Number(v) || 0;
  const prefix = sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${prefix}${esc(whole(Math.abs(n)))}<small>${esc(ccy)}</small>`;
}

const kpi = (label, value, sub = '', valueCls = '', boxCls = '') =>
  `<div class="esp-kpi ${boxCls}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${valueCls}">${value}</strong>${
    sub ? `<span class="esp-kpi-sub">${sub}</span>` : ''
  }</div>`;

const ownerOptions = (selected = 'Joint') =>
  OWNERS.map((o) => `<option value="${o}" ${o === selected ? 'selected' : ''}>${o}</option>`).join('');

/** Pill tabs for the accounts or properties inside a tab, like the earlier platform tabs. */
function picker(key, items, active) {
  if (!items.length) return '';
  return `
    <nav class="hh-tabs" aria-label="Choose">
      ${items
        .map(
          (it) => `<button type="button" class="filter-pill ${it.id === active ? 'active' : ''}" data-subview="${key}:${esc(it.id)}" aria-pressed="${it.id === active}">${
            it.color ? `<span class="pill-dot" style="background:${it.color}"></span>` : ''
          }${esc(it.label)}</button>`
        )
        .join('')}
    </nav>`;
}

/** The Everyone / Joint / Janne / Christian filter from the story circles. */
const ownerFilter = (state) => (state.filters && state.filters.owner) || 'ALL';
const ownerName = (owner) => (owner === 'ALL' ? 'everyone' : owner);

/** Holdings value per owner in the display currency. Account platforms decide the owner. */
export function investmentsByOwner(state) {
  const ccy = state.displayCurrency || 'DKK';
  const out = {};
  for (const h of state.holdings || []) {
    const account = INVESTMENT_ACCOUNTS.find((a) => a.platform === h.platform);
    // Demant employee shares are owned jointly: they follow the holding's own owner.
    const owner = account && h.platform !== 'EquatePlus' ? account.owner : h.owner || 'Joint';
    out[owner] = (out[owner] || 0) + computeHoldingMetrics(h, ccy).marketValue;
  }
  // Cash left in accounts with imported trades (their holdings are already in state.holdings).
  for (const a of valuedAccounts()) {
    if (a.type === 'employee_shares' || !a.cash) continue;
    const account = INVESTMENT_ACCOUNTS.find((x) => x.platform === a.platform);
    const owner = account ? account.owner : a.owner;
    out[owner] = (out[owner] || 0) + convertCurrency(a.cash, 'DKK', ccy);
  }
  return out;
}

// ---------- Overview ----------

export function renderHouseholdOverview(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  const o = householdOverview({ household: h, investmentsByOwner: investmentsByOwner(state), owner });
  const parts = [
    { key: 'inv', label: 'Investments', value: o.investments, tab: 'investments' },
    { key: 'prop', label: 'Property equity', value: o.propertyEquity, tab: 'properties' },
    { key: 'pen', label: 'Pension', value: o.pension, tab: 'pension' },
  ];
  const positive = parts.reduce((t, p) => t + Math.max(0, p.value), 0) || 1;
  const m = o.monthly;
  const empty = !h.properties.some((p) => Number(p.value) > 0) && !h.pensions.length && !h.spending.length;

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">${owner === 'ALL' ? 'Household' : esc(owner)}</h1>
      <p class="card-subtitle">${
        owner === 'ALL'
          ? 'Everything you own minus what you owe, for Janne, Christian and what you own together.'
          : owner === 'Joint'
            ? 'What you own together, minus what you owe on it.'
            : `What ${esc(owner)} owns, minus what ${esc(owner)} owes.`
      }</p>
      <div class="esp-kpis">
        ${kpi('Net worth', kpiMoney(o.netWorth, ccy), `Investments ${money(o.investments)} · property equity ${money(o.propertyEquity)} · pension ${money(o.pension)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${(owner === 'ALL' ? o.people : [])
          .map((p) =>
            kpi(
              esc(p.owner),
              kpiMoney(p.total, ccy),
              [p.investments ? `investments ${money(p.investments)}` : '', p.propertyEquity ? `property ${money(p.propertyEquity)}` : '', p.pension ? `pension ${money(p.pension)}` : '']
                .filter(Boolean)
                .join(' · ') || 'Nothing added yet',
              '',
              p.owner === 'Joint' ? 'esp-kpi-wide' : ''
            )
          )
          .join('')}
      </div>
      ${empty ? '<p class="esp-info">Add your properties, pensions and monthly spending in their tabs, and they show up here.</p>' : ''}
    </section>

    <section class="card">
      <h2 class="card-title">What it's made of</h2>
      <div class="hh-stack" role="img" aria-label="${parts.map((p) => `${p.label} ${formatCurrency(p.value, ccy)}`).join(', ')}">
        ${parts.map((p) => `<i class="hh-seg hh-seg-${p.key}" style="flex-grow:${Math.max(0, p.value).toFixed(0)}"></i>`).join('')}
      </div>
      <ul class="esp-stats">
        ${parts
          .map(
            (p) => `<li><span><i class="esp-key hh-seg-${p.key}"></i><button type="button" class="hh-link" data-tab="${p.tab}">${p.label}</button></span><strong>${money(p.value)} <em>${esc(((Math.max(0, p.value) / positive) * 100).toFixed(0))}%</em></strong></li>`
          )
          .join('')}
        <li><span>Property value</span><strong>${money(o.propertyValue)}</strong></li>
        <li><span>Mortgages and loans</span><strong class="neg">−${money(o.propertyDebt)}</strong></li>
      </ul>
    </section>

    <section class="card">
      <h2 class="card-title">Every month</h2>
      <ul class="esp-stats">
        <li><span><button type="button" class="hh-link" data-tab="spending">Household spending</button></span><strong class="neg">−${money(m.spending)}</strong></li>
        <li><span><button type="button" class="hh-link" data-tab="properties">Home: loans and costs</button></span><strong class="neg">−${money(m.housingCost)}</strong></li>
        <li><span><button type="button" class="hh-link" data-tab="properties">Rentals after loans and costs</button></span><strong class="${m.rentalCashFlow >= 0 ? 'pos' : 'neg'}">${money(m.rentalCashFlow, { showSign: true })}</strong></li>
        <li><span><button type="button" class="hh-link" data-tab="airbnb">Airbnb, average of the last 12 months</button></span><strong class="pos">${money(m.airbnbAverage, { showSign: true })}</strong></li>
        <li><span><button type="button" class="hh-link" data-tab="pension">Pension contributions</button></span><strong>${money(m.pensionContributions)}</strong></li>
      </ul>
    </section>`;
}

// ---------- Household spending ----------

function spendingItemForm(item = {}) {
  const cats = SPENDING_CATEGORIES.map((c) => `<option ${c === item.category ? 'selected' : ''}>${c}</option>`).join('');
  return `
    <form class="modal-form esp-form" data-hh-form="spending">
      <input type="hidden" name="id" value="${esc(item.id || '')}" />
      <div class="form-grid">
        <div class="form-field"><label>What</label><input name="name" required value="${esc(item.name || '')}" placeholder="e.g. Groceries, Netflix" /></div>
        <div class="form-field"><label>Category</label><select name="category">${cats}</select></div>
        <div class="form-field"><label>Amount</label><input name="amount" type="number" min="0" step="any" inputmode="decimal" required value="${esc(item.amount ?? '')}" /></div>
        <div class="form-field"><label>How often</label><select name="frequency">
          <option value="monthly" ${item.frequency !== 'yearly' && item.frequency !== 'quarterly' ? 'selected' : ''}>Every month</option>
          <option value="quarterly" ${item.frequency === 'quarterly' ? 'selected' : ''}>Every quarter</option>
          <option value="yearly" ${item.frequency === 'yearly' ? 'selected' : ''}>Once a year</option>
        </select></div>
        <div class="form-field"><label>Paid by</label><select name="owner">${ownerOptions(item.owner || 'Joint')}</select></div>
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">${item.id ? 'Save' : 'Add expense'}</button></div>
    </form>`;
}

export function renderSpendingView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  const s = spendingSummary(h.spending);
  const top = s.categories[0] ? s.categories[0].amount : 1;
  const byCat = SPENDING_CATEGORIES.concat(Object.keys(s.categories.reduce((a, c) => ({ ...a, [c.category]: 1 }), {})))
    .filter((c, i, arr) => arr.indexOf(c) === i)
    .map((c) => ({ c, items: h.spending.filter((x) => (x.category || 'Other') === c) }))
    .filter((g) => g.items.length);

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">Household spending</h1>
      <p class="card-subtitle">Fixed and regular expenses${owner === 'ALL' ? '' : ` paid by ${esc(owner)}`}. Yearly and quarterly ones are counted per month.</p>
      <div class="esp-kpis">
        ${kpi('Every month', kpiMoney(s.monthly, ccy), `${money(s.yearly)} a year`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${owner === 'ALL' ? OWNERS.map((o) => kpi(`Paid by ${o}`, kpiMoney(s.byOwner[o] || 0, ccy), '', '', o === 'Joint' ? 'esp-kpi-wide' : '')).join('') : ''}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">By category</h2>
      ${
        s.categories.length
          ? `<ul class="hh-bars">${s.categories
              .map(
                (c) => `<li><span>${esc(c.category)}</span><i style="width:${((c.amount / top) * 100).toFixed(1)}%"></i><strong>${money(c.amount)}</strong></li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No expenses yet. Add your first one below.</p>'
      }
    </section>

    <section class="card">
      <h2 class="card-title">Expenses</h2>
      ${
        byCat.length
          ? byCat
              .map(
                (g) => `
            <p class="esp-subhead">${esc(g.c)}</p>
            <ul class="esp-activity">${g.items
              .map(
                (it) => `<li>
                  <div><strong>${esc(it.name || it.category)}</strong><span>${esc(it.owner || 'Joint')} · ${it.frequency === 'yearly' ? `${money(it.amount)} a year` : it.frequency === 'quarterly' ? `${money(it.amount)} a quarter` : 'monthly'}</span></div>
                  <div class="esp-activity-right"><strong>${money(monthlyAmount(it))}</strong><span>a month</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete="spending:${esc(it.id)}" aria-label="Delete ${esc(it.name || '')}">×</button>
                  <details class="hh-edit"><summary>Edit</summary>${spendingItemForm(it)}</details>
                </li>`
              )
              .join('')}</ul>`
              )
              .join('')
          : '<p class="esp-empty">Nothing here yet.</p>'
      }
      <details class="esp-details" ${h.spending.length ? '' : 'open'}>
        <summary>Add an expense</summary>
        ${spendingItemForm({ owner: owner === 'ALL' ? 'Joint' : owner })}
      </details>
    </section>`;
}

// ---------- Investments ----------

const ACCOUNT_PLATFORMS = INVESTMENT_ACCOUNTS.map((a) => a.platform);

/** Holdings on platforms outside the three accounts, so they stay visible and editable. */
/** The household plan: strategy, monthly buys, tax and the PMI signal. */
const PLAN_TAB = { id: 'plan', label: 'Plan', owner: '', platform: '', color: '#c28a3a' };

const OTHER_ACCOUNT = { id: 'other', label: 'Other', owner: 'other platforms', platform: '' };

const ACCOUNT_TYPE_NOTE = {
  ask: 'Aktiesparekonto · 17% a year on the gain',
  depot: 'Normal account · share income 27/42% when sold',
  pension: 'Pension',
  employee_shares: 'Employee shares',
  other: 'Other account',
};

const price2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const timeOf = (ms) => (ms ? new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

/** The day's change: 'Today', or 'Last trading day' with its date when markets haven't traded today. */
function dayKpi(change, quoteTime, ccy, dkk) {
  const { label, day } = dayChangeLabel(quoteTime);
  return kpi(label, kpiMoney(dkk(change), ccy, { sign: true }), esc(day), change >= 0 ? 'pos' : 'neg');
}

/** Accounts worth showing: holdings, sold positions or cash left. An emptied old account is left out. */
const hasContent = (a) => a.positions.length || a.closed.length || Math.abs(a.cash) >= 0.5;

/** An account whose holdings come from its trades (Saxo export), valued at live prices. */
function tradeAccountCard(a, money, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const income = a.dividends + a.interest + a.otherIncome;
  const commission = a.fees - a.fxCost;
  const holdings = a.positions
    .map((p) => {
      const pct = p.gainPct;
      const priceText = p.stale
        ? 'no live price · shown at cost'
        : `${whole(p.quantity)} × ${price2(p.price)} ${esc(p.priceCurrency)}`;
      return `<li>
        <div><strong>${esc(p.name)}</strong><span>${priceText} · avg cost ${money(dkk(p.avgCost))}</span></div>
        <div class="esp-activity-right"><strong>${money(dkk(p.value))}</strong><span class="${p.gain >= 0 ? 'pos' : 'neg'}">${money(dkk(p.gain), { showSign: true })} (${esc(formatPercent(pct))})</span></div>
      </li>`;
    })
    .join('');
  const closed = a.closed
    .map(
      (p) => `<li>
        <div><strong>${esc(p.name)}</strong><span>${p.trades} trade${p.trades === 1 ? '' : 's'} · costs ${money(dkk(p.fees))}</span></div>
        <div class="esp-activity-right"><strong class="${p.realised >= 0 ? 'pos' : 'neg'}">${money(dkk(p.realised), { showSign: true })}</strong><span>realised</span></div>
      </li>`
    )
    .join('');
  const trades = a.trades
    .map((t) => {
      const amount = Number(t.amount) || 0;
      const what = t.security_name ? `${esc(t.type)} · ${esc(t.security_name)}` : esc(t.type);
      const detail = [fmtDate(t.trade_date), t.description ? esc(t.description) : '', Number(t.fees) ? `costs ${money(dkk(Number(t.fees)))}` : '']
        .filter(Boolean)
        .join(' · ');
      return `<li>
        <div><strong>${what}</strong><span>${detail}</span></div>
        <div class="esp-activity-right"><strong class="${amount >= 0 ? 'pos' : ''}">${money(dkk(amount), { showSign: true })}</strong></div>
      </li>`;
    })
    .join('');

  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">${esc(a.name)}</h2>
          <p class="card-subtitle">${esc(a.owner)} · ${esc(ACCOUNT_TYPE_NOTE[a.type] || a.type)}</p>
        </div>
      </div>
      <div class="esp-kpis">
        ${kpi('Value', kpiMoney(dkk(a.total), ccy), `Holdings ${money(dkk(a.value))} · cash ${money(dkk(a.cash))}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Unrealised', kpiMoney(dkk(a.gain), ccy, { sign: true }), a.cost > 0 ? esc(formatPercent((a.gain / a.cost) * 100)) : '', a.gain >= 0 ? 'pos' : 'neg')}
        ${dayKpi(a.today, a.quoteTime, ccy, dkk)}
        ${kpi('Realised', kpiMoney(dkk(a.realised), ccy, { sign: true }), 'sold positions', a.realised >= 0 ? 'pos' : 'neg')}
        ${kpi('Costs paid', kpiMoney(dkk(a.fees), ccy), `commission ${money(dkk(commission))} · currency ${money(dkk(a.fxCost))}`)}
        ${kpi('Dividends & interest', kpiMoney(dkk(income), ccy), `deposited ${money(dkk(a.deposits))}`)}
      </div>
      ${
        holdings
          ? `<ul class="esp-activity hh-holdings">${holdings}</ul>`
          : '<p class="esp-empty">No open positions.</p>'
      }
      ${
        closed
          ? `<details class="esp-details"><summary>Sold positions (${a.closed.length})</summary><ul class="esp-activity">${closed}</ul></details>`
          : ''
      }
      <details class="esp-details"><summary>Transactions (${a.trades.length})</summary><ul class="esp-activity">${trades}</ul></details>
    </section>`;
}

// ---------- Chart: accumulated profit after tax, from the trades ----------

/** The accounts' profit and realised profit today, at live prices. */
const liveProfit = (a) => ({
  type: a.type,
  owner: a.owner,
  profit: a.total - a.deposits - a.transfersIn,
  realised: a.realised + a.dividends + a.interest + a.otherIncome,
});

/**
 * Daily profit after tax for the shown accounts: history from the daily closes, today from the
 * live prices. Aktiesparekonto 17%; other accounts share income 27% / 42% above the year's limit.
 */
function accountRows(accounts) {
  const ids = new Set(accounts.map((a) => a.id));
  return tradeBook.rows.filter((r) => ids.has(r.account_id || `${r.owner}|${r.platform}|${r.account}`));
}

function profitAfterTax(state, accounts, history) {
  return profitAfterTaxSeries(history, taxOptionsFor(state), { date: todayIso(), accounts: accounts.map(liveProfit) });
}

/** The Yahoo period buttons, each with the profit after tax over that period. */
function periodStrip(full, ccy) {
  return `<div class="inst-timeframe-strip tb-periods" role="group" aria-label="Period">
    ${INSTRUMENT_TIMEFRAMES.map((tf) => {
      const s = rebaseSeries(full, periodStart(tf.id));
      const change = s.length ? s[s.length - 1].profit : null;
      const cls = change === null ? '' : change >= 0 ? 'pos' : 'neg';
      const v = change === null ? 0 : Math.round(convertCurrency(change, 'DKK', ccy));
      const text = change === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 10000 ? `${whole(Math.abs(v) / 1000)}k` : whole(Math.abs(v))}`;
      return `<button type="button" class="inst-tf-btn ${tradeBook.period === tf.id ? 'active' : ''}" data-tb-period="${tf.id}" aria-pressed="${tradeBook.period === tf.id}">
        <span class="inst-tf-label">${tf.label}</span><span class="inst-tf-ret num ${cls}">${esc(text)}</span>
      </button>`;
    }).join('')}
  </div>`;
}

/** Line chart: total profit after tax (solid, with area) and realised after tax (dashed steps). */
function tradeProfitChart(full, ccy) {
  const series = rebaseSeries(full, periodStart(tradeBook.period));
  if (series.length < 2) return `${periodStrip(full, ccy)}<p class="esp-empty">Not enough prices for this period yet.</p>`;
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const pts = series.map((p) => ({ date: p.date, profit: dkk(p.profit), realised: dkk(p.realised) }));
  const W = 600;
  const H = 220;
  const t0 = Date.parse(pts[0].date);
  const span = Math.max(1, Date.parse(pts[pts.length - 1].date) - t0);
  const all = pts.flatMap((p) => [p.profit, p.realised]);
  const top = Math.max(0, ...all);
  const bottom = Math.min(0, ...all);
  const pad = (top - bottom) * 0.08 || 1;
  const maxY = top + (top - bottom) * 0.3 + pad; // room for the legend at the top right
  const minY = bottom - (bottom < 0 ? pad : 0);
  const x = (d) => ((Date.parse(d) - t0) / span) * W;
  const y = (v) => H - ((v - minY) / (maxY - minY)) * H;
  const line = pts.map((p) => `${x(p.date).toFixed(1)},${y(p.profit).toFixed(1)}`).join(' ');
  let steps = '';
  pts.forEach((p, i) => {
    const px = x(p.date).toFixed(1);
    if (i > 0) steps += ` ${px},${y(pts[i - 1].realised).toFixed(1)}`;
    steps += ` ${px},${y(p.realised).toFixed(1)}`;
  });
  const zero = y(0).toFixed(1);
  const last = pts[pts.length - 1];
  const compact = (v) => esc(formatCurrency(v, ccy, { compact: true }));
  const data = esc(JSON.stringify(pts.map((p) => [p.date, Math.round(p.profit), Math.round(p.realised)])));
  const legend = `<div class="esp-legend tb-chart-legend">
      <span><i class="esp-swatch esp-swatch-value"></i>Total ${esc(formatCurrency(Math.round(last.profit), ccy, { showSign: true }))}</span>
      <span><i class="esp-swatch esp-swatch-realised"></i>Realised ${esc(formatCurrency(Math.round(last.realised), ccy, { showSign: true }))}</span>
    </div>`;
  return `
    ${periodStrip(full, ccy)}
    <div class="esp-chart tb-chart" data-hover-chart="${data}" data-ccy="${esc(ccy)}" data-t0="${t0}" data-span="${span}">
      <span class="esp-chart-max" style="top:${Math.max(0, (y(top) / H) * 200 - 16).toFixed(0)}px">${compact(top)}</span>
      ${bottom < 0 ? `<span class="esp-chart-min">${compact(bottom)}</span>` : ''}
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
        aria-label="Profit after tax from ${esc(fmtDate(pts[0].date))} to today, now ${esc(formatCurrency(last.profit, ccy))}; realised after tax ${esc(formatCurrency(last.realised, ccy))}">
        <defs>
          <linearGradient id="tbArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7e9172" stop-opacity="0.25" />
            <stop offset="100%" stop-color="#7e9172" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        <line x1="0" x2="${W}" y1="${zero}" y2="${zero}" class="esp-chart-zero" />
        <polygon points="0,${zero} ${line} ${W},${zero}" fill="url(#tbArea)" />
        <polyline points="${steps.trim()}" class="esp-chart-realised" />
        <polyline points="${line}" class="esp-chart-value" />
        <line class="tb-cross hidden" x1="0" x2="0" y1="0" y2="${H}" />
      </svg>
      <div class="tb-tip hidden" aria-live="polite"></div>
      ${legend}
      <div class="esp-chart-axis"><span>${esc(fmtDate(pts[0].date))}</span><span>Today</span></div>
    </div>
    <p class="tb-note">Realised and unrealised profit, costs included, as if it were all taxed that day: aktiesparekonto 17%; normal account as share income, 27% on what is left of the year's limit after other share income (see the table below), 42% above. A loss counts at the rate it saves.</p>`;
}

// ---------- Chart: gross profit -> fees -> tax -> net profit (waterfall) ----------

/**
 * Share income realised outside the trade accounts, for the 27% limit: Demant sales (the
 * employee's, from the Employee Shares tab) and the rows of the share_income table.
 */
function otherShareIncome(state) {
  const employee = INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus')?.owner || 'Janne';
  const demant = (state.employeePlan?.sales || []).map((x) => ({
    owner: employee,
    date: x.date,
    source: 'Demant sale',
    amount: Number(x.amount) || (Number(x.shares) || 0) * (Number(x.price) || 0),
    auto: true,
  }));
  return [...demant, ...tradeBook.shareIncome.map((r) => ({ ...r, auto: false }))].sort((a, b) =>
    String(a.date).localeCompare(String(b.date))
  );
}

/** (owner, date) -> tax options: that year's 27% limit, less what the owner had used by then. */
function taxOptionsFor(state) {
  const used = shareIncomeUsed(otherShareIncome(state));
  return (owner, date) => ({
    threshold: taxYear(Number(String(date).slice(0, 4)) || new Date().getFullYear()).threshold,
    used: used(owner, date),
    askPct: ASK_TAX,
    lowPct: SHARE_TAX_LOW,
    highPct: SHARE_TAX_HIGH,
  });
}

/**
 * Waterfall: the gross profit, what fees and tax take off (or give back), and the net profit.
 * Totals are dark bars from zero; changes float between the running totals.
 */
function pnlWaterfall(b, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const steps = [
    { label: 'Gross P&L', kind: 'total', from: 0, to: dkk(b.gross) },
    { label: 'Fees', kind: 'change', from: dkk(b.gross), to: dkk(b.gross - b.fees) },
    { label: 'Tax', kind: 'change', from: dkk(b.profit), to: dkk(b.net) },
    { label: 'Net P&L', kind: 'total', from: 0, to: dkk(b.net) },
  ];
  const W = 340;
  const H = 210;
  const top = 26; // room for value labels
  const bottom = 26; // room for category labels
  const vals = steps.flatMap((st) => [st.from, st.to]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const y = (v) => top + ((max - v) / span) * (H - top - bottom);
  const slot = W / steps.length;
  const bw = Math.min(56, slot * 0.56);
  const short = (v) => formatCurrency(Math.round(v), ccy, { compact: Math.abs(v) >= 10000, showSign: true });
  const bars = steps
    .map((st, i) => {
      const x = i * slot + (slot - bw) / 2;
      const y1 = Math.min(y(st.from), y(st.to));
      const h = Math.max(2, Math.abs(y(st.from) - y(st.to)));
      const delta = st.to - st.from;
      const cls = st.kind === 'total' ? 'tb-wf-total' : delta < 0 ? 'tb-wf-down' : 'tb-wf-up';
      const value = st.kind === 'total' ? st.to : delta;
      const up = st.kind === 'total' ? st.to >= 0 : delta >= 0;
      const labelY = up ? y1 - 7 : y1 + h + 15;
      // Connector from this bar's end to the next bar.
      const next = steps[i + 1];
      const link = next ? `<line class="tb-wf-link" x1="${(x + bw).toFixed(1)}" x2="${((i + 1) * slot + (slot - bw) / 2).toFixed(1)}" y1="${y(st.to).toFixed(1)}" y2="${y(st.to).toFixed(1)}" />` : '';
      return `
        <rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4"><title>${esc(st.label)} ${esc(formatCurrency(value, ccy, { showSign: true }))}</title></rect>
        ${link}
        <text class="tb-wf-value" x="${(x + bw / 2).toFixed(1)}" y="${labelY.toFixed(1)}">${esc(short(value))}</text>
        <text class="tb-wf-label" x="${(x + bw / 2).toFixed(1)}" y="${H - 6}">${esc(st.label)}</text>`;
    })
    .join('');
  return `
    <svg class="tb-wf" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Gross profit ${esc(formatCurrency(dkk(b.gross), ccy))}, fees ${esc(formatCurrency(-dkk(b.fees), ccy))}, tax ${esc(formatCurrency(-dkk(b.tax), ccy))}, net profit ${esc(formatCurrency(dkk(b.net), ccy))}">
      <line class="esp-chart-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" />
      ${bars}
    </svg>`;
}

/** The breakdown card: waterfall for all shown accounts, then the figures per account. */
function pnlCard(state, accounts, history, ccy) {
  const tax = taxOptionsFor(state);
  const b = periodPnl({
    history,
    live: pnlBreakdown(accounts, tax, todayIso()).accounts,
    rows: accountRows(accounts),
    start: periodStart(tradeBook.period),
    taxOptions: tax,
    today: todayIso(),
  });
  const period = INSTRUMENT_TIMEFRAMES.find((tf) => tf.id === tradeBook.period);
  const periodText = !period || period.id === 'MAX' ? 'since the first trade' : `${period.label}, use the buttons above`;
  const money = (v, o) => esc(formatCurrency(convertCurrency(v, 'DKK', ccy), ccy, o));
  const rows = b.accounts
    .filter((a) => Math.abs(a.gross) >= 0.5 || Math.abs(a.fees) >= 0.5)
    .map(
      (a) => `<li>
        <div><strong>${esc(a.name)}</strong><span>gross ${money(a.gross, { showSign: true })} · fees ${money(-a.fees, { showSign: true })} · tax ${money(-a.tax, { showSign: true })}</span></div>
        <div class="esp-activity-right"><strong class="${a.net >= 0 ? 'pos' : 'neg'}">${money(a.net, { showSign: true })}</strong><span>net</span></div>
      </li>`
    )
    .join('');
  return `
    <section class="card">
      <h2 class="card-title">Where the profit went</h2>
      <p class="card-subtitle">Gross profit, fees, tax and what is left · ${esc(periodText)} · as if all sold today</p>
      ${pnlWaterfall(b, ccy)}
      <p class="tb-note">Fees: commission ${money(Math.round(b.commission))} · currency paid ${money(Math.round(b.fxPaid))} · ${tradeBook.period === 'MAX' ? 'currency fee if sold' : 'change in currency fee if sold'} ${money(Math.round(b.fxExit))}. Tax as in the chart above${b.tax < 0 ? '; here a loss outweighs the tax, so tax gives back' : ''}.</p>
      ${rows ? `<ul class="esp-activity">${rows}</ul>` : ''}
    </section>`;
}

// ---------- Table: the 27% limit on share income ----------

/**
 * Per person, this year: the limit, what other share income (Demant sales, rows of the
 * share_income table) has used, what the normal accounts would add if sold today, and what is left.
 */
function shareLimitCard(state, accounts, ccy) {
  const year = new Date().getFullYear();
  const threshold = taxYear(year).threshold;
  const money = (v, o) => esc(formatCurrency(convertCurrency(Math.round(v), 'DKK', ccy), ccy, o));
  const entries = otherShareIncome(state).filter((e) => String(e.date).startsWith(String(year)));
  const depots = accounts.filter((a) => a.type !== 'ask' && a.type !== 'employee_shares' && Math.abs(a.total) >= 0.5);
  const owners = [...new Set([...entries.map((e) => e.owner), ...depots.map((a) => a.owner)])].filter((o) => o !== 'Joint');
  const tax = { threshold, lowPct: SHARE_TAX_LOW, highPct: SHARE_TAX_HIGH };
  const people = owners
    .map((owner) => {
      const mine = entries.filter((e) => e.owner === owner);
      const used = mine.reduce((t, e) => t + e.amount, 0);
      const accs = depots.filter((a) => a.owner === owner);
      const ifSold = accs.reduce((t, a) => t + (a.total - a.deposits - a.transfersIn), 0);
      const total = used + ifSold;
      const left = Math.max(0, threshold - Math.max(0, total));
      const rows = [
        ...mine.map(
          (e) => `<tr><td>${esc(e.source)}<span>${esc(fmtDate(e.date))}${e.auto ? ' · from Employee Shares' : e.note ? ` · ${esc(e.note)}` : ''}</span></td><td class="num">${money(e.amount)}${
            e.auto ? '' : ` <button type="button" class="icon-btn danger" data-share-income-delete="${esc(e.id)}" aria-label="Delete ${esc(e.source)}">×</button>`
          }</td></tr>`
        ),
        ...accs.map(
          (a) => `<tr><td>${esc(a.platform)} · ${esc(a.name)}<span>if all sold today</span></td><td class="num">${money(a.total - a.deposits - a.transfersIn, { showSign: true })}</td></tr>`
        ),
      ].join('');
      return `
        <h3 class="tb-limit-owner">${esc(owner)}</h3>
        <table class="tb-limit">
          <tbody>
            <tr class="tb-limit-head"><td>Limit at 27%</td><td class="num">${money(threshold)}</td></tr>
            ${rows || '<tr><td colspan="2" class="tb-limit-empty">No share income yet this year</td></tr>'}
          </tbody>
          <tfoot>
            <tr><td>Share income ${year}</td><td class="num">${money(total)}</td></tr>
            <tr><td>Left at 27%</td><td class="num"><strong>${money(left)}</strong></td></tr>
            <tr><td>Tax on it</td><td class="num">${money(shareIncomeTax(total, tax))}</td></tr>
          </tfoot>
        </table>
        <p class="tb-note">${left > 0 ? `The next ${money(left)} of share income is taxed at 27%, after that 42%.` : 'Any more share income this year is taxed at 42%, and a loss saves 42%.'}</p>`;
    })
    .join('');
  const form = tradeBook.shareIncomeReady
    ? `<details class="esp-details">
        <summary>Add other share income</summary>
        <form class="tb-limit-form" data-share-income-form>
          <div class="form-field"><label>Person</label><select name="owner"><option>Janne</option><option>Christian</option></select></div>
          <div class="form-field"><label>Date</label><input name="date" type="date" required value="${esc(todayIso())}" /></div>
          <div class="form-field"><label>What</label><input name="source" required placeholder="e.g. Sale at Nordnet, dividend" /></div>
          <div class="form-field"><label>Amount (DKK, loss as minus)</label><input name="amount" type="number" step="0.01" required inputmode="decimal" /></div>
          <button type="submit" class="btn btn-primary btn-sm">Add</button>
        </form>
      </details>`
    : '<p class="tb-note">Other share income can be added here once the share_income table exists in the database.</p>';
  return `
    <section class="card">
      <h2 class="card-title">27% limit ${year}</h2>
      <p class="card-subtitle">Share income per person: ${money(threshold)} is taxed at 27%, the rest at 42%</p>
      ${people || '<p class="esp-empty">No share income this year.</p>'}
      ${form}
    </section>`;
}

/** Saxo Bank (or any platform with imported trades): one card per account. */
function renderTradeAccounts(container, state, account, accounts) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const shown = accounts.filter(hasContent);
  const history = profitHistory(accountRows(shown), tradeBook.history);
  const total = shown.reduce((t, a) => t + a.total, 0);
  const gain = shown.reduce((t, a) => t + a.gain, 0);
  const cost = shown.reduce((t, a) => t + a.cost, 0);
  const today = shown.reduce((t, a) => t + a.today, 0);
  const missing = shown.reduce((t, a) => t + a.missing, 0);
  const status = tradeBook.busy
    ? 'Fetching live prices…'
    : tradeBook.quotesAt
      ? `Live prices ${esc(timeOf(tradeBook.quotesAt))}${missing ? ` · ${missing} without a price` : ''}`
      : 'No live prices yet';

  container.innerHTML = `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">${esc(account.label)}</h1>
          <p class="card-subtitle">${esc(account.owner)} · from the imported trades · ${status}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh-quotes ${tradeBook.busy ? 'disabled' : ''}>Refresh</button>
      </div>
      <div class="esp-kpis">
        ${kpi('Value', kpiMoney(dkk(total), ccy), 'holdings and cash', 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Unrealised', kpiMoney(dkk(gain), ccy, { sign: true }), cost > 0 ? esc(formatPercent((gain / cost) * 100)) : '', gain >= 0 ? 'pos' : 'neg')}
        ${dayKpi(today, Math.max(0, ...shown.map((a) => a.quoteTime || 0)), ccy, dkk)}
      </div>
      ${tradeBook.quoteError ? `<p class="esp-empty">${esc(tradeBook.quoteError)}</p>` : ''}
    </section>
    <section class="card">
      <h2 class="card-title">Profit after tax</h2>
      <p class="card-subtitle">Accumulated profit, total and realised</p>
      ${tradeProfitChart(profitAfterTax(state, shown, history), ccy)}
    </section>
    ${pnlCard(state, shown, history, ccy)}
    ${shareLimitCard(state, shown, ccy)}
    ${shown.map((a) => tradeAccountCard(a, money, ccy)).join('')}`;
}

function renderBrokerView(container, state, account, owner = 'ALL') {
  if (account.id !== 'other') {
    const accounts = platformAccounts(account.platform, owner);
    if (accounts.length) {
      renderTradeAccounts(container, state, account, accounts);
      return;
    }
  }
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const isOther = account.id === 'other';
  const holdings = (state.holdings || [])
    .filter((h) =>
      isOther
        ? !ACCOUNT_PLATFORMS.includes(h.platform) && (owner === 'ALL' || (h.owner || 'Joint') === owner)
        : h.platform === account.platform
    )
    .map((h) => computeHoldingMetrics(h, ccy))
    .sort((a, b) => b.marketValue - a.marketValue);
  const value = holdings.reduce((t, h) => t + h.marketValue, 0);
  const cost = holdings.reduce((t, h) => t + h.costBasis, 0);
  const gain = value - cost;
  const today = holdings.reduce((t, h) => t + h.dailyChange, 0);

  container.innerHTML = `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">${esc(account.label)}</h1>
          <p class="card-subtitle">${isOther ? 'Holdings on other platforms' : esc(account.owner)} · ${holdings.length} holding${holdings.length === 1 ? '' : 's'}</p>
        </div>
        ${isOther ? '' : `<button type="button" class="btn btn-primary btn-sm" data-add-holding="${esc(account.platform)}|${esc(account.owner)}">+ Add</button>`}
      </div>
      <div class="esp-kpis">
        ${kpi('Value', kpiMoney(value, ccy), `Cost ${money(cost)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Return', kpiMoney(gain, ccy, { sign: true }), cost > 0 ? esc(formatPercent((gain / cost) * 100)) : '', gain >= 0 ? 'pos' : 'neg')}
        ${kpi('Today', kpiMoney(today, ccy, { sign: true }), '', today >= 0 ? 'pos' : 'neg')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Holdings</h2>
      ${
        holdings.length
          ? `<ul class="esp-activity hh-holdings">${holdings
              .map(
                (h) => `<li>
                  <div><strong><i class="pill-dot" style="background:${getPlatformColor(h.platform)}"></i> ${esc(h.name)}</strong><span>${isOther ? `${esc(h.platform)} · ${esc(h.owner)} · ` : ''}${esc(h.ticker || h.assetType)} · ${esc(whole(h.quantity))} × ${esc(h.currentPrice.toLocaleString('en-US', { maximumFractionDigits: 2 }))} ${esc(h.nativeCurrency)}</span></div>
                  <div class="esp-activity-right"><strong>${money(h.marketValue)}</strong><span class="${h.unrealizedGain >= 0 ? 'pos' : 'neg'}">${money(h.unrealizedGain, { showSign: true })} (${esc(formatPercent(h.returnPct))})</span></div>
                  <span class="hh-row-actions">
                    <button type="button" class="icon-btn" data-price-holding="${esc(h.id)}" aria-label="Update price of ${esc(h.name)}">Price</button>
                    <button type="button" class="icon-btn" data-edit-holding="${esc(h.id)}" aria-label="Edit ${esc(h.name)}">Edit</button>
                    <button type="button" class="icon-btn danger" data-delete-holding="${esc(h.id)}" aria-label="Delete ${esc(h.name)}">×</button>
                  </span>
                </li>`
              )
              .join('')}</ul>`
          : `<p class="esp-empty">No holdings at ${esc(account.label)} yet. Tap <strong>+ Add</strong>${
              account.id === 'nordnet' ? ', or import a Nordnet CSV file under Settings → CSV imports' : ''
            }.</p>`
      }
    </section>`;
}

export function renderInvestmentsView(container, state, uiState) {
  const owner = ownerFilter(state);
  const others = (state.holdings || []).filter(
    (h) => !ACCOUNT_PLATFORMS.includes(h.platform) && (owner === 'ALL' || (h.owner || 'Joint') === owner)
  );
  const accounts = [
    PLAN_TAB,
    ...INVESTMENT_ACCOUNTS.filter((a) => owner === 'ALL' || a.owner === owner),
    ...(others.length ? [OTHER_ACCOUNT] : []),
  ].map((a) => ({ ...a, color: a.color || (a.platform ? getPlatformColor(a.platform) : '#a89888') }));
  if (!accounts.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Investments</h1><p class="esp-empty">No investment accounts for ${esc(ownerName(owner))}. Choose Everyone, Janne or Christian at the top.</p></section>`;
    return;
  }
  const active = accounts.find((a) => a.id === state.investmentsView) || accounts[0];
  container.innerHTML = `${picker('investments', accounts, active.id)}<div id="hhSubview" class="hh-subview"></div>`;
  const sub = container.querySelector('#hhSubview');
  if (active.id === 'plan') renderPlanView(sub, state);
  else if (active.id === 'equateplus') renderEmployeeSharesView(sub, state, uiState);
  else renderBrokerView(sub, state, active, owner);
}

// ---------- Properties ----------

export function renderPropertiesView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  if (!h.properties.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Properties</h1><p class="esp-empty">No properties for ${esc(ownerName(owner))}. Choose Everyone, Joint or Christian at the top.</p></section>`;
    return;
  }
  const items = h.properties.map((p) => ({ id: p.id, label: p.name }));
  const p = h.properties.find((x) => x.id === state.propertyView) || h.properties[0];
  const s = propertySummary(p);
  const rental = p.kind === 'rental';

  container.innerHTML = `
    ${picker('properties', items, p.id)}
    <section class="card">
      <h1 class="card-title">${esc(p.name)}</h1>
      <p class="card-subtitle">${esc(p.owner)} · ${rental ? 'rental' : 'your home'}</p>
      <div class="esp-kpis">
        ${kpi('Equity', kpiMoney(s.equity, ccy), `Value ${money(s.value)} − loans ${money(s.debt)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Loan to value', esc(s.loanToValuePct.toFixed(0)) + '<small>%</small>', `${money(s.interestMonthly)} interest a month`)}
        ${
          rental
            ? kpi('Every month', kpiMoney(s.monthlyCashFlow, ccy, { sign: true }), `Rent ${money(s.rent)} − costs − loans`, s.monthlyCashFlow >= 0 ? 'pos' : 'neg')
            : kpi('Every month', kpiMoney(-(s.costs + s.loanPayments), ccy, { sign: true }), 'Loans and costs', 'neg')
        }
        ${rental ? kpi('Gross yield', esc(s.grossYieldPct.toFixed(1)) + '<small>%</small>', 'Rent a year ÷ value', '', 'esp-kpi-wide') : ''}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Value and running costs</h2>
      <form class="modal-form esp-form" data-hh-form="property">
        <input type="hidden" name="id" value="${esc(p.id)}" />
        <div class="form-grid">
          <div class="form-field"><label>Estimated value</label><input name="value" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.value || '')}" /></div>
          <div class="form-field"><label>Costs a month (owners' association, tax, insurance…)</label><input name="monthlyCosts" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.monthlyCosts || '')}" /></div>
          ${rental ? `<div class="form-field"><label>Rent a month</label><input name="monthlyRent" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.monthlyRent || '')}" /></div>` : ''}
          <div class="form-field"><label>Value checked on</label><input name="valuedOn" type="date" value="${esc(p.valuedOn || '')}" /></div>
        </div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Save</button></div>
      </form>
    </section>

    <section class="card">
      <h2 class="card-title">Loans</h2>
      ${
        p.loans.length
          ? `<ul class="esp-activity">${p.loans
              .map(
                (l) => `<li>
                  <div><strong>${esc(l.lender || 'Loan')}</strong><span>${esc(Number(l.ratePct) || 0)}% interest · ${money(l.monthlyPayment)} a month</span></div>
                  <div class="esp-activity-right"><strong>${money(l.balance)}</strong><span>left</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete-loan="${esc(p.id)}:${esc(l.id)}" aria-label="Delete loan ${esc(l.lender || '')}">×</button>
                </li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No loans added.</p>'
      }
      <details class="esp-details" ${p.loans.length ? '' : 'open'}>
        <summary>Add a loan</summary>
        <form class="modal-form esp-form" data-hh-form="loan">
          <input type="hidden" name="propertyId" value="${esc(p.id)}" />
          <div class="form-grid">
            <div class="form-field"><label>Lender and loan</label><input name="lender" required placeholder="e.g. Totalkredit F5" /></div>
            <div class="form-field"><label>Balance left</label><input name="balance" type="number" min="0" step="any" inputmode="decimal" required /></div>
            <div class="form-field"><label>Interest (%)</label><input name="ratePct" type="number" min="0" step="any" inputmode="decimal" /></div>
            <div class="form-field"><label>Payment a month (after tax)</label><input name="monthlyPayment" type="number" min="0" step="any" inputmode="decimal" /></div>
          </div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Add loan</button></div>
        </form>
      </details>
    </section>`;
}

// ---------- Pension ----------

function pensionForm(item = {}) {
  return `
    <form class="modal-form esp-form" data-hh-form="pensions">
      <input type="hidden" name="id" value="${esc(item.id || '')}" />
      <div class="form-grid">
        <div class="form-field"><label>Name</label><input name="name" required value="${esc(item.name || '')}" placeholder="e.g. Ratepension, Aldersopsparing" /></div>
        <div class="form-field"><label>Provider</label><input name="provider" value="${esc(item.provider || '')}" placeholder="e.g. PFA, Nordnet" /></div>
        <div class="form-field"><label>Owner</label><select name="owner">${ownerOptions(item.owner || 'Janne')}</select></div>
        <div class="form-field"><label>Balance</label><input name="balance" type="number" min="0" step="any" inputmode="decimal" required value="${esc(item.balance ?? '')}" /></div>
        <div class="form-field"><label>Paid in a month</label><input name="monthlyContribution" type="number" min="0" step="any" inputmode="decimal" value="${esc(item.monthlyContribution ?? '')}" /></div>
        <div class="form-field"><label>Balance as of</label><input name="asOf" type="date" value="${esc(item.asOf || todayIso())}" /></div>
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">${item.id ? 'Save' : 'Add pension'}</button></div>
    </form>`;
}

export function renderPensionView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  const s = pensionSummary(h.pensions);

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">Pension</h1>
      <p class="card-subtitle">Balances from your pension providers. Update them when you get a statement.</p>
      <div class="esp-kpis">
        ${kpi('Total', kpiMoney(s.total, ccy), `${money(s.monthly)} paid in a month`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${owner === 'ALL' ? `${kpi('Janne', kpiMoney(s.byOwner.Janne || 0, ccy))}${kpi('Christian', kpiMoney(s.byOwner.Christian || 0, ccy))}` : ''}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Pension accounts</h2>
      ${
        h.pensions.length
          ? `<ul class="esp-activity">${[...h.pensions]
              .sort((a, b) => String(a.owner).localeCompare(String(b.owner)))
              .map(
                (p) => `<li>
                  <div><strong>${esc(p.name)}</strong><span>${esc(p.owner)}${p.provider ? ` · ${esc(p.provider)}` : ''}${p.asOf ? ` · ${esc(fmtDate(p.asOf))}` : ''}</span></div>
                  <div class="esp-activity-right"><strong>${money(p.balance)}</strong><span>${money(p.monthlyContribution)} a month</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete="pensions:${esc(p.id)}" aria-label="Delete ${esc(p.name)}">×</button>
                  <details class="hh-edit"><summary>Edit</summary>${pensionForm(p)}</details>
                </li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No pension accounts yet.</p>'
      }
      <details class="esp-details" ${h.pensions.length ? '' : 'open'}>
        <summary>Add a pension account</summary>
        ${pensionForm({ owner: owner === 'ALL' || owner === 'Joint' ? 'Janne' : owner })}
      </details>
    </section>`;
}

// ---------- Airbnb ----------

function bookingForm(item = {}, properties = []) {
  const props = properties
    .map((p) => `<option value="${esc(p.id)}" ${p.id === (item.propertyId || 'home') ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('');
  return `
    <form class="modal-form esp-form" data-hh-form="airbnb">
      <input type="hidden" name="id" value="${esc(item.id || '')}" />
      <div class="form-grid">
        <div class="form-field"><label>Check-in</label><input name="checkIn" type="date" required value="${esc(item.checkIn || todayIso())}" /></div>
        <div class="form-field"><label>Nights</label><input name="nights" type="number" min="1" step="1" inputmode="numeric" required value="${esc(item.nights ?? '')}" /></div>
        <div class="form-field"><label>Payout to you (after Airbnb fees)</label><input name="payout" type="number" min="0" step="any" inputmode="decimal" required value="${esc(item.payout ?? '')}" /></div>
        <div class="form-field"><label>Property</label><select name="propertyId">${props}</select></div>
        <div class="form-field span-2"><label>Guest or note</label><input name="note" value="${esc(item.note || '')}" /></div>
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">${item.id ? 'Save' : 'Add booking'}</button></div>
    </form>`;
}

export function renderAirbnbView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  const all = normalizeHousehold(state.household);
  const h = { ...filterHousehold(all, ownerFilter(state)), properties: all.properties };
  const s = airbnbSummary(h.airbnb);
  const top = Math.max(1, ...s.months.map((m) => m.income));
  const propName = (id) => (h.properties.find((p) => p.id === id) || { name: '' }).name;
  const monthLabel = (key) => new Date(`${key}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short' });

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">Airbnb</h1>
      <p class="card-subtitle">Bookings and what Airbnb paid out to you.</p>
      <div class="esp-kpis">
        ${kpi(`Income ${s.year}`, kpiMoney(s.yearIncome, ccy), `${whole(s.yearNights)} nights · ${money(s.perNight)} a night`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('A month on average', kpiMoney(s.monthlyAverage, ccy), 'Last 12 months')}
        ${kpi('Coming up', kpiMoney(s.upcomingIncome, ccy), `${s.upcomingCount} booking${s.upcomingCount === 1 ? '' : 's'}`)}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">The last 12 months</h2>
      <div class="hh-months" role="img" aria-label="Airbnb payouts per month for the last 12 months">
        ${s.months
          .map(
            (m) => `<div class="hh-month" title="${esc(m.key)}: ${esc(formatCurrency(m.income, ccy))}, ${m.nights} nights">
              <i style="height:${((m.income / top) * 100).toFixed(1)}%"></i><span>${esc(monthLabel(m.key))}</span>
            </div>`
          )
          .join('')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Bookings</h2>
      ${
        h.airbnb.length
          ? `<ul class="esp-activity">${[...h.airbnb]
              .sort((a, b) => String(b.checkIn).localeCompare(String(a.checkIn)))
              .map(
                (b) => `<li>
                  <div><strong>${esc(fmtDate(b.checkIn))}</strong><span>${esc(b.nights)} night${Number(b.nights) === 1 ? '' : 's'} · ${esc(propName(b.propertyId))}${b.note ? ` · ${esc(b.note)}` : ''}</span></div>
                  <div class="esp-activity-right"><strong>${money(b.payout)}</strong><span>${money((Number(b.payout) || 0) / Math.max(1, Number(b.nights) || 1))} a night</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete="airbnb:${esc(b.id)}" aria-label="Delete booking ${esc(fmtDate(b.checkIn))}">×</button>
                  <details class="hh-edit"><summary>Edit</summary>${bookingForm(b, h.properties)}</details>
                </li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No bookings yet.</p>'
      }
      <details class="esp-details" ${h.airbnb.length ? '' : 'open'}>
        <summary>Add a booking</summary>
        ${bookingForm({}, h.properties)}
      </details>
    </section>`;
}
