// "CSV Imports" in Settings: pick files, check the column mapping, import into the database.

import * as cloud from './cloud.js';
import {
  detectSource,
  fieldsFor,
  guessKind,
  guessMapping,
  isMeaningfulTransaction,
  mapHoldingRow,
  mapTransactionRow,
} from './csvImport.js';
import { escapeHtml } from './ui.js';

const PREVIEW_ROWS = 8;
const $ = (id) => document.getElementById(id);

export function initImportView({ store, showToast, enabled }) {
  const section = $('csvSection');
  if (!enabled) {
    $('csvStatusText').textContent =
      'Connect a Supabase database (see README) to import broker CSV files and keep them in one place.';
    $('csvImportBtn').classList.add('hidden');
    return { refresh() {} };
  }

  let current = null; // { file, parsed, profiles, resolve }

  // ---- Import history --------------------------------------------------------

  async function refresh() {
    try {
      const [imports, total] = await Promise.all([cloud.listImports(), cloud.countTransactions()]);
      $('csvStatusText').textContent = `${total.toLocaleString()} transactions stored from ${imports.length} file${
        imports.length === 1 ? '' : 's'
      }. Nordnet exports are recognised automatically; other files can be mapped once and are then remembered.`;
      $('csvImportList').innerHTML = imports
        .map(
          (imp) => `
          <li>
            <div class="import-meta">
              <strong title="${escapeHtml(imp.file_name)}">${escapeHtml(imp.file_name)}</strong>
              <span>${escapeHtml(imp.platform)}${imp.owner ? ` · ${escapeHtml(imp.owner)}` : ''} ·
                ${imp.kind === 'holdings' ? `${imp.inserted_count} holdings` : `${imp.inserted_count} of ${imp.row_count} rows new`} ·
                ${new Date(imp.created_at).toLocaleDateString()}</span>
            </div>
            <button type="button" class="btn btn-ghost btn-sm" data-csv-download="${imp.id}">Download</button>
            <button type="button" class="btn btn-ghost btn-sm" data-csv-delete="${imp.id}">Delete</button>
          </li>`
        )
        .join('');
      section.__imports = imports;
    } catch (err) {
      $('csvStatusText').textContent = `Could not load imports: ${err.message}`;
    }
  }

  $('csvImportList').addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-csv-download], [data-csv-delete]');
    if (!btn) return;
    const id = btn.dataset.csvDownload || btn.dataset.csvDelete;
    const imp = (section.__imports || []).find((i) => i.id === id);
    if (!imp) return;
    try {
      if (btn.dataset.csvDownload) {
        window.location.href = await cloud.downloadImportUrl(imp);
      } else if (window.confirm(`Delete "${imp.file_name}" and the ${imp.inserted_count} rows imported from it?`)) {
        await cloud.deleteImport(imp);
        showToast('Import deleted');
        refresh();
      }
    } catch (err) {
      window.alert(err.message);
    }
  });

  // ---- Mapping modal ---------------------------------------------------------

  function currentMapping() {
    const mapping = {};
    $('csvMapping').querySelectorAll('select[data-field]').forEach((sel) => {
      if (sel.value) mapping[sel.dataset.field] = sel.value;
    });
    return mapping;
  }

  function renderMapping(kind, mapping) {
    const headers = current.parsed.headers;
    $('csvMapping').innerHTML = fieldsFor(kind)
      .map(
        (f) => `
        <div class="form-field">
          <label for="csvMap_${f.key}">${escapeHtml(f.label)}</label>
          <select id="csvMap_${f.key}" data-field="${f.key}">
            <option value="">— not in file —</option>
            ${headers
              .map((h) => `<option value="${escapeHtml(h)}"${mapping[f.key] === h ? ' selected' : ''}>${escapeHtml(h)}</option>`)
              .join('')}
          </select>
        </div>`
      )
      .join('');
  }

  function renderPreview() {
    const kind = $('csvKind').value;
    const mapping = currentMapping();
    const opts = { platform: $('csvPlatform').value.trim() || '—', owner: $('csvOwner').value };
    const rows = current.parsed.rows;
    let cols;
    let mapped;
    if (kind === 'holdings') {
      cols = ['name', 'ticker', 'owner', 'quantity', 'avgCost', 'currentPrice', 'currency'];
      mapped = rows.map((r) => mapHoldingRow(r, mapping, opts)).filter((h) => h.name);
    } else {
      cols = ['trade_date', 'type', 'security_name', 'isin', 'quantity', 'price', 'amount', 'currency'];
      mapped = rows.map((r) => mapTransactionRow(r, mapping, opts)).filter(isMeaningfulTransaction);
    }
    const numeric = new Set(['quantity', 'avgCost', 'currentPrice', 'price', 'amount']);
    const cell = (v) => (v === null || v === undefined || v === '' ? '<span class="muted">–</span>' : escapeHtml(String(v)));
    $('csvPreview').innerHTML = `
      <table>
        <thead><tr>${cols.map((c) => `<th${numeric.has(c) ? ' class="num"' : ''}>${escapeHtml(c.replace('_', ' '))}</th>`).join('')}</tr></thead>
        <tbody>${mapped
          .slice(0, PREVIEW_ROWS)
          .map((m) => `<tr>${cols.map((c) => `<td${numeric.has(c) ? ' class="num"' : ''}>${cell(m[c])}</td>`).join('')}</tr>`)
          .join('')}</tbody>
      </table>
      <p class="csv-preview-note">${mapped.length} of ${rows.length} rows will be imported${
        mapped.length > PREVIEW_ROWS ? ` (first ${PREVIEW_ROWS} shown)` : ''
      }.</p>`;
  }

  function fillSelectors() {
    $('csvPlatformList').innerHTML = store
      .getAllPlatforms()
      .map((p) => `<option value="${escapeHtml(p)}"></option>`)
      .join('');
    $('csvOwner').innerHTML = store
      .getAllOwners()
      .map((o) => `<option value="${escapeHtml(o)}">${escapeHtml(o)}</option>`)
      .join('');
  }

  function openFor(file, parsed, profiles) {
    return new Promise((resolve) => {
      current = { file, parsed, profiles, resolve, busy: false };
      fillSelectors();
      const profile = cloud.findProfile(profiles, parsed.headers);
      const source = detectSource(parsed.headers);
      const kind = profile ? profile.kind : source ? source.kind : guessKind(parsed.headers);
      const mapping = profile ? profile.mapping : guessMapping(parsed.headers, kind);

      $('csvModalSubtitle').textContent = `${file.name} · ${parsed.rows.length} rows${
        profile ? ` · using saved columns "${profile.name}"` : source ? ` · ${source.label}` : ''
      }`;
      $('csvPlatform').value = profile ? profile.platform : (source && source.platform) || '';
      $('csvKind').value = kind;
      $('csvProfileName').value = profile ? profile.name : source ? source.label : '';
      $('csvError').textContent = '';
      $('csvSubmit').disabled = false;
      renderMapping(kind, mapping);
      renderPreview();
      $('csvModal').classList.remove('hidden');
      $('csvPlatform').focus();
    });
  }

  // Closing the modal any way (Cancel, ×, backdrop, Escape) skips the file.
  new MutationObserver(() => {
    if (current && !current.busy && $('csvModal').classList.contains('hidden')) {
      const { resolve } = current;
      current = null;
      resolve(false);
    }
  }).observe($('csvModal'), { attributes: true, attributeFilter: ['class'] });

  $('csvKind').addEventListener('change', () => {
    renderMapping($('csvKind').value, guessMapping(current.parsed.headers, $('csvKind').value));
    renderPreview();
  });
  $('csvMapping').addEventListener('change', renderPreview);
  $('csvPlatform').addEventListener('input', renderPreview);
  $('csvOwner').addEventListener('change', renderPreview);

  $('csvForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!current || current.busy) return;
    const platform = $('csvPlatform').value.trim();
    const kind = $('csvKind').value;
    const mapping = currentMapping();
    if (!platform) {
      $('csvError').textContent = 'Please enter the platform the file comes from.';
      return;
    }
    let problem = '';
    if (kind === 'holdings') {
      if (!mapping.name && !mapping.ticker && !mapping.isin) problem = 'Pick the column with the investment name.';
    } else if (!mapping.trade_date && !mapping.settle_date) {
      problem = 'Pick the column with the date.';
    } else if (!mapping.amount && !mapping.quantity) {
      problem = 'Pick the column with the amount (or the quantity).';
    }
    if (problem) {
      $('csvError').textContent = problem;
      return;
    }

    current.busy = true;
    $('csvSubmit').disabled = true;
    $('csvError').textContent = '';
    $('csvSubmit').textContent = 'Importing…';
    try {
      const result = await cloud.importCsv({
        file: current.file,
        parsed: current.parsed,
        kind,
        platform,
        owner: $('csvOwner').value,
        mapping,
        profileName: $('csvProfileName').value.trim(),
      });
      if (kind === 'holdings') applyHoldings(result.holdings);
      showToast(
        kind === 'holdings'
          ? `Imported ${result.inserted} holdings from ${current.file.name}`
          : `Imported ${result.inserted} new transactions from ${current.file.name}${
              result.skipped ? ` (${result.skipped} already stored or empty)` : ''
            }`
      );
      const { resolve } = current;
      current = null;
      $('csvModal').classList.add('hidden');
      resolve(true);
    } catch (err) {
      $('csvError').textContent = err.message;
      current.busy = false;
      $('csvSubmit').disabled = false;
    } finally {
      $('csvSubmit').textContent = 'Import';
    }
  });

  // Updates existing holdings (same platform, owner and ticker/name) instead of duplicating them.
  function applyHoldings(holdings) {
    const existing = store.getState().holdings;
    for (const h of holdings) {
      const key = (x) => `${x.platform}|${x.owner}|${(x.ticker || x.name).toUpperCase()}`;
      const match = existing.find((x) => key(x) === key({ ...h, ticker: h.ticker.toUpperCase() }));
      store.upsertHolding(match ? { ...match, ...h, id: match.id } : h);
    }
  }

  $('csvImportInput').addEventListener('change', async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = '';
    if (!files.length) return;
    let profiles = [];
    try {
      profiles = await cloud.loadProfiles();
    } catch (err) {
      window.alert(`Could not reach the database: ${err.message}`);
      return;
    }
    for (const file of files) {
      let parsed;
      try {
        parsed = await cloud.readCsvFile(file);
      } catch (err) {
        window.alert(`Could not read ${file.name}: ${err.message}`);
        continue;
      }
      if (!parsed.rows.length) {
        window.alert(`${file.name} has no rows to import.`);
        continue;
      }
      if (await openFor(file, parsed, profiles)) profiles = await cloud.loadProfiles().catch(() => profiles);
    }
    refresh();
  });

  refresh();
  return { refresh };
}
