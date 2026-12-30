const API = 'https://api.frankfurter.dev/v2/rates';
const state = { cur: 'JPY', src: 'MAS', range: 365, dir: 'cost' };
const options = {
  cur: [['JPY','Yen'],['MYR','RM'],['USD','USD'],['GBP','Pound'],['AUD','AUD']],
  src: [['MAS','MAS'],['ECB','ECB'],['BOTH','Both']],
  range: [[30,'30 days'],[365,'1 year'],[1825,'5 years']],
  dir: [['cost','Cost in S$'],['get','What S$1 buys']]
};
const cache = new Map();
let latestRequest = 0;

async function load(source, cur, days) {
  const from = new Date(Date.now() - days * 864e5).toISOString().slice(0, 10);
  let url = `${API}?providers=${source}&base=SGD&quotes=${cur}&from=${from}`;
  if (!cache.has(url)) {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${source} returned ${res.status}`);
    cache.set(url, await res.json());
  }
  return cache.get(url);
}

const units = () => state.cur === 'JPY' ? 100 : 1;
const convert = rate => state.dir === 'cost' ? units() / rate : rate;
const label = v => state.dir === 'cost' ? `S$${v.toFixed(4)}` : `${v.toFixed(state.cur === 'JPY' ? 2 : 4)} ${state.cur}`;

const DAY = 864e5;
const MIN_SPAN = 7 * DAY;
let plotted = [];
let full = [0, 1];
let view = [0, 1];
let picked = null;

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
const day = t => new Date(t).toISOString().slice(0, 10);

function setSeries(series) {
  plotted = series;
  picked = null;
  if (series.length) {
    const ts = series.flatMap(s => s.points.map(p => p.t));
    full = [Math.min(...ts), Math.max(...ts)];
  }
  view = [...full];
  draw();
}

function setView(start, span) {
  const total = full[1] - full[0];
  span = clamp(span, Math.min(MIN_SPAN, total), total);
  start = clamp(start, full[0], full[1] - span);
  view = [start, start + span];
  draw();
}

// Zoom keeping the date at `frac` (0 = left edge, 1 = right edge) in place.
function zoom(factor, frac = 0.5) {
  const span = view[1] - view[0];
  const next = clamp(span * factor, Math.min(MIN_SPAN, full[1] - full[0]), full[1] - full[0]);
  setView(view[0] + frac * (span - next), next);
}

function draw() {
  const svg = document.getElementById('chart');
  const readout = document.getElementById('readout');
  const [t0, t1] = view;
  const visible = plotted.map(s => ({ source: s.source, points: s.points.filter(p => p.t >= t0 && p.t <= t1) }));
  const ys = visible.flatMap(s => s.points.map(p => p.v));
  if (!ys.length) {
    svg.innerHTML = '';
    readout.textContent = plotted.length ? 'No rates in this window. Zoom out.' : '';
    return;
  }
  const lo = Math.min(...ys), hi = Math.max(...ys);
  const x = t => 70 + (t - t0) / (t1 - t0 || 1) * 520;
  const y = v => hi === lo ? 140 : 260 - (v - lo) / (hi - lo) * 240;
  const places = state.cur === 'JPY' && state.dir === 'get' ? 2 : 4;
  let out = '<clipPath id="plot"><rect x="70" y="10" width="520" height="260"/></clipPath>';
  for (const v of [lo, (lo + hi) / 2, hi])
    out += `<line x1="70" x2="590" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="0" y="${y(v) + 4}">${v.toFixed(places)}</text>`;
  out += `<text x="70" y="290">${day(t0)}</text><text x="590" y="290" text-anchor="end">${day(t1)}</text><g clip-path="url(#plot)">`;
  for (const s of plotted) {
    const color = `var(--${s.source.toLowerCase()})`;
    out += `<polyline fill="none" stroke="${color}" stroke-width="2" points="${s.points.map(p => `${x(p.t)},${y(p.v)}`).join(' ')}"/>`;
  }
  // Show each day as a dot once zoomed in far enough to tell them apart.
  if (t1 - t0 <= 90 * DAY)
    for (const s of visible)
      for (const p of s.points) out += `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="3" fill="var(--${s.source.toLowerCase()})"/>`;
  out += '</g>';
  let text = 'Tap the chart to see a day’s rate.';
  if (picked !== null) {
    const all = visible.flatMap(s => s.points);
    const near = all.reduce((a, p) => Math.abs(p.t - picked) < Math.abs(a.t - picked) ? p : a);
    out += `<line x1="${x(near.t)}" x2="${x(near.t)}" y1="10" y2="270" stroke="var(--mute)" stroke-dasharray="4"/>`;
    const values = visible.map(s => {
      const p = s.points.find(q => q.t === near.t);
      if (!p) return null;
      out += `<circle cx="${x(p.t)}" cy="${y(p.v)}" r="5" fill="var(--${s.source.toLowerCase()})"/>`;
      return `${s.source} ${label(p.v)}`;
    }).filter(Boolean);
    text = `${near.date}: ${values.join(' · ')}`;
  }
  svg.innerHTML = out;
  readout.textContent = text;
}

function setupGestures() {
  const svg = document.getElementById('chart');
  const pointers = new Map();
  // Position across the plot area, 0 to 1 (the plot spans x=70..590 of 600).
  const fraction = clientX => {
    const box = svg.getBoundingClientRect();
    return clamp(((clientX - box.left) / box.width * 600 - 70) / 520, 0, 1);
  };
  const pick = clientX => {
    picked = view[0] + fraction(clientX) * (view[1] - view[0]);
    draw();
  };
  svg.addEventListener('pointerdown', e => {
    svg.setPointerCapture(e.pointerId);
    pointers.set(e.pointerId, e.clientX);
    if (pointers.size === 1) pick(e.clientX);
  });
  svg.addEventListener('pointermove', e => {
    if (!pointers.has(e.pointerId)) {
      if (e.pointerType === 'mouse') pick(e.clientX);
      return;
    }
    const before = [...pointers.values()];
    const previous = pointers.get(e.pointerId);
    pointers.set(e.pointerId, e.clientX);
    const after = [...pointers.values()];
    const span = view[1] - view[0];
    if (after.length === 2) {
      const oldGap = Math.abs(fraction(before[0]) - fraction(before[1]));
      const newGap = Math.abs(fraction(after[0]) - fraction(after[1]));
      if (oldGap > 0.01 && newGap > 0.01) zoom(oldGap / newGap, fraction((after[0] + after[1]) / 2));
    } else if (span < full[1] - full[0]) {
      setView(view[0] - (fraction(e.clientX) - fraction(previous)) * span, span);
    } else {
      pick(e.clientX);
    }
  });
  for (const type of ['pointerup', 'pointercancel'])
    svg.addEventListener(type, e => pointers.delete(e.pointerId));
  svg.addEventListener('wheel', e => {
    e.preventDefault();
    zoom(e.deltaY > 0 ? 1.25 : 0.8, fraction(e.clientX));
  }, { passive: false });
  document.getElementById('zoomIn').onclick = () => zoom(0.5, picked === null ? 0.5 : clamp((picked - view[0]) / (view[1] - view[0]), 0, 1));
  document.getElementById('zoomOut').onclick = () => zoom(2);
  document.getElementById('reset').onclick = () => { picked = null; view = [...full]; draw(); };
}

function summary(s) {
  const values = s.points.map(p => p.v);
  const last = s.points.at(-1);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const diff = (last.v / avg - 1) * 100;
  const side = Math.abs(diff) < 0.05 ? 'about the same as' : `${Math.abs(diff).toFixed(1)}% ${diff > 0 ? 'above' : 'below'}`;
  return `<div class="card"><b style="color:var(--${s.source.toLowerCase()})">${s.source}</b> ${label(last.v)} on ${last.date}<p>${side} the period average. Low ${label(Math.min(...values))}, high ${label(Math.max(...values))}.</p></div>`;
}

let latestToday = 0;
// How much less foreign currency each app gave per S$ than the reference rate.
// One check on 30 Dec 2026 at about 14:31 SGT: YouTrip 124.9, HSBC 123.42, reference 125.14.
const GAPS = { JPY: { YouTrip: 1 - 124.9 / 125.14, HSBC: 1 - 123.42 / 125.14 } };

async function renderToday() {
  const id = ++latestToday;
  const box = document.getElementById('estimate');
  box.textContent = 'Loading…';
  try {
    const res = await fetch(`${API}?base=SGD&quotes=${state.cur}`, { cache: 'no-store' });
    if (!res.ok) throw new Error(res.status);
    const last = (await res.json())[0];
    if (id !== latestToday) return;
    const gaps = GAPS[state.cur];
    const show = rate => `${label(convert(rate))}${state.dir === 'cost' ? ` for ${units()} ${state.cur}` : ' for S$1'}`;
    const lines = gaps
      ? Object.entries(gaps).map(([name, gap]) => `${name} estimate: about ${show(last.rate * (1 - gap))}`)
      : [`Reference rate: ${show(last.rate)}. No app estimate for ${state.cur} yet.`];
    box.textContent = [...lines, `From blended reference rates, ${last.date}.`].join('\n');
  } catch {
    if (id === latestToday) box.textContent = 'Could not load the estimate.';
  }
}

async function render() {
  const id = ++latestRequest;
  for (const key in options)
    document.getElementById(key).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === String(state[key])));
  document.getElementById('unit').textContent = state.dir === 'cost' ? `Singapore dollars for ${units()} ${state.cur}` : `${state.cur} for 1 Singapore dollar`;
  renderToday();
  const stats = document.getElementById('stats');
  stats.textContent = 'Loading…';
  setSeries([]);
  const sources = state.src === 'BOTH' ? ['MAS', 'ECB'] : [state.src];
  const results = await Promise.allSettled(sources.map(s => load(s, state.cur, state.range)));
  if (id !== latestRequest) return;
  const series = [], errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.length)
      series.push({ source: sources[i], points: r.value.map(d => ({ date: d.date, t: Date.parse(d.date), v: convert(d.rate) })) });
    else errors.push(`${sources[i]}: ${r.reason ? r.reason.message : 'no data'}`);
  });
  setSeries(series);
  stats.innerHTML = series.map(summary).join('') + errors.map(e => `<div class="card">Could not load ${e}</div>`).join('');
}

for (const key in options) {
  for (const [value, text] of options[key]) {
    const b = document.createElement('button');
    b.textContent = text;
    b.dataset.value = value;
    b.onclick = () => { state[key] = value; render(); };
    document.getElementById(key).append(b);
  }
}
setupGestures();
render();
