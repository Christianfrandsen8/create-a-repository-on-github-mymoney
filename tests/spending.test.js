import test from 'node:test';
import assert from 'node:assert/strict';
import {
  accountInfo,
  averageMonths,
  classify,
  coverageRanges,
  guessCategory,
  matchTransfers,
  monthSummary,
  monthsCovered,
  plannedMonth,
} from '../src/spending.js';

// Made-up accounts and amounts.
const row = (konto_nummer, konto_navn, dato, tekst, beloeb, extra = {}) => ({ konto_nummer, konto_navn, dato, tekst, beloeb, noegle: `${dato}|${tekst}|${beloeb}`, ...extra });
const saved = { 'A-1': { owner: 'Janne', role: 'salary' }, 'C-1': { owner: 'Christian', role: 'salary' } };
const rows = [
  row('A-1', 'Lønkonto', '2026-11-01', 'LØN FIRMA A', 30000),
  row('C-1', 'Lønkonto', '2026-11-01', 'LØN FIRMA B', 40000),
  row('A-1', 'Lønkonto', '2026-11-02', 'Overførsel budget', -20000),
  row('C-1', 'Lønkonto', '2026-11-02', 'Overførsel budget', -22000),
  row('J-1', 'Fælles budgetkonto', '2026-11-02', 'Fra Janne', 20000),
  row('J-1', 'Fælles budgetkonto', '2026-11-03', 'Fra Christian', 22000),
  row('J-1', 'Fælles budgetkonto', '2026-11-05', 'JYSKE REALKREDIT', -30000, { hovedkategori: 'Bolig' }),
  row('J-1', 'Fælles budgetkonto', '2026-11-06', 'TRYG FORSIKRING', -1000),
  row('J-1', 'Fælles budgetkonto', '2026-11-07', 'NETTO', -4000),
  row('A-1', 'Lønkonto', '2026-11-10', 'FRISØR', -500),
  row('C-1', 'Lønkonto', '2026-11-11', 'SAXO BANK', -5000),
  row('C-1', 'Lønkonto', '2026-11-12', 'DSB', -300),
];

test('accountInfo guesses joint accounts and roles from the name', () => {
  assert.deepEqual(accountInfo('1', 'Fælles Madkonto'), { nr: '1', name: 'Fælles Madkonto', owner: 'Joint', role: 'food', known: true });
  assert.equal(accountInfo('2', 'Lønkonto').known, false);
  assert.equal(accountInfo('2', 'Lønkonto', { 2: { owner: 'Janne' } }).owner, 'Janne');
});

test('matchTransfers pairs money moved between our accounts within 3 days', () => {
  const pairs = matchTransfers(rows);
  assert.equal(pairs.size, 4);
  assert.equal(pairs.get('A-1|2026-11-02|Overførsel budget|-20000'), 'J-1|2026-11-02|Fra Janne|20000');
});

test('guessCategory uses Jyske categories, text and the account', () => {
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Something', hovedkategori: 'Bolig' }), 'housing');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'JYSKE REALKREDIT' }), 'loan');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Q8 SERVICE - 8017' }), 'car');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Bilforsikring Tryg' }), 'car');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'DSB APP' }), 'transport');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Dansk Boldspil Union' }), 'sports');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'MobilePay Bødekasse ØIF' }), 'sports');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'VD 00582 NORMAL KBH.' }), 'beauty');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'VD 00570 Boozt' }), 'clothes');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'SUGO APS' }, { role: 'salary' }), 'private');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'REMA 1000' }), 'food');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'UNKNOWN SHOP' }, { role: 'budget' }), 'other');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'NETFLIX' }), 'subscriptions');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'SYGEFORSIKRINGEN DANMARK' }), 'insurance');
  assert.equal(guessCategory({ beloeb: 10, tekst: 'Refund' }), 'income');
});

test('monthSummary gives what each person and the household could put aside', () => {
  const items = classify(rows, saved);
  const s = monthSummary(items, '2026-11');
  assert.equal(s.total.income, 70000);
  assert.equal(s.total.spent, 35800);
  assert.equal(s.total.invested, 5000);
  assert.equal(s.total.left, 34200);
  assert.equal(s.total.spend.loan, 30000);
  assert.equal(s.total.spend.food, 4000);
  // Joint costs (35,000) split 50/50.
  assert.equal(s.split.Janne.left, 30000 - 500 - 17500);
  assert.equal(s.split.Christian.left, 40000 - 300 - 17500);
  assert.equal(s.split.Janne.toJoint, 20000);
  assert.equal(s.split.Janne.left + s.split.Christian.left, s.total.left);
});

test('a posting moved by hand keeps its new category', () => {
  const items = classify(rows, saved, { 'C-1|2026-11-12|DSB|-300': 'private' });
  assert.equal(monthSummary(items, '2026-11').total.spend.private, 300);
});

test('monthsCovered marks months that every account covers in full', () => {
  const ranges = coverageRanges([
    { konti: ['A-1', 'J-1'], fra: '2026-09-15', til: '2026-11-30' },
    { konti: ['C-1'], fra: '2026-11-01', til: '2026-12-06' },
  ]);
  const m = monthsCovered(ranges, [{ nr: 'C-1', name: 'Christian løn' }]);
  assert.deepEqual(m.map((x) => [x.month, x.full]), [['2026-12', false], ['2026-11', true], ['2026-10', false], ['2026-09', false]]);
  assert.deepEqual(m[2].missing, ['Christian løn']);
});

test('plannedMonth uses the budget list and the actual average where there is no line', () => {
  const s = monthSummary(classify(rows, saved), '2026-11');
  const avg = averageMonths([s]);
  const plan = plannedMonth([{ category: 'Mortgage', amount: 31000, frequency: 'monthly', owner: 'Joint' }], avg);
  assert.equal(plan.total.spend.loan, 31000);
  assert.equal(plan.total.spend.food, 4000);
  assert.ok(plan.fromActual.includes('food'));
  assert.equal(plan.total.left, 70000 - (31000 + 1000 + 4000 + 300 + 500));
  assert.equal(plan.split.Janne.spend.loan, 15500);
});

test('money moved into a savings account counts as saved by whoever moved it', () => {
  const more = [
    ...rows,
    row('A-1', 'Lønkonto', '2026-11-15', 'Til opsparing', -3000),
    row('S-1', 'Fælles opsparing', '2026-11-15', 'Fra Janne', 3000),
  ];
  const s = monthSummary(classify(more, saved), '2026-11');
  assert.equal(s.who.Janne.invested, 3000);
  assert.equal(s.total.invested, 8000);
  assert.equal(s.total.left, 34200);
});

test('money back and share sales are not counted as income', () => {
  assert.equal(guessCategory({ beloeb: 35000, tekst: 'Lønoverførsel' }), 'income');
  assert.equal(guessCategory({ beloeb: 4000, tekst: 'MobilePay Some Friend' }), 'private');
  assert.equal(guessCategory({ beloeb: 85, tekst: 'Tryg' }), 'insurance');
  assert.equal(guessCategory({ beloeb: 79000, tekst: 'COMPUTERSHARE INVESTOR SERVICES' }), 'invest');
  assert.equal(guessCategory({ beloeb: -79000, tekst: 'Demant Aktier' }), 'invest');
  assert.equal(guessCategory({ beloeb: 5000, tekst: 'Opsparingskonto' }), 'invest');
});

test('money one of you pays the other moves what each has left, not the total', () => {
  const more = [...rows, row('C-1', 'Lønkonto', '2026-11-02', 'CF afbetaling lån', -6000), row('A-1', 'Lønkonto', '2026-11-02', 'CF afbetaling lån', 6000)];
  const s = monthSummary(classify(more, saved), '2026-11');
  assert.equal(s.total.left, 34200);
  assert.equal(s.split.Janne.left, 12000 + 6000);
  assert.equal(s.split.Christian.left, 22200 - 6000);
});

test('money paid into a joint account from an account that is not uploaded is not income', () => {
  const only = [
    row('A-1', 'Lønkonto', '2026-11-01', 'LØN FIRMA A', 30000),
    row('A-1', 'Lønkonto', '2026-11-02', 'Overførsel budget', -20000),
    row('J-1', 'Fælles budgetkonto', '2026-11-02', 'Fra Janne', 20000),
    row('J-1', 'Fælles budgetkonto', '2026-11-03', 'Fra Christian Frandsen', 22000),
    row('J-1', 'Fælles budgetkonto', '2026-11-04', 'Tryg tilbagebetaling', 100),
    row('J-1', 'Fælles budgetkonto', '2026-11-05', 'JYSKE REALKREDIT', -30000, { hovedkategori: 'Bolig' }),
  ];
  const s = monthSummary(classify(only, saved), '2026-11');
  assert.equal(s.total.income, 30000);
  assert.equal(s.total.spend.insurance, -100);
  assert.equal(s.split.Christian.toJoint, 22000);
  assert.equal(s.split.Janne.toJoint, 20000);
});

test('missingSalary names who has no salary account yet', async () => {
  const { missingSalary, accountsIn } = await import('../src/spending.js');
  assert.deepEqual(missingSalary(accountsIn(rows.filter((r) => r.konto_nummer !== 'C-1'), saved)), ['Christian']);
});

test('a payment naming the other one counts between you, even before both accounts are uploaded', () => {
  const only = [row('A-1', 'Lønkonto', '2026-11-01', 'LØN FIRMA A', 30000), row('A-1', 'Lønkonto', '2026-11-02', 'CF afbetaling lån', 6100)];
  const s = monthSummary(classify(only, saved), '2026-11');
  assert.equal(s.total.income, 30000);
  assert.equal(s.split.Janne.fromPartner, 6100);
});

test('spending on a trip counts as Holiday, bills at home do not', () => {
  const trip = [{ id: 't', from: '2026-11-07', to: '2026-11-12' }];
  const s = monthSummary(classify(rows, saved, {}, trip), '2026-11');
  assert.equal(s.total.spend.holiday, 4000 + 500 + 300);
  assert.equal(s.total.spend.insurance, 1000);
  assert.equal(s.total.spend.food, 0);
});

test('money out and back on the same account the same day is neither spent nor earned', () => {
  const more = [
    ...rows,
    row('J-1', 'Fælles budgetkonto', '2026-11-20', 'BILFORSIKRING', -7000),
    row('J-1', 'Fælles budgetkonto', '2026-11-20', 'BILFORSIKRING RETUR', 7000),
  ];
  const items = classify(more, saved);
  assert.deepEqual(items.slice(-2).map((i) => [i.category, i.flow]), [['transfer', 'own'], ['transfer', 'own']]);
  assert.equal(monthSummary(items, '2026-11').total.spent, 35800);
});

test('plannedMonth takes budget lines in kr a month with our own category', () => {
  const avg = averageMonths([monthSummary(classify(rows, saved), '2026-11')]);
  const plan = plannedMonth([{ cat: 'housing', monthly: 31000, owner: 'Fælles' }, { cat: 'insurance', monthly: 1200, owner: 'Fælles' }], avg);
  assert.equal(plan.total.spend.housing, 31000);
  assert.equal(plan.total.spend.insurance, 1200);
  assert.equal(plan.split.Christian.spend.insurance, 600);
});

test('something paid for a friend and paid back by MobilePay is left out', () => {
  const more = [
    ...rows,
    row('A-1', 'Lønkonto', '2026-11-09', 'VD 00583 Bar X', -11170),
    row('A-1', 'Lønkonto', '2026-11-09', 'MobilePay Friend A', 4000, { noegle: 'm1' }),
    row('A-1', 'Lønkonto', '2026-11-09', 'MobilePay Friend A', 4000, { noegle: 'm2' }),
    row('A-1', 'Lønkonto', '2026-11-10', 'MobilePay Friend A', 3170),
    row('A-1', 'Lønkonto', '2026-11-12', 'MobilePay Other Friend', 250),
  ];
  const items = classify(more, saved);
  assert.equal(items.filter((i) => i.category === 'paidback').length, 4);
  const s = monthSummary(items, '2026-11');
  assert.equal(s.total.spend.beauty, 500);
  assert.equal(s.total.spend.private, -250);
  assert.equal(s.total.income, 70000);
});

test('money put into the food account counts as food until that account is uploaded', () => {
  assert.equal(guessCategory({ beloeb: -1500, tekst: 'Fælles Madkonto' }, { role: 'salary' }), 'food');
  const both = [row('A-1', 'Lønkonto', '2026-11-02', 'Fælles Madkonto', -1500), row('M-1', 'Fælles Madkonto', '2026-11-02', 'Fra Janne', 1500), row('M-1', 'Fælles Madkonto', '2026-11-05', 'NETTO', -400)];
  const s = monthSummary(classify(both, saved), '2026-11');
  assert.equal(s.total.spend.food, 400);
});

test('guessCategory: gifts, health and holiday', () => {
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Interflora' }), 'gifts');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Gavekort.dk' }), 'gifts');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Apotek Østerbro' }), 'health');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Tandlæge Hansen' }), 'health');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Hotel Bella Vista' }), 'holiday');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Ryanair' }), 'holiday');
  assert.equal(guessCategory({ beloeb: -10, tekst: 'Restaurant Kødbyen' }), 'private');
});

test('matchTransfers prefers the side with the same text over a bill of the same amount', () => {
  const list = [
    { konto_nummer: 'A', dato: '2026-05-01', tekst: 'Phone company', beloeb: '-50.00', noegle: 'Phone company' },
    { konto_nummer: 'B', dato: '2026-05-01', tekst: 'Streaming', beloeb: '-50.00', noegle: 'Streaming out' },
    { konto_nummer: 'C', dato: '2026-05-01', tekst: 'Streaming', beloeb: '50.00', noegle: 'Streaming in' },
  ];
  const pairs = matchTransfers(list);
  assert.equal(pairs.size, 2);
  const keys = [...pairs.keys()].join(' ');
  assert.match(keys, /Streaming/);
  assert.doesNotMatch(keys, /Phone company/);
});
