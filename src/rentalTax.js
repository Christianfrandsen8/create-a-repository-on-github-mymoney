// Rentals taxed under virksomhedsskatteordningen (VSO, ejendom_skatteordning): what the rental adds
// to the owner's årsopgørelse each year, worked out from the facts, never stored.
//
//   rubrik 111  Overskud af virksomhed før renter: the rent and other income of the rental, minus
//               its deductible running costs (ejerforening, grundskyld, forsikring, vedligeholdelse,
//               administration, bank fees, other). Loan payments, deposits, prepaid rent, owner
//               transfers and improvements (forbedringer, part of the anskaffelsessum) are not
//               running costs and are left out.
//   rubrik 117  Renteudgifter i virksomhed: rente + bidrag of the rental's loans' terms in the year
//               (paid terms as the bank charged them, then the plan), from laan / laan_betalinger.
//   rubrik 149  Indkomst til virksomhedsbeskatning: the result, 111 − 117. The årsopgørelse stores it
//               with the form's sign (negative, it is moved out of personal income); compared as an amount.
// The same figures fill the forskudsopgørelse's business fields: felt 221 (overskud før renter; a
// loss goes in felt 435) and felt 488 (renteudgifter).
//
// Where the income and costs come from, per year:
//   postings  the rental account's postings (ejendom_bankkonto → bank_transaktioner), each with a
//             category (`categoryOf`, from the cash-flow module's categorisation or udlejning_kategori).
//   lease     no categorised postings that year: the rent and aconto in force each day of the year
//             from lejemaal_husleje and lejemaal_aconto (the contract's facts); an estimate (≈).
// Costs in a year without postings are carried from the latest earlier year that has them (≈),
// all but maintenance (CARRY_SKIP: one-off bills).
// Ejendomsskat: the ejendomsskat table's figures for the year when it has any (grundskyld: since
// 2024 collected through the owner's skat like the home's, on the årsopgørelse together with the
// home's, so the rental's row is its own share of that total; the billet's rottebekæmpelse; else the
// calculation from the valuation). The rental account's ejendomsskat postings (the billet) are left
// out only when the table has that year's billet, so they are not counted twice. Everything is split between the owners by their share (ejendomsejer).

import { inForce } from './rental.js';
import { mortgageSchedule } from './mortgage.js';
import { ejendomsskatFor, VAERDISKAT } from './ejendomsskat.js';

/** The rubrikker of the årsopgørelse this module fills. */
export const VSO_RUBRIKKER = { profit: '111', interest: '117', result: '149' };

/**
 * The rental account's categories and what they are for tax. Kept in step with the cash-flow
 * categorisation (udlejning_kategori.kategori): income, cost (deductible running cost), loan (the
 * whole ydelse; its rente and bidrag come from the loan tables), balance (deposits and prepaid rent,
 * held for the tenant), owner (money in and out to the owner), capital (improvements).
 */
export const RENTAL_TAX_KINDS = {
  husleje: { kind: 'income', label: 'Husleje' },
  aconto: { kind: 'income', label: 'Aconto' },
  ejerforening: { kind: 'cost', label: 'Ejerforening' },
  ejendomsskat: { kind: 'cost', label: 'Grundskyld' },
  forsikring: { kind: 'cost', label: 'Forsikring' },
  vedligehold: { kind: 'cost', label: 'Vedligeholdelse' },
  administration: { kind: 'cost', label: 'Administration' },
  bank: { kind: 'cost', label: 'Bankgebyrer' },
  andet: { kind: 'cost', label: 'Andet' },
  laan: { kind: 'loan', label: 'Lån' },
  depositum: { kind: 'balance', label: 'Depositum' },
  forudbetalt: { kind: 'balance', label: 'Forudbetalt leje' },
  ejer: { kind: 'owner', label: 'Ejer' },
  forbedring: { kind: 'capital', label: 'Forbedring' },
  koeb: { kind: 'capital', label: 'Købsomkostninger' },
};

/** Cost categories not carried into a year without postings: one-offs. */
export const CARRY_SKIP = new Set(['vedligehold']);

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const pad = (n) => String(n).padStart(2, '0');
const dayIso = (d) => `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
const daysInMonth = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();

/** The tax scheme of a property in force at any time in the year (the latest row starting by 31 Dec). */
export function schemeFor(taxScheme, ejendom, year) {
  const row = inForce((taxScheme || []).filter((r) => r.ejendom === ejendom), `${year}-12-31`);
  return row ? row.ordning : null;
}

/** The owners of a property in a year with their share: [{ owner, share }]. */
export function rentalOwners(owners, ejendom, year) {
  const first = `${year}-01-01`;
  const last = `${year}-12-31`;
  const held = new Map();
  for (const o of owners || []) {
    if (o.ejendom !== ejendom || o.fra > last || (o.til && o.til < first)) continue;
    held.set(o.ejer, Math.max(held.get(o.ejer) || 0, num(o.andel)));
  }
  return [...held].map(([owner, share]) => ({ owner, share })).filter((o) => o.share > 0);
}

/**
 * The rent the leases give in a year, day by day: each day earns the rent in force that day ÷ the
 * days of its month, while a lease runs. leases: lejemaal rows of the property; rent: lejemaal_husleje.
 * Returns kr (unrounded).
 */
export function leaseRentYear(leases, rent, year) {
  let total = 0;
  for (const lease of leases || []) {
    const rows = (rent || []).filter((r) => r.lejemaal_id === lease.id);
    if (!rows.length) continue;
    for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = dayIso(d);
      if (day < lease.start_dato || (lease.slut_dato && day > lease.slut_dato)) continue;
      const r = inForce(rows, day);
      if (r) total += num(r.beloeb_md) / daysInMonth(year, d.getUTCMonth() + 1);
    }
  }
  return total;
}

/**
 * The aconto the leases give in a year, day by day as the rent: per type (varme, vand, ...) the row in
 * force that day ÷ the days of its month. aconto: lejemaal_aconto rows. Returns kr (unrounded).
 */
export function leaseAcontoYear(leases, aconto, year) {
  let total = 0;
  for (const lease of leases || []) {
    const rows = (aconto || []).filter((r) => r.lejemaal_id === lease.id);
    const types = [...new Set(rows.map((r) => r.type))];
    if (!types.length) continue;
    for (let d = new Date(Date.UTC(year, 0, 1)); d.getUTCFullYear() === year; d.setUTCDate(d.getUTCDate() + 1)) {
      const day = dayIso(d);
      if (day < lease.start_dato || (lease.slut_dato && day > lease.slut_dato)) continue;
      for (const t of types) {
        const r = inForce(rows.filter((x) => x.type === t), day);
        if (r) total += num(r.beloeb_md) / daysInMonth(year, d.getUTCMonth() + 1);
      }
    }
  }
  return total;
}

/** Income and costs of the categorised postings of one year: { income: Map, costs: Map, count }. */
// A posting can be split into parts (the cash-flow module's postingParts: e.g. the first payment
// into deposit, prepaid rent and rent): partsOf(posting) → [{ category, amount }]; without it the
// whole posting goes to categoryOf(posting).
function postingTotals(postings, categoryOf, year, kinds, partsOf = null) {
  const income = new Map();
  const costs = new Map();
  let count = 0;
  for (const p of postings || []) {
    if (String(p.dato || '').slice(0, 4) !== String(year)) continue;
    const parts = partsOf ? partsOf(p) || [] : [{ category: categoryOf(p), amount: num(p.beloeb) }];
    let counted = false;
    for (const part of parts) {
      const id = part.category;
      const k = id && kinds[id];
      if (!k) continue;
      counted = true;
      if (k.kind === 'income') income.set(id, (income.get(id) || 0) + num(part.amount));
      else if (k.kind === 'cost') costs.set(id, (costs.get(id) || 0) - num(part.amount));
    }
    if (counted) count += 1;
  }
  return { income, costs, count };
}

/** Rente + bidrag of the loans' terms in a year: { amount, est, parts }. */
export function rentalInterestYear(loans, year) {
  let amount = 0;
  let est = false;
  const parts = [];
  for (const loan of loans || []) {
    const rows = mortgageSchedule(loan).filter((r) => r.date.startsWith(`${year}-`));
    if (!rows.length) continue;
    const interest = rows.reduce((t, r) => t + r.interest, 0);
    const contribution = rows.reduce((t, r) => t + r.contribution, 0);
    const planned = rows.some((r) => !r.paid);
    est = est || planned;
    amount += interest + contribution;
    parts.push({ label: `${loan.name}: rente, ${rows.length} terminer`, amount: interest });
    if (contribution) parts.push({ label: `${loan.name}: bidrag`, amount: contribution });
  }
  return { amount, est, parts };
}

/**
 * One rental's VSO figures for a year, for the whole property and per owner.
 *   property      the ejendom row (type 'udlejning')
 *   book          rentalBook (owners, taxScheme, leases, rent)
 *   postings      the rental account's postings ([{ konto_nummer, noegle, dato, beloeb, ... }])
 *   categoryOf    posting → category id (RENTAL_TAX_KINDS); null leaves it out
 *   partsOf       optional posting → [{ category, amount }] (a posting split over categories); wins over categoryOf
 *   loans         the property's loans (loanFromDb)
 *   propertyTax   ejendomsskatBook(...) of this property only, or null
 * Returns null when the property is not under VSO that year or not owned then, else
 * { year, ejendom, scheme, basis ('postings' | 'lease'), costsFrom, profit, interest, result, owners }
 * where profit/interest/result = { amount, est, parts } for the whole property and
 * owners = [{ owner, share, profit, interest, result }] (the owner's share).
 */
export function rentalTaxYear({ year, property, book = {}, postings = [], categoryOf = () => null, partsOf = null, loans = [], propertyTax = null, kinds = RENTAL_TAX_KINDS, today = new Date() }) {
  const ejendom = property.ejendom;
  const scheme = schemeFor(book.taxScheme, ejendom, year);
  const owners = rentalOwners(book.owners, ejendom, year);
  if (scheme !== 'VSO' || !owners.length) return null;
  const unfinished = year >= today.getFullYear();

  // Ejendomsskat from the ejendomsskat table, when it has the year: grundskyld (since 2024 through
  // the owner's skat, before that the billet) and the billet's posts (rottebekæmpelse). A rental
  // pays no ejendomsværdiskat, so a calculated one is left out.
  const tax = propertyTax ? ejendomsskatFor(propertyTax, year) : null;
  // In the takeover year the billet covers the whole year, but the seller paid the rates before the
  // takeover (settled in the refusionsopgørelse), so the account's own ejendomsskat postings are the
  // cost and the billet's lines are left out.
  const takeover = (book.owners || []).some((o) => o.ejendom === ejendom && o.fra > `${year}-01-01` && o.fra <= `${year}-12-31`)
    && !(book.owners || []).some((o) => o.ejendom === ejendom && o.fra < `${year}-01-01`);
  // A billet carried from an earlier year is only a guess: a year with its own postings uses those.
  const own = postingTotals(postings, categoryOf, year, kinds, partsOf);
  const grundskyld = tax ? tax.lines.filter((l) => l.post !== VAERDISKAT && !(l.via === 'billet' && (takeover || (l.carried && own.count)))) : [];
  const grundskyldEst = grundskyld.some((l) => l.calculated || l.carried);
  const billet = grundskyld.some((l) => l.via === 'billet');

  const basis = own.count ? 'postings' : 'lease';
  const income = [];
  if (basis === 'postings') {
    for (const [id, kr] of own.income) income.push({ label: kinds[id].label, amount: kr });
  } else {
    const leases = (book.leases || []).filter((l) => l.ejendom === ejendom);
    const kr = leaseRentYear(leases, book.rent, year);
    if (kr) income.push({ label: 'Husleje efter lejekontrakt', amount: kr });
    const ac = leaseAcontoYear(leases, book.aconto, year);
    if (ac) income.push({ label: 'Aconto efter lejekontrakt', amount: ac });
  }
  // Costs: this year's postings, else the latest earlier year's (≈).
  let costsFrom = year;
  let costs = own.costs;
  if (!own.count) {
    const years = [...new Set((postings || []).map((p) => Number(String(p.dato).slice(0, 4))))].filter((y) => y < year).sort((a, b) => b - a);
    for (const y of years) {
      const t = postingTotals(postings, categoryOf, y, kinds, partsOf);
      if (t.costs.size) {
        costs = t.costs;
        costsFrom = y;
        break;
      }
    }
  }
  const costParts = [];
  for (const [id, kr] of costs) {
    // The account's ejendomsskat postings are the billet (rottebekæmpelse; before 2024 also grundskyld):
    // left out only when the table has that year's billet, so grundskyld through skat adds to them.
    if (id === 'ejendomsskat' && billet) continue;
    // Maintenance is one-off (a plumber's bill): not carried into a year without its own postings
    // (Christian, 2026-12-12).
    if (costsFrom !== year && CARRY_SKIP.has(id)) continue;
    costParts.push({ label: costsFrom === year ? kinds[id].label : `${kinds[id].label} (som ${costsFrom})`, amount: -kr });
  }
  for (const post of [...new Set(grundskyld.map((l) => l.post))]) {
    const lines = grundskyld.filter((l) => l.post === post);
    const est = lines.some((l) => l.calculated || l.carried);
    costParts.push({ label: post, amount: -lines.reduce((t, l) => t + l.amount, 0) });
  }

  const profitParts = [...income, ...costParts].filter((p) => Math.abs(p.amount) >= 0.5);
  const profit = {
    amount: profitParts.reduce((t, p) => t + p.amount, 0),
    // Indtægter and ejerudgifter apart (the årsrapport's first two rows); costs as a positive amount.
    income: income.reduce((t, p) => t + p.amount, 0),
    costs: -costParts.reduce((t, p) => t + p.amount, 0),
    est: unfinished || basis === 'lease' || costsFrom !== year || grundskyldEst,
    parts: profitParts,
  };
  const interest = rentalInterestYear(loans, year);
  const result = { amount: profit.amount - interest.amount, est: profit.est || interest.est, parts: [{ label: 'Overskud før renter', amount: profit.amount }, { label: 'Renteudgifter', amount: -interest.amount }] };

  const scale = (x, share) => ({ amount: x.amount * share, est: x.est, ...(x.income != null ? { income: x.income * share, costs: x.costs * share } : {}), parts: share === 1 ? x.parts : x.parts.map((p) => ({ ...p, label: `${p.label} · ${Math.round(share * 100)} %`, amount: p.amount * share })) });
  return {
    year,
    ejendom,
    scheme,
    basis,
    costsFrom,
    profit,
    interest,
    result,
    owners: owners.map(({ owner, share }) => ({ owner, share, profit: scale(profit, share), interest: scale(interest, share), result: scale(result, share) })),
  };
}

/** A check within 1 % or 1,000 kr: the app's figure against the årsopgørelse. */
export const vsoMatches = (app, skat) => app != null && skat != null && Math.abs(app - skat) <= Math.max(1000, Math.abs(skat) * 0.01);

/**
 * The VSO figures of every rental for a year, joined per owner, for the Tax tab and the
 * forskudsopgørelse: [{ owner, profit, interest, result, rentals: [rentalTaxYear …], checks }].
 * ctx: { book, postingsFor(property), categoryOf, loansFor(property), propertyTaxFor(property), skat, today }.
 */
export function vsoYear(year, ctx) {
  const rentals = (ctx.book.properties || [])
    .filter((p) => p.type === 'udlejning')
    .map((property) =>
      rentalTaxYear({
        year,
        property,
        book: ctx.book,
        postings: ctx.postingsFor ? ctx.postingsFor(property) : [],
        categoryOf: ctx.categoryOf || (() => null),
        partsOf: ctx.partsOf || null,
        loans: ctx.loansFor ? ctx.loansFor(property) : [],
        propertyTax: ctx.propertyTaxFor ? ctx.propertyTaxFor(property) : null,
        today: ctx.today || new Date(),
      })
    )
    .filter(Boolean);
  const people = new Map();
  const add = (a, b, prefix) => ({ amount: a.amount + b.amount, est: a.est || b.est, parts: [...a.parts, ...b.parts.map((p) => ({ ...p, label: prefix ? `${prefix}: ${p.label}` : p.label }))] });
  const zero = () => ({ amount: 0, est: false, parts: [] });
  for (const r of rentals) {
    for (const o of r.owners) {
      const cur = people.get(o.owner) || { owner: o.owner, profit: zero(), interest: zero(), result: zero(), rentals: [] };
      const prefix = rentals.length > 1 ? r.ejendom : '';
      cur.profit = add(cur.profit, o.profit, prefix);
      cur.interest = add(cur.interest, o.interest, prefix);
      cur.result = add(cur.result, o.result, prefix);
      cur.rentals.push(r);
      people.set(o.owner, cur);
    }
  }
  const saved = (ctx.skat || []).filter((r) => Number(r.aar) === year && r.kilde_type === 'årsopgørelse');
  return [...people.values()].map((p) => {
    const checks = {};
    for (const [key, rubrik] of Object.entries(VSO_RUBRIKKER)) {
      const row = saved.find((r) => r.person === p.owner && String(r.rubrik) === rubrik);
      const skatKr = row ? (key === 'profit' ? Number(row.vaerdi) : Math.abs(Number(row.vaerdi))) : null;
      checks[rubrik] = { app: Math.round(p[key].amount), skat: skatKr, kilde: row ? row.kilde || `Årsopgørelse ${year}` : null };
    }
    return { ...p, checks };
  });
}

/** Virksomhedsskat on opsparet overskud in the VSO (the corporate tax rate), by income year. */
export const VSO_TAX_RATE = { 2023: 0.22, 2024: 0.22, 2025: 0.22, 2026: 0.22, 2027: 0.22 };
/** The marginal tax assumed when the money is taken out of the VSO (the owner's own sheet: 50 %). */
export const VSO_WITHDRAWAL_RATE = 0.5;
const vsoRate = (year) => VSO_TAX_RATE[year] ?? VSO_TAX_RATE[Math.max(...Object.keys(VSO_TAX_RATE).map(Number).filter((y) => y <= year))] ?? 0.22;

/**
 * After tax in the VSO, as the owner's sheet does it: each year's result (149) kept in the business as
 * opsparet overskud pays the virksomhedsskat (`VSO_TAX_RATE`); taking it out later costs the marginal tax
 * (`VSO_WITHDRAWAL_RATE`) less the virksomhedsskat already paid. A loss pays nothing (no carry-back).
 * results: [{ year, amount }] for every VSO year up to and including the year asked for, any order.
 * Returns { year, result, rate, tax, after, extra, personal, taxTotal, extraTotal } for the last year,
 * the totals summed over all the years given (the tax kept in the business and the tax still owed on
 * taking it all out).
 */
export function vsoAfterTax(results) {
  return vsoAfterTaxYears(results).at(-1) || null;
}

/** vsoAfterTax for every year given, oldest first, each with the running totals up to that year. */
export function vsoAfterTaxYears(results) {
  const list = [...results].sort((a, b) => a.year - b.year);
  let taxTotal = 0;
  let extraTotal = 0;
  return list.map(({ year, amount }) => {
    const rate = vsoRate(year);
    const base = Math.max(0, amount);
    const tax = base * rate;
    const extra = base * VSO_WITHDRAWAL_RATE - tax;
    taxTotal += tax;
    extraTotal += extra;
    return { year, result: amount, rate, tax, after: amount - tax, extra, personal: amount - tax - extra, taxTotal, extraTotal };
  });
}
