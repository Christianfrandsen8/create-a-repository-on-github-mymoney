// Investments → Qube: the fund at Christian's work as it is held (rules in qubeFund.js), in English like
// the other investment tabs. Before the first purchase: what the plan has for January.

import { FUND_CLASSES, nextFundDate, normalizeFund } from './employeeFund.js';
import { lastQuarterEnd, qubeBook, qubeClasses, qubeHistory, qubeLoan, qubeSummary } from './qubeFund.js';
import { qubeTax } from './taxes.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const whole = (v) => Math.abs(Math.round(Number(v) || 0)).toLocaleString('en-US');
const kr = (v) => `${Math.round(v) < 0 ? '−' : ''}${whole(v)}`;
const signed = (v) => `${Math.round(v) > 0 ? '+' : ''}${kr(v)}`;
const pct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(1)}%`;
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const tone = (v) => (v >= 0 ? 'pos' : 'neg');
const table = (head, body) => `<div class="table-wrap"><table class="tx-table sc-table sc-each"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const tr = (label, cells, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th>${cells.map((c) => `<td class="num">${c}</td>`).join('')}</tr>`;

function chart(points) {
  if (points.length < 2) return '';
  const W = 320, H = 110, P = 6;
  const t = (p) => Date.parse(p.date);
  const from = t(points[0]);
  const span = t(points[points.length - 1]) - from || 1;
  const top = Math.max(1, ...points.flatMap((p) => [p.value, p.paid]));
  const x = (p) => P + ((t(p) - from) / span) * (W - 2 * P);
  const line = (key) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${(P + (1 - p[key] / top) * (H - 2 * P)).toFixed(1)}`).join(' ');
  const last = points[points.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" class="hh-loan-svg" role="img" aria-label="Value ${kr(last.value)} DKK, paid in ${kr(last.paid)} DKK">
        <path d="${line('paid')}" class="hh-loan-plan" /><path d="${line('value')}" class="hh-loan-paid" />
      </svg>
      <div class="hh-loan-axis"><span>${esc(day(points[0].date))}</span><span>Solid value · dashed paid in</span><span>${esc(day(last.date))}</span></div>`;
}

const field = (label, input) => `<div class="form-field"><label>${label}</label>${input}</div>`;
const amounts = (label, date, today, rate, usd = {}) =>
  field(label, `<input name="date" type="date" required max="${today}" value="${date}" />`) +
  FUND_CLASSES.map((c) => field(`${esc(c.label)}, USD`, `<input name="part-${c.id}" type="number" step="any" min="0" inputmode="decimal" value="${esc(usd[c.id] ?? '')}" />`)).join('') +
  field('DKK per USD', `<input name="rate" type="number" step="any" min="0.01" required inputmode="decimal" value="${esc(rate)}" />`);

export function renderQubeView(container, state, today = new Date().toISOString().slice(0, 10)) {
  const book = qubeBook(state.household);
  const s = qubeSummary(book, today);
  const plan = normalizeFund(state.investPlan && state.investPlan.fund);
  const lastRate = [...book.purchases, ...book.values].sort((a, b) => a.date.localeCompare(b.date)).pop();
  const rate = lastRate ? lastRate.rate : plan.rate;
  const next = nextFundDate(today);
  // The first purchase: the plan's split filled in.
  const split = book.purchases.length ? {} : Object.fromEntries(FUND_CLASSES.map((c) => [c.id, (plan.usd * c.pct) / 100]));
  const del = (kind, r) => `<button type="button" class="btn btn-ghost btn-sm" data-qube-delete="${kind}:${esc(r.id)}" aria-label="Delete ${esc(day(r.date))}">×</button>`;
  const planBtn = '<button type="button" class="btn btn-ghost btn-sm" data-tab="investments" data-investments-view="plan" data-goto="planFund">Plan ›</button>';
  const form = (kind, title, body, id) => `<details class="esp-details" id="${id}">
        <summary>${title}</summary>
        <form class="modal-form" data-qube-form="${kind}"><div class="form-grid">${body}</div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Save</button></div></form>
      </details>`;
  const held = book.purchases.length > 0;
  const top = held
    ? `<div class="esp-kpis">
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Value now</span><strong class="esp-kpi-value esp-kpi-big">${kr(s.value)}<small>DKK</small></strong><span class="esp-kpi-sub">${kr(s.valueUsd)} USD${s.valuedOn ? ` · ${esc(day(s.valuedOn))}` : ''}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Return</span><strong class="esp-kpi-value ${tone(s.gain)}">${signed(s.gain)}<small>DKK</small></strong><span class="esp-kpi-sub">${pct(s.returnPct)} before tax</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Return in USD</span><strong class="esp-kpi-value ${tone(s.gainUsd)}">${signed(s.gainUsd)}<small>USD</small></strong><span class="esp-kpi-sub">${pct(s.returnUsdPct)}</span></div>
      </div>
      ${chart(qubeHistory(book, today))}`
    : table(
        ['Planned', '', 'USD'],
        FUND_CLASSES.map((c) => tr(esc(c.label), [`${c.pct} %`, kr((plan.usd * c.pct) / 100)])).join('') +
          tr(next ? `Trade date ${esc(day(next.trade))}` : 'Total', ['', kr(plan.usd)], 'sc-total')
      );
  const classes = qubeClasses(book, today);
  // Her half of the tax so far this year is shown with the loan, without interest until the year is over.
  const t = qubeTax(state, today);
  const loan = qubeLoan(book, plan.loanPct, today, t.years);
  const half = s.value / 2;
  const owes = loan.owed + t.now / 2;
  const nameOf = (id) => (FUND_CLASSES.find((c) => c.id === id) || {}).label || id;
  container.innerHTML = `
    <section class="card" id="qubeFund">
      <div class="esp-hero-head"><div><h1 class="card-title">Qube</h1><p class="card-subtitle">Q4U · in Christian’s name, half each</p></div>${planBtn}</div>
      ${top}
    </section>
    ${
      classes.length
        ? `<section class="card">
      <h2 class="card-title">Funds</h2>
      ${table(
        ['USD', 'Paid in', 'Value', 'Return'],
        classes.map((c) => tr(esc(nameOf(c.id)), [kr(c.paid), kr(c.value), `<span class="${tone(c.gain)}">${pct(c.returnPct)}</span>`])).join('') +
          tr('Total', [kr(s.paidUsd), kr(s.valueUsd), pct(s.returnUsdPct)], 'sc-total')
      )}
    </section>`
        : ''
    }
    ${
      held
        ? `<section class="card">
      <h2 class="card-title">Who owns it</h2>
      ${table(
        ['DKK', 'Janne', 'Christian'],
        tr('Paid in', [kr(s.paid.Janne), kr(s.paid.Christian)]) +
          tr('Half of the value', [kr(half), kr(half)]) +
          tr('Loan note, incl. tax', [signed(-owes), signed(owes)]) +
          tr('Tax on Christian’s bill this year', ['', kr(-t.now)]) +
          tr('Left after tax', [kr(half - owes), kr(half + owes - t.now)], 'sc-total')
      )}
    </section>
    <section class="card">
      <h2 class="card-title">Loan note: ${owes < 0 ? 'Christian owes Janne' : 'Janne owes Christian'}</h2>
      ${table(
        ['Date', '', 'DKK', ''],
        loan.rows.map((r) => tr(esc(day(r.date)), [r.kind === 'purchase' ? 'Half of the purchase' : r.kind === 'tax' ? `Half of the tax ${esc(r.note)}` : esc(r.note || 'Paid back'), kr(r.kr), r.kind === 'repaid' ? del('repaid', r) : ''])).join('') +
          tr('Interest', [`${esc(plan.loanPct)} %`, kr(loan.interest), '']) +
          tr(`Half of the tax ${today.slice(0, 4)} so far`, ['', kr(t.now / 2), '']) +
          tr('Owed today', ['', kr(Math.abs(owes)), ''], 'sc-total')
      )}
      ${form('repaid', 'Add a repayment from Janne', field('Date', `<input name="date" type="date" required max="${today}" value="${today}" />`) + field('DKK', '<input name="kr" type="number" step="any" min="0.01" required inputmode="decimal" />') + field('Note', '<input name="note" type="text" maxlength="40" placeholder="Paid back" />'), 'qubeRepaid')}
    </section>`
        : ''
    }
    <section class="card">
      <h2 class="card-title">Purchases</h2>
      ${
        held
          ? table(
              ['Date', 'USD', 'DKK', 'Paid by', ''],
              [...book.purchases].reverse().map((p) => tr(esc(day(p.date)), [kr(p.usd), kr(p.usd * p.rate), p.payer === 'Both' ? 'Joint' : esc(p.payer), del('purchases', p)])).join('') + tr('Total', [kr(s.paidUsd), kr(s.paidKr), '', ''], 'sc-total')
            )
          : ''
      }
      ${form('purchases', 'Add a purchase', amounts('Trade date', today, today, rate, split) + field('Paid by', '<select name="payer"><option value="Both">Joint money</option><option>Janne</option><option>Christian</option></select>'), 'qubePurchase')}
    </section>
    ${
      held
        ? `<section class="card">
      <h2 class="card-title">Quarterly reports</h2>
      ${book.values.length ? table(['Date', 'USD', 'DKK', ''], [...book.values].reverse().map((v) => tr(esc(day(v.date)), [kr(v.usd), kr(v.usd * v.rate), del('values', v)])).join('')) : ''}
      ${form('values', 'Add a report', amounts('Value on', lastQuarterEnd(today), today, rate), 'qubeReport')}
    </section>`
        : ''
    }`;
}
