// Loans from the database (laan, laan_satser, laan_betalinger) and bank payments to them that
// are not registered yet. Views read `loanBook`; main.js fills it (loadLoans).

import { loanFromDb, matchLoanPayments } from './mortgage.js';
import { ejendomsejere, ejendomsskatBook, ejendomsvurderinger } from './ejendomsskat.js';

export const loanBook = {
  ready: false, // false until the tables can be read (e.g. not created yet)
  loans: [], // loanFromDb(...) per loan
  unmatched: [], // laan_betalinger rows found in the bank's transactions, not saved yet
  housing: [], // bank transactions that may be husleje (see HOUSING_BUCKETS in mortgage.js)
  propertyTaxReady: false, // false until the ejendomsskat table can be read
  propertyTax: null, // ejendomsskatBook(...): the documents' lines, the valuations and the owners
  busy: false,
};

/** Reads the loans, their rates and paid terms, then looks for bank payments not registered yet. */
export async function loadLoans(sb) {
  const [laan, satser, betalinger, ejendomsskat, vurdering, ejere] = await Promise.all([
    sb.from('laan').select('*').order('oprettet', { ascending: true }),
    sb.from('laan_satser').select('*').order('gaelder_fra', { ascending: true }),
    sb.from('laan_betalinger').select('*').order('termin', { ascending: true }),
    sb.from('ejendomsskat').select('*').order('aar', { ascending: true }),
    sb.from('ejendomsvurdering').select('*').order('vurderingsaar', { ascending: true }),
    sb.from('ejendomsejer').select('*').order('fra', { ascending: true }),
  ]);
  loanBook.propertyTaxReady = !ejendomsskat.error;
  loanBook.propertyTax = ejendomsskat.error
    ? null
    : ejendomsskatBook(ejendomsskat.data || [], {
        valuations: vurdering.error ? [] : ejendomsvurderinger(vurdering.data || []),
        owners: ejere.error ? [] : ejendomsejere(ejere.data || []),
      });
  loanBook.ready = !laan.error && !satser.error && !betalinger.error;
  if (!loanBook.ready) {
    loanBook.loans = [];
    loanBook.unmatched = [];
    loanBook.housing = [];
    return loanBook;
  }
  loanBook.loans = (laan.data || []).map((l) => loanFromDb(l, satser.data || [], betalinger.data || []));
  const categories = [...new Set(loanBook.loans.map((l) => l.bankCategory).filter(Boolean))];
  loanBook.unmatched = [];
  const housing = await sb
    .from('bank_transaktioner')
    .select('konto_nummer, dato, tekst, beloeb, hovedkategori, kategori')
    .or('hovedkategori.eq.Bolig,tekst.ilike.*indbo*,tekst.ilike.*ejerskift*') // see HOUSING_BUCKETS
    .order('dato', { ascending: true });
  loanBook.housing = housing.error ? [] : housing.data || [];
  if (categories.length) {
    const { data, error } = await sb
      .from('bank_transaktioner')
      .select('konto_nummer, noegle, dato, tekst, beloeb, kategori')
      .in('kategori', categories)
      .lt('beloeb', 0)
      .order('dato', { ascending: true });
    if (!error) loanBook.unmatched = loanBook.loans.flatMap((l) => matchLoanPayments(l, data || []));
  }
  return loanBook;
}

/** The loan payments a set of new bank rows would add (for the upload preview). */
export function loanPaymentsIn(bankRows) {
  return loanBook.loans.flatMap((l) => matchLoanPayments(l, bankRows));
}

/** Saves laan_betalinger rows (skips terms already registered). */
export async function saveLoanPayments(sb, rows) {
  if (!rows.length) return 0;
  const { data, error } = await sb
    .from('laan_betalinger')
    .upsert(rows, { onConflict: 'laan_id,termin', ignoreDuplicates: true })
    .select('id');
  if (error) throw new Error(`Betalingen på lånet kunne ikke gemmes: ${error.message}`);
  return (data || []).length;
}

/** Saves one ejendomsskat line from a document; the same property, year, owner, post and document is replaced. */
export async function saveEjendomsskat(sb, row) {
  const { error } = await sb.from('ejendomsskat').upsert(row, { onConflict: 'ejendom,aar,ejer,post,kilde_type' });
  if (error) throw new Error(`Ejendomsskatten kunne ikke gemmes: ${error.message}`);
}

/** Saves one valuation; the same property, year and status is replaced. */
export async function saveEjendomsvurdering(sb, row) {
  const { error } = await sb.from('ejendomsvurdering').upsert(row, { onConflict: 'ejendom,vurderingsaar,status' });
  if (error) throw new Error(`Vurderingen kunne ikke gemmes: ${error.message}`);
}

/** Saves one owner's share; the same property, owner and start date is replaced. */
export async function saveEjendomsejer(sb, row) {
  const { error } = await sb.from('ejendomsejer').upsert(row, { onConflict: 'ejendom,ejer,fra' });
  if (error) throw new Error(`Ejeren kunne ikke gemmes: ${error.message}`);
}
