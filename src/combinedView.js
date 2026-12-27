// Investments → All investments: everything across EquatePlus, Saxo Bank and Nordnet in one place.

import { computeHoldingMetrics, formatCurrency, formatPercent, getPlatformColor } from './calculations.js';
import { INVESTMENT_ACCOUNTS } from './household.js';
import { SLEEVES, OTHER_SLEEVE, classifySleeve } from './investmentPlan.js';
import { computeEmployeePlanSummary } from './employeeShares.js';
import { valuedAccounts } from './tradeBook.js';
import { convertCurrency } from './calculations.js';
import { qubeBook, qubeSummary } from './qubeFund.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMPLOYEE = { id: 'employee', label: 'Demant', color: '#8a5a6b' };
const FUND = { id: 'fund', label: 'Qube fund', color: '#5f7a6b' };
const PLATFORMS = [...INVESTMENT_ACCOUNTS.map((a) => a.platform), 'Qube'];

/** Holdings on the three platforms with value, cost and owner (the platform's owner). */
export function combinedRows(holdings = [], owner = 'ALL', ccy = 'DKK') {
  return holdings
    .filter((h) => PLATFORMS.includes(h.platform))
    .map((h) => {
      const account = INVESTMENT_ACCOUNTS.find((a) => a.platform === h.platform);
      const m = computeHoldingMetrics(h, ccy);
      return {
        id: h.id,
        name: h.name,
        platform: h.platform,
        account: h.accountType || '',
        fromTrades: Boolean(h.fromTrades),
        owner: account ? account.owner : h.owner || 'Joint',
        part: h.platform === 'EquatePlus' ? 'employee' : classifySleeve(h),
        value: m.marketValue,
        cost: m.costBasis,
        gain: m.unrealizedGain,
        returnPct: m.returnPct,
      };
    })
    .filter((r) => r.value > 0 && (owner === 'ALL' || r.owner === owner));
}

/** The Qube fund as a row (qubeFund.js), half of it for one person; [] before the first purchase. */
export function qubeRows(household, owner = 'ALL', ccy = 'DKK', today = new Date().toISOString().slice(0, 10)) {
  const s = qubeSummary(qubeBook(household), today);
  if (!(s.paidKr > 0)) return [];
  const part = (v) => convertCurrency(owner === 'ALL' ? v : v / 2, 'DKK', ccy);
  return [{ id: 'qube', name: 'Qube fund', platform: 'Qube', account: '', fromTrades: false, owner: owner === 'ALL' ? 'Joint' : owner, part: 'fund', value: part(s.value), cost: part(s.paidKr), gain: part(s.gain), returnPct: s.returnPct }];
}

/**
 * Return before tax across the three platforms, the way each platform's own card counts it:
 * total = realised + unrealised.
 * - Accounts with trades (Saxo Bank, Nordnet): value + cash − money put in; realised = gains on
 *   sales (average cost) + dividends + interest + other income.
 * - Holdings without trades: unrealised = value − cost.
 * - EquatePlus (Demant): realised = sale value − what the sold shares cost; unrealised = value −
 *   cost of the shares still held (net cost, i.e. after the salary tax saved).
 * Returns { platforms: [{ platform, total, realised, unrealised, cost }], total, realised, unrealised, cost }.
 */
export function overallReturn({ rows = [], accounts = [], employeePlan = null, owner = 'ALL' }) {
  const out = new Map(PLATFORMS.map((p) => [p, { platform: p, total: 0, realised: 0, unrealised: 0, cost: 0 }]));
  for (const a of accounts) {
    if (a.type === 'employee_shares' || !out.has(a.platform)) continue;
    if (owner !== 'ALL' && a.owner !== owner) continue;
    const profit = a.total - a.deposits - a.transfersIn;
    const realised = a.realised + a.dividends + a.interest + a.otherIncome;
    const row = out.get(a.platform);
    row.total += profit;
    row.realised += realised;
    row.unrealised += profit - realised;
    row.cost += a.cost;
  }
  for (const r of rows) {
    if (r.platform === 'EquatePlus') continue;
    // Holdings worked out from trades are already counted with their account above.
    if (r.fromTrades) continue;
    const row = out.get(r.platform);
    row.total += r.gain;
    row.unrealised += r.gain;
    row.cost += r.cost;
  }
  const equateOwner = (INVESTMENT_ACCOUNTS.find((a) => a.id === 'equateplus') || {}).owner;
  if (employeePlan && !employeePlan.isDemo && (owner === 'ALL' || owner === equateOwner)) {
    const sum = computeEmployeePlanSummary(employeePlan);
    const realised = sum.saleValue - sum.costOfSold;
    const heldCost = sum.sharesHeld * sum.avgNetCost;
    const unrealised = sum.marketValue - heldCost;
    const row = out.get('EquatePlus');
    row.realised += realised;
    row.unrealised += unrealised;
    row.total += realised + unrealised;
    row.cost += heldCost;
  } else {
    // No real plan loaded: count the Demant holding's value − cost as unrealised.
    for (const r of rows.filter((x) => x.platform === 'EquatePlus')) {
      const row = out.get('EquatePlus');
      row.total += r.gain;
      row.unrealised += r.gain;
      row.cost += r.cost;
    }
  }
  const platforms = [...out.values()].filter((p) => p.total || p.cost);
  const add = (k) => platforms.reduce((t, p) => t + p[k], 0);
  return { platforms, total: add('total'), realised: add('realised'), unrealised: add('unrealised'), cost: add('cost') };
}

/** Totals per platform, in the fixed platform order. */
export function byPlatform(rows) {
  return PLATFORMS.map((platform) => {
    const mine = rows.filter((r) => r.platform === platform);
    const value = mine.reduce((t, r) => t + r.value, 0);
    const cost = mine.reduce((t, r) => t + r.cost, 0);
    return { platform, value, cost, gain: value - cost, returnPct: cost > 0 ? ((value - cost) / cost) * 100 : 0, count: mine.length, accounts: [...new Set(mine.map((r) => r.account).filter(Boolean))] };
  }).filter((p) => p.count > 0);
}

/** Split by part: tech, crypto, commodities, other, and the employee shares on their own. */
export function byPart(rows) {
  const total = rows.reduce((t, r) => t + r.value, 0);
  return [...SLEEVES, OTHER_SLEEVE, EMPLOYEE, FUND]
    .map((s) => {
      const value = rows.filter((r) => r.part === s.id).reduce((t, r) => t + r.value, 0);
      return { ...s, value, pct: total > 0 ? value / total : 0 };
    })
    .filter((s) => s.value > 0);
}

function donut(parts, total) {
  const R = 54;
  const r = 36;
  const C = 64;
  let at = 0;
  const p = (f, rad) => [C + rad * Math.sin(2 * Math.PI * f), C - rad * Math.cos(2 * Math.PI * f)];
  const slices = parts
    .map((s) => {
      const from = at;
      const to = Math.min(at + s.pct, at + 0.9999);
      at += s.pct;
      const [x1, y1] = p(from, R);
      const [x2, y2] = p(to, R);
      const [x3, y3] = p(to, r);
      const [x4, y4] = p(from, r);
      const big = to - from > 0.5 ? 1 : 0;
      return `<path d="M${x1.toFixed(2)},${y1.toFixed(2)} A${R},${R} 0 ${big} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${r},${r} 0 ${big} 0 ${x4.toFixed(2)},${y4.toFixed(2)} Z" fill="${s.color}" stroke="var(--bg-card)" stroke-width="2"><title>${esc(s.label)} ${Math.round(s.pct * 100)}%</title></path>`;
    })
    .join('');
  return `<svg class="cb-donut" viewBox="0 0 128 128" role="img" aria-label="Split of everything we own">${
    slices || `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="var(--bg-subtle)" stroke-width="${R - r}"/>`
  }<text x="${C}" y="${C + 5}" text-anchor="middle" class="cb-donut-big">${esc(Math.round(total / 1000).toLocaleString('en-US'))}k</text></svg>`;
}

export function renderCombinedView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  const owner = (state.filters && state.filters.owner) || 'ALL';
  const rows = [...combinedRows(state.holdings || [], owner, ccy), ...qubeRows(state.household, owner, ccy)];
  const value = rows.reduce((t, r) => t + r.value, 0);
  const cost = rows.reduce((t, r) => t + r.cost, 0);
  const gain = value - cost;
  const platforms = byPlatform(rows);
  const parts = byPart(rows);
  const maxPlatform = Math.max(1, ...platforms.map((p) => p.value));
  const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');
  const ret = overallReturn({ rows, accounts: valuedAccounts(), employeePlan: state.employeePlan, owner });

  if (!rows.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">All investments</h1><p class="esp-empty">No investments yet${owner === 'ALL' ? '' : ` for ${esc(owner)}`}.</p></section>`;
    return;
  }

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">All investments</h1>
      <p class="card-subtitle">Saxo Bank, Nordnet, EquatePlus and Qube together${owner === 'ALL' ? '' : ` for ${esc(owner)}`} · worth ${money(value)} now.</p>
      <div class="esp-kpis">
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Total return</span><strong class="esp-kpi-value esp-kpi-big">${sign(ret.total)}${esc(Math.round(Math.abs(ret.total)).toLocaleString('en-US'))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">profit before tax</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Realised</span><strong class="esp-kpi-value ${ret.realised >= 0 ? 'pos' : 'neg'}">${sign(ret.realised)}${esc(Math.round(Math.abs(ret.realised)).toLocaleString('en-US'))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">sales, dividends, interest</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Unrealised</span><strong class="esp-kpi-value ${ret.unrealised >= 0 ? 'pos' : 'neg'}">${sign(ret.unrealised)}${esc(Math.round(Math.abs(ret.unrealised)).toLocaleString('en-US'))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">${ret.cost > 0 ? esc(formatPercent((ret.unrealised / ret.cost) * 100)) : 'holdings'}</span></div>
      </div>
      <ul class="cb-returns">
        ${ret.platforms
          .map(
            (p) => `<li><span><i class="ip-swatch" style="background:${getPlatformColor(p.platform)}"></i>${esc(p.platform)}</span><span class="${p.total >= 0 ? 'pos' : 'neg'}">${sign(p.total)}${money(Math.abs(p.total))}</span><small>realised ${sign(p.realised)}${esc(Math.round(Math.abs(p.realised)).toLocaleString('en-US'))} · unrealised ${sign(p.unrealised)}${esc(Math.round(Math.abs(p.unrealised)).toLocaleString('en-US'))}</small></li>`
          )
          .join('')}
      </ul>
    </section>

    <section class="card">
      <h2 class="card-title">Per platform</h2>
      <ul class="cb-platforms">
        ${platforms
          .map(
            (p) => `<li>
              <div class="cb-row"><span><i class="ip-swatch" style="background:${getPlatformColor(p.platform)}"></i><strong>${esc(p.platform)}</strong></span><b>${money(p.value)}</b></div>
              <div class="ip-proj-bar"><i style="width:${((p.value / maxPlatform) * 100).toFixed(1)}%;background:${getPlatformColor(p.platform)}"></i></div>
              <div class="cb-sub"><span>${esc(p.accounts.join(' · ') || `${p.count} holding${p.count > 1 ? 's' : ''}`)}</span><span class="${p.gain >= 0 ? 'pos' : 'neg'}">${sign(p.gain)}${money(Math.abs(p.gain))} · ${esc(formatPercent(p.returnPct))}</span></div>
            </li>`
          )
          .join('')}
      </ul>
    </section>

    <section class="card">
      <h2 class="card-title">What we own</h2>
      <div class="ip-split">
        ${donut(parts, value)}
        <ul class="ip-sleeves">${parts
          .map((s) => `<li><span class="ip-swatch" style="background:${s.color}"></span><div><strong>${esc(s.label)}</strong></div><div class="esp-activity-right"><strong>${Math.round(s.pct * 100)}%</strong><span>${money(s.value)}</span></div></li>`)
          .join('')}</ul>
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">All holdings</h2>
      ${platforms
        .map(
          (p) => `<h3 class="cb-group"><i class="ip-swatch" style="background:${getPlatformColor(p.platform)}"></i>${esc(p.platform)}</h3>
          <ul class="esp-activity">${rows
            .filter((r) => r.platform === p.platform)
            .sort((a, b) => b.value - a.value)
            .map(
              (r) => `<li><div><strong>${esc(r.name)}</strong><span>${esc([r.account, r.owner].filter(Boolean).join(' · '))}</span></div><div class="esp-activity-right"><strong>${money(r.value)}</strong><span class="${r.gain >= 0 ? 'pos' : 'neg'}">${esc(formatPercent(r.returnPct))}</span></div></li>`
            )
            .join('')}</ul>`
        )
        .join('')}
    </section>`;
}
