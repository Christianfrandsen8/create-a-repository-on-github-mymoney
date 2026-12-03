import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackSeries,
  buildOrderBook,
  clearMarketCaches,
  computeTimeframeReturns,
  fetchInstrumentDetail,
  fromTradingViewTicker,
  getExchangeMeta,
  mapQuoteTypeToCategory,
  normalizeTradingViewRow,
  normalizeYahooChartPayload,
  normalizeYahooSearchResults,
  refreshInstrumentQuotes,
  searchMarketInstruments,
  toTradingViewTicker,
} from '../src/marketData.js';
import { PortfolioStore } from '../src/store.js';
import { createSampleState } from '../src/sampleData.js';
import { renderMarketsView, updateMarketBrowserDom } from '../src/marketsView.js';

test('getExchangeMeta and mapQuoteTypeToCategory classify global stocks, indices, funds, and crypto', () => {
  assert.deepEqual(getExchangeMeta('NMS', 'NasdaqGS', 'NVDA'), { flag: '🇺🇸', name: 'Nasdaq' });
  assert.deepEqual(getExchangeMeta('CPH', '', 'NOVO-B.CO'), { flag: '🇩🇰', name: 'Copenhagen' });
  assert.deepEqual(getExchangeMeta('', '', 'EQNR.OL'), { flag: '🇳🇴', name: 'Oslo Børs' });

  assert.equal(mapQuoteTypeToCategory('EQUITY', 'NVDA'), 'Stocks');
  assert.equal(mapQuoteTypeToCategory('INDEX', '^GSPC'), 'Indices');
  assert.equal(mapQuoteTypeToCategory('ETF', 'VWCE.DE'), 'ETF');
  assert.equal(mapQuoteTypeToCategory('MUTUALFUND', '0P0001I62B.IR'), 'Index Fund');
  assert.equal(mapQuoteTypeToCategory('CRYPTOCURRENCY', 'BTC-USD'), 'Crypto');
  assert.equal(mapQuoteTypeToCategory('FUTURE', 'GC=F'), 'Commodities & FX');
});

test('normalizeYahooSearchResults extracts tradable quotes and news items', () => {
  const parsed = normalizeYahooSearchResults({
    quotes: [
      {
        symbol: 'NVDA',
        shortname: 'NVIDIA Corporation',
        longname: 'NVIDIA Corporation',
        quoteType: 'EQUITY',
        exchange: 'NMS',
        exchDisp: 'NASDAQ',
        sectorDisp: 'Technology',
        industryDisp: 'Semiconductors',
      },
      {
        symbol: '^GSPC',
        shortname: 'S&P 500',
        quoteType: 'INDEX',
        exchange: 'SNP',
      },
    ],
    news: [
      {
        title: 'NVIDIA advances AI chip roadmap',
        publisher: 'Yahoo Finance',
        link: 'https://finance.yahoo.com/news/nvda',
        providerPublishTime: 1733200000,
      },
    ],
  });

  assert.equal(parsed.instruments.length, 2);
  assert.equal(parsed.instruments[0].category, 'Stocks');
  assert.equal(parsed.instruments[1].category, 'Indices');
  assert.equal(parsed.news.length, 1);
  assert.equal(parsed.news[0].publisher, 'Yahoo Finance');
});

test('normalizeYahooChartPayload builds time series and extended hours metadata', () => {
  const payload = {
    chart: {
      result: [
        {
          meta: {
            symbol: 'NVDA',
            currency: 'USD',
            exchangeName: 'NMS',
            fullExchangeName: 'NasdaqGS',
            instrumentType: 'EQUITY',
            longName: 'NVIDIA Corporation',
            shortName: 'NVIDIA',
            regularMarketPrice: 151.72,
            chartPreviousClose: 156.67,
            regularMarketChangePercent: -3.16,
            fulldayPrice: 150.83,
            fulldayChange: -0.89,
            fulldayChangePercent: -0.59,
            hasPrePostMarketData: true,
            regularMarketDayLow: 149.22,
            regularMarketDayHigh: 153.43,
            fiftyTwoWeekLow: 124.5,
            fiftyTwoWeekHigh: 243.37,
            regularMarketVolume: 201561150,
          },
          timestamp: [1760000000, 1760086400, 1760172800],
          indicators: {
            quote: [
              {
                close: [165.05, 155.38, 151.72],
                high: [166.0, 157.0, 153.43],
                low: [160.0, 152.0, 149.22],
              },
            ],
          },
        },
      ],
    },
  };

  const normalized = normalizeYahooChartPayload(payload, '1M');
  assert.equal(normalized.symbol, 'NVDA');
  assert.equal(normalized.price, 151.72);
  assert.equal(normalized.extendedPrice, 150.83);
  assert.equal(normalized.points.length, 3);
  assert.equal(normalized.points[2].price, 151.72);
});

test('computeTimeframeReturns calculates multi-period percentage returns accurately', () => {
  const now = new Date('2026-12-03T12:00:00Z');
  const day = 86400000;
  const series = [
    { timestamp: now.getTime() - 400 * day, price: 100 },
    { timestamp: now.getTime() - 190 * day, price: 200 },
    { timestamp: now.getTime() - 95 * day, price: 220 },
    { timestamp: now.getTime() - 32 * day, price: 200 },
    { timestamp: now.getTime() - 7 * day, price: 149.3 },
    { timestamp: now.getTime() - 1 * day, price: 156.67 },
  ];

  const returns = computeTimeframeReturns(series, 151.72, -3.16, now);
  assert.equal(returns['1D'], -3.16);
  assert.ok(returns['1W'] > 1.5 && returns['1W'] < 1.8);
  assert.ok(returns['1M'] < -20);
  assert.ok(returns['MAX'] > 50);
});

test('searchMarketInstruments and fetchInstrumentDetail combine Yahoo Finance, CoinGecko, and offline fallback', async () => {
  clearMarketCaches();
  const mockFetch = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('finance.yahoo.com/v1/finance/search')) {
      return {
        ok: true,
        json: async () => ({
          quotes: [
            {
              symbol: 'TSLA',
              shortname: 'Tesla, Inc.',
              longname: 'Tesla, Inc.',
              quoteType: 'EQUITY',
              exchange: 'NMS',
              exchDisp: 'NASDAQ',
            },
          ],
          news: [
            {
              title: 'Tesla delivery report beats estimates',
              publisher: 'Reuters',
              link: 'https://finance.yahoo.com/news/tsla',
              providerPublishTime: 1796200000,
            },
          ],
        }),
      };
    }
    if (decoded.includes('api.coingecko.com/api/v3/search')) {
      return { ok: true, json: async () => ({ coins: [] }) };
    }
    if (decoded.includes('finance.yahoo.com/v8/finance/chart/TSLA')) {
      return {
        ok: true,
        json: async () => ({
          chart: {
            result: [
              {
                meta: {
                  symbol: 'TSLA',
                  currency: 'USD',
                  exchangeName: 'NMS',
                  fullExchangeName: 'NasdaqGS',
                  instrumentType: 'EQUITY',
                  longName: 'Tesla, Inc.',
                  regularMarketPrice: 350.5,
                  chartPreviousClose: 340.0,
                },
                timestamp: [1795000000, 1796200000],
                indicators: { quote: [{ close: [320.0, 350.5], high: [325, 355], low: [315, 338] }] },
              },
            ],
          },
        }),
      };
    }
    throw new Error('Network disabled in test');
  };

  const searchRes = await searchMarketInstruments('TSLA', { fetchImpl: mockFetch });
  assert.ok(searchRes.results.some((r) => r.symbol === 'TSLA'));
  assert.ok(searchRes.sourcesUsed.includes('Yahoo Finance'));

  const detail = await fetchInstrumentDetail('TSLA', '1Y', { fetchImpl: mockFetch });
  assert.equal(detail.symbol, 'TSLA');
  assert.equal(detail.price, 350.5);
  assert.equal(detail.isLive, true);
  assert.ok(detail.orderBook.bids.length === 5);

  // Offline fallback check
  clearMarketCaches();
  const offlineDetail = await fetchInstrumentDetail('NVDA', '5Y', {
    fetchImpl: async () => {
      throw new Error('Offline');
    },
  });
  assert.equal(offlineDetail.symbol, 'NVDA');
  assert.equal(offlineDetail.isLive, false);
  assert.ok(offlineDetail.points.length > 20);
  assert.ok(buildFallbackSeries({ symbol: 'NVDA', price: 151.72 }, '1D').length > 10);
  assert.equal(buildOrderBook(151.72, 'USD').asks.length, 5);
});

test('PortfolioStore supports watchlist toggling and checks', () => {
  const store = new PortfolioStore(createSampleState());
  assert.equal(store.isWatchlisted('NVDA'), true);

  const removed = store.toggleWatchlist('NVDA');
  assert.equal(removed, false);
  assert.equal(store.isWatchlisted('NVDA'), false);

  const added = store.toggleWatchlist('TSLA');
  assert.equal(added, true);
  assert.equal(store.isWatchlisted('TSLA'), true);
});

test('renderMarketsView outputs Nordnet-style instrument detail, timeframe strip, buy/sell buttons, and SVG chart', async () => {
  clearMarketCaches();
  const detail = await fetchInstrumentDetail('NVDA', '5Y', {
    fetchImpl: async () => {
      throw new Error('Offline');
    },
  });

  const chartMockEl = {
    innerHTML: '',
    querySelector: (sel) => {
      if (sel === '.svg-chart-wrap') {
        return {
          querySelector: (inner) => {
            if (inner === '.chart-hover-zone') {
              return { addEventListener: () => {} };
            }
            return { setAttribute: () => {}, style: {}, getBoundingClientRect: () => ({ width: 0 }) };
          },
        };
      }
      return null;
    },
  };

  const prevDoc = globalThis.document;
  globalThis.document = {
    getElementById: (id) => (id === 'marketInstrumentChart' ? chartMockEl : null),
  };

  try {
    const store = new PortfolioStore(createSampleState());
    const container = { innerHTML: '' };
    renderMarketsView(container, store, {
      query: '',
      category: 'ALL',
      selectedSymbol: 'NVDA',
      timeframe: '5Y',
      detailTab: 'overview',
      detail,
      areaFill: true,
      showGrid: true,
      compareBenchmark: false,
    });

    assert.match(container.innerHTML, /NVIDIA/);
    assert.match(container.innerHTML, /151\.72/);
    assert.match(container.innerHTML, /Nasdaq/);
    assert.match(container.innerHTML, /data-market-buy="NVDA"/);
    assert.match(container.innerHTML, /data-market-sell="NVDA"/);
    assert.match(container.innerHTML, /data-market-timeframe="1D"/);
    assert.match(container.innerHTML, /data-market-timeframe="5Y"/);
    assert.match(chartMockEl.innerHTML, /<svg viewBox="0 0 760 285"/);
  } finally {
    globalThis.document = prevDoc;
  }
});

test('TradingView ticker mapping and searchMarketInstruments find Demant (DEMANT.CO) ahead of secondary listings', async () => {
  clearMarketCaches();
  assert.equal(toTradingViewTicker('DEMANT.CO'), 'OMXCOP:DEMANT');
  assert.equal(toTradingViewTicker('NOVO-B.CO'), 'OMXCOP:NOVO_B');
  assert.equal(toTradingViewTicker('^GSPC'), 'SP:SPX');
  assert.equal(fromTradingViewTicker('OMXCOP:DEMANT', 'stock'), 'DEMANT.CO');
  assert.equal(fromTradingViewTicker('OMXCOP:NOVO_B', 'stock'), 'NOVO-B.CO');
  assert.equal(fromTradingViewTicker('SP:SPX', 'index'), '^GSPC');

  const tvDemantRow = {
    s: 'OMXCOP:DEMANT',
    d: [
      'DEMANT', 'Demant A/S', 349.8, -0.17, -0.6, 'DKK', 'OMXCOP', 'stock', 'common',
      14043, 10361863919, 45.27, 0, 'Health Technology', 'Medical Specialties',
      386, 175, 6.08, -6.93, 17.51, 39.82, 62.17, 60.68, 14.16, 615.16,
    ],
  };
  const normTv = normalizeTradingViewRow(tvDemantRow);
  assert.equal(normTv.symbol, 'DEMANT.CO');
  assert.equal(normTv.price, 349.8);
  assert.equal(normTv.currency, 'DKK');
  assert.equal(normTv.exchangeDisplay, 'Copenhagen');
  assert.equal(normTv.returnsHint['1Y'], 60.68);

  // Mock where Yahoo fails completely, proving TradingView native-CORS search still finds Demant
  const mockTvOnlyFetch = async (url) => {
    if (url.includes('scanner.tradingview.com/global/scan')) {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              s: 'OTC:WILYY',
              d: ['WILYY', 'Demant AS', 26, 1.9, 0.5, 'USD', 'OTC', 'dr', '', 399, 10361863919, 43, 0, 'Health Technology', 'Medical Specialties', 29, 13, 5, -7, 14, 31, 48, 64, 12, 50],
            },
            {
              s: 'DUS:WDH1',
              d: ['WDH1', 'Demant A/S', 46.7, 0.3, 0.1, 'EUR', 'DUS', 'stock', 'common', 0, 10361863919, 45, 0, 'Health Technology', 'Medical Specialties', 51, 23, 5, -4, 18, 38, 64, 61, 13, 50],
            },
            tvDemantRow,
          ],
        }),
      };
    }
    throw new Error('Yahoo proxy disabled');
  };

  const res = await searchMarketInstruments('Demant', { fetchImpl: mockTvOnlyFetch });
  assert.ok(res.results.length >= 2);
  assert.equal(res.results[0].symbol, 'DEMANT.CO');
  assert.equal(res.results[0].price, 349.8);
  assert.ok(res.sourcesUsed.includes('TradingView'));
});

test('refreshInstrumentQuotes updates batch prices and fetchInstrumentDetail slices 1Y cache for shorter periods', async () => {
  clearMarketCaches();
  const mockBatchFetch = async (url) => {
    if (url.includes('scanner.tradingview.com/global/scan')) {
      return {
        ok: true,
        json: async () => ({
          data: [
            {
              s: 'NASDAQ:NVDA',
              d: ['NVDA', 'NVIDIA Corporation', 188.5, 2.4, 4.4, 'USD', 'NASDAQ', 'stock', 'common', 90000000, 4500000000000, 48, 0.02, 'Technology', 'Semiconductors', 243, 124, 3, 5, 10, 15, 20, 25, 400, 1200],
            },
          ],
        }),
      };
    }
    throw new Error('Unused');
  };

  const refreshed = await refreshInstrumentQuotes(undefined, { fetchImpl: mockBatchFetch, force: true });
  assert.equal(refreshed[0].symbol, 'NVDA');
  assert.equal(refreshed[0].price, 188.5);
  assert.equal(refreshed[0].isLive, true);

  // Build 1Y daily series then verify 3M slices from cache without another chart call
  const nowSec = Math.floor(Date.now() / 1000);
  const daySec = 86400;
  const timestamps = Array.from({ length: 200 }, (_, i) => nowSec - (200 - i) * daySec);
  const closes = timestamps.map((_, i) => 300 + i * 0.25);
  let chartFetchCount = 0;

  const mockDetailFetch = async (url) => {
    const decoded = decodeURIComponent(url);
    if (decoded.includes('v8/finance/chart/DEMANT.CO') && decoded.includes('range=1y')) {
      chartFetchCount += 1;
      return {
        ok: true,
        json: async () => ({
          chart: {
            result: [
              {
                meta: {
                  symbol: 'DEMANT.CO',
                  currency: 'DKK',
                  exchangeName: 'CPH',
                  fullExchangeName: 'Copenhagen',
                  instrumentType: 'EQUITY',
                  longName: 'Demant A/S',
                  regularMarketPrice: 349.75,
                  chartPreviousClose: 349.0,
                },
                timestamp: timestamps,
                indicators: { quote: [{ close: closes, high: closes, low: closes }] },
              },
            ],
          },
        }),
      };
    }
    throw new Error('Network skipped');
  };

  const d1y = await fetchInstrumentDetail('DEMANT.CO', '1Y', { fetchImpl: mockDetailFetch });
  assert.equal(d1y.points.length, 200);
  assert.equal(chartFetchCount, 1);

  const d3m = await fetchInstrumentDetail('DEMANT.CO', '3M', { fetchImpl: mockDetailFetch });
  assert.ok(d3m.points.length >= 60 && d3m.points.length < 120);
  assert.equal(chartFetchCount, 1);
});

test('renderMarketsView and updateMarketBrowserDom keep active search matches visible across categories', () => {
  const store = new PortfolioStore(createSampleState());
  const marketState = {
    query: 'Demant',
    category: 'ETF', // stale category that would otherwise hide a Stock
    searchResults: [
      {
        symbol: 'DEMANT.CO',
        name: 'Demant A/S',
        shortName: 'Demant A/S',
        category: 'Stocks',
        exchange: 'CPH',
        exchangeDisplay: 'Copenhagen',
        flag: '🇩🇰',
        currency: 'DKK',
        price: 349.8,
        dailyChangePct: -0.17,
      },
    ],
    sourcesUsed: ['TradingView', 'Yahoo Finance'],
    selectedSymbol: 'NVDA',
    searching: false,
  };

  const headEl = { innerHTML: '' };
  const listEl = { innerHTML: '' };
  const sourcesEl = { innerHTML: '' };
  const clearBtn = { classList: { toggle: () => {} } };
  const spinnerEl = { classList: { toggle: () => {} } };
  const mockContainer = {
    querySelector: (sel) => {
      if (sel === '#marketBrowserHead') return headEl;
      if (sel === '#marketListBody') return listEl;
      if (sel === '#marketSourcesBadges') return sourcesEl;
      if (sel === '#marketSearchClearBtn') return clearBtn;
      if (sel === '#marketSearchSpinner') return spinnerEl;
      return null;
    },
  };

  const updated = updateMarketBrowserDom(mockContainer, store, marketState);
  assert.equal(updated, true);
  assert.match(headEl.innerHTML, /All Matching Results/);
  assert.match(listEl.innerHTML, /DEMANT\.CO/);
  assert.match(listEl.innerHTML, /349\.80 DKK/);
});
