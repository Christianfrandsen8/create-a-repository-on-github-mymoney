import { test } from 'node:test';
import assert from 'node:assert/strict';
import { comingQuarters, lastQuarterEnd, qubeBook, qubeClasses, qubeReportDue, qubeToReport, qubeHistory, qubeLoan, qubeQuarters, qubeSummary, qubeYearGain } from '../src/qubeFund.js';
import { qubeVsAsk } from '../src/qubeAsk.js';
import { renderQubeView } from '../src/qubeFundView.js';
import { byPlatform, overallReturn, qubeRows } from '../src/combinedView.js';
import { formueRows, investmentsByOwner } from '../src/householdViews.js';
import { liquidationTax, qubeTax, qubeTaxYear } from '../src/taxes.js';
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
  assert.deepEqual(qubeBook(undefined), { reported: [], purchases: [], values: [], repaid: [] });
  assert.equal(qubeSummary(qubeBook({}), '2027-01-01').value, 0);
});

test('value = the latest typed in plus later purchases at cost', () => {
  assert.equal(qubeSummary(book, '2027-02-01').value, 210000);
  const s = qubeSummary(book, '2027-05-01');
  assert.equal(s.value, 33000 * 6.8 + 140000);
  assert.equal(s.paidKr, 350000);
  assert.equal(s.gain, 14400);
  assert.equal(s.gainUsd, 3000);
  assert.deepEqual(s.paid, { Janne: 105000, Christian: 245000 });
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

test('All investments: the whole fund for both, half for one person', () => {
  const rows = qubeRows(household, 'ALL', 'DKK', '2027-05-01');
  assert.equal(byPlatform(rows)[0].platform, 'Qube');
  assert.equal(overallReturn({ rows }).total, 14400);
  assert.equal(qubeRows(household, 'Janne', 'DKK', '2027-05-01')[0].value, rows[0].value / 2);
  assert.deepEqual(qubeRows({}, 'ALL'), []);
});

test('Formue: joint, less tax on the gain of the year', () => {
  const past = { qubeFund: { purchases: [{ id: 'a', date: '2020-01-02', usd: 100, rate: 7, payer: 'Both' }], values: [] } };
  assert.equal(investmentsByOwner({ holdings: [], household: past }).Joint, 700);
  assert.ok(liquidationTax({ holdings: [], household }, { today: '2027-05-01' }).Joint > 0);
  assert.equal(liquidationTax({ holdings: [], household: {} }, { today: '2027-05-01' }).Joint, 0);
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

test('the loan note: half of what Christian paid, less what Janne paid back, simple interest by the day', () => {
  const b = qubeBook({ qubeFund: { ...household.qubeFund, repaid: [{ id: 'r', date: '2027-05-20', kr: 20000, note: 'Afdrag' }] } });
  assert.equal(qubeLoan(b, 6, '2027-04-20').owed, 70000);
  const l = qubeLoan(b, 6, '2027-06-19');
  assert.deepEqual(l.rows.map((r) => [r.kind, r.kr]), [['purchase', 70000], ['repaid', -20000]]);
  assert.equal(l.principal, 50000);
  assert.ok(Math.abs(l.interest - ((70000 * 60 - 20000 * 30) * 6) / 36500) < 0.01);
  const hers = qubeBook({ qubeFund: { purchases: [{ id: 'a', date: '2027-02-01', usd: 100, rate: 7, payer: 'Janne' }] } });
  assert.equal(qubeLoan(hers, 6, '2027-02-01').owed, -350);
});

test("the fund's tax per year: earlier years apart from this year's, a loss negative", () => {
  const at = (usd, date) => ({ household: { qubeFund: { purchases: [{ id: 'a', date: '2026-02-01', usd: 10000, rate: 7, payer: 'Both' }], values: [{ id: 'v', date, usd, rate: 7 }] } } });
  const t = qubeTax(at(11000, '2026-12-31'), '2027-03-01');
  assert.equal(t.years[0].year, 2026);
  assert.ok(t.years[0].kr > 0);
  const b = qubeBook(at(11000, '2026-12-31').household);
  assert.equal(qubeLoan(b, 6, '2026-12-31', t.years).owed, t.years[0].kr / 2);
  assert.equal(Math.round(t.now), 0);
  assert.ok(qubeTax(at(9000, '2026-12-31'), '2026-12-31').now < 0);
});

test('Formue: the loan note moves money between them, not the total', () => {
  const f = formueRows({}, { Joint: 700 }, [], {}, [], {}, 100);
  assert.deepEqual([f.Total.total - f.Janne.total - f.Christian.total, f.Christian.total - f.Janne.total], [0, 200]);
});

test('Skat is told about a purchase from March the year after, until it is marked as done', () => {
  assert.equal(qubeToReport(book, '2027-12-31'), null);
  assert.equal(qubeToReport(book, '2028-03-14'), null);
  assert.deepEqual(qubeToReport(book, '2028-03-15'), { year: 2027, deadline: '2028-07-01' });
  const task = (h, day) => overviewTasks({ holdings: [], household: h }, day).find((t) => t.id === 'q4u-skat');
  assert.equal(task(household, '2028-04-01').label, 'Oplys Qube-købet i 2027 til Skat senest 1.7');
  assert.equal(task(household, '2028-07-02').overdue, true);
  const store = new PortfolioStore();
  store.getHousehold().qubeFund = household.qubeFund;
  store.markQubeReported(2027);
  assert.equal(task(store.getHousehold(), '2028-04-01'), undefined);
});

test('return per quarter in USD: money put in counts for the days it was in, a missing quarter is joined', () => {
  const parts = (a, b) => ({ torusM: a, daoC: b });
  const q = (values, purchases = []) =>
    qubeQuarters(qubeBook({ qubeFund: { purchases: [{ id: 'p', date: '2027-02-01', usd: 100, rate: 7, parts: parts(60, 40) }, ...purchases], values: values.map((v, i) => ({ id: `v${i}`, rate: 7, ...v })) } }), '2028-12-31');
  const q1 = { date: '2027-03-31', usd: 110, parts: parts(72, 38) };
  const q2 = { date: '2027-06-30', usd: 99, parts: parts(72, 27) };
  const two = q([q1, q2]);
  assert.deepEqual(two.map((r) => [r.label, r.year, Math.round(r.returnPct)]), [['Q1', '2027', 10], ['Q2', '2027', -10]]);
  assert.deepEqual(two.map((r) => Math.round(r.classes.torusM)), [20, 0]);
  assert.equal(Math.round(two[0].classes.daoC), -5);
  assert.deepEqual(q([q2]).map((r) => r.label), ['Q1–Q2']);
  // Bought on the quarter's last day: in the value, not in the return.
  assert.equal(Math.round(q([q1, { ...q2, usd: 199 }], [{ id: 'n', date: '2027-06-30', usd: 100, rate: 7, parts: {} }])[1].returnPct), -10);
  // A value in the middle of a quarter is no quarterly report; a class left out of a report has no figure.
  assert.deepEqual(q([{ ...q1, date: '2027-05-10' }]), []);
  assert.equal(q([{ ...q1, parts: { torusM: 72 } }])[0].classes.daoC, null);
});

test('Tax tab: the plan at +20% for 2027 until a purchase is typed in, then the real gain', () => {
  const plan = qubeTaxYear({ investPlan: {}, household: {} }, 2027, '2026-12-27');
  assert.equal(plan.planned, true);
  assert.equal(Math.round(plan.gain), 38505);
  assert.equal(qubeTaxYear({ investPlan: {}, household: {} }, 2026, '2026-12-27'), null);
  const real = qubeTaxYear({ investPlan: {}, household }, 2027, '2028-02-01');
  assert.equal(real.planned, false);
  assert.equal(Math.round(real.gain), 14400);
  assert.equal(qubeTaxYear({ investPlan: {}, household }, 2026, '2028-02-01'), null);
});

test('the coming quarters stand empty until their report', () => {
  assert.deepEqual(comingQuarters([], '2027-02-01', 4).map((q) => `${q.label} ${q.year}`), ['Q1 2027', 'Q2 2027', 'Q3 2027', 'Q4 2027']);
  assert.deepEqual(comingQuarters([{ date: '2027-09-30' }], null, 2).map((q) => `${q.label} ${q.year} ${q.returnPct}`), ['Q4 2027 null', 'Q1 2028 null']);
  assert.deepEqual(comingQuarters([], null, 4), []);
  const page = (household, day) => {
    const el = {};
    renderQubeView(el, { household, investPlan: {} }, day);
    return el.innerHTML;
  };
  const before = page({}, '2026-12-27');
  assert.match(before, /Per quarter[\s\S]*first report Q1 2027/);
  assert.match(before, /Qube or aktiesparekonto/);
  assert.match(page(household, '2028-07-01'), /Per quarter/);
});

test('Qube or aktiesparekonto: the break-even after tax, at Christian’s rate on top of what is in the fund', () => {
  const rates = { interest: 163590, pct: 24.3, extraPct: 8, extraLimit: 50000 };
  const r = qubeVsAsk({ qubePct: 20, askPct: 15, inFund: 210027 }, rates);
  assert.equal(r.breakEven.toFixed(2), '18.24');
  assert.deepEqual([Math.round(r.qube), Math.round(r.ask), r.pct.toFixed(1)], [15140, 12450, '24.3']);
  assert.equal(qubeVsAsk({ qubePct: 0, askPct: 0 }, rates).breakEven, 0);
  // So much in the fund that the gain passes the interest: positive kapitalindkomst, a higher rate.
  assert.equal(qubeVsAsk({ qubePct: 20, askPct: 15, inFund: 900000 }, rates).pct.toFixed(0), '37');
});
