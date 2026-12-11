// Ejendomsskat on the home. The database holds only facts:
//   ejendomsskat       what a document says is owed (long format: one row per year, owner, post and
//                      kind of document): the årsopgørelse (final), the forskudsopgørelse (planned)
//                      or the kommune's ejendomsskattebillet (e.g. rottebekæmpelse);
//   ejendomsvurdering  the valuations: ejendomsværdi (gives ejendomsværdiskat) and grundværdi (gives
//                      grundskyld), never added together;
//   ejendomsejer       who owns what share from when.
// Everything else is worked out here: grundskyld and ejendomsværdiskat calculated from the tax base
// (grundlag), the rates (EJENDOMSSKAT_RATES), the days owned (a 360-day year, as Skattestyrelsen
// counts) and the share; the figures used per year (a document when there is one, else the
// calculation), and the check of calculated against assessed. Since 2024 grundskyld and
// ejendomsværdiskat are collected over the wages (forskudsopgørelse); the billet is paid from the
// budget account. The card is in ejendomsskatView.js; the husleje (mortgage.js) uses ejendomsskatPerMonth.

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export const EJENDOMSSKAT_OWNERS = ['Christian', 'Janne'];
export const GRUNDSKYLD = 'Grundskyld';
export const VAERDISKAT = 'Ejendomsværdiskat';
/** The posts the card shows first; other names follow alphabetically. */
export const EJENDOMSSKAT_POSTS = [GRUNDSKYLD, VAERDISKAT, 'Rottebekæmpelse'];
/** Kinds of document (ejendomsskat.kilde_type); the first one wins for the same year, owner and post. */
export const KILDE_TYPES = { årsopgørelse: 'Årsopgørelse', forskudsopgørelse: 'Forskudsopgørelse', billet: 'Ejendomsskattebillet' };
const KILDE_RANK = ['årsopgørelse', 'forskudsopgørelse', 'billet'];
const rank = (a, b) => KILDE_RANK.indexOf(a.kind) - KILDE_RANK.indexOf(b.kind);

/**
 * Rates per income year; a year not listed uses the latest earlier one. Update when new figures
 * come out (the årsopgørelse and forskudsopgørelse state the promille).
 *   grundskyld        promille of the grundskyld base (the kommune's rate; København 5.1 ‰ in 2025)
 *   vaerdiskat        promille of the ejendomsværdiskat base up to progressionLimit, vaerdiskatHigh above
 *   progressionLimit  the 2024 level (9.2 mio. kr of base); check it if the base comes near
 *   deduction         the base is the value minus this share (20 %)
 */
export const EJENDOMSSKAT_RATES = {
  2025: { grundskyld: 5.1, vaerdiskat: 5.1, vaerdiskatHigh: 14, progressionLimit: 9_200_000, deduction: 0.2 },
};

export function ratesFor(year) {
  const known = Object.keys(EJENDOMSSKAT_RATES).map(Number).sort((a, b) => a - b);
  const y = known.filter((k) => k <= year).at(-1) ?? known[0];
  return { ...EJENDOMSSKAT_RATES[y], year: y, carried: y !== year };
}

const monthOf = (iso) => Number(String(iso).slice(5, 7));
const postOrder = (a, b) => {
  const ia = EJENDOMSSKAT_POSTS.indexOf(a);
  const ib = EJENDOMSSKAT_POSTS.indexOf(b);
  return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib) || a.localeCompare(b, 'da');
};

/** Days from..to (inclusive) in a 360-day year, 30 a month, as Skattestyrelsen counts (1.11–31.12 = 60, a whole year = 360). */
export function days360(from, to) {
  const [y1, m1, d1] = from.split('-').map(Number);
  const [y2, m2, d2] = to.split('-').map(Number);
  // The last day of a month counts as the 30th (a whole February is 30 days).
  const e = d2 === new Date(Date.UTC(y2, m2, 0)).getUTCDate() ? 30 : Math.min(d2, 30);
  return (y2 - y1) * 360 + (m2 - m1) * 30 + (e - Math.min(d1, 30)) + 1;
}

/** A line: { year, owner, post, via, kind, start, end, months, amount, perMonth, grundlag, source, calculated, carried, scaled, fromYear, calc, id }. */
function makeLine(l) {
  const months = Math.max(1, monthOf(l.end) - monthOf(l.start) + 1);
  return { carried: false, scaled: false, calculated: false, calc: null, grundlag: null, source: null, id: null, ...l, months, perMonth: l.amount / months, fromYear: l.fromYear ?? l.year };
}

/** One ejendomsskat row (a document's figure) → a line. */
function assessedLine(r) {
  const year = Number(r.aar);
  const kind = KILDE_RANK.includes(r.kilde_type) ? r.kilde_type : 'årsopgørelse';
  return makeLine({
    id: r.id,
    year,
    owner: r.ejer || 'Fælles',
    post: r.post,
    kind,
    via: kind === 'billet' ? 'billet' : 'loen',
    start: r.start_periode || `${year}-01-01`,
    end: r.slut_periode || `${year}-12-31`,
    amount: num(r.beloeb) || 0,
    grundlag: num(r.grundlag),
    source: r.kilde || null,
  });
}

/** Valuation rows → newest first: { id, year, status, ejendomsvaerdi, grundvaerdi, taxYear, source, note }. */
export function ejendomsvurderinger(rows) {
  return (rows || [])
    .map((r) => ({
      id: r.id,
      year: Number(r.vurderingsaar),
      status: r.status === 'endelig' ? 'endelig' : 'foreløbig',
      ejendomsvaerdi: num(r.ejendomsvaerdi),
      grundvaerdi: num(r.grundvaerdi),
      taxYear: num(r.skatteaar),
      source: r.kilde || null,
      note: r.note || null,
    }))
    .sort((a, b) => b.year - a.year || (a.status === 'endelig' ? -1 : 1));
}

/** Ownership rows → [{ id, owner, share (0–1), from, to }] by start. */
export function ejendomsejere(rows) {
  return (rows || [])
    .map((r) => ({ id: r.id, owner: r.ejer, share: Number(r.andel), from: r.fra, to: r.til || null }))
    .filter((o) => o.owner && o.share > 0 && o.from)
    .sort((a, b) => a.from.localeCompare(b.from) || a.owner.localeCompare(b.owner));
}

/**
 * The facts in one place: { assessed: lines, valuations, owners, empty }.
 * rows: ejendomsskat rows; valuations: ejendomsvurderinger(...); owners: ejendomsejere(...).
 */
export function ejendomsskatBook(rows = [], { valuations = [], owners = [] } = {}) {
  const assessed = (rows || []).filter((r) => r && r.post).map(assessedLine);
  return { assessed, valuations, owners, empty: !assessed.length && !owners.length };
}

/**
 * The tax base (grundlag) for a post in a year: the base on that year's document, else the base of
 * a valuation used for that tax year (value − 20 %), else the latest earlier document's base, else
 * the latest valuation's. Returns { value, from } or null; `from` says where it comes from.
 */
export function grundlagFor(book, year, post) {
  const key = post === GRUNDSKYLD ? 'grundvaerdi' : 'ejendomsvaerdi';
  const keep = 1 - ratesFor(year).deduction;
  const docs = book.assessed.filter((l) => l.post === post && l.grundlag).sort(rank);
  const same = docs.find((l) => l.year === year);
  if (same) return { value: same.grundlag, from: `${KILDE_TYPES[same.kind].toLowerCase()} ${year}` };
  const forYear = book.valuations.find((v) => v.taxYear === year && v[key]);
  if (forYear) return { value: forYear[key] * keep, from: `vurdering ${forYear.year} (${forYear.status}) − 20 %` };
  const earlier = docs.filter((l) => l.year < year).sort((a, b) => b.year - a.year)[0];
  if (earlier) return { value: earlier.grundlag, from: `${KILDE_TYPES[earlier.kind].toLowerCase()} ${earlier.year}` };
  const latest = book.valuations.find((v) => v.year <= year && v[key]);
  if (latest) return { value: latest[key] * keep, from: `vurdering ${latest.year} (${latest.status}) − 20 %` };
  return null;
}

/** A whole year's tax on a base: grundskyld at its promille; ejendomsværdiskat with the higher rate above the limit. */
export function yearlyTax(post, base, year) {
  const r = ratesFor(year);
  if (post === GRUNDSKYLD) return (base * r.grundskyld) / 1000;
  const low = Math.min(base, r.progressionLimit);
  return (low * r.vaerdiskat + Math.max(0, base - r.progressionLimit) * r.vaerdiskatHigh) / 1000;
}

/**
 * Calculated grundskyld and ejendomsværdiskat for one owner in a year: base × promille × days owned
 * ÷ 360 × share, to the øre. The skatterabat (owners since before 1.1.2024 keep a fixed kr discount on
 * grundskyld and ejendomsværdiskat) is read off the latest earlier whole-year document from 2024 on:
 * its base × promille × share − its amount, carried on in kr (`rabatFor`).
 */
export function rabatFor(book, year, owner, post, share) {
  const doc = book.assessed
    .filter((l) => l.owner === owner && l.post === post && l.grundlag && l.year >= 2024 && l.year < year && l.start === `${l.year}-01-01` && l.end === `${l.year}-12-31`)
    .sort((a, b) => b.year - a.year)[0];
  if (!doc) return 0;
  const rabat = yearlyTax(post, doc.grundlag, doc.year) * share - doc.amount;
  return rabat > 1 ? rabat : 0;
}

function calculatedLines(book, year, owner) {
  const out = [];
  for (const o of book.owners.filter((x) => x.owner === owner)) {
    const start = o.from > `${year}-01-01` ? o.from : `${year}-01-01`;
    const end = o.to && o.to < `${year}-12-31` ? o.to : `${year}-12-31`;
    if (start > end) continue;
    const dayShare = days360(start, end) / 360;
    for (const post of [GRUNDSKYLD, VAERDISKAT]) {
      const base = grundlagFor(book, year, post);
      if (!base) continue;
      const rabat = rabatFor(book, year, owner, post, o.share);
      const amount = Math.round(Math.max(0, yearlyTax(post, base.value, year) * o.share - rabat) * dayShare * 100) / 100;
      const source = `beregnet af grundlag fra ${base.from}${rabat ? ` − rabat ${Math.round(rabat)} kr` : ''}`;
      out.push(makeLine({ year, owner, post, kind: 'beregnet', via: 'loen', start, end, amount, grundlag: base.value, source, calculated: true }));
    }
  }
  return out;
}

/** Lines → one year's summary. */
function summarize(year, lines) {
  const sum = (list) => list.reduce((t, l) => t + l.amount, 0);
  const posts = [...new Set(lines.map((l) => l.post))].sort(postOrder);
  const byPost = Object.fromEntries(posts.map((p) => [p, sum(lines.filter((l) => l.post === p))]));
  const owners = [...new Set(lines.map((l) => l.owner))];
  const people = owners.map((owner) => {
    const own = lines.filter((l) => l.owner === owner);
    return { owner, total: sum(own), byPost: Object.fromEntries(posts.map((p) => [p, sum(own.filter((l) => l.post === p))])) };
  });
  const start = lines.map((l) => l.start).sort()[0] || `${year}-01-01`;
  const end = lines.map((l) => l.end).sort().at(-1) || `${year}-12-31`;
  const months = monthOf(end) - monthOf(start) + 1;
  return {
    year,
    lines,
    posts,
    byPost,
    people,
    grundskyld: byPost[GRUNDSKYLD] || 0,
    vaerdiskat: byPost[VAERDISKAT] || 0,
    wages: sum(lines.filter((l) => l.via === 'loen')),
    billet: sum(lines.filter((l) => l.via === 'billet')),
    total: sum(lines),
    perMonth: lines.reduce((t, l) => t + l.perMonth, 0),
    start,
    end,
    months,
    partial: months < 12,
    estimate: lines.some((l) => l.calculated || l.carried),
    calculated: lines.some((l) => l.calculated),
    carried: lines.some((l) => l.carried),
    scaled: lines.some((l) => l.scaled),
    carriedFrom: [...new Set(lines.filter((l) => l.carried).map((l) => l.fromYear))],
    sources: [...new Set(lines.filter((l) => !l.calculated && !l.carried).map((l) => l.source).filter(Boolean))],
  };
}

/**
 * The figures used for a year, per owner and post: the årsopgørelse, else the forskudsopgørelse,
 * else (grundskyld and ejendomsværdiskat for an owner in ejendomsejer) the calculation. Posts that
 * are not calculated (the billet's) are carried from the latest earlier year. Each line has `calc`,
 * the calculated amount when there is one, for the check. Without owners, a year without documents
 * takes the nearest year's lines (a part year scaled to 12 months).
 * Returns a summary (see summarize) or null when there is nothing to go on.
 */
export function ejendomsskatFor(book, year) {
  if (!book || book.empty) return null;
  const lines = [];
  const docs = book.assessed.filter((l) => l.year === year);
  // One figure per owner and post: the best kind of document.
  const best = new Map();
  for (const l of [...docs].sort(rank)) {
    const k = `${l.owner}|${l.post}`;
    if (!best.has(k)) best.set(k, l);
  }
  const calcOwners = [...new Set(book.owners.map((o) => o.owner))];
  const calcs = new Map(calcOwners.flatMap((o) => calculatedLines(book, year, o)).map((l) => [`${l.owner}|${l.post}`, l]));
  for (const [k, l] of best) lines.push({ ...l, calc: calcs.get(k)?.amount ?? null });
  for (const [k, l] of calcs) {
    // A Fælles document for the whole home covers the owners' shares of that post.
    if (!best.has(k) && !best.has(`Fælles|${l.post}`)) lines.push({ ...l, calc: l.amount });
  }
  // Posts that are not calculated (e.g. rottebekæmpelse on the billet): the latest earlier year's.
  const calculable = calcOwners.length ? [GRUNDSKYLD, VAERDISKAT] : [];
  const have = new Set(lines.map((l) => l.post));
  const owned = !calcOwners.length || book.owners.some((o) => o.from <= `${year}-12-31` && (!o.to || o.to >= `${year}-01-01`));
  for (const post of [...new Set(book.assessed.map((l) => l.post))]) {
    if (have.has(post) || calculable.includes(post) || !owned) continue;
    const same = book.assessed.filter((l) => l.post === post);
    const years = [...new Set(same.map((l) => l.year))].sort((a, b) => a - b);
    let from = years.filter((y) => y < year).at(-1);
    // Without owners and without documents that year: also from a later year.
    if (from == null && !calcOwners.length && !docs.length) from = years.find((y) => same.filter((l) => l.year === y).every((l) => l.months === 12)) ?? years[0];
    if (from == null) continue;
    const picked = new Map();
    for (const l of same.filter((x) => x.year === from).sort(rank)) if (!picked.has(l.owner)) picked.set(l.owner, l);
    for (const l of picked.values()) {
      const annual = (l.amount * 12) / l.months;
      lines.push(makeLine({ ...l, year, start: `${year}-01-01`, end: `${year}-12-31`, amount: annual, carried: true, scaled: l.months < 12, fromYear: l.year, calc: null }));
    }
  }
  return lines.length ? summarize(year, lines) : null;
}

/**
 * The year for one person (the app's person filter): their own lines, and their share of the lines
 * for the whole home (Fælles, e.g. the billet) by their ownership share that year (half each when
 * no owners are known); each such line keeps `full`, the whole amount. owner 'ALL' (Both) gives
 * ejendomsskatFor as it is. null when the person has nothing that year.
 */
export function ejendomsskatForOwner(book, year, owner) {
  const all = ejendomsskatFor(book, year);
  if (!all || !owner || owner === 'ALL') return all;
  const held = book.owners.filter((o) => o.owner === owner && o.from <= `${year}-12-31` && (!o.to || o.to >= `${year}-01-01`));
  const share = book.owners.length ? held.reduce((t, o) => Math.max(t, o.share), 0) : 1 / EJENDOMSSKAT_OWNERS.length;
  const lines = all.lines.flatMap((l) => {
    if (l.owner === owner) return [l];
    if (l.owner !== 'Fælles' || !share) return [];
    const amount = l.amount * share;
    return [{ ...l, owner, full: l.amount, share, amount, perMonth: amount / l.months, calc: l.calc == null ? null : l.calc * share }];
  });
  return lines.length ? summarize(year, lines) : null;
}

/** The years the card shows: from the first document or ownership to `until` (or the last document). */
export function ejendomsskatYearRange(book, until) {
  if (!book || book.empty) return [];
  const first = Math.min(...book.assessed.map((l) => l.year), ...book.owners.map((o) => Number(o.from.slice(0, 4))));
  const last = Math.max(until, ...book.assessed.map((l) => l.year));
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, i) => first + i);
}

/**
 * Average ejendomsskat per month over the months from..to (YYYY-MM-DD, whole months): each month
 * the lines used that year (ejendomsskatFor) whose period covers it. null without facts.
 */
export function ejendomsskatPerMonth(book, from, to) {
  if (!book || book.empty || !from || !to || from > to) return null;
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let sum = 0;
  let months = 0;
  let cache = null;
  let cacheYear = null;
  while (y < ty || (y === ty && m <= tm)) {
    if (cacheYear !== y) {
      cache = ejendomsskatFor(book, y);
      cacheYear = y;
    }
    for (const l of cache ? cache.lines : []) if (m >= monthOf(l.start) && m <= monthOf(l.end)) sum += l.perMonth;
    months += 1;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months ? sum / months : null;
}

/** True when the table has billet lines (then the bank's postings are not added on top). */
export const hasBilletLines = (book) => Boolean(book && book.assessed.some((l) => l.via === 'billet'));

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
