// Household spending (Both) → Ejendomsskat: grundskyld and ejendomsværdiskat per year (table
// ejendomsskat), how each is paid, and what the budget account shows. In Danish, like the loan.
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
 * bank's category Ejendomsskat are shown per year); owners: how many share the ejendomsværdiskat.
 */
export function ejendomsskatCard({ ready = true, years = [], bankRows = [], today = new Date().toISOString().slice(0, 10), owners = 2 } = {}) {
  if (!ready) return '';
  const thisYear = Number(today.slice(0, 4));
  const now = ejendomsskatFor(years, thisYear);
  const paid = ejendomsskatPaidByYear(bankRows);
  const allYears = [...new Set([...years.map((y) => y.year), ...paid.keys()])].sort((a, b) => a - b);
  const mark = (y) => (y && y.estimate ? ' ≈' : '');

  const kpis = now
    ? `<div class="esp-kpis">
        ${kpi(`Grundskyld ${thisYear}${mark(now)}`, kr(now.grundskyld), `${kr(now.grundskyld / 12)} pr. måned · til kommunen, opkræves med ejendomsskattebilletten${now.carried ? ` (tal fra ${now.year})` : ''}`)}
        ${kpi(`Ejendomsværdiskat ${thisYear}${mark(now)}`, kr(now.vaerdiskat), `${kr(now.vaerdiskat / 12)} pr. måned · til staten, betales over lønnen${owners > 1 ? ` (${kr(now.vaerdiskat / owners)} hver)` : ''}`)}
      </div>`
    : `<p class="mg-status-note">Ingen tal endnu. Find ejendomsskattebilletten på skat.dk: log på med MitID og vælg Ejendom → Ejendomsskattebillet. Tilføj årets grundskyld og ejendomsværdiskat herunder.</p>`;

  const rows = allYears
    .map((year) => {
      const y = years.find((x) => x.year === year);
      const p = paid.get(year);
      return `<tr${year === thisYear ? ' class="mg-now"' : ''}>
        <td>${year}${mark(y)}</td>
        <td class="num">${y ? kr(y.grundskyld) : '–'}</td>
        <td class="num">${y ? kr(y.vaerdiskat) : '–'}</td>
        <td class="num">${y ? kr(y.total) : '–'}</td>
        <td class="num">${y ? kr(y.total / 12) : '–'}</td>
        <td class="num">${p ? kr(p) : '–'}</td>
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
      <p class="card-subtitle">To skatter på boligen · beløb i kr pr. år</p>
      ${kpis}
      ${
        allYears.length
          ? `<div class="table-wrap"><table class="tx-table mg-table ejs-table"><thead><tr><td>År</td><td class="num">Grund­skyld</td><td class="num">Værdi­skat</td><td class="num">I alt</td><td class="num">Pr. md.</td><td class="num">Budget­konto</td></tr></thead><tbody>${rows}</tbody></table></div>
      <p class="mg-status-note">Værdiskat = ejendomsværdiskat. Budgetkonto = hvad der er trukket på budgetkontoen under Ejendomsskat det år; ejendomsværdiskatten ses ikke dér, for den betales over lønnen. ≈ = skøn.</p>`
          : ''
      }
      ${valuation}
      <details class="tx-detail">
        <summary>Sådan virker det</summary>
        <ul class="ejs-explain">
          <li><strong>Grundskyld</strong> er kommunens skat af grundværdien; for en ejerlejlighed af lejlighedens andel af grunden. Kommunen opkræver den med ejendomsskattebilletten, typisk i to rater (januar og juli) eller hver måned.</li>
          <li><strong>Ejendomsværdiskat</strong> er statens skat af ejendomsværdien. Den står på forskudsopgørelsen og betales over lønnen som A-skat, delt mellem ejerne, så den ses ikke på budgetkontoen.</li>
          <li>Begge regnes af den offentlige vurdering. Begge står på ejendomsskattebilletten (skat.dk → Ejendom), og ejendomsværdiskatten også på hver jeres forskudsopgørelse.</li>
          <li>I købsåret deles skatten med sælger i refusionsopgørelsen.</li>
        </ul>
      </details>
      <details class="tx-detail"${years.length ? '' : ' open'}>
        <summary>Tilføj eller ret et år</summary>
        <form class="tb-limit-form" data-ejendomsskat-form>
          <div class="form-field"><label>År</label><input name="aar" type="number" required min="2000" max="2100" value="${thisYear}" inputmode="numeric" /></div>
          <div class="form-field"><label>Grundskyld (kr pr. år)</label><input name="grundskyld" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Ejendomsværdiskat (kr pr. år)</label><input name="ejendomsvaerdiskat" type="number" step="0.01" min="0" required inputmode="decimal" /></div>
          <div class="form-field"><label>Ejendomsværdi (valgfri)</label><input name="ejendomsvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Grundværdi (valgfri)</label><input name="grundvaerdi" type="number" step="1" min="0" inputmode="numeric" /></div>
          <div class="form-field"><label>Kilde</label><input name="kilde" placeholder="fx Ejendomsskattebillet ${thisYear}" /></div>
          <label class="ejs-check"><input type="checkbox" name="skoen" /> Skøn</label>
          <button type="submit" class="btn btn-primary btn-sm">Gem</button>
        </form>
      </details>
    </section>`;
}
