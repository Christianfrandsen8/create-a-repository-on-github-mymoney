// Bank transactions (Jyske Bank exports): what is stored, and an upload waiting to be saved.
// Views read `bankBook`; main.js fills it (loadBank, prepareBankUpload, saveBankUpload).

import { decodeCsvBytes } from './csvImport.js';
import { coverage, missingDays, parseJyskeCsv, splitDuplicates } from './bankImport.js';
import { loadLoans, loanPaymentsIn, saveLoanPayments } from './loanBook.js';

const BUCKET = 'csv-imports';
const PAGE = 1000;

export const bankBook = {
  ready: false, // false until the tables can be read (e.g. not created yet)
  imports: [], // bank_importer rows, newest first
  covered: {}, // konto_nummer -> last day covered
  accountNames: {}, // konto_nummer -> konto_navn
  rows: [], // every stored posting (konto_nummer, dato, tekst, beloeb, hovedkategori, kategori), oldest first
  pending: null, // { file, parsed, gaps, fresh, duplicates, loanPayments } waiting for "Gem"
  busy: false,
  error: '',
};

/** Reads the imports (and account names) so the app knows how far each account is covered. */
export async function loadBank(sb) {
  const { data, error } = await sb.from('bank_importer').select('*').order('oprettet', { ascending: false });
  bankBook.ready = !error;
  bankBook.imports = error ? [] : data || [];
  bankBook.covered = coverage(bankBook.imports);
  if (!error && bankBook.imports.length) {
    const { data: names } = await sb.from('bank_transaktioner').select('konto_nummer, konto_navn').order('dato', { ascending: false }).limit(200);
    for (const n of names || []) if (n.konto_navn && !bankBook.accountNames[n.konto_nummer]) bankBook.accountNames[n.konto_nummer] = n.konto_navn;
  }
  bankBook.rows = !error && bankBook.imports.length ? await allRows(sb) : [];
  return bankBook;
}

/** Every stored posting, for the spending overview. */
async function allRows(sb) {
  const rows = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from('bank_transaktioner')
      .select('konto_nummer, dato, tekst, beloeb, hovedkategori, kategori')
      .order('dato', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) return rows;
    rows.push(...(data || []));
    if (!data || data.length < PAGE) break;
  }
  return rows;
}

async function existingKeys(sb, konti, fra, til) {
  const keys = new Set();
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await sb
      .from('bank_transaktioner')
      .select('konto_nummer, noegle')
      .in('konto_nummer', konti)
      .gte('dato', fra)
      .lte('dato', til)
      .range(from, from + PAGE - 1);
    if (error) throw new Error(error.message);
    for (const r of data || []) keys.add(`${r.konto_nummer}|${r.noegle}`);
    if (!data || data.length < PAGE) break;
  }
  return keys;
}

/** Reads a chosen file and works out what would be saved; nothing is written yet. */
export async function prepareBankUpload(sb, file) {
  const parsed = parseJyskeCsv(decodeCsvBytes(await file.arrayBuffer()), file.name);
  const pending = { file, parsed, gaps: [], fresh: [], duplicates: [], loanPayments: [] };
  if (!parsed.errors.length && parsed.rows.length) {
    pending.gaps = missingDays(parsed, bankBook.covered);
    const konti = parsed.accounts.map((a) => a.konto_nummer);
    const split = splitDuplicates(parsed.rows, await existingKeys(sb, konti, parsed.period.fra, parsed.period.til));
    pending.fresh = split.fresh;
    pending.duplicates = split.duplicates;
    // Payments to a loan among the new rows: registered on the loan together with the rows.
    pending.loanPayments = loanPaymentsIn(split.fresh);
  }
  bankBook.pending = pending;
  return pending;
}

const safeName = (name) => String(name || 'export.csv').normalize('NFKD').replace(/[^\w.-]+/g, '_');

/** Saves the pending upload: the original file, the import, and the new rows. */
export async function saveBankUpload(sb) {
  const p = bankBook.pending;
  if (!p || p.parsed.errors.length || p.gaps.length || !p.parsed.period) throw new Error('Der er ikke noget at gemme.');
  const id = crypto.randomUUID();
  const path = `bank/${new Date().toISOString().slice(0, 7)}/${id}-${safeName(p.file.name)}`;
  const upload = await sb.storage.from(BUCKET).upload(path, p.file, { contentType: p.file.type || 'text/csv', upsert: false });
  if (upload.error) throw new Error(`Filen kunne ikke gemmes: ${upload.error.message}`);
  const { error } = await sb.from('bank_importer').insert({
    id,
    filnavn: p.file.name,
    storage_sti: path,
    fra: p.parsed.period.fra,
    til: p.parsed.period.til,
    konti: p.parsed.accounts.map((a) => a.konto_nummer),
    antal_raekker: p.parsed.rows.length,
    nye: 0,
    dubletter: p.duplicates.length,
  });
  if (error) {
    await sb.storage.from(BUCKET).remove([path]);
    throw new Error(`Importen kunne ikke gemmes: ${error.message}`);
  }
  let inserted = 0;
  for (let i = 0; i < p.fresh.length; i += 500) {
    const chunk = p.fresh.slice(i, i + 500).map((r) => ({ ...r, import_id: id }));
    const { data, error: rowsError } = await sb
      .from('bank_transaktioner')
      .upsert(chunk, { onConflict: 'konto_nummer,noegle', ignoreDuplicates: true })
      .select('id');
    if (rowsError) throw new Error(`Filen er gemt, men posteringerne kunne ikke gemmes: ${rowsError.message}`);
    inserted += (data || []).length;
  }
  await sb.from('bank_importer').update({ nye: inserted, dubletter: p.parsed.rows.length - inserted }).eq('id', id);
  const loanPayments = await saveLoanPayments(sb, p.loanPayments);
  bankBook.pending = null;
  await loadBank(sb);
  await loadLoans(sb);
  return { inserted, duplicates: p.parsed.rows.length - inserted, loanPayments };
}
