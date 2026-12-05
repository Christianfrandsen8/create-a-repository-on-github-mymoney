import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildPositions,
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
