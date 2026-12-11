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
//   felt 501  Udbytte (rubrik 61).
//   felt 502  Gevinst/tab på aktier optaget til handel (rubrik 66): shares sold, Demant sales (§7P:
//             the full sale value) and other share income typed in.
//   felt 345  Gevinst/tab på aktiebaserede investeringsselskaber, lager (rubrik 345): ETFs on SKAT's
//             positive list, the change in value over the year.
//   Grundskyld and ejendomsværdiskat are not typed in: SKAT works them out from the valuation and
//   collects them through the wages. Shown as a check (no felt), from ejendomsskat.js.
//
// A figure for a year that has not started (shares, Airbnb) is the year before's (the current year
// at the latest prices), marked as an estimate (est). The forskudsopgørelse already saved in the
// skatteopgoerelse table (kilde_type forskudsopgørelse, by its rubrik) is shown beside each figure.
// Field numbers checked against skat.dk and banks' guides, December 2026.

export const FORSKUD_FIELDS = [
  { id: 'wage', felt: '201', rubrik: '11', post: 'Løn før AM-bidrag' },
  { id: 'interest', felt: '483', rubrik: '41', post: 'Realkreditrenter' },
  { id: 'rental', felt: '218', rubrik: '37', post: 'Udlejning via platform' },
  { id: 'dividends', felt: '501', rubrik: '61', post: 'Udbytte' },
  { id: 'shares', felt: '502', rubrik: '66', post: 'Aktier, gevinst/tab' },
  { id: 'etfs', felt: '345', rubrik: '345', post: 'ETF’er (lager)' },
  { id: 'grundskyld', felt: '', rubrik: '', post: 'Grundskyld', check: true },
  { id: 'vaerdiskat', felt: '', rubrik: '', post: 'Ejendomsværdiskat', check: true },
];

/** A share-tax row (from shareTaxYear) → the field it belongs in. */
function shareField(source, row) {
  if (row.label === 'ETFs and funds') return 'etfs';
  if (row.label === 'Dividends') return 'dividends';
  return 'shares';
}

/** Wages for a year from the salary history: each month's gross salary minus the §7P purchase. */
export function wageForYear(salaries, year, { salaryFor, contribution }) {
  let total = 0;
  let months = 0;
  for (let m = 1; m <= 12; m += 1) {
    const row = salaryFor(salaries, `${year}-${String(m).padStart(2, '0')}-08`);
    if (!row) continue;
    total += Number(row.grossSalary) - contribution(row);
    months += 1;
  }
  return months ? total : null;
}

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
 *   skat          rows of skatteopgoerelse (any year; this year's forskudsopgørelse is used)
 * Returns [{ id, felt, rubrik, post, check, cells: { person: { amount, est, skat } } }], fields
 * with no figure for anyone left out.
 */
export function forskudRows({ people, year, wages = {}, mortgage = null, shares = [], sharesYear = year, rentals = [], rentalsYear = year, propertyTax = {}, skat = [] }) {
  const cells = Object.fromEntries(FORSKUD_FIELDS.map((f) => [f.id, {}]));
  const put = (id, person, amount, est = false) => {
    if (amount == null || !Number.isFinite(amount)) return;
    const c = cells[id][person] || { amount: 0, est: false };
    c.amount += amount;
    c.est = c.est || est;
    cells[id][person] = c;
  };
  for (const p of people) {
    const w = wages[p];
    if (w && w.amount != null) put('wage', p, w.amount, w.est);
    const m = mortgage && mortgage.people.find((x) => x.owner === p);
    if (m && m.cost) put('interest', p, m.cost);
    const s = shares.find((x) => x.owner === p);
    for (const src of s ? s.sources : []) for (const r of src.rows) put(shareField(src, r), p, r.amount, sharesYear !== year);
    const r = rentals.find((x) => x.owner === p);
    if (r && r.income) put('rental', p, r.income, rentalsYear !== year);
    const t = propertyTax[p];
    if (t) {
      const own = t.lines.filter((l) => l.via === 'loen');
      const est = own.some((l) => l.calculated || l.carried);
      const sum = (post) => own.filter((l) => l.post === post).reduce((a, l) => a + l.amount, 0);
      if (sum('Grundskyld')) put('grundskyld', p, sum('Grundskyld'), est);
      if (sum('Ejendomsværdiskat')) put('vaerdiskat', p, sum('Ejendomsværdiskat'), est);
    }
  }
  const saved = (skat || []).filter((r) => r.kilde_type === 'forskudsopgørelse' && Number(r.aar) === year);
  return FORSKUD_FIELDS.map((f) => {
    const out = {};
    for (const p of people) {
      const c = cells[f.id][p];
      const s = f.rubrik ? saved.find((r) => r.person === p && String(r.rubrik) === f.rubrik) : null;
      if (!c && !s) continue;
      // A fradrag is stored with the form's sign (negative); the card shows amounts as typed.
      const skatValue = s ? (f.id === 'interest' ? Math.abs(Number(s.vaerdi)) : Number(s.vaerdi)) : null;
      out[p] = { amount: c ? Math.round(c.amount) : null, est: Boolean(c && c.est), skat: skatValue };
    }
    return { ...f, cells: out };
  }).filter((r) => Object.values(r.cells).some((c) => (c.amount != null && Math.abs(c.amount) >= 1) || c.skat != null));
}

/** Whether a saved figure matches the suggestion: within 2 % or 500 kr. */
export const forskudMatches = (amount, skat) => amount != null && skat != null && Math.abs(amount - skat) <= Math.max(500, Math.abs(amount) * 0.02);
