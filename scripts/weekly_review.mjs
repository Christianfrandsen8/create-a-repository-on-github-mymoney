#!/usr/bin/env node
// Weekly household review (scheduled Claude task, see CLAUDE.md "Weekly review"): prints the app's
// own figures as text for Claude to review, then saves Claude's suggestions to the table forslag,
// where the app shows them under Opgaver → Forslag.
//
//   NODE_USE_ENV_PROXY=1 node scripts/weekly_review.mjs [--out review.md]
//       Reads the database and prints the review: the app's pages rendered as text (Overview,
//       Household spending, Privatudgifter per person, Lån, Investments → Plan), spending per
//       category and month, and the earlier suggestions (open, done, dismissed).
//   NODE_USE_ENV_PROXY=1 node scripts/weekly_review.mjs --suggest forslag.json [--keep "titel" ...] [--apply]
//       forslag.json: [{ "emne": "forbrug", "titel": "…", "detalje": "≈ 99 kr/md · …", "effekt_md": 99,
//       "side": "spending:private", "goto": null }]. Prints the SQL; --apply runs it: earlier open
//       suggestions not repeated (or named with --keep) become 'udloebet', the new ones are added,
//       except titles still open or dismissed before.
//
// Read-only without --apply. Talks to the database through the Supabase Management API
// (scripts/sqlClient.mjs), as the project's own host is blocked in cloud sessions.

import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { sql, sqlClient } from './sqlClient.mjs';
import { loadBank, bankBook } from '../src/bankBook.js';
import { loadLoans } from '../src/loanBook.js';
import { loadBudget } from '../src/budgetBook.js';
import { loadTradeBook, refreshQuotes, withTradeHoldings } from '../src/tradeBook.js';
import { fetchYahooJson } from '../src/marketData.js';

const yahooChartUrl = (symbol, params) => `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?${new URLSearchParams({ interval: '1d', ...params })}`;
import { renderHouseholdOverview, renderInvestmentsView, renderSpendingView } from '../src/householdViews.js';
import { isoWeek, suggestionsSql, suggestionBook } from '../src/suggestions.js';
import { renderPlanView } from '../src/investmentPlanView.js';
import { privatePageHtml, sharedCostsModel, categoryLabels } from '../src/sharedCostsView.js';
import { ALL_CATEGORIES } from '../src/spending.js';

function args(argv) {
  const out = { out: null, suggest: null, keep: [], apply: false, week: null };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--apply') out.apply = true;
    else if (a === '--out') out.out = argv[++i];
    else if (a === '--suggest') out.suggest = argv[++i];
    else if (a === '--keep') out.keep.push(argv[++i]);
    else if (a === '--week') out.week = argv[++i];
    else throw new Error(`Unknown argument ${a}`);
  }
  return out;
}

const decode = (s) =>
  s
    .replace(/&nbsp;|&#160;/g, ' ')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&');
const clean = (s) => decode(String(s).replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();

/** The app's HTML as text: headings, tables as markdown rows, list items; charts, forms and buttons left out. */
export function htmlToText(html) {
  let s = String(html)
    .replace(/<(script|style|svg|form|select|template)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<h([1-3])[^>]*>([\s\S]*?)<\/h\1>/gi, (_, n, t) => `\n${'#'.repeat(Number(n) + 1)} ${clean(t)}\n`)
    .replace(/<tr[^>]*>([\s\S]*?)<\/tr>/gi, (_, row) => {
      const cells = [...row.matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((m) => clean(m[1]).replace(/\|/g, '/'));
      return `\n| ${cells.join(' | ')} |`;
    })
    .replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, (_, t) => `\n- ${clean(t)}`)
    .replace(/<\/(p|div|section|summary|table)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');
  return decode(s)
    .split('\n')
    .map((l) => l.replace(/[ \t]+/g, ' ').trim())
    .filter(Boolean)
    .join('\n');
}

/** A stand-in for a DOM element: the views set innerHTML and fill sub-elements found by querySelector. */
function box() {
  const kids = [];
  return {
    innerHTML: '',
    querySelector() {
      const k = box();
      kids.push(k);
      return k;
    },
    querySelectorAll: () => [],
    addEventListener() {},
    get html() {
      return this.innerHTML + kids.map((k) => k.html).join('');
    },
  };
}

const render = (fn) => {
  const b = box();
  try {
    fn(b);
  } catch (err) {
    return `(could not render: ${err.message})`;
  }
  return htmlToText(b.html);
};

const kr = (v) => Math.round(Number(v) || 0).toLocaleString('en-GB');

/** Spending per category and month (kr, as paid), the last 6 whole months, from the same postings the app uses. */
function categoryMonths(state, today) {
  const model = sharedCostsModel(state, today);
  const names = { ...Object.fromEntries(ALL_CATEGORIES.map((c) => [c.id, c.label])), ...categoryLabels(state.household || {}) };
  const months = [...new Set(model.items.map((it) => String(it.dato).slice(0, 7)))].sort().filter((m) => m < today.slice(0, 7)).slice(-6);
  const skip = new Set(['income', 'transfer', 'invested', 'saved', 'paidback']);
  const table = {};
  for (const it of model.items) {
    const m = String(it.dato).slice(0, 7);
    if (!months.includes(m) || skip.has(it.category)) continue;
    const key = `${it.account.role || '?'} · ${names[it.category] || it.category}`;
    table[key] = table[key] || {};
    table[key][m] = (table[key][m] || 0) - Number(it.beloeb || 0);
  }
  const rows = Object.entries(table)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([k, by]) => `| ${k} | ${months.map((m) => kr(by[m])).join(' | ')} |`);
  return [`| Account role · category | ${months.join(' | ')} |`, ...rows].join('\n');
}

async function review(opt) {
  const sb = sqlClient();
  const [row] = await sql('select state, updated_at from public.app_state where id = 1');
  await loadBank(sb);
  await loadLoans(sb);
  await loadBudget(sb);
  // Holdings from the trades (all_transactions), priced with Yahoo's live quotes, as the app does.
  let tradeNote = '';
  try {
    await loadTradeBook(sb);
    await refreshQuotes((symbol, params) => fetchYahooJson(yahooChartUrl(symbol, params)), { force: true });
  } catch (err) {
    tradeNote = `(trades or prices not loaded: ${err.message})`;
  }
  const state = withTradeHoldings({ ...(row?.state || {}) });
  const past = await sql('select uge, emne, titel, detalje, effekt_md, status, besvaret::date::text as besvaret from public.forslag order by oprettet desc limit 200').catch(() => null);
  // The review is about the open tasks, not the earlier suggestions: those are listed apart below.
  suggestionBook.rows = [];
  const today = new Date().toISOString().slice(0, 10);
  const parts = [];
  parts.push(`# Weekly review ${opt.week || isoWeek(today)} (${today})`);
  parts.push(`Bank data covered to: ${Object.entries(bankBook.covered || {}).map(([k, v]) => `${k} ${v}`).join(', ') || 'none'} · app_state updated ${row?.updated_at || '?'}`);
  parts.push('\n# Overview tab\n' + render((c) => renderHouseholdOverview(c, state)));
  parts.push('\n# Household spending → Overview\n' + render((c) => renderSpendingView(c, { ...state, spendingView: 'overview' })));
  for (const who of ['Janne', 'Christian']) parts.push(`\n# Household spending → Privatudgifter (${who})\n` + htmlToText(privatePageHtml({ ...state, privatePerson: who })));
  parts.push('\n# Household spending → Lån\n' + render((c) => renderSpendingView(c, { ...state, spendingView: 'mortgage' })));
  for (const view of ['saxo', 'nordnet', 'equateplus']) parts.push(`\n# Investments → ${view}\n` + render((c) => renderInvestmentsView(c, { ...state, investmentsView: view }, {})));
  parts.push('\n# Investments → Plan\n' + (tradeNote ? `${tradeNote}\n` : '') + render((c) => renderPlanView(c, state)));
  parts.push('\n# Spending per category and month (kr, as paid)\n' + categoryMonths(state, today));
  parts.push(
    '\n# Earlier suggestions\n' +
      (past === null
        ? '(table forslag not created yet: run supabase/forslag.sql)'
        : past.length
          ? ['| Uge | Status | Emne | Titel | Detalje |', ...past.map((f) => `| ${f.uge} | ${f.status}${f.besvaret ? ` ${f.besvaret}` : ''} | ${f.emne} | ${f.titel} | ${f.detalje || ''} |`)].join('\n')
          : 'none')
  );
  const text = parts.join('\n');
  if (opt.out) writeFileSync(opt.out, text);
  console.log(text);
}

async function suggest(opt) {
  const list = JSON.parse(readFileSync(opt.suggest, 'utf8'));
  const week = opt.week || isoWeek(new Date().toISOString().slice(0, 10));
  const statement = suggestionsSql(week, list, opt.keep);
  console.log(statement);
  if (!opt.apply) {
    console.log('\n(dry run: add --apply to save)');
    return;
  }
  await sql(statement);
  const open = await sql("select uge, titel from public.forslag where status = 'aaben' order by uge desc, titel");
  console.log(`\nSaved. Open suggestions now: ${open.length}`);
  for (const f of open) console.log(`- ${f.uge} ${f.titel}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const opt = args(process.argv.slice(2));
  (opt.suggest ? suggest(opt) : review(opt)).catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
