// Jannes lån til Christian: the private loan Janne gave Christian at the apartment purchase
// (Christian's sheet "Økonomi ved lejlighedskøb", tab JB_lån_til_CF, 2026-12-13). Pure functions.
//
// The loan's facts, as the sheet has them: two parts (his half of the indskud in Kirsteinsgade,
// (1,202,675 − 1,000,000) ÷ 2, and the renovation Janne paid, closed 31.10.2026), 6 % a year, 5 years,
// 12 terms a year from 1.11.2025, so the agreed ydelse is 7,039 kr (annuity, rounded to whole kroner).
// Every month: rente = restgæld × 6 % ÷ 12 (not rounded, as the sheet), afdrag = what was paid − rente.
// The sheet's note on the rate: if the market rate is in double digits when the loan is settled, the
// rate goes up and Christian pays the difference on top. Not modelled.
//
// What Christian pays: the payments typed in (household.familyLoan.payments, 'YYYY-MM' → kr; until
// something is typed, the sheet's column "Faktisk ydelse", DEFAULT_FAMILY_LOAN_PAYMENTS). A month
// without a typed payment counts the monthly amount from Overblik (household.overviewLoan, 6,100 kr):
// a past month as paid, a coming month as the plan. Extra payments (60,000 in April, 190,000 in August
// 2026) go on the month they were paid with the monthly amount.

export const FAMILY_LOAN = {
  id: 'janne-christian',
  name: 'Jannes lån til Christian',
  lender: 'Janne',
  borrower: 'Christian',
  parts: [
    { label: 'Indskud i Kirsteinsgade', kr: 101337.5, date: '2025-11-02' },
    // The renovation Janne paid; its total was closed 31.10.2026, and the sheet charges rente on it from 1.11.2025.
    { label: 'Renovering', kr: 262733 },
  ],
  ratePct: 6,
  years: 5,
  termsPerYear: 12,
  firstTerm: '2025-11-01',
};

/** The sheet's column "Faktisk ydelse": kr paid per month (2025-11 to 2026-11). */
export const DEFAULT_FAMILY_LOAN_PAYMENTS = {
  '2025-11': 6105.79,
  '2025-12': 6100,
  '2026-01': 6100,
  '2026-02': 6100,
  '2026-03': 6100,
  '2026-04': 66100,
  '2026-05': 6100,
  '2026-06': 6100,
  '2026-07': 6100,
  '2026-08': 196100,
  '2026-09': 6100,
  '2026-10': 6100,
  '2026-11': 6100,
};

export const loanPrincipal = (loan = FAMILY_LOAN) => loan.parts.reduce((t, p) => t + (Number(p.kr) || 0), 0);

/** The agreed monthly ydelse: an annuity over the loan's terms, whole kroner (the sheet's 7,039). */
export function agreedPayment(loan = FAMILY_LOAN) {
  const r = loan.ratePct / 100 / loan.termsPerYear;
  const n = loan.years * loan.termsPerYear;
  return Math.round((loanPrincipal(loan) * r) / (1 - (1 + r) ** -n));
}

/** The payments typed in, else the sheet's. */
export function familyLoanPayments(h) {
  const stored = h && h.familyLoan && h.familyLoan.payments;
  return stored && typeof stored === 'object' ? { ...stored } : { ...DEFAULT_FAMILY_LOAN_PAYMENTS };
}

const addMonths = (ym, n) => {
  const [y, m] = ym.split('-').map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
};

/**
 * Every term from the first until the loan is paid off: [{ month, date, paid, interest, repayment,
 * balance, kind }], kind 'typed' (a payment typed in), 'assumed' (a past month at the monthly amount)
 * or 'plan' (coming). `today` (YYYY-MM-DD) splits past from coming; a term falls on the 1st.
 */
export function familyLoanSchedule({ loan = FAMILY_LOAN, payments = DEFAULT_FAMILY_LOAN_PAYMENTS, monthly = 6100, today }) {
  const r = loan.ratePct / 100 / loan.termsPerYear;
  let balance = loanPrincipal(loan);
  let month = loan.firstTerm.slice(0, 7);
  const rows = [];
  // At most 50 years: a monthly amount at or below the rente never pays the loan off.
  for (let i = 0; i < 600 && balance > 0.005; i += 1, month = addMonths(month, 1)) {
    const date = `${month}-01`;
    const interest = balance * r;
    const typed = payments[month];
    const has = typed !== undefined && typed !== null && typed !== '' && Number.isFinite(Number(typed));
    const kind = has ? 'typed' : date <= today ? 'assumed' : 'plan';
    const paid = Math.min(has ? Number(typed) : Math.max(0, Number(monthly) || 0), balance + interest);
    const repayment = paid - interest;
    balance -= repayment;
    rows.push({ month, date, paid, interest, repayment, balance: Math.max(0, balance), kind });
    if (!has && !(Number(monthly) > interest)) break;
  }
  return rows;
}

/**
 * The loan in figures, as of `today`: principal, balance now (after the last term on or before today),
 * paid, rente and afdrag so far, the payoff month, this year's rente (Christian's renteudgift, Janne's
 * renteindtægt), per year, and the next 12 months' payments as a monthly average (Overblik).
 */
export function familyLoanSummary({ loan = FAMILY_LOAN, payments, monthly = 6100, today }) {
  const rows = familyLoanSchedule({ loan, payments, monthly, today });
  const principal = loanPrincipal(loan);
  const past = rows.filter((r) => r.date <= today);
  const sum = (list, k) => list.reduce((t, r) => t + r[k], 0);
  const balance = past.length ? past.at(-1).balance : principal;
  const thisMonth = today.slice(0, 7);
  const next12 = rows.filter((r) => r.month > thisMonth && r.month <= addMonths(thisMonth, 12));
  const byYear = [];
  for (const r of rows) {
    const y = Number(r.month.slice(0, 4));
    let e = byYear.find((x) => x.year === y);
    if (!e) byYear.push((e = { year: y, paid: 0, interest: 0, repayment: 0, balance: 0, terms: 0 }));
    e.paid += r.paid;
    e.interest += r.interest;
    e.repayment += r.repayment;
    e.balance = r.balance;
    e.terms += 1;
  }
  const year = Number(today.slice(0, 4));
  return {
    loan,
    rows,
    principal,
    agreed: agreedPayment(loan),
    balance,
    paidSoFar: sum(past, 'paid'),
    interestSoFar: sum(past, 'interest'),
    repaidSoFar: sum(past, 'repayment'),
    interestTotal: sum(rows, 'interest'),
    payoff: rows.length && rows.at(-1).balance <= 0.005 ? rows.at(-1).month : null,
    interestThisYear: (byYear.find((y) => y.year === year) || { interest: 0 }).interest,
    byYear,
    monthlyNext12: sum(next12, 'paid') / 12,
  };
}

/** Formue: the balance today as Janne's claim and Christian's debt, kr. */
export function familyLoanFormue(summary) {
  const b = summary ? summary.balance : 0;
  return { [summary.loan.lender]: b, [summary.loan.borrower]: -b };
}
