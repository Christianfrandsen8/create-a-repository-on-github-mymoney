// Rental properties (supabase/udlejning.sql): pure calculations on the facts in the tables.
// The database holds facts only; everything here is worked out from them and never stored.
//
//   rentalModel(name, book, today) → the property, its value estimate, purchase costs, leases,
//   rent in force, deposit and prepaid rent held, and the next regulation.
//
// Value estimate: koebspris × (latest quarter's kr/m² ÷ the takeover quarter's kr/m²) for the
// property's price area (ejendom_prisindeks, Finans Danmark BM011), rounded to 1,000 kr.

/**
 * The `ejendom` row an app-state rental is backed by: its own `ejendom` field (app state, so the
 * name never sits in the code), else the one rental row when there is exactly one and this is the
 * Østerbro rental. null = no row (the rental keeps its hand-typed figures).
 */
export function rentalNameFor(appProperty, dbRentals = []) {
  if (appProperty.kind !== 'rental') return null;
  if (appProperty.ejendom) return dbRentals.some((r) => r.ejendom === appProperty.ejendom) ? appProperty.ejendom : null;
  return appProperty.id === 'osterbro' && dbRentals.length === 1 ? dbRentals[0].ejendom : null;
}

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const thou = (v) => Math.round(num(v)).toLocaleString('en-US');
const byDate = (k) => (a, b) => (a[k] < b[k] ? -1 : a[k] > b[k] ? 1 : 0);

/** The row in force on `day` among rows dated by `key` (latest one on or before the day). */
export function inForce(rows, day, key = 'gaelder_fra') {
  let hit = null;
  for (const r of [...rows].sort(byDate(key))) if (r[key] <= day) hit = r;
  return hit;
}

/** The quarter's first day for a date: '2023-05-01' → '2023-04-01'. */
export function quarterStart(iso) {
  const [y, m] = iso.split('-').map(Number);
  return `${y}-${String(Math.floor((m - 1) / 3) * 3 + 1).padStart(2, '0')}-01`;
}
export const quarterLabel = (iso) => `Q${Math.floor((Number(iso.slice(5, 7)) - 1) / 3) + 1} ${iso.slice(0, 4)}`;

/** Value from the area's m² price: purchase price × latest ÷ the takeover quarter. */
export function valueEstimate(property, index) {
  const area = (index || []).filter((r) => r.omraade === property.prisomraade).sort(byDate('kvartal'));
  if (!property.koebsdato || !num(property.koebspris) || !area.length) return null;
  const q = quarterStart(property.koebsdato);
  const at = [...area].reverse().find((r) => r.kvartal <= q);
  const latest = area[area.length - 1];
  if (!at) return null;
  const change = num(latest.kr_m2) / num(at.kr_m2) - 1;
  return {
    at: { quarter: at.kvartal, krM2: num(at.kr_m2) },
    latest: { quarter: latest.kvartal, krM2: num(latest.kr_m2) },
    change,
    value: Math.round((num(property.koebspris) * (1 + change)) / 1000) * 1000,
    series: area.map((r) => ({ quarter: r.kvartal, krM2: num(r.kr_m2) })),
  };
}

/** Purchase costs and improvements as lines; the anskaffelsessum adds them to the price. */
export function costLines(name, book) {
  const of = (rows) => (rows || []).filter((r) => r.ejendom === name);
  const lines = [
    ...of(book.tinglysning).map((r) => ({
      group: 'Tinglysning',
      label: r.dokument.charAt(0).toUpperCase() + r.dokument.slice(1),
      detail: r.sats != null && r.grundlag != null ? `${thou(r.fast_afgift)} + ${num(r.sats)} % × ${thou(r.grundlag)}` : '',
      date: r.dato,
      amount: num(r.fast_afgift) + num(r.variabel_afgift),
      // The fee the rule gives (variable part rounded up to whole 100 kr), to check what was charged.
      check: r.sats != null && r.grundlag != null ? Math.abs(Math.ceil((num(r.grundlag) * num(r.sats)) / 100 / 100) * 100 - num(r.variabel_afgift)) < 1 : null,
    })),
    ...of(book.advokat).map((r) => ({ group: 'Advokat', label: r.ydelse || 'Advokat', date: r.dato, amount: num(r.beloeb) })),
    ...of(book.gebyr).map((r) => ({ group: 'Gebyr', label: r.gebyr, detail: r.modtager || '', date: r.dato, amount: num(r.beloeb), deductible: r.fradrag_ved_salg !== false })),
    ...of(book.refusion).map((r) => ({ group: 'Refusion', label: 'Refusionsopgørelse', date: r.dato, amount: num(r.beloeb) })),
  ];
  const improvements = of(book.forbedring).map((r) => ({ group: 'Forbedring', label: r.beskrivelse, date: r.dato, amount: num(r.beloeb) }));
  const purchase = lines.reduce((t, l) => t + l.amount, 0);
  const improved = improvements.reduce((t, l) => t + l.amount, 0);
  return { lines, improvements, purchase, improved };
}

/** The next regulation day on or after `today` for a lease regulated once a year. */
export function nextRegulation(lease, today) {
  if (lease.regulering !== 'nettoprisindeks' || !lease.regulering_maaned) return null;
  const m = String(lease.regulering_maaned).padStart(2, '0');
  const first = lease.foerste_regulering || null;
  let y = Number(today.slice(0, 4));
  let day = `${y}-${m}-01`;
  if (day < today) day = `${++y}-${m}-01`;
  return first && first > day ? first : day;
}

/** One lease with what is charged and held on `today`. */
export function leaseState(lease, book, today) {
  const own = (rows) => (rows || []).filter((r) => r.lejemaal_id === lease.id);
  const rent = own(book.husleje).sort(byDate('gaelder_fra'));
  const aconto = own(book.aconto);
  const types = [...new Set(aconto.map((a) => a.type))];
  const acontoNow = Object.fromEntries(
    types.map((t) => [t, num((inForce(aconto.filter((a) => a.type === t), today) || {}).beloeb_md)])
  );
  const rentNow = num((inForce(rent, today) || {}).beloeb_md);
  const held = (rows) => own(rows).filter((r) => r.dato <= today).reduce((t, r) => t + num(r.beloeb), 0);
  const active = lease.start_dato <= today && (!lease.slut_dato || lease.slut_dato >= today);
  return {
    lease,
    active,
    rent: rentNow,
    aconto: acontoNow,
    total: rentNow + Object.values(acontoNow).reduce((t, v) => t + v, 0),
    history: rent.map((r) => ({ from: r.gaelder_fra, rent: num(r.beloeb_md), source: r.kilde || '' })),
    deposit: held(book.depositum),
    prepaid: held(book.forudbetalt),
    nextRegulation: active ? nextRegulation(lease, today) : null,
  };
}

/** Everything the rental's page shows, for the `ejendom` row named `name`. */
export function rentalModel(name, book, today = new Date().toISOString().slice(0, 10)) {
  const property = (book.properties || []).find((p) => p.ejendom === name);
  if (!property) return null;
  const leases = (book.leases || [])
    .filter((l) => l.ejendom === name)
    .sort(byDate('start_dato'))
    .reverse()
    .map((l) => leaseState(l, book, today));
  const current = leases.find((l) => l.active) || null;
  const costs = costLines(name, book);
  const scheme = inForce((book.taxScheme || []).filter((r) => r.ejendom === name), today);
  const account = (book.accounts || []).find((r) => r.ejendom === name && r.fra <= today && (!r.til || r.til >= today));
  const owners = (book.owners || []).filter((r) => r.ejendom === name && r.fra <= today && (!r.til || r.til >= today));
  return {
    name,
    property,
    owners: owners.map((o) => ({ owner: o.ejer, share: num(o.andel) })),
    taxScheme: scheme ? scheme.ordning : null,
    account: account ? account.konto : null,
    value: valueEstimate(property, book.priceIndex),
    costs,
    acquisition: num(property.koebspris) + costs.purchase + costs.improved,
    leases,
    current,
  };
}
