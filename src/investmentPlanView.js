// Investments → Plan: the 50/25/25 strategy, this month's buys (tax figures from taxes.js, shown in the Tax tab),
// sell ideas and the PMI business-cycle signal. Mobile first.

import { computeHoldingMetrics, formatCurrency, formatPercent } from './calculations.js';
import { mortgageDeductionYear, otherShareIncome, shareTaxYear, taxSummary } from './taxes.js';
import { FUND_CLASSES, askFullMonth, bonusPlan, demantSale, fundLoan, fundPlan, fundTax2027, fundYears, nextFundDate, taxPlan } from './employeeFund.js';
import { familyLoanFor } from './familyLoanView.js';
import { DEFAULT_LOAN_REPAY } from './sharedCosts.js';
import { savingsAccounts } from './household.js';
import { DEFAULT_DEDUCTION } from './mortgage.js';
import {
  CYCLE_ASSETS,
  CYCLE_MATRIX,
  DEMO_HOLDING_IDS,
  ETF_IDEAS,
  PMI_PHASES,
  SLEEVES,
  OTHER_SLEEVE,
  allocation,
  monthlyPlan,
  monthTrades,
  normalizeInvestPlan,
  planHoldings,
  planPeople,
  pmiAdvice,
  projectYear,
  BUFFER_ETF,
  parsePlanImport,
  pmiSignal,
  sellIdeas,
  taxYear,
} from './investmentPlan.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const sleeveOf = (id) => [...SLEEVES, OTHER_SLEEVE].find((s) => s.id === id) || OTHER_SLEEVE;
const monthName = (ym) => new Date(`${ym}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' });

function kpiMoney(v, ccy, { sign = false } = {}) {
  const n = Number(v) || 0;
  const prefix = sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${prefix}${esc(whole(Math.abs(n)))}<small>${esc(ccy)}</small>`;
}

const kpi = (label, value, sub = '', valueCls = '', boxCls = '') =>
  `<div class="esp-kpi ${boxCls}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${valueCls}">${value}</strong>${
    sub ? `<span class="esp-kpi-sub">${sub}</span>` : ''
  }</div>`;

// The trade behind each step of the month's list, so ticking it can open the trade form.
const stepTrades = new Map();
export function planStepTrade(id) {
  return stepTrades.get(id) || null;
}

// ---------- Charts ----------

/** The business cycle as a wave (40 → 60 → 40), with a dot at the latest PMI. */
function cycleWave(sig) {
  const W = 340;
  const H = 150;
  const top = 18;
  const bottom = 118;
  const yOf = (v) => bottom - ((v - 40) / 20) * (bottom - top);
  const pts = [];
  for (let i = 0; i <= 80; i += 1) {
    const x = i / 80;
    pts.push(`${(x * W).toFixed(1)},${yOf(50 - 10 * Math.cos(2 * Math.PI * x)).toFixed(1)}`);
  }
  let dot = '';
  if (sig) {
    const v = Math.min(59.9, Math.max(40.1, sig.latest.value));
    const base = Math.acos((50 - v) / 10) / (2 * Math.PI);
    const x = sig.phase <= 2 ? base : 1 - base;
    const cx = x * W;
    const cy = yOf(50 - 10 * Math.cos(2 * Math.PI * x));
    dot = `<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="11" class="ip-wave-halo"/><circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="6" class="ip-wave-dot"/>`;
  }
  const phaseLabels = [1, 2, 3, 4]
    .map((p) => `<text x="${((p - 0.5) / 4) * W}" y="${H - 6}" text-anchor="middle" class="ip-wave-phase ${sig && sig.phase === p ? 'is-now' : ''}">${p} ${esc(PMI_PHASES[p].label)}</text>`)
    .join('');
  return `
    <svg class="ip-wave" viewBox="0 0 ${W} ${H}" role="img" aria-label="Business cycle; we are in phase ${sig ? sig.phase : '?'}">
      <line x1="0" x2="${W}" y1="${yOf(50)}" y2="${yOf(50)}" class="ip-wave-axis"/>
      <text x="${W}" y="${yOf(50) - 4}" text-anchor="end" class="ip-wave-tick">50</text>
      <text x="${W / 2}" y="${top - 6}" text-anchor="middle" class="ip-wave-mark">Sell</text>
      <text x="${W - 4}" y="${bottom + 14}" text-anchor="end" class="ip-wave-mark">Buy</text>
      <polyline points="${pts.join(' ')}" class="ip-wave-line"/>
      ${dot}
      ${phaseLabels}
    </svg>`;
}

/** The book's matrix: which assets tend to rise or fall in each phase; this phase highlighted. */
function cycleMatrix(sig) {
  const now = sig ? sig.phase : 0;
  const head = [1, 2, 3, 4].map((p) => `<th scope="col" class="${p === now ? 'is-now' : ''}">${esc(PMI_PHASES[p].label)}</th>`).join('');
  const body = CYCLE_ASSETS.map(
    (a) => `<tr class="${a.sleeve ? 'is-ours' : ''}"><th scope="row">${esc(a.label)}</th>${[1, 2, 3, 4]
      .map((p) => {
        const up = CYCLE_MATRIX[p][a.id] > 0;
        return `<td class="${p === now ? 'is-now' : ''} ${up ? 'up' : 'down'}" aria-label="${up ? 'up' : 'down'}">${up ? '↑' : '↓'}</td>`;
      })
      .join('')}</tr>`
  ).join('');
  return `<table class="ip-matrix"><thead><tr><td></td>${head}</tr></thead><tbody>${body}</tbody></table>`;
}

/** Donut of the current split, with the target as a thin outer ring. */
function donut(alloc) {
  const R = 52;
  const r = 34;
  const C = 70;
  const total = alloc.total || 0;
  const arc = (from, to, outer, inner) => {
    if (to - from >= 0.9999) to = from + 0.9999;
    const p = (f, rad) => [C + rad * Math.sin(2 * Math.PI * f), C - rad * Math.cos(2 * Math.PI * f)];
    const [x1, y1] = p(from, outer);
    const [x2, y2] = p(to, outer);
    const [x3, y3] = p(to, inner);
    const [x4, y4] = p(from, inner);
    const big = to - from > 0.5 ? 1 : 0;
    return `M${x1.toFixed(2)},${y1.toFixed(2)} A${outer},${outer} 0 ${big} 1 ${x2.toFixed(2)},${y2.toFixed(2)} L${x3.toFixed(2)},${y3.toFixed(2)} A${inner},${inner} 0 ${big} 0 ${x4.toFixed(2)},${y4.toFixed(2)} Z`;
  };
  let at = 0;
  const slices = total
    ? alloc.sleeves
        .filter((s) => s.value > 0)
        .map((s) => {
          const f = s.value / total;
          const d = arc(at, at + f, R, r);
          at += f;
          return `<path d="${d}" fill="${s.color}" stroke="var(--bg-card)" stroke-width="2"><title>${esc(s.label)} ${Math.round(f * 100)}%</title></path>`;
        })
        .join('')
    : `<circle cx="${C}" cy="${C}" r="${(R + r) / 2}" fill="none" stroke="var(--bg-subtle)" stroke-width="${R - r}"/>`;
  at = 0;
  const target = alloc.sleeves
    .filter((s) => s.target > 0)
    .map((s) => {
      const d = arc(at + 0.004, at + s.target - 0.004, R + 9, R + 5);
      at += s.target;
      return `<path d="${d}" fill="${s.color}" opacity="0.55"/>`;
    })
    .join('');
  const inPlan = total ? Math.round(((total - (alloc.sleeves.find((s) => s.id === 'other')?.value || 0)) / total) * 100) : 0;
  return `<svg class="ip-donut" viewBox="0 0 140 140" role="img" aria-label="Current split; outer ring is the target">${target}${slices}
    <text x="${C}" y="${C - 2}" text-anchor="middle" class="ip-donut-big">${inPlan}%</text>
    <text x="${C}" y="${C + 13}" text-anchor="middle" class="ip-donut-small">in the plan</text></svg>`;
}

/** The last 12 PMI readings with the 45 / 50 / 60 lines. */
function pmiBars(readings) {
  const list = readings.slice(-12);
  if (!list.length) return '';
  const W = 340;
  const H = 120;
  const lo = 35;
  const hi = 65;
  const y = (v) => H - 18 - ((Math.min(hi, Math.max(lo, v)) - lo) / (hi - lo)) * (H - 26);
  const left = 44;
  const step = (W - left) / list.length;
  const bars = list
    .map((r, i) => {
      const x = left + i * step + step * 0.2;
      const w = step * 0.6;
      const y0 = y(50);
      const y1 = y(r.value);
      const cls = r.value < 45 ? 'buy' : r.value > 60 ? 'sell' : r.value >= 50 ? 'up' : 'down';
      return `<rect x="${x.toFixed(1)}" y="${Math.min(y0, y1).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.max(1, Math.abs(y1 - y0)).toFixed(1)}" rx="2" class="ip-pmi-bar ${cls}"><title>${esc(monthName(r.month))}: ${r.value}</title></rect>
        ${i % 3 === list.length % 3 || i === list.length - 1 ? `<text x="${(x + w / 2).toFixed(1)}" y="${H - 4}" text-anchor="middle" class="ip-wave-tick">${esc(new Date(`${r.month}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'short' }))}</text>` : ''}`;
    })
    .join('');
  const line = (v, label) =>
    `<line x1="${left - 4}" x2="${W}" y1="${y(v)}" y2="${y(v)}" class="ip-pmi-line l${v}"/><text x="0" y="${y(v) + 3}" class="ip-wave-tick">${label}</text>`;
  return `<svg class="ip-pmi" viewBox="0 0 ${W} ${H}" role="img" aria-label="PMI the last 12 months">${line(60, '60 sell')}${line(50, '50')}${line(45, '45 buy')}${bars}</svg>`;
}

// ---------- View ----------

/**
 * This month's plan for the whole household, worked out as on the Plan tab: the plan, the sell
 * ideas and the month's trades (monthTrades), with the ticks saved for the month.
 */
export function planForMonth(state, now = new Date()) {
  const ccy = state.displayCurrency || 'DKK';
  const settings = normalizeInvestPlan(state.investPlan);
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const allRows = planHoldings(state.holdings || [], ccy);
  const sig = pmiSignal(settings.pmi);
  // Shared economy: tax is per person (not married), but money is placed for the household as a whole.
  // In 2027 the ASK cap counts the account's value on 1 January plus the year's deposits: its value
  // now (with cash) is the estimate. From 2028 it counts what has been put in (askDeposited).
  const askNow = (p) => allRows.filter((r) => r.owner === p.owner && r.kind === 'ask').reduce((t, r) => t + r.value, p.askCash);
  const everyone = planPeople(settings).map((p) => (year === 2027 ? { ...p, askUsed: askNow(p) } : p));
  // Tax figures from the Tax tab (one calculation for both): the marginal rate steers the buys and sell ideas.
  const taxAll = taxSummary(state, year);
  const marginal = Object.fromEntries(taxAll.map((t) => [t.owner, t.marginal]));
  const waitForProfit = settings.waitForProfit || [];
  const keep = settings.keep || [];
  // From 2027 nothing new goes to the normal accounts: money past the ASK is set aside for the Qube fund.
  const overflowToFund = year >= 2027 && settings.fund.usd > 0;
  const plan = monthlyPlan({ rows: allRows, people: everyone, pmi: sig, year, month, marginal, waitForProfit, overflowToFund });
  const ideas = sellIdeas({ rows: allRows, tax: taxAll, year, month, pmi: sig, alloc: allocation(allRows), people: everyone, waitForProfit, keep });
  const trades = monthTrades({ plan, ideas, people: everyone });
  const done = new Set((settings.done && settings.done[monthKey]) || []);
  return { settings, year, month, monthKey, allRows, sig, everyone, taxAll, marginal, waitForProfit, keep, plan, ideas, trades, done };
}

/**
 * Qube fund: the fund at Christian's work, beside the 50/25/25 (rules and tax in employeeFund.js),
 * bought in January 2027 with the Demant shares sold (the "Not sold" column: the fallback, his rental
 * money; the rest of the card follows the choice under Edit), and Christian's bonus in April. Its share
 * is measured on all investments, Demant only while it is kept; "after the bonus" adds the plan's monthly money January–April and what the bonus
 * puts in the ASK and the fund (more allowed) or only the ASK (not allowed). The interest is the owner's half of the home loans for the year, 2027 at the
 * earliest. The ASK room = the cap in force less the ASK's value (today's, for 1 January);
 * his is also less the monthly buys January–April. All kr.
 */
function fundCard(state, settings, year) {
  const real = (state.holdings || []).filter((h) => !DEMO_HOLDING_IDS.includes(h.id));
  const valueOf = (list) => list.reduce((t, h) => t + computeHoldingMetrics(h, 'DKK').marketValue, 0);
  const demantRows = real.filter((h) => h.platform === 'EquatePlus');
  // Once the January sale is registered, its real amount instead of the shares still held.
  const soldFor = otherShareIncome(state).filter((x) => x.auto && String(x.date).startsWith('2027-01')).reduce((t, x) => t + x.amount, 0);
  const sale = demantSale(soldFor || valueOf(demantRows), { threshold: taxYear(2027).threshold });
  const sold = settings.fund.sellDemant && sale.gross > 0;
  const own = mortgageDeductionYear(Math.max(year, 2027))?.people.find((x) => x.owner === settings.fund.owner);
  const others = valueOf(real) - (sold && !soldFor ? sale.gross : 0);
  const savings = savingsAccounts(state.household).filter((a) => (a.owner || 'Joint') === 'Joint').reduce((t, a) => t + (Number(a.balance) || 0), 0);
  const rates = { interest: own ? own.cost : 0, pct: own ? own.pct : DEFAULT_DEDUCTION.basePct, extraPct: DEFAULT_DEDUCTION.extraPct, extraLimit: DEFAULT_DEDUCTION.extraLimit };
  const months = 4;
  const him = settings.people[settings.fund.owner];
  const cap = taxYear(2027).askCap;
  const agreedCap = taxYear(2027).askCapAgreed;
  const askValue = (p) =>
    planHoldings(state.holdings || [])
      .filter((r) => r.owner === p && r.kind === 'ask')
      .reduce((t, r) => t + r.value, settings.people[p].askCash);
  const room = (p) => Math.max(0, cap - askValue(p));
  const january = (demant) => fundPlan(settings.fund, { otherInvestments: others, savings, demant, askRoom: { Janne: room('Janne'), Christian: room('Christian') } });
  const kept = january(0);
  const f = sold ? january(sale.net) : kept;
  const loan = familyLoanFor(state, '2027-04-30', DEFAULT_LOAN_REPAY).balance;
  // 2026's share tax (Tax tab): the Demant sales' part half each, the rest each their own.
  const y2026 = Object.fromEntries(taxSummary(state, 2026).map((x) => [x.owner, x.personalOwed]));
  const demant26 = shareTaxYear(state, 2026).flatMap((x) => x.sources).filter((x) => x.label === 'Demant').reduce((t, x) => t + x.tax, 0);
  const taxIn = {
    y2026: y2026.Janne + y2026.Christian,
    christian26: Math.min(demant26, y2026.Janne) / 2 + y2026.Christian,
    demant: sold ? sale.tax : 0,
    etf: f.taxEtf ?? planHoldings(state.holdings || []).filter((r) => r.owner === 'Janne' && r.kind !== 'ask' && r.lager).reduce((t, r) => t + r.value, 0),
  };
  const b = bonusPlan(settings.fund, { bridge: f.bridge, loan, askRoom: room(f.owner) - f.toAsk[f.owner] - months * him.monthly });
  const monthly = Object.values(settings.people).reduce((t, p) => t + p.monthly, 0) * months;
  const full = f.kr + b.more.toFund;
  const later = (x) => (f.kr + x.toFund) / Math.max(1, others + f.kr + f.toAsk.Janne + f.toAsk.Christian + monthly + x.toFund + b.toAsk);
  const tax = taxPlan({ ...taxIn, fund: Math.max(0, fundTax2027({ kr: f.kr, bonus: b.more.toFund }, rates)) });
  const borrowed = fundLoan({ purchase: b.more.toFund, owes: f.owes, credit: loan, june: tax.credit26, pct: f.loanPct });
  const tax2 = (label, x, y, row = '') => `<tr class="${row}"><th scope="row">${label}</th><td class="num">${kr(x)}</td><td class="num">${kr(y)}</td></tr>`;
  const full27 = (p) => {
    const m = askFullMonth({ room: room(p) - f.toAsk[p], monthly: settings.people[p].monthly, lump: p === f.owner ? b.toAsk : 0 });
    return m ? esc(monthName(m)) : '—';
  };
  const usdOf = (v) => `${whole(Math.round(v / f.rate / 100) * 100)} USD`;
  const kr = (v) => `${Math.round(v) < 0 ? '−' : ''}${whole(Math.abs(v))}`;
  const pct = (v) => `${Math.round(v * 100)} %`;
  const next = nextFundDate(new Date().toISOString().slice(0, 10));
  const day = (iso) => esc(new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }));
  const signed = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v)}`;
  const line = (label, value, cls = '', row = '') => `<tr class="${row}"><th scope="row">${label}</th><td class="num ${cls}">${value}</td></tr>`;
  const table = (body, head = '') => `<div class="table-wrap"><table class="tx-table sc-table sc-each">${head}<tbody>${body}</tbody></table></div>`;
  const two = (label, of) => `<tr><th scope="row">${label}</th><td class="num">${of(b.more)}</td><td class="num">${of(b.capped)}</td></tr>`;
  const jan = (label, of, row = '') => `<tr class="${row}"><th scope="row">${label}</th><td class="num">${of(f)}</td>${sold ? `<td class="num">${of(kept)}</td>` : ''}</tr>`;
  const both = (label, of) => `<tr><th scope="row">${label}</th><td class="num">${of('Janne')}</td><td class="num">${of('Christian')}</td></tr>`;
  return `<section class="card" id="planFund">
      <h2 class="card-title">Qube fund</h2>
      <p class="card-subtitle">Q4U · ${esc(f.owner)} · beside the 50/25/25 · DKK</p>
      ${
        next
          ? `<h3 class="ip-sub">Deadlines</h3>
      ${table(
        line('Documents sent by', day(next.documents)) +
          line('USD received at Citco by', day(next.money)) +
          line('Trade date', day(next.trade)) +
          line('Purchase reported to Skat by', day('2028-07-01'))
      )}`
          : ''
      }
      <h3 class="ip-sub">What it goes into</h3>
      ${table(
        FUND_CLASSES.map((c) => `<tr><th scope="row">${esc(c.label)}</th><td class="num">${c.pct} %</td><td class="num">${whole((f.usd * c.pct) / 100)}</td><td class="num">${c.wait} mo.</td></tr>`).join(''),
        '<thead><tr><th></th><th class="num">Share</th><th class="num">USD</th><th class="num">Notice to payout</th></tr></thead>'
      )}
      <h3 class="ip-sub">January 2027</h3>
      ${
        sold
          ? table(
              line(soldFor ? 'Demant sold' : `Demant: sell all ${whole(demantRows.reduce((t, h) => t + (Number(h.quantity) || 0), 0))}`, kr(sale.gross)) +
                line('Tax, set aside to December', kr(-sale.tax)) +
                line('After tax', kr(sale.net), '', 'sc-total')
            )
          : ''
      }
      ${table(
        jan('Joint savings', (x) => kr(x.fromSavings)) +
          jan('Demant after tax', (x) => kr(x.fromDemant)) +
          jan('Christian’s rental money', (x) => kr(x.bridge)) +
          jan(`${whole(f.usd)} USD`, (x) => kr(x.kr), 'sc-total') +
          jan('Janne’s ASK', (x) => kr(x.toAsk.Janne)) +
          jan('Christian’s ASK', (x) => kr(x.toAsk.Christian)) +
          jan('Joint savings left', (x) => kr(x.savingsLeft)) +
          jan('Janne owes Christian', (x) => kr(x.owes)),
        sold ? '<thead><tr><th></th><th class="num">Demant sold</th><th class="num">Not sold</th></tr></thead>' : ''
      )}
      <h3 class="ip-sub">Who owns it</h3>
      ${table(both('Paid in January', (p) => kr(f.paid[p])) + both('Paid in April', (p) => kr(p === f.owner ? b.more.toFund : 0)) + both('Owns after April', () => kr(full / 2)) + both('Share, from the start', () => pct(0.5)), '<thead><tr><th></th><th class="num">Janne</th><th class="num">Christian</th></tr></thead>')}
      <h3 class="ip-sub">April 2027: Christian’s bonus</h3>
      ${table(
        line(`${whole(f.bonusUsd)} USD before tax`, kr(b.gross)) +
          line(`Tax ${esc(f.bonusTaxPct)} %`, kr(-b.tax)) +
          line('After tax', kr(b.net), '', 'sc-total') +
          line('Back to the rental account', kr(b.toRental)) +
          line('Christian’s ASK', kr(b.toAsk)) +
          line('Left', kr(b.net - b.toRental - b.toAsk), '', 'sc-total')
      )}
      ${table(
        two('Qube', (x) => kr(x.toFund)) +
          two('Rest of Janne’s loan', (x) => kr(x.toLoan)) +
          two('Left', (x) => kr(x.left)) +
          two('Qube of all investments', (x) => pct(later(x))),
        '<thead><tr><th></th><th class="num">More allowed</th><th class="num">Not allowed</th></tr></thead>'
      )}
      ${
        b.more.toFund > 0
          ? `<h3 class="ip-sub">Loan note: Janne owes Christian</h3>
      ${table(
        line('Qube, paid in all', kr(full)) +
          line('Janne’s half', kr(full / 2)) +
          line('Paid by Janne in January', kr(-f.paid.Janne)) +
          line('Rest of Janne’s loan to Christian', kr(-borrowed.offset)) +
          line('Janne owes Christian in April', kr(borrowed.debt), '', 'sc-total') +
          line('2026 tax, June', kr(-tax.credit26)) +
          line('Janne owes Christian after June', kr(borrowed.after), '', 'sc-total') +
          line(`Interest ${esc(f.loanPct)} %, May–December`, kr(borrowed.interest27)) +
          line('Qube tax at +20 %, December', kr(-tax.credit27)) +
          line('End of 2027', kr(borrowed.after + borrowed.interest27 - tax.credit27), '', 'sc-total')
      )}
      ${table(
        fundYears(full, rates)
          .map((y) => `<tr><th scope="row">${signed(y.returnPct)} %</th><td class="num">${kr((full + y.net) / 2)}</td><td class="num">${kr(-borrowed.afterYear)}</td><td class="num">${kr((full + y.net) / 2 - borrowed.afterYear)}</td></tr>`)
          .join(''),
        '<thead><tr><th>After a year</th><th class="num">Janne’s half after tax</th><th class="num">Loan</th><th class="num">Left</th></tr></thead>'
      )}`
          : ''
      }
      <h3 class="ip-sub">Aktiesparekonto 2027</h3>
      ${table(
        both('Room 1 January', (p) => kr(room(p))) + both('Each month', (p) => kr(settings.people[p].monthly)) + both('Full', full27),
        `<thead><tr><th>Cap ${whole(cap)}${agreedCap ? ` · agreed ${whole(agreedCap)}` : ''}</th><th class="num">Janne</th><th class="num">Christian</th></tr></thead>`
      )}
      <h3 class="ip-sub">Tax</h3>
      ${table(
        tax2('Shares, incl. Demant', tax.tax26, tax.demant) +
          tax2('Interest to Skat', tax.interest26, 0) +
          tax2('Qube at +20 %', 0, tax.fund) +
          tax2('Total', tax.y2026, tax.demant + tax.fund, 'sc-total') +
          tax2('Set aside from Demant', 0, tax.demant) +
          tax2('Janne’s ETF', tax.etf26, tax.etf27) +
          tax2('Christian’s rental money', tax.rental26, tax.rental27),
        '<thead><tr><th></th><th class="num">Pay by 25 June 2027</th><th class="num">Pay Dec 2027</th></tr></thead>'
      )}
      ${table(
        both('Part of 2026', (p) => kr(tax.share26[p])) +
          both('Pays 2026', (p) => kr(p === 'Janne' ? tax.etf26 : tax.rental26)) +
          both('Is owed for 2026', (p) => kr(p === 'Janne' ? tax.credit26 : -tax.credit26)) +
          both('Is owed for Qube 2027', (p) => kr(p === 'Janne' ? tax.credit27 : -tax.credit27)),
        '<thead><tr><th></th><th class="num">Janne</th><th class="num">Christian</th></tr></thead>'
      )}
      <h3 class="ip-sub">One year, after tax</h3>
      ${table(
        fundYears(f.kr, rates)
          .map((y, i) => `<tr><th scope="row">${signed(y.returnPct)} %</th><td class="num">${kr(y.net)}</td><td class="num">${kr(fundYears(full, rates)[i].net)}</td></tr>`)
          .join('') + `<tr><th scope="row">Dollar −10 %</th><td class="num">${kr(-f.kr * 0.1)}</td><td class="num">${kr(-full * 0.1)}</td></tr>`,
        `<thead><tr><th>Return</th><th class="num">${usdOf(f.kr)}</th><th class="num">${usdOf(full)}</th></tr></thead>`
      )}
      <details class="esp-details">
        <summary>Edit</summary>
        <form class="esp-form ip-inline-form" data-plan-form="fund">
          <label>USD<input type="number" name="usd" step="any" min="0" required inputmode="decimal" value="${esc(f.usd)}"></label>
          <label>DKK per USD<input type="number" name="rate" step="any" min="0.01" required inputmode="decimal" value="${esc(f.rate)}"></label>
          <label>Keep in savings, DKK<input type="number" name="keep" step="any" min="0" required inputmode="numeric" value="${esc(f.keep)}"></label>
          <label>Sell Demant in January<select name="sellDemant"><option value="yes"${f.sellDemant ? ' selected' : ''}>Yes</option><option value="no"${f.sellDemant ? '' : ' selected'}>No</option></select></label>
          <label>Bonus before tax, USD<input type="number" name="bonusUsd" step="any" min="0" required inputmode="numeric" value="${esc(f.bonusUsd)}"></label>
          <label>Tax on the bonus, %<input type="number" name="bonusTaxPct" step="any" min="0" max="100" required inputmode="decimal" value="${esc(f.bonusTaxPct)}"></label>
          <label>Interest on Janne’s loan, %<input type="number" name="loanPct" step="any" min="0" max="100" required inputmode="decimal" value="${esc(f.loanPct)}"></label>
          <label>Janne’s ETF sold for the 2026 tax, DKK<input type="number" name="taxEtf" step="any" min="0" inputmode="numeric" value="${esc(f.taxEtf ?? '')}"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </form>
      </details>
    </section>`;
}

export function renderPlanView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const owner = (state.filters && state.filters.owner) || 'ALL';
  const { settings, year, month, allRows, sig, everyone, taxAll, marginal, waitForProfit, keep, plan, ideas: allIdeas } = planForMonth(state);
  const people = planPeople(settings).filter((p) => owner === 'ALL' || p.owner === owner);
  const rows = owner === 'ALL' ? allRows : allRows.filter((r) => r.owner === owner);

  const alloc = allocation(rows);
  const advice = pmiAdvice(sig);
  const shown = (o) => owner === 'ALL' || o === owner;
  const ideas = allIdeas.filter((i) => shown(i.holding.owner));
  const value = rows.reduce((t, r) => t + r.value, 0);
  const cost = rows.reduce((t, r) => t + r.cost, 0);
  const gain = value - cost;
  const nextTax = taxYear(year + 1);
  const thisTax = taxYear(year);


  const cycle = `
    <section class="card ip-cycle">
      <div class="ip-cycle-head">
        <div>
          <h2 class="card-title">Business cycle</h2>
          <p class="card-subtitle">ISM Manufacturing PMI${sig ? `, ${esc(monthName(sig.latest.month))}` : ''}</p>
        </div>
        ${sig ? `<strong class="ip-pmi-now">${esc(sig.latest.value.toFixed(1))}</strong>` : ''}
      </div>
      ${cycleWave(sig)}
      <div class="ip-signal ip-signal-${sig ? sig.signal : 'none'}">
        <strong>${esc(advice.title)}</strong>
        <p>${esc(advice.text)}</p>
        ${sig ? `<p class="ip-phase-facts">Phase ${sig.phase}: growth ${esc(sig.phaseInfo.growth)} · rates ${esc(sig.phaseInfo.rates)} · inflation ${esc(sig.phaseInfo.inflation)}</p>` : ''}
      </div>
      <h3 class="ip-sub">Assets through the cycle</h3>
      ${cycleMatrix(sig)}
      <p class="ip-note">${
        sig
          ? `New money this phase: ${SLEEVES.map((x) => `${Math.round(plan.targets[x.id] * 100)}% ${esc(x.label.toLowerCase())}`).join(' · ')}. The long-term target stays 50/25/25; the tilt only steers new money, nothing is sold for it.`
          : ''
      }</p>
      ${sig ? pmiBars(sig.readings) : ''}
      <details class="esp-details">
        <summary>Add a month</summary>
        <p class="esp-empty">ISM publishes the figure on the first business day of each month at ismworld.org.</p>
        <form class="esp-form ip-inline-form" data-plan-form="pmi">
          <label>Month<input type="month" name="month" required value="${esc(`${year}-${String(month).padStart(2, '0')}`)}"></label>
          <label>PMI<input type="number" name="value" step="0.1" min="20" max="80" required inputmode="decimal" placeholder="52.3"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </form>
      </details>
    </section>`;


  const accountName = (o, kind) => `${o}'s ${kind === 'ask' ? 'aktiesparekonto' : 'normal account'}`;
  // ---- Now and where the plan takes us in 12 months ----
  const proj = owner === 'ALL' ? projectYear({ rows: allRows, people: everyone, pmi: sig, year, month, marginal, tax: taxAll, waitForProfit, keep, overflowToFund: settings.fund.usd > 0 }) : null;
  const asAlloc = (snap) => ({
    total: snap.total,
    sleeves: [...SLEEVES, OTHER_SLEEVE].map((x) => ({ ...x, value: snap.sleeves[x.id] || 0, pct: snap.total ? (snap.sleeves[x.id] || 0) / snap.total : 0 })),
  });
  const endLabel = proj ? new Date(`${proj.endMonth}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
  const projection = !proj
    ? ''
    : (() => {
        const nowA = asAlloc(proj.now);
        const laterA = asAlloc(proj.later);
        const keys = [...new Set([...proj.now.accounts, ...proj.later.accounts].map((a) => `${a.owner}|${a.kind}`))];
        const max = Math.max(1, ...proj.later.accounts.flatMap((a) => a.holdings.map((h) => h.value)));
        const accountsHtml = keys
          .map((key) => {
            const [o, k] = key.split('|');
            const before = proj.now.accounts.find((a) => a.owner === o && a.kind === k);
            const after = proj.later.accounts.find((a) => a.owner === o && a.kind === k);
            return `<article class="ip-proj-acc">
              <header><strong>${esc(accountName(o, k))}</strong><span>${money(before ? before.value : 0)} → <b>${money(after ? after.value : 0)}</b></span></header>
              <ul>${(after ? after.holdings : [])
                .map((h) => `<li><div class="ip-proj-name"><span>${esc(h.name.replace(/ UCITS ETF| \(Acc\)| 1C/g, ''))}</span><b>${money(h.value)}</b></div><div class="ip-proj-bar"><i style="width:${((h.value / max) * 100).toFixed(1)}%;background:${sleeveOf(h.sleeve).color}"></i></div></li>`)
                .join('')}</ul>
            </article>`;
          })
          .join('');
        const ev = proj.events;
        const legendRows = (a) =>
          a.sleeves
            .filter((x) => x.value >= 1)
            .map((x) => `<li><span class="ip-swatch" style="background:${x.color}"></span>${esc(x.label)}<b>${Math.round(x.pct * 100)}%</b></li>`)
            .join('');
        return `
    <section class="card">
      <h2 class="card-title">Where we are heading</h2>
      <p class="card-subtitle">What we own now, and what it becomes by ${esc(endLabel)} if we follow the plan. No market movement is assumed, so it shows where the money goes, not a return.</p>
      <div class="ip-duo">
        <div><h3>Now</h3>${donut(nowA)}<p class="ip-duo-total">${money(proj.now.total)}</p><ul class="ip-duo-legend">${legendRows(nowA)}</ul></div>
        <div><h3>${esc(endLabel)}</h3>${donut(laterA)}<p class="ip-duo-total">${money(proj.later.total)}</p><ul class="ip-duo-legend">${legendRows(laterA)}</ul></div>
      </div>
      ${accountsHtml}
      <ul class="ip-proj-events">
        <li>+${money(ev.newMoney)} of new money put in${ev.heldBack ? ` (${money(ev.heldBack)} kept until January first)` : ''}</li>
        ${ev.toFund ? `<li>${money(ev.toFund)} set aside for the Qube fund</li>` : ''}
        ${ev.switched ? `<li>${money(ev.switched)} switched into the plan inside the ASK</li>` : ''}
        ${ev.harvested ? `<li>${money(ev.harvested)} from loss sales invested again</li>` : ''}
        ${ev.taxPaid ? `<li>−${money(ev.taxPaid)} tax paid in spring from the buffer</li>` : ''}
        ${ev.moved ? `<li>${money(ev.moved)} of ETFs moved from the normal account to the ASK after the tax</li>` : ''}
      </ul>
    </section>`;
      })();

  // ---- This month: an ordered to-do list ----
  const monthKey = `${year}-${String(month).padStart(2, '0')}`;
  const done = new Set((settings.done && settings.done[monthKey]) || []);
  const steps = [];
  for (const h of plan.holdBack.filter((x) => shown(x.owner))) {
    steps.push({
      id: `hold-${h.owner}`,
      title: `${esc(h.owner)}: keep ${money(h.amount)} until January`,
      sub: `The ASK is full until the cap rises in 2027 (${money(nextTax.askCap)}); then it goes in at 17% instead of 42% now`,
    });
  }
  for (const x of plan.toFund.filter((x) => shown(x.owner))) {
    steps.push({ id: `fund-${x.owner}`, title: `${esc(x.owner)}: set ${money(x.amount)} aside for the Qube fund`, sub: 'The ASK is full' });
  }
  for (const t of plan.transfers) {
    if (shown(t.from) || shown(t.to))
      steps.push({ id: `move-${t.from}-${t.to}`, title: `Move ${money(t.amount)} from ${esc(t.from)} to ${esc(t.to)}`, sub: 'Shared money, placed where it is taxed least' });
  }
  const deadline = month === 12 ? `before 31 Dec` : 'this year';
  const tradeOf = (t) => ({ owner: t.owner, kind: t.kind, type: t.type, name: t.name, isin: t.isin, amount: t.amount, ...(t.holding ? { symbol: t.holding.ticker, quantity: t.holding.quantity } : {}) });
  for (const t of monthTrades({ plan, ideas, people: everyone }).filter((x) => shown(x.owner))) {
    const what = t.idea ? esc(t.idea.name) : esc(sleeveOf(t.sleeve).label.toLowerCase());
    const isin = t.idea ? ` · ${esc(t.idea.isin)}` : '';
    if (t.step === 'buy')
      steps.push({ id: t.id, trade: tradeOf(t), sleeve: t.sleeve, title: `${esc(t.owner)}: buy ${money(t.amount)} ${what}`, sub: `${esc(sleeveOf(t.sleeve).label)} · in ${esc(accountName(t.owner, t.kind))}${isin}` });
    else if (t.step === 'switch-sell')
      steps.push({
        id: t.id,
        trade: tradeOf(t),
        sleeve: 'other',
        title: `${esc(t.owner)}: sell ${esc(t.name)} in the ASK`,
        sub: `${money(t.amount)} outside the plan${t.loss ? ` · now ${esc(formatPercent(t.holding.returnPct ?? 0))}` : ''} · no extra tax inside the ASK`,
        action: t.loss ? `<button type="button" class="ip-link" data-plan-wait="${esc(t.holding.id)}">Wait until it is in plus</button>` : '',
      });
    else if (t.step === 'switch-buy')
      steps.push({ id: t.id, trade: tradeOf(t), sleeve: t.sleeve, title: `${esc(t.owner)}: buy ${money(t.amount)} ${what} in the ASK`, sub: `${esc(sleeveOf(t.sleeve).label)} · with the money from the sale${isin}` });
    else if (t.step === 'harvest')
      steps.push({
        id: t.id,
        trade: tradeOf(t),
        sleeve: t.sleeve,
        title: `${esc(t.owner)}: sell ${esc(t.name)} ${deadline}`,
        sub: `Loss against this year's tax · saves about ${money(t.saving)}`,
        action: `<button type="button" class="ip-link" data-plan-keep="${esc(t.holding.id)}">Keep</button>`,
      });
  }
  stepTrades.clear();
  for (const x of steps) if (x.trade) stepTrades.set(x.id, { ...x.trade, title: x.title.replace(/<[^>]+>/g, '') });
  const doneCount = steps.filter((x) => done.has(x.id)).length;
  const lump = plan.contributions.filter((c) => c.lumpNow > 0);
  const monthLabel = new Date(`${monthKey}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const thisMonth = `
    <section class="card ip-todo" id="planMonth">
      <div class="ip-todo-head">
        <div>
          <h1 class="card-title">${esc(monthLabel)}</h1>
          <p class="card-subtitle">${money(plan.total)} to invest${sig ? ` · ${esc(PMI_PHASES[sig.phase].label.toLowerCase())}, ${esc(advice.title.toLowerCase())}` : ''}</p>
        </div>
        ${steps.length ? `<span class="ip-todo-count">${doneCount}/${steps.length}</span>` : ''}
      </div>
      ${
        steps.length
          ? `<ol class="ip-steps">${steps
              .map(
                (x) => `<li class="${done.has(x.id) ? 'is-done' : ''}">
                  <button type="button" class="ip-tick" data-plan-step="${esc(monthKey)}|${esc(x.id)}" ${x.trade && !done.has(x.id) ? 'data-plan-trade="1"' : ''} aria-pressed="${done.has(x.id)}" aria-label="${x.trade && !done.has(x.id) ? 'Done: register the trade' : 'Mark as done'}"></button>
                  <div><strong>${x.title}</strong><span>${x.sleeve ? `<i class="ip-swatch" style="background:${sleeveOf(x.sleeve).color}"></i>` : ''}${x.sub}</span>${x.action || ''}</div>
                </li>`
              )
              .join('')}</ol>`
          : '<p class="esp-empty">Nothing to do this month.</p>'
      }
      ${
        plan.waiting.length
          ? `<p class="ip-note">${esc(plan.waiting.map((id) => sleeveOf(id).label).join(' and '))} waits this month: only a normal account taxed at 42% could take it. ${
              nextTax.askCap > thisTax.askCap ? `From 1 January the ASK cap rises to ${money(nextTax.askCap)}, and the plan buys it there.` : 'It is bought when there is ASK room.'
            }</p>`
          : ''
      }
      ${
        thisTax.askCapAgreed || nextTax.askCapAgreed
          ? `<p class="ip-note">ASK cap 2027: ${money(taxYear(2027).askCap)}; ${money(taxYear(2027).askCapAgreed)} agreed, not passed yet.</p>`
          : ''
      }
      ${plan.notYet.filter((n) => shown(n.owner)).map((n) => `<p class="ip-note">${esc(n.owner)} starts investing in ${esc(new Date(`${n.from}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }))}.</p>`).join('')}
      ${lump.length ? `<p class="ip-note">${lump.map((c) => `${money(c.lumpLeft)} of ${esc(c.owner)}'s lump sum is left for the next ${plan.lumpMonths - 1} months`).join('; ')}.</p>` : ''}
    </section>`;

  // Harvests and switches are already steps in the month's list; the rest are for later.
  const laterIdeas = ideas.filter((i) => i.kind !== 'harvest' && !(i.kind === 'switch' && plan.switches.sells.some((x) => x.holding.id === i.holding.id)));
  const ideaSection = !laterIdeas.length
    ? ''
    : `
    <section class="card">
      <h2 class="card-title">Later</h2>
      ${
        laterIdeas.length
          ? `<ul class="esp-activity ip-ideas">${laterIdeas
              .map(
                (i) => `<li class="ip-idea-${i.kind}"><div><strong>${esc(i.title)}</strong><span>${esc(i.text)}</span>${
                  i.kind === 'hold' ? `<button type="button" class="ip-link" data-plan-wait="${esc(i.holding.id)}">Switch it now instead</button>` : ''
                }</div><div class="esp-activity-right"><strong>${money(i.amount)}</strong>${
                  i.saving ? `<span class="pos">saves ${money(i.saving)}</span>` : ''
                }</div></li>`
              )
              .join('')}</ul>`
          : '<p class="esp-empty">Nothing to sell right now.</p>'
      }
    </section>`;

  const etfs = `
    <details class="card esp-details ip-etfs">
      <summary>ETF ideas per part</summary>
      ${SLEEVES.map(
        (s) => `<h3><span class="ip-swatch" style="background:${s.color}"></span>${esc(s.label)}${s.id === 'commodities' ? ' (copper and lithium for AI)' : ''}</h3><ul>${ETF_IDEAS[s.id]
          .map((e) => `<li>${esc(e.name)} <small>${esc(e.isin)}${e.broad ? ' · broad' : ''}</small></li>`)
          .join('')}</ul>`
      ).join('')}
      <p class="ip-note">ETFs go in the aktiesparekonto (taxed on lager there anyway); single shares go in the normal accounts, where they are only taxed when sold. Commodities are split 70% copper and 30% lithium; broad-only buyers get a world materials ETF. Crypto and commodities are held through ETFs of companies (miners, blockchain firms), so they count as share income or go in the ASK. Check every ETF on Skat's positive list (skat.dk, "aktiebaserede investeringsselskaber") before buying.</p>
    </details>`;

  const settingsForms = people
    .map(
      (p) => `<form class="esp-form" data-plan-form="person">
        <input type="hidden" name="owner" value="${esc(p.owner)}">
        <h3>${esc(p.owner)}</h3>
        <div class="form-grid">
          <label>Each month<input type="number" name="monthly" step="100" min="0" inputmode="numeric" value="${esc(p.monthly)}"></label>
          <label>Lump sum to invest<input type="number" name="lumpSum" step="1000" min="0" inputmode="numeric" value="${esc(p.lumpSum)}"></label>
          <label>Put into the ASK so far<input type="number" name="askDeposited" step="100" min="0" inputmode="numeric" value="${esc(p.askDeposited)}"></label>
          <label>Cash in the ASK<input type="number" name="askCash" step="100" min="0" inputmode="numeric" value="${esc(p.askCash)}"></label>
          <fieldset class="ip-buys-choice"><legend>Buys</legend>${SLEEVES.map(
            (x) => `<label class="ip-check"><input type="checkbox" name="buys" value="${x.id}" ${p.buys.includes(x.id) ? 'checked' : ''}> ${esc(x.label)}</label>`
          ).join('')}</fieldset>
          <label class="ip-check"><input type="checkbox" name="broadOnly" ${p.broadOnly ? 'checked' : ''}> Broad ETFs only</label>
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Save ${esc(p.owner)}</button>
      </form>`
    )
    .join('');

  const settingsSection = `
    <details class="card esp-details">
      <summary>Settings</summary>
      <p class="esp-empty">Holdings come from the Saxo Bank and Nordnet tabs. Set the account to "Aktiesparekonto" for ASK holdings.</p>
      ${settingsForms}
      ${
        keep.length
          ? `<h3>Kept (no loss sale)</h3><ul class="esp-activity">${keep
              .map((id) => {
                const r = allRows.find((x) => x.id === id);
                return `<li><div><strong>${esc(r ? r.name : id)}</strong></div><div class="esp-activity-right"><button type="button" class="ip-link" data-plan-keep="${esc(id)}">Undo</button></div></li>`;
              })
              .join('')}</ul>`
          : ''
      }
    </details>`;

  container.innerHTML = `${importCard(ccy)}${demoCard(state, ccy)}${thisMonth}${owner === 'ALL' || owner === settings.fund.owner ? fundCard(state, settings, year) : ''}${projection}${cycle}${ideaSection}${etfs}${settingsSection}
    <p class="ip-disclaimer">Estimates to plan with, not financial or tax advice. The PMI rules are rules of thumb from past cycles.</p>`;
}

/** A pending one-tap import: shows exactly what will be saved before anything is written. */
function importCard(ccy) {
  let raw = null;
  try {
    raw = sessionStorage.getItem('mymoney_pending_plan_import');
  } catch {
    raw = null;
  }
  if (!raw) return '';
  const data = parsePlanImport(raw);
  if (!data) return `<section class="card ip-import"><h2 class="card-title">The import link could not be read</h2><button type="button" class="btn btn-sm" data-plan-import="dismiss">Dismiss</button></section>`;
  const money = (v) => esc(formatCurrency(v, ccy));
  const total = data.holdings.reduce((t, h) => t + h.quantity * h.currentPrice, 0);
  const settings = Object.entries(data.people)
    .map(([who, p]) => `${esc(who)}: ${Object.entries(p).map(([k, v]) => `${esc(k)} ${esc(typeof v === 'number' ? whole(v) : v)}`).join(', ')}`)
    .join('<br>');
  return `<section class="card ip-import">
    <h2 class="card-title">Save these holdings?</h2>
    <p class="card-subtitle">Replaces ${esc(data.owner)}'s holdings at ${esc(data.platform)} with ${data.holdings.length} holdings worth ${money(total)}.</p>
    <ul class="esp-activity">${data.holdings
      .map((h) => `<li><div><strong>${esc(h.name)}</strong><span>${esc(h.accountType)} · ${esc(h.assetType)} · ${esc(whole(h.quantity))}</span></div><div class="esp-activity-right"><strong>${money(h.quantity * h.currentPrice)}</strong><span>cost ${money(h.quantity * h.avgCost)}</span></div></li>`)
      .join('')}</ul>
    ${settings ? `<p class="ip-note">Plan settings: ${settings}</p>` : ''}
    <div class="ip-import-actions">
      <button type="button" class="btn btn-primary" data-plan-import="save">Save</button>
      <button type="button" class="btn" data-plan-import="dismiss">Dismiss</button>
    </div>
  </section>`;
}

/** The example holdings from the app's first start; they are not real and can be removed in one tap. */
function demoCard(state, ccy) {
  const demo = (state.holdings || []).filter((h) => DEMO_HOLDING_IDS.includes(h.id));
  if (!demo.length) return '';
  const money = (v) => esc(formatCurrency(v, ccy));
  return `<section class="card ip-import">
    <h2 class="card-title">Remove the example holdings?</h2>
    <p class="card-subtitle">These came with the app and are not yours. The plan already leaves them out; removing them also clears them from the Nordnet tab and the overview.</p>
    <ul class="esp-activity">${demo
      .map((h) => `<li><div><strong>${esc(h.name)}</strong><span>${esc(h.platform)} · ${esc(h.owner)}</span></div><div class="esp-activity-right"><strong>${money(computeHoldingMetrics(h, ccy).marketValue)}</strong></div></li>`)
      .join('')}</ul>
    <div class="ip-import-actions"><button type="button" class="btn btn-primary" data-remove-demo>Remove ${demo.length} example holdings</button></div>
  </section>`;
}

/** Today's value and money put in, for the return chart. */
export function planSnapshot(state) {
  const rows = planHoldings(state.holdings || [], state.displayCurrency || 'DKK');
  return {
    date: new Date().toISOString().slice(0, 10),
    value: rows.reduce((t, r) => t + r.value, 0),
    cost: rows.reduce((t, r) => t + r.cost, 0),
  };
}
