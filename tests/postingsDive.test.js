import test from 'node:test';
import assert from 'node:assert/strict';
import { asSpending, monthBars, postingsList, sumByMonth } from '../src/postingsDive.js';

test('sumByMonth: kr per month for the months given', () => {
  const list = [{ dato: '2026-01-05', kr: 10 }, { dato: '2026-01-20', kr: 5 }, { dato: '2025-12-31', kr: 99 }];
  assert.deepEqual(sumByMonth(list, ['2026-01', '2026-02']), [{ month: '2026-01', kr: 15 }, { month: '2026-02', kr: 0 }]);
});

test('monthBars: a bar per month, the budget dashed, over budget red', () => {
  const html = monthBars([{ month: '2026-01', kr: 100 }, { month: '2026-02', kr: 300 }], { budget: 200 });
  assert.equal((html.match(/sc-tx-col/g) || []).length, 2);
  assert.equal((html.match(/sc-tx-budget/g) || []).length, 2);
  assert.equal((html.match(/class="over"/g) || []).length, 1);
  // Per bar budget, and income (more is not bad).
  const rent = monthBars([{ month: '2026-01', kr: 300, budget: 200 }, { month: '2026-02', kr: 200, budget: 0 }], { overIsBad: false });
  assert.equal((rent.match(/sc-tx-budget/g) || []).length, 1);
  assert.doesNotMatch(rent, /class="over"/);
  assert.equal(monthBars([]), '');
});

test('postingsList: postings, count and sum; bank postings as spending', () => {
  const list = asSpending([{ dato: '2026-03-02', tekst: 'Telia', beloeb: -199 }, { dato: '2026-02-02', tekst: 'Fælles', beloeb: -50, paidBy: 'Janne' }]);
  assert.deepEqual(list.map((x) => x.kr), [199, 50]);
  const html = postingsList(list);
  assert.match(html, /2\.3\.26/);
  assert.match(html, /<small>½<\/small>/);
  assert.match(html, /2 posteringer/);
  assert.match(html, /249/);
  assert.equal(postingsList([]), '');
});

test('postingsList: a posting with a dropdown taps open to it', () => {
  const html = postingsList([{ dato: '2026-03-02', tekst: 'A', kr: 1, edit: '<select data-x></select>' }, { dato: '2026-03-01', tekst: 'B', kr: 2 }]);
  assert.equal((html.match(/sc-tx-editable/g) || []).length, 1);
  assert.match(html, /<div class="sc-tx-edit"><select data-x><\/select><\/div>/);
});
