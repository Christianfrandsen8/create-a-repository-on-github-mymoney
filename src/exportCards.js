// Excel export for every card with a table (Christian, 2026-12-12): a small download icon at the
// top right of the card; tapping it saves the card's tables as one .xlsx sheet, named after the
// card. Figures go in as numbers (xlsx.js parseCell), headings and subtotal rows in bold. Folded
// rows and tables in closed <details> are included, each further table under its own heading row.
//
// The icon is added by itself to any card that shows a table with at least two rows (a
// MutationObserver after each render), so new cards get it without code of their own. Tables
// inside a form (budget forms and the like) are left out; a card with only those gets no icon.
//
// On a phone the file goes to the share sheet (Gem i Filer, Excel, Mail); elsewhere it downloads.

import { buildXlsx, XLSX_TYPE } from './xlsx.js';

const ICON =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg>';

const BOLD_ROW = /(^|\s)(tx-subtotal|tx-total|sc-total|rr-section|total|subtotal)(\s|$)/;

const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();

/** A cell's text as shown: form fields by their value, icons and screen-reader text left out. */
function cellText(cell) {
  const field = cell.querySelector('select, input:not([type="hidden"]):not([type="checkbox"]):not([type="radio"])');
  if (field) {
    if (field.tagName === 'SELECT') return clean(field.selectedOptions[0]?.textContent);
    return clean(field.value);
  }
  const copy = cell.cloneNode(true);
  copy.querySelectorAll('svg, .sr-only, button, .cat-icon, [aria-hidden="true"]').forEach((n) => n.remove());
  return clean(copy.textContent);
}

/** A table as rows of cell texts ({ cells, bold }), colspans kept as empty cells. */
export function tableRows(table) {
  const rows = [];
  for (const tr of table.querySelectorAll('tr')) {
    if (tr.closest('table') !== table) continue;
    const cells = [];
    for (const cell of tr.children) {
      if (cell.tagName !== 'TD' && cell.tagName !== 'TH') continue;
      cells.push(cellText(cell));
      for (let i = 1; i < (Number(cell.colSpan) || 1); i++) cells.push('');
    }
    while (cells.length && !cells[cells.length - 1]) cells.pop();
    if (!cells.length) continue;
    const allTh = [...tr.children].every((c) => c.tagName === 'TH');
    const bold = tr.parentElement?.tagName === 'THEAD' || allTh || BOLD_ROW.test(tr.className || '');
    rows.push({ cells, bold });
  }
  return rows;
}

const exportable = (table) => !table.closest('form') && table.querySelectorAll('tr').length >= 2;

/** The heading a table sits under inside the card (its details' summary or caption), if any. */
function tableHeading(table, card) {
  const cap = table.caption && clean(table.caption.textContent);
  if (cap) return cap;
  const det = table.closest('details');
  if (det && card.contains(det)) {
    const sum = det.querySelector(':scope > summary');
    if (sum) return cellText(sum);
  }
  return '';
}

/** The card's title as shown, without the pickers beside it. */
export function cardTitle(card) {
  const h = card.querySelector('.card-title, h2, h3');
  return h ? cellText(h) : 'MyMoney';
}

/** The sheet for a card: its tables one under the other, a heading row before each but the first. */
export function cardSheet(card) {
  const tables = [...card.querySelectorAll('table')].filter(exportable);
  const rows = [];
  tables.forEach((t, i) => {
    if (i > 0) {
      rows.push({ cells: [] });
      const head = tableHeading(t, card);
      if (head) rows.push({ cells: [head], bold: true });
    } else {
      const head = tableHeading(t, card);
      if (head && tables.length > 1) rows.push({ cells: [head], bold: true });
    }
    rows.push(...tableRows(t));
  });
  return { name: cardTitle(card), rows };
}

const fileName = (title) => {
  const d = new Date();
  const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  return `${`MyMoney ${title}`.replace(/[\\/:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim()} ${day}.xlsx`;
};

function download(blob, name) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  setTimeout(() => {
    a.remove();
    URL.revokeObjectURL(url);
  }, 10000);
}

/** Save the card's tables as .xlsx: the share sheet on a phone, a download elsewhere. */
export async function exportCard(card) {
  const sheet = cardSheet(card);
  const name = fileName(sheet.name);
  const blob = new Blob([buildXlsx([sheet])], { type: XLSX_TYPE });
  const touch = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
  if (touch && typeof File === 'function' && navigator.canShare) {
    const file = new File([blob], name, { type: XLSX_TYPE });
    if (navigator.canShare({ files: [file] })) {
      try {
        await navigator.share({ files: [file] });
        return;
      } catch (err) {
        if (err && err.name === 'AbortError') return;
      }
    }
  }
  download(blob, name);
}

/** Add the icon to every card under root that shows a table and has none yet. */
export function addExportButtons(root = document) {
  for (const card of root.querySelectorAll('.card')) {
    const has = card.querySelector(':scope > .xlsx-btn');
    const ok = [...card.querySelectorAll('table')].some((t) => exportable(t) && t.closest('.card') === card);
    if (ok && !has) {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'xlsx-btn';
      b.setAttribute('data-xlsx-export', '');
      b.title = 'Eksportér til Excel';
      b.setAttribute('aria-label', 'Eksportér til Excel');
      b.innerHTML = ICON;
      card.prepend(b);
    } else if (!ok && has) has.remove();
  }
}

/** Watch the page for new cards and handle the icon's taps. Call once at start. */
export function initCardExport() {
  let queued = false;
  const run = () => {
    queued = false;
    addExportButtons(document);
  };
  new MutationObserver(() => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(run);
  }).observe(document.body, { childList: true, subtree: true });
  run();
  document.addEventListener('click', (e) => {
    const btn = e.target.closest && e.target.closest('[data-xlsx-export]');
    if (!btn) return;
    e.preventDefault();
    e.stopPropagation();
    const card = btn.closest('.card');
    if (card) exportCard(card).catch((err) => console.error('Excel export failed', err));
  });
}
