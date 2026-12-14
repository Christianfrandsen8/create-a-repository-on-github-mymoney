// Household spending → Lån: the card for Jannes lån til Christian (figures from src/familyLoan.js), in Danish.
import { familyLoanPayments, familyLoanSummary } from './familyLoan.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthLabel = (ym) => `${MONTHS[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const kpi = (label, value, sub = '') =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

/** The loan's summary for the app state: the payments typed in and the monthly amount from Overblik. */
export function familyLoanFor(state, today, monthlyDefault) {
  const h = (state && state.household) || {};
  const monthly = h.overviewLoan ?? monthlyDefault;
  return familyLoanSummary({ payments: familyLoanPayments(h), monthly, today });
}

/** Restgæld term by term: paid solid, plan dashed (the classes of the Properties → Home mini chart). */
function balanceChart(s, today) {
  const pts = [{ date: s.loan.firstTerm, balance: s.principal }, ...s.rows.map((r) => ({ date: r.date, balance: r.balance }))];
  if (pts.length < 2) return '';
  const W = 320;
  const H = 90;
  const x = (i) => 4 + (i / (pts.length - 1)) * (W - 8);
  const y = (v) => 6 + (1 - v / s.principal) * (H - 12);
  const lastPast = pts.reduce((k, p, i) => (p.date <= today ? i : k), 0);
  const path = (from, to) => pts.slice(from, to + 1).map((p, i) => `${i ? 'L' : 'M'}${x(from + i).toFixed(1)} ${y(p.balance).toFixed(1)}`).join(' ');
  return `<svg class="hh-loan-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Restgæld fra ${kr(s.principal)} kr til 0">
      <path class="hh-loan-paid" d="${path(0, lastPast)}"/>
      ${lastPast < pts.length - 1 ? `<path class="hh-loan-plan" d="${path(lastPast, pts.length - 1)}"/>` : ''}
      <circle class="hh-loan-dot" cx="${x(lastPast).toFixed(1)}" cy="${y(pts[lastPast].balance).toFixed(1)}" r="3.5"/>
    </svg>
    <div class="hh-loan-axis"><span>${monthLabel(s.rows[0].month)}</span><span>${s.payoff ? monthLabel(s.payoff) : ''}</span></div>`;
}

/**
 * The card: restgæld, paid, rente; the restgæld chart; the plan per year (rente = Christian's
 * renteudgift and Janne's renteindtægt that year), every term folded, and the forms: a payment for a
 * month (empty removes it) and the monthly amount.
 */
export function familyLoanCard(state, today, monthlyDefault) {
  const s = familyLoanFor(state, today, monthlyDefault);
  const h = (state && state.household) || {};
  const monthly = h.overviewLoan ?? monthlyDefault;
  const thisYear = Number(today.slice(0, 4));
  const mark = { typed: ' ✓', assumed: '', plan: '' };
  const termRow = (r) => `<tr${r.kind === 'plan' ? ' class="fl-plan"' : ''}>
      <td>${monthLabel(r.month)}${mark[r.kind]}</td><td class="num">${kr(r.paid)}</td><td class="num">${kr(r.interest)}</td><td class="num">${kr(r.repayment)}</td><td class="num">${kr(r.balance)}</td></tr>`;
  const head = (first) => `<thead><tr><td>${first}</td><td class="num">Betalt</td><td class="num">Rente</td><td class="num">Afdrag</td><td class="num">Restgæld</td></tr></thead>`;
  const yearRows = s.byYear
    .map((y) => `<tr${y.year === thisYear ? ' class="mg-now"' : ''}><td>${y.year}</td><td class="num">${kr(y.paid)}</td><td class="num">${kr(y.interest)}</td><td class="num">${kr(y.repayment)}</td><td class="num">${kr(y.balance)}</td></tr>`)
    .join('');
  const past = s.rows.filter((r) => r.kind !== 'plan');
  const coming = s.rows.filter((r) => r.kind === 'plan');
  const parts = s.loan.parts.map((p) => `<tr><td>${esc(p.label)}</td><td class="num">${kr(p.kr)}</td></tr>`).join('');
  return `<section class="card mg-overview" id="familyLoan">
      <h2 class="card-title">${esc(s.loan.name)}</h2>
      <p class="card-subtitle">${esc(s.loan.lender)} → ${esc(s.loan.borrower)} · ${String(s.loan.ratePct).replace('.', ',')} % · kr</p>
      <div class="esp-kpis">
        ${kpi('Restgæld', kr(s.balance), `af ${kr(s.principal)}`)}
        ${kpi('Betalt', kr(s.paidSoFar), `rente ${kr(s.interestSoFar)}`)}
        ${kpi(`Rente ${thisYear}`, kr(s.interestThisYear), '')}
        ${kpi('Indfriet', s.payoff ? monthLabel(s.payoff) : '–', `${kr(monthly)} pr. md.`)}
      </div>
      ${balanceChart(s, today)}
      <h3 class="mg-housing-title">Pr. år</h3>
      <div class="table-wrap"><table class="tx-table mg-table">${head('År')}<tbody>${yearRows}</tbody>
        <tfoot><tr class="mg-housing-total"><td>I alt</td><td class="num">${kr(s.byYear.reduce((t, y) => t + y.paid, 0))}</td><td class="num">${kr(s.interestTotal)}</td><td class="num">${kr(s.principal)}</td><td class="num"></td></tr></tfoot></table></div>
      <details class="tx-detail">
        <summary>Betalt (${past.length})</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('Termin')}<tbody>${past.map(termRow).join('')}</tbody></table></div>
      </details>
      ${coming.length ? `<details class="tx-detail">
        <summary>Kommende terminer (${coming.length})</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('Termin')}<tbody>${coming.map(termRow).join('')}</tbody></table></div>
      </details>` : ''}
      <details class="tx-detail">
        <summary>Lånets oplysninger</summary>
        <div class="table-wrap"><table class="tx-table mg-table"><tbody>
          ${parts}
          <tr class="mg-housing-total"><td>Lån i alt</td><td class="num">${kr(s.principal)}</td></tr>
          <tr><td>Rente pr. år</td><td class="num">${String(s.loan.ratePct).replace('.', ',')} %</td></tr>
          <tr><td>Løbetid</td><td class="num">${s.loan.years} år</td></tr>
          <tr><td>Første termin</td><td class="num">${monthLabel(s.loan.firstTerm.slice(0, 7))}</td></tr>
          <tr><td>Aftalt ydelse</td><td class="num">${kr(s.agreed)}</td></tr>
          <tr><td>Betales pr. md.</td><td class="num">${kr(monthly)}</td></tr>
        </tbody></table></div>
      </details>
      <details class="tx-detail sc-edit" id="familyLoanEdit">
        <summary>Registrér betaling</summary>
        <form class="modal-form" data-family-loan-payment>
          <div class="form-grid">
            <div class="form-field"><label>Måned</label><input name="month" type="month" required value="${esc(today.slice(0, 7))}" /></div>
            <div class="form-field"><label>Kr.</label><input name="kr" type="text" inputmode="decimal" placeholder="${kr(monthly)}" /></div>
          </div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem</button></div>
        </form>
      </details>
    </section>`;
}
