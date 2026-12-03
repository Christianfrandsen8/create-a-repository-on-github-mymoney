import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildFallbackSeries,
  buildOrderBook,
  clearMarketCaches,
  computeTimeframeReturns,
  fetchInstrumentDetail,
  getExchangeMeta,
  mapQuoteTypeToCategory,
  normalizeYahooChartPayload,
  normalizeYahooSearchResults,
  searchMarketInstruments,
} from '../src/marketData.js';
import { PortfolioStore } from '../src/store.js';
import { createSampleState } from '../src/sampleData.js';
import { renderMarketsView } from '../src/marketsView.js';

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
