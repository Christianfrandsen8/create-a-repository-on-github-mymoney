// Ejendomsskat on the home (table ejendomsskat): grundskyld to the kommune and ejendomsværdiskat
// to the state, per year as on the ejendomsskattebillet. Pure helpers; the card is in
// ejendomsskatView.js and the husleje (mortgage.js averageHousing) uses ejendomsskatPerMonth.

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Table rows → { id, property, year, grundskyld, vaerdiskat, total, ejendomsvaerdi, grundvaerdi, estimate, source }, by year. */
export function ejendomsskatYears(rows) {
  return (rows || [])
    .map((r) => {
      const grundskyld = num(r.grundskyld) || 0;
      const vaerdiskat = num(r.ejendomsvaerdiskat) || 0;
      return {
        id: r.id,
        property: r.ejendom || 'Hjem',
        year: Number(r.aar),
        grundskyld,
        vaerdiskat,
        total: grundskyld + vaerdiskat,
        ejendomsvaerdi: num(r.ejendomsvaerdi),
        grundvaerdi: num(r.grundvaerdi),
        estimate: !!r.skoen,
        source: r.kilde || '',
      };
    })
    .sort((a, b) => a.year - b.year);
}

/**
 * The figures in force for a year: that year's row, else the latest earlier year, else the
 * earliest later one. Returns { ...row, forYear, carried } (carried: taken from another year), or null.
 */
export function ejendomsskatFor(years, year) {
  if (!years.length) return null;
  const exact = years.find((y) => y.year === year);
  if (exact) return { ...exact, forYear: year, carried: false };
  const earlier = years.filter((y) => y.year < year).at(-1);
  const pick = earlier || years[0];
  return { ...pick, forYear: year, carried: true };
}

/**
 * Average ejendomsskat per month over the months from..to (YYYY-MM-DD, whole months), each month
 * at its year's figures ÷ 12 (see ejendomsskatFor). null without figures.
 */
export function ejendomsskatPerMonth(years, from, to) {
  if (!years.length || !from || !to || from > to) return null;
  let [y, m] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  let sum = 0;
  let months = 0;
  while (y < ty || (y === ty && m <= tm)) {
    sum += ejendomsskatFor(years, y).total / 12;
    months += 1;
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return months ? sum / months : null;
}

/** What the budget account paid in the bank's category Ejendomsskat, per year: Map(year → kr). */
export function ejendomsskatPaidByYear(bankRows, category = 'Ejendomsskat') {
  const out = new Map();
  for (const r of bankRows || []) {
    if (r.kategori !== category) continue;
    const y = Number(String(r.dato).slice(0, 4));
    out.set(y, (out.get(y) || 0) - Number(r.beloeb));
  }
  return out;
}
