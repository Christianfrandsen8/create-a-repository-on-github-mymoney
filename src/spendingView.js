// Spending tab, top part: what can be put aside each month (planned and actual), the
// spreadsheet-style table for Janne, Christian and the total, one month at a time with its
// categories and postings, the trend, and whose each bank account is. Figures come from the
// Jyske Bank postings (bankBook.rows); the plan from the budget lines (budgetBook) and the loan.

import { formatCurrency } from './calculations.js';
import { bankBook } from './bankBook.js';
import { budgetBook, budgetLines, budgetOn } from './budgetBook.js';
import { loanBook } from './loanBook.js';
import { mortgageSchedule } from './mortgage.js';
import { loanBudgetByMonth, nextMonths } from './spendingOverview.js';
import {
  ACCOUNT_ROLES,
  ALL_CATEGORIES,
  PEOPLE,
  SPEND_CATEGORIES,
  accountsIn,
  averageMonths,
  classify,
  coverageRanges,
  monthSummary,
  missingSalary,
  monthsCovered,
  plannedMonth,
} from './spending.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const signed = (n) => `${n < 0 ? '−' : ''}${whole(Math.abs(n))}`;
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const monthLabel = (m, short = false) => {
  const name = MONTHS[Number(m.slice(5, 7)) - 1];
  return short ? `${name.slice(0, 3)} ${m.slice(2, 4)}` : `${name} ${m.slice(0, 4)}`;
};
const shortDate = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)}`;

/**
 * The budget for "Planned": the budget lines in force today (budget_linjer) and the mortgage's
 * ydelse from its payment plan, averaged over the next 12 months (as on the Budgetkontoen card).
 */
function plannedBudget(today = new Date().toISOString().slice(0, 10)) {
  const lines = budgetOn(budgetLines(budgetBook.rows), today).map((l) => ({ cat: l.category, monthly: l.monthly, owner: l.owner }));
  const plans = (loanBook.loans || []).map((l) => ({ schedule: mortgageSchedule(l), payoutDate: l.payoutDate }));
  if (plans.length) {
    const ahead = [today.slice(0, 7), ...nextMonths(today.slice(0, 7), 11)];
    const perMonth = loanBudgetByMonth(plans, ahead);
    lines.push({ cat: 'loan', monthly: perMonth.reduce((t, v) => t + v, 0) / ahead.length, owner: 'Fælles' });
  }
  return lines;
}

/** Everything the page needs, worked out once per render. */
export function spendingModel(state) {
  const saved = (state.household && state.household.bankAccounts) || {};
  const overrides = (state.household && state.household.bankOverrides) || {};
  const rows = bankBook.rows || [];
  const accounts = accountsIn(rows, saved);
  const trips = (state.household && state.household.trips) || [];
  const items = classify(rows, saved, overrides, trips);
  const months = monthsCovered(coverageRanges(bankBook.imports), accounts);
  const summaries = new Map(months.map((m) => [m.month, monthSummary(items, m.month)]));
  const full = months.filter((m) => m.full).slice(0, 3);
  const avg = averageMonths(full.map((m) => summaries.get(m.month)));
  const plan = plannedMonth(plannedBudget(), avg);
  const pick = months.some((m) => m.month === state.spendingMonth) ? state.spendingMonth : (full[0] || months[0] || {}).month;
  return { trips, accounts, items, months, summaries, full, avg, plan, pick, unknown: accounts.filter((a) => !a.known), noSalary: missingSalary(accounts) };
}

function heroCard(model, owner) {
  const { avg, plan, full, unknown, noSalary } = model;
  const person = PEOPLE.includes(owner) ? owner : null;
  const planned = person ? plan.split[person].left : plan.total.left;
  const actual = person ? avg.split[person].left : avg.total.left;
  const invested = person ? avg.split[person].invested : avg.total.invested;
  const range = full.length ? `${monthLabel(full[full.length - 1].month, true)}–${monthLabel(full[0].month, true)}` : '';
  return `
    <section class="card sp-hero">
      <h1 class="card-title">${person ? `${esc(person)} can put aside` : 'You can put aside'}</h1>
      <p class="card-subtitle">A month, after the mortgage, housing, insurance, subscriptions, food and your own spending${person ? ', with joint costs split 50/50' : ''}.</p>
      ${noSalary.length ? `<p class="esp-notice">${esc(noSalary.join(' and '))}'s Lønkonto is not uploaded yet, so ${noSalary.length > 1 ? 'their' : noSalary[0] === 'Janne' ? 'her' : 'his'} income and private spending are missing and the split is not right. Upload it under "Jyske Bank: posteringer" below and pick the owner under "Our bank accounts".</p>` : ''}
      ${unknown.length ? `<p class="esp-notice">Tell the app whose ${unknown.map((a) => `<strong>${esc(a.name || a.nr)}</strong> (${esc(a.nr)})`).join(', ')} is under "Our bank accounts" below; until then it is left out of Janne and Christian.</p>` : ''}
      <div class="esp-kpis">
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Planned</span><strong class="esp-kpi-value esp-kpi-big">${esc(signed(planned))}<small>DKK</small></strong><span class="esp-kpi-sub">income minus the budget${plan.fromActual.length ? '; categories without a budget line use the actual average' : ''}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Actual</span><strong class="esp-kpi-value">${esc(signed(actual))}<small>DKK</small></strong><span class="esp-kpi-sub">${full.length ? `average of ${full.length} full month${full.length === 1 ? '' : 's'}, ${esc(range)}` : 'needs a full month from the bank'}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Invested or saved</span><strong class="esp-kpi-value">${esc(whole(invested))}<small>DKK</small></strong><span class="esp-kpi-sub">a month on average, already part of "Actual"</span></div>
      </div>
      ${
        person
          ? ''
          : `<div class="sp-people">${PEOPLE.map(
              (p) => `<div><span>${esc(p)}</span><strong>${esc(signed(plan.split[p].left))}</strong><small>planned · ${esc(signed(avg.split[p].left))} actual</small></div>`
            ).join('')}</div>`
      }
    </section>`;
}

/** The spreadsheet's overview: one row per line, Total | Janne | Christian. */
function tableCard(model, mode) {
  const { avg, plan, summaries, pick, full } = model;
  const s = mode === 'plan' ? plan : mode === 'month' && pick ? summaries.get(pick) : avg;
  if (!s) return '';
  const cols = [s.total, ...PEOPLE.map((p) => s.split[p])];
  const row = (label, get, cls = '') => `<tr class="${cls}"><th scope="row">${label}</th>${cols.map((c) => `<td class="num">${esc(signed(get(c)))}</td>`).join('')}</tr>`;
  const tab = (id, label) => `<button type="button" class="filter-pill ${mode === id ? 'active' : ''}" data-sp-mode="${id}" aria-pressed="${mode === id}">${label}</button>`;
  return `
    <section class="card">
      <h2 class="card-title">Every month</h2>
      <p class="card-subtitle">Like the spreadsheet: joint income and costs are split 50/50 between you.</p>
      <div class="hh-tabs sp-modes">${tab('avg', full.length ? `Average, ${full.length} mo.` : 'Average')}${tab('plan', 'Planned')}${pick ? tab('month', esc(monthLabel(pick, true))) : ''}</div>
      <div class="table-wrap"><table class="tx-table sp-table">
        <thead><tr><th></th><th class="num">Total</th>${PEOPLE.map((p) => `<th class="num">${esc(p)}</th>`).join('')}</tr></thead>
        <tbody>
          ${row('Income after tax', (c) => c.income, 'sp-income')}
          ${SPEND_CATEGORIES.map((c) => row(esc(c.label), (x) => -x.spend[c.id])).join('')}
          ${mode === 'plan' ? '' : row('From / to each other', (c) => (c === cols[0] ? 0 : c.fromPartner || 0), 'sp-sub')}
          ${row('Left to put aside', (c) => c.left, 'sp-left')}
          ${mode === 'plan' ? '' : row('of which invested or saved', (c) => c.invested || 0, 'sp-sub')}
        </tbody>
      </table></div>
      ${
        mode !== 'plan'
          ? `<p class="tb-note">Moved to the joint accounts: ${PEOPLE.map((p) => `${esc(p)} ${esc(whole(s.split[p].toJoint || 0))}`).join(', ')} kr.</p>`
          : `<p class="tb-note">${plan.fromActual.length ? `No budget line for ${esc(plan.fromActual.map((id) => SPEND_CATEGORIES.find((c) => c.id === id).label.toLowerCase()).join(', '))}: the actual average is used. ` : ''}Edit the budget under "Budget" below.</p>`
      }
    </section>`;
}

/** One month: the months to pick, what came in and went out, categories with their postings. */
function monthCard(model) {
  const { months, summaries, pick, items, avg } = model;
  if (!pick) return '';
  const s = summaries.get(pick);
  const info = months.find((m) => m.month === pick);
  const chips = months
    .map((m) => `<button type="button" class="filter-pill ${m.month === pick ? 'active' : ''}" data-sp-month="${m.month}" aria-pressed="${m.month === pick}">${esc(monthLabel(m.month, true))}${m.full ? '' : '*'}</button>`)
    .join('');
  const top = Math.max(1, ...SPEND_CATEGORIES.map((c) => Math.max(s.total.spend[c.id], avg.total.spend[c.id])));
  const options = (cur) => ALL_CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === cur ? 'selected' : ''}>${esc(c.label)}</option>`).join('');
  const posting = (it) => `<li>
      <div><strong>${esc(it.tekst || '–')}</strong><span>${esc(shortDate(it.dato))} · ${esc(it.account.name || it.konto_nummer)}</span></div>
      <div class="esp-activity-right"><strong>${esc(signed(it.beloeb))}</strong>
        <label class="sp-move"><span class="sr-only">Category</span><select data-sp-move="${esc(it.key)}">${options(it.category)}</select></label></div>
    </li>`;
  const inMonth = items.filter((it) => it.month === pick);
  const cats = SPEND_CATEGORIES.map((c) => {
    const list = inMonth.filter((it) => it.category === c.id).sort((a, b) => a.beloeb - b.beloeb);
    const v = s.total.spend[c.id];
    return `<details class="sp-cat">
        <summary><span class="sp-cat-name">${esc(c.label)}</span>
          <span class="sp-cat-bar"><i style="width:${((Math.max(0, v) / top) * 100).toFixed(1)}%"></i>${avg.months ? `<b style="left:${((Math.max(0, avg.total.spend[c.id]) / top) * 100).toFixed(1)}%" title="Average"></b>` : ''}</span>
          <strong>${esc(whole(v))}</strong></summary>
        ${list.length ? `<ul class="esp-activity">${list.map(posting).join('')}</ul>` : '<p class="esp-empty">Nothing this month.</p>'}
      </details>`;
  }).join('');
  const other = (id, label) => {
    const list = inMonth.filter((it) => it.category === id).sort((a, b) => b.beloeb - a.beloeb);
    return list.length ? `<details class="sp-cat sp-cat-plain"><summary><span class="sp-cat-name">${label}</span><span></span><strong>${list.length}</strong></summary><ul class="esp-activity">${list.map(posting).join('')}</ul></details>` : '';
  };
  return `
    <section class="card">
      <h2 class="card-title">${esc(monthLabel(pick))}</h2>
      <div class="hh-tabs sp-months" role="group" aria-label="Choose a month">${chips}</div>
      ${info && !info.full ? `<p class="esp-notice">Not a full month yet: ${esc(info.missing.join(', '))} ${info.missing.length === 1 ? 'is' : 'are'} not uploaded for all of it.</p>` : ''}
      <div class="esp-kpis sp-month-kpis">
        <div class="esp-kpi"><span class="esp-kpi-label">Came in</span><strong class="esp-kpi-value">${esc(whole(s.total.income))}<small>DKK</small></strong></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Spent</span><strong class="esp-kpi-value">${esc(whole(s.total.spent))}<small>DKK</small></strong></div>
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Left</span><strong class="esp-kpi-value">${esc(signed(s.total.left))}<small>DKK</small></strong></div>
      </div>
      <p class="ip-legend"><span class="ip-key"></span>${esc(monthLabel(pick, true))} <span class="ip-key sp-key-avg"></span>average</p>
      ${cats}
      ${other('income', 'Income')}${other('invest', 'Invested or saved')}${other('paidback', 'Paid for someone, got it back')}${other('transfer', 'Between our accounts')}
      <p class="tb-note">Wrong category? Pick another one next to the posting; it is remembered.</p>
    </section>`;
}

/** Left to put aside per month: a bar per month, newest on the right. */
function trendCard(model) {
  const list = [...model.months].reverse();
  if (list.length < 2) return '';
  const vals = list.map((m) => model.summaries.get(m.month).total.left);
  const max = Math.max(1, ...vals.map(Math.abs));
  return `
    <section class="card">
      <h2 class="card-title">Left each month</h2>
      <p class="card-subtitle">What came in minus what was spent, for the household. * = not a full month.</p>
      <div class="sp-trend">${list
        .map((m, i) => {
          const v = vals[i];
          const h = ((Math.abs(v) / max) * 100).toFixed(1);
          return `<button type="button" class="sp-trend-col ${m.month === model.pick ? 'is-on' : ''} ${m.full ? '' : 'is-partial'}" data-sp-month="${m.month}" title="${esc(monthLabel(m.month))}: ${esc(signed(v))} DKK">
            <span class="sp-trend-val">${esc(signed(v / 1000))}k</span>
            <span class="sp-trend-area"><i class="${v < 0 ? 'neg' : ''}" style="height:${h}%"></i></span>
            <span class="sp-trend-label">${esc(monthLabel(m.month, true).slice(0, 3))}${m.full ? '' : '*'}</span>
          </button>`;
        })
        .join('')}</div>
    </section>`;
}

function accountsCard(model) {
  if (!model.accounts.length) return '';
  const sel = (nr, field, value, opts) => `<select data-sp-account="${esc(nr)}" data-field="${field}">${opts.map(([v, l]) => `<option value="${v}" ${v === value ? 'selected' : ''}>${esc(l)}</option>`).join('')}</select>`;
  return `
    <details class="card esp-details" ${model.unknown.length ? 'open' : ''}>
      <summary>Our bank accounts</summary>
      <p class="esp-empty">Whose each account is decides whose income and spending it is. Joint accounts are split 50/50.</p>
      <ul class="esp-activity sp-accounts">${model.accounts
        .map(
          (a) => `<li><div><strong>${esc(a.name || 'Account')}</strong><span>${esc(a.nr)}</span></div>
          <div class="sp-account-pick">${sel(a.nr, 'owner', a.owner, [['', 'Whose?'], ['Janne', 'Janne'], ['Christian', 'Christian'], ['Joint', 'Joint']])}${sel(
            a.nr,
            'role',
            a.role,
            ACCOUNT_ROLES.map((r) => [r.id, r.label])
          )}</div></li>`
        )
        .join('')}</ul>
    </details>`;
}

/** Trips: spending while away counts as Holiday. */
function tripsCard(model) {
  const shortD = (iso) => `${Number(iso.slice(8, 10))} ${MONTHS[Number(iso.slice(5, 7)) - 1].slice(0, 3)} ${iso.slice(0, 4)}`;
  const spent = (t) => model.items.filter((it) => it.category === 'holiday' && it.dato >= t.from && it.dato <= t.to).reduce((sum, it) => sum - it.beloeb, 0);
  return `
    <section class="card">
      <h2 class="card-title">Trips</h2>
      <p class="card-subtitle">Everyday spending while you are away (food, transport, sports, beauty, clothes, other private, other) counts as Holiday. Bills at home (mortgage, housing, insurance, subscriptions, car) stay where they are.</p>
      ${
        model.trips.length
          ? `<ul class="esp-activity">${model.trips
              .map(
                (t) => `<li><div><strong>${esc(t.name || 'Trip')}</strong><span>${esc(shortD(t.from))} – ${esc(shortD(t.to))}</span></div>
                <div class="esp-activity-right"><strong>${esc(whole(spent(t)))} kr.</strong><span>so far</span></div>
                <button type="button" class="icon-btn danger" data-sp-trip-remove="${esc(t.id)}" aria-label="Remove ${esc(t.name || 'trip')}">×</button></li>`
              )
              .join('')}</ul>`
          : ''
      }
      <details class="esp-details" ${model.trips.length ? '' : 'open'}>
        <summary>Add a trip</summary>
        <form class="esp-form ip-inline-form" data-sp-trip>
          <label>Name<input type="text" name="name" placeholder="Summer holiday" required></label>
          <label>From<input type="date" name="from" required></label>
          <label>To<input type="date" name="to" required></label>
          <button type="submit" class="btn btn-primary btn-sm">Save trip</button>
        </form>
      </details>
    </section>`;
}

/** The top of the Spending tab; empty until bank postings exist. */
export function spendingOverviewHtml(state, owner = 'ALL') {
  if (!bankBook.ready || !(bankBook.rows || []).length) {
    return `<section class="card sp-hero"><h1 class="card-title">Spending</h1><p class="card-subtitle">Upload the Jyske Bank exports below (the joint accounts and both salary accounts). Then this page shows what came in, what went out by category, and what you can put aside each month for your investments.</p></section>`;
  }
  const model = spendingModel(state);
  const mode = ['avg', 'plan', 'month'].includes(state.spendingMode) ? state.spendingMode : 'avg';
  return `${heroCard(model, owner)}${tableCard(model, mode)}${monthCard(model)}${trendCard(model)}${tripsCard(model)}${accountsCard(model)}`;
}
