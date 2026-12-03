/**
 * Multi-source market data service for MyMoney.
 * Queries Yahoo Finance (via browser-safe CORS relays + direct fallback),
 * CoinGecko (native CORS crypto API), Binance (native CORS crypto depth),
 * and Frankfurter (native CORS ECB FX rates), with a comprehensive offline
 * reference directory so stocks, indices, ETFs, funds, crypto, FX, and
 * commodities always remain searchable and inspectable.
 */

export const MARKET_CATEGORIES = [
  { id: 'ALL', label: 'All Tradable' },
  { id: 'Stocks', label: 'Stocks' },
  { id: 'Indices', label: 'Indices' },
  { id: 'ETF', label: 'ETFs' },
  { id: 'Index Fund', label: 'Funds' },
  { id: 'Crypto', label: 'Crypto' },
  { id: 'Commodities & FX', label: 'FX & Commodities' },
  { id: 'WATCHLIST', label: 'Watchlist' },
];

export const INSTRUMENT_TIMEFRAMES = [
  { id: '1D', label: '1D', yahooRange: '1d', yahooInterval: '5m', days: 1 },
  { id: '1W', label: '1W', yahooRange: '5d', yahooInterval: '15m', days: 7 },
  { id: '1M', label: '1M', yahooRange: '1mo', yahooInterval: '1d', days: 30 },
  { id: '3M', label: '3M', yahooRange: '3mo', yahooInterval: '1d', days: 90 },
  { id: '6M', label: '6M', yahooRange: '6mo', yahooInterval: '1d', days: 180 },
  { id: 'YTD', label: 'YTD', yahooRange: 'ytd', yahooInterval: '1d', days: null },
  { id: '1Y', label: '1Y', yahooRange: '1y', yahooInterval: '1d', days: 365 },
  { id: '5Y', label: '5Y', yahooRange: '5y', yahooInterval: '1wk', days: 1825 },
  { id: 'MAX', label: 'MAX', yahooRange: 'max', yahooInterval: '1mo', days: 3650 },
];

const EXCHANGE_META_MAP = {
  NMS: { flag: '🇺🇸', name: 'Nasdaq' },
  NGM: { flag: '🇺🇸', name: 'Nasdaq' },
  NCM: { flag: '🇺🇸', name: 'Nasdaq' },
  NAS: { flag: '🇺🇸', name: 'Nasdaq' },
  NASDAQ: { flag: '🇺🇸', name: 'Nasdaq' },
  NASDAQGS: { flag: '🇺🇸', name: 'Nasdaq' },
  NYQ: { flag: '🇺🇸', name: 'NYSE' },
  NYSE: { flag: '🇺🇸', name: 'NYSE' },
  PCX: { flag: '🇺🇸', name: 'NYSE Arca' },
  AMEX: { flag: '🇺🇸', name: 'NYSE Arca' },
  ASE: { flag: '🇺🇸', name: 'NYSE American' },
  SNP: { flag: '🇺🇸', name: 'S&P Indices' },
  SP: { flag: '🇺🇸', name: 'S&P Indices' },
  DJI: { flag: '🇺🇸', name: 'Dow Jones' },
  DJ: { flag: '🇺🇸', name: 'Dow Jones' },
  NIM: { flag: '🇺🇸', name: 'Nasdaq Index' },
  CPH: { flag: '🇩🇰', name: 'Copenhagen' },
  OMXCOP: { flag: '🇩🇰', name: 'Copenhagen' },
  OSL: { flag: '🇳🇴', name: 'Oslo Børs' },
  STO: { flag: '🇸🇪', name: 'Stockholm' },
  OMXSTO: { flag: '🇸🇪', name: 'Stockholm' },
  HEL: { flag: '🇫🇮', name: 'Helsinki' },
  OMXHEX: { flag: '🇫🇮', name: 'Helsinki' },
  GER: { flag: '🇩🇪', name: 'XETRA' },
  XETR: { flag: '🇩🇪', name: 'XETRA' },
  FRA: { flag: '🇩🇪', name: 'Frankfurt' },
  FWB: { flag: '🇩🇪', name: 'Frankfurt' },
  AMS: { flag: '🇳🇱', name: 'Amsterdam' },
  EURONEXT: { flag: '🇪🇺', name: 'Euronext' },
  LSE: { flag: '🇬🇧', name: 'London' },
  PAR: { flag: '🇫🇷', name: 'Paris' },
  SIX: { flag: '🇨🇭', name: 'SIX Swiss' },
  TOR: { flag: '🇨🇦', name: 'Toronto' },
  TSX: { flag: '🇨🇦', name: 'Toronto' },
  CCC: { flag: '🪙', name: 'Crypto' },
  CRYPTO: { flag: '🪙', name: 'Crypto' },
  BITSTAMP: { flag: '🪙', name: 'Crypto' },
  CCY: { flag: '💱', name: 'FX Spot' },
  FX: { flag: '💱', name: 'FX Spot' },
  CMX: { flag: '🥇', name: 'COMEX' },
  TVC: { flag: '🥇', name: 'Commodities' },
  NYM: { flag: '🛢️', name: 'NYMEX' },
  ICE: { flag: '🛢️', name: 'ICE Futures' },
};

export function getExchangeMeta(exchangeCode = '', fullExchangeName = '', symbol = '') {
  const upperCode = String(exchangeCode || '').toUpperCase();
  if (EXCHANGE_META_MAP[upperCode]) return EXCHANGE_META_MAP[upperCode];

  const upperFull = String(fullExchangeName || '').toUpperCase();
  if (upperFull.includes('NASDAQ')) return { flag: '🇺🇸', name: 'Nasdaq' };
  if (upperFull.includes('NYSE')) return { flag: '🇺🇸', name: 'NYSE' };
  if (upperFull.includes('COPENHAGEN')) return { flag: '🇩🇰', name: 'Copenhagen' };
  if (upperFull.includes('OSLO')) return { flag: '🇳🇴', name: 'Oslo Børs' };
  if (upperFull.includes('STOCKHOLM')) return { flag: '🇸🇪', name: 'Stockholm' };
  if (upperFull.includes('HELSINKI')) return { flag: '🇫🇮', name: 'Helsinki' };
  if (upperFull.includes('XETRA') || upperFull.includes('FRANKFURT')) {
    return { flag: '🇩🇪', name: 'XETRA' };
  }
  if (upperFull.includes('LONDON')) return { flag: '🇬🇧', name: 'London' };
  if (upperFull.includes('EURONEXT')) return { flag: '🇪🇺', name: 'Euronext' };

  const upperSym = String(symbol || '').toUpperCase();
  if (upperSym.endsWith('.CO')) return { flag: '🇩🇰', name: 'Copenhagen' };
  if (upperSym.endsWith('.OL')) return { flag: '🇳🇴', name: 'Oslo Børs' };
  if (upperSym.endsWith('.ST')) return { flag: '🇸🇪', name: 'Stockholm' };
  if (upperSym.endsWith('.HE')) return { flag: '🇫🇮', name: 'Helsinki' };
  if (upperSym.endsWith('.DE') || upperSym.endsWith('.F')) return { flag: '🇩🇪', name: 'XETRA' };
  if (upperSym.endsWith('.AS')) return { flag: '🇳🇱', name: 'Amsterdam' };
  if (upperSym.endsWith('.PA')) return { flag: '🇫🇷', name: 'Paris' };
  if (upperSym.endsWith('.L')) return { flag: '🇬🇧', name: 'London' };
  if (upperSym.endsWith('.SW')) return { flag: '🇨🇭', name: 'SIX Swiss' };
  if (upperSym.endsWith('.TO')) return { flag: '🇨🇦', name: 'Toronto' };
  if (upperSym.endsWith('=X')) return { flag: '💱', name: 'FX Spot' };
  if (upperSym.endsWith('=F')) return { flag: '📦', name: 'Futures' };
  if (upperSym.endsWith('-USD') || upperSym.endsWith('-EUR')) {
    return { flag: '🪙', name: 'Crypto' };
  }
  if (upperSym.startsWith('^')) return { flag: '🌐', name: 'Market Index' };

  return { flag: '🌐', name: fullExchangeName || exchangeCode || 'Global Market' };
}

export function mapQuoteTypeToCategory(quoteType = '', symbol = '') {
  const qt = String(quoteType || '').toUpperCase();
  if (qt === 'EQUITY') return 'Stocks';
  if (qt === 'INDEX') return 'Indices';
  if (qt === 'ETF') return 'ETF';
  if (qt === 'MUTUALFUND') return 'Index Fund';
  if (qt === 'CRYPTOCURRENCY') return 'Crypto';
  if (qt === 'CURRENCY' || qt === 'FUTURE') return 'Commodities & FX';
  if (String(symbol).startsWith('^')) return 'Indices';
  if (String(symbol).endsWith('=X') || String(symbol).endsWith('=F')) return 'Commodities & FX';
  if (String(symbol).endsWith('-USD')) return 'Crypto';
  return 'Stocks';
}

export function mapCategoryToHoldingAssetType(category = '') {
  if (category === 'Stocks') return 'Stocks';
  if (category === 'ETF') return 'ETF';
  if (category === 'Index Fund') return 'Index Fund';
  if (category === 'Crypto') return 'Crypto';
  if (category === 'Indices') return 'ETF';
  return 'Stocks';
}

export const CURATED_INSTRUMENTS = [
  {
    symbol: 'NVDA',
    name: 'NVIDIA Corporation',
    shortName: 'NVIDIA',
    category: 'Stocks',
    exchange: 'NMS',
    exchangeDisplay: 'Nasdaq',
    flag: '🇺🇸',
    currency: 'USD',
    price: 151.72,
    dailyChangePct: -3.16,
    dailyChangeAbs: -4.95,
    extendedPrice: 150.83,
    extendedChangePct: -0.59,
    extendedChangeAbs: -0.89,
    extendedLabel: 'Pre-market',
    dayLow: 149.22,
    dayHigh: 153.43,
    week52Low: 124.5,
    week52High: 243.37,
    volume: 201561150,
    marketCap: 3710000000000,
    peRatio: 44.2,
    dividendYieldPct: 0.03,
    sector: 'Technology',
    industry: 'Semiconductors',
    badgeColor: '#76B900',
    coingeckoId: null,
    binanceSymbol: null,
    summary:
      'NVIDIA Corporation designs graphics processing units (GPUs), AI accelerators, and accelerated computing platforms for data centers, gaming, visualization, and autonomous systems.',
    returnsHint: { '1D': -3.16, '1W': 1.62, '1M': -24.91, '3M': -32.39, '6M': -31.91, YTD: -18.65, '1Y': -12.4, '5Y': 415.2 },
    analystConsensus: { strongBuy: 34, buy: 20, hold: 5, sell: 1, strongSell: 0, targetMean: 212.5 },
  },
  {
    symbol: 'AAPL',
    name: 'Apple Inc.',
    shortName: 'Apple',
    category: 'Stocks',
    exchange: 'NMS',
    exchangeDisplay: 'Nasdaq',
    flag: '🇺🇸',
    currency: 'USD',
    price: 238.45,
    dailyChangePct: 0.84,
    dailyChangeAbs: 1.99,
    extendedPrice: 239.1,
    extendedChangePct: 0.27,
    extendedChangeAbs: 0.65,
    extendedLabel: 'Pre-market',
    dayLow: 235.9,
    dayHigh: 239.8,
    week52Low: 164.08,
    week52High: 245.1,
    volume: 42810000,
    marketCap: 3610000000000,
    peRatio: 35.4,
    dividendYieldPct: 0.43,
    sector: 'Technology',
    industry: 'Consumer Electronics',
    badgeColor: '#111827',
    summary:
      'Apple Inc. designs, manufactures, and markets smartphones, personal computers, tablets, wearables, and digital services worldwide.',
    returnsHint: { '1D': 0.84, '1W': 2.15, '1M': 5.4, '3M': 8.9, '6M': 16.2, YTD: 24.5, '1Y': 28.1, '5Y': 178.4 },
    analystConsensus: { strongBuy: 19, buy: 17, hold: 11, sell: 2, strongSell: 0, targetMean: 252.0 },
  },
  {
    symbol: 'MSFT',
    name: 'Microsoft Corporation',
    shortName: 'Microsoft',
    category: 'Stocks',
    exchange: 'NMS',
    exchangeDisplay: 'Nasdaq',
    flag: '🇺🇸',
    currency: 'USD',
    price: 424.5,
    dailyChangePct: 1.12,
    dailyChangeAbs: 4.7,
    extendedPrice: 425.15,
    extendedChangePct: 0.15,
    extendedChangeAbs: 0.65,
    extendedLabel: 'Pre-market',
    dayLow: 419.4,
    dayHigh: 426.8,
    week52Low: 366.5,
    week52High: 468.35,
    volume: 19840000,
    marketCap: 3155000000000,
    peRatio: 34.8,
    dividendYieldPct: 0.78,
    sector: 'Technology',
    industry: 'Infrastructure Software',
    badgeColor: '#00A4EF',
    summary:
      'Microsoft Corporation develops software, cloud infrastructure (Azure), productivity suites, AI copilot services, and enterprise solutions globally.',
    returnsHint: { '1D': 1.12, '1W': 1.85, '1M': 3.2, '3M': 4.1, '6M': 6.7, YTD: 14.3, '1Y': 16.8, '5Y': 142.0 },
    analystConsensus: { strongBuy: 30, buy: 21, hold: 4, sell: 0, strongSell: 0, targetMean: 495.0 },
  },
  {
    symbol: 'NOVO-B.CO',
    name: 'Novo Nordisk A/S Class B',
    shortName: 'Novo Nordisk B',
    category: 'Stocks',
    exchange: 'CPH',
    exchangeDisplay: 'Copenhagen',
    flag: '🇩🇰',
    currency: 'DKK',
    price: 742.0,
    dailyChangePct: -0.42,
    dailyChangeAbs: -3.13,
    dayLow: 736.5,
    dayHigh: 751.2,
    week52Low: 682.0,
    week52High: 1033.2,
    volume: 4210000,
    marketCap: 3310000000000,
    peRatio: 33.1,
    dividendYieldPct: 1.42,
    sector: 'Healthcare',
    industry: 'Pharmaceuticals',
    badgeColor: '#003B71',
    summary:
      'Novo Nordisk A/S is a Danish global healthcare company focused on diabetes care, obesity therapeutics, and rare endocrine disorders.',
    returnsHint: { '1D': -0.42, '1W': 0.94, '1M': -4.2, '3M': -11.5, '6M': -18.4, YTD: 6.4, '1Y': 9.8, '5Y': 248.6 },
    analystConsensus: { strongBuy: 14, buy: 12, hold: 6, sell: 2, strongSell: 0, targetMean: 895.0 },
  },
  {
    symbol: 'EQNR.OL',
    name: 'Equinor ASA',
    shortName: 'Equinor',
    category: 'Stocks',
    exchange: 'OSL',
    exchangeDisplay: 'Oslo Børs',
    flag: '🇳🇴',
    currency: 'NOK',
    price: 274.6,
    dailyChangePct: 0.73,
    dailyChangeAbs: 1.99,
    dayLow: 271.2,
    dayHigh: 276.4,
    week52Low: 249.8,
    week52High: 325.4,
    volume: 3180000,
    marketCap: 765000000000,
    peRatio: 8.6,
    dividendYieldPct: 5.4,
    sector: 'Energy',
    industry: 'Integrated Oil & Gas',
    badgeColor: '#FF1243',
    summary:
      'Equinor ASA is an international energy company headquartered in Norway, producing oil, natural gas, offshore wind, and low-carbon solutions.',
    returnsHint: { '1D': 0.73, '1W': 2.1, '1M': 3.8, '3M': -1.4, '6M': -4.9, YTD: -7.2, '1Y': -5.6, '5Y': 94.3 },
    analystConsensus: { strongBuy: 6, buy: 10, hold: 11, sell: 4, strongSell: 1, targetMean: 298.0 },
  },
  {
    symbol: 'DNB.OL',
    name: 'DNB Bank ASA',
    shortName: 'DNB Bank',
    category: 'Stocks',
    exchange: 'OSL',
    exchangeDisplay: 'Oslo Børs',
    flag: '🇳🇴',
    currency: 'NOK',
    price: 234.8,
    dailyChangePct: 0.51,
    dailyChangeAbs: 1.19,
    dayLow: 232.9,
    dayHigh: 235.6,
    week52Low: 196.4,
    week52High: 242.0,
    volume: 1940000,
    marketCap: 354000000000,
    peRatio: 9.2,
    dividendYieldPct: 6.8,
    sector: 'Financials',
    industry: 'Diversified Banks',
    badgeColor: '#007272',
    summary:
      "DNB Bank ASA is Norway's largest financial services group, providing retail, corporate, wealth management, and capital markets services.",
    returnsHint: { '1D': 0.51, '1W': 1.4, '1M': 2.9, '3M': 6.8, '6M': 11.2, YTD: 14.8, '1Y': 17.5, '5Y': 68.2 },
    analystConsensus: { strongBuy: 5, buy: 8, hold: 9, sell: 2, strongSell: 0, targetMean: 246.0 },
  },
  {
    symbol: 'INVE-B.ST',
    name: 'Investor AB Class B',
    shortName: 'Investor B',
    category: 'Stocks',
    exchange: 'STO',
    exchangeDisplay: 'Stockholm',
    flag: '🇸🇪',
    currency: 'SEK',
    price: 306.4,
    dailyChangePct: 0.62,
    dailyChangeAbs: 1.89,
    dayLow: 303.8,
    dayHigh: 307.9,
    week52Low: 224.0,
    week52High: 318.2,
    volume: 2850000,
    marketCap: 938000000000,
    peRatio: 16.4,
    dividendYieldPct: 1.57,
    sector: 'Financials',
    industry: 'Multi-Sector Holdings',
    badgeColor: '#1E3A8A',
    summary:
      'Investor AB is a Swedish industrial holding company founded by the Wallenberg family, holding significant stakes in Nordic blue-chip companies.',
    returnsHint: { '1D': 0.62, '1W': 1.7, '1M': 3.5, '3M': 5.9, '6M': 10.4, YTD: 31.2, '1Y': 34.6, '5Y': 132.4 },
    analystConsensus: { strongBuy: 4, buy: 5, hold: 2, sell: 0, strongSell: 0, targetMean: 328.0 },
  },
  {
    symbol: '^GSPC',
    name: 'S&P 500 Index',
    shortName: 'S&P 500',
    category: 'Indices',
    exchange: 'SNP',
    exchangeDisplay: 'S&P Indices',
    flag: '🇺🇸',
    currency: 'USD',
    price: 6047.15,
    dailyChangePct: 0.56,
    dailyChangeAbs: 33.7,
    dayLow: 6012.4,
    dayHigh: 6058.9,
    week52Low: 4682.1,
    week52High: 6075.0,
    volume: 0,
    sector: 'Broad Market Index',
    industry: 'US Large Cap (500)',
    badgeColor: '#0F172A',
    summary:
      'The Standard & Poor’s 500 Index tracks 500 of the largest publicly traded U.S. companies and serves as the primary benchmark for U.S. equities.',
    returnsHint: { '1D': 0.56, '1W': 1.34, '1M': 4.18, '3M': 8.45, '6M': 14.3, YTD: 26.8, '1Y': 31.4, '5Y': 91.2 },
  },
  {
    symbol: '^NDX',
    name: 'Nasdaq 100 Index',
    shortName: 'Nasdaq 100',
    category: 'Indices',
    exchange: 'NIM',
    exchangeDisplay: 'Nasdaq Index',
    flag: '🇺🇸',
    currency: 'USD',
    price: 21164.6,
    dailyChangePct: 0.92,
    dailyChangeAbs: 192.8,
    dayLow: 20960.0,
    dayHigh: 21210.4,
    week52Low: 16249.5,
    week52High: 21240.0,
    volume: 0,
    sector: 'Technology & Growth Index',
    industry: 'Nasdaq Non-Financial 100',
    badgeColor: '#0095C8',
    summary:
      'The Nasdaq-100 Index comprises 100 of the largest non-financial companies listed on the Nasdaq Stock Market.',
    returnsHint: { '1D': 0.92, '1W': 1.98, '1M': 4.82, '3M': 9.1, '6M': 13.7, YTD: 25.8, '1Y': 33.2, '5Y': 148.5 },
  },
  {
    symbol: '^OMXC25',
    name: 'OMX Copenhagen 25 Index',
    shortName: 'OMXC25',
    category: 'Indices',
    exchange: 'CPH',
    exchangeDisplay: 'Copenhagen',
    flag: '🇩🇰',
    currency: 'DKK',
    price: 1842.3,
    dailyChangePct: -0.28,
    dailyChangeAbs: -5.17,
    dayLow: 1835.1,
    dayHigh: 1854.0,
    week52Low: 1690.4,
    week52High: 2028.7,
    volume: 0,
    sector: 'Nordic Benchmark Index',
    industry: 'Danish Blue-Chip 25',
    badgeColor: '#C8102E',
    summary:
      'The OMX Copenhagen 25 is the leading stock market index for Nasdaq Copenhagen, composed of the 25 most actively traded Danish shares.',
    returnsHint: { '1D': -0.28, '1W': 0.65, '1M': -2.1, '3M': -5.4, '6M': -7.8, YTD: 1.9, '1Y': 4.3, '5Y': 54.1 },
  },
  {
    symbol: 'OBX.OL',
    name: 'Oslo Børs OBX Index',
    shortName: 'OBX Index',
    category: 'Indices',
    exchange: 'OSL',
    exchangeDisplay: 'Oslo Børs',
    flag: '🇳🇴',
    currency: 'NOK',
    price: 1364.8,
    dailyChangePct: 0.44,
    dailyChangeAbs: 5.98,
    dayLow: 1358.2,
    dayHigh: 1369.5,
    week52Low: 1185.0,
    week52High: 1392.0,
    volume: 0,
    sector: 'Nordic Benchmark Index',
    industry: 'Norwegian Blue-Chip 25',
    badgeColor: '#BA0C2F',
    summary:
      'The OBX Index lists the 25 most liquid shares on the Oslo Stock Exchange, weighted by free-float market capitalization.',
    returnsHint: { '1D': 0.44, '1W': 1.21, '1M': 2.6, '3M': 3.4, '6M': 5.8, YTD: 11.4, '1Y': 13.8, '5Y': 64.9 },
  },
  {
    symbol: '^OMXS30',
    name: 'OMX Stockholm 30 Index',
    shortName: 'OMXS30',
    category: 'Indices',
    exchange: 'STO',
    exchangeDisplay: 'Stockholm',
    flag: '🇸🇪',
    currency: 'SEK',
    price: 2568.4,
    dailyChangePct: 0.37,
    dailyChangeAbs: 9.47,
    dayLow: 2551.0,
    dayHigh: 2574.9,
    week52Low: 2210.5,
    week52High: 2665.2,
    volume: 0,
    sector: 'Nordic Benchmark Index',
    industry: 'Swedish Blue-Chip 30',
    badgeColor: '#006AA7',
    summary:
      'The OMX Stockholm 30 Index tracks the 30 most actively traded stocks on Nasdaq Stockholm.',
    returnsHint: { '1D': 0.37, '1W': 0.91, '1M': 1.4, '3M': 2.8, '6M': 4.1, YTD: 7.2, '1Y': 12.1, '5Y': 51.0 },
  },
  {
    symbol: '^GDAXI',
    name: 'DAX Performance Index',
    shortName: 'DAX 40',
    category: 'Indices',
    exchange: 'GER',
    exchangeDisplay: 'XETRA',
    flag: '🇩🇪',
    currency: 'EUR',
    price: 19933.6,
    dailyChangePct: 0.41,
    dailyChangeAbs: 81.4,
    dayLow: 19810.0,
    dayHigh: 19980.0,
    week52Low: 16345.0,
    week52High: 20038.0,
    volume: 0,
    sector: 'European Benchmark Index',
    industry: 'German Blue-Chip 40',
    badgeColor: '#1D4ED8',
    summary:
      'The DAX tracks the 40 largest and most liquid German companies trading on the Frankfurt Stock Exchange.',
    returnsHint: { '1D': 0.41, '1W': 1.88, '1M': 4.05, '3M': 6.9, '6M': 7.5, YTD: 18.9, '1Y': 21.4, '5Y': 53.7 },
  },
  {
    symbol: 'VWCE.DE',
    name: 'Vanguard FTSE All-World UCITS ETF',
    shortName: 'Vanguard All-World',
    category: 'ETF',
    exchange: 'GER',
    exchangeDisplay: 'XETRA',
    flag: '🇩🇪',
    currency: 'EUR',
    price: 129.8,
    dailyChangePct: 0.58,
    dailyChangeAbs: 0.75,
    dayLow: 128.9,
    dayHigh: 130.15,
    week52Low: 103.4,
    week52High: 131.2,
    volume: 642000,
    dividendYieldPct: 0.0,
    sector: 'Global Equity ETF',
    industry: 'Accumulating UCITS (TER 0.22%)',
    badgeColor: '#96151D',
    summary:
      'Vanguard FTSE All-World UCITS ETF (Accumulating) provides broad global equity exposure across developed and emerging markets.',
    returnsHint: { '1D': 0.58, '1W': 1.32, '1M': 3.9, '3M': 7.4, '6M': 11.6, YTD: 22.8, '1Y': 26.4, '5Y': 78.9 },
  },
  {
    symbol: 'SPY',
    name: 'SPDR S&P 500 ETF Trust',
    shortName: 'SPDR S&P 500',
    category: 'ETF',
    exchange: 'PCX',
    exchangeDisplay: 'NYSE Arca',
    flag: '🇺🇸',
    currency: 'USD',
    price: 603.8,
    dailyChangePct: 0.55,
    dailyChangeAbs: 3.3,
    dayLow: 600.1,
    dayHigh: 604.9,
    week52Low: 467.8,
    week52High: 606.5,
    volume: 38400000,
    dividendYieldPct: 1.21,
    sector: 'US Large Cap ETF',
    industry: 'Index ETF (TER 0.09%)',
    badgeColor: '#059669',
    summary:
      'The SPDR S&P 500 ETF Trust tracks the S&P 500 Index and is one of the largest and most liquid exchange-traded funds globally.',
    returnsHint: { '1D': 0.55, '1W': 1.32, '1M': 4.15, '3M': 8.4, '6M': 14.2, YTD: 26.7, '1Y': 31.2, '5Y': 90.8 },
  },
  {
    symbol: 'EUNL.DE',
    name: 'iShares Core MSCI World UCITS ETF',
    shortName: 'iShares MSCI World',
    category: 'ETF',
    exchange: 'GER',
    exchangeDisplay: 'XETRA',
    flag: '🇩🇪',
    currency: 'EUR',
    price: 103.65,
    dailyChangePct: 0.51,
    dailyChangeAbs: 0.53,
    dayLow: 102.95,
    dayHigh: 104.0,
    week52Low: 81.2,
    week52High: 104.8,
    volume: 890000,
    dividendYieldPct: 0.0,
    sector: 'Developed Equity ETF',
    industry: 'Accumulating UCITS (TER 0.20%)',
    badgeColor: '#111827',
    summary:
      'iShares Core MSCI World UCITS ETF seeks to track the performance of an index composed of companies from developed countries.',
    returnsHint: { '1D': 0.51, '1W': 1.28, '1M': 4.0, '3M': 7.9, '6M': 12.1, YTD: 24.4, '1Y': 28.2, '5Y': 84.5 },
  },
  {
    symbol: '0P0001I62B.IR',
    name: 'Nordnet Indeksfond Global',
    shortName: 'Nordnet Global',
    category: 'Index Fund',
    exchange: 'OSL',
    exchangeDisplay: 'Nordic Fund',
    flag: '🇳🇴',
    currency: 'NOK',
    price: 248.6,
    dailyChangePct: 0.64,
    dailyChangeAbs: 1.58,
    dayLow: 247.0,
    dayHigh: 248.6,
    week52Low: 196.2,
    week52High: 251.4,
    volume: 0,
    sector: 'Global Index Fund',
    industry: 'Mutual Fund (TER 0.19%)',
    badgeColor: '#00A9E0',
    summary:
      'Nordnet Indeksfond Global invests passively across large and mid-cap equities in developed markets globally.',
    returnsHint: { '1D': 0.64, '1W': 1.41, '1M': 4.1, '3M': 8.2, '6M': 12.9, YTD: 25.1, '1Y': 28.9, '5Y': 96.4 },
  },
  {
    symbol: 'BTC-USD',
    name: 'Bitcoin USD',
    shortName: 'Bitcoin',
    category: 'Crypto',
    exchange: 'CCC',
    exchangeDisplay: 'Crypto',
    flag: '🪙',
    currency: 'USD',
    price: 96400.0,
    dailyChangePct: 2.15,
    dailyChangeAbs: 2029.0,
    dayLow: 93800.0,
    dayHigh: 97250.0,
    week52Low: 38500.0,
    week52High: 99588.0,
    volume: 54200000000,
    marketCap: 1905000000000,
    sector: 'Cryptocurrency',
    industry: 'Layer-1 Digital Asset',
    badgeColor: '#F7931A',
    coingeckoId: 'bitcoin',
    binanceSymbol: 'BTCUSDT',
    summary:
      'Bitcoin is the largest decentralized peer-to-peer cryptocurrency network secured by Proof-of-Work consensus.',
    returnsHint: { '1D': 2.15, '1W': 4.8, '1M': 38.2, '3M': 64.5, '6M': 42.1, YTD: 127.8, '1Y': 142.3, '5Y': 1190.0 },
  },
  {
    symbol: 'ETH-USD',
    name: 'Ethereum USD',
    shortName: 'Ethereum',
    category: 'Crypto',
    exchange: 'CCC',
    exchangeDisplay: 'Crypto',
    flag: '🪙',
    currency: 'USD',
    price: 3640.0,
    dailyChangePct: 1.85,
    dailyChangeAbs: 66.1,
    dayLow: 3520.0,
    dayHigh: 3710.0,
    week52Low: 2110.0,
    week52High: 4090.0,
    volume: 28900000000,
    marketCap: 438000000000,
    sector: 'Cryptocurrency',
    industry: 'Smart Contract Platform',
    badgeColor: '#627EEA',
    coingeckoId: 'ethereum',
    binanceSymbol: 'ETHUSDT',
    summary:
      'Ethereum is a decentralized programmable blockchain supporting smart contracts, DeFi protocols, and rollups.',
    returnsHint: { '1D': 1.85, '1W': 6.4, '1M': 44.1, '3M': 48.2, '6M': -3.5, YTD: 59.4, '1Y': 68.2, '5Y': 2340.0 },
  },
  {
    symbol: 'GC=F',
    name: 'Gold Futures',
    shortName: 'Gold',
    category: 'Commodities & FX',
    exchange: 'CMX',
    exchangeDisplay: 'COMEX',
    flag: '🥇',
    currency: 'USD',
    price: 2665.4,
    dailyChangePct: 0.34,
    dailyChangeAbs: 9.03,
    dayLow: 2648.0,
    dayHigh: 2674.2,
    week52Low: 1984.0,
    week52High: 2790.1,
    volume: 142000,
    sector: 'Precious Metals',
    industry: 'Commodity Futures (oz)',
    badgeColor: '#D97706',
    summary:
      'COMEX Gold Futures represent benchmark spot and forward pricing for physical gold bullion per troy ounce.',
    returnsHint: { '1D': 0.34, '1W': 0.88, '1M': -2.8, '3M': 6.1, '6M': 13.8, YTD: 28.6, '1Y': 30.9, '5Y': 81.4 },
  },
  {
    symbol: 'EURNOK=X',
    name: 'EUR / NOK Exchange Rate',
    shortName: 'EUR/NOK',
    category: 'Commodities & FX',
    exchange: 'CCY',
    exchangeDisplay: 'FX Spot',
    flag: '💱',
    currency: 'NOK',
    price: 11.65,
    dailyChangePct: -0.18,
    dailyChangeAbs: -0.021,
    dayLow: 11.61,
    dayHigh: 11.7,
    week52Low: 11.2,
    week52High: 12.14,
    volume: 0,
    sector: 'Foreign Exchange',
    industry: 'Euro vs Norwegian Krone',
    badgeColor: '#0284C7',
    fxPair: { base: 'EUR', quote: 'NOK' },
    summary:
      'Spot exchange rate between the Euro (EUR) and the Norwegian Krone (NOK), sourced from European Central Bank / FX markets.',
    returnsHint: { '1D': -0.18, '1W': -0.45, '1M': -0.9, '3M': 0.6, '6M': 1.2, YTD: 3.8, '1Y': 2.1, '5Y': 14.5 },
  },
];

function deterministicHash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i += 1) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/**
 * Generate a realistic deterministic price series when an external live feed is
 * offline or rate-limited, anchored accurately to the current price and timeframe returns.
 */
export function buildFallbackSeries(instrument, timeframeId = '5Y', referenceNow = new Date()) {
  const tf = INSTRUMENT_TIMEFRAMES.find((t) => t.id === timeframeId) || INSTRUMENT_TIMEFRAMES[7];
  const endPrice = Number(instrument.price) || 100;
  const hints = instrument.returnsHint || {};
  let pctReturn = hints[timeframeId];
  if (pctReturn === undefined) {
    pctReturn = timeframeId === 'MAX' ? (hints['5Y'] ?? 120) * 1.6 : 12;
  }

  const startPrice = Math.max(0.01, endPrice / (1 + pctReturn / 100));
  const seed = deterministicHash(`${instrument.symbol}-${timeframeId}`);
  const pointCount = timeframeId === '1D' ? 48 : timeframeId === '1W' ? 56 : timeframeId === '1M' ? 30 : 90;

  let totalDays = tf.days;
  if (timeframeId === 'YTD') {
    const startOfYear = new Date(referenceNow.getFullYear(), 0, 1);
    totalDays = Math.max(7, Math.round((referenceNow - startOfYear) / 86400000));
  }

  const points = [];
  let wave = 0;
  for (let i = 0; i <= pointCount; i += 1) {
    const progress = i / pointCount;
    const base = startPrice + (endPrice - startPrice) * Math.pow(progress, 1.05);
    const n1 = Math.sin(i * 0.43 + (seed % 37)) * 0.025;
    const n2 = Math.cos(i * 0.19 + (seed % 19)) * 0.032;
    wave = wave * 0.65 + (n1 + n2) * 0.35;
    const envelope = Math.sin(progress * Math.PI);
    const price = i === pointCount ? endPrice : i === 0 ? startPrice : Math.max(0.01, base * (1 + wave * envelope * 2.2));

    const dt = new Date(referenceNow);
    if (timeframeId === '1D') {
      dt.setMinutes(dt.getMinutes() - (pointCount - i) * 10);
    } else {
      dt.setDate(dt.getDate() - Math.round((1 - progress) * totalDays));
    }

    const label =
      timeframeId === '1D'
        ? dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : totalDays >= 730
          ? String(dt.getFullYear())
          : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });

    points.push({
      timestamp: dt.getTime(),
      dateISO: timeframeId === '1D' ? dt.toISOString().slice(0, 16).replace('T', ' ') : dt.toISOString().slice(0, 10),
      label,
      price: Number(price.toFixed(endPrice < 5 ? 4 : 2)),
    });
  }
  return points;
}

/**
 * Compute % return for each standard timeframe tab from a historical price series
 * (e.g. 5Y daily/weekly Yahoo closes) combined with today's quote change.
 */
export function computeTimeframeReturns(longSeries, currentPrice, dailyChangePct = 0, now = new Date()) {
  const result = {
    '1D': Number.isFinite(Number(dailyChangePct)) ? Number(dailyChangePct) : 0,
  };
  if (!Array.isArray(longSeries) || longSeries.length < 2 || !currentPrice) {
    return result;
  }

  const nowMs = now.getTime();
  const dayMs = 86400000;

  const findReturnSince = (cutoffMs, requireCoverage = true) => {
    if (requireCoverage && longSeries[0].timestamp > cutoffMs + 14 * dayMs) {
      return null;
    }
    let best = longSeries[0];
    let bestDiff = Math.abs(best.timestamp - cutoffMs);
    for (let i = 1; i < longSeries.length; i += 1) {
      const diff = Math.abs(longSeries[i].timestamp - cutoffMs);
      if (diff <= bestDiff) {
        best = longSeries[i];
        bestDiff = diff;
      }
    }
    if (!best || best.price <= 0) return null;
    return Number((((currentPrice - best.price) / best.price) * 100).toFixed(2));
  };

  result['1W'] = findReturnSince(nowMs - 7 * dayMs);
  result['1M'] = findReturnSince(nowMs - 30 * dayMs);
  result['3M'] = findReturnSince(nowMs - 90 * dayMs);
  result['6M'] = findReturnSince(nowMs - 182 * dayMs);
  const ytdStart = new Date(now.getFullYear(), 0, 1).getTime();
  result.YTD = findReturnSince(ytdStart);
  result['1Y'] = findReturnSince(nowMs - 365 * dayMs);
  result['5Y'] = findReturnSince(nowMs - 5 * 365 * dayMs);
  result.MAX = findReturnSince(longSeries[0].timestamp, false);

  return result;
}

/**
 * Generate indicative Level-2 order depth rows around a midpoint price
 * when a live exchange order book feed is unavailable.
 */
export function buildOrderBook(price, currency = 'USD', liveDepth = null) {
  if (liveDepth && Array.isArray(liveDepth.bids) && liveDepth.bids.length) {
    return liveDepth;
  }
  const p = Number(price) || 100;
  const step = p >= 1000 ? 1.5 : p >= 100 ? 0.1 : p >= 10 ? 0.02 : 0.002;
  const bids = [];
  const asks = [];
  const baseQty = p > 5000 ? 1.2 : p > 500 ? 28 : 240;

  for (let i = 1; i <= 5; i += 1) {
    bids.push({
      price: Number((p - step * i).toFixed(p < 10 ? 4 : 2)),
      size: Math.round(baseQty * (1 + i * 0.45) * 10) / 10,
    });
    asks.push({
      price: Number((p + step * i).toFixed(p < 10 ? 4 : 2)),
      size: Math.round(baseQty * (0.9 + i * 0.4) * 10) / 10,
    });
  }
  return {
    source: 'Indicative Spread',
    currency,
    bids,
    asks,
    spread: Number((asks[0].price - bids[0].price).toFixed(p < 10 ? 4 : 2)),
  };
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500, fetchImpl = globalThis.fetch) {
  if (typeof fetchImpl !== 'function') throw new Error('Fetch unavailable');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetchImpl(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Fetch Yahoo Finance JSON endpoints reliably from a static browser origin
 * by trying public CORS-enabled relays before falling back to direct fetch.
 */
export async function fetchYahooJson(yahooUrl, fetchImpl = globalThis.fetch) {
  const candidates = [
    `https://corsproxy.io/?url=${encodeURIComponent(yahooUrl)}`,
    `https://api.allorigins.win/raw?url=${encodeURIComponent(yahooUrl)}`,
    `https://api.codetabs.com/v1/proxy?quest=${encodeURIComponent(yahooUrl)}`,
    yahooUrl,
  ];

  let lastError = null;
  for (const url of candidates) {
    try {
      const data = await fetchJsonWithTimeout(url, 4200, fetchImpl);
      if (data && typeof data === 'object') return data;
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError || new Error('Yahoo Finance unavailable');
}

export function normalizeYahooSearchResults(payload) {
  const quotes = Array.isArray(payload?.quotes) ? payload.quotes : [];
  const news = Array.isArray(payload?.news) ? payload.news : [];

  const instruments = quotes
    .filter((q) => q && q.symbol && q.quoteType !== 'OPTION')
    .map((q) => {
      const ex = getExchangeMeta(q.exchange, q.exchDisp, q.symbol);
      const category = mapQuoteTypeToCategory(q.quoteType, q.symbol);
      return {
        symbol: q.symbol,
        name: q.longname || q.shortname || q.symbol,
        shortName: q.shortname || q.longname || q.symbol,
        category,
        exchange: q.exchange || '',
        exchangeDisplay: q.exchDisp || ex.name,
        flag: ex.flag,
        sector: q.sectorDisp || q.sector || '',
        industry: q.industryDisp || q.industry || q.typeDisp || category,
        source: 'Yahoo Finance',
      };
    });

  const normalizedNews = news.map((n) => ({
    title: n.title || '',
    publisher: n.publisher || 'Yahoo Finance',
    link: n.link || '#',
    publishedAt: n.providerPublishTime ? new Date(n.providerPublishTime * 1000).toISOString() : '',
    thumbnail: n.thumbnail?.resolutions?.[0]?.url || '',
  }));

  return { instruments, news: normalizedNews };
}

export function normalizeYahooChartPayload(payload, timeframeId = '1Y') {
  const result = payload?.chart?.result?.[0];
  if (!result || !result.meta) return null;

  const meta = result.meta;
  const timestamps = result.timestamp || [];
  const closes = result.indicators?.quote?.[0]?.close || [];
  const highs = result.indicators?.quote?.[0]?.high || [];
  const lows = result.indicators?.quote?.[0]?.low || [];

  const points = [];
  for (let i = 0; i < timestamps.length; i += 1) {
    const c = closes[i];
    if (c === null || c === undefined || !Number.isFinite(Number(c))) continue;
    const dt = new Date(timestamps[i] * 1000);
    const label =
      timeframeId === '1D'
        ? dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })
        : timeframeId === '5Y' || timeframeId === 'MAX'
          ? String(dt.getFullYear())
          : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    points.push({
      timestamp: dt.getTime(),
      dateISO: timeframeId === '1D' ? dt.toISOString().slice(0, 16).replace('T', ' ') : dt.toISOString().slice(0, 10),
      label,
      price: Number(c),
      high: Number.isFinite(Number(highs[i])) ? Number(highs[i]) : Number(c),
      low: Number.isFinite(Number(lows[i])) ? Number(lows[i]) : Number(c),
    });
  }

  const price = Number(meta.regularMarketPrice) || (points.length ? points[points.length - 1].price : 0);
  const prevClose = Number(meta.chartPreviousClose) || Number(meta.previousClose) || price;
  const dailyChangePct = Number.isFinite(Number(meta.regularMarketChangePercent))
    ? Number(meta.regularMarketChangePercent)
    : prevClose > 0
      ? ((price - prevClose) / prevClose) * 100
      : 0;
  const dailyChangeAbs = price - prevClose;
  const ex = getExchangeMeta(meta.exchangeName, meta.fullExchangeName, meta.symbol);

  return {
    symbol: meta.symbol,
    name: meta.longName || meta.shortName || meta.symbol,
    shortName: meta.shortName || meta.longName || meta.symbol,
    category: mapQuoteTypeToCategory(meta.instrumentType, meta.symbol),
    exchange: meta.exchangeName || '',
    exchangeDisplay: ex.name,
    flag: ex.flag,
    currency: meta.currency || 'USD',
    price,
    dailyChangePct: Number(dailyChangePct.toFixed(2)),
    dailyChangeAbs: Number(dailyChangeAbs.toFixed(price < 10 ? 4 : 2)),
    extendedPrice: Number.isFinite(Number(meta.fulldayPrice)) ? Number(meta.fulldayPrice) : null,
    extendedChangePct: Number.isFinite(Number(meta.fulldayChangePercent))
      ? Number(Number(meta.fulldayChangePercent).toFixed(2))
      : null,
    extendedChangeAbs: Number.isFinite(Number(meta.fulldayChange))
      ? Number(Number(meta.fulldayChange).toFixed(2))
      : null,
    extendedLabel: meta.hasPrePostMarketData ? 'Extended hours' : '',
    dayLow: Number(meta.regularMarketDayLow) || null,
    dayHigh: Number(meta.regularMarketDayHigh) || null,
    week52Low: Number(meta.fiftyTwoWeekLow) || null,
    week52High: Number(meta.fiftyTwoWeekHigh) || null,
    volume: Number(meta.regularMarketVolume) || 0,
    points,
    source: 'Yahoo Finance (Live)',
  };
}

const searchCache = new Map();
const detailCache = new Map();

/**
 * Search tradable instruments across local directory + Yahoo Finance + CoinGecko.
 */
export async function searchMarketInstruments(query, { fetchImpl = globalThis.fetch } = {}) {
  const q = String(query || '').trim();
  if (!q) {
    return { results: CURATED_INSTRUMENTS, news: [], sourcesUsed: ['Curated Directory'] };
  }

  const cacheKey = q.toLowerCase();
  if (searchCache.has(cacheKey)) {
    return searchCache.get(cacheKey);
  }

  const localMatches = CURATED_INSTRUMENTS.filter((item) => {
    const hay = `${item.symbol} ${item.name} ${item.shortName} ${item.category} ${item.exchangeDisplay} ${item.sector || ''}`.toLowerCase();
    return hay.includes(cacheKey);
  });

  const sourcesUsed = ['Directory'];
  let yahooResults = [];
  let yahooNews = [];
  let coinGeckoResults = [];

  const yahooUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    q
  )}&quotesCount=12&newsCount=6&listsCount=0`;

  const [yahooSettled, cgSettled] = await Promise.allSettled([
    fetchYahooJson(yahooUrl, fetchImpl),
    fetchJsonWithTimeout(
      `https://api.coingecko.com/api/v3/search?query=${encodeURIComponent(q)}`,
      3800,
      fetchImpl
    ),
  ]);

  if (yahooSettled.status === 'fulfilled' && yahooSettled.value) {
    const parsed = normalizeYahooSearchResults(yahooSettled.value);
    yahooResults = parsed.instruments;
    yahooNews = parsed.news;
    if (yahooResults.length) sourcesUsed.push('Yahoo Finance');
  }

  if (cgSettled.status === 'fulfilled' && Array.isArray(cgSettled.value?.coins)) {
    coinGeckoResults = cgSettled.value.coins.slice(0, 5).map((coin) => ({
      symbol: `${String(coin.symbol || '').toUpperCase()}-USD`,
      name: coin.name,
      shortName: coin.name,
      category: 'Crypto',
      exchange: 'CCC',
      exchangeDisplay: 'CoinGecko',
      flag: '🪙',
      currency: 'USD',
      coingeckoId: coin.id,
      thumb: coin.thumb,
      industry: coin.market_cap_rank ? `Rank #${coin.market_cap_rank}` : 'Cryptocurrency',
      source: 'CoinGecko',
    }));
    if (coinGeckoResults.length) sourcesUsed.push('CoinGecko');
  }

  // Deduplicate by uppercase symbol, preferring curated rich metadata merged with live hits
  const mergedMap = new Map();
  for (const item of localMatches) {
    mergedMap.set(item.symbol.toUpperCase(), { ...item });
  }
  for (const item of yahooResults) {
    const key = item.symbol.toUpperCase();
    if (mergedMap.has(key)) {
      mergedMap.set(key, { ...mergedMap.get(key), ...item, source: 'Yahoo Finance' });
    } else {
      mergedMap.set(key, item);
    }
  }
  for (const item of coinGeckoResults) {
    const key = item.symbol.toUpperCase();
    if (!mergedMap.has(key)) {
      mergedMap.set(key, item);
    } else if (!mergedMap.get(key).coingeckoId) {
      mergedMap.get(key).coingeckoId = item.coingeckoId;
    }
  }

  const output = {
    results: Array.from(mergedMap.values()).slice(0, 24),
    news: yahooNews,
    sourcesUsed,
  };
  searchCache.set(cacheKey, output);
  return output;
}

/**
 * Fetch comprehensive Nordnet-style instrument detail data (quote, chart series,
 * multi-timeframe % returns, news, analyst breakdown, and order depth).
 */
export async function fetchInstrumentDetail(
  symbol,
  timeframeId = '1Y',
  { baseHint = null, fetchImpl = globalThis.fetch } = {}
) {
  const cleanSymbol = String(symbol || 'NVDA').trim();
  const tf = INSTRUMENT_TIMEFRAMES.find((t) => t.id === timeframeId) || INSTRUMENT_TIMEFRAMES[6];
  const curated =
    CURATED_INSTRUMENTS.find((x) => x.symbol.toUpperCase() === cleanSymbol.toUpperCase()) ||
    baseHint ||
    null;

  const cacheKey = `${cleanSymbol.toUpperCase()}::${tf.id}`;
  if (detailCache.has(cacheKey)) {
    return detailCache.get(cacheKey);
  }

  const exFallback = getExchangeMeta(curated?.exchange, curated?.exchangeDisplay, cleanSymbol);
  let detail = {
    symbol: cleanSymbol,
    name: curated?.name || cleanSymbol,
    shortName: curated?.shortName || curated?.name || cleanSymbol,
    category: curated?.category || mapQuoteTypeToCategory('', cleanSymbol),
    exchange: curated?.exchange || '',
    exchangeDisplay: curated?.exchangeDisplay || exFallback.name,
    flag: curated?.flag || exFallback.flag,
    currency: curated?.currency || 'USD',
    price: curated?.price || 100,
    dailyChangePct: curated?.dailyChangePct ?? 0,
    dailyChangeAbs: curated?.dailyChangeAbs ?? 0,
    extendedPrice: curated?.extendedPrice ?? null,
    extendedChangePct: curated?.extendedChangePct ?? null,
    extendedChangeAbs: curated?.extendedChangeAbs ?? null,
    extendedLabel: curated?.extendedLabel || '',
    dayLow: curated?.dayLow ?? null,
    dayHigh: curated?.dayHigh ?? null,
    week52Low: curated?.week52Low ?? null,
    week52High: curated?.week52High ?? null,
    volume: curated?.volume ?? 0,
    marketCap: curated?.marketCap ?? null,
    peRatio: curated?.peRatio ?? null,
    dividendYieldPct: curated?.dividendYieldPct ?? null,
    sector: curated?.sector || '',
    industry: curated?.industry || '',
    badgeColor: curated?.badgeColor || '#00A9E0',
    summary:
      curated?.summary ||
      `${curated?.name || cleanSymbol} tradable market instrument (${cleanSymbol}).`,
    analystConsensus: curated?.analystConsensus || null,
    returnsByTimeframe: { ...(curated?.returnsHint || {}) },
    points: [],
    news: [],
    orderBook: null,
    source: 'Reference Cache',
    isLive: false,
  };

  // Query Yahoo Finance chart (requested timeframe + 5Y for timeframe % strip) + search news
  const chartUrl = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
    cleanSymbol
  )}?range=${tf.yahooRange}&interval=${tf.yahooInterval}&includePrePost=true`;
  const longUrl =
    tf.id === '5Y'
      ? null
      : `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
          cleanSymbol
        )}?range=5y&interval=1wk`;
  const newsUrl = `https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(
    cleanSymbol
  )}&quotesCount=1&newsCount=6`;

  const [chartSettled, longSettled, newsSettled] = await Promise.allSettled([
    fetchYahooJson(chartUrl, fetchImpl),
    longUrl ? fetchYahooJson(longUrl, fetchImpl) : Promise.resolve(null),
    fetchYahooJson(newsUrl, fetchImpl),
  ]);

  if (chartSettled.status === 'fulfilled' && chartSettled.value) {
    const normalized = normalizeYahooChartPayload(chartSettled.value, tf.id);
    if (normalized && normalized.points.length) {
      detail = {
        ...detail,
        ...normalized,
        badgeColor: curated?.badgeColor || detail.badgeColor,
        sector: curated?.sector || detail.sector,
        industry: curated?.industry || detail.industry,
        summary: curated?.summary || detail.summary,
        analystConsensus: curated?.analystConsensus || detail.analystConsensus,
        isLive: true,
      };
    }
  }

  const longNormalized =
    tf.id === '5Y'
      ? detail
      : longSettled.status === 'fulfilled' && longSettled.value
        ? normalizeYahooChartPayload(longSettled.value, '5Y')
        : null;

  if (longNormalized?.points?.length) {
    const computedReturns = computeTimeframeReturns(
      longNormalized.points,
      detail.price,
      detail.dailyChangePct
    );
    detail.returnsByTimeframe = {
      ...detail.returnsByTimeframe,
      ...computedReturns,
    };
  }

  if (newsSettled.status === 'fulfilled' && newsSettled.value) {
    const parsed = normalizeYahooSearchResults(newsSettled.value);
    detail.news = parsed.news;
    const matchedQuote = parsed.instruments[0];
    if (matchedQuote && !detail.sector && matchedQuote.sector) {
      detail.sector = matchedQuote.sector;
      detail.industry = matchedQuote.industry;
    }
  }

  // Native CORS CoinGecko enrichment for Crypto when Yahoo proxy is unavailable or for live crypto
  if (detail.category === 'Crypto' && !detail.isLive && curated?.coingeckoId) {
    try {
      const days = tf.days || 365;
      const cgData = await fetchJsonWithTimeout(
        `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(
          curated.coingeckoId
        )}/market_chart?vs_currency=usd&days=${days}`,
        4000,
        fetchImpl
      );
      if (Array.isArray(cgData?.prices) && cgData.prices.length) {
        detail.points = cgData.prices.map(([ts, p]) => {
          const dt = new Date(ts);
          return {
            timestamp: ts,
            dateISO: dt.toISOString().slice(0, 10),
            label:
              days >= 730
                ? String(dt.getFullYear())
                : dt.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
            price: Number(p),
          };
        });
        detail.price = detail.points[detail.points.length - 1].price;
        detail.source = 'CoinGecko (Live)';
        detail.isLive = true;
      }
    } catch {
      // Continue to Binance / fallback
    }
  }

  // Native CORS Binance live depth for major crypto pairs
  if (curated?.binanceSymbol) {
    try {
      const depth = await fetchJsonWithTimeout(
        `https://api.binance.com/api/v3/depth?symbol=${curated.binanceSymbol}&limit=5`,
        2500,
        fetchImpl
      );
      if (Array.isArray(depth?.bids) && Array.isArray(depth?.asks)) {
        const bids = depth.bids.map(([p, q]) => ({ price: Number(p), size: Number(q) }));
        const asks = depth.asks.map(([p, q]) => ({ price: Number(p), size: Number(q) }));
        detail.orderBook = {
          source: 'Binance Live Depth',
          currency: 'USD',
          bids,
          asks,
          spread: Number((asks[0].price - bids[0].price).toFixed(2)),
        };
      }
    } catch {
      // Fallback indicative book below
    }
  }

  // Native CORS Frankfurter ECB FX live rates for FX pairs
  if (curated?.fxPair && !detail.isLive) {
    try {
      const { base, quote } = curated.fxPair;
      const fx = await fetchJsonWithTimeout(
        `https://api.frankfurter.dev/v1/latest?base=${base}&symbols=${quote}`,
        3500,
        fetchImpl
      );
      if (fx?.rates?.[quote]) {
        detail.price = Number(fx.rates[quote]);
        detail.source = 'Frankfurter ECB (Live)';
        detail.isLive = true;
      }
    } catch {
      // Fallback below
    }
  }

  if (!detail.points.length) {
    detail.points = buildFallbackSeries(
      { ...detail, returnsHint: detail.returnsByTimeframe },
      tf.id
    );
  }

  // Ensure timeframe strip always has a value for the currently active timeframe
  if (detail.returnsByTimeframe[tf.id] === undefined && detail.points.length >= 2) {
    const first = detail.points[0].price;
    const last = detail.points[detail.points.length - 1].price;
    if (first > 0) {
      detail.returnsByTimeframe[tf.id] = Number((((last - first) / first) * 100).toFixed(2));
    }
  }

  if (!detail.orderBook) {
    detail.orderBook = buildOrderBook(detail.price, detail.currency);
  }

  if (!detail.news.length) {
    detail.news = [
      {
        title: `${detail.shortName} (${detail.symbol}) market update & trading activity`,
        publisher: 'Market Wire',
        link: `https://finance.yahoo.com/quote/${encodeURIComponent(detail.symbol)}`,
        publishedAt: new Date().toISOString(),
      },
      {
        title: `${detail.exchangeDisplay} session recap: key levels for ${detail.shortName}`,
        publisher: 'MyMoney Feed',
        link: `https://finance.yahoo.com/quote/${encodeURIComponent(detail.symbol)}/news`,
        publishedAt: new Date(Date.now() - 6 * 3600000).toISOString(),
      },
    ];
  }

  detailCache.set(cacheKey, detail);
  return detail;
}

export function clearMarketCaches() {
  searchCache.clear();
  detailCache.clear();
}
