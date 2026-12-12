// Rental business → Årsrapport: one rental's VSO year by year for one owner, as the owner's own
// sheet lays it out, and what goes to Skat against what was reported.
//
//   Indtægter, Ejerudgifter   the income and running costs behind rubrik 111 (rentalTax.js
//                             rentalTaxYear: postings, else the lease and the latest earlier costs)
//   Overskud før renter       rubrik 111
//   Renter                    rubrik 117 (rente + bidrag of the rental's loans, paid terms then plan)
//   Resultat før skat         rubrik 149 = 111 − 117
//   VSO-skat                  VSO_TAX_RATE (22 %) on a positive result kept in the business
//   Resultat efter skat i VSO
//   Skat ved hævning          VSO_WITHDRAWAL_RATE (50 % marginal, the owner's sheet) less the VSO-skat
//   Resultat efter skat personligt
//   Akkumuleret VSO-skat, Akkumuleret skattegæld (the tax still owed on taking it all out), summed
//   from the first VSO year; Pr. måned efter skat = personligt ÷ 12.
// Future years (the next one) use the lease's rent in force and the latest year's costs, and the
// loans' plan; an NPI regulation not yet saved is not in them. These are estimates, shown as plain
// figures (no ≈ in the app, CLAUDE.md).
//
// Indberetning: per year the figures that go to Skat against what was reported:
//   årsopgørelse       rubrik 111, 117 and 149 against the skatteopgoerelse rows (kilde_type
//                      'årsopgørelse'; 117 and 149 stored negative). Rubrik 111 also holds the owner's
//                      other business income, so a difference there is expected when there is one.
//   forskudsopgørelse  felt 221 (overskud før renter; a loss in 435) and 488 (renteudgifter), against
//                      what was typed in from TastSelv (household.forskud[year][owner][felt]), else the
//                      skatteopgoerelse rows with kilde_type 'forskudsopgørelse' (rubrik 111 / 117).
// ✓ within 1 % or 1,000 kr (vsoMatches).

import { vsoAfterTaxYears, vsoMatches } from './rentalTax.js';

/** The rental's figures for an owner in a year, or null (not VSO that year). vso(year) as taxes.js rentalVso. */
function ownerYear(name, owner, year, vso) {
  for (const p of vso(year) || []) {
    if (p.owner !== owner) continue;
    const r = p.rentals.find((x) => x.ejendom === name);
    const o = r && r.owners.find((x) => x.owner === owner);
    if (o) return { o, p };
  }
  return null;
}

/**
 * The årsrapport for a rental and owner over the years asked for (oldest first; years without VSO
 * are left out). skat: the skatteopgoerelse rows; typed: household.forskud ({ year: { owner: { felt: kr } } }).
 * Returns { years, rows: [{ year, income, costs, profit, interest, result, tax, after, extra,
 * personal, taxTotal, extraTotal, monthly, reported: { aars: { 111, 117, 149 }, forskud: { felt, 488 } } }] }.
 */
export function rentalReport({ name, owner, years, vso, skat = [], typed = {} }) {
  const found = years.map((year) => ({ year, f: ownerYear(name, owner, year, vso) })).filter((x) => x.f);
  const after = vsoAfterTaxYears(found.map(({ year, f }) => ({ year, amount: f.o.result.amount })));
  const saved = (year, kilde, rubrik) => {
    const row = (skat || []).find((r) => r.person === owner && Number(r.aar) === year && r.kilde_type === kilde && String(r.rubrik) === rubrik);
    return row ? Number(row.vaerdi) : null;
  };
  const rows = found.map(({ year, f }, i) => {
    const { o } = f;
    const t = after[i];
    const profit = o.profit.amount;
    const loss = profit < 0;
    const feltProfit = loss ? '435' : '221';
    const typedOf = (felt) => {
      const v = ((typed || {})[year] || {})[owner];
      return v && v[felt] != null && Number.isFinite(Number(v[felt])) ? Number(v[felt]) : null;
    };
    const abs = (v) => (v == null ? null : Math.abs(v));
    const forskudProfit = typedOf(feltProfit) ?? abs(saved(year, 'forskudsopgørelse', '111'));
    const forskudInterest = typedOf('488') ?? abs(saved(year, 'forskudsopgørelse', '117'));
    return {
      year,
      income: o.profit.income ?? Math.max(0, profit),
      costs: o.profit.costs ?? 0,
      profit,
      interest: o.interest.amount,
      result: o.result.amount,
      tax: t.tax,
      after: t.after,
      extra: t.extra,
      personal: t.personal,
      taxTotal: t.taxTotal,
      extraTotal: t.extraTotal,
      monthly: t.personal / 12,
      reported: {
        aars: {
          111: { app: profit, skat: saved(year, 'årsopgørelse', '111') },
          117: { app: o.interest.amount, skat: abs(saved(year, 'årsopgørelse', '117')) },
          149: { app: o.result.amount, skat: abs(saved(year, 'årsopgørelse', '149')) },
        },
        forskud: {
          profit: { felt: feltProfit, app: Math.abs(profit), skat: forskudProfit },
          488: { felt: '488', app: o.interest.amount, skat: forskudInterest },
        },
      },
    };
  });
  return { years: rows.map((r) => r.year), rows, rate: after.length ? after[0].rate : null };
}

/** Whether an app figure matches the reported one (rounded to kroner, as on the forms). */
export const reportMatches = (c) => c.skat != null && vsoMatches(Math.round(c.app), c.skat);

function esc(v) {
  return String(v ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
const kr = (v) => {
  const r = Math.round(Number(v) || 0);
  return `${r < 0 ? '−' : ''}${Math.abs(r).toLocaleString('en-US')}`;
};
const pct = (x) => `${Math.round(x * 100)} %`;

/** Card: the årsrapport table, one column per year. */
export function reportCard(report, withdrawalRate) {
  const { rows } = report;
  if (!rows.length) return '<section class="card"><p class="esp-empty">Ikke i virksomhedsordningen</p></section>';
  const cell = (v) => `<td class="num${Math.round(v) < 0 ? ' neg' : ''}">${kr(v)}</td>`;
  const line = (label, pick, cls = '', sign = 1) => `<tr class="${cls}"><td>${esc(label)}</td>${rows.map((r) => cell(sign * pick(r))).join('')}</tr>`;
  const rate = report.rate ?? 0.22;
  return `
    <section class="card" id="rentalReport">
      <h2 class="card-title">Årsrapport</h2>
      <p class="card-subtitle">kr</p>
      <div class="table-wrap"><table class="tx-table mg-table rr-table">
        <thead><tr><th></th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}</tr></thead>
        <tbody>
          ${line('Indtægter', (r) => r.income)}
          ${line('Ejerudgifter', (r) => r.costs, '', -1)}
          ${line('Overskud før renter (111)', (r) => r.profit, 'tx-subtotal')}
          ${line('Renter (117)', (r) => r.interest, '', -1)}
          ${line('Resultat før skat (149)', (r) => r.result, 'tx-subtotal')}
          ${line(`VSO-skat ${pct(rate)}`, (r) => r.tax, '', -1)}
          ${line('Resultat efter skat i VSO', (r) => r.after, 'tx-subtotal')}
          ${line(`Skat ved udtræk ${pct(withdrawalRate - rate)}`, (r) => r.extra, '', -1)}
          ${line('Resultat efter skat personligt', (r) => r.personal, 'tx-subtotal')}
          ${line('Pr. måned efter skat', (r) => r.monthly)}
          ${line('Akkumuleret VSO-skat', (r) => r.taxTotal, 'rr-acc')}
          ${line('Akkumuleret skattegæld', (r) => r.extraTotal, 'rr-acc')}
        </tbody>
      </table></div>
    </section>`;
}

/**
 * Card: what goes to Skat against what was reported, per year. For each rubrik or felt three rows:
 * Beregnet (the app), Indberettet (✓ when it matches) and Forskel (indberettet − beregnet, red),
 * the last only when some year differs.
 */
export function reportedCard(report) {
  const { rows } = report;
  if (!rows.length) return '';
  const blank = '<td class="num muted">–</td>';
  const block = (label, pick) => {
    const cells = rows.map((r) => pick(r));
    const any = cells.some((c) => c.skat != null);
    const differs = cells.some((c) => c.skat != null && !reportMatches(c));
    return `
      <tr class="tx-subtotal"><td>${esc(label)}</td>${cells.map((c) => `<td class="num">${kr(c.app)}</td>`).join('')}</tr>
      <tr class="rr-sub"><td>Indberettet</td>${cells
        .map((c) => (c.skat == null ? blank : `<td class="num">${kr(c.skat)}${reportMatches(c) ? ' <span class="pos">✓</span>' : ''}</td>`))
        .join('')}</tr>
      ${any && differs ? `<tr class="rr-sub"><td>Forskel</td>${cells.map((c) => (c.skat == null || reportMatches(c) ? '<td></td>' : `<td class="num neg">${kr(c.skat - Math.round(c.app))}</td>`)).join('')}</tr>` : ''}`;
  };
  const head = (title) => `<tr class="rr-section"><th colspan="${rows.length + 1}">${esc(title)}</th></tr>`;
  const anyLoss = rows.some((r) => r.reported.forskud.profit.felt === '435');
  return `
    <section class="card" id="rentalReported">
      <h2 class="card-title">Indberetning til Skat</h2>
      <p class="card-subtitle">kr · beregnet mod indberettet</p>
      <div class="table-wrap"><table class="tx-table mg-table rr-table">
        <thead><tr><th></th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}</tr></thead>
        <tbody>
          ${head('Årsopgørelse')}
          ${block('111 Overskud før renter', (r) => r.reported.aars[111])}
          ${block('117 Renteudgifter', (r) => r.reported.aars[117])}
          ${block('149 Resultat', (r) => r.reported.aars[149])}
          ${head('Forskudsopgørelse')}
          ${block(anyLoss ? 'Felt 221 / 435 Overskud før renter' : 'Felt 221 Overskud før renter', (r) => r.reported.forskud.profit)}
          ${block('Felt 488 Renteudgifter', (r) => r.reported.forskud[488])}
        </tbody>
      </table></div>
      <p class="tb-note">✓ som indberettet</p>
    </section>`;
}
