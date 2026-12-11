import test from 'node:test';
import assert from 'node:assert/strict';
import { orSql, sqlClient } from '../scripts/sqlClient.mjs';
import { htmlToText } from '../scripts/weekly_review.mjs';

test('sqlClient builds the loaders\' queries and refuses writes', async () => {
  const seen = [];
  const sb = sqlClient(async (q) => (seen.push(q), [{ x: 1 }]));
  const { data, error } = await sb.from('bank_transaktioner').select('dato, beloeb').gte('dato', '2025-11-01').in('kategori', ['Lån']).order('dato', { ascending: false }).range(1000, 1999);
  assert.equal(error, null);
  assert.deepEqual(data, [{ x: 1 }]);
  assert.equal(seen[0], `select "dato", "beloeb" from public."bank_transaktioner" where "dato" >= '2025-11-01' and "kategori" in ('Lån') order by "dato" desc limit 1000 offset 1000`);
  assert.equal(orSql('hovedkategori.eq.Bolig,tekst.ilike.*indbo*'), `("hovedkategori" = 'Bolig' or "tekst" ilike '%indbo%')`);
  assert.throws(() => sb.from('forslag').update({}), /read-only/);
  const failed = await sqlClient(async () => { throw new Error('no'); }).from('x').select('*');
  assert.equal(failed.error.message, 'no');
});

test('htmlToText keeps headings, tables and list items', () => {
  const html = `<section><h2 class="card-title">Overblik <small>3</small></h2><table><tr><th>Løn</th><td class="num">40.000</td></tr></table><ul><li><strong>Godkend</strong><small>Investments</small></li></ul><svg><text>x</text></svg><button>Gem</button></section>`;
  assert.equal(htmlToText(html), '### Overblik 3\n| Løn | 40.000 |\n- Godkend Investments Gem');
});
