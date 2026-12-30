// Views for the household structure: Overview, Household spending, Investments
// (EquatePlus, Saxo Bank, Nordnet), Properties, Pension and Airbnb.
// Mobile first: stacked lists and cards, no tables.

import { normalizeFund } from './employeeFund.js';
import { qubeBook, qubeLoan, qubeSummary } from './qubeFund.js';
import { renderQubeView } from './qubeFundView.js';
import { computeHoldingMetrics, convertCurrency, formatCurrency, formatPercent, getPlatformColor } from './calculations.js';
import { platformAccounts, tradeBook, valuedAccounts } from './tradeBook.js';
import {
  dayChangeLabel,
  dayReturn,
  periodPnl,
  periodReturn,
  periodStart,
  pnlBreakdown,
  profitAfterTaxSeries,
  profitHistory,
  rebaseSeries,
  shareIncomeUsed,
} from './positions.js';
import { INSTRUMENT_TIMEFRAMES } from './marketData.js';
import { ASK_TAX, SHARE_TAX_HIGH, SHARE_TAX_LOW, SLEEVES, OTHER_SLEEVE, STOCK_IDEAS, taxYear } from './investmentPlan.js';
import { renderEmployeeSharesView } from './employeeSharesView.js';
import { planForMonth, renderPlanView } from './investmentPlanView.js';
import { liquidationTax, qubeTax, otherShareIncome } from './taxes.js';
import { loanBook } from './loanBook.js';
import { rentalBook } from './rentalBook.js';
import { rentalsFor } from './rental.js';
import { RENTAL_OWNER, rentalBusinessHtml } from './rentalBusinessView.js';
import { rentalFormue } from './rentalJobs.js';
import { mortgageSchedule } from './mortgage.js';
import { bankBook } from './bankBook.js';
import { loanCompareCard } from './loanCompareView.js';
import { loanDetailsCard, loanPaymentsCard, loanRatesCard, mortgageScheduleCard, taxCheckCard } from './mortgageView.js';
import { bankImportCard } from './bankView.js';
import { housingPageHtml } from './housingView.js';
import { spendingOverviewHtml } from './spendingView.js';
import { holidayFundCard, spendSummaryCard } from './spendSummaryView.js';
import { operationsCard, overviewCard, tasksCard, postingsPageHtml, privatePageHtml, sharedCostsCard } from './sharedCostsView.js';
import { cardHead, pagePick, viewOf } from './viewPick.js';
import { familyLoanCard, familyLoanFor } from './familyLoanView.js';
import { familyLoanFormue } from './familyLoan.js';
import { DEFAULT_LOAN_REPAY } from './sharedCosts.js';
import { renderCombinedView } from './combinedView.js';
import { renderAirbnbView as renderAirbnbTab } from './airbnbView.js';
import {
  INVESTMENT_ACCOUNTS,
  OWNERS,
  airbnbSummary,
  filterHousehold,
  householdOverview,
  mortgageDebt,
  pricePerM2,
  withPropertyFacts,
  normalizeHousehold,
  pensionSummary,
  propertySummary,
  savingsAccounts,
} from './household.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtDate = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const todayIso = () => new Date().toISOString().slice(0, 10);

/** Large number, small currency, so it fits a narrow KPI box. */
function kpiMoney(v, ccy, { sign = false } = {}) {
  const n = Number(v) || 0;
  const prefix = sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${prefix}${esc(whole(Math.abs(n)))}<small>${esc(ccy)}</small>`;
}

const kpi = (label, value, sub = '', valueCls = '', boxCls = '') =>
  `<div class="esp-kpi ${boxCls}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${valueCls}">${value}</strong>${
    sub ? `<span class="esp-kpi-sub">${sub}</span>` : ''
  }</div>`;

const ownerOptions = (selected = 'Joint') =>
  OWNERS.map((o) => `<option value="${o}" ${o === selected ? 'selected' : ''}>${o}</option>`).join('');

/** Pill tabs for the accounts or properties inside a tab, like the earlier platform tabs. */
function picker(key, items, active, { breakAfter = -1 } = {}) {
  if (!items.length) return '';
  return `
    <nav class="hh-tabs" aria-label="Choose">
      ${items
        .map(
          (it, i) => `${i === breakAfter + 1 && breakAfter >= 0 ? '<span class="hh-tabs-break" aria-hidden="true"></span>' : ''}<button type="button" class="filter-pill ${it.id === active ? 'active' : ''}" data-subview="${key}:${esc(it.id)}" aria-pressed="${it.id === active}">${
            it.color ? `<span class="pill-dot" style="background:${it.color}"></span>` : ''
          }${esc(it.label)}</button>`
        )
        .join('')}
    </nav>`;
}

/** The Both / Janne / Christian filter from the story circles (Both shows joint items too). */
const ownerFilter = (state) => (state.filters && state.filters.owner) || 'ALL';
const ownerName = (owner) => (owner === 'ALL' ? 'both of you' : owner);

/** Holdings value per owner in the display currency. Account platforms decide the owner. */
export function investmentsByOwner(state) {
  const ccy = state.displayCurrency || 'DKK';
  const out = {};
  for (const h of state.holdings || []) {
    const account = INVESTMENT_ACCOUNTS.find((a) => a.platform === h.platform);
    // Demant employee shares are owned jointly: they follow the holding's own owner.
    const owner = account && h.platform !== 'EquatePlus' ? account.owner : h.owner || 'Joint';
    out[owner] = (out[owner] || 0) + computeHoldingMetrics(h, ccy).marketValue;
  }
  // Cash left in accounts with imported trades (their holdings are already in state.holdings).
  for (const a of valuedAccounts()) {
    if (a.type === 'employee_shares' || !a.cash) continue;
    const account = INVESTMENT_ACCOUNTS.find((x) => x.platform === a.platform);
    const owner = account ? account.owner : a.owner;
    out[owner] = (out[owner] || 0) + convertCurrency(a.cash, 'DKK', ccy);
  }
  const qube = qubeSummary(qubeBook(state.household), todayIso()).value;
  if (qube > 0) out.Joint = (out.Joint || 0) + convertCurrency(qube, 'DKK', ccy);
  return out;
}

// ---------- Overview ----------

/**
 * Formue: what the household owns minus what it owes, kr, Total / Janne / Christian. Joint items
 * (Fælles) are split 50/50, as on Overblik. Rows: Investeringer after tax (market value less
 * `investTax`, the tax owed if all were sold today, `liquidationTax`), Opsparing (bank savings
 * accounts typed in, `savingsAccounts`), Friværdi (boligværdi − lån), Formue. Pension is left out (Christian,
 * 2026-12-12): it has its own page. Graf: one stacked bar per person.
 */
export function formueRows(household, invByOwner = {}, mortgages = [], investTax = {}, rentals = [], familyLoan = {}, qubeDebt = 0) {
  const h = normalizeHousehold(household);
  const blank = () => ({ investments: 0, savings: 0, value: 0, debt: 0, rental: 0, familyLoan: 0, qubeDebt: 0 });
  const per = { Janne: blank(), Christian: blank() };
  const add = (owner, key, v) => {
    const n = Number(v) || 0;
    if (owner === 'Janne' || owner === 'Christian') per[owner][key] += n;
    else {
      per.Janne[key] += n / 2;
      per.Christian[key] += n / 2;
    }
  };
  for (const [o, v] of Object.entries(invByOwner)) add(o, 'investments', v);
  for (const [o, v] of Object.entries(investTax)) add(o, 'investments', -(Number(v) || 0));
  for (const a of savingsAccounts(h)) add(a.owner || 'Joint', 'savings', a.balance);
  for (const p of h.properties) {
    const s = propertySummary(p, mortgages);
    add(p.owner || 'Joint', 'value', s.value);
    add(p.owner || 'Joint', 'debt', s.debt);
  }
  // Rentals from the udlejning tables: value ≈ − their loans, by the owners' shares (rentalFormue).
  for (const r of rentals) {
    const eq = (Number(r.value) || 0) - (Number(r.debt) || 0);
    const owners = r.owners && r.owners.length ? r.owners : [{ owner: 'Joint', share: 1 }];
    for (const o of owners) add(o.owner === 'Fælles' ? 'Joint' : o.owner, 'rental', eq * (Number(o.share) || 0));
  }
  // Jannes lån til Christian: the restgæld is Janne's claim (+) and Christian's debt (−); 0 in Total.
  for (const [o, v] of Object.entries(familyLoan)) add(o, 'familyLoan', v);
  // Janne's debt to Christian for her half of Qube; 0 in Total.
  add('Janne', 'qubeDebt', -qubeDebt);
  add('Christian', 'qubeDebt', qubeDebt);
  const col = (c) => ({ ...c, equity: c.value - c.debt, total: c.investments + c.savings + c.value - c.debt + c.rental + c.familyLoan + c.qubeDebt });
  const J = col(per.Janne);
  const C = col(per.Christian);
  const T = col({ investments: J.investments + C.investments, savings: J.savings + C.savings, value: J.value + C.value, debt: J.debt + C.debt, rental: J.rental + C.rental, familyLoan: J.familyLoan + C.familyLoan, qubeDebt: J.qubeDebt + C.qubeDebt });
  return { Total: T, Janne: J, Christian: C };
}

const FORMUE_PARTS = [
  { key: 'investments', label: 'Investeringer', tab: 'investments', cls: 'fm-inv' },
  { key: 'savings', label: 'Opsparing', tab: '', cls: 'fm-sav' },
  { key: 'equity', label: 'Friværdi', tab: 'properties', cls: 'fm-prop' },
  { key: 'rental', label: 'Udlejning', tab: 'rental', cls: 'fm-rent' },
  { key: 'familyLoan', label: 'Lån til Christian', tab: 'spending', cls: 'fm-loan' },
  { key: 'qubeDebt', label: 'Lån til Janne (Qube)', tab: 'investments', cls: 'fm-loan' },
];

/** Janne's debt to Christian for Qube, kr: the loan note. This year's tax is in Investeringer efter skat, half each. */
const qubeDebtNow = (state, today) => qubeLoan(qubeBook(state.household), normalizeFund(state.investPlan && state.investPlan.fund).loanPct, today, qubeTax(state, today).years).owed;

function formueCard(state) {
  const ccy = state.displayCurrency || 'DKK';
  const tax = Object.fromEntries(Object.entries(liquidationTax(state)).map(([o, v]) => [o, convertCurrency(v, 'DKK', ccy)]));
  const f = formueRows(state.household, investmentsByOwner(state), mortgageDebt(loanBook.loans), tax, rentalFormue(rentalBook, loanBook.rentalLoans || []), familyLoanFormue(familyLoanFor(state, todayIso(), DEFAULT_LOAN_REPAY)), convertCurrency(qubeDebtNow(state, todayIso()), 'DKK', ccy));
  const view = viewOf(state, 'formueView', 'table');
  const krD = (v) => {
    const n = Math.round(Number(v) || 0);
    return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  };
  const cols = ['Total', 'Janne', 'Christian'];
  const link = (tab) => ` <button type="button" class="sc-link" data-tab="${tab}" aria-label="Se">›</button>`;
  // Each figure opens its page with the column's person picked (data-person, main.js).
  const home = (state.household && (state.household.properties || []).find((p) => p.kind === 'home')) || null;
  const TO = {
    investments: 'data-tab="investments"',
    savings: 'data-tab="overview" data-goto="savingsEdit"',
    equity: `data-tab="properties"${home ? ` data-property-view="${esc(home.id)}"` : ''}`,
    rental: 'data-tab="rental"',
    familyLoan: 'data-tab="spending" data-spending-view="mortgage" data-goto="familyLoan"',
    qubeDebt: 'data-tab="investments" data-investments-view="qube"',
  };
  const cell = (key, c, v) => (TO[key] ? `<button type="button" class="ov-num" ${TO[key]} data-person="${c}">${v}</button>` : v);
  const row = (label, key, cls, tab, sign = 1) =>
    `<tr class="${cls}"><th scope="row">${label}${tab ? link(tab) : ''}</th>${cols.map((c) => `<td class="num">${cell(key, c, krD(sign * f[c][key]))}</td>`).join('')}</tr>`;
  const table = `<div class="table-wrap"><table class="tx-table sc-table sc-each">
      <thead><tr><th></th>${cols.map((c) => `<th class="num">${c}</th>`).join('')}</tr></thead>
      <tbody>
        ${row('Investeringer efter skat', 'investments', 'sc-post sc-single', 'investments')}
        ${row('Opsparing', 'savings', 'sc-post sc-single', '')}
        ${row('Friværdi', 'equity', 'sc-post sc-single', 'properties')}
        ${f.Total.rental ? row('Friværdi udlejning', 'rental', 'sc-post sc-single', 'rental') : ''}
        ${f.Janne.familyLoan || f.Christian.familyLoan ? row('Jannes lån til Christian', 'familyLoan', 'sc-post sc-single', '') : ''}
        ${f.Christian.qubeDebt ? row('Christians lån til Janne (Qube)', 'qubeDebt', 'sc-post sc-single', '') : ''}
        ${row('Formue', 'total', 'sc-total', '')}
      </tbody></table></div>`;
  const parts = FORMUE_PARTS.filter((x) => x.key !== 'qubeDebt' || f.Christian.qubeDebt);
  const max = Math.max(1, ...['Janne', 'Christian'].map((p) => parts.reduce((t, x) => t + Math.max(0, f[p][x.key]), 0)));
  const chart = `<ul class="mg-chart-legend">${parts.map((x) => `<li><i class="mg-dot ${x.cls}"></i>${x.label}</li>`).join('')}</ul>
      <div class="fm-bars">${['Total', 'Janne', 'Christian']
        .map((p) => {
          const scale = p === 'Total' ? Math.max(1, parts.reduce((t, x) => t + Math.max(0, f.Total[x.key]), 0)) : max;
          return `<div class="fm-bar"><span class="fm-bar-label">${p}</span><span class="fm-track">${parts.map(
            (x) => `<i class="${x.cls}" style="width:${((Math.max(0, f[p][x.key]) / scale) * 100).toFixed(2)}%" title="${x.label} ${krD(f[p][x.key])}"></i>`
          ).join('')}</span><strong class="fm-bar-num">${krD(f[p].total)}</strong></div>`;
        })
        .join('')}</div>`;
  // Savings balances typed in here (household.savings); each account's balance and the day it was typed.
  const accounts = savingsAccounts(state.household);
  const dm = (iso) => (iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}` : '');
  const form = `<details class="tx-detail sc-edit" id="savingsEdit"><summary>Ret opsparing</summary>
      <form class="modal-form" data-savings-edit>
        <div class="form-grid">${accounts
          .map(
            (a) => `<div class="form-field"><label>${esc(a.name)}${a.date ? ` <small>pr. ${dm(a.date)}</small>` : ''}</label><input name="${esc(a.id)}" type="text" inputmode="numeric" data-thousands value="${whole(a.balance)}" /></div>`
          )
          .join('')}</div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem</button></div>
      </form></details>`;
  return `<section class="card sc-card" id="formue">
      ${cardHead('Formue', 'formueView', view)}
      <p class="card-subtitle">Kr. · fælles delt 50/50</p>
      ${view === 'chart' ? chart : table}
      ${form}
    </section>`;
}

export function renderHouseholdOverview(container, state) {
  container.innerHTML = `${formueCard(state)}${overviewCard(state)}${tasksCard(state)}${operationsCard(state)}`;
}

// ---------- Household spending ----------

/** The pages under Household spending (also listed under it in the menu). */
export const SPENDING_PAGES = [
  { id: 'overview', label: 'Overview' },
  { id: 'mortgage', label: 'Lån' },
  { id: 'housing', label: 'Boligudgifter' },
  { id: 'private', label: 'Privatudgifter' },
  { id: 'postings', label: 'Posteringer' },
];

export function renderSpendingView(container, state) {
  const page = SPENDING_PAGES.find((p) => p.id === state.spendingView) || SPENDING_PAGES[0];
  container.innerHTML = `${spendingPagePick(state, page.id)}<div class="hh-subview">${
    page.id === 'mortgage' ? loanPageHtml(state) : page.id === 'housing' ? housingPageHtml(state) : page.id === 'postings' ? postingsPageHtml(state) : page.id === 'private' ? privatePageHtml(state) : spendingOverviewPage(state)
  }</div>`;
}

/** The page dropdown: every page under Household spending, the loan's two views each as their own entry. */
function spendingPagePick(state, pageId) {
  const loanView = (LOAN_PAGES.find((p) => p.id === state.loanView) || LOAN_PAGES[0]).id;
  const items = SPENDING_PAGES.flatMap((p) =>
    p.id === 'mortgage'
      ? LOAN_PAGES.map((l, i) => ({ value: `spending:mortgage|loan:${l.id}`, label: i ? `${p.label}: ${l.label.toLowerCase()}` : p.label }))
      : [{ value: `spending:${p.id}`, label: p.label }]
  );
  const active = pageId === 'mortgage' ? `spending:mortgage|loan:${loanView}` : `spending:${pageId}`;
  return pagePick(items, active);
}

function spendingOverviewPage(state) {
  // The person bar is hidden on this tab and Privatudgifter has its own Janne/Christian circles, so the
  // rest of the page always shows the household (Both).
  const owner = 'ALL';
  const waiting = loanBook.unmatched.length;
  return `
    ${spendSummaryCard(state)}
    ${holidayFundCard(state)}
    ${sharedCostsCard(state)}
    ${spendingOverviewHtml(state, owner)}
    ${owner === 'ALL' ? bankImportCard() : ''}
    ${waiting ? `<p class="esp-notice">${waiting === 1 ? 'En betaling' : `${waiting} betalinger`} på realkreditlånet er ikke registreret. <button type="button" class="btn btn-secondary btn-sm" data-subview="spending:mortgage">Se lånet</button></p>` : ''}`;
}

/** The two views under Lån: the loan itself, and the comparison with a new loan offer. */
export const LOAN_PAGES = [
  { id: 'plan', label: 'Lånet' },
  { id: 'compare', label: 'Sammenlign med nyt lån' },
];

function loanPageHtml(state) {
  const view = LOAN_PAGES.find((p) => p.id === state.loanView) || LOAN_PAGES[0];
  const body =
    view.id === 'compare'
      ? loanBook.ready && loanBook.loans.length
        ? loanCompareCard(loanBook.loans, tradeBook.taxRates)
        : mortgagePageHtml()
      : mortgagePageHtml() + familyLoanCard(state, todayIso(), DEFAULT_LOAN_REPAY);
  return body;
}

/** Household spending → Lån: per loan its status and plan, the bank's actual postings and the edit forms. */
function mortgagePageHtml() {
  if (!loanBook.ready) return '<section class="card"><h2 class="card-title">Lån</h2><p class="esp-empty">Lånene kan ikke læses endnu: log ind, eller opret tabellerne med supabase/laan.sql.</p></section>';
  if (!loanBook.loans.length) return '<section class="card"><h2 class="card-title">Lån</h2><p class="esp-empty">Ingen lån i tabellen laan endnu.</p></section>';
  // Per loan its status and postings; then the skat check (all loans together); then rates and details.
  const { loans } = loanBook;
  return (
    loans.map((l) => `${mortgageScheduleCard(l, undefined, tradeBook.taxRates, loanBook.unmatched)}
      ${loanPaymentsCard(l, loanBook.postings, loanBook.unmatched)}`).join('') +
    taxCheckCard(loans, tradeBook.skat) +
    loans.map((l) => `${loanRatesCard(l)}${loanDetailsCard(l)}`).join('')
  );
}

// ---------- Investments ----------

const ACCOUNT_PLATFORMS = INVESTMENT_ACCOUNTS.map((a) => a.platform);

/** Holdings on platforms outside the three accounts, so they stay visible and editable. */
/** The household plan: strategy, monthly buys, tax and the PMI signal. */
const PLAN_TAB = { id: 'plan', label: 'Plan', owner: '', platform: '', color: '#c28a3a' };
/** The fund at Christian's work, in his name but half each between them, so it shows for every person filter. */
const QUBE_TAB = { id: 'qube', label: 'Qube', owner: 'Joint', platform: 'Qube' };
/** All investments: everything across the platforms. */
const COMBINED_TAB = { id: 'combined', label: 'All investments', owner: '', platform: '', color: '#3f5e78' };


const ACCOUNT_TYPE_NOTE = {
  ask: 'Aktiesparekonto · 17%',
  depot: 'Normal account · 27/42%',
  pension: 'Pension',
  employee_shares: 'Employee shares',
  other: 'Other account',
};

const price2 = (n) => Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const timeOf = (ms) => (ms ? new Date(ms).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' }) : '');

/** Accounts worth showing: holdings, sold positions or cash left. An emptied old account is left out. */
const hasContent = (a) => a.positions.length || a.closed.length || Math.abs(a.cash) >= 0.5;

/** "today +X", or "Fri 4 Dec +X" when markets haven't traded today. */
function dayText(change, quoteTime, money) {
  const { label, day } = dayChangeLabel(quoteTime);
  return `${label === 'Today' ? 'today' : esc(day)} ${money(change, { showSign: true })}`;
}

/** An account whose holdings come from its trades (Saxo export), valued at live prices. */
function tradeAccountCard(a, money, ccy, inPlan = () => false) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  // As the top card: total profit before tax = realised + unrealised.
  const profit = a.total - a.deposits - a.transfersIn;
  const realised = a.realised + a.dividends + a.interest + a.otherIncome;
  const unrealised = profit - realised;
  // This month's plan first (buy or sell), then by value.
  const holdings = [...a.positions]
    .sort((x, y) => Number(inPlan(a, y)) - Number(inPlan(a, x)))
    .map((p) => {
      const pct = p.gainPct;
      const priceText = p.stale
        ? 'no live price · shown at cost'
        : `${whole(p.quantity)} × ${price2(p.price)} ${esc(p.priceCurrency)}`;
      return `<li>
        <div><strong>${esc(p.name)}${inPlan(a, p) ? ' <em class="tb-plan-tag">Plan</em>' : ''}</strong><span>${priceText} · avg cost ${money(dkk(p.avgCost))}</span></div>
        <div class="esp-activity-right"><strong>${money(dkk(p.value))}</strong><span class="${p.gain >= 0 ? 'pos' : 'neg'}">${money(dkk(p.gain), { showSign: true })} (${esc(formatPercent(pct))})</span></div>
      </li>`;
    })
    .join('');
  const closed = a.closed
    .map(
      (p) => `<li>
        <div><strong>${esc(p.name)}</strong><span>costs ${money(dkk(p.fees))}</span></div>
        <div class="esp-activity-right"><strong class="${p.realised >= 0 ? 'pos' : 'neg'}">${money(dkk(p.realised), { showSign: true })}</strong><span>${p.realisedPct === null ? '' : `${esc(formatPercent(p.realisedPct))} `}realised</span></div>
      </li>`
    )
    .join('');
  // Deposits and withdrawals are left out: money moved in or out, not profit or loss.
  const shownTrades = a.trades.filter((t) => t.type !== 'deposit' && t.type !== 'withdrawal');
  const trades = shownTrades
    .map((t) => {
      const amount = Number(t.amount) || 0;
      const what = t.security_name ? `${esc(t.type)} · ${esc(t.security_name)}` : esc(t.type);
      const detail = [fmtDate(t.trade_date), t.description ? esc(t.description) : '', Number(t.fees) ? `costs ${money(dkk(Number(t.fees)))}` : '']
        .filter(Boolean)
        .join(' · ');
      return `<li>
        <div><strong>${what}</strong><span>${detail}</span></div>
        <div class="esp-activity-right"><strong class="${amount >= 0 ? 'pos' : ''}">${money(dkk(amount), { showSign: true })}</strong>${
          t.manual && (t.type === 'buy' || t.type === 'sell') ? `<button type="button" class="btn btn-secondary btn-sm tb-edit" data-trade-edit="${esc(t.id)}">Edit</button>` : ''
        }</div>
      </li>`;
    })
    .join('');

  return `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h2 class="card-title">${esc(a.name)}</h2>
          <p class="card-subtitle">${esc(ACCOUNT_TYPE_NOTE[a.type] || a.type)} · value ${money(dkk(a.total))} (cash ${money(dkk(a.cash))}) · ${dayText(dkk(a.today), a.quoteTime, money)} · costs paid ${money(dkk(a.fees))}</p>
        </div>
      </div>
      <div class="esp-kpis">
        ${kpi('Total', kpiMoney(dkk(profit), ccy, { sign: true }), 'profit before tax', 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Realised', kpiMoney(dkk(realised), ccy, { sign: true }), 'sales, dividends, interest', realised >= 0 ? 'pos' : 'neg')}
        ${kpi('Unrealised', kpiMoney(dkk(unrealised), ccy, { sign: true }), a.cost > 0 ? esc(formatPercent((unrealised / a.cost) * 100)) : 'holdings', unrealised >= 0 ? 'pos' : 'neg')}
      </div>
      ${
        holdings
          ? `<ul class="esp-activity hh-holdings">${holdings}</ul>`
          : '<p class="esp-empty">No open positions.</p>'
      }
      ${
        closed
          ? `<details class="esp-details"><summary>Sold positions (${a.closed.length})</summary><ul class="esp-activity">${closed}</ul></details>`
          : ''
      }
      <details class="esp-details"><summary>Transactions (${shownTrades.length})</summary><ul class="esp-activity">${trades}</ul></details>
    </section>`;
}

// ---------- Chart: accumulated profit after tax, from the trades ----------

/** The accounts' profit and realised profit today, at live prices. */
const liveProfit = (a) => ({
  type: a.type,
  owner: a.owner,
  profit: a.total - a.deposits - a.transfersIn,
  realised: a.realised + a.dividends + a.interest + a.otherIncome,
});

/**
 * Daily profit after tax for the shown accounts: history from the daily closes, today from the
 * live prices. Aktiesparekonto 17%; other accounts share income 27% / 42% above the year's limit.
 */
function accountRows(accounts) {
  const ids = new Set(accounts.map((a) => a.id));
  return tradeBook.rows.filter((r) => ids.has(r.account_id || `${r.owner}|${r.platform}|${r.account}`));
}

function profitAfterTax(state, accounts, history) {
  return profitAfterTaxSeries(history, taxOptionsFor(state), { date: todayIso(), accounts: accounts.map(liveProfit) });
}

/** The Yahoo period buttons, each with the profit after tax over that period. */
function periodStrip(full, ccy) {
  return `<div class="inst-timeframe-strip tb-periods" role="group" aria-label="Period">
    ${INSTRUMENT_TIMEFRAMES.map((tf) => {
      const s = rebaseSeries(full, periodStart(tf.id));
      const change = s.length ? s[s.length - 1].profit : null;
      const cls = change === null ? '' : change >= 0 ? 'pos' : 'neg';
      const v = change === null ? 0 : Math.round(convertCurrency(change, 'DKK', ccy));
      const text = change === null ? '—' : `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v) >= 10000 ? `${whole(Math.abs(v) / 1000)}k` : whole(Math.abs(v))}`;
      return `<button type="button" class="inst-tf-btn ${tradeBook.period === tf.id ? 'active' : ''}" data-tb-period="${tf.id}" aria-pressed="${tradeBook.period === tf.id}">
        <span class="inst-tf-label">${tf.label}</span><span class="inst-tf-ret num ${cls}">${esc(text)}</span>
      </button>`;
    }).join('')}
  </div>`;
}

/** Line chart: total profit after tax (solid, with area) and realised after tax (dashed steps). */
function tradeProfitChart(full, ccy) {
  const series = rebaseSeries(full, periodStart(tradeBook.period));
  if (series.length < 2) return `${periodStrip(full, ccy)}<p class="esp-empty">Not enough prices for this period yet.</p>`;
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const pts = series.map((p) => ({ date: p.date, profit: dkk(p.profit), realised: dkk(p.realised) }));
  const W = 600;
  const H = 220;
  const t0 = Date.parse(pts[0].date);
  const span = Math.max(1, Date.parse(pts[pts.length - 1].date) - t0);
  const all = pts.flatMap((p) => [p.profit, p.realised]);
  const top = Math.max(0, ...all);
  const bottom = Math.min(0, ...all);
  const pad = (top - bottom) * 0.08 || 1;
  const maxY = top + (top - bottom) * 0.3 + pad; // room for the legend at the top right
  const minY = bottom - (bottom < 0 ? pad : 0);
  const x = (d) => ((Date.parse(d) - t0) / span) * W;
  const y = (v) => H - ((v - minY) / (maxY - minY)) * H;
  const line = pts.map((p) => `${x(p.date).toFixed(1)},${y(p.profit).toFixed(1)}`).join(' ');
  let steps = '';
  pts.forEach((p, i) => {
    const px = x(p.date).toFixed(1);
    if (i > 0) steps += ` ${px},${y(pts[i - 1].realised).toFixed(1)}`;
    steps += ` ${px},${y(p.realised).toFixed(1)}`;
  });
  const zero = y(0).toFixed(1);
  const last = pts[pts.length - 1];
  const compact = (v) => esc(formatCurrency(v, ccy, { compact: true }));
  const data = esc(JSON.stringify(pts.map((p) => [p.date, Math.round(p.profit), Math.round(p.realised)])));
  const legend = `<div class="esp-legend tb-chart-legend">
      <span><i class="esp-swatch esp-swatch-value"></i>Total ${esc(formatCurrency(Math.round(last.profit), ccy, { showSign: true }))}</span>
      <span><i class="esp-swatch esp-swatch-realised"></i>Realised ${esc(formatCurrency(Math.round(last.realised), ccy, { showSign: true }))}</span>
    </div>`;
  return `
    ${periodStrip(full, ccy)}
    <div class="esp-chart tb-chart" data-hover-chart="${data}" data-ccy="${esc(ccy)}" data-t0="${t0}" data-span="${span}">
      <span class="esp-chart-max" style="top:${Math.max(0, (y(top) / H) * 200 - 16).toFixed(0)}px">${compact(top)}</span>
      ${bottom < 0 ? `<span class="esp-chart-min">${compact(bottom)}</span>` : ''}
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
        aria-label="Profit after tax from ${esc(fmtDate(pts[0].date))} to today, now ${esc(formatCurrency(last.profit, ccy))}; realised after tax ${esc(formatCurrency(last.realised, ccy))}">
        <defs>
          <linearGradient id="tbArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7e9172" stop-opacity="0.25" />
            <stop offset="100%" stop-color="#7e9172" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        <line x1="0" x2="${W}" y1="${zero}" y2="${zero}" class="esp-chart-zero" />
        <polygon points="0,${zero} ${line} ${W},${zero}" fill="url(#tbArea)" />
        <polyline points="${steps.trim()}" class="esp-chart-realised" />
        <polyline points="${line}" class="esp-chart-value" />
        <line class="tb-cross hidden" x1="0" x2="0" y1="0" y2="${H}" />
      </svg>
      <div class="tb-tip hidden" aria-live="polite"></div>
      ${legend}
      <div class="esp-chart-axis"><span>${esc(fmtDate(pts[0].date))}</span><span>Today</span></div>
    </div>
    <p class="tb-note">After costs and tax as if sold that day: aktiesparekonto 17%, normal account 27/42% (see Tax).</p>`;
}

// ---------- Chart: gross profit -> fees -> tax -> net profit (waterfall) ----------

/** (owner, date) -> tax options: that year's 27% limit, less what the owner had used by then. */
function taxOptionsFor(state) {
  const used = shareIncomeUsed(otherShareIncome(state));
  return (owner, date) => ({
    threshold: taxYear(Number(String(date).slice(0, 4)) || new Date().getFullYear()).threshold,
    used: used(owner, date),
    askPct: ASK_TAX,
    lowPct: SHARE_TAX_LOW,
    highPct: SHARE_TAX_HIGH,
  });
}

/**
 * Waterfall: the gross profit, what fees and tax take off (or give back), and the net profit.
 * Totals are dark bars from zero; changes float between the running totals.
 */
function pnlWaterfall(b, ccy) {
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  const steps = [
    { label: 'Gross P&L', kind: 'total', from: 0, to: dkk(b.gross) },
    { label: 'Fees', kind: 'change', from: dkk(b.gross), to: dkk(b.gross - b.fees) },
    { label: 'Tax', kind: 'change', from: dkk(b.profit), to: dkk(b.net) },
    { label: 'Net P&L', kind: 'total', from: 0, to: dkk(b.net) },
  ];
  const W = 340;
  const H = 210;
  const top = 26; // room for value labels
  const bottom = 26; // room for category labels
  const vals = steps.flatMap((st) => [st.from, st.to]);
  const max = Math.max(0, ...vals);
  const min = Math.min(0, ...vals);
  const span = max - min || 1;
  const y = (v) => top + ((max - v) / span) * (H - top - bottom);
  const slot = W / steps.length;
  const bw = Math.min(56, slot * 0.56);
  const short = (v) => formatCurrency(Math.round(v), ccy, { compact: Math.abs(v) >= 10000, showSign: true });
  const bars = steps
    .map((st, i) => {
      const x = i * slot + (slot - bw) / 2;
      const y1 = Math.min(y(st.from), y(st.to));
      const h = Math.max(2, Math.abs(y(st.from) - y(st.to)));
      const delta = st.to - st.from;
      const cls = st.kind === 'total' ? 'tb-wf-total' : delta < 0 ? 'tb-wf-down' : 'tb-wf-up';
      const value = st.kind === 'total' ? st.to : delta;
      const up = st.kind === 'total' ? st.to >= 0 : delta >= 0;
      const labelY = up ? y1 - 7 : y1 + h + 15;
      // Connector from this bar's end to the next bar.
      const next = steps[i + 1];
      const link = next ? `<line class="tb-wf-link" x1="${(x + bw).toFixed(1)}" x2="${((i + 1) * slot + (slot - bw) / 2).toFixed(1)}" y1="${y(st.to).toFixed(1)}" y2="${y(st.to).toFixed(1)}" />` : '';
      return `
        <rect class="${cls}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="4"><title>${esc(st.label)} ${esc(formatCurrency(value, ccy, { showSign: true }))}</title></rect>
        ${link}
        <text class="tb-wf-value" x="${(x + bw / 2).toFixed(1)}" y="${labelY.toFixed(1)}">${esc(short(value))}</text>
        <text class="tb-wf-label" x="${(x + bw / 2).toFixed(1)}" y="${H - 6}">${esc(st.label)}</text>`;
    })
    .join('');
  return `
    <svg class="tb-wf" viewBox="0 0 ${W} ${H}" role="img"
      aria-label="Gross profit ${esc(formatCurrency(dkk(b.gross), ccy))}, fees ${esc(formatCurrency(-dkk(b.fees), ccy))}, tax ${esc(formatCurrency(-dkk(b.tax), ccy))}, net profit ${esc(formatCurrency(dkk(b.net), ccy))}">
      <line class="esp-chart-zero" x1="0" x2="${W}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}" />
      ${bars}
    </svg>`;
}

/** The breakdown card: waterfall for all shown accounts, then the figures per account. */
function pnlCard(state, accounts, history, ccy) {
  const tax = taxOptionsFor(state);
  const b = periodPnl({
    history,
    live: pnlBreakdown(accounts, tax, todayIso()).accounts,
    rows: accountRows(accounts),
    start: periodStart(tradeBook.period),
    taxOptions: tax,
    today: todayIso(),
  });
  const money = (v, o) => esc(formatCurrency(convertCurrency(v, 'DKK', ccy), ccy, o));
  const rows = b.accounts
    .filter((a) => Math.abs(a.gross) >= 0.5 || Math.abs(a.fees) >= 0.5)
    .map(
      (a) => `<li>
        <div><strong>${esc(a.name)}</strong><span>gross ${money(a.gross, { showSign: true })} · fees ${money(-a.fees, { showSign: true })} · tax ${money(-a.tax, { showSign: true })}</span></div>
        <div class="esp-activity-right"><strong class="${a.net >= 0 ? 'pos' : 'neg'}">${money(a.net, { showSign: true })}</strong><span>net</span></div>
      </li>`
    )
    .join('');
  return `
    <section class="card">
      <h2 class="card-title">Where the profit went</h2>
      <p class="card-subtitle">Total profit breakdown, if all realised</p>
      ${pnlWaterfall(b, ccy)}
      <h3 class="tb-limit-owner">Fees</h3>
      <ul class="esp-activity tb-fees">
        <li><div><strong>Commission</strong><span>Saxo's fee per trade</span></div><div class="esp-activity-right"><strong>${money(-Math.round(b.commission), { showSign: true })}</strong></div></li>
        <li><div><strong>Currency paid</strong><span>0.25% on each trade in a foreign currency</span></div><div class="esp-activity-right"><strong>${money(-Math.round(b.fxPaid), { showSign: true })}</strong></div></li>
        <li><div><strong>Currency fee if sold</strong><span>0.25% on foreign holdings, not paid yet</span></div><div class="esp-activity-right"><strong>${money(-Math.round(b.fxExit), { showSign: true })}</strong></div></li>
      </ul>
      ${rows ? `<h3 class="tb-limit-owner">Per account</h3><ul class="esp-activity">${rows}</ul>` : ''}
    </section>`;
}

const holdingId = (a, p) => `tx:${a.id}:${p.key}`;

/**
 * A short name for the plan table: issuer, fund words and company suffixes dropped
 * ("iShares Core MSCI EM IMI UCITS ETF" -> "MSCI EM IMI", "DSV A/S" -> "DSV"), whole words up to 18 characters.
 */
export function shortName(name) {
  const s = String(name || '')
    .replace(/\b(iShares|VanEck|UBS|Xtrackers|Invesco|SPDR|Global X|Amundi|Lyxor|Vanguard|WisdomTree|CoinShares)\b/gi, '')
    .replace(/\b(Core|UCITS|ETF|Acc|Dist|hCHF|hEUR|hUSD|1C|Inc|plc|Ltd|Corp|Corporation|Class [A-C]|S\.?A|N\.?V|AG|SE)\b\.?/gi, '')
    .replace(/A\/S/gi, '')
    .replace(/\(\s*\)/g, '')
    .replace(/\band\b/gi, '&')
    .replace(/[\s-]+$/g, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  const out = s || String(name || '');
  if (out.length <= 18) return out;
  // Whole words up to 18 characters, dropping a dangling '&'.
  let short = '';
  for (const w of out.split(' ')) {
    if (`${short} ${w}`.trim().length > 18) break;
    short = `${short} ${w}`.trim();
  }
  return (short || out.slice(0, 18)).replace(/\s*&$/, '');
}

/**
 * This month's plan for the owners of the shown accounts, as a plain table, first what to sell, then what to
 * buy with it (Janne, 2026-12-27): short name, and per
 * row the gain/loss in total and today, kr and %. A plan buy not held yet has no total and only
 * the price's change today (from tradeBook.ideaQuotes, by ISIN).
 */
function planTradesCard(month, accounts, dkk, ccy) {
  const owners = new Set(accounts.map((a) => a.owner));
  const trades = month.trades.filter((t) => owners.has(t.owner));
  if (!trades.length) return '';
  const positions = accounts.flatMap((a) => a.positions.map((p) => ({ a, p })));
  const find = (t) =>
    positions.find(({ a, p }) => (t.holding && t.holding.id === holdingId(a, p)) || (t.isin && p.isin === t.isin && a.owner === t.owner)) ||
    positions.find(({ p }) => t.isin && p.isin === t.isin) ||
    null;
  const sleeve = (id) => [...SLEEVES, OTHER_SLEEVE].find((x) => x.id === id) || OTHER_SLEEVE;
  const cls = (v) => (v > 0 ? 'pos' : v < 0 ? 'neg' : '');
  const signed = (v) => {
    const n = Math.round(dkk(v));
    return `${n > 0 ? '+' : n < 0 ? '−' : ''}${whole(Math.abs(n))}`;
  };
  const cell = (kr, pct) =>
    kr === null && pct !== null
      ? `<td class="num"><span class="${cls(pct)}">${esc(formatPercent(pct))}</span></td>`
      : `<td class="num"><span class="${cls(pct ?? kr)}">${kr === null ? '—' : signed(kr)}</span>${pct === null ? '' : `<small class="${cls(pct)}">${esc(formatPercent(pct))}</small>`}</td>`;
  const row = (t) => {
      const hit = find(t);
      const q = hit ? tradeBook.quotes[hit.p.yahoo] : tradeBook.ideaQuotes[t.isin];
      const dayPct = q && q.price > 0 && q.previousClose ? (q.price / q.previousClose - 1) * 100 : null;
      const name = t.name ? shortName(t.name) : sleeve(t.sleeve).label;
      const done = month.done.has(t.id);
      const total = hit ? cell(hit.p.gain, hit.p.gainPct) : cell(null, null);
      const today = hit && !hit.p.stale ? cell(hit.p.dayChange, dayPct) : cell(null, dayPct);
      return `<tr class="${done ? 'is-done' : ''}"><th scope="row"><i class="ip-swatch" style="background:${sleeve(t.sleeve).color}"></i>${esc(name)}${done ? '<small>✓ Done</small>' : ''}</th>${total}${today}</tr>`;
  };
  const group = (label, type) => {
    const list = trades.filter((t) => t.type === type);
    return list.length ? `<tr class="sc-section"><th colspan="3">${label}</th></tr>${list.map(row).join('')}` : '';
  };
  const rows = group('To sell', 'sell') + group('To buy', 'buy');
  const label = new Date(`${month.monthKey}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });
  return `
    <section class="card">
      <div class="esp-hero-head">
        <div><h2 class="card-title">Plan · ${esc(label)}</h2></div>
        <button type="button" class="btn btn-secondary btn-sm" data-subview="investments:plan">Plan ›</button>
      </div>
      <div class="table-wrap"><table class="tx-table sc-table tb-plan">
        <thead><tr><th></th><th class="num">Total ${esc(ccy)}</th><th class="num">Today ${esc(ccy)}</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </section>`;
}

/** Saxo Bank (or any platform with imported trades): one card per account. */
function renderTradeAccounts(container, state, account, accounts) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const dkk = (v) => convertCurrency(v, 'DKK', ccy);
  // Aktiesparekonto first, then the normal accounts.
  const order = { ask: 0, depot: 1 };
  const shown = accounts.filter(hasContent).sort((a, b) => (order[a.type] ?? 2) - (order[b.type] ?? 2));
  const history = profitHistory(accountRows(shown), tradeBook.history);
  const total = shown.reduce((t, a) => t + a.total, 0);
  const gain = shown.reduce((t, a) => t + a.gain, 0);
  const cost = shown.reduce((t, a) => t + a.cost, 0);
  const today = shown.reduce((t, a) => t + a.today, 0);
  // Profit before tax, as in the profit chart: total = realised + unrealised.
  const profit = shown.reduce((t, a) => t + a.total - a.deposits - a.transfersIn, 0);
  const realised = shown.reduce((t, a) => t + a.realised + a.dividends + a.interest + a.otherIncome, 0);
  const unrealised = profit - realised;
  const missing = shown.reduce((t, a) => t + a.missing, 0);
  // Return before tax today and since 31 Dec (year to date), kr and %.
  const day = dayReturn(shown);
  const hasHistory = Object.keys(tradeBook.history || {}).length > 0;
  const ytd = hasHistory ? periodReturn(shown, history, periodStart('YTD')) : null;
  const pctText = (pct) => (pct === null || pct === undefined ? '' : esc(formatPercent(pct)));
  const month = planForMonth(state);
  const planned = new Set(month.trades.flatMap((t) => [t.holding ? t.holding.id : '', t.isin ? `${t.owner}|${t.isin}` : '']).filter(Boolean));
  const inPlan = (a, p) => planned.has(holdingId(a, p)) || (p.isin && planned.has(`${a.owner}|${p.isin}`));
  const status = tradeBook.busy
    ? 'Fetching live prices…'
    : tradeBook.quotesAt
      ? `Live prices ${esc(timeOf(tradeBook.quotesAt))}${missing ? ` · ${missing} without a price` : ''}`
      : 'No live prices yet';

  container.innerHTML = `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">${esc(account.label)}</h1>
          <p class="card-subtitle">${esc(account.owner)} · value ${money(dkk(total))} · ${dayText(dkk(today), Math.max(0, ...shown.map((a) => a.quoteTime || 0)), money)} · ${status}</p>
        </div>
        <button type="button" class="btn btn-secondary btn-sm" data-refresh-quotes ${tradeBook.busy ? 'disabled' : ''}>Refresh</button>
      </div>
      <div class="esp-kpis">
        ${kpi('Today', kpiMoney(dkk(day.change), ccy, { sign: true }), pctText(day.pct), day.change >= 0 ? 'pos' : 'neg')}
        ${kpi('Year to date', ytd ? kpiMoney(dkk(ytd.profit), ccy, { sign: true }) : '—', ytd ? pctText(ytd.pct) : '', ytd && ytd.profit < 0 ? 'neg' : 'pos')}
        ${kpi('Total', kpiMoney(dkk(profit), ccy, { sign: true }), 'profit before tax', 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Realised', kpiMoney(dkk(realised), ccy, { sign: true }), 'sales, dividends, interest', realised >= 0 ? 'pos' : 'neg')}
        ${kpi('Unrealised', kpiMoney(dkk(unrealised), ccy, { sign: true }), cost > 0 ? esc(formatPercent((unrealised / cost) * 100)) : 'holdings', unrealised >= 0 ? 'pos' : 'neg')}
      </div>
      ${tradeBook.quoteError ? `<p class="esp-empty">${esc(tradeBook.quoteError)}</p>` : ''}
    </section>
    ${planTradesCard(month, shown, dkk, ccy)}
    <section class="card">
      <h2 class="card-title">Profit after tax</h2>
      <p class="card-subtitle">Accumulated profit, total and realised</p>
      ${tradeProfitChart(profitAfterTax(state, shown, history), ccy)}
    </section>
    ${pnlCard(state, shown, history, ccy)}
    ${shown.map((a) => tradeAccountCard(a, money, ccy, inPlan)).join('')}`;
}

function renderBrokerView(container, state, account, owner = 'ALL') {
  if (account.id !== 'other') {
    const accounts = platformAccounts(account.platform, owner);
    if (accounts.length) {
      renderTradeAccounts(container, state, account, accounts);
      return;
    }
  }
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const isOther = account.id === 'other';
  const holdings = (state.holdings || [])
    .filter((h) =>
      isOther
        ? !ACCOUNT_PLATFORMS.includes(h.platform) && (owner === 'ALL' || (h.owner || 'Joint') === owner)
        : h.platform === account.platform
    )
    .map((h) => computeHoldingMetrics(h, ccy))
    .sort((a, b) => b.marketValue - a.marketValue);
  const value = holdings.reduce((t, h) => t + h.marketValue, 0);
  const cost = holdings.reduce((t, h) => t + h.costBasis, 0);
  const gain = value - cost;
  const today = holdings.reduce((t, h) => t + h.dailyChange, 0);

  container.innerHTML = `
    <section class="card">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">${esc(account.label)}</h1>
          <p class="card-subtitle">${isOther ? 'Holdings on other platforms' : esc(account.owner)} · ${holdings.length} holding${holdings.length === 1 ? '' : 's'}</p>
        </div>
        ${isOther ? '' : `<button type="button" class="btn btn-primary btn-sm" data-add-holding="${esc(account.platform)}|${esc(account.owner)}">+ Add</button>`}
      </div>
      <div class="esp-kpis">
        ${kpi('Value', kpiMoney(value, ccy), `Cost ${money(cost)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Return', kpiMoney(gain, ccy, { sign: true }), cost > 0 ? esc(formatPercent((gain / cost) * 100)) : '', gain >= 0 ? 'pos' : 'neg')}
        ${kpi('Today', kpiMoney(today, ccy, { sign: true }), '', today >= 0 ? 'pos' : 'neg')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Holdings</h2>
      ${
        holdings.length
          ? `<ul class="esp-activity hh-holdings">${holdings
              .map(
                (h) => `<li>
                  <div><strong><i class="pill-dot" style="background:${getPlatformColor(h.platform)}"></i> ${esc(h.name)}</strong><span>${isOther ? `${esc(h.platform)} · ${esc(h.owner)} · ` : ''}${esc(h.ticker || h.assetType)} · ${esc(whole(h.quantity))} × ${esc(h.currentPrice.toLocaleString('en-US', { maximumFractionDigits: 2 }))} ${esc(h.nativeCurrency)}</span></div>
                  <div class="esp-activity-right"><strong>${money(h.marketValue)}</strong><span class="${h.unrealizedGain >= 0 ? 'pos' : 'neg'}">${money(h.unrealizedGain, { showSign: true })} (${esc(formatPercent(h.returnPct))})</span></div>
                  <span class="hh-row-actions">
                    <button type="button" class="icon-btn" data-price-holding="${esc(h.id)}" aria-label="Update price of ${esc(h.name)}">Price</button>
                    <button type="button" class="icon-btn" data-edit-holding="${esc(h.id)}" aria-label="Edit ${esc(h.name)}">Edit</button>
                    <button type="button" class="icon-btn danger" data-delete-holding="${esc(h.id)}" aria-label="Delete ${esc(h.name)}">×</button>
                  </span>
                </li>`
              )
              .join('')}</ul>`
          : `<p class="esp-empty">No holdings at ${esc(account.label)} yet. Tap <strong>+ Add</strong>${
              account.id === 'nordnet' ? ', or import a Nordnet CSV file under Settings → CSV imports' : ''
            }.</p>`
      }
    </section>`;
}

export function renderInvestmentsView(container, state, uiState) {
  const owner = ownerFilter(state);
  const accounts = [PLAN_TAB, COMBINED_TAB, ...INVESTMENT_ACCOUNTS.filter((a) => owner === 'ALL' || a.owner === owner), QUBE_TAB].map((a) => ({ ...a, color: a.color || (a.platform ? getPlatformColor(a.platform) : '#a89888') }));
  if (!accounts.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Investments</h1><p class="esp-empty">No investment accounts for ${esc(ownerName(owner))}. Choose Both, Janne or Christian at the top.</p></section>`;
    return;
  }
  const active = accounts.find((a) => a.id === state.investmentsView) || accounts[0];
  // On a phone the three platforms go on their own row under Plan and All investments.
  container.innerHTML = `${picker('investments', accounts, active.id, { breakAfter: 1 })}<div id="hhSubview" class="hh-subview"></div>`;
  const sub = container.querySelector('#hhSubview');
  if (active.id === 'combined') renderCombinedView(sub, state);
  else if (active.id === 'plan') renderPlanView(sub, state);
  else if (active.id === 'qube') renderQubeView(sub, state);
  else if (active.id === 'equateplus') renderEmployeeSharesView(sub, state, uiState);
  else renderBrokerView(sub, state, active, owner);
}

// ---------- Properties ----------

/** Whole kroner with English thousands separators (9,840,000); '' for none. Inputs with
 * data-thousands are formatted like this while typing (main.js) and read back without the commas. */
export const thousands = (v) => (Number(v) > 0 ? Math.round(Number(v)).toLocaleString('en-US') : '');

/**
 * A small restgæld chart of the home's realkreditlån (end of each year, from the Lån page's plan):
 * paid years solid, the plan dashed, a dot at the restgæld today. The whole card opens Lån.
 */
function loanMiniCard(money) {
  const loan = loanBook.loans[0];
  if (!loan) return '';
  const rows = mortgageSchedule(loan);
  if (!rows.length) return '';
  const today = new Date().toISOString().slice(0, 10);
  const pts = [{ date: loan.payoutDate || rows[0].date, balance: loan.principal }, ...rows.filter((r) => r.date.endsWith('-12-31') || r === rows[rows.length - 1])];
  const W = 320, H = 90, P = 6;
  const t = (d) => Date.parse(d);
  const t0 = t(pts[0].date), t1 = t(pts[pts.length - 1].date);
  const x = (d) => P + ((t(d) - t0) / (t1 - t0 || 1)) * (W - 2 * P);
  const y = (v) => P + (1 - v / (loan.principal || 1)) * (H - 2 * P);
  const now = mortgageDebt([loan], today)[0];
  const nowPt = { date: now.date || pts[0].date, balance: now.balance };
  const past = pts.filter((p) => p.date <= nowPt.date).concat(nowPt);
  const future = [nowPt, ...pts.filter((p) => p.date > nowPt.date)];
  const line = (ps) => ps.map((p, i) => `${i ? 'L' : 'M'}${x(p.date).toFixed(1)},${y(p.balance).toFixed(1)}`).join(' ');
  const last = rows[rows.length - 1].date.slice(0, 4);
  return `
    <button type="button" class="card hh-loan-mini" data-tab="spending" data-spending-view="mortgage" aria-label="Open Lån">
      <h2 class="card-title">Lån <span class="hh-loan-go">›</span></h2>
      <svg viewBox="0 0 ${W} ${H}" class="hh-loan-svg" role="img" aria-label="Restgæld ${money(now.balance)}">
        <path d="${line(past)}" class="hh-loan-paid" />
        <path d="${line(future)}" class="hh-loan-plan" />
        <circle cx="${x(nowPt.date).toFixed(1)}" cy="${y(nowPt.balance).toFixed(1)}" r="3.5" class="hh-loan-dot" />
      </svg>
      <div class="hh-loan-axis"><span>${esc(pts[0].date.slice(0, 4))}</span><span>Restgæld <strong>${money(now.balance)}</strong></span><span>${esc(last)}</span></div>
    </button>`;
}

/**
 * Friværdi of the home: the sell price (typed in; kr/m² = sell price ÷ size, shown, not typed;
 * `property.value`, size in `areaM2`) minus the restgæld of the realkreditlån (mortgageDebt: the
 * Lån page's plan, after the last term that has ended; ≈ when that term is the plan's figure, not
 * yet paid) and any loans typed in by hand.
 */
function equityCard(p, s, mortgages, money) {
  const daDay = (iso) => (iso ? iso.split('-').reverse().join('.') : '');
  const n0 = (v) => esc(thousands(v) || '0');
  const loans = Array.isArray(p.loans) ? p.loans : [];
  const perM2 = pricePerM2(p);
  const debtRows = [
    ...mortgages.map(
      (m) => `<tr><td>Restgæld · ${esc(m.name)}${m.date ? ` <small class="muted">${esc(daDay(m.date))}</small>` : ''}</td><td class="num neg">−${money(m.balance)}</td></tr>`
    ),
    ...loans.map((l) => `<tr><td>${esc(l.lender || 'Loan')}</td><td class="num neg">−${money(l.balance)}</td></tr>`),
  ].join('');
  const priced = s.value > 0;
  return `
    <section class="card">
      <h2 class="card-title">Friværdi</h2>
      <div class="table-wrap"><table class="tx-table mg-table hh-equity-table">
        <tbody>
          <tr><td>Sell price${perM2 ? `<br><small class="muted">${n0(p.areaM2)} m² × ${n0(perM2)} kr</small>` : ''}</td><td class="num">${priced ? money(s.value) : '–'}</td></tr>
          ${debtRows || '<tr><td>Restgæld</td><td class="num">–</td></tr>'}
        </tbody>
        <tfoot>
          <tr class="mg-housing-total"><td>Friværdi</td><td class="num ${priced ? (s.equity >= 0 ? 'pos' : 'neg') : ''}">${priced ? money(s.equity) : '–'}</td></tr>
          <tr><td>Loan to value</td><td class="num">${priced ? esc(s.loanToValuePct.toFixed(0)) + ' %' : '–'}</td></tr>
        </tfoot>
      </table></div>
      <form class="modal-form esp-form" data-hh-form="property">
        <input type="hidden" name="id" value="${esc(p.id)}" />
        <div class="form-grid">
          <div class="form-field"><label>Size (m²)</label><input name="areaM2" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.areaM2 || '')}" /></div>
          <div class="form-field"><label>Purchase price</label><input name="purchasePrice" type="text" inputmode="numeric" data-thousands value="${esc(thousands(p.purchasePrice))}" /></div>
          <div class="form-field"><label>Purchase date</label><input name="purchaseDate" type="date" value="${esc(p.purchaseDate || '')}" /></div>
          <div class="form-field"><label>Sell price</label><input name="value" type="text" inputmode="numeric" data-thousands value="${esc(thousands(p.value))}" /></div>
        </div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Save</button></div>
      </form>
    </section>`;
}

/** Rental business: each rental from the udlejning tables, a pill per rental when there are several. */
export function renderRentalBusinessView(container, state) {
  // The rental business is Christian's alone (Christian, 2026-12-12): no person filter, his rentals.
  const owner = RENTAL_OWNER;
  state = { ...state, filters: { ...(state.filters || {}), owner } };
  const rentals = rentalBook.ready ? rentalsFor(rentalBook, owner) : [];
  if (!rentals.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Rental business</h1><p class="esp-empty">${
      rentalBook.ready ? `No rentals for ${esc(ownerName(owner))}.` : 'Loading…'
    }</p></section>`;
    return;
  }
  const r = rentals.find((x) => x.ejendom === state.rentalView) || rentals[0];
  const items = rentals.map((x) => ({ id: x.ejendom, label: x.ejendom }));
  container.innerHTML = rentalBusinessHtml(r, {
    book: rentalBook,
    loans: loanBook.rentalLoans || [],
    propertyTax: loanBook.rentalPropertyTax || {},
    state,
    picker: items.length > 1 ? picker('rental', items, r.ejendom) : '',
  });
}

export function renderPropertiesView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  // Rentals with facts in the database (supabase/udlejning.sql) live in their own tab, Rental
  // business (renderRentalBusinessView); the app state's hand-typed rentals stay here only while
  // they hold something (a value, rent or loans).
  const typedIn = (p) => p.kind !== 'rental' || !rentalBook.ready || Number(p.value) > 0 || Number(p.monthlyRent) > 0 || (p.loans || []).length > 0;
  const own = h.properties.filter(typedIn);
  if (!own.length) {
    container.innerHTML = `<section class="card"><h1 class="card-title">Properties</h1><p class="esp-empty">No properties for ${esc(ownerName(owner))}. Choose Both, Janne or Christian at the top.</p></section>`;
    return;
  }
  const items = own.map((p) => ({ id: p.id, label: p.name }));
  const picked = own.find((x) => x.id === state.propertyView) || own[0];
  // The home's purchase price and size live in the ejendom table ('Hjem').
  const p = picked.kind === 'home' ? withPropertyFacts(picked, loanBook.properties.Hjem) : picked;
  const home = p.kind === 'home';
  const mortgages = home ? mortgageDebt(loanBook.loans) : [];
  const s = propertySummary(p, mortgages);
  const rental = p.kind === 'rental';

  container.innerHTML = `
    ${picker('properties', items, p.id)}
    <section class="card">
      <h1 class="card-title">${esc(p.name)}</h1>
      <p class="card-subtitle">${esc(p.owner)} · ${rental ? 'rental' : 'your home'}</p>
      <div class="esp-kpis">
        ${kpi(home ? 'Friværdi' : 'Equity', kpiMoney(s.equity, ccy), `Value ${money(s.value)} − loans ${money(s.debt)}`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${home && s.gainPct != null ? kpi('Udvikling siden køb', `${kpiMoney(s.gain, ccy, { sign: true })} <small>(${esc((s.gainPct >= 0 ? '+' : '') + s.gainPct.toFixed(1))} %)</small>`, p.purchaseDate ? esc(p.purchaseDate.split('-').reverse().join('.')) : '', s.gain >= 0 ? 'pos' : 'neg', 'esp-kpi-wide') : ''}
        ${kpi('Loan to value', esc(s.loanToValuePct.toFixed(0)) + '<small>%</small>', home ? '' : `${money(s.interestMonthly)} interest a month`, '', home ? 'esp-kpi-wide' : '')}
        ${
          rental
            ? kpi('Every month', kpiMoney(s.monthlyCashFlow, ccy, { sign: true }), `Rent ${money(s.rent)} − costs − loans`, s.monthlyCashFlow >= 0 ? 'pos' : 'neg')
            : ''
        }
        ${rental ? kpi('Gross yield', esc(s.grossYieldPct.toFixed(1)) + '<small>%</small>', 'Rent a year ÷ value', '', 'esp-kpi-wide') : ''}
      </div>
    </section>

    ${home ? equityCard(p, s, mortgages, money) : ''}
    ${home ? loanMiniCard(money) : ''}

    ${home ? '' : `
    <section class="card">
      <h2 class="card-title">Value and running costs</h2>
      <form class="modal-form esp-form" data-hh-form="property">
        <input type="hidden" name="id" value="${esc(p.id)}" />
        <div class="form-grid">
          <div class="form-field"><label>Estimated value</label><input name="value" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.value || '')}" /></div>
          <div class="form-field"><label>Costs a month (owners' association, tax, insurance…)</label><input name="monthlyCosts" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.monthlyCosts || '')}" /></div>
          ${rental ? `<div class="form-field"><label>Rent a month</label><input name="monthlyRent" type="number" min="0" step="any" inputmode="decimal" value="${esc(p.monthlyRent || '')}" /></div>` : ''}
          <div class="form-field"><label>Value checked on</label><input name="valuedOn" type="date" value="${esc(p.valuedOn || '')}" /></div>
        </div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Save</button></div>
      </form>
    </section>`}

    ${home ? '' : `
    <section class="card">
      <h2 class="card-title">Loans</h2>
      ${
        p.loans.length
          ? `<ul class="esp-activity">${p.loans
              .map(
                (l) => `<li>
                  <div><strong>${esc(l.lender || 'Loan')}</strong><span>${esc(Number(l.ratePct) || 0)}% interest · ${money(l.monthlyPayment)} a month</span></div>
                  <div class="esp-activity-right"><strong>${money(l.balance)}</strong><span>left</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete-loan="${esc(p.id)}:${esc(l.id)}" aria-label="Delete loan ${esc(l.lender || '')}">×</button>
                </li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No loans added.</p>'
      }
      <details class="esp-details" ${p.loans.length ? '' : 'open'}>
        <summary>Add a loan</summary>
        <form class="modal-form esp-form" data-hh-form="loan">
          <input type="hidden" name="propertyId" value="${esc(p.id)}" />
          <div class="form-grid">
            <div class="form-field"><label>Lender and loan</label><input name="lender" required placeholder="e.g. Totalkredit F5" /></div>
            <div class="form-field"><label>Balance left</label><input name="balance" type="number" min="0" step="any" inputmode="decimal" required /></div>
            <div class="form-field"><label>Interest (%)</label><input name="ratePct" type="number" min="0" step="any" inputmode="decimal" /></div>
            <div class="form-field"><label>Payment a month (after tax)</label><input name="monthlyPayment" type="number" min="0" step="any" inputmode="decimal" /></div>
          </div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Add loan</button></div>
        </form>
      </details>
    </section>`}`;
}

// ---------- Pension ----------

function pensionForm(item = {}) {
  return `
    <form class="modal-form esp-form" data-hh-form="pensions">
      <input type="hidden" name="id" value="${esc(item.id || '')}" />
      <div class="form-grid">
        <div class="form-field"><label>Name</label><input name="name" required value="${esc(item.name || '')}" placeholder="e.g. Ratepension, Aldersopsparing" /></div>
        <div class="form-field"><label>Provider</label><input name="provider" value="${esc(item.provider || '')}" placeholder="e.g. PFA, Nordnet" /></div>
        <div class="form-field"><label>Owner</label><select name="owner">${ownerOptions(item.owner || 'Janne')}</select></div>
        <div class="form-field"><label>Balance</label><input name="balance" type="number" min="0" step="any" inputmode="decimal" required value="${esc(item.balance ?? '')}" /></div>
        <div class="form-field"><label>Paid in a month</label><input name="monthlyContribution" type="number" min="0" step="any" inputmode="decimal" value="${esc(item.monthlyContribution ?? '')}" /></div>
        <div class="form-field"><label>Balance as of</label><input name="asOf" type="date" value="${esc(item.asOf || todayIso())}" /></div>
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">${item.id ? 'Save' : 'Add pension'}</button></div>
    </form>`;
}

export function renderPensionView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  const owner = ownerFilter(state);
  const h = filterHousehold(normalizeHousehold(state.household), owner);
  const s = pensionSummary(h.pensions);

  container.innerHTML = `
    <section class="card">
      <h1 class="card-title">Pension</h1>
      <p class="card-subtitle">Balances from your pension providers. Update them when you get a statement.</p>
      <div class="esp-kpis">
        ${kpi('Total', kpiMoney(s.total, ccy), `${money(s.monthly)} paid in a month`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${owner === 'ALL' ? `${kpi('Janne', kpiMoney(s.byOwner.Janne || 0, ccy))}${kpi('Christian', kpiMoney(s.byOwner.Christian || 0, ccy))}` : ''}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Pension accounts</h2>
      ${
        h.pensions.length
          ? `<ul class="esp-activity">${[...h.pensions]
              .sort((a, b) => String(a.owner).localeCompare(String(b.owner)))
              .map(
                (p) => `<li>
                  <div><strong>${esc(p.name)}</strong><span>${esc(p.owner)}${p.provider ? ` · ${esc(p.provider)}` : ''}${p.asOf ? ` · ${esc(fmtDate(p.asOf))}` : ''}</span></div>
                  <div class="esp-activity-right"><strong>${money(p.balance)}</strong><span>${money(p.monthlyContribution)} a month</span></div>
                  <button type="button" class="icon-btn danger" data-hh-delete="pensions:${esc(p.id)}" aria-label="Delete ${esc(p.name)}">×</button>
                  <details class="hh-edit"><summary>Edit</summary>${pensionForm(p)}</details>
                </li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">No pension accounts yet.</p>'
      }
      <details class="esp-details" ${h.pensions.length ? '' : 'open'}>
        <summary>Add a pension account</summary>
        ${pensionForm({ owner: owner === 'ALL' || owner === 'Joint' ? 'Janne' : owner })}
      </details>
    </section>`;
}

// ---------- Airbnb ----------

function bookingForm(item = {}, properties = []) {
  const props = properties
    .map((p) => `<option value="${esc(p.id)}" ${p.id === (item.propertyId || 'home') ? 'selected' : ''}>${esc(p.name)}</option>`)
    .join('');
  return `
    <form class="modal-form esp-form" data-hh-form="airbnb">
      <input type="hidden" name="id" value="${esc(item.id || '')}" />
      <div class="form-grid">
        <div class="form-field"><label>Check-in</label><input name="checkIn" type="date" required value="${esc(item.checkIn || todayIso())}" /></div>
        <div class="form-field"><label>Nights</label><input name="nights" type="number" min="1" step="1" inputmode="numeric" required value="${esc(item.nights ?? '')}" /></div>
        <div class="form-field"><label>Payout to you (after Airbnb fees)</label><input name="payout" type="number" min="0" step="any" inputmode="decimal" required value="${esc(item.payout ?? '')}" /></div>
        <div class="form-field"><label>Property</label><select name="propertyId">${props}</select></div>
        <div class="form-field span-2"><label>Guest or note</label><input name="note" value="${esc(item.note || '')}" /></div>
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">${item.id ? 'Save' : 'Add booking'}</button></div>
    </form>`;
}

export function renderAirbnbView(container, state) {
  renderAirbnbTab(container, state);
}
