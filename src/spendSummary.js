// Household spending → Forbrug: the household's spending in a few big groups, kr a month, per person
// and in total, built from the same tables as cards 1 and 2 (sharedCostsModel), so the figures match:
//   Ydelse              1A's loan post (the plan's rente + bidrag + afdrag, as card 1)
//   Bolig               1A's Boligudgifter post
//   Faste udgifter      the rest of 1A
//   Mad                 1B
//   Privat budget       2A (each person's own salary account)
//   Privat øvrigt       card 2's Ikke-budgetteret forbrug
// Joint money (1A, 1B) is split 50/50, as everywhere else. One-off costs (Engangsudgift, from 1A and
// from the private accounts) are left out of the groups and the total, and shown on their own row.
// The monthly series (chart) uses each month's postings as paid (no spreading of yearly payments),
// and the loan's plan spread over the months its terms cover (loanBudgetByMonth).

import { periodMonths } from './sharedCosts.js';
import { loanBudgetByMonth } from './spendingOverview.js';
import { HOUSING_POST } from './housing.js';

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

export const SPEND_GROUPS = [
  { id: 'loan', label: 'Ydelse', page: 'mortgage' },
  { id: 'housing', label: 'Bolig', page: 'housing' },
  { id: 'fixed', label: 'Faste udgifter', page: 'overview', goto: 'sc-shared' },
  { id: 'food', label: 'Mad', page: 'overview', goto: 'sc-shared' },
  { id: 'privBudget', label: 'Privat budget', page: 'private' },
  { id: 'privOther', label: 'Privat øvrigt', page: 'private' },
];

const half = (v) => ({ Janne: v / 2, Christian: v / 2 });

/** Kr a month of postings (spending positive) over the months picked, as paid. */
export function plainPerMonth(rows = [], months = []) {
  if (!months.length) return 0;
  const set = new Set(months);
  return rows.filter((r) => set.has(String(r.dato).slice(0, 7))).reduce((t, r) => t - num(r.beloeb), 0) / months.length;
}

/** The months every source covers (1A, 1B, the salary accounts); with none in common, all of them. */
function commonMonths(lists) {
  const used = lists.filter((l) => l && l.length);
  if (!used.length) return [];
  const common = used[0].filter((m) => used.every((l) => l.includes(m)));
  return common.length ? common : [...new Set(used.flat())].sort();
}

/**
 * The summary. model: sharedCostsModel(state, today, periodKey). Returns
 * { rows: [{ id, label, page, goto, Janne, Christian, total, budget }], total, oneOff, months, series }
 * with series [{ month, parts: { groupId: kr }, total }] for the chart and budget the total budget a month
 * (Ikke-budgetteret has none).
 */
export function spendSummary(model) {
  const { table, priv, unbudgeted } = model;
  const s1A = table.sections.find((s) => s.id === '1A') || { posts: [], actual: 0, budget: { total: 0 }, allMonths: [] };
  const s1B = table.sections.find((s) => s.id === '1B') || { posts: [], actual: 0, budget: { total: 0 }, allMonths: [] };
  const loanPost = s1A.posts.find((p) => p.loan);
  const housingPost = s1A.posts.find((p) => p.post === HOUSING_POST);
  const otherPosts = s1A.posts.filter((p) => p !== loanPost && p !== housingPost);
  const sum = (posts, f) => posts.reduce((t, p) => t + f(p), 0);
  const privBy = (who) => sum(priv.sections, (s) => s.actualBy[who] || 0);
  const privBudget = sum(priv.sections, (s) => s.budget.total || 0);
  const u = unbudgeted || { actualBy: { Janne: 0, Christian: 0 } };

  const figures = {
    loan: { ...half(loanPost ? loanPost.actual : 0), budget: loanPost ? loanPost.budget.total : 0 },
    housing: { ...half(housingPost ? housingPost.actual : 0), budget: housingPost ? housingPost.budget.total : 0 },
    fixed: { ...half(sum(otherPosts, (p) => p.actual)), budget: sum(otherPosts, (p) => p.budget.total || 0) },
    food: { ...half(s1B.actual), budget: s1B.budget.total || 0 },
    privBudget: { Janne: privBy('Janne'), Christian: privBy('Christian'), budget: privBudget },
    privOther: { Janne: u.actualBy.Janne || 0, Christian: u.actualBy.Christian || 0, budget: 0 },
  };
  const rows = SPEND_GROUPS.map((g) => {
    const f = figures[g.id];
    return { ...g, Janne: f.Janne, Christian: f.Christian, total: f.Janne + f.Christian, budget: f.budget };
  });
  const total = rows.reduce((t, r) => ({ Janne: t.Janne + r.Janne, Christian: t.Christian + r.Christian, total: t.total + r.total, budget: t.budget + r.budget }), { Janne: 0, Christian: 0, total: 0, budget: 0 });

  // One-offs: the joint ones 50/50, the private ones on their owner, as paid in the period.
  const sharedOneOffs = model.sharedOneOffs || [];
  const privateOneOffs = model.privateOneOffs || [];
  const pick = (list) => periodMonths(list || [], model.period);
  const shared1A = plainPerMonth(sharedOneOffs, pick(s1A.allMonths));
  const privOf = (who) => plainPerMonth(privateOneOffs.filter((r) => r.owner === who), model.privMonths || []);
  const oneOff = { Janne: shared1A / 2 + privOf('Janne'), Christian: shared1A / 2 + privOf('Christian') };
  oneOff.total = oneOff.Janne + oneOff.Christian;

  // Month by month, in the months every account covers.
  const allPriv = (priv.sections[0] && priv.sections[0].allMonths) || [];
  const months = periodMonths(commonMonths([s1A.allMonths, s1B.allMonths, allPriv]), model.period);
  const postingsOf = (posts) => posts.flatMap((p) => p.postings || []);
  const byMonth = (rows) => {
    const out = new Map();
    for (const r of rows) {
      const m = String(r.dato).slice(0, 7);
      out.set(m, (out.get(m) || 0) - num(r.beloeb));
    }
    return out;
  };
  const loanByMonth = loanBudgetByMonth(model.loans || [], months);
  const sources = {
    housing: byMonth(housingPost ? housingPost.postings || [] : []),
    fixed: byMonth(postingsOf(otherPosts)),
    food: byMonth(postingsOf(s1B.posts)),
    privBudget: byMonth(priv.sections.flatMap((s) => postingsOf(s.posts))),
    privOther: byMonth(model.rest || []),
  };
  const series = months.map((month, i) => {
    const parts = { loan: loanByMonth[i] || 0 };
    for (const [id, m] of Object.entries(sources)) parts[id] = m.get(month) || 0;
    return { month, parts, total: Object.values(parts).reduce((t, v) => t + v, 0) };
  });
  return { rows, total, oneOff, months, series };
}

/**
 * Feriekasse: the Demant employee shares are the household's holiday money (agreed by Janne and
 * Christian). Their market value today (before tax; owned jointly, 50/50) against what holidays cost
 * this year so far: every holiday posting of the year on any account, whole amounts, split 50/50
 * (holidays are joint, whoever paid). Tilbage = value − spent. Returns rows of { id, Janne, Christian, total }.
 */
export function holidayFund({ items = [], demantValue = 0, today = new Date().toISOString().slice(0, 10) }) {
  const from = `${today.slice(0, 4)}-01-01`;
  const spent = items
    .filter((it) => it.category === 'holiday' && String(it.dato) >= from && String(it.dato) <= today)
    .reduce((t, it) => t - num(it.beloeb), 0);
  const value = num(demantValue);
  const row = (id, v) => ({ id, ...half(v), total: v });
  return { year: today.slice(0, 4), rows: [row('demant', value), row('spent', spent), row('left', value - spent)] };
}
