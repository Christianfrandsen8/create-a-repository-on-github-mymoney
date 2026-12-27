// The Qube fund's pictures, shared by Investments → Plan and Investments → Qube (Janne, 2026-12-27: more
// visual, little text). Pure functions returning HTML; every figure drawn is also written beside its mark.

import { FUND_CLASSES } from './employeeFund.js';

const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
export const whole = (v) => Math.abs(Math.round(Number(v) || 0)).toLocaleString('en-US');
export const signed = (v) => `${Math.round(v) > 0 ? '+' : Math.round(v) < 0 ? '−' : ''}${whole(v)}`;
export const signedPct = (v) => `${v > 0 ? '+' : v < 0 ? '−' : ''}${Math.abs(v).toFixed(Number.isInteger(v) ? 0 : 1)}%`;
const shortDay = (iso) => new Date(`${iso}T12:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });

/** One colour per share class, in FUND_CLASSES order: muted on purpose (Janne, 2026-12-27), told apart by light
 * and dark as well as hue, so neighbours in the ring stay apart for the colour blind too. */
const CLASS_COLORS = ['#6283b5', '#8cc3b0', '#c97f68', '#8f7dbd', '#dab86e'];
export const classColor = (id) => CLASS_COLORS[FUND_CLASSES.findIndex((c) => c.id === id)] || '#8f7f72';

/** Days left to the next deadline, and the three days on a line: documents, dollars, trade date. */
export function deadlineHero(date, today, usd) {
  const steps = [
    { day: date.documents, label: 'Papers' },
    { day: date.money, label: 'USD at Citco' },
    { day: date.trade, label: 'In the fund' },
  ];
  const at = steps.findIndex((s) => s.day >= today);
  const days = Math.round((Date.parse(steps[at].day) - Date.parse(today)) / 86400000);
  return `<div class="qf-hero">
      <div class="qf-hero-top"><div><strong class="qf-big">$${whole(usd)}</strong></div><div class="qf-days"><strong>${days}</strong><span>${days === 1 ? 'day' : 'days'} to<br>${esc(steps[at].label)}</span></div></div>
      <ol class="qf-line">${steps.map((s, i) => `<li class="${i < at ? 'done' : i === at ? 'next' : ''}"><i></i><strong>${esc(shortDay(s.day))}</strong><span>${esc(s.label)}</span></li>`).join('')}</ol>
    </div>`;
}

/** A ring of the share classes, `items` = [{ id, label, value, note }], with the total in the middle. */
export function classRing(items, { total, unit }) {
  const all = items.reduce((t, x) => t + Math.max(0, x.value), 0) || 1;
  const R = 42;
  const C = 2 * Math.PI * R;
  let from = 0;
  const arcs = items
    .map((x) => {
      const len = (Math.max(0, x.value) / all) * C;
      const arc = `<circle cx="60" cy="60" r="${R}" fill="none" stroke="${classColor(x.id)}" stroke-width="17" stroke-dasharray="${Math.max(0, len - 2).toFixed(2)} ${C.toFixed(2)}" stroke-dashoffset="${(-from).toFixed(2)}" transform="rotate(-90 60 60)"><title>${esc(x.label)}: ${whole(x.value)} ${esc(unit)}</title></circle>`;
      from += len;
      return arc;
    })
    .join('');
  return `<div class="qf-ring">
      <svg viewBox="0 0 120 120" width="150" height="150" role="img" aria-label="${esc(items.map((x) => `${x.label} ${whole(x.value)} ${unit}`).join(', '))}">${arcs}
        <text x="60" y="61" text-anchor="middle" class="qf-ring-num">${esc(total)}</text><text x="60" y="73" text-anchor="middle" class="qf-ring-unit">${esc(unit)}</text></svg>
      <ul>${items.map((x) => `<li><i style="background:${classColor(x.id)}"></i><span>${esc(x.label)}</span><strong>${x.note}</strong></li>`).join('')}</ul>
    </div>`;
}

/** One bar cut into its parts, `parts` = [{ label, value, color }], each named with its kr under it. */
export function partsBar(parts) {
  const shown = parts.filter((p) => p.value >= 1);
  return `<div class="qf-parts">
      <div class="qf-parts-bar">${shown.map((p) => `<i style="flex:${p.value} 0 0;background:${p.color}" title="${esc(p.label)} ${whole(p.value)}"></i>`).join('')}</div>
      <ul>${shown.map((p) => `<li><i style="background:${p.color}"></i><span>${esc(p.label)}</span><strong>${whole(p.value)}</strong></li>`).join('')}</ul>
    </div>`;
}

/** Janne and Christian side by side, `kr` = { Janne, Christian }. */
export function halves(kr, label) {
  return `<div class="qf-halves">${['Janne', 'Christian']
    .map((p) => `<div class="qf-half"><i class="qf-face qf-face-${p.toLowerCase()}">${p[0]}</i><span>${p} · ${esc(label)}</span><strong>${kr[p] < 0 ? '−' : ''}${whole(kr[p])}</strong></div>`)
    .join('')}</div>`;
}

/** Bars left and right of zero, `rows` = [{ label, value, text, color }]: gains right, losses left. */
export function zeroBars(rows) {
  const max = Math.max(1e-9, ...rows.map((r) => Math.abs(r.value)));
  return `<ul class="qf-zero">${rows
    .map((r) => {
      const w = ((Math.abs(r.value) / max) * 50).toFixed(1);
      return `<li><span>${r.color ? `<i style="background:${r.color}"></i>` : ''}${esc(r.label)}</span><b><i class="${r.value < 0 ? 'neg' : 'pos'}" style="width:${w}%"></i></b><strong class="${r.value < 0 ? 'neg' : r.value > 0 ? 'pos' : ''}">${esc(r.text)}</strong></li>`;
    })
    .join('')}</ul>`;
}

/**
 * The return per quarter: a column per quarter up or down from zero for the whole fund, and under each its share
 * classes as tinted figures. `quarters` = qubeQuarters rows, `classes` = [{ id, label }], `max` = the largest move
 * in % that fills a column (the same for every block, so they compare).
 */
export function quarterGrid(quarters, classes, max) {
  const waiting = quarters.some((q) => q.returnPct === null);
  const up = Math.max(0, ...quarters.map((q) => q.returnPct));
  const down = Math.max(0, ...quarters.map((q) => -q.returnPct));
  const H = 84;
  const px = (v) => Math.max(2, Math.round((Math.abs(v) / (max || 1)) * H));
  const sign = (v) => (v < 0 ? 'neg' : 'pos');
  const tone = (v) => Math.round(18 + 52 * Math.min(1, Math.abs(v) / (max || 1)));
  const upPx = Math.max(up ? px(up) + 22 : 0, waiting ? 56 : 0);
  const bar = (q) => {
    const v = q.returnPct;
    if (v === null) return `<td><div class="qf-col" style="grid-template-rows:${upPx}px ${down ? px(down) + 22 : 0}px"><span><i class="wait"></i></span><span></span></div></td>`;
    const text = `<strong class="${v ? sign(v) : ''}">${signedPct(v)}</strong>`;
    return `<td><div class="qf-col" style="grid-template-rows:${upPx}px ${down ? px(down) + 22 : 0}px"><span>${v >= 0 ? `${text}<i class="pos" style="height:${px(v)}px"></i>` : ''}</span><span>${v < 0 ? `<i class="neg" style="height:${px(v)}px"></i>${text}` : ''}</span></div></td>`;
  };
  const cell = (v) => (v === null || v === undefined ? '<td><b>–</b></td>' : `<td><b class="${sign(v)}" style="--tone:${tone(v)}%">${signedPct(v)}</b></td>`);
  return `<table class="qf-quarters">
      <tbody>
        <tr><th scope="row">All</th>${quarters.map(bar).join('')}</tr>
        <tr class="qf-quarters-head"><td></td>${quarters.map((q) => `<th scope="col">${esc(q.label)}<small>${esc(q.year)}</small></th>`).join('')}</tr>
        ${classes.map((c) => `<tr><th scope="row"><i style="background:${classColor(c.id)}"></i>${esc(c.label)}</th>${quarters.map((q) => cell(q.classes[c.id])).join('')}</tr>`).join('')}
      </tbody>
    </table>`;
}

/** Value (filled) against what was paid in (dashed), `points` = [{ date, value, paid }]; for the dark hero. */
export function valueArea(points) {
  if (points.length < 2) return '';
  const W = 320;
  const H = 96;
  const t = (p) => Date.parse(p.date);
  const span = t(points[points.length - 1]) - t(points[0]) || 1;
  const all = points.flatMap((p) => [p.value, p.paid]);
  const hi = Math.max(...all);
  // Not from 0: the change is the point, and both lines are named with their figures.
  const lo = Math.min(...all) - (hi - Math.min(...all) || hi || 1) * 0.35;
  const x = (p) => 4 + ((t(p) - t(points[0])) / span) * (W - 10);
  const y = (v) => 6 + (1 - (v - lo) / (hi - lo || 1)) * (H - 12);
  const path = (key) => points.map((p, i) => `${i ? 'L' : 'M'}${x(p).toFixed(1)},${y(p[key]).toFixed(1)}`).join(' ');
  // What was paid in is a step: it only changes on the day of a purchase.
  const paid = points.map((p, i) => (i ? `H${x(p).toFixed(1)}V${y(p.paid).toFixed(1)}` : `M${x(p).toFixed(1)},${y(p.paid).toFixed(1)}`)).join('');
  const last = points[points.length - 1];
  return `<svg viewBox="0 0 ${W} ${H}" class="qf-area" role="img" aria-label="Value ${whole(last.value)} DKK, paid in ${whole(last.paid)} DKK">
      <path d="${path('value')} L${x(last).toFixed(1)},${H} L4,${H} Z" class="qf-area-fill" /><path d="${paid}" class="qf-area-paid" /><path d="${path('value')}" class="qf-area-line" />
      ${points.map((p) => `<circle cx="${x(p).toFixed(1)}" cy="${y(p.value).toFixed(1)}" r="${p === last ? 4 : 2.5}" class="qf-area-dot"><title>${esc(shortDay(p.date))}: ${whole(p.value)} DKK, paid in ${whole(p.paid)}</title></circle>`).join('')}
    </svg>
    <div class="qf-area-axis"><span>${esc(shortDay(points[0].date))}</span><span>— value &nbsp;┄ paid in</span><span>${esc(shortDay(last.date))}</span></div>`;
}
