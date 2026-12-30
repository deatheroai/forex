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
  if (days > 1000) url += '&group=week';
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

function draw(series) {
  const all = series.flatMap(s => s.points);
  const ys = all.map(p => p.v), ts = all.map(p => p.t);
  const lo = Math.min(...ys), hi = Math.max(...ys), t0 = Math.min(...ts), t1 = Math.max(...ts);
  const x = t => 70 + (t - t0) / (t1 - t0 || 1) * 520;
  const y = v => 260 - (v - lo) / (hi - lo || 1) * 240;
  const day = t => new Date(t).toISOString().slice(0, 10);
  let out = '';
  for (const v of [lo, (lo + hi) / 2, hi])
    out += `<line x1="70" x2="590" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="0" y="${y(v) + 4}">${v.toFixed(state.cur === 'JPY' && state.dir === 'get' ? 1 : 4)}</text>`;
  out += `<text x="70" y="290">${day(t0)}</text><text x="590" y="290" text-anchor="end">${day(t1)}</text>`;
  for (const s of series)
    out += `<polyline fill="none" stroke="var(--${s.source.toLowerCase()})" stroke-width="2" points="${s.points.map(p => `${x(p.t)},${y(p.v)}`).join(' ')}"/>`;
  document.getElementById('chart').innerHTML = out;
}

function summary(s) {
  const values = s.points.map(p => p.v);
  const last = s.points.at(-1);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  const diff = (last.v / avg - 1) * 100;
  const side = Math.abs(diff) < 0.05 ? 'about the same as' : `${Math.abs(diff).toFixed(1)}% ${diff > 0 ? 'above' : 'below'}`;
  return `<div class="card"><b style="color:var(--${s.source.toLowerCase()})">${s.source}</b> ${label(last.v)} on ${last.date}<p>${side} the period average. Low ${label(Math.min(...values))}, high ${label(Math.max(...values))}.</p></div>`;
}

async function render() {
  const id = ++latestRequest;
  for (const key in options)
    document.getElementById(key).querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.value === String(state[key])));
  document.getElementById('unit').textContent = state.dir === 'cost' ? `Singapore dollars for ${units()} ${state.cur}` : `${state.cur} for 1 Singapore dollar`;
  const stats = document.getElementById('stats');
  stats.textContent = 'Loading…';
  document.getElementById('chart').innerHTML = '';
  const sources = state.src === 'BOTH' ? ['MAS', 'ECB'] : [state.src];
  const results = await Promise.allSettled(sources.map(s => load(s, state.cur, state.range)));
  if (id !== latestRequest) return;
  const series = [], errors = [];
  results.forEach((r, i) => {
    if (r.status === 'fulfilled' && r.value.length)
      series.push({ source: sources[i], points: r.value.map(d => ({ date: d.date, t: Date.parse(d.date), v: convert(d.rate) })) });
    else errors.push(`${sources[i]}: ${r.reason ? r.reason.message : 'no data'}`);
  });
  if (series.length) draw(series);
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
render();
