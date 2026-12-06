// Household spending (Both only) → the shared mortgage: the payment schedule from src/mortgage.js.
// Shown in Danish (the bank's and the spreadsheet's words), with Danish number format.
import { mortgageSchedule, rateOn, scheduleByYear, taxRatesFor } from './mortgage.js';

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

const pctDa = (v) => `${String(+Number(v).toFixed(2)).replace('.', ',')} %`;

// What the deduction is worth this year, and how it is worked out.
function deductionNote(loan, years, year, rates) {
  const d = loan.deduction;
  const y = years.find((x) => x.year === year) || years[0];
  if (!d || !y) return '';
  const who = rates
    ? rates
        .used(y.year)
        .map((u) => `${esc(u.owner)} ${pctDa(u.pct)}${u.fallback ? ' (standard, ikke i tax_rates)' : u.year !== y.year ? ` (fra ${u.year})` : ''}`)
        .join(', ')
    : pctDa(d.basePct);
  const rule = `kommune- og kirkeskat af alle renter og bidrag: ${who}${d.extraPct ? ` + ${pctDa(d.extraPct)} af de første ${kr(d.extraLimit)} kr pr. person` : ''}`;
  return `<p class="card-subtitle">Rentefradrag ${y.year}: ${kr(y.deduction)} kr (${pctDa((y.deduction / y.interestAndContribution) * 100)} af ${kr(y.interestAndContribution)} kr) · ${rule}.</p>`;
}

/** The payment schedule card for one loan, by year with every term behind a tap. */
export function mortgageScheduleCard(baseLoan, today = new Date().toISOString().slice(0, 10), taxRateRows = null) {
  // Kommuneskat + kirkeskat per person from the tax_rates table, once it can be read.
  const rates = taxRateRows && baseLoan.deduction ? taxRatesFor(taxRateRows, ['Christian', 'Janne'], baseLoan.deduction.basePct) : null;
  const loan = rates ? { ...baseLoan, deduction: { ...baseLoan.deduction, basePctFor: rates.pctFor } } : baseLoan;
  const rows = mortgageSchedule(loan);
  if (!rows.length) return '';
  const years = scheduleByYear(rows);
  const perYear = loan.termsPerYear || 4;
  const pct = (r) => `${String(+(r * perYear * 100).toFixed(5)).replace('.', ',')} %`;
  const rateNow = rateOn(loan.rates, today, perYear);
  const coming = (loan.rates || []).filter((r) => String(r.from) > today).sort((a, b) => String(a.from).localeCompare(String(b.from)))[0];
  const lastRate = [...(loan.rates || [])].sort((a, b) => String(a.from).localeCompare(String(b.from))).at(-1);
  const next = rows.find((r) => r.date >= today);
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

  const termRows = rows
    .map(
      (r) => `<tr${next && r.n === next.n ? ' class="mg-now"' : ''}>
        <td>${termLabel(r.date)}${r.stub ? '*' : ''}</td>
        <td class="num">${kr(r.total)}</td>
        <td class="num">${kr(r.interest)}</td>
        <td class="num">${kr(r.contribution)}</td>
        <td class="num">${kr(r.repayment)}</td>
        <td class="num">${kr(r.balance)}</td>
      </tr>`
    )
    .join('');

  const head = (first) => `<thead><tr><td>${first}</td><td class="num">Ydelse</td><td class="num">Rente</td><td class="num">Bidrag</td><td class="num">Afdrag</td><td class="num">Restgæld</td></tr></thead>`;

  return `
    <section class="card">
      <h2 class="card-title">${esc(loan.name)}: betalingsplan</h2>
      <p class="card-subtitle">${kr(loan.principal)} kr udbetalt ${esc(daDate(loan.payoutDate))} · ${rows.length} terminer (kvartalsvis) · indfriet ${esc(termLabel(last.date))} · beløb i kr før skat</p>
      <div class="esp-kpis">
        ${kpi('Rente', pct(rateNow), coming ? `Fra ${esc(daDate(coming.from))}: ${pct(rateOn([coming], coming.from, perYear))}` : 'Tilpasses hvert år 1. januar')}
        ${kpi('Næste termin', next ? kr(next.total) : '–', next ? `${esc(termLabel(next.date))} · afdrag ${kr(next.repayment)}` : 'Lånet er indfriet')}
        ${kpi('Rente og bidrag i alt', kr(sum('interestAndContribution')), `${kr(sum('costAfterTax'))} efter rentefradrag`)}
      </div>
      <p class="card-subtitle">Renten tilpasses hver 1. januar, og ydelsen regnes om, så lånet stadig er betalt ud ${esc(termLabel(last.date))}. Efter ${esc(lastRate ? lastRate.from.slice(0, 4) : '')} er regnet med uændret rente (${lastRate ? pct(rateOn([lastRate], lastRate.from, perYear)) : ''}).</p>
      ${deductionNote(loan, years, thisYear, rates)}
      <div class="table-wrap"><table class="tx-table mg-table">${head('År')}<tbody>${yearRows}</tbody></table></div>
      <details class="tx-detail">
        <summary>Hver termin</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('Termin')}<tbody>${termRows}</tbody></table></div>
        <p class="card-subtitle">* Første termin: ${esc(daDate(loan.payoutDate))}–${esc(daDate(loan.firstTermEnd))}, en del af et kvartal.</p>
      </details>
    </section>`;
}
