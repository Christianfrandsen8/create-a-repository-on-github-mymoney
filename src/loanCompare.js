// Lån → Sammenlign med nyt lån: the current loan against a new loan offer (omlægning), year by
// year, in ydelse after the rentefradrag, and what the switch gains over time.
//
// The offer is the bank's own figures, typed in from its finansieringsforslag (facts only): the
// new loan's payment plan, the switching costs and the payoff of the current loan. The current
// loan is either the app's plan (the rates known in laan_satser) or the bank's own forecast in the
// same document. Both are taxed with the app's rules (each person's kommuneskat + kirkeskat from
// tax_rates, plus 8 % on the first 50,000 kr each a year), so the two stand on equal terms.
//
// Gain at the end of a year = what the new loan has saved in ydelse after tax so far
//   + (the current loan's restgæld − the new loan's restgæld) + provenu − costs paid in cash.
// So it starts below zero by the switching costs (they are added to the new loan's hovedstol),
// and at the end, when both loans are paid off, it is the money saved.

import { DEFAULT_DEDUCTION, scheduleByYear, taxRatesFor } from './mortgage.js';

/**
 * Jyske Bank's finansieringsforslag of 16.11.2026: Jyske Frihed (variable rate, rentetillæg in the
 * rate) to replace the Jyske Rentetilpasning F1 loan, expected established 30.11.2026.
 * Terms: [termin or year, ydelse før skat, afdrag, renter (rente + tillæg), restgæld].
 */
export const DEFAULT_OFFER = {
  id: 'jyske-frihed-2026-11',
  name: 'Jyske Frihed',
  source: 'Jyske Bank, finansieringsforslag 16.11.2026',
  established: '2026-11-30',
  principal: 8092100,
  ratePct: 3.2468, // udlånsrente: basisrente 2,6383 + rentetillæg 0,6085
  basePct: 2.6383,
  marginPct: 0.6085,
  rateResetDate: '2027-01-01',
  years: 28,
  // Costs of the new loan, added to its hovedstol (Provenuberegning).
  costs: [
    { label: 'Stiftelsesprovision', amount: 28322 },
    { label: 'Bevillingsomkostninger', amount: 7500 },
    { label: 'Tinglysningsafgift, fast', amount: 1825 },
    { label: 'Gebyr for indfrielsesafregning', amount: 750 },
  ],
  // The current loan's interest from its last term to the payoff (delydelse), paid in cash.
  payoff: { balance: 8053664, interest: 39294, from: '2026-10-01', to: '2026-11-30' },
  provenu: 38,
  terms: [
    ['2026-12-31', 38494, 15648, 22846, 8076452],
    ['2027-03-31', 111460, 44693, 66767, 8031759],
    ['2027-06-30', 111460, 45062, 66398, 7986697],
    ['2027-09-30', 111460, 45435, 66025, 7941262],
    ['2027-12-31', 111460, 45810, 65649, 7895451],
    ['2028-03-31', 111460, 46189, 65272, 7849262],
    ['2028-06-30', 111460, 46571, 64889, 7802691],
    ['2028-09-30', 111460, 46956, 64505, 7755736],
    ['2028-12-31', 111460, 47344, 64116, 7708392],
    [2029, 445841, 193323, 252518, 7515069],
    [2030, 445410, 200042, 245368, 7315027],
    [2031, 444979, 206961, 238018, 7108066],
    [2032, 444979, 213851, 231127, 6894215],
    [2033, 444979, 220971, 224008, 6673244],
    [2034, 444979, 228328, 216651, 6444916],
    [2035, 444979, 235929, 209050, 6208987],
    [2036, 444979, 243784, 201195, 5965202],
    [2037, 444979, 251900, 193079, 5713302],
    [2038, 444979, 260287, 184692, 5453016],
    [2039, 444979, 268952, 176027, 5184063],
    [2040, 444979, 277906, 167073, 4906157],
    [2041, 444979, 287158, 157820, 4618999],
    [2042, 444979, 296719, 148260, 4322280],
    [2043, 444979, 306597, 138382, 4015683],
    [2044, 444979, 316805, 128174, 3698879],
    [2045, 444979, 327352, 117627, 3371527],
    [2046, 444979, 338250, 106729, 3033277],
    [2047, 444979, 349511, 95468, 2683766],
    [2048, 444979, 361147, 83832, 2322618],
    [2049, 444979, 373171, 71808, 1949447],
    [2050, 444979, 385595, 59384, 1563853],
    [2051, 444979, 398432, 46547, 1165421],
    [2052, 444979, 411697, 33282, 753724],
    [2053, 444979, 425403, 19576, 328321],
    [2054, 333734, 328321, 5413, 0],
  ],
  // The same document's forecast for the current loan (rente unchanged at 2,285 % + bidrag 0,6887 %).
  // [termin or year, ydelse før skat, afdrag, renter, bidrag, restgæld]
  currentTerms: [
    ['2026-12-31', 110795, 50923, 46006, 13866, 8002741],
    ['2027-03-31', 122994, 44014, 65201, 13779, 7958727],
    ['2027-06-30', 122918, 44373, 64842, 13703, 7914354],
    ['2027-09-30', 122842, 44734, 64481, 13627, 7869619],
    ['2027-12-31', 122765, 45099, 64116, 13550, 7824521],
    ['2028-03-31', 122706, 45456, 63778, 13472, 7779064],
    ['2028-06-30', 122628, 45827, 63408, 13394, 7733238],
    ['2028-09-30', 122549, 46200, 63034, 13315, 7687038],
    ['2028-12-31', 122470, 46577, 62658, 13235, 7640461],
    [2029, 489152, 190088, 246931, 52132, 7450373],
    [2030, 487913, 196318, 240788, 50807, 7254055],
    [2031, 486634, 202753, 234442, 49439, 7051301],
    [2032, 485316, 209400, 227891, 48025, 6841901],
    [2033, 483957, 216271, 221120, 46565, 6625630],
    [2034, 482555, 223366, 214131, 45058, 6402264],
    [2035, 481111, 230697, 206913, 43501, 6171568],
    [2036, 479622, 238271, 199458, 41892, 5933296],
    [2037, 478089, 246100, 191758, 40231, 5687197],
    [2038, 476509, 254190, 183804, 38516, 5433007],
    [2039, 474883, 262551, 175589, 36744, 5170456],
    [2040, 473210, 271193, 167103, 34913, 4899263],
    [2041, 471489, 280128, 158338, 33023, 4619134],
    [2042, 469721, 289367, 149285, 31070, 4329768],
    [2043, 467905, 298920, 139933, 29052, 4030847],
    [2044, 466043, 308802, 130272, 26968, 3722045],
    [2045, 464136, 319029, 120292, 24816, 3403016],
    [2046, 462188, 329616, 109981, 22591, 3073400],
    [2047, 460202, 340581, 99328, 20293, 2732819],
    [2048, 458188, 351948, 88322, 17918, 2380871],
    [2049, 456158, 363748, 76947, 15464, 2017124],
    [2050, 454136, 376018, 65191, 12928, 1641106],
    [2051, 452165, 388821, 53039, 10305, 1252284],
    [2052, 450337, 402272, 40472, 7593, 850013],
    [2053, 448908, 416649, 27471, 4787, 433363],
    [2054, 449281, 433363, 14006, 1912, 0],
  ],
};

/** Switching costs in total (added to the new loan). */
export const offerCosts = (offer) => (offer.costs || []).reduce((t, c) => t + Number(c.amount || 0), 0);

const yearOf = (k) => Number(String(k).slice(0, 4));

/** Sum per year of the offer's terms (a year row stays as it is). */
// A year row covers 12 months, unless it is the loan's last and shorter year: then as many terms
// as its ydelse holds at the year before's term payment (2054: 333,734 = 3 × 111,245 → 9 months).
function yearMonths(rows, i) {
  const [k, total] = rows[i];
  if (typeof k !== 'number') return 3;
  const prev = rows[i - 1];
  const last = i === rows.length - 1;
  if (!last || !prev || typeof prev[0] !== 'number') return 12;
  const term = prev[1] / 4;
  return Math.min(12, Math.max(1, Math.round(total / term)) * 3);
}

function offerYears(offer) {
  const out = new Map();
  for (const [i, [k, total, repayment, interest, balance]] of offer.terms.entries()) {
    const y = yearOf(k);
    const cur = out.get(y) || { year: y, total: 0, repayment: 0, interestAndContribution: 0, balance: 0, months: 0 };
    cur.total += total;
    cur.repayment += repayment;
    cur.interestAndContribution += interest;
    cur.balance = balance;
    cur.months += yearMonths(offer.terms, i);
    out.set(y, cur);
  }
  return out;
}

/** The bank's forecast for the current loan, per year. */
function bankCurrentYears(offer) {
  const out = new Map();
  const rows = offer.currentTerms || [];
  for (const [i, [k, total, repayment, interest, contribution, balance]] of rows.entries()) {
    const y = yearOf(k);
    const cur = out.get(y) || { year: y, total: 0, repayment: 0, interestAndContribution: 0, balance: 0, months: 0 };
    cur.total += total;
    cur.repayment += repayment;
    cur.interestAndContribution += interest + contribution;
    cur.balance = balance;
    cur.months += yearMonths(rows, i);
    out.set(y, cur);
  }
  return out;
}

/**
 * The app's rentefradrag on a year's rente + bidrag: each person's kommuneskat + kirkeskat (their
 * average, the loan split equally) and 8 % on the first 50,000 kr per person.
 */
export function deductionFor(year, cost, taxRateRows, people = ['Christian', 'Janne']) {
  const d = DEFAULT_DEDUCTION;
  const pcts = taxRateRows ? taxRatesFor(taxRateRows, people, d.basePct).pctFor(year) : null;
  const base = pcts && pcts.length ? pcts.reduce((t, v) => t + v, 0) / pcts.length : d.basePct;
  const extra = Math.max(0, Math.min(cost, d.extraLimit * people.length));
  return (cost * base) / 100 + (extra * d.extraPct) / 100;
}

/**
 * Year by year from the year the offer starts: the current loan and the new one, ydelse before and
 * after tax, ydelse after tax per month, restgæld, and the gain so far.
 * currentRows: the current loan's mortgageSchedule rows (the app's plan), used when basis = 'app'.
 * Returns { start, years: [{ year, months, current, next, saved, gain }], costs, startGain, breakEven }.
 */
export function compareLoans({ offer = DEFAULT_OFFER, currentRows = [], basis = 'app', taxRateRows = null } = {}) {
  const startYear = yearOf(offer.established);
  const nextYears = offerYears(offer);
  // The current loan's payoff interest (delydelse) is paid in the switch year, deductible.
  const sw = nextYears.get(startYear);
  if (sw && offer.payoff) {
    sw.total += offer.payoff.interest;
    sw.interestAndContribution += offer.payoff.interest;
  }
  let curYears;
  if (basis === 'bank') curYears = bankCurrentYears(offer);
  else {
    // The app's plan for the terms after the switch date.
    const after = currentRows.filter((r) => String(r.date) > offer.established);
    curYears = new Map(
      scheduleByYear(after).map((y) => [y.year, { year: y.year, total: y.total, repayment: y.repayment, interestAndContribution: y.interestAndContribution, balance: y.balance, months: y.terms * 3 }])
    );
  }
  const lastYear = Math.max(...nextYears.keys(), ...curYears.keys());
  const empty = (year) => ({ year, total: 0, repayment: 0, interestAndContribution: 0, balance: 0, months: 0 });
  const afterTax = (y) => ({ ...y, afterTax: y.total - deductionFor(y.year, y.interestAndContribution, taxRateRows) });
  const costs = offerCosts(offer);
  const startBalance = offer.payoff ? offer.payoff.balance : 0;
  // At the switch the new loan stands at minus its oprettelse costs (they are what makes its
  // restgæld higher than the current loan's; the bank's rounding leaves 1 kr either way).
  const startGain = offer.costs && offer.costs.length ? -costs : startBalance - offer.principal + (offer.provenu || 0);
  let saved = 0;
  const years = [];
  for (let year = startYear; year <= lastYear; year += 1) {
    const current = afterTax(curYears.get(year) || empty(year));
    const next = afterTax(nextYears.get(year) || empty(year));
    // The switch year: both over the same months (the new loan's months include the old loan's
    // payoff interest). Later: each loan over the months it is paid in (a loan paid off early
    // has a shorter last year).
    const months = year === startYear ? Math.max(current.months, next.months, 1) : 12;
    current.perMonth = current.afterTax / (year === startYear ? months : current.months || 12);
    next.perMonth = next.afterTax / (year === startYear ? months : next.months || 12);
    saved += current.afterTax - next.afterTax;
    years.push({ year, months, current, next, saved, gain: saved + current.balance - next.balance + (offer.provenu || 0) });
  }
  const be = years.find((y) => y.gain >= 0);
  // Months from the switch until the gain reaches 0: straight line between year ends (the first
  // point is the switch itself, the end of the switch year is that many months after it).
  const switchMonth = Number(offer.established.slice(5, 7));
  let breakEvenMonths = null;
  let prev = { months: 0, gain: startGain };
  for (const y of years) {
    const at = 12 - switchMonth + (y.year - startYear) * 12;
    if (y.gain >= 0) {
      breakEvenMonths = prev.gain >= 0 ? prev.months : Math.ceil(prev.months + ((at - prev.months) * -prev.gain) / (y.gain - prev.gain));
      break;
    }
    prev = { months: at, gain: y.gain };
  }
  return { start: offer.established, startYear, years, costs, startGain, breakEven: be ? be.year : null, breakEvenMonths, basis };
}

