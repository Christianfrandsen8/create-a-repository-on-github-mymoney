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
  const bidrag = Number(loan.contributionRate) || 0;
  const rows = [];
  let balance = Number(loan.principal) || 0;
  let date = loan.firstTermEnd;
  let left = Number(loan.terms) || 0;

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
    });
  };

  if (loan.stub) {
    const share = Number(loan.stub.share) || 0;
    const rate = loan.stub.ratePerTerm ?? rateOn(loan.rates, date, perYear);
    const interest = balance * rate * share;
    const contribution = balance * bidrag * share;
    const repayment = Number(loan.stub.repayment) || 0;
    balance -= repayment;
    push({ date, interest, contribution, total: interest + contribution + repayment, balance, stub: true });
    date = monthEndAfter(date, monthsPerTerm);
    left -= 1;
  }

  let payment =
    loan.payment ?? annuityPayment(Math.round(balance), rateOn(loan.rates, date, perYear), left);
  const roundContribution = (v) => (loan.roundContribution ? Math.round(v) : v);
  const totalTerms = Number(loan.terms) || Infinity;
  const resets = (loan.rates || []).filter((r) => r.reset);
  const used = new Set();

  // Safety stop: a payment below the interest would never pay the loan off.
  for (let guard = 0; balance > 0.005 && guard < 2000; guard += 1) {
    const rate = rateOn(loan.rates, date, perYear);
    // Rate reset (rentetilpasning): start from the bank's balance if given, and spread what is
    // left over the remaining terms, so the loan still ends on time. Like the bank, the first
    // payment after a reset is rounded to whole kroner.
    const reset = resets.find((r) => !used.has(r) && String(r.from) <= date);
    if (reset) {
      used.add(reset);
      if (reset.balance != null) balance = Number(reset.balance);
      const before = annuityPayment(balance, rate, totalTerms - rows.length);
      const c = roundContribution(balance * bidrag);
      payment = Math.round(before + c) - c;
    }
    const contribution = roundContribution(balance * bidrag);
    const interest = balance * rate;
    const last = payment >= balance + interest || rows.length + 1 >= totalTerms;
    const before = last ? balance + interest : payment;
    balance = last ? 0 : balance - (before - interest);
    push({ date, interest, contribution, total: before + contribution, balance, ...(reset ? { reset: true } : {}) });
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
 * Kommuneskat + kirkeskat per person for a year, from rows of the tax_rates table
 * ([{ owner, year, kommuneskat_pct, kirkeskat_pct }]): each person's row for that year, or
 * their latest earlier one, or their earliest one; `fallbackPct` for someone with no rows.
 * Returns { pctFor(year) → [pct per person], used(year) → [{ owner, year, pct, fallback }] }.
 */
export function taxRatesFor(rows, people = ['Christian', 'Janne'], fallbackPct = 0) {
  const pick = (owner, year) => {
    const mine = (rows || []).filter((r) => r.owner === owner).sort((a, b) => a.year - b.year);
    const r = [...mine].reverse().find((x) => x.year <= year) || mine[0];
    if (!r) return { owner, year: null, pct: fallbackPct, fallback: true };
    return { owner, year: r.year, pct: Number(r.kommuneskat_pct) + Number(r.kirkeskat_pct || 0), fallback: false };
  };
  const used = (year) => people.map((o) => pick(o, year));
  return { used, pctFor: (year) => used(year).map((u) => u.pct) };
}

/** The loan with each borrower's own kommuneskat + kirkeskat from tax_rates rows (null: the code's). */
export function loanWithTaxRates(loan, taxRateRows, people = ['Christian', 'Janne']) {
  if (!taxRateRows || !loan.deduction) return { loan, rates: null };
  const rates = taxRatesFor(taxRateRows, people, loan.deduction.basePct);
  return { loan: { ...loan, deduction: { ...loan.deduction, basePctFor: rates.pctFor } }, rates };
}

/**
 * The household's mortgage (Jyske Realkredit, lånnr. 0043-344-118), first set up in the owner's
 * spreadsheet "Økonomi ved lejlighedskøb": 8,241,000 paid out 1 Nov 2025, 117 quarterly terms
 * (last 12.2054), contribution 0.6887% a year. Rentetilpasning every 1 January:
 * - 2026: 2.28496% (payment as in the spreadsheet);
 * - 2027: 3.43292% from the bank's letter of 24.11.2026, balance 8,002,741.30 at the reset.
 * Later years assume the 2027 rate stays; add a line here when the bank sends the next letter.
 */
export const HOUSEHOLD_LOAN = {
  id: 'realkredit',
  name: 'Realkreditlån',
  principal: 8241000,
  payoutDate: '2025-11-01',
  firstTermEnd: '2025-12-31',
  terms: 117,
  termsPerYear: 4,
  contributionRate: 0.00172175,
  rates: [
    { from: '2026-01-01', annualPct: 2.28496 },
    { from: '2027-01-01', annualPct: 3.43292, reset: true, balance: 8002741.3 },
  ],
  stub: { share: 62 / 92, ratePerTerm: 0.018002 / 4, repayment: 36296.1 },
  // Kommuneskat + kirkeskat come from the tax_rates table (mortgageScheduleCard); basePct is the
  // fallback: Copenhagen 2025, 23.39% + 0.80%. Plus 8% on the first 50,000 kr each (Christian
  // and Janne are not married, so each has their own 50,000 kr).
  deduction: { basePct: 23.39 + 0.8, extraPct: 8, extraLimit: 50000, people: 2 },
};
