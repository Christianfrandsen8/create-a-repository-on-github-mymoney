// Household spending (Both) → Ejendomsskat for the year picked at the top of the card: a chart that
// builds the tax up line by line (each owner's grundskyld and ejendomsværdiskat, then the
// ejendomsskattebillet) and a short text with the logic: where each figure comes from and how it is
// worked out. Folded below: the valuations (2 values, 2 taxes), the owners and the forms. The facts
// are in the tables ejendomsskat, ejendomsvurdering and ejendomsejer; the sums in ejendomsskat.js.
// In Danish, like the loan.
import {
  days360,
  ejendomsskatForOwner,
  ejendomsskatPaidByYear,
  ejendomsskatYearRange,
  grundlagFor,
  ratesFor,
  EJENDOMSSKAT_POSTS,
  GRUNDSKYLD,
  KILDE_TYPES,
  VAERDISKAT,
} from './ejendomsskat.js';
import { waterfall } from './taxView.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};
const ore = (v) => {
  const n = Number(v) || 0;
  const [i, d] = Math.abs(n).toFixed(2).split('.');
  return `${n < 0 ? '−' : ''}${i.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${d}`;
};
const pct = (v) => String(Math.round(v * 1000) / 10).replace('.', ',');
const daNum = (v) => String(v).replace('.', ',');
const daDate = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}`;
const dayMonth = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** Short names for the chart's bars (two words → two lines). */
const SHORT = { Grundskyld: 'grundskyld', Ejendomsværdiskat: 'værdiskat', Rottebekæmpelse: 'Rotte- bekæmp.' };

/** The year's chart: a bar per post (the household's lines added up, or one person's), then the total. */
function chart(y) {
  const steps = [];
  let acc = 0;
  for (const post of y.posts) {
    const lines = y.lines.filter((l) => l.post === post);
    const amount = lines.reduce((t, l) => t + l.amount, 0);
    const name = SHORT[post] || post;
    const label = name.charAt(0).toUpperCase() + name.slice(1);
    steps.push({ label, kind: 'change', from: acc, to: acc + amount, cls: `tb-wf-down${lines.some((l) => l.calculated || l.carried) ? ' ejs-wf-est' : ''}` });
    acc += amount;
  }
  steps.push({ label: 'I\u00a0alt', kind: 'total', from: 0, to: acc });
  return waterfall(steps, 'DKK', { format: (v, { sign }) => `${sign && v >= 0 ? '+' : ''}${kr(v)}` });
}

/** The logic, one line per post: where the figure comes from and how it is worked out. */
function logic(book, y, paid, one) {
  const r = ratesFor(y.year);
  const shareOf = (owner) => book.owners.find((o) => o.owner === owner && o.from <= `${y.year}-12-31` && (!o.to || o.to >= `${y.year}-01-01`))?.share;
  const out = [];
  for (const post of y.posts) {
    const lines = y.lines.filter((l) => l.post === post);
    if (post === GRUNDSKYLD || post === VAERDISKAT) {
      const promille = post === GRUNDSKYLD ? r.grundskyld : r.vaerdiskat;
      const from = (l) => (l.calculated ? `beregnet${l.source ? ` (${esc(l.source.replace(/^beregnet af /, ''))})` : ''}` : `fra ${esc(KILDE_TYPES[l.kind]?.toLowerCase() || l.kind)}`);
      // Both: the household's lines joined in one sentence when they are worked out alike.
      const f = lines[0];
      const alike = lines.every((l) => l.kind === f.kind && l.grundlag === f.grundlag && l.start === f.start && l.end === f.end && l.calculated === f.calculated);
      if (!one && lines.length > 1 && alike && f.grundlag) {
        const total = lines.reduce((t, l) => t + l.amount, 0);
        const shares = lines.reduce((t, l) => t + (shareOf(l.owner) || 0), 0);
        const each = lines.every((l) => Math.abs(l.amount - f.amount) < 0.005) ? `${ore(f.amount)} hver` : lines.map((l) => `${esc(l.owner)} ${ore(l.amount)}`).join(', ');
        const checked = lines.every((l) => l.calc != null);
        const ok = checked && lines.every((l) => Math.abs(l.amount - l.calc) < 0.005);
        const check = f.calculated || !checked ? '' : ok ? ' ✓ (beregningen giver det samme)' : ` (beregnet ${ore(lines.reduce((t, l) => t + l.calc, 0))})`;
        const formula = `${kr(f.grundlag)} × ${daNum(promille)} ‰ × ${days360(f.start, f.end)}/360${shares && Math.abs(shares - 1) > 0.0001 ? ` × ${pct(shares)} %` : ''} = `;
        out.push(`<li><strong>${esc(post)}</strong> ${from(f)}: ${formula}<strong>${ore(total)}</strong> (${each})${check}.</li>`);
        continue;
      }
      // Owners with the same figures share one sentence.
      const groups = new Map();
      for (const l of lines) {
        const k = [l.kind, l.amount.toFixed(2), l.grundlag, l.start, l.end, l.calc?.toFixed(2)].join('|');
        if (!groups.has(k)) groups.set(k, { l, owners: [] });
        groups.get(k).owners.push(l.owner);
      }
      for (const { l, owners } of groups.values()) {
        const who = one ? '' : owners.length > 1 ? 'hver' : owners[0] === 'Fælles' ? 'hele boligen' : esc(owners[0]);
        const share = owners[0] === 'Fælles' ? null : shareOf(owners[0]);
        const formula = l.grundlag
          ? `${kr(l.grundlag)} × ${daNum(promille)} ‰ × ${days360(l.start, l.end)}/360${share ? ` × ${pct(share)} %` : ''} = `
          : '';
        const check = !l.calculated && l.calc != null ? (Math.abs(l.amount - l.calc) < 0.005 ? ' ✓ (beregningen giver det samme)' : ` (beregnet ${ore(l.calc)})`) : '';
        out.push(`<li><strong>${esc(post)}</strong> ${from(l)}: ${formula}<strong>${ore(l.amount)}</strong>${who ? ` ${who}` : ''}${check}.</li>`);
      }
    } else {
      for (const l of lines) {
        const whole = l.full ?? l.amount;
        const part = l.full != null ? `, ${esc(l.owner)}s andel ${pct(l.share)} % = <strong>${ore(l.amount)}</strong>` : '';
        const bank = paid && !l.carried ? (Math.abs(paid - whole) < 0.5 ? `; budgetkontoen betalte ${ore(paid)} ✓` : `; budgetkontoen betalte ${ore(paid)}`) : '';
        out.push(
          l.carried
            ? `<li><strong>${esc(post)}</strong> ≈ ${ore(whole)}: som ejendomsskattebilletten ${l.fromYear}${l.scaled ? ' omregnet til et helt år' : ''}${part}.</li>`
            : `<li><strong>${esc(post)}</strong> ${ore(whole)} på ${esc(KILDE_TYPES[l.kind]?.toLowerCase() || l.kind)}${part}${bank}.</li>`,
        );
      }
    }
  }
  const period = y.partial ? `${daDate(y.start)}–${daDate(y.end)}, ${y.months} mdr.` : `hele ${y.year}`;
  out.push(
    `<li><strong>I alt ${kr(y.total)} kr</strong> (${period}) = ${kr(y.perMonth)} kr pr. måned: ${kr(y.wages)} over lønnen${y.billet ? `, ${kr(y.billet)} fra budgetkontoen` : ''}.</li>`,
  );
  return out.join('');
}

/** The valuations: 2 values, 2 taxes, and the bases the calculation uses for the year. */
function valuationBlock(book, year) {
  const rows = book.valuations
    .map(
      (v) => `<tr><td>${v.year}</td><td>${esc(v.status)}</td><td class="num">${v.ejendomsvaerdi != null ? kr(v.ejendomsvaerdi) : '–'}</td><td class="num">${v.grundvaerdi != null ? kr(v.grundvaerdi) : '–'}</td><td>${v.taxYear ? `skat ${v.taxYear}` : '–'}</td></tr>`,
    )
    .join('');
  const ev = grundlagFor(book, year, VAERDISKAT);
  const gv = grundlagFor(book, year, GRUNDSKYLD);
  return `
        <p class="mg-status-note">Vurderingen består af 2 værdier, der ikke skal lægges sammen: <strong>ejendomsværdien</strong> giver ejendomsværdiskat, <strong>grundværdien</strong> giver grundskyld. Grundlaget er som hovedregel værdien minus 20 %.</p>
        ${
          book.valuations.length
            ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>Vurde­ring</td><td>Status</td><td class="num">Ejendoms­værdi</td><td class="num">Grund­værdi</td><td>Bruges til</td></tr></thead><tbody>${rows}</tbody></table></div>`
            : '<p class="mg-status-note">Ingen vurderinger endnu (vurderingsportalen.dk → Ejendommens dokumenter → Vurdering).</p>'
        }
        ${ev || gv ? `<p class="mg-status-note">Grundlag ${year}: ${ev ? `ejendomsværdiskat ${kr(ev.value)} kr (fra ${esc(ev.from)})` : ''}${ev && gv ? ' · ' : ''}${gv ? `grundskyld ${kr(gv.value)} kr (fra ${esc(gv.from)})` : ''}.</p>` : ''}`;
}

/**
 * The Ejendomsskat card. book: ejendomsskatBook(...); year: the year picked (state.propertyTaxYear),
 * else the current year; bankRows: bank transactions (the bank's category Ejendomsskat is the
 * ejendomsskattebillet, checked against the billet lines); owner: the person filter ('ALL' for Both,
 * else that person's lines and their share of the joint ones).
 */
export function ejendomsskatCard({ ready = true, book = null, year = null, owner = 'ALL', bankRows = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!ready) return '';
  const b = book || { assessed: [], valuations: [], owners: [], empty: true };
  const thisYear = Number(today.slice(0, 4));
  const paid = ejendomsskatPaidByYear(bankRows);
  const years = ejendomsskatYearRange(b, thisYear);
  const pick = years.includes(Number(year)) ? Number(year) : years.includes(thisYear) ? thisYear : years.at(-1);
  const one = owner && owner !== 'ALL';
  const y = pick ? ejendomsskatForOwner(b, pick, owner) : null;

  const pills = years.length > 1
    ? `<nav class="hh-tabs tx-years ejs-years" aria-label="År">${years
        .map((v) => `<button type="button" class="filter-pill ${v === pick ? 'active' : ''}" data-subview="ejendomsskat:${v}" aria-pressed="${v === pick}">${v}</button>`)
        .join('')}</nav>`
    : '';
  const body = y
    ? `${chart(y)}
      <ul class="ejs-logic">${logic(b, y, paid.get(pick), one)}</ul>
      ${y.estimate ? '<p class="mg-status-note">≈ og lyse søjler: beregnet eller ført videre, ikke fra et dokument. Kommer der en opgørelse for året, bruges den i stedet.</p>' : ''}`
    : `<p class="mg-status-note">Ingen tal endnu. Tilføj jeres ejerandele, vurderingen og linjerne fra jeres årsopgørelser (skat.dk → log på med MitID → Ejendomsværdiskat og grundskyld).${
        paid.size ? ` Budgetkontoen har betalt ejendomsskattebilletten: ${[...paid].map(([yr, v]) => `${yr} ${kr(v)} kr`).join(', ')}.` : ''
      }</p>`;

  const owners = b.owners.length
    ? b.owners.map((o) => `${esc(o.owner)} ${pct(o.share)} % fra ${esc(daDate(o.from))}${o.to ? ` til ${esc(daDate(o.to))}` : ''}`).join(' · ')
    : 'ingen endnu';
  const postOptions = EJENDOMSSKAT_POSTS.map((p) => `<option>${esc(p)}</option>`).join('');
  const kildeOptions = Object.entries(KILDE_TYPES).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  return `
    <section class="card">
      ${pills}
      <h2 class="card-title">Ejendomsskat${pick ? ` ${pick}${y && y.estimate ? ' ≈' : ''}` : ''}${one ? ` · ${esc(owner)}` : ''}</h2>
      <p class="card-subtitle">Grundskyld og ejendomsværdiskat over lønnen · resten over ejendomsskattebilletten · kr${y && y.partial ? ` · ${esc(dayMonth(y.start))}–${esc(dayMonth(y.end))}` : ''}</p>
      ${body}
      <details class="tx-detail">
        <summary>Vurdering og grundlag</summary>
        ${valuationBlock(b, pick || thisYear)}
      </details>
      <details class="tx-detail">
        <summary>Sådan regnes det</summary>
        <ul class="ejs-explain">
          <li>Skat = grundlag × promille × dage ejet ÷ 360 × ejerandel. Grundlaget er værdien minus 20 %; dokumentets grundlag bruges, når det findes. Satser ${ratesFor(pick || thisYear).year}: grundskyld ${daNum(ratesFor(pick || thisYear).grundskyld)} ‰, ejendomsværdiskat ${daNum(ratesFor(pick || thisYear).vaerdiskat)} ‰.</li>
          <li>Årsopgørelsens tal bruges først, så forskudsopgørelsens, ellers beregnes skatten. Kun tal fra dokumenter gemmes.</li>
          <li>Siden 2024 trækkes grundskyld og ejendomsværdiskat i lønnen (forskudsopgørelsen); resten, fx rottebekæmpelse, kommer på ejendomsskattebilletten og betales fra budgetkontoen.</li>
          <li>Ejere: ${owners}.</li>
        </ul>
      </details>
      <details class="tx-detail"${b.assessed.length ? '' : ' open'}>
        <summary>Tilføj en linje fra et dokument</summary>
        <form class="tb-limit-form" data-ejendomsskat-form>
          <div class="form-field"><label>Dokument</label><select name="kilde_type">${kildeOptions}</select></div>
          <div class="form-field"><label>Hvem</label><select name="ejer"><option>Christian</option><option>Janne</option><option value="Fælles">Fælles (hele boligen)</option></select></div>
          <div class="form-field"><label>År</label><input name="aar" type="number" required min="2000" max="2100" value="${pick || thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Post</label><input name="post" list="ejs-posts" required placeholder="fx Grundskyld" /><datalist id="ejs-posts">${postOptions}</datalist></div>
          <div class="form-field"><label>Start periode (tom = 1.1; fx 1.11.2025 ved overtagelse)</label><input name="start_periode" type="date" /></div>
          <div class="form-field"><label>Slut periode (tom = 31.12; fx ved salg)</label><input name="slut_periode" type="date" /></div>
          <div class="form-field"><label>Beløb (kr for perioden)</label><input name="beloeb" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Grundlag (valgfri; beskatningsgrundlaget på dokumentet)</label><input name="grundlag" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde (valgfri)</label><input name="kilde" placeholder="fx Årsopgørelse ${thisYear - 1}" /></div>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
        <p class="mg-status-note">Én linje pr. dokument, person, år og post. Det samme igen retter tallene.</p>
      </details>
      <details class="tx-detail"${b.owners.length ? '' : ' open'}>
        <summary>Tilføj eller ret en ejer</summary>
        <form class="tb-limit-form" data-ejendomsejer-form>
          <div class="form-field"><label>Hvem</label><select name="ejer"><option>Christian</option><option>Janne</option></select></div>
          <div class="form-field"><label>Ejerandel (%)</label><input name="andel" type="number" step="0.01" min="0.01" max="100" required value="50" inputmode="decimal" /></div>
          <div class="form-field"><label>Fra (overtagelsesdag)</label><input name="fra" type="date" required /></div>
          <div class="form-field"><label>Til (valgfri, fx ved salg)</label><input name="til" type="date" /></div>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
      </details>
      <details class="tx-detail"${b.valuations.length ? '' : ' open'}>
        <summary>Tilføj eller ret en vurdering</summary>
        <form class="tb-limit-form" data-ejendomsvurdering-form>
          <div class="form-field"><label>Vurderingsår</label><input name="vurderingsaar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Status</label><select name="status"><option value="endelig">Endelig</option><option value="foreløbig">Foreløbig</option></select></div>
          <div class="form-field"><label>Ejendomsværdi (kr)</label><input name="ejendomsvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Grundværdi (kr)</label><input name="grundvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Bruges til skatteår (valgfri)</label><input name="skatteaar" type="number" min="2000" max="2100" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde</label><input name="kilde" placeholder="fx Vurderingsportalen" /></div>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
      </details>
    </section>`;
}
