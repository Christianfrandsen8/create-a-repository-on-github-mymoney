const CACHE_NAME = 'mymoney-cache-v290';

// The app's files are served from this version's cache, with no network round trip per file
// (there are ~60 modules, fetched level by level). Every change bumps CACHE_NAME, so the browser
// installs a new worker, which fetches all files fresh (skipping the HTTP cache, which GitHub
// Pages lets phones keep for 10 minutes) and takes over; the page then reloads (main.js,
// watchForNewVersion). A file not in the list is fetched once and kept in this version's cache.
const FRESH = { cache: 'no-cache' };

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './src/main.js',
  './src/xlsx.js',
  './src/exportCards.js',
  './src/ui.js',
  './src/marketsView.js',
  './src/marketData.js',
  './src/store.js',
  './src/auth.js',
  './src/config.js',
  './src/cloud.js',
  './src/csvImport.js',
  './src/importView.js',
  './src/demantTransactions.js',
  './lib/supabase-js.mjs',
  './src/calculations.js',
  './src/charts.js',
  './src/sampleData.js',
  './src/employeeShares.js',
  './src/employeeSharesView.js',
  './src/household.js',
  './src/householdViews.js',
  './src/investmentPlan.js',
  './src/investmentPlanView.js',
  './src/employeeFund.js',
  './src/qubeCharts.js',
  './src/qubeAsk.js',
  './src/qubeFund.js',
  './src/qubeFundView.js',
  './src/combinedView.js',
  './src/airbnb.js',
  './src/airbnbView.js',
  './src/airbnbDb.js',
  './src/tradeEntry.js',
  './src/positions.js',
  './src/tradeBook.js',
  './src/taxView.js',
  './src/taxes.js',
  './src/forskud.js',
  './src/mortgage.js',
  './src/mortgageView.js',
  './src/loanCompare.js',
  './src/loanCompareView.js',
  './src/familyLoan.js',
  './src/familyLoanView.js',
  './src/bankImport.js',
  './src/bankBook.js',
  './src/spendingOverview.js',
  './src/budgetBook.js',
  './src/suggestions.js',
  './src/bankView.js',
  './src/loanBook.js',
  './src/rental.js',
  './src/rentalTax.js',
  './src/rentalBook.js',
  './src/rentalCash.js',
  './src/rentalCashBook.js',
  './src/rentalCashView.js',
  './src/rentalView.js',
  './src/rentalBusinessView.js',
  './src/rentalCheck.js',
  './src/rentalReport.js',
  './src/rentalJobs.js',
  './src/rentalJobsView.js',
  './src/ejendomsskat.js',
  './src/ejendomsskatView.js',
  './src/keepForm.js',
  './src/pendingMoves.js',
  './src/housing.js',
  './src/housingView.js',
  './src/spendSummary.js',
  './src/spendSummaryView.js',
  './src/viewPick.js',
  './src/categoryIcons.js',
  './src/queryCache.js',
  './src/fetchAll.js',
  './src/sharedCosts.js',
  './src/sharedCostsView.js',
  './src/postingsDive.js',
  './src/spending.js',
  './src/spendingView.js',
  './src/bankMonth.js',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png',
  './icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(PRECACHE_ASSETS.map((url) => new Request(url, { cache: 'reload' }))))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith('mymoney-cache-') && key !== CACHE_NAME)
            .map((key) => caches.delete(key))
        )
      )
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.endsWith('/sw.js')) return; // the version check always asks the server

  event.respondWith(
    (async () => {
      const cache = await caches.open(CACHE_NAME);
      const cached = request.mode === 'navigate' ? await cache.match('./index.html') : await cache.match(request);
      if (cached) return cached;
      try {
        // A navigation request cannot be copied with options, so it is fetched by its URL.
        const response = await fetch(request.mode === 'navigate' ? request.url : request, { ...FRESH, credentials: 'same-origin' });
        if (response && response.ok && response.type === 'basic') {
          cache.put(request.mode === 'navigate' ? './index.html' : request, response.clone());
        }
        return response;
      } catch (err) {
        const fallback = await caches.match(request);
        if (fallback) return fallback;
        throw err;
      }
    })()
  );
});
