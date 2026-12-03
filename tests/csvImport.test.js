import test from 'node:test';
import assert from 'node:assert/strict';
import {
  decodeCsvBytes,
  detectSource,
  guessKind,
  guessMapping,
  mapHoldingRow,
  mapTransactionRow,
  normalizeType,
  parseDate,
  parseNumber,
  readCsv,
  withRowHashes,
} from '../src/csvImport.js';

const NORDNET_DK = [
  'Id\tBogføringsdag\tHandelsdag\tValørdag\tDepot\tTransaktionstype\tVærdipapirer\tISIN\tAntal\tKurs\tRente\tSamlede afgifter\tValuta\tBeløb\tValuta\tIndkøbsværdi\tValuta\tResultat\tValuta\tTotalt antal\tSaldo\tVekslingskurs\tTransaktionstekst',
  '123456789\t2026-03-02\t2026-02-27\t2026-03-03\t12345678\tKØBT\tNovo Nordisk B\tDK0062498333\t10\t712,40\t\t29\tDKK\t-7 153,00\tDKK\t7 153\tDKK\t\t\t10\t2 847,00\t\t',
  '123456790\t2026-03-20\t2026-03-20\t2026-03-20\t12345678\tUDBYTTE\tNovo Nordisk B\tDK0062498333\t10\t3,50\t\t\tDKK\t35,00\tDKK\t\t\t\t\t10\t2 882,00\t\tUdbytte 3,50 DKK/stk',
  '123456791\t2026-03-20\t2026-03-20\t2026-03-20\t12345678\tUDBYTTESKAT\tNovo Nordisk B\tDK0062498333\t\t\t\t\tDKK\t-9,45\tDKK\t\t\t\t\t\t2 872,55\t\t',
  '123456792\t2026-04-01\t2026-04-01\t2026-04-01\t12345678\tINDBETALING\t\t\t\t\t\t\tDKK\t5 000,00\tDKK\t\t\t\t\t\t7 872,55\t\t',
].join('\r\n');

function utf16le(text) {
  const buf = Buffer.alloc(2 + text.length * 2);
  buf[0] = 0xff;
  buf[1] = 0xfe;
  buf.write(text, 2, 'utf16le');
  return new Uint8Array(buf);
}

test('parseNumber handles Nordic, English and accounting formats', () => {
  assert.equal(parseNumber('1 234,56'), 1234.56);
  assert.equal(parseNumber('1.234,56'), 1234.56);
  assert.equal(parseNumber('1,234.56'), 1234.56);
  assert.equal(parseNumber('-7 153,00'), -7153);
  assert.equal(parseNumber('712,40'), 712.4);
  assert.equal(parseNumber('(3.50)'), -3.5);
  assert.equal(parseNumber('1 000'), 1000);
  assert.equal(parseNumber('12 %'), 12);
  assert.equal(parseNumber(''), null);
  assert.equal(parseNumber('-'), null);
});

test('parseDate handles ISO and European dates and rejects invalid ones', () => {
  assert.equal(parseDate('2026-03-02'), '2026-03-02');
  assert.equal(parseDate('02-03-2026'), '2026-03-02');
  assert.equal(parseDate('2.3.2026'), '2026-03-02');
  assert.equal(parseDate('31/12/26'), '2026-12-31');
  assert.equal(parseDate('2026-02-30'), null);
  assert.equal(parseDate(''), null);
});

test('decodes a UTF-16 Nordnet export and maps it to transactions', async () => {
  const text = decodeCsvBytes(utf16le(NORDNET_DK));
  const parsed = readCsv(text);
  assert.equal(parsed.delimiter, '\t');
  assert.equal(parsed.rows.length, 4);
  assert.deepEqual(detectSource(parsed.headers), {
    platform: 'Nordnet',
    kind: 'transactions',
    label: 'Nordnet transactions export',
  });
  assert.equal(guessKind(parsed.headers), 'transactions');

  const mapping = guessMapping(parsed.headers, 'transactions');
  assert.equal(mapping.trade_date, 'Handelsdag');
  assert.equal(mapping.settle_date, 'Valørdag');
  assert.equal(mapping.amount, 'Beløb');
  assert.equal(mapping.currency, 'Valuta (2)', 'the currency column right after the amount');
  assert.equal(mapping.security_name, 'Værdipapirer');

  const txs = parsed.rows.map((r) => mapTransactionRow(r, mapping, { platform: 'Nordnet', owner: 'Joint' }));
  assert.deepEqual(
    txs.map((t) => [t.type, t.trade_date, t.amount, t.quantity, t.price, t.fees]),
    [
      ['buy', '2026-02-27', -7153, 10, 712.4, 29],
      ['dividend', '2026-03-20', 35, 10, 3.5, null],
      ['tax', '2026-03-20', -9.45, null, null, null],
      ['deposit', '2026-04-01', 5000, null, null, null],
    ]
  );
  assert.equal(txs[0].isin, 'DK0062498333');
  assert.equal(txs[0].currency, 'DKK');
  assert.equal(txs[0].external_id, '123456789');
  assert.equal(txs[0].raw.Transaktionstype, 'KØBT');

  const hashed = await withRowHashes(txs);
  assert.equal(new Set(hashed.map((t) => t.row_hash)).size, 4);
  const again = await withRowHashes(txs);
  assert.deepEqual(again.map((t) => t.row_hash), hashed.map((t) => t.row_hash), 're-import gives the same hashes');
});

test('identical rows within one file still get distinct hashes', async () => {
  const tx = { platform: 'Bank', raw: { Date: '2026-01-01', Amount: '100' } };
  const [a, b] = await withRowHashes([tx, { ...tx }]);
  assert.notEqual(a.row_hash, b.row_hash);
});

test('reads quoted comma CSV from another broker with a guessed mapping', () => {
  const csv = 'Date,Action,Symbol,Description,Quantity,Price,Fees,Amount,Currency\n' +
    '03/15/2026,Buy,AAPL,"Apple Inc, common",5,"1,201.50",1.00,-6008.50,USD\n' +
    '2026-03-16,Sell,MSFT,Microsoft,-2,400.00,1.00,799.00,USD\n';
  const parsed = readCsv(csv);
  assert.equal(parsed.delimiter, ',');
  const mapping = guessMapping(parsed.headers, 'transactions');
  const [buy, sell] = parsed.rows.map((r) => mapTransactionRow(r, mapping, { platform: 'IBKR' }));
  assert.equal(buy.trade_date, '2026-03-15', 'month > 12 swaps to US order');
  assert.equal(buy.price, 1201.5);
  assert.equal(buy.type, 'buy');
  assert.equal(buy.symbol, 'AAPL');
  assert.equal(sell.type, 'sell');
  assert.equal(sell.amount, 799);
});

test("MyMoney's own holdings CSV is recognised and maps back to holdings", () => {
  const csv = 'Name,Ticker,Platform,AccountType,AssetType,Owner,Quantity,AvgCost,CurrentPrice,Currency,DailyChangePct,Notes\n' +
    'Vanguard All-World,VWCE,Nordnet,ASK,ETFs,Joint,12,98.5,110.2,EUR,0.4,\n';
  const parsed = readCsv(csv);
  assert.equal(detectSource(parsed.headers).kind, 'holdings');
  assert.equal(guessKind(parsed.headers), 'holdings');
  const h = mapHoldingRow(parsed.rows[0], guessMapping(parsed.headers, 'holdings'), { platform: 'Other' });
  assert.deepEqual(
    [h.name, h.ticker, h.platform, h.owner, h.quantity, h.avgCost, h.currentPrice, h.currency, h.assetType],
    ['Vanguard All-World', 'VWCE', 'Nordnet', 'Joint', 12, 98.5, 110.2, 'EUR', 'ETFs']
  );
});

test('normalizeType covers Swedish and Norwegian Nordnet types', () => {
  assert.equal(normalizeType('KÖPT'), 'buy');
  assert.equal(normalizeType('SÅLT'), 'sell');
  assert.equal(normalizeType('KJØPT'), 'buy');
  assert.equal(normalizeType('UTDELNING'), 'dividend');
  assert.equal(normalizeType('KUPONGSKATT'), 'tax');
  assert.equal(normalizeType('INSÄTTNING'), 'deposit');
  assert.equal(normalizeType('UTTAG'), 'withdrawal');
  assert.equal(normalizeType('Something else'), 'other');
});
