// Danish mortgage (realkreditlån) payment schedule.
//
// Mirrors the owner's spreadsheet ("Realkreditlån" sheet):
// - an optional first, shorter term (stub) from the payout date to the first term end,
//   with interest and contribution for that share of a term and a given repayment;
// - then quarterly terms with a fixed payment before contribution (ydelse før bidrag):
//     contribution (bidrag) = ROUND(balance × contribution rate per term, 0)
//     interest (rente)      = balance × interest rate per term (by the term's year)
//     repayment (afdrag)    = payment − interest
// - the fixed payment is the annuity on the balance after the stub (rounded to whole kroner)
//   at the first year's rate over the remaining terms, unless given;
// - the last term pays what is left (balance + interest), so the loan ends at exactly 0.
// Interest and contribution are tax deductible at `deductionRate` (rentefradrag).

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
 *   contributionRate (per term), rates: [{ from, perTerm | annualPct }],
 *   stub: { share, ratePerTerm?, repayment } (optional), payment (optional), deductionRate = 0
 * }
 * Returns [{ n, date, payment, contribution, total, interest, interestAndContribution,
 *            repayment, balance, deduction, totalAfterTax, costAfterTax, stub? }].
 */
export function mortgageSchedule(loan) {
  const perYear = loan.termsPerYear || 4;
  const monthsPerTerm = 12 / perYear;
  const deductionRate = Number(loan.deductionRate) || 0;
  const bidrag = Number(loan.contributionRate) || 0;
  const rows = [];
  let balance = Number(loan.principal) || 0;
  let date = loan.firstTermEnd;
  let left = Number(loan.terms) || 0;

  const push = (row) => {
    const interestAndContribution = row.interest + row.contribution;
    const deduction = interestAndContribution * deductionRate;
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

  const payment =
    loan.payment ?? annuityPayment(Math.round(balance), rateOn(loan.rates, date, perYear), left);

  // Safety stop: a payment below the interest would never pay the loan off.
  for (let guard = 0; balance > 0.005 && guard < 2000; guard += 1) {
    const rate = rateOn(loan.rates, date, perYear);
    const contribution = Math.round(balance * bidrag);
    const interest = balance * rate;
    const last = payment >= balance + interest;
    const before = last ? balance + interest : payment;
    balance = last ? 0 : balance - (before - interest);
    push({ date, interest, contribution, total: before + contribution, balance });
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
 * The Østerbro loan as set up in the owner's spreadsheet "Økonomi ved lejlighedskøb":
 * F5 loan of 8,241,000 paid out 1 Nov 2025, 117 quarterly terms, contribution 0.6887% a year.
 */
export const OSTERBRO_LOAN = {
  id: 'osterbro-f5',
  name: 'Realkreditlån F5',
  principal: 8241000,
  payoutDate: '2025-11-01',
  firstTermEnd: '2025-12-31',
  terms: 117,
  termsPerYear: 4,
  contributionRate: 0.00172175,
  rates: [
    { from: '2026-01-01', annualPct: 2.28496 },
    { from: '2027-01-01', annualPct: 2.6388 },
  ],
  stub: { share: 62 / 92, ratePerTerm: 0.018002 / 4, repayment: 36296.1 },
  deductionRate: 0.243,
};
