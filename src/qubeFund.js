// The Qube fund as it is held (Investments → Qube, Janne 2026-12-27); the plan for it is employeeFund.js.
// Pure functions. Typed in by hand from QRT's quarterly report per fund: household.qubeFund = {
//   purchases: [{ id, date, usd, rate, payer: 'Both' | 'Janne' | 'Christian', parts }],  rate = kr per dollar
//   values: [{ id, date, usd, rate, parts }],                                              the whole holding
//   repaid: [{ id, date, kr }],                                                            Christian → Janne
// }
// `parts` = { class id: USD } (FUND_CLASSES in employeeFund.js); `usd` is their sum.
// All in Christian's name (Janne, 2026-12-27): he owes Janne what she paid ('Both' = half) less `repaid`,
// without interest until a rate is agreed. The value is the latest one typed in, plus what was bought after that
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
  const clean = (list) => (Array.isArray(list) ? list : []).filter((r) => r && isDate(r.date) && pos(r.rate));
  return {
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
      .map((r) => ({ id: String(r.id), date: r.date, kr: Number(r.kr) }))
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

/** Value, what was paid, return, kr, and what Christian owes Janne (`owes`; negative: paid back too much). */
export function qubeSummary(book, today) {
  const bought = book.purchases.filter((p) => p.date <= today);
  const paidKr = sum(bought, cost);
  const paidUsd = sum(bought, (p) => p.usd);
  const { kr: value, usd: valueUsd } = qubeValueOn(book, today);
  const paid = Object.fromEntries(PEOPLE.map((who) => [who, sum(bought, (p) => (p.payer === 'Both' ? cost(p) / 2 : p.payer === who ? cost(p) : 0))]));
  const repaid = sum(book.repaid.filter((r) => r.date <= today), (r) => r.kr);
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
    repaid,
    owes: paid.Janne - repaid,
    valuedOn: (book.values.filter((v) => v.date <= today).pop() || {}).date || '',
  };
}

/** The year's change in value up to `today`, kr: what the yearly tax (lager) is worked out on. */
export function qubeYearGain(book, today) {
  const year = today.slice(0, 4);
  const start = qubeValueOn(book, `${Number(year) - 1}-12-31`).kr;
  const bought = book.purchases.filter((p) => p.date.startsWith(year) && p.date <= today);
  return qubeValueOn(book, today).kr - start - sum(bought, cost);
}

/** Value against what was paid on every day something was typed in: [{ date, value, paid }]. */
export function qubeHistory(book, today) {
  const days = [...new Set([...book.purchases, ...book.values].map((r) => r.date))].filter((d) => d <= today).sort();
  return days.map((date) => ({ date, value: qubeValueOn(book, date).kr, paid: sum(book.purchases.filter((p) => p.date <= date), cost) }));
}
