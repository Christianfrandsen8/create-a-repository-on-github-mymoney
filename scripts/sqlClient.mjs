// A read-only stand-in for the supabase-js client, over the Supabase Management API's SQL endpoint,
// so scripts run in cloud sessions (where the project's own host is blocked) can call the app's own
// loaders (loadBank, loadLoans, loadBudget, loadSuggestions) unchanged. Supports the query calls
// those loaders use: select, eq, gte, in, or (eq / ilike), order, range, limit. Writes throw.

const PROJECT = process.env.SUPABASE_PROJECT || 'btsvtxlwgrikkoonewcg';

export async function sql(query) {
  const res = await fetch(`https://api.supabase.com/v1/projects/${PROJECT}/database/query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${process.env.SUPABASE_ACCESS_TOKEN || 'injected-by-proxy'}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ query }),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`Database ${res.status}: ${text}`);
  return JSON.parse(text);
}

const ident = (s) => {
  if (!/^[a-z_][a-z0-9_]*$/i.test(s)) throw new Error(`Bad identifier ${s}`);
  return `"${s}"`;
};
const lit = (v) => (v === null || v === undefined ? 'null' : typeof v === 'number' || typeof v === 'boolean' ? String(v) : `'${String(v).replace(/'/g, "''")}'`);

/** 'a.eq.X,b.ilike.*y*' (PostgREST or-filter) → SQL. */
export function orSql(expr) {
  return `(${String(expr)
    .split(',')
    .map((part) => {
      const [col, op, ...rest] = part.split('.');
      const v = rest.join('.');
      if (op === 'eq') return `${ident(col)} = ${lit(v)}`;
      if (op === 'ilike') return `${ident(col)} ilike ${lit(v.replace(/\*/g, '%'))}`;
      throw new Error(`Unsupported or-filter ${op}`);
    })
    .join(' or ')})`;
}

class Query {
  constructor(run, table) {
    this.run = run;
    this.table = table;
    this.cols = '*';
    this.where = [];
    this.orders = [];
    this.lim = null;
    this.off = 0;
  }
  select(cols = '*') {
    this.cols = cols === '*' ? '*' : cols.split(',').map((c) => ident(c.trim())).join(', ');
    return this;
  }
  eq(c, v) { this.where.push(`${ident(c)} = ${lit(v)}`); return this; }
  gte(c, v) { this.where.push(`${ident(c)} >= ${lit(v)}`); return this; }
  in(c, vs) { this.where.push(vs.length ? `${ident(c)} in (${vs.map(lit).join(', ')})` : 'false'); return this; }
  or(expr) { this.where.push(orSql(expr)); return this; }
  order(c, { ascending = true } = {}) { this.orders.push(`${ident(c)} ${ascending ? 'asc' : 'desc'}`); return this; }
  range(a, b) { this.off = a; this.lim = b - a + 1; return this; }
  limit(n) { this.lim = n; return this; }
  toSql() {
    return [
      `select ${this.cols} from public.${ident(this.table)}`,
      this.where.length ? `where ${this.where.join(' and ')}` : '',
      this.orders.length ? `order by ${this.orders.join(', ')}` : '',
      this.lim !== null ? `limit ${this.lim} offset ${this.off}` : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
  then(resolve, reject) {
    return this.run(this.toSql())
      .then((data) => ({ data, error: null }), (error) => ({ data: null, error }))
      .then(resolve, reject);
  }
}

/** The client: `from(table)` gives a read-only query. */
export function sqlClient(run = sql) {
  const refuse = () => {
    throw new Error('sqlClient is read-only');
  };
  return {
    from: (table) => {
      const q = new Query(run, table);
      return Object.assign(q, { insert: refuse, update: refuse, upsert: refuse, delete: refuse });
    },
  };
}
