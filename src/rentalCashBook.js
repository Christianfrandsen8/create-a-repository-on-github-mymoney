// The rentals' bank postings, read in one go: every posting (all dates) on an account in
// ejendom_bankkonto, the categories picked by hand (udlejning_kategori) and the loan payments
// that point at a posting (laan_betalinger). Views read `rentalCashBook`; main.js fills it.
// The maths is in src/rentalCash.js.

import { fetchAll } from './fetchAll.js';
import { categorizeRental, postingParts, rentalKey } from './rentalCash.js';

export const rentalCashBook = {
  ready: false, // true once udlejning_kategori could be read
  accounts: [], // ejendom_bankkonto
  postings: [], // bank_transaktioner of those accounts
  picks: [], // udlejning_kategori
  loanPayments: [], // laan_betalinger (filtered per property by rentalContext)
  loans: [], // laan
};

export async function loadRentalCash(sb) {
  const [accounts, picks, loans] = await Promise.all([
    sb.from('ejendom_bankkonto').select('*'),
    sb.from('udlejning_kategori').select('*'),
    sb.from('laan').select('*'),
  ]);
  rentalCashBook.ready = !picks.error && !accounts.error;
  rentalCashBook.accounts = accounts.error ? [] : accounts.data || [];
  rentalCashBook.picks = picks.error ? [] : picks.data || [];
  rentalCashBook.loans = loans.error ? [] : loans.data || [];
  const konti = [...new Set(rentalCashBook.accounts.map((a) => a.konto))];
  if (!konti.length) {
    rentalCashBook.postings = [];
    rentalCashBook.loanPayments = [];
    return rentalCashBook;
  }
  const [rows, pays] = await Promise.all([
    fetchAll(sb, 'bank_transaktioner', 'konto_nummer, konto_navn, dato, tekst, beloeb, saldo, hovedkategori, kategori, noegle', (q) =>
      q.in('konto_nummer', konti).order('dato', { ascending: true })
    ),
    sb.from('laan_betalinger').select('*'),
  ]);
  rentalCashBook.postings = rows.data || [];
  rentalCashBook.loanPayments = pays.error ? [] : pays.data || [];
  return rentalCashBook;
}

/** Saves a category picked by hand; the app's own guess (or '') removes the pick. */
export async function saveRentalPick(sb, key, kategori, guess) {
  const [bank_konto, ...rest] = key.split('|');
  const bank_noegle = rest.join('|');
  const drop = !kategori || kategori === guess;
  const q = drop
    ? sb.from('udlejning_kategori').delete().eq('bank_konto', bank_konto).eq('bank_noegle', bank_noegle)
    : sb.from('udlejning_kategori').upsert({ bank_konto, bank_noegle, kategori }, { onConflict: 'bank_konto,bank_noegle' });
  const { error } = await q;
  if (error) throw error;
  rentalCashBook.picks = rentalCashBook.picks.filter((p) => !(p.bank_konto === bank_konto && p.bank_noegle === bank_noegle));
  if (!drop) rentalCashBook.picks.push({ bank_konto, bank_noegle, kategori });
}

/** The context categorizeRental needs for one property: its leases, rent, aconto and loans. */
export function rentalContext(property, book, cash = rentalCashBook) {
  const name = property.ejendom;
  const leases = (book.leases || []).filter((l) => l.ejendom === name);
  const ids = new Set(leases.map((l) => l.id));
  const konti = new Set(cash.accounts.filter((a) => a.ejendom === name).map((a) => a.konto));
  const loans = cash.loans.filter((l) => (l.ejendom ? l.ejendom === name : konti.has(l.bank_konto)));
  const loanIds = new Set(loans.map((l) => l.id));
  return {
    konti,
    leases,
    husleje: (book.rent || []).filter((r) => ids.has(r.lejemaal_id)),
    aconto: (book.aconto || []).filter((r) => ids.has(r.lejemaal_id)),
    depositum: (book.deposit || []).filter((r) => ids.has(r.lejemaal_id)),
    forudbetalt: (book.prepaid || []).filter((r) => ids.has(r.lejemaal_id)),
    forbedring: (book.improvements || []).filter((r) => r.ejendom === name),
    owners: (book.owners || []).filter((o) => o.ejendom === name),
    loans,
    loanPayments: cash.loanPayments.filter((p) => konti.has(p.bank_konto) || loanIds.has(p.laan_id)),
    picks: cash.picks.filter((p) => konti.has(p.bank_konto)),
    postings: cash.postings.filter((r) => konti.has(r.konto_nummer)),
  };
}

/**
 * The rentals' postings for the Tax tab (taxes.js `rentalPostings`): rows, categoryOf and partsOf,
 * where a posting split by postingParts counts per part (loan parts all count as 'laan').
 */
export function rentalTaxPostings(book, cash = rentalCashBook) {
  const byKey = new Map();
  for (const property of (book.properties || []).filter((p) => p.type === 'udlejning')) {
    const ctx = rentalContext(property, book, cash);
    for (const it of categorizeRental(ctx.postings, ctx)) byKey.set(it.key, { it, ctx });
  }
  const find = (p) => byKey.get(p.key || rentalKey(p));
  const LOAN = new Set(['renter', 'afdrag', 'ydelse']);
  return {
    rows: [...byKey.values()].map((x) => x.it),
    categoryOf: (p) => (find(p) ? find(p).it.category : null),
    partsOf: (p) => {
      const x = find(p);
      return x ? postingParts(x.it, x.ctx).map((part) => ({ category: LOAN.has(part.line) ? 'laan' : part.line, amount: part.kr })) : [];
    },
  };
}
