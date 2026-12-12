import { employeeUi } from './employeeSharesView.js';
import { withTradeHoldings } from './tradeBook.js';
import {
  renderAirbnbView,
  renderHouseholdOverview,
  renderInvestmentsView,
  renderPensionView,
  renderPropertiesView,
  renderRentalBusinessView,
  renderSpendingView,
} from './householdViews.js';
import { getPlatformColor } from './calculations.js';
import { renderTaxView } from './taxView.js';

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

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
  // Airbnb is one shared business (both flats in one view), so the person filter is not shown there.
  const bar = document.querySelector('.context-bar');
  // Household spending shows the household; Privatudgifter has its own Janne/Christian circles.
  // Rental business is Christian's own (RENTAL_OWNER), so it has no person filter either.
  if (bar) bar.hidden = state.activeTab === 'airbnb' || state.activeTab === 'spending' || state.activeTab === 'rental';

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
  // Three choices on every tab: Both (everything, joint included), Janne, Christian.
  ownerPillsEl.innerHTML = [story('ALL', 'Both', '♥', 0), story('Janne', 'Janne', 'J', 1), story('Christian', 'Christian', 'C', 2)].join('');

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

export function renderApp(store) {
  // Holdings of accounts with imported trades come from those trades, at live prices.
  const state = withTradeHoldings(store.getState());
  const currency = state.displayCurrency;

  // Sync top controls
  const currencySelect = document.getElementById('currencySelect');
  if (currencySelect) currencySelect.value = currency;

  document.querySelectorAll('.nav-tab').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === state.activeTab);
  });
  // Phone menu: the button shows the open tab; the list marks it.
  let current = '';
  // Rows under Household spending (Overview, Lån, Boligudgifter) also match the page that is open.
  const spendingPage = ['mortgage', 'housing'].includes(state.spendingView) ? state.spendingView : 'overview';
  document.querySelectorAll('#navSheet .nav-row').forEach((row) => {
    const on = row.dataset.tab === state.activeTab && (!row.dataset.spendingView || row.dataset.spendingView === spendingPage);
    row.classList.toggle('active', on);
    if (on) {
      row.setAttribute('aria-current', 'page');
      current = row.querySelector('strong')?.textContent || '';
    } else row.removeAttribute('aria-current');
  });
  const title = document.getElementById('pageTitle');
  if (title && current) title.textContent = current;
  // Bottom bar: its own sections, or Menu for a section that lives in the menu.
  let inBar = false;
  document.querySelectorAll('.tabbar-item[data-tab]').forEach((item) => {
    const on = item.dataset.tab === state.activeTab;
    inBar = inBar || on;
    item.classList.toggle('active', on);
    if (on) item.setAttribute('aria-current', 'page');
    else item.removeAttribute('aria-current');
  });
  document.getElementById('navMenuBtn')?.classList.toggle('active', !inBar);

  renderContextBars(store);

  const mainEl = document.getElementById('mainContent');

  if (state.activeTab === 'spending') {
    renderSpendingView(mainEl, state);
  } else if (state.activeTab === 'investments') {
    renderInvestmentsView(mainEl, state, employeeUi);
  } else if (state.activeTab === 'properties') {
    renderPropertiesView(mainEl, state);
  } else if (state.activeTab === 'rental') {
    renderRentalBusinessView(mainEl, state);
  } else if (state.activeTab === 'pension') {
    renderPensionView(mainEl, state);
  } else if (state.activeTab === 'airbnb') {
    renderAirbnbView(mainEl, state);
  } else if (state.activeTab === 'tax') {
    renderTaxView(mainEl, state, employeeUi);
  } else {
    renderHouseholdOverview(mainEl, state);
  }
}

