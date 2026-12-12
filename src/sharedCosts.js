// Fælles udgifter: the shared costs table under Household spending, laid out as Janne drew it.
// 1A Budgetkonto (Ydelse, Boligudgifter, Forsikringer, El, Internet, Streaming, Bil) and
// 1B Madkonto (Indkøb). Per line: the budget for Janne, Christian and in total (budget_linjer,
// typed in the app), what was actually paid (the bank postings of that account, kr a month) and
// the difference. Pure functions, no DOM.
//
// Actual: kr a month over the period picked (all whole months covered, the last whole month, or
// the last 12). A line paid now and then (yearly, half-yearly, quarterly) is the same monthly
// amount in every period: the payments of the last 12 months spread over the months they cover.

import { budgetOn } from './budgetBook.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
const low = (s) => String(s || '').toLowerCase();
const has = (re) => (r) => re.test(`${low(r.tekst)} ${low(r.kategori)} ${low(r.hovedkategori)}`);

/**
 * The table: sections, posts (groups) and lines, in the order shown. A posting belongs to the
 * first post (in `matchOrder`) whose `match` or one of whose lines' `match` fits it; inside the
 * post to the first line that fits, else to the post itself.
 */
export const SHARED_TABLE = [
  {
    id: '1A',
    title: 'Budgetkonto',
    account: 'budget',
    posts: [
      { post: 'Ydelse', label: 'Ydelse før skat', category: 'loan', loan: true, fold: true, lines: ['Rente', 'Bidrag', 'Afdrag'].map((line) => ({ line })), match: has(/realkredit|realkreditlån|totalkredit|nykredit/) },
      {
        post: 'Boligudgifter',
        category: 'housing',
        lines: [
          { line: 'Ejerforeningsbidrag', match: has(/ejerforening|e\/f |\be\/f\b|fællesudgift|faellesudgift/) },
          { line: 'A/C varme', match: has(/varme|a\/c|aconto|a conto|fjernvarme/) },
          { line: 'Fælleslån', match: has(/fællesl(å|aa)n|faellesl(å|aa)n/) },
          // "gebyr" alone is too wide (bank fees): only with the ejerforening named.
          { line: 'Admin gebyr', match: (r) => /admin/i.test(r.tekst || '') || (/gebyr/i.test(r.tekst || '') && /e\/f|ejerforening/i.test(r.tekst || '')) },
          // The ejendomsskattebillet (rottebekæmpelse): the part of the ejendomsskat not collected through the løn.
          { line: 'Ejendomsskat', match: (r) => r.kategori === 'Ejendomsskat' || /ejendomsskat/i.test(r.tekst || '') },
        ],
        match: (r) => r.kategori === 'Ejerforening og fællesudgifter' || r.kategori === 'Ejendomsskat' || /ejerskift|ejerforening|ejendomsskat/i.test(r.tekst || ''),
        // The ejerforening's own payment names E/F too: the specific lines are tried first.
        lineOrder: ['Ejendomsskat', 'A/C varme', 'Fælleslån', 'Admin gebyr', 'Ejerforeningsbidrag'],
      },
      {
        post: 'Forsikringer',
        category: 'insurance',
        lines: [
          { line: 'Person', match: has(/person|ulykke|liv\b|sundhed|sygeforsikring/) },
          { line: 'Indbo', match: has(/indbo|hus ?forsikring|hjem/) },
          { line: 'Rejse', match: has(/rejse/) },
        ],
        match: (r) => r.hovedkategori === 'Forsikringer' || /forsikring|tryg|topdanmark|alm\.? brand|codan|gjensidige|if skade/i.test(r.tekst || ''),
      },
      { post: 'El', category: 'housing', lines: [], match: (r) => r.kategori === 'El' || /\bel\b|elselskab|ørsted|andel energi|norlys el|ewii|vindstød|radius|nettoafregning/i.test(r.tekst || '') },
      { post: 'Internet', category: 'housing', lines: [], match: has(/internet|bredbånd|bredbaand|fibia|hiper|waoo|stofa|norlys fiber|telefon, internet/) },
      {
        post: 'Streaming',
        category: 'subscriptions',
        lines: [
          { line: 'YouSee', match: has(/yousee/) },
          { line: 'Netflix', match: has(/netflix/) },
          { line: 'Spotify', match: has(/spotify/) },
        ],
        match: has(/hbo|max\b|viaplay|disney|tv\s*2\s*play|film, musik, apps/),
      },
      {
        post: 'Bil',
        category: 'car',
        lines: [
          { line: 'Forsikring', match: has(/bilforsikring|forsikring.*bil|bil.*forsikring|motorforsikring/) },
          { line: 'Parkering', match: has(/parkering|easypark|apcoa|parkman|parkzone|p-tilladelse|beboerlicens/) },
          { line: 'Ejerafgift', match: has(/ejerafgift|vægtafgift|vaegtafgift|motorstyrelsen/) },
          // Not "service" alone: petrol stations are called e.g. "Q8 SERVICE".
          { line: 'Service', match: has(/værksted|vaerksted|autoservice|bilservice|service ?eftersyn|serviceeftersyn|\bsyn\b|synshal|dæk|daek/) },
        ],
        match: (r) => r.hovedkategori === 'Transport' || /benzin|q8|circle k|shell|ok plus|ingo|brobizz|storebælt/i.test(r.tekst || ''),
      },
    ],
    // Car first (a car insurance is not a home insurance), then the rest as shown.
    // Streaming before Internet: Jyske files Netflix under "Telefon, internet, streaming og TV".
    matchOrder: ['Ydelse', 'Bil', 'Boligudgifter', 'Forsikringer', 'El', 'Streaming', 'Internet'],
  },
  {
    id: '1B',
    title: 'Madkonto',
    account: 'food',
    posts: [{ post: 'Indkøb', category: 'food', lines: [], match: () => true }],
    matchOrder: ['Indkøb'],
  },
];

/** The post every other posting on the budget account goes to, so the totals add up. */
export const OTHER_POST = 'Øvrige';

/** Where a posting goes in a section: { post, line } (line '' = the post itself). */
export function placeOf(section, r) {
  // Lines added in the app first: their name is specific (e.g. "Vinklub").
  for (const c of section.custom || []) if (c.match(r)) return { post: c.post, line: c.line };
  for (const name of section.matchOrder) {
    const p = section.posts.find((x) => x.post === name);
    const lines = p.lineOrder ? p.lineOrder.map((n) => p.lines.find((l) => l.line === n)) : p.lines;
    const line = lines.find((l) => l.match && l.match(r));
    if (line) return { post: p.post, line: line.line };
    if (p.match && p.match(r)) return { post: p.post, line: '' };
  }
  return { post: OTHER_POST, line: '' };
}

/** Which section a budget line's account (konto) belongs to. */
export const SECTION_OF_ACCOUNT = { budget: '1A', food: '1B', private: '2A' };
const escapeRe = (t) => String(t).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * The tables with the lines added in the app (budget_linjer rows in force on `date` whose post and
 * line the table does not have): added to their post, or as a new post before Øvrige. A posting
 * goes to such a line when its text names it (the line's name, or the post's for a post on its own).
 */
export function withCustomLines(structure, lines = [], date) {
  return structure.map((section) => {
    const posts = section.posts.map((p) => ({ ...p, lines: [...p.lines] }));
    const order = [...section.matchOrder];
    const custom = [];
    const known = (post, line) => {
      const p = posts.find((x) => same(x.post, post));
      return p && (same(line, post) || p.lines.some((l) => same(l.line, line)));
    };
    for (const l of budgetOn(lines, date)) {
      if (SECTION_OF_ACCOUNT[l.account] !== section.id || l.monthly <= 0 || known(l.post, l.line)) continue;
      let p = posts.find((x) => same(x.post, l.post));
      if (!p) {
        p = { post: l.post, category: l.category, lines: [], custom: true };
        posts.push(p);
        order.push(p.post);
      }
      const single = same(l.line, l.post);
      const re = new RegExp(escapeRe(low(single ? l.post : l.line)).replace(/\s+/g, '\\s*'), 'i');
      const match = (r) => re.test(low(r.tekst));
      if (!single) p.lines.push({ line: l.line, match, custom: true });
      else p.match = match;
      custom.push({ post: p.post, line: single ? '' : l.line, match });
    }
    return { ...section, posts, matchOrder: order, custom };
  });
}

const ymAdd = (ym, k) => {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + k, 1));
  return d.toISOString().slice(0, 7);
};
const monthsFrom = (a, b) => {
  const out = [];
  for (let m = a; m <= b; m = ymAdd(m, 1)) out.push(m);
  return out;
};
const lastDayOf = (ym) => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/**
 * The whole months the section's accounts cover: from the first whole month to the last whole
 * month, given coverage { konto: { fra, til } } of the accounts in the section.
 */
export function wholeMonths(coverage = {}) {
  const ranges = Object.values(coverage);
  if (!ranges.length) return [];
  const fra = ranges.map((c) => c.fra).sort().at(-1); // every account must cover the month
  const til = ranges.map((c) => c.til).sort()[0];
  let first = fra.slice(0, 7);
  if (fra.slice(8, 10) !== '01') first = ymAdd(first, 1);
  let last = til.slice(0, 7);
  if (til !== lastDayOf(last)) last = ymAdd(last, -1);
  return first <= last ? monthsFrom(first, last) : [];
}

/** The months of a period: 'all', 'last' (the last whole month) or '12' (the last 12). */
export function periodMonths(months = [], period = '12') {
  if (period === 'last') return months.slice(-1);
  if (period === '12') return months.slice(-12);
  return months;
}

/**
 * Kr a month for one line's postings (spending positive) in the months picked. A line paid now and
 * then — in at most half the months covered, with at least 2 months between payments — is the
 * same in every period: the payments of the last 12 months covered (or all of them, with less data)
 * spread over the months they cover (the usual gap between payments; one payment = a year).
 * Returns { perMonth, periodic, gap }.
 */
export function actualPerMonth(rows = [], allMonths = [], months = []) {
  const byMonth = new Map();
  for (const r of rows) {
    const m = String(r.dato).slice(0, 7);
    if (!allMonths.includes(m)) continue;
    byMonth.set(m, (byMonth.get(m) || 0) - num(r.beloeb));
  }
  const paid = [...byMonth.keys()].filter((m) => Math.abs(byMonth.get(m)) >= 0.5).sort();
  const n = allMonths.length;
  // One payment only counts as yearly when the months after it show it did not come back.
  const tooNew = paid.length === 1 && paid[0] >= allMonths.at(-2);
  if (paid.length && n >= 2 && paid.length <= n / 2 && !tooNew) {
    const gaps = paid.slice(1).map((m, i) => monthsFrom(paid[i], m).length - 1);
    const gap = gaps.length ? gaps.sort((a, b) => a - b)[Math.floor(gaps.length / 2)] : 12;
    if (gap >= 2) {
      const recent = paid.filter((m) => m >= ymAdd(allMonths.at(-1), -11));
      const amounts = recent.map((m) => byMonth.get(m));
      const avg = amounts.reduce((t, v) => t + v, 0) / (amounts.length || 1);
      return { perMonth: avg / gap, periodic: true, gap };
    }
  }
  const sum = months.reduce((t, m) => t + (byMonth.get(m) || 0), 0);
  return { perMonth: months.length ? sum / months.length : 0, periodic: false, gap: 1 };
}

/**
 * The postings behind a row's Faktisk (a post, a line or a category), newest first: those in the
 * months picked, or for a line paid now and then (`periodic`) those of the last 12 months covered,
 * which actualPerMonth spreads over every period. A post with lines takes each line's own.
 * `who` keeps one person's postings (card 2). Rows: { postings, periodic, lines }.
 */
export function rowPostings(row, allMonths = [], picked = [], who = null) {
  if (row.lines && row.lines.length) return row.lines.flatMap((l) => rowPostings(l, allMonths, picked, who)).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const last = allMonths.at(-1);
  const months = new Set(row.periodic && last ? allMonths.filter((m) => m >= ymAdd(last, -11)) : picked);
  return (row.postings || [])
    .filter((x) => (!who || x.owner === who) && months.has(String(x.dato).slice(0, 7)))
    .sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
}

/**
 * The months a row's postings are shown for (rowPostings): the months picked, widened to the last
 * 12 months covered when the row or one of its lines is paid now and then. Oldest first.
 */
export function rowMonths(row, allMonths = [], picked = []) {
  const periodic = (r) => r.periodic || (r.lines || []).some(periodic);
  const last = allMonths.at(-1);
  const wide = periodic(row) && last ? allMonths.filter((m) => m >= ymAdd(last, -11)) : [];
  return [...new Set([...picked, ...wide])].sort();
}

/** Spending per month (positive) of a list of postings, for the months given. */
export function spendByMonth(list = [], months = []) {
  const out = new Map(months.map((m) => [m, 0]));
  for (const x of list) {
    const m = String(x.dato).slice(0, 7);
    if (out.has(m)) out.set(m, out.get(m) - num(x.beloeb));
  }
  return months.map((m) => ({ month: m, kr: out.get(m) }));
}

/** A budget line's split: Fælles 50/50, else all on its owner. */
const shareOf = (owner) => (owner === 'Janne' ? { Janne: 1, Christian: 0 } : owner === 'Christian' ? { Janne: 0, Christian: 1 } : { Janne: 0.5, Christian: 0.5 });
const same = (a, b) => low(a).trim() === low(b).trim();

/**
 * The budget per post and line in force on `date` (budget_linjer as budgetLines(...)):
 * Map 'post|line' -> { Janne, Christian, total, rows } (line '' = the post itself, also for a
 * line named as its post, e.g. El: El).
 */
export function budgetByLine(lines = [], date) {
  const out = new Map();
  for (const l of budgetOn(lines, date)) {
    const key = `${l.post}|${same(l.line, l.post) ? '' : l.line}`;
    const b = out.get(key) || { Janne: 0, Christian: 0, total: 0, rows: [] };
    const sh = shareOf(l.owner);
    b.Janne += l.monthly * sh.Janne;
    b.Christian += l.monthly * sh.Christian;
    b.total += l.monthly;
    b.rows.push(l);
    out.set(key, b);
  }
  return out;
}

/**
 * The loan's rente, bidrag and afdrag for next month from the payment plan: what goes into the
 * budget account for it, the term it belongs to spread over the months that term covers (the first
 * term from the payout), as the loan card's husleje does (loanBudgetByMonth). A new rate in
 * laan_satser shows from the first month it applies to. loans: [{ owner, payoutDate, schedule: mortgageSchedule(loan) }] with schedule
 * rows { date, interest, contribution, repayment }. Returns { budget: { Rente, Bidrag, Afdrag },
 * owner, months } or null without loans.
 */
export function loanParts(loans = [], today, n = 1) {
  if (!loans || !loans.length) return null;
  const ym = String(today).slice(0, 7);
  const ahead = Array.from({ length: n }, (_, i) => ymAdd(ym, i + 1));
  const inAhead = new Set(ahead);
  const budget = { Rente: 0, Bidrag: 0, Afdrag: 0 };
  let owner = 'Fælles';
  for (const loan of loans) {
    owner = loan.owner || owner;
    let start = loan.payoutDate ? String(loan.payoutDate).slice(0, 7) : null;
    for (const r of loan.schedule || []) {
      const end = String(r.date).slice(0, 7);
      const from = start && start <= end ? start : ymAdd(end, -2);
      const covered = monthsFrom(from, end);
      const shown = covered.filter((m) => inAhead.has(m)).length;
      if (shown) {
        const f = shown / covered.length / n;
        budget.Rente += num(r.interest) * f;
        budget.Bidrag += num(r.contribution) * f;
        budget.Afdrag += num(r.repayment) * f;
      }
      start = ymAdd(end, 1);
    }
  }
  return { budget, owner, months: ahead };
}

/**
 * The whole table. postings: the section's account postings that are spending (classify(...)
 * items, transfers, income and paid-back left out), each with `section` ('1A'/'1B').
 * months: { '1A': whole months, '1B': whole months }; period: 'all' | 'last' | '12';
 * lines: budgetLines(...); loans: [{ owner, schedule }]; today: 'YYYY-MM-DD'.
 * Returns { sections: [{ id, title, months, posts: [{ post, lines: [row], ...row }], ...total }] ,
 * ...total } where a row is { label, budget: { Janne, Christian, total }, actual, diff, periodic,
 * postings } and diff = budget.total − actual (positive: under budget).
 */
export function sharedCostsTable({ postings = [], months = {}, period = '12', lines = [], loans = [], today, structure = SHARED_TABLE }) {
  const date = `${String(today).slice(0, 7)}-01`;
  const budgets = budgetByLine(lines, date);
  // Budget lines whose post and line the table does not have: counted under Øvrige, and named.
  const known = new Set();
  for (const section of structure)
    for (const p of section.posts) {
      known.add(`${p.post}|`);
      for (const l of p.lines) known.add(`${p.post}|${l.line}`);
    }
  const stray = [...budgets.entries()].filter(([k]) => !known.has(k));
  const strayBudget = stray.reduce((t, [, b]) => ({ Janne: t.Janne + b.Janne, Christian: t.Christian + b.Christian, total: t.total + b.total }), { Janne: 0, Christian: 0, total: 0 });
  if (strayBudget.total) budgets.set(`${OTHER_POST}|`, strayBudget);
  const loan = loanParts(loans, today);
  const zero = () => ({ Janne: 0, Christian: 0, total: 0 });
  const add = (a, b) => ({ Janne: a.Janne + b.Janne, Christian: a.Christian + b.Christian, total: a.total + b.total });
  const sections = structure.map((section) => {
    const all = months[section.id] || [];
    const picked = periodMonths(all, period);
    const mine = postings.filter((p) => p.section === section.id).map((p) => ({ ...p, place: p.place || placeOf(section, p) }));
    const row = (label, budget, rows) => {
      const a = actualPerMonth(rows, all, picked);
      // Per person too (postings on Janne's or Christian's own accounts; joint accounts give 0).
      const by = (who) => actualPerMonth(rows.filter((x) => x.owner === who), all, picked).perMonth;
      const actualBy = { Janne: by('Janne'), Christian: by('Christian') };
      return { label, budget, actual: a.perMonth, actualBy, diff: budget.total - a.perMonth, periodic: a.periodic, gap: a.gap, postings: rows };
    };
    const posts = [...section.posts, ...(section.id === '1A' ? [{ post: OTHER_POST, lines: [] }] : [])].map((p) => {
      const own = mine.filter((x) => x.place.post === p.post);
      let lineRows;
      if (p.loan) {
        // The ydelse from the payment plan for next month, whatever the period: budget and faktisk
        // are the plan (the bank charges what the plan says), split rente/bidrag/afdrag.
        const sh = shareOf(loan ? loan.owner : 'Fælles');
        lineRows = p.lines.map((l) => {
          const b = loan ? loan.budget[l.line] : 0;
          const budget = { Janne: b * sh.Janne, Christian: b * sh.Christian, total: b };
          return { label: l.line, budget, actual: b, actualBy: { Janne: 0, Christian: 0 }, diff: 0, periodic: false, gap: 1, postings: [] };
        });
        const budget = lineRows.reduce((t, r) => add(t, r.budget), zero());
        return { post: p.post, label: p.label || p.post, loan: true, fold: !!p.fold, ahead: true, actualBy: { Janne: 0, Christian: 0 }, lines: lineRows, budget, actual: budget.total, diff: 0, periodic: false, postings: own };
      }
      lineRows = p.lines.map((l) => row(l.line, budgets.get(`${p.post}|${l.line}`) || zero(), own.filter((x) => x.place.line === l.line)));
      // Postings of the post that no line takes, and a budget for the post itself.
      const rest = own.filter((x) => !x.place.line);
      const restBudget = budgets.get(`${p.post}|`) || zero();
      if (p.lines.length && (rest.length || restBudget.total)) lineRows.push(row('Andet', restBudget, rest));
      const budget = p.lines.length ? lineRows.reduce((t, r) => add(t, r.budget), zero()) : restBudget;
      const single = p.lines.length ? null : row(p.post, restBudget, rest);
      const actual = single ? single.actual : lineRows.reduce((t, r) => t + r.actual, 0);
      const actualBy = single
        ? single.actualBy
        : { Janne: lineRows.reduce((t, r) => t + r.actualBy.Janne, 0), Christian: lineRows.reduce((t, r) => t + r.actualBy.Christian, 0) };
      return { post: p.post, label: p.label || p.post, lines: lineRows, budget, actual, actualBy, diff: budget.total - actual, periodic: single ? single.periodic : false, gap: single ? single.gap : 1, postings: own };
    });
    const shown = posts.filter((p) => p.post !== OTHER_POST || Math.abs(p.actual) >= 0.5 || p.budget.total);
    const budget = shown.reduce((t, p) => add(t, p.budget), zero());
    const actual = shown.reduce((t, p) => t + p.actual, 0);
    const actualBy = { Janne: shown.reduce((t, p) => t + p.actualBy.Janne, 0), Christian: shown.reduce((t, p) => t + p.actualBy.Christian, 0) };
    return { id: section.id, title: section.title, account: section.account, months: picked, allMonths: all, posts: shown, budget, actual, actualBy, diff: budget.total - actual };
  });
  const budget = sections.reduce((t, s) => add(t, s.budget), zero());
  const actual = sections.reduce((t, s) => t + s.actual, 0);
  return { sections, budget, actual, diff: budget.total - actual, strayLines: stray.map(([k]) => k.replace(/\|$/, '').replace('|', ': ')) };
}

/**
 * 2 Privatudgifter: 2A Budgetterede, paid from Janne's and Christian's own salary accounts.
 * What these do not take is the rådighedsbeløb's spending (table 3).
 */
export const PRIVATE_TABLE = [
  {
    id: '2A',
    title: 'Budgetteret forbrug',
    account: 'salary',
    posts: [
      {
        post: 'Sport & Fitness',
        category: 'sports',
        lines: [
          { line: 'Fodbold', match: has(/fodbold|boldklub|boldspil|\bdbu\b|b(ø|oe)dekasse|øif\b/) },
          { line: 'Fitness', match: has(/fitness|\bsats\b|puregym|crossfit|yoga|padel|fitnessworld/) },
        ],
      },
      { post: 'Telefon', category: 'subscriptions', lines: [], match: has(/telefon|telia|telenor|3 \(tre\)|\blebara\b|\bcbb\b|oister|callme|greentel|mobilabonnement/) },
      { post: 'Danmark Forsikring', category: 'insurance', lines: [], match: has(/sygeforsikring|sygesikring|\bdanmark\b/) },
      {
        post: 'Transport',
        category: 'transport',
        lines: [
          { line: 'Diesel', match: has(/diesel|benzin|br(æ|ae)ndstof|\bq8\b|circle k|shell|ok plus|\bingo\b|uno-x|\bf24\b/) },
          { line: 'DSB', match: has(/\bdsb\b|rejsekort|metro|movia/) },
        ],
      },
      {
        post: 'Abonnementer',
        category: 'subscriptions',
        lines: [
          { line: 'Strava', match: has(/strava/) },
          { line: 'Runna', match: has(/runna/) },
          { line: 'Claude', match: has(/claude|anthropic/) },
          { line: 'iCloud+', match: has(/icloud|apple\.com\/bill/) },
          { line: 'Podimo', match: has(/podimo/) },
          { line: 'Microsoft 365', match: has(/microsoft|office 365|m365/) },
          { line: 'Valdemarsro', match: has(/valdemarsro/) },
        ],
      },
      { post: 'Frisør', category: 'beauty', lines: [], match: has(/fris(ø|oe)r|salon|hair|barber/) },
    ],
    matchOrder: ['Sport & Fitness', 'Telefon', 'Danmark Forsikring', 'Transport', 'Abonnementer', 'Frisør'],
  },
];

export const PEOPLE = ['Janne', 'Christian'];

/**
 * 2A posts the employer pays for a person: nothing leaves the salary account, so that person has no
 * budget for it and is never asked to set one. Janne's phone: "1173 Fri telefon m.m." on the Demant
 * payslip, a taxable benefit (291,67 kr a month in the A-indkomst, Nov 2026); the tax on it is already
 * out of the net pay that reaches the salary account, so the løn needs no change either. The benefit
 * itself counts in the forskudsopgørelse's løn (EMPLOYER_BENEFITS in forskud.js).
 */
export const EMPLOYER_PAID = { Janne: ['Telefon'] };
export const employerPaid = (who, post) => (EMPLOYER_PAID[who] || []).includes(post);

/** Overførsel til: what goes into the budget account and the food account a month (the budget). */
export function transfersTo(shared) {
  const of = (id) => (shared.sections.find((s) => s.id === id) || { budget: { Janne: 0, Christian: 0, total: 0 } }).budget;
  return [
    { label: 'Budgetkonto', ...of('1A') },
    { label: 'Madkonto', ...of('1B') },
  ];
}

/**
 * Rådighedsbeløb: income after tax minus the transfers to the joint accounts and the budgeted
 * private costs, per person (all from the budget, the income as paid in the period).
 * income: { Janne, Christian } kr a month. Returns rows [{ label, Janne, Christian, total }].
 */
export function disposableRows(shared, priv, income) {
  const t = transfersTo(shared);
  const p = priv.sections.reduce((a, s) => ({ Janne: a.Janne + s.budget.Janne, Christian: a.Christian + s.budget.Christian }), { Janne: 0, Christian: 0 });
  const row = (label, j, c) => ({ label, Janne: j, Christian: c, total: j + c });
  const rows = [
    row('Indkomst efter skat', income.Janne, income.Christian),
    row('Overførsel til budgetkonto', -t[0].Janne, -t[0].Christian),
    row('Overførsel til madkonto', -t[1].Janne, -t[1].Christian),
    row('Budgetterede privatudgifter', -p.Janne, -p.Christian),
  ];
  rows.push(row('Rådighedsbeløb', ...PEOPLE.map((who) => rows.reduce((a, r) => a + r[who], 0))));
  return rows;
}

/**
 * 3 Rådighedsbeløb: the rådighedsbeløb, minus what was actually spent outside the budget (per
 * category, from the person's own accounts), minus what the budgeted posts went over (table 1
 * split 50/50, table 2 per person), = what is left to invest.
 * rest: [{ owner, category, label }] postings with dato/beloeb; months/picked as for the tables.
 */
export function leftToInvest({ disposable, rest = [], allMonths = [], picked = [], shared, priv, labels = {} }) {
  const out = [];
  const base = disposable.at(-1);
  out.push({ label: 'Rådighedsbeløb', Janne: base.Janne, Christian: base.Christian, total: base.total, kind: 'base' });
  const cats = [...new Set(rest.map((r) => r.category))];
  const rows = cats
    .map((cat) => {
      const v = (who) => actualPerMonth(rest.filter((r) => r.category === cat && r.owner === who), allMonths, picked).perMonth;
      const j = v('Janne');
      const c = v('Christian');
      return { label: labels[cat] || cat, Janne: -j, Christian: -c, total: -(j + c), kind: 'spend', category: cat };
    })
    .filter((r) => Math.abs(r.total) >= 0.5 || Math.abs(r.Janne) >= 0.5)
    .sort((a, b) => a.total - b.total);
  out.push(...rows);
  const sharedDiff = shared.diff / 2;
  const privDiff = (who) => priv.sections.reduce((t, s) => t + s.budget[who] - s.actualBy[who], 0);
  const j = sharedDiff + privDiff('Janne');
  const c = sharedDiff + privDiff('Christian');
  out.push({ label: 'Over/under budget i 1 og 2', Janne: j, Christian: c, total: j + c, kind: 'diff' });
  const sum = (who) => out.reduce((t, r) => t + r[who], 0);
  out.push({ label: 'Tilbage til at investere', Janne: sum('Janne'), Christian: sum('Christian'), total: sum('Janne') + sum('Christian'), kind: 'left' });
  return out;
}

/**
 * Always split 50/50 between Janne and Christian, whoever paid (agreed by both): holidays and
 * housing (Janne usually pays), and by posting text Spotify (one plan for both) and Tryg (the
 * insurance covers both).
 */
export const SHARED_CATEGORIES = ['holiday', 'housing'];
export const SHARED_TEXT = /spotify|tryg/i;
const isJointSpend = (r) => SHARED_CATEGORIES.includes(r.category) || SHARED_TEXT.test(String(r.tekst || ''));

/**
 * Each posting of a SHARED_CATEGORIES category (or matching SHARED_TEXT) paid from Janne's or Christian's own account becomes
 * two halves, one per person (`paidBy` the one who paid, `whole` the full amount); the rest as is.
 */
export function shareJointCategories(rows = []) {
  return rows.flatMap((r) => (isJointSpend(r) ? splitHalves(r) : [r]));
}

/**
 * One posting paid from Janne's or Christian's own account as two halves, one per person (`paidBy`
 * the one who paid, `whole` the full amount). Also used for every private one-off (Engangsudgift):
 * these are mostly the joint renovation, so they are shared 50/50 (Janne, 2026-12-11).
 */
export function splitHalves(r) {
  if (r.owner !== 'Janne' && r.owner !== 'Christian') return [r];
  const half = (Number(r.beloeb) || 0) / 2;
  return ['Janne', 'Christian'].map((who) => ({ ...r, owner: who, beloeb: half, paidBy: r.owner, whole: Number(r.beloeb) || 0 }));
}

/**
 * 2 Privatudgifter, below the budgeted posts: what the salary accounts spent with no budget line
 * (`rest`, the postings 2A does not take), one post per category, in the shape of a section of
 * sharedCostsTable so the table and the chart show it like 2A. No budget, so no difference.
 * rest: [{ owner, category, dato, beloeb }]; allMonths/picked as for actualPerMonth.
 */
export function unbudgetedSection(rest = [], allMonths = [], picked = [], labels = {}) {
  const none = { Janne: 0, Christian: 0, total: 0 };
  const posts = [...new Set(rest.map((r) => r.category))]
    .map((cat) => {
      const postings = rest.filter((r) => r.category === cat);
      const of = (who) => actualPerMonth(postings.filter((r) => r.owner === who), allMonths, picked).perMonth;
      const actualBy = { Janne: of('Janne'), Christian: of('Christian') };
      const actual = actualBy.Janne + actualBy.Christian;
      return { post: cat, label: labels[cat] || cat, category: cat, lines: [], postings, budget: none, actual, actualBy, diff: -actual };
    })
    .sort((a, b) => b.actual - a.actual);
  const actualBy = { Janne: posts.reduce((t, p) => t + p.actualBy.Janne, 0), Christian: posts.reduce((t, p) => t + p.actualBy.Christian, 0) };
  const actual = actualBy.Janne + actualBy.Christian;
  return { id: '2B', title: 'Ikke-budgetteret forbrug', account: 'salary', months: picked, allMonths, posts, budget: none, actual, actualBy, diff: -actual };
}

/** Christian's monthly repayment to Janne on his loan from her, kr (Janne, 2026-12-11); typed in on Overblik. */
export const DEFAULT_LOAN_REPAY = 6100;

/**
 * Overblik: the household's month in one table, the coming 12 months on average, built from the
 * underlying tables (budget kr a month from cards 1 and 2, the loan's plan over the next 12 months):
 * Løn efter skat; Husleje ekskl. ejendomsskat = the loan's rente + bidrag (before tax: the
 * rentefradrag and the ejendomsskat both go through the wages, so the løn already holds them) + the
 * Boligudgifter budget; Afdrag; Andre fælles faste udgifter (the rest of 1A); Mad (1B); Private
 * budgetterede udgifter (2A); Tilbage efter udgifter (subtotal); Månedlige investeringer (Investments → Plan, the monthly buys); what is
 * left; an udligning that makes the two equal; and the transfer to the budget account (1A budget).
 * Costs are positive; returns rows [{ id, label, Janne, Christian, total, kind, link }].
 * kind: 'income' | 'cost' | 'sub' | 'sum' | 'move' | 'info' | 'note' (shown, not counted) | 'add' (added to the løn, signed); link: the Household spending page the figures come from.
 */
export function overviewRows({ shared, priv, income, invest = {}, loanYear = null, demantNet = 0, inWage = null, loanRepay = DEFAULT_LOAN_REPAY }) {
  const zero = { Janne: 0, Christian: 0 };
  const sec = (id) => shared.sections.find((s) => s.id === id) || { posts: [], budget: zero };
  const post = (name) => sec('1A').posts.find((p) => p.post === name) || { budget: zero, lines: [] };
  const pair = (b) => ({ Janne: Number(b && b.Janne) || 0, Christian: Number(b && b.Christian) || 0 });
  const plus = (...bs) => bs.reduce((a, b) => ({ Janne: a.Janne + b.Janne, Christian: a.Christian + b.Christian }), { ...zero });
  const minus = (a, ...bs) => ({ Janne: bs.reduce((v, b) => v - b.Janne, a.Janne), Christian: bs.reduce((v, b) => v - b.Christian, a.Christian) });
  const row = (id, label, v, kind, link = '') => ({ id, label, Janne: v.Janne, Christian: v.Christian, total: v.Janne + v.Christian, kind, link });

  const loan = post('Ydelse');
  // The loan: the plan averaged over the coming 12 months (loanParts n = 12) when given, else card 1's next month.
  const own = loanYear && (loanYear.owner === 'Janne' || loanYear.owner === 'Christian') ? loanYear.owner : null;
  const share = (v) => (own ? { Janne: own === 'Janne' ? v : 0, Christian: own === 'Christian' ? v : 0 } : { Janne: v / 2, Christian: v / 2 });
  const loanLine = (name) => (loanYear ? share(Number(loanYear.budget[name]) || 0) : pair((loan.lines.find((l) => l.label === name) || {}).budget));
  const inc = pair(income);
  const ydelse = plus(loanLine('Rente'), loanLine('Bidrag'), loanLine('Afdrag'));
  // Fælles udgifter ekskl. ydelse: the rest of 1A (Boligudgifter, insurance, el, car, ...), as on card 1.
  const sharedRest = minus(pair(sec('1A').budget), pair(loan.budget));
  const food = pair(sec('1B').budget);
  const privateFixed = priv.sections.reduce((a, s) => plus(a, pair(s.budget)), { ...zero });
  const inv = pair(invest);
  // Janne's Demant shares: bought from her gross pay, so her løn as paid out is already lower by the
  // net cost (amount × (1 − salary tax)). The household shares the purchase 50/50 (Janne, 2026-12-11):
  // the net cost is added back to Janne's løn ("Aktier Demant trukket i løn", +) and then deducted as
  // an investment by Janne, with Christian's half moved to her on its own row under Til rådighed.
  const demant = Math.max(0, Math.round(Number(demantNet) || 0));
  const demantBack = { Janne: demant, Christian: 0 };
  const demantHalf = { Janne: Math.round(demant / 2), Christian: demant - Math.round(demant / 2) };
  // Tilbage efter udgifter: the løn (with Demant added back) less every budgeted cost.
  const afterCosts = minus(plus(inc, demantBack), ydelse, sharedRest, food, privateFixed);
  // As the money moves (Janne, 2026-12-11): Janne pays the whole purchase (it is out of her løn), then
  // Christian pays her his half ("Christians del af Demant") and a fixed afdrag on his loan from her.
  // No computed udligning any more (Janne): the two need not end with the same.
  const left = minus(afterCosts, inv, demantBack);
  const demantShare = { Janne: demantHalf.Christian, Christian: -demantHalf.Christian };
  const repay = Math.max(0, Math.round(Number(loanRepay) || 0));
  const repayMove = { Janne: repay, Christian: -repay };
  const afterMoves = plus(left, demantShare, repayMove);
  const personTransfer = () => {
    const total = demantHalf.Christian + repay;
    if (!total) return [];
    return [
      row('personTransfer', 'Christian → Janne', { Janne: total, Christian: -total }, 'move'),
      ...(demantHalf.Christian && repay ? [
        row('personTransferDemant', 'heraf Demant', demantShare, 'note'),
        row('personTransferLoan', 'heraf afdrag på lån', repayMove, 'note'),
      ] : []),
    ];
  };
  // Short labels, one line each on a phone (Janne, 2026-12-11): Fælles udgifter is 1A without the
  // loan (Ydelse is its own row), Private udgifter the budgeted 2A, Investeringer the Plan's monthly buys.
  return [
    // Udbetalt løn: what lands on the salary accounts (Janne, 2026-12-11), then Løn inkl. Demant = that
    // + the Demant purchase taken from Janne's gross pay, which is where Tilbage efter udgifter starts.
    row('income', 'Udbetalt løn', inc, 'income', 'postings'),
    // Already in the løn as paid (forskudsopgørelse): the rentefradrag raises it, grundskyld and
    // ejendomsværdiskat lower it. Shown signed, not added or deducted again.
    ...(inWage && (inWage.deduction.Janne || inWage.deduction.Christian) ? [row('wageDeduction', 'heraf rentefradrag', pair(inWage.deduction), 'note')] : []),
    ...(inWage && (inWage.propertyTax.Janne || inWage.propertyTax.Christian) ? [row('wagePropertyTax', 'heraf ejendomsskat', minus(zero, pair(inWage.propertyTax)), 'note')] : []),
    ...(demant ? [row('wageWithDemant', 'Løn inkl. Demant', plus(inc, demantBack), 'income'), row('demantBack', 'Demant trukket i løn', demantBack, 'add')] : []),
    row('loan', 'Ydelse før skat', ydelse, 'cost', 'mortgage'),
    row('shared', 'Fælles udgifter', sharedRest, 'cost', 'overview'),
    row('food', 'Mad', food, 'cost', 'overview'),
    row('privateFixed', 'Private udgifter', privateFixed, 'cost', 'overview'),
    row('afterCosts', 'Tilbage efter udgifter', afterCosts, 'sub'),
    row('invest', 'Investeringer', inv, 'cost', 'investments:plan'),
    ...(demant ? [row('demant', 'Demant', demantBack, 'cost', 'investments:equateplus')] : []),
    row('left', 'Til rådighed', left, 'sum'),
    ...(demantHalf.Christian ? [row('demantShare', 'Christians del af Demant', demantShare, 'move')] : []),
    ...(repay ? [row('loanRepay', 'Afdrag på Christians lån', repayMove, 'move')] : []),
    row('even', 'Efter overførsler', afterMoves, 'sum'),
    // Overførsel budgetkonto: the 1A budget with the loan as shown here (the 12-month average).
    row('transfers', 'Overførsler', plus(ydelse, sharedRest, food), 'info'),
    row('budgetTransfer', 'Budgetkonto', plus(ydelse, sharedRest), 'cost', 'overview'),
    row('foodTransfer', 'Madkonto', food, 'cost', 'overview'),
    // The money that actually moves between the two each month (Janne, 2026-12-11): Christian's half
    // of the Demant purchase (it came out of Janne's løn) plus the udligning, each shown under it.
    ...personTransfer(),
  ];
}
