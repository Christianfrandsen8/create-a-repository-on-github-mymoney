// The view picker used on cards: a small icon at the right of the card title (bars for Graf, a grid
// for Tabel) with ▾; the native select lies over it, invisible, so tapping opens the phone's picker.
// The select carries the state key it sets (data-view-key); main.js handles every picker in one place.
// Use it inside a `.card-head` next to the card title.

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

export const VIEW_ICONS = {
  chart: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 6h11M4 12h16M4 18h7"/></svg>',
  table: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16v14H4zM4 10h16M4 15h16M10 5v14"/></svg>',
};

export const VIEWS = [
  ['table', 'Tabel'],
  ['chart', 'Graf'],
];

/** The view a card shows: state[key] when it is one of the views, else the default. */
export function viewOf(state, key, fallback = 'table') {
  const v = state && state[key];
  return VIEWS.some(([id]) => id === v) ? v : fallback;
}

/** The picker for state[key], showing `view`. */
export function viewPick(key, view, views = VIEWS) {
  return `<label class="view-pick" title="Visning">${VIEW_ICONS[view] || ''}<span class="view-pick-caret" aria-hidden="true">▾</span><span class="sr-only">Visning</span><select data-view-select data-view-key="${esc(key)}">${views
    .map(([id, label]) => `<option value="${id}"${view === id ? ' selected' : ''}>${label}</option>`)
    .join('')}</select></label>`;
}

/** A card title with a picker at its right. */
export function cardHead(title, key, view) {
  return `<div class="card-head"><h2 class="card-title">${title}</h2>${viewPick(key, view)}</div>`;
}

/** The period every Fælles udgifter card and deep dive offers; the card's state key holds the id. */
export const PERIODS = [
  ['12', 'Seneste 12 mdr.'],
  ['last', 'Seneste måned'],
  ['all', 'Hele perioden'],
];

/** A compact period dropdown for state[key] (main.js handles data-shared-period-select). */
export function periodPick(key, current) {
  return `<label class="sc-period"><span class="sr-only">Periode</span><select data-shared-period-select data-period-key="${esc(key)}">${PERIODS.map(
    ([id, label]) => `<option value="${id}"${current === id ? ' selected' : ''}>${label}</option>`
  ).join('')}</select></label>`;
}

/**
 * The page picker at the top of a tab with deep dives (Household spending: Fælles udgifter, Lån,
 * Boligudgifter): a dropdown with the page's name. Each option sets one or more sub views
 * ("spending:mortgage|loan:compare"); main.js handles data-subview-select.
 */
export function pagePick(items, active) {
  return `<label class="page-pick"><span class="sr-only">Side</span><select data-subview-select>${items
    .map((it) => `<option value="${esc(it.value)}"${it.value === active ? ' selected' : ''}>${esc(it.label)}</option>`)
    .join('')}</select></label>`;
}
