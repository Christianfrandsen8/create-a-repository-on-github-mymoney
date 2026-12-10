const CACHE_NAME = 'mymoney-cache-v217';

// Always ask the server whether a file changed (a cheap 304 when it has not), instead of using
// the browser's copy, which GitHub Pages lets phones keep for 10 minutes after an update.
const FRESH = { cache: 'no-cache' };

const PRECACHE_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './src/main.js',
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
  './src/combinedView.js',
  './src/airbnb.js',
  './src/airbnbView.js',
  './src/airbnbDb.js',
  './src/tradeEntry.js',
  './src/positions.js',
  './src/tradeBook.js',
  './src/taxView.js',
  './src/taxes.js',
  './src/mortgage.js',
  './src/mortgageView.js',
  './src/loanCompare.js',
  './src/loanCompareView.js',
  './src/bankImport.js',
  './src/bankBook.js',
  './src/spendingOverview.js',
  './src/budgetBook.js',
  './src/bankView.js',
  './src/loanBook.js',
  './src/ejendomsskat.js',
  './src/ejendomsskatView.js',
  './src/keepForm.js',
  './src/housing.js',
  './src/housingView.js',
  './src/spendSummary.js',
  './src/spendSummaryView.js',
  './src/viewPick.js',
  './src/categoryIcons.js',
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
      .then((cache) => cache.addAll(PRECACHE_ASSETS))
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

  if (request.mode === 'navigate') {
    event.respondWith(
      // A navigation request cannot be copied with options, so the page is fetched by its URL.
      fetch(request.url, { ...FRESH, credentials: 'same-origin' })
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put('./index.html', copy));
          }
          return response;
        })
        .catch(async () => {
          return (
            (await caches.match(request)) ||
            (await caches.match('./index.html')) ||
            (await caches.match('./'))
          );
        })
    );
    return;
  }

  event.respondWith(
    fetch(request, FRESH)
      .then((response) => {
        if (response && response.ok && response.type === 'basic') {
          const copy = response.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
        }
        return response;
      })
      .catch(() => caches.match(request))
  );
});
