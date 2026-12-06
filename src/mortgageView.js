// Properties → a property's mortgage: the payment schedule from src/mortgage.js.
import { mortgageSchedule, scheduleByYear } from './mortgage.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Whole kroner with thousands separators and a real minus sign; the currency is named once.
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + Math.abs(n).toLocaleString('en-US');
};

const kpi = (label, value, sub) =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

const termLabel = (date) => {
  const [y, m] = date.split('-');
  return `${Number(m)}.${y}`;
};

/** The payment schedule card for one loan, by year with every term behind a tap. */
export function mortgageScheduleCard(loan, today = new Date().toISOString().slice(0, 10)) {
  const rows = mortgageSchedule(loan);
  if (!rows.length) return '';
  const years = scheduleByYear(rows);
  const regular = rows.find((r) => !r.stub) || rows[0];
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

  const head = (first) => `<thead><tr><td>${first}</td><td class="num">Payment</td><td class="num">Interest</td><td class="num">Contrib.</td><td class="num">Repaid</td><td class="num">Left</td></tr></thead>`;

  return `
    <section class="card">
      <h2 class="card-title">${esc(loan.name)}: payment schedule</h2>
      <p class="card-subtitle">${kr(loan.principal)} kr paid out ${esc(loan.payoutDate)} · ${rows.length} quarterly terms · paid off ${esc(termLabel(last.date))} · amounts in kr before tax</p>
      <div class="esp-kpis">
        ${kpi('Payment a term', kr(regular.total), `${kr(regular.payment)} + contribution ${kr(regular.contribution)}`)}
        ${kpi('Next term', next ? kr(next.total) : '–', next ? `${esc(termLabel(next.date))} · ${kr(next.repayment)} repaid` : 'Loan paid off')}
        ${kpi('Interest and contribution in all', kr(sum('interestAndContribution')), `${kr(sum('costAfterTax'))} after ${Math.round((loan.deductionRate || 0) * 1000) / 10}% deduction`)}
      </div>
      <div class="table-wrap"><table class="tx-table mg-table">${head('Year')}<tbody>${yearRows}</tbody></table></div>
      <details class="tx-detail">
        <summary>Each term</summary>
        <div class="table-wrap"><table class="tx-table mg-table">${head('Term')}<tbody>${termRows}</tbody></table></div>
        <p class="card-subtitle">* First term: ${esc(loan.payoutDate)} to ${esc(loan.firstTermEnd)}, part of a quarter. The schedule keeps the payment fixed when the interest rate changes, as the spreadsheet does.</p>
      </details>
    </section>`;
}
