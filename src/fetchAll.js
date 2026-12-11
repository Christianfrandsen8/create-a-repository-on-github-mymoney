// Reads every row of a query that may need more than one page (PostgREST answers at most
// 1,000 rows a call). The first page also asks for the row count, so the other pages can be
// fetched all at once instead of one after another.

export async function fetchAll(sb, table, columns, apply = (q) => q, page = 1000) {
  const first = await apply(sb.from(table).select(columns, { count: 'exact' })).range(0, page - 1);
  if (first.error) return { data: null, error: first.error };
  const rows = [...(first.data || [])];
  if (rows.length < page) return { data: rows, error: null };
  if (Number.isFinite(first.count)) {
    const starts = [];
    for (let at = page; at < first.count; at += page) starts.push(at);
    const rest = await Promise.all(starts.map((at) => apply(sb.from(table).select(columns)).range(at, at + page - 1)));
    for (const r of rest) {
      if (r.error) return { data: null, error: r.error };
      rows.push(...(r.data || []));
    }
    return { data: rows, error: null };
  }
  // No count: page on one after another.
  for (let at = page; ; at += page) {
    const r = await apply(sb.from(table).select(columns)).range(at, at + page - 1);
    if (r.error) return { data: null, error: r.error };
    rows.push(...(r.data || []));
    if (!r.data || r.data.length < page) break;
  }
  return { data: rows, error: null };
}
