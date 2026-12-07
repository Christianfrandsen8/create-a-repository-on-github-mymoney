// Ejendomsskat on the home, in long format (table ejendomsskat): one row per year, owner and line
// (post): Grundskyld, Ejendomsværdiskat, Rottebekæmpelse, ... Each line is collected either over
// the wages through the owner's forskudsopgørelse (opkraeves 'loen'; grundskyld and
// ejendomsværdiskat since 2024) or by the kommune's ejendomsskattebillet, paid from the budget
// account (opkraeves 'billet'; e.g. rottebekæmpelse). The valuations the taxes are worked out from
// are in the table ejendomsvurdering. Pure helpers; the card is in ejendomsskatView.js and the
// husleje (mortgage.js averageHousing) uses ejendomsskatPerMonth.

const num = (v) => (v === null || v === undefined || v === '' ? 0 : Number(v));

export const EJENDOMSSKAT_OWNERS = ['Christian', 'Janne'];
/** The lines in the order the card shows them; other names follow alphabetically. */
export const EJENDOMSSKAT_POSTS = ['Grundskyld', 'Ejendomsværdiskat', 'Rottebekæmpelse'];
export const OPKRAEVES = { loen: 'Over lønnen', billet: 'Ejendomsskattebillet' };

const monthOf = (iso) => Number(String(iso).slice(5, 7));
const postOrder = (a, b) => {
  const ia = EJENDOMSSKAT_POSTS.indexOf(a);
  const ib = EJENDOMSSKAT_POSTS.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'da');
};

/** One table row → a line: { id, year, owner, post, via, start, end, months, amount, perMonth, estimate, source, grundlag }. */
function toLine(r) {
  const year = Number(r.aar);
  const start = r.start_periode || `${year}-01-01`;
  const end = r.slut_periode || `${year}-12-31`;
  const months = Math.max(1, monthOf(end) - monthOf(start) + 1);
  const amount = num(r.beloeb);
  return {
    id: r.id,
    year,
    owner: r.ejer || 'Fælles',
    post: r.post,
    via: r.opkraeves === 'billet' ? 'billet' : 'loen',
    start,
    end,
    months,
    amount,
    perMonth: amount / months,
    estimate: Boolean(r.skoen),
    source: r.kilde || null,
    grundlag: r.grundlag == null || r.grundlag === '' ? null : Number(r.grundlag),
    carried: false,
    scaled: false,
    fromYear: year,
  };
}

/** Lines → one year's summary: totals per line name, per owner, over the wages / on the billet. */
function summarize(year, lines) {
  const sum = (list) => list.reduce((t, l) => t + l.amount, 0);
  const posts = [...new Set(lines.map((l) => l.post))].sort(postOrder);
  const byPost = Object.fromEntries(posts.map((p) => [p, sum(lines.filter((l) => l.post === p))]));
  const owners = [...new Set(lines.map((l) => l.owner))];
  const people = owners.map((owner) => {
    const own = lines.filter((l) => l.owner === owner);
    return { owner, total: sum(own), byPost: Object.fromEntries(posts.map((p) => [p, sum(own.filter((l) => l.post === p))])) };
  });
  const wageOwners = new Set(lines.filter((l) => l.via === 'loen' && !l.carried).map((l) => l.owner));
  const ownersWithWages = EJENDOMSSKAT_OWNERS.filter((o) => wageOwners.has(o));
  const start = lines.map((l) => l.start).sort()[0] || `${year}-01-01`;
  const end = lines.map((l) => l.end).sort().at(-1) || `${year}-12-31`;
  const months = monthOf(end) - monthOf(start) + 1;
  return {
    year,
    lines,
    posts,
    byPost,
    people,
    grundskyld: byPost.Grundskyld || 0,
    vaerdiskat: byPost['Ejendomsværdiskat'] || 0,
    wages: sum(lines.filter((l) => l.via === 'loen')),
    billet: sum(lines.filter((l) => l.via === 'billet')),
    total: sum(lines),
    perMonth: lines.reduce((t, l) => t + l.perMonth, 0),
    start,
    end,
    months,
    partial: months < 12,
    estimate: lines.some((l) => l.estimate || l.carried),
    carried: lines.length > 0 && lines.every((l) => l.carried),
    scaled: lines.some((l) => l.scaled),
    carriedFrom: [...new Set(lines.filter((l) => l.carried).map((l) => l.fromYear))],
    sources: [...new Set(lines.filter((l) => !l.carried).map((l) => l.source).filter(Boolean))],
    missing: ownersWithWages.length ? EJENDOMSSKAT_OWNERS.filter((o) => !wageOwners.has(o)) : [],
  };
}

/** Table rows → the years that have rows, by year (summaries as in summarize, with their lines). */
export function ejendomsskatYears(rows) {
  const lines = (rows || []).filter((r) => r && r.post).map(toLine);
  const years = [...new Set(lines.map((l) => l.year))].sort((a, b) => a - b);
  return years.map((y) => summarize(y, lines.filter((l) => l.year === y)));
}

/**
 * The lines in force for a year, per post: that year's lines of the post when it has any, else all
 * lines of the post from the latest earlier year that has it, else from the earliest later one (a
 * whole year preferred; only into a year without lines of its own). Carried lines cover the whole year; a part year is scaled to 12 months
 * (× 12 ÷ its months). null without any rows.
 */
export function ejendomsskatFor(years, year) {
  if (!years.length) return null;
  const all = years.flatMap((y) => y.lines);
  const lines = [];
  // A year with lines of its own only takes posts from earlier years (a later post, e.g. a fee
  // first billed the year after the takeover, is not carried back into the takeover year).
  const hasOwn = all.some((l) => l.year === year);
  for (const post of [...new Set(all.map((l) => l.post))]) {
    const same = all.filter((l) => l.post === post);
    const own = same.filter((l) => l.year === year);
    if (own.length) {
      lines.push(...own);
      continue;
    }
    const yearsWith = [...new Set(same.map((l) => l.year))].sort((a, b) => a - b);
    const earlier = yearsWith.filter((y) => y < year).at(-1);
    const later = yearsWith.filter((y) => y > year);
    const whole = (y) => same.filter((l) => l.year === y).every((l) => l.months === 12);
    if (earlier == null && hasOwn) continue;
    const from = earlier ?? later.find(whole) ?? later[0];
    for (const pick of same.filter((l) => l.year === from)) {
      const annual = (pick.amount * 12) / pick.months;
      lines.push({ ...pick, year, start: `${year}-01-01`, end: `${year}-12-31`, months: 12, amount: annual, perMonth: annual / 12, carried: true, scaled: pick.months < 12, fromYear: pick.year });
    }
  }
  return summarize(year, lines);
}

/**
 * Average ejendomsskat per month over the months from..to (YYYY-MM-DD, whole months): each month
 * the lines in force that year (ejendomsskatFor) whose period covers it. null without rows.
 */
export function ejendomsskatPerMonth(years, from, to) {
  if (!years.length || !from || !to || from > to) return null;
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let sum = 0;
  let months = 0;
  let cache = null;
  while (y < ty || (y === ty && m <= tm)) {
    if (!cache || cache.year !== y) cache = ejendomsskatFor(years, y);
    for (const l of cache.lines) if (m >= monthOf(l.start) && m <= monthOf(l.end)) sum += l.perMonth;
    months += 1;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months ? sum / months : null;
}

/** True when the table has lines on the ejendomsskattebillet (then the bank's postings are not added on top). */
export const hasBilletLines = (years) => years.some((y) => y.lines.some((l) => l.via === 'billet'));

/** What the budget account paid in the bank's category Ejendomsskat (the ejendomsskattebillet), per year: Map(year → kr). */
export function ejendomsskatPaidByYear(bankRows, category = 'Ejendomsskat') {
  const out = new Map();
  for (const r of bankRows || []) {
    if (r.kategori !== category) continue;
    const y = Number(String(r.dato).slice(0, 4));
    out.set(y, (out.get(y) || 0) - Number(r.beloeb));
  }
  return out;
}

/**
 * Valuation rows (table ejendomsvurdering) → newest first: { id, year, status, ejendomsvaerdi,
 * grundvaerdi, taxYear, estimate, source, note }. A year with both a foreløbig and an endelig
 * valuation keeps both (endelig first).
 */
export function ejendomsvurderinger(rows) {
  return (rows || [])
    .map((r) => ({
      id: r.id,
      year: Number(r.vurderingsaar),
      status: r.status === 'endelig' ? 'endelig' : 'foreløbig',
      ejendomsvaerdi: r.ejendomsvaerdi == null ? null : Number(r.ejendomsvaerdi),
      grundvaerdi: r.grundvaerdi == null ? null : Number(r.grundvaerdi),
      taxYear: r.skatteaar == null ? null : Number(r.skatteaar),
      estimate: Boolean(r.skoen),
      source: r.kilde || null,
      note: r.note || null,
    }))
    .sort((a, b) => b.year - a.year || (a.status === 'endelig' ? -1 : 1));
}
