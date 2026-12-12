import test from 'node:test';
import assert from 'node:assert/strict';
import { SHARED_TABLE, actualPerMonth, budgetByLine, loanParts, periodMonths, placeOf, sharedCostsTable, wholeMonths } from '../src/sharedCosts.js';

// Made-up postings and budget lines.
const p = (dato, tekst, beloeb, extra = {}) => ({ dato, tekst, beloeb, section: '1A', ...extra });
const months = ['2026-01', '2026-02', '2026-03', '2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10', '2026-11'];

test('placeOf puts a posting on its post and line, car insurance under Bil', () => {
  const a = SHARED_TABLE[0];
  assert.deepEqual(placeOf(a, { tekst: 'NETFLIX.COM' }), { post: 'Streaming', line: 'Netflix' });
  assert.deepEqual(placeOf(a, { tekst: 'Tryg bilforsikring' }), { post: 'Bil', line: 'Forsikring' });
  assert.deepEqual(placeOf(a, { tekst: 'Tryg', hovedkategori: 'Forsikringer' }), { post: 'Forsikringer', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'E/F Eksempelgade a conto varme' }), { post: 'Boligudgifter', line: 'A/C varme' });
  assert.deepEqual(placeOf(a, { tekst: 'Something else' }), { post: 'Øvrige', line: '' });
});

test('wholeMonths and periodMonths', () => {
  assert.deepEqual(wholeMonths({ a: { fra: '2026-08-15', til: '2026-12-06' } }), ['2026-09', '2026-10', '2026-11']);
  assert.deepEqual(periodMonths(months, 'last'), ['2026-11']);
  assert.equal(periodMonths(months, '12').length, 11);
});

test('a yearly payment is the same monthly amount in every period', () => {
  const rows = [p('2026-03-02', 'Rejseforsikring', -1200)];
  for (const period of ['all', 'last', '12']) assert.equal(actualPerMonth(rows, months, periodMonths(months, period)).perMonth, 100);
  const quarterly = ['2026-02-01', '2026-05-01', '2026-08-01', '2026-11-01'].map((d) => p(d, 'Ejerafgift', -900));
  assert.equal(actualPerMonth(quarterly, months, ['2026-10']).perMonth, 300);
  const monthly = months.map((m) => p(`${m}-05`, 'Netflix', -189));
  assert.equal(actualPerMonth(monthly, months, ['2026-11']).perMonth, 189);
});

test('budgetByLine splits Fælles 50/50 and adds per-person lines', () => {
  const lines = [
    { post: 'Streaming', line: 'Netflix', owner: 'Fælles', monthly: 200, from: '2026-01-01' },
    { post: 'El', line: 'El', owner: 'Janne', monthly: 300, from: '2026-01-01' },
    { post: 'El', line: 'El', owner: 'Christian', monthly: 500, from: '2026-01-01' },
  ];
  const b = budgetByLine(lines, '2026-12-01');
  assert.deepEqual([b.get('Streaming|Netflix').Janne, b.get('Streaming|Netflix').Christian], [100, 100]);
  assert.deepEqual([b.get('El|').Janne, b.get('El|').Christian, b.get('El|').total], [300, 500, 800]);
});

test('loanParts: the next 12 months of the payment plan, each term spread over its months', () => {
  const term = (date, paid) => ({ date, interest: 6000, contribution: 1000, repayment: 3000, ...(paid ? { paid: true } : {}) });
  const schedule = ['2026-09-30', '2026-12-31', '2027-03-31', '2027-06-30', '2027-09-30', '2027-12-31'].map((d, i) => term(d, i === 0));
  // Next month (January 2027): a third of the March term.
  const l = loanParts([{ owner: 'Fælles', payoutDate: '2026-07-01', schedule }], '2026-12-07');
  assert.equal(l.budget.Rente, 2000);
  assert.deepEqual(l.months, ['2027-01']);
  // A new rate from April: the June term is higher, and May shows it.
  const higher = schedule.map((r) => (r.date === '2027-06-30' ? { ...r, interest: 7500 } : r));
  assert.equal(loanParts([{ owner: 'Fælles', payoutDate: '2026-07-01', schedule: higher }], '2027-04-15').budget.Rente, 2500);
  // Over 12 months: the four terms of 2027.
  assert.equal(loanParts([{ owner: 'Fælles', payoutDate: '2026-07-01', schedule }], '2026-12-07', 12).budget.Afdrag, 1000);
});

test('sharedCostsTable adds up per post and section', () => {
  const postings = [
    ...months.map((m) => p(`${m}-05`, 'NETFLIX', -189)),
    p('2026-03-02', 'Rejseforsikring Tryg', -1200),
    ...months.map((m) => ({ dato: `${m}-10`, tekst: 'NETTO', beloeb: -3000, section: '1B' })),
  ];
  const lines = [
    { post: 'Streaming', line: 'Netflix', owner: 'Fælles', monthly: 200, from: '2026-01-01' },
    { post: 'Indkøb', line: 'Indkøb', owner: 'Janne', monthly: 1500, from: '2026-01-01' },
    { post: 'Indkøb', line: 'Indkøb', owner: 'Christian', monthly: 2250, from: '2026-01-01' },
  ];
  const t = sharedCostsTable({ postings, months: { '1A': months, '1B': months }, period: 'last', lines, today: '2026-12-07' });
  const a = t.sections[0];
  const streaming = a.posts.find((x) => x.post === 'Streaming');
  assert.equal(streaming.actual, 189);
  assert.equal(streaming.lines.find((l) => l.label === 'Netflix').diff, 11);
  assert.equal(a.posts.find((x) => x.post === 'Forsikringer').lines.find((l) => l.label === 'Rejse').actual, 100);
  const food = t.sections[1].posts[0];
  assert.deepEqual([food.budget.Janne, food.budget.Christian, food.budget.total, food.actual], [1500, 2250, 3750, 3000]);
  assert.equal(t.actual, 189 + 100 + 3000);
});

test('review fixes: Netflix filed under internet by the bank, petrol, bank fees, a new subscription', () => {
  const a = SHARED_TABLE[0];
  assert.deepEqual(placeOf(a, { tekst: 'NETFLIX.COM', kategori: 'Telefon, internet, streaming og TV' }), { post: 'Streaming', line: 'Netflix' });
  assert.deepEqual(placeOf(a, { tekst: 'Q8 SERVICE - 8017' }), { post: 'Bil', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'Gebyr overførsel' }), { post: 'Øvrige', line: '' });
  assert.deepEqual(placeOf(a, { tekst: 'Administrationsgebyr E/F' }), { post: 'Boligudgifter', line: 'Admin gebyr' });
  // Paid for the first time last month: not taken for a yearly bill.
  const fresh = actualPerMonth([p('2026-11-03', 'New thing', -100)], months, ['2026-11']);
  assert.equal(fresh.periodic, false);
  assert.equal(fresh.perMonth, 100);
});

test('budget lines the table has no place for count under Øvrige and are named', () => {
  const lines = [{ post: 'Ejerforening og fællesudgifter', line: 'Fællesudgifter', owner: 'Fælles', monthly: 4000, from: '2026-01-01' }];
  const t = sharedCostsTable({ postings: [], months: { '1A': months, '1B': months }, lines, today: '2026-12-07' });
  assert.deepEqual(t.strayLines, ['Ejerforening og fællesudgifter: Fællesudgifter']);
  assert.equal(t.sections[0].posts.find((x) => x.post === 'Øvrige').budget.total, 4000);
  assert.equal(t.budget.total, 4000);
});

// ---------- 2 Privatudgifter, Overførsel til, Rådighedsbeløb, 3 (made-up figures) ----------
import { PRIVATE_TABLE, disposableRows, leftToInvest, transfersTo } from '../src/sharedCosts.js';

test('PRIVATE_TABLE places diesel, DSB, Claude, Strava and the hairdresser', () => {
  const s = PRIVATE_TABLE[0];
  assert.deepEqual(placeOf(s, { tekst: 'Q8 SERVICE - 8017' }), { post: 'Transport', line: 'Diesel' });
  assert.deepEqual(placeOf(s, { tekst: 'DSB APP' }), { post: 'Transport', line: 'DSB' });
  assert.deepEqual(placeOf(s, { tekst: 'CLAUDE.AI SUBSCRIPTION' }), { post: 'Abonnementer', line: 'Claude' });
  assert.deepEqual(placeOf(s, { tekst: 'Strava' }), { post: 'Abonnementer', line: 'Strava' });
  assert.deepEqual(placeOf(s, { tekst: 'Sygeforsikringen danmark' }), { post: 'Danmark Forsikring', line: '' });
  assert.deepEqual(placeOf(s, { tekst: 'MobilePay Bødekasse ØIF' }), { post: 'Sport & Fitness', line: 'Fodbold' });
  assert.deepEqual(placeOf(s, { tekst: 'Zalando' }), { post: 'Øvrige', line: '' });
});

test('Overførsel til, Rådighedsbeløb and what is left to invest', () => {
  const shared = {
    diff: -200,
    sections: [
      { id: '1A', budget: { Janne: 12000, Christian: 12000, total: 24000 } },
      { id: '1B', budget: { Janne: 1500, Christian: 2250, total: 3750 } },
    ],
  };
  const priv = { sections: [{ budget: { Janne: 1000, Christian: 800, total: 1800 }, actualBy: { Janne: 1100, Christian: 800 } }] };
  assert.deepEqual(transfersTo(shared).map((t) => [t.label, t.total]), [['Budgetkonto', 24000], ['Madkonto', 3750]]);
  const d = disposableRows(shared, priv, { Janne: 35000, Christian: 40000 });
  const r = d.at(-1);
  assert.deepEqual([r.label, r.Janne, r.Christian], ['Rådighedsbeløb', 35000 - 12000 - 1500 - 1000, 40000 - 12000 - 2250 - 800]);
  const rest = [
    { owner: 'Janne', category: 'clothes', dato: '2026-11-03', beloeb: -900 },
    { owner: 'Christian', category: 'private', dato: '2026-11-04', beloeb: -2000 },
  ];
  const left = leftToInvest({ disposable: d, rest, allMonths: ['2026-10', '2026-11'], picked: ['2026-11'], shared, priv, labels: { clothes: 'Tøj', private: 'Fornøjelser og andet' } });
  const end = left.at(-1);
  assert.equal(end.label, 'Tilbage til at investere');
  assert.equal(end.Janne, 20500 - 900 - 100 - 100);
  assert.equal(end.Christian, 24950 - 2000 - 100);
  assert.ok(left.some((x) => x.label === 'Tøj' && x.Janne === -900));
});

test('withCustomLines adds lines typed in the app; a posting naming them goes there', async () => {
  const { withCustomLines } = await import('../src/sharedCosts.js');
  const lines = [
    { post: 'Streaming', line: 'Viaplay', owner: 'Janne', monthly: 50, account: 'budget', from: '2026-12-01' },
    { post: 'Vinklub', line: 'Vinklub', owner: 'Christian', monthly: 300, account: 'private', from: '2026-12-01' },
    { post: 'El', line: 'El', owner: 'Janne', monthly: 300, account: 'budget', from: '2026-12-01' },
    { post: 'Gammel', line: 'Gammel', owner: 'Janne', monthly: 0, account: 'budget', from: '2026-12-01' },
  ];
  const shared = withCustomLines(SHARED_TABLE, lines, '2026-12-01');
  const streaming = shared[0].posts.find((p) => p.post === 'Streaming');
  assert.ok(streaming.lines.some((l) => l.line === 'Viaplay' && l.custom));
  assert.ok(!shared[0].posts.some((p) => p.post === 'Gammel'));
  assert.equal(shared[0].posts.filter((p) => p.post === 'El').length, 1);
  assert.deepEqual(placeOf(shared[0], { tekst: 'VIAPLAY.COM' }), { post: 'Streaming', line: 'Viaplay' });
  const priv = withCustomLines(PRIVATE_TABLE, lines, '2026-12-01');
  assert.deepEqual(placeOf(priv[0], { tekst: 'Vinklubben ApS' }), { post: 'Vinklub', line: '' });
});

import { unbudgetedSection } from '../src/sharedCosts.js';

test('unbudgetedSection: salary-account spending with no budget line, per category and person', () => {
  const months = ['2026-10', '2026-11'];
  const rest = [
    { owner: 'Janne', category: 'clothes', dato: '2026-10-03', beloeb: -400 },
    { owner: 'Janne', category: 'clothes', dato: '2026-11-03', beloeb: -200 },
    { owner: 'Christian', category: 'clothes', dato: '2026-11-04', beloeb: -100 },
    { owner: 'Christian', category: 'food', dato: '2026-10-09', beloeb: -1000 },
    { owner: 'Christian', category: 'food', dato: '2026-11-09', beloeb: -1000 },
  ];
  const s = unbudgetedSection(rest, months, months, { clothes: 'Tøj' });
  assert.equal(s.title, 'Ikke-budgetteret forbrug');
  assert.deepEqual(s.posts.map((p) => p.label), ['food', 'Tøj']);
  const clothes = s.posts.find((p) => p.category === 'clothes');
  assert.deepEqual(clothes.actualBy, { Janne: 300, Christian: 50 });
  assert.equal(clothes.budget.total, 0);
  assert.deepEqual(s.actualBy, { Janne: 300, Christian: 1050 });
  assert.equal(s.actual, 1350);
});

test('overviewRows: ydelse før skat and fælles udgifter ekskl. ydelse, investments typed in', async () => {
  const { overviewRows } = await import('../src/sharedCosts.js');
  const b = (j, c) => ({ Janne: j, Christian: c, total: j + c });
  const shared = {
    sections: [
      { id: '1A', budget: b(18000 + 3500 + 1000, 18000 + 3500 + 1000), posts: [
        { post: 'Ydelse', budget: b(18000, 18000), lines: [
          { label: 'Rente', budget: b(9000, 9000) }, { label: 'Bidrag', budget: b(2000, 2000) }, { label: 'Afdrag', budget: b(7000, 7000) },
        ] },
        { post: 'Boligudgifter', budget: b(3500, 3500) },
      ] },
      { id: '1B', budget: b(1500, 2250), posts: [] },
    ],
  };
  const priv = { sections: [{ budget: { Janne: 3000, Christian: 2800 } }] };
  const rows = overviewRows({ shared, priv, income: { Janne: 40000, Christian: 50000 }, invest: { Janne: 2000, Christian: 3000 } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.loan.Janne, 18000);
  assert.equal(by.shared.Janne, 3500 + 1000);
  assert.equal(by.afterCosts.Janne, 40000 - 18000 - 4500 - 1500 - 3000);
  assert.equal(by.left.Janne, by.afterCosts.Janne - 2000);
  assert.deepEqual(rows.map((r) => r.id).slice(rows.findIndex((r) => r.id === 'privateFixed'), rows.findIndex((r) => r.id === 'left') + 1), ['privateFixed', 'afterCosts', 'invest', 'left']);
  // A fixed afdrag on Christian's loan from Janne (6.100 by default), no computed udligning.
  assert.equal(by.loanRepay.Janne, 6100);
  assert.equal(by.loanRepay.Christian, -6100);
  assert.equal(by.even.Janne, by.left.Janne + 6100);
  assert.equal(by.even.Christian, by.left.Christian - 6100);
  assert.equal(by.move, undefined);
  assert.equal(by.budgetTransfer.total, 45000);
  assert.equal(by.foodTransfer.total, 3750);
  assert.equal(by.transfers.total, 45000 + 3750);
  assert.equal(by.personTransfer.Janne, 6100);
  assert.equal(by.personTransfer.label, 'Christian → Janne');
  assert.equal(rows.at(-1).id, 'personTransfer');
});

test('overviewRows: the loan averaged over the coming year replaces next month', async () => {
  const { overviewRows } = await import('../src/sharedCosts.js');
  const b = (j, c) => ({ Janne: j, Christian: c, total: j + c });
  const shared = {
    sections: [
      { id: '1A', budget: b(10000 + 3500, 10000 + 3500), posts: [
        { post: 'Ydelse', budget: b(10000, 10000), lines: [{ label: 'Rente', budget: b(6000, 6000) }, { label: 'Bidrag', budget: b(1000, 1000) }, { label: 'Afdrag', budget: b(3000, 3000) }] },
        { post: 'Boligudgifter', budget: b(3500, 3500) },
      ] },
      { id: '1B', budget: b(0, 0), posts: [] },
    ],
  };
  const rows = overviewRows({ shared, priv: { sections: [] }, income: { Janne: 0, Christian: 0 }, loanYear: { owner: 'Fælles', budget: { Rente: 11000, Bidrag: 2000, Afdrag: 9000 } } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.loan.Janne, 5500 + 1000 + 4500);
  assert.equal(by.shared.Christian, 3500);
  assert.equal(by.budgetTransfer.total, 22000 + 7000);
});

test('overviewRows: Janne\'s Demant net cost is added back to her løn and shared 50/50 as an investment', async () => {
  const { overviewRows } = await import('../src/sharedCosts.js');
  const shared = { sections: [{ id: '1A', budget: { Janne: 0, Christian: 0 }, posts: [] }, { id: '1B', budget: { Janne: 0, Christian: 0 }, posts: [] }] };
  const rows = overviewRows({ shared, priv: { sections: [] }, income: { Janne: 30000, Christian: 40000 }, demantNet: 5681 });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.demantBack.Janne, 5681);
  assert.equal(by.demantBack.Christian, 0);
  assert.equal(by.income.label, 'Udbetalt løn');
  assert.equal(by.wageWithDemant.Janne, 30000 + 5681);
  assert.equal(by.wageWithDemant.Christian, 40000);
  assert.equal(by.demant.Janne + by.demant.Christian, 5681);
  assert.equal(by.demant.Janne, 5681);
  assert.equal(by.demant.Christian, 0);
  assert.equal(by.demantShare.Janne, 2840);
  assert.equal(by.demantShare.Christian, -2840);
  assert.equal(by.left.Janne, 30000 + 5681 - 5681);
  assert.equal(by.afterCosts.Janne, 35681);
  assert.equal(by.personTransfer.Janne, 2840 + 6100);
  assert.equal(by.personTransferDemant.Janne, 2840);
  assert.equal(by.personTransferLoan.Janne, 6100);
  assert.equal(by.left.total, 70000);
  // Evened out the same as before: each ends with half of what is left.
  assert.equal(by.even.Janne + by.even.Christian, 70000);
  assert.equal(by.even.Janne, 30000 + 2840 + 6100);
  assert.deepEqual(rows.slice(rows.findIndex((r) => r.id === 'afterCosts')).map((r) => r.id).slice(0, 4), ['afterCosts', 'invest', 'demant', 'left']);
  assert.deepEqual(rows.slice(rows.findIndex((r) => r.id === 'left')).map((r) => r.id).slice(0, 4), ['left', 'demantShare', 'loanRepay', 'even']);
});

test('overviewRows: rentefradrag and ejendomsskat in the løn are shown signed, totals unchanged', async () => {
  const { overviewRows } = await import('../src/sharedCosts.js');
  const shared = { sections: [{ id: '1A', budget: { Janne: 0, Christian: 0 }, posts: [] }, { id: '1B', budget: { Janne: 0, Christian: 0 }, posts: [] }] };
  const rows = overviewRows({ shared, priv: { sections: [] }, income: { Janne: 30000, Christian: 40000 }, inWage: { deduction: { Janne: 1500, Christian: 1400 }, propertyTax: { Janne: 600, Christian: 600 } } });
  const by = Object.fromEntries(rows.map((r) => [r.id, r]));
  assert.equal(by.wageDeduction.total, 2900);
  assert.equal(by.wagePropertyTax.Janne, -600);
  assert.equal(by.left.Christian, 40000);
  assert.deepEqual(rows.slice(0, 3).map((r) => r.id), ['income', 'wageDeduction', 'wagePropertyTax']);
});

test('planInvest: the plan\'s monthly buys over the next 12 months, from each start month', async () => {
  const { planInvest } = await import('../src/sharedCostsView.js');
  const plan = { people: { Janne: { monthly: 5000 }, Christian: { monthly: 6000, startMonth: '2027-07' } } };
  const v = planInvest(plan, '2026-12-09');
  assert.equal(v.Janne, 5000);
  assert.equal(v.Christian, 3000);
});

import { shareJointCategories } from '../src/sharedCosts.js';

test('shareJointCategories: a holiday posting is half each, whoever paid', () => {
  const rows = [
    { key: 'a', owner: 'Christian', category: 'holiday', dato: '2026-07-02', beloeb: -2000 },
    { key: 'b', owner: 'Janne', category: 'clothes', dato: '2026-07-03', beloeb: -500 },
  ];
  const out = shareJointCategories(rows);
  assert.equal(out.length, 3);
  const hol = out.filter((r) => r.key === 'a');
  assert.deepEqual(hol.map((r) => [r.owner, r.beloeb, r.paidBy, r.whole]), [
    ['Janne', -1000, 'Christian', -2000],
    ['Christian', -1000, 'Christian', -2000],
  ]);
  assert.equal(out.find((r) => r.key === 'b').owner, 'Janne');
  const s = unbudgetedSection(out, ['2026-07'], ['2026-07'], { holiday: 'Ferie' });
  const ferie = s.posts.find((p) => p.category === 'holiday');
  assert.deepEqual(ferie.actualBy, { Janne: 1000, Christian: 1000 });
});

import { holidayFund } from '../src/spendSummary.js';

test('holidayFund: Demant value against this year\'s holidays, 50/50', () => {
  const items = [
    { category: 'holiday', dato: '2026-07-02', beloeb: -4000 },
    { category: 'holiday', dato: '2025-07-02', beloeb: -9000 },
    { category: 'food', dato: '2026-07-02', beloeb: -100 },
  ];
  const f = holidayFund({ items, demantValue: 50000, today: '2026-12-10' });
  assert.deepEqual(f.rows.map((r) => [r.id, r.Janne, r.Christian, r.total]), [
    ['demant', 25000, 25000, 50000],
    ['spent', 2000, 2000, 4000],
    ['left', 23000, 23000, 46000],
  ]);
});

test('shareJointCategories: housing, Spotify and Tryg are half each too', () => {
  const rows = [
    { key: 'h', owner: 'Janne', category: 'housing', tekst: 'E/F Østerbro', beloeb: -3000 },
    { key: 's', owner: 'Janne', category: 'subscriptions', tekst: 'Spotify P1234', beloeb: -180 },
    { key: 't', owner: 'Janne', category: 'insurance', tekst: 'TRYG FORSIKRING', beloeb: -600 },
    { key: 'n', owner: 'Janne', category: 'subscriptions', tekst: 'Netflix', beloeb: -120 },
  ];
  const out = shareJointCategories(rows);
  for (const k of ['h', 's', 't']) assert.deepEqual(out.filter((r) => r.key === k).map((r) => r.owner), ['Janne', 'Christian']);
  assert.deepEqual(out.filter((r) => r.key === 'n').map((r) => r.owner), ['Janne']);
});

import { categoryLabels } from '../src/sharedCostsView.js';

test('categoryLabels: built-in names renamed or deleted, own ones added; locked ones stay', () => {
  const h = {
    categoryNames: { gifts: 'Gaver og fødselsdage' },
    hiddenCategories: ['beauty', 'private'],
    spendCategories: [{ id: 'x-boern', label: 'Børn' }],
  };
  const l = categoryLabels(h);
  assert.equal(l.gifts, 'Gaver og fødselsdage');
  assert.equal(l.beauty, undefined);
  assert.equal(l.private, 'Fornøjelser og andet');
  assert.equal(l['x-boern'], 'Børn');
});

import { movedPrivate, privateTargets } from '../src/sharedCostsView.js';

test('movedPrivate: a 2A line picked by hand, "-" for not budgeted, unknown lines ignored', () => {
  const s = PRIVATE_TABLE[0];
  assert.deepEqual(movedPrivate(s, 'Transport|Diesel'), { post: 'Transport', line: 'Diesel' });
  assert.deepEqual(movedPrivate(s, 'Frisør|'), { post: 'Frisør', line: '' });
  assert.deepEqual(movedPrivate(s, '-'), { post: 'Øvrige', line: '' });
  assert.equal(movedPrivate(s, 'Transport|Fly'), null);
  assert.equal(movedPrivate(s, undefined), null);
  const targets = privateTargets(s).map(([v]) => v);
  assert.ok(targets.includes('Transport|Diesel') && targets.includes('Telefon|'));
});

import { splitHalves } from '../src/sharedCosts.js';

test('splitHalves: a one-off paid by one person is half on each', () => {
  const [j, c] = splitHalves({ owner: 'Janne', beloeb: -2000, key: 'k' });
  assert.deepEqual([j.owner, j.beloeb, j.paidBy, c.owner, c.beloeb, c.whole], ['Janne', -1000, 'Janne', 'Christian', -1000, -2000]);
  assert.equal(splitHalves({ owner: 'Joint', beloeb: -10 }).length, 1);
});

test('EMPLOYER_PAID: Janne’s phone is paid by the employer, no budget for her', async () => {
  const { employerPaid } = await import('../src/sharedCosts.js');
  assert.equal(employerPaid('Janne', 'Telefon'), true);
  assert.equal(employerPaid('Christian', 'Telefon'), false);
  assert.equal(employerPaid('Janne', 'Transport'), false);
});

test('rowPostings: the postings behind a row, in the period, newest first', async () => {
  const { rowPostings } = await import('../src/sharedCosts.js');
  const all = ['2026-01', '2026-02', '2026-03'];
  const row = { postings: [
    { dato: '2026-01-05', beloeb: -10, owner: 'Janne' },
    { dato: '2026-03-02', beloeb: -20, owner: 'Christian' },
    { dato: '2026-03-09', beloeb: -30, owner: 'Janne' },
  ] };
  assert.deepEqual(rowPostings(row, all, ['2026-03']).map((x) => x.beloeb), [-30, -20]);
  assert.deepEqual(rowPostings(row, all, ['2026-03'], 'Janne').map((x) => x.beloeb), [-30]);
  // A now-and-then line shows the payments of the last 12 months, whatever the period.
  assert.deepEqual(rowPostings({ ...row, periodic: true }, all, ['2026-03']).map((x) => x.beloeb), [-30, -20, -10]);
  // A post with lines takes each line's own.
  const post = { lines: [{ postings: [row.postings[0]] }, { postings: [row.postings[2]] }], postings: row.postings };
  assert.deepEqual(rowPostings(post, all, all).map((x) => x.beloeb), [-30, -10]);
});

test('rowMonths and spendByMonth: the months of a row and its spending per month', async () => {
  const { rowMonths, spendByMonth } = await import('../src/sharedCosts.js');
  const all = ['2026-01', '2026-02', '2026-03'];
  assert.deepEqual(rowMonths({}, all, ['2026-03']), ['2026-03']);
  assert.deepEqual(rowMonths({ lines: [{ periodic: true }] }, all, ['2026-03']), all);
  const list = [{ dato: '2026-01-05', beloeb: -10 }, { dato: '2026-01-20', beloeb: -5 }, { dato: '2026-03-02', beloeb: 3 }];
  assert.deepEqual(spendByMonth(list, all), [{ month: '2026-01', kr: 15 }, { month: '2026-02', kr: 0 }, { month: '2026-03', kr: -3 }]);
});

test('ruleFor: one bank text told apart by the amount (and owner)', async () => {
  const { ruleFor } = await import('../src/sharedCostsView.js');
  const rules = [
    { text: 'shop.example/bill', kr: 10, to: 'Abonnementer|A', owner: 'Christian' },
    { text: 'shop.example/bill', kr: 20, to: 'Abonnementer|B' },
  ];
  assert.equal(ruleFor(rules, { tekst: 'VDK SHOP.EXAMPLE/BILL', beloeb: '-10.00', owner: 'Christian' }), 'Abonnementer|A');
  assert.equal(ruleFor(rules, { tekst: 'VDK SHOP.EXAMPLE/BILL', beloeb: '-10.00', owner: 'Janne' }), null);
  assert.equal(ruleFor(rules, { tekst: 'VD SHOP.EXAMPLE/BILL', beloeb: -20, owner: 'Janne' }), 'Abonnementer|B');
  assert.equal(ruleFor(rules, { tekst: 'Other', beloeb: -20 }), null);
  assert.equal(ruleFor(undefined, { tekst: 'x', beloeb: 1 }), null);
});
