// "Fælles udgifter" card under Household spending (Both), in Danish, laid out as Janne drew it:
// 1A Budgetkonto and 1B Madkonto, a row per post and line with Budget (Janne, Christian, Total),
// Faktisk and Forskel, kr a month. Period in a dropdown at the top: all whole months, the last month
// or the last 12; cards 1 and 2 shown as a table or a bar chart (state.sharedView, state.privateView). The budget is typed in below ("Ret budget") and saved in budget_linjer.

import { familyLoanFor } from './familyLoanView.js';
import { bankBook } from './bankBook.js';
import { uploadDue } from './bankImport.js';
import { budgetBook, budgetLines, lastEdited, lastEditedText } from './budgetBook.js';
import { loanBook } from './loanBook.js';
import { tradeBook } from './tradeBook.js';
import { ejendomsskatForOwner } from './ejendomsskat.js';
import { mortgageDeductionYear } from './taxes.js';
import { normalizeInvestPlan } from './investmentPlan.js';
import { mortgageSchedule } from './mortgage.js';
import { DEFAULT_LOAN_REPAY, PRIVATE_TABLE, SHARED_TABLE, OTHER_POST, employerPaid, loanParts, overviewRows, withCustomLines, actualPerMonth, disposableRows, rowMonths, rowPostings, spendByMonth, leftToInvest, periodMonths, placeOf, shareJointCategories, sharedCostsTable, splitHalves, transfersTo, unbudgetedSection, wholeMonths } from './sharedCosts.js';
import { getNetCost, getNextPurchase, normalizeEmployeePlan } from './employeeShares.js';
import { accountsIn, classify, coverageRanges } from './spending.js';
import { HOUSING_POST, ONE_OFF, moveOptions, placeShared } from './housing.js';
import { cardHead, periodPick, viewOf } from './viewPick.js';
import { iconFor, iconHtml, ICON_CHOICES } from './categoryIcons.js';
import { asSpending, monthBars, postingsList as txList } from './postingsDive.js';
import { nextFundDate } from './employeeFund.js';
import { qubeBook, qubeReportDue, qubeToReport } from './qubeFund.js';
import { planForMonth } from './investmentPlanView.js';
import { sideLabel, sideTarget, suggestionBook } from './suggestions.js';
import { rentalBook } from './rentalBook.js';
import { rentalJobs } from './rentalJobs.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const MONTHS_DA = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthDa = (ym) => `${MONTHS_DA[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const NOT_SPENDING = ['income', 'transfer', 'invest', 'paidback'];

/** Danish names of the spending categories (table 3). */
const CATEGORY_DA = {
  loan: 'Lån',
  housing: 'Bolig',
  insurance: 'Forsikringer',
  subscriptions: 'Abonnementer',
  food: 'Mad og dagligvarer',
  transport: 'Transport',
  car: 'Bil',
  sports: 'Sport',
  beauty: 'Skønhed',
  clothes: 'Tøj',
  gifts: 'Gaver',
  health: 'Sundhed',
  private: 'Fornøjelser og andet',
  holiday: 'Ferie',
  other: 'Øvrige',
};

/** Own categories added on the Privatudgifter page: household.spendCategories = [{ id: 'x-…', label }]. */
export function customCategories(h = {}) {
  return (Array.isArray(h.spendCategories) ? h.spendCategories : []).filter((c) => c && c.id && c.label);
}
/** Built-in categories that cannot be deleted: the fallbacks (private, other) and the ones the app splits 50/50 or uses on its own cards. */
export const LOCKED_CATEGORIES = ['private', 'other', 'holiday', 'housing'];
/** Built-in categories deleted on the Privatudgifter page (household.hiddenCategories); their postings count as 'private'. */
export function hiddenCategories(h = {}) {
  return (Array.isArray(h.hiddenCategories) ? h.hiddenCategories : []).filter((id) => CATEGORY_DA[id] && !LOCKED_CATEGORIES.includes(id));
}
/** Category id -> Danish name: the built-in ones (renamed by household.categoryNames, deleted ones left out) and the household's own. */
export function categoryLabels(h = {}) {
  const names = h.categoryNames && typeof h.categoryNames === 'object' ? h.categoryNames : {};
  const hidden = hiddenCategories(h);
  const builtIn = Object.entries(CATEGORY_DA)
    .filter(([id]) => !hidden.includes(id))
    .map(([id, label]) => [id, String(names[id] || '').trim() || label]);
  return { ...Object.fromEntries(builtIn), ...Object.fromEntries(customCategories(h).map((c) => [c.id, c.label])) };
}

/**
 * A 2A place picked by hand on Privatudgifter: 'post|line' (line '' = the post itself) when the post
 * and line are in the table, '-' = not budgeted (Øvrige); null = let the text rules decide.
 */
export function movedPrivate(section, move) {
  if (!move) return null;
  if (move === '-') return { post: OTHER_POST, line: '' };
  const [post, line = ''] = String(move).split('|');
  const p = section.posts.find((x) => x.post === post);
  if (!p || (line && !p.lines.some((l) => l.line === line))) return null;
  return { post, line };
}

/**
 * The 2A place an amount rule gives a posting: rules = [{ text, kr, to: 'post|line', owner? }]; the
 * first whose text is in the posting's text (case ignored), whose kr equals the amount (within 0.5)
 * and whose owner (if set) is the posting's owner. null when none fits.
 */
export function ruleFor(rules = [], it) {
  const text = String(it.tekst || '').toLowerCase();
  const kr = Math.abs(Number(it.beloeb) || 0);
  const r = (rules || []).find((x) => x && x.text && text.includes(String(x.text).toLowerCase()) && Math.abs(kr - Number(x.kr)) < 0.5 && (!x.owner || x.owner === it.owner));
  return r ? r.to : null;
}

/** The 2A posts and lines a posting can be put on: [['post|line', 'Post · Line']]. */
export function privateTargets(section) {
  return section.posts.flatMap((p) => (p.lines.length ? p.lines.map((l) => [`${p.post}|${l.line}`, `${p.post} · ${l.line}`]) : [[`${p.post}|`, p.post]]));
}

/** The three tables' figures from the bank postings, the budget lines and the loans. */
export function sharedCostsModel(state, today = new Date().toISOString().slice(0, 10), periodKey = 'sharedPeriod') {
  const h = state.household || {};
  const rows = bankBook.rows || [];
  const saved = h.bankAccounts || {};
  const accounts = accountsIn(rows, saved);
  const accountOf = new Map(accounts.map((a) => [a.nr, a]));
  // A deleted built-in category's postings count as Fornøjelser og andet ('private').
  const hidden = hiddenCategories(h);
  const items = classify(rows, saved, h.bankOverrides || {}, h.trips || []).map((it) => (hidden.includes(it.category) ? { ...it, category: 'private' } : it));
  const ranges = coverageRanges(bankBook.imports || []);
  const monthsFor = (test) => wholeMonths(Object.fromEntries(Object.entries(ranges).filter(([nr]) => accountOf.get(nr) && test(accountOf.get(nr)))));
  // Each card has its own period: sharedPeriod (1), privatePeriod (2), leftPeriod (3).
  const period = ['all', 'last', '12'].includes(state[periodKey]) ? state[periodKey] : '12';
  const lines = budgetLines(budgetBook.rows);
  const loans = (loanBook.loans || []).map((l) => ({ owner: l.owner, payoutDate: l.payoutDate, schedule: mortgageSchedule(l) }));
  // The tables with the posts and lines added in the app.
  const date = `${today.slice(0, 7)}-01`;
  const sharedStructure = withCustomLines(SHARED_TABLE, lines, date);
  const privateStructure = withCustomLines(PRIVATE_TABLE, lines, date);

  // 1 Fælles udgifter: the budget account and the food account.
  const sectionOf = { budget: '1A', food: '1B' };
  // 1A: moves typed on the Boligudgifter page and the ejerforening payment's split (src/housing.js).
  const budgetSection = sharedStructure.find((s) => s.id === '1A');
  const spendingOn = (id) =>
    items.filter((it) => sectionOf[it.account.role] === id && !NOT_SPENDING.includes(it.category)).map((it) => ({ ...it, section: id }));
  const sharedPostings = [
    ...placeShared(budgetSection, spendingOn('1A'), { moves: h.postMoves || {}, splits: h.housingSplits || [], cuts: h.postCuts || {}, items }),
    ...spendingOn('1B'),
  ];
  const months = { '1A': monthsFor((a) => a.role === 'budget'), '1B': monthsFor((a) => a.role === 'food') };
  const sharedLines = lines.filter((l) => l.account !== 'private');
  // One-off costs (Engangsudgift) are left out of the monthly figures.
  const table = sharedCostsTable({ postings: sharedPostings.filter((p) => !p.place || p.place.post !== ONE_OFF), months, period, lines: sharedLines, loans, today, structure: sharedStructure });

  // 2 Privatudgifter: Janne's and Christian's own salary accounts; what 2A does not take is table 3's.
  const mine = items.filter((it) => (it.owner === 'Janne' || it.owner === 'Christian') && it.account.role === 'salary');
  const privMonths = monthsFor((a) => a.role === 'salary' && (a.owner === 'Janne' || a.owner === 'Christian'));
  // Postings marked as one-offs on the Privatudgifter page are left out of the monthly figures (cards 2 and 3).
  const oneOffKeys = h.privateOneOffs || {};
  // A posting put on a 2A line by hand (household.privateMoves = { key: 'post|line' }, '-' = not budgeted) wins over the text rules.
  const privateMoves = h.privateMoves || {};
  // Then the amount rules (household.privateRules): a bank text that hides several services (e.g. one
  // shop billing many subscriptions) told apart by the amount, so new postings land right too.
  const privPlace = (it) =>
    movedPrivate(privateStructure[0], privateMoves[it.key]) || movedPrivate(privateStructure[0], ruleFor(h.privateRules, it)) || placeOf(privateStructure[0], it);
  const spentAll = mine.filter((it) => !NOT_SPENDING.includes(it.category)).map((it) => ({ ...it, section: '2A', place: privPlace(it) }));
  // One-offs are shared 50/50 whoever paid (mostly the joint renovation): half on each person.
  const privateOneOffs = spentAll.filter((it) => oneOffKeys[it.key]).flatMap(splitHalves);
  const spent = spentAll.filter((it) => !oneOffKeys[it.key]);
  const budgeted = spent.filter((it) => it.place.post !== OTHER_POST);
  // Holidays, housing, Spotify and Tryg are joint: half of each such posting on each person, whoever paid (shareJointCategories).
  const rest = shareJointCategories(spent.filter((it) => it.place.post === OTHER_POST));
  const labels = categoryLabels(h);
  // A post the employer pays for a person (EMPLOYER_PAID) has no budget for that person.
  const privLines = lines.filter((l) => l.account === 'private' && !employerPaid(l.owner, l.post));
  const priv = sharedCostsTable({ postings: budgeted, months: { '2A': privMonths }, period, lines: privLines, today, structure: privateStructure });
  const picked = periodMonths(privMonths, period);
  const incomeOf = (who) => -actualPerMonth(mine.filter((it) => it.owner === who && it.category === 'income'), privMonths, picked).perMonth;
  const income = { Janne: incomeOf('Janne'), Christian: incomeOf('Christian') };
  const disposable = disposableRows(table, priv, income);
  const left = leftToInvest({ disposable, rest, allMonths: privMonths, picked, shared: table, priv, labels });
  // Card 2 below the budgeted posts: the same rest, per category (no budget line).
  const unbudgeted = unbudgetedSection(rest, privMonths, picked, labels);
  const people = new Set(accounts.filter((a) => a.role === 'salary').map((a) => a.owner));
  const noSalary = ['Janne', 'Christian'].filter((p) => !people.has(p));
  const sharedOneOffs = sharedPostings.filter((p) => p.place && p.place.post === ONE_OFF);
  return { period, months, lines, table, sharedPostings, sharedOneOffs, items, priv, sharedStructure, privateStructure, privMonths: picked, income, disposable, left, unbudgeted, rest, budgeted, privateOneOffs, noSalary, loans, today, household: h };
}

const diffCell = (d) => `<td class="num so-diff ${d >= 0.5 ? 'pos' : d <= -0.5 ? 'neg' : ''}">${d >= 0.5 ? '+' : ''}${kr(d)}</td>`;
const budgetCells = (b, split) =>
  split
    ? `<td class="num">${b.total ? kr(b.Janne) : '–'}</td><td class="num">${b.total ? kr(b.Christian) : '–'}</td><td class="num">${b.total ? kr(b.total) : '–'}</td>`
    : `<td class="num">${b.total ? kr(b.total) : '–'}</td>`;

function rowHtml(label, r, cls, attrs = '', split = true) {
  return `<tr class="${cls}"${attrs}><th scope="row">${label}</th>${budgetCells(r.budget, split)}<td class="num">${kr(r.actual)}</td>${diffCell(r.diff)}</tr>`;
}

/** Where the actual figure comes from: every posting of the post, newest first. */
function postingsList(post) {
  if (!post.postings.length) return '';
  const list = [...post.postings].sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  return `<details class="tx-detail sc-postings"><summary>${esc(post.label)}: ${list.length} postering${list.length === 1 ? '' : 'er'}</summary>
    <ul class="esp-activity">${list
      .map((x) => `<li><div><strong>${esc(x.tekst || '–')}</strong><span>${esc(x.dato)}${x.place && x.place.line ? ` · ${esc(x.place.line)}` : ''}</span></div><div class="esp-activity-right"><strong>${kr(x.beloeb)}</strong></div></li>`)
      .join('')}</ul></details>`;
}

/**
 * A row's deep dive: tapping a post, line or category opens the postings behind its Faktisk under it
 * (rowPostings: the period picked, a now-and-then line its last 12 months; card 2 one person's).
 * Spending positive, as in the table; ½ marks a joint posting counted half on each person.
 * Returns { fold, part } to put on the row and after it; both empty when there are no postings.
 */
const CHEVRON = '<span class="sc-chevron" aria-hidden="true">▸</span>';
export const NO_TX = { fold: '', part: '', cls: '', mark: '' };
export function txFold(key, r, s, who, cols, tag = 'tr', edit = null) {
  const list = rowPostings(r, s.allMonths || s.months || [], s.months || [], who);
  if (!list.length) return NO_TX;
  const k = `tx:${key}`;
  const all = s.allMonths || s.months || [];
  // The budget, kr a month, dashed across the bars (card 2: the person's own).
  const budget = Number((r.budget && (who ? r.budget[who] : r.budget.total)) || 0);
  const items = monthBars(spendByMonth(list, rowMonths(r, all, s.months || [])), { budget }) + txList(asSpending(list).map((x, i) => (edit ? { ...x, edit: edit(list[i]) } : x)));
  const part = tag === 'tr' ? `<tr class="sc-tx sc-folded" data-sc-part="${esc(k)}"><td colspan="${cols}">${items}</td></tr>` : `<li class="sc-tx sc-folded" data-sc-part="${esc(k)}">${items}</li>`;
  return { fold: ` data-sc-fold="${esc(k)}" aria-expanded="false" tabindex="0" role="button"`, part, cls: ' sc-foldable', mark: CHEVRON };
}

/**
 * The dropdown that relabels a private posting (Privatudgifter page and card 2's deep dive): a 2A
 * line, a category or Engangsudgift. Budgeted lines are sent as '2a:post|line'; on a budgeted posting
 * a category is sent as '-:category', so it leaves 2A (household.privateMoves '-'). See
 * store.applyPostingChoices. Waits for Gem in the bar at the bottom (pendingMoves.js).
 */
export function privateSelect(model, x, oneOff = false) {
  const h = model.household || {};
  const targets = privateTargets(model.privateStructure[0]);
  const inBudget = !oneOff && x.place && x.place.post !== OTHER_POST;
  const here = inBudget ? `2a:${x.place.post}|${x.place.line}` : oneOff ? 'oneoff' : x.category;
  const opt = (value, label) => `<option value="${esc(value)}"${value === here ? ' selected' : ''}>${esc(label)}</option>`;
  const cats = moveTo(h).map(([id, label]) => opt(inBudget ? `-:${id}` : id, label)).join('');
  return `<label class="sp-move"><span class="sr-only">Kategori</span><select data-private-label="${esc(x.key)}"><optgroup label="Budgetteret">${targets
    .map(([v, label]) => opt(`2a:${v}`, label))
    .join('')}</optgroup><optgroup label="Ikke budgetteret">${cats}${opt('oneoff', 'Engangsudgift')}</optgroup></select></label>`;
}

/**
 * The dropdown that moves a budget-account posting (card 1's 1A, Boligudgifter) to another post or
 * line of 1A, or to Engangsudgift (household.postMoves; as Boligudgifter's "Flyt til"). A part of a
 * cut posting moves the whole posting. The Madkonto (1B) has one post, so its postings get none.
 */
export function sharedMoveSelect(model, x) {
  if (x.section !== '1A') return '';
  const h = model.household || {};
  const key = x.parentKey || x.key;
  const current = (h.postMoves || {})[key] || '';
  const opts = moveOptions(model.sharedStructure.find((sec) => sec.id === '1A')).map((o) => `<option value="${esc(o.value)}"${o.value === current ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  return `<label class="hs-move"><span class="sr-only">Flyt ${esc(x.tekst || '')}</span><select data-housing-move="${esc(key)}"><option value=""${current ? '' : ' selected'}>${current ? 'Appens forslag' : 'Flyt til …'}</option>${opts}</select></label>`;
}

/** Each card's own budget form: card 1 the joint accounts, card 2 the private lines. */
const EDIT = {
  shared: { id: 'sharedBudgetEdit', keep: 'budget', note: 'Kr./md. og Jannes andel i %. En årlig regning: beløbet ÷ 12.' },
  private: { id: 'privateBudgetEdit', keep: 'budget-private', note: 'Kr./md. for Janne og Christian hver. En årlig regning: beløbet ÷ 12.' },
};

/** Small text under a card's table: when its budget lines were last saved, and which line. */
const editedNote = (test, prefix = '') => `<p class="sc-edited">${esc(prefix)}${esc(lastEditedText(lastEdited(budgetBook.rows, test)))}</p>`;
const isShared = (r) => r.konto !== 'private';
const isPrivate = (who) => (r) => r.konto === 'private' && (!who || r.ejer === who || r.ejer === 'Fælles');

/**
 * The id of one line in a Ret budget form ('shared' or 'private'), so Opgaver and Forslag can jump
 * to it: e.g. budget-private-transport-diesel. Letters and digits only, æøå kept as ae/oe/aa.
 */
export function budgetRowId(which, post, line = post) {
  const slug = (t) =>
    String(t || '')
      .toLowerCase()
      .replace(/æ/g, 'ae')
      .replace(/ø/g, 'oe')
      .replace(/å/g, 'aa')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '');
  return `budget-${which === 'private' ? 'private' : 'shared'}-${slug(post)}${line && line !== post ? `-${slug(line)}` : ''}`;
}

/**
 * Whether a line has a saved budget in force (a saved 0 included), for `who` or for anyone:
 * b is budgetByLine's entry, with the budget_linjer rows behind it (a Fælles row counts for both).
 */
const isSet = (b, who) => ((b && b.rows) || []).some((l) => !who || l.owner === who || l.owner === 'Fælles');

/** Ret budget: kr a month per line for Janne and Christian, saved as budget_linjer rows; one form per card. */
function budgetForm(model, which = 'shared') {
  const firstOfMonth = `${new Date().toISOString().slice(0, 7)}-01`;
  const fields = [];
  const groups = which === 'private' ? [[model.privateStructure, model.priv, 'private']] : [[model.sharedStructure, model.table, 'budget']];
  for (const [structure, table, fallbackAccount] of groups) {
    for (const section of structure) {
      const shared = section.account !== 'salary';
      fields.push(`<p class="esp-subhead">${esc(section.title)}</p>`);
      fields.push(
        shared
          ? '<div class="sc-form-head"><span></span><span>Kr./md.</span><span>Janne %</span><span></span></div>'
          : '<div class="sc-form-head"><span></span><span>Janne</span><span>Christian</span><span></span></div>'
      );
      for (const p of section.posts) {
        if (p.loan) continue;
        const lines = p.lines.length ? p.lines.map((l) => l.line) : [p.post];
        const post = table.sections.find((x) => x.id === section.id).posts.find((x) => x.post === p.post);
        // Private posts are paid from the salary accounts: konto 'private' in budget_linjer.
        const konto = section.account === 'salary' ? 'private' : section.account || fallbackAccount;
        for (const line of lines) {
          const row = post ? (p.lines.length ? post.lines.find((l) => l.label === line) : post) : null;
          // Lines added in the app can be deleted again (a 0 from this month; the history is kept).
          const isCustom = p.custom || p.lines.some((l) => l.line === line && l.custom);
          const del = isCustom
            ? `<button type="button" class="icon-btn danger sc-del" data-budget-delete="${esc(JSON.stringify([p.post, line === p.post ? p.post : line, konto]))}" aria-label="Slet ${esc(line)}">×</button>`
            : '';
          const b = row ? row.budget : { Janne: 0, Christian: 0 };
          const name = (who) => esc(JSON.stringify([p.post, line, who, p.category, konto]));
          const val = (v) => (v ? Math.round(v * 100) / 100 : '');
          const val0 = (v) => Math.round((Number(v) || 0) * 100) / 100;
          // A line without a budget is filled in with what it actually cost a month (marked), so
          // saving the form approves the actual figures; data-was stays empty so they are saved.
          const actualOf = (v) => Math.max(0, Math.round(Number(v) || 0));
          // ✓ saves this one line only; it is active while the line differs from the saved budget.
          const approve = (pending) =>
            `<button type="button" class="icon-btn sc-approve" data-budget-approve aria-label="Godkend ${esc(line)}"${pending ? '' : ' disabled'}>✓</button>`;
          if (shared) {
            // A joint line: the amount a month, and how much of it is Janne's (the rest Christian's).
            const total = (b.Janne || 0) + (b.Christian || 0);
            const pct = total ? Math.round(((b.Janne || 0) / total) * 1000) / 10 : 50;
            const set = isSet(b);
            const fromActual = !set && row && !p.loan ? actualOf(row.actual) : 0;
            fields.push(`<div class="sc-form-row" id="${budgetRowId(which, p.post, line)}" data-budget-row><span>${del}${esc(p.lines.length ? `${p.post}: ${line}` : p.post)}</span>
              <label><span class="sr-only">${esc(line)} kr. pr. måned</span><input name="${name('total')}" type="number" min="0" step="any" inputmode="decimal" placeholder="Kr." value="${set ? val0(total) : val(fromActual)}" data-was="${set ? val0(total) : ''}"${fromActual ? ' class="sc-suggest"' : ''} /></label>
              <label><span class="sr-only">${esc(line)} Jannes andel i procent</span><input name="${name('pct')}" type="number" min="0" max="100" step="any" inputmode="decimal" value="${pct}" data-was="${pct}" /></label>${approve(fromActual)}</div>`);
            continue;
          }
          // Per person: a saved figure (a saved 0 too) shows as typed; none is filled in with the
          // actual (marked); a post the employer pays for the person shows a marker, no input.
          const cell = (who) => {
            if (employerPaid(who, p.post)) return { html: `<span class="sc-employer" title="Betalt af arbejdsgiver">Arbejdsgiver</span>`, suggest: 0 };
            const saved = isSet(b, who);
            const a = !saved && row ? actualOf(row.actualBy && row.actualBy[who]) : 0;
            return {
              html: `<label><span class="sr-only">${esc(line)} ${who}</span><input name="${name(who)}" type="number" min="0" step="any" inputmode="decimal" placeholder="${who}" value="${saved ? val0(b[who]) : val(a)}" data-was="${saved ? val0(b[who]) : ''}"${a ? ' class="sc-suggest"' : ''} /></label>`,
              suggest: a,
            };
          };
          const j = cell('Janne');
          const c = cell('Christian');
          fields.push(`<div class="sc-form-row" id="${budgetRowId(which, p.post, line)}" data-budget-row><span>${del}${esc(p.lines.length ? `${p.post}: ${line}` : p.post)}</span>
            ${j.html}
            ${c.html}${approve(j.suggest || c.suggest)}</div>`);
        }
      }
    }
  }
  const e = EDIT[which];
  // "Gælder fra" sits at the top and the save button stays in view at the bottom of the screen
  // while the form is open, so a change can be saved without scrolling past every line.
  return `<details class="tx-detail sc-edit" id="${e.id}">
      <summary>Ret budget</summary>
      <form class="modal-form sc-form" data-shared-budget-form data-keep-input="${e.keep}">
        <div class="form-grid"><div class="form-field"><label>Gælder fra</label><input name="gaelder_fra" type="date" value="${firstOfMonth}" required /></div></div>
        <p class="mg-status-note">${esc(e.note)} <span class="sc-suggest-key">Kursiv</span> = faktisk. Tryk ✓ for at gemme en enkelt linje, eller gem alle ændringer nederst.</p>
        ${fields.join('')}
        <div class="modal-footer sc-save-bar"><button type="submit" class="btn btn-primary">Gem ændringer</button></div>
      </form>
      ${addForm(model, which)}
    </details>`;
}

/** Tilføj post: a new post or a new line in a post, with its amount and Janne's % (card 1) or whose it is (card 2). */
function addForm(model, which = 'shared') {
  const posts = (structure) => structure.flatMap((s) => s.posts.filter((p) => !p.loan).map((p) => p.post));
  const priv = which === 'private';
  const options = [...new Set(posts(priv ? model.privateStructure : model.sharedStructure))];
  const where = priv
    ? '<input type="hidden" name="konto" value="private" />'
    : `<div class="form-field"><label>Hvor</label><select name="konto">
          <option value="budget">Budgetkonto</option><option value="food">Madkonto</option>
        </select></div>`;
  // Card 2: a private line is one person's (Janne 100 %, Christian 0 %).
  const share = priv
    ? '<div class="form-field"><label>Hvem</label><select name="pct"><option value="100">Janne</option><option value="0">Christian</option></select></div>'
    : '<div class="form-field"><label>Janne %</label><input name="pct" type="number" min="0" max="100" step="any" inputmode="decimal" value="50" /></div>';
  const list = `sc-posts-${which}`;
  return `<form class="modal-form sc-add" data-budget-add data-keep-input="${priv ? 'budget-add-private' : 'budget-add'}">
      <p class="esp-subhead">Tilføj post</p>
      <div class="form-grid">
        ${where}
        <div class="form-field"><label>Post</label><input name="post" list="${list}" required placeholder="${priv ? 'fx Frisør eller Abonnementer' : 'fx Streaming eller Vinklub'}" /><datalist id="${list}">${options.map((x) => `<option value="${esc(x)}"></option>`).join('')}</datalist></div>
        <div class="form-field"><label>Linje (valgfri)</label><input name="linje" placeholder="fx Viaplay" /></div>
        <div class="form-field"><label>Kr. pr. måned</label><input name="beloeb" type="number" min="0" step="any" inputmode="decimal" required /></div>
        ${share}
      </div>
      <div class="modal-footer"><button type="submit" class="btn btn-primary">Tilføj</button></div>
    </form>`;
}

const span = (months) => (months.length ? `${monthDa(months[0])}${months.length > 1 ? `–${monthDa(months.at(-1))}` : ''}` : 'ingen hele måneder endnu');

/** A post's name, with its category icon in front when it has one (the unbudgeted categories of card 2). */
const postLabel = (p) => (p.icon ? `<span class="cat-name">${iconHtml(p.icon)}<span>${esc(p.label)}</span></span>` : esc(p.label));

const empty = (r) => !r.budget.total && Math.abs(r.actual) < 0.5;

/** 1A without its loan post: the figure the Overblik card shows as Fælles udgifter ekskl. ydelse. */
function exLoanRow(s, split) {
  const loan = s.posts.find((p) => p.loan);
  if (!loan) return '';
  const minus = (a, b) => ({ Janne: (a.Janne || 0) - (b.Janne || 0), Christian: (a.Christian || 0) - (b.Christian || 0), total: (a.total || 0) - (b.total || 0) });
  const r = { budget: minus(s.budget, loan.budget), actual: s.actual - loan.actual, diff: s.diff - loan.diff };
  return rowHtml('Fælles udgifter ekskl. ydelse', r, 'sc-subtotal', '', split);
}

/** The budget/actual/difference table for a set of sections (1 or 2). */
function budgetTable(table, totalLabel, { split = true, edit = null } = {}) {
  const body = table.sections
    .map(
      (s) => `
        <tr class="sc-section"><th scope="row" colspan="${split ? 6 : 4}">${esc(s.title)} <small>${esc(span(s.months))}</small></th></tr>
        ${s.posts
          // Posts and lines with neither a budget nor spending are left out.
          .map((p) => ({ ...p, lines: p.lines.filter((l) => !empty(l)) }))
          .filter((p) => p.loan || !empty(p))
          .map((p) => {
            // Every post with lines folds: its lines are hidden until the row is tapped.
            const folds = p.lines.length > 0;
            const key = `${s.id}:${p.post}`;
            const fold = folds ? ` data-sc-fold="${esc(key)}" aria-expanded="false" tabindex="0" role="button"` : '';
            // The loan's row points to its own page (Household spending → Lån), with the postings and edits.
            // Boligudgifter to its own page (Household spending → Boligudgifter).
            const toLoan = p.loan
              ? ' <button type="button" class="sc-link" data-subview="spending:mortgage" aria-label="Åbn realkreditlånet">Lån ›</button>'
              : p.post === HOUSING_POST
                ? ' <button type="button" class="sc-link" data-subview="spending:housing" aria-label="Åbn boligudgifterne">Se ›</button>'
                : '';
            const label = `${folds ? `<span class="sc-chevron" aria-hidden="true">▸</span>` : ''}${esc(p.label)}${toLoan}`;
            const lineCls = (tx) => (folds ? `sc-line${tx.cls} sc-folded" data-sc-part="${esc(key)}` : `sc-line${tx.cls}`);
            const cols = split ? 6 : 4;
            const own = folds || p.loan ? NO_TX : txFold(key, p, s, null, cols, 'tr', edit);
            return `${rowHtml(own.mark + label, p, `sc-post${p.lines.length ? '' : ' sc-single'}${folds ? ' sc-foldable' : own.cls}`, fold || own.fold, split)}${own.part}${p.lines
              .map((l) => {
                const tx = txFold(`${key}:${l.label}`, l, s, null, cols, 'tr', edit);
                return rowHtml(tx.mark + esc(l.label).replace('foreningsbidrag', 'forenings&shy;bidrag'), l, lineCls(tx), tx.fold, split) + tx.part;
              })
              .join('')}`;
          })
          .join('')}
        ${exLoanRow(s, split)}
        ${table.sections.length > 1 ? rowHtml(`I alt ${esc(s.title.toLowerCase())}`, s, 'sc-subtotal', '', split) : ''}`
    )
    .join('');
  return `<div class="table-wrap"><table class="tx-table sc-table">
      <thead>
        ${
          split
            ? `<tr><th></th><th class="num sc-group" colspan="3">Budget</th><th class="num">Faktisk</th><th class="num">Forskel</th></tr>
        <tr><th></th><th class="num">Janne</th><th class="num">Christian</th><th class="num">Total</th><th class="num">Total</th><th class="num">Total</th></tr>`
            : '<tr><th></th><th class="num">Budget</th><th class="num">Faktisk</th><th class="num">Forskel</th></tr>'
        }
      </thead>
      <tbody>
        ${body}
        ${rowHtml(totalLabel, table, 'sc-total', '', split)}
      </tbody>
    </table></div>`;
}

/**
 * Card 1 as a bar chart: one bar per post, faktisk kr a month, with a tick at the budget. A bar over
 * its budget is red; the figure on the right is faktisk with the difference (budget − faktisk) below.
 * One scale for the whole card so the posts compare; the total row has its own scale.
 */
// pick(row) gives { budget, actual } for the person shown (card 2) or the household (card 1).
const totalPick = (r) => ({ budget: r.budget.total || 0, actual: r.actual });

function budgetChart(table, totalLabel, pick = totalPick, totalRow = table, who = null, edit = null) {
  const none = (r) => {
    const { budget, actual } = pick(r);
    return !budget && Math.abs(actual) < 0.5;
  };
  const posts = table.sections.map((s) => ({ ...s, posts: s.posts.filter((p) => p.loan || !none(p)) }));
  const max = Math.max(1, ...posts.flatMap((s) => s.posts.flatMap((p) => Object.values(pick(p)))));
  const pct = (v, top) => `${Math.max(0, Math.min(100, (v / top) * 100)).toFixed(1)}%`;
  const topOf = (r) => Math.max(1, ...Object.values(pick(r)));
  // plain: a bar with no budget and no difference (2 Privatudgifter: Ikke budgetteret, I alt forbrug).
  const bar = (label, r, cls = '', top = max, plain = false, tx = NO_TX) => {
    const { actual } = pick(r);
    const budget = plain ? 0 : pick(r).budget;
    const d = budget - actual;
    const over = budget ? d <= -0.5 : false;
    const diff = plain ? '' : budget ? `<small class="so-diff ${d >= 0.5 ? 'pos' : over ? 'neg' : ''}">${d >= 0.5 ? '+' : ''}${kr(d)}</small>` : '<small>–</small>';
    return `<li class="sc-bar ${cls}${tx.cls}"${tx.fold}>
        <span class="sc-bar-label">${label}</span>
        <span class="sc-bar-track"><span class="sc-bar-fill${over ? ' over' : ''}" style="width:${pct(actual, top)}"></span>${budget ? `<span class="sc-bar-budget" style="left:${pct(budget, top)}"></span>` : ''}</span>
        <span class="sc-bar-num"><strong>${kr(actual)}</strong>${diff}</span>
      </li>${tx.part}`;
  };
  const totalTop = topOf(totalRow);
  return `<figure class="sc-chart">
      <ul class="mg-chart-legend"><li><i class="sc-key"></i>Faktisk</li><li><i class="sc-key-tick"></i>Budget</li><li class="sc-key-diff">± Forskel</li></ul>
      ${posts
        .map(
          (s) => `<p class="sc-chart-h">${esc(s.title)} <small>${esc(span(s.months))}</small>${s.unbudgeted ? ' <button type="button" class="sc-link" data-subview="spending:private" aria-label="Åbn privatudgifterne">Se ›</button>' : ''}</p>
        <ul class="sc-bars">${s.posts.map((p) => bar(postLabel(p), p, '', max, s.unbudgeted, p.loan ? undefined : txFold(`chart:${who || ''}:${s.id}:${p.post}`, p, s, who, 1, 'li', edit))).join('')}${table.sections.length > 1 ? bar(`I alt ${esc(s.title.toLowerCase())}`, s, 'sc-bar-sub', topOf(s), s.unbudgeted) : ''}</ul>`
        )
        .join('')}
      <ul class="sc-bars">${bar(esc(totalLabel), totalRow, 'sc-bar-total', totalTop, totalRow.plain)}</ul>
    </figure>`;
}

/** A small Total | Hver (Janne, Christian) table, e.g. Overførsel til or Rådighedsbeløb. */
function eachTable(title, rows, { cls = '', strong = [] } = {}) {
  const cell = (v) => `<td class="num">${kr(v)}</td>`;
  return `<div class="table-wrap"><table class="tx-table sc-table sc-each ${cls}">
      <thead>
        <tr><th scope="col">${esc(title)}</th><th class="num">Total</th><th class="num sc-group" colspan="2">Hver</th></tr>
        <tr><th></th><th></th><th class="num">Janne</th><th class="num">Christian</th></tr>
      </thead>
      <tbody>${rows
        .map((r) => `<tr class="${strong.includes(r.label) || r.kind === 'left' || r.kind === 'base' ? 'sc-total' : r.kind === 'diff' ? 'sc-subtotal' : 'sc-line'}"><th scope="row">${esc(r.label)}</th>${cell(r.total)}${cell(r.Janne)}${cell(r.Christian)}</tr>`)
        .join('')}</tbody>
    </table></div>`;
}

const PEOPLE = ['Janne', 'Christian'];
/** One person's budget and actual for a row. */
const personPick = (who) => (r) => ({ budget: (r.budget && r.budget[who]) || 0, actual: (r.actualBy && r.actualBy[who]) || 0 });
/** The private total row: budget and actual summed over the sections, per person. */
const personTotal = (priv) => ({
  budget: { Janne: priv.sections.reduce((t, s) => t + (s.budget.Janne || 0), 0), Christian: priv.sections.reduce((t, s) => t + (s.budget.Christian || 0), 0) },
  actualBy: { Janne: priv.sections.reduce((t, s) => t + (s.actualBy.Janne || 0), 0), Christian: priv.sections.reduce((t, s) => t + (s.actualBy.Christian || 0), 0) },
});

/**
 * One person's private table: their budget, what they spent and the difference, no totals across people.
 * With spending that has no budget line: the budgeted table ends with I alt budgetterede, then a second
 * table with only Faktisk (per category, I alt ikke budgetteret) and I alt forbrug = all spending.
 */
function personTable(priv, who, edit = null) {
  const pick = personPick(who);
  const row = (label, r, cls, attrs = '') => {
    const { budget, actual } = pick(r);
    return `<tr class="${cls}"${attrs}><th scope="row">${label}</th><td class="num">${budget ? kr(budget) : '–'}</td><td class="num">${kr(actual)}</td>${diffCell(budget - actual)}</tr>`;
  };
  const plainRow = (label, r, cls, attrs = '') => `<tr class="${cls}"${attrs}><th scope="row">${label}</th><td class="num">${kr(pick(r).actual)}</td></tr>`;
  const categoryRow = (s, p) => {
    const tx = txFold(`${who}:${s.id}:${p.post}`, p, s, who, 2, 'tr', edit);
    return plainRow(tx.mark + postLabel(p), p, `sc-post sc-single${tx.cls}`, tx.fold) + tx.part;
  };
  const none = (r) => {
    const { budget, actual } = pick(r);
    return !budget && Math.abs(actual) < 0.5;
  };
  const budgeted = priv.sections.filter((s) => !s.unbudgeted);
  const extra = priv.sections.filter((s) => s.unbudgeted);
  const total = personTotal({ sections: budgeted });
  const body = budgeted
    .map(
      (s) => `
        <tr class="sc-section"><th scope="row" colspan="4">${esc(s.title)} <small>${esc(span(s.months))}</small></th></tr>
        ${s.posts
          .map((p) => ({ ...p, lines: p.lines.filter((l) => !none(l)) }))
          .filter((p) => !none(p))
          .map((p) => {
            const folds = p.lines.length > 0;
            const key = `${who}:${s.id}:${p.post}`;
            const fold = folds ? ` data-sc-fold="${esc(key)}" aria-expanded="false" tabindex="0" role="button"` : '';
            // The loan's row points to its own page (Household spending → Lån), with the postings and edits.
            const toLoan = p.loan ? ' <button type="button" class="sc-link" data-subview="spending:mortgage" aria-label="Åbn realkreditlånet">Lån ›</button>' : '';
            const label = `${folds ? `<span class="sc-chevron" aria-hidden="true">▸</span>` : ''}${esc(p.label)}${toLoan}`;
            const lineCls = (tx) => (folds ? `sc-line${tx.cls} sc-folded" data-sc-part="${esc(key)}` : `sc-line${tx.cls}`);
            const own = folds || p.loan ? NO_TX : txFold(key, p, s, who, 4, 'tr', edit);
            return `${row(own.mark + label, p, `sc-post${folds ? ' sc-foldable' : ` sc-single${own.cls}`}`, fold || own.fold)}${own.part}${p.lines
              .map((l) => {
                const tx = txFold(`${key}:${l.label}`, l, s, who, 4, 'tr', edit);
                return row(tx.mark + esc(l.label), l, lineCls(tx), tx.fold) + tx.part;
              })
              .join('')}`;
          })
          .join('')}`
    )
    .join('');
  const first = `<div class="table-wrap"><table class="tx-table sc-table">
      <thead><tr><th></th><th class="num">Budget</th><th class="num">Faktisk</th><th class="num">Forskel</th></tr></thead>
      <tbody>
        ${body}
        ${row(extra.length ? 'I alt budgetteret forbrug' : `I alt ${esc(who)}`, total, 'sc-total')}
      </tbody>
    </table></div>`;
  if (!extra.length) return first;
  const all = personTotal(priv);
  const second = extra
    .map(
      (s) => `<div class="table-wrap"><table class="tx-table sc-table sc-plain">
      <thead><tr><th></th><th class="num">Faktisk</th></tr></thead>
      <tbody>
        <tr class="sc-section"><th scope="row" colspan="2">${esc(s.title)} <small>${esc(span(s.months))}</small> <button type="button" class="sc-link" data-subview="spending:private" aria-label="Åbn privatudgifterne">Se ›</button></th></tr>
        ${s.posts.filter((p) => !none(p)).sort((a, b) => pick(b).actual - pick(a).actual).map((p) => categoryRow(s, p)).join('')}
        ${plainRow(`I alt ${esc(s.title.toLowerCase())}`, s, 'sc-subtotal')}
        ${plainRow('I alt budgetteret forbrug', total, 'sc-post sc-single')}
        ${plainRow(`I alt forbrug ${esc(who)}`, all, 'sc-total')}
      </tbody>
    </table></div>`
    )
    .join('');
  return first + second;
}

/** Where one person's private figures come from: their own postings per post. */
function personLedger(priv, who) {
  return priv.sections
    .map((s) => s.posts.map((p) => postingsList({ ...p, postings: p.postings.filter((x) => x.owner === who) })).join(''))
    .join('');
}

/** Card 2's own person circles (Janne, Christian; no Both): state.privatePerson, card 2 only.
 * `attr` names the data attribute main.js listens to (the Forskudsopgørelse card uses its own). */
export function personStories(owner, attr = 'private-person') {
  const tones = ['#e9dccb', '#e4d3c6', '#dfe3d4'];
  const story = (value, label, initial, i) =>
    `<button type="button" class="story ${owner === value ? 'active' : ''}" data-${attr}="${value}" aria-pressed="${owner === value}">
        <span class="story-ring"><span class="story-avatar" style="--story-bg:${tones[i]}">${initial}</span></span>
        <span class="story-label">${label}</span>
      </button>`;
  return `<div class="pill-group story-group sc-people" role="group" aria-label="Person">${[story('Janne', 'Janne', 'J', 1), story('Christian', 'Christian', 'C', 2)].join('')}</div>`;
}

/** 2A Budgetterede, then what the person spent with no budget line (left out when there is none). */
function withUnbudgeted(model, who) {
  const u = model.unbudgeted;
  // Largest first for the person shown.
  // Each category with its icon (src/categoryIcons.js).
  const posts = u ? [...u.posts].sort((a, b) => b.actualBy[who] - a.actualBy[who]).map((p) => ({ ...p, icon: iconFor(model.household, p.category, p.label) })) : [];
  const extra = u && u.posts.some((p) => Math.abs(p.actualBy[who]) >= 0.5) ? [{ ...u, unbudgeted: true, posts }] : [];
  return { ...model.priv, sections: [...model.priv.sections, ...extra] };
}

/**
 * 2 Privatudgifter for one person, Janne or Christian (no Both: private money is one person's).
 * Shown as a table or a bar chart (state.privateView).
 */
function personPart(model, who, view = 'table') {
  const edit = (x) => privateSelect(model, x, false);
  const pick = personPick(who);
  const priv = withUnbudgeted(model, who);
  return `${model.noSalary.includes(who) ? `<p class="esp-notice">${esc(who)}s lønkonto er ikke uploadet endnu, så indkomst og privatudgifter mangler.</p>` : ''}
      ${view === 'chart' ? budgetChart(priv, priv.sections.length > model.priv.sections.length ? `I alt forbrug ${who}` : `I alt ${who}`, pick, { ...personTotal(priv), plain: priv.sections.length > model.priv.sections.length }, who, edit) : personTable(priv, who, edit)}
      ${editedNote(isPrivate(who))}`;
}

/** Card 2 Privatudgifter: on the Household spending main page and at the top of the Privatudgifter page. */
function privateCard(state, privModel, who) {
  return `<section class="card sc-card" id="sc-private">
      ${cardHead('2 Privatudgifter', 'privateView', viewOf(state, 'privateView'))}
      <p class="card-subtitle">Kr./md.</p>
      ${personStories(who)}
      <div class="sc-toolbar">
        ${periodPick('privatePeriod', privModel.period)}
        <button type="button" class="btn btn-secondary btn-sm sc-edit-btn" data-shared-edit="privateBudgetEdit" aria-label="Ret budget">✎ Budget</button>
      </div>
      ${personPart(privModel, who, viewOf(state, 'privateView'))}
      ${budgetForm(privModel, 'private')}
    </section>`;
}

export function sharedCostsCard(state) {
  if (!bankBook.ready) return '';
  const model = sharedCostsModel(state);
  const { table, period, months } = model;
  const privModel = sharedCostsModel(state, undefined, 'privatePeriod');
  // Period dropdown per card: each sets only its own card's period.
  const periodTabs = periodPick;
  // Cards 1 and 2 shown as the table or as a bar chart (state.sharedView, state.privateView).
  const view = viewOf(state, 'sharedView');
  // Each posting in a row's deep dive can be moved (1A: household.postMoves), as on Boligudgifter.
  const edit = (x) => sharedMoveSelect(model, x);
  const who = PEOPLE.includes(state.privatePerson) ? state.privatePerson : 'Janne';
  const missing = Object.entries({ '1A': 'budgetkontoen', '1B': 'madkontoen' }).filter(([id]) => !(months[id] || []).length);
  const transfers = transfersTo(table).map((t) => ({ label: t.label, Janne: t.Janne, Christian: t.Christian, total: t.total }));
  return `
    <section class="card sc-card" id="sc-shared">
      ${cardHead('1 Fælles udgifter', 'sharedView', view)}
      <p class="card-subtitle">Kr./md.</p>
      <div class="sc-toolbar">
        ${periodTabs('sharedPeriod', period)}
        <button type="button" class="btn btn-secondary btn-sm sc-edit-btn" data-shared-edit="sharedBudgetEdit" aria-label="Ret budget">✎ Budget</button>
      </div>
      ${budgetBook.ready ? '' : '<p class="esp-notice">Budgettet mangler: tabellen budget_linjer er ikke oprettet endnu.</p>'}
      ${missing.length ? `<p class="esp-notice">Ingen hele måneder fra ${missing.map(([, n]) => n).join(' og ')} endnu: upload kontoen under "Jyske Bank: posteringer" og vælg den under "Our bank accounts".</p>` : ''}
      ${view === 'chart' ? budgetChart(table, 'I alt fælles', totalPick, table, null, edit) : budgetTable(table, 'I alt fælles', { split: false, edit })}
      ${editedNote(isShared)}
      ${table.strayLines.length ? `<p class="esp-notice">Budgetlinjer, som tabellen ikke har en plads til, tæller under ${esc(OTHER_POST)}: ${esc(table.strayLines.join(', '))}. Skriv dem ind på den rigtige linje under "Ret budget" og sæt den gamle til 0.</p>` : ''}
      ${eachTable('Overførsel til', transfers)}

      ${budgetForm(model)}
    </section>

    ${privateCard(state, privModel, who)}`;
}

/**
 * Household spending → Posteringer: where the figures of cards 1 and 2 come from, every posting per
 * post (newest first), with its own period dropdown (state.postingsPeriod) and, for the private
 * postings, the same Janne/Christian circles as card 2 (state.privatePerson).
 */
export function postingsPageHtml(state) {
  if (!bankBook.ready) return '<section class="card"><h2 class="card-title">Posteringer</h2><p class="esp-empty">Bankens posteringer kan ikke læses endnu.</p></section>';
  const model = sharedCostsModel(state, undefined, 'postingsPeriod');
  const who = PEOPLE.includes(state.privatePerson) ? state.privatePerson : 'Janne';
  const shared = model.table.sections
    .map((s) => {
      const list = s.posts.map(postingsList).join('');
      return list ? `<p class="esp-subhead">${esc(s.title)} <small>${esc(span(s.months))}</small></p>${list}` : '';
    })
    .join('');
  return `<section class="card sc-card">
      <h2 class="card-title">Fælles udgifter</h2>
      <div class="sc-toolbar">${periodPick('postingsPeriod', model.period)}</div>
      ${shared || '<p class="esp-empty">Ingen posteringer.</p>'}
    </section>
    <section class="card sc-card">
      <h2 class="card-title">Privatudgifter</h2>
      ${personStories(who)}
      ${personLedger(withUnbudgeted(model, who), who) || '<p class="esp-empty">Ingen posteringer.</p>'}
    </section>`;
}

/** Danish labels for the category picker on the Privatudgifter page (spending categories plus not-spending). */
/** Where a private posting can be moved: every spending category (the household's own included), then the ones that are not spending. */
const moveTo = (h) => [...Object.entries(categoryLabels(h)), ['transfer', 'Overførsel (ikke forbrug)'], ['income', 'Indkomst'], ['invest', 'Investeret / opsparet']];

/**
 * Household spending → Privatudgifter: the deep dive of card 2's Ikke budgetteret for the person picked.
 * Per category (largest first) kr a month and its postings, newest first; each posting can be moved to
 * another category (household.bankOverrides, as on the Spending overview) or marked as a one-off
 * (household.privateOneOffs), both from one dropdown,, which leaves the monthly figures of cards 2 and 3 and is listed below.
 * Period: card 2's own (state.privatePeriod).
 */
/**
 * Kategorier: every spending category, each renamed in place (✓) or deleted (×; the locked ones
 * cannot be); deleted built-in ones can be brought back (↺); a new one added at the bottom.
 */
function categoryForm(h) {
  const labels = categoryLabels(h);
  const own = new Set(customCategories(h).map((c) => c.id));
  const hidden = hiddenCategories(h);
  // The icon in front is a native select laid over it (household.categoryIcons).
  const pick = (id, label) => {
    const current = iconFor(h, id, label);
    return `<label class="cat-pick">${iconHtml(current)}<span class="sr-only">Ikon for ${esc(label)}</span><select data-category-icon="${esc(id)}">${ICON_CHOICES.map(
      ([name, text]) => `<option value="${name}"${name === current ? ' selected' : ''}>${esc(text)}</option>`
    ).join('')}</select></label>`;
  };
  const row = ([id, label]) => `<li><form class="pv-cat-edit" data-private-category-rename="${esc(id)}">
      ${pick(id, label)}
      <label><span class="sr-only">Navn</span><input type="text" name="label" value="${esc(label)}" maxlength="40" required></label>
      <button type="submit" class="icon-btn" aria-label="Gem ${esc(label)}">✓</button>
      ${LOCKED_CATEGORIES.includes(id) ? '' : `<button type="button" class="icon-btn danger" data-private-category-remove="${esc(id)}" aria-label="Slet ${esc(label)}">×</button>`}
    </form></li>`;
  return `<details class="tx-detail pv-cat" id="privateCategories"><summary><span>Kategorier</span><span class="pv-sum"><small>${Object.keys(labels).length}</small></span></summary>
    <ul class="esp-activity pv-cat-list">${Object.entries(labels).map(row).join('')}</ul>
    ${hidden.length ? `<ul class="esp-activity">${hidden
      .map((id) => `<li><div><span class="cat-name">${iconHtml(iconFor(h, id))}<span>${esc(CATEGORY_DA[id])}</span></span></div><button type="button" class="icon-btn" data-private-category-restore="${esc(id)}" aria-label="Gendan ${esc(CATEGORY_DA[id])}">↺</button></li>`)
      .join('')}</ul>` : ''}
    <form class="esp-form ip-inline-form" data-private-category>
      <label>Ny kategori<input type="text" name="label" placeholder="Fx Børn" maxlength="40" required></label>
      <button type="submit" class="btn btn-primary btn-sm">Tilføj</button>
    </form></details>`;
}

export function privatePageHtml(state) {
  if (!bankBook.ready) return '<section class="card"><h2 class="card-title">Privatudgifter</h2><p class="esp-empty">Bankens posteringer kan ikke læses endnu.</p></section>';
  const model = sharedCostsModel(state, undefined, 'privatePeriod');
  const who = PEOPLE.includes(state.privatePerson) ? state.privatePerson : 'Janne';
  const months = model.privMonths;
  const inPeriod = (x) => months.includes(String(x.dato).slice(0, 7));
  const daDate = (d) => `${Number(d.slice(8, 10))}. ${MONTHS_DA[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
  const amount = (v) => {
    const n = Number(v) || 0;
    return (n < 0 ? '−' : '+') + Math.abs(n).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  };
  // One dropdown per posting: its category, or Engangsudgift (household.privateOneOffs).
  const h = state.household || {};
  // Budgeted lines first ('2a:post|line'), then the categories; on a budgeted posting a category is
  // sent as '-:category', so it leaves 2A (household.privateMoves '-'). See store.applyPostingChoices.
  const targets = privateTargets(model.privateStructure[0]);
  const select = (x, oneOff) => privateSelect(model, x, oneOff);
  // A holiday posting is half each (shareJointCategories): ½ of the whole amount and who paid it.
  const shared = (x) => (x.paidBy ? ` · ½ af ${amount(x.whole)} · betalt af ${x.paidBy}` : '');
  const item = (x, oneOff) => `<li class="hs-post"><div><strong>${esc(x.tekst || '–')}</strong><span>${esc(daDate(String(x.dato)) + shared(x))}</span></div>
      <div class="esp-activity-right"><strong>${amount(x.beloeb)}</strong></div>
      <div class="pv-actions">${select(x, oneOff)}</div></li>`;
  const u = model.unbudgeted;
  const cats = u.posts
    .map((p) => ({ ...p, mine: p.postings.filter((x) => x.owner === who && inPeriod(x)).sort((a, b) => String(b.dato).localeCompare(String(a.dato))) }))
    .filter((p) => p.mine.length || Math.abs(p.actualBy[who]) >= 0.5)
    .sort((a, b) => b.actualBy[who] - a.actualBy[who]);
  const total = cats.reduce((t, p) => t + p.actualBy[who], 0);
  const block = (p) => `<details class="tx-detail pv-cat" id="pvcat-${esc(p.category)}"><summary><span class="cat-name">${iconHtml(iconFor(h, p.category, p.label))}<span>${esc(p.label)}</span></span><span class="pv-sum">${kr(p.actualBy[who])} <small>${p.mine.length}</small></span></summary>
      ${monthBars(spendByMonth(p.mine, months))}<ul class="esp-activity">${p.mine.map((x) => item(x, false)).join('')}</ul></details>`;
  // Budgeted (2A) postings per post, so one put there by hand (or by the text rules) can be moved again.
  const budgetPosts = model.privateStructure[0].posts
    .map((p) => ({ post: p.post, mine: model.budgeted.filter((x) => x.place.post === p.post && x.owner === who && inPeriod(x)).sort((a, b) => String(b.dato).localeCompare(String(a.dato))) }))
    .filter((p) => p.mine.length);
  // The person's budget for a 2A post, kr a month: the dashed line on its chart.
  const budgetOf = (post) => {
    const row = model.priv.sections.flatMap((x) => x.posts).find((x) => x.post === post);
    return (row && row.budget && row.budget[who]) || 0;
  };
  const budgetBlock = (p) => `<details class="tx-detail pv-cat" id="pvbud-${esc(p.post.replace(/[^\wæøå]+/gi, '-'))}"><summary><span>${esc(p.post)}</span><span class="pv-sum">${amount(p.mine.reduce((t, x) => t + Number(x.beloeb), 0))} <small>${p.mine.length}</small></span></summary>
      ${monthBars(spendByMonth(p.mine, months), { budget: budgetOf(p.post) })}<ul class="esp-activity">${p.mine.map((x) => item(x, false)).join('')}</ul></details>`;
  const oneOffs = model.privateOneOffs.filter((x) => x.owner === who).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const oneOffSum = oneOffs.reduce((t, x) => t + Number(x.beloeb), 0);
  // Money in on the person's salary account (counted as income): a refund, e.g. from the employer for
  // work expenses, moved to a spending category nets that category's spending instead of being income.
  const paidIn = model.items
    .filter((x) => x.owner === who && x.account.role === 'salary' && x.category === 'income' && inPeriod(x))
    .sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  // Card 2 itself first (its circles and period also set the cards below).
  return `${privateCard(state, model, who)}
    <section class="card sc-card" id="privateBudgeted">
      <h2 class="card-title">Budgetteret forbrug: posteringer</h2>
      <p class="card-subtitle">Kr. · ${esc(who)} · ${esc(span(months))}</p>
      ${budgetPosts.length ? budgetPosts.map(budgetBlock).join('') : '<p class="esp-empty">Ingen posteringer.</p>'}
    </section>
    <section class="card sc-card">
      <h2 class="card-title">Ikke-budgetteret forbrug: posteringer</h2>
      <p class="card-subtitle">Kr./md. · ${esc(who)} · ${esc(span(months))}</p>
      ${cats.length ? cats.map(block).join('') : '<p class="esp-empty">Ingen posteringer.</p>'}
      <div class="table-wrap"><table class="tx-table sc-table"><tbody>${`<tr class="sc-total"><th scope="row">I alt ikke-budgetteret forbrug</th><td class="num">${kr(total)}</td></tr>`}</tbody></table></div>
      ${categoryForm(h)}
    </section>
    <section class="card sc-card" id="privatePaidIn">
      <h2 class="card-title">Indbetalinger</h2>
      <p class="card-subtitle">Kr. · ${esc(who)} · ${esc(span(months))}</p>
      ${paidIn.length ? `<details class="tx-detail pv-cat" id="pvcat-income"><summary><span class="cat-name">${iconHtml(iconFor(h, 'income'))}<span>Indkomst</span></span><span class="pv-sum">${amount(paidIn.reduce((t, x) => t + Number(x.beloeb), 0))} <small>${paidIn.length}</small></span></summary>
        <ul class="esp-activity">${paidIn.map((x) => item(x, false)).join('')}</ul></details>` : '<p class="esp-empty">Ingen.</p>'}
    </section>
    <section class="card sc-card">
      <h2 class="card-title">Engangsudgifter</h2>
      <p class="card-subtitle">Kr. · ${esc(who)}</p>
      ${oneOffs.length ? `<details class="tx-detail pv-cat" id="pvOneOffs"><summary><span>Posteringer</span><span class="pv-sum">${amount(oneOffSum)} <small>${oneOffs.length}</small></span></summary><ul class="esp-activity">${oneOffs.map((x) => item(x, true)).join('')}</ul></details>
      <div class="table-wrap"><table class="tx-table sc-table"><tbody><tr class="sc-total"><th scope="row">I alt</th><td class="num">${amount(oneOffSum)}</td></tr></tbody></table></div>` : '<p class="esp-empty">Ingen.</p>'}
    </section>`;
}

/**
 * What the løn as paid already holds, kr a month, per person, for the year the coming 12 months
 * mostly fall in: the rentefradrag (mortgageDeductionYear ÷ 12) and the grundskyld and
 * ejendomsværdiskat collected through the forskudsopgørelse (ejendomsskatForOwner, wages ÷ 12).
 */
function inWage(today) {
  const d = new Date(`${today}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 6);
  const year = d.getUTCFullYear();
  const ded = loanBook.ready ? mortgageDeductionYear(year, tradeBook.taxRates, loanBook.loans) : null;
  const pick = (f) => ({ Janne: f('Janne'), Christian: f('Christian') });
  return {
    year,
    deduction: pick((o) => ((ded && ded.people.find((p) => p.owner === o)) || { total: 0 }).total / 12),
    propertyTax: pick((o) => ((loanBook.propertyTax && ejendomsskatForOwner(loanBook.propertyTax, year, o)) || { wages: 0 }).wages / 12),
  };
}

/**
 * The monthly buys from Investments → Plan (investPlan.people[p].monthly), kr a month per person,
 * averaged over the coming 12 months (from next month): a person with a startMonth counts only
 * from that month.
 */
export function planInvest(investPlan, today) {
  const people = normalizeInvestPlan(investPlan || {}).people || {};
  let [y, m] = today.slice(0, 7).split('-').map(Number);
  const months = Array.from({ length: 12 }, () => {
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
    return `${y}-${String(m).padStart(2, '0')}`;
  });
  const avg = (o) => {
    const p = people[o];
    if (!p) return 0;
    const n = months.filter((ym) => !p.startMonth || ym >= p.startMonth).length;
    return ((Number(p.monthly) || 0) * n) / 12;
  };
  return { Janne: avg('Janne'), Christian: avg('Christian') };
}

/**
 * Where a figure on Overblik or Overførsler leads (by overviewRows id): the data attributes of the
 * tab handler in main.js (tab, page, spot to jump to). Subtotals have none.
 */
const OVERVIEW_TARGETS = {
  income: ['spending', 'private', 'privatePaidIn'],
  wageDeduction: ['tax', '', 'taxMortgage'],
  wagePropertyTax: ['tax', '', 'taxEjendomsskat'],
  wageWithDemant: ['investments', 'equateplus'],
  demantBack: ['investments', 'equateplus'],
  loan: ['spending', 'mortgage'],
  shared: ['spending', 'overview', 'sc-shared'],
  food: ['spending', 'overview', 'sc-shared'],
  privateFixed: ['spending', 'private'],
  invest: ['investments', 'plan'],
  demant: ['investments', 'equateplus'],
  demantShare: ['investments', 'equateplus'],
  loanRepay: ['spending', 'mortgage', 'familyLoan'],
  budgetTransfer: ['spending', 'overview', 'sc-shared'],
  foodTransfer: ['spending', 'overview', 'sc-shared'],
  personTransfer: ['overview', '', 'overviewEdit'],
  personTransferDemant: ['investments', 'equateplus'],
  personTransferLoan: ['spending', 'mortgage', 'familyLoan'],
};

export function overviewTarget(id) {
  const t = OVERVIEW_TARGETS[id];
  if (!t) return '';
  const [tab, view, goto] = t;
  const page = view ? ` data-${tab === 'spending' ? 'spending' : 'investments'}-view="${view}"` : '';
  return `data-tab="${tab}"${page}${goto ? ` data-goto="${goto}"` : ''}`;
}

/**
 * Overblik, on the Overview tab: the coming 12 months on average, kr a month (overviewRows): the
 * budget in force, the loan's plan averaged over the next 12 months, the løn as typed in on the card
 * (household.overviewWage) or else the average of the last 12 whole months paid into the salary
 * accounts, and the monthly buys from Investments → Plan (planInvest). › opens the Household
 * spending page that holds the figures.
 */
export function overviewCard(state) {
  if (!bankBook.ready) return '';
  // No period key of its own: the model's default, the last 12 whole months, gives the actual løn.
  const model = sharedCostsModel(state, undefined, 'overviewNoPeriod');
  const h = state.household || {};
  const invest = planInvest(state.investPlan, model.today);
  const typed = h.overviewWage || {};
  const wage = { Janne: typed.Janne || model.income.Janne, Christian: typed.Christian || model.income.Christian };
  const year = loanParts(model.loans, model.today, 12);
  // Janne's Demant purchase this month: salary × contribution %, rounded to whole kroner, net of salary tax.
  const plan = normalizeEmployeePlan(state.employeePlan).settings;
  const demantGross = Math.round((Number(plan.grossMonthlySalary) || 0) * (Number(plan.contributionPct) || 0) / 100);
  const demantNet = demantGross ? getNetCost(demantGross, plan.salaryMarginalTaxPct) : 0;
  const loanRepay = h.overviewLoan ?? DEFAULT_LOAN_REPAY;
  // Afdrag på Christians lån: Jannes lån til Christian's payments over the next 12 months on average,
  // like the mortgage (the loan ends within the year, so less than the monthly amount; 0 once paid off).
  const repayNext12 = familyLoanFor(state, model.today, DEFAULT_LOAN_REPAY).monthlyNext12;
  const rows = overviewRows({ shared: model.table, priv: model.priv, income: wage, invest, loanYear: year, demantNet, inWage: inWage(model.today), loanRepay: repayNext12 });
  // add: added to the løn (Demant, already out of Janne's løn): signed, blank for 0.
  const signed = (v, kind) => (kind === 'add' && Math.abs(v) < 0.5 ? '' : (kind === 'move' || kind === 'note' || kind === 'add') && v >= 0.5 ? `+${kr(v)}` : kr(v));
  // The card sits on the Overview tab; › opens the Household spending page that holds the figures.
  // r.link: a Household spending page, or 'investments:plan' for Investments → Plan.
  const target = (l) => (l.startsWith('investments:') ? `data-tab="investments" data-investments-view="${esc(l.split(':')[1])}"` : `data-tab="spending" data-spending-view="${esc(l)}"`);
  const link = (r) => (r.link ? ` <button type="button" class="sc-link" ${target(r.link)} aria-label="Se ${esc(r.label)}">›</button>` : '');
  const cls = { income: 'sc-post sc-single', cost: 'sc-line', sum: 'sc-total', move: 'sc-line sc-move', sub: 'sc-subtotal', info: 'sc-subtotal', note: 'sc-line sc-move sc-note', add: 'sc-line' };
  const mark = (r) => (r.id === 'income' && (typed.Janne || typed.Christian) ? ' ✎' : '');
  // Løn efter skat folds (Janne, 2026-12-11): the rows under it (heraf rentefradrag, heraf ejendomsskat,
  // Aktier Demant trukket i løn) are hidden until it is tapped; the same toggle as card 1's posts (main.js).
  const UNDER_WAGE = ['wageDeduction', 'wagePropertyTax'];
  // Løn inkl. Demant folds over its one part, Demant trukket i løn.
  const UNDER_DEMANT = ['demantBack'];
  // Christian → Janne folds the same way, over its heraf Demant and heraf udligning rows.
  const UNDER_TRANSFER = ['personTransferDemant', 'personTransferLoan'];
  const FOLDS = { income: ['ov:income', UNDER_WAGE], wageWithDemant: ['ov:demant', UNDER_DEMANT], personTransfer: ['ov:transfer', UNDER_TRANSFER] };
  const has = (ids) => rows.some((r) => ids.includes(r.id));
  const folds = (r) => FOLDS[r.id] && has(FOLDS[r.id][1]);
  const partOf = (r) => Object.values(FOLDS).find(([, ids]) => ids.includes(r.id));
  const rowCls = (r) => `${cls[r.kind]}${folds(r) ? ' sc-foldable' : ''}${partOf(r) ? ' sc-folded' : ''}`;
  const foldAttr = (r) => (folds(r) ? ` data-sc-fold="${FOLDS[r.id][0]}" aria-expanded="false" tabindex="0" role="button"` : partOf(r) ? ` data-sc-part="${partOf(r)[0]}"` : '');
  const chevron = (r) => (folds(r) ? '<span class="sc-chevron" aria-hidden="true">▸</span>' : '');
  // Overførsler is its own card under Overblik (Janne, 2026-12-11): the transfers to the two joint
  // accounts, their total, then the money from Christian to Janne.
  const TRANSFER_IDS = ['budgetTransfer', 'foodTransfer', 'transfers', 'personTransfer', ...UNDER_TRANSFER];
  const transferRows = ['budgetTransfer', 'foodTransfer', 'transfers'].map((id) => rows.find((r) => r.id === id)).filter(Boolean)
    .map((r) => (r.id === 'transfers' ? { ...r, label: 'I alt til konti' } : r))
    .concat(rows.filter((r) => r.id === 'personTransfer' || UNDER_TRANSFER.includes(r.id)));
  // Each figure opens its deep dive with the column's person picked (Christian, 2026-12-12): data-person
  // sets the person filter (Total = both) and Privatudgifter's circles; data-goto jumps to the spot.
  const rowHtmlOv = (r) => {
    const to = overviewTarget(r.id);
    const cell = (v, p) => (to && v !== '' ? `<button type="button" class="ov-num" ${to} data-person="${p}">${v}</button>` : v);
    return `<tr class="${rowCls(r)}"${foldAttr(r)}><th scope="row">${chevron(r)}${esc(r.label)}${mark(r)}${link(r)}</th>
        <td class="num">${r.kind === 'move' ? '' : cell(signed(r.total, r.kind), 'Total')}</td><td class="num">${cell(signed(r.Janne, r.kind), 'Janne')}</td><td class="num">${cell(signed(r.Christian, r.kind), 'Christian')}</td></tr>`;
  };
  const transfersBody = transferRows.map(rowHtmlOv).join('');
  const body = rows
    .filter((r) => !TRANSFER_IDS.includes(r.id))
    .map(rowHtmlOv)
    .join('');
  const field = (name, p, value, placeholder) =>
    `<div class="form-field"><label>${p}</label><input name="${name}${p}" type="number" min="0" step="any" inputmode="decimal" placeholder="${placeholder}" value="${value ? Math.round(value) : ''}" /></div>`;
  const form = `<details class="tx-detail sc-edit" id="overviewEdit"><summary>Ret løn og lån</summary>
      <form class="modal-form" data-overview-edit>
        <p class="esp-subhead">Udbetalt løn</p>
        <div class="form-grid">${['Janne', 'Christian'].map((p) => field('wage', p, typed[p], kr(model.income[p]))).join('')}</div>
        <p class="esp-subhead">Afdrag på Christians lån</p>
        <div class="form-grid"><div class="form-field"><label>Kr./md.</label><input name="loanRepay" type="number" min="0" step="1" inputmode="numeric" value="${Math.round(loanRepay)}" /></div></div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem</button></div>
      </form></details>`;
  return `<section class="card sc-card" id="sc-overview">
      <h2 class="card-title">Overblik</h2>
      <p class="card-subtitle">Kr./md. · gennemsnit næste 12 mdr.</p>
      <div class="table-wrap"><table class="tx-table sc-table sc-each">
        <thead><tr><th></th><th class="num">Total</th><th class="num">Janne</th><th class="num">Christian</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
      ${form}
    </section>
    <section class="card sc-card" id="sc-transfers">
      <h2 class="card-title">Overførsler</h2>
      <p class="card-subtitle">Kr./md.</p>
      <div class="table-wrap"><table class="tx-table sc-table sc-each">
        <thead><tr><th></th><th class="num">Total</th><th class="num">Janne</th><th class="num">Christian</th></tr></thead>
        <tbody>${transfersBody}</tbody>
      </table></div>
    </section>`;
}

/**
 * Opgaver, on the Overview tab under Overblik: what needs action now, each with a link to where it
 * is done, in four groups (TASK_GROUPS). Hidden when there is nothing.
 * Investeringer: a Demant purchase to approve, this month's plan trades not ticked off yet.
 * Uploads: the monthly bank upload, loan payments not registered.
 * Budgetkorrektioner: budget lines with spending but no budget, a person without a salary account.
 * Forslag: the weekly review's open suggestions (table forslag, src/suggestions.js), ✓ / ×.
 */
export const TASK_GROUPS = [
  { id: 'invest', label: 'Investeringer' },
  { id: 'upload', label: 'Uploads' },
  { id: 'budget', label: 'Budgetkorrektioner' },
  { id: 'rental', label: 'Udlejning' },
  { id: 'forslag', label: 'Forslag' },
];

export function overviewTasks(state, today = new Date().toISOString().slice(0, 10)) {
  // Each task: its group, what to do (label), where it is done (where), and the element to jump to
  // (goto), which the page opens, scrolls to and highlights.
  const out = [];
  const spend = (view) => `data-tab="spending" data-spending-view="${view}"`;
  const pending = ((state.employeePlan && state.employeePlan.pending) || []).length;
  if (pending) out.push({ id: 'demant', group: 'invest', label: `Godkend ${pending} Demant-køb`, where: 'Investments › EquatePlus', target: 'data-tab="investments" data-investments-view="equateplus"', goto: 'espPending' });
  const trades = openPlanTrades(state, today);
  if (trades) out.push({ id: 'plan', group: 'invest', label: `Udfør ${trades} ${trades === 1 ? 'handel' : 'handler'} i ${MONTH_NAMES[Number(today.slice(5, 7)) - 1]}`, where: 'Investments › Plan', target: 'data-tab="investments" data-investments-view="plan"', goto: 'planMonth' });
  // Q4U: the next trade date's papers and dollars until the first purchase is typed in; then each quarter's report.
  const qube = qubeBook(state.household);
  const dates = nextFundDate(today);
  const dm = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
  if (state.investPlan && !qube.purchases.length && dates) out.push({ id: 'q4u', group: 'invest', label: `Q4U: dokumenter senest ${dm(dates.documents)}, USD hos Citco senest ${dm(dates.money)}`, where: 'Investments › Plan', target: 'data-tab="investments" data-investments-view="plan"', goto: 'planFund' });
  // Only when it is time: from March the year after the purchase (Janne, 2026-12-27).
  const skat = qubeToReport(qube, today);
  if (skat) out.push({ id: 'q4u-skat', group: 'invest', label: `Oplys Qube-købet i ${skat.year} til Skat senest ${dm(skat.deadline)}`, where: 'TastSelv · Christian', target: 'data-tab="investments" data-investments-view="qube"', goto: 'qubeSkat', overdue: today > skat.deadline });
  const report = qubeReportDue(qube, today);
  if (report) out.push({ id: 'q4u-report', group: 'upload', label: `Indtast Q4U-kvartalsrapport pr. ${dm(report)}.${report.slice(0, 4)}`, where: 'Investments › Qube', target: 'data-tab="investments" data-investments-view="qube"', goto: 'qubeReport' });
  if (bankBook.ready) {
    const due = uploadDue(bankBook.covered, today);
    if (due) {
      const [y, m, d] = due.until.split('-');
      out.push({ id: 'bank', group: 'upload', label: `Upload Jyske-eksport til og med ${Number(d)}.${Number(m)}.${y}`, where: 'Household spending › Jyske Bank: posteringer', target: spend('overview'), goto: 'bankUpload' });
    }
  }
  const unmatched = (loanBook.unmatched || []).length;
  if (unmatched) out.push({ id: 'loan', group: 'upload', label: `Registrér ${unmatched} lånebetaling${unmatched === 1 ? '' : 'er'}`, where: 'Lån › Faktiske posteringer', target: spend('mortgage'), goto: 'loanUnregistered' });
  if (bankBook.ready) {
    const model = sharedCostsModel(state, undefined, 'overviewNoPeriod');
    const open = [];
    for (const sec of model.table.sections || []) {
      for (const p of sec.posts || []) {
        if (p.loan) continue;
        const rows = p.lines && p.lines.length ? p.lines : [p];
        rows.filter((r) => !(r.budget && r.budget.total) && !isSet(r.budget) && Number(r.actual) >= 1).forEach((r) => open.push({ label: rows === p.lines ? `${p.label || p.post}: ${r.label}` : p.label || p.post, id: budgetRowId('shared', p.post, p.lines && p.lines.length ? r.label : p.post) }));
      }
    }
    // Jumps to the first such line in the form (the form itself when the line has no row there).
    if (open.length) out.push({ id: 'budget', group: 'budget', label: `Sæt budget: ${open.slice(0, 3).map((o) => o.label).join(', ')}${open.length > 3 ? ` +${open.length - 3}` : ''}`, where: 'Fælles udgifter › Ret budget', target: spend('overview'), goto: open[0].id });
    if (model.noSalary && model.noSalary.length) out.push({ id: 'salary', group: 'budget', label: `Markér lønkonto: ${model.noSalary.join(', ')}`, where: 'Household spending › Our bank accounts', target: spend('overview'), goto: 'bankAccounts' });
  }
  // The rentals' yearly jobs: NPI regulation, heat/water settlement, the loans' year-end statements.
  for (const t of rentalJobs(rentalBook, loanBook.rentalLoans || [], today).tasks) out.push({ ...t, group: 'rental' });
  for (const f of suggestionBook.rows || []) {
    // No ≈ in the app (Christian, 2026-12-12), also in suggestions written before.
    const where = [f.detalje && String(f.detalje).replace(/≈\s*/g, ''), sideLabel(f.side)].filter(Boolean).join(' · ');
    out.push({ id: `forslag-${f.id}`, group: 'forslag', forslag: f.id, label: f.titel, where, target: sideTarget(f.side), goto: f.goto || '' });
  }
  return out;
}

const MONTH_NAMES = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];

/** This month's trades on Investments → Plan not ticked off yet (0 without a plan). */
function openPlanTrades(state, today) {
  if (!state.investPlan || !(state.holdings || []).length) return 0;
  try {
    const { trades, done } = planForMonth(state, new Date(`${today}T12:00:00`));
    return trades.filter((t) => !done.has(t.id)).length;
  } catch {
    return 0;
  }
}

export function tasksCard(state) {
  const tasks = overviewTasks(state);
  if (!tasks.length) return '';
  const row = (t) => {
    const go = `<button type="button" class="ov-task" ${t.target}${t.goto ? ` data-goto="${esc(t.goto)}"` : ''}><span><strong${t.overdue ? ' class="ops-due"' : ''}>${esc(t.label)}</strong>${t.where ? `<small>${esc(t.where)}</small>` : ''}</span>${t.forslag ? '' : '<span aria-hidden="true">›</span>'}</button>`;
    if (!t.forslag) return `<li>${go}</li>`;
    const id = esc(t.forslag);
    return `<li class="ov-forslag">${go}<span class="ov-forslag-act"><button type="button" class="ov-mark" data-forslag-status="udfoert" data-forslag-id="${id}" aria-label="Udført">✓</button><button type="button" class="ov-mark" data-forslag-status="afvist" data-forslag-id="${id}" aria-label="Afvis">×</button></span></li>`;
  };
  const groups = TASK_GROUPS.map((g) => ({ ...g, tasks: tasks.filter((t) => t.group === g.id) })).filter((g) => g.tasks.length);
  return `<section class="card sc-card" id="opgaver">
      <h2 class="card-title">Opgaver <small class="ov-count">${tasks.length}</small></h2>
      ${groups
        .map(
          (g) => `<h3 class="ov-group">${esc(g.label)} <small>${g.tasks.length}</small></h3>
      <ul class="esp-activity ov-tasks" data-task-group="${g.id}">${g.tasks.map(row).join('')}</ul>`
        )
        .join('')}
    </section>`;
}

/** d.m.yyyy for 'YYYY-MM-DD'. */
const daShort = (iso) => (iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}` : '–');
const addDaysIso = (iso, n) => {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/**
 * Weekly and monthly operations, the last card on the Overview tab: the household's recurring
 * jobs with when they run, the next date and where each stands now. Rows: [{ id, freq, label, when,
 * next, status, ok, target }]; `ok` true gives ✓. The weekly review and the monthly bank import are
 * scheduled Claude tasks (CLAUDE.md), the Demant purchase a GitHub job, the plan trades and the
 * loan's term are the household's own.
 */
export function operationsRows(state, today = new Date().toISOString().slice(0, 10)) {
  const spend = (view) => `data-tab="spending" data-spending-view="${view}"`;
  const rows = [];
  // Weekly review: Sundays (08:37 Maldives time); today counts when it is Sunday.
  const dow = new Date(`${today}T12:00:00Z`).getUTCDay();
  const open = (suggestionBook.rows || []).length;
  rows.push({ id: 'review', freq: 'Ugentligt', label: 'Gennemgang → Forslag', when: 'Søndag', next: addDaysIso(today, (7 - dow) % 7), status: open ? `${open} åbne` : '✓', ok: !open, target: 'data-tab="overview" data-goto="opgaver"' });
  // Monthly bank import: Claude asks for last month's Jyske export on the 1st.
  const nextFirst = (() => {
    const [y, m] = today.split('-').map(Number);
    return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, '0')}-01`;
  })();
  if (bankBook.ready) {
    const tils = Object.values(bankBook.covered || {}).sort();
    const due = uploadDue(bankBook.covered || {}, today);
    rows.push({ id: 'bank', freq: 'Månedligt', label: 'Jyske-eksport', when: '1. i måneden', next: nextFirst, status: tils.length ? `til ${daShort(tils[0]).slice(0, -5)}` : 'ingen', ok: !due, target: `${spend('overview')} data-goto="bankUpload"` });
  }
  // Demant purchase: the 8th or the next weekday; added as pending by the GitHub job, approved in the app.
  const plan = normalizeEmployeePlan(state.employeePlan);
  const pending = (plan.pending || []).length;
  const d = new Date(`${today}T12:00:00`);
  rows.push({ id: 'demant', freq: 'Månedligt', label: 'Demant-køb', when: '8. (hverdag)', next: getNextPurchase(plan.settings, d).date, status: pending ? `godkend ${pending}` : '✓', ok: !pending, target: 'data-tab="investments" data-investments-view="equateplus" data-goto="espPending"' });
  // The month's trades on Investments → Plan.
  if (state.investPlan && (state.holdings || []).length) {
    try {
      const { trades, done } = planForMonth(state, d);
      if (trades.length) {
        const n = trades.filter((t) => done.has(t.id)).length;
        rows.push({ id: 'plan', freq: 'Månedligt', label: 'Investeringsplan', when: 'I løbet af måneden', next: addDaysIso(nextFirst, -1), status: `${n}/${trades.length}`, ok: n === trades.length, target: 'data-tab="investments" data-investments-view="plan" data-goto="planMonth"' });
      }
    } catch {
      /* no plan row */
    }
  }
  // The loan's next term (quarterly), paid from the budget account on the term date.
  for (const l of loanBook.loans || []) {
    try {
      const next = mortgageSchedule(l).find((r) => !r.paid && r.date >= today);
      if (next) rows.push({ id: `loan-${l.id || ''}`, freq: 'Kvartalsvis', label: 'Lånets termin', when: 'Sidste dag i kvartalet', next: next.date, status: `${kr(next.total)} kr`, ok: null, target: spend('mortgage') });
    } catch {
      /* no loan row */
    }
  }
  // The rentals' yearly jobs (src/rentalJobs.js), soonest first.
  rows.push(...rentalJobs(rentalBook, loanBook.rentalLoans || [], today).ops.sort((a, b) => (a.next < b.next ? -1 : a.next > b.next ? 1 : 0)));
  return rows;
}

export function operationsCard(state) {
  const rows = operationsRows(state);
  const thisYear = String(new Date().getFullYear());
  if (!rows.length) return '';
  const groups = [...new Set(rows.map((r) => r.freq))];
  const body = groups
    .map(
      (g) => `<tr class="sc-section"><th scope="row" colspan="3">${esc(g)}</th></tr>${rows
        .filter((r) => r.freq === g)
        .map(
          (r) => `<tr class="sc-line"><th scope="row"><button type="button" class="sc-link ops-link" ${r.target}><strong>${esc(r.label)} ›</strong><small>${esc(r.when)}</small></button></th><td class="num">${esc(r.next && r.next.slice(0, 4) !== thisYear ? daShort(r.next) : daShort(r.next).slice(0, -5))}</td><td class="num${r.ok === false ? ' ops-due' : ''}">${esc(r.status)}</td></tr>`
        )
        .join('')}`
    )
    .join('');
  return `<section class="card sc-card" id="operations">
      <h2 class="card-title">Weekly and monthly operations</h2>
      <div class="table-wrap"><table class="tx-table sc-table ops-table">
        <thead><tr><th></th><th class="num">Næste</th><th class="num">Status</th></tr></thead>
        <tbody>${body}</tbody>
      </table></div>
    </section>`;
}
