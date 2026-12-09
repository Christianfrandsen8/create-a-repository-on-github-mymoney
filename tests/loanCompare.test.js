import test from 'node:test';
import assert from 'node:assert/strict';
import { compareLoans, DEFAULT_OFFER, deductionFor, offerCosts } from '../src/loanCompare.js';
import { loanCompareCard } from '../src/loanCompareView.js';

const TAX = [
  { owner: 'Christian', year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0.8 },
  { owner: 'Janne', year: 2025, kommuneskat_pct: 23.5, kirkeskat_pct: 0 },
];

test('Offer: costs and the bank figures add up as in the document', () => {
  assert.equal(offerCosts(DEFAULT_OFFER), 38397);
  const afdrag = DEFAULT_OFFER.terms.reduce((t, r) => t + r[2], 0);
  assert.equal(afdrag, DEFAULT_OFFER.principal); // the plan pays the hovedstol off
  const cur = DEFAULT_OFFER.currentTerms.reduce((t, r) => t + r[2], 0);
  assert.ok(Math.abs(cur - DEFAULT_OFFER.payoff.balance) <= 1); // the bank rounds each line
});

test('Rentefradrag: own rates plus 8 % on the first 50,000 kr each', () => {
  const d = deductionFor(2027, 200000, TAX);
  assert.ok(Math.abs(d - (200000 * 0.239 + 100000 * 0.08)) < 1);
});

test('Comparison on the bank basis: starts at minus the costs, then earns them back', () => {
  const c = compareLoans({ basis: 'bank', taxRateRows: TAX });
  assert.equal(c.startGain, -38397); // starts at minus the oprettelse costs
  assert.ok(c.startGain < -38000);
  assert.equal(c.years[0].year, 2026);
  assert.equal(c.years[0].months, 3);
  // 2026: the new loan pays the payoff interest (delydelse) and its own first term
  assert.equal(c.years[0].next.total, 39294 + 38494);
  const y2027 = c.years.find((y) => y.year === 2027);
  assert.ok(y2027.next.perMonth < y2027.current.perMonth);
  assert.equal(c.breakEven, 2028);
  assert.equal(c.breakEvenMonths, 15); // 13 months after the switch still −3.2k, 25 months +32.8k
  const last = c.years.at(-1);
  assert.equal(last.current.balance, 0);
  assert.equal(last.next.balance, 0);
  assert.equal(last.next.months, 9); // paid off 30.9.2054: its last year is 3 terms, not 12 months
  assert.ok(last.next.perMonth > 30000);
  assert.ok(Math.abs(last.gain - last.saved - 38) < 0.01); // both paid off: the gain is the money saved
});

test('Comparison on the app basis uses the current loan plan after the switch date', () => {
  const rows = [
    { date: '2026-09-30', total: 1, repayment: 1, interestAndContribution: 0, balance: 8053664, paid: true },
    { date: '2026-12-31', total: 110795, repayment: 50923, interestAndContribution: 59872, balance: 8002741 },
  ];
  const c = compareLoans({ currentRows: rows, basis: 'app', taxRateRows: TAX });
  assert.equal(c.years[0].current.total, 110795);
  assert.equal(c.years[1].current.total, 0); // nothing after the rows given
});

test('Card: charts, pills, costs and the table', () => {
  const loan = { name: 'Realkreditlån', principal: 8241000, rates: [{ from: '2027-01-01', annualPct: 3.43292 }], deduction: { basePct: 24.19, extraPct: 8, extraLimit: 50000, people: 2 }, termsPerYear: 4, payoutDate: '2025-10-30', firstTermEnd: '2025-12-31', lastTermEnd: '2054-12-31', paid: [] };
  const html = loanCompareCard([loan], TAX, 'bank');
  assert.match(html, /Sammenlign med nyt lån/);
  assert.match(html, /Ydelse efter skat pr. måned/);
  assert.match(html, /Nyt lån mod nuværende, akkumuleret/);
  assert.doesNotMatch(html, /loanbasis/);
  assert.match(html, /Stiftelsesprovision/);
  assert.match(html, /Restgæld ved skiftet/);
  assert.match(html, /Rente 1. termin 2027/);
  assert.match(html, /38\.397/);
  assert.match(html, /tjent hjem i <strong>2028<\/strong>/);
  assert.match(html, /Oprettelse<\/span>/);
  assert.match(html, /Besparelse pr. måned 2027/);
  assert.match(html, /15 mdr./);
});
