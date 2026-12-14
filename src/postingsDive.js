// A row's deep dive, shared by every list of categories in the app (cards 1 and 2 of Household
// spending, Boligudgifter, Privatudgifter, Rental business → Faktisk mod forventet): a small bar
// chart of the row's money per month, then its postings, newest first, with their count and sum.
// Pure HTML strings, no state. Styles: .sc-tx-chart and .sc-tx-list in styles.css.

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const kr = (v) => Math.round(Number(v) || 0).toLocaleString('da-DK');
const MON = ['j', 'f', 'm', 'a', 'm', 'j', 'j', 'a', 's', 'o', 'n', 'd'];
const shortDate = (d) => `${Number(d.slice(8, 10))}.${Number(d.slice(5, 7))}.${d.slice(2, 4)}`;

/** Sums per month: [{ month, kr }] for the months given (oldest first), kr = value(posting). */
export function sumByMonth(list = [], months = [], value = (x) => Number(x.kr) || 0) {
  const out = new Map(months.map((m) => [m, 0]));
  for (const x of list) {
    const m = String(x.dato).slice(0, 7);
    if (out.has(m)) out.set(m, out.get(m) + value(x));
  }
  return months.map((m) => ({ month: m, kr: out.get(m) }));
}

/**
 * Bars per month with kr on each. `budget`: kr a month drawn dashed across every bar, or per bar
 * (bars[i].budget, e.g. the rent due that month); a bar over its budget is red when `overIsBad`.
 * `fmt` formats kr (the page's own: the Rental business tab writes 10,000).
 */
export function monthBars(bars = [], { budget = 0, overIsBad = true, fmt = kr } = {}) {
  if (!bars.length) return '';
  // Large figures in thousands on the bars (10k), so twelve of them fit side by side on a phone.
  const big = Math.max(...bars.map((b) => Math.abs(b.kr))) >= 10000;
  const label = (v) => (big ? `${Math.round(v / 1000)}k` : fmt(v));
  const budgetOf = (b) => Number(b.budget ?? budget) || 0;
  const top = Math.max(1, ...bars.map((b) => Math.max(b.kr, budgetOf(b))));
  const pct = (v) => `${Math.max(0, Math.min(100, (v / top) * 100)).toFixed(1)}%`;
  return `<div class="sc-tx-chart" role="img" aria-label="Pr. måned">${bars
    .map((b) => {
      const bud = budgetOf(b);
      const over = overIsBad && bud > 0 && b.kr > bud + 0.5;
      return `<span class="sc-tx-col"><small>${Math.abs(b.kr) >= 0.5 ? label(b.kr) : ''}</small><span class="sc-tx-track"><i${over ? ' class="over"' : ''} style="height:${pct(b.kr)}"></i>${bud > 0 ? `<b class="sc-tx-budget" style="bottom:${pct(bud)}"></b>` : ''}</span><small>${MON[Number(b.month.slice(5, 7)) - 1]}</small></span>`;
    })
    .join('')}</div>`;
}

/**
 * Forventet and faktisk side by side per month (Christian, 2026-12-12: rent and aconto): a light bar
 * for what was due, a solid one for what came in; a month that differs by 1 kr or more is red (bar,
 * figure and month), its figure the difference. bars: [{ month: 'YYYY-MM', expected, actual }].
 */
export function pairBars(bars = [], { fmt = kr } = {}) {
  if (!bars.length) return '';
  const big = Math.max(...bars.map((b) => Math.max(Math.abs(b.expected), Math.abs(b.actual)))) >= 10000;
  const label = (v) => (big ? `${Math.round(v / 1000)}k` : fmt(v));
  const top = Math.max(1, ...bars.map((b) => Math.max(b.expected, b.actual)));
  const pct = (v) => `${Math.max(0, Math.min(100, (v / top) * 100)).toFixed(1)}%`;
  return `<div class="sc-tx-chart pair-chart" role="img" aria-label="Forventet og faktisk pr. måned">${bars
    .map((b) => {
      const diff = b.actual - b.expected;
      const off = Math.abs(diff) >= 1;
      const top = off ? `${diff > 0 ? '+' : '−'}${label(Math.abs(diff))}` : '✓';
      return `<span class="sc-tx-col${off ? ' off' : ''}"><small>${top}</small><span class="sc-tx-track"><i class="exp" style="height:${pct(b.expected)}"></i><i class="act${off ? ' over' : ''}" style="height:${pct(b.actual)}"></i></span><small>${MON[Number(b.month.slice(5, 7)) - 1]}</small></span>`;
    })
    .join('')}</div><p class="tb-note pair-legend"><span class="pair-key exp"></span> Forventet <span class="pair-key act"></span> Faktisk <span class="pair-key over"></span> Forskel</p>`;
}

/**
 * The postings: date, text (½ for a joint posting counted half), kr; then the count and sum.
 * list: [{ dato, tekst, kr, half, edit }]. `edit`: the dropdown that relabels the posting, shown
 * when the posting is tapped (.sc-tx-editable, toggled in main.js).
 */
export function postingsList(list = [], fmt = kr) {
  if (!list.length) return '';
  const sum = list.reduce((t, x) => t + (Number(x.kr) || 0), 0);
  return `<ul class="sc-tx-list">${list
    .map((x) => `<li${x.edit ? ' class="sc-tx-editable" tabindex="0" role="button" aria-expanded="false"' : ''}><span class="sc-tx-date">${esc(shortDate(String(x.dato)))}</span><span class="sc-tx-text">${esc(x.tekst || '–')}${x.half ? ' <small>½</small>' : ''}</span><span class="num">${fmt(x.kr)}</span>${x.edit ? `<div class="sc-tx-edit">${x.edit}</div>` : ''}</li>`)
    .join('')}<li class="sc-tx-sum"><span></span><span>${list.length} postering${list.length === 1 ? '' : 'er'}</span><span class="num">${fmt(sum)}</span></li></ul>`;
}

/** Bank postings (beloeb, money out negative) as spending, positive: the shape postingsList takes. */
export const asSpending = (list = []) => list.map((x) => ({ dato: x.dato, tekst: x.tekst, kr: -(Number(x.beloeb) || 0), half: !!x.paidBy }));
