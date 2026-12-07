// "Fælles udgifter" card under Household spending (Both), in Danish, laid out as Janne drew it:
// 1A Budgetkonto and 1B Madkonto, a row per post and line with Budget (Janne, Christian, Total),
// Faktisk and Forskel, kr a month. Period at the top: all whole months, the last month or the last
// 12. The budget is typed in below ("Ret budget") and saved in budget_linjer.

import { bankBook } from './bankBook.js';
import { budgetBook, budgetLines } from './budgetBook.js';
import { loanBook } from './loanBook.js';
import { mortgageSchedule } from './mortgage.js';
import { SHARED_TABLE, OTHER_POST, sharedCostsTable, wholeMonths } from './sharedCosts.js';
import { accountsIn, classify, coverageRanges } from './spending.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const MONTHS_DA = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthDa = (ym) => `${MONTHS_DA[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const NOT_SPENDING = ['income', 'transfer', 'invest', 'paidback'];
const PERIODS = [
  ['12', 'Seneste 12 mdr.'],
  ['last', 'Seneste måned'],
  ['all', 'Hele perioden'],
];

/** The table's figures from the bank postings, the budget lines and the loans. */
export function sharedCostsModel(state, today = new Date().toISOString().slice(0, 10)) {
  const h = state.household || {};
  const rows = bankBook.rows || [];
  const saved = h.bankAccounts || {};
  const accounts = accountsIn(rows, saved);
  const roleOf = new Map(accounts.map((a) => [a.nr, a.role]));
  const sectionOf = { budget: '1A', food: '1B' };
  const postings = classify(rows, saved, h.bankOverrides || {})
    .filter((it) => sectionOf[roleOf.get(it.konto_nummer)] && !NOT_SPENDING.includes(it.category))
    .map((it) => ({ ...it, section: sectionOf[roleOf.get(it.konto_nummer)] }));
  const ranges = coverageRanges(bankBook.imports || []);
  const months = {};
  for (const [role, id] of Object.entries(sectionOf)) {
    const cov = Object.fromEntries(Object.entries(ranges).filter(([nr]) => roleOf.get(nr) === role));
    months[id] = wholeMonths(cov);
  }
  const loans = (loanBook.loans || []).map((l) => ({ owner: l.owner, schedule: mortgageSchedule(l) }));
  const period = ['all', 'last', '12'].includes(state.sharedPeriod) ? state.sharedPeriod : '12';
  const lines = budgetLines(budgetBook.rows);
  return { period, months, lines, table: sharedCostsTable({ postings, months, period, lines, loans, today }) };
}

const diffCell = (d) => `<td class="num so-diff ${d >= 0.5 ? 'pos' : d <= -0.5 ? 'neg' : ''}">${d >= 0.5 ? '+' : ''}${kr(d)}</td>`;
const budgetCells = (b) => `<td class="num">${b.total ? kr(b.Janne) : '–'}</td><td class="num">${b.total ? kr(b.Christian) : '–'}</td><td class="num">${b.total ? kr(b.total) : '–'}</td>`;

function rowHtml(label, r, cls, attrs = '') {
  const tag = r.periodic ? ` <small class="sc-tag" title="Betales ${r.gap === 12 ? 'en gang om året' : `hver ${r.gap}. måned`}; samme månedlige beløb i alle perioder">${r.gap === 12 ? 'årlig' : `hver ${r.gap}. md.`}</small>` : '';
  return `<tr class="${cls}"${attrs}><th scope="row">${label}${tag}</th>${budgetCells(r.budget)}<td class="num">${kr(r.actual)}</td>${diffCell(r.diff)}</tr>`;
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

/** Ret budget: kr a month per line for Janne and Christian, saved as budget_linjer rows. */
function budgetForm(model) {
  const firstOfMonth = `${new Date().toISOString().slice(0, 7)}-01`;
  const fields = [];
  for (const section of SHARED_TABLE) {
    fields.push(`<p class="esp-subhead">${esc(section.id)} ${esc(section.title)}</p>`);
    for (const p of section.posts) {
      if (p.loan) continue;
      const lines = p.lines.length ? p.lines.map((l) => l.line) : [p.post];
      const post = model.table.sections.find((s) => s.id === section.id).posts.find((x) => x.post === p.post);
      for (const line of lines) {
        const row = post ? (p.lines.length ? post.lines.find((l) => l.label === line) : post) : null;
        const b = row ? row.budget : { Janne: 0, Christian: 0 };
        const name = (who) => esc(JSON.stringify([p.post, line, who, p.category, section.account]));
        const val = (v) => (v ? Math.round(v * 100) / 100 : '');
        fields.push(`<div class="sc-form-row"><span>${esc(p.lines.length ? `${p.post}: ${line}` : p.post)}</span>
          <label><span class="sr-only">${esc(line)} Janne</span><input name="${name('Janne')}" type="number" min="0" step="any" inputmode="decimal" placeholder="Janne" value="${val(b.Janne)}" data-was="${val(b.Janne)}" /></label>
          <label><span class="sr-only">${esc(line)} Christian</span><input name="${name('Christian')}" type="number" min="0" step="any" inputmode="decimal" placeholder="Christian" value="${val(b.Christian)}" data-was="${val(b.Christian)}" /></label></div>`);
      }
    }
  }
  return `<details class="tx-detail sc-edit" id="sharedBudgetEdit">
      <summary>Ret budget</summary>
      <form class="modal-form sc-form" data-shared-budget-form>
        <p class="mg-status-note">Kr. pr. måned for Janne og Christian. En årlig regning: skriv beløbet ÷ 12. Ydelsen kommer fra lånets betalingsplan.</p>
        <div class="sc-form-head"><span></span><span>Janne</span><span>Christian</span></div>
        ${fields.join('')}
        <div class="form-grid"><div class="form-field"><label>Gælder fra</label><input name="gaelder_fra" type="date" value="${firstOfMonth}" required /></div></div>
        <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem budget</button></div>
      </form>
    </details>`;
}

export function sharedCostsCard(state) {
  if (!bankBook.ready) return '';
  const model = sharedCostsModel(state);
  const { table, period, months } = model;
  const tabs = PERIODS.map(([id, label]) => `<button type="button" class="filter-pill ${period === id ? 'active' : ''}" data-shared-period="${id}" aria-pressed="${period === id}">${label}</button>`).join('');
  const span = (s) => (s.months.length ? `${monthDa(s.months[0])}${s.months.length > 1 ? `–${monthDa(s.months.at(-1))}` : ''}` : 'ingen hele måneder endnu');
  const body = table.sections
    .map(
      (s) => `
        <tr class="sc-section"><th scope="row" colspan="6">${esc(s.id)} ${esc(s.title)} <small>${esc(span(s))}</small></th></tr>
        ${s.posts
          .map((p) => {
            // Every post with lines folds: its lines are hidden until the row is tapped.
            const folds = p.lines.length > 0;
            const fold = folds ? ` data-sc-fold="${esc(p.post)}" aria-expanded="false" tabindex="0" role="button"` : '';
            const label = folds ? `<span class="sc-chevron" aria-hidden="true">▸</span>${esc(p.label)}` : esc(p.label);
            const lineCls = folds ? `sc-line sc-folded" data-sc-part="${esc(p.post)}` : 'sc-line';
            return `${rowHtml(label, p, `sc-post${p.lines.length ? '' : ' sc-single'}${folds ? ' sc-foldable' : ''}`, fold)}${p.lines
              .map((l) => rowHtml(esc(l.label).replace('foreningsbidrag', 'forenings&shy;bidrag'), l, lineCls))
              .join('')}`;
          })
          .join('')}
        ${rowHtml(`I alt ${esc(s.id)}`, s, 'sc-subtotal')}`
    )
    .join('');
  const missing = Object.entries({ '1A': 'budgetkontoen', '1B': 'madkontoen' }).filter(([id]) => !(months[id] || []).length);
  return `
    <section class="card sc-card">
      <h2 class="card-title">1 Fælles udgifter</h2>
      <p class="card-subtitle">Kr. pr. måned. Faktisk er gennemsnittet i perioden; en årlig eller kvartalsvis regning er det samme månedlige beløb i alle tre.</p>
      <div class="sc-toolbar">
        <div class="hh-tabs sc-periods" role="group" aria-label="Periode">${tabs}</div>
        <button type="button" class="btn btn-secondary btn-sm sc-edit-btn" data-shared-edit>✎ Ret budget</button>
      </div>
      ${missing.length ? `<p class="esp-notice">Ingen hele måneder fra ${missing.map(([, n]) => n).join(' og ')} endnu: upload kontoen under "Jyske Bank: posteringer" og vælg den under "Our bank accounts".</p>` : ''}
      ${budgetBook.ready ? '' : '<p class="esp-notice">Budgettet mangler: tabellen budget_linjer er ikke oprettet endnu.</p>'}
      <div class="table-wrap"><table class="tx-table sc-table">
        <thead>
          <tr><th></th><th class="num sc-group" colspan="3">Budget</th><th class="num">Faktisk</th><th class="num">Forskel</th></tr>
          <tr><th></th><th class="num">Janne</th><th class="num">Christian</th><th class="num">Total</th><th class="num">Total</th><th class="num">Total</th></tr>
        </thead>
        <tbody>
          ${body}
          ${rowHtml('I alt', table, 'sc-total')}
        </tbody>
      </table></div>
      ${table.strayLines.length ? `<p class="esp-notice">Budgetlinjer, som tabellen ikke har en plads til, tæller under ${esc(OTHER_POST)}: ${esc(table.strayLines.join(', '))}. Skriv dem ind på den rigtige linje under "Ret budget" og sæt den gamle til 0.</p>` : ''}
      <p class="mg-status-note">Forskel = budget − faktisk (plus: under budget). ${esc(OTHER_POST)} er det, budgetkontoen betalte, som ingen post fanger. Overførsler mellem jeres egne konti er ikke med.</p>
      ${budgetForm(model)}
      <p class="esp-subhead sc-sub">Hvor kommer tallene fra?</p>
      ${table.sections.map((s) => s.posts.map(postingsList).join('')).join('')}
    </section>`;
}
