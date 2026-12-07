// Household spending from the bank: what the budget account paid per item, as an average per month
// over the last 12 whole months the exports cover. Shown at the top of Household spending (Both).

import { HOUSING_BUCKETS } from './mortgage.js';
import { ejendomsskatPerMonth, hasBilletLines } from './ejendomsskat.js';

const TAX_LABEL = 'Ejendomsskat';

/** Bank main categories that are not spending: money in, and savings moved out. */
const NOT_SPENDING = ['Indtægter', 'Opsparing og investering'];

/** Items by the posting's text, before the bank's category (e.g. Netflix sits under Anden udgift). */
const TEXT_ITEMS = [{ label: 'Streaming', match: /netflix|spotify|hbo|viaplay|disney|tv\s*2\s*play/i }];

/** Items by the bank's category (kategori), when the text says nothing. */
const CATEGORY_ITEMS = {
  Realkreditlån: 'Realkreditlån',
  'Telefon, internet, streaming og TV': 'Internet og telefon',
  'Film, musik, apps og software': 'Streaming',
};

/** Items by the bank's main category (hovedkategori), last. */
const MAIN_ITEMS = { Forsikringer: 'Forsikringer', Transport: 'Bil og transport', Andet: 'Andet' };

/** The spending item of a bank posting, or null when it is not spending. */
export function spendingItem(r) {
  const text = r.tekst || '';
  const housing = HOUSING_BUCKETS.find((b) => b.match(r));
  if (housing) return housing.label;
  if (NOT_SPENDING.includes(r.hovedkategori)) return null;
  const t = TEXT_ITEMS.find((x) => x.match.test(text));
  if (t) return t.label;
  if (CATEGORY_ITEMS[r.kategori]) return CATEGORY_ITEMS[r.kategori];
  if (MAIN_ITEMS[r.hovedkategori]) return MAIN_ITEMS[r.hovedkategori];
  return r.kategori || r.hovedkategori || 'Andet';
}

const cents = (v) => Math.round(Number(v) * 100);

/**
 * Drops money that went in and out again: a posting and one of the opposite amount on the same day
 * and account (e.g. 10,000 to the lønkonto and back, a refunded insurance).
 */
export function withoutRoundTrips(rows) {
  const open = new Map();
  const drop = new Set();
  rows.forEach((r, i) => {
    const v = cents(r.beloeb);
    if (!v) return;
    const back = `${r.konto_nummer}|${r.dato}|${-v}`;
    const list = open.get(back);
    if (list && list.length) {
      drop.add(list.shift());
      drop.add(i);
      return;
    }
    const key = `${r.konto_nummer}|${r.dato}|${v}`;
    open.set(key, [...(open.get(key) || []), i]);
  });
  return rows.filter((_, i) => !drop.has(i));
}

const monthEnd = (y, m) => new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);

/**
 * Average spending per month and item over the last `months` whole months up to coveredTo.
 * rows: [{ konto_nummer, dato, tekst, beloeb, hovedkategori, kategori }]
 * Returns null without postings in the period, else
 * { from, to, months, items: [{ label, perMonth, total, count }] (largest first), total, paidIn }
 * with paidIn the money put in per month (Indtægter). With propertyTax (ejendomsskatBook), Ejendomsskat
 * is the Ejendomsskat card's figures (grundskyld and ejendomsværdiskat are paid over the wages, not
 * from the account), plus the bank's billet postings only while the table has no billet lines.
 */
export function spendingOverview(rows, coveredTo, { months = 12, propertyTax = null } = {}) {
  if (!coveredTo || !rows || !rows.length) return null;
  const [cy, cm] = coveredTo.split('-').map(Number);
  // The last whole month covered.
  let [ty, tm] = coveredTo === monthEnd(cy, cm) ? [cy, cm] : cm === 1 ? [cy - 1, 12] : [cy, cm - 1];
  const to = monthEnd(ty, tm);
  let fy = ty;
  let fm = tm - months + 1;
  while (fm < 1) {
    fm += 12;
    fy -= 1;
  }
  const first = rows.map((r) => String(r.dato)).sort()[0];
  let from = `${fy}-${String(fm).padStart(2, '0')}-01`;
  if (first > from) from = `${first.slice(0, 7)}-01`;
  if (from > to) return null;
  const n = (ty - Number(from.slice(0, 4))) * 12 + (tm - Number(from.slice(5, 7))) + 1;
  const inPeriod = withoutRoundTrips(rows.filter((r) => r.dato >= from && r.dato <= to));
  const items = new Map();
  let paidIn = 0;
  for (const r of inPeriod) {
    const v = Number(r.beloeb) || 0;
    if (r.hovedkategori === 'Indtægter') {
      paidIn += v;
      continue;
    }
    const label = spendingItem(r);
    if (!label) continue;
    const it = items.get(label) || { label, total: 0, count: 0 };
    it.total -= v;
    it.count += 1;
    items.set(label, it);
  }
  const tax = ejendomsskatPerMonth(propertyTax, from, to);
  if (tax != null) {
    const bank = items.get(TAX_LABEL);
    const keep = bank && !hasBilletLines(propertyTax) ? bank.total : 0;
    items.set(TAX_LABEL, { label: TAX_LABEL, total: tax * n + keep, count: bank ? bank.count : 0, fromTable: true });
  }
  const list = [...items.values()]
    .filter((it) => Math.abs(it.total) >= 0.5)
    .map((it) => ({ ...it, perMonth: it.total / n }))
    .sort((a, b) => b.perMonth - a.perMonth);
  if (!list.length) return null;
  return { from, to, months: n, items: list, total: list.reduce((t, it) => t + it.perMonth, 0), paidIn: paidIn / n };
}
