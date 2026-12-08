// Boligudgifter: the deep-dive page under Household spending (Housing costs). Pure functions, no DOM.
//
// The ejerforening sends one payment a month (BS E/F ...) that pays several lines of the post
// Boligudgifter: ejerforeningsbidrag, a/c varme, fælleslån and admin gebyr. A split typed in the
// app (`household.housingSplits`, from a month on: kr for each line but Ejerforeningsbidrag) cuts
// each such payment into those lines; Ejerforeningsbidrag gets the rest. A posting can also be moved
// by hand to another post or line of the Budgetkonto (`household.postMoves`: posting key ->
// 'post|line'), which the whole Fælles udgifter table follows.

import { OTHER_POST, placeOf } from './sharedCosts.js';

export const HOUSING_POST = 'Boligudgifter';
export const EF_LINE = 'Ejerforeningsbidrag';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const round2 = (v) => Math.round(v * 100) / 100;

/** The split in force for a date ('YYYY-MM-DD' or 'YYYY-MM'): the latest one from that month or before. */
export function splitOn(splits = [], date) {
  const ym = String(date).slice(0, 7);
  return (
    [...splits]
      .filter((s) => s && /^\d{4}-\d{2}$/.test(s.from) && s.from <= ym)
      .sort((a, b) => a.from.localeCompare(b.from))
      .at(-1) || null
  );
}

/** Where a move sends a posting in a section ({ post, line }), or null when the move does not fit it. */
export function moveTarget(section, move) {
  if (!move || typeof move !== 'string') return null;
  const [post, line = ''] = move.split('|');
  if (post === OTHER_POST) return { post, line: '' };
  const p = section.posts.find((x) => x.post === post);
  if (!p || p.loan) return null;
  if (line && !p.lines.some((l) => l.line === line)) return null;
  return { post, line };
}

/**
 * The section's postings with their place: a move typed in the app first, else the table's rules
 * (placeOf). An ejerforening payment on Ejerforeningsbidrag with a split in force is cut into one
 * piece per line (key `<key>#<line>`, `part: true`, `parentKey`), the rest staying on
 * Ejerforeningsbidrag (`splitFrom`: the whole payment). A payment smaller than the split's lines is
 * left whole (`splitTooBig`).
 */
export function placeShared(section, postings = [], { moves = {}, splits = [] } = {}) {
  const out = [];
  for (const p of postings) {
    const moved = moveTarget(section, moves[p.key]);
    const place = moved || placeOf(section, p);
    const pay = -num(p.beloeb);
    const split = place.post === HOUSING_POST && place.line === EF_LINE && pay > 0 ? splitOn(splits, p.dato) : null;
    const parts = split ? Object.entries(split.parts || {}).filter(([line, v]) => line !== EF_LINE && num(v) > 0) : [];
    const sum = parts.reduce((t, [, v]) => t + num(v), 0);
    if (!parts.length) {
      out.push({ ...p, place, moved: !!moved });
      continue;
    }
    if (sum > pay + 0.005) {
      out.push({ ...p, place, moved: !!moved, splitTooBig: true });
      continue;
    }
    for (const [line, v] of parts) {
      out.push({ ...p, key: `${p.key}#${line}`, parentKey: p.key, beloeb: -round2(num(v)), place: { post: HOUSING_POST, line }, part: true });
    }
    out.push({ ...p, beloeb: -round2(pay - sum), place, moved: !!moved, splitFrom: pay });
  }
  return out;
}

/**
 * Kr per month and line for the post's postings, over the months given (spending positive):
 * [{ month, total, lines: { line: kr } }]. A piece without a line goes to 'Andet'.
 */
export function housingByMonth(postings = [], months = []) {
  const at = new Map(months.map((m) => [m, { month: m, total: 0, lines: {} }]));
  for (const p of postings) {
    const m = at.get(String(p.dato).slice(0, 7));
    if (!m) continue;
    const line = (p.place && p.place.line) || 'Andet';
    const v = -num(p.beloeb);
    m.lines[line] = (m.lines[line] || 0) + v;
    m.total += v;
  }
  return [...at.values()];
}

/**
 * The payments to the ejerforening (the whole payment, before any split), oldest first, each with
 * the change from the one before: [{ dato, tekst, amount, change }].
 */
export function efPayments(postings = []) {
  const whole = postings.filter((p) => !p.part && p.place && p.place.post === HOUSING_POST && p.place.line === EF_LINE);
  const list = whole
    .map((p) => ({ key: p.key, dato: p.dato, tekst: p.tekst, amount: p.splitFrom != null ? p.splitFrom : -num(p.beloeb) }))
    .sort((a, b) => String(a.dato).localeCompare(String(b.dato)));
  return list.map((p, i) => ({ ...p, change: i ? round2(p.amount - list[i - 1].amount) : 0 }));
}

/** The options of the "Flyt til" list: every post and line of the section (not the loan), and Øvrige. */
export function moveOptions(section) {
  const out = [];
  for (const p of section.posts) {
    if (p.loan) continue;
    if (p.lines.length) for (const l of p.lines) out.push({ value: `${p.post}|${l.line}`, label: `${p.label || p.post}: ${l.line}` });
    else out.push({ value: `${p.post}|`, label: p.label || p.post });
    if (p.lines.length) out.push({ value: `${p.post}|`, label: `${p.label || p.post}: Andet` });
  }
  out.push({ value: `${OTHER_POST}|`, label: OTHER_POST });
  return out;
}

/** A split typed in the form, checked: { from: 'YYYY-MM', parts: { line: kr } } or an error text. */
export function readSplit(from, parts = {}) {
  if (!/^\d{4}-\d{2}$/.test(String(from || ''))) return { error: 'Skriv måneden fordelingen gælder fra' };
  const clean = {};
  for (const [line, v] of Object.entries(parts)) {
    if (line === EF_LINE || String(v ?? '').trim() === '') continue;
    const n = Number(String(v).replace(',', '.'));
    if (!Number.isFinite(n) || n < 0) return { error: `${line}: skriv et beløb` };
    if (n > 0) clean[line] = round2(n);
  }
  return { from, parts: clean };
}
