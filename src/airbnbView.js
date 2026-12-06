// The Airbnb tab: earnings per year and month, Airbnb's fees, bookings, reviews, and the
// CSV import. Tax is worked out in airbnb.js and shown only in the Tax tab.

import { formatCurrency } from './calculations.js';
import { airbnbSource, airbnbToMove } from './airbnbDb.js';
import { AIRBNB_LISTINGS, airbnbMonths, airbnbYears, bookingStats, monthlyAverage, parseAirbnbCsv } from './airbnb.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const whole = (n) => Math.round(Number(n) || 0).toLocaleString('en-US');
const LISTING_COLORS = { norrebro: '#b07d62', home: '#3f5e78' };
const fmtDate = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');
const shortDate = (iso) => (iso ? new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '');

/** A CSV picked in the tab, waiting for Save. Kept in memory only. */
let pending = null;
export function setPendingAirbnb(value) {
  pending = value;
}
export function pendingAirbnb() {
  return pending;
}
/** Reads a picked file into the pending import. */
export async function readAirbnbFile(file) {
  const text = await file.text();
  const parsed = parseAirbnbCsv(text);
  pending = { ...parsed, fileName: file.name, file };
  return pending;
}

/** Which listings the owner filter shows: Both = all, a person = listings they own a share of. */
function shownListings(owner) {
  return AIRBNB_LISTINGS.filter((l) => owner === 'ALL' || l.owners[owner]);
}

function importCard(ccy) {
  const money = (v) => esc(formatCurrency(v, ccy));
  if (!pending) {
    return `
      <details class="card esp-details ab-import">
        <summary>Add Airbnb earnings</summary>
        <p class="esp-empty">In the Airbnb app: Earnings, then the list of paid or upcoming payouts, then "Eksporter CSV". Pick the file here; you see what will be saved before anything is.</p>
        <label class="btn btn-secondary btn-sm ab-file">Choose CSV file<input type="file" accept=".csv,text/csv" data-airbnb-file hidden></label>
        <h3 class="cb-group">Or add one month from the earnings report</h3>
        <p class="esp-empty">For a month without booking details, e.g. a stay before you exported. A month that is already there is replaced.</p>
        <form class="esp-form ip-inline-form" data-airbnb-month>
          <label>Month<input type="month" name="month" required></label>
          <label>Flat<select name="listing"><option value="home">Østerbro</option><option value="norrebro">Nørrebro</option></select></label>
          <label>Guests paid<input type="text" name="gross" inputmode="decimal" required placeholder="11250"></label>
          <label>Paid out<input type="text" name="payout" inputmode="decimal" required placeholder="10828,11"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save month</button>
        </form>
      </details>`;
  }
  if (pending.errors.length) {
    return `<section class="card ip-import"><h2 class="card-title">The file could not be read</h2><p class="esp-empty">${esc(pending.errors.join(' '))}</p>
      <div class="ip-import-actions"><button type="button" class="btn" data-airbnb-import="cancel">Close</button></div></section>`;
  }
  const b = pending.bookings;
  const sum = (k) => b.reduce((t, x) => t + (Number(x[k]) || 0), 0);
  if (!b.length && pending.months && pending.months.length) {
    const byYear = new Map();
    for (const m of pending.months) {
      const k = `${m.month.slice(0, 4)}|${m.propertyId}`;
      const r = byYear.get(k) || { year: m.month.slice(0, 4), id: m.propertyId, gross: 0, fees: 0, payout: 0, n: 0 };
      r.gross += m.gross;
      r.fees += m.fees;
      r.payout += m.payout;
      r.n += 1;
      byYear.set(k, r);
    }
    return `
    <section class="card ip-import">
      <h2 class="card-title">Save ${pending.months.length} months of earnings?</h2>
      <p class="card-subtitle">${esc(pending.fileName)}. One row per month and listing; months that already have bookings with details keep those.${
        (pending.reviews || []).length ? ` Also: Østerbro rating ${(pending.reviews || []).map((r) => `★ ${Number(r.rating).toFixed(2)} (${r.count} review${r.count === 1 ? '' : 's'}, ${esc(r.date)})`).join(', ')}.` : ''
      }</p>
      <ul class="esp-activity">${[...byYear.values()]
        .map((r) => `<li><div><strong>${esc(r.year)} · ${esc(AIRBNB_LISTINGS.find((l) => l.id === r.id)?.label || r.id)}</strong><span>${r.n} month${r.n === 1 ? '' : 's'} · guests paid ${money(r.gross)} · fees ${money(r.fees)}</span></div><div class="esp-activity-right"><strong>${money(r.payout)}</strong><span>paid out</span></div></li>`)
        .join('')}</ul>
      <div class="ip-import-actions">
        <button type="button" class="btn btn-primary" data-airbnb-import="save">Save</button>
        <button type="button" class="btn" data-airbnb-import="cancel">Cancel</button>
      </div>
    </section>`;
  }
  return `
    <section class="card ip-import">
      <h2 class="card-title">Save ${b.length} booking${b.length === 1 ? '' : 's'}?</h2>
      <p class="card-subtitle">${esc(pending.fileName || '')}: guests paid ${money(sum('gross'))}, Airbnb's fees ${money(sum('fee'))}, paid out ${money(sum('payout'))}. Bookings already saved with the same code are updated. Guest names are not saved.</p>
      <ul class="esp-activity">${b
        .map(
          (x) => `<li><div><strong>${esc(shortDate(x.checkIn))}–${esc(shortDate(x.checkOut))} ${x.checkIn ? esc(x.checkIn.slice(0, 4)) : ''}</strong><span>${esc(x.nights)} nights · ${esc(AIRBNB_LISTINGS.find((l) => l.id === x.propertyId)?.label || '')}${x.kind === 'adjustment' ? ' · adjustment' : ''}</span></div>
          <div class="esp-activity-right"><strong>${money(x.payout)}</strong><span>fee ${money(x.fee)}</span></div></li>`
        )
        .join('')}</ul>
      <div class="ip-import-actions">
        <button type="button" class="btn btn-primary" data-airbnb-import="save">Save</button>
        <button type="button" class="btn" data-airbnb-import="cancel">Cancel</button>
      </div>
    </section>`;
}

export function renderAirbnbView(container, state) {
  const ccy = state.displayCurrency || 'DKK';
  const money = (v) => esc(formatCurrency(v, ccy));
  // The person filter is hidden on this tab: always both flats, whoever is picked elsewhere.
  const owner = 'ALL';
  const src = airbnbSource(state);
  // Always both flats: Nørrebro (2022–25) and Østerbro (from 2026).
  const listings = shownListings(owner);
  const ids = new Set(listings.map((l) => l.id));
  const bookings = src.bookings.filter((b) => ids.has(b.propertyId || 'home'));
  const months = src.months.filter((m) => ids.has(m.propertyId));
  const today = new Date().toISOString().slice(0, 10);
  const years = airbnbYears(bookings, months, { today });
  const thisYear = new Date().getFullYear();
  const pick = (years.some((y) => y.year === Number(state.airbnbYear)) && Number(state.airbnbYear)) || (years.some((y) => y.year === thisYear) ? thisYear : years.length ? years[years.length - 1].year : thisYear);
  const yr = years.find((y) => y.year === pick) || { year: pick, gross: 0, fees: 0, payout: 0, nights: 0, bookings: 0, upcoming: 0, received: 0, coming: 0, feePct: 0, perNight: 0, listings: {} };
  const avg = monthlyAverage(bookings, months, { today });
  const stats = bookingStats(bookings, { today });
  const allTime = years.reduce((t, y) => ({ gross: t.gross + y.gross, payout: t.payout + y.payout, fees: t.fees + y.fees }), { gross: 0, payout: 0, fees: 0 });
  // Reviews are followed for Østerbro only; the overall Airbnb rating mixes in the old flat.
  const reviews = src.reviews.filter((r) => (r.propertyId || 'home') === 'home');
  const latestReview = reviews[reviews.length - 1];

  // Year bars: what guests paid, split into Airbnb's fee and your payout.
  const maxYear = Math.max(1, ...years.map((y) => y.gross));
  const yearBars = years
    .map(
      (y) => `<button type="button" class="ab-year ${y.year === pick ? 'is-on' : ''}" data-airbnb-year="${y.year}" aria-pressed="${y.year === pick}" aria-label="${y.year}: ${esc(formatCurrency(y.gross, ccy))}">
        <span class="ab-year-val">${esc(whole(y.gross / 1000))}k</span>
        <span class="ab-year-bar" style="height:${((y.gross / maxYear) * 100).toFixed(1)}%">
          <i class="ab-fee" style="height:${y.gross ? ((y.fees / y.gross) * 100).toFixed(1) : 0}%"></i>
          ${Object.entries(y.listings)
            .map(([id, l]) => `${l.coming > 0 ? `<i class="ab-coming" style="flex:${l.coming};--c:${LISTING_COLORS[id] || '#8a7a6c'}"></i>` : ''}${l.received > 0 ? `<i style="flex:${l.received};background:${LISTING_COLORS[id] || '#8a7a6c'}"></i>` : ''}`)
            .join('')}
        </span>
        <span class="ab-year-label">${y.year}</span>
      </button>`
    )
    .join('');

  // Month bars for the chosen year.
  const monthRows = airbnbMonths(bookings, months, { today }).filter((r) => r.month.startsWith(String(pick)));
  const perMonth = Array.from({ length: 12 }, (_, i) => {
    const key = `${pick}-${String(i + 1).padStart(2, '0')}`;
    const rs = monthRows.filter((r) => r.month === key);
    const sum = (k) => rs.reduce((t, r) => t + r[k], 0);
    return { key, received: sum('received'), coming: sum('coming'), nights: sum('nights') };
  });
  const maxMonth = Math.max(1, ...perMonth.map((m) => m.received + m.coming));

  // Once the tables exist, data still in the app state can be moved over (after Save).
  const move = src.fromDb ? airbnbToMove(state) : null;
  const moveCard =
    move && move.count
      ? `<section class="card ip-import">
          <h2 class="card-title">Move the Airbnb data to the shared tables?</h2>
          <p class="card-subtitle">${move.bookings.length} booking${move.bookings.length === 1 ? '' : 's'}, ${move.months.length} month${move.months.length === 1 ? '' : 's'} and ${move.reviews.length} rating${move.reviews.length === 1 ? '' : 's'} are still stored in the app. Moving them puts them in the database tables, where both phones read the same rows. Same booking code or month = updated, not doubled.</p>
          <div class="ip-import-actions"><button type="button" class="btn btn-primary" data-airbnb-move>Move</button></div>
        </section>`
      : '';
  container.innerHTML = `
    ${moveCard}
    ${importCard(ccy)}
    <section class="card">
      <h1 class="card-title">Airbnb ${pick}</h1>
      <p class="card-subtitle">${esc(listings.map((l) => l.label).join(' and '))} · counted in the month Airbnb pays out</p>
      <div class="esp-kpis">
        <div class="esp-kpi esp-kpi-dark"><span class="esp-kpi-label">Received in ${pick}</span><strong class="esp-kpi-value esp-kpi-big">${esc(whole(yr.received))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">paid out to you so far</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Still to come</span><strong class="esp-kpi-value">${esc(whole(yr.coming))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">${yr.coming ? 'booked, paid out after check-in' : `nothing booked for the rest of ${pick}`}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Average a month</span><strong class="esp-kpi-value">${esc(whole(avg.last12))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">last 12 months received · ${money(avg.sinceStart)} since the start</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Airbnb's fees</span><strong class="esp-kpi-value neg">${esc(whole(yr.fees))}<small>${esc(ccy)}</small></strong><span class="esp-kpi-sub">${yr.gross ? `${yr.feePct.toFixed(1)}% of ${money(yr.gross)} guests paid` : '–'}</span></div>
        <div class="esp-kpi"><span class="esp-kpi-label">Bookings</span><strong class="esp-kpi-value">${esc(yr.bookings || '–')}</strong><span class="esp-kpi-sub">${yr.nights ? `${yr.nights} nights · ${money(yr.perNight)} a night` : 'details from the CSV'}</span></div>
      </div>
      <p class="tb-note">Tax on the rental income is in the Tax tab.</p>
      <p class="ab-storage ${src.fromDb ? 'is-db' : ''}">${
        src.fromDb
          ? 'Saved in the shared tables: both phones see the same rows.'
          : 'Saved in the app for now. The shared Airbnb tables could not be read yet (not created, or you are offline).'
      }</p>
    </section>

    <section class="card">
      <h2 class="card-title">Every year</h2>
      <p class="card-subtitle">Since the start: guests paid ${money(allTime.gross)}, you got ${money(allTime.payout)}. Faded = still to come. Tap a year.</p>
      <div class="ab-years" role="group" aria-label="Choose a year">${yearBars || '<p class="esp-empty">No earnings yet. Import from Airbnb below.</p>'}</div>
      <p class="ip-legend">${listings.map((l) => `<span class="ip-key" style="border-top-color:${LISTING_COLORS[l.id]}"></span>${esc(l.label)}`).join(' ')} <span class="ip-key ab-key-fee"></span>Airbnb's fee</p>
    </section>

    <section class="card">
      <h2 class="card-title">${pick} month by month</h2>
      <p class="ip-legend"><span class="ip-key"></span>Received <span class="ip-key ab-key-coming"></span>Still to come</p>
      <div class="hh-months ab-months" role="img" aria-label="What guests paid per month in ${pick}">
        ${perMonth
          .map(
            (m) => `<div class="hh-month ab-month" title="${esc(m.key)}: ${m.received ? `received ${esc(formatCurrency(m.received, ccy))}` : ''}${m.coming ? ` coming ${esc(formatCurrency(m.coming, ccy))}` : ''}${m.nights ? `, ${m.nights} nights` : ''}">
              <span class="ab-month-bar" style="height:${(((m.received + m.coming) / maxMonth) * 100).toFixed(1)}%">${m.coming ? `<i class="ab-coming" style="flex:${m.coming};--c:var(--nordnet-blue)"></i>` : ''}${m.received ? `<i style="flex:${m.received};background:var(--nordnet-blue)"></i>` : ''}</span><span>${esc(new Date(`${m.key}-15T12:00:00`).toLocaleDateString('en-GB', { month: 'narrow' }))}</span>
            </div>`
          )
          .join('')}
      </div>
    </section>

    <section class="card">
      <h2 class="card-title">Bookings</h2>
      ${
        stats.count
          ? `<div class="ab-stats">
              <div><strong>${stats.count}</strong><span>bookings with details</span></div>
              <div><strong>${stats.avgNights.toFixed(1)}</strong><span>nights per stay</span></div>
              <div><strong>${esc(whole(stats.perNight))}</strong><span>${esc(ccy)} a night</span></div>
              <div><strong>${Math.round(stats.daysAhead)}</strong><span>days booked ahead</span></div>
            </div>`
          : '<p class="esp-empty">Import Airbnb\'s CSV to see bookings, nights and prices.</p>'
      }
      ${
        stats.upcoming.length
          ? `<h3 class="cb-group">Coming up</h3><ul class="esp-activity">${stats.upcoming
              .map(
                (b) => `<li><div><strong>${esc(shortDate(b.checkIn))}–${esc(fmtDate(b.checkOut))}</strong><span>${esc(b.nights)} nights · ${esc(AIRBNB_LISTINGS.find((l) => l.id === b.propertyId)?.label || '')} · booked ${esc(fmtDate(b.bookedOn))}</span></div>
                <div class="esp-activity-right"><strong>${money(b.payout)}</strong><span>guest ${money(b.gross)} · fee ${money(b.fee)}</span></div></li>`
              )
              .join('')}</ul>`
          : ''
      }
    </section>

    <section class="card">
      <h2 class="card-title">Reviews · Østerbro</h2>
      ${
        latestReview
          ? `<div class="ab-review"><strong>★ ${esc(Number(latestReview.rating).toFixed(2))}</strong><span>${esc(latestReview.count)} review${Number(latestReview.count) === 1 ? '' : 's'} · ${esc(fmtDate(latestReview.date))}</span></div>
            ${
              reviews.length > 1
                ? `<ul class="esp-activity">${[...reviews]
                    .reverse()
                    .map((r) => `<li><div><strong>${esc(fmtDate(r.date))}</strong><span>${esc(r.count)} reviews</span></div><div class="esp-activity-right"><strong>★ ${esc(Number(r.rating).toFixed(2))}</strong></div></li>`)
                    .join('')}</ul>`
                : ''
            }`
          : '<p class="esp-empty">Add the listing\'s rating and number of reviews from the Airbnb app now and then to follow them over time. Use the Østerbro listing\'s own rating, not your overall host rating.</p>'
      }
      <details class="esp-details">
        <summary>Add today's rating for Østerbro</summary>
        <form class="esp-form ip-inline-form" data-airbnb-review>
          <label>Rating<input type="number" name="rating" min="1" max="5" step="0.01" inputmode="decimal" required placeholder="4.95"></label>
          <label>Number of reviews<input type="number" name="count" min="0" step="1" inputmode="numeric" required></label>
          <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </form>
      </details>
    </section>

    <section class="card">
      <h2 class="card-title">Worth knowing</h2>
      <ul class="ab-notes">
        <li>Airbnb's fee went from about 3.75% (3% + VAT) to 19.4% (15.5% + VAT) for hosts in the EU from 13 October 2026. Guests no longer pay a fee on top, so raise the price by about 20% to keep the same payout.</li>
        <li>The fee is also taken on a cleaning fee. With the yearly deduction, cleaning and Airbnb's fee cannot be deducted from the income.</li>
        <li>Renting out the whole home is free of VAT, however much you earn.</li>
      </ul>
    </section>`;
}
