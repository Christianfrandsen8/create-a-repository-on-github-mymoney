import {
  ASSET_TYPES,
  SUPPORTED_CURRENCIES,
  formatCurrency,
  formatPercent,
} from './calculations.js';
import { PortfolioStore } from './store.js';
import { escapeHtml, renderApp } from './ui.js';

const store = new PortfolioStore();
let deferredInstallPrompt = null;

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
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js', { scope: './' }).catch((err) => {
        console.warn('Service worker registration failed:', err);
      });
    });
  }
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

function openHoldingModal(holdingId = null) {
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
    : 'Add Investment';
  document.getElementById('holdingId').value = holding ? holding.id : '';
  document.getElementById('holdingName').value = holding ? holding.name : '';
  document.getElementById('holdingTicker').value = holding ? holding.ticker : '';
  document.getElementById('holdingAssetType').value = holding ? holding.assetType : 'Index Fund';
  document.getElementById('holdingPlatformSelect').value = holding
    ? holding.platform
    : state.filters.platform !== 'ALL'
      ? state.filters.platform
      : 'Nordnet';
  document.getElementById('holdingAccountType').value = holding
    ? holding.accountType
    : 'ASK (Share Savings)';
  document.getElementById('holdingOwnerSelect').value = holding
    ? holding.owner
    : state.filters.owner !== 'ALL'
      ? state.filters.owner
      : owners[0] || 'Joint';
  document.getElementById('holdingCurrency').value = holding
    ? holding.currency
    : state.displayCurrency;
  document.getElementById('holdingQuantity').value = holding ? holding.quantity : '';
  document.getElementById('holdingAvgCost').value = holding ? holding.avgCost : '';
  document.getElementById('holdingCurrentPrice').value = holding ? holding.currentPrice : '';
  document.getElementById('holdingDailyChangePct').value = holding ? holding.dailyChangePct : 0;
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

function openScheduleModal(scheduleId = null) {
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
  document.getElementById('scheduleTitle').value = item ? item.title : '';
  document.getElementById('scheduleHoldingId').value = item ? item.holdingId || '' : '';
  document.getElementById('scheduleTicker').value = item ? item.ticker || '' : '';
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

function bindEvents() {
  // Re-render whenever store state changes
  store.subscribe(() => {
    renderApp(store);
  });

  // Topbar currency switcher
  document.getElementById('currencySelect').addEventListener('change', (e) => {
    store.setDisplayCurrency(e.target.value);
  });

  // Header buttons
  document.getElementById('addHoldingHeaderBtn').addEventListener('click', () => openHoldingModal());
  document.getElementById('addScheduleHeaderBtn').addEventListener('click', () => openScheduleModal());
  document.getElementById('openSettingsBtn').addEventListener('click', () => openSettingsModal());
  document.getElementById('installAppHeaderBtn').addEventListener('click', triggerInstallPrompt);
  document.getElementById('installAppSettingsBtn').addEventListener('click', triggerInstallPrompt);

  // Global delegated click handler
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-tab], [data-goto-tab], [data-nav], [data-filter-owner], [data-filter-platform], [data-timeframe], [data-open-holding-modal], [data-open-schedule-modal], [data-edit-holding], [data-delete-holding], [data-price-holding], [data-edit-schedule], [data-delete-schedule], [data-toggle-schedule], [data-exec-schedule], [data-undo-exec], [data-close-modal]');
    if (!target) return;

    if (target.dataset.tab) {
      store.setActiveTab(target.dataset.tab);
      return;
    }
    if (target.dataset.gotoTab) {
      store.setActiveTab(target.dataset.gotoTab);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      return;
    }
    if (target.dataset.nav) {
      e.preventDefault();
      store.setActiveTab(target.dataset.nav);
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
    if (target.dataset.closeModal) {
      closeModal(target.dataset.closeModal);
    }
  });

  // Search & projection sliders (delegated input events)
  document.addEventListener('input', (e) => {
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
    if (e.key === 'Escape') closeAllModals();
  });
}

bindEvents();
renderApp(store);
initPWA();
