import { formatCurrency, formatPercent } from './calculations.js';
import { salaryContribution, salaryFor } from './demantTransactions.js';
import {
  SECTION_7P_BASE_CAP_PCT,
  SECTION_7P_BROAD_CAP_PCT,
  computeEmployeePlanSummary,
  normalizeEmployeePlan,
} from './employeeShares.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const fmtShares = (n) => (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 5 });
const fmtPrice = (n, ccy) =>
  `${(Number(n) || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${ccy}`;

const SOURCE_LABELS = {
  auto: '<span class="status-badge paused" title="Bought automatically at the opening price. Check the exact number in EquatePlus.">Auto</span>',
  import: '<span class="status-badge executed">Imported</span>',
  manual: '<span class="status-badge active">Manual</span>',
  stored: '<span class="status-badge executed" title="Stored in the database">Saved</span>',
};

function capNotice(summary) {
  if (summary.capStatus === 'needs-broad-plan') {
    return `<div class="esp-notice">
      You contribute ${esc(summary.contributionPct)}% of your salary. § 7 P allows up to ${SECTION_7P_BASE_CAP_PCT}% of
      annual salary, or up to ${SECTION_7P_BROAD_CAP_PCT}% when the plan is open to at least 80% of employees. If your
      plan is the ${SECTION_7P_BROAD_CAP_PCT}% kind, tick that in Plan Settings to hide this note.
    </div>`;
  }
  if (summary.capStatus === 'above-broad-cap') {
    return `<div class="esp-notice">
      ${esc(summary.contributionPct)}% is above the ${SECTION_7P_BROAD_CAP_PCT}% § 7 P limit for established companies.
      The part above the limit is normally taxed as ordinary salary.
    </div>`;
  }
  return '';
}

function thresholdsToText(table = {}) {
  return Object.keys(table)
    .sort()
    .map((y) => `${y}: ${table[y]}`)
    .join(', ');
}

/** Trades added automatically that wait for approval (database mode). */
function monthLabel(iso) {
  const [y, m] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });
}

/** Salary history (database mode): every salary change and what it puts into shares each month. */
function salaryHistoryCard(salaries, ccy) {
  const money = (v) => esc(formatCurrency(v, ccy, { maximumFractionDigits: 0 }));
  const today = new Date().toISOString().slice(0, 10);
  const current = salaryFor(salaries, today);
  const thisMonth = today.slice(0, 7);
  const rows = [...salaries]
    .reverse()
    .map(
      (r) => `
        <tr${current && r.id === current.id ? ' class="esp-salary-current"' : ''}>
          <td>${esc(monthLabel(r.validFrom))}${r.validFrom.slice(0, 7) > thisMonth ? ' <span class="esp-tag">upcoming</span>' : current && r.id === current.id ? ' <span class="esp-tag">now</span>' : ''}</td>
          <td class="num">${money(r.grossSalary)}</td>
          <td class="num">${esc(r.contributionPct)}%</td>
          <td class="num">${money(salaryContribution(r))}</td>
          <td class="num"><button type="button" class="btn btn-sm btn-ghost" data-delete-salary="${esc(r.id)}" aria-label="Delete the ${esc(monthLabel(r.validFrom))} salary">✕</button></td>
        </tr>`
    )
    .join('');
  const last = salaries[salaries.length - 1];
  const monthNow = (() => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  })();
  return `
    <section class="card" id="espSalaryCard">
      <div class="card-header">
        <div>
          <h2 class="card-title">Salary history</h2>
          <p class="card-subtitle">Each month's purchase is the salary that applies that month × contribution %, in whole ${esc(ccy)}.
            Add a line whenever your salary changes; earlier months keep their own salary.</p>
        </div>
      </div>
      ${
        salaries.length
          ? `<div class="table-wrap"><table class="nordnet-table">
              <thead><tr><th>From</th><th class="num">Gross salary</th><th class="num">Contribution</th><th class="num">Per month</th><th class="num"></th></tr></thead>
              <tbody>${rows}</tbody>
            </table></div>`
          : `<div class="esp-notice">No salary yet. Add your gross monthly salary and contribution % below: the automatic monthly purchase uses it.</div>`
      }
      <form id="espSalaryForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="espSalaryFrom">From month</label>
            <input type="month" id="espSalaryFrom" required value="${esc(monthNow)}" />
          </div>
          <div class="form-field">
            <label for="espSalaryGross">Gross monthly salary</label>
            <input type="number" id="espSalaryGross" min="0" step="any" required />
          </div>
          <div class="form-field">
            <label for="espSalaryPct">Contribution (% of salary)</label>
            <input type="number" id="espSalaryPct" min="0" max="100" step="any" required value="${esc(last ? last.contributionPct : '')}" />
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Add salary change</button>
        </div>
      </form>
    </section>`;
}

function pendingBox(pending = [], ccy) {
  if (!pending.length) return '';
  const rows = pending
    .map(
      (t) => `
        <tr>
          <td><input type="date" id="pendDate-${esc(t.id)}" value="${esc(t.date)}" aria-label="Date" /></td>
          <td>${t.type === 'buy' ? 'Buy' : 'Sell'}</td>
          <td class="num"><input type="number" step="any" min="0" id="pendShares-${esc(t.id)}" value="${esc(t.shares)}" aria-label="Shares" /></td>
          <td class="num"><input type="number" step="any" min="0" id="pendAmount-${esc(t.id)}" value="${esc(t.amount)}" aria-label="Amount" /></td>
          <td class="num">${esc(fmtPrice(t.price, t.currency || ccy))}</td>
          <td class="num esp-pending-actions">
            <button type="button" class="btn btn-sm btn-primary" data-esp-approve="${esc(t.id)}">Approve</button>
            <button type="button" class="btn btn-sm btn-ghost" data-esp-reject="${esc(t.id)}">Reject</button>
          </td>
        </tr>`
    )
    .join('');
  return `
    <div class="esp-pending" role="region" aria-label="Trades to approve">
      <strong>${pending.length} new trade${pending.length > 1 ? 's' : ''} to approve</strong>
      <p>Added automatically at the opening price. Check the shares and amount against EquatePlus, correct them if needed, then approve. They don't count until approved.</p>
      <div class="table-wrap"><table class="nordnet-table">
        <thead><tr><th>Date</th><th>Type</th><th class="num">Shares</th><th class="num">Amount</th><th class="num">Price</th><th class="num"></th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
    </div>`;
}

/** Transient UI state (busy flag and messages) owned by main.js. */
// salaries: the salary history from the database (cloud mode), null when not loaded.
export const employeeUi = { busy: false, message: '', cloud: false, salaries: null };

export function renderEmployeeSharesView(container, state, uiState = employeeUi) {
  const plan = normalizeEmployeePlan(state.employeePlan);
  const s = plan.settings;
  const sum = computeEmployeePlanSummary(plan);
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
    ? `Updated ${esc(new Date(s.currentPriceAt).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }))}`
    : 'Last purchase price';
  const busy = uiState.busy ? 'disabled' : '';

  const purchaseRows = [...sum.purchases]
    .reverse()
    .map(
      (p) => `
        <tr>
          <td class="num">${esc(p.date)}</td>
          <td class="num">${p.grossSalary ? money(p.grossSalary) : '—'}</td>
          <td class="num">${money(p.amount)}</td>
          <td class="num">${money(p.netCost)}</td>
          <td class="num">${esc(fmtPrice(p.price, ccy))}</td>
          <td class="num">${esc(fmtShares(p.shares))}</td>
          <td>${SOURCE_LABELS[p.source] || SOURCE_LABELS.manual}</td>
          <td class="num"><button type="button" class="icon-btn danger" data-delete-esp="${esc(p.id)}">Del</button></td>
        </tr>`
    )
    .join('');

  const saleRows = [...sum.sales]
    .reverse()
    .map(
      (x) => `
        <tr>
          <td class="num">${esc(x.date)}</td>
          <td class="num">${esc(fmtShares(x.shares))}${x.oversold ? ' <span class="neg" title="More than you held at that date">!</span>' : ''}</td>
          <td class="num">${esc(fmtPrice(x.price, ccy))}</td>
          <td class="num">${money(x.value)}</td>
          <td class="num">${money(x.netCostOfShares)}</td>
          <td class="num"><button type="button" class="icon-btn danger" data-delete-ess="${esc(x.id)}">Del</button></td>
        </tr>`
    )
    .join('');

  const incomeYears = Object.keys(sum.incomeByYear).sort();
  const scen = (key) => [sum.thisYear[key], sum.nextYear[key]];
  const scenarioRow = (label, key, fmt = (v) => money(v), strong = false) => {
    const [a, b] = scen(key);
    const wrap = (t) => (strong ? `<strong>${t}</strong>` : t);
    return `<tr><td>${wrap(label)}</td><td class="num">${wrap(fmt(a))}</td><td class="num">${wrap(fmt(b))}</td></tr>`;
  };

  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <div>
          <h1 class="card-title">Employee Shares · ${esc(s.companyName || 'EquatePlus')}</h1>
          <p class="card-subtitle">Bought every month on day ${esc(s.purchaseDay)} at market open (${s.weekendRule === 'next' ? 'the next weekday' : 'the 10th'} if that is a weekend), paid from gross salary under § 7 P.</p>
        </div>
        <button type="button" class="btn btn-secondary" data-esp-refresh ${busy}>${uiState.busy ? 'Updating…' : '↻ Update price &amp; purchases'}</button>
      </div>

      ${
        plan.isDemo
          ? `<div class="esp-info esp-demo">
              <span>These are example figures, not anyone's real plan. Import your own history below to replace them.</span>
              <button type="button" class="btn btn-sm btn-secondary" data-esp-start-empty>Start with an empty plan</button>
            </div>`
          : ''
      }
      ${pendingBox(plan.pending, ccy)}
      ${
        uiState.salaries && !plan.isDemo && !salaryFor(uiState.salaries, today)
          ? `<div class="esp-notice">Add your gross monthly salary and contribution % in <strong>Salary history</strong> below.
              The automatic monthly purchase uses it. Until then it repeats your last purchase amount.</div>`
          : !uiState.salaries && !plan.isDemo && !(Number(s.grossMonthlySalary) > 0 && Number(s.contributionPct) > 0)
          ? `<div class="esp-notice">Set your current gross monthly salary and contribution % in <strong>Plan Settings</strong> below.
              The automatic monthly purchase uses them, so update them whenever your salary changes.
              Until then it repeats your last purchase amount.</div>`
          : ''
      }
      ${capNotice(sum)}
      ${uiState.message ? `<div class="esp-info">${esc(uiState.message)}</div>` : ''}

      <div class="hero-kpis" style="margin-bottom:0;padding-bottom:0;border-bottom:none;">
        <div class="kpi-block kpi-hero">
          <span class="kpi-label">Market Value (before tax)</span>
          <span class="kpi-value num">${money(sum.marketValue)}</span>
          <span class="kpi-sub">${esc(fmtShares(sum.sharesHeld))} shares × ${esc(fmtPrice(sum.currentPrice, ccy))} · ${priceStamp}</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Total Profit After Tax</span>
          <span class="kpi-value num ${sum.totalProfit >= 0 ? 'pos' : 'neg'}">${money(sum.totalProfit, { showSign: true })}</span>
          <span class="kpi-sub">ROI ${esc(formatPercent(sum.roiPct, { showSign: false }))} on ${money(sum.cashNotPaidOut)} not paid out</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Avg. Net Cost / Share</span>
          <span class="kpi-value num">${esc(fmtPrice(sum.avgNetCost, ccy))}</span>
          <span class="kpi-sub">Bought ${esc(fmtShares(sum.sharesBought))} · sold ${esc(fmtShares(sum.sharesSold))}</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Next Purchase</span>
          <span class="kpi-value num">${esc(sum.nextPurchase.date)}</span>
          <span class="kpi-sub">${money(sum.nextPurchase.amount)} ≈ ${esc(fmtShares(Math.round(sum.nextPurchase.estimatedShares * 100) / 100))} shares${s.autoPurchases ? ' · added automatically' : ''}</span>
        </div>
      </div>
    </section>

    <div class="two-col-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">If You Sell the Remaining Shares…</h2>
            <p class="card-subtitle">The full sale value is share income. Estimate only, not tax advice.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="nordnet-table">
            <thead><tr><th></th><th class="num">…this year (${sum.thisYear.year})</th><th class="num">…next year (${sum.nextYear.year})</th></tr></thead>
            <tbody>
              ${scenarioRow('Share income already realised', 'alreadyRealised')}
              ${scenarioRow('Threshold that year', 'threshold')}
              ${scenarioRow('Threshold left', 'thresholdLeft')}
              ${scenarioRow('Tax on the remaining shares', 'tax')}
              ${scenarioRow('Net proceeds after tax', 'net', undefined, true)}
              ${scenarioRow('Net cost of the shares (avg. cost)', 'netCost')}
              ${scenarioRow('Profit after tax', 'profit', (v) => money(v, { showSign: true }), true)}
              ${scenarioRow('Return', 'returnPct', (v) => esc(formatPercent(v, { showSign: false })))}
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Whole Plan So Far</h2>
            <p class="card-subtitle">Realised sales + remaining shares sold next year.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="nordnet-table">
            <tbody>
              <tr><td>Contributions from gross salary</td><td class="num">${money(sum.totalContribution)}</td></tr>
              <tr><td>Salary tax saved</td><td class="num pos">${money(sum.salaryTaxAvoided)}</td></tr>
              <tr><td><strong>Cash not paid out (net cost)</strong></td><td class="num"><strong>${money(sum.cashNotPaidOut)}</strong></td></tr>
              ${incomeYears
                .map((y) => `<tr><td>Share income realised ${esc(y)}</td><td class="num">${money(sum.incomeByYear[y])}</td></tr>`)
                .join('')}
              <tr><td>Tax on realised sales</td><td class="num neg">−${money(sum.realisedTax)}</td></tr>
            </tbody>
          </table>
        </div>
        <div class="table-wrap esp-roi">
          <table class="nordnet-table">
            <thead><tr><th>Return on</th><th class="num">Net cost</th><th class="num">Profit after tax</th><th class="num">ROI</th></tr></thead>
            <tbody>
              <tr>
                <td>Sold<br /><span class="esp-roi-sub">${esc(fmtShares(Math.round(sum.sharesSold * 100) / 100))} shares</span></td>
                <td class="num">${money(sum.costOfSold)}</td>
                <td class="num">${money(sum.realisedProfit, { showSign: true })}</td>
                <td class="num">${sum.sharesSold > 0 ? esc(formatPercent(sum.realisedRoiPct, { showSign: false })) : '—'}</td>
              </tr>
              <tr>
                <td>Remaining<br /><span class="esp-roi-sub">${esc(fmtShares(Math.round(sum.sharesHeld * 100) / 100))} shares</span></td>
                <td class="num">${money(sum.nextYear.netCost)}</td>
                <td class="num">${money(sum.nextYear.profit, { showSign: true })}</td>
                <td class="num">${sum.sharesHeld > 0 ? esc(formatPercent(sum.nextYear.returnPct, { showSign: false })) : '—'}</td>
              </tr>
              <tr>
                <td><strong>Whole plan</strong></td>
                <td class="num"><strong>${money(sum.cashNotPaidOut)}</strong></td>
                <td class="num ${sum.totalProfit >= 0 ? 'pos' : 'neg'}"><strong>${money(sum.totalProfit, { showSign: true })}</strong></td>
                <td class="num"><strong>${esc(formatPercent(sum.roiPct, { showSign: false }))}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </div>

    <div class="two-col-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Register a Sale</h2>
            <p class="card-subtitle">Shares sold and the price per share from EquatePlus.</p>
          </div>
        </div>
        <form id="essSaleForm" class="modal-form">
          <div class="form-grid">
            <div class="form-field">
              <label for="essDate">Sale date</label>
              <input type="date" id="essDate" required value="${esc(today)}" />
            </div>
            <div class="form-field">
              <label for="essShares">Shares sold (held: ${esc(fmtShares(sum.sharesHeld))})</label>
              <input type="number" id="essShares" required min="0.00001" step="any" />
            </div>
            <div class="form-field">
              <label for="essPrice">Sell price per share (${esc(ccy)})</label>
              <input type="number" id="essPrice" required min="0.0001" step="any" value="${esc(sum.currentPrice ? Math.round(sum.currentPrice * 100) / 100 : '')}" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-primary">Add Sale</button>
          </div>
        </form>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Log a Purchase Manually</h2>
            <p class="card-subtitle">Normally not needed: purchases are added automatically. Use it to correct a month.</p>
          </div>
        </div>
        <form id="espPurchaseForm" class="modal-form">
          <div class="form-grid">
            <div class="form-field">
              <label for="espDate">Purchase date</label>
              <input type="date" id="espDate" required value="${esc(sum.nextPurchase.date <= today ? sum.nextPurchase.date : today)}" />
            </div>
            <div class="form-field">
              <label for="espAmount">Contribution (${esc(ccy)})</label>
              <input type="number" id="espAmount" required min="0" step="any" value="${esc(Math.round(sum.monthlyContribution * 100) / 100 || '')}" />
            </div>
            <div class="form-field">
              <label for="espShares">Shares</label>
              <input type="number" id="espShares" min="0" step="any" placeholder="From EquatePlus" />
            </div>
            <div class="form-field">
              <label for="espPrice">Price per share (${esc(ccy)})</label>
              <input type="number" id="espPrice" min="0" step="any" placeholder="Or leave empty if shares are set" />
            </div>
          </div>
          <div class="modal-footer">
            <button type="submit" class="btn btn-primary">Add Purchase</button>
          </div>
        </form>
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Monthly Log</h2>
          <p class="card-subtitle">${sum.purchaseCount} purchases · ${money(sum.totalContribution)} contributed · <strong>Auto</strong> rows use the opening price, so check the share count against EquatePlus.</p>
        </div>
      </div>
      ${
        purchaseRows
          ? `<div class="table-wrap"><table class="nordnet-table">
              <thead><tr><th class="num">Date</th><th class="num">Gross salary</th><th class="num">Contribution</th><th class="num">Net cost</th><th class="num">Buy price</th><th class="num">Shares</th><th>Source</th><th class="num"></th></tr></thead>
              <tbody>${purchaseRows}</tbody>
            </table></div>`
          : '<div class="empty-state"><p>No purchases yet. Import your history below to get started.</p></div>'
      }
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Sales</h2>
          <p class="card-subtitle">${sum.saleCount} sales · ${money(sum.saleValue)} sold</p>
        </div>
      </div>
      ${
        saleRows
          ? `<div class="table-wrap"><table class="nordnet-table">
              <thead><tr><th class="num">Date</th><th class="num">Shares sold</th><th class="num">Sell price</th><th class="num">Value sold</th><th class="num">Net cost of shares</th><th class="num"></th></tr></thead>
              <tbody>${saleRows}</tbody>
            </table></div>`
          : '<div class="empty-state"><p>No sales registered.</p></div>'
      }
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Import History</h2>
          <p class="card-subtitle">Paste rows copied from your "Monthly log" sheet (Date, Year, Gross salary, Contribution, Net cost, Shares bought, Buy price, Shares sold, Sell price), or choose a CSV/TSV file with a header row.</p>
        </div>
      </div>
      <form id="espImportForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field span-2">
            <label for="espImportText">Rows</label>
            <textarea id="espImportText" class="esp-textarea" rows="5" placeholder="jan-26	2026	40.000	4.000	2.320	20,00	200"></textarea>
          </div>
          <div class="form-field">
            <label for="espImportFile">…or a file</label>
            <input type="file" id="espImportFile" accept=".csv,.tsv,.txt,text/csv,text/tab-separated-values,text/plain" />
          </div>
          <div class="form-field checkbox-row">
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
    </section>

    ${uiState.salaries ? salaryHistoryCard(uiState.salaries, ccy) : ''}

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Plan Settings</h2>
          <p class="card-subtitle">${
            uiState.cloud
              ? "Saved in your household's private database, never in the code repository."
              : 'Saved only in this browser, never in the code repository.'
          }</p>
        </div>
      </div>
      <form id="espSettingsForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="espCompanyName">Company</label>
            <input type="text" id="espCompanyName" value="${esc(s.companyName)}" />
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
            <label for="espOwner">Owner</label>
            <select id="espOwner">${ownerOptions}</select>
          </div>
          ${
            uiState.salaries
              ? ''
              : `<div class="form-field">
            <label for="espSalary">Gross monthly salary now</label>
            <input type="number" id="espSalary" min="0" step="any" value="${esc(s.grossMonthlySalary || '')}" />
          </div>
          <div class="form-field">
            <label for="espPct">Contribution (% of salary)</label>
            <input type="number" id="espPct" min="0" max="100" step="any" value="${esc(s.contributionPct)}" />
          </div>`
          }
          <div class="form-field">
            <label for="espPurchaseDay">Purchase day of month</label>
            <input type="number" id="espPurchaseDay" min="1" max="28" step="1" value="${esc(s.purchaseDay)}" />
          </div>
          <div class="form-field">
            <label for="espWeekendRule">If that day is a weekend</label>
            <select id="espWeekendRule">
              <option value="tenth" ${s.weekendRule !== 'next' ? 'selected' : ''}>Buy on the 10th</option>
              <option value="next" ${s.weekendRule === 'next' ? 'selected' : ''}>Buy on the next weekday</option>
            </select>
          </div>
          <div class="form-field">
            <label for="espCurrentPrice">Current share price</label>
            <input type="number" id="espCurrentPrice" min="0" step="any" value="${esc(s.currentPrice || '')}" placeholder="Fetched automatically" />
          </div>
          <div class="form-field">
            <label for="espCurrency">Currency</label>
            <select id="espCurrency">${currencyOptions}</select>
          </div>
          <div class="form-field">
            <label for="espMarginal">Marginal tax on salary (%)</label>
            <input type="number" id="espMarginal" min="0" max="100" step="0.1" value="${esc(s.salaryMarginalTaxPct)}" />
          </div>
          <div class="form-field">
            <label for="espThresholds">Share income threshold per year</label>
            <input type="text" id="espThresholds" value="${esc(thresholdsToText(s.shareTaxThresholds))}" placeholder="2025: 67500, 2026: 79400" />
          </div>
          <div class="form-field">
            <label for="espLow">Share income tax, low (%)</label>
            <input type="number" id="espLow" min="0" max="100" step="0.1" value="${esc(s.shareTaxLowPct)}" />
          </div>
          <div class="form-field">
            <label for="espHigh">Share income tax, high (%)</label>
            <input type="number" id="espHigh" min="0" max="100" step="0.1" value="${esc(s.shareTaxHighPct)}" />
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
              <span>Married (double threshold)</span>
            </label>
          </div>
        </div>
        <div class="modal-footer">
          <button type="submit" class="btn btn-primary">Save Settings</button>
        </div>
      </form>
    </section>
  `;
}
