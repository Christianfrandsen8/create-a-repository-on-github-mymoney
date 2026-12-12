import test from 'node:test';
import assert from 'node:assert/strict';
import { monthDue, rentalCheck } from '../src/rentalCheck.js';

const ctx = {
  leases: [{ id: 'L', start_dato: '2025-01-15', slut_dato: null }],
  husleje: [{ lejemaal_id: 'L', gaelder_fra: '2025-01-15', beloeb_md: 3100 }],
  aconto: [{ lejemaal_id: 'L', type: 'varme', gaelder_fra: '2025-01-15', beloeb_md: 310 }],
  loans: [],
  loanPayments: [],
};
const item = (dato, category, beloeb) => ({ dato, category, beloeb, key: dato + category });

test('monthDue: the lease day by day, a part month pro rata', () => {
  const jan = monthDue(ctx, '2025-01');
  assert.equal(Math.round(jan.rent), 1700); // 17 of 31 days
  assert.equal(Math.round(jan.aconto), 170);
  assert.equal(Math.round(monthDue(ctx, '2025-02').rent), 3100);
});

test('rentalCheck: expected against actual per line and month, up to the last posting', () => {
  const items = [
    item('2025-02-01', 'husleje', 3410), // rent + aconto in one payment, split by the lease
    item('2025-03-01', 'husleje', 3310),
    item('2025-03-05', 'ejerforening', -900),
  ];
  const c = rentalCheck(items, ctx, 2025);
  assert.equal(c.partial, true);
  const rent = c.rows.find((r) => r.id === 'husleje');
  assert.equal(Math.round(rent.expected), 1700 + 3100 + 3100);
  assert.equal(Math.round(rent.actual + c.rows.find((r) => r.id === 'aconto').actual), 6720);
  assert.equal(c.rows.find((r) => r.id === 'ejerforening').expected, null);
  assert.deepEqual(c.months.map((m) => [m.ym, Math.round(m.diff) + 0]), [['2025-01', -1870], ['2025-02', 0], ['2025-03', -100]]);
  assert.equal(Math.round(c.total.diff), -1970);
});
