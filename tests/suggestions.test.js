import test from 'node:test';
import assert from 'node:assert/strict';
import { checkSuggestions, isoWeek, openSuggestions, sideTarget, suggestionsSql } from '../src/suggestions.js';

test('isoWeek', () => {
  assert.equal(isoWeek('2026-12-11'), '2026-W50');
  assert.equal(isoWeek('2027-01-01'), '2026-W53');
  assert.equal(isoWeek('2027-01-04'), '2027-W01');
  assert.equal(isoWeek('2025-12-29'), '2026-W01');
});

test('sideTarget links a tab or a page', () => {
  assert.equal(sideTarget('tax'), 'data-tab="tax"');
  assert.equal(sideTarget('spending:mortgage'), 'data-tab="spending" data-spending-view="mortgage"');
  assert.equal(sideTarget('investments:plan'), 'data-tab="investments" data-investments-view="plan"');
  assert.equal(sideTarget('spending:"><x'), 'data-tab="spending" data-spending-view="x"');
});

test('openSuggestions: open only, newest week first, largest effect first', () => {
  const rows = [
    { titel: 'a', uge: '2026-W49', effekt_md: 500, status: 'aaben' },
    { titel: 'b', uge: '2026-W50', effekt_md: 100, status: 'aaben' },
    { titel: 'c', uge: '2026-W50', effekt_md: 300, status: 'aaben' },
    { titel: 'd', uge: '2026-W50', effekt_md: 900, status: 'afvist' },
  ];
  assert.deepEqual(openSuggestions(rows).map((r) => r.titel), ['c', 'b', 'a']);
});

test('suggestionsSql: expires stale ones, skips open and dismissed titles', () => {
  assert.throws(() => checkSuggestions([{ titel: '' }]), /no titel/);
  assert.throws(() => checkSuggestions([{ titel: 'x', emne: 'mad' }]), /emne/);
  const sql = suggestionsSql('2026-W50', [{ emne: 'forbrug', titel: "Janne's Podimo", detalje: '≈ 99 kr/md', effekt_md: 99, side: 'spending:private' }], ['Hold øje med el']);
  assert.match(sql, /set status = 'udloebet'.*uge <> '2026-W50' and titel not in \('Janne''s Podimo', 'Hold øje med el'\)/);
  assert.match(sql, /\('forbrug', 'Janne''s Podimo', '≈ 99 kr\/md', 99, 'spending:private', null\)/);
  assert.match(sql, /f.status in \('aaben', 'afvist'\)/);
  assert.doesNotMatch(suggestionsSql('2026-W50', []), /insert/);
});
