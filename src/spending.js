// Spending from the Jyske Bank postings: whose account is whose, money moved between your own
// accounts, our own categories (like the old spreadsheet), and per month what came in, what was
// spent and what is left to put aside, for Janne, Christian and the household.
// Pure functions (no DOM, no network) so they can be tested in Node.

export const PEOPLE = ['Janne', 'Christian'];

/** Our categories. Spending ones count as spent; invest and transfer do not. */
export const SPEND_CATEGORIES = [
  { id: 'loan', label: 'Mortgage' },
  { id: 'housing', label: 'Housing costs' },
  { id: 'insurance', label: 'Insurance' },
  { id: 'subscriptions', label: 'Subscriptions' },
  { id: 'food', label: 'Food & groceries' },
  { id: 'transport', label: 'Transport' },
  { id: 'car', label: 'Car' },
  { id: 'sports', label: 'Sports' },
  { id: 'beauty', label: 'Beauty' },
  { id: 'clothes', label: 'Clothes' },
  { id: 'gifts', label: 'Gifts' },
  { id: 'health', label: 'Health' },
  { id: 'private', label: 'Other private' },
  { id: 'holiday', label: 'Holiday' },
  { id: 'other', label: 'Other' },
];
/** On a trip, these become Holiday; bills at home (mortgage, housing, shared, car) stay where they are. */
const TRIP_CATEGORIES = ['food', 'transport', 'sports', 'beauty', 'clothes', 'private', 'other'];
/** Categories from earlier versions, as they are called now. */
const RENAMED = { shared: 'subscriptions' };
const SPEND_IDS = SPEND_CATEGORIES.map((c) => c.id);
/** Every category a posting can be moved to. */
export const ALL_CATEGORIES = [
  { id: 'income', label: 'Income' },
  ...SPEND_CATEGORIES,
  { id: 'invest', label: 'Invested or saved' },
  { id: 'paidback', label: 'Paid for someone, got it back (ignored)' },
  { id: 'transfer', label: 'Between our accounts (ignored)' },
];

export const ACCOUNT_ROLES = [
  { id: 'salary', label: 'Salary account' },
  { id: 'budget', label: 'Budget account' },
  { id: 'food', label: 'Food account' },
  { id: 'savings', label: 'Savings' },
  { id: 'other', label: 'Other' },
];

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
export const rowKey = (r) => `${r.konto_nummer}|${r.noegle}`;
const DAY = 86400000;
const dayDiff = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / DAY);

/** Guess an account's owner and role from its name; saved settings win. */
export function accountInfo(nr, name = '', saved = {}) {
  const s = saved[nr] || {};
  const n = String(name || '').toLowerCase();
  const joint = /f(æ|ae)lles/.test(n);
  const role = s.role || (/mad/.test(n) ? 'food' : /budget/.test(n) ? 'budget' : /opspar/.test(n) ? 'savings' : /l(ø|oe)n/.test(n) ? 'salary' : 'other');
  const owner = s.owner || (joint ? 'Joint' : '');
  return { nr, name, owner, role, known: Boolean(owner) };
}

/** The accounts in the postings, with owner and role. */
export function accountsIn(rows = [], saved = {}) {
  const names = new Map();
  for (const r of rows) if (!names.has(r.konto_nummer) || (!names.get(r.konto_nummer) && r.konto_navn)) names.set(r.konto_nummer, r.konto_navn || '');
  return [...names.entries()].map(([nr, name]) => accountInfo(nr, name, saved)).sort((a, b) => a.nr.localeCompare(b.nr));
}

/**
 * Money moved between two of our own accounts: an amount out of one account and the same amount
 * into another within 3 days. Returns Map key -> key of the other side.
 */
// Card payments ("VD 00583 ...") and MobilePay are never a move between our own accounts.
const NOT_A_MOVE = /mobilepay|^vd \d/i;

export function matchTransfers(rows = []) {
  const ins = new Map();
  for (const r of rows) {
    if (num(r.beloeb) <= 0 || NOT_A_MOVE.test(r.tekst || '')) continue;
    const k = num(r.beloeb).toFixed(2);
    if (!ins.has(k)) ins.set(k, []);
    ins.get(k).push(r);
  }
  const pairs = new Map();
  const outs = rows.filter((r) => num(r.beloeb) < 0 && !NOT_A_MOVE.test(r.tekst || '')).sort((a, b) => String(a.dato).localeCompare(String(b.dato)));
  // Two passes: first the sides with the same text (a refund passed on between our accounts reads
  // the same on both, e.g. "Netflix" out of one and into another), then any; each time the closest day.
  // So a bill of the same amount on the same day (e.g. a phone bill) is not taken for the other side.
  const sameText = (a, b) => String(a.tekst || '').trim().toLowerCase() === String(b.tekst || '').trim().toLowerCase();
  for (const strict of [true, false]) {
    for (const o of outs) {
      if (pairs.has(rowKey(o))) continue;
      const list = ins.get(Math.abs(num(o.beloeb)).toFixed(2)) || [];
      const hit = list
        .filter((i) => i.konto_nummer !== o.konto_nummer && !pairs.has(rowKey(i)) && Math.abs(dayDiff(o.dato, i.dato)) <= 3 && (!strict || sameText(o, i)))
        .sort((a, b) => Math.abs(dayDiff(o.dato, a.dato)) - Math.abs(dayDiff(o.dato, b.dato)))[0];
      if (hit) {
        pairs.set(rowKey(o), rowKey(hit));
        pairs.set(rowKey(hit), rowKey(o));
      }
    }
  }
  return pairs;
}

/**
 * Money that went out of an account and the same amount back into it on the same day (not already
 * matched with another account). Returns the set of keys.
 */
export function sameDayBack(rows = [], pairs = new Map()) {
  const open = new Map();
  const out = new Set();
  for (const r of rows) {
    const key = rowKey(r);
    const v = Math.round(num(r.beloeb) * 100);
    if (!v || pairs.has(key)) continue;
    const list = open.get(`${r.konto_nummer}|${r.dato}|${-v}`);
    if (list && list.length) {
      out.add(list.shift());
      out.add(key);
      continue;
    }
    const k = `${r.konto_nummer}|${r.dato}|${v}`;
    open.set(k, [...(open.get(k) || []), key]);
  }
  return out;
}

/**
 * Something paid for someone else and paid back by MobilePay: an amount out, then MobilePay
 * payments into the same account within 3 weeks that add up to exactly that amount (one sender's
 * payments together, or up to 4 payments). Returns the set of keys of both sides.
 */
export function matchPaidBack(rows = [], skip = new Map()) {
  const keys = new Set();
  const money = (v) => Math.round(num(v) * 100);
  const ins = rows.filter((r) => num(r.beloeb) > 0 && /mobilepay/i.test(r.tekst || '') && !skip.has(rowKey(r)));
  const sender = (r) => String(r.tekst || '').toLowerCase().replace(/mobilepay/, '').replace(/[^a-zæøå ]/g, ' ').trim().split(/\s+/).slice(0, 2).join(' ');
  const outs = rows
    .filter((r) => num(r.beloeb) < 0 && !skip.has(rowKey(r)) && !/mobilepay/i.test(r.tekst || ''))
    .sort((a, b) => num(a.beloeb) - num(b.beloeb));
  for (const o of outs) {
    const target = -money(o.beloeb);
    const cands = ins.filter((i) => i.konto_nummer === o.konto_nummer && !keys.has(rowKey(i)) && dayDiff(o.dato, i.dato) >= -2 && dayDiff(o.dato, i.dato) <= 21);
    if (!cands.length) continue;
    let hit = null;
    const bySender = new Map();
    for (const c of cands) bySender.set(sender(c), [...(bySender.get(sender(c)) || []), c]);
    for (const group of bySender.values()) if (group.reduce((t, c) => t + money(c.beloeb), 0) === target) hit = group;
    if (!hit) {
      const list = cands.slice(0, 12);
      const n = list.length;
      for (let mask = 1; mask < 1 << n && !hit; mask++) {
        let bits = 0;
        let sum = 0;
        for (let i = 0; i < n; i++) if (mask & (1 << i)) {
          bits++;
          sum += money(list[i].beloeb);
        }
        if (bits <= 4 && sum === target) hit = list.filter((_, i) => mask & (1 << i));
      }
    }
    if (hit) {
      keys.add(rowKey(o));
      for (const h of hit) keys.add(rowKey(h));
    }
  }
  return keys;
}

// Words in Jyske's categories or the posting text that point at one of our categories.
const RULES = [
  ['invest', /saxo|nordnet|aktiesparekonto|depot|investering|værdipapir|vaerdipapir|etf\b|opsparing|aktie|computershare/],
  ['loan', /realkredit|totalkredit|nykredit|boligl(å|aa)n|terminsydelse|ydelse/],
  ['car', /benzin|br(æ|ae)ndstof|circle k|q8|shell|ok plus|ingo|uno-x|f24|parkering|easypark|apcoa|parkman|v(æ|ae)rksted|bilforsikring|v(æ|ae)gtafgift|ejerafgift|brobizz|bilvask|leasing|d(æ|ae)k\b|synshal|bil\b|biler|storeb(æ|ae)lt/],
  ['housing', /bolig|e\/f|ejerforening|boligskat|ejendomsskat|grundskyld|husleje|varme|fjernvarme|elselskab|\bel\b|vand|internet|vedligehold|byggemarked|bauhaus|silvan|ikea/],
  ['insurance', /forsikring|tryg|topdanmark|alm\.? brand|codan|gjensidige|if skade|sygeforsikring|sygesikring|danica/],
  ['subscriptions', /netflix|spotify|yousee|hbo|max\b|viaplay|disney|tv 2|tv2|abonnement|telia|telenor|3 \(tre\)|apple\.com|icloud|podimo|microsoft|claude|anthropic|google|youtube|mofibo|storytel|audible|chatgpt|openai/],
  ['food', /dagligvare|supermarked|netto|føtex|foetex|bilka|rema|lidl|irma|meny|coop|kvickly|salling|løvbjerg|aldi|lagkagehuset|bager|nemlig|wolt|just eat|mad\b/],
  ['transport', /transport|dsb|rejsekort|taxa|uber|bolt|metro|tog\b|lime\*|donkeyrepublic|voi\b|movia|flixbus/],
  ['health', /apotek|l(æ|ae)gehus|l(æ|ae)ge\b|tandl(æ|ae)ge|optiker|synoptik|psykolog|kiropraktor|fysioterap|sundhed|hospital|sygehus/],
  ['sports', /fitness|sport|fodbold|boldspil|boldklub|b(ø|oe)dekasse|padel|tennis|golf|sv(ø|oe)mm|puregym|sats\b|fitness world|strava|crossfit|yoga|pilates|outdooradventure|l(ø|oe)b\b/],
  ['beauty', /fris(ø|oe)r|matas|normal\b|lyko|kosmetik|beauty|salon|negle|parfume|personlig|pleje|spa\b/],
  ['clothes', /t(ø|oe)j|\bsko\b|zalando|boozt|hummel|h&m|\bcos\b|arket|zara|magasin|nike|adidas|weekday|mango|uniqlo|jack & jones|vero moda|only\b|sportmaster/],
  ['gifts', /gave|blomster|interflora/],
  // Airbnb is left out: money from Airbnb is the rentals' income.
  ['holiday', /ferie|rejse|hotel|hostel|booking\.com|expedia|momondo|ryanair|easyjet|norwegian air|lufthavn|airport|camping/],
  ['private', /fritid|restaurant|café|cafe|bar\b|fly|underholdning|bøger|boeger|shopping|zalando|amazon|elgiganten|power/],
];

/** Our category for a posting, before any move by hand. */
export function guessCategory(r, account) {
  const amount = num(r.beloeb);
  const text = `${r.hovedkategori || ''} ${r.kategori || ''} ${r.tekst || ''}`.toLowerCase();
  if (amount > 0 && account && account.owner === 'Joint') {
    // Money into a joint account is almost always one of you paying in (from an account that is
    // not uploaded, so it was not matched); only refunds and interest are real income there.
    for (const [cat, re] of RULES) if (cat !== 'invest' && re.test(text)) return cat;
    if (/rente|udbytte|skat|overskydende/.test(text)) return 'income';
    return 'transfer';
  }
  if (amount > 0) {
    // Pay and money from the state are income; money back from a shop, an insurer or a friend
    // (MobilePay) lowers that category's spending instead; selling shares or taking money out
    // of savings lowers what was put aside.
    if (/l(ø|oe)n|pension|feriepenge|skat|overskydende|su\b|dagpenge/.test(text)) return 'income';
    for (const [cat, re] of RULES) if (re.test(text)) return cat;
    if (/mobilepay/.test(text)) return 'private';
    return 'income';
  }
  // Money put into the food account: groceries are bought from there. When that account is
  // uploaded the two sides are matched as a move; until then the payment in counts as food.
  if (/madkonto/.test(text)) return 'food';
  for (const [cat, re] of RULES) if (re.test(text)) return cat;
  if (account && account.role === 'budget') return 'other';
  if (account && account.role === 'food') return 'food';
  if (account && account.role === 'salary') return 'private';
  return 'other';
}

const NAMES = { Christian: /christian|\bcf\b/, Janne: /janne|\bjkb\b/ };
/** Whether a posting's text names the other person (not `owner`). */
function namesPartner(text, owner) {
  const other = PEOPLE.find((p) => p !== owner);
  return NAMES[other].test(String(text || '').toLowerCase());
}

/**
 * Every posting with its owner (Janne, Christian, Joint) and category. Money moved between our
 * own accounts is 'transfer'; `flow` says where it went: 'own' (same owner), 'toJoint',
 * 'fromJoint', 'toPartner', 'fromPartner'. A posting moved by hand (overrides) keeps that category.
 */
export function classify(rows = [], saved = {}, overrides = {}, trips = []) {
  const accounts = new Map(accountsIn(rows, saved).map((a) => [a.nr, a]));
  const pairs = matchTransfers(rows);
  const paidBack = matchPaidBack(rows, pairs);
  const byKey = new Map(rows.map((r) => [rowKey(r), r]));
  const back = sameDayBack(rows, pairs);
  return rows.map((r) => {
    const key = rowKey(r);
    const account = accounts.get(r.konto_nummer);
    const owner = account.owner || 'Unknown';
    const other = pairs.get(key);
    let flow = '';
    let payer = '';
    let category;
    let saved = 0;
    if (back.has(key)) {
      // Out and back in on the same account the same day (e.g. 10,000 to the Lønkonto and back, a
      // bill paid from savings that came in that day, a refunded insurance): neither spent nor earned.
      category = 'transfer';
      flow = 'own';
    } else if (other) {
      const otherAccount = accounts.get(byKey.get(other).konto_nummer);
      const o = otherAccount.owner || 'Unknown';
      // Money moved into a savings account counts as saved for whoever moved it; taking it
      // back out of savings counts against them.
      const amount = num(r.beloeb);
      if (amount < 0 && otherAccount.role === 'savings' && account.role !== 'savings') saved = -amount;
      if (amount < 0 && account.role === 'savings' && otherAccount.role !== 'savings') saved = amount;
      category = 'transfer';
      const out = num(r.beloeb) < 0;
      if (o === owner) flow = 'own';
      else if (o === 'Joint') flow = out ? 'toJoint' : 'fromJoint';
      else if (owner === 'Joint') flow = out ? 'toPerson' : 'fromPerson';
      else flow = out ? 'toPartner' : 'fromPartner';
    } else if (paidBack.has(key)) {
      // Paid for someone and got it all back: neither spending nor income.
      category = 'paidback';
    } else if (PEOPLE.includes(owner) && namesPartner(r.tekst, owner)) {
      // Money to or from the other one (e.g. "CF afbetaling lån") whose account is not uploaded.
      category = 'transfer';
      flow = num(r.beloeb) < 0 ? 'toPartner' : 'fromPartner';
    } else {
      category = guessCategory(r, account);
      // Paid into a joint account from an account that is not uploaded: whose money it was, by name.
      if (category === 'transfer') {
        flow = 'paidIn';
        const t = String(r.tekst || '').toLowerCase();
        payer = /christian|\bcf\b/.test(t) ? 'Christian' : /janne|\bjkb\b|\bjk\b/.test(t) ? 'Janne' : '';
      }
    }
    // Spending while away on a trip (from–to, both days included) counts as Holiday.
    if (TRIP_CATEGORIES.includes(category) && trips.some((t) => t.from && t.to && r.dato >= t.from && r.dato <= t.to)) category = 'holiday';
    if (overrides[key]) category = RENAMED[overrides[key]] || overrides[key];
    return { ...r, key, owner, account, category, flow, payer, saved: category === 'transfer' ? saved : 0, month: String(r.dato).slice(0, 7) };
  });
}

const blankSpend = () => Object.fromEntries(SPEND_IDS.map((id) => [id, 0]));

/**
 * One month: income, spending per category, invested and left, for Janne, Christian and Joint,
 * and the household. Joint money is split 50/50 in `split` (like the spreadsheet); `toJoint`
 * is what each person moved to the joint accounts (net).
 */
export function monthSummary(items = [], month) {
  const who = {};
  for (const o of [...PEOPLE, 'Joint', 'Unknown']) who[o] = { income: 0, spend: blankSpend(), spent: 0, invested: 0, toJoint: 0, fromPartner: 0 };
  for (const it of items) {
    if (it.month !== month) continue;
    const w = who[it.owner] || who.Unknown;
    const a = num(it.beloeb);
    if (it.category === 'paidback') continue;
    if (it.category === 'transfer') {
      if (it.flow === 'toJoint' || it.flow === 'fromJoint') w.toJoint -= a;
      if (it.flow === 'paidIn' && who[it.payer]) who[it.payer].toJoint += a;
      // Money one of you pays the other (e.g. a share of a loan) moves what each has left.
      if (it.flow === 'toPartner' || it.flow === 'fromPartner') w.fromPartner += a;
      w.invested += it.saved || 0;
      continue;
    }
    if (it.category === 'income') w.income += a;
    else if (it.category === 'invest') w.invested -= a;
    else {
      w.spend[it.category] = (w.spend[it.category] || 0) - a;
      w.spent -= a;
    }
  }
  const total = { income: 0, spend: blankSpend(), spent: 0, invested: 0 };
  for (const w of Object.values(who)) {
    total.income += w.income;
    total.spent += w.spent;
    total.invested += w.invested;
    for (const id of SPEND_IDS) total.spend[id] += w.spend[id];
  }
  total.left = total.income - total.spent;
  // Per person like the spreadsheet: own money plus half of everything joint.
  const split = {};
  for (const p of PEOPLE) {
    const own = who[p];
    const j = who.Joint;
    const spend = Object.fromEntries(SPEND_IDS.map((id) => [id, own.spend[id] + j.spend[id] / 2]));
    const income = own.income + j.income / 2;
    const spent = own.spent + j.spent / 2;
    split[p] = { income, spend, spent, invested: own.invested + j.invested / 2, fromPartner: own.fromPartner, left: income - spent + own.fromPartner, toJoint: own.toJoint };
  }
  return { month, who, total, split, unknown: who.Unknown.income !== 0 || who.Unknown.spent !== 0 };
}

const lastDay = (month) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};
const addMonths = (month, n) => {
  const [y, m] = month.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1 + n, 1)).toISOString().slice(0, 7);
};

/** From the uploads: for each account the first and last day covered. */
export function coverageRanges(imports = []) {
  const out = {};
  for (const imp of imports) {
    for (const nr of imp.konti || []) {
      const c = out[nr] || { fra: imp.fra, til: imp.til };
      if (imp.fra < c.fra) c.fra = imp.fra;
      if (imp.til > c.til) c.til = imp.til;
      out[nr] = c;
    }
  }
  return out;
}

/**
 * The months to show, newest first: { month, full, missing } where full means every account
 * covers the whole month (only full months go into averages) and missing names the accounts
 * that do not.
 */
export function monthsCovered(ranges = {}, accounts = [], { max = 12 } = {}) {
  const nrs = Object.keys(ranges);
  if (!nrs.length) return [];
  const first = nrs.map((n) => ranges[n].fra).sort()[0].slice(0, 7);
  const last = nrs.map((n) => ranges[n].til).sort().at(-1).slice(0, 7);
  const out = [];
  for (let m = last; m >= first && out.length < max; m = addMonths(m, -1)) {
    const start = `${m}-01`;
    const end = lastDay(m);
    const missing = nrs.filter((n) => !(ranges[n].fra <= start && ranges[n].til >= end));
    out.push({ month: m, full: !missing.length, missing: missing.map((n) => accounts.find((a) => a.nr === n)?.name || n) });
  }
  return out;
}

/** Averages of monthSummary over months (newest first), e.g. the last 3 full months. */
export function averageMonths(summaries = []) {
  const n = summaries.length || 1;
  const avg = (get) => summaries.reduce((t, s) => t + get(s), 0) / n;
  const part = (get) => ({
    income: avg((s) => get(s).income),
    spent: avg((s) => get(s).spent),
    invested: avg((s) => get(s).invested),
    spend: Object.fromEntries(SPEND_IDS.map((id) => [id, avg((s) => get(s).spend[id])])),
  });
  const total = part((s) => s.total);
  total.left = total.income - total.spent;
  const split = {};
  for (const p of PEOPLE) {
    split[p] = part((s) => s.split[p]);
    split[p].fromPartner = avg((s) => s.split[p].fromPartner || 0);
    split[p].left = split[p].income - split[p].spent + split[p].fromPartner;
    split[p].toJoint = avg((s) => s.split[p].toJoint);
  }
  return { months: summaries.length, total, split };
}

// The budget list's categories (household.spending) mapped to ours.
const BUDGET_MAP = {
  Mortgage: 'loan',
  Housing: 'housing',
  Utilities: 'housing',
  Car: 'car',
  Insurance: 'insurance',
  Subscriptions: 'subscriptions',
  'Food & groceries': 'food',
  Transport: 'transport',
  Children: 'private',
  Leisure: 'private',
  Sports: 'sports',
  Beauty: 'beauty',
  Clothes: 'clothes',
  Travel: 'holiday',
  Other: 'other',
};
const monthlyOf = (it) => {
  const a = Math.max(0, num(it.amount));
  return it.frequency === 'yearly' ? a / 12 : it.frequency === 'quarterly' ? a / 3 : a;
};

/**
 * The plan: income as the actual average, spending from the budget ([{ cat, monthly, owner }]: the
 * budget lines and the mortgage from its payment plan); a category without any budget line uses
 * the actual average instead (marked in `fromActual`). Joint lines (Fælles) are split 50/50.
 */
export function plannedMonth(budget = [], actual) {
  const lines = { total: blankSpend(), Janne: blankSpend(), Christian: blankSpend() };
  const has = new Set();
  for (const it of budget) {
    // A budget line (budget_linjer, via budgetBook.js) has its category and kr a month; an old
    // budget-list item has a category name, an amount and how often.
    const cat = it.cat ? RENAMED[it.cat] || it.cat : BUDGET_MAP[it.category] || 'other';
    const m = it.monthly != null ? Math.max(0, num(it.monthly)) : monthlyOf(it);
    has.add(cat);
    lines.total[cat] += m;
    if (it.owner === 'Janne' || it.owner === 'Christian') lines[it.owner][cat] += m;
    else for (const p of PEOPLE) lines[p][cat] += m / 2;
  }
  const fromActual = SPEND_IDS.filter((id) => !has.has(id));
  const build = (spendPlan, act) => {
    const spend = Object.fromEntries(SPEND_IDS.map((id) => [id, has.has(id) ? spendPlan[id] : act.spend[id]]));
    const spent = SPEND_IDS.reduce((t, id) => t + spend[id], 0);
    return { income: act.income, spend, spent, left: act.income - spent };
  };
  return {
    total: build(lines.total, actual.total),
    split: Object.fromEntries(PEOPLE.map((p) => [p, build(lines[p], actual.split[p])])),
    fromActual,
  };
}

/** Janne or Christian without an uploaded salary account: their income is missing. */
export function missingSalary(accounts = []) {
  return PEOPLE.filter((p) => !accounts.some((a) => a.owner === p && a.role === 'salary'));
}
