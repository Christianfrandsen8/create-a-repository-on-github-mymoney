// Household spending (Both) → Jyske Bank: monthly upload of the bank's transactions.
// In Danish, like the bank's own export.
import { bankBook } from './bankBook.js';
import { daDate, uploadDue } from './bankImport.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Danish amount with øre: 1.234,56 and a real minus sign.
const kr = (v) => {
  const n = Number(v) || 0;
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
};

const MONTHS = ['januar', 'februar', 'marts', 'april', 'maj', 'juni', 'juli', 'august', 'september', 'oktober', 'november', 'december'];
const monthName = (iso) => `${MONTHS[Number(iso.slice(5, 7)) - 1]} ${iso.slice(0, 4)}`;

const accountLabel = (nr, name) => (name ? `${esc(name)} (${esc(nr)})` : esc(nr));

function pendingBlock(p) {
  const { parsed } = p;
  if (parsed.errors.length) {
    return `<div class="bk-pending bk-bad"><strong>${esc(p.file.name)} kan ikke bruges</strong><ul>${parsed.errors
      .slice(0, 5)
      .map((e) => `<li>${esc(e)}</li>`)
      .join('')}</ul><button type="button" class="btn btn-sm" data-bank-cancel>Luk</button></div>`;
  }
  const head = `<p><strong>${esc(p.file.name)}</strong><br>${daDate(parsed.period.fra)}–${daDate(parsed.period.til)} · ${parsed.accounts
    .map((a) => accountLabel(a.konto_nummer, a.konto_navn))
    .join(', ')}</p>`;
  if (p.gaps.length) {
    return `<div class="bk-pending bk-bad">${head}<p><strong>Afvist: der mangler dage.</strong> ${p.gaps
      .map((g) => `${accountLabel(g.konto_nummer, g.konto_navn)} mangler ${daDate(g.fra)}–${daDate(g.til)}`)
      .join('; ')}. Eksportér fra ${daDate(p.gaps[0].fra)} eller tidligere; posteringer, der allerede er gemt, springes over.</p>
      <button type="button" class="btn btn-sm" data-bank-cancel>Luk</button></div>`;
  }
  const preview = p.fresh
    .slice(0, 8)
    .map((r) => `<tr><td>${daDate(r.dato)}</td><td>${esc(r.tekst)}</td><td class="num">${kr(r.beloeb)}</td></tr>`)
    .join('');
  return `<div class="bk-pending">${head}
      <p>${parsed.rows.length} posteringer: <strong>${p.fresh.length} nye</strong>, ${p.duplicates.length} findes allerede og springes over.</p>
      ${p.loanPayments.length ? `<p><strong>Registreres også på lånet:</strong></p><ul>${p.loanPayments
        .map((u) => `<li>Termin ${Number(u.termin.slice(5, 7))}.${u.termin.slice(0, 4)}: ${kr(u.ydelse)} → rente ${kr(u.rente)}, bidrag ${kr(u.bidrag)}, afdrag ${kr(u.afdrag)}, restgæld ${kr(u.restgaeld)}</li>`)
        .join('')}</ul>` : ''}
      ${preview ? `<div class="table-wrap"><table class="tx-table bk-table"><tbody>${preview}</tbody></table></div>${p.fresh.length > 8 ? `<p class="card-subtitle">… og ${p.fresh.length - 8} flere</p>` : ''}` : ''}
      <div class="modal-footer">
        <button type="button" class="btn" data-bank-cancel>Annuller</button>
        <button type="button" class="btn btn-primary" data-bank-save ${bankBook.busy ? 'disabled' : ''}>${bankBook.busy ? 'Gemmer…' : 'Gem'}</button>
      </div>
    </div>`;
}

/** The card: the monthly prompt, how far each account is covered, and the upload. */
export function bankImportCard(today = new Date().toISOString().slice(0, 10)) {
  if (!bankBook.ready) return '';
  const due = uploadDue(bankBook.covered, today);
  const accounts = Object.entries(bankBook.covered).sort((a, b) => a[0].localeCompare(b[0]));
  const last = bankBook.imports[0];
  const status = accounts.length
    ? `<ul class="bk-accounts">${accounts
        .map(([nr, til]) => `<li><span>${accountLabel(nr, bankBook.accountNames[nr])}</span><span>til og med ${daDate(til)}</span></li>`)
        .join('')}</ul>`
    : '<p class="esp-empty">Ingen posteringer endnu. Upload den første eksport fra Jyske Netbank.</p>';
  const prompt = due
    ? `<div class="bk-due"><strong>Tid til at uploade posteringerne for ${esc(monthName(due.until))}</strong><span>Eksportér fra Jyske Netbank til og med ${daDate(due.until)} eller senere${
        due.accounts.length ? `, startende senest ${daDate(due.accounts.map((a) => a.til).sort()[0])}` : ''
      }.</span></div>`
    : '';
  return `
    <section class="card" id="bankUpload">
      <h2 class="card-title">Jyske Bank: posteringer</h2>
      <p class="card-subtitle">Upload en gang om måneden. ${last ? `Senest uploadet ${daDate(String(last.oprettet).slice(0, 10))}.` : ''}</p>
      ${prompt}
      ${status}
      ${bankBook.pending ? pendingBlock(bankBook.pending) : `<button type="button" class="btn ${due ? 'btn-primary' : ''} bk-file" data-bank-pick>Vælg fil fra Jyske Bank</button>`}
      <details class="tx-detail">
        <summary>Sådan eksporterer du</summary>
        <p class="card-subtitle">Log på Jyske Netbank i Safari → vælg kontoen (eller alle konti) → Posteringer → vælg periode fra dagen efter "til og med" ovenfor → Eksportér som CSV → Del → Gem i Filer. Upload så filen her. Overlap er fint: posteringer, der allerede er gemt, springes over. Filnavnet skal beholde perioden (fx …_2026-11-01-2026-12-06.csv).</p>
      </details>
    </section>`;
}
