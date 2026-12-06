// Airbnb: bookings from Airbnb's CSV export, monthly history from the earnings report,
// statistics per year and listing, and the tax on renting out the home you live in.
// Pure functions; the view is in householdViews.js (Airbnb tab) and the tax in the Tax tab.

/**
 * The listings. Nørrebro was Janne's flat (2022–2025); from 2026 it is the shared flat
 * on Østerbro (Our Home ♥️). `owners` are the ownership shares, which split both the income
 * and the yearly deduction.
 */
export const AIRBNB_LISTINGS = [
  { id: 'norrebro', label: 'Nørrebro', match: /n(ø|o|oe)rrebro/i, owners: { Janne: 1 } },
  { id: 'home', label: 'Østerbro', match: /./, owners: { Janne: 0.5, Christian: 0.5 } },
];

/**
 * Yearly deduction when renting out the home you live in through a platform that reports to
 * Skat (Airbnb does). One deduction per home, split by ownership. Above it, 40% is tax-free
 * and the rest is capital income for an owner.
 */
export const RENTAL_DEDUCTION = { 2023: 31200, 2024: 32300, 2025: 33500, 2026: 35100, 2027: 36200 };
export const RENTAL_TAXFREE_SHARE = 0.4;
/** Capital income is taxed at up to about 42%; used for a rough estimate only. */
export const CAPITAL_TAX_MAX = 42;

export function rentalDeduction(year) {
  const known = Object.keys(RENTAL_DEDUCTION).map(Number).sort((a, b) => a - b);
  if (RENTAL_DEDUCTION[year]) return RENTAL_DEDUCTION[year];
  // Before the table: the earliest known year; after it: the latest.
  return year < known[0] ? RENTAL_DEDUCTION[known[0]] : RENTAL_DEDUCTION[known[known.length - 1]];
}

export function listingFor(name = '') {
  return AIRBNB_LISTINGS.find((l) => l.match.test(String(name))) || AIRBNB_LISTINGS[AIRBNB_LISTINGS.length - 1];
}

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v) => Math.round(num(v) * 100) / 100;

/**
 * Airbnb writes amounts both as 4111.87 and as "2.890,75". The last of '.' and ',' is the
 * decimal mark; a lone '.' followed by exactly three digits in groups is a thousands mark.
 */
export function parseAmount(raw) {
  let s = String(raw ?? '').trim().replace(/\s|kr|DKK/gi, '');
  if (!s) return 0;
  const neg = /^-|^\(.*\)$/.test(s);
  s = s.replace(/[()\-+]/g, '');
  const lastDot = s.lastIndexOf('.');
  const lastComma = s.lastIndexOf(',');
  if (lastDot >= 0 && lastComma >= 0) {
    const dec = lastDot > lastComma ? '.' : ',';
    s = dec === ',' ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else if (lastComma >= 0) {
    s = /^\d{1,3}(,\d{3})+$/.test(s) ? s.replace(/,/g, '') : s.replace(',', '.');
  } else if (/^\d{1,3}(\.\d{3})+$/.test(s)) {
    s = s.replace(/\./g, '');
  }
  const n = Number(s);
  return Number.isFinite(n) ? (neg ? -n : n) : 0;
}

/** MM/DD/YYYY (Airbnb's export) or YYYY-MM-DD -> YYYY-MM-DD. */
export function parseDate(raw) {
  const s = String(raw ?? '').trim();
  let m = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  m = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : '';
}

/** One CSV line -> fields, with quotes ("988,13") kept together. */
function splitCsvLine(line) {
  const out = [];
  let cur = '';
  let quoted = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (quoted && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else quoted = !quoted;
    } else if (ch === ',' && !quoted) {
      out.push(cur);
      cur = '';
    } else cur += ch;
  }
  out.push(cur);
  return out.map((x) => x.trim());
}

// Column names in Airbnb's Danish and English exports.
const COLUMNS = {
  date: ['dato', 'date'],
  type: ['type'],
  code: ['bekræftelseskode', 'confirmation code'],
  bookedOn: ['bookingdato', 'booking date'],
  checkIn: ['startdato', 'start date'],
  checkOut: ['slutdato', 'end date'],
  nights: ['nætter', 'nights'],
  listing: ['opslag', 'listing'],
  amount: ['beløb', 'amount'],
  paidOut: ['udbetalt', 'paid out'],
  fee: ['servicegebyr', 'service fee'],
  cleaning: ['rengøringsgebyr', 'cleaning fee'],
  gross: ['bruttoindtjening', 'gross earnings'],
};

/**
 * Airbnb's transaction CSV (completed or upcoming) -> bookings. Guest names are left out:
 * they are other people's data and not needed. Payout rows are skipped (they repeat the
 * reservations); adjustments are kept as their own lines.
 * Returns { bookings: [...], skipped: n, errors: [...] }.
 */
export function parseAirbnbCsv(text) {
  const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).filter((l) => l.trim());
  if (!lines.length) return { bookings: [], skipped: 0, errors: ['The file is empty.'] };
  const head = splitCsvLine(lines[0]).map((h) => h.toLowerCase());
  const col = Object.fromEntries(Object.entries(COLUMNS).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]));
  if (col.type < 0 || col.amount < 0 || col.date < 0) return { bookings: [], skipped: 0, errors: ['This does not look like an Airbnb transaction export.'] };
  const bookings = [];
  let skipped = 0;
  for (const line of lines.slice(1)) {
    const f = splitCsvLine(line);
    const get = (k) => (col[k] >= 0 ? f[col[k]] ?? '' : '');
    const type = get('type');
    if (!/reservation|justering|adjustment|annullering|cancellation/i.test(type)) {
      skipped += 1;
      continue;
    }
    const payout = parseAmount(get('amount'));
    const fee = Math.abs(parseAmount(get('fee')));
    const gross = parseAmount(get('gross')) || payout + fee;
    const code = get('code');
    const payoutDate = parseDate(get('date'));
    const listing = get('listing');
    bookings.push({
      id: code ? `abnb-${code}${/reservation/i.test(type) ? '' : `-${type.toLowerCase()}-${payoutDate}`}` : `abnb-${payoutDate}-${bookings.length}`,
      source: 'csv',
      kind: /reservation/i.test(type) ? 'booking' : 'adjustment',
      code,
      payoutDate,
      bookedOn: parseDate(get('bookedOn')),
      checkIn: parseDate(get('checkIn')) || payoutDate,
      checkOut: parseDate(get('checkOut')),
      nights: num(get('nights')),
      listing,
      propertyId: listingFor(listing).id,
      gross: round2(gross),
      fee: round2(fee),
      cleaning: round2(Math.abs(parseAmount(get('cleaning')))),
      payout: round2(payout),
    });
  }
  return { bookings, skipped, errors: bookings.length ? [] : ['No reservations found in the file.'] };
}

/** Month a booking counts in: when Airbnb pays it out (the day after check-in). */
const monthOf = (b) => String(b.payoutDate || b.checkIn || '').slice(0, 7);

/**
 * Money per listing and month. Months from the earnings report fill in where there are no
 * bookings with details (older years); where there are bookings, those win.
 * months: [{ month: 'YYYY-MM', propertyId, gross, fees, payout }]
 * Returns [{ month, propertyId, gross, fees, payout, cleaning, nights, bookings, fromReport }].
 */
export function airbnbMonths(bookings = [], months = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  const map = new Map();
  const key = (m, p) => `${m}|${p}`;
  const blank = (m, p, fromReport) => ({ month: m, propertyId: p, gross: 0, fees: 0, payout: 0, cleaning: 0, nights: 0, bookings: 0, received: 0, coming: 0, fromReport });
  for (const b of bookings) {
    const m = monthOf(b);
    if (!m) continue;
    const p = b.propertyId || 'home';
    const row = map.get(key(m, p)) || blank(m, p, false);
    // Received once Airbnb has paid it out; before that it is still to come.
    if (String(b.payoutDate || b.checkIn || '') <= today) row.received += num(b.payout);
    else row.coming += num(b.payout);
    // Typed-in bookings only have the payout.
    row.gross += num(b.gross) || num(b.payout);
    row.fees += num(b.fee);
    row.payout += num(b.payout);
    row.cleaning += num(b.cleaning);
    row.nights += num(b.nights);
    row.bookings += b.kind === 'adjustment' ? 0 : 1;
    map.set(key(m, p), row);
  }
  for (const r of months) {
    if (!r || !r.month || map.has(key(r.month, r.propertyId))) continue;
    if (!num(r.gross) && !num(r.payout)) continue;
    // The earnings report only has months that have been paid out.
    map.set(key(r.month, r.propertyId), { ...blank(r.month, r.propertyId, true), gross: num(r.gross), fees: num(r.fees), payout: num(r.payout), received: num(r.payout) });
  }
  return [...map.values()].sort((a, b) => a.month.localeCompare(b.month) || a.propertyId.localeCompare(b.propertyId));
}

/** Totals per year (and per listing inside each year). today decides what is still to come. */
export function airbnbYears(bookings = [], months = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  const rows = airbnbMonths(bookings, months, { today });
  const years = new Map();
  for (const r of rows) {
    const y = Number(r.month.slice(0, 4));
    const t = years.get(y) || { year: y, gross: 0, fees: 0, payout: 0, cleaning: 0, nights: 0, bookings: 0, upcoming: 0, received: 0, coming: 0, grossWithNights: 0, listings: {} };
    for (const k of ['gross', 'fees', 'payout', 'cleaning', 'nights', 'bookings', 'received', 'coming']) t[k] += r[k];
    // Report months have no nights; the price a night only uses months with booking details.
    if (r.nights > 0) t.grossWithNights += r.gross;
    const l = t.listings[r.propertyId] || { gross: 0, payout: 0, fees: 0, nights: 0, bookings: 0, received: 0, coming: 0 };
    for (const k of ['gross', 'payout', 'fees', 'nights', 'bookings', 'received', 'coming']) l[k] += r[k];
    t.listings[r.propertyId] = l;
    years.set(y, t);
  }
  for (const b of bookings) {
    if (b.kind === 'adjustment') continue;
    const y = Number(monthOf(b).slice(0, 4));
    if (years.has(y) && String(b.checkIn || '') > today) years.get(y).upcoming += num(b.payout);
  }
  return [...years.values()]
    .sort((a, b) => a.year - b.year)
    .map((t) => ({ ...t, feePct: t.gross > 0 ? (t.fees / t.gross) * 100 : 0, perNight: t.nights > 0 ? t.grossWithNights / t.nights : 0 }));
}

/**
 * Average Airbnb money a month, counting only what has been paid out:
 * - last12: the last 12 months up to today ÷ 12
 * - thisYear: this year so far ÷ the months gone (this month included)
 * - sinceStart: everything ÷ the months from the first payout to today
 */
export function monthlyAverage(bookings = [], months = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  const rows = airbnbMonths(bookings, months, { today });
  const ym = today.slice(0, 7);
  const [y, m] = ym.split('-').map(Number);
  const back = new Date(Date.UTC(y, m - 12, 1)).toISOString().slice(0, 7); // 12 months incl. this one
  const sum = (f) => rows.filter(f).reduce((t, r) => t + r.received, 0);
  const first = rows.find((r) => r.received > 0);
  const span = first ? (y - Number(first.month.slice(0, 4))) * 12 + (m - Number(first.month.slice(5, 7))) + 1 : 0;
  return {
    last12: sum((r) => r.month >= back && r.month <= ym) / 12,
    thisYear: sum((r) => r.month.startsWith(String(y)) && r.month <= ym) / m,
    sinceStart: span ? sum((r) => r.month <= ym) / span : 0,
    months: span,
  };
}

/** Booking statistics from the bookings with details (CSV): length, price, how far ahead. */
export function bookingStats(bookings = [], { today = new Date().toISOString().slice(0, 10) } = {}) {
  const list = bookings.filter((b) => b.kind !== 'adjustment' && num(b.nights) > 0);
  const nights = list.reduce((t, b) => t + num(b.nights), 0);
  const gross = list.reduce((t, b) => t + (num(b.gross) || num(b.payout)), 0);
  const ahead = list
    .filter((b) => b.bookedOn && b.checkIn)
    .map((b) => (new Date(`${b.checkIn}T12:00:00`) - new Date(`${b.bookedOn}T12:00:00`)) / 86400000);
  const upcoming = list.filter((b) => String(b.checkIn) > today).sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)));
  return {
    count: list.length,
    nights,
    avgNights: list.length ? nights / list.length : 0,
    perNight: nights ? gross / nights : 0,
    daysAhead: ahead.length ? ahead.reduce((t, d) => t + d, 0) / ahead.length : 0,
    upcoming,
  };
}

/**
 * Tax on the year's rental income per person. Income and deduction are split by ownership;
 * 40% of what is above the deduction is tax-free; the rest is capital income. `basis` says
 * which amount is taxed: 'gross' (what guests paid, before Airbnb's fee) or 'payout'.
 * Returns [{ owner, income, deduction, above, taxable, taxMax, listings: [...] }].
 */
export function airbnbTaxYear(bookings = [], months = [], year, { basis = 'gross' } = {}) {
  const rows = airbnbMonths(bookings, months).filter((r) => r.month.startsWith(String(year)));
  const deductionFull = rentalDeduction(year);
  const people = {};
  for (const l of AIRBNB_LISTINGS) {
    const income = rows.filter((r) => r.propertyId === l.id).reduce((t, r) => t + (basis === 'payout' ? r.payout : r.gross), 0);
    if (!income) continue;
    for (const [owner, share] of Object.entries(l.owners)) {
      const p = people[owner] || { owner, income: 0, deduction: 0, listings: [] };
      const mine = income * share;
      // The deduction cannot be more than the income from that home.
      const ded = Math.min(mine, deductionFull * share);
      p.income += mine;
      p.deduction += ded;
      p.listings.push({ id: l.id, label: l.label, share, income: mine, deduction: ded });
      people[owner] = p;
    }
  }
  return Object.values(people).map((p) => {
    const above = Math.max(0, p.income - p.deduction);
    const taxable = above * (1 - RENTAL_TAXFREE_SHARE);
    return { ...p, above, taxable, taxMax: (taxable * CAPITAL_TAX_MAX) / 100, deductionFull };
  });
}

// ---------- Monthly history handed over as a link ----------

/** base64url JSON { label, months: [{ month, propertyId, gross, fees, payout }], reviews?: [{ date, propertyId, rating, count }] } -> data, or null. */
export function parseAirbnbLink(encoded) {
  try {
    const b64 = String(encoded || '').replace(/-/g, '+').replace(/_/g, '/');
    const bin = atob(b64 + '==='.slice((b64.length + 3) % 4));
    const data = JSON.parse(new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0))));
    const ids = AIRBNB_LISTINGS.map((l) => l.id);
    const months = (Array.isArray(data.months) ? data.months : [])
      .map((m) => ({ month: String(m.month || ''), propertyId: String(m.propertyId || ''), gross: round2(m.gross), fees: round2(m.fees), payout: round2(m.payout) }))
      .filter((m) => /^\d{4}-\d{2}$/.test(m.month) && ids.includes(m.propertyId) && (m.gross || m.payout));
    const reviews = (Array.isArray(data.reviews) ? data.reviews : [])
      .map((r) => ({ date: String(r.date || ''), propertyId: ids.includes(r.propertyId) ? r.propertyId : 'home', rating: num(r.rating), count: Math.round(num(r.count)) }))
      .filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && r.rating >= 1 && r.rating <= 5 && r.count >= 0);
    return months.length || reviews.length ? { label: String(data.label || ''), months, reviews } : null;
  } catch {
    return null;
  }
}

export function encodeAirbnbLink(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  let bin = '';
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

/**
 * A stay typed in by hand (not from a CSV): counted as a booking with its nights. Airbnb pays
 * out the day after check-in. The id depends on flat and check-in, so saving it again replaces it.
 */
export function manualStay({ checkIn, nights, listing, gross, payout }) {
  const n = Math.max(1, Math.round(num(nights)));
  const add = (iso, days) => {
    const d = new Date(`${iso}T12:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
  };
  const propertyId = listing === 'norrebro' ? 'norrebro' : 'home';
  return {
    id: `abnb-manual-${propertyId}-${checkIn}`,
    source: 'manual',
    kind: 'booking',
    code: `manual-${propertyId}-${checkIn}`,
    payoutDate: add(checkIn, 1),
    bookedOn: '',
    checkIn,
    checkOut: add(checkIn, n),
    nights: n,
    listing: '',
    propertyId,
    gross: round2(gross),
    fee: round2(Math.max(0, num(gross) - num(payout))),
    cleaning: 0,
    payout: round2(payout),
  };
}
