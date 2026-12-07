// The Airbnb tab: earnings per year and month, Airbnb's fees, bookings, reviews, and the
// CSV import. Tax is worked out in airbnb.js and shown only in the Tax tab.

import { formatCurrency } from './calculations.js';
import { airbnbSource, airbnbToMove } from './airbnbDb.js';
import { AIRBNB_HOST_FEE, AIRBNB_LISTINGS, airbnbMonths, airbnbYears, bookingStats, monthlyAverage, nightPrices, parseAirbnbCsv, priceForPayout, yearSpan } from './airbnb.js';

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
        <h3 class="cb-group">Or add one stay by hand</h3>
        <p class="esp-empty">For a stay that is not in a CSV, e.g. an older one. It counts as a booking with its nights; the same flat and check-in date is replaced.</p>
        <form class="esp-form ip-inline-form" data-airbnb-stay>
          <label>Check-in<input type="date" name="checkIn" required></label>
          <label>Nights<input type="number" name="nights" min="1" step="1" inputmode="numeric" required></label>
          <label>Flat<select name="listing"><option value="home">Østerbro</option><option value="norrebro">Nørrebro</option></select></label>
          <label>Guests paid<input type="text" name="gross" inputmode="decimal" required placeholder="11250"></label>
          <label>Paid out<input type="text" name="payout" inputmode="decimal" required placeholder="10828,11"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save stay</button>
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

/** What a night costs the guest, what Airbnb takes and what you get, and the price to set. */
function priceCard(prices, ccy) {
  const money = (v) => esc(formatCurrency(v, ccy));
  const feePct = (AIRBNB_HOST_FEE * 100).toFixed(1);
  const { now, before } = prices;
  if (!now && !before) {
    return `<section class="card"><h2 class="card-title">Price a night</h2><p class="esp-empty">Add stays with nights (the CSV or by hand) to see what you charge a night and what Airbnb takes.</p></section>`;
  }
  const row = (label, a) =>
    a
      ? `<li><div><strong>${esc(label)}</strong><span>${a.stays} stay${a.stays === 1 ? '' : 's'} · ${a.nights} nights</span></div>
        <div class="ab-price-cols"><span><b>${money(a.guestNight)}</b>guests pay</span><span><b>${money(a.feeNight)}</b>Airbnb</span><span><b>${money(a.payoutNight)}</b>you get</span></div></li>`
      : '';
  // Default target: keep the payout a night you had before the fee went up; else today's.
  const target = Math.round((before || now).payoutNight / 50) * 50;
  return `
    <section class="card">
      <h2 class="card-title">Price a night</h2>
      <p class="card-subtitle">Average a night over the stays saved, cleaning fee left out. Airbnb's fee went from about 3.75% to ${feePct}% (15.5% + VAT) for EU hosts from 13 October 2026; guests pay nothing on top, so the price you set is what they pay.</p>
      <ul class="esp-activity ab-prices">
        ${row(`With the ${feePct}% fee`, now)}
        ${row('Before, about 3.75% fee', before)}
      </ul>
      <h3 class="cb-group">What to charge</h3>
      <form class="esp-form ip-inline-form ab-calc" data-airbnb-price>
        <label>You want to get a night<input type="text" inputmode="numeric" name="target" value="${target}" data-airbnb-target></label>
        <p class="ab-calc-out" data-airbnb-price-out data-fee="${AIRBNB_HOST_FEE}" data-ccy="${esc(ccy)}">${priceLine(target, ccy)}</p>
      </form>
      <p class="tb-note">${before ? 'Filled in with what you got a night before the fee went up.' : 'Filled in with what you get a night now.'} Change it to see the price. Seasons differ: compare with similar flats in Airbnb for your dates.</p>
    </section>`;
}

/** The answer line of the price calculator; also used by main.js while typing. */
export function priceLine(target, ccy = 'DKK') {
  const price = priceForPayout(target);
  if (!price) return 'Type what you want to get a night.';
  return `Set the price at <strong>${esc(formatCurrency(Math.ceil(price / 10) * 10, ccy))}</strong> a night. Airbnb keeps ${esc(formatCurrency(price - target, ccy))}.`;
}

/** The Østerbro listing's rating: tap the stars of a new review, or correct it to match Airbnb. */
function reviewCard(reviews, latest) {
  const stars = [5, 4, 3, 2, 1].map((n) => `<button type="button" class="btn btn-secondary btn-sm" data-airbnb-stars="${n}">${'★'.repeat(n)}</button>`).join('');
  return `
    <section class="card">
      <h2 class="card-title">Reviews · Østerbro</h2>
      ${
        latest
          ? `<div class="ab-review"><strong>★ ${esc(Number(latest.rating).toFixed(2))}</strong><span>${esc(latest.count)} review${Number(latest.count) === 1 ? '' : 's'} · updated ${esc(fmtDate(latest.date))}</span></div>`
          : '<p class="esp-empty">No reviews saved yet.</p>'
      }
      <h3 class="cb-group">Got a new review?</h3>
      <p class="esp-empty">Tap the stars the guest gave. The rating and the number of reviews above are worked out for you.</p>
      <div class="ab-stars">${stars}</div>
      <details class="esp-details">
        <summary>Correct it to match Airbnb</summary>
        <p class="esp-empty">Type what the Østerbro listing shows in the Airbnb app (not your overall host rating). It replaces today's figures.</p>
        <form class="esp-form ip-inline-form" data-airbnb-review>
          <label>Rating<input type="number" name="rating" min="1" max="5" step="0.01" inputmode="decimal" required value="${latest ? esc(Number(latest.rating).toFixed(2)) : ''}" placeholder="4.95"></label>
          <label>Number of reviews<input type="number" name="count" min="0" step="1" inputmode="numeric" required value="${latest ? esc(latest.count) : ''}"></label>
          <button type="submit" class="btn btn-primary btn-sm">Save</button>
        </form>
      </details>
      ${
        reviews.length > 1
          ? `<details class="esp-details"><summary>History</summary><ul class="esp-activity">${[...reviews]
              .reverse()
              .map((r) => `<li><div><strong>${esc(fmtDate(r.date))}</strong><span>${esc(r.count)} review${Number(r.count) === 1 ? '' : 's'}</span></div><div class="esp-activity-right"><strong>★ ${esc(Number(r.rating).toFixed(2))}</strong></div></li>`)
              .join('')}</ul></details>`
          : ''
      }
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
  // Every year since the first flat started, also years with nothing saved yet.
  const span = yearSpan(years, thisYear, listings);
  const pick = (span.includes(Number(state.airbnbYear)) && Number(state.airbnbYear)) || thisYear;
  const emptyYears = span.filter((y) => y < thisYear && !years.some((t) => t.year === y));
  const yr = years.find((y) => y.year === pick) || { year: pick, gross: 0, fees: 0, payout: 0, nights: 0, bookings: 0, upcoming: 0, received: 0, coming: 0, feePct: 0, perNight: 0, listings: {} };
  const avg = monthlyAverage(bookings, months, { today });
  // The Bookings card follows the chosen year (stays by check-in); "coming" = check-in after today.
  const yearBookings = bookings.filter((b) => String(b.checkIn || b.payoutDate || '').startsWith(String(pick)));
  const stats = bookingStats(yearBookings, { today });
  const stays = yearBookings.filter((b) => b.kind !== 'adjustment' && Number(b.nights) > 0).sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)));
  const prices = nightPrices(bookings);
  // Looking at this year: also the stays already booked for the years after it.
  const later =
    pick === thisYear
      ? bookings.filter((b) => b.kind !== 'adjustment' && Number(b.nights) > 0 && Number(String(b.checkIn).slice(0, 4)) > thisYear).sort((a, b) => String(a.checkIn).localeCompare(String(b.checkIn)))
      : [];
  const allTime = years.reduce((t, y) => ({ gross: t.gross + y.gross, payout: t.payout + y.payout, fees: t.fees + y.fees }), { gross: 0, payout: 0, fees: 0 });
  // Reviews are followed for Østerbro only; the overall Airbnb rating mixes in the old flat.
  const reviews = src.reviews.filter((r) => (r.propertyId || 'home') === 'home');
  const latestReview = reviews[reviews.length - 1];

  // Year bars: what guests paid, split into Airbnb's fee and your payout.
  const maxYear = Math.max(1, ...years.map((y) => y.gross));
  const yearBars = span
    .map((n) => years.find((y) => y.year === n) || { year: n, gross: 0, fees: 0, listings: {}, empty: true })
    .map((y) =>
      y.empty
        ? `<button type="button" class="ab-year is-empty ${y.year === pick ? 'is-on' : ''}" data-airbnb-year="${y.year}" aria-pressed="${y.year === pick}" aria-label="${y.year}: nothing saved">
        <span class="ab-year-val">–</span><span class="ab-year-bar"></span><span class="ab-year-label">${y.year}</span></button>`
        : `<button type="button" class="ab-year ${y.year === pick ? 'is-on' : ''}" data-airbnb-year="${y.year}" aria-pressed="${y.year === pick}" aria-label="${y.year}: ${esc(formatCurrency(y.gross, ccy))}">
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
        <div class="esp-kpi"><span class="esp-kpi-label">Bookings</span><strong class="esp-kpi-value">${esc(yr.bookings || '–')}</strong><span class="esp-kpi-sub">${yr.nights ? `${yr.nights} nights · ${money(yr.perNight)} a night` : 'details from the CSV'}</span></div>
      </div>
      <p class="tb-note">Tax on the rental income is in the Tax tab.</p>
      <p class="ab-storage ${src.fromDb ? 'is-db' : ''}">${
        src.fromDb
          ? `Saved in the shared tables (both phones see the same rows): ${src.bookings.length} booking${src.bookings.length === 1 ? '' : 's'}, ${src.months.length} month${src.months.length === 1 ? '' : 's'} from the earnings report, ${src.reviews.length} rating update${src.reviews.length === 1 ? '' : 's'}.`
          : 'Saved in the app for now. The shared Airbnb tables could not be read yet (not created, or you are offline).'
      }</p>
    </section>

    <section class="card">
      <h2 class="card-title">Every year</h2>
      <p class="card-subtitle">Since the start: guests paid ${money(allTime.gross)}, you got ${money(allTime.payout)}. Faded = still to come. Tap a year.</p>
      <div class="ab-years" role="group" aria-label="Choose a year">${yearBars}</div>
      ${
        emptyYears.length
          ? `<p class="tb-note ab-missing">Nothing saved for ${esc(emptyYears.length > 1 ? `${emptyYears[0]}–${emptyYears[emptyYears.length - 1]}` : String(emptyYears[0]))} yet. Those years come from Airbnb's earnings report: open the history link and tap Save, or add stays by hand under "Add Airbnb earnings".</p>`
          : ''
      }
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
      <h2 class="card-title">Bookings ${pick}</h2>
      <p class="card-subtitle">Stays with check-in in ${pick}${pick === thisYear ? ', including the ones still to come' : ''}.</p>
      ${
        stats.count
          ? `<div class="ab-stats">
              <div><strong>${stats.count}</strong><span>stays${stats.upcoming.length ? ` · ${stats.upcoming.length} still to come` : ''}</span></div>
              <div><strong>${stats.avgNights.toFixed(1)}</strong><span>nights per stay</span></div>
              <div><strong>${esc(whole(stats.payoutPerNight))}</strong><span>${esc(ccy)} a night earned, after Airbnb's fee</span></div>
              <div><strong>${stats.daysAhead ? Math.round(stats.daysAhead) : '–'}</strong><span>days booked ahead</span></div>
            </div>
            <ul class="esp-activity ab-stays">${stays
              .map((b) => {
                const coming = String(b.checkIn) > today;
                return `<li class="${coming ? 'is-coming' : ''}"><div><strong>${esc(shortDate(b.checkIn))}–${esc(fmtDate(b.checkOut))}${coming ? ' <em class="ab-tag">Coming</em>' : ''}</strong><span>${esc(b.nights)} nights · ${esc(AIRBNB_LISTINGS.find((l) => l.id === b.propertyId)?.label || '')}${b.bookedOn ? ` · booked ${esc(fmtDate(b.bookedOn))}` : ''}</span></div>
                <div class="esp-activity-right"><strong>${money(b.payout)}</strong><span>guest ${money(b.gross)} · fee ${money(b.fee)}</span></div></li>`;
              })
              .join('')}</ul>`
          : `<p class="esp-empty">${years.some((y) => y.year === pick) ? `Only monthly totals from the earnings report for ${pick}, no single stays.` : `No stays saved for ${pick}.`} A stay that is missing can be added under "Add Airbnb earnings".</p>`
      }
      ${
        later.length
          ? `<h3 class="cb-group">Already booked for ${esc([...new Set(later.map((b) => String(b.checkIn).slice(0, 4)))].join(' and '))}</h3>
            <ul class="esp-activity ab-stays">${later
              .map(
                (b) => `<li class="is-coming"><div><strong>${esc(fmtDate(b.checkIn))} <em class="ab-tag">Coming</em></strong><span>${esc(b.nights)} nights · ${esc(AIRBNB_LISTINGS.find((l) => l.id === b.propertyId)?.label || '')}${b.bookedOn ? ` · booked ${esc(fmtDate(b.bookedOn))}` : ''}</span></div>
                <div class="esp-activity-right"><strong>${money(b.payout)}</strong><span>guest ${money(b.gross)}</span></div></li>`
              )
              .join('')}</ul>`
          : ''
      }
    </section>

    ${priceCard(prices, ccy)}

    ${reviewCard(reviews, latestReview)}

    <section class="card">
      <h2 class="card-title">Worth knowing</h2>
      <ul class="ab-notes">
        <li>The fee is also taken on a cleaning fee. With the yearly deduction, cleaning and Airbnb's fee cannot be deducted from the income.</li>
        <li>Renting out the whole home is free of VAT, however much you earn.</li>
      </ul>
    </section>`;
}
