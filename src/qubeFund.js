// The Qube fund as it is held (Investments → Qube, Janne 2026-12-27); the plan for it is employeeFund.js.
// Pure functions. Typed in by hand from QRT's quarterly report per fund: household.qubeFund = {
//   purchases: [{ id, date, usd, rate, payer: 'Both' | 'Janne' | 'Christian', parts }],  rate = kr per dollar
//   values: [{ id, date, usd, rate, parts }],                                              the whole holding
//   repaid: [{ id, date, kr, note }],                                                      Janne → Christian
//   reported: [year],                                                                      purchases told to Skat
// }
// `parts` = { class id: USD } (FUND_CLASSES in employeeFund.js); `usd` is their sum.
// In Christian's name, half each between them, the tax too (Janne, 2026-12-27): what he laid out
// for her half, and her half of his tax on it, is her debt to him, with interest (the gældsbrev, qubeLoan). The value is the latest one typed in, plus what was bought after that
// day at what it cost; before any value is typed in it is what was paid.

const PEOPLE = ['Janne', 'Christian'];
const PAYERS = ['Both', ...PEOPLE];
const isDate = (d) => /^\d{4}-\d{2}-\d{2}$/.test(String(d || ''));
const pos = (v) => (Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : 0);
const partsOf = (r) => Object.fromEntries(Object.entries(r.parts || {}).filter(([, v]) => Number(v) >= 0).map(([k, v]) => [k, Number(v)]));
const byDate = (a, b) => a.date.localeCompare(b.date);
const sum = (list, of) => list.reduce((t, x) => t + of(x), 0);
const cost = (p) => p.usd * p.rate;

/** The saved purchases and values, oldest first; rows without a day, dollars or a rate are left out. */
export function qubeBook(household) {
  const src = (household && household.qubeFund) || {};
  const reported = (Array.isArray(src.reported) ? src.reported : []).map(Number);
  const clean = (list) => (Array.isArray(list) ? list : []).filter((r) => r && isDate(r.date) && pos(r.rate));
  return {
    reported,
    purchases: clean(src.purchases)
      .filter((r) => pos(r.usd))
      .map((r) => ({ id: String(r.id), date: r.date, usd: Number(r.usd), rate: Number(r.rate), parts: partsOf(r), payer: PAYERS.includes(r.payer) ? r.payer : 'Both' }))
      .sort(byDate),
    // 0 is a real value: everything lost or sold.
    values: clean(src.values)
      .filter((r) => Number(r.usd) >= 0)
      .map((r) => ({ id: String(r.id), date: r.date, usd: Number(r.usd), rate: Number(r.rate), parts: partsOf(r) }))
      .sort(byDate),
    repaid: (Array.isArray(src.repaid) ? src.repaid : [])
      .filter((r) => r && isDate(r.date) && pos(r.kr))
      .map((r) => ({ id: String(r.id), date: r.date, kr: Number(r.kr), note: String(r.note || '') }))
      .sort(byDate),
  };
}

/** The holding on `day`, { kr, usd }: the latest value until then plus later purchases at cost. */
export function qubeValueOn(book, day) {
  const last = book.values.filter((v) => v.date <= day).pop();
  const later = book.purchases.filter((p) => p.date <= day && (!last || p.date > last.date));
  return { kr: (last ? cost(last) : 0) + sum(later, cost), usd: (last ? last.usd : 0) + sum(later, (p) => p.usd) };
}

/** Per class, USD: [{ id, paid, value, gain, returnPct }], the ones with money in only. */
export function qubeClasses(book, today) {
  const bought = book.purchases.filter((p) => p.date <= today);
  const last = book.values.filter((v) => v.date <= today).pop();
  const of = (id) => (r) => r.parts[id] || 0;
  const ids = [...new Set([...bought, ...(last ? [last] : [])].flatMap((r) => Object.keys(r.parts)))];
  return ids
    .map((id) => {
      const paid = sum(bought, of(id));
      const value = (last ? of(id)(last) : 0) + sum(bought.filter((p) => !last || p.date > last.date), of(id));
      return { id, paid, value, gain: value - paid, returnPct: paid > 0 ? ((value - paid) / paid) * 100 : 0 };
    })
    .filter((c) => c.paid > 0 || c.value > 0);
}

/**
 * The earliest year whose purchases Skat should be told about now, { year, deadline }, or null: from 15 March of
 * the year after (when the årsopgørelse is out) until it is marked as done. After 1 July a loss can no longer
 * be deducted (C.B.4.3.4).
 */
export function qubeToReport(book, today) {
  const years = [...new Set(book.purchases.map((p) => Number(p.date.slice(0, 4))))];
  const year = years.find((y) => today >= `${y + 1}-03-15` && !book.reported.includes(y));
  return year ? { year, deadline: `${year + 1}-07-01` } : null;
}

/** The last day of the latest whole quarter before `today`. */
export function lastQuarterEnd(today) {
  const [y, m] = today.split('-').map(Number);
  return new Date(Date.UTC(y, Math.floor((m - 1) / 3) * 3, 0)).toISOString().slice(0, 10);
}

/**
 * The quarter end whose report should be typed in now, or ''. From the month after next (31 March's from
 * 1 May; when QRT sends it is not known), for money bought by then, until a value of that day or later is in.
 */
export function qubeReportDue(book, today) {
  const end = lastQuarterEnd(today);
  if (Number(today.slice(5, 7)) % 3 === 1 || !book.purchases.some((p) => p.date <= end)) return '';
  return book.values.some((v) => v.date >= end) ? '' : end;
}

/** Value, what was paid in all and by each, and the return before tax, kr. */
export function qubeSummary(book, today) {
  const bought = book.purchases.filter((p) => p.date <= today);
  const paidKr = sum(bought, cost);
  const paidUsd = sum(bought, (p) => p.usd);
  const { kr: value, usd: valueUsd } = qubeValueOn(book, today);
  const paid = Object.fromEntries(PEOPLE.map((who) => [who, sum(bought, (p) => (p.payer === 'Both' ? cost(p) / 2 : p.payer === who ? cost(p) : 0))]));
  const pct = (now, then) => (then > 0 ? ((now - then) / then) * 100 : 0);
  return {
    value,
    valueUsd,
    paidKr,
    paidUsd,
    gain: value - paidKr,
    returnPct: pct(value, paidKr),
    gainUsd: valueUsd - paidUsd,
    returnUsdPct: pct(valueUsd, paidUsd),
    paid,
    valuedOn: (book.values.filter((v) => v.date <= today).pop() || {}).date || '',
  };
}

/**
 * What Janne owes Christian for her half, kr (negative: he owes her): half of each purchase he paid, less half
 * of each she paid, plus her half of his tax for the years that are over (`taxes` = [{ year, kr }], counted from
 * 31 December), less what she paid back. Simple interest at `pct` a year from each day to `today`, day by
 * day, never added to the debt. `rows` = [{ id, date, kind: 'purchase' | 'tax' | 'repaid', kr, note }], oldest first.
 */
export function qubeLoan(book, pct, today, taxes = []) {
  const rows = [
    ...book.purchases.filter((p) => p.payer !== 'Both').map((p) => ({ id: p.id, date: p.date, kind: 'purchase', kr: (p.payer === 'Christian' ? 1 : -1) * (cost(p) / 2), note: '' })),
    ...taxes.map((t) => ({ id: `tax-${t.year}`, date: `${t.year}-12-31`, kind: 'tax', kr: t.kr / 2, note: String(t.year) })),
    ...book.repaid.map((r) => ({ id: r.id, date: r.date, kind: 'repaid', kr: -r.kr, note: r.note })),
  ]
    .filter((r) => r.date <= today)
    .sort(byDate);
  const days = (iso) => (Date.parse(today) - Date.parse(iso)) / 86400000;
  const principal = sum(rows, (r) => r.kr);
  const interest = sum(rows, (r) => (r.kr * pct * days(r.date)) / 36500);
  return { rows, principal, interest, owed: principal + interest };
}

/** The year's change in value up to `today`, kr: what the yearly tax (lager) is worked out on. */
export function qubeYearGain(book, today) {
  const year = today.slice(0, 4);
  const start = qubeValueOn(book, `${Number(year) - 1}-12-31`).kr;
  const bought = book.purchases.filter((p) => p.date.startsWith(year) && p.date <= today);
  return qubeValueOn(book, today).kr - start - sum(bought, cost);
}

const quarterOf = (iso) => Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1;
/** The last day of the quarter `iso` is in. */
const nextDay = (iso) => new Date(Date.parse(iso) + 86400000).toISOString().slice(0, 10);
const quarterEnd = (iso) => new Date(Date.UTC(Number(iso.slice(0, 4)), quarterOf(iso) * 3, 0)).toISOString().slice(0, 10);
const daysBetween = (from, to) => (Date.parse(to) - Date.parse(from)) / 86400000;

/** One period's return in %, `of` = a row's dollars; null when a report has no figure for it. */
function periodReturn(book, before, end, of) {
  const bought = book.purchases.filter((p) => p.date <= end.date && (!before || p.date > before.date) && of(p) > 0);
  const start = before ? of(before) : 0;
  const now = of(end);
  if (now === undefined || (start === undefined && book.purchases.some((p) => p.date <= before.date && of(p) > 0))) return null;
  // Money put in during the period counts for the days it was in (modified Dietz); before the first purchase nothing was.
  const from = start > 0 ? before.date : (bought[0] || {}).date;
  if (!from || from >= end.date) return null;
  const length = daysBetween(from, end.date);
  const base = (start || 0) + sum(bought, (p) => of(p) * (daysBetween(p.date, end.date) / length));
  return base > 0 ? ((now - (start || 0) - sum(bought, of)) / base) * 100 : null;
}

/**
 * The actual return per quarter in USD, as QRT reports it, before tax: [{ date, label, year, returnPct, classes:
 * { id: % | null } }], oldest first. From the reports of a quarter's end only (a value up to 10 days before it
 * counts too); a quarter without a report is joined with the next one that has it ("Q1–Q2").
 */
export function qubeQuarters(book, today) {
  const reports = new Map();
  for (const v of book.values) if (v.date <= today && daysBetween(v.date, quarterEnd(v.date)) <= 10) reports.set(quarterEnd(v.date), v);
  const ids = [...new Set(book.purchases.flatMap((p) => Object.keys(p.parts)))];
  const first = (book.purchases[0] || {}).date;
  let before = null;
  const rows = [];
  for (const [end, v] of reports) {
    const returnPct = periodReturn(book, before, v, (r) => r.usd);
    if (returnPct !== null) {
      const since = before ? nextDay(quarterEnd(before.date)) : first;
      const q = `Q${quarterOf(end)}`;
      const joined = quarterEnd(since) !== end;
      const from = `Q${quarterOf(since)}${since.slice(0, 4) === end.slice(0, 4) ? '' : ` ${since.slice(2, 4)}`}`;
      rows.push({
        date: end,
        label: joined ? `${from}–${q}` : q,
        year: end.slice(0, 4),
        returnPct,
        classes: Object.fromEntries(ids.map((id) => [id, periodReturn(book, before, v, (r) => r.parts[id])])),
      });
    }
    before = v;
  }
  return rows;
}

/**
 * The quarters still to come, to fill a block of `count`: the same rows with no figures (returnPct null), from the
 * quarter after `rows`' last, else the quarter of `start`, the day the money goes in.
 */
export function comingQuarters(rows, start, count) {
  const last = rows[rows.length - 1];
  let day = last ? nextDay(last.date) : start;
  const out = [];
  while (day && out.length < count) {
    const date = quarterEnd(day);
    out.push({ date, label: `Q${quarterOf(date)}`, year: date.slice(0, 4), returnPct: null, classes: {} });
    day = nextDay(date);
  }
  return out;
}

/** Value against what was paid on every day something was typed in: [{ date, value, paid }]. */
export function qubeHistory(book, today) {
  const days = [...new Set([...book.purchases, ...book.values].map((r) => r.date))].filter((d) => d <= today).sort();
  return days.map((date) => ({ date, value: qubeValueOn(book, date).kr, paid: sum(book.purchases.filter((p) => p.date <= date), cost) }));
}
