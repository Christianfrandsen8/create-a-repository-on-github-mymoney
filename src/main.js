import {
  ASSET_TYPES,
  SUPPORTED_CURRENCIES,
  formatCurrency,
  formatPercent,
} from './calculations.js';
import { moveQubeAsk } from './qubeAsk.js';
import {
  CURATED_INSTRUMENTS,
  buildFallbackSeries,
  buildOrderBook,
  clearMarketCaches,
  fetchInstrumentDetail,
  fetchYahooJson,
  getExchangeMeta,
  mapCategoryToHoldingAssetType,
  mapQuoteTypeToCategory,
  refreshInstrumentQuotes,
  searchMarketInstruments,
} from './marketData.js';
import { updateMarketBrowserDom } from './marketsView.js';
import { PortfolioStore } from './store.js';
import {
  getDuePurchases,
  normalizeDailyOpens,
  normalizeHistory,
  parsePlanHistory,
  pickOpeningPrice,
} from './employeeShares.js';
import { contributionLabel, employeeUi, renderBreakEvenPlot, renderSellQuote, renderSellTiming, sellPctLabel } from './employeeSharesView.js';
import * as demant from './demantTransactions.js';
import { planForMonth, planSnapshot, planStepTrade } from './investmentPlanView.js';
import { accountChoices, buildTradeRow, buildTradeUpdate, checkTradeForm, createAccount, loadAccounts, newAccountFor, saveTrade, tradeFormValues, updateTrade } from './tradeEntry.js';
import { DEMO_HOLDING_IDS, parsePlanImport } from './investmentPlan.js';
import { pendingAirbnb, priceLine, readAirbnbFile, setPendingAirbnb } from './airbnbView.js';
import { addStarReview, manualStay, parseAirbnbLink } from './airbnb.js';
import { airbnbDb, airbnbSource, airbnbToMove, loadAirbnb, saveAirbnb } from './airbnbDb.js';
import { logout, requireCloudLogin, requireLogin } from './auth.js';
import { isCloudConfigured } from './config.js';
import { initImportView } from './importView.js';
import { initCardExport } from './exportCards.js';
import { bankBook, loadBank, prepareBankUpload, saveBankUpload } from './bankBook.js';
import { budgetBook, budgetLines, budgetOn, loadBudget, saveBudgetLines } from './budgetBook.js';
import { loadSuggestions, setSuggestionStatus } from './suggestions.js';
import { PRIVATE_TABLE, SHARED_TABLE } from './sharedCosts.js';
import { restoreForms, snapshotForms } from './keepForm.js';
import { clearPending, notePick, pendingByKind, pendingCount, renderPendingBar, resetPending, restorePending } from './pendingMoves.js';
import { readCuts, readSplit } from './housing.js';
import {
  deleteLoanPayment,
  deleteLoanRate,
  loanBook,
  loadLoans,
  saveEjendomsejer,
  saveEjendom,
  saveEjendomsskat,
  saveEjendomsvurdering,
  saveLoan,
  saveLoanPayment,
  saveLoanPayments,
  saveLoanRate,
} from './loanBook.js';
import { loadRentals, rentalBook } from './rentalBook.js';
import { rentalPostings } from './taxes.js';
import { loadRentalCash, rentalTaxPostings, saveRentalPick } from './rentalCashBook.js';
import { escapeHtml, renderApp } from './ui.js';
import {
  addShareIncome,
  deleteShareIncome,
  loadSkatteopgoerelse,
  loadTradeBook,
  refreshHistory,
  refreshIdeaQuotes,
  refreshQuotes,
  saveSkatteopgoerelse,
  tradeBook,
  withTradeHoldings,
} from './tradeBook.js';

const store = new PortfolioStore();
// The app always opens on Overview, like a bank app; an import link below can pick another tab.
store.getState().activeTab = 'overview';
store.getState().displayCurrency = 'DKK';

// A one-tap import link (#plan-import=...) is kept until the user saves or dismisses it
// on the Plan tab; the data is in the link only, never in the repo.
const PLAN_IMPORT_KEY = 'mymoney_pending_plan_import';
// Airbnb's monthly earnings report handed over as a link (#airbnb-import=...): shown on the
// Airbnb tab and only saved when the user taps Save.
if (location.hash.startsWith('#airbnb-import=')) {
  const data = parseAirbnbLink(location.hash.slice('#airbnb-import='.length));
  setPendingAirbnb(data ? { bookings: [], months: data.months, reviews: data.reviews, errors: [], fileName: data.label || 'Airbnb earnings report' } : { bookings: [], months: [], errors: ['The link could not be read.'] });
  history.replaceState(null, '', location.pathname + location.search);
  store.getState().activeTab = 'airbnb';
}
if (location.hash.startsWith('#plan-import=')) {
  try {
    sessionStorage.setItem(PLAN_IMPORT_KEY, location.hash.slice('#plan-import='.length));
  } catch {
    // Private mode without storage: the card is simply not shown.
  }
  history.replaceState(null, '', location.pathname + location.search);
  store.getState().activeTab = 'investments';
  store.getState().investmentsView = 'plan';
}
let deferredInstallPrompt = null;

const HOLDING_SYMBOL_ALIASES = {
  'NOVO-B': 'NOVO-B.CO',
  BTC: 'BTC-USD',
  ETH: 'ETH-USD',
  VWCE: 'VWCE.DE',
  'NORD-GLOB': '0P0001I62B.IR',
};

const marketState = {
  query: '',
  category: 'ALL',
  searchResults: CURATED_INSTRUMENTS,
  sourcesUsed: ['TradingView', 'Yahoo Finance', 'CoinGecko', 'ECB FX'],
  selectedSymbol: 'NVDA',
  timeframe: '5Y',
  detailTab: 'overview',
  detail: null,
  loading: false,
  syncing: false,
  searching: false,
  areaFill: true,
  showGrid: true,
  compareBenchmark: false,
  compareSeries: null,
  mobileShowDetail: false,
};

let marketSearchTimer = null;
let marketRequestSeq = 0;
let marketSearchSeq = 0;
let marketSearchAbort = null;
let marketDetailAbort = null;

function resolveMarketSymbol(rawSymbol) {
  const upper = String(rawSymbol || '').trim().toUpperCase();
  return HOLDING_SYMBOL_ALIASES[upper] || upper || 'NVDA';
}

/** Open or close a foldable row (data-sc-fold) and its parts; closing closes the parts' own folds too. */
function setSharedFold(row, open) {
  row.setAttribute('aria-expanded', String(open));
  row.closest('table, .sc-chart').querySelectorAll(`[data-sc-part="${CSS.escape(row.dataset.scFold)}"]`).forEach((r) => {
    r.classList.toggle('sc-folded', !open);
    if (!open && r.dataset.scFold && r.getAttribute('aria-expanded') === 'true') setSharedFold(r, false);
  });
}

function rerender() {
  // Keep open sections, half-typed figures and the scroll position (the budget form) across the redraw.
  const mainEl = document.getElementById('mainContent');
  const kept = snapshotForms(mainEl);
  const scrollY = window.scrollY;
  // Rows opened to their postings (data-sc-fold) stay open, so a moved posting is seen moving.
  const folds = mainEl ? [...mainEl.querySelectorAll('[data-sc-fold][aria-expanded="true"]')].map((r) => r.dataset.scFold) : [];
  renderApp(store, marketState);
  if (mainEl) {
    for (const key of folds) {
      const row = mainEl.querySelector(`[data-sc-fold="${CSS.escape(key)}"]`);
      if (row && row.getAttribute('aria-expanded') !== 'true') setSharedFold(row, true);
    }
  }
  if (kept && (kept.open.length || kept.values.length || kept.focus)) {
    restoreForms(mainEl, kept);
    refreshBudgetApprove(mainEl);
    if (window.scrollY !== scrollY) window.scrollTo(0, scrollY);
  }
  // Categories picked but not saved yet (Privatudgifter, Boligudgifter) stay picked.
  restorePending(mainEl);
  // Save today's value once a day for the plan's return chart.
  const snap = planSnapshot(withTradeHoldings(store.getState()));
  if (snap.value > 0) store.recordPlanSnapshot(snap);
}

function refreshMarketBrowserInPlace() {
  if (store.getState().activeTab !== 'markets') return;
  const mainEl = document.getElementById('mainContent');
  if (!updateMarketBrowserDom(mainEl, store, marketState)) {
    rerender();
  }
}

function buildInstantPreviewDetail(targetSymbol, timeframe, hint) {
  if (!hint) return null;
  const ex = getExchangeMeta(hint.exchange, hint.exchangeDisplay, targetSymbol);
  const price = Number(hint.price) || 100;
  const returnsHint = hint.returnsHint || {};
  return {
    symbol: targetSymbol,
    name: hint.name || hint.shortName || targetSymbol,
    shortName: hint.shortName || hint.name || targetSymbol,
    category: hint.category || mapQuoteTypeToCategory('', targetSymbol),
    exchange: hint.exchange || '',
    exchangeDisplay: hint.exchangeDisplay || ex.name,
    flag: hint.flag || ex.flag,
    currency: hint.currency || 'USD',
    price,
    dailyChangePct: hint.dailyChangePct ?? 0,
    dailyChangeAbs: hint.dailyChangeAbs ?? 0,
    extendedPrice: hint.extendedPrice ?? null,
    extendedChangePct: hint.extendedChangePct ?? null,
    extendedChangeAbs: hint.extendedChangeAbs ?? null,
    extendedLabel: hint.extendedLabel || '',
    dayLow: hint.dayLow ?? null,
    dayHigh: hint.dayHigh ?? null,
    week52Low: hint.week52Low ?? null,
    week52High: hint.week52High ?? null,
    volume: hint.volume ?? 0,
    marketCap: hint.marketCap ?? null,
    peRatio: hint.peRatio ?? null,
    dividendYieldPct: hint.dividendYieldPct ?? null,
    sector: hint.sector || '',
    industry: hint.industry || '',
    badgeColor: hint.badgeColor || '#00A9E0',
    summary: hint.summary || `${hint.name || targetSymbol} tradable market instrument (${targetSymbol}).`,
    analystConsensus: hint.analystConsensus || null,
    returnsByTimeframe: { ...returnsHint },
    points: buildFallbackSeries({ ...hint, symbol: targetSymbol, price, returnsHint }, timeframe),
    news: [],
    orderBook: buildOrderBook(price, hint.currency || 'USD'),
    source: hint.isLive ? `${hint.source || 'TradingView'} (Live)` : 'Reference Cache',
    isLive: Boolean(hint.isLive),
  };
}

async function refreshCuratedMarketList(force = false) {
  const updated = await refreshInstrumentQuotes(CURATED_INSTRUMENTS, { force });
  if (!String(marketState.query || '').trim()) {
    marketState.searchResults = updated;
    refreshMarketBrowserInPlace();
  }
}

async function loadMarketInstrument(symbol, { timeframe = marketState.timeframe, forceRefresh = false, showMobileDetail = false } = {}) {
  const targetSymbol = resolveMarketSymbol(symbol);
  marketState.selectedSymbol = targetSymbol;
  marketState.timeframe = timeframe;
  if (showMobileDetail) marketState.mobileShowDetail = true;

  if (forceRefresh) clearMarketCaches();
  if (marketDetailAbort) marketDetailAbort.abort();
  marketDetailAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

  const hint =
    marketState.searchResults.find((x) => x.symbol.toUpperCase() === targetSymbol) ||
    CURATED_INSTRUMENTS.find((x) => x.symbol.toUpperCase() === targetSymbol) ||
    null;

  const seq = ++marketRequestSeq;
  const sameSymbolDetail =
    marketState.detail && marketState.detail.symbol.toUpperCase() === targetSymbol
      ? marketState.detail
      : null;

  if (sameSymbolDetail && !forceRefresh) {
    // Switching timeframe on an already loaded instrument: keep current detail visible while syncing
    marketState.loading = false;
    marketState.syncing = true;
  } else if (hint) {
    // Instant 0ms preview from search hit / curated directory while live chart & news load
    marketState.detail = buildInstantPreviewDetail(targetSymbol, timeframe, hint);
    marketState.loading = false;
    marketState.syncing = true;
  } else {
    marketState.loading = true;
    marketState.syncing = true;
  }

  if (store.getState().activeTab === 'markets') {
    rerenderPreservingSearchInput();
  }

  try {
    const detail = await fetchInstrumentDetail(targetSymbol, timeframe, {
      baseHint: hint,
      signal: marketDetailAbort?.signal || null,
      forceRefresh,
    });
    if (seq !== marketRequestSeq) return;
    marketState.detail = detail;
    if (marketState.compareBenchmark && targetSymbol !== '^GSPC') {
      const bench = await fetchInstrumentDetail('^GSPC', timeframe, {
        signal: marketDetailAbort?.signal || null,
      });
      if (seq === marketRequestSeq) marketState.compareSeries = bench.points;
    } else {
      marketState.compareSeries = null;
    }
  } finally {
    if (seq === marketRequestSeq) {
      marketState.loading = false;
      marketState.syncing = false;
      if (store.getState().activeTab === 'markets') {
        rerenderPreservingSearchInput();
      }
    }
  }
}

/**
 * A Ret budget input differs from what is saved. An empty data-was means no saved budget, so any
 * figure typed there counts, a 0 included (saved as a real 0, not left as "not entered").
 */
function budgetInputChanged(input, num) {
  return String(input.dataset.was) === '' ? String(input.value).trim() !== '' : num(input.value) !== num(input.dataset.was);
}

/** Budget form: ✓ on a line is active while one of its figures differs from the saved budget. */
function refreshBudgetApprove(root) {
  if (!root) return;
  const rows = root.matches && root.matches('[data-budget-row]') ? [root] : root.querySelectorAll('[data-budget-row]');
  const num = (v) => Math.max(0, Number(String(v).replace(',', '.')) || 0);
  for (const row of rows) {
    const btn = row.querySelector('[data-budget-approve]');
    if (btn) btn.disabled = ![...row.querySelectorAll('input[data-was]')].some((i) => budgetInputChanged(i, num));
  }
}

function rerenderPreservingSearchInput() {
  const prev = document.activeElement;
  const wasMarketSearch = prev && prev.id === 'marketSearchInput';
  const selStart = wasMarketSearch ? prev.selectionStart : null;
  const selEnd = wasMarketSearch ? prev.selectionEnd : null;
  rerender();
  if (wasMarketSearch) {
    const inp = document.getElementById('marketSearchInput');
    if (inp) {
      inp.focus();
      if (selStart !== null && selEnd !== null) inp.setSelectionRange(selStart, selEnd);
    }
  }
}

async function runMarketSearch(queryText, { selectFirstOnResolve = false } = {}) {
  marketState.query = queryText;
  const q = String(queryText || '').trim();
  if (marketSearchAbort) marketSearchAbort.abort();

  if (!q) {
    marketState.searching = false;
    const res = await searchMarketInstruments('');
    marketState.searchResults = res.results;
    marketState.sourcesUsed = ['TradingView', 'Yahoo Finance', 'CoinGecko', 'ECB FX'];
    refreshMarketBrowserInPlace();
    return;
  }

  // Instant local match while async live search resolves (without destroying input or chart)
  const lower = q.toLowerCase();
  const baseList = (await searchMarketInstruments('')).results || CURATED_INSTRUMENTS;
  marketState.searchResults = baseList.filter((item) =>
    `${item.symbol} ${item.name} ${item.shortName} ${item.category} ${item.exchangeDisplay}`
      .toLowerCase()
      .includes(lower)
  );
  marketState.searching = true;
  refreshMarketBrowserInPlace();

  const seq = ++marketSearchSeq;
  marketSearchAbort = typeof AbortController !== 'undefined' ? new AbortController() : null;

  try {
    const res = await searchMarketInstruments(q, {
      signal: marketSearchAbort?.signal || null,
    });
    if (seq !== marketSearchSeq || marketState.query !== queryText) return;
    marketState.searchResults = res.results;
    marketState.sourcesUsed = res.sourcesUsed.length ? res.sourcesUsed : ['Directory'];
    marketState.searching = false;
    refreshMarketBrowserInPlace();
    if (selectFirstOnResolve && res.results.length) {
      loadMarketInstrument(res.results[0].symbol, { showMobileDetail: true });
    }
  } catch {
    if (seq === marketSearchSeq) {
      marketState.searching = false;
      refreshMarketBrowserInPlace();
    }
  }
}

function isStandaloneApp() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function updatePwaInstallUI() {
  const headerBtn = document.getElementById('installAppHeaderBtn');
  const settingsBtn = document.getElementById('installAppSettingsBtn');
  const statusEl = document.getElementById('pwaStatusText');
  const canPromptInstall = Boolean(deferredInstallPrompt) && !isStandaloneApp();

  [headerBtn, settingsBtn].forEach((btn) => {
    if (btn) btn.classList.toggle('hidden', !canPromptInstall);
  });

  if (!statusEl) return;
  if (isStandaloneApp()) {
    statusEl.textContent =
      'Running as an installed app. Portfolio data is saved locally and cached for offline use.';
  } else if (canPromptInstall) {
    statusEl.textContent =
      'Ready to install on this device for quick launch and offline access.';
  } else if (/iPad|iPhone|iPod/i.test(navigator.userAgent)) {
    statusEl.textContent =
      'To install on iPhone/iPad: tap Share in Safari, then choose Add to Home Screen.';
  } else {
    statusEl.textContent =
      'Offline caching is active. Use your browser menu (Install app / Add to Home screen) to install.';
  }
}

async function triggerInstallPrompt() {
  if (!deferredInstallPrompt) return;
  deferredInstallPrompt.prompt();
  const choice = await deferredInstallPrompt.userChoice;
  deferredInstallPrompt = null;
  updatePwaInstallUI();
  if (choice && choice.outcome === 'accepted') {
    showToast('Installing MyMoney app...');
  }
}

function initPWA() {
  updatePwaInstallUI();

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredInstallPrompt = e;
    updatePwaInstallUI();
  });

  window.addEventListener('appinstalled', () => {
    deferredInstallPrompt = null;
    updatePwaInstallUI();
    showToast('MyMoney installed as an app');
  });

  if ('serviceWorker' in navigator) {
    const register = () =>
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    if (document.readyState === 'complete') register();
    else window.addEventListener('load', register);
  }
  watchForNewVersion();
  initCardExport();
}

/**
 * New versions show up at once. The app's files come from the service worker's cache, one cache
 * per version (CACHE_NAME in sw.js), so the worker is asked for a new sw.js when the app starts,
 * whenever it comes back to the screen, and every 2 minutes while it is open. A new worker
 * fetches the new files and takes over (controllerchange): the app then reloads by itself when
 * it has just started or come back (nothing is being typed then); while in use it shows a button
 * to reload. A phone otherwise keeps the old app in memory until it is really closed.
 */
function watchForNewVersion() {
  const sw = navigator.serviceWorker;
  if (!sw) return;
  const QUIET_MS = 15000;
  let hadController = Boolean(sw.controller);
  let quietSince = Date.now();
  let offered = false;
  sw.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true; // the first install: this page is already the newest
      return;
    }
    if (document.visibilityState !== 'visible' || Date.now() - quietSince < QUIET_MS) return location.reload();
    if (offered) return;
    offered = true;
    const bar = document.createElement('div');
    bar.className = 'update-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML = '<span>Der er en ny version af appen.</span><button type="button" class="btn btn-primary btn-sm">Opdatér nu</button>';
    bar.querySelector('button').addEventListener('click', () => location.reload());
    document.body.appendChild(bar);
  });
  const check = async () => {
    try {
      const reg = await sw.getRegistration();
      await reg?.update();
    } catch {
      /* offline: try again later */
    }
  };
  const comeBack = () => {
    quietSince = Date.now();
    check();
  };
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') comeBack();
  });
  window.addEventListener('pageshow', (e) => {
    if (e.persisted) comeBack();
  });
  setInterval(() => {
    if (document.visibilityState === 'visible') check();
  }, 2 * 60 * 1000);
}

function showToast(message) {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  el.className = 'toast';
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3000);
}

function openModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.remove('hidden');
}

function closeModal(id) {
  const el = document.getElementById(id);
  if (el) el.classList.add('hidden');
}

function closeAllModals() {
  document.querySelectorAll('.modal-backdrop').forEach((m) => m.classList.add('hidden'));
}

function populateSelectOptions(selectEl, items, { addCustomOption = null } = {}) {
  if (!selectEl) return;
  const opts = items.map(
    (item) => `<option value="${escapeHtml(item)}">${escapeHtml(item)}</option>`
  );
  if (addCustomOption) {
    opts.push(`<option value="__CUSTOM__">${escapeHtml(addCustomOption)}</option>`);
  }
  selectEl.innerHTML = opts.join('');
}

function updateHoldingLivePreview() {
  const qty = Number(document.getElementById('holdingQuantity').value) || 0;
  const avg = Number(document.getElementById('holdingAvgCost').value) || 0;
  const price = Number(document.getElementById('holdingCurrentPrice').value) || 0;
  const ccy = document.getElementById('holdingCurrency').value || 'NOK';

  const marketVal = qty * price;
  const costBasis = qty * avg;
  const gain = marketVal - costBasis;
  const pct = costBasis > 0 ? (gain / costBasis) * 100 : 0;
  const cls = gain >= 0 ? 'pos' : 'neg';

  document.getElementById('holdingLivePreview').innerHTML = `
    <div>Market Value: <strong class="num">${escapeHtml(formatCurrency(marketVal, ccy))}</strong></div>
    <div>Cost Basis: <strong class="num">${escapeHtml(formatCurrency(costBasis, ccy))}</strong></div>
    <div>Unrealized Return: <strong class="num ${cls}">${escapeHtml(
      formatCurrency(gain, ccy, { showSign: true })
    )} (${escapeHtml(formatPercent(pct))})</strong></div>
  `;
}

function openHoldingModal(holdingId = null, prefill = null) {
  const state = store.getState();
  const platforms = store.getAllPlatforms();
  const owners = store.getAllOwners();

  populateSelectOptions(document.getElementById('holdingAssetType'), ASSET_TYPES);
  populateSelectOptions(document.getElementById('holdingPlatformSelect'), platforms, {
    addCustomOption: '+ Other / Custom Platform...',
  });
  populateSelectOptions(document.getElementById('holdingOwnerSelect'), owners, {
    addCustomOption: '+ New Household Member...',
  });
  populateSelectOptions(document.getElementById('holdingCurrency'), SUPPORTED_CURRENCIES);

  document.getElementById('customPlatformWrap').classList.add('hidden');
  document.getElementById('holdingCustomPlatform').value = '';
  document.getElementById('customOwnerWrap').classList.add('hidden');
  document.getElementById('holdingCustomOwner').value = '';

  const holding = holdingId ? state.holdings.find((h) => h.id === holdingId) : null;

  document.getElementById('holdingModalTitle').textContent = holding
    ? 'Edit Investment'
    : prefill && (prefill.shortName || prefill.name)
      ? `Buy ${prefill.shortName || prefill.name}`
      : prefill && prefill.platform
        ? `Add holding at ${prefill.platform}`
        : 'Add Investment';
  document.getElementById('holdingId').value = holding ? holding.id : '';
  document.getElementById('holdingName').value = holding
    ? holding.name
    : prefill
      ? prefill.name || ''
      : '';
  document.getElementById('holdingTicker').value = holding
    ? holding.ticker
    : prefill
      ? prefill.ticker || ''
      : '';
  document.getElementById('holdingAssetType').value = holding
    ? holding.assetType
    : prefill
      ? prefill.assetType || 'Stocks'
      : 'Index Fund';
  document.getElementById('holdingPlatformSelect').value = holding
    ? holding.platform
    : prefill && prefill.platform
      ? prefill.platform
      : state.filters.platform !== 'ALL'
      ? state.filters.platform
      : 'Nordnet';
  document.getElementById('holdingAccountType').value = holding
    ? holding.accountType
    : 'ASK (Share Savings)';
  document.getElementById('holdingOwnerSelect').value = holding
    ? holding.owner
    : prefill && prefill.owner
      ? prefill.owner
      : state.filters.owner !== 'ALL'
      ? state.filters.owner
      : owners[0] || 'Joint';
  const targetCurrency = holding
    ? holding.currency
    : prefill && SUPPORTED_CURRENCIES.includes(prefill.currency)
      ? prefill.currency
      : state.displayCurrency;
  document.getElementById('holdingCurrency').value = targetCurrency;
  document.getElementById('holdingQuantity').value = holding ? holding.quantity : '';
  document.getElementById('holdingAvgCost').value = holding
    ? holding.avgCost
    : prefill && prefill.price
      ? prefill.price
      : '';
  document.getElementById('holdingCurrentPrice').value = holding
    ? holding.currentPrice
    : prefill && prefill.price
      ? prefill.price
      : '';
  document.getElementById('holdingDailyChangePct').value = holding
    ? holding.dailyChangePct
    : prefill && Number.isFinite(prefill.dailyChangePct)
      ? prefill.dailyChangePct
      : 0;
  document.getElementById('holdingNotes').value = holding ? holding.notes || '' : '';

  updateHoldingLivePreview();
  openModal('holdingModal');
}

function toggleScheduleDateFields() {
  const freq = document.getElementById('scheduleFrequency').value;
  const isOnce = freq === 'once';
  document.getElementById('scheduleDayWrap').classList.toggle('hidden', isOnce);
  document.getElementById('scheduleDateWrap').classList.toggle('hidden', !isOnce);
}

function openScheduleModal(scheduleId = null, prefill = null) {
  const state = store.getState();
  const platforms = store.getAllPlatforms();
  const owners = store.getAllOwners();

  populateSelectOptions(document.getElementById('schedulePlatformSelect'), platforms, {
    addCustomOption: '+ Other / Custom Platform...',
  });
  populateSelectOptions(document.getElementById('scheduleOwnerSelect'), owners);
  populateSelectOptions(document.getElementById('scheduleCurrency'), SUPPORTED_CURRENCIES);

  const linkSelect = document.getElementById('scheduleHoldingId');
  linkSelect.innerHTML = [
    '<option value="">— Not linked (new or cash contribution) —</option>',
    ...state.holdings.map(
      (h) =>
        `<option value="${escapeHtml(h.id)}">${escapeHtml(h.name)} (${escapeHtml(h.platform)})</option>`
    ),
  ].join('');

  document.getElementById('scheduleCustomPlatformWrap').classList.add('hidden');
  document.getElementById('scheduleCustomPlatform').value = '';

  const item = scheduleId ? state.schedules.find((s) => s.id === scheduleId) : null;
  document.getElementById('scheduleModalTitle').textContent = item
    ? 'Edit Scheduled Investment'
    : 'Add Investment Schedule';

  document.getElementById('scheduleId').value = item ? item.id : '';
  document.getElementById('scheduleTitle').value = item
    ? item.title
    : prefill
      ? `${prefill.shortName || prefill.name} Plan`
      : '';
  document.getElementById('scheduleHoldingId').value = item ? item.holdingId || '' : '';
  document.getElementById('scheduleTicker').value = item
    ? item.ticker || ''
    : prefill
      ? prefill.ticker || ''
      : '';
  document.getElementById('schedulePlatformSelect').value = item
    ? item.platform
    : state.filters.platform !== 'ALL'
      ? state.filters.platform
      : 'Nordnet';
  document.getElementById('scheduleOwnerSelect').value = item
    ? item.owner
    : state.filters.owner !== 'ALL'
      ? state.filters.owner
      : owners[0] || 'Joint';
  document.getElementById('scheduleAccountType').value = item ? item.accountType || '' : '';
  document.getElementById('scheduleAmount').value = item ? item.amount : '';
  document.getElementById('scheduleCurrency').value = item
    ? item.currency
    : prefill && SUPPORTED_CURRENCIES.includes(prefill.currency)
      ? prefill.currency
      : state.displayCurrency;
  document.getElementById('scheduleFrequency').value = item ? item.frequency : 'monthly';
  document.getElementById('scheduleDayOfMonth').value = item ? item.dayOfMonth || 15 : 15;
  document.getElementById('scheduleSpecificDate').value =
    item && item.specificDate ? item.specificDate : new Date().toISOString().slice(0, 10);
  document.getElementById('scheduleAutoExecute').checked = item ? item.autoExecute : true;
  document.getElementById('scheduleActive').checked = item ? item.active : true;
  document.getElementById('scheduleNotes').value = item ? item.notes || '' : '';

  toggleScheduleDateFields();
  openModal('scheduleModal');
}

function openPriceModal(holdingId) {
  const holding = store.getState().holdings.find((h) => h.id === holdingId);
  if (!holding) return;
  document.getElementById('priceHoldingId').value = holding.id;
  document.getElementById('priceModalSubtitle').textContent = `${holding.name} (${holding.platform})`;
  document.getElementById('quickPriceCurrency').textContent = holding.currency;
  document.getElementById('quickNewPrice').value = holding.currentPrice;
  document.getElementById('quickDailyPct').value = holding.dailyChangePct || 0;
  openModal('priceModal');
}

function renderSettingsMembers() {
  const members = store.getAllOwners();
  const listEl = document.getElementById('settingsMembersList');
  if (!listEl) return;
  listEl.innerHTML = members
    .map((m) => `<span class="owner-badge">${escapeHtml(m)}</span>`)
    .join('');
}

function openSettingsModal() {
  renderSettingsMembers();
  updatePwaInstallUI();
  openModal('settingsModal');
}

function downloadFile(filename, content, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---- Employee shares: live price and automatic monthly purchases ----

// Signed-in Supabase client when the database is used; Demant trades then live in the
// demant_transactions table and are added through its add_demant_transaction function.
let demantDb = null;

async function reloadDemantTrades({ migrate = false, quiet = false } = {}) {
  if (!demantDb) return;
  const trades = async () => {
    let rows = await demant.fetchTrades(demantDb);
    if (migrate && !rows.length && !store.getEmployeePlan().isDemo) {
      // First run with the table: move trades saved in the old app data into it.
      const plan = store.getEmployeePlan();
      const ccy = plan.settings.currency || 'DKK';
      const trades = [
        ...plan.purchases.filter((p) => p.source !== 'auto').map((p) => demant.purchaseToTrade(p, ccy)),
        ...plan.sales.map((x) => demant.saleToTrade(x, ccy)),
      ].filter((t) => t.shares > 0);
      if (trades.length) {
        await demant.addTrades(demantDb, trades);
        rows = await demant.fetchTrades(demantDb);
        showToast(`Moved ${trades.length} Demant trades into the database`);
      }
    }
    store.setEmployeeTransactions(demant.rowsToPlan(rows));
    updatePendingBadge();
  };
  await Promise.all([
    trades().catch((err) => {
      if (!quiet) showToast(`Could not load Demant trades: ${err.message}`);
    }),
    reloadSalaries({ quiet }),
  ]);
}

/**
 * Salary history from the database. The salary that applies now is also copied into the
 * plan settings, which the contribution cap and the summary figures read.
 */
async function reloadSalaries({ quiet = false } = {}) {
  if (!demantDb) return;
  try {
    employeeUi.salaries = await demant.fetchSalaries(demantDb);
  } catch (err) {
    employeeUi.salaries = null;
    if (!quiet) showToast(`Could not load the salary history: ${err.message}`);
    return;
  }
  const now = demant.salaryFor(employeeUi.salaries, new Date().toISOString().slice(0, 10));
  const { settings } = store.getEmployeePlan();
  if (now && (settings.grossMonthlySalary !== now.grossSalary || settings.contributionPct !== now.contributionPct)) {
    store.updateEmployeePlanSettings({ grossMonthlySalary: now.grossSalary, contributionPct: now.contributionPct });
  } else {
    rerender();
  }
}

/** Number of Demant trades waiting for approval, shown on the Employee Shares tab. */
/** Opens (a <details>), scrolls to and briefly highlights the element with this id, once rendered. */
function gotoElement(id, tries = 10) {
  // A budget line id (budget-shared-… / budget-private-…) that the form doesn't have: the form itself.
  const fallback = id.startsWith('budget-private-') ? 'privateBudgetEdit' : id.startsWith('budget-shared-') ? 'sharedBudgetEdit' : null;
  const el = document.getElementById(id) || (fallback ? document.getElementById(fallback) : null);
  if (!el) {
    if (tries > 0) setTimeout(() => gotoElement(id, tries - 1), 150);
    return;
  }
  for (let d = el; d; d = d.parentElement) if (d.tagName === 'DETAILS') d.open = true;
  el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  el.classList.remove('goto-flash');
  void el.offsetWidth;
  el.classList.add('goto-flash');
  setTimeout(() => el.classList.remove('goto-flash'), 2400);
}

function updatePendingBadge() {
  const count = (store.getEmployeePlan().pending || []).length;
  const menuBtn = document.getElementById('navMenuBtn');
  if (menuBtn) menuBtn.classList.toggle('has-badge', count > 0);
  document.querySelectorAll('[data-tab="investments"]').forEach((tab) => {
    let badge = tab.querySelector('.nav-badge');
    if (!count) {
      if (badge) badge.remove();
      return;
    }
    if (!badge) {
      badge = document.createElement('span');
      badge.className = 'nav-badge';
      // In the phone menu the badge goes after the tab's name.
      (tab.querySelector('.nav-row-text strong') || tab).appendChild(badge);
    }
    badge.textContent = String(count);
    badge.title = `${count} Demant trade${count > 1 ? 's' : ''} to approve`;
  });
}

// ---- Register a trade from the Plan's to-do list ----

const escAttr = (v) =>
  String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Symbol already used for this ISIN in the trades, so live prices work for a new buy too. */
function knownSymbol(isin) {
  if (!isin) return '';
  const row = (tradeBook.rows || []).find((r) => r.isin === isin && r.symbol);
  return row ? row.symbol : '';
}

/** Corrects a trade typed in earlier, in the same form as a new one. */
function openTradeEdit(id) {
  const row = (tradeBook.rows || []).find((r) => r.manual && String(r.id) === id);
  if (row) openTradeModal(null, null, { type: row.type, owner: row.owner, kind: row.account_type, title: row.security_name || '' }, row);
}

/** The trade form: a new trade for a step of the month's plan, or `editing`, a stored trade to correct. */
async function openTradeModal(month, stepId, trade, editing = null) {
  document.getElementById('tradeModal')?.remove();
  const today = new Date().toISOString().slice(0, 10);
  const wrap = document.createElement('div');
  wrap.id = 'tradeModal';
  wrap.className = 'modal-backdrop';
  wrap.setAttribute('role', 'dialog');
  wrap.setAttribute('aria-modal', 'true');
  wrap.setAttribute('aria-labelledby', 'tradeModalTitle');
  const v = editing
    ? tradeFormValues(editing)
    : { type: trade.type, date: today, name: trade.name, isin: trade.isin, quantity: trade.quantity ? String(trade.quantity).replace('.', ',') : '', price: '', priceCurrency: '', amount: '', fees: '', symbol: trade.symbol || knownSymbol(trade.isin) };
  const amountHint = trade.amount ? `Plan: about ${Math.round(trade.amount).toLocaleString('da-DK')}` : '';
  wrap.innerHTML = `
    <div class="modal-card">
      <div class="modal-header">
        <div>
          <h2 id="tradeModalTitle">${editing ? 'Edit' : 'Register'} the ${trade.type === 'sell' ? 'sale' : 'purchase'}</h2>
          <p class="modal-subtitle">${escAttr(trade.title)}. Enter the numbers from the trade confirmation.</p>
        </div>
        <button type="button" class="icon-close" data-trade-close aria-label="Close">&times;</button>
      </div>
      <form id="tradeForm" class="modal-form" novalidate>
        <div class="form-grid">
          <div class="form-field span-2"><label for="tfAccount">Account</label><select id="tfAccount" name="account" disabled><option>Loading accounts…</option></select></div>
          <div class="form-field"><label for="tfType">Trade</label><select id="tfType" name="type"><option value="buy" ${v.type === 'buy' ? 'selected' : ''}>Buy</option><option value="sell" ${v.type === 'sell' ? 'selected' : ''}>Sell</option></select></div>
          <div class="form-field"><label for="tfDate">Date</label><input id="tfDate" name="date" type="date" value="${escAttr(v.date)}" required></div>
          <div class="form-field span-2"><label for="tfName">Name</label><input id="tfName" name="name" type="text" value="${escAttr(v.name)}" placeholder="e.g. iShares Copper Miners UCITS ETF"></div>
          <div class="form-field"><label for="tfIsin">ISIN</label><input id="tfIsin" name="isin" type="text" value="${escAttr(v.isin)}" autocapitalize="characters" placeholder="IE00…"></div>
          <div class="form-field"><label for="tfQty">Number of shares</label><input id="tfQty" name="quantity" type="text" inputmode="decimal" value="${escAttr(v.quantity)}" required></div>
          <div class="form-field"><label for="tfPrice">Price per share</label><input id="tfPrice" name="price" type="text" inputmode="decimal" value="${escAttr(v.price)}" placeholder="optional"></div>
          <div class="form-field"><label for="tfCcy">Currency of the price</label><input id="tfCcy" name="priceCurrency" type="text" value="${escAttr(v.priceCurrency)}" maxlength="3" autocapitalize="characters" placeholder="e.g. EUR"></div>
          <div class="form-field"><label for="tfAmount">Total in DKK, costs included</label><input id="tfAmount" name="amount" type="text" inputmode="decimal" value="${escAttr(v.amount)}" placeholder="${escAttr(amountHint)}" required></div>
          <div class="form-field"><label for="tfFees">Costs in DKK</label><input id="tfFees" name="fees" type="text" inputmode="decimal" value="${escAttr(v.fees)}" placeholder="0"></div>
          <div class="form-field span-2"><label for="tfSymbol">Ticker for live prices (optional)</label><input id="tfSymbol" name="symbol" type="text" value="${escAttr(v.symbol)}" placeholder="e.g. SXRV:xetr or NVDA"></div>
        </div>
        <p class="tf-error" role="alert" hidden></p>
        <div class="modal-footer">
          ${editing ? '<button type="button" class="btn btn-ghost" data-trade-close>Cancel</button>' : '<button type="button" class="btn btn-ghost" data-trade-skip>Just tick it</button>'}
          <button type="submit" class="btn btn-primary" disabled>Save trade</button>
        </div>
      </form>
    </div>`;
  document.body.appendChild(wrap);
  const form = wrap.querySelector('#tradeForm');
  const select = form.querySelector('#tfAccount');
  const submit = form.querySelector('button[type=submit]');
  const errorEl = form.querySelector('.tf-error');
  const close = () => wrap.remove();
  const showError = (msg) => {
    errorEl.textContent = msg;
    errorEl.hidden = !msg;
  };
  wrap.addEventListener('click', (e) => {
    if (e.target === wrap || e.target.closest('[data-trade-close]')) close();
    if (e.target.closest('[data-trade-skip]')) {
      store.togglePlanStep(month, stepId);
      close();
    }
  });

  let accounts = [];
  if (!demantDb) {
    select.innerHTML = '<option>Sign in to the shared cloud to save trades</option>';
    showError('Trades are saved in the shared database. Sign in with the cloud, or use "Just tick it".');
    return;
  }
  try {
    accounts = await loadAccounts(demantDb);
  } catch (err) {
    showError(`Could not load the accounts: ${err.message}`);
    return;
  }
  const choices = accountChoices(accounts, trade.owner, trade.kind);
  const own = editing && accounts.find((a) => a.id === editing.account_id);
  if (own && !choices.includes(own)) choices.unshift(own); // e.g. closed since
  const wanted = trade.kind === 'ask' ? 'ask' : 'depot';
  const fresh = newAccountFor(trade.owner, trade.kind);
  const needNew = !editing && !choices.some((a) => a.account_type === wanted);
  select.innerHTML = [
    ...choices.map((a) => `<option value="${escAttr(a.id)}">${escAttr(`${a.owner} · ${a.platform} · ${a.name}`)}</option>`),
    ...(needNew && fresh.platform ? [`<option value="new" ${choices.length ? '' : 'selected'}>${escAttr(`New: ${fresh.owner} · ${fresh.platform} · ${fresh.name}`)}</option>`] : []),
  ].join('');
  if (needNew && fresh.platform) select.value = 'new';
  if (own) select.value = own.id;
  select.disabled = false;
  submit.disabled = false;

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const { errors, values } = checkTradeForm(Object.fromEntries(fd.entries()));
    if (errors.length) return showError(errors.join(' '));
    showError('');
    submit.disabled = true;
    submit.textContent = 'Saving…';
    try {
      let account = accounts.find((a) => a.id === select.value);
      if (select.value === 'new') account = await createAccount(demantDb, fresh);
      if (!account) throw new Error('Choose an account.');
      if (editing) await updateTrade(demantDb, editing.id, buildTradeUpdate(values, account, editing));
      else {
        await saveTrade(demantDb, buildTradeRow(values, account));
        store.togglePlanStep(month, stepId);
      }
      close();
      showToast(`${values.type === 'sell' ? 'Sale' : 'Purchase'} ${editing ? 'updated' : 'saved'}`);
      await reloadTradeBook();
    } catch (err) {
      showError(`Could not save: ${err.message}`);
      submit.disabled = false;
      submit.textContent = 'Save trade';
    }
  });
}

// ---- Trades from the database (all_transactions) and live prices of open positions ----

// The thin bar at the top runs while anything is read from the database (index.html starts
// with it on, so it shows from the first paint until the first load is done).
let loadingCount = 0;
async function withLoading(task) {
  loadingCount += 1;
  document.body.classList.add('loading');
  try {
    return await task();
  } finally {
    loadingCount -= 1;
    if (!loadingCount) document.body.classList.remove('loading');
  }
}

/**
 * Reads every database table the views use, all at once. `quiet` (the start-up pass drawn from
 * the device's cache) shows no toasts and leaves the live prices for the network pass.
 */
async function reloadTradeBook({ quiet = false } = {}) {
  if (!demantDb) return;
  const [, , , trades] = await Promise.all([
    // Airbnb tables (supabase/airbnb.sql); missing tables just mean the app state is used.
    loadAirbnb(demantDb).catch(() => {
      airbnbDb.ready = false;
    }),
    Promise.all([loadBank(demantDb), loadLoans(demantDb), loadBudget(demantDb), loadRentals(demantDb), loadRentalCash(demantDb)])
      // The Tax tab's rental figures use the cash-flow module's categories (src/rentalCashBook.js).
      .then(() => Object.assign(rentalPostings, rentalTaxPostings(rentalBook)))
      .catch((err) => {
      bankBook.error = err.message;
    }),
    // The weekly review's suggestions (supabase/forslag.sql); a missing table just hides them.
    loadSuggestions(demantDb).catch(() => {}),
    loadTradeBook(demantDb).then(
      () => null,
      (err) => err
    ),
  ]);
  if (trades) {
    tradeBook.error = trades.message;
    if (!quiet) showToast(`Could not load the trades: ${trades.message}`);
  }
  rerender();
  if (!trades && !quiet) await refreshTradeQuotes();
}

async function refreshTradeQuotes({ force = false } = {}) {
  if (!tradeBook.accounts) return;
  const fetchChart = (symbol, params) => fetchYahooJson(yahooChartUrl(symbol, params));
  const started = refreshQuotes(fetchChart, { force });
  rerender(); // shows "Fetching live prices…"
  if (await started) rerender();
  // Prices of this month's plan buys that aren't held yet, for the plan card on Saxo / Nordnet.
  try {
    const state = withTradeHoldings(store.getState());
    const held = new Set((state.holdings || []).map((h) => (String(h.notes || '').match(/ISIN\s+(\S+)/) || [])[1]).filter(Boolean));
    const isins = planForMonth(state).trades.map((t) => t.isin).filter((i) => i && !held.has(i));
    const search = (isin) => fetchYahooJson(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(isin)}&quotesCount=8&newsCount=0`);
    if (await refreshIdeaQuotes(isins, search, fetchChart)) rerender();
  } catch {
    // The plan card shows those rows without a price.
  }
  // Daily closes for the profit chart (cached for 6 hours).
  if (await refreshHistory(fetchChart, { force })) rerender();
}

const EMPLOYEE_REFRESH_INTERVAL_MS = 10 * 60 * 1000;
let employeeLastRefresh = 0;

function parseThresholds(text) {
  const table = {};
  for (const part of String(text || '').split(/[,;\n]/)) {
    const m = part.match(/(\d{4})\s*[:=]\s*([\d.,\s]+)/);
    if (!m) continue;
    const value = Number(m[2].replace(/[\s.]/g, '').replace(',', '.'));
    if (value > 0) table[m[1]] = value;
  }
  return table;
}

function yahooChartUrl(symbol, params) {
  const query = new URLSearchParams({ interval: '1d', ...params });
  return `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${query}`;
}

// Five years of weekly closes for the Employee Shares chart, cached for half a day.
const HISTORY_CACHE_KEY = 'mymoney_esp_history_v1';
const HISTORY_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function readHistoryCache(symbol) {
  try {
    const cached = JSON.parse(localStorage.getItem(HISTORY_CACHE_KEY) || 'null');
    if (cached && cached.symbol === symbol && Array.isArray(cached.points)) return cached;
  } catch {
    // Ignore a broken cache entry.
  }
  return null;
}

async function loadShareHistory(symbol, { force = false } = {}) {
  const cached = readHistoryCache(symbol);
  if (cached) employeeUi.history = cached.points;
  if (!force && cached && Date.now() - cached.at < HISTORY_MAX_AGE_MS) return;
  try {
    const payload = await fetchYahooJson(yahooChartUrl(symbol, { range: '5y', interval: '1wk' }));
    const points = normalizeHistory(payload);
    if (points.length < 30) throw new Error('not enough data');
    employeeUi.history = points;
    employeeUi.historyError = '';
    try {
      localStorage.setItem(HISTORY_CACHE_KEY, JSON.stringify({ symbol, at: Date.now(), points }));
    } catch {
      // Storage full or blocked: keep it in memory only.
    }
  } catch (err) {
    if (!employeeUi.history) employeeUi.historyError = err.message || 'no connection';
  }
}

// Daily opening prices since 2000 for the "How bad can Demant get?" scatter plot.
// Kept compact ([date, open] pairs) in localStorage for a day.
const DAILY_CACHE_KEY = 'mymoney_esp_daily_v1';
const DAILY_MAX_AGE_MS = 24 * 60 * 60 * 1000;

async function loadDailyHistory(symbol, { force = false } = {}) {
  let cached = null;
  try {
    cached = JSON.parse(localStorage.getItem(DAILY_CACHE_KEY) || 'null');
  } catch {
    cached = null;
  }
  if (cached && cached.symbol === symbol && Array.isArray(cached.points)) {
    employeeUi.daily = cached.points.map(([date, open]) => ({ date, open }));
    if (!force && Date.now() - cached.at < DAILY_MAX_AGE_MS) return;
  }
  try {
    const now = Math.floor(Date.now() / 1000);
    const payload = await fetchYahooJson(yahooChartUrl(symbol, { period1: '946684800', period2: String(now) }));
    const points = normalizeDailyOpens(payload);
    if (points.length < 300) throw new Error('not enough data');
    employeeUi.daily = points;
    employeeUi.dailyError = '';
    try {
      localStorage.setItem(
        DAILY_CACHE_KEY,
        JSON.stringify({ symbol, at: Date.now(), points: points.map((p) => [p.date, Math.round(p.open * 100) / 100]) })
      );
    } catch {
      // Storage full or blocked: keep it in memory only.
    }
  } catch (err) {
    if (!employeeUi.daily) employeeUi.dailyError = err.message || 'no connection';
  }
}

function isEquatePlusOpen() {
  const view = store.getState().investmentsView;
  return !view || view === 'equateplus';
}

async function refreshEmployeePlan({ force = false } = {}) {
  const plan = store.getEmployeePlan();
  const symbol = (plan.settings.marketSymbol || '').trim();
  if (!symbol || employeeUi.busy) return;
  if (!force && Date.now() - employeeLastRefresh < EMPLOYEE_REFRESH_INTERVAL_MS) return;
  employeeLastRefresh = Date.now();
  employeeUi.busy = true;
  employeeUi.message = '';
  rerender();

  const notes = [];
  try {
    const quote = await fetchYahooJson(yahooChartUrl(symbol, { range: '5d' }));
    const price = Number(quote?.chart?.result?.[0]?.meta?.regularMarketPrice);
    if (price > 0) store.setEmployeeSharePrice(price);
  } catch {
    notes.push('Could not fetch the share price right now.');
  }
  await Promise.all([loadShareHistory(symbol, { force }), loadDailyHistory(symbol, { force })]);

  if (plan.settings.autoPurchases && !plan.isDemo) {
    const current = store.getEmployeePlan();
    // Months already waiting for approval aren't due again.
    const due = getDuePurchases({ ...current, purchases: [...current.purchases, ...(current.pending || [])] }, new Date());
    // That month's salary x contribution % (salary history in database mode, else Plan Settings);
    // with no salary, repeat the last purchase amount.
    const lastAmount = [...current.purchases].sort((a, b) => String(a.date).localeCompare(String(b.date))).pop()?.amount || 0;
    for (const item of due) {
      const salary = employeeUi.salaries && demant.salaryFor(employeeUi.salaries, item.date);
      if (employeeUi.salaries) {
        item.amount = salary ? demant.salaryContribution(salary) : 0;
        item.grossSalary = salary ? salary.grossSalary : 0;
      }
      if (!(item.amount > 0)) item.amount = lastAmount;
    }
    const added = [];
    for (const item of due) {
      try {
        const start = Math.floor(Date.parse(`${item.date}T00:00:00Z`) / 1000);
        const payload = await fetchYahooJson(
          yahooChartUrl(symbol, { period1: String(start), period2: String(start + 6 * 86400) })
        );
        // The first day with an opening price: the purchase day, or the next trading day after a holiday.
        const open = pickOpeningPrice(payload, item.date);
        if (!open) continue;
        added.push({
          date: open.date,
          amount: item.amount,
          price: open.price,
          shares: item.amount / open.price,
          grossSalary: item.grossSalary,
          source: 'auto',
        });
      } catch {
        notes.push(`Could not fetch the opening price for ${item.date}.`);
      }
    }
    if (added.length && demantDb) {
      // Database mode: store them as pending; they count once approved.
      const ccy = store.getEmployeePlan().settings.currency || 'DKK';
      let created = 0;
      for (const a of added) {
        try {
          const result = await demant.addTrade(demantDb, { ...demant.purchaseToTrade(a, ccy), status: 'pending' });
          if (result && result.created) created += 1;
        } catch (err) {
          notes.push(`Could not add the ${a.date} purchase: ${err.message}`);
        }
      }
      await reloadDemantTrades();
      if (created) notes.unshift(`Added ${created} purchase${created > 1 ? 's' : ''} at the opening price. Approve ${created > 1 ? 'them' : 'it'} below.`);
    } else if (added.length) {
      store.addEmployeePurchases(added);
      notes.unshift(
        `Added ${added.length} purchase${added.length > 1 ? 's' : ''} at the opening price: ${added
          .map((a) => a.date)
          .join(', ')}. Check the share count against EquatePlus.`
      );
    }
  }

  employeeUi.busy = false;
  employeeUi.message = notes.join(' ');
  rerender();
}

function bindEvents() {
  // Re-render whenever store state changes
  store.subscribe(() => {
    rerender();
  });

  // Topbar currency switcher
  // Amounts are always shown in DKK (the currency picker is gone).
  store.getState().displayCurrency = 'DKK';

  // Header buttons
  document.getElementById('addHoldingHeaderBtn')?.addEventListener('click', () => openHoldingModal());
  document.getElementById('addScheduleHeaderBtn')?.addEventListener('click', () => openScheduleModal());
  document.getElementById('openSettingsBtn').addEventListener('click', () => openSettingsModal());
  document.getElementById('installAppHeaderBtn').addEventListener('click', triggerInstallPrompt);
  document.getElementById('installAppSettingsBtn').addEventListener('click', triggerInstallPrompt);

  // Opgaver → Forslag: ✓ marks a suggestion done, × dismisses it (the weekly review won't repeat it).
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-forslag-status]');
    if (!btn || !demantDb) return;
    btn.disabled = true;
    try {
      await setSuggestionStatus(demantDb, btn.dataset.forslagId, btn.dataset.forslagStatus);
      rerender();
    } catch (err) {
      btn.disabled = false;
      showToast(err.message);
    }
  });

  // Global delegated click handler
  document.addEventListener('click', (e) => {
    const target = e.target.closest(
      '[data-tab], [data-goto-tab], [data-nav], [data-filter-owner], [data-filter-platform], [data-timeframe], [data-open-holding-modal], [data-open-schedule-modal], [data-edit-holding], [data-delete-holding], [data-price-holding], [data-edit-schedule], [data-delete-schedule], [data-toggle-schedule], [data-exec-schedule], [data-undo-exec], [data-close-modal], [data-inspect-symbol], [data-select-symbol], [data-market-category], [data-market-timeframe], [data-market-subtab], [data-market-toggle], [data-toggle-watchlist], [data-market-refresh], [data-market-back], [data-market-buy], [data-market-sell], [data-market-schedule], [data-market-clear-search], [data-market-quick], [data-delete-esp], [data-delete-ess], [data-esp-refresh], [data-esp-start-empty], [data-esp-approve], [data-esp-reject], [data-delete-salary], [data-subview], [data-add-holding], [data-hh-delete], [data-hh-delete-loan]'
    );
    if (!target) return;

    if (target.dataset.tab) {
      if (target.dataset.spendingView) store.getState().spendingView = target.dataset.spendingView;
      if (target.dataset.investmentsView) store.getState().investmentsView = target.dataset.investmentsView;
      if (target.dataset.propertyView) store.getState().propertyView = target.dataset.propertyView;
      if (target.dataset.rentalView) store.getState().rentalView = target.dataset.rentalView;
      if (target.dataset.tab === 'rental') store.getState().rentalPage = target.dataset.rentalPage || 'overview';
      // A figure on Overview (Formue, Overblik): its column's person picked on the page it opens.
      // Total = both in the person filter; Privatudgifter has no Both, so it keeps its own pick then.
      const person = target.dataset.person;
      if (person === 'Janne' || person === 'Christian') store.getState().privatePerson = person;
      if (person) store.getState().filters = { ...store.getState().filters, owner: person === 'Total' ? 'ALL' : person };
      store.setActiveTab(target.dataset.tab);
      window.scrollTo(0, 0);
      // From Opgaver: open, scroll to and highlight the spot where the task is done.
      if (target.dataset.goto) gotoElement(target.dataset.goto);
      if (target.dataset.tab === 'investments' && isEquatePlusOpen()) refreshEmployeePlan();
      if (target.dataset.tab === 'tax') refreshTradeQuotes();
      if (target.dataset.tab === 'markets') {
        refreshCuratedMarketList();
        if (!marketState.detail && !marketState.loading) {
          loadMarketInstrument(marketState.selectedSymbol);
        }
      }
      return;
    }
    if (target.dataset.subview) {
      const [key, id] = target.dataset.subview.split(':');
      store.setSubView(key, id);
      if (key === 'spending' || key === 'rentalpage') window.scrollTo(0, 0);
      if (key === 'investments' && id === 'equateplus') refreshEmployeePlan();
      else if (key === 'investments') refreshTradeQuotes();
      return;
    }
    if (target.dataset.addHolding) {
      const [platform, owner] = target.dataset.addHolding.split('|');
      openHoldingModal(null, { platform, owner });
      return;
    }
    if (target.dataset.hhDelete) {
      const [list, id] = target.dataset.hhDelete.split(':');
      if (window.confirm('Delete this?')) {
        store.deleteHouseholdItem(list, id);
        showToast('Deleted');
      }
      return;
    }
    if (target.dataset.hhDeleteLoan) {
      const [propertyId, loanId] = target.dataset.hhDeleteLoan.split(':');
      if (window.confirm('Delete this loan?')) {
        store.deletePropertyLoan(propertyId, loanId);
        showToast('Loan deleted');
      }
      return;
    }
    if (target.dataset.gotoTab) {
      store.setActiveTab(target.dataset.gotoTab);
      if (target.dataset.gotoTab === 'markets') {
        refreshCuratedMarketList();
        if (!marketState.detail && !marketState.loading) {
          loadMarketInstrument(marketState.selectedSymbol);
        }
      }
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target.dataset.nav) {
      e.preventDefault();
      store.setActiveTab(target.dataset.nav);
      return;
    }
    if (target.dataset.inspectSymbol) {
      store.setActiveTab('markets');
      refreshCuratedMarketList();
      loadMarketInstrument(target.dataset.inspectSymbol, { showMobileDetail: true });
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target.dataset.selectSymbol) {
      loadMarketInstrument(target.dataset.selectSymbol, { showMobileDetail: true });
      return;
    }
    if (target.hasAttribute('data-market-clear-search')) {
      if (marketSearchTimer) clearTimeout(marketSearchTimer);
      const inp = document.getElementById('marketSearchInput');
      if (inp) {
        inp.value = '';
        inp.focus();
      }
      marketState.mobileShowDetail = false;
      runMarketSearch('');
      return;
    }
    if (target.dataset.marketQuick) {
      if (marketSearchTimer) clearTimeout(marketSearchTimer);
      const q = target.dataset.marketQuick;
      const inp = document.getElementById('marketSearchInput');
      if (inp) inp.value = q;
      marketState.category = 'ALL';
      marketState.mobileShowDetail = false;
      document.querySelectorAll('[data-market-category]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.marketCategory === 'ALL');
      });
      runMarketSearch(q, { selectFirstOnResolve: true });
      return;
    }
    if (target.dataset.marketCategory) {
      marketState.category = target.dataset.marketCategory;
      marketState.mobileShowDetail = false;
      document.querySelectorAll('[data-market-category]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.marketCategory === marketState.category);
      });
      refreshMarketBrowserInPlace();
      return;
    }
    if (target.dataset.marketTimeframe) {
      loadMarketInstrument(marketState.selectedSymbol, {
        timeframe: target.dataset.marketTimeframe,
      });
      return;
    }
    if (target.dataset.marketSubtab) {
      marketState.detailTab = target.dataset.marketSubtab;
      rerender();
      return;
    }
    if (target.dataset.marketToggle) {
      const key = target.dataset.marketToggle;
      marketState[key] = !marketState[key];
      if (key === 'compareBenchmark') {
        loadMarketInstrument(marketState.selectedSymbol);
      } else {
        rerender();
      }
      return;
    }
    if (target.dataset.toggleWatchlist) {
      const added = store.toggleWatchlist(target.dataset.toggleWatchlist);
      showToast(
        added
          ? `Saved ${target.dataset.toggleWatchlist} to watchlist`
          : `Removed ${target.dataset.toggleWatchlist} from watchlist`
      );
      return;
    }
    if (target.hasAttribute('data-market-refresh')) {
      refreshCuratedMarketList(true);
      loadMarketInstrument(marketState.selectedSymbol, { forceRefresh: true });
      showToast(`Refreshing quote for ${marketState.selectedSymbol}...`);
      return;
    }
    if (target.hasAttribute('data-market-back')) {
      marketState.mobileShowDetail = false;
      rerender();
      return;
    }
    if (target.dataset.marketBuy) {
      const d = marketState.detail;
      if (d) {
        openHoldingModal(null, {
          name: d.name || d.shortName,
          shortName: d.shortName,
          ticker: d.symbol,
          assetType: mapCategoryToHoldingAssetType(d.category),
          currency: d.currency,
          price: d.price,
          dailyChangePct: d.dailyChangePct,
        });
      }
      return;
    }
    if (target.dataset.marketSell) {
      const sym = String(target.dataset.marketSell || '').toUpperCase();
      const baseSym = sym.split('.')[0];
      const existing = store
        .getState()
        .holdings.find((h) => {
          const t = String(h.ticker || '').toUpperCase();
          return t && (t === sym || t === baseSym);
        });
      if (existing) {
        openHoldingModal(existing.id);
        showToast(`Adjust units or remove ${existing.name} to record a sale`);
      } else {
        showToast(`No open position for ${sym} in your portfolio yet — use Buy to add one`);
      }
      return;
    }
    if (target.dataset.marketSchedule) {
      const d = marketState.detail;
      if (d) {
        openScheduleModal(null, {
          name: d.name || d.shortName,
          shortName: d.shortName,
          ticker: d.symbol,
          currency: d.currency,
        });
      }
      return;
    }
    if (target.dataset.filterOwner !== undefined) {
      store.setFilters({ owner: target.dataset.filterOwner });
      return;
    }
    if (target.dataset.filterPlatform !== undefined) {
      const nextPlatform =
        target.classList.contains('platform-stat-card') &&
        store.getState().filters.platform === target.dataset.filterPlatform
          ? 'ALL'
          : target.dataset.filterPlatform;
      store.setFilters({ platform: nextPlatform });
      return;
    }
    if (target.dataset.timeframe) {
      store.setTimeframe(target.dataset.timeframe);
      return;
    }
    if (target.hasAttribute('data-open-holding-modal')) {
      openHoldingModal();
      return;
    }
    if (target.hasAttribute('data-open-schedule-modal')) {
      openScheduleModal();
      return;
    }
    if (target.dataset.editHolding) {
      openHoldingModal(target.dataset.editHolding);
      return;
    }
    if (target.dataset.priceHolding) {
      openPriceModal(target.dataset.priceHolding);
      return;
    }
    if (target.dataset.deleteHolding) {
      const h = store.getState().holdings.find((x) => x.id === target.dataset.deleteHolding);
      if (h && window.confirm(`Remove "${h.name}" from ${h.platform}?`)) {
        store.deleteHolding(h.id);
        showToast(`Removed ${h.name}`);
      }
      return;
    }
    if (target.dataset.editSchedule) {
      openScheduleModal(target.dataset.editSchedule);
      return;
    }
    if (target.dataset.deleteSchedule) {
      const s = store.getState().schedules.find((x) => x.id === target.dataset.deleteSchedule);
      if (s && window.confirm(`Delete scheduled plan "${s.title}"?`)) {
        store.deleteSchedule(s.id);
        showToast(`Deleted schedule "${s.title}"`);
      }
      return;
    }
    if (target.dataset.toggleSchedule) {
      store.toggleScheduleActive(target.dataset.toggleSchedule);
      return;
    }
    if (target.dataset.execSchedule) {
      const entry = store.executeSchedule(target.dataset.execSchedule, { updateHolding: true });
      if (entry) {
        showToast(`Executed ${entry.title} (${formatCurrency(entry.amount, entry.currency)})`);
      }
      return;
    }
    if (target.dataset.undoExec) {
      store.undoMonthExecution(target.dataset.undoExec);
      showToast('Reverted monthly execution check');
      return;
    }
    if (target.dataset.deleteSalary) {
      if (!demantDb || !window.confirm('Delete this salary change? Months after it then use the salary before it.')) return;
      target.disabled = true;
      demant
        .deleteSalary(demantDb, target.dataset.deleteSalary)
        .then(() => reloadSalaries())
        .then(() => showToast('Salary change deleted'))
        .catch((err) => {
          target.disabled = false;
          showToast(err.message);
        });
      return;
    }
    if (target.dataset.espApprove || target.dataset.espReject) {
      if (!demantDb) return;
      const id = target.dataset.espApprove || target.dataset.espReject;
      const field = (name) => document.getElementById(`pend${name}-${id}`)?.value ?? '';
      target.disabled = true;
      const work = target.dataset.espApprove
        ? demant
            .approveTrade(demantDb, id, {
              date: field('Date'),
              shares: Number(field('Shares')),
              amount: Number(field('Amount')),
            })
            .then(() => 'Trade approved')
        : (window.confirm('Reject this trade? It will be deleted.')
            ? demant.deleteTrade(demantDb, id).then(() => 'Trade rejected')
            : Promise.resolve(null));
      work
        .then(async (message) => {
          if (!message) return;
          await reloadDemantTrades();
          showToast(message);
        })
        .catch((err) => showToast(err.message))
        .finally(() => {
          target.disabled = false;
        });
      return;
    }

    if (target.dataset.espStartEmpty !== undefined) {
      store.startEmptyEmployeePlan();
      showToast('Example figures removed');
      return;
    }

    if (target.dataset.espRefresh !== undefined) {
      refreshEmployeePlan({ force: true });
      return;
    }

    if (target.dataset.deleteEss || target.dataset.deleteEsp) {
      const id = target.dataset.deleteEss || target.dataset.deleteEsp;
      const label = target.dataset.deleteEss ? 'Sale' : 'Purchase';
      if (demantDb && demant.isStoredId(id)) {
        demant
          .deleteTrade(demantDb, id)
          .then(() => reloadDemantTrades())
          .then(() => showToast(`${label} removed`))
          .catch((err) => showToast(`Could not remove it: ${err.message}`));
      } else {
        if (target.dataset.deleteEss) store.deleteEmployeeSale(id);
        else store.deleteEmployeePurchase(id);
        showToast(`${label} removed`);
      }
      return;
    }

    if (target.dataset.closeModal) {
      closeModal(target.dataset.closeModal);
    }
  });

  // Keep "How it is calculated" open or closed while the break-even plot is redrawn.
  document.addEventListener('toggle', (e) => {
    if (e.target.matches?.('[data-esp-logic]')) employeeUi.logicOpen = e.target.open;
  }, true);

  // Search & projection sliders (delegated input events)
  document.addEventListener('input', (e) => {
    if (e.target.id === 'marketSearchInput') {
      const val = e.target.value;
      if (marketSearchTimer) clearTimeout(marketSearchTimer);
      marketState.query = val;
      marketState.mobileShowDetail = false;
      const clearBtn = document.getElementById('marketSearchClearBtn');
      if (clearBtn) clearBtn.classList.toggle('hidden', !val.trim());
      marketSearchTimer = setTimeout(() => {
        runMarketSearch(val);
      }, 160);
      return;
    }
    if (e.target.id === 'holdingsSearchInput') {
      const cursorPos = e.target.selectionStart;
      store.setFilters({ search: e.target.value });
      const newInput = document.getElementById('holdingsSearchInput');
      if (newInput) {
        newInput.focus();
        newInput.setSelectionRange(cursorPos, cursorPos);
      }
      return;
    }
    if (e.target.id === 'espChosenContribution') {
      // Redraw only the plot, so the slider keeps its grip while it is dragged.
      employeeUi.chosenContribution = Number(e.target.value) || null;
      const label = document.getElementById('espChosenLabel');
      const ccy = store.getEmployeePlan().settings.currency || 'DKK';
      const current = Number(e.target.dataset.current);
      const shown = Math.abs(employeeUi.chosenContribution - current) < 50 ? current : employeeUi.chosenContribution;
      if (label) label.innerHTML = contributionLabel(shown, current, ccy);
      const plot = document.getElementById('espBePlot');
      if (plot) plot.innerHTML = renderBreakEvenPlot(store.getEmployeePlan());
      return;
    }
    if (e.target.id === 'espSellContribution') {
      employeeUi.sellContribution = Number(e.target.value) || null;
      const current = Number(e.target.dataset.current);
      const shown = Math.abs(employeeUi.sellContribution - current) < 50 ? current : employeeUi.sellContribution;
      const label = document.getElementById('espSellContributionLabel');
      if (label) label.innerHTML = contributionLabel(shown, current, store.getEmployeePlan().settings.currency || 'DKK');
      const body = document.getElementById('espSellBody');
      if (body) body.innerHTML = renderSellTiming(store.getEmployeePlan());
      return;
    }
    if (e.target.id === 'espSellDemant' || e.target.id === 'espSellMarket') {
      // Redraw only the bars and numbers, so the slider keeps its grip while it is dragged.
      if (e.target.id === 'espSellDemant') employeeUi.sellDemantPct = Number(e.target.value) || 0;
      else employeeUi.sellMarketPct = Number(e.target.value) || 0;
      const label = document.getElementById(e.target.id + 'Label');
      if (label) label.textContent = sellPctLabel(Number(e.target.value) || 0);
      const body = document.getElementById('espSellBody');
      if (body) body.innerHTML = renderSellTiming(store.getEmployeePlan());
      return;
    }
    if (e.target.id === 'espPlanShares') {
      const shares = Number(e.target.value) || 0;
      employeeUi.planShares = shares;
      const label = document.getElementById('espPlanLabel');
      if (label) label.textContent = shares.toLocaleString('en-US', { maximumFractionDigits: 2 });
      const result = document.getElementById('espPlanResult');
      if (result) result.innerHTML = renderSellQuote(store.getEmployeePlan(), shares);
      return;
    }
    if (e.target.id === 'projYearsInput') {
      store.setProjectionSettings({ years: Number(e.target.value) || 10 });
      return;
    }
    if (e.target.id === 'projReturnInput') {
      store.setProjectionSettings({ annualReturnPct: Number(e.target.value) || 7 });
      return;
    }
    if (
      ['holdingQuantity', 'holdingAvgCost', 'holdingCurrentPrice', 'holdingCurrency'].includes(
        e.target.id
      )
    ) {
      updateHoldingLivePreview();
    }
  });

  // Custom platform / owner field toggles
  document.getElementById('holdingPlatformSelect').addEventListener('change', (e) => {
    const isCustom = e.target.value === '__CUSTOM__';
    document.getElementById('customPlatformWrap').classList.toggle('hidden', !isCustom);
    document.getElementById('holdingCustomPlatform').required = isCustom;
  });

  document.getElementById('holdingOwnerSelect').addEventListener('change', (e) => {
    const isCustom = e.target.value === '__CUSTOM__';
    document.getElementById('customOwnerWrap').classList.toggle('hidden', !isCustom);
    document.getElementById('holdingCustomOwner').required = isCustom;
  });

  document.getElementById('schedulePlatformSelect').addEventListener('change', (e) => {
    const isCustom = e.target.value === '__CUSTOM__';
    document.getElementById('scheduleCustomPlatformWrap').classList.toggle('hidden', !isCustom);
    document.getElementById('scheduleCustomPlatform').required = isCustom;
  });

  document.getElementById('scheduleFrequency').addEventListener('change', toggleScheduleDateFields);

  // Auto-fill schedule fields when linking to an existing holding
  document.getElementById('scheduleHoldingId').addEventListener('change', (e) => {
    const h = store.getState().holdings.find((x) => x.id === e.target.value);
    if (!h) return;
    if (!document.getElementById('scheduleTitle').value) {
      document.getElementById('scheduleTitle').value = h.name;
    }
    document.getElementById('scheduleTicker').value = h.ticker || '';
    document.getElementById('schedulePlatformSelect').value = h.platform;
    document.getElementById('scheduleOwnerSelect').value = h.owner;
    document.getElementById('scheduleAccountType').value = h.accountType || '';
    document.getElementById('scheduleCurrency').value = h.currency;
  });

  // Phone menu: open and close the vertical list of tabs
  const navSheet = document.getElementById('navSheet');
  const navBtn = document.getElementById('navMenuBtn');
  const setNav = (open) => {
    if (!navSheet || !navBtn) return;
    navSheet.hidden = !open;
    navBtn.setAttribute('aria-expanded', String(open));
    document.body.classList.toggle('nav-open', open);
    if (open) navSheet.querySelector('.nav-row.active, .nav-row')?.focus();
  };
  navBtn?.addEventListener('click', () => setNav(navSheet.hidden));
  navSheet?.addEventListener('click', (e) => {
    // A tab picked (the tab change itself runs in the shared [data-tab] handler) or the backdrop.
    if (e.target === navSheet || e.target.closest('.nav-row')) setNav(false);
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && navSheet && !navSheet.hidden) {
      setNav(false);
      navBtn.focus();
    }
  });

  // Airbnb tab: pick a CSV, save or cancel the import, choose a year, add a rating
  // A rental posting's category picked by hand (Properties → a rental → Posteringer).
  document.addEventListener('change', async (e) => {
    const sel = e.target.closest && e.target.closest('[data-rental-cat]');
    if (!sel || !demantDb) return;
    sel.disabled = true;
    try {
      await saveRentalPick(demantDb, sel.dataset.key, sel.value, sel.dataset.guess);
      showToast('Kategori gemt');
    } catch (err) {
      showToast(err.message);
    }
    rerender();
  });
  document.addEventListener('change', async (e) => {
    const input = e.target.closest && e.target.closest('[data-airbnb-file]');
    if (!input || !input.files || !input.files[0]) return;
    await readAirbnbFile(input.files[0]);
    rerender();
  });
  document.addEventListener('click', (e) => {
    const imp = e.target.closest('[data-airbnb-import]');
    if (imp) {
      const p = pendingAirbnb();
      setPendingAirbnb(null);
      if (imp.dataset.airbnbImport === 'save' && p && !p.errors.length) {
        if (airbnbDb.ready && demantDb) {
          imp.disabled = true;
          saveAirbnb(demantDb, { bookings: p.bookings, months: p.months || [], reviews: p.reviews || [], file: p.file || null })
            .then(() => {
              showToast('Airbnb data saved');
              rerender();
            })
            .catch((err) => {
              showToast(err.message);
              setPendingAirbnb(p);
              rerender();
            });
        } else {
          store.importAirbnb({ bookings: p.bookings, months: p.months || [] });
          for (const r of p.reviews || []) store.addAirbnbReview(r);
          showToast('Airbnb data saved');
        }
      } else rerender();
      return;
    }
    if (e.target.closest('[data-airbnb-move]')) {
      const m = airbnbToMove(store.getState());
      saveAirbnb(demantDb, { bookings: m.bookings, months: m.months, reviews: m.reviews })
        .then(() => {
          store.clearAirbnbLocal();
          showToast('Moved to the shared tables');
        })
        .catch((err) => showToast(`Could not move: ${err.message}`));
      return;
    }
    const yr = e.target.closest('[data-airbnb-year]');
    if (yr) {
      store.getState().airbnbYear = Number(yr.dataset.airbnbYear);
      rerender();
    }
  });
  // Airbnb tab: one stay typed in by hand (e.g. one that is not in a CSV)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-airbnb-stay]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const n = (k) => Number(String(fd.get(k) || '').replace(/\s/g, '').replace(/\.(?=\d{3}(\D|$))/g, '').replace(',', '.'));
    const checkIn = String(fd.get('checkIn') || '');
    const nights = n('nights');
    const gross = n('gross');
    const payout = n('payout');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(checkIn) || !(nights >= 1) || !(gross > 0) || !(payout > 0) || payout > gross) {
      showToast('Enter check-in, nights, what guests paid and what was paid out (not more than guests paid).');
      return;
    }
    const stay = manualStay({ checkIn, nights, listing: String(fd.get('listing')), gross, payout });
    if (airbnbDb.ready && demantDb) {
      saveAirbnb(demantDb, { bookings: [stay] })
        .then(() => {
          showToast('Stay saved');
          rerender();
        })
        .catch((err) => showToast(err.message));
    } else {
      store.importAirbnb({ bookings: [stay] });
      showToast('Stay saved');
    }
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-airbnb-review]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const rating = Number(String(fd.get('rating')).replace(',', '.'));
    const count = Number(fd.get('count'));
    if (!(rating >= 1 && rating <= 5) || !(count >= 0)) return;
    saveAirbnbReview({ date: new Date().toISOString().slice(0, 10), propertyId: 'home', rating, count }, 'Rating saved');
  });
  function saveAirbnbReview(review, message) {
    if (airbnbDb.ready && demantDb) {
      saveAirbnb(demantDb, { reviews: [review] })
        .then(() => {
          showToast(message);
          rerender();
        })
        .catch((err) => showToast(err.message));
    } else {
      store.addAirbnbReview(review);
      showToast(message);
    }
  }
  // Reviews: tap the stars of a new review; the rating and count are worked out from the latest
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-airbnb-stars]');
    if (!btn) return;
    const stars = Number(btn.dataset.airbnbStars);
    const list = airbnbSource(store.getState()).reviews.filter((r) => (r.propertyId || 'home') === 'home');
    const next = addStarReview(list[list.length - 1], stars);
    saveAirbnbReview({ date: new Date().toISOString().slice(0, 10), propertyId: 'home', ...next }, `${stars}-star review added: ★ ${next.rating.toFixed(2)}, ${next.count} reviews`);
  });
  // Price a night: the price to set for the payout typed in, while typing
  document.addEventListener('input', (e) => {
    const input = e.target.closest && e.target.closest('[data-airbnb-target]');
    if (!input) return;
    const out = input.closest('form').querySelector('[data-airbnb-price-out]');
    const target = Number(String(input.value).replace(/[\s.]/g, '').replace(',', '.'));
    out.innerHTML = priceLine(target, out.dataset.ccy || 'DKK');
  });
  document.addEventListener('submit', (e) => {
    if (e.target.closest && e.target.closest('[data-airbnb-price]')) e.preventDefault();
  });

  // Spending tab: pick a month or what the table shows; move a posting; whose an account is
  document.addEventListener('click', (e) => {
    const m = e.target.closest('[data-sp-month]');
    if (m) {
      store.getState().spendingMonth = m.dataset.spMonth;
      rerender();
      return;
    }
    const mode = e.target.closest('[data-sp-mode]');
    if (mode) {
      store.getState().spendingMode = mode.dataset.spMode;
      rerender();
    }
  });
  document.addEventListener('change', (e) => {
    const move = e.target.closest && e.target.closest('[data-sp-move]');
    if (move) {
      store.setBankOverride(move.dataset.spMove, move.value);
      showToast('Moved. The app remembers it.');
      return;
    }
    const acc = e.target.closest && e.target.closest('[data-sp-account]');
    if (acc) store.setBankAccount(acc.dataset.spAccount, { [acc.dataset.field]: acc.value });
  });

  // Household spending → Boligudgifter: move a posting to another post/line; split the ejerforening payment
  document.addEventListener('change', (e) => {
    // "Flyt til" waits for Gem in the bar at the bottom (pendingMoves.js), so many can be moved at once.
    const sel = e.target.closest && e.target.closest('[data-housing-move]');
    if (!sel) return;
    notePick(sel);
    renderPendingBar();
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-housing-split]');
    if (!form) return;
    e.preventDefault();
    const f = new FormData(form);
    const parts = {};
    for (const [k, v] of f.entries()) if (k.startsWith('part:')) parts[k.slice(5)] = v;
    const split = readSplit(String(f.get('from') || ''), parts);
    if (split.error) return showToast(split.error);
    store.saveHousingSplit(split);
    showToast(`Fordeling fra ${split.from.slice(5, 7)}.${split.from.slice(0, 4)} gemt`);
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-housing-cut]');
    if (!form) return;
    e.preventDefault();
    const f = new FormData(form);
    const res = readCuts([0, 1].map((i) => ({ to: f.get(`to${i}`), kr: f.get(`kr${i}`) })), Number(form.dataset.total));
    if (res.error) return showToast(res.error);
    store.setPostCuts(form.dataset.housingCut, res.cuts);
    showToast(res.cuts.length ? 'Posteringen er delt op' : 'Opdelingen er fjernet');
  });
  document.addEventListener('click', (e) => {
    const clear = e.target.closest('[data-housing-cut-clear]');
    if (!clear) return;
    store.setPostCuts(clear.closest('[data-housing-cut]').dataset.housingCut, []);
    showToast('Opdelingen er fjernet');
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-housing-split-delete]');
    if (!btn || !window.confirm('Slet denne fordeling?')) return;
    store.saveHousingSplit({ from: btn.dataset.housingSplitDelete }, { remove: true });
    showToast('Fordelingen er slettet');
  });

  // Spending tab: add or remove a trip (spending while away counts as Holiday)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-sp-trip]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const from = String(fd.get('from') || '');
    const to = String(fd.get('to') || '');
    if (!from || !to || to < from) {
      showToast('Pick a from date and a to date on or after it.');
      return;
    }
    store.saveTrip({ id: `trip-${from}`, name: String(fd.get('name') || '').trim(), from, to });
    showToast('Trip saved');
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-sp-trip-remove]');
    if (btn) store.saveTrip({ id: btn.dataset.spTripRemove }, { remove: true });
  });

  // Plan tab: keep a losing holding until it is in plus, or switch it now after all
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-plan-wait]');
    if (!btn) return;
    store.toggleWaitForProfit(btn.dataset.planWait);
  });

  // Plan tab: keep a holding instead of selling it at a loss for tax
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-plan-keep]');
    if (!btn) return;
    store.toggleKeep(btn.dataset.planKeep);
  });

  // Profit chart (trades view): touch or hover shows the day's figures under the finger
  const chartTip = (e) => {
    const chart = e.target.closest?.('[data-hover-chart]');
    if (!chart) return;
    const svg = chart.querySelector('svg');
    const rect = svg.getBoundingClientRect();
    const pts = JSON.parse(chart.dataset.hoverChart || '[]');
    if (!pts.length || !rect.width) return;
    const t0 = Number(chart.dataset.t0);
    const span = Number(chart.dataset.span) || 1;
    const t = t0 + ((e.clientX - rect.left) / rect.width) * span;
    let best = pts[0];
    for (const p of pts) if (Math.abs(Date.parse(p[0]) - t) < Math.abs(Date.parse(best[0]) - t)) best = p;
    const frac = (Date.parse(best[0]) - t0) / span;
    const cross = svg.querySelector('.tb-cross');
    cross.setAttribute('x1', String(frac * 600));
    cross.setAttribute('x2', String(frac * 600));
    cross.classList.remove('hidden');
    const tip = chart.querySelector('.tb-tip');
    const ccy = chart.dataset.ccy || 'DKK';
    const date = new Date(`${best[0]}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    tip.innerHTML = `<strong>${escapeHtml(formatCurrency(best[1], ccy, { showSign: true }))}</strong><span>realised ${escapeHtml(formatCurrency(best[2], ccy, { showSign: true }))}</span><span>${escapeHtml(date)}</span>`;
    const left = Math.min(Math.max(frac * rect.width, 70), rect.width - 70);
    tip.style.left = `${left}px`;
    tip.classList.remove('hidden');
  };
  const hideChartTips = () => {
    document.querySelectorAll('[data-hover-chart] .tb-cross, [data-hover-chart] .tb-tip').forEach((el) => el.classList.add('hidden'));
  };
  document.addEventListener('pointermove', chartTip);
  // A tap keeps the figures until the next tap outside the chart; a mouse hides them on leaving.
  document.addEventListener('pointerdown', (e) => (e.target.closest?.('[data-hover-chart]') ? chartTip(e) : hideChartTips()));
  document.addEventListener(
    'pointerleave',
    (e) => {
      if (e.pointerType === 'mouse' && e.target.matches?.('[data-hover-chart]')) hideChartTips();
    },
    true
  );

  // Household spending: upload a Jyske Bank export (preview first, then "Gem"). The file input
  // lives outside the redrawn views: a redraw while the phone's file picker is open would
  // otherwise throw the chosen file away.
  const bankFileInput = document.createElement('input');
  Object.assign(bankFileInput, { type: 'file', accept: '.csv,text/csv', hidden: true });
  bankFileInput.dataset.bankFileInput = '';
  document.body.appendChild(bankFileInput);
  bankFileInput.addEventListener('change', async () => {
    const file = bankFileInput.files && bankFileInput.files[0];
    bankFileInput.value = '';
    if (!file || !demantDb) return;
    try {
      await prepareBankUpload(demantDb, file);
    } catch (err) {
      showToast(`Kunne ikke læse filen: ${err.message}`);
    }
    rerender();
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-bank-pick]')) bankFileInput.click();
  });
  document.addEventListener('click', async (e) => {
    if (e.target.closest('[data-bank-cancel]')) {
      bankBook.pending = null;
      rerender();
      return;
    }
    if (!e.target.closest('[data-bank-save]') || !demantDb || bankBook.busy) return;
    bankBook.busy = true;
    rerender();
    try {
      const r = await saveBankUpload(demantDb);
      showToast(
        `Gemt: ${r.inserted} nye posteringer${r.duplicates ? `, ${r.duplicates} fandtes allerede` : ''}${
          r.loanPayments ? `; ${r.loanPayments} betaling${r.loanPayments > 1 ? 'er' : ''} på lånet` : ''
        }`
      );
    } catch (err) {
      showToast(err.message);
    }
    bankBook.busy = false;
    rerender();
  });

  // Household spending: loan status ring. Tap (or hover) a part to see its value in the middle.
  const loanRingFocus = (status, name) => {
    if (!status) return;
    const ring = status.querySelector('.mg-ring');
    const center = status.querySelector('[data-mg-center]');
    let value = null;
    status.querySelectorAll('[data-mg-seg]').forEach((el) => {
      const on = el.dataset.mgSeg === name;
      el.classList.toggle('mg-on', on);
      if (on) value = el.dataset.mgValue;
    });
    ring?.classList.toggle('mg-focus', !!name);
    if (center) {
      center.querySelector('[data-mg-center-label]').textContent = name || center.dataset.mgDefaultLabel;
      center.querySelector('[data-mg-center-value]').textContent = name ? value : center.dataset.mgDefaultValue;
    }
  };
  document.addEventListener('click', (e) => {
    const seg = e.target.closest('[data-mg-seg]');
    const status = e.target.closest('.mg-status');
    if (!status) return document.querySelectorAll('.mg-status').forEach((s) => loanRingFocus(s, null));
    loanRingFocus(status, seg ? seg.dataset.mgSeg : null);
  });
  document.addEventListener('pointerover', (e) => {
    if (e.pointerType !== 'mouse') return;
    const seg = e.target.closest('[data-mg-seg]');
    if (seg) loanRingFocus(seg.closest('.mg-status'), seg.dataset.mgSeg);
  });
  document.addEventListener('pointerout', (e) => {
    if (e.pointerType !== 'mouse') return;
    const seg = e.target.closest('[data-mg-seg]');
    if (seg && !seg.contains(e.relatedTarget)) loanRingFocus(seg.closest('.mg-status'), null);
  });

  // Mortgage charts: tap or hover a year to read its figures above the chart
  const mgRead = (hit) => {
    const fig = hit.closest('.mg-chart');
    const read = fig && fig.querySelector('[data-mg-read]');
    if (!read) return;
    fig.querySelectorAll('.mg-hit.on').forEach((h) => h.classList.remove('on'));
    hit.classList.add('on');
    read.innerHTML = hit.dataset.mgText; // built by mortgageView.js from numbers and escaped text
  };
  document.addEventListener('pointerover', (e) => {
    const hit = e.target.closest && e.target.closest('.mg-hit');
    if (hit) mgRead(hit);
  });
  document.addEventListener('click', (e) => {
    const hit = e.target.closest('.mg-hit');
    if (hit) mgRead(hit);
  });
  document.addEventListener('pointerout', (e) => {
    const svg = e.target.closest && e.target.closest('.mg-chart svg');
    if (!svg || svg.contains(e.relatedTarget) || e.pointerType === 'touch') return;
    const fig = svg.closest('.mg-chart');
    const read = fig.querySelector('[data-mg-read]');
    fig.querySelectorAll('.mg-hit.on').forEach((h) => h.classList.remove('on'));
    if (read) read.innerHTML = read.dataset.mgDefault;
  });

  // Fælles udgifter: tap a post (Ydelse før skat, Boligudgifter, ...) to show or hide its lines
  // and a post, line or category (or its bar) to show or hide its postings. Closing a post closes its
  // lines' open postings too.
  const toggleSharedFold = (row) => setSharedFold(row, row.getAttribute('aria-expanded') !== 'true');
  document.addEventListener('click', (e) => {
    // A posting in a row's deep dive: tap it to show its dropdown (relabel or move it).
    const tx = e.target.closest('.sc-tx-editable');
    if (tx) {
      if (!e.target.closest('select, label, a, button')) {
        const open = !tx.classList.contains('open');
        tx.classList.toggle('open', open);
        tx.setAttribute('aria-expanded', String(open));
      }
      return;
    }
    const row = e.target.closest('[data-sc-fold]');
    if (row && !e.target.closest('a, button')) toggleSharedFold(row);
  });
  document.addEventListener('keydown', (e) => {
    const tx = e.target.closest && e.target.matches && e.target.matches('.sc-tx-editable') && e.target;
    if (tx && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      tx.click();
      return;
    }
    const row = e.target.closest && !e.target.closest('a, button') && e.target.closest('[data-sc-fold]');
    if (row && (e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      toggleSharedFold(row);
    }
  });

  // Budget cards: each card's "Ret budget" button opens that card's own budget form and goes to it
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-shared-edit]');
    if (!btn) return;
    const box = document.getElementById(btn.dataset.sharedEdit || 'sharedBudgetEdit');
    if (!box) return;
    box.open = true;
    box.scrollIntoView({ behavior: 'smooth', block: 'start' });
  });

  // Budget: add a post or a line with its amount and Janne's %, or delete a line added in the app
  // (a 0 from the first of this month; the history in budget_linjer is kept).
  const saveBudgetRows = async (rows, message, button, form) => {
    if (!demantDb) return;
    if (button) button.disabled = true;
    try {
      await saveBudgetLines(demantDb, rows);
      showToast(message);
      if (form) form.reset();
      rerender();
    } catch (err) {
      showToast(err.message);
    } finally {
      if (button) button.disabled = false;
    }
  };
  const firstOfThisMonth = () => `${new Date().toISOString().slice(0, 7)}-01`;
  const KNOWN_CATEGORY = Object.fromEntries(
    [...SHARED_TABLE, ...PRIVATE_TABLE].flatMap((sec) => sec.posts.map((p) => [p.post.toLowerCase(), p.category]))
  );
  document.addEventListener('submit', (e) => {
    const form = e.target;
    if (!form || !form.matches || !form.matches('[data-budget-add]')) return;
    e.preventDefault();
    const fd = new FormData(form);
    const konto = String(fd.get('konto') || 'budget');
    const post = String(fd.get('post') || '').trim();
    const linje = String(fd.get('linje') || '').trim() || post;
    const total = Math.max(0, Number(String(fd.get('beloeb') || '').replace(',', '.')) || 0);
    const pct = Math.min(100, Math.max(0, Number(String(fd.get('pct') ?? '50').replace(',', '.')) || 0));
    if (!post || !total) return showToast('Skriv en post og et beløb');
    const existing = budgetBook.rows.find((r) => String(r.post).toLowerCase() === post.toLowerCase());
    const kategori = (existing && existing.kategori) || KNOWN_CATEGORY[post.toLowerCase()] || (konto === 'food' ? 'food' : konto === 'private' ? 'private' : 'other');
    const janne = Math.round(total * pct) / 100;
    const base = { post, linje, kategori, konto, gaelder_fra: firstOfThisMonth(), kilde: 'Tilføjet i appen' };
    saveBudgetRows(
      [
        { ...base, ejer: 'Janne', beloeb_md: janne },
        { ...base, ejer: 'Christian', beloeb_md: Math.round((total - janne) * 100) / 100 },
      ],
      `${linje} tilføjet`,
      form.querySelector('button[type="submit"]'),
      form
    );
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-budget-delete]');
    if (!btn) return;
    e.preventDefault();
    const [post, linje, konto] = JSON.parse(btn.dataset.budgetDelete);
    const old = budgetBook.rows.find((r) => r.post === post && r.linje === linje);
    const base = { post, linje, kategori: (old && old.kategori) || 'other', konto, gaelder_fra: firstOfThisMonth(), kilde: 'Slettet i appen', beloeb_md: 0 };
    saveBudgetRows(['Janne', 'Christian', 'Fælles'].map((ejer) => ({ ...base, ejer })), `${linje} slettet`, btn);
  });

  // Budget form: a figure typed over the actual one is no longer marked as a suggestion
  document.addEventListener('input', (e) => {
    if (e.target.classList && e.target.classList.contains('sc-suggest')) e.target.classList.remove('sc-suggest');
    const row = e.target.closest && e.target.closest('[data-budget-row]');
    if (row) refreshBudgetApprove(row);
  });

  // Budget cards: pick a card's period (all whole months, the last month, the last 12); each card has its own
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-shared-period-select]');
    if (!sel) return;
    store.getState()[sel.dataset.periodKey || 'sharedPeriod'] = sel.value;
    rerender();
  });

  // Privatudgifter: whose private costs the card shows (Janne or Christian; the card only)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-private-person]');
    if (!btn) return;
    store.getState().privatePerson = btn.dataset.privatePerson;
    rerender();
  });

  // Rental business → Årsrapport: Husleje's Pr. måned opens Faktisk mod forventet on that year with
  // the line open (its monthly chart and postings), scrolled to it.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-rental-check]');
    if (!btn) return;
    const [year, id] = btn.dataset.rentalCheck.split(':');
    const st = store.getState();
    st.rentalPage = 'check';
    st.rentalCheckYear = Number(year);
    st.rentalCheckOpen = id;
    rerender();
    requestAnimationFrame(() => {
      const el = document.getElementById(`rc-${id}`);
      if (el) el.scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
  });

  // Rental business → Årsrapport: tap (or double-click) a row to show how its figure is worked out
  document.addEventListener('click', (e) => {
    const row = e.target.closest && e.target.closest('[data-rr-row]');
    // A double click is two clicks: only the first toggles, so it opens and stays open.
    if (!row || e.detail > 1) return;
    const table = row.closest('table');
    const open = !row.classList.contains('open');
    // Closing a row closes the rows opened under it too (Indtægter → Husleje → faktisk mod forventet).
    const set = (r, on) => {
      r.classList.toggle('open', on);
      for (const d of table.querySelectorAll(`[data-rr-of="${CSS.escape(r.dataset.rrRow)}"]`)) {
        d.hidden = !on;
        if (!on && d.dataset.rrRow) set(d, false);
      }
    };
    set(row, open);
  });

  // Tax → Forskudsopgørelse: tap a row to see where its figure comes from (one open at a time)
  document.addEventListener('click', (e) => {
    const row = e.target.closest && e.target.closest('[data-fs-row]');
    if (!row) return;
    const st = store.getState();
    st.forskudOpen = st.forskudOpen === row.dataset.fsRow ? null : row.dataset.fsRow;
    rerender();
  });

  // Tax → Forskudsopgørelse: månedsløn and bonus on the løn row (household.forskudWage)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-forskud-wage-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const num = (k) => Number(String(fd.get(k) || '').replace(/[.,\s]/g, '')) || 0;
    const pct = Number(String(fd.get('pension') || '').replace(',', '.')) || 0;
    store.saveForskudWage(form.dataset.forskudWageForm, String(fd.get('person')), num('monthly'), num('bonus'), pct);
  });

  // Tax → Forskudsopgørelse: add a field to the card, or remove one that was added
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-forskud-field-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const felt = String(fd.get('felt') || '').trim();
    if (!/^\d{1,4}$/.test(felt)) return showToast('Skriv feltets nummer');
    store.saveForskudField(felt, String(fd.get('post') || ''));
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-forskud-field-remove]');
    if (!btn) return;
    e.stopPropagation();
    store.saveForskudField(btn.dataset.forskudFieldRemove, '', { remove: true });
  });

  // Tax → Forskudsopgørelse: whose fields the card shows (Janne or Christian; the card only)
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-forskud-person]');
    if (!btn) return;
    store.getState().forskudPerson = btn.dataset.forskudPerson;
    rerender();
  });

  // Household spending → Privatudgifter: one dropdown per posting, its category or Engangsudgift.
  // A pick waits for Gem in the bar at the bottom (pendingMoves.js): many postings can be allocated
  // before the page is drawn again, so the open category stays open.
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-private-label]');
    if (!sel) return;
    notePick(sel);
    renderPendingBar();
  });
  document.addEventListener('click', (e) => {
    if (e.target.closest && e.target.closest('[data-pending-undo]')) {
      resetPending(document.getElementById('mainContent'));
      renderPendingBar();
      return;
    }
    if (!(e.target.closest && e.target.closest('[data-pending-save]'))) return;
    const n = pendingCount();
    const picks = pendingByKind();
    clearPending();
    renderPendingBar();
    store.applyPostingChoices({ labels: picks['data-private-label'], moves: picks['data-housing-move'] });
    showToast(`${n} ${n === 1 ? 'postering' : 'posteringer'} gemt`);
  });

  // Privatudgifter: add or remove an own category for unbudgeted spending (household.spendCategories)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-private-category]');
    if (!form) return;
    e.preventDefault();
    if (store.addSpendCategory(new FormData(form).get('label'))) showToast('Kategori tilføjet');
  });
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-private-category-rename]');
    if (!form) return;
    e.preventDefault();
    store.renameSpendCategory(form.dataset.privateCategoryRename, new FormData(form).get('label'));
    showToast('Kategori omdøbt');
  });
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-private-category-remove]');
    if (btn) store.removeSpendCategory(btn.dataset.privateCategoryRemove);
    const back = e.target.closest && e.target.closest('[data-private-category-restore]');
    if (back) store.restoreSpendCategory(back.dataset.privateCategoryRestore);
  });

  // Privatudgifter → Kategorier: the icon picked for a category (household.categoryIcons)
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-category-icon]');
    if (sel) store.setCategoryIcon(sel.dataset.categoryIcon, sel.value);
  });

  // Formue: the savings accounts' balances typed in (household.savings)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-savings-edit]');
    if (!form) return;
    e.preventDefault();
    const balances = {};
    for (const [k, v] of new FormData(form)) balances[k] = String(v).replace(/[.,\s]/g, '');
    store.saveSavingsBalances(balances);
  });

  // A rental's yearly jobs (Properties → the rental → Årlige opgaver): the regulated rent from its day
  // (lejemaal_husleje) and a heat/water settlement sent to the tenant (lejemaal_aconto_afregning).
  document.addEventListener('submit', async (e) => {
    const rentForm = e.target.closest && e.target.closest('[data-rental-rent]');
    const settleForm = e.target.closest && e.target.closest('[data-rental-settlement]');
    if (!rentForm && !settleForm) return;
    e.preventDefault();
    if (!demantDb) return showToast('Log ind først');
    const form = rentForm || settleForm;
    const fd = new FormData(form);
    const btn = form.querySelector('button[type="submit"]');
    if (btn) btn.disabled = true;
    try {
      if (rentForm) {
        const kr = Number(String(fd.get('kr') || '').replace(/[^\d]/g, ''));
        if (!kr) throw new Error('Skriv en husleje');
        const fra = String(fd.get('fra'));
        const { error } = await demantDb.from('lejemaal_husleje').insert({ lejemaal_id: fd.get('lejemaal'), gaelder_fra: fra, beloeb_md: kr, kilde: `Regulering ${fra.slice(0, 4)}` });
        if (error) throw error;
      } else {
        // Danish decimals (1.234,50) or plain (1234.50).
        const dec = (k) => {
          const raw = String(fd.get(k) || '').trim();
          const n = /,\d{1,2}$/.test(raw) ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
          return Number(n);
        };
        const types = String(fd.get('types') || '').split(',').filter(Boolean);
        const rows = types.map((t) => ({ lejemaal_id: fd.get('lejemaal'), type: t, periode_fra: fd.get('fra'), periode_til: fd.get('til'), forbrug_kr: dec(`forbrug_${t}`), aconto_betalt: dec(`aconto_${t}`), sendt: fd.get('sendt') || null, kilde: 'App' }));
        if (!rows.length || rows.some((r) => !Number.isFinite(r.forbrug_kr) || !Number.isFinite(r.aconto_betalt))) throw new Error('Udfyld beløbene');
        const { error } = await demantDb.from('lejemaal_aconto_afregning').insert(rows);
        if (error) throw error;
      }
      await loadRentals(demantDb);
      showToast('Gemt');
      rerender();
    } catch (err) {
      if (btn) btn.disabled = false;
      showToast(err.message || String(err));
    }
  });

  // Overblik: the løn typed in per person (household.overviewWage); investments come from Investments → Plan
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-overview-edit]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const num = (k) => String(fd.get(k) || '').replace(',', '.');
    store.saveOverviewInputs({ wage: { Janne: num('wageJanne'), Christian: num('wageChristian') }, loanRepay: num('loanRepay') });
  });

  // Lån → Jannes lån til Christian: a month's payment (household.familyLoan.payments); empty removes it
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-family-loan-payment]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    // Danish decimals (6.105,79) or English (6,105.79) or plain.
    const raw = String(fd.get('kr') || '').trim().replace(/\s/g, '');
    const n = /,\d{1,2}$/.test(raw) ? raw.replace(/\./g, '').replace(',', '.') : raw.replace(/,/g, '');
    store.saveFamilyLoanPayment(String(fd.get('month') || ''), n === '' ? null : Number(n));
    showToast('Gemt');
  });

  // Investments → Qube: the sliders of Qube or aktiesparekonto
  document.addEventListener('input', (e) => {
    if (e.target.matches && e.target.matches('[data-qube-ask]')) moveQubeAsk(e.target);
  });

  // Investments → Qube: a purchase, the holding's value or a repayment from Janne typed in (household.qubeFund)
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-qube-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    const kind = form.dataset.qubeForm;
    if (kind === 'repaid') {
      const paid = { date: String(fd.get('date') || ''), kr: Number(fd.get('kr')), note: String(fd.get('note') || '').trim() };
      if (!paid.date || !(paid.kr > 0)) return;
      store.addQubeRow(kind, paid);
      showToast('Saved');
      return;
    }
    // Each class' dollars; an empty field is left out, a typed 0 is a value.
    const parts = Object.fromEntries([...fd].filter(([k, v]) => k.startsWith('part-') && String(v).trim() !== '').map(([k, v]) => [k.slice(5), Number(v)]));
    if (!Object.keys(parts).length) return;
    const row = { date: String(fd.get('date') || ''), usd: Object.values(parts).reduce((t, v) => t + v, 0), rate: Number(fd.get('rate')), parts };
    if (!row.date || !(row.rate > 0) || !(row.usd >= 0) || (kind === 'purchases' && !(row.usd > 0))) return;
    if (kind === 'purchases') row.payer = String(fd.get('payer') || 'Both');
    store.addQubeRow(kind, row);
    showToast('Saved');
  });
  document.addEventListener('click', (e) => {
    const told = e.target.closest && e.target.closest('[data-qube-reported]');
    if (told) {
      store.markQubeReported(told.dataset.qubeReported);
      showToast('Saved');
      return;
    }
    const btn = e.target.closest && e.target.closest('[data-qube-delete]');
    if (!btn || !window.confirm('Delete this row?')) return;
    const [kind, id] = btn.dataset.qubeDelete.split(':');
    store.deleteQubeRow(kind, id);
  });

  // Tax → Forskudsopgørelse: a field's figure typed in from TastSelv (household.forskud); empty removes it
  document.addEventListener('submit', (e) => {
    const form = e.target.closest && e.target.closest('[data-forskud-form]');
    if (!form) return;
    e.preventDefault();
    const fd = new FormData(form);
    // Whole kroner: thousands separators (English commas from data-thousands, or Danish dots) dropped.
    const raw = String(fd.get('kr') || '').replace(/[.,\s]/g, '').replace('−', '-');
    store.saveForskud(form.dataset.forskudForm, String(fd.get('person')), String(fd.get('felt')), raw === '' ? null : Number(raw));
  });

  // Rental business's page menu (a <details>): a tap outside it closes it.
  document.addEventListener('click', (e) => {
    for (const d of document.querySelectorAll('details.rb-pick[open]')) if (!d.contains(e.target)) d.open = false;
  });

  // Rental business: a swipe left or right on the page goes to the next or previous page (the page
  // menu's data-rental-swipe = "previous|next"). Not inside something that scrolls sideways itself
  // (a wide table), and only a clearly sideways swipe.
  let swipeFrom = null;
  document.addEventListener('touchstart', (e) => {
    swipeFrom = null;
    const bar = document.querySelector('[data-rental-swipe]');
    if (!bar || e.touches.length !== 1) return;
    for (let el = e.target; el && el !== document.body; el = el.parentElement) {
      if (el.scrollWidth > el.clientWidth + 2 && /(auto|scroll)/.test(getComputedStyle(el).overflowX)) return;
    }
    swipeFrom = { x: e.touches[0].clientX, y: e.touches[0].clientY };
  }, { passive: true });
  document.addEventListener('touchend', (e) => {
    const from = swipeFrom;
    swipeFrom = null;
    const bar = document.querySelector('[data-rental-swipe]');
    if (!from || !bar || !e.changedTouches.length) return;
    const dx = e.changedTouches[0].clientX - from.x;
    const dy = e.changedTouches[0].clientY - from.y;
    if (Math.abs(dx) < 70 || Math.abs(dx) < 2 * Math.abs(dy)) return;
    const [prev, next] = bar.dataset.rentalSwipe.split('|');
    const to = dx < 0 ? next : prev;
    if (!to) return;
    store.setSubView('rentalpage', to);
    window.scrollTo(0, 0);
  }, { passive: true });

  // The page dropdown at the top of a tab with deep dives (src/viewPick.js pagePick)
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-subview-select]');
    if (!sel) return;
    for (const part of sel.value.split('|')) {
      const [key, id] = part.split(':');
      store.setSubView(key, id);
    }
    // A dropdown in a section further down a page (Rental business: Skat (VSO)) keeps the place.
    if (!sel.closest('.rb-section')) window.scrollTo(0, 0);
  });

  // Every card's view picker (src/viewPick.js): show the card as a table or as a chart
  document.addEventListener('change', (e) => {
    const sel = e.target.closest && e.target.closest('[data-view-select]');
    if (!sel || !sel.dataset.viewKey) return;
    store.getState()[sel.dataset.viewKey] = sel.value;
    rerender();
  });

  // Budget: Ret budget. Each line's amounts for Janne and Christian (a joint line: its amount split by
  // Janne's %) become budget_linjer rows from the date given (the history is kept). A line that had
  // one joint (Fælles) amount gets both people's amounts and a 0 for Fælles, so nothing is counted
  // twice. "Godkend og gem alle" saves every changed line; ✓ on a line saves that line only.
  const budgetRowsFrom = (form, scope) => {
    const from = String(new FormData(form).get('gaelder_fra') || '');
    const amount = (v) => Math.max(0, Number(String(v).replace(',', '.')) || 0);
    const inForce = budgetOn(budgetLines(budgetBook.rows), from);
    const byLine = new Map();
    for (const input of scope.querySelectorAll('input[name^="["]')) {
      const [post, linje, ejer, kategori, konto] = JSON.parse(input.name);
      const key = `${post}|${linje}`;
      const entry = byLine.get(key) || { post, linje, kategori, konto, changed: false, owners: new Set(), values: {} };
      // A joint line comes as its amount ('total') and Janne's part in % ('pct'); a private one per person.
      entry.values[ejer] = ejer === 'pct' ? Math.min(100, amount(input.value)) : amount(input.value);
      if (budgetInputChanged(input, amount)) {
        entry.changed = true;
        entry.owners.add(ejer);
      }
      byLine.set(key, entry);
    }
    for (const l of byLine.values()) {
      if (!('total' in l.values)) continue;
      const pct = 'pct' in l.values ? l.values.pct : 50;
      const janne = Math.round(l.values.total * pct) / 100;
      l.values = { Janne: janne, Christian: Math.round((l.values.total - janne) * 100) / 100 };
      l.joint = true;
    }
    const rows = [];
    for (const l of byLine.values()) {
      if (!l.changed) continue;
      const base = { post: l.post, linje: l.linje, kategori: l.kategori, konto: l.konto, gaelder_fra: from, kilde: 'Rettet i appen' };
      const joint = inForce.find((x) => x.post === l.post && x.line === l.linje && x.owner === 'Fælles' && x.monthly > 0);
      // A private line saves only the person whose figure changed, so the other's "Sidst rettet" stays.
      const owners = l.joint || joint ? ['Janne', 'Christian'] : ['Janne', 'Christian'].filter((o) => l.owners.has(o));
      for (const ejer of owners) rows.push({ ...base, ejer, beloeb_md: l.values[ejer] || 0 });
      if (joint) rows.push({ ...base, ejer: 'Fælles', beloeb_md: 0 });
    }
    return rows;
  };
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form || !form.matches || !form.matches('[data-shared-budget-form]')) return;
    e.preventDefault();
    if (!demantDb) return;
    const rows = budgetRowsFrom(form, form);
    if (!rows.length) return showToast('Intet at gemme');
    const button = form.querySelector('button[type="submit"]');
    if (button) button.disabled = true;
    try {
      await saveBudgetLines(demantDb, rows);
      showToast('Budget gemt');
      rerender();
    } catch (err) {
      showToast(err.message);
    } finally {
      if (button) button.disabled = false;
    }
  });
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-budget-approve]');
    if (!btn) return;
    e.preventDefault();
    const form = btn.closest('form');
    const row = btn.closest('[data-budget-row]');
    if (!form || !row || !demantDb) return;
    if (!form.querySelector('[name="gaelder_fra"]').value) return showToast('Vælg "Gælder fra" øverst');
    const rows = budgetRowsFrom(form, row);
    if (!rows.length) return showToast('Intet at gemme');
    btn.disabled = true;
    try {
      await saveBudgetLines(demantDb, rows);
      showToast(`${rows[0].linje} godkendt`);
      rerender();
    } catch (err) {
      showToast(err.message);
      refreshBudgetApprove(form);
    }
  });

  // Household spending: register loan payments found in the bank's transactions
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-loan-register]');
    if (!btn || !demantDb || loanBook.busy) return;
    const rows = loanBook.unmatched.filter((u) => u.laan_id === btn.dataset.loanRegister);
    loanBook.busy = true;
    try {
      const n = await saveLoanPayments(demantDb, rows);
      await loadLoans(demantDb);
      showToast(`Registreret: ${n} betaling${n === 1 ? '' : 'er'} på lånet`);
    } catch (err) {
      showToast(err.message);
    }
    loanBook.busy = false;
    rerender();
  });

  // Household spending → Mortgage: correct, add or delete a paid term, a rate or the loan's details
  // (tables laan_betalinger, laan_satser, laan). The plan is worked out again from them.
  const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-loan-payment-form], [data-loan-rate-form], [data-skat-form], [data-loan-form]');
    if (!form) return;
    e.preventDefault();
    if (!demantDb || loanBook.busy) return;
    const f = new FormData(form);
    const text = (k) => String(f.get(k) || '').trim();
    const amount = (k) => (text(k) === '' ? null : Math.round(Number(text(k)) * 100) / 100);
    const laanId = form.dataset.loanId;
    loanBook.busy = true;
    try {
      if (form.matches('[data-loan-payment-form]')) {
        const row = {
          laan_id: laanId,
          termin: text('termin'),
          betalt_dato: isDate(text('betalt_dato')) ? text('betalt_dato') : null,
          ydelse: amount('ydelse'),
          rente: amount('rente'),
          bidrag: amount('bidrag') ?? 0,
          afdrag: amount('afdrag'),
          restgaeld: amount('restgaeld'),
        };
        if (row.afdrag == null && row.ydelse != null && row.rente != null) row.afdrag = Math.round((row.ydelse - row.rente - row.bidrag) * 100) / 100;
        if (!isDate(row.termin) || [row.ydelse, row.rente, row.afdrag, row.restgaeld].some((v) => !Number.isFinite(v))) {
          showToast('Skriv termin, ydelse, rente og restgæld');
        } else {
          const id = form.dataset.paymentId;
          if (!id) row.kilde = 'Indtastet';
          await saveLoanPayment(demantDb, id, row);
          showToast(`Termin ${row.termin.slice(5, 7)}.${row.termin.slice(0, 4)} ${id ? 'rettet' : 'tilføjet'}`);
          await loadLoans(demantDb);
        }
      } else if (form.matches('[data-skat-form]')) {
        const row = {
          person: text('person') === 'Janne' ? 'Janne' : 'Christian',
          aar: Number(text('aar')),
          rubrik: '41',
          post: 'Renteudgifter realkredit',
          vaerdi: -Math.abs(amount('vaerdi')),
          enhed: 'kr',
          kilde_type: text('kilde_type') === 'forskudsopgørelse' ? 'forskudsopgørelse' : 'årsopgørelse', // a fradrag, negative as on the årsopgørelse
          kilde: `${text('kilde_type') === 'forskudsopgørelse' ? 'Forskudsopgørelse' : 'Årsopgørelse'} ${text('aar')}`,
        };
        if (!Number.isInteger(row.aar) || !Number.isFinite(row.vaerdi)) {
          showToast('Skriv år og beløb');
        } else {
          await saveSkatteopgoerelse(demantDb, row);
          showToast(`${row.person} ${row.aar} gemt`);
          await loadSkatteopgoerelse(demantDb);
        }
      } else if (form.matches('[data-loan-rate-form]')) {
        const row = {
          laan_id: laanId,
          gaelder_fra: text('gaelder_fra'),
          rentesats: Number(text('rentesats')),
          bidragssats: text('bidragssats') === '' ? 0 : Number(text('bidragssats')),
          skoen: f.get('skoen') === 'on',
          afdragsfri: f.get('afdragsfri') === 'on',
          kilde: text('kilde') || null,
        };
        if (!isDate(row.gaelder_fra) || !Number.isFinite(row.rentesats) || !Number.isFinite(row.bidragssats)) {
          showToast('Skriv dato og rentesats');
        } else {
          await saveLoanRate(demantDb, form.dataset.rateId, row);
          showToast(`Sats fra ${row.gaelder_fra.split('-').reverse().join('.')} gemt`);
          await loadLoans(demantDb);
        }
      } else {
        const row = {
          navn: text('navn'),
          laangiver: text('laangiver') || null,
          laanenummer: text('laanenummer') || null,
          hovedstol: amount('hovedstol'),
          udbetalt: text('udbetalt'),
          foerste_termin: text('foerste_termin'),
          sidste_termin: text('sidste_termin'),
          terminer_pr_aar: Number(text('terminer_pr_aar')) || 4,
          bank_konto: text('bank_konto') || null,
          bank_kategori: text('bank_kategori') || null,
          note: text('note') || null,
        };
        if (!row.navn || !(row.hovedstol > 0) || ![row.udbetalt, row.foerste_termin, row.sidste_termin].every(isDate)) {
          showToast('Skriv navn, hovedstol og datoer');
        } else if (row.sidste_termin < row.foerste_termin) {
          showToast('Sidste termin skal være efter første termin');
        } else {
          await saveLoan(demantDb, laanId, row);
          showToast('Lånet er gemt');
          await loadLoans(demantDb);
        }
      }
    } catch (err) {
      showToast(err.message);
    }
    loanBook.busy = false;
    rerender();
  });

  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-loan-payment-delete], [data-loan-rate-delete]');
    if (!btn || !demantDb || loanBook.busy) return;
    const payment = btn.dataset.loanPaymentDelete;
    if (!window.confirm(payment ? 'Slet denne termin? Bankens postering vises så som ikke registreret igen.' : 'Slet denne sats?')) return;
    loanBook.busy = true;
    try {
      if (payment) await deleteLoanPayment(demantDb, payment);
      else await deleteLoanRate(demantDb, btn.dataset.loanRateDelete);
      showToast(payment ? 'Terminen er slettet' : 'Satsen er slettet');
      await loadLoans(demantDb);
    } catch (err) {
      showToast(err.message);
    }
    loanBook.busy = false;
    rerender();
  });

  // Household spending: add or correct a document's ejendomsskat line, a valuation or an owner
  // (tables ejendomsskat, ejendomsvurdering, ejendomsejer: facts only; estimates are calculated)
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-ejendomsskat-form], [data-ejendomsvurdering-form], [data-ejendomsejer-form]');
    if (!form) return;
    e.preventDefault();
    if (!demantDb) return;
    const f = new FormData(form);
    const text = (k) => String(f.get(k) || '').trim();
    const opt = (k) => (text(k) === '' ? null : Number(text(k)));
    const isDate = (v) => /^\d{4}-\d{2}-\d{2}$/.test(v);
    try {
      if (form.matches('[data-ejendomsvurdering-form]')) {
        const row = {
          ejendom: 'Hjem',
          vurderingsaar: Number(f.get('vurderingsaar')),
          status: text('status') === 'foreløbig' ? 'foreløbig' : 'endelig',
          ejendomsvaerdi: opt('ejendomsvaerdi'),
          grundvaerdi: opt('grundvaerdi'),
          skatteaar: opt('skatteaar'),
          kilde: text('kilde') || 'Vurderingsportalen',
        };
        if (!Number.isInteger(row.vurderingsaar) || (row.ejendomsvaerdi == null && row.grundvaerdi == null)) return showToast('Skriv mindst én af de to værdier');
        await saveEjendomsvurdering(demantDb, row);
        showToast(`Vurdering ${row.vurderingsaar} gemt (${row.status})`);
      } else if (form.matches('[data-ejendomsejer-form]')) {
        const row = {
          ejendom: 'Hjem',
          ejer: text('ejer') === 'Janne' ? 'Janne' : 'Christian',
          andel: Number(f.get('andel')) / 100,
          fra: text('fra'),
          til: isDate(text('til')) ? text('til') : null,
        };
        if (!(row.andel > 0 && row.andel <= 1) || !isDate(row.fra)) return showToast('Skriv ejerandel og fra-dato');
        if (row.til && row.til < row.fra) return showToast('Til skal være efter fra');
        await saveEjendomsejer(demantDb, row);
        showToast(`${row.ejer} gemt som ejer`);
      } else {
        const aar = Number(f.get('aar'));
        // A period date only counts in the row's own year.
        const inYear = (k) => (isDate(text(k)) && text(k).startsWith(String(aar)) ? text(k) : null);
        const kildeType = ['årsopgørelse', 'forskudsopgørelse', 'billet'].includes(text('kilde_type')) ? text('kilde_type') : 'årsopgørelse';
        const row = {
          ejendom: 'Hjem',
          aar,
          ejer: ['Christian', 'Janne'].includes(text('ejer')) ? text('ejer') : 'Fælles',
          post: text('post'),
          kilde_type: kildeType,
          start_periode: inYear('start_periode'),
          slut_periode: inYear('slut_periode'),
          beloeb: Number(f.get('beloeb')),
          grundlag: opt('grundlag'),
          kilde: text('kilde') || `${{ årsopgørelse: 'Årsopgørelse', forskudsopgørelse: 'Forskudsopgørelse', billet: 'Ejendomsskattebillet' }[kildeType]} ${aar}`,
        };
        if (!Number.isInteger(aar) || !row.post || !Number.isFinite(row.beloeb)) return;
        if (row.start_periode && row.slut_periode && row.start_periode > row.slut_periode) return showToast('Start periode skal være før slut periode');
        await saveEjendomsskat(demantDb, row);
        showToast(`${row.post} ${aar} gemt (${row.ejer})`);
      }
      await loadLoans(demantDb);
    } catch (err) {
      showToast(err.message);
    }
    rerender();
  });

  // Tax tab: add other share income (the share_income table)
  document.addEventListener('submit', async (e) => {
    const form = e.target.closest('[data-share-income-form]');
    if (!form) return;
    e.preventDefault();
    if (!demantDb) return;
    const f = new FormData(form);
    const row = {
      owner: String(f.get('owner')),
      date: String(f.get('date')),
      source: String(f.get('source') || '').trim(),
      amount: Number(f.get('amount')),
    };
    if (!row.source || !Number.isFinite(row.amount) || !row.date) return;
    try {
      await addShareIncome(demantDb, row);
      showToast(`Added ${row.source} for ${row.owner}`);
    } catch (err) {
      showToast(`Could not add it: ${err.message}`);
    }
    rerender();
  });

  // Tax tab: delete a row of other share income
  document.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-share-income-delete]');
    if (!btn || !demantDb) return;
    if (!window.confirm('Delete this share income?')) return;
    try {
      await deleteShareIncome(demantDb, btn.dataset.shareIncomeDelete);
      showToast('Deleted');
    } catch (err) {
      showToast(`Could not delete it: ${err.message}`);
    }
    rerender();
  });

  // Saxo Bank (trades view): period of the profit chart, as the Yahoo buttons
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tb-period]');
    if (!btn) return;
    tradeBook.period = btn.dataset.tbPeriod;
    rerender();
  });

  // Saxo Bank (trades view): fetch live prices again
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-refresh-quotes]')) return;
    refreshTradeQuotes({ force: true });
  });

  // Saxo Bank / Nordnet (trades view): correct a trade typed in by hand
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-trade-edit]');
    if (btn) openTradeEdit(btn.dataset.tradeEdit);
  });

  // Plan tab: tick a step in the month's to-do list. A buy or sell opens the trade form first.
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-plan-step]');
    if (!btn) return;
    const [month, id] = btn.dataset.planStep.split('|');
    const trade = btn.dataset.planTrade ? planStepTrade(id) : null;
    if (trade) openTradeModal(month, id, trade);
    else store.togglePlanStep(month, id);
  });

  // Plan tab: remove the example holdings that came with the app
  document.addEventListener('click', (e) => {
    if (!e.target.closest('[data-remove-demo]')) return;
    store.removeHoldings(DEMO_HOLDING_IDS);
    showToast('Example holdings removed');
  });

  // One-tap import: Save or Dismiss on the Plan tab
  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-plan-import]');
    if (!btn) return;
    const raw = sessionStorage.getItem(PLAN_IMPORT_KEY);
    sessionStorage.removeItem(PLAN_IMPORT_KEY);
    const payload = raw ? parsePlanImport(raw) : null;
    if (btn.dataset.planImport === 'save' && payload) {
      store.applyPlanImport(payload);
      showToast(`Saved ${payload.holdings.length} holdings`);
    } else {
      rerender();
    }
  });

  // Investment plan forms: a person's settings, or a month's PMI
  document.addEventListener('submit', (e) => {
    const form = e.target;
    const kind = form && form.dataset ? form.dataset.planForm : '';
    if (!kind) return;
    e.preventDefault();
    const fd = new FormData(form);
    const n = (k) => Number(String(fd.get(k) ?? '').replace(',', '.')) || 0;
    if (kind === 'pmi') {
      const value = n('value');
      if (!(value > 0)) return;
      store.addPmiReading(String(fd.get('month') || ''), value);
      showToast('PMI saved');
    } else if (kind === 'person') {
      const patch = { broadOnly: fd.get('broadOnly') === 'on', buys: fd.getAll('buys').map(String) };
      for (const k of ['monthly', 'lumpSum', 'askDeposited', 'askCash']) patch[k] = n(k);
      store.updatePlanPerson(String(fd.get('owner')), patch);
      showToast('Saved');
    } else if (kind === 'fund') {
      store.updatePlanFund({ usd: n('usd'), rate: n('rate'), keep: n('keep'), sellDemant: fd.get('sellDemant') !== 'no', loanPct: n('loanPct'), taxEtf: String(fd.get('taxEtf') || '').trim() ? n('taxEtf') : null });
      showToast('Saved');
    }
  });

  // Amount fields with data-thousands: show English thousands separators while typing.
  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el || !el.hasAttribute || !el.hasAttribute('data-thousands')) return;
    const digits = el.value.replace(/[^0-9]/g, '');
    const formatted = digits ? Number(digits).toLocaleString('en-US') : '';
    if (formatted === el.value) return;
    // Keep the caret after the same number of digits.
    const before = el.value.slice(0, el.selectionStart ?? el.value.length).replace(/[^0-9]/g, '').length;
    el.value = formatted;
    let pos = 0;
    for (let seen = 0; pos < formatted.length && seen < before; pos += 1) if (/[0-9]/.test(formatted[pos])) seen += 1;
    el.setSelectionRange?.(pos, pos);
  });

  // Household forms: spending, pensions, Airbnb bookings, property values and loans
  const HH_NUMBERS = ['amount', 'balance', 'monthlyContribution', 'nights', 'payout', 'value', 'monthlyCosts', 'monthlyRent', 'ratePct', 'monthlyPayment', 'areaM2', 'purchasePrice'];
  document.addEventListener('submit', (e) => {
    const form = e.target;
    const kind = form && form.dataset ? form.dataset.hhForm : '';
    if (!kind) return;
    e.preventDefault();
    const data = {};
    for (const [k, v] of new FormData(form).entries()) {
      // Fields with data-thousands carry English thousands separators (9,840,000): drop them.
      const grouped = form.querySelector(`[name="${k}"]`)?.hasAttribute('data-thousands');
      const raw = grouped ? String(v).replace(/[,\s]/g, '') : String(v).replace(',', '.');
      data[k] = HH_NUMBERS.includes(k) ? Number(raw) || 0 : String(v).trim();
    }
    if (kind === 'property') {
      const { id, ...rest } = data;
      let patch = rest;
      if ('purchasePrice' in patch && demantDb && loanBook.propertiesReady) {
        // Facts (purchase price, size) go to the ejendom table; the sell price stays in the app state.
        const { purchasePrice, purchaseDate, areaM2, ...appPatch } = patch;
        patch = appPatch;
        saveEjendom(demantDb, { ejendom: 'Hjem', koebspris: purchasePrice || null, koebsdato: purchaseDate || null, areal_m2: areaM2 || null })
          .then(() => loadLoans(demantDb))
          .then(() => rerender())
          .catch((err) => showToast(err.message));
      }
      store.updateProperty(id, patch);
      showToast('Saved');
    } else if (kind === 'loan') {
      const { propertyId, ...loan } = data;
      store.addPropertyLoan(propertyId, loan);
      showToast('Loan added');
    } else {
      if (!data.id) delete data.id;
      const isNew = !data.id;
      store.upsertHouseholdItem(kind, data);
      showToast(isNew ? 'Added' : 'Saved');
    }
  });

  // Employee share plan forms (rendered inside the Employee Shares tab)
  document.addEventListener('submit', async (e) => {
    const form = e.target;
    if (!form || !['espSettingsForm', 'espPurchaseForm', 'essSaleForm', 'espImportForm', 'espSalaryForm'].includes(form.id)) return;
    e.preventDefault();
    const val = (id) => document.getElementById(id)?.value ?? '';
    const checked = (id) => Boolean(document.getElementById(id)?.checked);

    if (form.id === 'espSalaryForm') {
      if (!demantDb) return;
      const entry = {
        validFrom: val('espSalaryFrom'),
        grossSalary: Number(val('espSalaryGross')),
        contributionPct: Number(val('espSalaryPct')),
        currency: store.getEmployeePlan().settings.currency || 'DKK',
      };
      const button = form.querySelector('button[type="submit"]');
      if (button) button.disabled = true;
      try {
        await demant.saveSalary(demantDb, entry);
        await reloadSalaries();
        showToast(
          `Salary from ${entry.validFrom} saved: ${formatCurrency(demant.salaryContribution(entry), entry.currency)} a month into shares`
        );
      } catch (err) {
        showToast(err.message);
      } finally {
        if (button) button.disabled = false;
      }
      return;
    }

    if (form.id === 'espSettingsForm') {
      store.updateEmployeePlanSettings({
        companyName: val('espCompanyName').trim(),
        ticker: val('espTicker').trim(),
        marketSymbol: val('espMarketSymbol').trim().toUpperCase(),
        owner: val('espOwner'),
        currency: val('espCurrency') || 'DKK',
        // In database mode the salary comes from the salary history instead.
        ...(document.getElementById('espSalary')
          ? { grossMonthlySalary: Number(val('espSalary')) || 0, contributionPct: Number(val('espPct')) || 0 }
          : {}),
        purchaseDay: Number(val('espPurchaseDay')) || 8,
        currentPrice: Number(val('espCurrentPrice')) || 0,
        salaryMarginalTaxPct: Number(val('espMarginal')) || 0,
        shareTaxLowPct: Number(val('espLow')) || 0,
        shareTaxHighPct: Number(val('espHigh')) || 0,
        shareTaxThresholds: parseThresholds(val('espThresholds')),
        autoPurchases: checked('espAuto'),
        broadPlan: checked('espBroadPlan'),
        marriedDoubleThreshold: checked('espMarried'),
      });
      showToast('Employee share plan saved');
      return;
    }

    if (form.id === 'espPurchaseForm') {
      const price = Number(val('espPrice'));
      const shares = Number(val('espShares'));
      if (!(price > 0) && !(shares > 0)) {
        showToast('Enter the number of shares or the price per share');
        return;
      }
      if (demantDb) {
        const ccy = store.getEmployeePlan().settings.currency || 'DKK';
        const trade = demant.purchaseToTrade(
          { date: val('espDate') || new Date().toISOString().slice(0, 10), amount: val('espAmount'), shares, price },
          ccy
        );
        try {
          const result = await demant.addTrade(demantDb, trade);
          await reloadDemantTrades();
          showToast(result.created ? 'Purchase saved' : 'That purchase was already saved');
        } catch (err) {
          showToast(err.message);
        }
        return;
      }
      store.addEmployeePurchase({
        date: val('espDate'),
        amount: Number(val('espAmount')) || 0,
        price: price > 0 ? price : 0,
        shares: shares > 0 ? shares : '',
        grossSalary: store.getEmployeePlan().settings.grossMonthlySalary,
        source: 'manual',
      });
      showToast('Purchase added');
      return;
    }

    if (form.id === 'essSaleForm') {
      const shares = Number(val('essShares'));
      const price = Number(val('essPrice'));
      if (!(shares > 0) || !(price > 0)) {
        showToast('Enter shares sold and the sell price');
        return;
      }
      if (demantDb) {
        const ccy = store.getEmployeePlan().settings.currency || 'DKK';
        const trade = demant.saleToTrade({ date: val('essDate') || new Date().toISOString().slice(0, 10), shares, price }, ccy);
        try {
          const result = await demant.addTrade(demantDb, trade);
          await reloadDemantTrades();
          showToast(result.created ? 'Sale saved' : 'That sale was already saved');
        } catch (err) {
          showToast(err.message);
        }
        return;
      }
      store.addEmployeeSale({ date: val('essDate'), shares, price });
      showToast('Sale registered');
      return;
    }

    if (form.id === 'espImportForm') {
      let text = val('espImportText');
      const file = document.getElementById('espImportFile')?.files?.[0];
      if (file) text = await file.text();
      const plan = store.getEmployeePlan();
      const parsed = parsePlanHistory(text, plan.settings);
      if (!parsed.purchases.length && !parsed.sales.length) {
        showToast('No purchases or sales found in the pasted rows');
        return;
      }
      const replace = checked('espImportReplace');
      if (replace && (plan.purchases.length || plan.sales.length)) {
        if (!window.confirm('Replace your existing purchases and sales with the imported rows?')) return;
      }
      if (demantDb) {
        const ccy = plan.settings.currency || 'DKK';
        const trades = [
          ...parsed.purchases.map((p) => demant.purchaseToTrade(p, ccy)),
          ...parsed.sales.map((x) => demant.saleToTrade(x, ccy)),
        ];
        try {
          if (replace) await demant.deleteAllTrades(demantDb);
          const { created, existing } = await demant.addTrades(demantDb, trades);
          // Salary changes in the sheet go into the salary history; months already there are kept.
          let salaries = 0;
          for (const change of demant.salaryChanges(parsed.purchases, ccy)) {
            if (demant.salaryFor(employeeUi.salaries || [], change.validFrom)?.validFrom === change.validFrom) continue;
            await demant.saveSalary(demantDb, change, { replace: false });
            salaries += 1;
          }
          showToast(
            `Saved ${created} trades${existing ? ` (${existing} were already saved)` : ''}` +
              (salaries ? ` and ${salaries} salary change${salaries > 1 ? 's' : ''}` : '')
          );
        } catch (err) {
          showToast(`Import stopped: ${err.message}`);
        }
        await reloadDemantTrades();
        refreshEmployeePlan({ force: true });
        return;
      }
      const result = store.importEmployeeHistory(parsed, { replace });
      showToast(`Imported ${result.purchases} purchases and ${result.sales} sales`);
      refreshEmployeePlan({ force: true });
    }
  });

  // Submit Holding Form
  document.getElementById('holdingForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const platformSel = document.getElementById('holdingPlatformSelect').value;
    const platform =
      platformSel === '__CUSTOM__'
        ? document.getElementById('holdingCustomPlatform').value.trim()
        : platformSel;
    const ownerSel = document.getElementById('holdingOwnerSelect').value;
    const owner =
      ownerSel === '__CUSTOM__'
        ? document.getElementById('holdingCustomOwner').value.trim()
        : ownerSel;

    const saved = store.upsertHolding({
      id: document.getElementById('holdingId').value || undefined,
      name: document.getElementById('holdingName').value,
      ticker: document.getElementById('holdingTicker').value,
      assetType: document.getElementById('holdingAssetType').value,
      platform,
      accountType: document.getElementById('holdingAccountType').value,
      owner,
      currency: document.getElementById('holdingCurrency').value,
      quantity: document.getElementById('holdingQuantity').value,
      avgCost: document.getElementById('holdingAvgCost').value,
      currentPrice: document.getElementById('holdingCurrentPrice').value,
      dailyChangePct: document.getElementById('holdingDailyChangePct').value,
      notes: document.getElementById('holdingNotes').value,
    });

    closeModal('holdingModal');
    showToast(`Saved ${saved.name} (${saved.platform})`);
  });

  // Submit Schedule Form
  document.getElementById('scheduleForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const platformSel = document.getElementById('schedulePlatformSelect').value;
    const platform =
      platformSel === '__CUSTOM__'
        ? document.getElementById('scheduleCustomPlatform').value.trim()
        : platformSel;

    const saved = store.upsertSchedule({
      id: document.getElementById('scheduleId').value || undefined,
      title: document.getElementById('scheduleTitle').value,
      holdingId: document.getElementById('scheduleHoldingId').value,
      ticker: document.getElementById('scheduleTicker').value,
      platform,
      owner: document.getElementById('scheduleOwnerSelect').value,
      accountType: document.getElementById('scheduleAccountType').value,
      amount: document.getElementById('scheduleAmount').value,
      currency: document.getElementById('scheduleCurrency').value,
      frequency: document.getElementById('scheduleFrequency').value,
      dayOfMonth: document.getElementById('scheduleDayOfMonth').value,
      specificDate: document.getElementById('scheduleSpecificDate').value,
      autoExecute: document.getElementById('scheduleAutoExecute').checked,
      active: document.getElementById('scheduleActive').checked,
      notes: document.getElementById('scheduleNotes').value,
    });

    closeModal('scheduleModal');
    showToast(`Saved schedule "${saved.title}"`);
  });

  // Submit Quick Price Update Form
  document.getElementById('priceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = document.getElementById('priceHoldingId').value;
    const price = document.getElementById('quickNewPrice').value;
    const pct = document.getElementById('quickDailyPct').value;
    const updated = store.updateHoldingPrice(id, price, pct === '' ? null : pct);
    closeModal('priceModal');
    if (updated) showToast(`Updated price for ${updated.name}`);
  });

  // Settings Modal Forms
  document.getElementById('addMemberForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('newMemberInput');
    store.addHouseholdMember(input.value);
    input.value = '';
    renderSettingsMembers();
    showToast('Added household member');
  });

  document.getElementById('addPlatformForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const input = document.getElementById('newPlatformInput');
    store.addCustomPlatform(input.value);
    showToast(`Added platform "${input.value.trim()}"`);
    input.value = '';
  });

  document.getElementById('exportJsonBtn').addEventListener('click', () => {
    downloadFile(
      `mymoney-backup-${new Date().toISOString().slice(0, 10)}.json`,
      store.exportJSON(),
      'application/json'
    );
    showToast('Exported JSON backup');
  });

  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    downloadFile(
      `mymoney-holdings-${new Date().toISOString().slice(0, 10)}.csv`,
      store.exportHoldingsCSV(),
      'text/csv'
    );
    showToast('Exported holdings CSV');
  });

  document.getElementById('importJsonInput').addEventListener('change', async (e) => {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    try {
      const text = await file.text();
      store.importJSON(text);
      closeModal('settingsModal');
      showToast('Imported household portfolio backup');
    } catch (err) {
      window.alert(err.message || 'Could not import JSON file.');
    } finally {
      e.target.value = '';
    }
  });

  document.getElementById('resetSampleBtn').addEventListener('click', () => {
    if (window.confirm('Restore the default demo household portfolio and schedule?')) {
      store.resetToSampleData();
      closeModal('settingsModal');
      showToast('Restored demo household data');
    }
  });

  document.getElementById('clearAllBtn').addEventListener('click', () => {
    if (window.confirm('Clear all holdings and schedules so you can start completely empty?')) {
      store.clearAllData();
      closeModal('settingsModal');
      showToast('Cleared all portfolio data');
    }
  });

  // Close modal on backdrop click or Escape key
  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) backdrop.classList.add('hidden');
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeAllModals();
      return;
    }
    if (e.key === 'Enter' && e.target && e.target.id === 'marketSearchInput') {
      e.preventDefault();
      if (marketSearchTimer) clearTimeout(marketSearchTimer);
      runMarketSearch(e.target.value, { selectFirstOnResolve: true });
    }
  });
}

const cloudEnabled = isCloudConfigured();
employeeUi.cloud = cloudEnabled;
const cloud = cloudEnabled ? await import('./cloud.js') : null;
if (cloud) {
  await requireCloudLogin(cloud);
} else {
  await requireLogin();
}
document.getElementById('logoutBtn')?.addEventListener('click', async () => {
  if (cloud) {
    await cloud.signOut().catch(() => {});
    window.location.reload();
  } else {
    logout();
  }
});
bindEvents();
rerender();
const importView = initImportView({ store, showToast, enabled: cloudEnabled });
document.getElementById('openSettingsBtn')?.addEventListener('click', () => importView.refresh());
let firstLoad = Promise.resolve();
if (cloud) {
  const syncEl = document.getElementById('syncStatus');
  const labels = { saving: 'Saving…', saved: 'Saved', offline: 'Offline – will sync', error: 'Not saved', updated: 'Updated' };
  demantDb = await cloud.getClient();
  // Draw the last figures stored on this device first, then fetch the live ones.
  if (cloud.hasCachedLoad()) {
    cloud.setCacheMode('cache');
    try {
      await Promise.all([reloadDemantTrades({ quiet: true }), reloadTradeBook({ quiet: true })]);
    } finally {
      cloud.setCacheMode('network');
    }
  }
  const stateSync = cloud.startStateSync(store, {
    onStatus(status, detail) {
      syncEl.classList.remove('hidden');
      syncEl.textContent = labels[status] || '';
      syncEl.title = detail || '';
      if (status === 'updated') showToast('Loaded changes from the other device');
      if (status === 'error') showToast(`Could not save to the database: ${detail}`);
    },
  });
  // Everything read from the database, at once: the app state first and then the Demant
  // trades (the first run moves trades out of the state), beside all the other tables.
  const loadAll = (migrate) =>
    withLoading(() =>
      Promise.all([(migrate ? stateSync : Promise.resolve()).then(() => reloadDemantTrades({ migrate })), reloadTradeBook()])
    );
  firstLoad = loadAll(true).then(() => {
    cloud.markCachedLoad();
    const waiting = (store.getEmployeePlan().pending || []).length;
    if (waiting) showToast(`${waiting} new Demant trade${waiting > 1 ? 's' : ''} to approve in Employee Shares`);
  });
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') loadAll(false);
  });
} else {
  document.body.classList.remove('loading');
}
// The Demant check needs the trades from the database first.
firstLoad.then(() => {
  if (store.getEmployeePlan().purchases.length) refreshEmployeePlan();
});
if (store.getState().activeTab === 'markets') {
  refreshCuratedMarketList();
  loadMarketInstrument(marketState.selectedSymbol);
}
initPWA();
