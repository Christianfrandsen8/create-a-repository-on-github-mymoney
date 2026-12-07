// Household spending (Both) → Ejendomsskat: the lines of the ejendomsskat table (long format: one
// row per year, owner and line) per year, grundskyld and ejendomsværdiskat over the wages and the
// rest on the ejendomsskattebillet, paid from the budget account; and the valuations
// (table ejendomsvurdering): 2 values, 2 taxes. In Danish, like the loan.
import { ejendomsskatFor, ejendomsskatPaidByYear, EJENDOMSSKAT_POSTS, OPKRAEVES } from './ejendomsskat.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const kpi = (label, value, sub) =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

/** Short column headers (soft hyphens so they wrap on a phone). */
const POST_HEAD = { Grundskyld: 'Grund­skyld', Ejendomsværdiskat: 'Værdi­skat', Rottebekæmpelse: 'Rotte­bekæmp.' };
const daDate = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}`;
const dayMonth = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;

/** The valuations: 2 values, 2 taxes, and the tax bases the årsopgørelse used. */
function valuationBlock(vurderinger, years) {
  const bases = years
    .map((y) => ({ year: y.year, ev: y.lines.find((l) => l.post === 'Ejendomsværdiskat' && l.grundlag)?.grundlag, gv: y.lines.find((l) => l.post === 'Grundskyld' && l.grundlag)?.grundlag }))
    .filter((b) => b.ev || b.gv);
  const rows = vurderinger
    .map(
      (v) => `<tr>
        <td>${v.year}${v.estimate ? ' ≈' : ''}</td>
        <td>${esc(v.status)}</td>
        <td class="num">${v.ejendomsvaerdi != null ? kr(v.ejendomsvaerdi) : '–'}</td>
        <td class="num">${v.grundvaerdi != null ? kr(v.grundvaerdi) : '–'}</td>
        <td>${v.taxYear ? `skat ${v.taxYear}` : '–'}</td>
      </tr>`,
    )
    .join('');
  return `
      <h3 class="tb-limit-owner">Vurdering · 2 værdier – 2 boligskatter</h3>
      <p class="mg-status-note">Vurderingen består af 2 værdier, der ikke skal lægges sammen: <strong>ejendomsværdien</strong> giver ejendomsværdiskat, <strong>grundværdien</strong> giver grundskyld. Skatten regnes som hovedregel af værdien minus 20 % (grundlaget på årsopgørelsen).</p>
      ${
        vurderinger.length
          ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>Vurde­ring</td><td>Status</td><td class="num">Ejendoms­værdi</td><td class="num">Grund­værdi</td><td>Bruges til</td></tr></thead><tbody>${rows}</tbody></table></div>`
          : '<p class="mg-status-note">Ingen vurderinger endnu: tilføj dem herunder (vurderingsportalen.dk → Ejendommens dokumenter → Vurdering).</p>'
      }
      ${bases
        .map((b) => `<p class="mg-status-note">Grundlag ${b.year} (årsopgørelsen): ${b.ev ? `ejendomsværdiskat ${kr(b.ev)} kr (= ${kr(b.ev / 0.8)} − 20 %)` : ''}${b.ev && b.gv ? ' · ' : ''}${b.gv ? `grundskyld ${kr(b.gv)} kr (= ${kr(b.gv / 0.8)} − 20 %)` : ''}.</p>`)
        .join('')}`;
}

/**
 * The Ejendomsskat card. years: ejendomsskatYears(...); vurderinger: ejendomsvurderinger(...);
 * bankRows: bank transactions (those in the bank's category Ejendomsskat, the ejendomsskattebillet,
 * are compared with the table's billet lines).
 */
export function ejendomsskatCard({ ready = true, years = [], vurderinger = [], bankRows = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!ready) return '';
  const thisYear = Number(today.slice(0, 4));
  const now = ejendomsskatFor(years, thisYear);
  const paid = ejendomsskatPaidByYear(bankRows);
  const shown = [...new Set([...years.map((y) => y.year), ...(years.length ? [thisYear] : []), ...paid.keys()])].sort((a, b) => a - b);
  const perYear = shown.map((year) => ({ year, y: years.length ? ejendomsskatFor(years, year) : null, paid: paid.get(year) || 0 }));
  const posts = [...new Set(perYear.flatMap((p) => (p.y ? p.y.posts : [])))].sort(
    (a, b) => ((EJENDOMSSKAT_POSTS.indexOf(a) + 1 || 99) - (EJENDOMSSKAT_POSTS.indexOf(b) + 1 || 99)) || a.localeCompare(b, 'da'),
  );
  const onBillet = (post) => years.some((y) => y.lines.some((l) => l.post === post && l.via === 'billet'));

  const carriedNote = (y) => {
    const from = y.carriedFrom.filter((f) => f !== y.year);
    if (!from.length) return '';
    return y.scaled ? ` (skøn: ${from.join(', ')} omregnet til et helt år)` : ` (tal fra ${from.join(', ')})`;
  };
  const perPerson = (y, post) => {
    const people = y.people.filter((p) => p.byPost[post]);
    return people.length && !(people.length === 1 && people[0].owner === 'Fælles') ? ` · ${people.map((p) => `${esc(p.owner)} ${kr(p.byPost[post])}`).join(', ')}` : '';
  };
  const kpiFor = (post, label) => {
    const lines = now.lines.filter((l) => l.post === post);
    const est = lines.some((l) => l.estimate || l.carried) ? ' ≈' : '';
    const via = lines.length && lines.every((l) => l.via === 'billet') ? 'over ejendomsskattebilletten' : 'trukket over lønnen';
    const sub = { ...now, carriedFrom: [...new Set(lines.filter((l) => l.carried).map((l) => l.fromYear))], scaled: lines.some((l) => l.scaled) };
    return kpi(`${label} ${thisYear}${est}`, kr(now.byPost[post] || 0), `${kr((now.byPost[post] || 0) / 12)} pr. måned, ${via}${perPerson(now, post)}${carriedNote(sub)}`);
  };

  const kpis = now
    ? `<div class="esp-kpis">
        ${kpiFor('Grundskyld', 'Grundskyld')}
        ${kpiFor('Ejendomsværdiskat', 'Ejendomsværdiskat')}
      </div>
      ${now.missing.length ? `<p class="mg-status-note">Mangler ${now.missing.map(esc).join(' og ')}s andel for ${now.year}: tilføj den herunder.</p>` : ''}`
    : `<p class="mg-status-note">Ingen tal endnu. Grundskyld og ejendomsværdiskat står på hver jeres forskudsopgørelse og årsopgørelse (skat.dk → log på med MitID → Ejendomsværdiskat og grundskyld). Tilføj hver jeres andel herunder, én linje ad gangen.</p>`;

  const body = perYear
    .map(({ year, y, paid: p }) => {
      const cells = posts.map((post) => `<td class="num">${y && y.byPost[post] != null ? kr(y.byPost[post]) : '–'}</td>`).join('');
      // Bank postings only count when the table has no billet lines (else they are the same money).
      const extra = y && y.billet ? 0 : p;
      const perMonth = (y ? y.perMonth : 0) + extra / 12;
      return `<tr${year === thisYear ? ' class="mg-now"' : ''}>
        <td>${year}${y && y.estimate ? ' ≈' : ''}</td>
        <td>${y ? esc(dayMonth(y.start)) : '–'}</td>
        <td>${y ? esc(dayMonth(y.end)) : '–'}</td>
        ${cells}
        <td class="num">${y || p ? kr(perMonth) : '–'}</td>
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
  const partial = years.find((y) => y.partial);

  const table = shown.length
    ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>År</td><td>Start</td><td>Slut</td>${head}<td class="num">I alt pr. md.</td></tr></thead><tbody>${body}</tbody></table></div>
      <p class="mg-status-note">Grundskyld og værdiskat (ejendomsværdiskat) trækkes over lønnen. (billet) = opkræves over ejendomsskattebilletten og betales fra budgetkontoen. Start og slut: den periode, tallene dækker. I alt pr. md. = hver linjes beløb ÷ dens måneder. ≈ = skøn.</p>
      ${bankCheck.length ? `<p class="mg-status-note">Budgetkontoen betalte ejendomsskattebilletten: ${bankCheck.map(esc).join(' · ')}.</p>` : ''}
      ${partial ? `<p class="mg-status-note">Overtagelsesåret dækker kun fra overtagelsen (${esc(daDate(partial.start))}): årsopgørelsen har skatten for de måneder. Indtil et helt år er tilføjet, regnes de følgende år som overtagelsesåret omregnet til 12 måneder.</p>` : ''}`
    : '';

  const postOptions = EJENDOMSSKAT_POSTS.map((p) => `<option>${esc(p)}</option>`).join('');
  return `
    <section class="card">
      <h2 class="card-title">Ejendomsskat</h2>
      <p class="card-subtitle">Grundskyld og ejendomsværdiskat over lønnen · resten over ejendomsskattebilletten · kr</p>
      ${kpis}
      ${table}
      ${valuationBlock(vurderinger, years)}
      <details class="tx-detail">
        <summary>Sådan virker det</summary>
        <ul class="ejs-explain">
          <li><strong>Grundskyld</strong> er kommunens skat af grundværdien; for en ejerlejlighed af lejlighedens andel af grunden.</li>
          <li><strong>Ejendomsværdiskat</strong> er statens skat af ejendomsværdien.</li>
          <li>Siden 2024 opkræves begge over forskudsopgørelsen: de trækkes i lønnen som A-skat, og hver ejer betaler sin andel. Derfor ses de ikke på budgetkontoen. Hver jeres andel står på jeres egen forskudsopgørelse og årsopgørelse.</li>
          <li>Resten (fx rottebekæmpelse) opkræves stadig over ejendomsskattebilletten; den betaler budgetkontoen.</li>
          <li>Begge skatter regnes af vurderingen: ejendomsværdien og grundværdien, minus 20 %. En foreløbig vurdering bliver senere til en endelig, og så efterreguleres skatten.</li>
        </ul>
      </details>
      <details class="tx-detail"${years.length ? '' : ' open'}>
        <summary>Tilføj eller ret en linje</summary>
        <form class="tb-limit-form" data-ejendomsskat-form>
          <div class="form-field"><label>Hvem</label><select name="ejer"><option>Christian</option><option>Janne</option><option value="Fælles">Fælles (hele boligen)</option></select></div>
          <div class="form-field"><label>År</label><input name="aar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Post</label><input name="post" list="ejs-posts" required placeholder="fx Grundskyld" /><datalist id="ejs-posts">${postOptions}</datalist></div>
          <div class="form-field"><label>Opkræves</label><select name="opkraeves"><option value="loen">${OPKRAEVES.loen}</option><option value="billet">${OPKRAEVES.billet}</option></select></div>
          <div class="form-field"><label>Start periode (tom = 1.1; fx 1.11.2025 ved overtagelse)</label><input name="start_periode" type="date" /></div>
          <div class="form-field"><label>Slut periode (tom = 31.12; fx ved salg)</label><input name="slut_periode" type="date" /></div>
          <div class="form-field"><label>Beløb (kr for perioden)</label><input name="beloeb" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Grundlag (valgfri; fra årsopgørelsen)</label><input name="grundlag" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde</label><input name="kilde" placeholder="fx Årsopgørelse ${thisYear - 1}" /></div>
          <label class="ejs-check"><input type="checkbox" name="skoen" /> Skøn</label>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
        <p class="mg-status-note">Én linje pr. person, år og post. Det samme år, den samme person og post igen retter tallene.</p>
      </details>
      <details class="tx-detail"${vurderinger.length ? '' : ' open'}>
        <summary>Tilføj eller ret en vurdering</summary>
        <form class="tb-limit-form" data-ejendomsvurdering-form>
          <div class="form-field"><label>Vurderingsår</label><input name="vurderingsaar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Status</label><select name="status"><option value="endelig">Endelig</option><option value="foreløbig">Foreløbig</option></select></div>
          <div class="form-field"><label>Ejendomsværdi (kr)</label><input name="ejendomsvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Grundværdi (kr)</label><input name="grundvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Bruges til skatteår (valgfri)</label><input name="skatteaar" type="number" min="2000" max="2100" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde</label><input name="kilde" placeholder="fx Vurderingsportalen" /></div>
          <label class="ejs-check"><input type="checkbox" name="skoen" /> Skøn</label>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
      </details>
    </section>`;
}
