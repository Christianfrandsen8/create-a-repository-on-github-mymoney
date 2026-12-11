#!/usr/bin/env node
// Monthly bank import from a chat session: a Jyske Bank export (CSV) → the new postings, labelled
// with the app's categories → preview → saved to bank_importer / bank_transaktioner on --apply.
//
//   NODE_USE_ENV_PROXY=1 node scripts/bank_month.mjs <export.csv> [more.csv ...]
//       [--name "Fælles_budgetkonto_2026-12-01-2026-12-31.csv"]  file name with the period, when the
//                                                               uploaded file lost it (one file only)
//       [--labels labels.json]   { "konto|noegle": "category" } picked in the chat
//       [--out preview.md]       write the preview there as well
//       [--apply]                save (only after the owner's "go")
//
// A rental's own account (ejendom_bankkonto) is labelled with the rental's categories instead
// (src/rentalCash.js: husleje, ejerforening, laan, ...); a pick there goes to udlejning_kategori.
//
// Without --apply nothing is written. Talks to the database through the Supabase Management API
// (api.supabase.com; in the cloud environment the proxy adds the token, elsewhere set
// SUPABASE_ACCESS_TOKEN). The original file is not put in the storage bucket from here (the
// project's own host is not reachable from cloud sessions), so storage_sti stays empty.
// Loan payments among the new postings are not registered here: the app lists them under
// Opgaver ("Registrér" on the Lån page), with the bank's split shown before saving.

import { readFileSync, writeFileSync } from 'node:fs';
import { basename } from 'node:path';
import { randomUUID } from 'node:crypto';
import { decodeCsvBytes } from '../src/csvImport.js';
import { coverage, daDate, missingDays, parseJyskeCsv, splitDuplicates } from '../src/bankImport.js';
import { insertSql, labelNew, lit, overridesFor, overridesSql, totalsByCategory } from '../src/bankMonth.js';
import { ALL_CATEGORIES } from '../src/spending.js';
import { categoryLabels } from '../src/sharedCostsView.js';
import { RENTAL_LABELS, categorizeRental } from '../src/rentalCash.js';
import { rentalContext } from '../src/rentalCashBook.js';

const PROJECT = process.env.SUPABASE_PROJECT || 'btsvtxlwgrikkoonewcg';

async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN || 'injected-by-proxy'}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database ${res.status}: ${text}`);
  return JSON.parse(text);
}

/** The rentals' facts as rentalBook / rentalCashBook hold them, to guess the rental postings. */
async function rentalBooks() {
  const read = async (table) => {
    try {
      return await sql(`select * from public.${table}`);
    } catch {
      return [];
    }
  };
  const [accounts, properties, leases, rent, aconto, deposit, prepaid, improvements, owners, loans, loanPayments, picks] = await Promise.all(
    ['ejendom_bankkonto', 'ejendom', 'lejemaal', 'lejemaal_husleje', 'lejemaal_aconto', 'lejemaal_depositum', 'lejemaal_forudbetalt', 'ejendom_forbedring', 'ejendomsejer', 'laan', 'laan_betalinger', 'udlejning_kategori'].map(read)
  );
  const dates = (rows) => rows.map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? v.slice(0, 10) : v])));
  return {
    book: { leases: dates(leases), rent: dates(rent), aconto: dates(aconto), deposit: dates(deposit), prepaid: dates(prepaid), improvements: dates(improvements), owners: dates(owners) },
    cash: { ready: true, accounts: dates(accounts), postings: [], picks, loanPayments: loanPayments, loans },
    properties: properties.filter((p) => p.type === 'udlejning'),
  };
}

function args(argv) {
  const out = { files: [], labels: null, out: null, name: null, apply: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--labels') out.labels = argv[++i];
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--name') out.name = argv[++i];
    else out.files.push(a);
  }
  return out;
}

const kr = (v) => {
  const n = Number(v) || 0;
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
};
const cell = (s) => String(s ?? '').replace(/\|/g, '/');

async function main() {
  const opt = args(process.argv.slice(2));
  if (!opt.files.length) throw new Error('Usage: node scripts/bank_month.mjs <export.csv> [--name file_with_period.csv] [--labels labels.json] [--apply]');
  if (opt.name && opt.files.length > 1) throw new Error('--name works with one file only.');

  const [state] = await sql('select state->\'household\' as household from public.app_state where id = 1');
  const household = state?.household || {};
  const names = { ...Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c.label])), ...categoryLabels(household) };
  const imports = await sql('select fra::text, til::text, konti from public.bank_importer');
  const covered = coverage(imports);
  const labels = opt.labels ? JSON.parse(readFileSync(opt.labels, 'utf8')) : {};
  const rentals = await rentalBooks();
  const rentalKonti = new Set(rentals.cash.accounts.map((a) => a.konto));
  const isRental = (key) => rentalKonti.has(key.split('|')[0]);
  for (const [key, cat] of Object.entries(labels)) {
    const known = isRental(key) ? RENTAL_LABELS : names;
    if (!known[cat]) throw new Error(`Unknown category "${cat}" for ${key}. Known: ${Object.keys(known).join(', ')}`);
  }
  // The rental accounts' new postings with the rental categories (picks in --labels win).
  const rentalLabel = (fresh) => {
    const out = new Map();
    for (const property of rentals.properties) {
      const ctx = rentalContext(property, rentals.book, { ...rentals.cash, postings: fresh });
      const picks = [...ctx.picks, ...Object.entries(labels).filter(([k]) => isRental(k)).map(([k, kategori]) => ({ bank_konto: k.split('|')[0], bank_noegle: k.split('|').slice(1).join('|'), kategori }))];
      for (const it of categorizeRental(ctx.postings, { ...ctx, picks })) out.set(it.key, it);
    }
    return out;
  };

  const lines = [];
  const plans = [];
  for (const file of opt.files) {
    const fileName = opt.name || basename(file);
    const parsed = parseJyskeCsv(decodeCsvBytes(readFileSync(file)), fileName);
    lines.push(`## ${fileName}`);
    if (parsed.errors.length) {
      lines.push('Cannot be used:', ...parsed.errors.map((e) => `- ${e}`), '');
      continue;
    }
    const gaps = missingDays(parsed, covered);
    const konti = parsed.accounts.map((a) => a.konto_nummer);
    const stored = await sql(
      `select konto_nummer, konto_navn, dato::text, tekst, beloeb::float8 as beloeb, hovedkategori, kategori, noegle
       from public.bank_transaktioner where dato >= (${lit(parsed.period.fra)}::date - 120)`
    );
    const existing = new Set(stored.filter((r) => konti.includes(r.konto_nummer)).map((r) => `${r.konto_nummer}|${r.noegle}`));
    const { fresh, duplicates } = splitDuplicates(parsed.rows, existing);
    lines.push(
      `${daDate(parsed.period.fra)}–${daDate(parsed.period.til)} · ${parsed.accounts.map((a) => `${a.konto_navn || ''} (${a.konto_nummer})`).join(', ')}`,
      `${parsed.rows.length} postings: **${fresh.length} new**, ${duplicates.length} already stored.`,
      ''
    );
    if (gaps.length) {
      lines.push('**Refused: days missing.**', ...gaps.map((g) => `- ${g.konto_navn || g.konto_nummer}: ${daDate(g.fra)}–${daDate(g.til)}`), '');
      continue;
    }
    const rentalItems = rentalLabel(fresh);
    const labelled = labelNew(fresh, stored, household, labels).map((it) => {
      const r = rentalItems.get(it.key);
      return r ? { ...it, rental: true, guess: r.guess, category: r.category, changed: r.category !== r.guess, unsure: r.unsure } : it;
    });
    lines.push('| Kategori | Antal | Ud | Ind |', '|---|--:|--:|--:|');
    const nameOf = (it) => (it.rental ? `Udlejning: ${RENTAL_LABELS[it.category] || it.category}` : names[it.category] || it.category);
    for (const t of totalsByCategory(labelled.map((it) => ({ ...it, category: nameOf(it) })))) lines.push(`| ${t.category} | ${t.count} | ${kr(t.out)} | ${kr(t.in)} |`);
    lines.push('', '| Dato | Konto | Tekst | Beløb | Kategori | |', '|---|---|---|--:|---|---|');
    for (const it of labelled) {
      const mark = it.changed ? `✎ (app: ${(it.rental ? RENTAL_LABELS : names)[it.guess] || it.guess})` : it.unsure ? '?' : '';
      lines.push(`| ${daDate(it.dato)} | ${cell(it.konto_navn || it.konto_nummer)} | ${cell(it.tekst)} | ${kr(it.beloeb)} | ${nameOf(it)} | ${mark} |`);
    }
    lines.push('', 'Keys of the postings marked ?:', ...labelled.filter((it) => it.unsure).map((it) => `- \`${it.key}\``), '');
    plans.push({ fileName, parsed, fresh, labelled });
  }

  const overrides = Object.assign({}, ...plans.map((p) => overridesFor(p.labelled.filter((it) => !it.rental))));
  const rentalPicks = plans.flatMap((p) => p.labelled.filter((it) => it.rental && it.changed));
  lines.push(`Overrides to save: ${Object.keys(overrides).length}`, `Rental categories to save (udlejning_kategori): ${rentalPicks.length}`);
  const preview = lines.join('\n');
  console.log(preview);
  if (opt.out) writeFileSync(opt.out, `${preview}\n`);

  if (!opt.apply) {
    console.log('\nNothing saved (no --apply).');
    return;
  }
  if (plans.length !== opt.files.length) throw new Error('Not saved: a file above cannot be used.');
  for (const p of plans) {
    const inserted = await sql(
      insertSql({ id: randomUUID(), fileName: p.fileName, period: p.parsed.period, accounts: p.parsed.accounts.map((a) => a.konto_nummer), rows: p.fresh, total: p.parsed.rows.length })
    );
    console.log(`Saved ${p.fileName}: ${Array.isArray(inserted) ? inserted.length : 0} postings.`);
  }
  const q = overridesSql(overrides);
  if (q) {
    await sql(q);
    console.log(`Saved ${Object.keys(overrides).length} categories to app_state (household.bankOverrides).`);
  }
  if (rentalPicks.length) {
    await sql(
      `insert into public.udlejning_kategori (bank_konto, bank_noegle, kategori) values ${rentalPicks
        .map((it) => `(${lit(it.konto_nummer)}, ${lit(it.noegle)}, ${lit(it.category)})`)
        .join(', ')} on conflict (bank_konto, bank_noegle) do update set kategori = excluded.kategori`
    );
    console.log(`Saved ${rentalPicks.length} rental categories (udlejning_kategori).`);
  }
}

main().catch((e) => {
  console.error(e.message || e);
  process.exit(1);
});
