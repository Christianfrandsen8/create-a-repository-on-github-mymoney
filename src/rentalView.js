// Cards for a rental backed by the udlejning tables (Properties → the rental). Tables and a chart
// only, no prose: the logic is in src/rental.js and CLAUDE.md.

import { quarterLabel } from './rental.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const daDay = (iso) => (iso ? iso.split('-').reverse().join('.') : '–');
const pct = (v) => `${v >= 0 ? '+' : '−'}${Math.abs(v * 100).toFixed(1)} %`;
const cap = (s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');

/** The area's kr/m² per quarter, the takeover quarter marked. */
function indexChart(v) {
  const pts = v.series;
  if (pts.length < 2) return '';
  const W = 320, H = 90, P = 6;
  const lo = Math.min(...pts.map((p) => p.krM2)) * 0.95, hi = Math.max(...pts.map((p) => p.krM2)) * 1.02;
  const x = (i) => P + (i / (pts.length - 1)) * (W - 2 * P);
  const y = (k) => P + (1 - (k - lo) / (hi - lo || 1)) * (H - 2 * P);
  const i0 = Math.max(0, pts.findIndex((p) => p.quarter === v.at.quarter));
  const d = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(p.krM2).toFixed(1)}`).join(' ');
  return `
      <svg viewBox="0 0 ${W} ${H}" class="hh-loan-svg" role="img" aria-label="kr/m² per quarter">
        <path d="${d}" class="hh-loan-paid" />
        <circle cx="${x(i0).toFixed(1)}" cy="${y(pts[i0].krM2).toFixed(1)}" r="3.5" class="hh-loan-dot" />
        <circle cx="${x(pts.length - 1).toFixed(1)}" cy="${y(pts[pts.length - 1].krM2).toFixed(1)}" r="3.5" class="hh-loan-dot" />
      </svg>
      <div class="hh-loan-axis"><span>${esc(quarterLabel(pts[0].quarter))}</span><span>● Køb · ● Seneste</span><span>${esc(quarterLabel(pts[pts.length - 1].quarter))}</span></div>`;
}

export function rentalValueCard(m, money) {
  const v = m.value;
  if (!v) return '';
  const p = m.property;
  return `
    <section class="card">
      <h2 class="card-title">Value</h2>
      ${indexChart(v)}
      <div class="table-wrap"><table class="tx-table mg-table">
        <tbody>
          <tr><td>Purchase price<br><small class="muted">${esc(daDay(p.koebsdato))} · ${esc(Number(p.areal_m2) || '')} m²</small></td><td class="num">${money(p.koebspris)}</td></tr>
          <tr><td>${esc(p.prisomraade)} · ${esc(quarterLabel(v.at.quarter))}</td><td class="num">${money(v.at.krM2)}/m²</td></tr>
          <tr><td>${esc(p.prisomraade)} · ${esc(quarterLabel(v.latest.quarter))}</td><td class="num">${money(v.latest.krM2)}/m²</td></tr>
          <tr><td>Change</td><td class="num ${v.change >= 0 ? 'pos' : 'neg'}">${esc(pct(v.change))}</td></tr>
        </tbody>
        <tfoot><tr class="mg-housing-total"><td>Estimated value ≈</td><td class="num">${money(v.value)}</td></tr></tfoot>
      </table></div>
    </section>`;
}

export function rentalLeaseCard(m, money) {
  const c = m.current;
  if (!c) return '';
  const l = c.lease;
  const acontoRows = Object.entries(c.aconto)
    .map(([t, kr]) => `<tr><td>Aconto ${esc(t)}</td><td class="num">${money(kr)}</td></tr>`)
    .join('');
  const hist = c.history
    .map((h, i) => {
      const prev = c.history[i - 1];
      return `<tr><td>${esc(daDay(h.from))}</td><td class="num">${money(h.rent)}</td><td class="num">${prev ? esc(pct(h.rent / prev.rent - 1)) : '–'}</td></tr>`;
    })
    .join('');
  return `
    <section class="card">
      <h2 class="card-title">Lease</h2>
      <p class="card-subtitle">${esc(l.lejere)} · since ${esc(daDay(l.start_dato))}</p>
      <div class="table-wrap"><table class="tx-table mg-table">
        <tbody>
          <tr><td>Husleje</td><td class="num">${money(c.rent)}</td></tr>
          ${acontoRows}
        </tbody>
        <tfoot>
          <tr class="mg-housing-total"><td>A month</td><td class="num">${money(c.total)}</td></tr>
          <tr><td>Depositum held</td><td class="num">${money(c.deposit)}</td></tr>
          <tr><td>Forudbetalt leje held</td><td class="num">${money(c.prepaid)}</td></tr>
          ${c.nextRegulation ? `<tr><td>Next regulation · ${l.regulering === 'nettoprisindeks' ? 'NPI' : esc(l.regulering)}</td><td class="num">${esc(daDay(c.nextRegulation))}</td></tr>` : ''}
          ${l.opsigelse_mdr != null ? `<tr><td>Tenant's notice</td><td class="num">${esc(l.opsigelse_mdr)} mo.</td></tr>` : ''}
        </tfoot>
      </table></div>
      ${hist ? `<details class="esp-details"><summary>Husleje history</summary><div class="table-wrap"><table class="tx-table mg-table"><thead><tr><th>From</th><th class="num">Husleje</th><th class="num">Change</th></tr></thead><tbody>${hist}</tbody></table></div></details>` : ''}
    </section>`;
}

export function rentalCostsCard(m, money) {
  const { lines, improvements, purchase } = m.costs;
  if (!lines.length && !improvements.length) return '';
  const row = (l) =>
    `<tr><td>${esc(l.group)} · ${esc(cap(l.label))}${l.detail ? `<br><small class="muted">${esc(l.detail)}</small>` : ''}</td><td class="num">${money(l.amount)}${l.check === true ? ' ✓' : l.check === false ? ' ≈' : ''}</td></tr>`;
  return `
    <section class="card">
      <h2 class="card-title">Anskaffelsessum</h2>
      <div class="table-wrap"><table class="tx-table mg-table">
        <tbody>
          <tr><td>Købspris</td><td class="num">${money(m.property.koebspris)}</td></tr>
          ${lines.map(row).join('')}
          <tr><td>Købsomkostninger i alt</td><td class="num">${money(purchase)}</td></tr>
          ${improvements.map(row).join('')}
        </tbody>
        <tfoot><tr class="mg-housing-total"><td>Anskaffelsessum</td><td class="num">${money(m.acquisition)}</td></tr></tfoot>
      </table></div>
    </section>`;
}
