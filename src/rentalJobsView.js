// "Årlige opgaver" on a rental's page (Properties → the rental): the NPI regulation with its
// calculator, the heat/water settlements and the year-end loan statements. Tables and forms only;
// the rules are in src/rentalJobs.js. Opgaver and Weekly and monthly operations jump here
// (ids rentalRegulation, rentalSettlement, rentalLoanStatements).

import { acontoPaid, loanStatementJob, regulationJob, settlementPeriods } from './rentalJobs.js';

function esc(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
const kr = (v) => Math.round(Number(v) || 0).toLocaleString('en-US');
const day = (iso) => (iso ? `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}` : '–');
const MONTHS = ['jan.', 'feb.', 'mar.', 'apr.', 'maj', 'jun.', 'jul.', 'aug.', 'sep.', 'okt.', 'nov.', 'dec.'];
const npiNum = (v) => Number(v).toLocaleString('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

function regulationBlock(lease, book, today) {
  const r = regulationJob(lease, book, today);
  if (!r) return '';
  const c = r.calc;
  const m = MONTHS[r.indexMonth - 1];
  const late = !r.done && today > r.deadline;
  const rows = [
    ['Husleje nu', `${kr(r.rent)} kr`],
    [`NPI ${m} ${r.indexYear - 1}`, c ? npiNum(c.indexBefore.vaerdi) : '–'],
    [`NPI ${m} ${r.indexYear}`, c ? npiNum(c.index.vaerdi) : '–'],
    ['Ændring', c ? `${((c.factor - 1) * 100).toFixed(2).replace('.', ',')} %` : '–'],
  ];
  const form =
    !r.done && c
      ? `<form class="modal-form" data-rental-rent>
          <input type="hidden" name="lejemaal" value="${esc(lease.id)}" />
          <input type="hidden" name="fra" value="${esc(r.day)}" />
          <div class="form-grid"><div class="form-field"><label>Ny husleje fra ${day(r.day)}</label><input name="kr" type="text" inputmode="numeric" data-thousands value="${kr(c.kr)}" /></div></div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem ny husleje</button></div>
        </form>`
      : '';
  return `<h3 class="ov-group" id="rentalRegulation">NPI-regulering ${r.day.slice(0, 4)}</h3>
      <div class="table-wrap"><table class="tx-table mg-table">
        <tbody>${rows.map(([a, b]) => `<tr><td>${esc(a)}</td><td class="num">${esc(b)}</td></tr>`).join('')}</tbody>
        <tfoot>
          <tr class="mg-housing-total"><td>Ny husleje</td><td class="num">${r.done ? '✓' : c ? `${kr(c.kr)} kr` : '–'}</td></tr>
          <tr><td>Gælder fra</td><td class="num">${day(r.day)}</td></tr>
          <tr><td>Varsel senest</td><td class="num${late ? ' ops-due' : ''}">${day(r.deadline)}</td></tr>
        </tfoot>
      </table></div>
      ${form}`;
}

function settlementBlock(lease, book, today) {
  const periods = settlementPeriods(lease, book, today);
  if (!periods.length) return '';
  const status = (p) => {
    if (!p.ended) return '<td class="num muted">løber</td>';
    if (p.done) {
      const sent = Object.values(p.settled).map((r) => r.sendt).sort().pop();
      return `<td class="num">✓ ${sent ? day(sent) : ''}</td>`;
    }
    return `<td class="num${p.overdue ? ' ops-due' : ''}">mangler</td>`;
  };
  const rows = periods.map((p) => `<tr><td>${day(p.from)}–${day(p.to)}</td><td class="num">${day(p.deadline)}</td>${status(p)}</tr>`).join('');
  const acontoRows = (book.aconto || []).filter((r) => r.lejemaal_id === lease.id);
  const forms = periods
    .filter((p) => p.ended && !p.done)
    .map(
      (p) => `<details class="tx-detail sc-edit"><summary>Registrér ${day(p.from)}–${day(p.to)}</summary>
        <form class="modal-form" data-rental-settlement>
          <input type="hidden" name="lejemaal" value="${esc(lease.id)}" />
          <input type="hidden" name="fra" value="${esc(p.from)}" />
          <input type="hidden" name="til" value="${esc(p.to)}" />
          <input type="hidden" name="types" value="${esc(p.types.filter((t) => !p.settled[t]).join(','))}" />
          <div class="form-grid">${p.types
            .filter((t) => !p.settled[t])
            .map(
              (t) => `<div class="form-field"><label>Forbrug ${esc(t)}</label><input name="forbrug_${esc(t)}" type="text" inputmode="decimal" required /></div>
            <div class="form-field"><label>Aconto ${esc(t)}</label><input name="aconto_${esc(t)}" type="text" inputmode="decimal" value="${acontoPaid(acontoRows, t, p.from, p.to).toFixed(2)}" /></div>`
            )
            .join('')}
            <div class="form-field"><label>Sendt</label><input name="sendt" type="date" value="${esc(today)}" required /></div>
          </div>
          <div class="modal-footer"><button type="submit" class="btn btn-primary">Gem</button></div>
        </form></details>`
    )
    .join('');
  return `<h3 class="ov-group" id="rentalSettlement">Varmeregnskab</h3>
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th>Periode</th><th class="num">Senest</th><th class="num">Sendt</th></tr></thead>
        <tbody>${rows}</tbody>
      </table></div>
      ${forms}`;
}

function loanStatementBlock(loans, today) {
  const j = loanStatementJob(loans, today);
  if (!j) return '';
  return `<h3 class="ov-group" id="rentalLoanStatements">Lånenes årsopgørelse ${j.year}</h3>
      <div class="table-wrap"><table class="tx-table mg-table">
        <thead><tr><th></th><th class="num">Restgæld ${day(`${j.year}-12-31`).slice(0, -5)}</th><th class="num">Betalt</th></tr></thead>
        <tbody>${j.loans
          .map((x) => `<tr><td>${esc(x.loan.name)}</td><td class="num">${x.balance != null ? kr(x.balance) : '–'}${x.done ? '' : ' ≈'}</td><td class="num${!x.done && j.open ? ' ops-due' : ''}">${x.done ? '✓' : 'mangler'}</td></tr>`)
          .join('')}</tbody>
      </table></div>`;
}

/** The card for one rental (ejendom row); '' when it has no jobs. */
export function rentalJobsCard(property, book, loans = [], today = new Date().toISOString().slice(0, 10)) {
  const leases = (book.leases || []).filter((l) => l.ejendom === property.ejendom && l.start_dato <= today && (!l.slut_dato || l.slut_dato >= today));
  const body = [
    ...leases.map((l) => regulationBlock(l, book, today) + settlementBlock(l, book, today)),
    loanStatementBlock(loans.filter((l) => l.ejendom === property.ejendom), today),
  ].join('');
  if (!body.trim()) return '';
  return `<section class="card sc-card" id="rentalJobs">
      <h2 class="card-title">Årlige opgaver</h2>
      ${body}
    </section>`;
}
