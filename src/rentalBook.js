// The rental properties' facts (supabase/udlejning.sql), read in one go. Views read `rentalBook`
// and work everything out with src/rental.js; main.js fills it (loadRentals). A table that cannot
// be read (not created yet) just leaves its list empty.

export const rentalBook = {
  ready: false, // true once `ejendom` (with its `type` column) could be read
  properties: [], // ejendom rows
  owners: [], // ejendomsejer
  taxScheme: [], // ejendom_skatteordning
  accounts: [], // ejendom_bankkonto
  registration: [], // ejendom_tinglysning
  lawyer: [], // ejendom_advokat
  fees: [], // ejendom_gebyr
  refunds: [], // ejendom_refusion
  improvements: [], // ejendom_forbedring
  leases: [], // lejemaal
  rent: [], // lejemaal_husleje
  aconto: [], // lejemaal_aconto
  settlements: [], // lejemaal_aconto_afregning
  deposit: [], // lejemaal_depositum
  prepaid: [], // lejemaal_forudbetalt
  npi: [], // nettoprisindeks
  priceIndex: [], // ejendom_prisindeks
};

const TABLES = {
  properties: 'ejendom',
  owners: 'ejendomsejer',
  taxScheme: 'ejendom_skatteordning',
  accounts: 'ejendom_bankkonto',
  registration: 'ejendom_tinglysning',
  lawyer: 'ejendom_advokat',
  fees: 'ejendom_gebyr',
  refunds: 'ejendom_refusion',
  improvements: 'ejendom_forbedring',
  leases: 'lejemaal',
  rent: 'lejemaal_husleje',
  aconto: 'lejemaal_aconto',
  settlements: 'lejemaal_aconto_afregning',
  deposit: 'lejemaal_depositum',
  prepaid: 'lejemaal_forudbetalt',
  npi: 'nettoprisindeks',
  priceIndex: 'ejendom_prisindeks',
};

export async function loadRentals(sb) {
  const keys = Object.keys(TABLES);
  const results = await Promise.all(keys.map((k) => sb.from(TABLES[k]).select('*')));
  keys.forEach((k, i) => {
    rentalBook[k] = results[i].error ? [] : results[i].data || [];
  });
  rentalBook.ready = !results[0].error && rentalBook.properties.some((p) => 'type' in p);
  return rentalBook;
}
