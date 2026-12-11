// Loans from the database (laan, laan_satser, laan_betalinger) and bank payments to them that
// are not registered yet. Views read `loanBook`; main.js fills it (loadLoans).

import { loanFromDb, matchLoanPayments } from './mortgage.js';
import { ejendomsejere, ejendomsskatBook, ejendomsvurderinger } from './ejendomsskat.js';

/** The home's name in the property tables (ejendom, ejendomsskat, ejendomsejer, ...). */
export const HOME = 'Hjem';

export const loanBook = {
  ready: false, // false until the tables can be read (e.g. not created yet)
  loans: [], // loanFromDb(...) per loan of the home ('Hjem'): every home page reads only these
  rentalLoans: [], // loanFromDb(...) per loan of a rental (loan.ejendom = its ejendom row)
  postings: [], // the bank's postings in the loans' bank categories (the actual payments), oldest first
  unmatched: [], // laan_betalinger rows found in the bank's transactions, not saved yet
  housing: [], // bank transactions that may be husleje (see HOUSING_BUCKETS in mortgage.js)
  propertyTaxReady: false, // false until the ejendomsskat table can be read
  propertyTax: null, // ejendomsskatBook(...) of the home ('Hjem'): the documents' lines, the valuations and the owners
  rentalPropertyTax: {}, // { ejendom: ejendomsskatBook(...) } for each rental (its grundskyld)
  propertiesReady: false, // false until the ejendom table can be read
  properties: {}, // ejendom rows by name ('Hjem'): purchase price (koebspris) and size (areal_m2)
  busy: false,
};

/** Reads the loans, their rates and paid terms, then looks for bank payments not registered yet. */
export async function loadLoans(sb) {
  const [laan, satser, betalinger, ejendomsskat, vurdering, ejere, ejendom, housing] = await Promise.all([
    sb.from('laan').select('*').order('oprettet', { ascending: true }),
    sb.from('laan_satser').select('*').order('gaelder_fra', { ascending: true }),
    sb.from('laan_betalinger').select('*').order('termin', { ascending: true }),
    sb.from('ejendomsskat').select('*').order('aar', { ascending: true }),
    sb.from('ejendomsvurdering').select('*').order('vurderingsaar', { ascending: true }),
    sb.from('ejendomsejer').select('*').order('fra', { ascending: true }),
    sb.from('ejendom').select('*'),
    sb
      .from('bank_transaktioner')
      .select('konto_nummer, dato, tekst, beloeb, hovedkategori, kategori')
      .or('hovedkategori.eq.Bolig,tekst.ilike.*indbo*,tekst.ilike.*ejerskift*') // see HOUSING_BUCKETS
      .order('dato', { ascending: true }),
  ]);
  loanBook.propertiesReady = !ejendom.error;
  loanBook.properties = Object.fromEntries((ejendom.error ? [] : ejendom.data || []).map((r) => [r.ejendom, r]));
  loanBook.propertyTaxReady = !ejendomsskat.error;
  // One book per property: the home's ('Hjem', also rows with no ejendom) in propertyTax, each
  // rental's in rentalPropertyTax, so a rental's owners and grundskyld never reach the home's figures.
  const ofProperty = (rows, name) => (rows || []).filter((r) => (r.ejendom || HOME) === name);
  const bookFor = (name) =>
    ejendomsskatBook(ofProperty(ejendomsskat.data, name), {
      valuations: vurdering.error ? [] : ejendomsvurderinger(ofProperty(vurdering.data, name)),
      owners: ejere.error ? [] : ejendomsejere(ofProperty(ejere.data, name)),
    });
  loanBook.propertyTax = ejendomsskat.error ? null : bookFor(HOME);
  const others = ejendomsskat.error ? [] : [...new Set([...(ejendomsskat.data || []), ...(ejere.data || [])].map((r) => r.ejendom).filter((n) => n && n !== HOME))];
  loanBook.rentalPropertyTax = Object.fromEntries(others.map((n) => [n, bookFor(n)]));
  loanBook.ready = !laan.error && !satser.error && !betalinger.error;
  if (!loanBook.ready) {
    loanBook.loans = [];
    loanBook.rentalLoans = [];
    loanBook.unmatched = [];
    loanBook.postings = [];
    loanBook.housing = [];
    return loanBook;
  }
  const all = (laan.data || []).map((l) => loanFromDb(l, satser.data || [], betalinger.data || []));
  loanBook.loans = all.filter((l) => l.ejendom === 'Hjem');
  loanBook.rentalLoans = all.filter((l) => l.ejendom !== 'Hjem');
  const categories = [...new Set(all.map((l) => l.bankCategory).filter(Boolean))];
  loanBook.unmatched = [];
  loanBook.postings = [];
  loanBook.housing = housing.error ? [] : housing.data || [];
  if (categories.length) {
    const { data, error } = await sb
      .from('bank_transaktioner')
      .select('konto_nummer, noegle, dato, tekst, beloeb, kategori')
      .in('kategori', categories)
      .order('dato', { ascending: true });
    if (!error) {
      loanBook.postings = data || [];
      loanBook.unmatched = loanBook.loans.flatMap((l) => matchLoanPayments(l, loanBook.postings));
    }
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

/** Corrects one paid term (laan_betalinger) by its id, or adds one typed in by hand. */
export async function saveLoanPayment(sb, id, row) {
  const q = id ? sb.from('laan_betalinger').update(row).eq('id', id) : sb.from('laan_betalinger').insert(row);
  const { error } = await q;
  if (error) throw new Error(`Betalingen kunne ikke gemmes: ${error.message}`);
}

/** Deletes one paid term; the bank's posting then shows as not registered again. */
export async function deleteLoanPayment(sb, id) {
  const { error } = await sb.from('laan_betalinger').delete().eq('id', id);
  if (error) throw new Error(`Betalingen kunne ikke slettes: ${error.message}`);
}

/** Saves one rate (laan_satser): by its id, else a new row (one per loan and date). */
export async function saveLoanRate(sb, id, row) {
  const q = id ? sb.from('laan_satser').update(row).eq('id', id) : sb.from('laan_satser').upsert(row, { onConflict: 'laan_id,gaelder_fra' });
  const { error } = await q;
  if (error) throw new Error(`Satsen kunne ikke gemmes: ${error.message}`);
}

/** Deletes one rate. */
export async function deleteLoanRate(sb, id) {
  const { error } = await sb.from('laan_satser').delete().eq('id', id);
  if (error) throw new Error(`Satsen kunne ikke slettes: ${error.message}`);
}

/** Corrects the loan's own details (laan). */
export async function saveLoan(sb, id, row) {
  const { error } = await sb.from('laan').update(row).eq('id', id);
  if (error) throw new Error(`Lånet kunne ikke gemmes: ${error.message}`);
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

/** Saves a property's facts (purchase price, size); the same property is replaced field by field. */
export async function saveEjendom(sb, row) {
  const { error } = await sb.from('ejendom').upsert(row, { onConflict: 'ejendom' });
  if (error) throw new Error(`Ejendommen kunne ikke gemmes: ${error.message}`);
}

/** Saves one owner's share; the same property, owner and start date is replaced. */
export async function saveEjendomsejer(sb, row) {
  const { error } = await sb.from('ejendomsejer').upsert(row, { onConflict: 'ejendom,ejer,fra' });
  if (error) throw new Error(`Ejeren kunne ikke gemmes: ${error.message}`);
}
