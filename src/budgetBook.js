// The household budget from the table budget_linjer (supabase/budget.sql): one row per line and
// date, kr a month. Facts only; the mortgage's budget is calculated from its payment plan.
// Views read `budgetBook`; main.js fills it (loadBudget, saveBudgetLines).

export const budgetBook = {
  ready: false, // false until the table can be read (e.g. not created yet)
  rows: [], // budget_linjer rows, oldest first
};

/** budget_linjer rows → lines: { post, line, category, account, owner, monthly, from, source }. */
export function budgetLines(rows = []) {
  return (rows || [])
    .map((r) => ({
      id: r.id,
      post: r.post,
      line: r.linje,
      category: r.kategori || 'shared',
      account: r.konto || 'budget',
      owner: r.ejer || 'Fælles',
      monthly: Number(r.beloeb_md) || 0,
      from: String(r.gaelder_fra || '').slice(0, 10),
      source: r.kilde || '',
      note: r.note || '',
    }))
    .sort((a, b) => a.from.localeCompare(b.from));
}

/** The lines in force on `date` (YYYY-MM-DD): per post, line and owner the latest from ≤ date. */
export function budgetOn(lines = [], date) {
  const latest = new Map();
  for (const l of lines) {
    if (!l.from || l.from > date) continue;
    const key = `${l.post}|${l.line}|${l.owner}`;
    if (!latest.has(key) || latest.get(key).from <= l.from) latest.set(key, l);
  }
  return [...latest.values()];
}

/**
 * The average budget per post over the months given ('YYYY-MM'), each month at the lines in force
 * on its first day. Returns { byPost: { post: kr a month }, lines: the lines in force at the end }.
 * `account` limits it to one account ('budget'), null for all.
 */
export function budgetByPost(lines = [], months = [], account = null) {
  const byPost = {};
  const n = months.length || 1;
  for (const m of months) {
    for (const l of budgetOn(lines, `${m}-01`)) {
      if (account && l.account !== account) continue;
      byPost[l.post] = (byPost[l.post] || 0) + l.monthly / n;
    }
  }
  const last = months.length ? budgetOn(lines, `${months.at(-1)}-01`) : [];
  return { byPost, lines: last.filter((l) => !account || l.account === account) };
}

/** Reads the budget lines. */
export async function loadBudget(sb) {
  const { data, error } = await sb.from('budget_linjer').select('*').order('gaelder_fra', { ascending: true });
  budgetBook.ready = !error;
  budgetBook.rows = error ? [] : data || [];
  return budgetBook;
}

/** Saves budget lines (rows in the table's own columns); the same post, line, owner and date is replaced. */
export async function saveBudgetLines(sb, rows) {
  const { error } = await sb.from('budget_linjer').upsert(rows, { onConflict: 'post,linje,ejer,gaelder_fra' });
  if (error) throw new Error(error.message);
  return loadBudget(sb);
}
