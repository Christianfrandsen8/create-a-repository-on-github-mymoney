import test from 'node:test';
import assert from 'node:assert/strict';
import { overviewTarget } from '../src/sharedCostsView.js';

test('Overblik figures open their deep dive', () => {
  assert.equal(overviewTarget('privateFixed'), 'data-tab="spending" data-spending-view="private"');
  assert.equal(overviewTarget('loan'), 'data-tab="spending" data-spending-view="mortgage"');
  assert.equal(overviewTarget('shared'), 'data-tab="spending" data-spending-view="overview" data-goto="sc-shared"');
  assert.equal(overviewTarget('invest'), 'data-tab="investments" data-investments-view="plan"');
  assert.equal(overviewTarget('wageDeduction'), 'data-tab="tax" data-goto="taxMortgage"');
  // Subtotals lead nowhere.
  assert.equal(overviewTarget('afterCosts'), '');
  assert.equal(overviewTarget('left'), '');
});
