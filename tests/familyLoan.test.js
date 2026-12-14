import test from 'node:test';
import assert from 'node:assert/strict';
import { agreedPayment, familyLoanFormue, familyLoanPayments, familyLoanSchedule, familyLoanSummary, loanPrincipal } from '../src/familyLoan.js';
import { formueRows } from '../src/householdViews.js';

const near = (a, b, d = 0.01) => assert.ok(Math.abs(a - b) <= d, `${a} ≠ ${b}`);

test("Jannes lån til Christian: the sheet's principal, agreed ydelse and restgæld after each payment", () => {
  assert.equal(loanPrincipal(), 364070.5);
  assert.equal(agreedPayment(), 7039);
  const rows = familyLoanSchedule({ monthly: 6100, today: '2026-12-14' });
  const at = (m) => rows.find((r) => r.month === m);
  near(at('2025-11').interest, 1820.3525);
  near(at('2025-11').balance, 359785.06);
  near(at('2026-04').balance, 278063.56);
  near(at('2026-08').balance, 69083.07);
  near(at('2026-11').balance, 51732.85);
  assert.equal(at('2026-11').kind, 'typed');
  assert.equal(at('2026-12').kind, 'assumed');
  assert.equal(at('2027-01').kind, 'plan');
  // Paid off: the last term pays what is left, rente included.
  assert.equal(rows.at(-1).balance, 0);
  assert.equal(rows.at(-1).month, '2027-08');
});

test('Jannes lån til Christian: summary, Formue and the next 12 months for Overblik', () => {
  const s = familyLoanSummary({ payments: familyLoanPayments({}), monthly: 6100, today: '2026-12-14' });
  near(s.balance, 45891.51);
  assert.equal(s.payoff, '2027-08');
  // Jan–Jul 2027 at 6,100 and the last 4,197 in August, over 12 months.
  near(s.monthlyNext12, (7 * 6100 + 4197.03) / 12);
  near(s.repaidSoFar + s.balance, s.principal);
  const fl = familyLoanFormue(s);
  near(fl.Janne, 45891.51);
  near(fl.Christian, -45891.51);
  const f = formueRows({ properties: [], pensions: [], savings: [] }, {}, [], {}, [], fl);
  near(f.Janne.total - f.Christian.total, 2 * 45891.51);
  near(f.Total.familyLoan, 0);
});

test('Jannes lån til Christian: a typed payment wins, an extra payment shortens the loan', () => {
  const payments = { ...familyLoanPayments({}), '2026-12': 52000 };
  const s = familyLoanSummary({ payments, monthly: 6100, today: '2026-12-14' });
  assert.equal(s.payoff, '2026-12');
  assert.equal(s.balance, 0);
  assert.equal(s.monthlyNext12, 0);
  // Nothing typed and nothing paid yet: the stored list wins over the sheet's.
  assert.deepEqual(familyLoanPayments({ familyLoan: { payments: { '2025-11': 7039 } } }), { '2025-11': 7039 });
});
