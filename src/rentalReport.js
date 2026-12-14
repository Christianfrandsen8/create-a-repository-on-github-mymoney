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
    if (o) return { o, p, r };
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
    // Where a reported figure was read: typed in from TastSelv, else the saved forskudsopgørelse.
    const forskudFrom = (felt, rubrik) => (typedOf(felt) != null ? 'TastSelv' : saved(year, 'forskudsopgørelse', rubrik) != null ? 'Forskudsopg.' : null);
    const aarsFrom = (rubrik) => (saved(year, 'årsopgørelse', rubrik) != null ? 'Årsopg.' : null);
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
      rate: t.rate,
      // What each figure is made of (the rows' Udregning): income and cost parts by label, the
      // loans' rente and bidrag. Labels lose the year-specific bits so the years line up.
      parts: {
        income: o.profit.parts.filter((x) => x.amount > 0).map(clean),
        costs: o.profit.parts.filter((x) => x.amount <= 0).map(clean),
        interest: o.interest.parts.map(clean),
      },
      costsFrom: f.r.costsFrom,
      reported: {
        aars: {
          111: { app: profit, skat: saved(year, 'årsopgørelse', '111'), kilde: aarsFrom('111') },
          117: { app: o.interest.amount, skat: abs(saved(year, 'årsopgørelse', '117')), kilde: aarsFrom('117') },
          149: { app: o.result.amount, skat: abs(saved(year, 'årsopgørelse', '149')), kilde: aarsFrom('149') },
        },
        forskud: {
          profit: { felt: feltProfit, app: Math.abs(profit), skat: forskudProfit, kilde: forskudFrom(feltProfit, '111') },
          488: { felt: '488', app: o.interest.amount, skat: forskudInterest, kilde: forskudFrom('488', '117') },
        },
      },
    };
  });
  return { years: rows.map((r) => r.year), rows, rate: after.length ? after[0].rate : null };
}

/** A part's label without what differs from year to year (term count, owner share, carried year). */
const clean = (x) => ({ label: String(x.label).replace(/, \d+ terminer/, '').replace(/ · \d+ %$/, '').replace(/ \(som \d{4}\)$/, ''), amount: x.amount });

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

/**
 * Rows that tap open to their Udregning (data-rr-row, the detail rows data-rr-of; toggled in main.js,
 * a click or a double click): sub-rows with the same year columns.
 */
const tap = (key, label, cells, cls = '') =>
  `<tr class="rr-tap ${cls}" data-rr-row="${esc(key)}"><td>${esc(label)} <span class="fs-chev" aria-hidden="true">›</span></td>${cells}</tr>`;
function detail(key, rows, subs) {
  const cells = (sub) =>
    rows
      .map((r) => {
        const v = sub.value(r);
        if (v == null) return '<td class="num muted">–</td>';
        const ok = sub.check && Math.abs(v) < 1 ? ' <span class="pos">✓</span>' : '';
        return `<td class="num${Math.round(v) < 0 ? ' neg' : ''}">${sub.pct ? pct(v) : kr(v)}${ok}</td>`;
      })
      .join('');
  return subs
    .map((sub) =>
      // A sub-row with its own subs taps open too (e.g. Husleje → faktisk mod forventet).
      sub.subs && sub.subs.length
        ? `<tr class="rr-detail rr-tap" data-rr-of="${esc(key)}" data-rr-row="${esc(sub.key)}" hidden><td>${esc(sub.label)} <span class="fs-chev" aria-hidden="true">›</span></td>${cells(sub)}</tr>${detail(sub.key, rows, sub.subs).replace(/class="rr-detail/g, 'class="rr-detail rr-detail2')}${
            // Pr. måned per year: opens Faktisk mod forventet on that year with this line open
            // (the monthly chart, the table and the postings; data-rental-check in main.js).
            sub.check ? `<tr class="rr-detail rr-detail2" data-rr-of="${esc(sub.key)}" hidden><td>Pr. måned</td>${rows
              .map((r) => (sub.subs[0].value(r) == null ? '<td></td>' : `<td class="num"><button type="button" class="sc-link rb-go" data-rental-check="${r.year}:${esc(sub.check)}">${r.year} <span aria-hidden="true">›</span></button></td>`))
              .join('')}</tr>` : ''
          }`
        : `<tr class="rr-detail" data-rr-of="${esc(key)}" hidden><td>${esc(sub.label)}</td>${cells(sub)}</tr>`
    )
    .join('');
}
/**
 * The income parts, with Husleje and Aconto opening to faktisk against forventet from the lease
 * (report.checks[year][id], rentalCheck.js; up to the account's last posting in the current year).
 */
function incomeRows(rows, checks) {
  const ids = { Husleje: 'husleje', Aconto: 'aconto' };
  return partRows(rows, 'income').map((sub) => {
    const id = ids[sub.label];
    const c = (r) => (id && checks && checks[r.year] ? checks[r.year][id] : null);
    if (!id || !rows.some((r) => c(r))) return sub;
    return {
      ...sub,
      key: `income-${id}`,
      check: id,
      subs: [
        { label: 'Faktisk', value: (r) => (c(r) ? c(r).actual : null) },
        { label: 'Forventet', value: (r) => (c(r) ? c(r).expected : null) },
        { label: 'Forskel', value: (r) => (c(r) ? c(r).actual - c(r).expected : null), check: true },
      ],
    };
  });
}
/** The labels of a kind of part over all years, in first-seen order, as sub-rows. */
function partRows(rows, kind, sign = 1) {
  const labels = [];
  for (const r of rows) for (const x of r.parts[kind]) if (!labels.includes(x.label)) labels.push(x.label);
  return labels.map((label) => ({
    label,
    value: (r) => {
      const hit = r.parts[kind].filter((x) => x.label === label);
      return hit.length ? sign * hit.reduce((t, x) => t + x.amount, 0) : null;
    },
  }));
}

/** Card: the årsrapport table, one column per year; every row taps open to how it is worked out. */
export function reportCard(report, withdrawalRate) {
  const { rows } = report;
  if (!rows.length) return '<section class="card"><p class="esp-empty">Ikke i virksomhedsordningen</p></section>';
  const cell = (v) => `<td class="num${Math.round(v) < 0 ? ' neg' : ''}">${kr(v)}</td>`;
  const rate = report.rate ?? 0.22;
  const line = (key, label, pick, subs, cls = '', sign = 1) => `${tap(key, label, rows.map((r) => cell(sign * pick(r))).join(''), cls)}${detail(key, rows, subs)}`;
  const prev = (r, field) => {
    const i = rows.indexOf(r);
    return i > 0 ? rows[i - 1][field] : 0;
  };
  return `
    <section class="card" id="rentalReport">
      <h2 class="card-title">Årsrapport</h2>
      <p class="card-subtitle">kr · › tryk for udregning</p>
      <div class="table-wrap"><table class="tx-table mg-table rr-table">
        <thead><tr><th></th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}</tr></thead>
        <tbody>
          ${line('income', 'Indtægter', (r) => r.income, incomeRows(rows, report.checks))}
          ${line('costs', 'Ejerudgifter', (r) => r.costs, partRows(rows, 'costs'), '', -1)}
          ${line('profit', 'Overskud før renter (111)', (r) => r.profit, [
            { label: 'Indtægter', value: (r) => r.income },
            { label: 'Ejerudgifter', value: (r) => -r.costs },
          ], 'tx-subtotal')}
          ${line('interest', 'Renter (117)', (r) => r.interest, partRows(rows, 'interest', -1), '', -1)}
          ${line('result', 'Resultat før skat (149)', (r) => r.result, [
            { label: 'Overskud før renter', value: (r) => r.profit },
            { label: 'Renter', value: (r) => -r.interest },
          ], 'tx-subtotal')}
          ${line('tax', `VSO-skat ${pct(rate)}`, (r) => r.tax, [
            { label: 'Resultat før skat', value: (r) => Math.max(0, r.result) },
            { label: 'Sats', value: (r) => r.rate, pct: true },
            { label: 'VSO-skat', value: (r) => -r.tax },
          ], '', -1)}
          ${line('after', 'Resultat efter skat i VSO', (r) => r.after, [
            { label: 'Resultat før skat', value: (r) => r.result },
            { label: 'VSO-skat', value: (r) => -r.tax },
          ], 'tx-subtotal')}
          ${line('extra', `Skat ved udtræk ${pct(withdrawalRate - rate)}`, (r) => r.extra, [
            { label: `Resultat × ${pct(withdrawalRate)}`, value: (r) => -Math.max(0, r.result) * withdrawalRate },
            { label: 'Betalt VSO-skat', value: (r) => r.tax },
            { label: 'Skat ved udtræk', value: (r) => -r.extra },
          ], '', -1)}
          ${line('personal', 'Resultat efter skat personligt', (r) => r.personal, [
            { label: 'Resultat efter skat i VSO', value: (r) => r.after },
            { label: 'Skat ved udtræk', value: (r) => -r.extra },
          ], 'tx-subtotal')}
          ${line('monthly', 'Pr. måned efter skat', (r) => r.monthly, [
            { label: 'Efter skat personligt', value: (r) => r.personal },
            { label: '÷ 12', value: (r) => r.monthly },
          ])}
          ${line('taxTotal', 'Akkumuleret VSO-skat', (r) => r.taxTotal, [
            { label: 'Året før', value: (r) => prev(r, 'taxTotal') },
            { label: 'Årets VSO-skat', value: (r) => r.tax },
          ], 'rr-acc')}
          ${line('extraTotal', 'Akkumuleret skattegæld', (r) => r.extraTotal, [
            { label: 'Året før', value: (r) => prev(r, 'extraTotal') },
            { label: 'Årets skat ved udtræk', value: (r) => r.extra },
          ], 'rr-acc')}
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
  // The beregnet row taps open to its parts and where each reported figure was read.
  const block = (key, label, pick, subs) => {
    const cells = rows.map((r) => pick(r));
    const any = cells.some((c) => c.skat != null);
    const differs = cells.some((c) => c.skat != null && !reportMatches(c));
    const source = any ? `<tr class="rr-detail" data-rr-of="${esc(key)}" hidden><td>Indberettet fra</td>${cells.map((c) => `<td class="num muted">${esc(c.kilde || '–')}</td>`).join('')}</tr>` : '';
    return `
      ${tap(key, label, cells.map((c) => `<td class="num">${kr(c.app)}</td>`).join(''), 'tx-subtotal')}${detail(key, rows, subs)}${source}
      <tr class="rr-sub"><td>Indberettet</td>${cells
        .map((c) => (c.skat == null ? blank : `<td class="num">${kr(c.skat)}${reportMatches(c) ? ' <span class="pos">✓</span>' : ''}</td>`))
        .join('')}</tr>
      ${any && differs ? `<tr class="rr-sub"><td>Forskel</td>${cells.map((c) => (c.skat == null || reportMatches(c) ? '<td></td>' : `<td class="num neg">${kr(c.skat - Math.round(c.app))}</td>`)).join('')}</tr>` : ''}`;
  };
  const profitParts = [...partRows(rows, 'income'), ...partRows(rows, 'costs')];
  const interestParts = partRows(rows, 'interest');
  const resultParts = [
    { label: '111 Overskud før renter', value: (r) => r.profit },
    { label: '117 Renteudgifter', value: (r) => -r.interest },
  ];
  const head = (title) => `<tr class="rr-section"><th colspan="${rows.length + 1}">${esc(title)}</th></tr>`;
  const anyLoss = rows.some((r) => r.reported.forskud.profit.felt === '435');
  return `
    <section class="card" id="rentalReported">
      <h2 class="card-title">Indberetning til Skat</h2>
      <p class="card-subtitle">kr · beregnet mod indberettet · › tryk for udregning</p>
      <div class="table-wrap"><table class="tx-table mg-table rr-table">
        <thead><tr><th></th>${rows.map((r) => `<th class="num">${r.year}</th>`).join('')}</tr></thead>
        <tbody>
          ${head('Årsopgørelse')}
          ${block('r111', '111 Overskud før renter', (r) => r.reported.aars[111], profitParts)}
          ${block('r117', '117 Renteudgifter', (r) => r.reported.aars[117], interestParts)}
          ${block('r149', '149 Resultat', (r) => r.reported.aars[149], resultParts)}
          ${head('Forskudsopgørelse')}
          ${block('f221', anyLoss ? 'Felt 221 / 435 Overskud før renter' : 'Felt 221 Overskud før renter', (r) => r.reported.forskud.profit, profitParts)}
          ${block('f488', 'Felt 488 Renteudgifter', (r) => r.reported.forskud[488], interestParts)}
        </tbody>
      </table></div>
      <p class="tb-note">✓ som indberettet</p>
    </section>`;
}
