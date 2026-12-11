// A rental's own bank account (ejendom_bankkonto): every posting gets a category, the cash flow per
// month and year, and the year's result on a cash basis. Pure functions; rentalCashBook.js reads.
//
// Categories (`udlejning_kategori.kategori` holds a pick by hand; the app guesses the rest):
//   husleje        rent paid in by the tenant. A payment is split into rent and aconto by the lease
//                  in force on its date (aconto ÷ rent + aconto), so the cash flow shows both.
//   aconto         aconto / heat and water settlement money to or from the tenant
//   depositum, forudbetalt   held for the tenant: in the cash flow, never in the result
//   ejerforening, ejendomsskat, forsikring, vedligehold, administration, bank   running costs
//   laan           the loans' ydelse. With a laan_betalinger row pointing at the posting
//                  (bank_konto + bank_noegle) it is split: rente + bidrag are a cost, afdrag is not.
//                  Without one the whole ydelse stays in the cash flow and the result marks it ≈.
//   forbedring     improvements: capital, added to the anskaffelsessum, not a running cost
//   koeb           what the purchase cost (advokat, tinglysning, refusion): capital, as forbedring
//   ejer           money between the owner and the account, in or out: not income, not a cost
//   andet          nothing matched (marked ?, worth a pick)
//
// Result (cash basis) for a year = husleje + aconto − running costs − rente and bidrag, from what
// went through the account that year. Deposits, prepaid rent, afdrag, improvements and owner
// money are left out.

const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);

export const RENTAL_CATEGORIES = [
  { id: 'husleje', label: 'Husleje', kind: 'income' },
  { id: 'aconto', label: 'Aconto', kind: 'income' },
  { id: 'depositum', label: 'Depositum', kind: 'balance' },
  { id: 'forudbetalt', label: 'Forudbetalt leje', kind: 'balance' },
  { id: 'ejerforening', label: 'Ejerforening', kind: 'cost' },
  { id: 'ejendomsskat', label: 'Ejendomsskat', kind: 'cost' },
  { id: 'forsikring', label: 'Forsikring', kind: 'cost' },
  { id: 'vedligehold', label: 'Vedligehold', kind: 'cost' },
  { id: 'administration', label: 'Administration', kind: 'cost' },
  { id: 'bank', label: 'Bank: gebyr og renter', kind: 'cost' },
  { id: 'laan', label: 'Lån: ydelse', kind: 'loan' },
  { id: 'forbedring', label: 'Forbedring', kind: 'capital' },
  { id: 'koeb', label: 'Køb: omkostninger', kind: 'capital' },
  { id: 'ejer', label: 'Ejer: ind og ud', kind: 'owner' },
  { id: 'andet', label: 'Andet', kind: 'cost' },
];
export const RENTAL_LABELS = Object.fromEntries(RENTAL_CATEGORIES.map((c) => [c.id, c.label]));
const KIND = Object.fromEntries(RENTAL_CATEGORIES.map((c) => [c.id, c.kind]));
export const rentalKey = (r) => `${r.konto_nummer}|${r.noegle}`;

// Text rules, first match wins. Checked after the facts (linked rows, rent amounts, owner names).
const RULES = [
  ['depositum', /depositum|deposit/],
  ['forudbetalt', /forudbetalt/],
  ['aconto', /aconto|varmeregnskab|vandregnskab|forbrugsregnskab/],
  // Outgoing only (see guessRental): a payment to a loan, by text or Jyske's own loan categories
  // (Boliglån, Forbrugslån). A bare "lån" is not enough: money lent to or from someone is owner money.
  ['laan', /realkredit|totalkredit|nykredit|boliglån|boliglaan|forbrugslån|terminsydelse|ydelse|termin\b/],
  ['koeb', /advokat|tinglysning|refusionsopgørelse|skøde|købsomkostning/],
  ['ejerforening', /e\/f\b|\bef\b|ejerforening|ejerforen|grundejerforening|fællesudgift/],
  ['ejendomsskat', /ejendomsskat|ejd\.? ?skat|grundskyld|kommune/],
  ['forsikring', /forsikring|tryg|topdanmark|codan|alm\.? ?brand|\bgf\b|\bif\b|lb ?forsikring/],
  ['vedligehold', /vvs|maler|elektriker|el-?service|tømrer|murer|bauhaus|silvan|jem ?& ?fix|stark|handyhand|låsesmed|rengøring|vinduespuds|reparation|håndværk/],
  ['administration', /administration|ejendomsadm|boligportal|lejeloven|lejerbo|lejekontrakt/],
  ['bank', /gebyr|kontoførelse|overtræk|renter|rente\b/],
  ['ejer', /overførsel|overført|overf\.|egen konto|fra konto|til konto|opsparing/],
];

/** The lease in force on a day for the property's leases (latest start on or before it). */
function leaseOn(leases, day) {
  return [...leases].filter((l) => l.start_dato <= day && (!l.slut_dato || l.slut_dato >= addDays(day, -45))).sort((a, b) => b.start_dato.localeCompare(a.start_dato))[0] || null;
}
const inForce = (rows, day, key = 'gaelder_fra') => [...rows].filter((r) => r[key] <= day).sort((a, b) => a[key].localeCompare(b[key])).pop() || null;
function addDays(iso, n) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
}

/** What the tenant owes a month on a day: { rent, aconto } from lejemaal_husleje and lejemaal_aconto. */
export function monthlyDue(ctx, day) {
  const lease = leaseOn(ctx.leases || [], day);
  if (!lease) return { rent: 0, aconto: 0, lease: null };
  const rentRow = inForce((ctx.husleje || []).filter((r) => r.lejemaal_id === lease.id), day);
  const ac = (ctx.aconto || []).filter((r) => r.lejemaal_id === lease.id);
  let aconto = 0;
  for (const t of new Set(ac.map((r) => r.type))) aconto += num((inForce(ac.filter((r) => r.type === t), day) || {}).beloeb_md);
  return { rent: num(rentRow && rentRow.beloeb_md), aconto, lease };
}

/** Whether an amount is n whole months of what is due (n = 1–3), within 1 kr. */
function monthsOfRent(amount, due) {
  const m = due.rent + due.aconto;
  if (m <= 0) return 0;
  for (let n = 1; n <= 3; n++) if (Math.abs(amount - n * m) <= 1) return n;
  return 0;
}

/** Words (3+ letters) of the owners' and tenants' names, to spot their transfers by text. */
function nameWords(list) {
  return [...new Set(list.flatMap((s) => String(s || '').toLowerCase().split(/[^a-zæøå]+/)).filter((w) => w.length >= 3))];
}

/**
 * The app's guess for one posting. ctx: { leases, husleje, aconto, depositum, forudbetalt,
 * loanPayments, loans, owners } (rows of the rental's tables). Returns { category, unsure }.
 */
export function guessRental(r, ctx = {}) {
  const key = rentalKey(r);
  const amount = num(r.beloeb);
  const text = `${r.tekst || ''} ${r.hovedkategori || ''} ${r.kategori || ''}`.toLowerCase();
  const linked = (rows) => (rows || []).some((x) => x.bank_konto === r.konto_nummer && x.bank_noegle === r.noegle);
  if (linked(ctx.loanPayments)) return { category: 'laan', unsure: false };
  if (linked(ctx.depositum)) return { category: 'depositum', unsure: false };
  if (linked(ctx.forudbetalt)) return { category: 'forudbetalt', unsure: false };
  if (linked(ctx.forbedring)) return { category: 'forbedring', unsure: false };
  // A loan paid from this account with the bank's own category on the posting.
  if (amount < 0 && (ctx.loans || []).some((l) => l.bank_konto === r.konto_nummer && l.bank_kategori && text.includes(String(l.bank_kategori).toLowerCase()))) {
    return { category: 'laan', unsure: false };
  }
  // Paid to one of the property's loans: its loan number is in the text ("Til <reg> <number>").
  const digits = text.replace(/[^0-9]/g, '');
  if (amount < 0 && (ctx.loans || []).some((l) => {
    const n = String(l.laanenummer || '').replace(/[^0-9]/g, '');
    return n.length >= 5 && digits.includes(n);
  })) return { category: 'laan', unsure: false };
  if (amount > 0) {
    // A deposit or prepaid rent typed in with the same amount within a week.
    const near = (rows) => (rows || []).some((x) => !x.bank_noegle && Math.abs(num(x.beloeb) - amount) <= 1 && Math.abs(Date.parse(x.dato) - Date.parse(r.dato)) <= 7 * 86400000);
    if (/depositum/.test(text) || near(ctx.depositum)) return { category: 'depositum', unsure: false };
    if (/forudbetalt/.test(text) || near(ctx.forudbetalt)) return { category: 'forudbetalt', unsure: false };
    const due = monthlyDue(ctx, r.dato);
    if (monthsOfRent(amount, due) || /husleje|\bleje\b/.test(text)) return { category: 'husleje', unsure: false };
    const tenants = nameWords((ctx.leases || []).map((l) => l.lejere));
    if (due.lease && tenants.some((w) => text.includes(w))) return { category: 'husleje', unsure: !monthsOfRent(amount, due) };
  }
  const owners = nameWords((ctx.owners || []).map((o) => o.ejer));
  if (owners.some((w) => text.includes(w))) return { category: 'ejer', unsure: false };
  for (const [cat, re] of RULES) {
    if ((cat === 'laan' || cat === 'koeb') && amount > 0) continue;
    if (re.test(text)) return { category: cat, unsure: false };
  }
  return { category: 'andet', unsure: true };
}

/**
 * Every posting of the rental account with its category: a pick in `ctx.picks`
 * (udlejning_kategori rows) wins over the guess. Oldest first.
 */
export function categorizeRental(postings = [], ctx = {}) {
  const picks = new Map((ctx.picks || []).map((p) => [`${p.bank_konto}|${p.bank_noegle}`, p.kategori]));
  return [...postings]
    .sort((a, b) => a.dato.localeCompare(b.dato))
    .map((r) => {
      const key = rentalKey(r);
      const g = guessRental(r, ctx);
      const picked = picks.has(key) && RENTAL_LABELS[picks.get(key)] ? picks.get(key) : null;
      return { ...r, beloeb: num(r.beloeb), key, guess: g.category, category: picked || g.category, picked: Boolean(picked), unsure: !picked && g.unsure };
    });
}

/** A categoryOf(posting) callback for other modules (e.g. the Tax tab's rental figures). */
export function rentalCategoryOf(items = []) {
  const by = new Map(items.map((it) => [it.key, it.category]));
  return (posting) => by.get(posting.key || rentalKey(posting)) || null;
}

/**
 * One posting as amounts per line of the cash flow: a rent payment split into husleje and aconto,
 * a loan payment with a linked laan_betalinger row into rente+bidrag and afdrag.
 * Returns [{ line, kr }] (kr signed as on the account).
 */
export function postingParts(it, ctx = {}) {
  const a = it.beloeb;
  // A posting the deposit or prepaid-rent rows point at (bank_konto + bank_noegle): those parts are
  // held for the tenant; what is left of a payment in is rent (e.g. deposit + prepaid + first rent).
  const linked = (rows) => (rows || []).filter((x) => x.bank_konto === it.konto_nummer && x.bank_noegle === it.noegle).reduce((t, x) => t + num(x.beloeb), 0);
  const dep = linked(ctx.depositum);
  const pre = linked(ctx.forudbetalt);
  if ((dep || pre) && ['depositum', 'forudbetalt', 'husleje'].includes(it.category)) {
    const rest = Math.round((a - dep - pre) * 100) / 100;
    const parts = [];
    if (dep) parts.push({ line: 'depositum', kr: dep });
    if (pre) parts.push({ line: 'forudbetalt', kr: pre });
    if (rest) parts.push(...(rest > 0 ? postingParts({ ...it, beloeb: rest, category: 'husleje', noegle: '\u0000' }, ctx) : [{ line: 'depositum', kr: rest }]));
    return parts;
  }
  if (it.category === 'husleje') {
    const due = monthlyDue(ctx, it.dato);
    const share = due.rent + due.aconto > 0 ? due.aconto / (due.rent + due.aconto) : 0;
    const aconto = Math.round(a * share * 100) / 100;
    return aconto ? [{ line: 'husleje', kr: a - aconto }, { line: 'aconto', kr: aconto }] : [{ line: 'husleje', kr: a }];
  }
  if (it.category === 'laan') {
    const p = (ctx.loanPayments || []).find((x) => x.bank_konto === it.konto_nummer && x.bank_noegle === it.noegle);
    if (p) {
      const interest = -(num(p.rente) + num(p.bidrag));
      return [{ line: 'renter', kr: interest }, { line: 'afdrag', kr: a - interest }];
    }
    return [{ line: 'ydelse', kr: a }];
  }
  return [{ line: it.category, kr: a }];
}

// The cash flow's lines in order. `result`: counts in the year's result (cash basis).
export const CASH_LINES = [
  { id: 'husleje', label: 'Husleje', result: true },
  { id: 'aconto', label: 'Aconto', result: true },
  { id: 'ejerforening', label: 'Ejerforening', result: true },
  { id: 'ejendomsskat', label: 'Ejendomsskat', result: true },
  { id: 'forsikring', label: 'Forsikring', result: true },
  { id: 'vedligehold', label: 'Vedligehold', result: true },
  { id: 'administration', label: 'Administration', result: true },
  { id: 'bank', label: 'Bank', result: true },
  { id: 'andet', label: 'Andet', result: true },
  { id: 'renter', label: 'Renter og bidrag', result: true },
  { id: 'ydelse', label: 'Ydelse, ikke delt ≈', result: true, approx: true },
  { id: 'afdrag', label: 'Afdrag', result: false },
  { id: 'forbedring', label: 'Forbedring', result: false },
  { id: 'koeb', label: 'Køb: omkostninger', result: false },
  { id: 'depositum', label: 'Depositum', result: false },
  { id: 'forudbetalt', label: 'Forudbetalt leje', result: false },
  { id: 'ejer', label: 'Ejer ind/ud', result: false },
];
const IN_RESULT = new Set(CASH_LINES.filter((l) => l.result).map((l) => l.id));
export const OPERATING = new Set(['husleje', 'aconto', 'ejerforening', 'ejendomsskat', 'forsikring', 'vedligehold', 'administration', 'bank', 'andet']);

/**
 * Totals per period ('YYYY-MM' or 'YYYY'): { period, lines: { line: kr }, drift (rent and running
 * costs), result (cash basis), loan (ydelse), owner, net (the account's change) }, oldest first.
 */
export function cashFlow(items = [], ctx = {}, by = 'month') {
  const out = new Map();
  for (const it of items) {
    const period = by === 'year' ? it.dato.slice(0, 4) : it.dato.slice(0, 7);
    if (!out.has(period)) out.set(period, { period, lines: {}, drift: 0, result: 0, loan: 0, owner: 0, net: 0, approx: false });
    const p = out.get(period);
    for (const part of postingParts(it, ctx)) {
      p.lines[part.line] = (p.lines[part.line] || 0) + part.kr;
      if (OPERATING.has(part.line)) p.drift += part.kr;
      if (IN_RESULT.has(part.line)) p.result += part.kr;
      if (['renter', 'afdrag', 'ydelse'].includes(part.line)) p.loan += part.kr;
      if (part.line === 'ydelse') p.approx = true;
      if (part.line === 'ejer') p.owner += part.kr;
      p.net += part.kr;
    }
  }
  // The loans' terms as the bank charged them (laan_betalinger of the property's loans that point at
  // no posting: the rental pays its loans by monthly transfers, the bank charges interest per term).
  // Where they exist, the result takes rente + bidrag from the terms, by the term's date, instead of
  // the transfers' whole amounts; the transfers stay in the cash flow as the loan's money.
  const ids = new Set((ctx.loans || []).map((l) => l.id));
  const terms = (ctx.loanPayments || []).filter((t) => ids.has(t.laan_id) && !t.bank_noegle);
  if (terms.length) {
    for (const t of terms) {
      const day = String(t.termin).slice(0, 10);
      const period = by === 'year' ? day.slice(0, 4) : day.slice(0, 7);
      if (!out.has(period)) out.set(period, { period, lines: {}, drift: 0, result: 0, loan: 0, owner: 0, net: 0, approx: false });
      const p = out.get(period);
      p.interest = (p.interest || 0) - (num(t.rente) + num(t.bidrag));
    }
    for (const p of out.values()) {
      p.result += -(p.lines.ydelse || 0) + (p.interest || 0);
      p.termsKnown = true;
      p.approx = false;
    }
  }
  return [...out.values()].sort((a, b) => a.period.localeCompare(b.period));
}

/** The kind of a category ('income', 'cost', 'loan', 'balance', 'owner', 'capital'). */
export const rentalKind = (category) => KIND[category] || 'cost';
