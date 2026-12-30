import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPositions,
  closeAt,
  askYearGain,
  depotShareIncome,
  shareTaxSteps,
  historySymbols,
  parseHistory,
  periodPnl,
  periodStart,
  rebaseSeries,
  pnlBreakdown,
  profitAfterTaxSeries,
  profitHistory,
  taxOnProfit,
  shareIncomeTax,
  shareIncomeUsed,
  dayChangeLabel,
  extendedPrice,
  fxToDkk,
  fxSymbol,
  mergeHoldings,
  parseQuote,
  quoteSymbols,
  valuePositions,
  yahooSymbol,
} from '../src/positions.js';

const close = (a, b, tol = 0.005) => assert.ok(Math.abs(a - b) <= tol, `${a} ≠ ${b}`);

const base = { owner: 'Janne', platform: 'Saxo Bank', account: 'Aktiesparekonto', account_type: 'ask', account_id: 'a1' };
const row = (r) => ({ ...base, currency: 'DKK', fees: null, fx_cost: null, ...r });

const rows = [
  row({ trade_date: '2026-01-02', type: 'deposit', amount: 50000 }),
  row({ trade_date: '2026-01-05', type: 'buy', security_name: 'NVIDIA Corp.', symbol: 'NVDA:xnas', isin: 'US1', quantity: 10, price: 100, price_currency: 'USD', amount: -6600, fees: 30, fx_cost: 20, asset_type: 'Stock' }),
  row({ trade_date: '2026-02-05', type: 'buy', security_name: 'NVIDIA Corp.', symbol: 'NVDA:xnas', isin: 'US1', quantity: 10, price: 120, price_currency: 'USD', amount: -7800, fees: 30, fx_cost: 20 }),
  // Sell half: average cost 14,400 / 20 = 720 a share, so 3,600 of cost goes with the 5 shares.
  row({ trade_date: '2026-03-05', type: 'sell', security_name: 'NVIDIA Corp.', symbol: 'NVDA:xnas', isin: 'US1', quantity: 5, price: 150, price_currency: 'USD', amount: 4900, fees: 25, fx_cost: 15 }),
  row({ trade_date: '2026-03-10', type: 'dividend', security_name: 'NVIDIA Corp.', symbol: 'NVDA:xnas', isin: 'US1', amount: 12 }),
  row({ trade_date: '2026-03-31', type: 'interest', amount: 1.5 }),
  row({ trade_date: '2026-04-01', type: 'other', amount: 8 }),
  // Shares moved in: no cash, cost = transfer price.
  row({ trade_date: '2026-04-02', type: 'transfer', security_name: 'Ørsted A/S', symbol: 'ORSTED:xcse', isin: 'DK1', quantity: 25, price: 169.48, price_currency: 'DKK', amount: 0 }),
  // Bought and sold out completely.
  row({ trade_date: '2026-04-03', type: 'buy', security_name: 'Tryg A/S', symbol: 'TRYG:xcse', isin: 'DK2', quantity: 10, price: 150, amount: -1510, fees: 10 }),
  row({ trade_date: '2026-05-03', type: 'sell', security_name: 'Tryg A/S', symbol: 'TRYG:xcse', isin: 'DK2', quantity: 10, price: 160, amount: 1590, fees: 10 }),
  row({ trade_date: '2026-06-01', type: 'withdrawal', amount: -1000 }),
];

test('yahooSymbol maps Saxo exchange codes', () => {
  assert.equal(yahooSymbol('NVDA:xnas'), 'NVDA');
  assert.equal(yahooSymbol('DSV:xcse'), 'DSV.CO');
  assert.equal(yahooSymbol('EMIM:xlon'), 'EMIM.L');
  assert.equal(yahooSymbol('SPFT:xetr'), 'SPFT.DE');
  assert.equal(yahooSymbol('WORLD:xswx'), 'WORLD.SW');
  assert.equal(yahooSymbol('8697:xtks'), '8697.T');
  assert.equal(yahooSymbol('DEMANT.CO'), 'DEMANT.CO');
  assert.equal(yahooSymbol('ABC:xzzz'), null);
  assert.equal(yahooSymbol(''), null);
});

test('buildPositions: average cost, realised gain, costs, cash', () => {
  const [acc] = buildPositions([...rows].reverse()); // order of the input doesn't matter
  assert.equal(acc.name, 'Aktiesparekonto');
  assert.equal(acc.type, 'ask');
  const nvda = acc.positions.find((p) => p.isin === 'US1');
  assert.equal(nvda.quantity, 15);
  close(nvda.cost, 14400 - 3600);
  close(nvda.avgCost, 720);
  close(nvda.realised, 4900 - 3600);
  close(nvda.dividends, 12);
  close(nvda.fees, 85);
  close(nvda.fxCost, 55);
  assert.equal(nvda.yahoo, 'NVDA');
  assert.equal(nvda.priceCurrency, 'USD');

  const orsted = acc.positions.find((p) => p.isin === 'DK1');
  assert.equal(orsted.quantity, 25);
  close(orsted.cost, 25 * 169.48);

  assert.equal(acc.closed.length, 1);
  close(acc.closed[0].realised, 80);
  close(acc.closed[0].realisedPct, (80 / 1510) * 100);
  assert.equal(nvda.realisedPct, null); // only partly sold

  close(acc.realised, 1300 + 80);
  close(acc.cash, 50000 - 6600 - 7800 + 4900 + 12 + 1.5 + 8 - 1510 + 1590 - 1000);
  close(acc.deposits, 49000);
  close(acc.dividends, 12);
  close(acc.interest, 1.5);
  close(acc.otherIncome, 8);
  close(acc.fees, 105);
  close(acc.fxCost, 55);
  assert.equal(acc.trades[0].trade_date, '2026-06-01'); // newest first
});

test('buildPositions keeps accounts apart', () => {
  const other = { ...base, account: 'Hovedkonto', account_type: 'depot', account_id: 'a2' };
  const accs = buildPositions([
    ...rows,
    { ...other, trade_date: '2026-01-05', type: 'buy', security_name: 'NVIDIA Corp.', symbol: 'NVDA:xnas', isin: 'US1', quantity: 3, amount: -2000 },
  ]);
  assert.equal(accs.length, 2);
  assert.equal(accs.find((a) => a.id === 'a2').positions[0].quantity, 3);
  assert.equal(accs.find((a) => a.id === 'a1').positions.find((p) => p.isin === 'US1').quantity, 15);
});

test('parseQuote turns pence into pounds', () => {
  const q = parseQuote({ chart: { result: [{ meta: { regularMarketPrice: 3739, chartPreviousClose: 3644, currency: 'GBp' } }] } });
  assert.equal(q.currency, 'GBP');
  close(q.price, 37.39);
  close(q.previousClose, 36.44);
  assert.equal(parseQuote({ chart: { result: [{ meta: {} }] } }), null);
});

test('valuePositions: live price × live currency less Saxo\'s 0.25% fee; missing price falls back to cost', () => {
  const accs = buildPositions(rows);
  assert.deepEqual(quoteSymbols(accs), ['NVDA', 'ORSTED.CO', 'USDDKK=X']);
  const quotes = {
    NVDA: { price: 140, previousClose: 130, currency: 'USD' },
    'USDDKK=X': { price: 7, previousClose: 7, currency: 'DKK' },
  };
  const [acc] = valuePositions(accs, quotes);
  const nvda = acc.positions.find((p) => p.isin === 'US1');
  close(nvda.value, 15 * 140 * 7 * 0.9975);
  close(nvda.gain, 15 * 140 * 7 * 0.9975 - 10800);
  close(nvda.dayChange, 15 * 10 * 7 * 0.9975);
  const orsted = acc.positions.find((p) => p.isin === 'DK1');
  assert.equal(orsted.stale, true);
  close(orsted.value, orsted.cost);
  assert.equal(acc.missing, 1);
  close(acc.total, acc.value + acc.cash);
});

test('mergeHoldings replaces typed-in holdings of accounts that have trades', () => {
  const valued = valuePositions(buildPositions(rows), {});
  const holdings = [
    { id: 'h1', platform: 'Saxo Bank', owner: 'Janne', name: 'NVIDIA', quantity: 1 },
    { id: 'h2', platform: 'Nordnet', owner: 'Christian', name: 'Other', quantity: 1 },
    { id: 'h3', platform: 'EquatePlus', owner: 'Joint', name: 'Demant', quantity: 1 },
  ];
  const merged = mergeHoldings(holdings, valued);
  assert.deepEqual(
    merged.filter((h) => !h.fromTrades).map((h) => h.id),
    ['h2', 'h3']
  );
  const fromTrades = merged.filter((h) => h.fromTrades);
  assert.equal(fromTrades.length, 2);
  assert.ok(fromTrades.every((h) => h.currency === 'DKK' && h.accountType === 'Aktiesparekonto'));
  assert.deepEqual(mergeHoldings(holdings, []), holdings);
});

test('employee-share accounts are not turned into holdings', () => {
  const demant = { owner: 'Joint', platform: 'EquatePlus', account: 'Demant', account_type: 'employee_shares', account_id: 'e1' };
  const valued = valuePositions(
    buildPositions([{ ...demant, trade_date: '2026-01-08', type: 'buy', security_name: 'Demant', symbol: 'DEMANT.CO', quantity: 30, amount: -9000 }]),
    {}
  );
  const holdings = [{ id: 'd', platform: 'EquatePlus', owner: 'Joint', name: 'Demant', quantity: 30 }];
  assert.deepEqual(mergeHoldings(holdings, valued), holdings);
  assert.equal(valued[0].total, valued[0].value); // its cash isn't counted
});

test('dayChangeLabel: Today, or Last trading day with its date', () => {
  const now = new Date(2026, 11, 5, 9, 14); // Saturday
  assert.deepEqual(dayChangeLabel(new Date(2026, 11, 5, 8, 0).getTime(), now), { label: 'Today', day: '' });
  const friday = dayChangeLabel(new Date(2026, 11, 4, 22, 0).getTime(), now);
  assert.equal(friday.label, 'Last trading day');
  assert.match(friday.day, /Fri.*4.*Dec/);
  assert.equal(dayChangeLabel(0, now).label, 'Today');
});

test('valuePositions keeps the newest quote time', () => {
  const quotes = {
    NVDA: { price: 140, previousClose: 130, currency: 'USD', time: 2000 },
    'ORSTED.CO': { price: 150, previousClose: 149, currency: 'DKK', time: 1000 },
    'USDDKK=X': { price: 7, previousClose: 7, currency: 'DKK', time: 3000 },
  };
  assert.equal(valuePositions(buildPositions(rows), quotes)[0].quoteTime, 2000);
});

test('fxToDkk: fee, and rates read the other way round for yen', () => {
  assert.equal(fxSymbol('USD'), 'USDDKK=X');
  assert.equal(fxSymbol('JPY'), 'DKKJPY=X');
  const quotes = { 'USDDKK=X': { price: 6.9018, previousClose: 6.8907 }, 'DKKJPY=X': { price: 23.273, previousClose: 23.4 } };
  close(fxToDkk('USD', quotes).rate, 6.9018, 1e-9);
  close(fxToDkk('USD', quotes, 0.0025).rate, 6.9018 * 0.9975, 1e-9);
  close(fxToDkk('JPY', quotes).rate, 1 / 23.273, 1e-9);
  close(fxToDkk('JPY', quotes).previous, 1 / 23.4, 1e-9);
  assert.deepEqual(fxToDkk('DKK', quotes, 0.0025), { rate: 1, previous: 1 });
  assert.equal(fxToDkk('CHF', quotes), null);
});

test('extendedPrice: the price at 17:00 New York time, after-hours included', () => {
  const end = 1796418000; // regular session end (16:00 New York)
  const times = [end - 600, end - 300, end, end + 1800, end + 3300, end + 3600, end + 7200];
  const closes = [139, 138.63, 138.29, 137.97, 137.05, 137.28, 133.63];
  const result = { meta: { currentTradingPeriod: { regular: { end } } }, timestamp: times, indicators: { quote: [{ close: closes }] } };
  const ext = extendedPrice(result);
  assert.equal(ext.price, 137.05);
  assert.equal(ext.time, (end + 3600) * 1000);
  // Before 17:00: the latest price so far.
  assert.equal(extendedPrice({ ...result, timestamp: times.slice(0, 4), indicators: { quote: [{ close: closes.slice(0, 4) }] } }).price, 137.97);
  assert.equal(extendedPrice({ meta: {} }), null);
  // parseQuote uses it only when asked.
  const payload = { chart: { result: [{ ...result, meta: { ...result.meta, regularMarketPrice: 138.81, chartPreviousClose: 150.57, currency: 'USD' } }] } };
  assert.equal(parseQuote(payload).price, 138.81);
  assert.equal(parseQuote(payload, { extended: true }).price, 137.05);
});

test('parseHistory: daily closes by exchange date, pence to pounds, latest price fills an empty last bar', () => {
  const day = (d) => Date.parse(`${d}T08:00:00Z`) / 1000;
  const h = parseHistory({
    chart: { result: [{
      meta: { currency: 'GBp', gmtoffset: 0, regularMarketPrice: 3739, regularMarketTime: day('2026-12-04') + 3600 },
      timestamp: [day('2026-12-02'), day('2026-12-03'), day('2026-12-04')],
      indicators: { quote: [{ close: [3769, 3830, null] }] },
    }] },
  });
  assert.equal(h.currency, 'GBP');
  assert.deepEqual(h.points.map((p) => p[0]), ['2026-12-02', '2026-12-03', '2026-12-04']);
  close(h.points[1][1], 38.3);
  close(h.points[2][1], 37.39);
  assert.equal(closeAt(h, '2026-12-01'), null);
  close(closeAt(h, '2026-12-03'), 38.3);
  close(closeAt(h, '2026-12-25'), 37.39); // carried forward over a weekend or holiday
});

test('profitHistory: value + cash − what was put in, realised as the gains are taken', () => {
  const hist = {
    NVDA: { currency: 'USD', points: [['2026-01-05', 100], ['2026-02-05', 120], ['2026-03-05', 150], ['2026-07-01', 160]] },
    'USDDKK=X': { currency: 'DKK', points: [['2026-01-01', 6.6]] },
    'ORSTED.CO': { currency: 'DKK', points: [['2026-04-01', 170]] },
    'TRYG.CO': { currency: 'DKK', points: [['2026-04-01', 150]] },
  };
  assert.deepEqual(historySymbols(rows), ['NVDA', 'ORSTED.CO', 'TRYG.CO', 'USDDKK=X']);
  const [acc] = profitHistory(rows, hist);
  assert.equal(acc.type, 'ask');
  const at = (d) => acc.points.find((p) => p.date === d);
  // First day: 50,000 in, 10 NVDA bought for 6,600 and worth 10 × 100 × 6.6 × 0.9975.
  close(at('2026-01-05').profit, 10 * 100 * 6.6 * 0.9975 - 6600);
  close(at('2026-01-05').realised, 0);
  // At the end everything is counted: profit = realised + unrealised.
  const last = acc.points[acc.points.length - 1];
  assert.equal(last.date, '2026-07-01');
  const unrealised = 15 * 160 * 6.6 * 0.9975 - 10800 + (25 * 170 - 25 * 169.48);
  close(last.realised, 1300 + 80 + 12 + 1.5 + 8);
  close(last.profit, last.realised + unrealised);
});

test('taxOnProfit and profitAfterTaxSeries', () => {
  close(taxOnProfit('ask', 1000), 170);
  close(taxOnProfit('ask', -1000), -170);
  close(taxOnProfit('depot', 1000, { threshold: 79400 }), 270);
  close(taxOnProfit('depot', 100000, { threshold: 79400 }), 79400 * 0.27 + 20600 * 0.42);
  close(taxOnProfit('depot', -1000, { threshold: 79400 }), -270);
  assert.equal(taxOnProfit('employee_shares', 1000), 0);
  const series = profitAfterTaxSeries(
    [
      { type: 'ask', points: [{ date: '2026-01-02', profit: 1000, realised: 0 }, { date: '2026-01-03', profit: 2000, realised: 500 }] },
      { type: 'depot', points: [{ date: '2026-01-03', profit: -1000, realised: 100 }] },
    ],
    { threshold: 79400 },
    { date: '2026-01-04', accounts: [{ type: 'ask', profit: 3000, realised: 500 }, { type: 'depot', profit: 1000, realised: 100 }] }
  );
  assert.deepEqual(series.map((p) => p.date), ['2026-01-02', '2026-01-03', '2026-01-04']);
  close(series[0].profit, 830);
  close(series[1].profit, 2000 * 0.83 - 1000 * 0.73);
  close(series[1].realised, 500 * 0.83 + 100 * 0.73);
  close(series[2].profit, 3000 * 0.83 + 1000 * 0.73);
});

test('pnlBreakdown: gross − fees − tax = net, currency fee if sold counted with the fees', () => {
  const quotes = {
    NVDA: { price: 140, previousClose: 130, currency: 'USD' },
    'ORSTED.CO': { price: 170, previousClose: 170, currency: 'DKK' },
    'USDDKK=X': { price: 7, previousClose: 7, currency: 'DKK' },
  };
  const valued = valuePositions(buildPositions(rows), quotes);
  const [acc] = valued;
  close(acc.fxExitFee, 15 * 140 * 7 * 0.0025);
  const b = pnlBreakdown(valued, { threshold: 79400 });
  const profit = acc.total - acc.deposits - acc.transfersIn;
  close(b.profit, profit);
  close(b.commission, 105 - 55);
  close(b.fxPaid, 55);
  close(b.fees, 105 + acc.fxExitFee);
  close(b.gross, profit + b.fees);
  close(b.tax, profit * 0.17); // aktiesparekonto
  close(b.gross - b.fees - b.tax, b.net);
});

test('periodStart and rebaseSeries: change since the start of a Yahoo period', () => {
  const today = new Date(2026, 11, 5);
  assert.equal(periodStart('1D', today), '2026-12-04');
  assert.equal(periodStart('1M', today), '2026-11-05');
  assert.equal(periodStart('YTD', today), '2025-12-31');
  assert.equal(periodStart('MAX', today), null);
  const series = [
    { date: '2026-11-03', profit: 100, realised: 0 },
    { date: '2026-11-06', profit: 300, realised: 50 },
    { date: '2026-12-05', profit: 250, realised: 80 },
  ];
  assert.deepEqual(rebaseSeries(series, null), series);
  assert.deepEqual(rebaseSeries(series, '2025-12-31'), series); // before the first trade: from zero
  const m = rebaseSeries(series, '2026-11-05');
  assert.deepEqual(m.map((p) => [p.date, p.profit, p.realised]), [['2026-11-03', 0, 0], ['2026-11-06', 200, 50], ['2026-12-05', 150, 80]]);
});

test('periodPnl: whole period equals pnlBreakdown; a period counts only its change and its fees', () => {
  const hist = {
    NVDA: { currency: 'USD', points: [['2026-01-05', 100], ['2026-02-05', 120], ['2026-03-05', 150], ['2026-07-01', 160]] },
    'USDDKK=X': { currency: 'DKK', points: [['2026-01-01', 7]] },
    'ORSTED.CO': { currency: 'DKK', points: [['2026-04-01', 170]] },
    'TRYG.CO': { currency: 'DKK', points: [['2026-04-01', 150]] },
  };
  const quotes = { NVDA: { price: 160, currency: 'USD' }, 'ORSTED.CO': { price: 170, currency: 'DKK' }, 'USDDKK=X': { price: 7, currency: 'DKK' } };
  const valued = valuePositions(buildPositions(rows), quotes);
  const tax = { threshold: 79400 };
  const live = pnlBreakdown(valued, tax);
  const history = profitHistory(rows, hist);
  const all = periodPnl({ history, live: live.accounts, rows, start: null, taxOptions: tax });
  for (const k of ['gross', 'fees', 'tax', 'net', 'profit']) close(all[k], live[k]);
  // From 30 June: nothing traded since, prices unchanged -> nothing happened.
  const quiet = periodPnl({ history, live: live.accounts, rows, start: '2026-07-01', taxOptions: tax });
  close(quiet.profit, 0);
  close(quiet.fees, 0);
  close(quiet.net, 0);
  // From 1 March: the sale on 5 March and later trades' fees count.
  const spring = periodPnl({ history, live: live.accounts, rows, start: '2026-03-01', taxOptions: tax });
  close(spring.commission + spring.fxPaid, 25 + 10 + 10);
  close(spring.gross - spring.fees - spring.tax, spring.net);
});

test('shareIncomeTax: 27% up to the limit, 42% above, a loss at 27%', () => {
  const opts = { threshold: 79400, lowPct: 27, highPct: 42 };
  close(shareIncomeTax(50000, opts), 13500);
  close(shareIncomeTax(157516, opts), 79400 * 0.27 + 78116 * 0.42);
  close(shareIncomeTax(-1000, opts), -270);
});

test('taxOnProfit: share income already used moves the profit into 42%', () => {
  const opts = { threshold: 79400, lowPct: 27, highPct: 42 };
  close(taxOnProfit('depot', 10000, opts), 2700);
  close(taxOnProfit('depot', 10000, { ...opts, used: 75000 }), 4400 * 0.27 + 5600 * 0.42);
  close(taxOnProfit('depot', 10000, { ...opts, used: 160880 }), 4200);
  close(taxOnProfit('depot', -3364, { ...opts, used: 160880 }), -3364 * 0.42);
  close(taxOnProfit('ask', 10000, { ...opts, used: 160880, askPct: 17 }), 1700);
});

test('shareIncomeUsed: the owner\'s entries in the same year up to the date', () => {
  const used = shareIncomeUsed([
    { owner: 'Janne', date: '2026-09-14', amount: 80960 },
    { owner: 'Janne', date: '2026-10-30', amount: '79920' },
    { owner: 'Janne', date: '2025-12-01', amount: 5000 },
    { owner: 'Christian', date: '2026-03-01', amount: 1000 },
  ]);
  assert.equal(used('Janne', '2026-09-13'), 0);
  assert.equal(used('Janne', '2026-09-14'), 80960);
  assert.equal(used('Janne', '2026-12-05'), 160880);
  assert.equal(used('Janne', '2025-12-31'), 5000);
  assert.equal(used('Christian', '2026-12-05'), 1000);
});

test('depotShareIncome: shares when sold, ETFs every year on their change, dividends', () => {
  const d = { owner: 'Janne', platform: 'Saxo Bank', account: 'Hovedkonto', account_type: 'depot', account_id: 'd1', currency: 'DKK', fees: null, fx_cost: null };
  const r = (x) => ({ ...d, ...x });
  const trades = [
    r({ trade_date: '2025-03-01', type: 'deposit', amount: 100000 }),
    r({ trade_date: '2025-03-02', type: 'buy', security_name: 'Novo', symbol: 'NOVO_B:xcse', isin: 'DK1', quantity: 10, price: 500, amount: -5000, asset_type: 'Stock' }),
    r({ trade_date: '2025-03-02', type: 'buy', security_name: 'World ETF', symbol: 'IWDA:xams', isin: 'IE1', quantity: 100, price: 100, amount: -10000, asset_type: 'Etf', price_currency: 'DKK' }),
    // 2026: half the stock sold at 600 (+500), 20 ETF units sold at 130, a dividend.
    r({ trade_date: '2026-02-01', type: 'sell', security_name: 'Novo', symbol: 'NOVO_B:xcse', isin: 'DK1', quantity: 5, price: 600, amount: 3000, asset_type: 'Stock' }),
    r({ trade_date: '2026-03-01', type: 'sell', security_name: 'World ETF', symbol: 'IWDA:xams', isin: 'IE1', quantity: 20, price: 130, amount: 2600, asset_type: 'Etf' }),
    r({ trade_date: '2026-04-01', type: 'dividend', security_name: 'Novo', symbol: 'NOVO_B:xcse', isin: 'DK1', amount: 40 }),
  ];
  const hist = {
    'NOVO-B.CO': { currency: 'DKK', points: [['2025-12-31', 550], ['2026-06-30', 700]] },
    'IWDA.AS': { currency: 'DKK', points: [['2025-12-31', 120], ['2026-06-30', 140]] },
  };
  const y = (year, today) => depotShareIncome(trades, year, { history: hist, today })[0];
  // 2025: no stock sold; ETF from 10,000 to 100 × 120 = +2,000.
  const a = y(2025, '2026-06-30');
  close(a.sold, 0);
  close(a.etfs, 2000);
  close(a.total, 2000);
  // 2026 so far: stock +500 (unrealised stock gain not taxed); ETF from 12,000 to 2,600 sold + 80 × 140 = +1,800.
  const b = y(2026, '2026-06-30');
  close(b.sold, 500);
  close(b.etfs, 2600 + 80 * 140 - 12000);
  close(b.dividends, 40);
  close(b.total, 500 + 1800 + 40);
  close(b.interest, 0);
  // Not depot rows: nothing.
  assert.deepEqual(depotShareIncome(rows, 2026, { history: hist }), []);
});

test('shareTaxSteps: 27% within the limit, 42% above, a loss at 27%', () => {
  const s = shareTaxSteps(100000, 79400);
  close(s.low, 79400 * 0.27);
  close(s.high, 20600 * 0.42);
  close(s.net, 100000 - s.tax);
  assert.deepEqual(shareTaxSteps(50000, 79400), { low: 13500, high: 0, tax: 13500, net: 36500 });
  close(shareTaxSteps(-1000, 79400).low, -270);
});

test('askYearGain: the change in value over the year, sold or not', () => {
  const a = { owner: 'Janne', platform: 'Saxo Bank', account: 'Aktiesparekonto', account_type: 'ask', account_id: 'k1', currency: 'DKK', fees: null, fx_cost: null };
  const r = (x) => ({ ...a, ...x });
  const trades = [
    r({ trade_date: '2025-03-01', type: 'deposit', amount: 20000 }),
    r({ trade_date: '2025-03-02', type: 'buy', security_name: 'Novo', symbol: 'NOVO_B:xcse', isin: 'DK1', quantity: 10, price: 500, amount: -5000, asset_type: 'Stock' }),
    r({ trade_date: '2026-02-01', type: 'deposit', amount: 5000 }),
    r({ trade_date: '2026-02-01', type: 'sell', security_name: 'Novo', symbol: 'NOVO_B:xcse', isin: 'DK1', quantity: 5, price: 600, amount: 3000, asset_type: 'Stock' }),
  ];
  const hist = { 'NOVO_B.CO': { currency: 'DKK', points: [['2025-12-31', 550], ['2026-06-30', 700]] } };
  // 2025: 5,000 → 5,500. 2026 so far: from 5,500 to 3,000 sold + 5 × 700 = +1,000; the deposit is no gain.
  close(askYearGain(trades, 2025, { history: hist, today: '2026-06-30' })[0].gain, 500);
  close(askYearGain(trades, 2026, { history: hist, today: '2026-06-30' })[0].gain, 1000);
});
