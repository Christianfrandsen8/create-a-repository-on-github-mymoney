/**
 * Allocate many postings, then save once.
 *
 * Picking a category on Privatudgifter (`data-private-label`) or "Flyt til" on Boligudgifter
 * (`data-housing-move`) used to save at once: the page was drawn again, the posting jumped to its new
 * category and the open list closed. Now a pick is only noted here; the row is marked and a bar at the
 * bottom offers Fortryd / Gem. Gem hands every pick to the store in one go (one redraw, one sync).
 * The picks survive redraws (cloud sync, coming back to the app): `restorePending` puts them back
 * on the new page.
 */

/** The selects whose pick waits for Gem: attribute → its dataset key. */
export const PENDING_KINDS = {
  'data-private-label': 'privateLabel',
  'data-housing-move': 'housingMove',
};

const pending = new Map(); // `${attr}|${key}` → { attr, key, value }

const id = (attr, key) => `${attr}|${key}`;

/** The default (as drawn) value of a select. */
function drawnValue(sel) {
  const opt = [...sel.options].find((o) => o.defaultSelected) || sel.options[0];
  return opt ? opt.value : '';
}

/** Note a pick; picking the drawn value again takes it back. Returns the number waiting. */
export function notePick(sel) {
  const attr = Object.keys(PENDING_KINDS).find((a) => sel.hasAttribute(a));
  if (!attr) return pending.size;
  const key = sel.getAttribute(attr);
  if (sel.value === drawnValue(sel)) pending.delete(id(attr, key));
  else pending.set(id(attr, key), { attr, key, value: sel.value });
  markRow(sel, pending.has(id(attr, key)));
  return pending.size;
}

export const pendingCount = () => pending.size;

/** Every pick waiting, by kind: { 'data-private-label': { key: value }, 'data-housing-move': { … } }. */
export function pendingByKind() {
  const out = {};
  for (const { attr, key, value } of pending.values()) (out[attr] ||= {})[key] = value;
  return out;
}

export function clearPending() {
  pending.clear();
}

function markRow(sel, on) {
  sel.classList.toggle('pending-pick', on);
  const row = sel.closest('li');
  if (row) row.classList.toggle('pending-row', on);
}

/** After a redraw: put the waiting picks back on the selects still on the page. */
export function restorePending(root) {
  if (!root || !pending.size) return;
  for (const { attr, key, value } of pending.values()) {
    for (const sel of root.querySelectorAll(`select[${attr}="${CSS.escape(key)}"]`)) {
      sel.value = value;
      markRow(sel, true);
    }
  }
}

/** Fortryd: every select back to what the page drew. */
export function resetPending(root) {
  if (root) {
    for (const { attr, key } of pending.values()) {
      for (const sel of root.querySelectorAll(`select[${attr}="${CSS.escape(key)}"]`)) {
        sel.value = drawnValue(sel);
        markRow(sel, false);
      }
    }
  }
  pending.clear();
}

/** The bar at the bottom: "N ændringer", Fortryd and Gem; hidden when nothing waits. */
export function renderPendingBar(doc = document) {
  let bar = doc.getElementById('pendingBar');
  const n = pending.size;
  if (!n) {
    if (bar) bar.hidden = true;
    return;
  }
  if (!bar) {
    bar = doc.createElement('div');
    bar.id = 'pendingBar';
    bar.className = 'update-bar pending-bar';
    bar.setAttribute('role', 'status');
    bar.innerHTML =
      '<span data-pending-text></span><button type="button" class="btn btn-sm pending-undo" data-pending-undo>Fortryd</button><button type="button" class="btn btn-sm" data-pending-save>Gem</button>';
    doc.body.appendChild(bar);
  }
  bar.hidden = false;
  bar.querySelector('[data-pending-text]').textContent = `${n} ${n === 1 ? 'ændring' : 'ændringer'} ikke gemt`;
}
