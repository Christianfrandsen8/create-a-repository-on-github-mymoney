import test from 'node:test';
import assert from 'node:assert/strict';
import { airbnbDb, airbnbSource, bookingToRow, loadAirbnb, monthToRow, reviewToRow, rowToBooking, rowToMonth, rowToReview, saveAirbnb } from '../src/airbnbDb.js';
import { parseAirbnbCsv } from '../src/airbnb.js';

const CSV = [
  'Dato,Type,Bekræftelseskode,Bookingdato,Startdato,Slutdato,Nætter,Gæst,Opslag,Oplysninger,Henvisningskode,Valuta,Beløb,Udbetalt,Servicegebyr,Gebyr for Hurtig betaling,Rengøringsgebyr,Bruttoindtjening,Skat overført af Airbnb,Indtjeningsår',
  '03/02/2027,Reservation,AAA111,01/10/2027,03/01/2027,03/04/2027,3,Test Person,Flat in Copenhagen,,,DKK,806.25,,"193,75",,50.00,1000.00,0.00,',
].join('\n');

test('a booking survives the trip to the table and back, without the guest', () => {
  const [b] = parseAirbnbCsv(CSV).bookings;
  const row = bookingToRow(b, 'imp-1');
  assert.deepEqual(
    [row.code, row.kind, row.listing, row.payout_date, row.check_in, row.nights, row.gross, row.fee, row.cleaning, row.payout, row.source, row.import_id],
    ['AAA111', 'booking', 'home', '2027-03-02', '2027-03-01', 3, 1000, 193.75, 50, 806.25, 'csv', 'imp-1']
  );
  assert.equal(JSON.stringify(row).includes('Test Person'), false);
  const back = rowToBooking({ ...row, gross: '1000.00', fee: '193.75', payout: '806.25' });
  for (const k of ['id', 'kind', 'payoutDate', 'checkIn', 'checkOut', 'nights', 'propertyId', 'gross', 'fee', 'cleaning', 'payout']) assert.deepEqual(back[k], b[k], k);
  // A typed-in booking (only date, nights, payout) becomes a manual row with gross = payout.
  const manual = bookingToRow({ id: 'air-x1', checkIn: '2026-06-10', nights: 2, payout: 900, propertyId: 'home' });
  assert.deepEqual([manual.code, manual.source, manual.payout_date, manual.gross], ['air-x1', 'manual', '2026-06-10', 900]);
});

test('months and reviews map to the table and back', () => {
  const m = { month: '2023-05', propertyId: 'norrebro', gross: 100, fees: 3.75, payout: 96.25 };
  assert.deepEqual(monthToRow(m), { listing: 'norrebro', month: '2023-05-01', gross: 100, fees: 3.75, payout: 96.25 });
  assert.deepEqual(rowToMonth({ listing: 'norrebro', month: '2023-05-01', gross: '100', fees: '3.75', payout: '96.25' }), m);
  const r = { date: '2026-12-06', propertyId: 'home', rating: 5, count: 1 };
  assert.deepEqual(rowToReview(reviewToRow(r)), r);
});

// A tiny stand-in for the Supabase client: tables in memory, upsert on the conflict columns.
function fakeDb({ missing = false } = {}) {
  const tables = { airbnb_bookings: [], airbnb_months: [], airbnb_reviews: [], csv_imports: [] };
  const files = [];
  const q = (name) => ({
    select: () => ({ order: async () => (missing ? { data: null, error: { message: 'relation does not exist' } } : { data: tables[name].map((x) => ({ ...x })), error: null }) }),
    insert: async (row) => (tables[name].push(row), { error: null }),
    upsert: async (rows, { onConflict }) => {
      const keys = onConflict.split(',');
      for (const row of rows) {
        const i = tables[name].findIndex((x) => keys.every((k) => x[k] === row[k]));
        if (i >= 0) tables[name][i] = { ...tables[name][i], ...row };
        else tables[name].push(row);
      }
      return { error: null };
    },
  });
  return { tables, files, from: q, storage: { from: () => ({ upload: async (path) => (files.push(path), { error: null }), remove: async () => ({}) }) } };
}

test('missing tables: the app keeps reading the app state', async () => {
  await loadAirbnb(fakeDb({ missing: true }));
  assert.equal(airbnbDb.ready, false);
  const src = airbnbSource({ household: { airbnb: [{ id: 'air-1', checkIn: '2026-06-01', payout: 10 }] } });
  assert.equal(src.fromDb, false);
  assert.equal(src.bookings.length, 1);
});

test('saving twice updates instead of doubling, and keeps the file with the import', async () => {
  const db = fakeDb();
  const { bookings } = parseAirbnbCsv(CSV);
  const file = { name: 'airbnb.csv', size: 10, type: 'text/csv' };
  await saveAirbnb(db, { bookings, months: [{ month: '2023-05', propertyId: 'norrebro', gross: 100, fees: 3.75, payout: 96.25 }], reviews: [{ date: '2026-12-06', propertyId: 'home', rating: 5, count: 1 }], file });
  await saveAirbnb(db, { bookings: [{ ...bookings[0], payout: 800 }], months: [{ month: '2023-05', propertyId: 'norrebro', gross: 100, fees: 3.75, payout: 96.25 }] });
  assert.equal(db.tables.airbnb_bookings.length, 1);
  assert.equal(db.tables.airbnb_bookings[0].payout, 800);
  assert.equal(db.tables.airbnb_months.length, 1);
  assert.equal(db.tables.csv_imports.length, 1);
  assert.equal(db.tables.csv_imports[0].kind, 'airbnb');
  assert.equal(db.files.length, 1);
  assert.equal(airbnbDb.ready, true);
  assert.equal(airbnbSource({}).fromDb, true);
  assert.equal(airbnbSource({}).bookings[0].payout, 800);
  assert.equal(airbnbSource({}).reviews[0].rating, 5);
});
