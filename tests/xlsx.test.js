import test from 'node:test';
import assert from 'node:assert/strict';
import { buildXlsx, crc32, parseCell, sheetName } from '../src/xlsx.js';

test('crc32 matches the standard check value', () => {
  assert.equal(crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('parseCell turns the app figures back into numbers', () => {
  assert.deepEqual(parseCell('1,234'), { v: 1234, fmt: 'int' });
  assert.deepEqual(parseCell('−5,000'), { v: -5000, fmt: 'int' });
  assert.deepEqual(parseCell('12.50'), { v: 12.5, fmt: 'dec' });
  assert.deepEqual(parseCell('22 %'), { v: 0.22, fmt: 'pct' });
  assert.deepEqual(parseCell('2,500 ✓'), { v: 2500, fmt: 'int' });
  assert.deepEqual(parseCell('300 kr'), { v: 300, fmt: 'plain' });
  assert.deepEqual(parseCell('2025'), { v: 2025, fmt: 'plain' });
  assert.deepEqual(parseCell('Renter (117)'), { v: 'Renter (117)' });
  assert.deepEqual(parseCell('1.11.2025'), { v: '1.11.2025' });
  assert.equal(parseCell('–'), null);
  assert.equal(parseCell('  '), null);
});

test('sheetName keeps names Excel accepts and unique', () => {
  const taken = new Set();
  assert.equal(sheetName('Faktisk / forventet', taken), 'Faktisk forventet');
  assert.equal(sheetName('Faktisk / forventet', taken), 'Faktisk forventet 2');
  assert.equal(sheetName('x'.repeat(40), new Set()).length, 31);
});

test('buildXlsx writes a zip with the workbook parts and the cells', () => {
  const bytes = buildXlsx([{ name: 'Årsrapport', rows: [{ cells: ['', '2025'], bold: true }, { cells: ['Indtægter', '1,000'] }, { cells: ['A & B'] }] }]);
  assert.deepEqual([...bytes.slice(0, 4)], [0x50, 0x4b, 0x03, 0x04]);
  const text = new TextDecoder().decode(bytes);
  for (const part of ['[Content_Types].xml', 'xl/workbook.xml', 'xl/styles.xml', 'xl/worksheets/sheet1.xml']) assert.ok(text.includes(part), part);
  assert.ok(text.includes('name="Årsrapport"'));
  assert.ok(text.includes('<c r="B2" s="1"><v>1000</v></c>'));
  assert.ok(text.includes('<c r="B1" s="5"><v>2025</v></c>'));
  assert.ok(text.includes('A &amp; B'));
});
