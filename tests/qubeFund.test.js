import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lastQuarterEnd, qubeBook, qubeClasses, qubeReportDue, qubeHistory, qubeSummary, qubeYearGain } from '../src/qubeFund.js';
import { byPlatform, overallReturn, qubeRows } from '../src/combinedView.js';
import { formueRows, investmentsByOwner } from '../src/householdViews.js';
import { liquidationTax } from '../src/taxes.js';
import { overviewTasks } from '../src/sharedCostsView.js';
import { PortfolioStore } from '../src/store.js';

const household = {
  qubeFund: {
    purchases: [
      { id: 'b', date: '2027-04-20', usd: 20000, rate: 7, payer: 'Christian' },
      { id: 'a', date: '2027-01-15', usd: 30000, rate: 7, payer: 'Both' },
      { id: 'x', date: '', usd: 5, rate: 7 },
    ],
    values: [{ id: 'v', date: '2027-03-31', usd: 33000, rate: 6.8 }],
  },
};
const book = qubeBook(household);

test('rows are cleaned and sorted; nothing saved = empty', () => {
  assert.deepEqual(book.purchases.map((p) => p.id), ['a', 'b']);
  assert.deepEqual(qubeBook(undefined), { purchases: [], values: [], repaid: [] });
  assert.equal(qubeSummary(qubeBook({}), '2027-01-01').value, 0);
});

test('value = the latest typed in plus later purchases at cost; Christian owes Janne what she paid', () => {
  assert.equal(qubeSummary(book, '2027-02-01').value, 210000);
  const s = qubeSummary(book, '2027-05-01');
  assert.equal(s.value, 33000 * 6.8 + 140000);
  assert.equal(s.paidKr, 350000);
  assert.equal(s.gain, 14400);
  assert.equal(s.gainUsd, 3000);
  assert.deepEqual(s.paid, { Janne: 105000, Christian: 245000 });
  assert.equal(s.owes, 105000);
  const back = qubeBook({ qubeFund: { ...household.qubeFund, repaid: [{ id: 'r', date: '2027-04-30', kr: 5000 }] } });
  assert.equal(qubeSummary(back, '2027-05-01').owes, 100000);
  assert.equal(qubeSummary(back, '2027-04-29').owes, 105000);
});

test('a value of 0 counts, and the history has both lines', () => {
  const gone = qubeBook({ qubeFund: { ...household.qubeFund, values: [{ id: 'z', date: '2027-04-30', usd: 0, rate: 7 }] } });
  assert.equal(qubeSummary(gone, '2027-05-01').value, 0);
  assert.deepEqual(qubeHistory(book, '2027-05-01').map((p) => [p.date, Math.round(p.paid)]), [['2027-01-15', 210000], ['2027-03-31', 210000], ['2027-04-20', 350000]]);
});

test("the year's gain leaves the purchases and last year's value out", () => {
  assert.equal(Math.round(qubeYearGain(book, '2027-12-31')), 14400);
  assert.equal(Math.round(qubeYearGain(book, '2028-02-01')), 0);
});

test('All investments: the whole fund for both and Christian, nothing for Janne', () => {
  const rows = qubeRows(household, 'ALL', 'DKK', '2027-05-01');
  assert.equal(byPlatform(rows)[0].platform, 'Qube');
  assert.equal(overallReturn({ rows }).total, 14400);
  assert.equal(qubeRows(household, 'Christian', 'DKK', '2027-05-01')[0].value, rows[0].value);
  assert.deepEqual(qubeRows(household, 'Janne', 'DKK', '2027-05-01'), []);
  assert.deepEqual(qubeRows({}, 'ALL'), []);
});

test("Formue: Christian's, less tax on the gain of the year", () => {
  const past = { qubeFund: { purchases: [{ id: 'a', date: '2020-01-02', usd: 100, rate: 7, payer: 'Both' }], values: [] } };
  assert.equal(investmentsByOwner({ holdings: [], household: past }).Christian, 700);
  assert.ok(liquidationTax({ holdings: [], household }, { today: '2027-05-01' }).Christian > 0);
  const f = formueRows({}, { Christian: 700 }, [], {}, [], {}, 350);
  const none = formueRows({}, { Christian: 700 });
  assert.deepEqual(['Total', 'Janne', 'Christian'].map((c) => f[c].total - none[c].total), [0, 350, -350]);
  assert.equal(liquidationTax({ holdings: [], household: {} }, { today: '2027-05-01' }).Christian, 0);
});

test('the store adds and deletes rows', () => {
  const store = new PortfolioStore();
  store.addQubeRow('purchases', { date: '2027-01-15', usd: 1, rate: 7, payer: 'Both' });
  const [row] = store.getHousehold().qubeFund.purchases;
  assert.equal(row.usd, 1);
  store.deleteQubeRow('purchases', row.id);
  assert.equal(store.getHousehold().qubeFund.purchases.length, 0);
});

test('per class: the latest report plus what was bought after it', () => {
  const b = qubeBook({
    qubeFund: {
      purchases: [
        { id: 'a', date: '2027-02-01', usd: 13500, rate: 7, payer: 'Both', parts: { torusM: 9000, daoC: 4500 } },
        { id: 'b', date: '2027-05-01', usd: 1000, rate: 7, payer: 'Both', parts: { torusM: 1000 } },
      ],
      values: [{ id: 'v', date: '2027-03-31', usd: 13950, rate: 7, parts: { torusM: 9900, daoC: 4050 } }],
    },
  });
  assert.deepEqual(qubeClasses(b, '2027-06-01').map((c) => [c.id, c.paid, c.value, c.returnPct]), [['torusM', 10000, 10900, 9], ['daoC', 4500, 4050, -10]]);
});

test("a quarter's report is due from the month after next until it is typed in", () => {
  const b = qubeBook({ qubeFund: { purchases: [{ id: 'a', date: '2027-02-01', usd: 1, rate: 7 }], values: [] } });
  assert.equal(lastQuarterEnd('2027-01-05'), '2026-12-31');
  assert.equal(qubeReportDue(b, '2027-04-20'), '');
  assert.equal(qubeReportDue(b, '2027-05-01'), '2027-03-31');
  assert.equal(qubeReportDue(qubeBook(household), '2027-05-01'), '');
  assert.equal(qubeReportDue(qubeBook({}), '2027-05-01'), '');
});

test('Opgaver: the deadlines until the first purchase', () => {
  const ids = (h, day) => overviewTasks({ investPlan: {}, holdings: [], household: h }, day).map((t) => t.id);
  assert.ok(ids({}, '2027-01-05').includes('q4u'));
  assert.ok(!ids(household, '2027-01-05').includes('q4u'));
  assert.ok(!ids({}, '2027-02-20').includes('q4u'));
});
