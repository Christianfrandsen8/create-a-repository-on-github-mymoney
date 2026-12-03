import { formatCurrency, formatPercent } from './calculations.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render Nordnet-style performance area chart with right-aligned Y-axis,
 * cost-basis reference line, and interactive hover crosshair.
 */
export function renderPerformanceChart(container, series, currency) {
  if (!container) return;
  if (!series || series.length === 0 || series[series.length - 1].value <= 0) {
    container.innerHTML = `
      <div class="chart-empty">
        <p>Add investments to visualize your household portfolio performance.</p>
      </div>`;
    return;
  }

  const width = 760;
  const height = 250;
  const pad = { top: 18, right: 76, bottom: 28, left: 12 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const allVals = series.flatMap((d) => [d.value, d.costBasis]);
  let minVal = Math.min(...allVals);
  let maxVal = Math.max(...allVals);
  if (minVal === maxVal) {
    minVal = Math.max(0, minVal * 0.9);
    maxVal = maxVal * 1.1 || 100;
  }
  const margin = (maxVal - minVal) * 0.12;
  minVal = Math.max(0, minVal - margin);
  maxVal = maxVal + margin;
  const span = maxVal - minVal || 1;

  const xAt = (idx) => pad.left + (idx / Math.max(1, series.length - 1)) * plotW;
  const yAt = (val) => pad.top + (1 - (val - minVal) / span) * plotH;

  const valuePoints = series.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.value).toFixed(1)}`);
  const costPoints = series.map((d, i) => `${xAt(i).toFixed(1)},${yAt(d.costBasis).toFixed(1)}`);

  const areaPath = `M ${valuePoints[0]} L ${valuePoints.slice(1).join(' L ')} L ${xAt(
    series.length - 1
  ).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(
    1
  )} Z`;

  const gridTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= gridTicks; i += 1) {
    const frac = i / gridTicks;
    const val = maxVal - frac * span;
    const y = pad.top + frac * plotH;
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(
        1
      )}" class="chart-grid-line" />
      <text x="${width - pad.right + 8}" y="${(y + 4).toFixed(1)}" class="chart-axis-text">${escapeHtml(
        formatCurrency(val, currency, { compact: true })
      )}</text>
    `;
  }

  const labelStep = Math.max(1, Math.floor((series.length - 1) / 5));
  let xLabelsSvg = '';
  for (let i = 0; i < series.length; i += labelStep) {
    xLabelsSvg += `<text x="${xAt(i).toFixed(1)}" y="${height - 6}" text-anchor="middle" class="chart-axis-text">${escapeHtml(
      series[i].label
    )}</text>`;
  }
  if ((series.length - 1) % labelStep !== 0) {
    const lastIdx = series.length - 1;
    xLabelsSvg += `<text x="${xAt(lastIdx).toFixed(1)}" y="${height - 6}" text-anchor="end" class="chart-axis-text">${escapeHtml(
      series[lastIdx].label
    )}</text>`;
  }

  const startVal = series[0].value;
  const endVal = series[series.length - 1].value;
  const isPositive = endVal >= startVal;
  const strokeColor = isPositive ? '#00A9E0' : '#DC2626';

  container.innerHTML = `
    <div class="svg-chart-wrap" data-chart="performance">
      <svg viewBox="0 0 ${width} ${height}" class="performance-svg" preserveAspectRatio="none" aria-label="Portfolio performance chart">
        <defs>
          <linearGradient id="perfGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${xLabelsSvg}
        <path d="${areaPath}" fill="url(#perfGrad)" />
        <polyline points="${costPoints.join(' ')}" fill="none" stroke="#94A3B8" stroke-width="1.6" stroke-dasharray="4 4" />
        <polyline points="${valuePoints.join(' ')}" fill="none" stroke="${strokeColor}" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round" />
        <line class="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" style="display:none;" />
        <circle class="chart-dot" cx="0" cy="0" r="4.5" fill="${strokeColor}" stroke="#FFFFFF" stroke-width="2" style="display:none;" />
        <rect class="chart-hover-zone" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    </div>
  `;

  const wrap = container.querySelector('.svg-chart-wrap');
  const svg = wrap.querySelector('svg');
  const hoverZone = wrap.querySelector('.chart-hover-zone');
  const crosshair = wrap.querySelector('.chart-crosshair');
  const dot = wrap.querySelector('.chart-dot');
  const tooltip = wrap.querySelector('.chart-tooltip');

  const updateAtClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const ratio = (clampedX - pad.left) / plotW;
    const idx = Math.max(0, Math.min(series.length - 1, Math.round(ratio * (series.length - 1))));
    const pt = series[idx];
    const cx = xAt(idx);
    const cy = yAt(pt.value);
    const gain = pt.value - pt.costBasis;
    const gainPct = pt.costBasis > 0 ? (gain / pt.costBasis) * 100 : 0;

    crosshair.setAttribute('x1', cx.toFixed(1));
    crosshair.setAttribute('x2', cx.toFixed(1));
    crosshair.style.display = 'block';

    dot.setAttribute('cx', cx.toFixed(1));
    dot.setAttribute('cy', cy.toFixed(1));
    dot.style.display = 'block';

    tooltip.innerHTML = `
      <div class="tt-date">${escapeHtml(pt.dateISO || pt.label)}</div>
      <div class="tt-row"><span>Portfolio</span><strong>${escapeHtml(formatCurrency(pt.value, currency))}</strong></div>
      <div class="tt-row"><span>Invested</span><span>${escapeHtml(formatCurrency(pt.costBasis, currency))}</span></div>
      <div class="tt-row ${gain >= 0 ? 'pos' : 'neg'}"><span>Return</span><span>${escapeHtml(
        formatCurrency(gain, currency, { showSign: true })
      )} (${escapeHtml(formatPercent(gainPct))})</span></div>
    `;
    tooltip.style.display = 'block';
    const pctLeft = (cx / width) * 100;
    tooltip.style.left = pctLeft > 65 ? `${pctLeft - 24}%` : `${pctLeft + 2}%`;
  };

  hoverZone.addEventListener('mousemove', (e) => updateAtClientX(e.clientX));
  hoverZone.addEventListener('touchmove', (e) => {
    if (e.touches[0]) updateAtClientX(e.touches[0].clientX);
  }, { passive: true });
  hoverZone.addEventListener('mouseleave', () => {
    crosshair.style.display = 'none';
    dot.style.display = 'none';
    tooltip.style.display = 'none';
  });
}

function formatAxisPrice(val) {
  if (!Number.isFinite(val)) return '0';
  if (val >= 10000) return Math.round(val).toLocaleString('en-US');
  if (val >= 100) return val.toFixed(0);
  if (val >= 10) return val.toFixed(1);
  if (val >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

/**
 * Render Nordnet mobile/detail style instrument price chart with right-aligned
 * Y-axis numbers, clean teal/crimson area curve, optional benchmark comparison,
 * and interactive hover/touch crosshair inspection.
 */
export function renderInstrumentChart(
  container,
  points,
  currency,
  { areaFill = true, showGrid = true, compareSeries = null, compareLabel = 'S&P 500' } = {}
) {
  if (!container) return;
  if (!Array.isArray(points) || points.length < 2) {
    container.innerHTML = `<div class="chart-empty"><p>No price history available for this timeframe.</p></div>`;
    return;
  }

  const width = 760;
  const height = 285;
  const pad = { top: 18, right: 64, bottom: 30, left: 10 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const isCompareMode = Array.isArray(compareSeries) && compareSeries.length >= 2;
  const baseStart = points[0].price || 1;
  const compareStart = isCompareMode ? compareSeries[0].price || 1 : 1;

  const primaryValues = isCompareMode
    ? points.map((p) => ((p.price - baseStart) / baseStart) * 100)
    : points.map((p) => p.price);

  const compareValues = isCompareMode
    ? points.map((_, idx) => {
        const cIdx = Math.min(
          compareSeries.length - 1,
          Math.round((idx / Math.max(1, points.length - 1)) * (compareSeries.length - 1))
        );
        return ((compareSeries[cIdx].price - compareStart) / compareStart) * 100;
      })
    : [];

  const allVals = isCompareMode ? [...primaryValues, ...compareValues] : primaryValues;
  let minVal = Math.min(...allVals);
  let maxVal = Math.max(...allVals);
  if (minVal === maxVal) {
    minVal = minVal * 0.95;
    maxVal = maxVal * 1.05 || 10;
  }
  const margin = (maxVal - minVal) * 0.1;
  minVal = isCompareMode ? minVal - margin : Math.max(0, minVal - margin);
  maxVal = maxVal + margin;
  const span = maxVal - minVal || 1;

  const xAt = (idx) => pad.left + (idx / Math.max(1, points.length - 1)) * plotW;
  const yAt = (val) => pad.top + (1 - (val - minVal) / span) * plotH;

  const coords = primaryValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  const areaPath = `M ${coords[0]} L ${coords.slice(1).join(' L ')} L ${xAt(
    points.length - 1
  ).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(
    1
  )} Z`;

  const compareCoords = isCompareMode
    ? compareValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
    : [];

  const gridTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= gridTicks; i += 1) {
    const frac = i / gridTicks;
    const val = maxVal - frac * span;
    const y = pad.top + frac * plotH;
    const labelText = isCompareMode ? `${val >= 0 ? '+' : ''}${val.toFixed(1)}%` : formatAxisPrice(val);
    gridSvg += `
      ${
        showGrid
          ? `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(
              1
            )}" class="chart-grid-line" />`
          : ''
      }
      <text x="${width - pad.right + 8}" y="${(y + 4).toFixed(1)}" class="chart-axis-text">${escapeHtml(
        labelText
      )}</text>
    `;
  }

  // Deduplicated clean X-axis labels (e.g. 2022, 2023, 2024, 2025, 2026)
  const labelSlots = 5;
  const seenLabels = new Set();
  let xLabelsSvg = '';
  for (let s = 0; s < labelSlots; s += 1) {
    const idx = Math.round((s / (labelSlots - 1)) * (points.length - 1));
    const lbl = points[idx].label;
    if (seenLabels.has(lbl) && s < labelSlots - 1) continue;
    seenLabels.add(lbl);
    const anchor = s === 0 ? 'start' : s === labelSlots - 1 ? 'end' : 'middle';
    xLabelsSvg += `<text x="${xAt(idx).toFixed(1)}" y="${height - 6}" text-anchor="${anchor}" class="chart-axis-text">${escapeHtml(
      lbl
    )}</text>`;
  }

  const startPrice = points[0].price;
  const endPrice = points[points.length - 1].price;
  const isUp = endPrice >= startPrice;
  const strokeColor = isUp ? '#0095C8' : '#C92A54';
  const gradId = `instGrad-${Math.random().toString(36).slice(2, 7)}`;

  container.innerHTML = `
    <div class="svg-chart-wrap" data-chart="instrument">
      <svg viewBox="0 0 ${width} ${height}" class="instrument-svg" preserveAspectRatio="none" aria-label="Instrument price history chart">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${xLabelsSvg}
        ${areaFill && !isCompareMode ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ''}
        ${
          isCompareMode
            ? `<polyline points="${compareCoords.join(' ')}" fill="none" stroke="#94A3B8" stroke-width="1.8" stroke-dasharray="4 3" />`
            : ''
        }
        <polyline points="${coords.join(' ')}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
        <line class="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" style="display:none;" />
        <circle class="chart-dot" cx="0" cy="0" r="4.5" fill="${strokeColor}" stroke="#FFFFFF" stroke-width="2" style="display:none;" />
        <rect class="chart-hover-zone" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    </div>
  `;

  const wrap = container.querySelector('.svg-chart-wrap');
  const svg = wrap.querySelector('svg');
  const hoverZone = wrap.querySelector('.chart-hover-zone');
  const crosshair = wrap.querySelector('.chart-crosshair');
  const dot = wrap.querySelector('.chart-dot');
  const tooltip = wrap.querySelector('.chart-tooltip');

  const updateAtClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const ratio = (clampedX - pad.left) / plotW;
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    const pt = points[idx];
    const cx = xAt(idx);
    const cy = yAt(primaryValues[idx]);
    const periodPct = startPrice > 0 ? ((pt.price - startPrice) / startPrice) * 100 : 0;
    const cls = periodPct >= 0 ? 'pos' : 'neg';

    crosshair.setAttribute('x1', cx.toFixed(1));
    crosshair.setAttribute('x2', cx.toFixed(1));
    crosshair.style.display = 'block';
    dot.setAttribute('cx', cx.toFixed(1));
    dot.setAttribute('cy', cy.toFixed(1));
    dot.style.display = 'block';

    tooltip.innerHTML = `
      <div class="tt-date">${escapeHtml(pt.dateISO || pt.label)}</div>
      <div class="tt-row"><span>Price</span><strong>${escapeHtml(formatAxisPrice(pt.price))} ${escapeHtml(currency)}</strong></div>
      <div class="tt-row ${cls}"><span>Period change</span><span>${escapeHtml(formatPercent(periodPct))}</span></div>
      ${
        isCompareMode
          ? `<div class="tt-row"><span>${escapeHtml(compareLabel)}</span><span>${
              compareValues[idx] >= 0 ? '+' : ''
            }${compareValues[idx].toFixed(2)}%</span></div>`
          : ''
      }
    `;
    tooltip.style.display = 'block';
    const pctLeft = (cx / width) * 100;
    tooltip.style.left = pctLeft > 64 ? `${pctLeft - 24}%` : `${pctLeft + 2}%`;
  };

  hoverZone.addEventListener('mousemove', (e) => updateAtClientX(e.clientX));
  hoverZone.addEventListener('touchmove', (e) => {
    if (e.touches[0]) updateAtClientX(e.touches[0].clientX);
  }, { passive: true });
  hoverZone.addEventListener('mouseleave', () => {
    crosshair.style.display = 'none';
    dot.style.display = 'none';
    tooltip.style.display = 'none';
  });
}

/**
 * Render a clean SVG donut chart with legend.
 */
export function renderDonutChart(container, buckets, currency, emptyText = 'No holdings to display') {
  if (!container) return;
  const total = buckets.reduce((sum, b) => sum + b.value, 0);

  if (!buckets.length || total <= 0) {
    container.innerHTML = `<div class="chart-empty"><p>${escapeHtml(emptyText)}</p></div>`;
    return;
  }

  const size = 160;
  const cx = size / 2;
  const cy = size / 2;
  const r = 56;
  const strokeW = 22;
  const circumference = 2 * Math.PI * r;

  let offset = 0;
  const segmentsSvg = buckets
    .map((b, idx) => {
      const frac = b.value / total;
      const dash = frac * circumference;
      const gap = Math.max(0, circumference - dash);
      const seg = `<circle
        cx="${cx}" cy="${cy}" r="${r}"
        fill="transparent"
        stroke="${b.color}"
        stroke-width="${strokeW}"
        stroke-dasharray="${dash.toFixed(2)} ${gap.toFixed(2)}"
        stroke-dashoffset="${(-offset).toFixed(2)}"
        class="donut-seg"
        data-idx="${idx}"
      />`;
      offset += dash;
      return seg;
    })
    .join('');

  const legendHtml = buckets
    .slice(0, 7)
    .map(
      (b) => `
      <div class="donut-legend-row">
        <div class="donut-legend-left">
          <span class="legend-dot" style="background:${b.color}"></span>
          <span class="legend-label">${escapeHtml(b.label)}</span>
        </div>
        <div class="donut-legend-right">
          <span class="legend-pct">${b.sharePct.toFixed(1)}%</span>
          <span class="legend-val">${escapeHtml(formatCurrency(b.value, currency, { compact: true }))}</span>
        </div>
      </div>`
    )
    .join('');

  container.innerHTML = `
    <div class="donut-layout">
      <div class="donut-svg-wrap">
        <svg viewBox="0 0 ${size} ${size}" class="donut-svg" aria-label="Allocation breakdown">
          <g transform="rotate(-90 ${cx} ${cy})">
            ${segmentsSvg}
          </g>
        </svg>
        <div class="donut-center">
          <span class="donut-center-label">Total</span>
          <strong class="donut-center-val">${escapeHtml(formatCurrency(total, currency, { compact: true }))}</strong>
        </div>
      </div>
      <div class="donut-legend">
        ${legendHtml}
      </div>
    </div>
  `;
}

/**
 * Render compound wealth projection chart for the Investment Schedule view.
 */
export function renderProjectionChart(container, projection, currency) {
  if (!container || !projection || !projection.points.length) return;

  const points = projection.points;
  const width = 720;
  const height = 230;
  const pad = { top: 16, right: 78, bottom: 28, left: 14 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const maxVal = Math.max(...points.map((p) => p.totalValue), 100) * 1.08;
  const minVal = 0;
  const span = maxVal - minVal;

  const xAt = (i) => pad.left + (i / Math.max(1, points.length - 1)) * plotW;
  const yAt = (v) => pad.top + (1 - (v - minVal) / span) * plotH;

  const totalPts = points.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.totalValue).toFixed(1)}`);
  const contribPts = points.map((p, i) => `${xAt(i).toFixed(1)},${yAt(p.contributed).toFixed(1)}`);

  const totalArea = `M ${totalPts[0]} L ${totalPts.slice(1).join(' L ')} L ${xAt(
    points.length - 1
  ).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(
    1
  )} Z`;

  const contribArea = `M ${contribPts[0]} L ${contribPts.slice(1).join(' L ')} L ${xAt(
    points.length - 1
  ).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(
    1
  )} Z`;

  let gridSvg = '';
  for (let i = 0; i <= 4; i += 1) {
    const frac = i / 4;
    const y = pad.top + frac * plotH;
    const val = maxVal - frac * span;
    gridSvg += `
      <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(
        1
      )}" class="chart-grid-line" />
      <text x="${width - pad.right + 8}" y="${(y + 4).toFixed(1)}" class="chart-axis-text">${escapeHtml(
        formatCurrency(val, currency, { compact: true })
      )}</text>
    `;
  }

  const labelStep = Math.max(1, Math.floor((points.length - 1) / 5));
  let xLabelsSvg = '';
  for (let i = 0; i < points.length; i += labelStep) {
    xLabelsSvg += `<text x="${xAt(i).toFixed(1)}" y="${height - 6}" text-anchor="middle" class="chart-axis-text">${escapeHtml(
      points[i].label
    )}</text>`;
  }
  if ((points.length - 1) % labelStep !== 0) {
    const last = points.length - 1;
    xLabelsSvg += `<text x="${xAt(last).toFixed(1)}" y="${height - 6}" text-anchor="end" class="chart-axis-text">${escapeHtml(
      points[last].label
    )}</text>`;
  }

  container.innerHTML = `
    <div class="svg-chart-wrap" data-chart="projection">
      <svg viewBox="0 0 ${width} ${height}" class="performance-svg" preserveAspectRatio="none" aria-label="Projected wealth chart">
        <defs>
          <linearGradient id="projGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#00A9E0" stop-opacity="0.28" />
            <stop offset="100%" stop-color="#00A9E0" stop-opacity="0.03" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${xLabelsSvg}
        <path d="${totalArea}" fill="url(#projGrad)" />
        <path d="${contribArea}" fill="#E2E8F0" fill-opacity="0.55" />
        <polyline points="${contribPts.join(' ')}" fill="none" stroke="#64748B" stroke-width="1.8" stroke-dasharray="4 4" />
        <polyline points="${totalPts.join(' ')}" fill="none" stroke="#00A9E0" stroke-width="2.5" stroke-linejoin="round" />
        <line class="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" style="display:none;" />
        <circle class="chart-dot" cx="0" cy="0" r="4.5" fill="#00A9E0" stroke="#FFFFFF" stroke-width="2" style="display:none;" />
        <rect class="chart-hover-zone" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    </div>
  `;

  const wrap = container.querySelector('.svg-chart-wrap');
  const svg = wrap.querySelector('svg');
  const hoverZone = wrap.querySelector('.chart-hover-zone');
  const crosshair = wrap.querySelector('.chart-crosshair');
  const dot = wrap.querySelector('.chart-dot');
  const tooltip = wrap.querySelector('.chart-tooltip');

  hoverZone.addEventListener('mousemove', (e) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((e.clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const ratio = (clampedX - pad.left) / plotW;
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    const pt = points[idx];
    const cx = xAt(idx);
    const cy = yAt(pt.totalValue);

    crosshair.setAttribute('x1', cx.toFixed(1));
    crosshair.setAttribute('x2', cx.toFixed(1));
    crosshair.style.display = 'block';
    dot.setAttribute('cx', cx.toFixed(1));
    dot.setAttribute('cy', cy.toFixed(1));
    dot.style.display = 'block';

    tooltip.innerHTML = `
      <div class="tt-date">${pt.year === 0 ? 'Today' : `Year ${pt.year}`}</div>
      <div class="tt-row"><span>Projected Value</span><strong>${escapeHtml(formatCurrency(pt.totalValue, currency))}</strong></div>
      <div class="tt-row"><span>Contributed</span><span>${escapeHtml(formatCurrency(pt.contributed, currency))}</span></div>
      <div class="tt-row pos"><span>Compounding</span><span>+${escapeHtml(formatCurrency(pt.growth, currency))}</span></div>
    `;
    tooltip.style.display = 'block';
    const pctLeft = (cx / width) * 100;
    tooltip.style.left = pctLeft > 65 ? `${pctLeft - 24}%` : `${pctLeft + 2}%`;
  });

  hoverZone.addEventListener('mouseleave', () => {
    crosshair.style.display = 'none';
    dot.style.display = 'none';
    tooltip.style.display = 'none';
  });
}

function formatAxisPrice(val) {
  if (!Number.isFinite(val)) return '0';
  if (val >= 10000) return Math.round(val).toLocaleString('en-US');
  if (val >= 100) return val.toFixed(0);
  if (val >= 10) return val.toFixed(1);
  if (val >= 1) return val.toFixed(2);
  return val.toFixed(4);
}

/**
 * Render Nordnet mobile/detail style instrument price chart with right-aligned
 * Y-axis numbers, clean teal/crimson area curve, optional benchmark comparison,
 * and interactive hover/touch crosshair inspection.
 */
export function renderInstrumentChart(
  container,
  points,
  currency,
  { areaFill = true, showGrid = true, compareSeries = null, compareLabel = 'S&P 500' } = {}
) {
  if (!container) return;
  if (!Array.isArray(points) || points.length < 2) {
    container.innerHTML = `<div class="chart-empty"><p>No price history available for this timeframe.</p></div>`;
    return;
  }

  const width = 760;
  const height = 285;
  const pad = { top: 18, right: 64, bottom: 30, left: 10 };
  const plotW = width - pad.left - pad.right;
  const plotH = height - pad.top - pad.bottom;

  const isCompareMode = Array.isArray(compareSeries) && compareSeries.length >= 2;
  const baseStart = points[0].price || 1;
  const compareStart = isCompareMode ? compareSeries[0].price || 1 : 1;

  const primaryValues = isCompareMode
    ? points.map((p) => ((p.price - baseStart) / baseStart) * 100)
    : points.map((p) => p.price);

  const compareValues = isCompareMode
    ? points.map((_, idx) => {
        const cIdx = Math.min(
          compareSeries.length - 1,
          Math.round((idx / Math.max(1, points.length - 1)) * (compareSeries.length - 1))
        );
        return ((compareSeries[cIdx].price - compareStart) / compareStart) * 100;
      })
    : [];

  const allVals = isCompareMode ? [...primaryValues, ...compareValues] : primaryValues;
  let minVal = Math.min(...allVals);
  let maxVal = Math.max(...allVals);
  if (minVal === maxVal) {
    minVal = minVal * 0.95;
    maxVal = maxVal * 1.05 || 10;
  }
  const margin = (maxVal - minVal) * 0.1;
  minVal = isCompareMode ? minVal - margin : Math.max(0, minVal - margin);
  maxVal = maxVal + margin;
  const span = maxVal - minVal || 1;

  const xAt = (idx) => pad.left + (idx / Math.max(1, points.length - 1)) * plotW;
  const yAt = (val) => pad.top + (1 - (val - minVal) / span) * plotH;

  const coords = primaryValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`);
  const areaPath = `M ${coords[0]} L ${coords.slice(1).join(' L ')} L ${xAt(
    points.length - 1
  ).toFixed(1)},${(pad.top + plotH).toFixed(1)} L ${xAt(0).toFixed(1)},${(pad.top + plotH).toFixed(
    1
  )} Z`;

  const compareCoords = isCompareMode
    ? compareValues.map((v, i) => `${xAt(i).toFixed(1)},${yAt(v).toFixed(1)}`)
    : [];

  const gridTicks = 4;
  let gridSvg = '';
  for (let i = 0; i <= gridTicks; i += 1) {
    const frac = i / gridTicks;
    const val = maxVal - frac * span;
    const y = pad.top + frac * plotH;
    const labelText = isCompareMode ? `${val >= 0 ? '+' : ''}${val.toFixed(1)}%` : formatAxisPrice(val);
    gridSvg += `
      ${
        showGrid
          ? `<line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${width - pad.right}" y2="${y.toFixed(
              1
            )}" class="chart-grid-line" />`
          : ''
      }
      <text x="${width - pad.right + 8}" y="${(y + 4).toFixed(1)}" class="chart-axis-text">${escapeHtml(
        labelText
      )}</text>
    `;
  }

  // Deduplicated clean X-axis labels (e.g. 2022, 2023, 2024, 2025, 2026)
  const labelSlots = 5;
  const seenLabels = new Set();
  let xLabelsSvg = '';
  for (let s = 0; s < labelSlots; s += 1) {
    const idx = Math.round((s / (labelSlots - 1)) * (points.length - 1));
    const lbl = points[idx].label;
    if (seenLabels.has(lbl) && s < labelSlots - 1) continue;
    seenLabels.add(lbl);
    const anchor = s === 0 ? 'start' : s === labelSlots - 1 ? 'end' : 'middle';
    xLabelsSvg += `<text x="${xAt(idx).toFixed(1)}" y="${height - 6}" text-anchor="${anchor}" class="chart-axis-text">${escapeHtml(
      lbl
    )}</text>`;
  }

  const startPrice = points[0].price;
  const endPrice = points[points.length - 1].price;
  const isUp = endPrice >= startPrice;
  const strokeColor = isUp ? '#0095C8' : '#C92A54';
  const gradId = `instGrad-${Math.random().toString(36).slice(2, 7)}`;

  container.innerHTML = `
    <div class="svg-chart-wrap" data-chart="instrument">
      <svg viewBox="0 0 ${width} ${height}" class="instrument-svg" preserveAspectRatio="none" aria-label="Instrument price history chart">
        <defs>
          <linearGradient id="${gradId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${strokeColor}" stop-opacity="0.22" />
            <stop offset="100%" stop-color="${strokeColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridSvg}
        ${xLabelsSvg}
        ${areaFill && !isCompareMode ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ''}
        ${
          isCompareMode
            ? `<polyline points="${compareCoords.join(' ')}" fill="none" stroke="#94A3B8" stroke-width="1.8" stroke-dasharray="4 3" />`
            : ''
        }
        <polyline points="${coords.join(' ')}" fill="none" stroke="${strokeColor}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round" />
        <line class="chart-crosshair" x1="0" y1="${pad.top}" x2="0" y2="${pad.top + plotH}" style="display:none;" />
        <circle class="chart-dot" cx="0" cy="0" r="4.5" fill="${strokeColor}" stroke="#FFFFFF" stroke-width="2" style="display:none;" />
        <rect class="chart-hover-zone" x="${pad.left}" y="${pad.top}" width="${plotW}" height="${plotH}" fill="transparent" />
      </svg>
      <div class="chart-tooltip" style="display:none;"></div>
    </div>
  `;

  const wrap = container.querySelector('.svg-chart-wrap');
  const svg = wrap.querySelector('svg');
  const hoverZone = wrap.querySelector('.chart-hover-zone');
  const crosshair = wrap.querySelector('.chart-crosshair');
  const dot = wrap.querySelector('.chart-dot');
  const tooltip = wrap.querySelector('.chart-tooltip');

  const updateAtClientX = (clientX) => {
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return;
    const svgX = ((clientX - rect.left) / rect.width) * width;
    const clampedX = Math.max(pad.left, Math.min(pad.left + plotW, svgX));
    const ratio = (clampedX - pad.left) / plotW;
    const idx = Math.max(0, Math.min(points.length - 1, Math.round(ratio * (points.length - 1))));
    const pt = points[idx];
    const cx = xAt(idx);
    const cy = yAt(primaryValues[idx]);
    const periodPct = startPrice > 0 ? ((pt.price - startPrice) / startPrice) * 100 : 0;
    const cls = periodPct >= 0 ? 'pos' : 'neg';

    crosshair.setAttribute('x1', cx.toFixed(1));
    crosshair.setAttribute('x2', cx.toFixed(1));
    crosshair.style.display = 'block';
    dot.setAttribute('cx', cx.toFixed(1));
    dot.setAttribute('cy', cy.toFixed(1));
    dot.style.display = 'block';

    tooltip.innerHTML = `
      <div class="tt-date">${escapeHtml(pt.dateISO || pt.label)}</div>
      <div class="tt-row"><span>Price</span><strong>${escapeHtml(formatAxisPrice(pt.price))} ${escapeHtml(currency)}</strong></div>
      <div class="tt-row ${cls}"><span>Period change</span><span>${escapeHtml(formatPercent(periodPct))}</span></div>
      ${
        isCompareMode
          ? `<div class="tt-row"><span>${escapeHtml(compareLabel)}</span><span>${
              compareValues[idx] >= 0 ? '+' : ''
            }${compareValues[idx].toFixed(2)}%</span></div>`
          : ''
      }
    `;
    tooltip.style.display = 'block';
    const pctLeft = (cx / width) * 100;
    tooltip.style.left = pctLeft > 64 ? `${pctLeft - 24}%` : `${pctLeft + 2}%`;
  };

  hoverZone.addEventListener('mousemove', (e) => updateAtClientX(e.clientX));
  hoverZone.addEventListener('touchmove', (e) => {
    if (e.touches[0]) updateAtClientX(e.touches[0].clientX);
  }, { passive: true });
  hoverZone.addEventListener('mouseleave', () => {
    crosshair.style.display = 'none';
    dot.style.display = 'none';
    tooltip.style.display = 'none';
  });
}
