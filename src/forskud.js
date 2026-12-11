// Forskudsopgørelse: what to type in TastSelv for a coming (or the current) year, per person,
// worked out from the app's own data. One row per field on SKAT's forskudsopgørelse:
//
//   felt 201  Lønindkomst før AM-bidrag (årsopgørelse rubrik 11). Janne: the Demant salary of each
//             month (demant_salaries) minus the §7P purchase, which is paid out of the gross salary
//             (bruttolønsordning) and so is not taxed as wages. Christian: not in the app.
//   felt 483  Renteudgifter til realkreditinstitutter (rubrik 41): rente + bidrag of the year's terms
//             from the loans' payment plans, a joint loan half each (as mortgageDeductionYear).
//   felt 218  Lejeindtægt ved udlejning gennem platform (rubrik 37): what guests paid on Airbnb, the
//             person's share, before the bundfradrag (SKAT applies the bundfradrag and the 40 %).
//   felt 481  Renteudgifter, pengeinstitut (rubrik 42); felt 485 anden gæld, e.g. SU (rubrik 44);
//   felt 461  Servicefradrag (rubrik 461): typed in, or last year's årsopgørelse.
//   felt 501  Udbytte (rubrik 61 Danish and 63 foreign shares in a Danish depot).
//   felt 502  Gevinst/tab på aktier optaget til handel (rubrik 66): shares sold, Demant sales (§7P:
//             the full sale value) and other share income typed in.
//   felt 345  Gevinst/tab på aktiebaserede investeringsselskaber, lager (rubrik 345): ETFs on SKAT's
//             positive list, the change in value over the year.
//   felt 347, 417, 429 (aldersopsparing via the employer, befordring, rejseudgifter) are not in
//             the app: always shown, with the figure typed in from TastSelv (household.forskud).
//   Virksomhed (Christian's own business, always shown for him): 221 overskud før renter (rubrik
//             111; a loss in 435), 237 renteindtægter and 488 renteudgifter (rubrik 117) in the
//             business. 221/435 and 488 come from the rentals under virksomhedsskatteordningen
//             (rentalTax.js: rent less running costs, and the rental loans' rente + bidrag); else typed in. 347 is rubrik 347 on the årsopgørelse.
//             (Felt 184 picks the virksomhedsordning; it is a choice, not an amount, so not here.)
//   Grundskyld and ejendomsværdiskat are not typed in: SKAT works them out from the valuation and
//   collects them through the wages. Shown as a check (no felt), from ejendomsskat.js.
//
// A figure for a year that has not started (shares, Airbnb) is the year before's (the current year
// at the latest prices), marked as an estimate (est). The forskudsopgørelse already saved in the
// skatteopgoerelse table (kilde_type forskudsopgørelse, by its rubrik) is shown beside each figure.
// Field numbers checked against skat.dk and banks' guides, December 2026.

export const FORSKUD_FIELDS = [
  { id: 'wage', felt: '201', rubrik: '11', post: 'Løn før AM-bidrag', always: true },
  { id: 'pension', felt: '347', rubrik: '347', post: 'Aldersopsparing via løn', always: true },
  { id: 'interest', felt: '483', rubrik: '41', post: 'Realkreditrenter', always: true, deduction: true },
  { id: 'bankInterest', felt: '481', rubrik: '42', post: 'Renter, bank', deduction: true },
  { id: 'otherInterest', felt: '485', rubrik: '44', post: 'Renter, anden gæld', deduction: true },
  { id: 'commute', felt: '417', rubrik: '51', post: 'Befordring', always: true, deduction: true },
  { id: 'travel', felt: '429', rubrik: '', post: 'Rejseudgifter', always: true, deduction: true },
  { id: 'service', felt: '461', rubrik: '461', post: 'Servicefradrag', deduction: true },
  { id: 'rental', felt: '218', rubrik: '37', post: 'Udlejning via platform' },
  { id: 'dividends', felt: '501', rubrik: ['61', '63'], post: 'Udbytte' },
  { id: 'shares', felt: '502', rubrik: '66', post: 'Aktier, gevinst/tab' },
  { id: 'etfs', felt: '345', rubrik: '345', post: 'ETF’er (lager)' },
  // Christian's own business (selvstændig): typed in from TastSelv, under their own heading.
  { id: 'business', felt: '221', rubrik: '111', post: 'Overskud før renter', always: ['Christian'], group: 'business' },
  { id: 'businessLoss', felt: '435', rubrik: '', post: 'Underskud', always: ['Christian'], group: 'business', deduction: true },
  { id: 'businessIncome', felt: '237', rubrik: '', post: 'Renteindtægter', always: ['Christian'], group: 'business' },
  { id: 'businessInterest', felt: '488', rubrik: '117', post: 'Renteudgifter', always: ['Christian'], group: 'business', deduction: true },
  { id: 'grundskyld', felt: '', rubrik: '', post: 'Grundskyld', check: true },
  { id: 'vaerdiskat', felt: '', rubrik: '', post: 'Ejendomsværdiskat', check: true },
];

/** A share-tax row (from shareTaxYear) → the field it belongs in. */
function shareField(source, row) {
  if (row.label === 'ETFs and funds') return 'etfs';
  if (row.label === 'Dividends') return 'dividends';
  return 'shares';
}

/**
 * Taxable benefits on a person's payslip: part of the A-indkomst (årsopgørelse rubrik 11) though
 * never paid out, so they count in felt 201 on top of the salary. Janne: "1173 Fri telefon m.m."
 * on the Demant payslip, 291,67 kr a month (3.208,37 kr Jan–Nov 2026). The phone itself is paid by
 * the employer, so it has no budget line (EMPLOYER_PAID in sharedCosts.js).
 */
export const EMPLOYER_BENEFITS = { Janne: [{ label: 'Fri telefon m.m.', monthly: 291.67, from: 2026 }] };

/** The benefits' parts for a year: monthly × months (12 when not given). */
export function benefitParts(person, year, months = 12) {
  return (EMPLOYER_BENEFITS[person] || []).filter((b) => year >= b.from).map((b) => ({ label: `${b.label}, ${months} mdr.`, amount: Math.round(b.monthly * months) }));
}

/** Wages for a year from the salary history: each month's gross salary minus the §7P purchase. */
export function wageForYear(salaries, year, helpers) {
  const w = wageBreakdown(salaries, year, helpers);
  return w ? w.gross - w.contribution : null;
}

/** The year's gross salary and §7P purchases from the salary history, and how many months are covered. */
export function wageBreakdown(salaries, year, { salaryFor, contribution }) {
  let gross = 0;
  let paid = 0;
  let months = 0;
  for (let m = 1; m <= 12; m += 1) {
    const row = salaryFor(salaries, `${year}-${String(m).padStart(2, '0')}-08`);
    if (!row) continue;
    gross += Number(row.grossSalary);
    paid += contribution(row);
    months += 1;
  }
  return months ? { gross, contribution: paid, months } : null;
}

/**
 * The fields of the card: the built-in ones and the ones added on the card
 * (household.forskudFields = [{ felt, post }]), which are always shown and typed in from TastSelv.
 */
export function forskudFields(custom = []) {
  const have = new Set(FORSKUD_FIELDS.map((f) => f.felt));
  const own = (custom || [])
    .filter((c) => c && /^\d{1,4}$/.test(String(c.felt)) && !have.has(String(c.felt)))
    .map((c) => ({ id: `x-${c.felt}`, felt: String(c.felt), rubrik: '', post: String(c.post || `Felt ${c.felt}`), always: true, custom: true }));
  return [...FORSKUD_FIELDS, ...own];
}

/** Danish labels for the share-tax rows (taxes.js shareTaxYear uses English). */
const SHARE_LABELS = { 'Shares sold': 'Solgte aktier', 'ETFs and funds': 'ETF’er, årets ændring', Dividends: 'Udbytte', 'Demant sale': 'Demant salg' };

/**
 * The rows of the forskudsopgørelse card.
 *   people        the persons shown, e.g. ['Janne', 'Christian']
 *   year          the year of the forskudsopgørelse
 *   wages         { person: { amount, est } }
 *   mortgage      mortgageDeductionYear(year) or null
 *   shares        shareTaxYear(...) for `sharesYear`
 *   sharesYear    the year those figures are from (≠ year: an estimate)
 *   rentals       airbnbTax(...) for `rentalsYear`
 *   rentalsYear
 *   propertyTax   { person: ejendomsskatForOwner(book, year, person) or null }
 *   business      vsoYear(...) from rentalTax.js: [{ owner, profit, interest }] ({ amount, est, parts })
 *   skat          rows of skatteopgoerelse (any year; this year's forskudsopgørelse is used)
 *   typed         { person: { felt: kr } }: what TastSelv shows now, typed in (household.forskud[year])
 *   kilde         which skatteopgoerelse rows give `skat`: 'forskudsopgørelse' (now) or 'årsopgørelse' (a past year)
 * Returns [{ id, felt, rubrik, post, check, cells: { person: { amount, est, skat } } }]: amount is
 * the app's figure (null when it has none), skat what the forskudsopgørelse says. Fields with no
 * figure for anyone are left out, except the `always` ones.
 */
export function forskudRows({ people, year, wages = {}, mortgage = null, shares = [], sharesYear = year, rentals = [], rentalsYear = year, propertyTax = {}, business = [], skat = [], typed = {}, kilde = 'forskudsopgørelse', keepAll = false, fields = FORSKUD_FIELDS }) {
  const cells = Object.fromEntries(fields.map((f) => [f.id, {}]));
  // Each figure keeps its parts ({ label, amount }): what the card shows when its row is tapped.
  const put = (id, person, amount, est = false, parts = null) => {
    if (amount == null || !Number.isFinite(amount)) return;
    const c = cells[id][person] || { amount: 0, est: false, parts: [] };
    c.amount += amount;
    c.est = c.est || est;
    c.parts.push(...(parts || [{ label: fields.find((f) => f.id === id).post, amount }]));
    cells[id][person] = c;
  };
  const tag = (label, basisYear) => (basisYear !== year ? `${label} (${basisYear})` : label);
  for (const p of people) {
    const w = wages[p];
    if (w && w.amount != null) put('wage', p, w.amount, w.est, w.parts);
    const m = mortgage && mortgage.people.find((x) => x.owner === p);
    if (m && m.cost) put('interest', p, m.cost, false, m.parts);
    const s = shares.find((x) => x.owner === p);
    for (const src of s ? s.sources : []) {
      for (const r of src.rows) {
        const what = r.auto ? `Demant salg ${r.sub || ''}`.trim() : `${src.label}: ${SHARE_LABELS[r.label] || r.label}`;
        put(shareField(src, r), p, r.amount, sharesYear !== year, [{ label: tag(what, sharesYear), amount: r.amount }]);
      }
    }
    const r = rentals.find((x) => x.owner === p);
    if (r && r.income) {
      const parts = (r.listings || []).map((l) => ({ label: tag(`Airbnb ${l.label}${l.share < 1 ? ` ${Math.round(l.share * 100)} %` : ''}`, rentalsYear), amount: l.income }));
      put('rental', p, r.income, rentalsYear !== year, parts.length ? parts : null);
    }
    // Rentals under virksomhedsskatteordningen: overskud før renter (a loss in 435) and renteudgifter.
    const b = business.find((x) => x.owner === p);
    if (b) {
      if (Math.round(b.profit.amount)) put(b.profit.amount < 0 ? 'businessLoss' : 'business', p, Math.abs(b.profit.amount), b.profit.est, b.profit.amount < 0 ? b.profit.parts.map((x) => ({ ...x, amount: -x.amount })) : b.profit.parts);
      if (Math.round(b.interest.amount)) put('businessInterest', p, b.interest.amount, b.interest.est, b.interest.parts);
    }
    const t = propertyTax[p];
    if (t) {
      const own = t.lines.filter((l) => l.via === 'loen');
      const est = own.some((l) => l.calculated || l.carried);
      const sum = (post) => own.filter((l) => l.post === post).reduce((a, l) => a + l.amount, 0);
      const parts = (post) => own.filter((l) => l.post === post).map((l) => ({ label: l.calculated ? 'Beregnet af grundlag' : l.source || l.kind || post, amount: l.amount }));
      if (sum('Grundskyld')) put('grundskyld', p, sum('Grundskyld'), est, parts('Grundskyld'));
      if (sum('Ejendomsværdiskat')) put('vaerdiskat', p, sum('Ejendomsværdiskat'), est, parts('Ejendomsværdiskat'));
    }
  }
  const saved = (skat || []).filter((r) => r.kilde_type === kilde && Number(r.aar) === year);
  return fields.map((f) => {
    const out = {};
    for (const p of people) {
      const c = cells[f.id][p];
      // A field can gather several rubrikker (udbytte: 61 Danish and 63 foreign shares in a Danish depot).
      const rubs = [].concat(f.rubrik || []);
      const found = saved.filter((r) => r.person === p && rubs.includes(String(r.rubrik)));
      const s = found.length ? { vaerdi: found.reduce((t, r) => t + Number(r.vaerdi), 0), rubrik: found.map((r) => r.rubrik).join('+') } : null;
      const t = typed[p] && f.felt ? typed[p][f.felt] : null;
      if (!c && !s && t == null) continue;
      // A fradrag is stored with the form's sign (negative); the card shows amounts as typed.
      // What was typed in from TastSelv wins over the skatteopgoerelse row.
      const skatValue = t != null && Number.isFinite(Number(t)) ? Number(t) : s ? (f.deduction ? Math.abs(Number(s.vaerdi)) : Number(s.vaerdi)) : null;
      const skatFrom = skatValue == null ? null : t != null ? 'Indtastet fra TastSelv' : `${kilde === 'årsopgørelse' ? 'Årsopgørelse' : 'Forskudsopgørelse'} ${year}, rubrik ${s.rubrik}`;
      out[p] = { amount: c ? Math.round(c.amount) : null, est: Boolean(c && c.est), skat: skatValue, ...(skatFrom ? { skatFrom } : {}), ...(c ? { parts: c.parts } : {}) };
    }
    return { ...f, cells: out };
  }).filter((r) => keepAll || hasFigure(r));
}

/** A row worth showing: an `always` field, or one with any figure (suggestion, TastSelv or last year). */
export const hasFigure = (r) =>
  Boolean(r.always) || Object.values(r.cells).some((c) => (c.amount != null && Math.abs(c.amount) >= 1) || c.skat != null || c.last != null);

/** Whether a saved figure matches the suggestion: within 2 % or 500 kr. */
export const forskudMatches = (amount, skat) => amount != null && skat != null && Math.abs(amount - skat) <= Math.max(500, Math.abs(amount) * 0.02);

/**
 * Adds last year to the rows: each cell gets `last` (the årsopgørelse when it is saved, else the
 * app's own figure for that year) and `lastYear`. A field the app has no figure for takes last
 * year's as its suggestion, marked as an estimate. `older`: rows of an earlier year still, used for
 * a field last year has nothing for (its year shown beside the figure).
 */
export function withLastYear(rows, lastRows, lastYear, older = null, olderYear = null) {
  const pickCell = (list, id, p) => (list && list.find((r) => r.id === id)?.cells[p]) || null;
  const pick = (list, id, p) => {
    const c = pickCell(list, id, p);
    if (!c) return null;
    const v = c.skat != null ? c.skat : c.amount;
    return v == null || Math.abs(v) < 1 ? null : Math.round(v);
  };
  // Where last year's figure comes from: the årsopgørelse's rubrik, else the app's own parts.
  const sourceOf = (list, id, p, y) => {
    const c = pickCell(list, id, p);
    if (!c) return [];
    if (c.skat != null) return [{ label: c.skatFrom, amount: c.skat }];
    // Shown under that year's heading, so the year is not repeated in each label.
    return (c.parts || []).map((x) => ({ ...x, label: x.label.replace(` (${y})`, '') }));
  };
  // `rows` should hold every field (forskudRows keepAll), so a field only last year has comes in too.
  return rows.map((r) => {
    const cells = {};
    const people = new Set([...Object.keys(r.cells), ...lastRows.flatMap((x) => (x.id === r.id ? Object.keys(x.cells) : [])), ...(older || []).flatMap((x) => (x.id === r.id ? Object.keys(x.cells) : []))]);
    for (const p of people) {
      const c = { amount: null, est: false, skat: null, ...(r.cells[p] || {}) };
      let last = pick(lastRows, r.id, p);
      let from = last == null ? null : lastYear;
      let lastParts = last == null ? [] : sourceOf(lastRows, r.id, p, lastYear);
      if (last == null && older) {
        last = pick(older, r.id, p);
        from = last == null ? null : olderYear;
        lastParts = last == null ? [] : sourceOf(older, r.id, p, olderYear);
      }
      if (last != null) {
        c.last = last;
        c.lastYear = from;
        c.lastParts = lastParts;
        if (c.amount == null && c.skat == null) {
          c.amount = last;
          c.est = true;
          c.parts = [{ label: `Som ${from}`, amount: last }];
        }
      }
      cells[p] = c;
    }
    return { ...r, cells };
  }).filter(hasFigure);
}
