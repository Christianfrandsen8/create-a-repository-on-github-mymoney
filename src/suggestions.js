// Forslag: the weekly review's suggestions (table forslag, supabase/forslag.sql), shown under
// Opgaver → Forslag on the Overview tab. A scheduled Claude task adds them once a week
// (scripts/weekly_review.mjs); the app only reads them and marks them done (✓) or dismissed (×).
// Views read `suggestionBook`; main.js fills it (loadSuggestions, setSuggestionStatus).

export const suggestionBook = {
  ready: false, // false until the table can be read (e.g. not created yet)
  rows: [], // open forslag rows, newest week first
};

export const TOPICS = ['forbrug', 'budget', 'laan', 'investering', 'skat', 'andet'];
export const STATUSES = ['aaben', 'udfoert', 'afvist', 'udloebet'];

/** ISO week of a date ('YYYY-MM-DD' or Date), e.g. '2026-W50'. */
export function isoWeek(date) {
  const d = new Date(typeof date === 'string' ? `${date.slice(0, 10)}T12:00:00Z` : date);
  const day = (d.getUTCDay() + 6) % 7; // Monday 0
  d.setUTCDate(d.getUTCDate() - day + 3); // the week's Thursday decides the year
  const year = d.getUTCFullYear();
  const jan1 = Date.UTC(year, 0, 1, 12);
  const week = 1 + Math.floor((d - jan1) / 86400000 / 7);
  return `${year}-W${String(week).padStart(2, '0')}`;
}

/** A forslag's `side` ('tab' or 'tab:view') → the data attributes the Opgaver rows use. */
export function sideTarget(side) {
  const [tab, view] = String(side || 'overview').split(':');
  const clean = (s) => String(s).replace(/[^a-z0-9_-]/gi, '');
  const t = clean(tab) || 'overview';
  if (!view) return `data-tab="${t}"`;
  if (t === 'spending') return `data-tab="spending" data-spending-view="${clean(view)}"`;
  if (t === 'investments') return `data-tab="investments" data-investments-view="${clean(view)}"`;
  return `data-tab="${t}"`;
}

/** Where a side is, in the Opgaver rows' small text. */
export function sideLabel(side) {
  const [tab, view] = String(side || '').split(':');
  const tabs = { overview: 'Overview', spending: 'Household spending', investments: 'Investments', properties: 'Properties', rental: 'Rental business', pension: 'Pension', tax: 'Tax', airbnb: 'Airbnb' };
  const views = { overview: 'Overview', mortgage: 'Lån', housing: 'Boligudgifter', private: 'Privatudgifter', postings: 'Posteringer', plan: 'Plan', equateplus: 'EquatePlus', saxo: 'Saxo Bank', nordnet: 'Nordnet', qube: 'Qube' };
  const a = tabs[tab] || '';
  return view && views[view] ? `${a} › ${views[view]}` : a;
}

/** The open suggestions, newest week first, largest effect first within a week. */
export function openSuggestions(rows = []) {
  return (rows || [])
    .filter((r) => (r.status || 'aaben') === 'aaben')
    .sort((a, b) => String(b.uge).localeCompare(String(a.uge)) || (Number(b.effekt_md) || 0) - (Number(a.effekt_md) || 0));
}

/** Reads the open suggestions. */
export async function loadSuggestions(sb) {
  const { data, error } = await sb.from('forslag').select('*').eq('status', 'aaben').order('oprettet', { ascending: false });
  suggestionBook.ready = !error;
  suggestionBook.rows = error ? [] : openSuggestions(data || []);
  return suggestionBook;
}

/** Marks one suggestion done ('udfoert') or dismissed ('afvist'). */
export async function setSuggestionStatus(sb, id, status, now = new Date()) {
  if (!['udfoert', 'afvist', 'aaben'].includes(status)) throw new Error(`Unknown status ${status}`);
  const { error } = await sb.from('forslag').update({ status, besvaret: status === 'aaben' ? null : now.toISOString() }).eq('id', id);
  if (error) throw new Error(`Forslaget kunne ikke gemmes: ${error.message}`);
  return loadSuggestions(sb);
}

// ---- For the weekly review (scripts/weekly_review.mjs) ----

const lit = (v) => (v === null || v === undefined || v === '' ? 'null' : `'${String(v).replace(/'/g, "''")}'`);

/** Checks the suggestions written by the review: [{ emne, titel, detalje?, effekt_md?, side?, goto? }]. */
export function checkSuggestions(list) {
  if (!Array.isArray(list)) throw new Error('Suggestions must be a JSON array.');
  return list.map((s, i) => {
    const titel = String(s.titel || '').trim();
    if (!titel) throw new Error(`Suggestion ${i + 1} has no titel.`);
    const emne = s.emne || 'andet';
    if (!TOPICS.includes(emne)) throw new Error(`Suggestion ${i + 1}: emne must be one of ${TOPICS.join(', ')}.`);
    const effekt = s.effekt_md === undefined || s.effekt_md === null || s.effekt_md === '' ? null : Number(s.effekt_md);
    if (effekt !== null && !Number.isFinite(effekt)) throw new Error(`Suggestion ${i + 1}: effekt_md is not a number.`);
    return { emne, titel, detalje: s.detalje ? String(s.detalje).replace(/≈\s*/g, '').trim() : null, effekt_md: effekt, side: s.side || null, goto: s.goto || null };
  });
}

/**
 * One statement: earlier open suggestions the review no longer stands by set to 'udloebet' (any
 * title not in this week's list or in `keep`), then the week's suggestions inserted, except a title
 * that is still open or that was dismissed (×) before, so a dismissed one is not suggested again.
 */
export function suggestionsSql(week, list, keep = []) {
  const rows = checkSuggestions(list);
  const titles = [...rows.map((r) => r.titel), ...keep];
  const expire = `update public.forslag set status = 'udloebet', besvaret = now() where status = 'aaben' and uge <> ${lit(week)}${
    titles.length ? ` and titel not in (${titles.map(lit).join(', ')})` : ''
  };`;
  if (!rows.length) return expire;
  const values = rows.map((r) => `(${[lit(r.emne), lit(r.titel), lit(r.detalje), r.effekt_md === null ? 'null' : String(r.effekt_md), lit(r.side), lit(r.goto)].join(', ')})`);
  return `${expire}
insert into public.forslag (uge, emne, titel, detalje, effekt_md, side, goto)
select ${lit(week)}, v.emne, v.titel, v.detalje, v.effekt_md::numeric, v.side, v.goto
from (values
${values.join(',\n')}
) as v (emne, titel, detalje, effekt_md, side, goto)
where not exists (select 1 from public.forslag f where f.titel = v.titel and f.status in ('aaben', 'afvist'))
on conflict (uge, titel) do nothing;`;
}
