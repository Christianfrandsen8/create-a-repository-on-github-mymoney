// Ejendomsskat on the home (table ejendomsskat): grundskyld to the kommune and ejendomsværdiskat
// to the state, per year and owner. Since 2024 both are collected through each owner's
// forskudsopgørelse (deducted from the wages); the rest of the ejendomsskat is still charged through
// the ejendomsskattebillet, paid from the budget account. Pure helpers; the card is in ejendomsskatView.js
// and the husleje (mortgage.js averageHousing) uses ejendomsskatPerMonth.

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

export const EJENDOMSSKAT_OWNERS = ['Christian', 'Janne'];

/**
 * Table rows → one entry per year, by year: { year, start, end, months, partial, grundskyld, vaerdiskat,
 * total, people, estimate, sources, ejendomsvaerdi, grundvaerdi, missing }. start/end/months: the period
 * the figures cover (the rows' start_periode and slut_periode, default 1 January and 31 December; e.g.
 * from 1.11 in the year the home was taken over), whole months. Since 2024 both taxes are collected through each
 * owner's forskudsopgørelse (deducted from the wages), so a year with owner rows (Christian, Janne)
 * is their sum; a year with only a Fælles row (the whole home) uses that. people: [{ owner,
 * grundskyld, vaerdiskat, total, id }]; missing: owners without a row in a year that has owner rows.
 */
export function ejendomsskatYears(rows) {
  const byYear = new Map();
  for (const r of rows || []) {
    const year = Number(r.aar);
    if (!byYear.has(year)) byYear.set(year, []);
    byYear.get(year).push(r);
  }
  return [...byYear]
    .map(([year, list]) => {
      const own = list.filter((r) => EJENDOMSSKAT_OWNERS.includes(r.ejer));
      const use = own.length ? own : list.filter((r) => !EJENDOMSSKAT_OWNERS.includes(r.ejer)).slice(0, 1);
      const people = use.map((r) => {
        const grundskyld = num(r.grundskyld) || 0;
        const vaerdiskat = num(r.ejendomsvaerdiskat) || 0;
        return { id: r.id, owner: r.ejer || 'Fælles', grundskyld, vaerdiskat, total: grundskyld + vaerdiskat };
      });
      const sum = (k) => people.reduce((t, p) => t + p[k], 0);
      const first = (k) => list.map((r) => num(r[k])).find((v) => v != null) ?? null;
      // Part of a year (e.g. the year the home was taken over): the figures cover start..end.
      const start = use.map((r) => r.start_periode).filter(Boolean).sort()[0] || `${year}-01-01`;
      const end = use.map((r) => r.slut_periode).filter(Boolean).sort().at(-1) || `${year}-12-31`;
      const months = Number(end.slice(5, 7)) - Number(start.slice(5, 7)) + 1;
      return {
        year,
        start,
        end,
        months,
        partial: months < 12,
        property: list[0].ejendom || 'Hjem',
        grundskyld: sum('grundskyld'),
        vaerdiskat: sum('vaerdiskat'),
        total: sum('total'),
        people,
        estimate: use.some((r) => r.skoen),
        sources: [...new Set(use.map((r) => r.kilde).filter(Boolean))],
        ejendomsvaerdi: first('ejendomsvaerdi'),
        grundvaerdi: first('grundvaerdi'),
        missing: own.length ? EJENDOMSSKAT_OWNERS.filter((o) => !own.some((r) => r.ejer === o)) : [],
      };
    })
    .sort((a, b) => a.year - b.year);
}

/**
 * The figures in force for a year: that year's row, else the latest earlier year, else the
 * earliest later one. Figures carried from another year are for a whole year: a part year is scaled
 * up (× 12 ÷ its months). Returns { ...row, forYear, carried, scaled, perMonth, annual } or null;
 * perMonth is the tax a month in the months covered (for a carried year: annual ÷ 12).
 */
export function ejendomsskatFor(years, year) {
  if (!years.length) return null;
  const exact = years.find((y) => y.year === year);
  if (exact) return { ...exact, forYear: year, carried: false, scaled: false, perMonth: exact.total / exact.months, annual: (exact.total * 12) / exact.months };
  const earlier = years.filter((y) => y.year < year).at(-1);
  const later = years.filter((y) => y.year > year);
  // Prefer a whole year to scale from.
  const pick = earlier || later.find((y) => !y.partial) || later[0];
  const k = 12 / pick.months;
  return {
    ...pick,
    forYear: year,
    carried: true,
    scaled: pick.partial,
    grundskyld: pick.grundskyld * k,
    vaerdiskat: pick.vaerdiskat * k,
    total: pick.total * k,
    annual: pick.total * k,
    perMonth: (pick.total * k) / 12,
    start: `${year}-01-01`,
    end: `${year}-12-31`,
    months: 12,
    partial: false,
  };
}

/**
 * Average ejendomsskat per month over the months from..to (YYYY-MM-DD, whole months): each month
 * at its year's figures (ejendomsskatFor), nothing outside the period a part year covers.
 * null without figures.
 */
export function ejendomsskatPerMonth(years, from, to) {
  if (!years.length || !from || !to || from > to) return null;
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let sum = 0;
  let months = 0;
  while (y < ty || (y === ty && m <= tm)) {
    const f = ejendomsskatFor(years, y);
    if (m >= Number(f.start.slice(5, 7)) && m <= Number(f.end.slice(5, 7))) sum += f.perMonth;
    months += 1;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months ? sum / months : null;
}

/** What the budget account paid in the bank's category Ejendomsskat (what the ejendomsskattebillet charges), per year: Map(year → kr). */
export function ejendomsskatPaidByYear(bankRows, category = 'Ejendomsskat') {
  const out = new Map();
  for (const r of bankRows || []) {
    if (r.kategori !== category) continue;
    const y = Number(String(r.dato).slice(0, 4));
    out.set(y, (out.get(y) || 0) - Number(r.beloeb));
  }
  return out;
}
