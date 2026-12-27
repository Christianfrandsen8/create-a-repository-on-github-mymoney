/**
 * Pure calculation utilities for MyMoney household portfolio & investment schedule.
 * Designed with zero DOM dependencies for browser and Node test compatibility.
 */

export const SUPPORTED_CURRENCIES = ['NOK', 'SEK', 'DKK', 'EUR', 'USD'];

// Approximate reference exchange rates relative to 1 EUR.
export const FX_RATES_PER_EUR = {
  EUR: 1,
  NOK: 11.65,
  SEK: 11.42,
  DKK: 7.46,
  USD: 1.08,
};

export const FREQUENCY_LABELS = {
  monthly: 'Monthly',
  biweekly: 'Bi-weekly',
  weekly: 'Weekly',
  quarterly: 'Quarterly',
  once: 'One-time',
};

export const ASSET_TYPES = [
  'Index Fund',
  'ETF',
  'Stocks',
  'Bonds',
  'Crypto',
  'Cash / Savings',
  'Real Estate',
  'Pension / Other',
];

export const DEFAULT_PLATFORMS = [
  'Nordnet',
  'Kron',
  'Interactive Brokers',
  'Avanza',
  'DNB',
  'SpareBank 1',
  'Vanguard',
  'DEGIRO',
  'Coinbase',
  'High-Yield Savings',
  'EquatePlus',
  'Saxo Bank',
];

export const PLATFORM_COLORS = {
  Nordnet: '#7D8C9A',
  Kron: '#8A6F86',
  'Interactive Brokers': '#B0745A',
  Avanza: '#7E9172',
  DNB: '#6E8E87',
  'SpareBank 1': '#94A3AE',
  Vanguard: '#9B6A5F',
  DEGIRO: '#6F7F95',
  Coinbase: '#5F6F86',
  'High-Yield Savings': '#C8A46E',
  EquatePlus: '#C08A80',
  'Saxo Bank': '#6F7F95',
  Qube: '#5F7A6B',
};

export const ASSET_TYPE_COLORS = {
  'Index Fund': '#5C4536',
  ETF: '#7D8C9A',
  Stocks: '#C08A80',
  Bonds: '#6E8E87',
  Crypto: '#C8A46E',
  'Cash / Savings': '#7E9172',
  'Real Estate': '#8A6F86',
  'Pension / Other': '#A89888',
};

const FALLBACK_PALETTE = [
  '#5C4536',
  '#7D8C9A',
  '#8A6F86',
  '#7E9172',
  '#C8A46E',
  '#B0745A',
  '#6E8E87',
  '#9A955E',
  '#C08A80',
  '#A89888',
];

export function getPlatformColor(platform) {
  if (PLATFORM_COLORS[platform]) return PLATFORM_COLORS[platform];
  let hash = 0;
  for (let i = 0; i < platform.length; i += 1) {
    hash = (hash * 31 + platform.charCodeAt(i)) >>> 0;
  }
  return FALLBACK_PALETTE[hash % FALLBACK_PALETTE.length];
}

export function getAssetTypeColor(assetType) {
  return ASSET_TYPE_COLORS[assetType] || getPlatformColor(assetType);
}

/**
 * Convert an amount from one currency to another using reference EUR rates.
 */
export function convertCurrency(amount, fromCurrency, toCurrency, rates = FX_RATES_PER_EUR) {
  if (!Number.isFinite(amount)) return 0;
  if (!fromCurrency || !toCurrency || fromCurrency === toCurrency) return amount;
  const fromRate = rates[fromCurrency] || 1;
  const toRate = rates[toCurrency] || 1;
  const inEur = amount / fromRate;
  return inEur * toRate;
}

/**
 * Compute enriched valuation metrics for a single holding in both its native
 * currency and the selected display currency.
 */
export function computeHoldingMetrics(holding, displayCurrency = 'NOK', rates = FX_RATES_PER_EUR) {
  const quantity = Number(holding.quantity) || 0;
  const avgCost = Number(holding.avgCost) || 0;
  const currentPrice = Number(holding.currentPrice) || 0;
  const dailyChangePct = Number(holding.dailyChangePct) || 0;
  const nativeCurrency = holding.currency || displayCurrency;

  const nativeMarketValue = quantity * currentPrice;
  const nativeCostBasis = quantity * avgCost;
  const nativeGain = nativeMarketValue - nativeCostBasis;

  const marketValue = convertCurrency(nativeMarketValue, nativeCurrency, displayCurrency, rates);
  const costBasis = convertCurrency(nativeCostBasis, nativeCurrency, displayCurrency, rates);
  const unrealizedGain = marketValue - costBasis;
  const returnPct = costBasis > 0 ? (unrealizedGain / costBasis) * 100 : 0;

  let dailyChange = 0;
  if (dailyChangePct > -100 && dailyChangePct !== 0) {
    const previousValue = marketValue / (1 + dailyChangePct / 100);
    dailyChange = marketValue - previousValue;
  }

  return {
    ...holding,
    quantity,
    avgCost,
    currentPrice,
    dailyChangePct,
    nativeCurrency,
    nativeMarketValue,
    nativeCostBasis,
    nativeGain,
    marketValue,
    costBasis,
    unrealizedGain,
    returnPct,
    dailyChange,
  };
}

/**
 * Filter holdings by platform and/or owner ("ALL" means no filter).
 */
export function filterHoldings(holdings, { platform = 'ALL', owner = 'ALL', search = '' } = {}) {
  const q = search.trim().toLowerCase();
  return holdings.filter((h) => {
    if (platform !== 'ALL' && h.platform !== platform) return false;
    if (owner !== 'ALL' && h.owner !== owner) return false;
    if (q) {
      const hay = `${h.name} ${h.ticker || ''} ${h.platform} ${h.assetType} ${h.accountType || ''} ${h.owner}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

/**
 * Compute aggregate portfolio KPIs and breakdowns from a list of holdings.
 */
export function computePortfolioSummary(holdings, displayCurrency = 'NOK', rates = FX_RATES_PER_EUR) {
  const enriched = holdings.map((h) => computeHoldingMetrics(h, displayCurrency, rates));

  let totalValue = 0;
  let totalCostBasis = 0;
  let totalDailyChange = 0;
  let cashValue = 0;

  const byPlatformMap = new Map();
  const byAssetTypeMap = new Map();
  const byOwnerMap = new Map();

  for (const item of enriched) {
    totalValue += item.marketValue;
    totalCostBasis += item.costBasis;
    totalDailyChange += item.dailyChange;

    if (item.assetType === 'Cash / Savings') {
      cashValue += item.marketValue;
    }

    accumulateBucket(byPlatformMap, item.platform, item, getPlatformColor(item.platform));
    accumulateBucket(byAssetTypeMap, item.assetType, item, getAssetTypeColor(item.assetType));
    accumulateBucket(byOwnerMap, item.owner, item, getPlatformColor(item.owner));
  }

  const totalGain = totalValue - totalCostBasis;
  const totalReturnPct = totalCostBasis > 0 ? (totalGain / totalCostBasis) * 100 : 0;
  const previousTotalValue = totalValue - totalDailyChange;
  const dailyChangePct = previousTotalValue > 0 ? (totalDailyChange / previousTotalValue) * 100 : 0;

  const withShares = enriched
    .map((item) => ({
      ...item,
      portfolioWeightPct: totalValue > 0 ? (item.marketValue / totalValue) * 100 : 0,
    }))
    .sort((a, b) => b.marketValue - a.marketValue);

  return {
    displayCurrency,
    holdings: withShares,
    totalValue,
    totalCostBasis,
    totalGain,
    totalReturnPct,
    totalDailyChange,
    dailyChangePct,
    cashValue,
    investedValue: totalValue - cashValue,
    byPlatform: finalizeBuckets(byPlatformMap, totalValue),
    byAssetType: finalizeBuckets(byAssetTypeMap, totalValue),
    byOwner: finalizeBuckets(byOwnerMap, totalValue),
  };
}

function accumulateBucket(map, key, item, color) {
  const label = key || 'Other';
  const existing = map.get(label) || {
    label,
    color,
    value: 0,
    costBasis: 0,
    gain: 0,
    dailyChange: 0,
    count: 0,
  };
  existing.value += item.marketValue;
  existing.costBasis += item.costBasis;
  existing.gain += item.unrealizedGain;
  existing.dailyChange += item.dailyChange;
  existing.count += 1;
  map.set(label, existing);
}

function finalizeBuckets(map, totalValue) {
  return Array.from(map.values())
    .map((bucket) => ({
      ...bucket,
      sharePct: totalValue > 0 ? (bucket.value / totalValue) * 100 : 0,
      returnPct: bucket.costBasis > 0 ? (bucket.gain / bucket.costBasis) * 100 : 0,
    }))
    .sort((a, b) => b.value - a.value);
}

/**
 * Convert a scheduled investment amount into its normalized monthly commitment.
 */
export function getMonthlyEquivalent(item, displayCurrency = 'NOK', rates = FX_RATES_PER_EUR) {
  if (!item.active) return 0;
  const amount = convertCurrency(Number(item.amount) || 0, item.currency || displayCurrency, displayCurrency, rates);
  switch (item.frequency) {
    case 'weekly':
      return (amount * 52) / 12;
    case 'biweekly':
      return (amount * 26) / 12;
    case 'quarterly':
      return amount / 3;
    case 'once':
      return 0;
    case 'monthly':
    default:
      return amount;
  }
}

/**
 * Format a Date object as YYYY-MM-DD in local calendar fields.
 */
export function toISODate(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getMonthKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

/**
 * Determine the next execution date for a schedule item relative to `now`.
 */
export function getNextExecutionDate(item, now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());

  if (item.frequency === 'once') {
    if (!item.specificDate) return today;
    const [y, m, d] = item.specificDate.split('-').map(Number);
    return new Date(y, (m || 1) - 1, d || 1);
  }

  const targetDay = Math.max(1, Math.min(28, Number(item.dayOfMonth) || 15));

  if (item.frequency === 'weekly' || item.frequency === 'biweekly') {
    const stepDays = item.frequency === 'weekly' ? 7 : 14;
    const anchorDay = Number(item.dayOfMonth) || 1;
    const candidate = new Date(today.getFullYear(), today.getMonth(), Math.min(28, anchorDay));
    while (candidate < today) {
      candidate.setDate(candidate.getDate() + stepDays);
    }
    return candidate;
  }

  if (item.frequency === 'quarterly') {
    const candidate = new Date(today.getFullYear(), today.getMonth(), targetDay);
    if (candidate < today) {
      candidate.setMonth(candidate.getMonth() + 3);
    }
    return candidate;
  }

  // Default: monthly
  const candidate = new Date(today.getFullYear(), today.getMonth(), targetDay);
  if (candidate < today) {
    candidate.setMonth(candidate.getMonth() + 1);
  }
  return candidate;
}

/**
 * Compute aggregate schedule summary for a household.
 */
export function computeScheduleSummary(
  schedules,
  executionLog = [],
  displayCurrency = 'NOK',
  now = new Date(),
  rates = FX_RATES_PER_EUR
) {
  const monthKey = getMonthKey(now);
  const executedThisMonthIds = new Set(
    executionLog.filter((log) => log.monthKey === monthKey).map((log) => log.scheduleId)
  );

  let monthlyCommitment = 0;
  let activeCount = 0;
  let executedThisMonthAmount = 0;
  let remainingThisMonthAmount = 0;

  const enriched = schedules.map((item) => {
    const amountInDisplay = convertCurrency(
      Number(item.amount) || 0,
      item.currency || displayCurrency,
      displayCurrency,
      rates
    );
    const monthlyEq = getMonthlyEquivalent(item, displayCurrency, rates);
    const nextDate = getNextExecutionDate(item, now);
    const executedThisMonth = executedThisMonthIds.has(item.id);

    if (item.active) {
      activeCount += 1;
      monthlyCommitment += monthlyEq;

      if (item.frequency !== 'once' || (item.specificDate && item.specificDate.startsWith(monthKey))) {
        if (executedThisMonth) {
          executedThisMonthAmount += amountInDisplay;
        } else {
          remainingThisMonthAmount += amountInDisplay;
        }
      }
    }

    return {
      ...item,
      amountInDisplay,
      monthlyEquivalent: monthlyEq,
      nextDate,
      nextDateISO: toISODate(nextDate),
      executedThisMonth,
    };
  });

  const sortedUpcoming = enriched
    .filter((s) => s.active)
    .sort((a, b) => a.nextDate.getTime() - b.nextDate.getTime());

  const nextSchedule = sortedUpcoming[0] || null;
  const thisMonthTotalTarget = executedThisMonthAmount + remainingThisMonthAmount;
  const thisMonthProgressPct =
    thisMonthTotalTarget > 0 ? (executedThisMonthAmount / thisMonthTotalTarget) * 100 : 0;

  return {
    displayCurrency,
    monthKey,
    items: enriched.sort((a, b) => {
      if (a.active !== b.active) return a.active ? -1 : 1;
      return (a.dayOfMonth || 15) - (b.dayOfMonth || 15);
    }),
    upcoming: sortedUpcoming,
    activeCount,
    monthlyCommitment,
    annualCommitment: monthlyCommitment * 12,
    executedThisMonthAmount,
    remainingThisMonthAmount,
    thisMonthTotalTarget,
    thisMonthProgressPct,
    nextSchedule,
  };
}

/**
 * Project portfolio wealth over `years` using monthly compounding.
 */
export function projectPortfolioGrowth({
  startingValue,
  monthlyContribution,
  annualReturnPct = 7,
  years = 10,
}) {
  const months = Math.max(1, Math.round(years * 12));
  const monthlyRate = Math.pow(1 + annualReturnPct / 100, 1 / 12) - 1;

  let value = Math.max(0, Number(startingValue) || 0);
  let totalContributed = value;
  const points = [
    {
      year: 0,
      label: 'Now',
      totalValue: value,
      contributed: totalContributed,
      growth: 0,
    },
  ];

  for (let m = 1; m <= months; m += 1) {
    value = value * (1 + monthlyRate) + Math.max(0, Number(monthlyContribution) || 0);
    totalContributed += Math.max(0, Number(monthlyContribution) || 0);
    if (m % 12 === 0 || m === months) {
      const yr = m / 12;
      points.push({
        year: yr,
        label: `${yr}Y`,
        totalValue: value,
        contributed: totalContributed,
        growth: value - totalContributed,
      });
    }
  }

  const final = points[points.length - 1];
  return {
    years,
    annualReturnPct,
    points,
    finalValue: final.totalValue,
    finalContributed: final.contributed,
    finalGrowth: final.growth,
  };
}

/**
 * Generate a realistic Nordnet-style historical performance series anchored to the
 * live portfolio total value and cost basis.
 */
export function generatePerformanceSeries(
  currentValue,
  costBasis,
  dailyChange,
  timeframe = '1Y',
  now = new Date()
) {
  const configs = {
    '1D': { points: 24, stepDays: 0, stepHours: 1, volatility: 0.0025 },
    '1W': { points: 14, stepDays: 0.5, stepHours: 0, volatility: 0.006 },
    '1M': { points: 30, stepDays: 1, stepHours: 0, volatility: 0.009 },
    '3M': { points: 36, stepDays: 2.5, stepHours: 0, volatility: 0.013 },
    YTD: { points: 40, stepDays: 8, stepHours: 0, volatility: 0.016 },
    '1Y': { points: 52, stepDays: 7, stepHours: 0, volatility: 0.018 },
    '3Y': { points: 48, stepDays: 22, stepHours: 0, volatility: 0.025 },
    MAX: { points: 60, stepDays: 30, stepHours: 0, volatility: 0.028 },
  };

  const cfg = configs[timeframe] || configs['1Y'];
  const count = cfg.points;

  if (currentValue <= 0) {
    return Array.from({ length: count }, (_, i) => ({
      index: i,
      label: `${i}`,
      value: 0,
      costBasis: 0,
    }));
  }

  // Anchor start value realistically relative to timeframe
  let startValue = currentValue;
  let startCost = costBasis;

  if (timeframe === '1D') {
    startValue = Math.max(0, currentValue - dailyChange);
    startCost = costBasis;
  } else {
    const timeframeFraction = {
      '1W': 0.04,
      '1M': 0.12,
      '3M': 0.25,
      YTD: 0.55,
      '1Y': 0.72,
      '3Y': 0.92,
      MAX: 1,
    }[timeframe] ?? 0.72;

    const totalGain = currentValue - costBasis;
    const baseStartCost = costBasis * (1 - 0.35 * timeframeFraction);
    startCost = Math.max(0, baseStartCost);
    startValue = Math.max(0, currentValue - totalGain * timeframeFraction - (costBasis - startCost));
  }

  const series = [];
  for (let i = 0; i < count; i += 1) {
    const t = i / (count - 1);
    const pointDate = new Date(now.getTime());
    if (cfg.stepHours > 0) {
      pointDate.setHours(pointDate.getHours() - (count - 1 - i) * cfg.stepHours);
    } else {
      pointDate.setDate(pointDate.getDate() - Math.round((count - 1 - i) * cfg.stepDays));
    }

    // Smooth deterministic wave + slight dip mid-period so it looks organic
    const wave =
      Math.sin(t * Math.PI * 3.5 + 0.7) * 0.55 +
      Math.cos(t * Math.PI * 7.2) * 0.3 +
      Math.sin(t * Math.PI * 13.0) * 0.15;
    const envelope = Math.sin(t * Math.PI); // 0 at start and end so endpoints match accurately

    const linearVal = startValue + (currentValue - startValue) * t;
    const linearCost = startCost + (costBasis - startCost) * t;
    const val = i === count - 1 ? currentValue : Math.max(0, linearVal * (1 + wave * cfg.volatility * envelope));

    let label;
    if (timeframe === '1D') {
      label = `${String(pointDate.getHours()).padStart(2, '0')}:00`;
    } else if (timeframe === '3Y' || timeframe === 'MAX') {
      label = pointDate.toLocaleDateString('en-US', { month: 'short', year: '2-digit' });
    } else {
      label = pointDate.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
    }

    series.push({
      index: i,
      dateISO: toISODate(pointDate),
      label,
      value: val,
      costBasis: i === count - 1 ? costBasis : linearCost,
    });
  }

  return series;
}

/**
 * Format currency nicely with Nordic/international grouping.
 */
export function formatCurrency(amount, currency = 'NOK', { compact = false, showSign = false } = {}) {
  const num = Number(amount) || 0;
  const sign = showSign && num > 0 ? '+' : '';

  if (compact && Math.abs(num) >= 1_000_000) {
    return `${sign}${(num / 1_000_000).toFixed(2)}M ${currency}`;
  }
  if (compact && Math.abs(num) >= 10_000) {
    return `${sign}${Math.round(num / 1_000).toLocaleString('en-US')}k ${currency}`;
  }

  const decimals = Math.abs(num) < 100 && num !== 0 && !Number.isInteger(num) ? 2 : 0;
  const formatted = num.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
  return `${sign}${formatted} ${currency}`;
}

export function formatPercent(pct, { showSign = true } = {}) {
  const num = Number(pct) || 0;
  const sign = showSign && num > 0 ? '+' : '';
  return `${sign}${num.toFixed(2)}%`;
}
