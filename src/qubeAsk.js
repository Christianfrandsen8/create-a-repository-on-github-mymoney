// "Qube or aktiesparekonto" on Investments → Qube (Janne, 2026-12-27): what the aktiesparekonto must return
// before tax to match more money in the fund, and both side by side for 100,000 DKK after a year, after tax.
// The aktiesparekonto: 17 % on lager. The fund: Christian's rate, on top of what is in it already.

import { fundTax } from './employeeFund.js';
import { ASK_TAX } from './investmentPlan.js';
import { signed, whole } from './qubeCharts.js';

const AMOUNT = 100000;
const MAX = 35; // %, both sliders
const pctText = (v) => `${v.toFixed(1).replace(/\.0$/, '')}%`;

/**
 * One year on `amount` more, kr after tax: { qube, ask, pct: the fund's tax rate, breakEven: the
 * aktiesparekonto's return before tax that gives the same }. `rates` = qubeRates(year), `inFund` = kr there already.
 */
export function qubeVsAsk({ qubePct, askPct, inFund = 0, amount = AMOUNT }, rates) {
  const gain = (amount * qubePct) / 100;
  const before = (inFund * qubePct) / 100;
  const tax = fundTax(before + gain, rates) - fundTax(before, rates);
  const qube = gain - tax;
  const keep = 1 - ASK_TAX / 100;
  return { qube, ask: ((amount * askPct) / 100) * keep, pct: gain ? (tax / gain) * 100 : rates.pct, breakEven: (qube / amount / keep) * 100 };
}

// Where the sliders stand: kept across a redraw, not saved.
const at = { qubePct: 20, askPct: 15 };

function result({ inFund, rates }) {
  const r = qubeVsAsk({ ...at, inFund }, rates);
  const diff = Math.round(r.qube) - Math.round(r.ask);
  const bar = (label, tax, v, cls) =>
    `<li><span>${label}<small>${pctText(tax)} tax</small></span><b><i class="${cls}" style="width:${((v / ((AMOUNT * MAX) / 100)) * 100).toFixed(1)}%"></i></b><strong>${signed(v)}</strong></li>`;
  return {
    even: pctText(r.breakEven),
    bars: `<ul class="qf-vs">${bar('Qube', r.pct, r.qube, 'qube')}${bar('ASK', ASK_TAX, r.ask, 'ask')}</ul>
      <p class="qf-owes qf-vs-win"><span>${diff ? `${diff > 0 ? 'Qube' : 'ASK'} gives more` : 'The same'}</span><strong>${diff ? `+${whole(diff)}` : '0'} DKK</strong></p>`,
  };
}

const slider = (key, label) => `<label class="qf-slide"><span>${label}</span><strong data-qube-ask-value="${key}">${pctText(at[key])}</strong>
        <input type="range" min="0" max="${MAX}" step="0.5" value="${at[key]}" data-qube-ask="${key}" /></label>`;

export function qubeAskCard(inFund, rates) {
  const r = result({ inFund, rates });
  return `<section class="card" id="qubeAsk" data-base="${JSON.stringify({ inFund, rates }).replace(/"/g, '&quot;')}">
      <h2 class="card-title">Qube or aktiesparekonto</h2>
      ${slider('qubePct', 'Qube returns')}
      <p class="qf-even"><span>Break-even on the ASK, before tax</span><strong data-qube-ask-even>${r.even}</strong></p>
      ${slider('askPct', 'ASK returns')}
      <p class="qf-unit">One year on 100,000 DKK, after tax</p>
      <div data-qube-ask-bars>${r.bars}</div>
    </section>`;
}

/** A slider moved (main.js): only the figures are drawn again, so the finger keeps its hold. */
export function moveQubeAsk(input) {
  const card = input.closest('#qubeAsk');
  at[input.dataset.qubeAsk] = Number(input.value);
  const r = result(JSON.parse(card.dataset.base));
  card.querySelector(`[data-qube-ask-value="${input.dataset.qubeAsk}"]`).textContent = pctText(Number(input.value));
  card.querySelector('[data-qube-ask-even]').textContent = r.even;
  card.querySelector('[data-qube-ask-bars]').innerHTML = r.bars;
}
