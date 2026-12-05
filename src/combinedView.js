// Investments → Combined: everything across EquatePlus, Saxo Bank and Nordnet in one place.

import { computeHoldingMetrics, formatCurrency, formatPercent, getPlatformColor } from './calculations.js';
import { INVESTMENT_ACCOUNTS } from './household.js';
import { SLEEVES, OTHER_SLEEVE, classifySleeve } from './investmentPlan.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const EMPLOYEE = { id: 'employee', label: 'Demant', color: '#8a5a6b' };
const PLATFORMS = INVESTMENT_ACCOUNTS.map((a) => a.platform);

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
  return [...SLEEVES, OTHER_SLEEVE, EMPLOYEE]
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
  const rows = combinedRows(state.holdings || [], owner, ccy);
  const value = rows.reduce((t, r) => t + r.value, 0);
  const cost = rows.reduce((t, r) => t + r.cost, 0);
  const gain = value - cost;
  const platforms = byPlatform(rows);
  const parts = byPart(rows);
  const maxPlatform = Math.max(1, ...platforms.map((p) => p.value));
  const sign = (n) => (n > 0 ? '+' : n < 0 ? '−' : '');

  if (!rows.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Combined</h1><p class="esp-empty">No investments yet${owner === 'ALL' ? '' : ` for ${esc(owner)}`}.</p></section>`;
    return;
  }

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">Combined</h1>
      <p class="card-subtitle">Everything at EquatePlus, Saxo Bank and Nordnet${owner === 'ALL' ? '' : ` for ${esc(owner)}`}.</p>
      <div class="esp-kpis">
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Worth now</span><strong class="esp-kpi-value esp-kpi-big">${esc(Math.round(value).toLocaleString('en-US'))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">Put in ${money(cost)}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Return</span><strong class="esp-kpi-value ${gain >= 0 ? 'pos' : 'neg'}">${sign(gain)}${esc(Math.round(Math.abs(gain)).toLocaleString('en-US'))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">${cost > 0 ? esc(formatPercent((gain / cost) * 100)) : ''}</span></div>
      </div>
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
