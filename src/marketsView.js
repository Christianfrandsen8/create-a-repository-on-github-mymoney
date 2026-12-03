import { formatCurrency, formatPercent } from './calculations.js';
import { renderInstrumentChart } from './charts.js';
import {
  CURATED_INSTRUMENTS,
  INSTRUMENT_TIMEFRAMES,
  MARKET_CATEGORIES,
} from './marketData.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatCompactNumber(num) {
  if (!Number.isFinite(num) || num <= 0) return '—';
  if (num >= 1e12) return `${(num / 1e12).toFixed(2)}T`;
  if (num >= 1e9) return `${(num / 1e9).toFixed(2)}B`;
  if (num >= 1e6) return `${(num / 1e6).toFixed(2)}M`;
  if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
  return String(Math.round(num));
}

function formatQuotePrice(val) {
  const n = Number(val);
  if (!Number.isFinite(n)) return '—';
  if (n >= 1000) return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (n >= 1) return n.toFixed(2);
  return n.toFixed(4);
}

function getInstrumentLogoHtml(instrument) {
  const sym = String(instrument.symbol || '').toUpperCase();
  const color = instrument.badgeColor || '#0095C8';
  if (sym === 'NVDA') {
    return `
      <span class="inst-logo" style="background:#76B900;" aria-hidden="true">
        <svg viewBox="0 0 28 28" width="24" height="24" fill="none">
          <path d="M5 14.5C8.5 9.5 14.2 8 20.5 10.2C22.4 10.9 23.6 12.2 24 14C21.6 17.8 16.5 19.6 10.5 18.2C8.4 17.7 6.6 16.5 5 14.5Z" stroke="#fff" stroke-width="1.9" stroke-linejoin="round"/>
          <circle cx="14.5" cy="14" r="2.6" fill="#fff"/>
        </svg>
      </span>`;
  }
  const letters = sym.replace(/[^A-Z0-9]/g, '').slice(0, 3) || 'M';
  return `<span class="inst-logo" style="background:${escapeHtml(color)};" aria-hidden="true">${escapeHtml(
    letters
  )}</span>`;
}

function formatRelativeTime(isoString) {
  if (!isoString) return 'Today';
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) return 'Today';
  const diffHours = Math.round((Date.now() - dt.getTime()) / 3600000);
  if (diffHours < 1) return 'Just now';
  if (diffHours < 24) return `${diffHours}h ago`;
  return dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function renderDetailSubtabContent(detail, marketState, store) {
  const subtab = marketState.detailTab || 'overview';
  const state = store.getState();
  const cleanSym = detail.symbol.toUpperCase();

  if (subtab === 'news') {
    const newsItems = detail.news || [];
    if (!newsItems.length) {
      return `<div class="empty-state"><p>No recent headlines found for ${escapeHtml(detail.shortName)}.</p></div>`;
    }
    return `
      <div class="inst-news-list">
        ${newsItems
          .map(
            (n) => `
          <a class="inst-news-item" href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">
            <div class="inst-news-meta">
              <span class="inst-news-pub">${escapeHtml(n.publisher)}</span>
              <span>&middot;</span>
              <span>${escapeHtml(formatRelativeTime(n.publishedAt))}</span>
            </div>
            <div class="inst-news-title">${escapeHtml(n.title)}</div>
          </a>`
          )
          .join('')}
      </div>`;
  }

  if (subtab === 'depth') {
    const book = detail.orderBook;
    if (!book) return `<div class="empty-state"><p>Order depth unavailable.</p></div>`;
    const maxSize = Math.max(
      ...book.bids.map((b) => b.size),
      ...book.asks.map((a) => a.size),
      1
    );
    return `
      <div class="depth-panel">
        <div class="depth-header">
          <span>Source: <strong>${escapeHtml(book.source)}</strong></span>
          <span>Spread: <strong class="num">${escapeHtml(String(book.spread))} ${escapeHtml(
            detail.currency
          )}</strong></span>
        </div>
        <div class="depth-grid">
          <div>
            <div class="depth-col-head"><span>Bid Size</span><span>Bid (${escapeHtml(detail.currency)})</span></div>
            ${book.bids
              .map(
                (b) => `
              <div class="depth-row bid">
                <div class="depth-bar" style="width:${Math.min(100, (b.size / maxSize) * 100).toFixed(1)}%"></div>
                <span class="num">${b.size.toLocaleString('en-US')}</span>
                <strong class="num pos">${escapeHtml(formatQuotePrice(b.price))}</strong>
              </div>`
              )
              .join('')}
          </div>
          <div>
            <div class="depth-col-head"><span>Ask (${escapeHtml(detail.currency)})</span><span>Ask Size</span></div>
            ${book.asks
              .map(
                (a) => `
              <div class="depth-row ask">
                <div class="depth-bar" style="width:${Math.min(100, (a.size / maxSize) * 100).toFixed(1)}%"></div>
                <strong class="num neg">${escapeHtml(formatQuotePrice(a.price))}</strong>
                <span class="num">${a.size.toLocaleString('en-US')}</span>
              </div>`
              )
              .join('')}
          </div>
        </div>
      </div>`;
  }

  if (subtab === 'analysts') {
    const consensus = detail.analystConsensus;
    if (!consensus) {
      return `
        <div class="inst-about-box">
          <h4>Analyst Coverage</h4>
          <p>Consensus analyst ratings apply primarily to single equities. ${escapeHtml(
            detail.shortName
          )} (${escapeHtml(detail.category)}) is tracked via live index/fund pricing and multi-period trend returns.</p>
        </div>`;
    }
    const total =
      consensus.strongBuy + consensus.buy + consensus.hold + consensus.sell + consensus.strongSell || 1;
    const buyCount = consensus.strongBuy + consensus.buy;
    const upsidePct = detail.price > 0 ? ((consensus.targetMean - detail.price) / detail.price) * 100 : 0;
    const verdict =
      buyCount / total >= 0.6 ? 'Strong Buy / Buy' : consensus.hold / total >= 0.5 ? 'Hold' : 'Moderate Buy';

    return `
      <div class="analysts-panel">
        <div class="analysts-summary-row">
          <div>
            <span class="kpi-label">Consensus Rating (${total} analysts)</span>
            <div class="analysts-verdict">${escapeHtml(verdict)}</div>
          </div>
          <div style="text-align:right;">
            <span class="kpi-label">Mean Price Target</span>
            <div class="num" style="font-size:18px;font-weight:700;">
              ${escapeHtml(formatQuotePrice(consensus.targetMean))} ${escapeHtml(detail.currency)}
              <span class="${upsidePct >= 0 ? 'pos' : 'neg'}" style="font-size:13px;">(${escapeHtml(
      formatPercent(upsidePct)
    )})</span>
            </div>
          </div>
        </div>
        <div class="stacked-bar" style="height:12px;margin:12px 0;">
          <div class="stacked-seg" style="width:${((consensus.strongBuy / total) * 100).toFixed(1)}%;background:#0d8a4e" title="Strong Buy: ${consensus.strongBuy}"></div>
          <div class="stacked-seg" style="width:${((consensus.buy / total) * 100).toFixed(1)}%;background:#34d399" title="Buy: ${consensus.buy}"></div>
          <div class="stacked-seg" style="width:${((consensus.hold / total) * 100).toFixed(1)}%;background:#fbbf24" title="Hold: ${consensus.hold}"></div>
          <div class="stacked-seg" style="width:${((consensus.sell / total) * 100).toFixed(1)}%;background:#f87171" title="Sell: ${consensus.sell}"></div>
          <div class="stacked-seg" style="width:${((consensus.strongSell / total) * 100).toFixed(1)}%;background:#c92a2a" title="Strong Sell: ${consensus.strongSell}"></div>
        </div>
        <div class="analysts-counts">
          <span><i class="pill-dot" style="background:#0d8a4e"></i> Strong Buy: <strong>${consensus.strongBuy}</strong></span>
          <span><i class="pill-dot" style="background:#34d399"></i> Buy: <strong>${consensus.buy}</strong></span>
          <span><i class="pill-dot" style="background:#fbbf24"></i> Hold: <strong>${consensus.hold}</strong></span>
          <span><i class="pill-dot" style="background:#f87171"></i> Sell: <strong>${consensus.sell}</strong></span>
          <span><i class="pill-dot" style="background:#c92a2a"></i> Strong Sell: <strong>${consensus.strongSell}</strong></span>
        </div>
      </div>`;
  }

  if (subtab === 'holdings') {
    const baseTicker = cleanSym.split('.')[0];
    const matchingHoldings = state.holdings.filter((h) => {
      const t = String(h.ticker || '').toUpperCase();
      return t && (t === cleanSym || t === baseTicker);
    });
    const matchingSchedules = state.schedules.filter((s) => {
      const t = String(s.ticker || '').toUpperCase();
      return t && (t === cleanSym || t === baseTicker);
    });

    return `
      <div class="inst-portfolio-panel">
        <div class="inst-portfolio-block">
          <h4>Your Household Positions</h4>
          ${
            matchingHoldings.length
              ? matchingHoldings
                  .map((h) => {
                    const mVal = h.quantity * h.currentPrice;
                    const cost = h.quantity * h.avgCost;
                    const retPct = cost > 0 ? ((mVal - cost) / cost) * 100 : 0;
                    return `
                  <div class="inst-pos-row">
                    <div>
                      <strong>${escapeHtml(h.name)}</strong>
                      <div class="inst-pos-sub">${escapeHtml(h.platform)} &middot; ${escapeHtml(h.owner)} &middot; ${h.quantity} units</div>
                    </div>
                    <div style="text-align:right;">
                      <strong class="num">${escapeHtml(formatCurrency(mVal, h.currency))}</strong>
                      <div class="num ${retPct >= 0 ? 'pos' : 'neg'}" style="font-size:12px;">${escapeHtml(
                      formatPercent(retPct)
                    )}</div>
                    </div>
                  </div>`;
                  })
                  .join('')
              : `<p class="inst-empty-note">You don't currently hold ${escapeHtml(
                  detail.symbol
                )} in your household portfolio. Use <strong>Buy</strong> above to add a position.</p>`
          }
        </div>
        <div class="inst-portfolio-block">
          <h4>Linked Investment Schedules</h4>
          ${
            matchingSchedules.length
              ? matchingSchedules
                  .map(
                    (s) => `
                  <div class="inst-pos-row">
                    <div>
                      <strong>${escapeHtml(s.title)}</strong>
                      <div class="inst-pos-sub">${escapeHtml(s.platform)} &middot; ${escapeHtml(s.frequency)}</div>
                    </div>
                    <strong class="num">${escapeHtml(formatCurrency(s.amount, s.currency))}</strong>
                  </div>`
                  )
                  .join('')
              : `<p class="inst-empty-note">No recurring investment schedule linked to ${escapeHtml(
                  detail.symbol
                )} yet.</p>`
          }
        </div>
      </div>`;
  }

  // Default: Overview tab (Key stats + 52W range bar + summary + latest news preview)
  const w52Low = detail.week52Low;
  const w52High = detail.week52High;
  let w52PosPct = 50;
  if (w52Low && w52High && w52High > w52Low) {
    w52PosPct = Math.max(0, Math.min(100, ((detail.price - w52Low) / (w52High - w52Low)) * 100));
  }

  const topNews = (detail.news || []).slice(0, 2);

  return `
    <div class="inst-overview-panel">
      <div class="inst-stats-grid">
        <div class="inst-stat"><span>Day Range</span><strong class="num">${
          detail.dayLow && detail.dayHigh
            ? `${escapeHtml(formatQuotePrice(detail.dayLow))} – ${escapeHtml(formatQuotePrice(detail.dayHigh))}`
            : '—'
        }</strong></div>
        <div class="inst-stat"><span>Volume</span><strong class="num">${escapeHtml(
          formatCompactNumber(detail.volume)
        )}</strong></div>
        <div class="inst-stat"><span>Market Cap</span><strong class="num">${escapeHtml(
          formatCompactNumber(detail.marketCap)
        )}</strong></div>
        <div class="inst-stat"><span>P/E Ratio</span><strong class="num">${
          detail.peRatio ? detail.peRatio.toFixed(1) : '—'
        }</strong></div>
        <div class="inst-stat"><span>Dividend Yield</span><strong class="num">${
          detail.dividendYieldPct !== null && detail.dividendYieldPct !== undefined
            ? `${detail.dividendYieldPct.toFixed(2)}%`
            : '—'
        }</strong></div>
        <div class="inst-stat"><span>Sector / Category</span><strong>${escapeHtml(
          detail.sector || detail.category
        )}</strong></div>
      </div>

      ${
        w52Low && w52High
          ? `<div class="range-52w-card">
              <div class="range-52w-labels">
                <span>52-Week Low: <strong class="num">${escapeHtml(formatQuotePrice(w52Low))}</strong></span>
                <span>52-Week High: <strong class="num">${escapeHtml(formatQuotePrice(w52High))}</strong></span>
              </div>
              <div class="range-52w-track">
                <div class="range-52w-marker" style="left:${w52PosPct.toFixed(1)}%"></div>
              </div>
            </div>`
          : ''
      }

      <div class="inst-about-box">
        <h4>About ${escapeHtml(detail.shortName)}</h4>
        <p>${escapeHtml(detail.summary)}</p>
      </div>

      ${
        topNews.length
          ? `<div class="inst-news-list">
              ${topNews
                .map(
                  (n) => `
                <a class="inst-news-item" href="${escapeHtml(n.link)}" target="_blank" rel="noopener noreferrer">
                  <div class="inst-news-meta">
                    <span class="inst-news-pub">${escapeHtml(n.publisher)}</span>
                    <span>&middot;</span>
                    <span>${escapeHtml(formatRelativeTime(n.publishedAt))}</span>
                  </div>
                  <div class="inst-news-title">${escapeHtml(n.title)}</div>
                </a>`
                )
                .join('')}
            </div>`
          : ''
      }
    </div>`;
}

const QUICK_POPULAR_SEARCHES = [
  { label: 'Demant', query: 'Demant' },
  { label: 'Novo Nordisk', query: 'NOVO-B.CO' },
  { label: 'Vestas', query: 'Vestas' },
  { label: 'NVIDIA', query: 'NVDA' },
  { label: 'ASML', query: 'ASML' },
  { label: 'VWCE ETF', query: 'VWCE.DE' },
  { label: 'Bitcoin', query: 'BTC-USD' },
];

function resolveMarketListDisplay(store, marketState) {
  const watchlist = store.getWatchlist();
  const activeCategory = marketState.category || 'ALL';
  const baseResults = marketState.searchResults || CURATED_INSTRUMENTS;
  const query = String(marketState.query || '').trim();

  const filteredList = baseResults.filter((item) => {
    if (activeCategory === 'WATCHLIST') {
      return watchlist.some((s) => s.toUpperCase() === item.symbol.toUpperCase());
    }
    if (activeCategory !== 'ALL') {
      return item.category === activeCategory;
    }
    return true;
  });

  // Include watchlisted curated items if user chose Watchlist and search was cleared
  if (activeCategory === 'WATCHLIST' && !filteredList.length && !query) {
    return {
      listToDisplay: CURATED_INSTRUMENTS.filter((item) =>
        watchlist.some((s) => s.toUpperCase() === item.symbol.toUpperCase())
      ),
      activeCategory,
      showingAllCategoriesForQuery: false,
      watchlist,
    };
  }

  // If a user is actively searching and a category pill would hide all matches, show all matches
  if (query && activeCategory !== 'ALL' && activeCategory !== 'WATCHLIST' && !filteredList.length && baseResults.length) {
    return {
      listToDisplay: baseResults,
      activeCategory,
      showingAllCategoriesForQuery: true,
      watchlist,
    };
  }

  return {
    listToDisplay: filteredList,
    activeCategory,
    showingAllCategoriesForQuery: false,
    watchlist,
  };
}

export function buildMarketBrowserParts(store, marketState) {
  const { listToDisplay, activeCategory, showingAllCategoriesForQuery } = resolveMarketListDisplay(
    store,
    marketState
  );
  const selectedSym = String(marketState.selectedSymbol || 'NVDA').toUpperCase();
  const query = String(marketState.query || '').trim();

  const listHtml = listToDisplay.length
    ? listToDisplay
        .map((item) => {
          const isSelected = item.symbol.toUpperCase() === selectedSym;
          const itemWatched = store.isWatchlisted(item.symbol);
          const hasPrice = Number.isFinite(Number(item.price));
          const pct = Number(item.dailyChangePct);
          const hasPct = Number.isFinite(pct);
          const pctCls = pct >= 0 ? 'pos' : 'neg';
          return `
            <button type="button" class="market-list-item ${isSelected ? 'active' : ''}" data-select-symbol="${escapeHtml(
            item.symbol
          )}">
              <div class="market-item-left">
                ${getInstrumentLogoHtml(item)}
                <div class="market-item-text">
                  <div class="market-item-title">${escapeHtml(item.shortName || item.name)}</div>
                  <div class="market-item-meta">
                    <span class="ticker-tag">${escapeHtml(item.symbol)}</span>
                    <span>${escapeHtml(item.flag || '')} ${escapeHtml(item.exchangeDisplay || item.category)}</span>
                  </div>
                </div>
              </div>
              <div class="market-item-right">
                ${
                  hasPrice
                    ? `<div class="num market-item-price">${escapeHtml(formatQuotePrice(item.price))} ${escapeHtml(
                        item.currency || ''
                      )}</div>
                       ${
                         hasPct
                           ? `<div class="num market-item-pct ${pctCls}">${escapeHtml(formatPercent(pct))}</div>`
                           : `<div class="market-item-cat">${escapeHtml(item.category)}</div>`
                       }`
                    : `<div class="market-item-cat">${escapeHtml(item.category)}</div>`
                }
                ${itemWatched ? '<span class="watch-dot" title="Watchlisted">&#9733;</span>' : ''}
              </div>
            </button>`;
        })
        .join('')
    : marketState.searching
      ? `<div class="empty-state market-searching-empty">
           <div class="spinner spinner-sm"></div>
           <p>Searching global markets for <strong>"${escapeHtml(query)}"</strong>...</p>
         </div>`
      : `<div class="empty-state" style="padding:28px 14px;">
           <p>No instruments match "${escapeHtml(query || activeCategory)}".</p>
           ${
             query
               ? `<button type="button" class="btn btn-secondary btn-sm" data-market-clear-search>Clear search</button>`
               : ''
           }
         </div>`;

  const catLabel = showingAllCategoriesForQuery
    ? 'All Matching Results'
    : MARKET_CATEGORIES.find((c) => c.id === activeCategory)?.label || 'Tradable Instruments';

  const countText = marketState.searching
    ? `${listToDisplay.length} found · searching...`
    : `${listToDisplay.length} instrument${listToDisplay.length === 1 ? '' : 's'}`;

  const sourcesHtml = (marketState.sourcesUsed || ['TradingView', 'Yahoo Finance', 'CoinGecko', 'ECB FX'])
    .map((src) => `<span class="source-chip">${escapeHtml(src)}</span>`)
    .join('');

  return {
    catLabel,
    countText,
    listHtml,
    sourcesHtml,
    listToDisplay,
  };
}

/**
 * Incrementally update only the Markets search results list & badges without
 * destroying #marketSearchInput or re-rendering the right-hand detail chart.
 */
export function updateMarketBrowserDom(container, store, marketState) {
  if (!container) return false;
  const listEl = container.querySelector('#marketListBody');
  const headEl = container.querySelector('#marketBrowserHead');
  const sourcesEl = container.querySelector('#marketSourcesBadges');
  const clearBtn = container.querySelector('#marketSearchClearBtn');
  const spinnerEl = container.querySelector('#marketSearchSpinner');
  if (!listEl || !headEl) return false;

  const { catLabel, countText, listHtml, sourcesHtml } = buildMarketBrowserParts(store, marketState);
  headEl.innerHTML = `<strong>${escapeHtml(catLabel)}</strong><span>${escapeHtml(countText)}</span>`;
  listEl.innerHTML = listHtml;
  if (sourcesEl) sourcesEl.innerHTML = sourcesHtml;
  if (clearBtn) clearBtn.classList.toggle('hidden', !String(marketState.query || '').trim());
  if (spinnerEl) spinnerEl.classList.toggle('hidden', !marketState.searching);
  return true;
}

export function renderMarketsView(container, store, marketState) {
  const watchlist = store.getWatchlist();
  const activeCategory = marketState.category || 'ALL';
  const { catLabel, countText, listHtml, sourcesHtml } = buildMarketBrowserParts(store, marketState);

  const selectedSym = String(marketState.selectedSymbol || 'NVDA').toUpperCase();
  const detail = marketState.detail;
  const activeTf = marketState.timeframe || '5Y';
  const isWatched = store.isWatchlisted(selectedSym);
  const hasQuery = Boolean(String(marketState.query || '').trim());

  let detailHtml = '';
  if (marketState.loading && (!detail || detail.symbol.toUpperCase() !== selectedSym)) {
    detailHtml = `
      <div class="card inst-detail-card">
        <div class="inst-loading">
          <div class="spinner"></div>
          <p>Fetching live quote &amp; chart for <strong>${escapeHtml(selectedSym)}</strong>...</p>
        </div>
      </div>`;
  } else if (detail) {
    const dayCls = detail.dailyChangePct >= 0 ? 'pos' : 'neg';
    const extCls = (detail.extendedChangePct || 0) >= 0 ? 'pos' : 'neg';
    const returnsMap = detail.returnsByTimeframe || {};

    detailHtml = `
      <section class="card inst-detail-card">
        <!-- Nordnet Mobile-style Top Bar -->
        <div class="inst-topbar">
          <button type="button" class="circle-icon-btn" data-market-back title="Back to market list" aria-label="Back to market list">
            <svg viewBox="0 0 20 20" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12.5 15L7.5 10L12.5 5" />
            </svg>
          </button>

          <div class="exchange-pill" title="Exchange &amp; Data Source: ${escapeHtml(detail.source)}">
            <span>${escapeHtml(detail.flag || '🌐')}</span>
            <span>${escapeHtml(detail.exchangeDisplay || 'Market')}</span>
          </div>

          <div class="inst-topbar-actions">
            <button type="button" class="circle-icon-btn ${isWatched ? 'watched' : ''}" data-toggle-watchlist="${escapeHtml(
              detail.symbol
            )}" title="${isWatched ? 'Remove from Watchlist' : 'Save to Watchlist'}" aria-label="Toggle watchlist">
              <svg viewBox="0 0 20 20" width="17" height="17" fill="${isWatched ? 'currentColor' : 'none'}" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round">
                <path d="M5 3.5h10a1 1 0 0 1 1 1v12.5l-6-3.6-6 3.6V4.5a1 1 0 0 1 1-1z" />
              </svg>
            </button>
            <button type="button" class="circle-icon-btn ${marketState.syncing ? 'is-syncing' : ''}" data-market-refresh title="Refresh live quote (${escapeHtml(
              detail.source
            )})" aria-label="Refresh quote">
              <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round">
                <path d="M16 10a6 6 0 1 1-1.76-4.24" />
                <path d="M16 4v3.5h-3.5" />
              </svg>
            </button>
          </div>
        </div>

        <!-- Identity & Hero Quote (matching Nordnet screenshot) -->
        <div class="inst-hero">
          <div class="inst-identity-row">
            ${getInstrumentLogoHtml(detail)}
            <span class="source-pill ${detail.isLive ? 'live' : ''}">
              ${
                marketState.syncing
                  ? '<span class="sync-dot" aria-hidden="true"></span>Syncing live chart...'
                  : `${detail.isLive ? 'Live' : 'Reference'} &middot; ${escapeHtml(
                      detail.source.replace(' (Live)', '')
                    )}`
              }
            </span>
          </div>

          <div class="inst-title-row">
            <h1 class="inst-name">${escapeHtml(detail.shortName || detail.name)}</h1>
            <span class="ticker-tag">${escapeHtml(detail.symbol)}</span>
          </div>
          ${
            detail.name && detail.name !== detail.shortName
              ? `<div class="inst-fullname">${escapeHtml(detail.name)} &middot; ${escapeHtml(detail.category)}</div>`
              : ''
          }

          <div class="inst-price-line">
            <span class="inst-price num">${escapeHtml(formatQuotePrice(detail.price))}</span>
            <span class="inst-currency">${escapeHtml(detail.currency)}</span>
            <span class="session-badge" title="Market session status">
              <svg viewBox="0 0 20 20" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round">
                <path d="M4 13h12M6 13a4 4 0 0 1 8 0M10 5v2M5.5 7.5l1.4 1.4M14.5 7.5l-1.4 1.4" />
              </svg>
            </span>
          </div>

          <div class="inst-delta-row">
            <span class="num ${dayCls}">
              ${escapeHtml(formatPercent(detail.dailyChangePct))} (${
                detail.dailyChangeAbs >= 0 ? '+' : ''
              }${escapeHtml(formatQuotePrice(detail.dailyChangeAbs))})
            </span>
            <span class="inst-delta-label">${detail.isLive ? 'Latest close / session' : 'At market close'}</span>
          </div>

          ${
            detail.extendedPrice
              ? `<div class="inst-delta-row">
                  <span class="num ${extCls}">
                    ${escapeHtml(formatPercent(detail.extendedChangePct || 0))} (${
                  (detail.extendedChangeAbs || 0) >= 0 ? '+' : ''
                }${escapeHtml(formatQuotePrice(detail.extendedChangeAbs || 0))})
                  </span>
                  <strong class="num">${escapeHtml(formatQuotePrice(detail.extendedPrice))}</strong>
                  <span class="inst-delta-label">${escapeHtml(detail.extendedLabel || 'Pre-market')}</span>
                </div>`
              : ''
          }

          <!-- 3 Circular Chart Quick-Action Buttons -->
          <div class="inst-tool-buttons">
            <button type="button" class="circle-tool-btn ${marketState.showGrid ? 'active' : ''}" data-market-toggle="showGrid" title="Toggle gridlines">
              <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7">
                <circle cx="10" cy="10" r="2.7" />
                <path d="M10 3.2v2M10 14.8v2M3.2 10h2M14.8 10h2M5.2 5.2l1.4 1.4M13.4 13.4l1.4 1.4M14.8 5.2l-1.4 1.4M6.6 13.4l-1.4 1.4" stroke-linecap="round"/>
              </svg>
            </button>
            <button type="button" class="circle-tool-btn ${marketState.compareBenchmark ? 'active' : ''}" data-market-toggle="compareBenchmark" title="Compare performance vs S&P 500">
              <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">
                <path d="M10 4v12M6 16h8M4.5 7h11M4.5 7l-2 4.5h4L4.5 7zM15.5 7l-2 4.5h4L15.5 7z"/>
              </svg>
            </button>
            <button type="button" class="circle-tool-btn ${marketState.areaFill ? 'active' : ''}" data-market-toggle="areaFill" title="Toggle area shading">
              <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">
                <path d="M3 13l4.5-4.5 3.5 3.5L17 6" />
              </svg>
            </button>
            ${
              marketState.compareBenchmark
                ? `<span class="compare-pill">Comparing vs S&amp;P 500 (%)</span>`
                : ''
            }
          </div>
        </div>

        <!-- Interactive Price Chart -->
        <div id="marketInstrumentChart" class="inst-chart-container"></div>

        <!-- Timeframe Performance Strip (matching 1d | 1u | 1m | 3m | 6m | YTD) -->
        <div class="inst-timeframe-strip" role="group" aria-label="Instrument timeframes">
          ${INSTRUMENT_TIMEFRAMES.map((tf) => {
            const ret = returnsMap[tf.id];
            const hasRet = Number.isFinite(Number(ret));
            const retCls = hasRet ? (Number(ret) >= 0 ? 'pos' : 'neg') : '';
            return `
              <button type="button" class="inst-tf-btn ${activeTf === tf.id ? 'active' : ''}" data-market-timeframe="${
              tf.id
            }">
                <span class="inst-tf-label">${tf.label}</span>
                <span class="inst-tf-ret num ${retCls}">${
                  hasRet ? escapeHtml(formatPercent(Number(ret))) : '—'
                }</span>
              </button>`;
          }).join('')}
        </div>

        <!-- Detail Sub-Navigation Tabs -->
        <div class="inst-subtabs" role="tablist">
          ${[
            { id: 'overview', label: 'Overview' },
            { id: 'news', label: 'News' },
            { id: 'depth', label: 'Order Depth' },
            { id: 'analysts', label: 'Analysts' },
            { id: 'holdings', label: 'Holdings & Plans' },
          ]
            .map(
              (tab) => `
            <button type="button" class="inst-subtab ${
              (marketState.detailTab || 'overview') === tab.id ? 'active' : ''
            }" data-market-subtab="${tab.id}">${tab.label}</button>`
            )
            .join('')}
        </div>

        <!-- Nordnet Buy / Sell Action Pill Buttons -->
        <div class="inst-trade-actions">
          <button type="button" class="btn-nordnet-buy" data-market-buy="${escapeHtml(detail.symbol)}">Buy</button>
          <button type="button" class="btn-nordnet-sell" data-market-sell="${escapeHtml(detail.symbol)}">Sell</button>
          <button type="button" class="btn-nordnet-plan" data-market-schedule="${escapeHtml(detail.symbol)}" title="Add to Investment Schedule">+ Schedule</button>
        </div>

        <!-- Subtab Body -->
        <div class="inst-subtab-body">
          ${renderDetailSubtabContent(detail, marketState, store)}
        </div>
      </section>`;
  }

  container.innerHTML = `
    <section class="card market-search-card">
      <div class="market-search-bar">
        <div class="market-search-input-wrap">
          <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" class="search-icon">
            <circle cx="9" cy="9" r="5.5" />
            <path d="M13.5 13.5L17 17" stroke-linecap="round" />
          </svg>
          <input
            type="search"
            id="marketSearchInput"
            class="market-search-input"
            autocomplete="off"
            placeholder="Search any stock, ETF, index, fund, crypto, or FX (e.g. Demant, NVDA, NOVO-B.CO, VWCE.DE, BTC-USD)..."
            value="${escapeHtml(marketState.query || '')}"
          />
          <span id="marketSearchSpinner" class="search-inline-spinner ${marketState.searching ? '' : 'hidden'}" aria-hidden="true"></span>
          <button type="button" id="marketSearchClearBtn" class="market-search-clear ${hasQuery ? '' : 'hidden'}" data-market-clear-search aria-label="Clear search" title="Clear search">&times;</button>
        </div>
        <div id="marketSourcesBadges" class="market-sources-badges">
          ${sourcesHtml}
        </div>
      </div>

      <div class="market-quick-row">
        <span class="market-quick-label">Quick search:</span>
        ${QUICK_POPULAR_SEARCHES.map(
          (q) =>
            `<button type="button" class="quick-search-chip" data-market-quick="${escapeHtml(q.query)}">${escapeHtml(
              q.label
            )}</button>`
        ).join('')}
      </div>

      <div class="market-category-pills" role="group" aria-label="Asset categories">
        ${MARKET_CATEGORIES.map(
          (cat) => `
          <button type="button" class="filter-pill ${
            activeCategory === cat.id ? 'active' : ''
          }" data-market-category="${escapeHtml(cat.id)}">${escapeHtml(cat.label)}${
            cat.id === 'WATCHLIST' ? ` (${watchlist.length})` : ''
          }</button>`
        ).join('')}
      </div>
    </section>

    <div class="markets-layout ${marketState.mobileShowDetail ? 'mobile-detail-open' : ''}">
      <aside class="card markets-browser-col">
        <div id="marketBrowserHead" class="markets-browser-head">
          <strong>${escapeHtml(catLabel)}</strong>
          <span>${escapeHtml(countText)}</span>
        </div>
        <div id="marketListBody" class="markets-list">
          ${listHtml}
        </div>
      </aside>

      <div class="markets-detail-col">
        ${detailHtml}
      </div>
    </div>
  `;

  if (detail && detail.points?.length) {
    renderInstrumentChart(
      document.getElementById('marketInstrumentChart'),
      detail.points,
      detail.currency,
      {
        areaFill: marketState.areaFill !== false,
        showGrid: marketState.showGrid !== false,
        compareSeries: marketState.compareBenchmark ? marketState.compareSeries : null,
        compareLabel: 'S&P 500',
      }
    );
  }
}
