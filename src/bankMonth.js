// The monthly bank import done from a chat (scripts/bank_month.mjs): a Jyske Bank export is
// read, the new postings are labelled with the app's own categories, shown for review, and
// saved only on the owner's "go". Pure functions (no DOM, no network) so they can be tested.
//
// Labels are not stored on the postings: the app works each posting's category out every time
// (`classify` in spending.js), and a category picked by hand lives in app_state
// household.bankOverrides = { 'konto|noegle': category }. So "labelling" a posting means: show the
// app's guess, and save an override only where the reviewer picks something else.

import { classify, rowKey } from './spending.js';

/** The app's fallbacks, used when no rule matched: worth a second look before saving. */
export const UNSURE = { other: true, private: true, income: true };

/**
 * The new postings with the category the app would give them. `known` = postings already stored
 * (so transfers between our own accounts are matched across the old and new rows), `household`
 * = app_state.household (account owners/roles, overrides, trips), `labels` = { key: category }
 * picked in the chat, which win over the app's guess.
 * Returns [{ ...row, key, owner, category, guess, unsure, changed }], oldest first.
 */
export function labelNew(fresh = [], known = [], household = {}, labels = {}) {
  const h = household || {};
  const all = [...known, ...fresh];
  const items = classify(all, h.bankAccounts || {}, h.bankOverrides || {}, h.trips || []);
  const freshKeys = new Set(fresh.map(rowKey));
  return items
    .filter((it) => freshKeys.has(it.key))
    .map((it) => {
      const picked = labels[it.key];
      const category = picked || it.category;
      return {
        ...it,
        guess: it.category,
        category,
        changed: Boolean(picked && picked !== it.category),
        unsure: !picked && UNSURE[it.category] === true && !it.flow,
      };
    })
    .sort((a, b) => a.dato.localeCompare(b.dato) || a.konto_nummer.localeCompare(b.konto_nummer));
}

/** The overrides to save: only the postings whose picked category differs from the app's guess. */
export function overridesFor(labelled = []) {
  return Object.fromEntries(labelled.filter((it) => it.changed).map((it) => [it.key, it.category]));
}

/** Count and sum per category (money out as a positive figure), largest first. */
export function totalsByCategory(labelled = []) {
  const out = new Map();
  for (const it of labelled) {
    const t = out.get(it.category) || { category: it.category, count: 0, out: 0, in: 0 };
    t.count += 1;
    if (it.beloeb < 0) t.out += -it.beloeb;
    else t.in += it.beloeb;
    out.set(it.category, t);
  }
  return [...out.values()].sort((a, b) => b.out + b.in - (a.out + a.in));
}

/** SQL string literal. */
export const lit = (v) => (v === null || v === undefined ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/**
 * The SQL that saves one import: the bank_importer row and its postings (a posting already stored
 * is skipped by the unique konto_nummer + noegle), as one statement so it all goes in or nothing.
 */
export function insertSql({ id, fileName, period, accounts, rows, total }) {
  const cols = ['import_id', 'konto_nummer', 'konto_navn', 'dato', 'tekst', 'beloeb', 'saldo', 'afstemt', 'hovedkategori', 'kategori', 'kommentar', 'noegle'];
  const values = rows.map(
    (r) =>
      `(${[
        lit(id),
        lit(r.konto_nummer),
        lit(r.konto_navn),
        lit(r.dato),
        lit(r.tekst),
        Number(r.beloeb).toFixed(2),
        r.saldo === null || r.saldo === undefined ? 'null' : Number(r.saldo).toFixed(2),
        lit(r.afstemt),
        lit(r.hovedkategori),
        lit(r.kategori),
        lit(r.kommentar),
        lit(r.noegle),
      ].join(', ')})`
  );
  const imp = `insert into public.bank_importer (id, filnavn, storage_sti, fra, til, konti, antal_raekker, nye, dubletter)
  values (${lit(id)}, ${lit(fileName)}, null, ${lit(period.fra)}, ${lit(period.til)}, array[${accounts.map(lit).join(', ')}]::text[], ${total}, ${rows.length}, ${total - rows.length})`;
  if (!values.length) return `${imp};`;
  return `with imp as (${imp} returning id)
insert into public.bank_transaktioner (${cols.join(', ')})
select v.import_id::uuid, v.konto_nummer, v.konto_navn, v.dato::date, v.tekst, v.beloeb::numeric, v.saldo::numeric, v.afstemt, v.hovedkategori, v.kategori, v.kommentar, v.noegle
from (values ${values.join(',\n  ')}) as v(${cols.join(', ')})
where exists (select 1 from imp)
on conflict (konto_nummer, noegle) do nothing
returning id;`;
}

/** SQL that adds overrides to app_state.household.bankOverrides (and bumps updated_at so the phones pull it). */
export function overridesSql(overrides = {}) {
  if (!Object.keys(overrides).length) return '';
  return `update public.app_state
set state = jsonb_set(state, '{household,bankOverrides}', coalesce(state->'household'->'bankOverrides', '{}'::jsonb) || ${lit(JSON.stringify(overrides))}::jsonb, true),
    updated_at = now()
where id = 1
returning updated_at;`;
}
