import test from 'node:test';
import assert from 'node:assert/strict';
import { cardHead, viewOf, viewPick } from '../src/viewPick.js';

test('the view picker: one markup for every card, the state key on the select', () => {
  assert.equal(viewOf({}, 'huslejeView', 'chart'), 'chart');
  assert.equal(viewOf({ huslejeView: 'table' }, 'huslejeView', 'chart'), 'table');
  assert.equal(viewOf({ sharedView: 'nonsense' }, 'sharedView'), 'table');
  const html = viewPick('sharedView', 'chart');
  assert.match(html, /class="view-pick"/);
  assert.match(html, /data-view-select data-view-key="sharedView"/);
  assert.match(html, /<option value="chart" selected>Graf<\/option>/);
  assert.match(cardHead('Husleje', 'huslejeView', 'table'), /^<div class="card-head"><h2 class="card-title">Husleje<\/h2><label class="view-pick"/);
});
