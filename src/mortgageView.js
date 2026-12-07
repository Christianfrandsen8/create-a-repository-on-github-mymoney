// Household spending (Both only) → the shared mortgage: the payment schedule from src/mortgage.js.
// Shown in Danish (the bank's and the spreadsheet's words), with Danish number format.
import { averageHousing, loanWithTaxRates, mortgageSchedule, rateOn, scheduleByYear } from './mortgage.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Whole kroner with Danish thousands dots and a real minus sign; the currency is named once.
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

// 2025-11-01 → 1.11.2025
const daDate = (date) => {
  const [y, m, d] = date.split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
};

const kpi = (label, value, sub) =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

const termLabel = (date) => {
  const [y, m] = date.split('-');
  return `${Number(m)}.${y}`;
};

const pctDa = (v) => `${String(+Number(v).toFixed(5)).replace('.', ',')} %`;

// Bank payments to the loan that are not registered yet, with a button to register them.
function unmatchedBlock(loan, unmatched) {
  const mine = (unmatched || []).filter((u) => u.laan_id === loan.id);
  if (!mine.length) return '';
  return `<div class="bk-due"><strong>${mine.length === 1 ? 'En betaling' : `${mine.length} betalinger`} fra budgetkontoen er ikke registreret</strong>${mine
    .map((u) => `<span>Termin ${esc(termLabel(u.termin))}: ${kr(u.ydelse)} betalt ${esc(daDate(u.betalt_dato))} → rente ${kr(u.rente)}, bidrag ${kr(u.bidrag)}, afdrag ${kr(u.afdrag)}, restgæld ${kr(u.restgaeld)}</span>`)
    .join('')}<button type="button" class="btn btn-primary btn-sm" data-loan-register="${esc(loan.id)}">Registrér</button></div>`;
}

// The loan's rates (laan_satser), newest last.
function ratesBlock(loan) {
  const rates = [...(loan.rates || [])].sort((a, b) => String(a.from).localeCompare(String(b.from)));
  if (!rates.length) return '';
  return `<details class="tx-detail">
      <summary>Satser</summary>
      <div class="table-wrap"><table class="tx-table mg-table"><thead><tr><td>Gælder fra</td><td class="num">Rentesats</td><td class="num">Bidragssats</td><td>Kilde</td></tr></thead><tbody>${rates
        .map(
          (r) => `<tr><td>${esc(daDate(r.from))}</td><td class="num">${pctDa(r.annualPct)}${r.estimate ? ' ≈' : ''}</td><td class="num">${pctDa(r.contributionPct || 0)}</td><td>${esc(r.source || '')}${r.interestOnly ? ' · afdragsfri' : ''}</td></tr>`
        )
        .join('')}</tbody></table></div>
      <p class="card-subtitle">Ny rentesats eller bidragssats: tilføj en række i tabellen laan_satser i Supabase (gaelder_fra, rentesats, bidragssats, kilde; skoen = ja for et skøn, vist med ≈).</p>
    </details>`;
}

// The loan's parts in the ring, in a fixed order with fixed colours (see .mg-seg-* in styles.css).
const PARTS = [
  { key: 'repayment', label: 'Afdrag', cls: 'afdrag' },
  { key: 'contribution', label: 'Bidrag', cls: 'bidrag' },
  { key: 'interest', label: 'Rente', cls: 'rente' },
];

/**
 * Loan status: the next term split into afdrag, bidrag and rente as a ring (per month, like the
 * bank's app: the quarterly term ÷ 3), and how much of the loan is paid off.
 */
export function loanStatusBlock(loan, rows, today) {
  const perYear = loan.termsPerYear || 4;
  const months = 12 / perYear;
  const next = rows.find((r) => !r.paid && r.date >= today) || rows.find((r) => !r.paid);
  const lastPaid = [...rows].reverse().find((r) => r.paid);
  const last = rows[rows.length - 1];
  const balance = lastPaid ? lastPaid.balance : loan.principal;
  const paidOff = Math.max(0, loan.principal - balance);
  const share = loan.principal ? paidOff / loan.principal : 0;
  const termsLeft = rows.filter((r) => !r.paid).length;
  const yearsLeft = termsLeft / perYear;

  let ring = '';
  if (next) {
    // Circle of radius 52 (path length 100 via pathLength); a 2.5-unit gap between parts.
    const total = PARTS.reduce((t, p) => t + Math.max(0, next[p.key]), 0) || 1;
    const gap = 2.5;
    let at = 0;
    const segs = PARTS.map((p) => {
      const v = Math.max(0, next[p.key]);
      const len = (v / total) * 100;
      const dash = Math.max(0.01, len - gap);
      const seg = `<circle class="mg-seg mg-seg-${p.cls}" cx="70" cy="70" r="52" pathLength="100" stroke-dasharray="${dash.toFixed(3)} ${(100 - dash).toFixed(3)}" stroke-dashoffset="${(-at - gap / 2).toFixed(3)}" data-mg-seg="${p.label}" data-mg-value="${kr(v / months)}"><title>${p.label}: ${kr(v / months)} kr pr. måned (${kr(v)} kr i terminen)</title></circle>`;
      at += len;
      return seg;
    }).join('');
    const legend = PARTS.map(
      (p) => `<li data-mg-seg="${p.label}" data-mg-value="${kr(next[p.key] / months)}"><i class="mg-dot mg-seg-${p.cls}"></i><span>${p.label}</span><strong>${kr(next[p.key] / months)}</strong><em>${kr(next[p.key])}</em></li>`
    ).join('');
    ring = `<div class="mg-ring-wrap">
        <svg class="mg-ring" viewBox="0 0 140 140" role="img" aria-label="Næste termin pr. måned: afdrag ${kr(next.repayment / months)}, bidrag ${kr(next.contribution / months)}, rente ${kr(next.interest / months)} kr">
          <g transform="rotate(-90 70 70)">${segs}</g>
        </svg>
        <div class="mg-ring-center" data-mg-center data-mg-default-label="Pr. måned" data-mg-default-value="${kr(next.total / months)}"><span data-mg-center-label>Pr. måned</span><strong data-mg-center-value>${kr(next.total / months)}</strong><small>kr før skat</small></div>
      </div>
      <ul class="mg-legend"><li class="mg-legend-head"><i></i><span></span><span>Pr. måned</span><span>Termin</span></li>${legend}<li class="mg-legend-total"><i></i><span>Ydelse</span><strong>${kr(next.total / months)}</strong><em>${kr(next.total)}</em></li></ul>
      <p class="mg-status-note">Termin ${esc(termLabel(next.date))}${next.paid ? '' : next.estimate ? ' (skøn)' : ' (plan)'}, betales ${esc(daDate(next.date))}. Terminen dækker ${months} måneder; pr. måned = terminen ÷ ${months}.</p>`;
  }

  return `<div class="mg-status">
      ${ring}
      <div class="mg-progress">
        <div class="mg-progress-head"><span>Afdraget</span><strong>${kr(paidOff)} kr</strong><span>${String((share * 100).toFixed(1)).replace('.', ',')} %</span></div>
        <div class="mg-bar" role="img" aria-label="Afdraget ${kr(paidOff)} af ${kr(loan.principal)} kr"><span style="width:${Math.min(100, Math.max(share * 100, share > 0 ? 1 : 0)).toFixed(2)}%"></span></div>
        <div class="mg-progress-foot"><span>Restgæld <strong>${kr(balance)} kr</strong>${lastPaid ? ` efter ${esc(termLabel(lastPaid.date))}` : ''}</span><span>Hovedstol ${kr(loan.principal)} kr</span></div>
        <p class="mg-status-note">${termsLeft} terminer tilbage · indfriet ${esc(termLabel(last.date))} (om ${String(+yearsLeft.toFixed(1)).replace('.', ',')} år)</p>
      </div>
    </div>`;
}

const monthLabel = (date) => termLabel(date); // 2026-11-30 → 11.2026

/** Average monthly husleje: the next 12 months, and the loan's whole term (30 years). */
export function housingBlock(h) {
  if (!h) return '';
  const life = new Map(h.life.parts.map((p) => [p.label, p.perMonth]));
  const row = (label, a, b, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${label}</td><td class="num">${a}</td><td class="num">${b}</td></tr>`;
  return `<div class="mg-housing">
      <h3 class="mg-housing-title">Gns. husleje pr. måned</h3>
      <div class="table-wrap"><table class="tx-table mg-table mg-housing-table">
        <thead><tr><td></td><td class="num">Næste 12 mdr.</td><td class="num">Hele lånet</td></tr></thead>
        <tbody>
          ${h.ahead.parts.map((p) => row(esc(p.label), kr(p.perMonth), kr(life.get(p.label)))).join('')}
          ${row('I alt', kr(h.ahead.total), kr(h.life.total), 'mg-housing-total')}
          ${row('Afdrag (opsparing, ikke med)', kr(h.ahead.repayment), kr(h.life.repayment), 'mg-housing-sub')}
        </tbody>
      </table></div>
      <p class="mg-status-note">Lånet tæller med rente og bidrag efter rentefradrag (se Tax); afdrag er opsparing og er ikke med. Næste 12 mdr.: ${esc(monthLabel(h.aheadFrom))}–${esc(monthLabel(h.aheadTo))}. Hele lånet: ${esc(monthLabel(h.lifeFrom))}–${esc(monthLabel(h.lifeTo))} (${h.lifeMonths} måneder), betalte terminer med bankens tal, resten efter betalingsplanen med den seneste kendte rente til enden. Resten er gennemsnittet fra budgetkontoen ${esc(monthLabel(h.from))}–${esc(monthLabel(h.to))}, holdt uændret; ejerskiftegebyret er en engangsudgift og er trukket fra. ${h.ahead.parts.some((p) => p.fromTable) ? 'Ejendomsskat: grundskyld og ejendomsværdiskat, der trækkes over lønnen (kortet Ejendomsskat; hvert år med sine egne tal, det seneste holdt til enden), plus det, ejendomsskattebilletten opkræver (budgetkontoen).' : 'Ejendomsskat: kun det, ejendomsskattebilletten opkræver (budgetkontoen). Grundskyld og ejendomsværdiskat trækkes over lønnen: tilføj dem i kortet Ejendomsskat.'}</p>
    </div>`;
}

/** The payment schedule card for one loan, by year with every term behind a tap. */
export function mortgageScheduleCard(baseLoan, today = new Date().toISOString().slice(0, 10), taxRateRows = null, unmatched = [], housing = null) {
  // After-tax figures use each person's rates from tax_rates; the deduction itself is in the Tax tab.
  const { loan } = loanWithTaxRates(baseLoan, taxRateRows);
  const rows = mortgageSchedule(loan);
  if (!rows.length) return '';
  const years = scheduleByYear(rows);
  const perYear = loan.termsPerYear || 4;
  const pct = (r) => `${String(+(r * perYear * 100).toFixed(5)).replace('.', ',')} %`;
  const rateNow = rateOn(loan.rates, today, perYear);
  const coming = (loan.rates || []).filter((r) => String(r.from) > today).sort((a, b) => String(a.from).localeCompare(String(b.from)))[0];
  const lastRate = [...(loan.rates || [])].sort((a, b) => String(a.from).localeCompare(String(b.from))).at(-1);
  const next = rows.find((r) => !r.paid && r.date >= today) || rows.find((r) => !r.paid);
  const lastPaid = [...rows].reverse().find((r) => r.paid);
  const anyPaid = !!lastPaid;
  const last = rows[rows.length - 1];
  const sum = (k) => rows.reduce((t, r) => t + r[k], 0);
  const thisYear = Number(today.slice(0, 4));

  const yearRows = years
    .map(
      (y) => `<tr${y.year === thisYear ? ' class="mg-now"' : ''}>
        <td>${y.year}</td>
        <td class="num">${kr(y.total)}</td>
        <td class="num">${kr(y.interest)}</td>
        <td class="num">${kr(y.contribution)}</td>
        <td class="num">${kr(y.repayment)}</td>
        <td class="num">${kr(y.balance)}</td>
      </tr>`
    )
    .join('');

  const termRow = (r) => `<tr${next && r.n === next.n ? ' class="mg-now"' : ''}>
        <td>${termLabel(r.date)}${r.stub ? '*' : ''}${r.paid ? ' ✓' : ''}${r.estimate ? ' ≈' : ''}</td>
        <td class="num">${kr(r.total)}</td>
        <td class="num">${kr(r.interest)}</td>
        <td class="num">${kr(r.contribution)}</td>
        <td class="num">${kr(r.repayment)}</td>
        <td class="num">${kr(r.balance)}</td>
      </tr>`;
  const paidRows = rows.filter((r) => r.paid);
  const comingRows = rows.filter((r) => !r.paid);

  const head = (first) => `<thead><tr><td>${first}</td><td class="num">Ydelse</td><td class="num">Rente</td><td class="num">Bidrag</td><td class="num">Afdrag</td><td class="num">Restgæld</td></tr></thead>`;

  // Two cards: the loan's status (short, on top) and its payment plan (tables folded away).
  return `
    <section class="card mg-overview">
      <h2 class="card-title">${esc(loan.name)}</h2>
      <p class="card-subtitle">${[loan.lender, loan.number ? `lånenr. ${loan.number}` : '', loan.owner === 'Fælles' ? 'fælles' : loan.owner].filter(Boolean).map(esc).join(' · ')}</p>
      ${unmatchedBlock(loan, unmatched)}
      ${loanStatusBlock(loan, rows, today)}
      ${housing ? housingBlock(averageHousing(loan, rows, housing.rows, housing.coveredTo, { propertyTax: housing.propertyTax || null })) : ''}
      <div class="esp-kpis">
        ${kpi('Rente', pct(rateNow), coming ? `Fra ${esc(daDate(coming.from))}: ${pct(rateOn([coming], coming.from, perYear))}` : 'Ingen ny sats kendt')}
        ${kpi('Rente og bidrag i alt', kr(sum('interestAndContribution')), `${kr(sum('costAfterTax'))} efter rentefradrag (se Tax)`)}
      </div>
    </section>
    <section class="card">
      <h2 class="card-title">${esc(loan.name)}: betalingsplan</h2>
      <p class="card-subtitle">${kr(loan.principal)} kr udbetalt ${esc(daDate(loan.payoutDate))} · ${rows.length} terminer · indfriet ${esc(termLabel(last.date))} · beløb i kr før skat</p>
      <p class="card-subtitle">${anyPaid ? `✓ = betalt, med bankens tal; resten er planen fra restgælden efter ${esc(termLabel(lastPaid.date))}. ` : ''}Ved hver ny sats regnes ydelsen om, så lånet stadig er betalt ud ${esc(termLabel(last.date))}. Efter ${esc(lastRate ? daDate(lastRate.from) : '')} er regnet med uændret rente (${lastRate ? pct(rateOn([lastRate], lastRate.from, perYear)) : ''}).</p>
      ${paidRows.length ? `<h3 class="mg-housing-title">Betalt (${paidRows.length})</h3>
      <div class="table-wrap"><table class="tx-table mg-table">${head('Termin')}<tbody>${paidRows.map(termRow).join('')}</tbody></table></div>` : ''}
      ${rows.some((r) => r.stub && r.paid) ? `<p class="card-subtitle">* Første termin: ${esc(daDate(loan.payoutDate))}–${esc(daDate(loan.firstTermEnd))}, en del af et kvartal.</p>` : ''}
      ${comingRows.length ? `<details class="tx-detail">
        <summary>Kommende terminer (${comingRows.length})</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('Termin')}<tbody>${comingRows.map(termRow).join('')}</tbody></table></div>
        ${rows.some((r) => r.stub && !r.paid) ? `<p class="card-subtitle">* Første termin: ${esc(daDate(loan.payoutDate))}–${esc(daDate(loan.firstTermEnd))}, en del af et kvartal.</p>` : ''}
      </details>` : ''}
      <details class="tx-detail">
        <summary>Pr. år</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('År')}<tbody>${yearRows}</tbody></table></div>
      </details>
      ${ratesBlock(loan)}
    </section>`;
}
