// Lån → Sammenlign med nyt lån: the current loan against the new loan offer, in Danish.
import { compareLoans, DEFAULT_OFFER } from './loanCompare.js';
import { loanWithTaxRates, mortgageSchedule } from './mortgage.js';
import { W, PAD, niceStep, readout, kr, esc, kpi, daDate } from './mortgageView.js';


const pct = (v) => `${String(+Number(v).toFixed(4)).replace('.', ',')} %`;
const axisKr = (v) => (Math.abs(v) >= 1e6 ? `${String(+(v / 1e6).toFixed(1)).replace('.', ',')} mio.` : kr(v));

/** Gridlines and labels from bottom to top (may be below 0, or start above it). */
function axis(bottom, top, step, y, plotW) {
  let out = '';
  for (let v = bottom; v <= top + 0.5; v += step) {
    out += `<line class="mg-grid${v === 0 ? ' mg-base' : ''}" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(v).toFixed(1)}" y2="${y(v).toFixed(1)}"/><text class="mg-axis" x="${PAD.l - 6}" y="${(y(v) + 3.5).toFixed(1)}" text-anchor="end">${axisKr(v)}</text>`;
  }
  return out;
}

/** Two lines over the years: ydelse after tax per month, the current loan and the new one. */
function monthlyChart(c) {
  const H = 170;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  // Whole years only (the switch year is a few months with only interest on the old loan); the
  // axis is fitted to the values, as the two lines differ by a few thousand kroner.
  const ys = c.years.filter((r) => r.months === 12);
  const vals = ys.flatMap((r) => [r.current.perMonth, r.next.perMonth]);
  const step = niceStep(Math.max(...vals) - Math.min(...vals) || 1);
  const bottom = Math.floor(Math.min(...vals) / step) * step;
  const top = Math.ceil(Math.max(...vals) / step) * step;
  const y = (v) => PAD.t + plotH - ((v - bottom) / (top - bottom || 1)) * plotH;
  const band = plotW / ys.length;
  const x = (i) => PAD.l + i * band + band / 2;
  const line = (k) => ys.map((r, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(r[k].perMonth).toFixed(1)}`).join(' ');
  const labels = ys
    .map((r, i) => (r.year % 5 === 0 || i === 0 ? `<text class="mg-axis" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${r.year}</text>` : ''))
    .join('');
  const text = (r) =>
    `<strong>${r.year}</strong>${r.months < 12 ? ` (${r.months} mdr.)` : ''}: nuværende ${kr(r.current.perMonth)} · nyt lån ${kr(r.next.perMonth)} kr/md efter skat · forskel ${kr(r.current.perMonth - r.next.perMonth)} kr/md`;
  const hits = ys
    .map((r, i) => `<rect class="mg-hit" x="${(PAD.l + i * band).toFixed(1)}" y="${PAD.t}" width="${band.toFixed(1)}" height="${plotH}" data-mg-text="${esc(text(r))}"/>`)
    .join('');
  const first = ys.find((r) => r.months === 12) || ys[0];
  return `<figure class="mg-chart">
      <figcaption class="mg-housing-title">Ydelse efter skat pr. måned</figcaption>
      <ul class="mg-chart-legend"><li><i class="mg-key-line lc-key-current"></i>Nuværende lån</li><li><i class="mg-key-line lc-key-next"></i>Nyt lån</li></ul>
      ${readout(`${first.year}: nuværende <strong>${kr(first.current.perMonth)}</strong> · nyt lån <strong>${kr(first.next.perMonth)}</strong> kr/md. Tryk på et år.`)}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Ydelse efter skat pr. måned, år for år, for det nuværende og det nye lån.">
        ${axis(bottom, top, step, y, plotW)}
        <path class="mg-line lc-current" d="${line('current')}"/>
        <path class="mg-line lc-next" d="${line('next')}"/>
        ${labels}${hits}
      </svg>
    </figure>`;
}

/** The gain of switching so far, year by year: starts below 0 by the costs, then moves away. */
function gainChart(c) {
  const H = 170;
  const plotW = W - PAD.l - PAD.r;
  const plotH = H - PAD.t - PAD.b;
  const pts = [{ label: daDate(c.start), gain: c.startGain }, ...c.years.map((r) => ({ label: `${r.year}`, year: r.year, gain: r.gain, r }))];
  const lo = Math.min(0, ...pts.map((p) => p.gain));
  const hi = Math.max(0, ...pts.map((p) => p.gain));
  const step = niceStep(hi - lo || 1);
  const bottom = Math.floor(lo / step) * step;
  const top = Math.ceil(hi / step) * step;
  const y = (v) => PAD.t + plotH - ((v - bottom) / (top - bottom || 1)) * plotH;
  const x = (i) => PAD.l + (i / (pts.length - 1 || 1)) * plotW;
  const grid = axis(bottom, top, step, y, plotW);
  const path = pts.map((p, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(p.gain).toFixed(1)}`).join(' ');
  const area = `${path} L${x(pts.length - 1).toFixed(1)} ${y(0).toFixed(1)} L${x(0).toFixed(1)} ${y(0).toFixed(1)} Z`;
  const labels = pts
    .map((p, i) => (p.year && p.year % 5 === 0 ? `<text class="mg-axis" x="${x(i).toFixed(1)}" y="${H - 6}" text-anchor="middle">${p.year}</text>` : ''))
    .join('');
  const text = (p) =>
    p.r
      ? `<strong>Ultimo ${p.year}</strong>: ${p.gain < 0 ? 'mangler' : 'gevinst'} ${kr(Math.abs(p.gain))} kr · sparet i ydelse efter skat ${kr(p.r.saved)} kr · restgæld nuværende ${kr(p.r.current.balance)} / nyt ${kr(p.r.next.balance)}`
      : `<strong>Ved skiftet ${esc(p.label)}</strong>: nyt lån ${kr(p.gain)} kr, oprettelsesomkostningerne`;
  const hits = pts
    .map((p, i) => {
      const w = plotW / (pts.length - 1 || 1);
      return `<rect class="mg-hit" x="${Math.max(PAD.l, x(i) - w / 2).toFixed(1)}" y="${PAD.t}" width="${w.toFixed(1)}" height="${plotH}" data-mg-text="${esc(text(p))}"/>`;
    })
    .join('');
  const beIdx = pts.findIndex((p) => p.gain >= 0);
  const last = pts.at(-1);
  const summary = `Nyt lån starter på <strong>${kr(c.startGain)} kr</strong> (oprettelse) · ${c.breakEven ? `tjent hjem i <strong>${c.breakEven}</strong>` : 'tjenes ikke hjem'} · ved udløb <strong>${kr(last.gain)} kr</strong>`;
  return `<figure class="mg-chart">
      <figcaption class="mg-housing-title">Nyt lån mod nuværende, akkumuleret</figcaption>
      <ul class="mg-chart-legend"><li><i class="mg-key-line lc-key-current"></i>Nuværende lån (0)</li><li><i class="mg-key-line lc-key-next"></i>Nyt lån</li></ul>
      ${readout(summary)}
      <svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Gevinsten ved at skifte: starter på ${kr(c.startGain)} kr og ender på ${kr(last.gain)} kr.">
        <defs><clipPath id="lc-pos"><rect x="0" y="0" width="${W}" height="${y(0).toFixed(1)}"/></clipPath><clipPath id="lc-neg"><rect x="0" y="${y(0).toFixed(1)}" width="${W}" height="${H}"/></clipPath></defs>
        ${grid}
        <path class="lc-area-pos" d="${area}" clip-path="url(#lc-pos)"/>
        <path class="lc-area-neg" d="${area}" clip-path="url(#lc-neg)"/>
        <line class="mg-line lc-current" x1="${PAD.l}" x2="${PAD.l + plotW}" y1="${y(0).toFixed(1)}" y2="${y(0).toFixed(1)}"/>
        <path class="mg-line lc-next" d="${path}"/>
        <circle class="mg-marker lc-start" cx="${x(0).toFixed(1)}" cy="${y(pts[0].gain).toFixed(1)}" r="4"/>
        <text class="mg-axis lc-start-label" x="${(x(0) + 7).toFixed(1)}" y="${(y(pts[0].gain) + 14).toFixed(1)}">${kr(pts[0].gain)} kr oprettelse</text>
        ${beIdx > 0 ? `<circle class="mg-marker lc-be" cx="${x(beIdx).toFixed(1)}" cy="${y(pts[beIdx].gain).toFixed(1)}" r="4"/>` : ''}
        ${labels}${hits}
      </svg>
    </figure>`;
}

/** The comparison card: offer, KPIs, the two charts, costs and the table per year. */
export function loanCompareCard(loans = [], taxRateRows = null, basis = 'app', offer = DEFAULT_OFFER) {
  const base = loans[0];
  if (!base) return '<section class="card"><h2 class="card-title">Sammenlign med nyt lån</h2><p class="esp-empty">Intet lån at sammenligne med.</p></section>';
  const { loan } = loanWithTaxRates(base, taxRateRows);
  const c = compareLoans({ offer, currentRows: mortgageSchedule(loan), basis, taxRateRows });
  const first = c.years.find((r) => r.months === 12) || c.years[0];
  const last = c.years.at(-1);
  // The two loans side by side: restgæld at the switch and the rates for the first whole year.
  const yr = first.year;
  const cur = rateNow(loan, `${yr}-01-01`);
  const facts = `<div class="table-wrap"><table class="tx-table mg-table lc-facts">
      <thead><tr><td></td><td class="num">Nuværende</td><td class="num">${esc(offer.name)}</td></tr></thead>
      <tbody>
        <tr><td>Restgæld ved skiftet</td><td class="num">${kr(offer.payoff.balance)}</td><td class="num">${kr(offer.principal)}</td></tr>
        <tr><td>Rente ${yr}</td><td class="num">${pct(cur.rate)}</td><td class="num">${pct(offer.basePct)}</td></tr>
        <tr><td>Bidrag / tillæg</td><td class="num">${pct(cur.contribution)}</td><td class="num">${pct(offer.marginPct)}</td></tr>
        <tr class="mg-housing-total"><td>I alt</td><td class="num">${pct(cur.rate + cur.contribution)}</td><td class="num">${pct(offer.ratePct)}</td></tr>
      </tbody></table></div>`;
  const yearRows = c.years
    .map(
      (r) => `<tr><td>${r.year}${r.months < 12 ? ` (${r.months} md.)` : ''}</td><td class="num">${kr(r.current.perMonth)}</td><td class="num">${kr(r.next.perMonth)}</td><td class="num">${kr(r.current.perMonth - r.next.perMonth)}</td><td class="num ${r.gain < 0 ? 'neg' : ''}">${kr(r.gain)}</td></tr>`
    )
    .join('');
  return `
    <section class="card lc-card">
      <h2 class="card-title">Sammenlign med nyt lån</h2>
      ${facts}
      <div class="esp-kpis lc-kpis">
        ${kpi('Oprettelse', `${kr(c.costs)} kr`, 'omkostninger, lagt oven i det nye lån')}
        ${kpi(`Besparelse pr. måned ${first.year}`, `${kr(first.current.perMonth - first.next.perMonth)} kr`, `efter skat: ${kr(first.next.perMonth)} mod ${kr(first.current.perMonth)} kr`)}
        ${kpi('Break-even', c.breakEvenMonths != null ? `${c.breakEvenMonths} mdr.` : 'Aldrig', c.breakEvenMonths != null ? `efter skiftet ${esc(daDate(offer.established))}` : 'omkostningerne tjenes ikke hjem')}
      </div>
      ${monthlyChart(c)}
      ${gainChart(c)}
      <p class="mg-status-note">Gevinst = sparet ydelse efter skat indtil da + forskellen i restgæld. Den starter under 0, fordi omkostningerne lægges oven i det nye lån, og er ved udløb ${kr(last.gain)} kr, når begge lån er betalt ud.</p>
      <details class="tx-detail">
        <summary>Omkostninger ved at skifte (${kr(c.costs)} kr)</summary>
        <div class="table-wrap"><table class="tx-table mg-table"><tbody>
          ${offer.costs.map((x) => `<tr><td>${esc(x.label)}</td><td class="num">${kr(x.amount)}</td></tr>`).join('')}
          <tr class="mg-housing-total"><td>I alt</td><td class="num">${kr(c.costs)}</td></tr>
        </tbody></table></div>
        <p class="card-subtitle">Indfrielse af det nuværende lån: restgæld ${kr(offer.payoff.balance)} kr til kurs 100, plus renter ${esc(daDate(offer.payoff.from))}–${esc(daDate(offer.payoff.to))} på ${kr(offer.payoff.interest)} kr (delydelse, betales kontant og er med i ${c.startYear} ovenfor). Nyt lån ${kr(offer.principal)} kr, provenu ${kr(offer.provenu)} kr.</p>
      </details>
      <details class="tx-detail">
        <summary>År for år</summary>
        <div class="table-wrap"><table class="tx-table mg-table"><thead><tr><td>År</td><td class="num">Nuv. /md</td><td class="num">Nyt /md</td><td class="num">Forskel</td><td class="num">Gevinst</td></tr></thead><tbody>${yearRows}</tbody></table></div>
        <p class="card-subtitle">Kr pr. måned efter skat. Gevinst ultimo året.</p>
      </details>
    </section>`;
}

// The loan's yearly rente and bidrag on a date, in %.
function rateNow(loan, date) {
  const r = [...(loan.rates || [])].filter((x) => String(x.from) <= date).sort((a, b) => String(a.from).localeCompare(String(b.from))).at(-1);
  return { rate: r ? Number(r.annualPct) : 0, contribution: r ? Number(r.contributionPct || 0) : 0 };
}
