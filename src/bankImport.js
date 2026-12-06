// Jyske Bank transaction exports (CSV): parsing, duplicates and gaps.
// Pure functions (no DOM, no network) so they can be tested in Node.
//
// The export looks like:
//   Dato;Tekst;Beløb;Saldo;Afstemt;Kontonummer;Kontonavn;Hovedkategori;Kategori;Kommentar
//   01.12.2026;BS E/F KIRSTEINSGADE 4;-4.617,97;110.716,14;;5096 1973596;Fælles budgetkonto;Bolig;...
// and the file name carries the period it covers: Fælles_budgetkonto_2024-11-01-2026-12-06.csv.
//
// A row is identified by account + date + text + amount + balance after it (Saldo): two
// identical payments on the same day still differ in Saldo, while the same row in two
// overlapping exports is the same. Rows that are identical on all of these get #2, #3, ...

import { parseCsv, parseDate, parseNumber } from './csvImport.js';

const COLUMNS = {
  dato: 'dato',
  tekst: 'tekst',
  beloeb: 'beløb',
  saldo: 'saldo',
  afstemt: 'afstemt',
  konto_nummer: 'kontonummer',
  konto_navn: 'kontonavn',
  hovedkategori: 'hovedkategori',
  kategori: 'kategori',
  kommentar: 'kommentar',
};
const REQUIRED = ['dato', 'tekst', 'beloeb', 'konto_nummer'];

const DAY = 86400000;
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

/** 2026-12-06 → 6.12.2026 */
export const daDate = (iso) => {
  const [y, m, d] = String(iso).split('-');
  return `${Number(d)}.${Number(m)}.${y}`;
};

/** The period in a Jyske file name ("..._2024-11-01-2026-12-06.csv"), or null. */
export function periodFromFileName(name) {
  const m = String(name || '').match(/(\d{4}-\d{2}-\d{2})-(\d{4}-\d{2}-\d{2})(?!.*\d{4}-\d{2}-\d{2})/);
  if (!m) return null;
  const [fra, til] = [parseDate(m[1]), parseDate(m[2])];
  return fra && til && fra <= til ? { fra, til } : null;
}

/**
 * Parses a Jyske Bank export. Returns { rows, period: { fra, til }, accounts: [{ konto_nummer,
 * konto_navn, rows }], errors: [] }. rows are newest first as in the file, each with `noegle`.
 */
export function parseJyskeCsv(text, fileName = '') {
  const errors = [];
  const table = parseCsv(String(text).replace(/^﻿/, ''), ';').filter((r) => r.some((c) => String(c).trim()));
  if (!table.length) return { rows: [], period: null, accounts: [], errors: ['Filen er tom.'] };
  const header = table[0].map((h) => String(h).trim().toLowerCase());
  const index = Object.fromEntries(Object.entries(COLUMNS).map(([k, label]) => [k, header.indexOf(label)]));
  const missing = REQUIRED.filter((k) => index[k] < 0).map((k) => COLUMNS[k]);
  if (missing.length) {
    return {
      rows: [],
      period: null,
      accounts: [],
      errors: [`Det ligner ikke en eksport fra Jyske Bank: kolonnen ${missing.join(', ')} mangler.`],
    };
  }

  const seen = new Map();
  const rows = [];
  table.slice(1).forEach((cells, i) => {
    const get = (k) => (index[k] >= 0 ? String(cells[index[k]] ?? '').trim() : '');
    const dato = parseDate(get('dato'));
    const beloeb = parseNumber(get('beloeb'));
    if (!dato || beloeb === null) {
      errors.push(`Linje ${i + 2} kan ikke læses (dato "${get('dato')}", beløb "${get('beloeb')}").`);
      return;
    }
    const saldo = parseNumber(get('saldo'));
    const row = {
      konto_nummer: get('konto_nummer'),
      konto_navn: get('konto_navn') || null,
      dato,
      tekst: get('tekst'),
      beloeb,
      saldo,
      afstemt: get('afstemt') || null,
      hovedkategori: get('hovedkategori') || null,
      kategori: get('kategori') || null,
      kommentar: get('kommentar') || null,
    };
    const base = [row.dato, row.tekst, row.beloeb.toFixed(2), saldo === null ? '' : saldo.toFixed(2)].join('|');
    const key = `${row.konto_nummer}|${base}`;
    const n = (seen.get(key) || 0) + 1;
    seen.set(key, n);
    row.noegle = n > 1 ? `${base}#${n}` : base;
    rows.push(row);
  });

  if (!rows.length && !errors.length) errors.push('Filen har ingen posteringer.');
  const dates = rows.map((r) => r.dato).sort();
  const fromName = periodFromFileName(fileName);
  const period = fromName || (dates.length ? { fra: dates[0], til: dates[dates.length - 1] } : null);
  if (fromName && dates.length && (dates[0] < fromName.fra || dates[dates.length - 1] > fromName.til)) {
    errors.push(`Filen har posteringer uden for perioden i filnavnet (${daDate(fromName.fra)}–${daDate(fromName.til)}).`);
  }

  const byAccount = new Map();
  for (const r of rows) {
    if (!byAccount.has(r.konto_nummer)) byAccount.set(r.konto_nummer, { konto_nummer: r.konto_nummer, konto_navn: r.konto_navn, rows: 0 });
    byAccount.get(r.konto_nummer).rows += 1;
  }
  return { rows, period, accounts: [...byAccount.values()], errors };
}

/**
 * How far each account is covered by earlier imports: { konto_nummer: til } (the latest `til`
 * of an import that included the account). imports = [{ fra, til, konti: [konto_nummer] }].
 */
export function coverage(imports) {
  const out = {};
  for (const imp of imports || []) {
    for (const k of imp.konti || []) if (!out[k] || imp.til > out[k]) out[k] = imp.til;
  }
  return out;
}

/**
 * Days the file would leave out: for each account already imported, the file must start no
 * later than the day after the last day covered. Returns [{ konto_nummer, konto_navn, fra, til }]
 * of the missing days (empty when the file joins up).
 */
export function missingDays(parsed, covered) {
  if (!parsed.period) return [];
  const gaps = [];
  for (const a of parsed.accounts) {
    const last = covered[a.konto_nummer];
    if (last && parsed.period.fra > addDays(last, 1)) {
      gaps.push({ konto_nummer: a.konto_nummer, konto_navn: a.konto_navn, fra: addDays(last, 1), til: addDays(parsed.period.fra, -1) });
    }
  }
  return gaps;
}

/** Splits the file's rows into new ones and ones already stored (existing: Set of "konto|noegle"). */
export function splitDuplicates(rows, existing) {
  const fresh = [];
  const duplicates = [];
  for (const r of rows) (existing.has(`${r.konto_nummer}|${r.noegle}`) ? duplicates : fresh).push(r);
  return { fresh, duplicates };
}

/**
 * Whether it is time to upload: from the 1st of a month, every account should be covered up to
 * the last day of the month before. Returns null when up to date, else { until, accounts }.
 * accounts = [{ konto_nummer, til }] that are behind (all known accounts, or [] for none yet).
 */
export function uploadDue(covered, today) {
  const until = addDays(`${today.slice(0, 7)}-01`, -1);
  const behind = Object.entries(covered)
    .filter(([, til]) => til < until)
    .map(([konto_nummer, til]) => ({ konto_nummer, til }));
  if (!Object.keys(covered).length) return { until, accounts: [] };
  return behind.length ? { until, accounts: behind } : null;
}
