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
        ],
        match: (r) => r.kategori === 'Ejerforening og fællesudgifter' || /ejerskift|ejerforening/i.test(r.tekst || ''),
        // The ejerforening's own payment names E/F too: the specific lines are tried first.
        lineOrder: ['A/C varme', 'Fælleslån', 'Admin gebyr', 'Ejerforeningsbidrag'],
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
  for (const name of section.matchOrder) {
    const p = section.posts.find((x) => x.post === name);
    const lines = p.lineOrder ? p.lineOrder.map((n) => p.lines.find((l) => l.line === n)) : p.lines;
    const line = lines.find((l) => l.match && l.match(r));
    if (line) return { post: p.post, line: line.line };
    if (p.match && p.match(r)) return { post: p.post, line: '' };
  }
  return { post: OTHER_POST, line: '' };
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
 * The loan's rente, bidrag and afdrag a month. Budget: the plan's terms in the next 12 months (each
 * term spread over the months it covers). Split: the paid terms of the last 12 months, else the plan.
 * loans: [{ owner, schedule: mortgageSchedule(loan) }] with schedule rows { date, interest,
 * contribution, repayment, paid }. Returns { budget: { Rente, Bidrag, Afdrag }, share: same as parts
 * of 1, owner } or null without loans.
 */
export function loanParts(loans = [], today) {
  if (!loans || !loans.length) return null;
  const ym = String(today).slice(0, 7);
  const end = ymAdd(ym, 12);
  const budget = { Rente: 0, Bidrag: 0, Afdrag: 0 };
  const paid = { Rente: 0, Bidrag: 0, Afdrag: 0 };
  let owner = 'Fælles';
  for (const loan of loans) {
    owner = loan.owner || owner;
    for (const r of loan.schedule || []) {
      const m = String(r.date).slice(0, 7);
      if (!r.paid && m >= ym && m < end) {
        budget.Rente += num(r.interest) / 12;
        budget.Bidrag += num(r.contribution) / 12;
        budget.Afdrag += num(r.repayment) / 12;
      }
      if (r.paid && m > ymAdd(ym, -12) && m <= ym) {
        paid.Rente += num(r.interest);
        paid.Bidrag += num(r.contribution);
        paid.Afdrag += num(r.repayment);
      }
    }
  }
  const base = paid.Rente + paid.Bidrag + paid.Afdrag > 0 ? paid : budget;
  const sum = base.Rente + base.Bidrag + base.Afdrag || 1;
  return { budget, share: { Rente: base.Rente / sum, Bidrag: base.Bidrag / sum, Afdrag: base.Afdrag / sum }, owner };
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
export function sharedCostsTable({ postings = [], months = {}, period = '12', lines = [], loans = [], today }) {
  const date = `${String(today).slice(0, 7)}-01`;
  const budgets = budgetByLine(lines, date);
  // Budget lines whose post and line the table does not have: counted under Øvrige, and named.
  const known = new Set();
  for (const section of SHARED_TABLE)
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
  const sections = SHARED_TABLE.map((section) => {
    const all = months[section.id] || [];
    const picked = periodMonths(all, period);
    const mine = postings.filter((p) => p.section === section.id).map((p) => ({ ...p, place: placeOf(section, p) }));
    const row = (label, budget, rows) => {
      const a = actualPerMonth(rows, all, picked);
      return { label, budget, actual: a.perMonth, diff: budget.total - a.perMonth, periodic: a.periodic, gap: a.gap, postings: rows };
    };
    const posts = [...section.posts, ...(section.id === '1A' ? [{ post: OTHER_POST, lines: [] }] : [])].map((p) => {
      const own = mine.filter((x) => x.place.post === p.post);
      let lineRows;
      if (p.loan) {
        // The ydelse as the bank took it, split into rente, bidrag and afdrag as the loan's terms.
        const total = row(p.post, zero(), own);
        const split = loan ? loan.owner : 'Fælles';
        lineRows = p.lines.map((l) => {
          const b = loan ? loan.budget[l.line] : 0;
          const sh = shareOf(split);
          const budget = { Janne: b * sh.Janne, Christian: b * sh.Christian, total: b };
          const actual = loan ? total.actual * loan.share[l.line] : 0;
          return { label: l.line, budget, actual, diff: b - actual, periodic: total.periodic, gap: total.gap, postings: [] };
        });
        const budget = lineRows.reduce((t, r) => add(t, r.budget), zero());
        return { post: p.post, label: p.label || p.post, loan: true, fold: !!p.fold, lines: lineRows, budget, actual: total.actual, diff: budget.total - total.actual, periodic: total.periodic, postings: own };
      }
      lineRows = p.lines.map((l) => row(l.line, budgets.get(`${p.post}|${l.line}`) || zero(), own.filter((x) => x.place.line === l.line)));
      // Postings of the post that no line takes, and a budget for the post itself.
      const rest = own.filter((x) => !x.place.line);
      const restBudget = budgets.get(`${p.post}|`) || zero();
      if (p.lines.length && (rest.length || restBudget.total)) lineRows.push(row('Andet', restBudget, rest));
      const budget = p.lines.length ? lineRows.reduce((t, r) => add(t, r.budget), zero()) : restBudget;
      const actual = p.lines.length ? lineRows.reduce((t, r) => t + r.actual, 0) : row(p.post, restBudget, rest).actual;
      const periodic = !p.lines.length && row(p.post, restBudget, rest).periodic;
      return { post: p.post, label: p.post, lines: lineRows, budget, actual, diff: budget.total - actual, periodic, postings: own };
    });
    const shown = posts.filter((p) => p.post !== OTHER_POST || Math.abs(p.actual) >= 0.5 || p.budget.total);
    const budget = shown.reduce((t, p) => add(t, p.budget), zero());
    const actual = shown.reduce((t, p) => t + p.actual, 0);
    return { id: section.id, title: section.title, months: picked, allMonths: all, posts: shown, budget, actual, diff: budget.total - actual };
  });
  const budget = sections.reduce((t, s) => add(t, s.budget), zero());
  const actual = sections.reduce((t, s) => t + s.actual, 0);
  return { sections, budget, actual, diff: budget.total - actual, strayLines: stray.map(([k]) => k.replace(/\|$/, '').replace('|', ': ')) };
}
