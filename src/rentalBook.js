// The rental tables (supabase/udlejning.sql), read all at once. Views read `rentalBook`;
// main.js fills it (loadRentals). A table that is missing leaves `ready` false and the rentals
// fall back to the app state's hand-typed figures.

export const rentalBook = {
  ready: false,
  properties: [], // ejendom rows with type 'udlejning'
  owners: [], // ejendomsejer
  taxScheme: [],
  accounts: [],
  tinglysning: [],
  advokat: [],
  gebyr: [],
  refusion: [],
  forbedring: [],
  leases: [],
  husleje: [],
  aconto: [],
  depositum: [],
  forudbetalt: [],
  priceIndex: [],
};

const TABLES = {
  owners: 'ejendomsejer',
  taxScheme: 'ejendom_skatteordning',
  accounts: 'ejendom_bankkonto',
  tinglysning: 'ejendom_tinglysning',
  advokat: 'ejendom_advokat',
  gebyr: 'ejendom_gebyr',
  refusion: 'ejendom_refusion',
  forbedring: 'ejendom_forbedring',
  leases: 'lejemaal',
  husleje: 'lejemaal_husleje',
  aconto: 'lejemaal_aconto',
  depositum: 'lejemaal_depositum',
  forudbetalt: 'lejemaal_forudbetalt',
  priceIndex: 'ejendom_prisindeks',
};

export async function loadRentals(sb) {
  const keys = Object.keys(TABLES);
  const [props, ...rest] = await Promise.all([
    sb.from('ejendom').select('*').eq('type', 'udlejning'),
    ...keys.map((k) => sb.from(TABLES[k]).select('*')),
  ]);
  rentalBook.ready = !props.error && rest.every((r) => !r.error);
  rentalBook.properties = props.error ? [] : props.data || [];
  keys.forEach((k, i) => {
    rentalBook[k] = rest[i].error ? [] : rest[i].data || [];
  });
  return rentalBook;
}
