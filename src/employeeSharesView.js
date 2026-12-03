import { formatCurrency, formatPercent } from './calculations.js';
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

function fmtShares(n) {
  return (Number(n) || 0).toLocaleString('en-US', { maximumFractionDigits: 4 });
}

function capNotice(summary) {
  if (summary.capStatus === 'needs-broad-plan') {
    return `<div class="esp-notice">
      You contribute ${summary.contributionPct}% of your salary. § 7 P allows up to
      ${SECTION_7P_BASE_CAP_PCT}% of annual salary, or up to ${SECTION_7P_BROAD_CAP_PCT}% when the plan is open to at
      least 80% of employees. Check with HR or your plan documents that yours is the ${SECTION_7P_BROAD_CAP_PCT}% kind,
      otherwise the part above ${SECTION_7P_BASE_CAP_PCT}% is taxed as ordinary salary.
    </div>`;
  }
  if (summary.capStatus === 'above-broad-cap') {
    return `<div class="esp-notice">
      ${summary.contributionPct}% is above the ${SECTION_7P_BROAD_CAP_PCT}% § 7 P limit for established companies.
      The part above the limit is normally taxed as ordinary salary, so the comparison below overstates the benefit.
    </div>`;
  }
  return '';
}

export function renderEmployeeSharesView(container, state) {
  const plan = normalizeEmployeePlan(state.employeePlan);
  const s = plan.settings;
  const summary = computeEmployeePlanSummary(plan);
  const ccy = summary.currency;
  const today = new Date().toISOString().slice(0, 10);
  const members = state.householdMembers || ['Joint'];
  const ownerOptions = members
    .map((m) => `<option value="${esc(m)}" ${m === s.owner ? 'selected' : ''}>${esc(m)}</option>`)
    .join('');
  const currencyOptions = ['DKK', 'NOK', 'SEK', 'EUR', 'USD']
    .map((c) => `<option value="${c}" ${c === s.currency ? 'selected' : ''}>${c}</option>`)
    .join('');

  const purchaseRows = [...summary.purchases]
    .reverse()
    .map(
      (p) => `
        <tr>
          <td class="num">${esc(p.date)}</td>
          <td class="num">${esc(formatCurrency(p.amount, ccy))}</td>
          <td class="num">${esc(formatCurrency(p.price, ccy))}</td>
          <td class="num">${esc(fmtShares(p.shares))}</td>
          <td class="num"><button type="button" class="icon-btn danger" data-delete-esp="${esc(p.id)}">Del</button></td>
        </tr>`
    )
    .join('');

  const advantageClass = summary.planAdvantage >= 0 ? 'pos' : 'neg';

  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <div>
          <h1 class="card-title">Employee Shares · EquatePlus</h1>
          <p class="card-subtitle">Company shares bought every month from your gross salary (§ 7 P). Purchases you log here update an EquatePlus holding automatically.</p>
        </div>
      </div>

      ${capNotice(summary)}

      <div class="hero-kpis" style="margin-bottom:0;padding-bottom:0;border-bottom:none;">
        <div class="kpi-block kpi-hero">
          <span class="kpi-label">Monthly Contribution (gross)</span>
          <span class="kpi-value num">${esc(formatCurrency(summary.monthlyContribution, ccy))}</span>
          <span class="kpi-sub">${esc(summary.contributionPct)}% of salary · ${esc(formatCurrency(summary.annualContribution, ccy))} / year</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Shares Owned</span>
          <span class="kpi-value num">${esc(fmtShares(summary.totalShares))}</span>
          <span class="kpi-sub">Avg. price ${esc(formatCurrency(summary.avgPrice, ccy))}</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Market Value</span>
          <span class="kpi-value num">${esc(formatCurrency(summary.currentValue, ccy))}</span>
          <span class="kpi-sub ${summary.gain >= 0 ? 'pos' : 'neg'}">${esc(formatCurrency(summary.gain, ccy, { showSign: true }))} (${esc(formatPercent(summary.returnPct))})</span>
        </div>
        <div class="kpi-block">
          <span class="kpi-label">Salary Tax Avoided</span>
          <span class="kpi-value num pos">${esc(formatCurrency(summary.salaryTaxAvoided, ccy))}</span>
          <span class="kpi-sub">at ${esc(s.salaryMarginalTaxPct)}% marginal tax</span>
        </div>
      </div>
    </section>

    <div class="two-col-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">If You Sold Today</h2>
            <p class="card-subtitle">Estimate only, not tax advice. The full sale value is taxed as share income.</p>
          </div>
        </div>
        <div class="table-wrap">
          <table class="nordnet-table">
            <tbody>
              <tr><td>Market value</td><td class="num">${esc(formatCurrency(summary.currentValue, ccy))}</td></tr>
              <tr><td>Share income tax (${esc(s.shareTaxLowPct)}% / ${esc(s.shareTaxHighPct)}%)</td><td class="num neg">−${esc(formatCurrency(summary.planTaxIfSold, ccy))}</td></tr>
              <tr><td><strong>Net to you via the plan</strong></td><td class="num"><strong>${esc(formatCurrency(summary.planNetIfSold, ccy))}</strong></td></tr>
              <tr><td>Same shares bought from net salary, after tax</td><td class="num">${esc(formatCurrency(summary.regularNetIfSold, ccy))}</td></tr>
              <tr><td><strong>Plan advantage</strong></td><td class="num ${advantageClass}"><strong>${esc(formatCurrency(summary.planAdvantage, ccy, { showSign: true }))}</strong></td></tr>
            </tbody>
          </table>
        </div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Log a Monthly Purchase</h2>
            <p class="card-subtitle">Copy the amount and price from your EquatePlus transaction list.</p>
          </div>
        </div>
        <form id="espPurchaseForm" class="modal-form">
          <div class="form-grid">
            <div class="form-field">
              <label for="espDate">Purchase date</label>
              <input type="date" id="espDate" required value="${esc(today)}" />
            </div>
            <div class="form-field">
              <label for="espAmount">Amount (${esc(ccy)})</label>
              <input type="number" id="espAmount" required min="0" step="any" value="${esc(Math.round(summary.monthlyContribution * 100) / 100 || '')}" />
            </div>
            <div class="form-field">
              <label for="espPrice">Price per share (${esc(ccy)})</label>
              <input type="number" id="espPrice" required min="0.0001" step="any" />
            </div>
            <div class="form-field">
              <label for="espShares">Shares (optional)</label>
              <input type="number" id="espShares" min="0" step="any" placeholder="Amount ÷ price" />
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
          <h2 class="card-title">Purchase History</h2>
          <p class="card-subtitle">${summary.purchaseCount} purchases · ${esc(formatCurrency(summary.totalInvested, ccy))} invested</p>
        </div>
      </div>
      ${
        purchaseRows
          ? `<div class="table-wrap"><table class="nordnet-table">
              <thead><tr><th class="num">Date</th><th class="num">Amount</th><th class="num">Price</th><th class="num">Shares</th><th class="num"></th></tr></thead>
              <tbody>${purchaseRows}</tbody>
            </table></div>`
          : '<div class="empty-state"><p>No purchases logged yet. Add your first monthly purchase above.</p></div>'
      }
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Plan Settings</h2>
          <p class="card-subtitle">Saved only in this browser, never in the code repository.</p>
        </div>
      </div>
      <form id="espSettingsForm" class="modal-form">
        <div class="form-grid">
          <div class="form-field">
            <label for="espCompanyName">Company / share name</label>
            <input type="text" id="espCompanyName" value="${esc(s.companyName)}" placeholder="e.g. My Employer A/S" />
          </div>
          <div class="form-field">
            <label for="espTicker">Ticker</label>
            <input type="text" id="espTicker" value="${esc(s.ticker)}" placeholder="e.g. NOVO-B" />
          </div>
          <div class="form-field">
            <label for="espOwner">Owner</label>
            <select id="espOwner">${ownerOptions}</select>
          </div>
          <div class="form-field">
            <label for="espCurrency">Currency</label>
            <select id="espCurrency">${currencyOptions}</select>
          </div>
          <div class="form-field">
            <label for="espSalary">Gross monthly salary</label>
            <input type="number" id="espSalary" min="0" step="any" value="${esc(s.grossMonthlySalary || '')}" />
          </div>
          <div class="form-field">
            <label for="espPct">Contribution (% of salary)</label>
            <input type="number" id="espPct" min="0" max="100" step="0.5" value="${esc(s.contributionPct)}" />
          </div>
          <div class="form-field">
            <label for="espCurrentPrice">Current share price</label>
            <input type="number" id="espCurrentPrice" min="0" step="any" value="${esc(s.currentPrice || '')}" placeholder="Defaults to last purchase price" />
          </div>
          <div class="form-field">
            <label for="espMarginal">Marginal tax on salary (%)</label>
            <input type="number" id="espMarginal" min="0" max="100" step="0.1" value="${esc(s.salaryMarginalTaxPct)}" />
          </div>
          <div class="form-field">
            <label for="espLow">Share income tax, low (%)</label>
            <input type="number" id="espLow" min="0" max="100" step="0.1" value="${esc(s.shareTaxLowPct)}" />
          </div>
          <div class="form-field">
            <label for="espHigh">Share income tax, high (%)</label>
            <input type="number" id="espHigh" min="0" max="100" step="0.1" value="${esc(s.shareTaxHighPct)}" />
          </div>
          <div class="form-field">
            <label for="espThreshold">Threshold for low rate</label>
            <input type="number" id="espThreshold" min="0" step="100" value="${esc(s.shareTaxThreshold)}" />
          </div>
          <div class="form-field checkbox-row">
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
