// Rental properties (udlejning): the maths on the facts in supabase/udlejning.sql. Pure functions,
// no database calls (rentalBook.js reads the tables). Every estimate is worked out here:
//  - value ≈ koebspris × the area's latest kr/m² ÷ its kr/m² in the takeover quarter
//    (Finans Danmark BM011, `ejendom_prisindeks`); the apartment's own m² are not needed for that;
//  - the rent and aconto in force = the latest row from a date on or before the day (0 stops aconto);
//  - deposit and prepaid rent held = the sum of their movements (+ in, − out);
//  - the next NPI regulation: the 1st of the lease's regulation month, the rent × the net price
//    index of the index month this year ÷ the same month the year before (only once both months
//    are in `nettoprisindeks`; else no amount);
//  - anskaffelsessum = koebspris + tinglysning + advokat + gebyrer + refusion + forbedringer
//    (what counts toward the purchase price when a gain on a sale is taxed).

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const iso = (d) => (typeof d === 'string' ? d.slice(0, 10) : d.toISOString().slice(0, 10));

/** The first day of the quarter a date falls in ('2023-05-01' → '2023-04-01'). */
export function quarterOf(date) {
  const [y, m] = iso(date).split('-').map(Number);
  const q = Math.floor((m - 1) / 3) * 3 + 1;
  return `${y}-${String(q).padStart(2, '0')}-01`;
}

/** '2026-04-01' → '2. kv. 2026'. */
export const quarterLabel = (q) => `${Math.floor((Number(q.slice(5, 7)) - 1) / 3) + 1}. kv. ${q.slice(0, 4)}`;

/**
 * Value estimate from the area's price index. index: ejendom_prisindeks rows of the property's area.
 * The base is the takeover quarter, or the nearest earlier quarter the index has. null without both.
 */
export function valueEstimate(property, index) {
  const price = num(property && property.koebspris);
  const rows = [...(index || [])].filter((r) => num(r.kr_m2) > 0).sort((a, b) => a.kvartal.localeCompare(b.kvartal));
  if (!price || !property.koebsdato || !rows.length) return null;
  const q = quarterOf(property.koebsdato);
  const base = [...rows].reverse().find((r) => r.kvartal <= q) || rows[0];
  const latest = rows[rows.length - 1];
  const value = Math.round((price * num(latest.kr_m2)) / num(base.kr_m2));
  return {
    value,
    gain: value - price,
    gainPct: ((value - price) / price) * 100,
    base,
    latest,
  };
}

/** The row in force on a day: the latest `gaelder_fra` on or before it. */
export function inForce(rows, date, key = 'gaelder_fra') {
  const d = iso(date);
  return [...(rows || [])].filter((r) => r[key] <= d).sort((a, b) => a[key].localeCompare(b[key])).pop() || null;
}

/** Sum of movements up to a day (deposit or prepaid rent held). */
export const heldOn = (rows, date) => (rows || []).filter((r) => r.dato <= iso(date)).reduce((t, r) => t + num(r.beloeb), 0);

/** Aconto in force per type on a day ({ varme: 380, vand: 240 }); a 0 row stops a type. */
export function acontoOn(rows, date) {
  const out = {};
  for (const type of [...new Set((rows || []).map((r) => r.type))]) {
    const r = inForce(rows.filter((x) => x.type === type), date);
    if (r && num(r.beloeb_md) > 0) out[type] = num(r.beloeb_md);
  }
  return out;
}

/** The rent's history with the change from the row before (kr and %). */
export function rentHistory(rows) {
  const sorted = [...(rows || [])].sort((a, b) => a.gaelder_fra.localeCompare(b.gaelder_fra));
  return sorted.map((r, i) => {
    const prev = i ? num(sorted[i - 1].beloeb_md) : null;
    const kr = num(r.beloeb_md);
    return {
      from: r.gaelder_fra,
      kr,
      source: r.kilde || '',
      change: prev == null ? null : kr - prev,
      changePct: prev ? ((kr - prev) / prev) * 100 : null,
    };
  });
}

/** The next regulation day after `date` (the 1st of the regulation month), or null. */
export function nextRegulation(lease, date) {
  if (!lease || lease.regulering !== 'nettoprisindeks' || !lease.regulering_maaned) return null;
  if (lease.slut_dato && lease.slut_dato <= iso(date)) return null;
  const d = iso(date);
  const m = String(lease.regulering_maaned).padStart(2, '0');
  let y = Number(d.slice(0, 4));
  let next = `${y}-${m}-01`;
  if (next <= d) next = `${++y}-${m}-01`;
  if (lease.foerste_regulering && next < lease.foerste_regulering) next = lease.foerste_regulering;
  return next;
}

/**
 * The rent after a regulation: rent × NPI(index month, that year) ÷ NPI(index month, year before).
 * npi: nettoprisindeks rows (any base; both months from the same one). null while either month is missing.
 */
export function regulatedRent(rent, lease, regulationDay, npi) {
  if (!lease || !lease.indeks_maaned || !regulationDay) return null;
  const y = Number(regulationDay.slice(0, 4));
  // An index month after the regulation month belongs to the year before.
  const iy = Number(lease.indeks_maaned) < Number(regulationDay.slice(5, 7)) ? y : y - 1;
  const m = String(lease.indeks_maaned).padStart(2, '0');
  // Danmarks Statistik rebases now and then (2015=100 ended in 2025; 2025=100 from 2026): take the
  // newest base that has both months, never one month from each base.
  const bases = [...new Set((npi || []).map((r) => r.basis || '2015=100'))].sort((a, b) => b.localeCompare(a));
  let now = null;
  let before = null;
  for (const b of bases) {
    const at = (yy) => (npi || []).find((r) => (r.basis || '2015=100') === b && r.maaned === `${yy}-${m}-01`);
    if (at(iy) && at(iy - 1)) {
      now = at(iy);
      before = at(iy - 1);
      break;
    }
  }
  if (!now || !before || !num(before.vaerdi)) return null;
  const factor = num(now.vaerdi) / num(before.vaerdi);
  return { kr: Math.round(num(rent) * factor), factor, index: now, indexBefore: before };
}

/** One lease's status on a day. book: the rows of rentalBook for that lease. */
export function leaseStatus(lease, book, date, npi = []) {
  const id = lease.id;
  const rents = (book.rent || []).filter((r) => r.lejemaal_id === id);
  const acontoRows = (book.aconto || []).filter((r) => r.lejemaal_id === id);
  const end = lease.slut_dato && lease.slut_dato < iso(date) ? lease.slut_dato : iso(date);
  const rentRow = inForce(rents, end);
  const rent = rentRow ? num(rentRow.beloeb_md) : 0;
  const aconto = acontoOn(acontoRows, end);
  const acontoTotal = Object.values(aconto).reduce((t, v) => t + v, 0);
  const regulation = nextRegulation(lease, date);
  return {
    lease,
    active: !lease.slut_dato || lease.slut_dato >= iso(date),
    rent,
    aconto,
    acontoTotal,
    monthly: rent + acontoTotal,
    deposit: heldOn((book.deposit || []).filter((r) => r.lejemaal_id === id), date),
    prepaid: heldOn((book.prepaid || []).filter((r) => r.lejemaal_id === id), date),
    history: rentHistory(rents),
    regulation,
    regulated: regulation ? regulatedRent(rent, lease, regulation, npi) : null,
  };
}

/** The anskaffelsessum's lines: [{ label, kr, note }] and the total. */
export function purchaseCosts(property, book) {
  const own = (rows) => (rows || []).filter((r) => r.ejendom === property.ejendom);
  const lines = [{ key: 'koebspris', label: 'Købspris', kr: num(property.koebspris) }];
  for (const t of own(book.registration)) {
    lines.push({
      key: 'tinglysning',
      label: `Tinglysning ${t.dokument}`,
      kr: num(t.fast_afgift) + num(t.variabel_afgift),
      note: t.sats != null && t.grundlag != null ? { fixed: num(t.fast_afgift), rate: num(t.sats), base: num(t.grundlag) } : null,
    });
  }
  for (const a of own(book.lawyer)) lines.push({ key: 'advokat', label: `Advokat${a.ydelse ? ` (${a.ydelse.toLowerCase()})` : ''}`, kr: num(a.beloeb) });
  for (const g of own(book.fees).filter((g) => g.fradrag_ved_salg !== false)) lines.push({ key: 'gebyr', label: g.gebyr, kr: num(g.beloeb) });
  for (const r of own(book.refunds)) lines.push({ key: 'refusion', label: 'Refusion', kr: num(r.beloeb) });
  for (const f of own(book.improvements)) lines.push({ key: 'forbedring', label: f.beskrivelse, kr: num(f.beloeb), date: f.dato });
  return { lines, total: lines.reduce((t, l) => t + l.kr, 0) };
}

/** Everything the rental page shows for one property. */
export function rentalSummary(property, book, date = new Date()) {
  const name = property.ejendom;
  const index = (book.priceIndex || []).filter((r) => r.omraade === property.prisomraade);
  const estimate = valueEstimate(property, index);
  const npi = book.npi || [];
  const leases = (book.leases || [])
    .filter((l) => l.ejendom === name)
    .sort((a, b) => b.start_dato.localeCompare(a.start_dato))
    .map((l) => leaseStatus(l, book, date, npi));
  const current = leases.find((l) => l.active) || null;
  const owners = (book.owners || []).filter((o) => o.ejendom === name && (!o.til || o.til >= iso(date)));
  const scheme = inForce((book.taxScheme || []).filter((r) => r.ejendom === name), date);
  const accounts = (book.accounts || []).filter((r) => r.ejendom === name && (!r.til || r.til >= iso(date)));
  const value = estimate ? estimate.value : 0;
  const rentYear = current ? current.rent * 12 : 0;
  return {
    property,
    index: [...index].sort((a, b) => a.kvartal.localeCompare(b.kvartal)),
    estimate,
    value,
    leases,
    current,
    owners,
    scheme: scheme ? scheme.ordning : null,
    accounts: accounts.map((a) => a.konto),
    grossYieldPct: value > 0 ? (rentYear / value) * 100 : null,
    costs: purchaseCosts(property, book),
  };
}

/** The rentals for an owner filter ('ALL', 'Janne', 'Christian', 'Joint'). */
export function rentalsFor(book, owner = 'ALL') {
  const rentals = (book.properties || []).filter((p) => p.type === 'udlejning');
  if (owner === 'ALL') return rentals;
  return rentals.filter((p) => {
    const owners = (book.owners || []).filter((o) => o.ejendom === p.ejendom && !o.til);
    if (owner === 'Joint') return owners.length > 1;
    return owners.some((o) => o.ejer === owner && num(o.andel) > 0);
  });
}
