// Household spending (Both) → Ejendomsskat: per year the figures used (a document when there is one,
// else calculated from the tax base, the rates, the days owned and the share), a column per post; the
// check of calculated against assessed; the owners; the valuations (2 values, 2 taxes); forms for a
// document's line, a valuation and an owner. The facts are in the tables ejendomsskat,
// ejendomsvurdering and ejendomsejer; the sums in ejendomsskat.js. In Danish, like the loan.
import {
  ejendomsskatFor,
  ejendomsskatPaidByYear,
  ejendomsskatYearRange,
  grundlagFor,
  ratesFor,
  EJENDOMSSKAT_POSTS,
  GRUNDSKYLD,
  KILDE_TYPES,
  VAERDISKAT,
} from './ejendomsskat.js';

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

const kpi = (label, value, sub) =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

/** Short column headers (soft hyphens so they wrap on a phone). */
const POST_HEAD = { Grundskyld: 'Grund­skyld', Ejendomsværdiskat: 'Værdi­skat', Rottebekæmpelse: 'Rotte­bekæmp.' };
const daDate = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}`;
const dayMonth = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** Calculated against assessed, per document line that has a calculation. */
function checkBlock(book, years) {
  const lines = years.flatMap((y) => (y ? y.lines.filter((l) => !l.calculated && !l.carried && l.calc != null) : []));
  if (!lines.length) return '';
  const rows = lines
    .map((l) => {
      const diff = l.amount - l.calc;
      return `<tr><td>${l.year} ${esc(l.owner)}<span class="ejs-sub">${esc(l.post)}</span></td><td class="num">${ore(l.amount)}</td><td class="num">${ore(l.calc)}</td><td class="num">${Math.abs(diff) < 0.005 ? '✓' : ore(diff)}</td></tr>`;
    })
    .join('');
  return `
      <h3 class="tb-limit-owner">Kontrol: beregnet mod opgjort</h3>
      <div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>Linje</td><td class="num">Opgjort</td><td class="num">Beregnet</td><td class="num">Forskel</td></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="mg-status-note">Beregnet = grundlag × promille × dage ejet ÷ 360 × ejerandel. En forskel kan være rabat, andre fradrag i grundlaget eller en efterregulering.</p>`;
}

/** The owners: share and period. */
function ownersBlock(owners) {
  if (!owners.length) return '<p class="mg-status-note">Ingen ejere endnu: tilføj jeres ejerandele herunder, så kan skatten beregnes for år uden opgørelse.</p>';
  const text = owners.map((o) => `${esc(o.owner)} ${pct(o.share)} % fra ${esc(daDate(o.from))}${o.to ? ` til ${esc(daDate(o.to))}` : ''}`).join(' · ');
  return `<p class="mg-status-note">Ejere: ${text}.</p>`;
}

/** The valuations: 2 values, 2 taxes, and the tax base each year's calculation uses. */
function valuationBlock(book, thisYear) {
  const rows = book.valuations
    .map(
      (v) => `<tr>
        <td>${v.year}</td>
        <td>${esc(v.status)}</td>
        <td class="num">${v.ejendomsvaerdi != null ? kr(v.ejendomsvaerdi) : '–'}</td>
        <td class="num">${v.grundvaerdi != null ? kr(v.grundvaerdi) : '–'}</td>
        <td>${v.taxYear ? `skat ${v.taxYear}` : '–'}</td>
      </tr>`,
    )
    .join('');
  const ev = grundlagFor(book, thisYear, VAERDISKAT);
  const gv = grundlagFor(book, thisYear, GRUNDSKYLD);
  const r = ratesFor(thisYear);
  return `
      <h3 class="tb-limit-owner">Vurdering · 2 værdier – 2 boligskatter</h3>
      <p class="mg-status-note">Vurderingen består af 2 værdier, der ikke skal lægges sammen: <strong>ejendomsværdien</strong> giver ejendomsværdiskat, <strong>grundværdien</strong> giver grundskyld. Skatten regnes som hovedregel af værdien minus 20 % (grundlaget).</p>
      ${
        book.valuations.length
          ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>Vurde­ring</td><td>Status</td><td class="num">Ejendoms­værdi</td><td class="num">Grund­værdi</td><td>Bruges til</td></tr></thead><tbody>${rows}</tbody></table></div>`
          : '<p class="mg-status-note">Ingen vurderinger endnu: tilføj dem herunder (vurderingsportalen.dk → Ejendommens dokumenter → Vurdering).</p>'
      }
      ${
        ev || gv
          ? `<p class="mg-status-note">Beregningen for ${thisYear} bruger: ${ev ? `ejendomsværdiskat ${kr(ev.value)} kr × ${String(r.vaerdiskat).replace('.', ',')} ‰ (grundlag fra ${esc(ev.from)})` : ''}${ev && gv ? ' · ' : ''}${gv ? `grundskyld ${kr(gv.value)} kr × ${String(r.grundskyld).replace('.', ',')} ‰ (grundlag fra ${esc(gv.from)})` : ''}${r.carried ? ` · satser fra ${r.year}` : ''}.</p>`
          : ''
      }`;
}

/**
 * The Ejendomsskat card. book: ejendomsskatBook(...); bankRows: bank transactions (those in the
 * bank's category Ejendomsskat, the ejendomsskattebillet, are checked against the billet lines).
 */
export function ejendomsskatCard({ ready = true, book = null, bankRows = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!ready) return '';
  const b = book || { assessed: [], valuations: [], owners: [], empty: true };
  const thisYear = Number(today.slice(0, 4));
  const now = ejendomsskatFor(b, thisYear);
  const paid = ejendomsskatPaidByYear(bankRows);
  const shown = [...new Set([...ejendomsskatYearRange(b, thisYear), ...paid.keys()])].sort((x, y) => x - y);
  const perYear = shown.map((year) => ({ year, y: ejendomsskatFor(b, year), paid: paid.get(year) || 0 }));
  const posts = [...new Set(perYear.flatMap((p) => (p.y ? p.y.posts : [])))].sort(
    (x, y) => ((EJENDOMSSKAT_POSTS.indexOf(x) + 1 || 99) - (EJENDOMSSKAT_POSTS.indexOf(y) + 1 || 99)) || x.localeCompare(y, 'da'),
  );
  const onBillet = (post) => b.assessed.some((l) => l.post === post && l.via === 'billet');

  const kpiFor = (post) => {
    const lines = now.lines.filter((l) => l.post === post);
    const est = lines.some((l) => l.calculated || l.carried) ? ' ≈' : '';
    const people = now.people.filter((p) => p.byPost[post]);
    const who = people.length && !(people.length === 1 && people[0].owner === 'Fælles') ? ` · ${people.map((p) => `${esc(p.owner)} ${kr(p.byPost[post])}`).join(', ')}` : '';
    const how = lines.every((l) => l.calculated) ? ' (beregnet)' : lines.some((l) => l.calculated) ? ' (delvis beregnet)' : ` (${esc([...new Set(lines.map((l) => KILDE_TYPES[l.kind]?.toLowerCase()).filter(Boolean))].join(', '))})`;
    return kpi(`${post} ${thisYear}${est}`, kr(now.byPost[post] || 0), `${kr((now.byPost[post] || 0) / 12)} pr. måned, trukket over lønnen${who}${how}`);
  };
  const kpis = now && (now.byPost[GRUNDSKYLD] || now.byPost[VAERDISKAT])
    ? `<div class="esp-kpis">${kpiFor(GRUNDSKYLD)}${kpiFor(VAERDISKAT)}</div>`
    : `<p class="mg-status-note">Ingen tal endnu. Tilføj jeres ejerandele, vurderingen og linjerne fra jeres årsopgørelser (skat.dk → log på med MitID → Ejendomsværdiskat og grundskyld).</p>`;

  const body = perYear
    .map(({ year, y, paid: p }) => {
      const cells = posts.map((post) => `<td class="num">${y && y.byPost[post] != null ? kr(y.byPost[post]) : '–'}</td>`).join('');
      // Bank postings only count while the table has no billet lines (else they are the same money).
      const extra = y && y.billet ? 0 : p;
      return `<tr${year === thisYear ? ' class="mg-now"' : ''}>
        <td>${year}${y && y.estimate ? ' ≈' : ''}</td>
        <td>${y ? esc(dayMonth(y.start)) : '–'}</td>
        <td>${y ? esc(dayMonth(y.end)) : '–'}</td>
        ${cells}
        <td class="num">${y || p ? kr((y ? y.perMonth : 0) + extra / 12) : '–'}</td>
      </tr>`;
    })
    .join('');
  const head = posts.map((post) => `<td class="num">${esc(POST_HEAD[post] || post)}${onBillet(post) ? ' (billet)' : ''}</td>`).join('');
  const bankCheck = perYear
    .filter((r) => r.paid)
    .map((r) => {
      const billet = r.y ? r.y.lines.filter((l) => l.via === 'billet' && !l.carried).reduce((t, l) => t + l.amount, 0) : 0;
      const state = !billet ? 'ikke i tabellen endnu' : Math.abs(billet - r.paid) < 0.5 ? 'stemmer med tabellen' : `tabellen har ${kr(billet)} kr`;
      return `${r.year}: ${kr(r.paid)} kr (${state})`;
    });

  const table = shown.length
    ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>År</td><td>Start</td><td>Slut</td>${head}<td class="num">I alt pr. md.</td></tr></thead><tbody>${body}</tbody></table></div>
      <p class="mg-status-note">Grundskyld og værdiskat (ejendomsværdiskat) trækkes over lønnen: årsopgørelsens tal, ellers forskudsopgørelsens, ellers beregnet. (billet) = opkræves over ejendomsskattebilletten og betales fra budgetkontoen; et år uden billet bruger sidste års. Start og slut: den periode, tallene dækker. I alt pr. md. = hver linjes beløb ÷ dens måneder. ≈ = beregnet eller ført videre, ikke fra et dokument.</p>
      ${bankCheck.length ? `<p class="mg-status-note">Budgetkontoen betalte ejendomsskattebilletten: ${bankCheck.map(esc).join(' · ')}.</p>` : ''}`
    : '';

  const postOptions = EJENDOMSSKAT_POSTS.map((p) => `<option>${esc(p)}</option>`).join('');
  const kildeOptions = Object.entries(KILDE_TYPES).map(([k, v]) => `<option value="${esc(k)}">${esc(v)}</option>`).join('');
  return `
    <section class="card">
      <h2 class="card-title">Ejendomsskat</h2>
      <p class="card-subtitle">Grundskyld og ejendomsværdiskat over lønnen · resten over ejendomsskattebilletten · kr</p>
      ${kpis}
      ${table}
      ${checkBlock(b, perYear.map((p) => p.y))}
      ${ownersBlock(b.owners)}
      ${valuationBlock(b, thisYear)}
      <details class="tx-detail">
        <summary>Sådan virker det</summary>
        <ul class="ejs-explain">
          <li><strong>Grundskyld</strong> er kommunens skat af grundværdien; for en ejerlejlighed af lejlighedens andel af grunden.</li>
          <li><strong>Ejendomsværdiskat</strong> er statens skat af ejendomsværdien.</li>
          <li>Siden 2024 opkræves begge over forskudsopgørelsen: de trækkes i lønnen som A-skat, og hver ejer betaler sin andel. Årsopgørelsen har det endelige beløb.</li>
          <li>Resten (fx rottebekæmpelse) opkræves stadig over ejendomsskattebilletten; den betaler budgetkontoen.</li>
          <li>Skatten = grundlag × promille × dage ejet ÷ 360 × ejerandel. Grundlaget er værdien minus 20 %; årsopgørelsens grundlag bruges, når det findes. En foreløbig vurdering bliver senere endelig, og så efterreguleres skatten.</li>
          <li>Kun tal fra dokumenter gemmes; alt med ≈ regnes ud.</li>
        </ul>
      </details>
      <details class="tx-detail"${b.assessed.length ? '' : ' open'}>
        <summary>Tilføj eller ret en linje fra et dokument</summary>
        <form class="tb-limit-form" data-ejendomsskat-form>
          <div class="form-field"><label>Dokument</label><select name="kilde_type">${kildeOptions}</select></div>
          <div class="form-field"><label>Hvem</label><select name="ejer"><option>Christian</option><option>Janne</option><option value="Fælles">Fælles (hele boligen)</option></select></div>
          <div class="form-field"><label>År</label><input name="aar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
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
