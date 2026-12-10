import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ICON_CHOICES, DEFAULT_ICONS, guessIcon, iconFor, iconHtml } from '../src/categoryIcons.js';

test('built-in categories and groups have their default icon', () => {
  assert.equal(iconFor({}, 'housing'), 'home');
  assert.equal(iconFor({}, 'food'), 'cart');
  assert.equal(iconFor({}, 'privOther'), 'kite');
});

test('a picked icon wins; an unknown one falls back', () => {
  assert.equal(iconFor({ categoryIcons: { housing: 'paw' } }, 'housing'), 'paw');
  assert.equal(iconFor({ categoryIcons: { housing: 'nope' } }, 'housing'), 'home');
});

test('an own category gets an icon from its name, else the tag', () => {
  assert.equal(iconFor({}, 'x-arbejde', 'Arbejde'), 'briefcase');
  assert.equal(guessIcon('Børn'), 'people');
  assert.equal(iconFor({}, 'x-noget', 'Noget'), 'tag');
});

test('every default and choice has an SVG', () => {
  for (const name of [...Object.values(DEFAULT_ICONS), ...ICON_CHOICES.map(([n]) => n)]) {
    assert.match(iconHtml(name), /<svg viewBox="0 0 24 24"><(path|circle|rect)/, name);
    assert.ok(!iconHtml(name).includes('undefined'), name);
  }
});
