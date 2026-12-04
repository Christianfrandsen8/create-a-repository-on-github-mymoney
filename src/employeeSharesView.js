import { formatCurrency, formatPercent } from './calculations.js';
import { salaryContribution, salaryFor } from './demantTransactions.js';
import {
  SECTION_7P_BASE_CAP_PCT,
  SECTION_7P_BROAD_CAP_PCT,
  analyzeHistory,
  breakEvenShareReturn,
  sellTiming,
  buildForwardPlan,
  computeEmployeePlanSummary,
  computeNormalInvestor,
  getDuePurchases,
  getMonthlyContribution,
  getNetCost,
  getNextPurchase,
  getShareTaxThreshold,
  historicalYears,
  normalizeEmployeePlan,
  returnVsShare,
  sellNowQuote,
} from './employeeShares.js';

/**
 * Transient UI state owned by main.js: busy flag and messages, the salary history
 * (database mode, null otherwise), the sell slider and the share price history.
 */
export const employeeUi = {
  busy: false,
  message: '',
  cloud: false,
  salaries: null,
  planShares: null,
  history: null,
  historyError: '',
  daily: null, // daily opening prices since 2000, for the break-even scatter plot
  chosenContribution: null, // break-even card: gross monthly contribution on the slider (null = today's)
  sellDemantPct: 0, // when-to-sell card: Demant's return over the year (slider)
  sellMarketPct: 7, // when-to-sell card: the market's return before tax (slider)
  dailyError: '',
};

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const fmtShares = (n, digits = 2) =>
  (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: digits });
const fmtPrice = (n) =>
  (Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtWhole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const fmtDate = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtMonth = (iso) =>
  iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }) : '';

/** A KPI amount: the number large, the currency small, so it fits a narrow box. */
function kpiMoney(v, ccy, { sign = false } = {}) {
  const n = Number(v) || 0;
  const prefix = sign ? (n > 0 ? '+' : n < 0 ? '−' : '') : n < 0 ? '−' : '';
  return `${prefix}${esc(fmtWhole(Math.abs(n)))}<small>${esc(ccy)}</small>`;
}

const SOURCE_LABELS = {
  auto: '<span class="esp-tag esp-tag-auto" title="Added at the opening price. Check the share count in EquatePlus.">Auto</span>',
  import: '',
  manual: '<span class="esp-tag">Manual</span>',
  stored: '',
};

function capNotice(sum) {
  if (sum.capStatus === 'needs-broad-plan') {
    return `<p class="esp-notice">You contribute ${esc(sum.contributionPct)}% of your salary. § 7 P allows up to ${SECTION_7P_BASE_CAP_PCT}% of annual salary, or up to ${SECTION_7P_BROAD_CAP_PCT}% when the plan is open to at least 80% of employees. If yours is the ${SECTION_7P_BROAD_CAP_PCT}% kind, tick the box below.</p>`;
  }
  if (sum.capStatus === 'above-broad-cap') {
    return `<p class="esp-notice">${esc(sum.contributionPct)}% is above the ${SECTION_7P_BROAD_CAP_PCT}% § 7 P limit. The part above the limit is normally taxed as ordinary salary.</p>`;
  }
  return '';
}

function thresholdsToText(table = {}) {
  return Object.keys(table)
    .sort()
    .map((y) => `${y}: ${table[y]}`)
    .join(', ');
}

/** The amount a purchase on `dateIso` puts into shares: salary history when loaded, else Plan settings. */
function contributionResolver(plan, uiState) {
  if (uiState.salaries && uiState.salaries.length) {
    return (dateIso) => {
      const row = salaryFor(uiState.salaries, dateIso);
      return row ? salaryContribution(row) : 0;
    };
  }
  return () => getMonthlyContribution(plan.settings);
}

// ---------- Trades waiting for approval (database mode) ----------

function pendingBox(pending = [], ccy) {
  if (!pending.length) return '';
  const cards = pending
    .map((t) => {
      const id = esc(t.id);
      const what = t.type === 'buy' ? 'Purchase' : 'Sale';
      const cur = esc(t.currency || ccy);
      return `
        <div class="esp-pending-item">
          <div class="esp-pending-head">
            <strong>${what} · ${esc(longDate(t.date))}</strong>
            <span>${esc(fmtPrice(t.price))} ${cur} a share</span>
          </div>
          <div class="esp-pending-fields">
            <label>Date<input type="date" id="pendDate-${id}" value="${esc(t.date)}" /></label>
            <label>Shares<input type="number" inputmode="decimal" step="any" min="0" id="pendShares-${id}" value="${esc(t.shares)}" /></label>
            <label>Amount (${cur})<input type="number" inputmode="decimal" step="any" min="0" id="pendAmount-${id}" value="${esc(t.amount)}" /></label>
          </div>
          <div class="esp-pending-actions">
            <button type="button" class="btn btn-primary esp-approve-btn" data-esp-approve="${id}">✓ Approve</button>
            <button type="button" class="btn btn-ghost" data-esp-reject="${id}">Reject</button>
          </div>
        </div>`;
    })
    .join('');
  return `
    <div class="esp-pending" role="region" aria-label="Trades to approve">
      <strong>${pending.length} new trade${pending.length > 1 ? 's' : ''} to approve</strong>
      <p>Added automatically at the opening price. Check the numbers against EquatePlus, correct them if needed, then tap Approve. It doesn't count until approved.</p>
      ${cards}
    </div>`;
}

// ---------- Salary history (database mode) ----------

function salaryHistoryCard(salaries, ccy) {
  const money = (v) => esc(formatCurrency(v, ccy));
  const today = new Date().toISOString().slice(0, 10);
  const current = salaryFor(salaries, today);
  const thisMonth = today.slice(0, 7);
  const items = [...salaries]
    .reverse()
    .map((r) => {
      const tag =
        r.validFrom.slice(0, 7) > thisMonth
          ? ' <span class="esp-tag">upcoming</span>'
          : current && r.id === current.id
            ? ' <span class="esp-tag">now</span>'
            : '';
      return `
        <li${current && r.id === current.id ? ' class="esp-salary-current"' : ''}>
          <div><strong>From ${esc(fmtMonth(r.validFrom))}</strong>${tag}<span>${money(r.grossSalary)} × ${esc(r.contributionPct)}%</span></div>
          <div class="esp-activity-right"><strong>${money(salaryContribution(r))}</strong><span>a month</span></div>
          <button type="button" class="icon-btn danger" data-delete-salary="${esc(r.id)}" aria-label="Delete the ${esc(fmtMonth(r.validFrom))} salary">×</button>
        </li>`;
    })
    .join('');
  const last = salaries[salaries.length - 1];
  const d = new Date();
  const monthNow = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  return `
    <section class="card" id="espSalaryCard">
      <h2 class="card-title">Salary history</h2>
      <p class="card-subtitle">Each month's purchase is the salary that applies that month × contribution %, in whole ${esc(ccy)}. Add a line whenever your salary changes; earlier months keep their own salary.</p>
      ${
        salaries.length
          ? `<ul class="esp-activity">${items}</ul>`
          : '<p class="esp-notice">No salary yet. Add your gross monthly salary and contribution % below: the automatic monthly purchase uses it.</p>'
      }
      <form id="espSalaryForm" class="modal-form esp-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="espSalaryFrom">From month</label>
            <input type="month" id="espSalaryFrom" required value="${esc(monthNow)}" />
          </div>
          <div class="form-field">
            <label for="espSalaryGross">Gross monthly salary</label>
            <input type="number" id="espSalaryGross" min="0" step="any" inputmode="decimal" required />
          </div>
          <div class="form-field">
            <label for="espSalaryPct">Contribution (% of salary)</label>
            <input type="number" id="espSalaryPct" min="0" max="100" step="any" inputmode="decimal" required value="${esc(last ? last.contributionPct : '')}" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Add salary change</button>
        </div>
      </form>
    </section>`;
}

// ---------- How the monthly purchase is added ----------

const ordinal = (n) => {
  const v = n % 100;
  return `${n}${v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
};

function longDate(iso) {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
  });
}

function monthlyLogicCard(plan, uiState, ccy) {
  const s = plan.settings;
  const cloud = Boolean(uiState.salaries);
  const whole = (v) => esc(formatCurrency(Math.round(v), ccy));
  const exact = (v) => esc(`${fmtPrice(v)} ${ccy}`);
  const day = Number(s.purchaseDay) || 8;
  const symbol = s.marketSymbol || 'DEMANT.CO';
  const marginal = Number(s.salaryMarginalTaxPct) || 0;

  const known = [...plan.purchases, ...(plan.pending || [])];
  const overdue = known.length ? getDuePurchases({ ...plan, purchases: known }, new Date()) : [];
  const target = overdue[0] ? overdue[0].date : getNextPurchase(s, new Date()).date;
  const moved = Number(String(target).slice(8, 10)) !== day;
  const lastBuy = [...plan.purchases].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();

  let salaryLine;
  let amount;
  if (cloud) {
    const salary = salaryFor(uiState.salaries, target);
    if (salary) {
      amount = salaryContribution(salary);
      const raw = (salary.grossSalary * salary.contributionPct) / 100;
      salaryLine = `Salary from <strong>${esc(fmtMonth(salary.validFrom))}</strong> in the salary history: ${whole(salary.grossSalary)} × ${esc(salary.contributionPct)}% = ${exact(raw)} → <strong>${whole(amount)}</strong>`;
    }
  } else if (Number(s.grossMonthlySalary) > 0 && Number(s.contributionPct) > 0) {
    amount = getMonthlyContribution(s);
    salaryLine = `Plan settings: ${whole(s.grossMonthlySalary)} × ${esc(s.contributionPct)}% = <strong>${exact(amount)}</strong>`;
  }
  if (!salaryLine) {
    amount = lastBuy ? Number(lastBuy.amount) : 0;
    salaryLine = lastBuy
      ? `No salary set for this month, so the last approved purchase is repeated: <strong>${whole(amount)}</strong> (${esc(longDate(lastBuy.date))})`
      : 'No salary set and no earlier purchase: nothing can be added until a salary is set.';
  }

  const pendingCount = (plan.pending || []).length;
  const example = [
    ['Purchase day', `<strong>${esc(longDate(target))}</strong>${moved ? ` (the ${ordinal(day)} is a weekend, so the next trading day)` : ''}${overdue[0] ? ' <span class="esp-tag">due, not added yet</span>' : ''}`],
    ['Amount', salaryLine],
    ['Shares', `${amount > 0 ? whole(amount) : 'Amount'} ÷ opening price of ${esc(symbol)} that morning, to 5 decimals`],
    ['Your real cost', amount > 0 ? `${whole(amount)} × (1 − ${esc(marginal)}% salary tax) = <strong>${exact(getNetCost(amount, marginal))}</strong>` : '—'],
    ['Then', cloud ? 'Added as <strong>waiting for approval</strong> until you approve it at the top' : 'Added to your purchases straight away'],
  ]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('');

  const steps = [
    `<strong>When.</strong> A purchase happens on the <strong>${ordinal(day)}</strong> of every month. If the exchange is closed that day (a weekend or a holiday), it happens on the <strong>next trading day</strong> instead: a Saturday or Sunday becomes the Monday. A month is <em>due</em> once its purchase day has passed and it is after the latest purchase. A month that already has a purchase, approved or waiting, is never added twice.`,
    cloud
      ? `<strong>Who checks.</strong> A scheduled job checks on the 8th–12th of each month at 09:23 UTC (10:23 Danish winter time, 11:23 summer time). The app checks too, whenever this tab is opened${s.autoPurchases ? '' : ' <em>(switched off in Plan settings)</em>'}. Both use the same rules and the same database function, so a month is only added once.`
      : `<strong>Who checks.</strong> The app checks whenever this tab is opened${s.autoPurchases ? '' : ' <em>(switched off in Plan settings)</em>'}.`,
    cloud
      ? `<strong>Amount.</strong> The salary that applies that month: the latest line in <strong>Salary history</strong> from that month or earlier. Amount = gross salary × contribution %, rounded to <strong>whole ${esc(ccy)}</strong>, as the plan pays it. With no salary for the month, the last approved purchase amount is repeated.`
      : '<strong>Amount.</strong> Gross salary × contribution % from Plan settings. If no salary is set, the last purchase amount is repeated.',
    `<strong>Price and shares.</strong> The <strong>opening price</strong> on the purchase day from Yahoo Finance (${esc(symbol)}). The first day that has an opening price is the purchase day, which is how a holiday moves it to the next trading day. Shares = amount ÷ opening price, to 5 decimals. If there is no price yet, nothing is added and the next check tries again.`,
    cloud
      ? `<strong>Approval.</strong> The purchase is added as <strong>waiting for approval</strong>${pendingCount ? ` (${pendingCount} waiting now)` : ''}. It does not count in shares held, cost, profit or tax until approved. Compare it with EquatePlus, correct the date, shares or amount if they differ, then <strong>Approve</strong>. <strong>Reject</strong> deletes it. Entering that month's real purchase yourself replaces it as well.`
      : '<strong>Correcting.</strong> Estimated purchases are marked Auto; delete them and add the real numbers if EquatePlus shows something different.',
    `<strong>Cost to you.</strong> It is paid from gross salary (§ 7 P), so what it really costs you is the amount minus the salary tax you save: amount × (1 − ${esc(marginal)}%).`,
  ];

  return `
    <section class="card esp-logic" id="espLogicCard">
      <details class="esp-details">
        <summary>How the monthly purchase is added</summary>
        <p class="esp-explain">The exact rules, and the ${overdue[0] ? 'due' : 'next'} purchase worked through with your numbers.</p>
        <dl class="esp-logic-example">${example}</dl>
        <ol class="esp-logic-steps">${steps.map((t) => `<li>${t}</li>`).join('')}</ol>
      </details>
    </section>`;
}

// ---------- Chart: total profit after tax over time ----------

function renderProfitChart(sum, ccy) {
  const pts = sum.series;
  if (pts.length < 2) {
    return '<p class="esp-empty">The chart appears after your first two purchases.</p>';
  }
  const W = 600;
  const H = 220;
  const t0 = Date.parse(pts[0].date);
  const t1 = Date.parse(pts[pts.length - 1].date) || t0 + 1;
  const span = Math.max(1, t1 - t0);
  const all = pts.flatMap((p) => [p.profit, p.realised]);
  const maxY = Math.max(0, ...all) * 1.1 || 1;
  const minY = Math.min(0, ...all) * 1.1;
  const x = (d) => ((Date.parse(d) - t0) / span) * W;
  const y = (v) => H - ((v - minY) / (maxY - minY)) * H;

  const profitLine = pts.map((p) => `${x(p.date).toFixed(1)},${y(p.profit).toFixed(1)}`).join(' ');
  // Realised profit only changes at a sale, so draw it as steps.
  let realisedLine = '';
  pts.forEach((p, i) => {
    const px = x(p.date).toFixed(1);
    if (i > 0) realisedLine += ` ${px},${y(pts[i - 1].realised).toFixed(1)}`;
    realisedLine += ` ${px},${y(p.realised).toFixed(1)}`;
  });
  const zero = y(0).toFixed(1);
  const area = `0,${zero} ${profitLine} ${W},${zero}`;
  const sales = sum.sales
    .map((s) => `<line x1="${x(s.date).toFixed(1)}" x2="${x(s.date).toFixed(1)}" y1="0" y2="${H}" class="esp-chart-sale" />`)
    .join('');
  const last = pts[pts.length - 1];

  return `
    <div class="esp-chart">
      <span class="esp-chart-max">${esc(formatCurrency(maxY / 1.1, ccy, { compact: true }))}</span>
      <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
        aria-label="Total profit after tax from ${esc(fmtDate(pts[0].date))} to today, now ${esc(formatCurrency(last.profit, ccy))}">
        <defs>
          <linearGradient id="espArea" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#7e9172" stop-opacity="0.3" />
            <stop offset="100%" stop-color="#7e9172" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        <line x1="0" x2="${W}" y1="${zero}" y2="${zero}" class="esp-chart-zero" />
        ${sales}
        <polygon points="${area}" fill="url(#espArea)" />
        <polyline points="${realisedLine.trim()}" class="esp-chart-realised" />
        <polyline points="${profitLine}" class="esp-chart-value" />
      </svg>
      <div class="esp-chart-axis"><span>${esc(fmtDate(pts[0].date))}</span><span>Today</span></div>
    </div>
    <div class="esp-legend">
      <span><i class="esp-swatch esp-swatch-value"></i>Total profit ${esc(formatCurrency(last.profit, ccy, { showSign: true }))}</span>
      <span><i class="esp-swatch esp-swatch-realised"></i>Realised ${esc(formatCurrency(last.realised, ccy, { showSign: true }))}</span>
      ${sum.saleCount ? '<span><i class="esp-swatch esp-swatch-sale"></i>Sale</span>' : ''}
    </div>`;
}

// ---------- When would the plan stop paying off? ----------

/** This month's contribution: salary history, else Plan Settings, else the last purchase. */
function currentContribution(plan, uiState) {
  const today = new Date().toISOString().slice(0, 10);
  if (uiState.salaries) {
    const salary = salaryFor(uiState.salaries, today);
    if (salary) return salaryContribution(salary);
  }
  const fromSettings = getMonthlyContribution(plan.settings);
  if (fromSettings > 0) return Math.round(fromSettings);
  const last = [...plan.purchases].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop();
  return last ? Number(last.amount) || 0 : 0;
}

const pctText = (v, digits = 1) =>
  `${v > 0.05 ? '+' : v < -0.05 ? '−' : ''}${Math.abs(v).toFixed(digits)}%`;

/**
 * Scatter plot: one dot per calendar year of purchases replayed on Demant's real prices.
 * x = Demant's price change on that year's purchases, y = your yearly return after tax.
 * The dashed line is the same calculation for any return; the horizontal line is the benchmark,
 * and the shaded area is where the return falls short of it.
 */
function breakEvenScatter(opts, be, years, bench = BENCHMARK_PCT) {
  const W = 600;
  const H = 380;
  const pad = { l: 100, r: 16, t: 30, b: 58 }; // room for the y-axis title next to phone-size ticks
  const xsData = years.map((y) => y.shareReturnPct);
  const ysData = years.map((y) => y.yourReturnPct);
  const lo = (v) => Math.floor(v / 10) * 10;
  const hi = (v) => Math.ceil(v / 10) * 10;
  const xMin = lo(Math.min(-40, be ?? 0, ...xsData) - 2);
  const xMax = hi(Math.max(30, ...xsData) + 2);
  const curve = [];
  for (let r = xMin; r <= xMax; r += 1) curve.push([r, returnVsShare({ ...opts, shareReturnPct: r }).annualReturnPct]);
  const yAll = [...ysData, ...curve.map((c) => c[1]), 0, bench];
  const yMin = lo(Math.min(...yAll) - 2);
  const yMax = hi(Math.max(...yAll) + 2);
  const x = (v) => pad.l + ((v - xMin) / (xMax - xMin)) * (W - pad.l - pad.r);
  const y = (v) => pad.t + (1 - (v - yMin) / (yMax - yMin)) * (H - pad.t - pad.b);
  const step = (span) => (span > 120 ? 40 : span > 60 ? 20 : 10);
  const ticks = (a, b) => {
    const st = step(b - a);
    const out = [];
    for (let t = Math.ceil(a / st) * st; t <= b; t += st) out.push(t);
    return out;
  };
  const xT = ticks(xMin, xMax);
  const yT = ticks(yMin, yMax);
  const losing = years.filter((d) => d.yourReturnPct < bench);
  const extremes = new Set([
    ...losing.map((d) => d.year),
    years.length ? years[years.length - 1].year : null,
    years.length ? years.reduce((a, b) => (b.shareReturnPct > a.shareReturnPct ? b : a)).year : null,
    years.length ? years.reduce((a, b) => (b.shareReturnPct < a.shareReturnPct ? b : a)).year : null,
  ]);
  // Year labels go right of the dot; one that would collide with a label already placed goes left.
  const placed = [];
  const labelFor = (d, cls, cx, cy) => {
    const w = 50;
    const h = 22;
    const hits = (x0) => placed.some((b) => x0 < b.x + w && b.x < x0 + w && Math.abs(b.y - cy) < h);
    let anchor = 'start';
    let lx = cx + 8;
    if (hits(lx)) {
      anchor = 'end';
      lx = cx - 8;
      placed.push({ x: lx - w, y: cy });
    } else placed.push({ x: lx, y: cy });
    return `<text x="${lx.toFixed(1)}" y="${(cy + 4).toFixed(1)}" class="esp-sc-label ${cls}" text-anchor="${anchor}">${d.year}</text>`;
  };
  const dots = years
    .map((d) => {
      const cls = d.yourReturnPct < bench ? 'neg' : 'pos';
      const cx = x(d.shareReturnPct).toFixed(1);
      const cy = y(d.yourReturnPct).toFixed(1);
      const label = extremes.has(d.year) ? labelFor(d, cls, Number(cx), Number(cy)) : '';
      return `<circle cx="${cx}" cy="${cy}" r="6" class="esp-sc-dot ${cls}"><title>${d.year}: Demant ${pctText(d.shareReturnPct)}, return on net cost ${pctText(d.yourReturnPct)}</title></circle>${label}`;
    })
    .join('');
  const beX = be !== null && be > xMin && be < xMax ? x(be) : null;
  return `
    <div class="esp-scatter">
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Scatter plot: each dot is a year of purchases; Demant's return on them against your return on net cost. Benchmark ${pctText(bench, 0)}, reached at a Demant return of ${be === null ? 'none' : pctText(be)}.">
        ${beX !== null ? `<rect x="${pad.l}" y="${pad.t}" width="${(beX - pad.l).toFixed(1)}" height="${H - pad.t - pad.b}" class="esp-be-loss" />` : ''}
        ${xT.map((t) => `<line x1="${x(t).toFixed(1)}" x2="${x(t).toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}" class="esp-sc-grid" /><text x="${x(t).toFixed(1)}" y="${H - pad.b + 22}" class="esp-sc-tick" text-anchor="middle">${pctText(t, 0)}</text>`).join('')}
        ${yT.map((t) => `<line x1="${pad.l}" x2="${W - pad.r}" y1="${y(t).toFixed(1)}" y2="${y(t).toFixed(1)}" class="${t === 0 ? 'esp-sc-zero' : 'esp-sc-grid'}" /><text x="${pad.l - 8}" y="${(y(t) + 5).toFixed(1)}" class="esp-sc-tick" text-anchor="end">${pctText(t, 0)}</text>`).join('')}
        <line x1="${pad.l}" x2="${W - pad.r}" y1="${y(bench).toFixed(1)}" y2="${y(bench).toFixed(1)}" class="esp-sc-bench" />
        <text x="${W - pad.r - 4}" y="${(y(bench) - 7).toFixed(1)}" class="esp-sc-benchlabel" text-anchor="end">Benchmark ${pctText(bench, 0)} after tax</text>
        <polyline points="${curve.map(([r, v]) => `${x(r).toFixed(1)},${y(v).toFixed(1)}`).join(' ')}" class="esp-sc-curve" />
        ${beX !== null ? `<line x1="${beX.toFixed(1)}" x2="${beX.toFixed(1)}" y1="${pad.t}" y2="${H - pad.b}" class="esp-be-mark" /><text x="${beX.toFixed(1)}" y="${pad.t - 7}" class="esp-sc-be" text-anchor="middle">Break-even ${pctText(be)}</text>` : ''}
        ${dots}
        <text x="${((pad.l + W - pad.r) / 2).toFixed(1)}" y="${H - 6}" class="esp-sc-axis" text-anchor="middle">Demant's return on the year's purchases, held 1 year</text>
        <text transform="translate(20 ${((pad.t + H - pad.b) / 2).toFixed(1)}) rotate(-90)" class="esp-sc-axis" text-anchor="middle">Return on net cost, after tax</text>
      </svg>
    </div>
    <div class="esp-legend">
      <span><i class="esp-dot pos"></i>A year above the benchmark</span>
      <span><i class="esp-dot neg"></i>A year below the benchmark</span>
      <span><i class="esp-swatch esp-swatch-cost"></i>Any other Demant return</span>
      <span><i class="esp-swatch esp-swatch-bench"></i>Benchmark ${pctText(bench, 0)} a year after tax</span>
    </div>`;
}

/** Return on net cost after tax to compare with: what the money should make elsewhere, after that investment's own tax. */
const BENCHMARK_PCT = 5;
const CONTRIBUTION_MIN = 1000;
const CONTRIBUTION_STEP = 100;

/**
 * Everything the break-even card and its plot are worked out from; null without a salary.
 * The rule: every purchase is held exactly one year and then sold.
 */
function breakEvenSetup(plan, uiState) {
  const s = plan.settings;
  const current = currentContribution(plan, uiState);
  if (!(current > 0)) return null;
  const max = Math.max(20000, Math.ceil((current * 2) / 1000) * 1000);
  const picked = Number(uiState.chosenContribution);
  // The slider moves in steps of 100; a step next to today's amount means today's amount.
  const near = picked > 0 && Math.abs(picked - current) < CONTRIBUTION_STEP / 2;
  const contribution = picked > 0 && !near ? Math.min(max, Math.max(CONTRIBUTION_MIN, picked)) : current;
  const opts = {
    contribution,
    holdYears: 1,
    salaryTaxPct: Number(s.salaryMarginalTaxPct) || 0,
    lowPct: Number(s.shareTaxLowPct) || 0,
    highPct: Number(s.shareTaxHighPct) || 0,
    threshold: getShareTaxThreshold(new Date().getFullYear(), s), // today's tax scheme, used for every year
  };
  return {
    contribution,
    married: Boolean(s.marriedDoubleThreshold),
    current,
    max,
    opts,
    be: breakEvenShareReturn(opts, BENCHMARK_PCT), // where the return on net cost reaches the benchmark
    salaryBe: breakEvenShareReturn(opts), // where it is 0 %: the same as taking the salary
    years: historicalYears(uiState.daily, { ...opts, purchaseDay: Number(s.purchaseDay) || 8 }),
  };
}

/** The calculation step by step for the chosen contribution, and how to read the plot. */
function breakEvenLogic(setup, ccy) {
  const { opts, be, salaryBe, contribution, years, married } = setup;
  const losing = years.filter((d) => d.yourReturnPct < BENCHMARK_PCT);
  const whole = (v) => esc(formatCurrency(Math.round(v), ccy));
  const res = returnVsShare({ ...opts, shareReturnPct: 0 }); // the sale equals the purchase
  const salaryYear = 12 * res.netCost;
  const lowPart = Math.min(res.yearlySale, opts.threshold);
  const highPart = Math.max(0, res.yearlySale - opts.threshold);
  const kept = res.yearlySale - res.tax;
  const pct = ((kept - salaryYear) / salaryYear) * 100;
  const taxLine = highPart > 0
    ? `${whole(lowPart)} × ${esc(opts.lowPct)}% + ${whole(highPart)} × ${esc(opts.highPct)}% = <strong>${whole(res.tax)}</strong>`
    : `${whole(lowPart)} × ${esc(opts.lowPct)}% = <strong>${whole(res.tax)}</strong>`;
  const rows = [
    ['1. Net cost', `${whole(contribution)} × (1 − ${esc(opts.salaryTaxPct)}% salary tax) × 12 = <strong>${whole(salaryYear)}</strong> a year`],
    ['2. Sold a year later', `12 × ${whole(res.saleValue)} = <strong>${whole(res.yearlySale)}</strong>, all share income (§ 7 P)`],
    ['3. Share tax', taxLine],
    ['4. Kept', `${whole(res.yearlySale)} − ${whole(res.tax)} = <strong>${whole(kept)}</strong>`],
    ['5. Return', `(${whole(kept)} − ${whole(salaryYear)}) ÷ ${whole(salaryYear)} = <strong class="${pct >= 0 ? 'pos' : 'neg'}">${esc(pctText(pct))}</strong>, the y-axis`],
  ]
    .map(([k, v]) => `<tr><th scope="row">${k}</th><td>${v}</td></tr>`)
    .join('');
  const scheme = `<li><strong>Today's tax scheme for every year:</strong> what you would get under the current rules (${esc(opts.salaryTaxPct)}% salary tax, ${esc(opts.lowPct)}% / ${esc(opts.highPct)}% share tax, threshold ${whole(opts.threshold)}${married ? ', married' : ''}; change in Settings), and today's contribution. Opening prices, no fees, no other share income. Demant pays no dividend.</li>`;
  const notes = `<li><strong>Each purchase is held one year</strong>, then sold. Return on net cost is worked out as for your real Demant shares.</li>
        <li><strong>Break-even ${be === null ? 'none' : esc(pctText(be))}:</strong> where the return reaches the ${esc(pctText(BENCHMARK_PCT, 0))} benchmark after tax. Below it (red) you do worse; the salary alone is matched at ${salaryBe === null ? 'no return' : esc(pctText(salaryBe))}. A bigger contribution shrinks the margin.</li>
        <li><strong>Each dot</strong> is a year: monthly investments throughout that year, each sold 1 year later, at Demant's real prices.
          ${years.length ? `Below the benchmark in <strong>${losing.length} of ${years.length} years</strong>${losing.length ? ` (${losing.map((d) => d.year).join(', ')})` : ''}.` : ''}</li>
        ${scheme}`;
  return `
    <div class="esp-be-logic">
      <h3 class="esp-be-logic-title">How it is calculated: ${whole(contribution)} a month, Demant's price unchanged</h3>
      <div class="table-wrap"><table class="esp-logic-example"><tbody>${rows}</tbody></table></div>
      <ol class="esp-logic-steps">
        ${notes}
      </ol>
    </div>`;
}

/** The scatter plot and the calculation for the chosen contribution: redrawn while the slider moves. */
function breakEvenPlot(setup, ccy) {
  const { opts, be, years } = setup;
  const whole = (v) => esc(formatCurrency(Math.round(v), ccy));
  return `
    ${breakEvenScatter(opts, be, years)}
    ${breakEvenLogic(setup, ccy)}
      ${
        years.length
          ? `<details class="esp-details">
              <summary>Year by year</summary>
              <div class="table-wrap"><table class="nordnet-table esp-be-table">
                <thead><tr><th>Bought in</th><th class="num">Demant on the purchases</th><th class="num">Return on net cost</th><th class="num">Gain for the year</th></tr></thead>
                <tbody>${[...years].reverse().map((d) => {
                  const sign = d.yourReturnPct < BENCHMARK_PCT ? 'neg' : 'pos';
                  return `<tr${d.yourReturnPct < BENCHMARK_PCT ? ' class="esp-be-row"' : ''}><td>${d.year}<span class="esp-be-sold"> → sold ${d.soldIn}</span></td>
                    <td class="num">${esc(pctText(d.shareReturnPct))}</td>
                    <td class="num ${sign}">${esc(pctText(d.yourReturnPct))}</td>
                    <td class="num ${d.gain >= 0 ? 'pos' : 'neg'}">${d.gain >= 0 ? '+' : '−'}${whole(Math.abs(d.gain))}</td></tr>`;
                }).join('')}</tbody>
              </table></div>
            </details>`
          : ''
      }`;
}

/** Slider label: the amount, and what you contribute today when it differs. */
export function contributionLabel(amount, current, ccy = 'DKK') {
  const text = esc(formatCurrency(Math.round(amount), ccy));
  return Math.round(amount) === Math.round(current) ? `${text} <span class="esp-be-now">today</span>` : `${text} <span class="esp-be-now">today ${esc(formatCurrency(Math.round(current), ccy))}</span>`;
}

/** Called by main.js while either slider moves. */
export function renderBreakEvenPlot(employeePlan, uiState = employeeUi) {
  const plan = normalizeEmployeePlan(employeePlan);
  const setup = breakEvenSetup(plan, uiState);
  return setup ? breakEvenPlot(setup, plan.settings.currency || 'DKK') : '';
}

/** How bad Demant can do before the plan gives less than taking the money as salary. */
function renderBreakEvenCard(plan, uiState, ccy) {
  const head = `<h2 class="card-title">How bad can Demant get?</h2>`;
  const setup = breakEvenSetup(plan, uiState);
  if (!setup) {
    return `<section class="card" id="espBreakEvenCard">${head}<p class="esp-empty">Add your salary to see this.</p></section>`;
  }
  const { years, contribution, current, max } = setup;

  return `
    <section class="card" id="espBreakEvenCard">
      ${head}
      ${
        years.length
          ? ''
          : `<p class="esp-be-history">${uiState.dailyError ? `Couldn't load Demant's price history (${esc(uiState.dailyError)}).` : "Loading Demant's price history since 2000…"}</p>`
      }
      <div class="esp-be-choose">
        <label for="espChosenContribution">Gross contribution a month</label>
        <input type="range" id="espChosenContribution" min="${CONTRIBUTION_MIN}" max="${max}" step="${CONTRIBUTION_STEP}" value="${contribution}" data-current="${current}" />
        <output id="espChosenLabel" for="espChosenContribution">${contributionLabel(contribution, current, ccy)}</output>
      </div>
      <div id="espBePlot">${breakEvenPlot(setup, ccy)}</div>
    </section>`;
}

// ---------- When to sell: immediately or after a year ----------

/** Slider label for a yearly return. */
export function sellPctLabel(v) {
  return `${pctText(v, Number.isInteger(v) ? 0 : 1)} a year`;
}

function sellTimingFor(plan, uiState) {
  const s = plan.settings;
  const contribution = currentContribution(plan, uiState);
  if (!(contribution > 0)) return null;
  return {
    contribution,
    t: sellTiming({
      contribution,
      salaryTaxPct: Number(s.salaryMarginalTaxPct) || 0,
      lowPct: Number(s.shareTaxLowPct) || 0,
      highPct: Number(s.shareTaxHighPct) || 0,
      threshold: getShareTaxThreshold(new Date().getFullYear(), s),
      demantPct: Number(uiState.sellDemantPct) || 0,
      marketPct: Number(uiState.sellMarketPct) || 0,
    }),
  };
}

/** The bars and the numbers behind them; redrawn while the sliders move. */
export function renderSellTiming(employeePlan, uiState = employeeUi) {
  const plan = normalizeEmployeePlan(employeePlan);
  const ccy = plan.settings.currency || 'DKK';
  const data = sellTimingFor(plan, uiState);
  if (!data) return '';
  const { contribution, t } = data;
  const whole = (v) => esc(formatCurrency(Math.round(v), ccy));
  const top = Math.max(t.hold.end, t.now.end, 1);
  const holdWins = t.hold.end > t.now.end;
  const diff = Math.abs(t.hold.end - t.now.end);
  const bar = (label, end, pct, win) => `
    <div class="esp-st-row">
      <div class="esp-st-head"><span>${label}</span><strong>${whole(end)} <span class="${pct >= 0 ? 'pos' : 'neg'}">${esc(pctText(pct))}</span></strong></div>
      <div class="esp-st-track"><div class="esp-st-bar${win ? ' win' : ''}" style="width:${((Math.max(0, end) / top) * 100).toFixed(1)}%"></div></div>
    </div>`;
  const be = t.breakEvenDemantPct;
  return `
    <div class="esp-st-bars">
      ${bar('Hold Demant 1 year', t.hold.end, t.hold.pct, holdWins)}
      ${bar('Sell immediately, invest in the market', t.now.end, t.now.pct, !holdWins)}
    </div>
    <p class="esp-st-verdict"><strong>${holdWins ? 'Holding' : 'Selling immediately'} wins by ${whole(diff)}.</strong>
      Holding wins when Demant returns more than <strong>${be === null ? '—' : esc(pctText(be))}</strong> while the market returns ${esc(pctText(Number(uiState.sellMarketPct) || 0))}.</p>
    <ol class="esp-logic-steps">
      <li><strong>Hold:</strong> 12 × ${whole(contribution)} = ${whole(t.now.sale)} becomes ${whole(t.hold.sale)} after a year; share tax ${whole(t.hold.tax)}; kept <strong>${whole(t.hold.end)}</strong>.</li>
      <li><strong>Sell immediately:</strong> ${whole(t.now.sale)} − share tax ${whole(t.now.tax)} = ${whole(t.now.kept)}, invested for the year: gain ${whole(t.now.gain)} − tax ${whole(t.now.gainTax)} on it (share income on top of the Demant sales); kept <strong>${whole(t.now.end)}</strong>.</li>
      <li><strong>Why:</strong> holding puts the whole ${whole(t.now.sale)} to work in Demant; selling first leaves ${whole(t.now.kept)} to invest. Both gains are taxed as share income, so Demant only needs about ${t.now.sale > 0 ? esc(Math.round((t.now.kept / t.now.sale) * 100)) : '—'}% of the market's return to keep up, but carries one company's risk.</li>
      <li>Percentages are on your net cost of ${whole(t.yearCost)} a year, under today's tax scheme. No fees; check that the plan lets you sell immediately.</li>
    </ol>`;
}

function renderSellTimingCard(plan, uiState, ccy) {
  if (!sellTimingFor(plan, uiState)) return '';
  const d = Number(uiState.sellDemantPct) || 0;
  const m = Number(uiState.sellMarketPct) || 0;
  return `
    <section class="card" id="espSellTimingCard">
      <h2 class="card-title">When to sell: immediately or after a year?</h2>
      <div class="esp-be-choose">
        <label for="espSellDemant">Demant over the year</label>
        <input type="range" id="espSellDemant" min="-50" max="60" step="1" value="${d}" />
        <output id="espSellDemantLabel" for="espSellDemant">${esc(sellPctLabel(d))}</output>
      </div>
      <div class="esp-be-choose">
        <label for="espSellMarket">Market before tax</label>
        <input type="range" id="espSellMarket" min="-20" max="20" step="0.5" value="${m}" />
        <output id="espSellMarketLabel" for="espSellMarket">${esc(sellPctLabel(m))}</output>
      </div>
      <div id="espSellBody">${renderSellTiming(plan, uiState)}</div>
    </section>`;
}

// ---------- The share over 5 years: peaks and trend ----------

function renderHistoryCard(sum, uiState, s) {
  const symbol = s.marketSymbol || 'DEMANT.CO';
  const points = uiState.history;
  const head = `<h2 class="card-title">${esc(s.companyName || 'The share')} over 5 years</h2>
    <p class="card-subtitle">Weekly closing price of ${esc(symbol)} with its peaks and trend, and when you bought and sold.</p>`;
  if (!points || points.length < 30) {
    const note = uiState.historyError
      ? `Couldn't load the price history (${esc(uiState.historyError)}). Tap ↻ at the top to try again.`
      : 'Loading the price history…';
    return `<section class="card">${head}<p class="esp-empty">${note}</p></section>`;
  }
  const a = analyzeHistory(points);
  const ccy = sum.currency;
  const W = 600;
  const H = 220;
  const t0 = Date.parse(points[0].date);
  const t1 = Date.parse(points[points.length - 1].date);
  const span = Math.max(1, t1 - t0);
  const vals = [...points.map((p) => p.close), ...a.trend];
  const lo = Math.min(...vals) * 0.92;
  const hi = Math.max(...vals) * 1.05;
  const xPct = (d) => ((Date.parse(d) - t0) / span) * 100;
  const yPct = (v) => (1 - (v - lo) / (hi - lo)) * 100;
  const line = (arr) =>
    arr
      .map((v, i) => (v == null ? null : `${((xPct(points[i].date) / 100) * W).toFixed(1)},${((yPct(v) / 100) * H).toFixed(1)}`))
      .filter(Boolean)
      .join(' ');
  const inRange = (d) => Date.parse(d) >= t0 && Date.parse(d) <= t1;
  const dot = (d, v, cls, title) =>
    `<i class="esp-hdot ${cls}" style="left:${xPct(d).toFixed(2)}%;top:${yPct(v).toFixed(2)}%" title="${esc(title)}"></i>`;
  const buys = sum.purchases
    .filter((p) => inRange(p.date) && p.price > 0)
    .map((p) => dot(p.date, p.price, 'esp-hdot-buy', `Bought ${fmtDate(p.date)} at ${fmtPrice(p.price)}`))
    .join('');
  const sells = sum.sales
    .filter((x) => inRange(x.date) && x.price > 0)
    .map((x) => dot(x.date, x.price, 'esp-hdot-sell', `Sold ${fmtDate(x.date)} at ${fmtPrice(x.price)}`))
    .join('');
  const peaks = a.peaks
    .map((p) => dot(p.date, p.close, 'esp-hdot-peak', `Peak ${fmtDate(p.date)}: ${fmtPrice(p.close)}`))
    .join('');
  const now = sum.currentPrice || a.current;
  const vsHigh = (now / a.high.close - 1) * 100;

  return `
    <section class="card">
      ${head}
      <div class="esp-chart esp-history">
        <span class="esp-chart-max">${esc(fmtWhole(hi / 1.05))} ${esc(ccy)}</span>
        <svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img"
          aria-label="${esc(symbol)} weekly closing price from ${esc(fmtDate(points[0].date))} to ${esc(fmtDate(points[points.length - 1].date))}">
          <polyline points="${line(a.trend)}" class="esp-hline-trend" />
          <polyline points="${line(a.ma)}" class="esp-hline-ma" />
          <polyline points="${line(points.map((p) => p.close))}" class="esp-hline-price" />
        </svg>
        <div class="esp-hdots" aria-hidden="true">${buys}${sells}${peaks}</div>
        <div class="esp-chart-axis"><span>${esc(fmtMonth(points[0].date))}</span><span>${esc(fmtMonth(points[points.length - 1].date))}</span></div>
      </div>
      <div class="esp-legend">
        <span><i class="esp-swatch esp-swatch-value"></i>Price</span>
        <span><i class="esp-swatch esp-swatch-ma"></i>6-month average</span>
        <span><i class="esp-swatch esp-swatch-trend"></i>Trend</span>
        <span><i class="esp-key esp-key-peak"></i>Peak</span>
        <span><i class="esp-key esp-key-buy"></i>Your buys</span>
        ${sum.saleCount ? '<span><i class="esp-key esp-key-sell"></i>Your sales</span>' : ''}
      </div>
      <ul class="esp-stats">
        <li><span>Now</span><strong>${esc(fmtPrice(now))} ${esc(ccy)}</strong></li>
        <li><span>5-year high, ${esc(fmtDate(a.high.date))}</span><strong>${esc(fmtPrice(a.high.close))} <em class="${vsHigh >= 0 ? 'pos' : 'neg'}">${esc(formatPercent(vsHigh))}</em></strong></li>
        <li><span>5-year low, ${esc(fmtDate(a.low.date))}</span><strong>${esc(fmtPrice(a.low.close))}</strong></li>
        <li><span>Trend over 5 years</span><strong>${esc(formatPercent(a.trendPctPerYear))} a year</strong></li>
        <li><span>Price vs. trend line</span><strong class="${a.vsTrendPct >= 0 ? 'pos' : 'neg'}">${esc(formatPercent(a.vsTrendPct))}</strong></li>
      </ul>
      ${
        a.peaks.length
          ? `<p class="esp-subhead">Peaks</p>
             <p class="esp-peaks">${a.peaks.map((p) => `<span>${esc(fmtMonth(p.date))}: <strong>${esc(fmtWhole(p.close))}</strong></span>`).join('')}</p>`
          : ''
      }
      <p class="esp-fine">A peak is the highest weekly close within three months on either side. The trend is a straight line through the log price. Past prices don't say where the share goes next.</p>
    </section>`;
}

// ---------- Price per share: what you paid vs what it cost you vs what it's worth ----------

function renderCostBars(sum, ccy) {
  if (!(sum.sharesHeld > 0)) return '<p class="esp-empty">No shares held right now.</p>';
  const real = sum.avgNetCost;
  const paid = sum.avgBuyPrice;
  const now = sum.currentPrice;
  const saved = Math.max(0, paid - real);
  const gain = now - real;
  // Leave headroom above the tallest bar for its price label.
  const top = (Math.max(paid, now, real) || 1) * 1.2;
  const h = (v) => `${Math.max(0, (v / top) * 100).toFixed(2)}%`;
  const price = (v) => `${esc(fmtPrice(v))} ${esc(ccy)}`;
  const multiple = real > 0 ? now / real : 0;

  // Segments are listed top to bottom; every height is on the same scale.
  const bar = (total, segments) => `
    <div class="esp-bar">
      <strong class="esp-bar-total">${price(total)}</strong>
      ${segments
        .filter((sg) => sg.value > 0)
        .map((sg, i) => `<i class="esp-seg esp-seg-${sg.key}${i === 0 ? ' esp-seg-top' : ''}" style="height:${h(sg.value)}"></i>`)
        .join('')}
    </div>`;

  return `
    <div class="esp-bars" role="img" aria-label="Per share: you paid ${price(paid)} in EquatePlus, your real cost was ${price(real)}, and a share is worth ${price(now)} now">
      <div class="esp-bars-plot">
        ${bar(real, [{ key: 'real', value: real }])}
        ${bar(paid, [{ key: 'saved', value: saved }, { key: 'real', value: real }])}
        ${bar(now, gain >= 0 ? [{ key: 'gain', value: gain }, { key: 'real', value: real }] : [{ key: 'real', value: now }])}
      </div>
      <div class="esp-bars-titles">
        <span>Your real cost</span>
        <span>Price paid in EquatePlus</span>
        <span>Worth now</span>
      </div>
    </div>
    <ul class="esp-stats">
      <li><span><i class="esp-key esp-seg-real"></i>Your real cost per share</span><strong>${price(real)}</strong></li>
      <li><span><i class="esp-key esp-seg-saved"></i>Salary tax you saved per share</span><strong>${price(saved)}</strong></li>
      <li><span><i class="esp-key esp-seg-gain"></i>Gain per share before share tax</span><strong class="${gain >= 0 ? 'pos' : 'neg'}">${gain >= 0 ? '+' : '−'}${price(Math.abs(gain))}</strong></li>
    </ul>
    <p class="esp-explain">
      EquatePlus paid ${price(paid)} per share on average. The money came from your gross salary, so you skipped
      ${esc(sum.salaryTaxPct)}% salary tax on it: each share really cost you ${price(real)}. Today a share is worth
      ${price(now)}, which is <strong>${esc(multiple.toFixed(2))}×</strong> your real cost. Profit and return are
      measured against your real cost.
    </p>`;
}

// ---------- When to sell, with purchases that keep coming ----------

export function renderSellQuote(plan, shares, today = new Date()) {
  const sum = computeEmployeePlanSummary(plan, { today });
  const ccy = sum.currency;
  const q = sellNowQuote(plan, shares, { today, summary: sum });
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const s = normalizeEmployeePlan(plan).settings;
  const rateLine =
    q.highPart > 0 && q.lowPart > 0
      ? `${money(q.lowPart)} at ${esc(s.shareTaxLowPct)}%, ${money(q.highPart)} at ${esc(s.shareTaxHighPct)}%`
      : q.value > 0
        ? `all at ${esc(q.highPart > 0 ? s.shareTaxHighPct : s.shareTaxLowPct)}%`
        : '—';
  return `
    <ul class="esp-stats">
      <li><span>Sale value</span><strong>${money(q.value)}</strong></li>
      <li><span>Share tax (${rateLine})</span><strong class="neg">−${money(q.tax)}</strong></li>
      <li class="esp-stats-total"><span>Cash to you after tax</span><strong>${money(q.net)}</strong></li>
      <li><span>Profit on these shares</span><strong class="${q.profit >= 0 ? 'pos' : 'neg'}">${money(q.profit, { showSign: true })}</strong></li>
    </ul>`;
}

function renderSellCard(plan, sum, uiState) {
  const ccy = sum.currency;
  const s = plan.settings;
  if (!(sum.sharesHeld > 0) || !(sum.currentPrice > 0)) {
    return '<p class="esp-empty">The planner needs shares and a current price.</p>';
  }
  const f = buildForwardPlan(plan, { summary: sum, contributionFor: contributionResolver(plan, uiState) });
  const money = (v, o) => esc(formatCurrency(v, ccy, o));
  const year = f.rows[0].year;
  const lowRoomShares = f.price > 0 ? f.thisYearRoom / f.price : 0;
  const lastThresholdYear = Object.keys(s.shareTaxThresholds || {}).sort().pop() || String(year);

  const thisYearAdvice =
    f.thisYearRoom > 0
      ? `In ${year} you still have ${money(f.thisYearRoom)} at ${f.lowPct}%: selling about <strong>${esc(fmtWhole(Math.min(lowRoomShares, sum.sharesHeld)))} shares</strong> before New Year uses it.`
      : `${year}'s ${f.lowPct}% room is used, so anything more you sell this year is taxed at ${f.highPct}%: the same rate those extra shares would get in a later year.`;

  const flowAdvice =
    f.yearlyExcess > 0
      ? `Your monthly purchases add about <strong>${money(f.yearlyBuy)}</strong> of shares a year, more than the ${money(f.yearlyThreshold)} you can sell each year at ${f.lowPct}%. About <strong>${money(f.yearlyExcess)} a year</strong> will be taxed at ${f.highPct}% whenever it is sold, so for that part, selling now or later is a question of the share price, not of tax.`
      : `Your monthly purchases add about ${money(f.yearlyBuy)} of shares a year, less than the ${money(f.yearlyThreshold)} you can sell each year at ${f.lowPct}%, so everything you buy can be sold at the low rate.`;

  const rows = f.rows
    .map(
      (r) => `
        <li>
          <div><strong>${r.year}</strong><span>${r.purchases ? `+${esc(fmtWhole(r.boughtShares))} bought` : 'no buys left'}</span></div>
          <div class="esp-activity-right"><strong>${r.sellShares >= 0.5 ? `−${esc(fmtWhole(r.sellShares))} sold` : 'none sold'}</strong><span>${r.sellShares >= 0.5 ? `tax ${money(r.tax)}` : 'no 27% room left'}</span></div>
          <div class="esp-activity-right"><strong>${esc(fmtWhole(r.holdingShares))} left</strong><span>${money(r.holdingValue)}</span></div>
        </li>`
    )
    .join('');

  const held = sum.sharesHeld;
  const start = Math.min(held, Math.max(0, uiState.planShares ?? 0));
  const assumption = uiState.salaries
    ? 'your salary history'
    : `${esc(fmtWhole(s.grossMonthlySalary))} ${esc(ccy)} × ${esc(s.contributionPct)}% a month`;

  return `
    <p class="esp-advice">Sell up to the threshold every year: that part is taxed at ${f.lowPct}% instead of ${f.highPct}%. ${thisYearAdvice}</p>
    <p class="esp-explain">${flowAdvice}</p>

    <p class="esp-subhead">Year by year if you sell up to the threshold</p>
    <ul class="esp-activity esp-plan">${rows}</ul>
    <p class="esp-fine">Assumes purchases continue with ${assumption} at today's price of ${esc(fmtPrice(f.price))} ${esc(ccy)}, and that the threshold after ${esc(lastThresholdYear)} stays the same (change it in Plan settings when it's known). Other share income, like dividends or a normal depot, uses the same threshold. Estimate only, not tax advice.</p>

    <p class="esp-subhead">What if I sell now?</p>
    <label class="esp-slider">
      <span>Shares to sell today: <strong id="espPlanLabel">${esc(fmtShares(start))}</strong> of ${esc(fmtShares(held))}</span>
      <input type="range" id="espPlanShares" min="0" max="${held.toFixed(5)}" step="any" value="${start}" />
      <span class="esp-slider-ends"><span>None</span><span>All</span></span>
    </label>
    <div id="espPlanResult">${renderSellQuote(plan, start)}</div>`;
}

// ---------- Activity list ----------

function renderActivity(sum, ccy) {
  const money = (v) => esc(formatCurrency(v, ccy));
  const items = [
    ...sum.purchases.map((p) => ({ kind: 'buy', date: p.date, p })),
    ...sum.sales.map((x) => ({ kind: 'sell', date: x.date, x })),
  ].sort((a, b) => b.date.localeCompare(a.date));
  if (!items.length) return '<p class="esp-empty">No purchases yet. Import your history below.</p>';
  return `<ul class="esp-activity">${items
    .map((it) =>
      it.kind === 'buy'
        ? `<li>
            <div><strong>Bought ${esc(fmtShares(it.p.shares, 4))}</strong> ${SOURCE_LABELS[it.p.source] || ''}<span>${esc(fmtDate(it.date))} · ${esc(fmtPrice(it.p.price))} ${esc(ccy)}</span></div>
            <div class="esp-activity-right"><strong>${money(it.p.amount)}</strong><span>real cost ${money(it.p.netCost)}</span></div>
            <button type="button" class="icon-btn danger" data-delete-esp="${esc(it.p.id)}" aria-label="Delete purchase from ${esc(fmtDate(it.date))}">×</button>
          </li>`
        : `<li class="esp-activity-sale">
            <div><strong>Sold ${esc(fmtShares(it.x.shares, 4))}</strong>${it.x.oversold ? ' <span class="neg">more than you held</span>' : ''}<span>${esc(fmtDate(it.date))} · ${esc(fmtPrice(it.x.price))} ${esc(ccy)}</span></div>
            <div class="esp-activity-right"><strong>${money(it.x.value)}</strong><span>real cost ${money(it.x.netCostOfShares)}</span></div>
            <button type="button" class="icon-btn danger" data-delete-ess="${esc(it.x.id)}" aria-label="Delete sale from ${esc(fmtDate(it.date))}">×</button>
          </li>`
    )
    .join('')}</ul>`;
}

// ---------- View ----------

export function renderEmployeeSharesView(container, state, uiState = employeeUi) {
  const plan = normalizeEmployeePlan(state.employeePlan);
  const s = plan.settings;
  const sum = computeEmployeePlanSummary(plan);
  const normal = computeNormalInvestor(plan, { summary: sum });
  const ccy = sum.currency;
  const money = (v, opts) => esc(formatCurrency(v, ccy, opts));
  const today = new Date().toISOString().slice(0, 10);
  const members = state.householdMembers || ['Joint'];
  const ownerOptions = members
    .map((m) => `<option value="${esc(m)}" ${m === s.owner ? 'selected' : ''}>${esc(m)}</option>`)
    .join('');
  const currencyOptions = ['DKK', 'NOK', 'SEK', 'EUR', 'USD']
    .map((c) => `<option value="${c}" ${c === s.currency ? 'selected' : ''}>${c}</option>`)
    .join('');
  const priceStamp = s.currentPriceAt
    ? `price ${esc(fmtPrice(sum.currentPrice))} ${esc(ccy)}, ${esc(new Date(s.currentPriceAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }))}`
    : `last purchase price ${esc(fmtPrice(sum.currentPrice))} ${esc(ccy)}`;
  const busy = uiState.busy ? 'disabled' : '';
  const kpi = (label, value, sub, cls = '', boxCls = '') =>
    `<div class="esp-kpi ${boxCls}"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value ${cls}">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;
  const signCls = (v) => (v >= 0 ? 'pos' : 'neg');

  let salaryNotice = '';
  if (uiState.salaries && !plan.isDemo && !salaryFor(uiState.salaries, today)) {
    salaryNotice = '<p class="esp-notice">Add your gross monthly salary and contribution % in <strong>Salary history</strong> below. The automatic monthly purchase uses it. Until then it repeats your last purchase amount.</p>';
  } else if (!uiState.salaries && !plan.isDemo && !(Number(s.grossMonthlySalary) > 0 && Number(s.contributionPct) > 0)) {
    salaryNotice = '<p class="esp-notice">Set your gross monthly salary and contribution % in <strong>Plan settings</strong> below. The automatic monthly purchase uses them. Until then it repeats your last purchase amount.</p>';
  }

  container.innerHTML = `
    <section class="card esp-hero">
      <div class="esp-hero-head">
        <div>
          <h1 class="card-title">${esc(s.companyName || 'Employee')} shares</h1>
          <p class="card-subtitle">${esc(fmtShares(sum.sharesHeld))} shares · ${priceStamp}</p>
        </div>
        <button type="button" class="icon-btn esp-refresh" data-esp-refresh ${busy} aria-label="Update price, history and purchases">${uiState.busy ? '…' : '↻'}</button>
      </div>
      ${
        plan.isDemo
          ? `<div class="esp-info esp-demo">
              <span>These are example figures, not anyone's real plan. Import your history at the bottom of the page to replace them.</span>
              <button type="button" class="btn btn-sm btn-secondary" data-esp-start-empty>Start with an empty plan</button>
            </div>`
          : ''
      }
      ${pendingBox(plan.pending, ccy)}
      ${salaryNotice}
      ${uiState.message ? `<p class="esp-info">${esc(uiState.message)}</p>` : ''}
      <div class="esp-kpis">
        ${kpi('Total return', esc(formatPercent(sum.roiPct, { showSign: false })), `${money(sum.totalProfit, { showSign: true })} after tax on ${money(sum.cashNotPaidOut)} you didn't get paid out`, 'esp-kpi-big', 'esp-kpi-dark')}
        ${kpi('Extra from being an employee', kpiMoney(normal.advantage, ccy, { sign: true }), `Compared with getting the same amounts paid out as salary (after ${esc(s.salaryMarginalTaxPct)}% tax) and buying Demant on the same days, selling on the same days: that would have made ${money(normal.totalProfit, { showSign: true })} (${esc(formatPercent(normal.roiPct, { showSign: false }))}). Extra on shares sold ${money(normal.realisedAdvantage, { showSign: true })}, on shares you hold ${money(normal.unrealisedAdvantage, { showSign: true })}.`, signCls(normal.advantage), 'esp-kpi-wide esp-kpi-gold')}
        ${kpi('Realised profit', kpiMoney(sum.realisedProfit, ccy, { sign: true }), sum.saleCount ? `After tax, ${esc(fmtShares(sum.sharesSold, 0))} shares sold · ${esc(formatPercent(sum.realisedRoiPct, { showSign: false }))}` : 'Nothing sold yet', signCls(sum.realisedProfit))}
        ${kpi('Unrealised profit', kpiMoney(sum.nextYear.profit, ccy, { sign: true }), `After tax if sold next year · ${esc(formatPercent(sum.nextYear.returnPct, { showSign: false }))}`, signCls(sum.nextYear.profit))}
        ${kpi('Value now', kpiMoney(sum.marketValue, ccy), `Before tax · next buy ${esc(fmtDate(sum.nextPurchase.date))}`, '', 'esp-kpi-wide')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">What a share cost you</h2>
      <p class="card-subtitle">Per share, averaged over the ${esc(fmtShares(sum.sharesHeld))} shares you hold.</p>
      ${renderCostBars(sum, ccy)}
    </section>

    <section class="card">
      <h2 class="card-title">Profit over time</h2>
      <p class="card-subtitle">Total profit after tax at each point: what you had realised, plus what the shares you held would have given after tax if sold the year after. Today it matches the KPIs above.</p>
      ${renderProfitChart(sum, ccy)}
    </section>

    <section class="card">
      <h2 class="card-title">When to sell</h2>
      <p class="card-subtitle">Share income up to the yearly threshold is taxed at ${esc(s.shareTaxLowPct)}%, the rest at ${esc(s.shareTaxHighPct)}%. Your monthly purchases keep adding shares.</p>
      ${renderSellCard(plan, sum, uiState)}
    </section>

    ${renderBreakEvenCard(plan, uiState, ccy)}
    ${renderSellTimingCard(plan, uiState, ccy)}

    ${renderHistoryCard(sum, uiState, s)}

    <section class="card">
      <h2 class="card-title">Register a sale</h2>
      <form id="essSaleForm" class="modal-form esp-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="essDate">Sale date</label>
            <input type="date" id="essDate" required value="${esc(today)}" />
          </div>
          <div class="form-field">
            <label for="essShares">Shares sold</label>
            <input type="number" id="essShares" required min="0.00001" step="any" inputmode="decimal" placeholder="Up to ${esc(fmtShares(sum.sharesHeld))}" />
          </div>
          <div class="form-field">
            <label for="essPrice">Price per share (${esc(ccy)})</label>
            <input type="number" id="essPrice" required min="0.0001" step="any" inputmode="decimal" value="${esc(sum.currentPrice ? Math.round(sum.currentPrice * 100) / 100 : '')}" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Add sale</button>
        </div>
      </form>
    </section>

    <section class="card">
      <h2 class="card-title">Purchases and sales</h2>
      <p class="card-subtitle">${sum.purchaseCount} purchases · ${sum.saleCount} sales. Purchases on the ${esc(ordinal(Number(s.purchaseDay) || 8))} are added automatically.</p>
      <details class="esp-details">
        <summary>Show all</summary>
        ${renderActivity(sum, ccy)}
      </details>
    </section>

    ${uiState.salaries ? salaryHistoryCard(uiState.salaries, ccy) : ''}

    <section class="card esp-more">
      <details class="esp-details">
        <summary>Log a purchase by hand</summary>
        <form id="espPurchaseForm" class="modal-form esp-form">
          <div class="form-grid">
            <div class="form-field">
              <label for="espDate">Purchase date</label>
              <input type="date" id="espDate" required value="${esc(sum.nextPurchase.date <= today ? sum.nextPurchase.date : today)}" />
            </div>
            <div class="form-field">
              <label for="espAmount">Contribution (${esc(ccy)})</label>
              <input type="number" id="espAmount" required min="0" step="any" inputmode="decimal" value="${esc(Math.round(sum.monthlyContribution * 100) / 100 || '')}" />
            </div>
            <div class="form-field">
              <label for="espShares">Shares</label>
              <input type="number" id="espShares" min="0" step="any" inputmode="decimal" placeholder="From EquatePlus" />
            </div>
            <div class="form-field">
              <label for="espPrice">Price per share (${esc(ccy)})</label>
              <input type="number" id="espPrice" min="0" step="any" inputmode="decimal" placeholder="Or leave empty" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-primary">Add purchase</button>
          </div>
        </form>
      </details>

      <details class="esp-details">
        <summary>Import history</summary>
        <p class="esp-explain">Paste rows from your spreadsheet (Date, Year, Gross salary, Contribution, Net cost, Shares bought, Buy price, Shares sold, Sell price), or choose a CSV/TSV file with a header row.</p>
        <form id="espImportForm" class="modal-form esp-form">
          <div class="form-grid">
            <div class="form-field span-2">
              <label for="espImportText">Rows</label>
              <textarea id="espImportText" class="esp-textarea" rows="4" placeholder="jan-26	2026	40.000	4.000	2.320	20,00	200"></textarea>
            </div>
            <div class="form-field span-2">
              <label for="espImportFile">…or a file</label>
              <input type="file" id="espImportFile" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" />
            </div>
            <div class="form-field span-2 checkbox-row">
              <label class="checkbox-label">
                <input type="checkbox" id="espImportReplace" checked />
                <span>Replace existing purchases and sales</span>
              </label>
            </div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-primary">Import</button>
          </div>
        </form>
      </details>

      <details class="esp-details">
        <summary>Plan settings</summary>
        <p class="esp-explain">${
          uiState.cloud
            ? "Saved in your household's private database, never in the code repository."
            : 'Saved only in this browser, never in the code repository.'
        }</p>
        ${capNotice(sum)}
        <form id="espSettingsForm" class="modal-form esp-form">
          <div class="form-grid">
            <div class="form-field">
              <label for="espCompanyName">Company</label>
              <input type="text" id="espCompanyName" value="${esc(s.companyName)}" />
            </div>
            <div class="form-field">
              <label for="espOwner">Owner</label>
              <select id="espOwner">${ownerOptions}</select>
            </div>
            ${
              uiState.salaries
                ? ''
                : `<div class="form-field">
              <label for="espSalary">Gross monthly salary now</label>
              <input type="number" id="espSalary" min="0" step="any" inputmode="decimal" value="${esc(s.grossMonthlySalary || '')}" />
            </div>
            <div class="form-field">
              <label for="espPct">Contribution (% of salary)</label>
              <input type="number" id="espPct" min="0" max="100" step="any" inputmode="decimal" value="${esc(s.contributionPct)}" />
            </div>`
            }
            <div class="form-field">
              <label for="espMarginal">Marginal tax on salary (%), incl. 8% labour market contribution</label>
              <input type="number" id="espMarginal" min="0" max="100" step="0.1" inputmode="decimal" value="${esc(s.salaryMarginalTaxPct)}" />
            </div>
            <div class="form-field">
              <label for="espCurrentPrice">Current share price</label>
              <input type="number" id="espCurrentPrice" min="0" step="any" inputmode="decimal" value="${esc(s.currentPrice || '')}" placeholder="Fetched automatically" />
            </div>
            <div class="form-field span-2 checkbox-row">
              <label class="checkbox-label">
                <input type="checkbox" id="espAuto" ${s.autoPurchases ? 'checked' : ''} />
                <span>Add each month's purchase automatically at the opening price</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" id="espBroadPlan" ${s.broadPlan ? 'checked' : ''} />
                <span>My plan is open to at least 80% of employees (20% § 7 P limit)</span>
              </label>
              <label class="checkbox-label">
                <input type="checkbox" id="espMarried" ${s.marriedDoubleThreshold ? 'checked' : ''} />
                <span>Married: double share income threshold (the unused part moves between spouses)</span>
              </label>
            </div>
          </div>

          <details class="esp-details esp-advanced">
            <summary>Advanced: tax rates, purchase day and price feed</summary>
            <div class="form-grid">
              <div class="form-field">
                <label for="espThresholds">Share income threshold per year</label>
                <input type="text" id="espThresholds" value="${esc(thresholdsToText(s.shareTaxThresholds))}" placeholder="2025: 67500, 2026: 79400" />
              </div>
              <div class="form-field">
                <label for="espLow">Share income tax, low (%)</label>
                <input type="number" id="espLow" min="0" max="100" step="0.1" inputmode="decimal" value="${esc(s.shareTaxLowPct)}" />
              </div>
              <div class="form-field">
                <label for="espHigh">Share income tax, high (%)</label>
                <input type="number" id="espHigh" min="0" max="100" step="0.1" inputmode="decimal" value="${esc(s.shareTaxHighPct)}" />
              </div>
              <div class="form-field">
                <label for="espPurchaseDay">Purchase day of month</label>
                <input type="number" id="espPurchaseDay" min="1" max="28" step="1" value="${esc(s.purchaseDay)}" />
              </div>
              <div class="form-field">
                <label for="espTicker">Ticker</label>
                <input type="text" id="espTicker" value="${esc(s.ticker)}" />
              </div>
              <div class="form-field">
                <label for="espMarketSymbol">Price feed symbol (Yahoo)</label>
                <input type="text" id="espMarketSymbol" value="${esc(s.marketSymbol)}" placeholder="DEMANT.CO" />
              </div>
              <div class="form-field">
                <label for="espCurrency">Currency</label>
                <select id="espCurrency">${currencyOptions}</select>
              </div>
            </div>
          </details>

          <div class="modal-footer">
            <button type="submit" class="btn btn-primary">Save settings</button>
          </div>
        </form>
      </details>
    </section>

    ${monthlyLogicCard(plan, uiState, ccy)}
  `;
}
