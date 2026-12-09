// Household spending → Housing costs (Boligudgifter), in Danish: the post Boligudgifter of the
// Budgetkonto in depth. Budget against actual per line, a chart per month, the payments to the
// ejerforening with their split into lines, and every posting with "Flyt til" to put it elsewhere.

import { bankBook } from './bankBook.js';
import { loanBook } from './loanBook.js';
import { husleje } from './mortgageView.js';
import { tradeBook } from './tradeBook.js';
import { sharedCostsModel } from './sharedCostsView.js';
import { EF_LINE, HOUSING_POST, ONE_OFF, efPayments, ejerskifteSuggestion, housingByMonth, moveOptions, splitOn } from './housing.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const ore = (v) => {
  const n = Number(v) || 0;
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
};
const MONTHS_DA = ['jan', 'feb', 'mar', 'apr', 'maj', 'jun', 'jul', 'aug', 'sep', 'okt', 'nov', 'dec'];
const monthDa = (ym) => `${MONTHS_DA[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
const daDate = (d) => (d ? String(d).slice(0, 10).split('-').reverse().join('.') : '');
const span = (months) => (months.length ? `${monthDa(months[0])}${months.length > 1 ? `–${monthDa(months.at(-1))}` : ''}` : 'ingen hele måneder endnu');
const PERIODS = [
  ['12', 'Seneste 12 mdr.'],
  ['last', 'Seneste måned'],
  ['all', 'Hele perioden'],
];
const signed = (v) => `${v >= 0.5 ? '+' : ''}${kr(v)}`;
const diffCls = (d) => (d >= 0.5 ? 'pos' : d <= -0.5 ? 'neg' : '');

/** The page's figures: the post in the table, its postings, and the rest of the budget account's housing postings. */
export function housingModel(state, today = new Date().toISOString().slice(0, 10)) {
  const model = sharedCostsModel(state, today, 'housingPeriod');
  const h = state.household || {};
  const section = model.table.sections.find((s) => s.id === '1A');
  const structure = model.sharedStructure.find((s) => s.id === '1A');
  const def = structure.posts.find((p) => p.post === HOUSING_POST);
  const zero = { Janne: 0, Christian: 0, total: 0 };
  const post = (section && section.posts.find((p) => p.post === HOUSING_POST)) || { post: HOUSING_POST, label: HOUSING_POST, lines: [], budget: zero, actual: 0, diff: 0, postings: [] };
  const lines = [...def.lines.map((l) => l.line), 'Andet'];
  const placed = model.sharedPostings.filter((p) => p.section === '1A');
  const mine = placed.filter((p) => p.place.post === HOUSING_POST);
  // Other postings on the budget account the bank calls Bolig (not the loan): candidates to move in.
  const others = placed.filter((p) => p.place.post !== HOUSING_POST && p.place.post !== 'Ydelse' && !p.part && /bolig/i.test(p.hovedkategori || ''));
  const splits = [...(h.housingSplits || [])].sort((a, b) => String(b.from).localeCompare(String(a.from)));
  return {
    period: model.period,
    months: section ? section.months : [],
    allMonths: section ? section.allMonths : [],
    post,
    lines,
    postings: mine,
    placed,
    items: model.items || [],
    oneOffs: placed.filter((p) => p.place.post === ONE_OFF),
    cuts: h.postCuts || {},
    others,
    payments: efPayments(placed),
    splits,
    splitNow: splitOn(splits, today),
    moves: h.postMoves || {},
    options: moveOptions(structure),
    byMonth: housingByMonth(mine, section ? section.allMonths : []),
  };
}

// ---------- Chart: the post per month, stacked by line, with the budget as a dashed line ----------

const W = 340;
const H = 170;
const PAD = { l: 44, r: 8, t: 8, b: 22 };
function niceStep(max, lines = 3) {
  const raw = max / lines;
  const mag = 10 ** Math.floor(Math.log10(raw || 1));
  return [1, 2, 2.5, 5, 10].map((m) => m * mag).find((m) => m >= raw) || mag * 10;
}

export function housingChart(m) {
  // From the first month with a payment (the account may be covered from before the home was bought).
  const first = m.byMonth.findIndex((r) => Math.abs(r.total) >= 0.5);
  if (first < 0) return '';
  const rows = m.byMonth.slice(first);
  const budget = m.post.budget.total;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const max = Math.max(budget, ...rows.map((r) => r.total), 1);
  const step = niceStep(max);
  const top = Math.ceil(max / step) * step;
  const y = (v) => PAD.t + plotH - (Math.max(0, v) / top) * plotH;
  const band = plotW / rows.length;
  const barW = Math.max(4, Math.min(22, band * 0.68));
  const used = m.lines.filter((l) => rows.some((r) => Math.abs(r.lines[l] || 0) >= 0.5));
  const cls = (l) => `hs-c${m.lines.indexOf(l) % 5}`;
  const textFor = (r) =>
    `<strong>${monthDa(r.month)}</strong>: ${kr(r.total)} kr${used
      .filter((l) => Math.abs(r.lines[l] || 0) >= 0.5)
      .map((l) => ` · ${esc(l)} ${kr(r.lines[l])}`)
      .join('')}${budget ? ` · budget ${kr(budget)}` : ''}`;
  let grid = '';
  for (let v = 0; v <= top + 0.5; v += step) {
    grid += `<line class="mg-grid${v === 0 ? ' mg-base' : ''}" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="mg-axis" x="${PAD.l - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${kr(v)}</text>`;
  }
  const bars = rows
    .map((r, i) => {
      const x = PAD.l + i * band + (band - barW) / 2;
      let base = 0;
      const segs = used
        .map((l) => {
          const v = Math.max(0, r.lines[l] || 0);
          const y0 = y(base);
          const y1 = y(base + v);
          base += v;
          const hgt = Math.max(0, y0 - y1 - 1);
          return hgt > 0.2 ? `<rect class="mg-fill ${cls(l)}" x="${x.toFixed(1)}" y="${y1.toFixed(1)}" width="${barW.toFixed(1)}" height="${hgt.toFixed(1)}"/>` : '';
        })
        .join('');
      const every = Math.ceil(rows.length / 6);
      const label = i % every === 0 || i === rows.length - 1 ? `<text class="mg-axis" x="${(x + barW / 2).toFixed(1)}" y="${H - 6}" text-anchor="middle">${MONTHS_DA[Number(r.month.slice(5, 7)) - 1]}</text>` : '';
      return `<g>${segs}${label}<rect class="mg-hit" x="${(PAD.l + i * band).toFixed(1)}" y="${PAD.t}" width="${band.toFixed(1)}" height="${plotH}" data-mg-text="${esc(textFor(r))}"/></g>`;
    })
    .join('');
  const budgetLine = budget ? `<line class="hs-budget" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(budget).toFixed(1)}" y2="${y(budget).toFixed(1)}"/>` : '';
  const legend = `<ul class="mg-chart-legend hs-legend">${used.map((l) => `<li><i class="mg-dot ${cls(l)}"></i>${esc(l)}</li>`).join('')}${budget ? '<li><i class="mg-key-line mg-key-dash"></i>Budget</li>' : ''}</ul>`;
  const last = rows.at(-1);
  return `<figure class="mg-chart">
      <figcaption class="mg-housing-title">Pr. måned</figcaption>
      ${legend}
      <p class="mg-chart-read" data-mg-read data-mg-default="${esc(textFor(last))}">${textFor(last)}</p>
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Boligudgifter pr. måned fra ${esc(monthDa(rows[0].month))} til ${esc(monthDa(last.month))}, delt på linjer${budget ? `, mod et budget på ${kr(budget)} kr` : ''}.">${grid}${bars}${budgetLine}</svg>
    </figure>`;
}

// ---------- Cards ----------

function statusCard(m) {
  const p = m.post;
  const periodTabs = `<div class="hh-tabs sc-periods" role="group" aria-label="Periode">${PERIODS.map(([id, label]) => `<button type="button" class="filter-pill ${m.period === id ? 'active' : ''}" data-shared-period="${id}" data-period-key="housingPeriod" aria-pressed="${m.period === id}">${label}</button>`).join('')}</div>`;
  const lineRows = p.lines
    .filter((l) => l.budget.total || Math.abs(l.actual) >= 0.5)
    .map((l) => `<tr><th scope="row">${esc(l.label)}${l.periodic ? ' <small>fordelt</small>' : ''}</th><td class="num">${l.budget.total ? kr(l.budget.total) : '–'}</td><td class="num">${kr(l.actual)}</td><td class="num so-diff ${diffCls(l.diff)}">${signed(l.diff)}</td></tr>`)
    .join('');
  const split = m.splitNow;
  return `<section class="card hs-card">
      <h2 class="card-title">Boligudgifter</h2>
      <p class="card-subtitle">Budgetkonto · kr./md. · ${esc(span(m.months))}</p>
      ${periodTabs}
      <div class="hs-kpis">
        <div><span>Faktisk</span><strong>${kr(p.actual)} kr</strong></div>
        <div><span>Budget</span><strong>${p.budget.total ? `${kr(p.budget.total)} kr` : '–'}</strong></div>
        <div><span>Forskel</span><strong class="${diffCls(p.diff)}">${signed(p.diff)} kr</strong></div>
      </div>
      ${lineRows ? `<div class="table-wrap"><table class="tx-table sc-table hs-table"><thead><tr><th>Linje</th><th class="num">Budget</th><th class="num">Faktisk</th><th class="num">Forskel</th></tr></thead><tbody>${lineRows}</tbody>
        <tfoot><tr><th scope="row">I alt</th><td class="num">${p.budget.total ? kr(p.budget.total) : '–'}</td><td class="num">${kr(p.actual)}</td><td class="num so-diff ${diffCls(p.diff)}">${signed(p.diff)}</td></tr></tfoot></table></div>` : '<p class="esp-empty">Ingen boligudgifter i perioden.</p>'}
      ${split ? `<p class="mg-status-note">Fordelt fra ${esc(monthDa(split.from))}</p>` : ''}
      ${housingChart(m)}
    </section>`;
}

function paymentsCard(m) {
  if (!m.payments.length && !m.splits.length) return '';
  const list = [...m.payments].reverse();
  const items = list
    .map(
      (p) => `<li><div><strong>${esc(daDate(p.dato))}</strong><span>${esc(p.tekst || '')}</span></div><div class="esp-activity-right"><strong>${ore(p.amount)}</strong>${p.change ? `<span class="${p.change > 0 ? 'neg' : 'pos'}">${p.change > 0 ? '+' : ''}${ore(p.change)}</span>` : ''}</div></li>`
    );
  const def = m.lines.filter((l) => l !== EF_LINE && l !== 'Andet');
  const now = m.splitNow;
  const budgetOf = (line) => (m.post.lines.find((l) => l.label === line) || { budget: { total: 0 } }).budget.total;
  const lastMonth = m.payments.length ? String(m.payments.at(-1).dato).slice(0, 7) : new Date().toISOString().slice(0, 7);
  const fields = def
    .map((line) => {
      const v = now && now.parts && now.parts[line];
      const b = budgetOf(line);
      return `<div class="form-field"><label>${esc(line)}</label><input name="part:${esc(line)}" type="number" min="0" step="any" inputmode="decimal" placeholder="${b ? `budget ${kr(b)}` : 'kr.'}" value="${v ? v : ''}" /></div>`;
    })
    .join('');
  const saved = m.splits
    .map(
      (s) => `<li><div><strong>Fra ${esc(monthDa(s.from))}</strong><span>${Object.entries(s.parts || {})
        .map(([l, v]) => `${esc(l)} ${ore(v)}`)
        .join(' · ') || 'ingen linjer'} · ${esc(EF_LINE)}: resten</span></div><div class="esp-activity-right"><button type="button" class="icon-btn danger" data-housing-split-delete="${esc(s.from)}" aria-label="Slet fordelingen fra ${esc(monthDa(s.from))}">×</button></div></li>`
    )
    .join('');
  return `<section class="card hs-card">
      <h2 class="card-title">Betaling til ejerforeningen</h2>

      ${items.length ? `<ul class="esp-activity hs-pay">${items.slice(0, 6).join('')}</ul>` : ''}
      ${items.length > 6 ? `<details class="tx-detail"><summary>Ældre betalinger (${items.length - 6})</summary><ul class="esp-activity hs-pay">${items.slice(6).join('')}</ul></details>` : ''}
      ${saved ? `<p class="esp-subhead">Fordeling</p><ul class="esp-activity">${saved}</ul>` : ''}
      <details class="tx-detail"${m.splits.length ? '' : ' open'}>
        <summary>${now ? 'Ret fordelingen' : 'Fordel betalingen'}</summary>
        <form class="modal-form" data-housing-split>

          <div class="form-grid">
            <div class="form-field"><label>Fra måned</label><input name="from" type="month" value="${esc(now ? now.from : lastMonth)}" required /></div>
            ${fields}
          </div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem fordeling</button></div>
        </form>
      </details>
    </section>`;
}

function moveSelect(m, p) {
  const key = p.parentKey || p.key;
  const current = m.moves[key] || '';
  const opts = m.options.map((o) => `<option value="${esc(o.value)}"${o.value === current ? ' selected' : ''}>${esc(o.label)}</option>`).join('');
  return `<label class="hs-move"><span class="sr-only">Flyt ${esc(p.tekst || '')}</span><select data-housing-move="${esc(key)}"><option value=""${current ? '' : ' selected'}>${current ? 'Appens forslag' : 'Flyt til …'}</option>${opts}</select></label>`;
}

/** "Del op": send parts of one posting elsewhere (e.g. the ejerskiftegebyr as a one-off); the rest stays. */
function cutForm(m, p, total) {
  const key = p.parentKey || p.key;
  const saved = m.cuts[key] || [];
  // The app cuts an ejerskifte payment by itself (p.autoCut); the form shows that cut to change.
  const hint = p.autoCut ? ejerskifteSuggestion({ ...p, beloeb: -total }, m.items) : null;
  const rows = saved.length ? saved : hint ? [hint] : [];
  const line = (c, i) => `<div class="hs-cut-row">
      <label><span class="sr-only">Del ${i + 1} til</span><select name="to${i}"><option value="">Vælg …</option>${m.options.map((o) => `<option value="${esc(o.value)}"${c && c.to === o.value ? ' selected' : ''}>${esc(o.label)}</option>`).join('')}</select></label>
      <label><span class="sr-only">Del ${i + 1} kr.</span><input name="kr${i}" type="number" min="0" step="any" inputmode="decimal" placeholder="Kr." value="${c ? c.kr : ''}" /></label>
    </div>`;
  return `<details class="tx-detail hs-cut"><summary>Del op${saved.length || hint ? ' ✓' : ''}</summary>
      <form class="modal-form" data-housing-cut="${esc(key)}" data-total="${total}">

        ${line(rows[0], 0)}${line(rows[1], 1)}
        <div class="mg-form-actions"><button type="submit" class="btn btn-primary btn-sm">Gem</button>${saved.length || hint ? '<button type="button" class="btn btn-ghost btn-sm" data-housing-cut-clear>Fjern opdelingen</button>' : ''}</div>
      </form>
    </details>`;
}

function oneOffCard(m) {
  if (!m.oneOffs.length) return '';
  const sum = m.oneOffs.reduce((t, p) => t - Number(p.beloeb), 0);
  return `<section class="card hs-card">
      <h2 class="card-title">${ONE_OFF}er</h2>
      <p class="card-subtitle">Ikke i Fælles udgifter · i alt ${ore(sum)} kr.</p>
      <ul class="esp-activity">${m.oneOffs
        .map((p) => `<li><div><strong>${esc(p.tekst || '–')}</strong><span>${esc(daDate(p.dato))}${p.cut ? ' · del af posteringen' : ''}</span></div><div class="esp-activity-right"><strong>${ore(p.beloeb)}</strong></div></li>`)
        .join('')}</ul>
    </section>`;
}

function postingsCard(m) {
  // Each bank posting once, its split pieces under it.
  const whole = m.postings.filter((p) => !p.part).sort((a, b) => String(b.dato).localeCompare(String(a.dato)));
  const parts = (p) => m.placed.filter((x) => x.parentKey === p.key);
  const item = (p) => {
    const pieces = parts(p);
    const total = p.cutFrom != null ? -p.cutFrom : p.splitFrom != null ? -p.splitFrom : Number(p.beloeb);
    const where = pieces.length
      ? [...pieces, p].map((x) => `${esc(x.place.post === ONE_OFF ? ONE_OFF : x.place.line || 'Andet')} ${ore(-x.beloeb)}`).join(' · ')
      : esc(p.place.line || 'Andet');
    return `<li class="hs-post"><div><strong>${esc(p.tekst || '–')}</strong><span>${esc(daDate(p.dato))} · ${where}${p.moved ? ' · flyttet' : ''}${p.splitTooBig ? ' · mindre end fordelingen, ikke delt' : ''}</span></div><div class="esp-activity-right"><strong>${ore(total)}</strong></div>${moveSelect(m, p)}${cutForm(m, p, -total)}</li>`;
  };
  const other = (p) => `<li class="hs-post"><div><strong>${esc(p.tekst || '–')}</strong><span>${esc(daDate(p.dato))} · nu under ${esc(p.place.post)}${p.place.line ? `: ${esc(p.place.line)}` : ''}${p.moved ? ' · flyttet' : ''}</span></div><div class="esp-activity-right"><strong>${ore(p.beloeb)}</strong></div>${moveSelect(m, p)}</li>`;
  return `<section class="card hs-card">
      <h2 class="card-title">Posteringer</h2>

      ${whole.length ? `<ul class="esp-activity">${whole.slice(0, 6).map(item).join('')}</ul>` : '<p class="esp-empty">Ingen posteringer endnu.</p>'}
      ${whole.length > 6 ? `<details class="tx-detail"><summary>Ældre posteringer (${whole.length - 6})</summary><ul class="esp-activity">${whole.slice(6).map(item).join('')}</ul></details>` : ''}
      ${m.others.length ? `<details class="tx-detail"><summary>Andre posteringer med kategori Bolig (${m.others.length})</summary>

        <ul class="esp-activity">${[...m.others].sort((a, b) => String(b.dato).localeCompare(String(a.dato))).map(other).join('')}</ul></details>` : ''}
    </section>`;
}

/** Husleje: the loan's rente and bidrag after rentefradrag and the housing costs, kr a month over the whole loan. */
function huslejeCard(state) {
  const view = state.huslejeView === 'table' ? 'table' : 'chart';
  const blocks = (loanBook.loans || [])
    .map((l) => husleje(l, tradeBook.taxRates, { rows: loanBook.housing, coveredTo: bankBook.covered[l.bankAccount], propertyTax: loanBook.propertyTax }, view))
    .filter(Boolean);
  if (!blocks.length) return '';
  // A small icon at the right of the title; tapping it opens the native picker (Tabel / Graf).
  const icon =
    view === 'chart'
      ? '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h11M4 12h16M4 18h7"/></svg>'
      : '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"/></svg>';
  const opt = (id, label) => `<option value="${id}"${view === id ? ' selected' : ''}>${label}</option>`;
  return `<section class="card hs-card">
      <div class="hs-head"><h2 class="card-title">Husleje</h2>
        <label class="view-pick" title="Visning">${icon}<span class="view-pick-caret" aria-hidden="true">▾</span><span class="sr-only">Visning</span><select data-view-select data-view-key="huslejeView">${opt('table', 'Tabel')}${opt('chart', 'Graf')}</select></label>
      </div>
      ${blocks.join('')}</section>`;
}

/** The whole page. */
export function housingPageHtml(state, today) {
  if (!bankBook.ready) return '<section class="card"><h2 class="card-title">Boligudgifter</h2><p class="esp-empty">Bankens posteringer kan ikke læses endnu: log ind, eller upload en Jyske Bank-fil under Overview.</p></section>';
  const m = housingModel(state, today);
  return `${huslejeCard(state)}${statusCard(m)}${paymentsCard(m)}${postingsCard(m)}${oneOffCard(m)}`;
}
