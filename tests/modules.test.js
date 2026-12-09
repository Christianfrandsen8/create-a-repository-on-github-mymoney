import test from 'node:test';
import assert from 'node:assert/strict';

// The views are not unit-tested, so at least make sure every one of them loads (a syntax error or
// a name declared twice stops the whole app).
globalThis.localStorage ??= { getItem: () => null, setItem: () => {}, removeItem: () => {} };

test('the view modules load', async () => {
  for (const m of ['taxes', 'taxView', 'mortgage', 'mortgageView', 'housing', 'housingView', 'viewPick', 'bankImport', 'bankBook', 'bankView', 'loanBook', 'ejendomsskat', 'ejendomsskatView', 'householdViews', 'investmentPlanView', 'employeeSharesView', 'ui']) {
    await assert.doesNotReject(import(`../src/${m}.js`), m);
  }
});

test('styles.css: every block is closed (an unclosed one silently drops all rules after it)', async () => {
  const { readFile } = await import('node:fs/promises');
  const css = (await readFile(new URL('../styles.css', import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  let depth = 0;
  for (const ch of css) {
    if (ch === '{') depth += 1;
    if (ch === '}') depth -= 1;
    assert.ok(depth >= 0, 'a } without its {');
  }
  assert.equal(depth, 0, 'a { without its }');
});
