import test from 'node:test';
import assert from 'node:assert/strict';

// The views are not unit-tested, so at least make sure every one of them loads (a syntax error or
// a name declared twice stops the whole app).
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

test('the view modules load', async () => {
  for (const m of ['taxes', 'taxView', 'mortgage', 'mortgageView', 'bankImport', 'bankBook', 'bankView', 'loanBook', 'householdViews', 'investmentPlanView', 'employeeSharesView', 'ui']) {
    await assert.doesNotReject(import(`../src/${m}.js`), m);
  }
});
