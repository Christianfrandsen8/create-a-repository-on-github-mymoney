// Airbnb data in the database (supabase/airbnb.sql): bookings, the monthly earnings report and
// reviews. Until the tables exist the app keeps using what is stored in the app state, so nothing
// breaks before the script has been run; once they exist, a card offers to move that data over.

import { normalizeHousehold } from './household.js';

export const airbnbDb = {
  ready: false, // true once the tables could be read
  bookings: [],
  months: [],
  reviews: [],
  error: '',
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const BUCKET = 'csv-imports';

// ---------- Rows <-> the app's objects ----------

/** App booking id 'abnb-CODE' <-> the table's code 'CODE'; typed-in bookings keep their id. */
export function bookingToRow(b, importId = null) {
  const code = String(b.id || '').replace(/^abnb-/, '') || String(b.code || '');
  return {
    code,
    kind: b.kind === 'adjustment' ? 'adjustment' : 'booking',
    listing: b.propertyId === 'norrebro' ? 'norrebro' : 'home',
    listing_name: b.listing || null,
    payout_date: b.payoutDate || b.checkIn,
    booked_on: b.bookedOn || null,
    check_in: b.checkIn || null,
    check_out: b.checkOut || null,
    nights: Math.max(0, Math.round(num(b.nights))),
    gross: num(b.gross) || num(b.payout),
    fee: Math.abs(num(b.fee)),
    cleaning: Math.abs(num(b.cleaning)),
    payout: num(b.payout),
    source: b.source === 'csv' ? 'csv' : 'manual',
    import_id: importId,
    updated_at: new Date().toISOString(),
  };
}

export function rowToBooking(r) {
  return {
    id: `abnb-${r.code}`,
    source: r.source,
    kind: r.kind,
    code: r.code,
    payoutDate: r.payout_date,
    bookedOn: r.booked_on || '',
    checkIn: r.check_in || r.payout_date,
    checkOut: r.check_out || '',
    nights: num(r.nights),
    listing: r.listing_name || '',
    propertyId: r.listing,
    gross: num(r.gross),
    fee: num(r.fee),
    cleaning: num(r.cleaning),
    payout: num(r.payout),
  };
}

export const monthToRow = (m) => ({ listing: m.propertyId === 'norrebro' ? 'norrebro' : 'home', month: `${m.month}-01`, gross: num(m.gross), fees: Math.abs(num(m.fees)), payout: num(m.payout) });
export const rowToMonth = (r) => ({ month: String(r.month).slice(0, 7), propertyId: r.listing, gross: num(r.gross), fees: num(r.fees), payout: num(r.payout) });
export const reviewToRow = (r) => ({ listing: r.propertyId === 'norrebro' ? 'norrebro' : 'home', date: r.date, rating: num(r.rating), count: Math.round(num(r.count)) });
export const rowToReview = (r) => ({ date: r.date, propertyId: r.listing, rating: num(r.rating), count: num(r.count) });

/**
 * Where the Airbnb tab and the Tax tab read from: the tables once they exist, otherwise the
 * app state (household.airbnb, airbnbMonths, airbnbReviews).
 */
export function airbnbSource(state) {
  if (airbnbDb.ready) return { bookings: airbnbDb.bookings, months: airbnbDb.months, reviews: airbnbDb.reviews, fromDb: true };
  const h = normalizeHousehold(state.household);
  return { bookings: h.airbnb, months: h.airbnbMonths, reviews: h.airbnbReviews, fromDb: false };
}

/** What is still in the app state and can be moved into the tables. */
export function airbnbToMove(state) {
  const h = normalizeHousehold(state.household);
  return { bookings: h.airbnb, months: h.airbnbMonths, reviews: h.airbnbReviews, count: h.airbnb.length + h.airbnbMonths.length + h.airbnbReviews.length };
}

// ---------- Database calls ----------

/** Reads the three tables; when they are not there yet, ready stays false and the app state is used. */
export async function loadAirbnb(sb) {
  const [b, m, r] = await Promise.all([
    sb.from('airbnb_bookings').select('*').order('payout_date', { ascending: true }),
    sb.from('airbnb_months').select('*').order('month', { ascending: true }),
    sb.from('airbnb_reviews').select('*').order('date', { ascending: true }),
  ]);
  const error = b.error || m.error || r.error;
  airbnbDb.ready = !error;
  airbnbDb.error = error ? error.message : '';
  airbnbDb.bookings = error ? [] : (b.data || []).map(rowToBooking);
  airbnbDb.months = error ? [] : (m.data || []).map(rowToMonth);
  airbnbDb.reviews = error ? [] : (r.data || []).map(rowToReview);
  return airbnbDb;
}

function safeFileName(name) {
  return String(name || 'airbnb.csv').normalize('NFKD').replace(/[^\w.-]+/g, '_').slice(-80) || 'airbnb.csv';
}

/**
 * Saves an import: the original CSV in the storage bucket with a csv_imports row (when a file is
 * given), then bookings (same code = update), months (same listing and month = update) and
 * reviews (same listing and day = update). Reloads the tables afterwards.
 */
export async function saveAirbnb(sb, { bookings = [], months = [], reviews = [], file = null }) {
  let importId = null;
  if (file) {
    importId = crypto.randomUUID();
    const storagePath = `${new Date().toISOString().slice(0, 7)}/${importId}-${safeFileName(file.name)}`;
    const up = await sb.storage.from(BUCKET).upload(storagePath, file, { contentType: file.type || 'text/csv', upsert: false });
    if (up.error) throw new Error(`Could not store the file: ${up.error.message}`);
    const { error } = await sb.from('csv_imports').insert({
      id: importId,
      file_name: file.name,
      storage_path: storagePath,
      file_size: file.size,
      platform: 'Airbnb',
      owner: 'Joint',
      kind: 'airbnb',
      row_count: bookings.length,
      inserted_count: bookings.length,
    });
    if (error) {
      await sb.storage.from(BUCKET).remove([storagePath]);
      throw new Error(`Could not record the import: ${error.message}`);
    }
  }
  if (bookings.length) {
    const { error } = await sb.from('airbnb_bookings').upsert(bookings.map((b) => bookingToRow(b, importId)), { onConflict: 'code' });
    if (error) throw new Error(`Could not save the bookings: ${error.message}`);
  }
  if (months.length) {
    const { error } = await sb.from('airbnb_months').upsert(months.map(monthToRow), { onConflict: 'listing,month' });
    if (error) throw new Error(`Could not save the months: ${error.message}`);
  }
  if (reviews.length) {
    const { error } = await sb.from('airbnb_reviews').upsert(reviews.map(reviewToRow), { onConflict: 'listing,date' });
    if (error) throw new Error(`Could not save the reviews: ${error.message}`);
  }
  return loadAirbnb(sb);
}
