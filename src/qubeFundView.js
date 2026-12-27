// Investments → Qube: the fund at Christian's work as it is held (rules in qubeFund.js), in English like
// the other investment tabs. Before the first purchase: what the plan has for January.

import { FUND_CLASSES, comingFundDate, fundYears, normalizeFund } from './employeeFund.js';
import { qubeAskCard } from './qubeAsk.js';
import { comingQuarters, lastQuarterEnd, qubeBook, qubeClasses, qubeHistory, qubeLoan, qubeQuarters, qubeSummary, qubeToReport } from './qubeFund.js';
import { classColor, classRing, deadlineHero, halves, quarterGrid, signed, signedPct, valueArea, whole, zeroBars } from './qubeCharts.js';
import { qubeRates, qubeTax } from './taxes.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const kr = (v) => `${Math.round(v) < 0 ? '−' : ''}${whole(v)}`;
const day = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const table = (head, body) => `<div class="table-wrap"><table class="tx-table sc-table sc-each"><thead><tr>${head.map((h, i) => `<th${i ? ' class="num"' : ''}>${h}</th>`).join('')}</tr></thead><tbody>${body}</tbody></table></div>`;
const tr = (label, cells, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th>${cells.map((c) => `<td class="num">${c}</td>`).join('')}</tr>`;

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
  const classes = qubeClasses(book, today);
  const nameOf = (id) => (FUND_CLASSES.find((c) => c.id === id) || {}).label || id;
  // Her half of the tax so far this year is shown with the loan, without interest until the year is over.
  const t = qubeTax(state, today);
  const loan = qubeLoan(book, plan.loanPct, today, t.years);
  const owes = loan.owed + t.now / 2;
  const next = comingFundDate(today);
  const hero = held
    ? `<div class="qf-hero">
        <div class="qf-hero-top"><div><strong class="qf-big">${kr(s.value)}</strong><span>DKK · $${whole(s.valueUsd)}</span></div><div class="qf-gain"><strong>${s.gain < 0 ? '▼' : '▲'} ${signedPct(s.returnPct)}</strong><span>${signed(s.gain)} DKK</span></div></div>
        ${valueArea(qubeHistory(book, today))}
      </div>`
    : next
      ? deadlineHero(next, today, plan.usd)
      : '';
  const ring = held
    ? classRing(classes.map((c) => ({ id: c.id, label: nameOf(c.id), value: c.value, note: `$${whole(c.value)}` })), { total: whole(s.valueUsd), unit: 'USD' })
    : classRing(FUND_CLASSES.map((c) => ({ id: c.id, label: c.label, value: (plan.usd * c.pct) / 100, note: `${c.pct}%` })), { total: whole(plan.usd), unit: 'USD' });
  // Four quarters at a time, the latest shown, the earlier ones folded.
  const quarters = qubeQuarters(book, today);
  const blocks = [];
  for (let i = quarters.length; i > 0; i -= 4) blocks.push(quarters.slice(Math.max(0, i - 4), i));
  // Shown from the start (Janne, 2026-12-27): until there are four, the coming quarters stand empty.
  if (quarters.length < 4) blocks[0] = [...quarters, ...comingQuarters(quarters, held ? book.purchases[0].date : next && next.trade, 4 - quarters.length)];
  if (!blocks[0].length) blocks.pop();
  const biggest = Math.max(0, ...quarters.map((q) => Math.abs(q.returnPct)));
  const inFund = FUND_CLASSES.filter((c) => !quarters.length || quarters.some((q) => Number.isFinite(q.classes[c.id])));
  const planKr = plan.usd * plan.rate;
  const rates = qubeRates(Number(today.slice(0, 4)));
  const report = qubeToReport(book, today);
  const debt = held && (loan.rows.length || Math.abs(owes) >= 1);
  container.innerHTML = `
    <section class="card" id="qubeFund">
      <div class="esp-hero-head"><h1 class="card-title">Qube</h1>${planBtn}</div>
      ${hero}
      ${!held || classes.length ? ring : ''}
      ${held ? '' : halves({ Janne: planKr / 2, Christian: planKr / 2 }, '50%')}
    </section>
    ${
      blocks.length
        ? `<section class="card" id="qubeQuarters">
      <h2 class="card-title">Per quarter</h2>
      <p class="qf-unit">Return in USD, before tax${quarters.length ? '' : ` · first report ${blocks[0][0].label} ${blocks[0][0].year}`}</p>
      ${quarterGrid(blocks[0], inFund, biggest)}
      ${blocks.length > 1 ? `<details class="esp-details"><summary>Earlier quarters</summary>${blocks.slice(1).map((b) => quarterGrid(b, inFund, biggest)).join('')}</details>` : ''}
    </section>`
        : ''
    }
    ${
      held
        ? ''
        : `<section class="card">
      <h2 class="card-title">After a year</h2>
      <p class="qf-unit">DKK, after tax</p>
      ${zeroBars(fundYears(planKr, rates).map((y) => ({ label: signedPct(y.returnPct), value: y.net, text: signed(y.net) })))}
    </section>`
    }
    ${qubeAskCard(held ? s.value : planKr, rates)}
    ${
      classes.length && book.values.length
        ? `<section class="card">
      <h2 class="card-title">Since the start</h2>
      ${zeroBars(classes.map((c) => ({ label: nameOf(c.id), value: c.returnPct, text: signedPct(c.returnPct), color: classColor(c.id) })))}
    </section>`
        : ''
    }
    ${
      held
        ? `<section class="card">
      <h2 class="card-title">Half each</h2>
      ${halves({ Janne: s.value / 2, Christian: s.value / 2 }, '50%')}
      ${
        debt
          ? `<p class="qf-owes">${owes < 0 ? 'Christian owes Janne' : 'Janne owes Christian'} <strong>${whole(owes)}</strong></p>
      <details class="esp-details">
        <summary>What is owed</summary>
        ${table(
          ['Date', '', 'DKK', ''],
          loan.rows.map((r) => tr(esc(day(r.date)), [r.kind === 'purchase' ? 'Half of the purchase' : r.kind === 'tax' ? `Half of the tax ${esc(r.note)}` : esc(r.note || 'Paid back'), kr(r.kr), r.kind === 'repaid' ? del('repaid', r) : ''])).join('') +
            (loan.rows.length ? tr('Interest', [`${esc(plan.loanPct)}%`, kr(loan.interest), '']) : '') +
            tr(`Tax ${today.slice(0, 4)} so far`, ['Half', kr(t.now / 2), '']) +
            tr(owes < 0 ? 'Christian owes' : 'Janne owes', ['', whole(owes), ''], 'sc-total')
        )}
      </details>
      ${form('repaid', 'Add a repayment from Janne', field('Date', `<input name="date" type="date" required max="${today}" value="${today}" />`) + field('DKK', '<input name="kr" type="number" step="any" min="0.01" required inputmode="decimal" />') + field('Note', '<input name="note" type="text" maxlength="40" placeholder="Paid back" />'), 'qubeRepaid')}`
          : ''
      }
    </section>`
        : ''
    }
    <section class="card">
      <h2 class="card-title">Update</h2>
      ${report ? `<p class="qf-owes" id="qubeSkat"><span>Report ${report.year}’s purchase to Skat<br><small>by ${esc(day(report.deadline))}</small></span><button type="button" class="btn btn-primary btn-sm" data-qube-reported="${report.year}">Done</button></p>` : ''}
      ${held ? form('values', 'Quarterly report', amounts('Value on', lastQuarterEnd(today), today, rate), 'qubeReport') : ''}
      ${form('purchases', 'Purchase', amounts('Trade date', today, today, rate, split) + field('Paid by', '<select name="payer"><option value="Both">Joint money</option><option>Janne</option><option>Christian</option></select>'), 'qubePurchase')}
      ${
        held
          ? `<details class="esp-details">
        <summary>History</summary>
        ${table(
          ['Purchases', 'USD', 'DKK', ''],
          [...book.purchases].reverse().map((p) => tr(esc(day(p.date)), [kr(p.usd), kr(p.usd * p.rate), del('purchases', p)])).join('') + tr('Total', [kr(s.paidUsd), kr(s.paidKr), ''], 'sc-total')
        )}
        ${book.values.length ? table(['Reports', 'USD', 'DKK', ''], [...book.values].reverse().map((v) => tr(esc(day(v.date)), [kr(v.usd), kr(v.usd * v.rate), del('values', v)])).join('')) : ''}
      </details>`
          : ''
      }
    </section>`;
}
