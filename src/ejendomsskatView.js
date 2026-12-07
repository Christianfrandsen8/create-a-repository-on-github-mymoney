// Household spending (Both) → Ejendomsskat: grundskyld and ejendomsværdiskat per year and owner
// (table ejendomsskat), deducted from the wages since 2024, and what the ejendomsskattebillet still charges, paid
// from the budget account. In Danish, like the loan.
import { ejendomsskatFor, ejendomsskatPaidByYear } from './ejendomsskat.js';

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const kr = (v) => {
  const n = Math.round(Number(v) || 0);
  return (n < 0 ? '−' : '') + String(Math.abs(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.');
};

const kpi = (label, value, sub) =>
  `<div class="esp-kpi"><span class="esp-kpi-label">${label}</span><strong class="esp-kpi-value">${value}</strong><span class="esp-kpi-sub">${sub}</span></div>`;

/**
 * The Ejendomsskat card. years: ejendomsskatYears(...); bankRows: bank transactions (those in the
 * bank's category Ejendomsskat, what the ejendomsskattebillet still charges, are shown per year).
 */
export function ejendomsskatCard({ ready = true, years = [], bankRows = [], today = new Date().toISOString().slice(0, 10) } = {}) {
  if (!ready) return '';
  const thisYear = Number(today.slice(0, 4));
  const now = ejendomsskatFor(years, thisYear);
  const paid = ejendomsskatPaidByYear(bankRows);
  const allYears = [...new Set([...years.map((y) => y.year), ...paid.keys()])].sort((a, b) => a - b);
  const mark = (y) => (y && (y.estimate || y.carried) ? ' ≈' : '');
  const from = (y) => (y && y.carried ? (y.scaled ? ` (skøn: ${y.year} omregnet til et helt år)` : ` (tal fra ${y.year})`) : '');
  const daDate = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}.${iso.slice(0, 4)}`;
  const dayMonth = (iso) => `${Number(iso.slice(8, 10))}.${Number(iso.slice(5, 7))}`;
  const perPerson = (y, k) => {
    const scale = y.carried && y.scaled ? 12 / years.find((x) => x.year === y.year).months : 1;
    return y.people.length > 1 || (y.people[0] && y.people[0].owner !== 'Fælles')
      ? ` · ${y.people.map((p) => `${esc(p.owner)} ${kr(p[k] * scale)}`).join(', ')}`
      : '';
  };

  const kpis = now
    ? `<div class="esp-kpis">
        ${kpi(`Grundskyld ${thisYear}${mark(now) || (now.scaled ? ' ≈' : '')}`, kr(now.grundskyld), `${kr(now.grundskyld / 12)} pr. måned, trukket over lønnen${perPerson(now, 'grundskyld')}${from(now)}`)}
        ${kpi(`Ejendomsværdiskat ${thisYear}${mark(now) || (now.scaled ? ' ≈' : '')}`, kr(now.vaerdiskat), `${kr(now.vaerdiskat / 12)} pr. måned, trukket over lønnen${perPerson(now, 'vaerdiskat')}${from(now)}`)}
      </div>
      ${now.missing.length && !now.carried ? `<p class="mg-status-note">Mangler ${now.missing.map(esc).join(' og ')}s andel for ${now.year}: tilføj den herunder.</p>` : ''}`
    : `<p class="mg-status-note">Ingen tal endnu. Grundskyld og ejendomsværdiskat står på hver jeres forskudsopgørelse (skat.dk → log på med MitID → Forskudsopgørelse → Ejendomsværdiskat og grundskyld). Tilføj hver jeres andel herunder.</p>`;

  const rows = allYears
    .map((year) => {
      // A year without figures shows the estimate the card uses (another year's, scaled to 12 months).
      const y = years.find((x) => x.year === year) || (years.length ? ejendomsskatFor(years, year) : null);
      const p = paid.get(year);
      return `<tr${year === thisYear ? ' class="mg-now"' : ''}>
        <td>${year}${mark(y)}</td>
        <td>${y ? esc(dayMonth(y.start)) : '–'}</td>
        <td>${y ? esc(dayMonth(y.end)) : '–'}</td>
        <td class="num">${y ? kr(y.grundskyld) : '–'}</td>
        <td class="num">${y ? kr(y.vaerdiskat) : '–'}</td>
        <td class="num">${p ? kr(p) : '–'}</td>
        <td class="num">${y || p ? kr(((y ? y.total : 0) + (p || 0)) / (y ? y.months : 12)) : '–'}</td>
      </tr>`;
    })
    .join('');

  const values = years.find((y) => y.year === thisYear) || years.at(-1);
  const valuation =
    values && (values.ejendomsvaerdi || values.grundvaerdi)
      ? `<p class="mg-status-note">Vurdering (${values.year}): ${values.ejendomsvaerdi ? `ejendomsværdi ${kr(values.ejendomsvaerdi)} kr` : ''}${values.ejendomsvaerdi && values.grundvaerdi ? ' · ' : ''}${values.grundvaerdi ? `grundværdi ${kr(values.grundvaerdi)} kr` : ''}.</p>`
      : '';

  return `
    <section class="card">
      <h2 class="card-title">Ejendomsskat</h2>
      <p class="card-subtitle">Grundskyld og ejendomsværdiskat trækkes over lønnen · beløb i kr pr. år</p>
      ${kpis}
      ${
        allYears.length
          ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>År</td><td>Start</td><td>Slut</td><td class="num">Grund­skyld</td><td class="num">Værdi­skat</td><td class="num">Billet (budget­konto)</td><td class="num">I alt pr. md.</td></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="mg-status-note">Grundskyld og værdiskat (ejendomsværdiskat): fra jeres forskudsopgørelser, trukket over lønnen. Billet: den del af ejendomsskatten, der stadig opkræves over ejendomsskattebilletten, betalt fra budgetkontoen. Start og slut: den periode, tallene dækker. I alt pr. md. = årets beløb ÷ periodens måneder. ≈ = skøn.</p>
      ${years.some((y) => y.partial) ? `<p class="mg-status-note">Overtagelsesåret dækker kun fra overtagelsen (fx ${esc(daDate(years.find((y) => y.partial).start))}): årsopgørelsen har skatten for de måneder. Var boligen ikke med i forskudsopgørelsen, blev skatten ikke trukket i lønnen det år, men kommer med på årsopgørelsen (restskat). Indtil et helt år er tilføjet, regnes de følgende år som overtagelsesåret omregnet til 12 måneder.</p>` : ''}`
          : ''
      }
      ${valuation}
      <details class="tx-detail">
        <summary>Sådan virker det</summary>
        <ul class="ejs-explain">
          <li><strong>Grundskyld</strong> er kommunens skat af grundværdien; for en ejerlejlighed af lejlighedens andel af grunden.</li>
          <li><strong>Ejendomsværdiskat</strong> er statens skat af ejendomsværdien.</li>
          <li>Siden 2024 opkræves begge over forskudsopgørelsen: de trækkes i lønnen som A-skat, og hver ejer betaler sin andel. Derfor ses de ikke på budgetkontoen. Hver jeres andel står på jeres egen forskudsopgørelse og årsopgørelse.</li>
          <li>Resten af ejendomsskatten opkræves stadig over ejendomsskattebilletten; den betaler budgetkontoen (kolonnen Billet).</li>
          <li>Begge skatter regnes af den offentlige vurdering. I købsåret deles skatten med sælger i refusionsopgørelsen.</li>
        </ul>
      </details>
      <details class="tx-detail"${years.length ? '' : ' open'}>
        <summary>Tilføj eller ret et år</summary>
        <form class="tb-limit-form" data-ejendomsskat-form>
          <div class="form-field"><label>Hvem</label><select name="ejer"><option>Christian</option><option>Janne</option><option value="Fælles">Hele boligen (begge)</option></select></div>
          <div class="form-field"><label>År</label><input name="aar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Start periode (tom = 1.1; fx 1.11.2025 ved overtagelse)</label><input name="start_periode" type="date" /></div>
          <div class="form-field"><label>Slut periode (tom = 31.12; fx ved salg)</label><input name="slut_periode" type="date" /></div>
          <div class="form-field"><label>Grundskyld (kr for året)</label><input name="grundskyld" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Ejendomsværdiskat (kr for året)</label><input name="ejendomsvaerdiskat" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Ejendomsværdi (valgfri)</label><input name="ejendomsvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Grundværdi (valgfri)</label><input name="grundvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde</label><input name="kilde" placeholder="fx Forskudsopgørelse ${thisYear}" /></div>
          <label class="ejs-check"><input type="checkbox" name="skoen" /> Skøn</label>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
        <p class="mg-status-note">Hver jeres andel står på jeres forskudsopgørelse (eller årsopgørelse for et afsluttet år) under Ejendomsværdiskat og grundskyld. Det samme år og den samme person igen retter tallene.</p>
      </details>
    </section>`;
}
