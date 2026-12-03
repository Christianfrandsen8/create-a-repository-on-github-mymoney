import { renderEmployeeSharesView } from './employeeSharesView.js';
import {
  FREQUENCY_LABELS,
  computePortfolioSummary,
  computeScheduleSummary,
  filterHoldings,
  formatCurrency,
  formatPercent,
  generatePerformanceSeries,
  getPlatformColor,
  projectPortfolioGrowth,
} from './calculations.js';
import {
  renderDonutChart,
  renderPerformanceChart,
  renderProjectionChart,
} from './charts.js';
import { renderMarketsView } from './marketsView.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const TIMEFRAMES = ['1D', '1W', '1M', '3M', 'YTD', '1Y', '3Y', 'MAX'];

export function renderContextBars(store) {
  const state = store.getState();
  const owners = store.getAllOwners();
  const platforms = Array.from(
    new Set([
      ...state.holdings.map((h) => h.platform),
      ...state.schedules.map((s) => s.platform),
    ])
  ).filter(Boolean);

  const ownerPillsEl = document.getElementById('ownerPills');
  const platformPillsEl = document.getElementById('platformPills');

  const storyTones = ['#e9dccb', '#e4d3c6', '#dfe3d4', '#eadad4', '#e3dbcf'];
  const story = (value, label, initial, idx) => {
    const active = state.filters.owner === value;
    return `<button type="button" class="story ${active ? 'active' : ''}" data-filter-owner="${escapeHtml(
      value
    )}" aria-pressed="${active}">
        <span class="story-ring"><span class="story-avatar" style="--story-bg:${storyTones[idx % storyTones.length]}">${escapeHtml(
          initial
        )}</span></span>
        <span class="story-label">${escapeHtml(label)}</span>
      </button>`;
  };
  ownerPillsEl.innerHTML = [
    story('ALL', 'Everyone', '∗', 0),
    ...owners.map((owner, i) => story(owner, owner, owner.trim().charAt(0).toUpperCase() || '?', i + 1)),
  ].join('');

  platformPillsEl.innerHTML = [
    `<button type="button" class="filter-pill ${
      state.filters.platform === 'ALL' ? 'active' : ''
    }" data-filter-platform="ALL">All Platforms</button>`,
    ...platforms.map((p) => {
      const color = getPlatformColor(p);
      return `<button type="button" class="filter-pill ${
        state.filters.platform === p ? 'active' : ''
      }" data-filter-platform="${escapeHtml(p)}"><span class="pill-dot" style="background:${color}"></span>${escapeHtml(
        p
      )}</button>`;
    }),
  ].join('');
}

export function renderApp(store, marketState = null) {
  const state = store.getState();
  const currency = state.displayCurrency;

  // Sync top controls
  const currencySelect = document.getElementById('currencySelect');
  if (currencySelect) currencySelect.value = currency;

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });

  renderContextBars(store);

  const filteredHoldings = filterHoldings(state.holdings, state.filters);
  const summary = computePortfolioSummary(filteredHoldings, currency);

  const filteredSchedules = state.schedules.filter((s) => {
    if (state.filters.platform !== 'ALL' && s.platform !== state.filters.platform) return false;
    if (state.filters.owner !== 'ALL' && s.owner !== state.filters.owner) return false;
    return true;
  });
  const scheduleSummary = computeScheduleSummary(
    filteredSchedules,
    state.executionLog,
    currency
  );

  const mainEl = document.getElementById('mainContent');

  if (state.activeTab === 'markets') {
    renderMarketsView(mainEl, store, marketState || {});
  } else if (state.activeTab === 'holdings') {
    renderHoldingsView(mainEl, state, summary);
  } else if (state.activeTab === 'schedule') {
    renderScheduleView(mainEl, state, summary, scheduleSummary);
  } else if (state.activeTab === 'allocation') {
    renderAllocationView(mainEl, state, summary, scheduleSummary);
  } else if (state.activeTab === 'employee') {
    renderEmployeeSharesView(mainEl, state);
  } else {
    renderOverviewView(mainEl, state, summary, scheduleSummary);
  }
}

function renderOverviewView(container, state, summary, scheduleSummary) {
  const ccy = summary.displayCurrency;
  const dailyCls = summary.totalDailyChange >= 0 ? 'pos' : 'neg';
  const totalCls = summary.totalGain >= 0 ? 'pos' : 'neg';
  const scopeLabel = buildScopeLabel(state.filters);

  const platformBarHtml = summary.byPlatform.length
    ? `<div class="stacked-bar" title="Allocation across platforms">
        ${summary.byPlatform
          .map(
            (b) =>
              `<div class="stacked-seg" style="width:${b.sharePct.toFixed(2)}%;background:${
                b.color
              }" title="${escapeHtml(b.label)}: ${b.sharePct.toFixed(1)}%"></div>`
          )
          .join('')}
      </div>`
    : '';

  const platformCardsHtml = summary.byPlatform
    .map(
      (b) => `
      <div class="platform-stat-card" data-filter-platform="${escapeHtml(b.label)}" role="button" tabindex="0">
        <div class="platform-stat-top">
          <span class="platform-name-wrap">
            <span class="pill-dot" style="background:${b.color}"></span>
            <span>${escapeHtml(b.label)}</span>
          </span>
          <span class="platform-stat-val num">${escapeHtml(formatCurrency(b.value, ccy, { compact: true }))}</span>
        </div>
        <div class="platform-stat-meta">
          <span>${b.count} position${b.count === 1 ? '' : 's'} &middot; ${b.sharePct.toFixed(1)}%</span>
          <span class="${b.gain >= 0 ? 'pos' : 'neg'}">${escapeHtml(formatPercent(b.returnPct))}</span>
        </div>
      </div>`
    )
    .join('');

  const topHoldingsHtml = renderHoldingsTableRows(summary.holdings.slice(0, 7), ccy, { compact: true });

  const upcomingItemsHtml = scheduleSummary.upcoming.slice(0, 5).map((item) => {
    const dayStr = item.nextDate.toLocaleDateString('en-US', { day: 'numeric' });
    const monStr = item.nextDate.toLocaleDateString('en-US', { month: 'short' });
    const pColor = getPlatformColor(item.platform);
    return `
      <div class="schedule-mini-item ${item.executedThisMonth ? 'done' : ''}">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <div class="sched-date-pill">${escapeHtml(dayStr)}<span>${escapeHtml(monStr)}</span></div>
          <div style="min-width:0;">
            <div style="font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(
              item.title
            )}</div>
            <div style="font-size:11.5px;color:var(--ink-muted);display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
              <span class="pill-dot" style="background:${pColor}"></span>
              <span>${escapeHtml(item.platform)}</span>
              <span>&middot;</span>
              <span>${escapeHtml(item.owner)}</span>
            </div>
          </div>
        </div>
        <div style="text-align:right;flex-shrink:0;">
          <div class="num" style="font-weight:700;">${escapeHtml(
            formatCurrency(item.amount, item.currency)
          )}</div>
          ${
            item.executedThisMonth
              ? `<button type="button" class="icon-btn" data-undo-exec="${escapeHtml(item.id)}" title="Undo this month's check">Done &#10003;</button>`
              : `<button type="button" class="icon-btn" data-exec-schedule="${escapeHtml(item.id)}">Execute</button>`
          }
        </div>
      </div>`;
  }).join('');

  container.innerHTML = `
    <!-- Nordnet Hero Summary & Performance Card -->
    <section class="card">
      <div class="card-header">
        <div>
          <h1 class="card-title">Household Portfolio Overview</h1>
          <p class="card-subtitle">${escapeHtml(scopeLabel)} &middot; Aggregated across Nordnet &amp; external platforms</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-secondary btn-sm" data-open-holding-modal>+ Add External / Nordnet Asset</button>
        </div>
      </div>

      <div class="hero-kpis">
        <div class="kpi-block kpi-hero">
          <span class="kpi-label">Total Market Value</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(summary.totalValue, ccy))}</span>
          <span class="kpi-sub">Invested cost basis: ${escapeHtml(formatCurrency(summary.totalCostBasis, ccy))}</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Development Today</span>
          <span class="kpi-value num ${dailyCls}">${escapeHtml(
    formatCurrency(summary.totalDailyChange, ccy, { showSign: true })
  )}</span>
          <span class="delta-badge ${dailyCls}">${escapeHtml(formatPercent(summary.dailyChangePct))}</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Total Return</span>
          <span class="kpi-value num ${totalCls}">${escapeHtml(
    formatCurrency(summary.totalGain, ccy, { showSign: true })
  )}</span>
          <span class="delta-badge ${totalCls}">${escapeHtml(formatPercent(summary.totalReturnPct))}</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Cash &amp; Savings</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(summary.cashValue, ccy))}</span>
          <span class="kpi-sub">${
            summary.totalValue > 0 ? ((summary.cashValue / summary.totalValue) * 100).toFixed(1) : '0.0'
          }% liquidity buffer</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Monthly Schedule</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(scheduleSummary.monthlyCommitment, ccy))}</span>
          <span class="kpi-sub">${scheduleSummary.activeCount} active savings plan${
    scheduleSummary.activeCount === 1 ? '' : 's'
  }</span>
        </div>
      </div>

      <div class="chart-toolbar">
        <div class="timeframe-tabs" role="group" aria-label="Chart timeframe">
          ${TIMEFRAMES.map(
            (tf) =>
              `<button type="button" class="tf-btn ${
                state.timeframe === tf ? 'active' : ''
              }" data-timeframe="${tf}">${tf}</button>`
          ).join('')}
        </div>
        <div class="chart-legend-inline">
          <span class="legend-line"><span class="swatch-solid"></span> Portfolio value</span>
          <span class="legend-line"><span class="swatch-dashed"></span> Invested capital</span>
        </div>
      </div>

      <div id="overviewPerfChart"></div>
    </section>

    <!-- Nordnet Two-Column Middle Section -->
    <div class="overview-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Platforms &amp; Top Holdings</h2>
            <p class="card-subtitle">Click any platform card to filter, or add investments from any broker.</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-goto-tab="holdings">All Holdings (${
            summary.holdings.length
          })</button>
        </div>

        ${platformBarHtml}
        <div class="platform-chip-grid">
          ${platformCardsHtml || '<div class="empty-state"><p>No platforms yet.</p></div>'}
        </div>

        ${
          summary.holdings.length
            ? `<div class="table-wrap">
                <table class="nordnet-table">
                  <thead>
                    <tr>
                      <th>Instrument</th>
                      <th>Platform</th>
                      <th>Owner</th>
                      <th class="num">Market Value</th>
                      <th class="num">Return</th>
                      <th class="num">Actions</th>
                    </tr>
                  </thead>
                  <tbody>${topHoldingsHtml}</tbody>
                </table>
              </div>`
            : `<div class="empty-state">
                <p>No investments match the current filter.</p>
                <button type="button" class="btn btn-primary btn-sm" data-open-holding-modal>+ Add First Investment</button>
              </div>`
        }
      </section>

      <!-- Nordnet-style Monthly Savings / Investment Schedule Sidebar -->
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Investment Schedule</h2>
            <p class="card-subtitle">Household recurring deposits &amp; planned buys</p>
          </div>
          <button type="button" class="btn btn-secondary btn-sm" data-open-schedule-modal>+ Plan</button>
        </div>

        <div>
          <div style="display:flex;justify-content:space-between;font-size:12.5px;">
            <span>This month's progress</span>
            <strong class="num">${escapeHtml(
              formatCurrency(scheduleSummary.executedThisMonthAmount, ccy)
            )} / ${escapeHtml(formatCurrency(scheduleSummary.thisMonthTotalTarget, ccy))}</strong>
          </div>
          <div class="progress-track">
            <div class="progress-fill" style="width:${Math.min(
              100,
              scheduleSummary.thisMonthProgressPct
            ).toFixed(1)}%"></div>
          </div>
          <div style="display:flex;justify-content:space-between;font-size:11.5px;color:var(--ink-muted);">
            <span>${scheduleSummary.thisMonthProgressPct.toFixed(0)}% completed</span>
            <span>Remaining: ${escapeHtml(formatCurrency(scheduleSummary.remainingThisMonthAmount, ccy))}</span>
          </div>
        </div>

        <div class="schedule-mini-list">
          ${
            upcomingItemsHtml ||
            `<div class="empty-state">
              <p>No scheduled investments yet.</p>
              <button type="button" class="btn btn-primary btn-sm" data-open-schedule-modal>+ Create Schedule</button>
            </div>`
          }
        </div>

        <div style="margin-top:14px;display:flex;justify-content:space-between;align-items:center;">
          <span style="font-size:12px;color:var(--ink-muted);">Annualized: <strong class="num">${escapeHtml(
            formatCurrency(scheduleSummary.annualCommitment, ccy, { compact: true })
          )}</strong>/yr</span>
          <button type="button" class="btn btn-ghost btn-sm" data-goto-tab="schedule">Open Full Schedule &rarr;</button>
        </div>
      </section>
    </div>

    <!-- Allocation Breakdown Row -->
    <div class="three-col-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Asset Classes</h2>
            <p class="card-subtitle">Exposure by instrument type</p>
          </div>
        </div>
        <div id="overviewAssetDonut"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Platform Split</h2>
            <p class="card-subtitle">Nordnet vs. other platforms</p>
          </div>
        </div>
        <div id="overviewPlatformDonut"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Household Split</h2>
            <p class="card-subtitle">Ownership across members</p>
          </div>
        </div>
        <div id="overviewOwnerDonut"></div>
      </section>
    </div>
  `;

  const series = generatePerformanceSeries(
    summary.totalValue,
    summary.totalCostBasis,
    summary.totalDailyChange,
    state.timeframe
  );
  renderPerformanceChart(document.getElementById('overviewPerfChart'), series, ccy);
  renderDonutChart(document.getElementById('overviewAssetDonut'), summary.byAssetType, ccy);
  renderDonutChart(document.getElementById('overviewPlatformDonut'), summary.byPlatform, ccy);
  renderDonutChart(document.getElementById('overviewOwnerDonut'), summary.byOwner, ccy);
}

function renderHoldingsView(container, state, summary) {
  const ccy = summary.displayCurrency;
  const rowsHtml = renderHoldingsTableRows(summary.holdings, ccy, { compact: false });

  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <div>
          <h1 class="card-title">All Household Holdings</h1>
          <p class="card-subtitle">Manage investments across Nordnet, external brokers, banks, and wallets.</p>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-primary" data-open-holding-modal>+ Add Investment</button>
        </div>
      </div>

      <div class="table-toolbar">
        <input
          type="search"
          id="holdingsSearchInput"
          class="search-input"
          placeholder="Search name, ticker, platform, owner..."
          value="${escapeHtml(state.filters.search || '')}"
        />
        <div style="display:flex;gap:16px;font-size:13px;color:var(--ink-secondary);flex-wrap:wrap;">
          <span>Positions: <strong>${summary.holdings.length}</strong></span>
          <span>Total Value: <strong class="num">${escapeHtml(formatCurrency(summary.totalValue, ccy))}</strong></span>
          <span>Total Return: <strong class="num ${summary.totalGain >= 0 ? 'pos' : 'neg'}">${escapeHtml(
    formatCurrency(summary.totalGain, ccy, { showSign: true })
  )} (${escapeHtml(formatPercent(summary.totalReturnPct))})</strong></span>
        </div>
      </div>

      ${
        summary.holdings.length
          ? `<div class="table-wrap">
              <table class="nordnet-table">
                <thead>
                  <tr>
                    <th>Instrument</th>
                    <th>Platform &amp; Account</th>
                    <th>Owner</th>
                    <th class="num">Units</th>
                    <th class="num">Avg Cost</th>
                    <th class="num">Last Price</th>
                    <th class="num">Today %</th>
                    <th class="num">Market Value</th>
                    <th class="num">Total Return</th>
                    <th class="num">Weight</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>${rowsHtml}</tbody>
              </table>
            </div>`
          : `<div class="empty-state">
              <p>No holdings match your search or filters.</p>
              <button type="button" class="btn btn-primary" data-open-holding-modal>+ Add Investment</button>
            </div>`
      }
    </section>
  `;
}

function renderHoldingsTableRows(holdings, displayCurrency, { compact = false } = {}) {
  return holdings
    .map((h) => {
      const pColor = getPlatformColor(h.platform);
      const gainCls = h.unrealizedGain >= 0 ? 'pos' : 'neg';
      const dayCls = h.dailyChangePct >= 0 ? 'pos' : 'neg';

      if (compact) {
        return `
          <tr>
            <td>
              <div class="asset-cell">
                ${
                  h.ticker
                    ? `<button type="button" class="asset-title-btn" data-inspect-symbol="${escapeHtml(
                        h.ticker
                      )}" title="Inspect ${escapeHtml(h.ticker)} in Markets">${escapeHtml(
                        h.name
                      )}</button>`
                    : `<span class="asset-title">${escapeHtml(h.name)}</span>`
                }
                <span class="asset-sub">
                  ${h.ticker ? `<span class="ticker-tag">${escapeHtml(h.ticker)}</span>` : ''}
                  <span>${escapeHtml(h.assetType)}</span>
                </span>
              </div>
            </td>
            <td>
              <span class="platform-badge"><span class="pill-dot" style="background:${pColor}"></span>${escapeHtml(
          h.platform
        )}</span>
            </td>
            <td><span class="owner-badge">${escapeHtml(h.owner)}</span></td>
            <td class="num">
              <strong>${escapeHtml(formatCurrency(h.marketValue, displayCurrency))}</strong>
              ${
                h.nativeCurrency !== displayCurrency
                  ? `<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(
                      formatCurrency(h.nativeMarketValue, h.nativeCurrency)
                    )}</div>`
                  : ''
              }
            </td>
            <td class="num ${gainCls}">
              <div><strong>${escapeHtml(formatPercent(h.returnPct))}</strong></div>
              <div style="font-size:11.5px;">${escapeHtml(
                formatCurrency(h.unrealizedGain, displayCurrency, { showSign: true })
              )}</div>
            </td>
            <td class="num">
              <div class="row-actions">
                <button type="button" class="icon-btn" data-price-holding="${escapeHtml(h.id)}" title="Update price">Price</button>
                <button type="button" class="icon-btn" data-edit-holding="${escapeHtml(h.id)}">Edit</button>
              </div>
            </td>
          </tr>`;
      }

      return `
        <tr>
          <td>
            <div class="asset-cell">
              ${
                h.ticker
                  ? `<button type="button" class="asset-title-btn" data-inspect-symbol="${escapeHtml(
                      h.ticker
                    )}" title="Inspect ${escapeHtml(h.ticker)} in Markets">${escapeHtml(
                      h.name
                    )}</button>`
                  : `<span class="asset-title">${escapeHtml(h.name)}</span>`
              }
              <span class="asset-sub">
                ${h.ticker ? `<span class="ticker-tag">${escapeHtml(h.ticker)}</span>` : ''}
                <span>${escapeHtml(h.assetType)}</span>
              </span>
            </div>
          </td>
          <td>
            <span class="platform-badge"><span class="pill-dot" style="background:${pColor}"></span>${escapeHtml(
        h.platform
      )}</span>
            <div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">${escapeHtml(h.accountType)}</div>
          </td>
          <td><span class="owner-badge">${escapeHtml(h.owner)}</span></td>
          <td class="num">${h.quantity.toLocaleString('en-US', { maximumFractionDigits: 4 })}</td>
          <td class="num">${escapeHtml(formatCurrency(h.avgCost, h.nativeCurrency))}</td>
          <td class="num">${escapeHtml(formatCurrency(h.currentPrice, h.nativeCurrency))}</td>
          <td class="num ${dayCls}">${escapeHtml(formatPercent(h.dailyChangePct))}</td>
          <td class="num">
            <strong>${escapeHtml(formatCurrency(h.marketValue, displayCurrency))}</strong>
            ${
              h.nativeCurrency !== displayCurrency
                ? `<div style="font-size:11px;color:var(--ink-muted);">${escapeHtml(
                    formatCurrency(h.nativeMarketValue, h.nativeCurrency)
                  )}</div>`
                : ''
            }
          </td>
          <td class="num ${gainCls}">
            <div><strong>${escapeHtml(formatPercent(h.returnPct))}</strong></div>
            <div style="font-size:11.5px;">${escapeHtml(
              formatCurrency(h.unrealizedGain, displayCurrency, { showSign: true })
            )}</div>
          </td>
          <td class="num">${h.portfolioWeightPct.toFixed(1)}%</td>
          <td class="num">
            <div class="row-actions">
              <button type="button" class="icon-btn" data-price-holding="${escapeHtml(h.id)}">Price</button>
              <button type="button" class="icon-btn" data-edit-holding="${escapeHtml(h.id)}">Edit</button>
              <button type="button" class="icon-btn danger" data-delete-holding="${escapeHtml(h.id)}">Del</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');
}

function renderScheduleView(container, state, summary, scheduleSummary) {
  const ccy = scheduleSummary.displayCurrency;
  const todayDay = new Date().getDate();

  // Build 1-28/31 monthly execution calendar cells
  const dayBuckets = new Map();
  for (const item of scheduleSummary.items) {
    if (!item.active) continue;
    const d = item.frequency === 'once' ? item.nextDate.getDate() : Number(item.dayOfMonth) || 15;
    if (!dayBuckets.has(d)) dayBuckets.set(d, []);
    dayBuckets.get(d).push(item);
  }

  const calendarCellsHtml = Array.from({ length: 31 }, (_, i) => {
    const day = i + 1;
    const items = dayBuckets.get(day) || [];
    const dayTotal = items.reduce((sum, it) => sum + it.amountInDisplay, 0);
    const dotsHtml = items
      .map(
        (it) =>
          `<span class="cal-dot" style="background:${getPlatformColor(it.platform)}" title="${escapeHtml(
            `${it.title} (${it.platform}): ${formatCurrency(it.amount, it.currency)}`
          )}"></span>`
      )
      .join('');
    return `
      <div class="cal-day ${items.length ? 'has-items' : ''} ${day === todayDay ? 'today' : ''}">
        <span class="cal-day-num">${day}</span>
        <div class="cal-dots">${dotsHtml}</div>
        <span class="cal-amount num">${dayTotal > 0 ? escapeHtml(formatCurrency(dayTotal, ccy, { compact: true })) : ''}</span>
      </div>`;
  }).join('');

  const scheduleRowsHtml = scheduleSummary.items
    .map((item) => {
      const pColor = getPlatformColor(item.platform);
      let statusBadge = '<span class="status-badge active">Scheduled</span>';
      if (!item.active) {
        statusBadge = '<span class="status-badge paused">Paused</span>';
      } else if (item.executedThisMonth) {
        statusBadge = '<span class="status-badge executed">Done this month</span>';
      }

      return `
        <tr>
          <td>
            <div class="asset-cell">
              <span class="asset-title">${escapeHtml(item.title)}</span>
              <span class="asset-sub">
                ${item.ticker ? `<span class="ticker-tag">${escapeHtml(item.ticker)}</span>` : ''}
                <span>${item.autoExecute ? 'Automated' : 'Manual reminder'}</span>
              </span>
            </div>
          </td>
          <td>
            <span class="platform-badge"><span class="pill-dot" style="background:${pColor}"></span>${escapeHtml(
        item.platform
      )}</span>
            <div style="font-size:11px;color:var(--ink-muted);margin-top:3px;">${escapeHtml(item.accountType)}</div>
          </td>
          <td><span class="owner-badge">${escapeHtml(item.owner)}</span></td>
          <td>${escapeHtml(FREQUENCY_LABELS[item.frequency] || item.frequency)}</td>
          <td class="num">${escapeHtml(item.nextDateISO)}</td>
          <td class="num">
            <strong>${escapeHtml(formatCurrency(item.amount, item.currency))}</strong>
            ${
              item.currency !== ccy
                ? `<div style="font-size:11px;color:var(--ink-muted);">&asymp; ${escapeHtml(
                    formatCurrency(item.amountInDisplay, ccy)
                  )}</div>`
                : ''
            }
          </td>
          <td>${statusBadge}</td>
          <td class="num">
            <div class="row-actions">
              ${
                item.executedThisMonth
                  ? `<button type="button" class="icon-btn" data-undo-exec="${escapeHtml(item.id)}">Undo</button>`
                  : `<button type="button" class="icon-btn" data-exec-schedule="${escapeHtml(item.id)}" title="Mark executed &amp; update linked holding">Execute</button>`
              }
              <button type="button" class="icon-btn" data-toggle-schedule="${escapeHtml(item.id)}">${
        item.active ? 'Pause' : 'Resume'
      }</button>
              <button type="button" class="icon-btn" data-edit-schedule="${escapeHtml(item.id)}">Edit</button>
              <button type="button" class="icon-btn danger" data-delete-schedule="${escapeHtml(item.id)}">Del</button>
            </div>
          </td>
        </tr>`;
    })
    .join('');

  const proj = projectPortfolioGrowth({
    startingValue: summary.totalValue,
    monthlyContribution: scheduleSummary.monthlyCommitment,
    annualReturnPct: state.projection.annualReturnPct,
    years: state.projection.years,
  });

  container.innerHTML = `
    <section class="card">
      <div class="card-header">
        <div>
          <h1 class="card-title">Household Investment Schedule</h1>
          <p class="card-subtitle">Automated savings plans and scheduled deposits across Nordnet &amp; external platforms.</p>
        </div>
        <button type="button" class="btn btn-primary" data-open-schedule-modal>+ Add Scheduled Investment</button>
      </div>

      <div class="hero-kpis" style="margin-bottom:0;padding-bottom:0;border-bottom:none;">
        <div class="kpi-block kpi-hero">
          <span class="kpi-label">Monthly Recurring Commitment</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(scheduleSummary.monthlyCommitment, ccy))}</span>
          <span class="kpi-sub">${escapeHtml(formatCurrency(scheduleSummary.annualCommitment, ccy))} projected per year</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Executed This Month</span>
          <span class="kpi-value num pos">${escapeHtml(formatCurrency(scheduleSummary.executedThisMonthAmount, ccy))}</span>
          <span class="kpi-sub">${scheduleSummary.thisMonthProgressPct.toFixed(0)}% of monthly target</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Remaining This Month</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(scheduleSummary.remainingThisMonthAmount, ccy))}</span>
          <span class="kpi-sub">Active plans: ${scheduleSummary.activeCount}</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Next Scheduled Buy</span>
          <span class="kpi-value num">${
            scheduleSummary.nextSchedule
              ? escapeHtml(formatCurrency(scheduleSummary.nextSchedule.amount, scheduleSummary.nextSchedule.currency))
              : '—'
          }</span>
          <span class="kpi-sub">${
            scheduleSummary.nextSchedule
              ? escapeHtml(`${scheduleSummary.nextSchedule.nextDateISO} · ${scheduleSummary.nextSchedule.platform}`)
              : 'No active plans'
          }</span>
        </div>

        <div class="kpi-block">
          <span class="kpi-label">Projected (${proj.years}Y @ ${proj.annualReturnPct}%)</span>
          <span class="kpi-value num">${escapeHtml(formatCurrency(proj.finalValue, ccy, { compact: true }))}</span>
          <span class="kpi-sub pos">+${escapeHtml(formatCurrency(proj.finalGrowth, ccy, { compact: true }))} compounding</span>
        </div>
      </div>
    </section>

    <!-- Monthly Execution Calendar Strip -->
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Monthly Contribution Calendar (Days 1–31)</h2>
          <p class="card-subtitle">Visual overview of when each platform pulls or requires contributions during the month.</p>
        </div>
      </div>
      <div class="calendar-strip">${calendarCellsHtml}</div>
    </section>

    <!-- Schedule Table -->
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Scheduled Savings &amp; Purchase Rules</h2>
          <p class="card-subtitle">Click <strong>Execute</strong> when a buy completes to log it and update the linked holding's units &amp; cost basis.</p>
        </div>
      </div>
      ${
        scheduleSummary.items.length
          ? `<div class="table-wrap">
              <table class="nordnet-table">
                <thead>
                  <tr>
                    <th>Plan / Asset</th>
                    <th>Platform &amp; Account</th>
                    <th>Owner</th>
                    <th>Frequency</th>
                    <th class="num">Next Date</th>
                    <th class="num">Amount</th>
                    <th>Status</th>
                    <th class="num">Actions</th>
                  </tr>
                </thead>
                <tbody>${scheduleRowsHtml}</tbody>
              </table>
            </div>`
          : `<div class="empty-state">
              <p>No scheduled investments configured yet.</p>
              <button type="button" class="btn btn-primary" data-open-schedule-modal>+ Add First Schedule</button>
            </div>`
      }
    </section>

    <!-- Compound Wealth Projection -->
    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Household Wealth Projection Simulator</h2>
          <p class="card-subtitle">Combines your current ${escapeHtml(
            formatCurrency(summary.totalValue, ccy)
          )} portfolio with ${escapeHtml(formatCurrency(scheduleSummary.monthlyCommitment, ccy))}/mo scheduled investments.</p>
        </div>
        <div class="chart-legend-inline">
          <span class="legend-line"><span class="swatch-solid"></span> Projected Value</span>
          <span class="legend-line"><span class="swatch-dashed"></span> Contributed Principal</span>
        </div>
      </div>

      <div class="projection-controls">
        <label class="range-field">
          <span>Horizon: <strong id="projYearsLabel">${state.projection.years} years</strong></span>
          <input type="range" id="projYearsInput" min="3" max="30" step="1" value="${state.projection.years}" />
        </label>
        <label class="range-field">
          <span>Expected Return: <strong id="projReturnLabel">${state.projection.annualReturnPct}% / yr</strong></span>
          <input type="range" id="projReturnInput" min="2" max="12" step="0.5" value="${state.projection.annualReturnPct}" />
        </label>
      </div>

      <div id="scheduleProjectionChart"></div>
    </section>
  `;

  renderProjectionChart(document.getElementById('scheduleProjectionChart'), proj, ccy);
}

function renderAllocationView(container, state, summary, scheduleSummary) {
  const ccy = summary.displayCurrency;
  const schedByPlatform = new Map();
  for (const s of scheduleSummary.items) {
    if (!s.active) continue;
    schedByPlatform.set(s.platform, (schedByPlatform.get(s.platform) || 0) + s.monthlyEquivalent);
  }

  const platformRows = summary.byPlatform
    .map((p) => {
      const monthly = schedByPlatform.get(p.label) || 0;
      const gainCls = p.gain >= 0 ? 'pos' : 'neg';
      return `
        <tr>
          <td>
            <span class="platform-badge"><span class="pill-dot" style="background:${p.color}"></span>${escapeHtml(
        p.label
      )}</span>
          </td>
          <td class="num">${p.count}</td>
          <td class="num">${escapeHtml(formatCurrency(p.costBasis, ccy))}</td>
          <td class="num"><strong>${escapeHtml(formatCurrency(p.value, ccy))}</strong></td>
          <td class="num ${gainCls}">${escapeHtml(formatCurrency(p.gain, ccy, { showSign: true }))} (${escapeHtml(
        formatPercent(p.returnPct)
      )})</td>
          <td class="num">${p.sharePct.toFixed(1)}%</td>
          <td class="num">${escapeHtml(formatCurrency(monthly, ccy))}/mo</td>
        </tr>`;
    })
    .join('');

  container.innerHTML = `
    <div class="two-col-grid">
      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Platform Exposure</h2>
            <p class="card-subtitle">How household wealth is distributed across Nordnet and external platforms</p>
          </div>
        </div>
        <div id="allocPlatformDonut"></div>
      </section>

      <section class="card">
        <div class="card-header">
          <div>
            <h2 class="card-title">Asset Class Exposure</h2>
            <p class="card-subtitle">Equities, index funds, bonds, crypto, and cash</p>
          </div>
        </div>
        <div id="allocAssetDonut"></div>
      </section>
    </div>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Platform Breakdown &amp; Monthly Inflows</h2>
          <p class="card-subtitle">Side-by-side summary of holdings and recurring investment plans per platform.</p>
        </div>
        <button type="button" class="btn btn-primary btn-sm" data-open-holding-modal>+ Add Platform Investment</button>
      </div>
      ${
        summary.byPlatform.length
          ? `<div class="table-wrap">
              <table class="nordnet-table">
                <thead>
                  <tr>
                    <th>Platform</th>
                    <th class="num">Positions</th>
                    <th class="num">Cost Basis</th>
                    <th class="num">Market Value</th>
                    <th class="num">Total Return</th>
                    <th class="num">Share</th>
                    <th class="num">Scheduled / mo</th>
                  </tr>
                </thead>
                <tbody>${platformRows}</tbody>
              </table>
            </div>`
          : `<div class="empty-state"><p>No investments added yet.</p></div>`
      }
    </section>

    <section class="card">
      <div class="card-header">
        <div>
          <h2 class="card-title">Household Member Allocation</h2>
          <p class="card-subtitle">Portfolio ownership by household member</p>
        </div>
      </div>
      <div id="allocOwnerDonut"></div>
    </section>
  `;

  renderDonutChart(document.getElementById('allocPlatformDonut'), summary.byPlatform, ccy);
  renderDonutChart(document.getElementById('allocAssetDonut'), summary.byAssetType, ccy);
  renderDonutChart(document.getElementById('allocOwnerDonut'), summary.byOwner, ccy);
}

function buildScopeLabel(filters) {
  const parts = [];
  if (filters.owner && filters.owner !== 'ALL') parts.push(`Member: ${filters.owner}`);
  else parts.push('All Household Members');

  if (filters.platform && filters.platform !== 'ALL') parts.push(`Platform: ${filters.platform}`);
  else parts.push('All Platforms');

  return parts.join(' · ');
}
