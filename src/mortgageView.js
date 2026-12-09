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
    // Rentefradrag on the term: the year's average rate, so the 8 % on the first 50,000 is spread
    // over the year's terms rather than given to the first ones.
    const yearRows = rows.filter((r) => r.date.slice(0, 4) === next.date.slice(0, 4));
    const yearCost = yearRows.reduce((t, r) => t + (r.interestAndContribution || 0), 0);
    const yearDed = yearRows.reduce((t, r) => t + (r.deduction || 0), 0);
    const ded = yearCost > 0 ? ((next.interest + next.contribution) * yearDed) / yearCost : 0;
    const dedRows = ded > 0
      ? `<li class="mg-legend-sub"><i></i><span>Rentefradrag</span><strong>−${kr(ded / months)}</strong><em>−${kr(ded)}</em></li><li class="mg-legend-total"><i></i><span>Efter rentefradrag</span><strong>${kr((next.total - ded) / months)}</strong><em>${kr(next.total - ded)}</em></li>`
      : '';
    ring = `<div class="mg-ring-wrap">
        <svg class="mg-ring" viewBox="0 0 140 140" role="img" aria-label="Næste termin pr. måned: afdrag ${kr(next.repayment / months)}, bidrag ${kr(next.contribution / months)}, rente ${kr(next.interest / months)} kr">
          <g transform="rotate(-90 70 70)">${segs}</g>
        </svg>
        <div class="mg-ring-center" data-mg-center data-mg-default-label="Pr. måned" data-mg-default-value="${kr(next.total / months)}"><span data-mg-center-label>Pr. måned</span><strong data-mg-center-value>${kr(next.total / months)}</strong><small>kr før skat</small></div>
      </div>
      <ul class="mg-legend"><li class="mg-legend-head"><i></i><span></span><span>Pr. måned</span><span>Termin</span></li>${legend}<li class="mg-legend-total"><i></i><span>Ydelse</span><strong>${kr(next.total / months)}</strong><em>${kr(next.total)}</em></li>${dedRows}</ul>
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
  const row = (label, a, cls = '') => `<tr${cls ? ` class="${cls}"` : ''}><td>${label}</td><td class="num">${a}</td></tr>`;
  return `<div class="mg-housing">
      <h3 class="mg-housing-title">Gns. husleje pr. måned, hele lånet</h3>
      <div class="table-wrap"><table class="tx-table mg-table mg-housing-table">
        <tbody>
          ${h.life.parts.map((p) => row(esc(p.label), kr(p.perMonth))).join('')}
          ${row('I alt', kr(h.life.total), 'mg-housing-total')}
        </tbody>
      </table></div>
    </div>`;
}

/** Husleje as horizontal bars, one per part, largest first, with the total. */
export function housingBars(h) {
  if (!h) return '';
  const parts = [...h.life.parts].filter((p) => Math.abs(p.perMonth) >= 0.5).sort((a, b) => b.perMonth - a.perMonth);
  const max = Math.max(...parts.map((p) => p.perMonth), 1);
  return `<div class="mg-housing hl-bars" role="img" aria-label="Gns. husleje pr. måned: ${parts.map((p) => `${esc(p.label)} ${kr(p.perMonth)} kr`).join(', ')}; i alt ${kr(h.life.total)} kr">
      <h3 class="mg-housing-title">Gns. husleje pr. måned, hele lånet</h3>
      ${parts
        .map(
          (p, i) => `<div class="hl-row"><span class="hl-label">${esc(p.label)}</span><span class="hl-track"><i class="hl-bar hs-c${i % 5}" style="width:${((Math.max(0, p.perMonth) / max) * 100).toFixed(1)}%"></i></span><span class="hl-val">${kr(p.perMonth)}</span></div>`
        )
        .join('')}
      <div class="hl-row hl-total"><span class="hl-label">I alt</span><span class="hl-val">${kr(h.life.total)}</span></div>
    </div>`;
}

/** The husleje for the Boligudgifter page: per loan its average monthly husleje over the whole loan, as a table or bars. */
export function husleje(baseLoan, taxRateRows, housing, view = 'chart') {
  const { loan } = loanWithTaxRates(baseLoan, taxRateRows);
  const rows = mortgageSchedule(loan);
  if (!rows.length || !housing) return '';
  const h = averageHousing(loan, rows, housing.rows, housing.coveredTo, { propertyTax: housing.propertyTax || null });
  return view === 'table' ? housingBlock(h) : housingBars(h);
}

// ---------- Charts: the ydelse per year split in afdrag, bidrag and rente, and the restgæld ----------

const W = 340;
const PAD = { l: 44, r: 8, t: 8, b: 22 };
const axisKr = (v) => (v >= 1e6 ? `${String(+(v / 1e6).toFixed(1)).replace('.', ',')} mio.` : kr(v));

/** A round step for the y axis: 1, 2 or 5 × 10^n, giving about 3 gridlines. */
function niceStep(max, lines = 3) {
  const raw = max / lines;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) || mag * 10;
}

const gridAndAxis = (max, step, y, plotW) => {
  let out = '';
  for (let v = 0; v <= max + 0.5; v += step) {
    out += `<line class="mg-grid${v === 0 ? ' mg-base' : ''}" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="mg-axis" x="${PAD.l - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${axisKr(v)}</text>`;
  }
  return out;
};

/** The readout line above a chart: the tapped year, else the default text. */
const readout = (text) => `<p class="mg-chart-read" data-mg-read data-mg-default="${esc(text)}">${text}</p>`;

/**
 * Ydelse pr. år as stacked bars (afdrag at the bottom, then bidrag and rente, as in the ring), and
 * the restgæld term by term as a line (paid terms solid, the plan dashed). Tap or hover a year to
 * read its figures; the betalingsplan below has the same numbers as a table.
 */
export function mortgageChartsBlock(loan, rows, today) {
  if (!rows.length) return '';
  const years = scheduleByYear(rows);
  const thisYear = Number(today.slice(0, 4));
  const H = 170;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;

  // 1. Ydelse per year
  const maxTotal = Math.max(...years.map((y) => y.interest + y.contribution + y.repayment));
  const step = niceStep(maxTotal);
  const top = Math.ceil(maxTotal / step) * step;
  const y = (v) => PAD.t + plotH - (v / top) * plotH;
  const band = plotW / years.length;
  const barW = Math.max(3, Math.min(18, band * 0.68));
  const parts = [...PARTS]; // afdrag, bidrag, rente from the bottom
  const textFor = (yr) =>
    `<strong>${yr.year}</strong>: ydelse ${kr(yr.total)} kr · afdrag ${kr(yr.repayment)} · bidrag ${kr(yr.contribution)} · rente ${kr(yr.interest)}${yr.terms < (loan.termsPerYear || 4) ? ` (${yr.terms} termin${yr.terms === 1 ? '' : 'er'})` : ''}`;
  const bars = years
    .map((yr, i) => {
      const x = PAD.l + i * band + (band - barW) / 2;
      let base = 0;
      const segs = parts
        .map((p) => {
          const v = Math.max(0, yr[p.key]);
          const y0 = y(base);
          const y1 = y(base + v);
          base += v;
          const h = Math.max(0, y0 - y1 - (p === parts.at(-1) ? 0 : 1)); // 1px surface gap between parts
          return h > 0.2 ? `<rect class="mg-fill mg-seg-${p.cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}"/>` : '';
        })
        .join('');
      const label = yr.year % 5 === 0 || i === 0 ? `<text class="mg-axis" x="${(x + barW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${yr.year}</text>` : '';
      return `<g class="mg-col${yr.year === thisYear ? ' mg-col-now' : ''}">${segs}${label}<rect class="mg-hit" x="${(PAD.l + i * band).toFixed(1)}" y="${PAD.t}" width="${band.toFixed(1)}" height="${plotH}" data-mg-text="${esc(textFor(yr))}"/></g>`;
    })
    .join('');
  const legend = `<ul class="mg-chart-legend">${[...parts].reverse().map((p) => `<li><i class="mg-dot mg-seg-${p.cls}"></i>${p.label}</li>`).join('')}</ul>`;
  const barChart = `<figure class="mg-chart">
      <figcaption class="mg-housing-title">Ydelse pr. år</figcaption>
      ${legend}
      ${readout('Tryk på et år for at se ydelsen delt i afdrag, bidrag og rente.')}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ydelsen pr. år fra ${years[0].year} til ${years.at(-1).year}, delt i afdrag, bidrag og rente. Rentens del falder, og afdragets del stiger over lånets løbetid.">${gridAndAxis(top, step, y, plotW)}${bars}</svg>
    </figure>`;

  // 2. Restgæld per term
  const startDate = Date.parse(loan.payoutDate);
  const endDate = Date.parse(rows.at(-1).date);
  const x = (d) => PAD.l + ((Date.parse(d) - startDate) / (endDate - startDate || 1)) * plotW;
  const bStep = niceStep(loan.principal);
  const bTop = Math.ceil(loan.principal / bStep) * bStep;
  const yb = (v) => PAD.t + plotH - (v / bTop) * plotH;
  const pts = [{ date: loan.payoutDate, balance: loan.principal, paid: true }, ...rows];
  const lastPaidIdx = pts.reduce((k, r, i) => (r.paid ? i : k), 0);
  const path = (list) => list.map((r, i) => `${i ? 'L' : 'M'}${x(r.date).toFixed(1)} ${yb(r.balance).toFixed(1)}`).join(' ');
  const area = `${path(pts)} L${x(pts.at(-1).date).toFixed(1)} ${yb(0).toFixed(1)} L${x(pts[0].date).toFixed(1)} ${yb(0).toFixed(1)} Z`;
  const paidPath = path(pts.slice(0, lastPaidIdx + 1));
  const planPath = path(pts.slice(lastPaidIdx));
  const lp = pts[lastPaidIdx];
  const yearLabels = years
    .filter((yr) => yr.year % 5 === 0)
    .map((yr) => `<text class="mg-axis" x="${x(`${yr.year}-01-01`).toFixed(1)}" y="${H - 6}" text-anchor="middle">${yr.year}</text>`)
    .join('');
  const balText = (yr) => `<strong>${yr.year}</strong>: restgæld ${kr(yr.balance)} kr ved årets sidste termin · afdraget i året ${kr(yr.repayment)} kr`;
  const hits = years
    .map((yr) => {
      const x0 = Math.max(PAD.l, x(`${yr.year}-01-01`));
      const x1 = Math.min(PAD.l + plotW, x(`${yr.year + 1}-01-01`));
      return `<rect class="mg-hit" x="${x0.toFixed(1)}" y="${PAD.t}" width="${Math.max(1, x1 - x0).toFixed(1)}" height="${plotH}" data-mg-text="${esc(balText(yr))}"/>`;
    })
    .join('');
  const lineChart = `<figure class="mg-chart">
      <figcaption class="mg-housing-title">Restgæld</figcaption>
      <ul class="mg-chart-legend"><li><i class="mg-key-line"></i>Betalt</li><li><i class="mg-key-line mg-key-dash"></i>Plan</li></ul>
      ${readout(`Restgæld <strong>${kr(lp.balance)} kr</strong>${lastPaidIdx ? ` efter termin ${esc(termLabel(lp.date))}` : ' ved udbetaling'} · indfriet ${esc(termLabel(rows.at(-1).date))}`)}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Restgælden fra ${kr(loan.principal)} kr ved udbetaling til 0 kr ved ${esc(termLabel(rows.at(-1).date))}; nu ${kr(lp.balance)} kr.">
        ${gridAndAxis(bTop, bStep, yb, plotW)}
        <path class="mg-area" d="${area}"/>
        <path class="mg-line" d="${paidPath}"/>
        <path class="mg-line mg-line-plan" d="${planPath}"/>
        <circle class="mg-marker" cx="${x(lp.date).toFixed(1)}" cy="${yb(lp.balance).toFixed(1)}" r="4"/>
        ${yearLabels}${hits}
      </svg>
    </figure>`;

  return `<div class="mg-charts">${barChart}${lineChart}</div>`;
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

  // One card: the loan's status, then its payment plan folded away.
  return `
    <section class="card mg-overview">
      <h2 class="card-title">${esc(loan.name)}</h2>
      <p class="card-subtitle">${[loan.lender, loan.number ? `lånenr. ${loan.number}` : '', loan.owner === 'Fælles' ? 'fælles' : loan.owner].filter(Boolean).map(esc).join(' · ')}</p>
      ${loanStatusBlock(loan, rows, today)}
      ${housing ? housingBlock(averageHousing(loan, rows, housing.rows, housing.coveredTo, { propertyTax: housing.propertyTax || null })) : ''}
      <div class="esp-kpis">
        ${kpi('Rente', pct(rateNow), coming ? `Fra ${esc(daDate(coming.from))}: ${pct(rateOn([coming], coming.from, perYear))}` : 'Ingen ny sats kendt')}
        ${(() => {
          // This year's rente + bidrag; the whole loan is the total row under Betalingsplan → Pr. år.
          const year = years.find((y) => y.year === thisYear) || years.find((y) => y.year > thisYear) || years.at(-1);
          return kpi(`Rente og bidrag ${year.year}`, kr(year.interestAndContribution), `${kr(year.costAfterTax)} efter rentefradrag`);
        })()}
      </div>
      ${mortgageChartsBlock(loan, rows, today)}
      <details class="tx-detail mg-plan">
      <summary>Betalingsplan</summary>
      <p class="card-subtitle">${kr(loan.principal)} kr udbetalt ${esc(daDate(loan.payoutDate))} · ${rows.length} terminer · indfriet ${esc(termLabel(last.date))} · beløb i kr før skat</p>
      <p class="card-subtitle">${anyPaid ? `✓ = betalt, med bankens tal (tjekket mod banken under Faktiske posteringer); resten er planen fra restgælden efter ${esc(termLabel(lastPaid.date))}. ` : ''}Ved hver ny sats regnes ydelsen om, så lånet stadig er betalt ud ${esc(termLabel(last.date))}. Efter ${esc(lastRate ? daDate(lastRate.from) : '')} er regnet med uændret rente (${lastRate ? pct(rateOn([lastRate], lastRate.from, perYear)) : ''}).</p>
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
        <div class="table-wrap"><table class="tx-table mg-table">${head('År')}<tbody>${yearRows}</tbody><tfoot><tr class="mg-housing-total"><td>I alt</td><td class="num">${kr(sum('total'))}</td><td class="num">${kr(sum('interest'))}</td><td class="num">${kr(sum('contribution'))}</td><td class="num">${kr(sum('repayment'))}</td><td class="num"></td></tr></tfoot></table></div>
        <p class="card-subtitle">Rente og bidrag hele lånet: ${kr(sum('interestAndContribution'))} kr (${kr(sum('costAfterTax'))} kr efter rentefradrag), ved uændret rente efter ${esc(lastRate ? daDate(lastRate.from) : '')}.</p>
      </details>
      </details>
    </section>`;
}

// ---------- Household spending → Lån: the actual postings and the edit forms ----------

const num2 = (v) => (v === null || v === undefined || v === '' ? '' : String(Math.round(Number(v) * 100) / 100));
const ore = (v) => {
  const n = Number(v) || 0;
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
};
const field = (label, name, value, attrs = '') =>
  `<div class="form-field"><label>${label}</label><input name="${name}" value="${esc(value ?? '')}" ${attrs} /></div>`;
const money = (label, name, value, extra = '') => field(label, name, num2(value), `type="number" step="0.01" inputmode="decimal" ${extra}`);

/** The bank's postings for this loan: its bank category, on its account. */
export const loanPostings = (loan, postings) =>
  (postings || []).filter((r) => r.kategori === loan.bankCategory && (!loan.bankAccount || r.konto_nummer === loan.bankAccount));

/** One paid term's fields (laan_betalinger), for correcting a term or typing one in by hand. */
function paymentFields(p = {}) {
  return `${field('Termin (sidste dag)', 'termin', p.date || '', 'type="date" required')}
    ${field('Betalt dato', 'betalt_dato', p.paidOn || '', 'type="date"')}
    ${money('Ydelse (kr)', 'ydelse', p.total, 'required min="0"')}
    ${money('Rente', 'rente', p.interest, 'required min="0"')}
    ${money('Bidrag', 'bidrag', p.contribution ?? 0, 'min="0"')}
    ${money('Afdrag (tom = ydelse − rente − bidrag)', 'afdrag', p.repayment)}
    ${money('Restgæld efter terminen', 'restgaeld', p.balance, 'required min="0"')}`;
}

/**
 * Faktiske posteringer: every bank posting to the loan with the term it paid and its split into
 * rente, bidrag and afdrag, newest first. Each registered term can be corrected or deleted; a
 * posting not registered yet is shown with the split the app suggests and a button to register it.
 */
export function loanPaymentsCard(loan, postings = [], unmatched = []) {
  const mine = loanPostings(loan, postings);
  const byKey = new Map(mine.map((r) => [`${r.konto_nummer}|${r.noegle}`, r]));
  const paid = [...(loan.paid || [])].sort((a, b) => String(b.date).localeCompare(String(a.date)));
  const used = new Set(paid.map((p) => p.bankKey).filter(Boolean));
  const waiting = (unmatched || []).filter((u) => u.laan_id === loan.id);
  waiting.forEach((u) => used.add(`${u.bank_konto}|${u.bank_noegle}`));
  const others = mine.filter((r) => !used.has(`${r.konto_nummer}|${r.noegle}`)).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));

  const paidItem = (p) => {
    const bank = p.bankKey ? byKey.get(p.bankKey) : null;
    const origin = bank
      ? `Bankens postering ${esc(daDate(bank.dato))}: ${esc(bank.tekst || '–')}, ${ore(bank.beloeb)} kr`
      : p.bankKey
        ? 'Bankens postering findes ikke længere blandt de uploadede'
        : `Indtastet${p.source ? ` (${esc(p.source)})` : ''}, uden bankpostering`;
    const differs = bank && Math.abs(-Number(bank.beloeb) - p.total) >= 0.005;
    return `<li class="mg-pay">
      <details class="tx-detail">
        <summary>
          <span class="mg-pay-main"><strong>Termin ${esc(termLabel(p.date))}</strong><span>${p.paidOn ? `betalt ${esc(daDate(p.paidOn))}` : 'ikke betalt fra en uploadet konto'}</span></span>
          <span class="mg-pay-amount"><strong>${ore(p.total)}</strong><span>${bank ? 'fra banken' : 'indtastet'}</span></span>
        </summary>
        <p class="mg-status-note">${origin}${differs ? ' · <strong>beløbet afviger fra ydelsen</strong>' : ''}.</p>
        <form class="tb-limit-form" data-loan-payment-form data-loan-id="${esc(loan.id)}" data-payment-id="${esc(p.id || '')}">
          ${paymentFields(p)}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Gem rettelse</button>${p.id ? `<button type="button" class="btn btn-ghost btn-sm" data-loan-payment-delete="${esc(p.id)}">Slet terminen</button>` : ''}</div>
        </form>
      </details>
    </li>`;
  };

  const waitingItem = (u) => `<li class="mg-pay mg-pay-new">
      <span class="mg-pay-main"><strong>Termin ${esc(termLabel(u.termin))} · ikke registreret</strong><span>betalt ${esc(daDate(u.betalt_dato))} · forslag: rente ${kr(u.rente)} · bidrag ${kr(u.bidrag)} · afdrag ${kr(u.afdrag)} · restgæld ${kr(u.restgaeld)}</span></span>
      <span class="mg-pay-amount"><strong>${ore(u.ydelse)}</strong><span>fra banken</span></span>
    </li>`;

  const otherItem = (r) => `<li><div><strong>${esc(r.tekst || '–')}</strong><span>${esc(daDate(r.dato))} · ikke en termin</span></div><div class="esp-activity-right"><strong>${ore(r.beloeb)}</strong></div></li>`;

  return `
    <section class="card mg-postings" id="loanPostings-${esc(loan.id)}">
      <h2 class="card-title">Faktiske posteringer</h2>
      ${paymentCheckBlock(loan, postings, unmatched)}
      ${waiting.length ? `<div class="bk-due" id="loanUnregistered"><strong>${waiting.length === 1 ? 'En betaling' : `${waiting.length} betalinger`} fra banken er ikke registreret</strong><ul class="esp-activity">${waiting.map(waitingItem).join('')}</ul><button type="button" class="btn btn-primary btn-sm" data-loan-register="${esc(loan.id)}">Registrér</button></div>` : ''}
      ${paid.length ? `<details class="tx-detail"><summary>Ret en betalt termin (${paid.length})</summary><ul class="esp-activity mg-pay-list">${paid.map(paidItem).join('')}</ul></details>` : '<p class="esp-empty">Ingen betalte terminer registreret endnu.</p>'}
      ${others.length ? `<details class="tx-detail"><summary>Andre posteringer i kategorien (${others.length})</summary><ul class="esp-activity">${others.map(otherItem).join('')}</ul></details>` : ''}
      <details class="tx-detail">
        <summary>Tilføj en betalt termin</summary>
        <form class="tb-limit-form" data-loan-payment-form data-loan-id="${esc(loan.id)}" data-payment-id="">
          ${paymentFields()}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Tilføj</button></div>
        </form>
      </details>
    </section>`;
}

/**
 * Plan vs bank, term by term: for each term paid (or found in the bank and not registered yet),
 * the ydelse the plan expected (the plan as it stood before that term was paid) and what the bank
 * actually took. Returns [{ date, plan, bank, diff, registered }], oldest first.
 */
export function paymentChecks(loan, postings = [], unmatched = []) {
  const byKey = new Map(loanPostings(loan, postings).map((r) => [`${r.konto_nummer}|${r.noegle}`, r]));
  const paid = [...(loan.paid || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const expectedRow = (date, before) => mortgageSchedule({ ...loan, paid: before }).find((r) => r.date === date) || null;
  const expected = (date, before) => {
    const row = expectedRow(date, before);
    return row ? row.total : null;
  };
  const out = paid.map((p, i) => {
    const bankRow = p.bankKey ? byKey.get(p.bankKey) : null;
    const bank = bankRow ? -Number(bankRow.beloeb) : p.total;
    const row = expectedRow(p.date, paid.slice(0, i));
    const plan = row ? row.total : null;
    // A short first term: the bank's afdrag has no published formula, so the plan's is a skøn.
    return { date: p.date, plan, bank, diff: plan == null ? null : bank - plan, registered: true, fromBank: !!bankRow, estimate: !!(row && row.estimate) };
  });
  for (const u of (unmatched || []).filter((x) => x.laan_id === loan.id)) {
    const plan = expected(u.termin, paid);
    out.push({ date: u.termin, plan, bank: Number(u.ydelse), diff: plan == null ? null : Number(u.ydelse) - plan, registered: false, fromBank: true });
  }
  return out.sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

const signedOre = (v) => `${v > 0.004 ? '+' : ''}${ore(v)}`;

/**
 * Paired bars with a check mark: for each item the expected figure (light) next to the actual one
 * (dark), ✓ within 1 kr or the difference above the pair; tap a pair to read it. Then the table.
 * items: [{ label, a, b, text, note? }], legend: [label for a, label for b].
 */
function checkChart({ title, legend, items, summary, head }) {
  const H = 150;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const max = Math.max(...items.flatMap((c) => [c.a, c.b]), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v) => PAD.t + plotH - (v / top) * plotH;
  const band = plotW / items.length;
  const barW = Math.min(22, band * 0.3);
  const ok = (c) => Math.abs(c.b - c.a) < 1;
  // A known, explained difference (c.explained) is shown in grey with ≈, not as an error.
  const cls = (c) => (ok(c) ? 'ok' : c.explained ? 'known' : 'off');
  const cols = items
    .map((c, i) => {
      const cx = PAD.l + i * band + band / 2;
      const bar = (v, cls, dx) => `<rect class="${cls}" x="${(cx + dx).toFixed(1)}" y="${y(v).toFixed(1)}" width="${barW.toFixed(1)}" height="${Math.max(0, y(0) - y(v)).toFixed(1)}" rx="2"/>`;
      return `<g>${bar(c.a, 'mg-plan-bar', -barW - 1)}${bar(c.b, 'mg-bank-bar', 1)}
        <text class="mg-axis" x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle">${esc(c.label)}</text>
        <text class="mg-check-mark ${cls(c)}" x="${cx.toFixed(1)}" y="${(Math.min(y(c.a), y(c.b)) - 4).toFixed(1)}" text-anchor="middle">${ok(c) ? '✓' : `${c.explained ? '≈ ' : ''}${signedOre(c.b - c.a)}`}</text>
        <rect class="mg-hit" x="${(PAD.l + i * band).toFixed(1)}" y="${PAD.t}" width="${band.toFixed(1)}" height="${plotH}" data-mg-text="${esc(c.text)}"/></g>`;
    })
    .join('');
  const rowsHtml = items
    .map((c) => `<tr><td>${esc(c.rowLabel || c.label)}${c.note ? ` ${esc(c.note)}` : ''}</td><td class="num">${ore(c.a)}</td><td class="num">${ore(c.b)}</td><td class="num ${ok(c) || c.explained ? (c.explained && !ok(c) ? 'mg-known' : '') : 'neg'}">${signedOre(c.b - c.a)}${ok(c) ? ' ✓' : ''}</td></tr>`)
    .join('');
  return `<figure class="mg-chart mg-check">
      <figcaption class="mg-housing-title">${title}</figcaption>
      <ul class="mg-chart-legend"><li><i class="mg-dot mg-plan-key"></i>${legend[0]}</li><li><i class="mg-dot mg-bank-key"></i>${legend[1]}</li></ul>
      ${readout(summary)}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(summary)}">${gridAndAxis(top, step, y, plotW)}${cols}</svg>
      <div class="table-wrap"><table class="tx-table mg-table"><thead><tr>${head.map((h, i) => `<td${i ? ' class="num"' : ''}>${h}</td>`).join('')}</tr></thead><tbody>${rowsHtml}</tbody></table></div>
    </figure>`;
}

const checkSummary = (items, what) => {
  const diff = items.filter((c) => Math.abs(c.b - c.a) >= 1);
  const off = diff.filter((c) => !c.explained).length;
  const known = diff.length - off;
  const knownText = known ? `; ${known === 1 ? '1 kendt forskel' : `${known} kendte forskelle`} (≈)` : '';
  if (off) return `${off} af ${items.length} ${what} afviger${knownText}`;
  if (known) return `Resten passer (inden for 1 kr)${knownText}`;
  return items.length === 1 ? 'Passer (inden for 1 kr)' : `Alle ${items.length} ${what} passer (inden for 1 kr)`;
};

/** Chart and table: the plan's ydelse next to the bank's payment for every paid term. */
export function paymentCheckBlock(loan, postings = [], unmatched = []) {
  const checks = paymentChecks(loan, postings, unmatched).filter((c) => c.plan != null);
  if (!checks.length) return '';
  const items = checks.map((c) => ({
    label: termLabel(c.date),
    note: [c.estimate ? '≈' : '', c.registered ? '' : '(ny)'].filter(Boolean).join(' '),
    a: c.plan,
    b: c.bank,
    explained: !!c.estimate,
    text: `<strong>Termin ${esc(termLabel(c.date))}</strong>: plan ${ore(c.plan)} · banken ${ore(c.bank)} · forskel ${signedOre(c.diff)} kr${Math.abs(c.diff) < 1 ? ' ✓' : ''}${c.registered ? '' : ' (ikke registreret)'}`,
  }));
  return checkChart({
    title: 'Ydelse før skat pr. termin: plan mod banken',
    legend: ['Plan', 'Banken'],
    items,
    // Each term is checked against the plan as it stood before that term was paid. ≈ = the short
    // first term: rente and bidrag for the days from the payout, the afdrag a skøn (no formula).
    summary: checkSummary(items, 'terminer'),
    head: ['Termin', 'Plan', 'Banken', 'Forskel'],
  });
}

/** The rubrik on the årsopgørelse with rente + bidrag on realkredit loans. */
export const RENTE_RUBRIK = { rubrik: '41', post: 'Renteudgifter realkredit' };

/**
 * Rente og bidrag per year and person: the app's figure (each loan's terms in the year, split
 * equally between its owners, all loans together) next to rubrik 41 on that person's årsopgørelse
 * (skatteopgoerelse). Returns [{ year, owner, app, skat }] for the rows of that rubrik.
 */
export function taxChecks(loans = [], skatRows = []) {
  const perLoan = (loans || []).map((l) => ({ people: l.people && l.people.length ? l.people : ['Christian', 'Janne'], years: scheduleByYear(mortgageSchedule(l)) }));
  // Per person and year the årsopgørelse (final), else the forskudsopgørelse (planned).
  const best = new Map();
  for (const r of (skatRows || []).filter((x) => String(x.rubrik) === RENTE_RUBRIK.rubrik)) {
    const key = `${r.person}|${r.aar}`;
    const final = (r.kilde_type || 'årsopgørelse') === 'årsopgørelse';
    if (!best.has(key) || final) best.set(key, r);
  }
  return [...best.values()]
    .map((r) => {
      const year = Number(r.aar);
      const app = perLoan.reduce((t, l) => {
        const y = l.years.find((x) => x.year === year);
        return t + (y && l.people.includes(r.person) ? y.interestAndContribution / l.people.length : 0);
      }, 0);
      // Stored with the form's sign (a fradrag is negative).
      return { year, owner: r.person, app, skat: Math.abs(Number(r.vaerdi)), planned: (r.kilde_type || 'årsopgørelse') === 'forskudsopgørelse' };
    })
    .sort((a, b) => a.year - b.year || a.owner.localeCompare(b.owner));
}

/** Skat: the app's rente og bidrag per year and person against rubrik 41, and the form. */
export function taxCheckCard(loans = [], skatRows = []) {
  const checks = taxChecks(loans, skatRows);
  const thisYear = new Date().getFullYear();
  const years = new Set(checks.map((c) => c.year));
  // Rubrik 41 above the app's figure = other loans the person had (fx a sold one): explained.
  const other = (c) => c.skat - c.app >= 1;
  const items = checks.map((c) => ({
    label: years.size > 1 ? `${c.year} ${c.owner}` : c.owner,
    rowLabel: `${c.year} ${c.owner}`,
    note: [c.planned ? '(forskud)' : '', other(c) ? '≈ andre lån' : ''].filter(Boolean).join(' '),
    explained: other(c),
    a: c.app,
    b: c.skat,
    text: `<strong>${c.year}, ${esc(c.owner)}</strong>: appen ${ore(c.app)} · ${c.planned ? 'forskudsopgørelsen' : 'årsopgørelsen'} ${ore(c.skat)} · forskel ${signedOre(c.skat - c.app)} kr${Math.abs(c.skat - c.app) < 1 ? ' ✓' : ''}`,
  }));
  const form = skatRows
    ? `<details class="tx-detail">
        <summary>Tilføj eller ret rubrik 41 fra års- eller forskudsopgørelsen</summary>
        <p class="mg-status-note">Renteudgifter til realkreditinstitutter (rubrik 41) på hver persons årsopgørelse: rente og bidrag for året, som banken har indberettet. Samme år og person erstattes.</p>
        <form class="tb-limit-form" data-skat-form>
          ${field('År', 'aar', thisYear - 1, 'type="number" min="2000" max="2100" required inputmode="numeric"')}
          <div class="form-field"><label>Dokument</label><select name="kilde_type"><option value="årsopgørelse">Årsopgørelse (endelig)</option><option value="forskudsopgørelse">Forskudsopgørelse (plan)</option></select></div>
          <div class="form-field"><label>Hvem</label><select name="person"><option>Christian</option><option>Janne</option></select></div>
          ${money('Renteudgifter (kr, rubrik 41)', 'vaerdi', '', 'required min="0"')}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Gem</button></div>
        </form>
      </details>`
    : '<p class="esp-notice">Tabellen skatteopgoerelse er ikke oprettet endnu.</p>';
  return `
    <section class="card">
      <h2 class="card-title">Skat: rente og bidrag mod årsopgørelsen</h2>
      <p class="card-subtitle">Rente og bidrag pr. år og person, som appen regner det (fordelt ligeligt), mod rubrik 41 på årsopgørelsen (eller forskudsopgørelsen for et år uden årsopgørelse). Rubrik 41 tæller alle personens realkreditlån, også lån, der ikke er i appen (fx et solgt lån): er rubrik 41 højere end appen, vises forskellen grå med ≈. Er den lavere, er det en fejl (rød). Fradraget selv står under Tax.</p>
      ${items.length ? checkChart({ title: 'Renteudgifter: appen mod årsopgørelsen', legend: ['Appen', 'Årsopgørelsen'], items, summary: checkSummary(items, 'tal'), head: ['År', 'Appen', 'Årsopg.', 'Forskel'] }) : '<p class="esp-empty">Ingen tal fra årsopgørelsen endnu.</p>'}
      ${form}
    </section>`;
}

/** One rate's fields (laan_satser). */
function rateFields(r = {}) {
  return `${field('Gælder fra', 'gaelder_fra', r.from || '', 'type="date" required')}
    ${field('Rentesats (% om året)', 'rentesats', r.annualPct ?? '', 'type="number" step="0.00001" min="0" required inputmode="decimal"')}
    ${field('Bidragssats (% om året)', 'bidragssats', r.contributionPct ?? 0, 'type="number" step="0.00001" min="0" inputmode="decimal"')}
    ${field('Kilde (valgfri)', 'kilde', r.source || '', 'placeholder="fx Rentetilpasning jan 2027"')}
    <div class="form-field mg-checks"><label><input type="checkbox" name="skoen" ${r.estimate ? 'checked' : ''} /> Skøn (vises med ≈)</label><label><input type="checkbox" name="afdragsfri" ${r.interestOnly ? 'checked' : ''} /> Afdragsfri</label></div>`;
}

/** Satser: every rate with a form to correct or delete it, and one to add a new rentetilpasning. */
export function loanRatesCard(loan) {
  const rates = [...(loan.rates || [])].sort((a, b) => String(b.from).localeCompare(String(a.from)));
  const item = (r) => `<li class="mg-pay">
      <details class="tx-detail">
        <summary>
          <span class="mg-pay-main"><strong>Fra ${esc(daDate(r.from))}${r.estimate ? ' ≈' : ''}</strong><span>${esc(r.source || '')}${r.interestOnly ? `${r.source ? ' · ' : ''}afdragsfri` : ''}</span></span>
          <span class="mg-pay-amount"><strong>${pctDa(r.annualPct)}</strong><span>bidrag ${pctDa(r.contributionPct || 0)}</span></span>
        </summary>
        <form class="tb-limit-form" data-loan-rate-form data-loan-id="${esc(loan.id)}" data-rate-id="${esc(r.id || '')}">
          ${rateFields(r)}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Gem rettelse</button>${r.id ? `<button type="button" class="btn btn-ghost btn-sm" data-loan-rate-delete="${esc(r.id)}">Slet satsen</button>` : ''}</div>
        </form>
      </details>
    </li>`;
  return `
    <section class="card">
      <h2 class="card-title">Satser</h2>
      <p class="card-subtitle">Rente og bidrag fra hver dato. Ved en ny sats regnes ydelsen om over de terminer, der er tilbage, som banken gør.</p>
      ${rates.length ? `<ul class="esp-activity mg-pay-list">${rates.map(item).join('')}</ul>` : '<p class="esp-empty">Ingen satser endnu.</p>'}
      <details class="tx-detail">
        <summary>Tilføj ny sats (rentetilpasning)</summary>
        <form class="tb-limit-form" data-loan-rate-form data-loan-id="${esc(loan.id)}" data-rate-id="">
          ${rateFields()}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Tilføj</button></div>
        </form>
      </details>
    </section>`;
}

/** Lånets oplysninger: the loan's own details (laan), folded. */
export function loanDetailsCard(loan) {
  const per = [1, 2, 4, 12].map((n) => `<option value="${n}" ${n === (loan.termsPerYear || 4) ? 'selected' : ''}>${n}</option>`).join('');
  return `
    <section class="card">
      <details class="tx-detail">
        <summary>Lånets oplysninger</summary>
        <p class="mg-status-note">Hovedstol og datoer ændrer hele betalingsplanen. Bankkonto og kategori bestemmer, hvilke posteringer der hører til lånet.</p>
        <form class="tb-limit-form" data-loan-form data-loan-id="${esc(loan.id)}">
          ${field('Navn', 'navn', loan.name, 'required')}
          ${field('Långiver', 'laangiver', loan.lender)}
          ${field('Lånenummer', 'laanenummer', loan.number)}
          ${money('Hovedstol (kr)', 'hovedstol', loan.principal, 'required min="1"')}
          ${field('Udbetalt', 'udbetalt', loan.payoutDate, 'type="date" required')}
          ${field('Første termin (sidste dag)', 'foerste_termin', loan.firstTermEnd, 'type="date" required')}
          ${field('Sidste termin', 'sidste_termin', loan.lastTermEnd, 'type="date" required')}
          <div class="form-field"><label>Terminer pr. år</label><select name="terminer_pr_aar">${per}</select></div>
          ${field('Bankkonto (betales fra)', 'bank_konto', loan.bankAccount || '')}
          ${field('Bankens kategori for betalingen', 'bank_kategori', loan.bankCategory || '')}
          ${field('Note', 'note', loan.note || '')}
          <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Gem</button></div>
        </form>
      </details>
    </section>`;
}

// Shared with the loan comparison (src/loanCompareView.js).
export { W, PAD, niceStep, gridAndAxis, readout, kr, esc, kpi, daDate };
