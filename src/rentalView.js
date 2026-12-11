// Properties → a rental (udlejning) from the database: value from the area's price index, the
// lease in force, the rent's history and the anskaffelsessum. In Danish, tables and one chart,
// no prose (the logic is in src/rental.js).

import { quarterLabel, rentalSummary } from './rental.js';
import { mortgageDebt } from './household.js';
import { rentalCashHtml } from './rentalCashView.js';

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const kr = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${kr(Math.abs(v))}`;
const pct = (v, d = 1) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(d)} %`;
const day = (iso) => (iso ? iso.slice(0, 10).split('-').reverse().map(Number).join('.') : '');
const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
const ACONTO = { varme: 'Aconto varme', vand: 'Aconto vand', el: 'Aconto el', koeling: 'Aconto køling' };

const kpi = (label, value, sub = '', cls = '', box = '') =>
  `<div class="esp-kpi ${box}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${cls}">${value}</strong>${
    sub ? `<span class="esp-kpi-sub">${sub}</span>` : ''
  }</div>`;

/** kr/m² per quarter: a line, the takeover quarter and the latest marked. */
function indexChart(index, estimate) {
  if (index.length < 2) return '';
  const W = 320, H = 110, P = 8;
  const vals = index.map((r) => Number(r.kr_m2));
  const lo = Math.min(...vals) * 0.97, hi = Math.max(...vals) * 1.01;
  const x = (i) => P + (i / (index.length - 1)) * (W - 2 * P);
  const y = (v) => P + (1 - (v - lo) / (hi - lo || 1)) * (H - 2 * P);
  const path = index.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(Number(r.kr_m2)).toFixed(1)}`).join(' ');
  const dot = (r, cls) => {
    const i = index.indexOf(r);
    return i < 0 ? '' : `<circle cx="${x(i).toFixed(1)}" cy="${y(Number(r.kr_m2)).toFixed(1)}" r="3.5" class="${cls}" />`;
  };
  return `
      <svg viewBox="0 0 ${W} ${H}" class="hh-loan-svg" role="img" aria-label="Kr/m² pr. kvartal">
        <path d="${path}" class="hh-loan-paid" />
        ${estimate ? dot(estimate.base, 'rt-dot-base') : ''}
        ${dot(index[index.length - 1], 'hh-loan-dot')}
      </svg>
      <div class="hh-loan-axis"><span>${esc(quarterLabel(index[0].kvartal))}</span><span>${esc(quarterLabel(index[index.length - 1].kvartal))}</span></div>
      <div class="rt-legend"><span><i class="rt-key rt-key-base"></i>Overtagelse</span><span><i class="rt-key"></i>Seneste</span></div>`;
}

export function valueCard(s) {
  const e = s.estimate;
  if (!e) return '';
  const p = s.property;
  return `
    <section class="card">
      <h2 class="card-title">Værdi ≈</h2>
      ${indexChart(s.index, e)}
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th></th><th class="num">Kr/m²</th><th class="num">Værdi</th></tr></thead>
        <tbody>
          <tr><td>Købt <small class="muted">${esc(quarterLabel(e.base.kvartal))}</small></td><td class="num">${kr(e.base.kr_m2)}</td><td class="num">${kr(p.koebspris)}</td></tr>
          <tr><td>Nu <small class="muted">${esc(quarterLabel(e.latest.kvartal))}</small></td><td class="num">${kr(e.latest.kr_m2)}</td><td class="num">${kr(e.value)} ≈</td></tr>
        </tbody>
        <tfoot><tr class="mg-housing-total"><td>Udvikling</td><td class="num">${pct(e.gainPct)}</td><td class="num ${e.gain >= 0 ? 'pos' : 'neg'}">${signed(e.gain)}</td></tr></tfoot>
      </table></div>
      <p class="muted rt-source">${esc(p.prisomraade || '')} · Finans Danmark BM011</p>
    </section>`;
}

function leaseRows(l) {
  const lease = l.lease;
  const rows = [
    ['Periode', `${day(lease.start_dato)} – ${lease.slut_dato ? day(lease.slut_dato) : ''}`],
    ['Husleje', kr(l.rent)],
    ...Object.entries(l.aconto).map(([t, v]) => [ACONTO[t] || `Aconto ${t}`, kr(v)]),
    ['I alt pr. md.', `<strong>${kr(l.monthly)}</strong>`],
    ['Depositum', l.deposit ? kr(l.deposit) : '0 ✓'],
    ['Forudbetalt leje', l.prepaid ? kr(l.prepaid) : '0 ✓'],
  ];
  if (!l.active) return rows;
  if (lease.opsigelse_mdr != null) rows.push(['Opsigelse', `${lease.opsigelse_mdr} mdr.`]);
  if (lease.regulering === 'nettoprisindeks') {
    rows.push(['Regulering', `NPI · 1. ${MONTHS[lease.regulering_maaned - 1]} <small class="muted">(${MONTHS[lease.indeks_maaned - 1]}-indeks)</small>`]);
  } else {
    rows.push(['Regulering', lease.regulering === 'ingen' ? 'Ingen' : 'Anden']);
  }
  if (l.regulation) {
    rows.push(['Næste regulering', day(l.regulation)]);
    rows.push(['Ny husleje', l.regulated ? `${kr(l.regulated.kr)} ≈ <small class="muted">${pct((l.regulated.factor - 1) * 100)}</small>` : '–']);
  }
  if (lease.varmeregnskab_start) rows.push(['Varmeregnskab fra', `1. ${MONTHS[Number(lease.varmeregnskab_start.slice(5, 7)) - 1]}`]);
  return rows;
}

const table = (rows) =>
  `<div class="table-wrap"><table class="tx-table mg-table"><tbody>${rows
    .map(([k, v]) => `<tr><td>${k}</td><td class="num">${v}</td></tr>`)
    .join('')}</tbody></table></div>`;

function historyTable(history) {
  if (!history.length) return '';
  return `<div class="table-wrap"><table class="tx-table mg-table">
      <thead><tr><th>Fra</th><th class="num">Husleje</th><th class="num">Ændring</th></tr></thead>
      <tbody>${[...history]
        .reverse()
        .map(
          (h) =>
            `<tr><td>${day(h.from)}</td><td class="num">${kr(h.kr)}</td><td class="num">${
              h.change == null ? '' : `${signed(h.change)} <small class="muted">${pct(h.changePct)}</small>`
            }</td></tr>`
        )
        .join('')}</tbody>
    </table></div>`;
}

export function leaseCard(s) {
  if (!s.leases.length) return '';
  const current = s.current;
  const earlier = s.leases.filter((l) => l !== current);
  return `
    <section class="card">
      <h2 class="card-title">Lejemål</h2>
      ${current ? table(leaseRows(current)) : '<p class="esp-empty">Ingen lejer nu</p>'}
      ${current && current.history.length ? `<h3 class="rt-sub">Husleje</h3>${historyTable(current.history)}` : ''}
      ${earlier
        .map(
          (l) => `<details class="esp-details"><summary>Tidligere lejemål ${day(l.lease.start_dato)} – ${day(l.lease.slut_dato)}</summary>
            ${table(leaseRows(l))}${historyTable(l.history)}</details>`
        )
        .join('')}
    </section>`;
}

export function costsCard(s) {
  const c = s.costs;
  if (!c.lines.length) return '';
  const note = (l) =>
    l.note ? `<br><small class="muted">${kr(l.note.fixed)} + ${String(l.note.rate).replace(/\.?0+$/, '')} % af ${kr(l.note.base)}</small>` : '';
  return `
    <section class="card">
      <h2 class="card-title">Anskaffelsessum</h2>
      <div class="table-wrap"><table class="tx-table mg-table">
        <tbody>${c.lines.map((l) => `<tr><td>${esc(l.label)}${note(l)}</td><td class="num">${kr(l.kr)}</td></tr>`).join('')}</tbody>
        <tfoot><tr class="mg-housing-total"><td>I alt</td><td class="num">${kr(c.total)}</td></tr></tfoot>
      </table></div>
    </section>`;
}

/**
 * The rental's loans (laan rows with its ejendom): restgæld after the last ended term of each
 * loan's plan (mortgageDebt, ≈ when that term is the plan's, not paid), friværdi ≈ = value ≈ −
 * restgæld, belåningsgrad = restgæld ÷ value.
 */
export function rentalDebt(loans, value, today) {
  const debts = mortgageDebt(loans, today);
  const debt = debts.reduce((t, d) => t + Math.max(0, Number(d.balance) || 0), 0);
  return { debts, debt, equity: value - debt, ltvPct: value > 0 ? (debt / value) * 100 : null };
}

export function loanCard(loans, d, value) {
  if (!loans.length) return '';
  const rate = (l) => {
    const r = [...(l.rates || [])].filter((x) => x.from <= new Date().toISOString().slice(0, 10)).pop();
    return r ? `${r.annualPct.toLocaleString('en-US', { maximumFractionDigits: 3 })} %` : '';
  };
  return `
    <section class="card">
      <h2 class="card-title">Lån</h2>
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th></th><th class="num">Rente</th><th class="num">Restgæld</th></tr></thead>
        <tbody>${loans
          .map((l, i) => {
            const x = d.debts[i];
            return `<tr><td>${esc(l.name)}${x.date ? ` <small class="muted">${day(x.date)}${x.estimate ? ' ≈' : ''}</small>` : ''}</td><td class="num">${rate(l)}</td><td class="num">${kr(x.balance)}</td></tr>`;
          })
          .join('')}</tbody>
        <tfoot>
          ${loans.length > 1 ? `<tr><td>Restgæld i alt</td><td></td><td class="num">${kr(d.debt)}</td></tr>` : ''}
          <tr><td>Værdi ≈</td><td></td><td class="num">${value ? kr(value) : '–'}</td></tr>
          <tr class="mg-housing-total"><td>Friværdi ≈</td><td></td><td class="num ${d.equity >= 0 ? 'pos' : 'neg'}">${value ? kr(d.equity) : '–'}</td></tr>
          <tr><td>Belåningsgrad</td><td></td><td class="num">${d.ltvPct != null ? `${d.ltvPct.toFixed(0)} %` : '–'}</td></tr>
        </tfoot>
      </table></div>
    </section>`;
}

/** What every rental page needs: the summary, its own loans and their debt. */
export function rentalModel(property, book, { date = new Date(), loans = [] } = {}) {
  const s = rentalSummary(property, book, date);
  const own = loans.filter((l) => l.ejendom === property.ejendom);
  const d = rentalDebt(own, s.value, date.toISOString().slice(0, 10));
  return { s, own, d };
}

/** The top card: the rental's name and its key figures. */
export function rentalTopCard(property, { s, own, d }) {
  const owners = s.owners.map((o) => `${o.ejer} ${Math.round(Number(o.andel) * 100)} %`).join(' · ');
  const e = s.estimate;
  return `
    <section class="card">
      <h1 class="card-title">${esc(property.ejendom)}</h1>
      <p class="card-subtitle">${[property.adresse, owners, s.scheme].filter(Boolean).map(esc).join(' · ')}</p>
      <div class="esp-kpis">
        ${kpi('Værdi ≈', e ? `${kr(e.value)}<small>kr</small>` : '–', '', '', 'esp-kpi-big esp-kpi-dark')}
        ${e ? kpi('Udvikling siden køb', `${signed(e.gain)}<small>kr</small> <small>(${pct(e.gainPct)})</small>`, day(property.koebsdato), e.gain >= 0 ? 'pos' : 'neg', 'esp-kpi-wide') : ''}
        ${own.length && e ? kpi('Friværdi ≈', `${kr(d.equity)}<small>kr</small>`, `Belåningsgrad ${d.ltvPct.toFixed(0)} %`, d.equity >= 0 ? 'pos' : 'neg', 'esp-kpi-wide') : ''}
        ${kpi('Husleje pr. md.', s.current ? `${kr(s.current.rent)}<small>kr</small>` : '–')}
        ${kpi('Bruttoafkast', s.grossYieldPct != null ? `${s.grossYieldPct.toFixed(1)}<small>%</small>` : '–')}
      </div>
    </section>`;
}

/** The whole page for one rental (every card on one page). property: an ejendom row of type 'udlejning'. */
export function rentalPageHtml(property, book, { pickerHtml = '', date = new Date(), loans = [] } = {}) {
  const m = rentalModel(property, book, { date, loans });
  return `
    ${pickerHtml}
    ${rentalTopCard(property, m)}
    ${leaseCard(m.s)}
    ${loanCard(m.own, m.d, m.s.value)}
    ${rentalCashHtml(property, book)}
    ${valueCard(m.s)}
    ${costsCard(m.s)}`;
}
