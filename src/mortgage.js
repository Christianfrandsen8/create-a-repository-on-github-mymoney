// Danish mortgage (realkreditlån) payment schedule.
//
// Mirrors the owner's spreadsheet ("Realkreditlån" sheet):
// - an optional first, shorter term (stub) from the payout date to the first term end,
//   with interest and contribution for that share of a term and a given repayment;
// - then quarterly terms with a fixed payment before contribution (ydelse før bidrag):
//     contribution (bidrag) = balance × contribution rate per term (the spreadsheet rounds it)
//     interest (rente)      = balance × interest rate per term (by the term's year)
//     repayment (afdrag)    = payment − interest
// - the fixed payment is the annuity on the balance after the stub (rounded to whole kroner)
//   at the first year's rate over the remaining terms, unless given;
// - at a rate reset (rentetilpasning) the bank works out a new fixed payment over the terms left;
// - the last term pays what is left (balance + interest), so the loan ends at exactly 0.
// Interest and contribution are tax deductible (rentefradrag): `deduction.basePct` on all of it
// (kommuneskat + kirkeskat), plus `deduction.extraPct` on the first `deduction.extraLimit` kr per
// person and calendar year (the 8% nedslag on negative kapitalindkomst up to 50,000 kr), split
// evenly between `deduction.people` borrowers. `deduction.basePctFor(year)` can give each
// borrower's own kommuneskat + kirkeskat (see taxRatesFor). A plain `deductionRate` also works.

import { ejendomsskatPerMonth, hasBilletLines } from './ejendomsskat.js';

function parseDate(iso) {
  const [y, m, d] = String(iso).slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

function iso({ y, m, d }) {
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// Last day of the month `months` after the month of `date`.
function monthEndAfter(date, months) {
  const { y, m } = parseDate(date);
  const idx = y * 12 + (m - 1) + months;
  const ny = Math.floor(idx / 12);
  const nm = (idx % 12) + 1;
  return iso({ y: ny, m: nm, d: new Date(Date.UTC(ny, nm, 0)).getUTCDate() });
}

/** Fixed payment per term for an annuity: balance × r / (1 − (1 + r)^−n). */
export function annuityPayment(balance, ratePerTerm, terms) {
  if (terms <= 0) return balance;
  if (!ratePerTerm) return balance / terms;
  return (balance * ratePerTerm) / (1 - (1 + ratePerTerm) ** -terms);
}

/** The entry of `rates` in force on a date: the latest with `from` on or before it (else the first). */
export function rateEntryOn(rates, date) {
  let found = null;
  for (const r of [...(rates || [])].sort((a, b) => String(a.from).localeCompare(String(b.from)))) {
    if (String(r.from) <= String(date)) found = r;
  }
  return found || (rates || [])[0] || null;
}

/** Number of terms from the first term end to the last, both included. */
export function termCount(firstTermEnd, lastTermEnd, termsPerYear = 4) {
  const a = parseDate(firstTermEnd);
  const b = parseDate(lastTermEnd);
  return Math.round((b.y * 12 + b.m - (a.y * 12 + a.m)) / (12 / termsPerYear)) + 1;
}

/** The term ends of a loan: [firstTermEnd, …, lastTermEnd]. */
export function termDates(firstTermEnd, terms, termsPerYear = 4) {
  return Array.from({ length: terms }, (_, i) => monthEndAfter(firstTermEnd, i * (12 / termsPerYear)));
}

/**
 * Interest rate per term for a date: the latest entry in `rates` whose `from` is on or
 * before it. `rates` = [{ from: 'YYYY-MM-DD', perTerm }] or [{ from, annualPct }].
 */
export function rateOn(rates, date, termsPerYear = 4) {
  let found = null;
  for (const r of [...rates].sort((a, b) => String(a.from).localeCompare(String(b.from)))) {
    if (String(r.from) <= String(date)) found = r;
  }
  if (!found) found = rates[0];
  if (!found) return 0;
  return found.perTerm ?? Number(found.annualPct) / 100 / termsPerYear;
}

/**
 * The full payment schedule.
 * loan = {
 *   principal, payoutDate, firstTermEnd, terms (count incl. the stub), termsPerYear = 4,
 *   contributionRate (per term), roundContribution (as the spreadsheet; the bank does not),
 *   rates: [{ from, perTerm | annualPct, reset?, balance? }] (reset: rentetilpasning, a new
 *   payment from that date; balance: the bank's balance at the reset),
 *   stub: { share, ratePerTerm?, repayment } (optional), payment (optional),
 *   From the database (loanFromDb) instead: lastTermEnd (for terms), type annuitet | serie |
 *   staaende, autoReset (every change of rate entry gives a new payment, as the bank does),
 *   rates [{ from, annualPct, contributionPct?, interestOnly? }], paid [{ date, total, interest,
 *   contribution, repayment, balance, paidOn?, bankKey? }] (terms paid, as the bank charged them),
 *   deduction: { basePct, basePctFor?(year) → [pct per person], extraPct, extraLimit, people }
 *   or deductionRate (default none)
 * }
 * Returns [{ n, date, payment, contribution, total, interest, interestAndContribution,
 *            repayment, balance, deduction, totalAfterTax, costAfterTax, stub? }].
 */
export function mortgageSchedule(loan) {
  const perYear = loan.termsPerYear || 4;
  const monthsPerTerm = 12 / perYear;
  const d = loan.deduction || { basePct: (Number(loan.deductionRate) || 0) * 100 };
  // Each borrower pays half; the base rate is the average of their own rates for that year.
  const baseRate = (year) => {
    const pcts = d.basePctFor ? d.basePctFor(Number(year)) : null;
    if (pcts && pcts.length) return pcts.reduce((t, v) => t + v, 0) / pcts.length / 100;
    return (Number(d.basePct) || 0) / 100;
  };
  const extraRate = (Number(d.extraPct) || 0) / 100;
  const extraLimit = (Number(d.extraLimit) || 0) * (Number(d.people) || 1);
  const extraUsed = new Map(); // year → cost already given the extra deduction
  const bidragDefault = Number(loan.contributionRate) || 0;
  const contributionPerTerm = (entry) =>
    entry && entry.contributionPct != null ? Number(entry.contributionPct) / 100 / perYear : bidragDefault;
  // `bankRounding` (loans from the database): every term in øre as the bank prints it: rente and
  // bidrag each rounded, afdrag = the fixed payment − rente, restgæld = the last one − afdrag.
  const ore = (v) => (loan.bankRounding ? Math.round(v * 100) / 100 : v);
  const rows = [];
  let balance = Number(loan.principal) || 0;
  let date = loan.firstTermEnd;
  const totalTerms =
    Number(loan.terms) || (loan.lastTermEnd ? termCount(loan.firstTermEnd, loan.lastTermEnd, perYear) : Infinity);
  let left = Number(loan.terms) || (Number.isFinite(totalTerms) ? totalTerms : 0);

  const push = (row) => {
    const interestAndContribution = row.interest + row.contribution;
    const year = row.date.slice(0, 4);
    const used = extraUsed.get(year) || 0;
    const extraBase = Math.max(0, Math.min(interestAndContribution, extraLimit - used));
    extraUsed.set(year, used + extraBase);
    const deduction = interestAndContribution * baseRate(year) + extraBase * extraRate;
    rows.push({
      n: rows.length + 1,
      date: row.date,
      payment: row.total - row.contribution,
      contribution: row.contribution,
      total: row.total,
      interest: row.interest,
      interestAndContribution,
      repayment: row.total - interestAndContribution,
      balance: row.balance,
      deduction,
      totalAfterTax: row.total - deduction,
      costAfterTax: interestAndContribution - deduction,
      ...(row.stub ? { stub: true } : {}),
      ...(row.reset ? { reset: true } : {}),
      ...(row.paid ? { paid: true, paidOn: row.paidOn || null, bankKey: row.bankKey || null } : {}),
      ...(row.estimate ? { estimate: true } : {}),
    });
  };

  // Terms already paid, as the bank charged them; the plan goes on from the last balance.
  const paid = [...(loan.paid || [])].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  for (const p of paid) {
    push({ ...p, paid: true });
    balance = Number(p.balance);
    date = monthEndAfter(p.date, monthsPerTerm);
    left -= 1;
  }

  // A stub without the bank's repayment: that share of the first full term's repayment, from an
  // annuity (or series) over all the terms at the first rate; nothing for interest-only loans.
  const stubRepayment = (principal, share) => {
    const entry = rateEntryOn(loan.rates, date);
    const kind = loan.type || 'annuitet';
    if (kind === 'staaende' || (entry && entry.interestOnly) || !Number.isFinite(totalTerms)) return 0;
    if (kind === 'serie') return (principal / totalTerms) * share;
    const rate = rateOn(loan.rates, date, perYear);
    return (annuityPayment(principal, rate, totalTerms) - principal * rate) * share;
  };

  if (loan.stub && !paid.length) {
    const share = Number(loan.stub.share) || 0;
    const rate = loan.stub.ratePerTerm ?? rateOn(loan.rates, date, perYear);
    const interest = ore(balance * rate * share);
    const contribution = ore(balance * contributionPerTerm(rateEntryOn(loan.rates, date)) * share);
    const repayment = loan.stub.repayment != null ? Number(loan.stub.repayment) || 0 : ore(stubRepayment(balance, share));
    balance -= repayment;
    push({ date, interest, contribution, total: interest + contribution + repayment, balance, stub: true, estimate: !!loan.stub.estimate });
    date = monthEndAfter(date, monthsPerTerm);
    left -= 1;
  }

  const lastPaid = paid[paid.length - 1];
  const lastPaidEntry = lastPaid ? rateEntryOn(loan.rates, lastPaid.date) : null;
  let payment = loan.payment ?? null;
  if (payment == null && lastPaid && loan.bankRounding && !(lastPaidEntry && lastPaidEntry.interestOnly)) {
    // Until the next rate change the bank keeps the fixed payment before bidrag (rente + afdrag)
    // it charged on the last paid term.
    payment = ore(Number(lastPaid.interest) + Number(lastPaid.repayment));
  }
  if (payment == null) {
    const start = paid.length || loan.autoReset ? balance : Math.round(balance);
    payment = ore(annuityPayment(start, rateOn(loan.rates, date, perYear), left));
  }
  const roundContribution = (v) => (loan.roundContribution ? Math.round(v) : ore(v));
  const resets = (loan.rates || []).filter((r) => r.reset);
  const used = new Set();
  const type = loan.type || 'annuitet';
  let prevEntry = paid.length ? rateEntryOn(loan.rates, paid[paid.length - 1].date) : null;

  // Safety stop: a payment below the interest would never pay the loan off.
  for (let guard = 0; balance > 0.005 && guard < 2000; guard += 1) {
    const entry = rateEntryOn(loan.rates, date);
    const rate = rateOn(loan.rates, date, perYear);
    const bidrag = contributionPerTerm(entry);
    const termsLeft = totalTerms - rows.length;
    // Rate reset (rentetilpasning): spread what is left over the remaining terms, so the loan
    // still ends on time. Like the bank, the first payment after a reset is rounded to whole
    // kroner. `autoReset`: every new rate entry is a reset; otherwise only entries marked reset.
    let reset = resets.find((r) => !used.has(r) && String(r.from) <= date) || null;
    if (reset) used.add(reset);
    if (!reset && loan.autoReset && prevEntry && entry !== prevEntry) reset = entry;
    if (!loan.autoReset && reset && reset.balance != null) balance = Number(reset.balance);
    if (reset) {
      const before = annuityPayment(balance, rate, termsLeft);
      const c = roundContribution(balance * bidrag);
      payment = Math.round(before + c) - c;
    }
    prevEntry = entry;
    const contribution = roundContribution(balance * bidrag);
    const interest = ore(balance * rate);
    const isLast = rows.length + 1 >= totalTerms;
    let before;
    if (entry && entry.interestOnly && !isLast) before = interest;
    else if (type === 'serie') before = interest + ore(balance / Math.max(1, termsLeft));
    else if (type === 'staaende') before = isLast ? balance + interest : interest;
    else before = payment >= balance + interest || isLast ? balance + interest : payment;
    // After an interest-only period the payment is worked out again (autoReset catches the new entry).
    balance = Math.max(0, ore(balance - (before - interest)));
    if (balance < 0.005) balance = 0;
    push({ date, interest, contribution, total: before + contribution, balance, estimate: !!(entry && entry.estimate), ...(reset ? { reset: true } : {}) });
    date = monthEndAfter(date, monthsPerTerm);
  }
  return rows;
}

/** Sums per calendar year: [{ year, payment, contribution, total, interest, repayment, ..., balance }]. */
export function scheduleByYear(rows) {
  const keys = ['payment', 'contribution', 'total', 'interest', 'interestAndContribution', 'repayment', 'deduction', 'totalAfterTax', 'costAfterTax'];
  const years = new Map();
  for (const r of rows) {
    const year = Number(r.date.slice(0, 4));
    if (!years.has(year)) years.set(year, { year, terms: 0, ...Object.fromEntries(keys.map((k) => [k, 0])) });
    const y = years.get(year);
    y.terms += 1;
    for (const k of keys) y[k] += r[k];
    y.balance = r.balance;
  }
  return [...years.values()];
}

/**
 * Kommuneskat + kirkeskat per person for a year, from the årsopgørelse (aarsopgoerelse, one record
 * per person and year: [{ owner, year, kommuneskat_pct, kirkeskat_pct }]; records without rates are
 * skipped): each person's row for that year, or
 * their latest earlier one, or their earliest one; `fallbackPct` for someone with no rows.
 * Returns { pctFor(year) → [pct per person], used(year) → [{ owner, year, pct, fallback }] }.
 */
export function taxRatesFor(rows, people = ['Christian', 'Janne'], fallbackPct = 0) {
  const pick = (owner, year) => {
    const hasRate = (r) => r.kommuneskat_pct !== null && r.kommuneskat_pct !== undefined && Number.isFinite(Number(r.kommuneskat_pct));
    const mine = (rows || []).filter((r) => r.owner === owner && hasRate(r)).sort((a, b) => a.year - b.year);
    const r = [...mine].reverse().find((x) => x.year <= year) || mine[0];
    if (!r) return { owner, year: null, pct: fallbackPct, fallback: true };
    return { owner, year: r.year, pct: Number(r.kommuneskat_pct) + Number(r.kirkeskat_pct || 0), fallback: false };
  };
  const used = (year) => people.map((o) => pick(o, year));
  return { used, pctFor: (year) => used(year).map((u) => u.pct) };
}

/** The loan with each borrower's own kommuneskat + kirkeskat from the årsopgørelse records (null: the code's). */
export function loanWithTaxRates(loan, taxRateRows, people = loan.people || ['Christian', 'Janne']) {
  if (!taxRateRows || !loan.deduction) return { loan, rates: null };
  const rates = taxRatesFor(taxRateRows, people, loan.deduction.basePct);
  return { loan: { ...loan, deduction: { ...loan.deduction, basePctFor: rates.pctFor } }, rates };
}

/**
 * Share of a full term that the first term covers: the days from the payout to the first term
 * end, out of the days in a full term ending then. 1 when the payout is on or before the term start.
 */
export function firstTermShare(payoutDate, firstTermEnd, termsPerYear = 4) {
  if (!payoutDate || !firstTermEnd) return 1;
  const end = Date.parse(firstTermEnd);
  const start = Date.parse(monthEndAfter(firstTermEnd, -12 / termsPerYear));
  const share = (end - Date.parse(payoutDate)) / (end - start);
  return share > 0 && share < 1 ? share : 1;
}

/** Tax deduction rules (tax law, not the loan): basePct is only the fallback (Copenhagen 2025). */
export const DEFAULT_DEDUCTION = { basePct: 23.39 + 0.8, extraPct: 8, extraLimit: 50000, people: 2 };

const num = (v) => (v === null || v === undefined || v === '' ? null : Number(v));

/** Borrowers of a loan for the tax deduction: Fælles = both, half each. */
export const loanPeople = (owner) => (owner === 'Christian' || owner === 'Janne' ? [owner] : ['Janne', 'Christian']);

/**
 * A loan for mortgageSchedule from the database: laan row + its laan_satser + laan_betalinger.
 */
export function loanFromDb(laan, satser = [], betalinger = []) {
  const people = loanPeople(laan.ejer);
  return {
    id: laan.id,
    name: laan.navn,
    lender: laan.laangiver || '',
    number: laan.laanenummer || '',
    owner: laan.ejer || 'Fælles',
    principal: Number(laan.hovedstol),
    payoutDate: laan.udbetalt,
    firstTermEnd: laan.foerste_termin,
    lastTermEnd: laan.sidste_termin,
    note: laan.note || '',
    termsPerYear: Number(laan.terminer_pr_aar) || 4,
    type: laan.laanetype || 'annuitet',
    autoReset: true,
    bankRounding: true,
    bankAccount: laan.bank_konto || null,
    bankCategory: laan.bank_kategori || null,
    rates: satser
      .filter((r) => r.laan_id === laan.id)
      .map((r) => ({
        id: r.id || null,
        from: r.gaelder_fra,
        annualPct: Number(r.rentesats),
        contributionPct: num(r.bidragssats) ?? 0,
        interestOnly: !!r.afdragsfri,
        estimate: !!r.skoen,
        source: r.kilde || '',
      })),
    paid: betalinger
      .filter((b) => b.laan_id === laan.id)
      .map((b) => ({
        id: b.id || null,
        date: b.termin,
        total: Number(b.ydelse),
        interest: Number(b.rente),
        contribution: Number(b.bidrag),
        repayment: Number(b.afdrag),
        balance: Number(b.restgaeld),
        paidOn: b.betalt_dato || null,
        source: b.kilde || '',
        bankKey: b.bank_konto && b.bank_noegle ? `${b.bank_konto}|${b.bank_noegle}` : null,
      })),
    deduction: { ...DEFAULT_DEDUCTION, people: people.length },
    people,
    ...stubFor(laan),
  };
}

// A first term shorter than a full one: interest and contribution for its share of a term; the
// repayment is the bank's own figure, so until that term is paid it is an estimate (skøn).
function stubFor(laan) {
  const share = firstTermShare(laan.udbetalt, laan.foerste_termin, Number(laan.terminer_pr_aar) || 4);
  return share < 1 ? { stub: { share, repayment: null, estimate: true } } : {};
}

/**
 * Payments to a loan in the bank's transactions that are not registered yet, as laan_betalinger
 * rows. A transaction counts when it is money out of the loan's account (bank_konto, if set) in
 * its category (bank_kategori) and falls within 20 days of the next unpaid term end. The bank's
 * statement only has the amount; it is split the way the bank does it:
 *   rente = restgæld × rentesats / terms a year, bidrag = restgæld × bidragssats / terms a year,
 *   afdrag = amount − rente − bidrag (a first, shorter term: by days since the payout).
 * bankRows: [{ konto_nummer, noegle, dato, beloeb, kategori }]. Returns rows in term order.
 */
export function matchLoanPayments(loan, bankRows) {
  if (!loan.bankCategory) return [];
  const perYear = loan.termsPerYear || 4;
  const terms = termDates(loan.firstTermEnd, termCount(loan.firstTermEnd, loan.lastTermEnd, perYear), perYear);
  const known = new Set(loan.paid.map((p) => p.bankKey).filter(Boolean));
  const paidDates = new Set(loan.paid.map((p) => p.date));
  const candidates = (bankRows || [])
    .filter((r) => r.kategori === loan.bankCategory && Number(r.beloeb) < 0)
    .filter((r) => !loan.bankAccount || r.konto_nummer === loan.bankAccount)
    .filter((r) => !known.has(`${r.konto_nummer}|${r.noegle}`))
    .sort((a, b) => String(a.dato).localeCompare(String(b.dato)));
  const last = [...loan.paid].sort((a, b) => String(a.date).localeCompare(String(b.date))).at(-1);
  let balance = last ? last.balance : loan.principal;
  const out = [];
  for (const r of candidates) {
    const next = terms.find((t) => !paidDates.has(t));
    if (!next) break;
    const days = Math.abs(Date.parse(r.dato) - Date.parse(next)) / 86400000;
    if (days > 20) continue;
    const entry = rateEntryOn(loan.rates, next);
    const idx = terms.indexOf(next);
    const share = idx === 0 ? firstTermShare(loan.payoutDate, next, perYear) : 1;
    const rente = round2((balance * (entry ? entry.annualPct : 0)) / 100 / perYear * share);
    const bidrag = round2((balance * (entry ? entry.contributionPct || 0 : 0)) / 100 / perYear * share);
    const ydelse = round2(-Number(r.beloeb));
    const afdrag = round2(ydelse - rente - bidrag);
    balance = round2(balance - afdrag);
    paidDates.add(next);
    out.push({
      laan_id: loan.id,
      termin: next,
      ydelse,
      rente,
      bidrag,
      afdrag,
      restgaeld: balance,
      betalt_dato: r.dato,
      bank_konto: r.konto_nummer,
      bank_noegle: r.noegle,
      kilde: 'Budgetkonto',
    });
  }
  return out;
}

const round2 = (v) => Math.round(v * 100) / 100;

/**
 * What counts as husleje in the bank's transactions, bucket by bucket. The bank's categories are
 * mostly right, with two fixes: the ejerskiftegebyr paid with the first fællesudgift is a one-off,
 * so the deposits that covered it (text "Ejerskiftegebyr", filed under Lån og gæld) are netted off
 * in the same bucket; and the indboforsikring (filed under Forsikringer) is a housing cost.
 * Anything else under the main category Bolig gets a bucket of its own, by its category.
 */
export const HOUSING_BUCKETS = [
  { label: 'Ejerforening og fællesudgifter', match: (r) => r.kategori === 'Ejerforening og fællesudgifter' || /ejerskift/i.test(r.tekst || '') },
  { label: 'Ejendomsskat', match: (r) => r.kategori === 'Ejendomsskat' },
  { label: 'El', match: (r) => r.kategori === 'El' },
  { label: 'Indboforsikring', match: (r) => /indbo/i.test(r.tekst || '') },
];

/** The husleje bucket of a bank transaction, or null when it is not a housing cost. */
export function housingBucket(r, loan, mainCategory = 'Bolig') {
  if (loan && loan.bankCategory && r.kategori === loan.bankCategory) return loan.bankCategory;
  const b = HOUSING_BUCKETS.find((x) => x.match(r));
  if (b) return b.label;
  return r.hovedkategori === mainCategory ? r.kategori || mainCategory : null;
}

/** The loan's line in the husleje: its rente and bidrag after rentefradrag (afdrag is savings). */
export const LOAN_HOUSING_LABEL = 'Rente og bidrag efter rentefradrag';

const monthsBetween = (from, to) => {
  const [fy, fm] = from.split('-').map(Number);
  const [ty, tm] = to.split('-').map(Number);
  return (ty - fy) * 12 + (tm - fm) + 1;
};

/**
 * Average monthly husleje (see HOUSING_BUCKETS) on the loan's account.
 *   ahead: the next 12 months, after the last whole month the transactions cover.
 *   life:  the loan's whole term, from the month of the payout to the last term (30 years).
 * The loan counts only with rente and bidrag after rentefradrag (each row's costAfterTax, so the
 * schedule needs the tax rates: loanWithTaxRates): paid terms as the bank charged them, the rest
 * from the plan (the last known rate kept to the end). Afdrag is savings, given on its own as
 * `repayment`. Ejendomsskat comes from the ejendomsskat facts when there are any (propertyTax:
 * ejendomsskatBook(...); each month at its year's figures: documents, else calculated). Everything else is its monthly average so far (from the payout month to the last
 * paid term, or to the last whole month covered), kept as it is.
 * schedule: mortgageSchedule(loan); bankRows: [{ dato, tekst, beloeb, hovedkategori, kategori, konto_nummer }];
 * coveredTo: the last day the transactions cover (YYYY-MM-DD).
 * Returns null without transactions, else
 * { from, to, months, aheadFrom, aheadTo, lifeFrom, lifeTo, lifeMonths,
 *   ahead: { parts: [{ label, perMonth }], total, repayment }, life: { parts, total, repayment } }
 * with parts as kr per month, the loan first.
 */
export function averageHousing(loan, schedule, bankRows, coveredTo, { mainCategory = 'Bolig', propertyTax = null } = {}) {
  if (!coveredTo || !schedule.length) return null;
  const rows = (bankRows || []).filter((r) => !loan.bankAccount || r.konto_nummer === loan.bankAccount);
  if (!rows.some((r) => housingBucket(r, loan, mainCategory))) return null;
  const lastWhole = coveredTo === monthEndAfter(coveredTo, 0) ? coveredTo : monthEndAfter(coveredTo, -1);
  const lastPaid = [...schedule].reverse().find((r) => r.paid);
  // The months so far, for the average of everything but the loan.
  const to = lastPaid && lastPaid.date <= lastWhole ? lastPaid.date : lastWhole;
  const first = loan.payoutDate || rows.map((r) => String(r.dato)).sort()[0];
  const from = `${first.slice(0, 7)}-01`;
  if (from > to) return null;
  const months = monthsBetween(from, to);
  const aheadTo = monthEndAfter(lastWhole, 12);
  const lifeTo = schedule[schedule.length - 1].date;
  const lifeMonths = monthsBetween(from, lifeTo);

  const byBucket = new Map();
  for (const r of rows) {
    const d = String(r.dato);
    if (d < from || d > to) continue;
    const k = housingBucket(r, loan, mainCategory);
    if (k) byBucket.set(k, (byBucket.get(k) || 0) - Number(r.beloeb));
  }
  const loanLabel = loan.bankCategory || loan.name;
  const others = [...byBucket]
    .filter(([k]) => k !== loanLabel)
    .map(([label, sum]) => ({ label, perMonth: sum / months }))
    .sort((a, b) => b.perMonth - a.perMonth);

  // The loan counts with its rente and bidrag after rentefradrag; afdrag is savings and stays out.
  const cost = (r) => (r.costAfterTax != null ? r.costAfterTax : r.interestAndContribution);
  const sum = (terms, f) => terms.reduce((t, r) => t + f(r), 0);
  // With ejendomsskat facts, their figures replace the bank's Ejendomsskat postings; the bank's
  // postings (the ejendomsskattebillet) are only added while the table has no billet lines.
  const taxLabel = 'Ejendomsskat';
  const period = (terms, n, pFrom, pTo) => {
    const tax = ejendomsskatPerMonth(propertyTax, pFrom, pTo);
    const fees = hasBilletLines(propertyTax) ? 0 : others.find((o) => o.label === taxLabel)?.perMonth || 0; // the ejendomsskattebillet, from the budget account
    const rest = tax == null ? [...others] : [...others.filter((o) => o.label !== taxLabel), { label: taxLabel, perMonth: tax + fees, fromTable: true }];
    rest.sort((a, b) => b.perMonth - a.perMonth);
    const parts = [{ label: LOAN_HOUSING_LABEL, perMonth: sum(terms, cost) / n, loan: true }, ...rest];
    return { parts, total: parts.reduce((t, p) => t + p.perMonth, 0), repayment: sum(terms, (r) => r.repayment) / n };
  };
  return {
    from,
    to,
    months,
    aheadFrom: addDay(lastWhole),
    aheadTo,
    lifeFrom: from,
    lifeTo,
    lifeMonths,
    ahead: period(schedule.filter((r) => r.date > lastWhole && r.date <= aheadTo), 12, addDay(lastWhole), aheadTo),
    life: period(schedule, lifeMonths, from, lifeTo),
  };
}

function addDay(iso) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}
