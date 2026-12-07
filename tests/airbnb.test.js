import test from 'node:test';
import assert from 'node:assert/strict';
import {
  airbnbMonths,
  airbnbTaxYear,
  airbnbYears,
  bookingStats,
  monthlyAverage,
  manualStay,
  encodeAirbnbLink,
  listingFor,
  parseAirbnbCsv,
  parseAirbnbLink,
  parseAmount,
  parseDate,
  rentalDeduction,
} from '../src/airbnb.js';

// Made-up rows in the layout of Airbnb's Danish export.
const CSV = [
  'Dato,Type,Bekræftelseskode,Bookingdato,Startdato,Slutdato,Nætter,Gæst,Opslag,Oplysninger,Henvisningskode,Valuta,Beløb,Udbetalt,Servicegebyr,Gebyr for Hurtig betaling,Rengøringsgebyr,Bruttoindtjening,Skat overført af Airbnb,Indtjeningsår',
  '03/02/2027,Reservation,AAA111,01/10/2027,03/01/2027,03/04/2027,3,Test Person,Flat in Copenhagen,,,DKK,806.25,,"193,75",,0.00,1000.00,0.00,',
  '07/02/2027,Reservation,BBB222,01/02/2027,07/01/2027,07/11/2027,10,Other Person,Flat in Copenhagen,,,DKK,8062.50,,"1.937,50",,100.00,10000.00,0.00,',
  '07/03/2027,Udbetaling,,,,,,,,,,DKK,,8062.50,,,,,,',
  '05/02/2023,Reservation,CCC333,04/20/2023,05/01/2023,05/03/2023,2,Someone,Cosy flat on Nørrebro,,,DKK,962.50,,"37,50",,0.00,1000.00,0.00,',
].join('\n');

test('amounts and dates in Airbnb\'s mixed formats', () => {
  assert.equal(parseAmount('4111.87'), 4111.87);
  assert.equal(parseAmount('988,13'), 988.13);
  assert.equal(parseAmount('2.890,75'), 2890.75);
  assert.equal(parseAmount('1,234.50'), 1234.5);
  assert.equal(parseAmount('-12,5'), -12.5);
  assert.equal(parseAmount(''), 0);
  assert.equal(parseDate('11/27/2026'), '2026-11-27');
  assert.equal(parseDate('2026-01-05'), '2026-01-05');
});

test('the CSV: reservations only, guest names left out, listings matched', () => {
  const r = parseAirbnbCsv(CSV);
  assert.deepEqual(r.errors, []);
  assert.equal(r.skipped, 1);
  assert.equal(r.bookings.length, 3);
  const a = r.bookings[0];
  assert.deepEqual([a.id, a.checkIn, a.checkOut, a.nights, a.gross, a.fee, a.payout, a.propertyId], ['abnb-AAA111', '2027-03-01', '2027-03-04', 3, 1000, 193.75, 806.25, 'home']);
  assert.equal(Object.values(a).includes('Test Person'), false);
  assert.equal(r.bookings[1].cleaning, 100);
  assert.equal(r.bookings[2].propertyId, 'norrebro');
  assert.equal(listingFor('Cozy apartment in the heart of Norrebro').id, 'norrebro');
  assert.deepEqual(parseAirbnbCsv('a,b\n1,2').errors.length, 1);
});

test('months: bookings win over the report for the same month and listing', () => {
  const { bookings } = parseAirbnbCsv(CSV);
  const months = [
    { month: '2027-03', propertyId: 'home', gross: 999, fees: 1, payout: 998 },
    { month: '2024-09', propertyId: 'norrebro', gross: 500, fees: 20, payout: 480 },
  ];
  const rows = airbnbMonths(bookings, months);
  assert.equal(rows.find((r) => r.month === '2027-03').gross, 1000);
  assert.equal(rows.find((r) => r.month === '2024-09').fromReport, true);
  const years = airbnbYears(bookings, months, { today: '2027-05-01' });
  const y27 = years.find((y) => y.year === 2027);
  assert.equal(y27.gross, 11000);
  assert.equal(y27.nights, 13);
  assert.equal(y27.bookings, 2);
  assert.equal(y27.upcoming, 8062.5);
  assert.equal(Math.round(y27.feePct * 10) / 10, 19.4);
  // Report-only months (no nights) do not dilute the price a night.
  const mixed = airbnbYears(bookings, [{ month: '2027-01', propertyId: 'home', gross: 5000, fees: 0, payout: 5000 }]).find((y) => y.year === 2027);
  assert.equal(mixed.perNight, 11000 / 13);
});

test('stats: nights per stay, price a night, days booked ahead', () => {
  const { bookings } = parseAirbnbCsv(CSV);
  const s = bookingStats(bookings, { today: '2027-05-01' });
  assert.equal(s.count, 3);
  assert.equal(s.nights, 15);
  assert.equal(Math.round(s.perNight), 800);
  assert.equal(s.upcoming.length, 1);
  assert.equal(Math.round(s.daysAhead), Math.round((50 + 180 + 11) / 3));
});

test('tax: one deduction per home split by ownership, 40% of the rest tax-free', () => {
  assert.equal(rentalDeduction(2026), 35100);
  assert.equal(rentalDeduction(2022), 31200);
  assert.equal(rentalDeduction(2030), 36200);
  const bookings = [{ id: 'x', kind: 'booking', payoutDate: '2027-07-02', checkIn: '2027-07-01', propertyId: 'home', gross: 60000, fee: 11625, payout: 48375, nights: 20 }];
  const [j, c] = airbnbTaxYear(bookings, [], 2027);
  assert.equal(j.owner, 'Janne');
  assert.equal(j.income, 30000);
  assert.equal(j.deduction, 18100);
  assert.equal(j.taxable, (30000 - 18100) * 0.6);
  assert.equal(c.taxable, j.taxable);
  const payoutBasis = airbnbTaxYear(bookings, [], 2027, { basis: 'payout' });
  assert.equal(payoutBasis[0].income, 24187.5);
  // Under the deduction: nothing taxable, and the deduction is capped at the income.
  const small = airbnbTaxYear([{ ...bookings[0], gross: 1000, payout: 900, propertyId: 'norrebro' }], [], 2027);
  assert.deepEqual([small.length, small[0].owner, small[0].deduction, small[0].taxable], [1, 'Janne', 1000, 0]);
});

test('the history link round-trips and drops unknown listings', () => {
  const enc = encodeAirbnbLink({ label: 'Report', months: [{ month: '2023-05', propertyId: 'norrebro', gross: 100, fees: 3.75, payout: 96.25 }, { month: '2023-06', propertyId: 'nowhere', gross: 1, payout: 1 }] });
  const d = parseAirbnbLink(enc);
  assert.equal(d.months.length, 1);
  assert.equal(d.months[0].payout, 96.25);
  assert.equal(parseAirbnbLink('junk'), null);
});

test('the link can carry the Østerbro rating', () => {
  const d = parseAirbnbLink(encodeAirbnbLink({ reviews: [{ date: '2026-12-06', propertyId: 'home', rating: 5, count: 1 }, { date: 'x', rating: 9 }] }));
  assert.deepEqual(d.reviews, [{ date: '2026-12-06', propertyId: 'home', rating: 5, count: 1 }]);
  assert.deepEqual(d.months, []);
});

test('received vs still to come, by the day Airbnb pays out', () => {
  const { bookings } = parseAirbnbCsv(CSV);
  const months = [{ month: '2027-01', propertyId: 'home', gross: 1200, fees: 50, payout: 1150 }];
  // On 2 May 2027 the March stay is paid out, the July one is not.
  const y = airbnbYears(bookings, months, { today: '2027-05-02' }).find((r) => r.year === 2027);
  assert.equal(y.received, 1150 + 806.25);
  assert.equal(y.coming, 8062.5);
  assert.equal(y.received + y.coming, y.payout);
  assert.equal(y.listings.home.coming, 8062.5);
});

test('average a month counts only what has been paid out', () => {
  const months = [
    { month: '2026-01', propertyId: 'home', gross: 1300, fees: 100, payout: 1200 },
    { month: '2026-06', propertyId: 'home', gross: 2500, fees: 100, payout: 2400 },
  ];
  const future = [{ id: 'f', kind: 'booking', payoutDate: '2026-12-20', checkIn: '2026-12-19', propertyId: 'home', gross: 9000, fee: 0, payout: 9000, nights: 3 }];
  const a = monthlyAverage(future, months, { today: '2026-12-06' });
  assert.equal(a.last12, 3600 / 12);
  assert.equal(a.thisYear, 3600 / 12);
  assert.equal(a.months, 12);
  assert.equal(a.sinceStart, 3600 / 12);
  // In June 2026 the January payout is half of this year's months so far... (1200 + 2400) / 6
  assert.equal(monthlyAverage([], months, { today: '2026-06-30' }).thisYear, 3600 / 6);
  assert.deepEqual(monthlyAverage([], [], { today: '2026-06-30' }), { last12: 0, thisYear: 0, sinceStart: 0, months: 0 });
});

test('a stay typed in by hand counts as a booking and replaces the report month', () => {
  const stay = manualStay({ checkIn: '2026-06-12', nights: '4', listing: 'home', gross: 11250, payout: 10828.11 });
  assert.deepEqual([stay.id, stay.payoutDate, stay.checkOut, stay.nights, stay.fee], ['abnb-manual-home-2026-06-12', '2026-06-13', '2026-06-16', 4, 421.89]);
  const months = [{ month: '2026-06', propertyId: 'home', gross: 11250, fees: 421.89, payout: 10828.11 }];
  const y = airbnbYears([stay], months, { today: '2026-12-06' }).find((r) => r.year === 2026);
  // Not counted twice: the booking wins over the report month.
  assert.equal(y.payout, 10828.11);
  assert.equal(y.bookings, 1);
  assert.equal(y.nights, 4);
  assert.equal(manualStay({ checkIn: '2026-12-31', nights: 2, listing: 'norrebro', gross: 1, payout: 1 }).checkOut, '2027-01-02');
});

// ---------- Years, price a night, star reviews (made-up figures) ----------
import { addStarReview, nightPrices, priceForPayout, yearSpan } from '../src/airbnb.js';

test('yearSpan runs from the first flat to this year, also without figures', () => {
  assert.deepEqual(yearSpan([{ year: 2026 }], 2026), [2022, 2023, 2024, 2025, 2026]);
  assert.deepEqual(yearSpan([{ year: 2027 }], 2026).at(-1), 2027);
});

test('nightPrices splits stays by the old and the new fee, weighted by nights', () => {
  const p = nightPrices([
    { kind: 'booking', checkIn: '2026-06-01', nights: 2, gross: 2000, fee: 75, payout: 1925 },
    { kind: 'booking', checkIn: '2026-11-01', nights: 4, gross: 4000, fee: 775, payout: 3225 },
    { kind: 'adjustment', checkIn: '2026-11-02', nights: 0, gross: -100, fee: 0, payout: -100 },
  ]);
  assert.equal(p.stays.length, 2);
  assert.equal(p.before.guestNight, 1000);
  assert.equal(p.now.payoutNight, 806.25);
  assert.equal(p.now.stays, 1);
});

test('priceForPayout grosses up for the 19.375% host fee', () => {
  assert.equal(Math.round(priceForPayout(806.25)), 1000);
  assert.equal(priceForPayout(0), 0);
});

test('addStarReview adds one review to the average', () => {
  assert.deepEqual(addStarReview({ rating: 5, count: 1 }, 4), { rating: 4.5, count: 2 });
  assert.deepEqual(addStarReview(undefined, 5), { rating: 5, count: 1 });
});

test('bookingStats gives what was earned a night after the fee', () => {
  const s = bookingStats([{ kind: 'booking', checkIn: '2026-01-01', nights: 4, gross: 4000, fee: 400, payout: 3600 }], { today: '2026-02-01' });
  assert.equal(s.payoutPerNight, 900);
  assert.equal(s.perNight, 1000);
});
