const GRID_WIDTH = 45,
  GRID_HEIGHT = 30,
  CELL_SIZE = 16,
  WORM_SPEED = 0.6,
  CONVOY_SPEED = 1.5,
  CAPACITY = 120,
  TIME_STEP = 0.12,
  BASE = [22, 28],
  HIGH_RISK = 0.4;
let seed = 11;
const random = () => {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const $ = (i) => document.getElementById(i),
  canvas = $('cv'),
  ctx = canvas.getContext('2d');
const SITES = [
  [8, 6, 420, 30],
  [18, 4, 780, 45],
  [32, 8, 260, 22],
  [39, 4, 610, 38],
  [12, 16, 350, 28],
  [24, 15, 540, 34],
  [34, 20, 900, 50],
  [6, 25, 300, 25],
  [21, 23, 470, 32],
  [37, 26, 680, 42],
  [1, 28, 180, 15],
].map((a, i) => ({ id: i + 1, x: a[0], y: a[1], amt: a[2], mt: a[3] }));
const sandDrag = (x, y) =>
  0.5 + 0.5 * Math.sin(x * 0.7 + Math.sin(y * 0.5) * 2) * Math.cos(y * 0.6 + x * 0.2);
const SENSORS = [];
for (const x of [5, 16, 28, 39]) for (const y of [5, 15, 25]) SENSORS.push([x, y]);
const WORM_START = [
  { x: 14, y: 10 },
  { x: 33, y: 15 },
];
let worms,
  heat,
  peakHeat,
  dangerGrid,
  estimates = [],
  tracks = [],
  previousHeat = null,
  chosenSite = null,
  rankedSites = [],
  missionSite,
  selectedSite,
  decoys = [],
  decoysArmed = false,
  decoyIndex = 0,
  mission = null;
let activeSensor = -1,
  usedSensors = new Set(),
  sensorSwitches = 0;
let hoveredSite = null,
  hoverAmount = 0,
  hoverFrame = 0,
  inspecting = false;
const tier = (r) =>
  r < 0.2
    ? { n: 'Low', c: '#18615f' }
    : r < HIGH_RISK
      ? { n: 'Medium', c: '#e8be57' }
      : r < 0.6
        ? { n: 'High', c: '#b74a11' }
        : { n: 'Extreme', c: '#9d2723' };
const SENSOR_SAFE_RADIUS = 3.2;
const distance = (a, b, c, d) => Math.hypot(a - c, b - d);

function updateSensors() {
  heat = new Float32Array(GRID_WIDTH * GRID_HEIGHT);
  const R = 13;
  for (const s of SENSORS) {
    let m = 1e9;
    for (const w of worms) m = Math.min(m, distance(w.x, w.y, s[0], s[1]));
    if (m < R) {
      const e = Math.max(0, m + (random() - 0.5) * 1.6);
      for (let y = 0; y < GRID_HEIGHT; y++)
        for (let x = 0; x < GRID_WIDTH; x++)
          heat[y * GRID_WIDTH + x] += Math.exp(-((distance(x, y, s[0], s[1]) - e) ** 2) / 5.8);
    }
  }
  if (previousHeat)
    for (let i = 0; i < heat.length; i++) heat[i] = previousHeat[i] * 0.7 + heat[i] * 0.3;
  previousHeat = heat;
  peakHeat = Math.max(...heat, 1e-9);
  estimates = [];
  const peaks = Float32Array.from(heat);
  for (let k = 0; k < 2; k++) {
    let b = 0;
    for (let i = 1; i < peaks.length; i++) if (peaks[i] > peaks[b]) b = i;
    if (peaks[b] < 0.45 * peakHeat) break;
    const bx = b % GRID_WIDTH,
      by = (b / GRID_WIDTH) | 0;
    estimates.push({ x: bx, y: by });
    for (let y = 0; y < GRID_HEIGHT; y++)
      for (let x = 0; x < GRID_WIDTH; x++)
        if (distance(x, y, bx, by) < 6) peaks[y * GRID_WIDTH + x] = 0;
  }
  const raw = estimates;
  tracks.forEach((t) => (t.u = 0));
  raw.forEach((r) => {
    let b = null,
      bd = 12;
    tracks.forEach((t) => {
      if (!t.u) {
        const d = distance(t.x, t.y, r.x, r.y);
        if (d < bd) {
          bd = d;
          b = t;
        }
      }
    });
    if (b) {
      b.u = 1;
      const k = Math.min(0.2 * bd, WORM_SPEED * TIME_STEP * 3);
      if (bd > 0.001) {
        b.x += ((r.x - b.x) / bd) * k;
        b.y += ((r.y - b.y) / bd) * k;
      }
    } else if (tracks.length < 2) tracks.push({ x: r.x, y: r.y, u: 1 });
  });
  estimates = tracks;
  dangerGrid = new Float32Array(GRID_WIDTH * GRID_HEIGHT);
  for (let y = 0; y < GRID_HEIGHT; y++)
    for (let x = 0; x < GRID_WIDTH; x++) {
      let p = (heat[y * GRID_WIDTH + x] / peakHeat) * 0.8;
      for (const e of estimates) p = Math.max(p, Math.exp(-distance(x, y, e.x, e.y) / 4.5));
      dangerGrid[y * GRID_WIDTH + x] = Math.min(1, p);
    }
}

function route(a, b) {
  const cellCount = GRID_WIDTH * GRID_HEIGHT,
    costs = new Float32Array(cellCount).fill(1e9),
    parents = new Int16Array(cellCount).fill(-1),
    visited = new Uint8Array(cellCount);
  costs[a[1] * GRID_WIDTH + a[0]] = 0;
  for (;;) {
    let u = -1,
      m = 1e9;
    for (let i = 0; i < cellCount; i++)
      if (!visited[i] && costs[i] < m) {
        m = costs[i];
        u = i;
      }
    if (u < 0) break;
    visited[u] = 1;
    const ux = u % GRID_WIDTH,
      uy = (u / GRID_WIDTH) | 0;
    if (ux == b[0] && uy == b[1]) break;
    for (let dx = -1; dx <= 1; dx++)
      for (let dy = -1; dy <= 1; dy++) {
        if (!dx && !dy) continue;
        const x = ux + dx,
          y = uy + dy;
        if (x < 0 || y < 0 || x >= GRID_WIDTH || y >= GRID_HEIGHT) continue;
        const v = y * GRID_WIDTH + x,
          c = (dx && dy ? 1.414 : 1) * (1 + 0.5 * sandDrag(x, y)) + 14 * dangerGrid[v];
        if (costs[u] + c < costs[v]) {
          costs[v] = costs[u] + c;
          parents[v] = u;
        }
      }
  }
  const path = [];
  let c = b[1] * GRID_WIDTH + b[0];
  while (c >= 0) {
    path.unshift([c % GRID_WIDTH, (c / GRID_WIDTH) | 0]);
    c = parents[c];
  }
  let len = 0,
    sf = 0,
    wc = 0,
    sv = 1;
  path.forEach((p, i) => {
    if (i) len += distance(p[0], p[1], path[i - 1][0], path[i - 1][1]);
    const q = dangerGrid[p[1] * GRID_WIDTH + p[0]];
    sf += sandDrag(p[0], p[1]);
    wc += 14 * q;
    sv *= 1 - 0.12 * q;
  });
  return {
    path,
    cost: costs[b[1] * GRID_WIDTH + b[0]],
    len,
    wc,
    risk: 1 - sv,
    carry: Math.round(CAPACITY * (1 - (0.5 * sf) / path.length) * (1 - 0.012 * len)),
  };
}

function planDecoys() {
  const targetSite = missionSite;
  targetSite.need = targetSite.mt + targetSite.rt.len / CONVOY_SPEED + 4;
  targetSite.win = targetSite.d / WORM_SPEED;
  decoys = [];
  let d = targetSite.d,
    n = 0,
    p = estimates.length
      ? estimates.reduce((a, e) =>
          distance(e.x, e.y, targetSite.x, targetSite.y) <
          distance(a.x, a.y, targetSite.x, targetSite.y)
            ? e
            : a
        )
      : null;
  if (p && targetSite.win < targetSite.need) {
    let pos = p,
      L = 0;
    const tgt = targetSite.need * WORM_SPEED * 1.2;
    while (n < 4) {
      let best = null,
        bs = -1;
      for (let y = 0; y < GRID_HEIGHT; y++)
        for (let x = 0; x < GRID_WIDTH; x++) {
          const dp = distance(x, y, pos.x, pos.y),
            ds = distance(x, y, targetSite.x, targetSite.y);
          if (dp >= 6 && dp <= 20 && ds >= 13 && decoys.every((q) => distance(q.x, q.y, x, y) > 7)) {
            const sc = dp + ds * 0.6;
            if (sc > bs) {
              bs = sc;
              best = { x, y };
            }
          }
        }
      if (!best) break;
      L += distance(pos.x, pos.y, best.x, best.y);
      best.eta = L / WORM_SPEED;
      decoys.push(best);
      pos = best;
      n++;
      if (n >= 2 && L + distance(pos.x, pos.y, targetSite.x, targetSite.y) >= tgt) break;
    }
    d = L + distance(pos.x, pos.y, targetSite.x, targetSite.y);
  }
  targetSite.after = d / WORM_SPEED;
  targetSite.nd = n;
  targetSite.sched = n
    ? decoys.map((q, i) => `decoy ${i + 1} in ${Math.round(q.eta)} min`).join(', ') +
      `, site in ${Math.round(targetSite.after)} min`
    : '';
}

function initSensorChain() {
  usedSensors = new Set();
  sensorSwitches = 0;
  activeSensor = -1;
  if (!decoysArmed || !worms || !worms.length) return;
  let best = -1,
    bd = Infinity;
  SENSORS.forEach((p, i) => {
    const d = Math.min(...worms.map((q) => distance(q.x, q.y, p[0], p[1])));
    if (d < bd) {
      bd = d;
      best = i;
    }
  });
  activeSensor = best;
}

function advanceSensor() {
  if (!decoysArmed || activeSensor < 0) return;
  if (
    !worms.some(
      (w) =>
        distance(w.x, w.y, SENSORS[activeSensor][0], SENSORS[activeSensor][1]) <= SENSOR_SAFE_RADIUS
    )
  )
    return;
  usedSensors.add(activeSensor);
  sensorSwitches++;
  let best = -1,
    bestScore = Infinity;
  worms.forEach((w) =>
    SENSORS.forEach((p, i) => {
      if (usedSensors.has(i)) return;
      const near = distance(w.x, w.y, p[0], p[1]);
      const sitePenalty = missionSite
        ? Math.max(0, 14 - distance(p[0], p[1], missionSite.x, missionSite.y)) * 0.45
        : 0;
      const score = near + sitePenalty;
      if (score < bestScore) {
        bestScore = score;
        best = i;
      }
    })
  );
  if (best < 0) {
    usedSensors.clear();
    SENSORS.forEach((p, i) => {
      const near = Math.min(...worms.map((w) => distance(w.x, w.y, p[0], p[1])));
      if (near < bestScore) {
        bestScore = near;
        best = i;
      }
    });
  }
  activeSensor = best;
}

function analyse() {
  updateSensors();
  SITES.forEach((s) => {
    s.d = estimates.length ? Math.min(...estimates.map((e) => distance(e.x, e.y, s.x, s.y))) : 40;
    s.risk = Math.exp(-s.d / 13.5);
    s.rt = route(BASE, [s.x, s.y]);
  });
  SITES.forEach((s) => (s.score = (s.amt * (1 - s.risk)) / s.rt.cost));
  rankedSites = [...SITES].sort((a, b) => b.score - a.score);
  rankedSites.forEach((s, i) => (s.pri = i + 1));
  missionSite = chosenSite || rankedSites[0];
  selectedSite = selectedSite || missionSite;
  planDecoys();
  renderMining();
  draw();
}
const fixed = (v, n = 0) => v.toFixed(n);

function siteCategory(site) {
  const rich = site.amt >= 450;
  const risky = site.risk >= HIGH_RISK;
  const yieldLabel = rich ? 'Rich' : 'Poor';
  const riskLabel = risky ? 'risky' : 'safe';
  return {
    n: yieldLabel + ' ' + (rich === risky ? 'but' : 'and') + ' ' + riskLabel,
    c: tier(site.risk).c,
  };
}

function bars(it, max, fm) {
  const w = 360,
    h = 170,
    bw = w / it.length;
  let s = `<svg viewBox="0 0 ${w} ${h}" role="img">`;
  it.forEach((o, i) => {
    const bh = ((h - 44) * o.v) / max,
      x = i * bw + 4,
      ww = bw - 8;
    s += `<rect x="${x}" y="${h - 22 - bh}" width="${ww}" height="${bh}" rx="3" fill="${o.c}"/>
      <text x="${x + ww / 2}" y="${h - 26 - bh}" text-anchor="middle" class="t">${fm(o.v)}</text>
      <text x="${x + ww / 2}" y="${h - 6}" text-anchor="middle" class="t">${o.l}</text>`;
  });
  return s + '</svg>';
}

function renderMining() {
  const targetSite = missionSite;
  $('tt').textContent = (chosenSite ? 'Chosen site' : 'Top site') + ' · ' + targetSite.id;
  const all = [...SITES].sort((a, b) => b.amt - a.amt);
  $('c1').innerHTML = bars(
    all.map((s) => ({ v: s.amt, l: '#' + s.id, c: siteCategory(s).c })),
    900,
    (v) => v
  );
  $('c2').innerHTML = bars(
    rankedSites.map((s) => ({ v: s.risk * 100, l: '#' + s.id, c: tier(s.risk).c })),
    100,
    (v) => fixed(v) + '%'
  );
  $('top').innerHTML = `<dl>
      <dt>Site</dt><dd><b>#${targetSite.id}</b></dd>
      <dt>Spice available</dt><dd>${targetSite.amt} units</dd>
      <dt>Average mining time</dt><dd>${targetSite.mt} min</dd>
      <dt>Worm distance</dt><dd>${fixed(targetSite.d, 1)} cells (risk ${fixed(targetSite.risk * 100)}%)</dd>
      <dt>Route</dt><dd>${fixed(targetSite.rt.len, 1)} cells, cost ${fixed(targetSite.rt.cost, 1)}</dd>
      <dt>Carry per trip</dt><dd>${targetSite.rt.carry} units</dd>
      <dt>Score</dt><dd>${fixed(targetSite.score, 1)}</dd>
      </dl>
 <h3>Distraction plan</h3><dl><dt>Time needed</dt><dd>${fixed(targetSite.need)} min (mining + return trip + margin)</dd>
      <dt>Worm speed</dt><dd>${WORM_SPEED} cells/min</dd>
      <dt>Window now</dt><dd class="${targetSite.win >= targetSite.need ? 'ok' : 'bad'}">${fixed(targetSite.win)} min</dd>
      <dt>Decoys planned</dt><dd>${targetSite.nd}</dd>
      <dt>Window with decoys</dt><dd class="${targetSite.after >= targetSite.need ? 'ok' : 'bad'}">${fixed(targetSite.after)} min</dd></dl>
 <div class="note">${targetSite.win >= targetSite.need ? 'The worm is already far enough. No decoy is needed.' : targetSite.after >= targetSite.need ? `Lure the worm through ${targetSite.nd} chained decoy${targetSite.nd > 1 ? 's' : ''} before it turns to the site.` : 'Decoys alone cannot buy enough time. Pick another site.'}${targetSite.sched ? `<br>Worm schedule once decoys start (${WORM_SPEED} cells/min): ${targetSite.sched}.` : ''}</div>`;
  $('bd').className = 'btn' + (decoysArmed ? ' on' : '');
  $('bd').textContent = decoysArmed ? 'Sensor chain armed' : 'Arm sensor chain';
  $('tb').innerHTML =
    '<thead><tr><th>Priority</th><th>Site</th><th>Spice</th><th>Risk</th><th>Route length</th><th>Route cost</th><th>Carry</th><th>Score</th></tr></thead><tbody>' +
    rankedSites
      .map(
        (s) =>
          `<tr tabindex="0" data-id="${s.id}" class="${selectedSite && selectedSite.id == s.id ? 'sel' : ''}">
            <td><i class="dot" style="background:${siteCategory(s).c}"></i>#${s.pri}</td>
            <td>#${s.id}${s == targetSite ? (chosenSite ? ' (chosen)' : ' (top)') : ''}</td>
            <td>${s.amt}</td>
            <td>${fixed(s.risk * 100)}%</td>
            <td>${fixed(s.rt.len, 1)}</td>
            <td>${fixed(s.rt.cost, 1)}</td>
            <td>${Math.min(s.rt.carry, s.amt)}</td>
            <td>${fixed(s.score, 1)}</td>
          </tr>`
      )
      .join('') +
    '</tbody>';

  const r = selectedSite.rt;
  $('rt').innerHTML = `<h3>Safest route to site #${selectedSite.id}</h3>
      <dl>
      <dt>Distance</dt><dd>${fixed(r.len, 1)} cells</dd>
      <dt>Total route cost</dt><dd>${fixed(r.cost, 1)} (worm penalty ${fixed(r.wc, 1)})</dd>
      <dt>Risk factor</dt><dd>${fixed(r.risk * 100)}%</dd>
      <dt>Carry along this route</dt><dd>${Math.min(r.carry, selectedSite.amt)} units</dd>
      </dl>`;
}

const terrain = (() => {
  const o = document.createElement('canvas');
  o.width = 720;
  o.height = 480;
  const ctx = o.getContext('2d'),
    im = ctx.createImageData(720, 480);
  for (let y = 0; y < 480; y++)
    for (let x = 0; x < 720; x++) {
      const h = sandDrag(x / CELL_SIZE, y / CELL_SIZE),
        i = (y * 720 + x) * 4;
      const line =
        Math.floor(h * 6) !== Math.floor(sandDrag((x + 1) / CELL_SIZE, y / CELL_SIZE) * 6) ||
        Math.floor(h * 6) !== Math.floor(sandDrag(x / CELL_SIZE, (y + 1) / CELL_SIZE) * 6);
      const shade = 18 * h + (line ? 18 : 0);
      im.data.set([255 - shade, 235 - shade * 1.18, 200 - shade * 1.5, 255], i);
    }
  ctx.putImageData(im, 0, 0);
  ctx.strokeStyle = 'rgba(100,59,21,.3)';
  ctx.fillStyle = '#744921';
  ctx.font = '10px monospace';
  for (let i = 0; i < 45; i += 5) {
    const x = i * CELL_SIZE + 8;
    ctx.fillText(i, x + 4, 14);
    ctx.fillRect(x, 0, 0.5, 480);
  }
  for (let i = 5; i < 30; i += 5) {
    const y = i * CELL_SIZE + 8;
    ctx.fillText(i, 3, y - 3);
    ctx.fillRect(0, y, 720, 0.5);
  }
  return o;
})();
let zones = true;

function draw() {
  drawTerrain();
  drawSensors();
  drawRoutes();
  drawSites();
  drawCrew();
  drawWorms();
  drawSiteLabel();
  inspect();
}

function drawTerrain() {
  ctx.drawImage(terrain, 0, 0);
  if (zones) {
    estimates.forEach((e) =>
      [
        [0.6, '#9d2723'],
        [HIGH_RISK, '#b74a11'],
      ].forEach(([r, c]) => {
        ctx.beginPath();
        ctx.arc(
          e.x * CELL_SIZE + CELL_SIZE / 2,
          e.y * CELL_SIZE + CELL_SIZE / 2,
          -13.5 * Math.log(r) * CELL_SIZE,
          0,
          7
        );
        ctx.setLineDash([4, 6]);
        ctx.strokeStyle = c;
        ctx.lineWidth = 1.5;
        ctx.stroke();
        ctx.setLineDash([]);
      })
    );
    for (let y = 0; y < GRID_HEIGHT; y++)
      for (let x = 0; x < GRID_WIDTH; x++) {
        const p = heat[y * GRID_WIDTH + x] / peakHeat;
        if (p > 0.12) {
          ctx.fillStyle = `rgba(194,60,15,${p * 0.14})`;
          ctx.fillRect(x * CELL_SIZE, y * CELL_SIZE, CELL_SIZE, CELL_SIZE);
        }
      }
  }
}

function drawSensors() {
  SENSORS.forEach((s, i) => {
    const x = s[0] * CELL_SIZE + CELL_SIZE / 2,
      y = s[1] * CELL_SIZE + CELL_SIZE / 2;
    const active = decoysArmed && i === activeSensor,
      done = usedSensors.has(i);
    ctx.beginPath();
    ctx.arc(x, y, active ? 11 : 8, 0, Math.PI * 2);
    ctx.fillStyle = active ? '#27c6a5' : done ? '#687782' : '#e9eef2';
    ctx.fill();
    ctx.strokeStyle = active ? '#064e40' : '#33414e';
    ctx.lineWidth = active ? 3 : 1.5;
    ctx.stroke();
    if (active) {
      ctx.beginPath();
      ctx.arc(x, y, 16, 0, Math.PI * 2);
      ctx.strokeStyle = 'rgba(39,198,165,.55)';
      ctx.lineWidth = 2;
      ctx.stroke();
    }
    ctx.fillStyle = active ? '#062f28' : done ? '#fff' : '#33414e';
    ctx.font = 'bold 9px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(active ? 'ON' : done ? 'OFF' : 'S', x, y + 3);
  });
}

function drawRoutes() {
  const line = (p, c, w) => {
    ctx.strokeStyle = c;
    ctx.lineWidth = w;
    ctx.beginPath();
    p.forEach((q, i) =>
      ctx[i ? 'lineTo' : 'moveTo'](q[0] * CELL_SIZE + CELL_SIZE / 2, q[1] * CELL_SIZE + CELL_SIZE / 2)
    );
    ctx.stroke();
  };
  if (decoysArmed && decoys.length && estimates.length) {
    const near = [...estimates].sort(
      (a, b) =>
        distance(a.x, a.y, missionSite.x, missionSite.y) -
        distance(b.x, b.y, missionSite.x, missionSite.y)
    )[0];
    const waypoints = [near, ...decoys.slice(decoyIndex), missionSite].map((p) => [p.x, p.y]);
    ctx.setLineDash([6, 5]);
    line(waypoints, '#ac4317', 2.5);
    ctx.setLineDash([]);
    for (const p of decoys.slice(decoyIndex)) {
      ctx.beginPath();
      ctx.arc(p.x * CELL_SIZE + 8, p.y * CELL_SIZE + 8, 7, 0, 7);
      ctx.fillStyle = '#ffefd3';
      ctx.fill();
      ctx.strokeStyle = '#ac4317';
      ctx.stroke();
    }
  }
  if (selectedSite) {
    line(selectedSite.rt.path, 'rgba(255,255,255,.8)', 7);
    line(selectedSite.rt.path, '#0f6367', 4);
  }
  ctx.fillStyle = '#fff';
  ctx.strokeStyle = '#333';
  ctx.lineWidth = 2;
  ctx.fillRect(BASE[0] * CELL_SIZE + 4, BASE[1] * CELL_SIZE + 4, CELL_SIZE - 8, CELL_SIZE - 8);
  ctx.strokeRect(BASE[0] * CELL_SIZE + 4, BASE[1] * CELL_SIZE + 4, CELL_SIZE - 8, CELL_SIZE - 8);
}

function drawSites() {
  ctx.font = 'bold 13px system-ui';
  ctx.textAlign = 'center';
  [...SITES]
    .sort((a, b) => (a == hoveredSite) - (b == hoveredSite))
    .forEach((s) => {
      const cx = s.x * CELL_SIZE + CELL_SIZE / 2,
        cy = s.y * CELL_SIZE + CELL_SIZE / 2,
        r = (9 + s.amt / 60) * (s == hoveredSite ? 1 + 0.08 * hoverAmount : 1),
        kc = siteCategory(s).c;
      const edge = s === missionSite ? '#965000' : '#422411';
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(Math.PI / 4);
      const width = 19 + r * 0.48;
      if (s === missionSite || s === hoveredSite || (inspecting && s === selectedSite)) {
        ctx.strokeStyle = s === missionSite ? '#a85306' : '#156065';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(-width / 2 - 5, -width / 2 - 5, width + 10, width + 10);
      }
      ctx.fillStyle = kc;
      ctx.strokeStyle = edge;
      ctx.lineWidth = 1.2;
      ctx.fillRect(-width / 2, -width / 2, width, width);
      ctx.strokeRect(-width / 2, -width / 2, width, width);
      ctx.restore();
      ctx.fillStyle = kc === '#e8be57' ? '#341e12' : '#fff9e9';
      ctx.fillText(s.id, cx, cy + 4.5);
    });
}

function drawCrew() {
  if (mission && (mission.state == 'mining' || mission.state == 'travel')) {
    let px = missionSite.x * CELL_SIZE + CELL_SIZE / 2,
      py = missionSite.y * CELL_SIZE + CELL_SIZE / 2,
      sc = 1;
    if (mission.state == 'travel') {
      sc = 0.4;
      const pa = missionSite.rt.path,
        sg = (i) => distance(pa[i - 1][0], pa[i - 1][1], pa[i][0], pa[i][1]);
      let a = mission.dist,
        i = 1;
      while (i < pa.length - 1 && a > sg(i)) {
        a -= sg(i);
        i++;
      }
      const u = Math.min(1, a / Math.max(0.01, sg(i)));
      px = (pa[i - 1][0] + (pa[i][0] - pa[i - 1][0]) * u) * CELL_SIZE + CELL_SIZE / 2;
      py = (pa[i - 1][1] + (pa[i][1] - pa[i - 1][1]) * u) * CELL_SIZE + CELL_SIZE / 2;
    }
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = '#222';
    ctx.lineWidth = 1;
    [
      [-9, -9],
      [9, -9],
      [0, 10],
    ].forEach((o) => {
      ctx.fillRect(px + o[0] * sc - 3, py + o[1] * sc - 3, 6, 6);
      ctx.strokeRect(px + o[0] * sc - 3, py + o[1] * sc - 3, 6, 6);
    });
  }
}

function drawWorms() {
  estimates.forEach((e) => {
    const ex = e.x * CELL_SIZE + CELL_SIZE / 2,
      ey = e.y * CELL_SIZE + CELL_SIZE / 2,
      gw = ctx.createRadialGradient(ex, ey, 6, ex, ey, 30);
    gw.addColorStop(0, 'rgba(229,57,53,.45)');
    gw.addColorStop(1, 'rgba(229,57,53,0)');
    ctx.fillStyle = gw;
    ctx.beginPath();
    ctx.arc(ex, ey, 30, 0, 7);
    ctx.fill();
    ctx.beginPath();
    ctx.arc(ex, ey, 15, 0, 7);
    ctx.fillStyle = '#e53935';
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(ex, ey, 9, 0, 7);
    ctx.strokeStyle = 'rgba(120,0,0,.6)';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 13px system-ui';
    ctx.fillText('W', ex, ey + 4.5);
    ctx.font = 'bold 11px system-ui';
  });
  ctx.fillStyle = '#321f16';
  ctx.font = 'bold 11px system-ui';
  ctx.fillText('BASE', BASE[0] * CELL_SIZE + CELL_SIZE / 2, BASE[1] * CELL_SIZE + CELL_SIZE + 10);
}

function drawSiteLabel() {
  if (hoveredSite) {
    const x = Math.min(720 - 176, hoveredSite.x * CELL_SIZE + 28),
      y = Math.max(4, hoveredSite.y * CELL_SIZE - 58);
    ctx.fillStyle = 'rgba(21,19,17,.94)';
    ctx.fillRect(x, y, 170, 52);
    ctx.strokeStyle = tier(hoveredSite.risk).c;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, y, 170, 52);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 12px monospace';
    [
      `Site #${hoveredSite.id}, priority ${hoveredSite.pri}`,
      `${hoveredSite.amt} spice units`,
      `${tier(hoveredSite.risk).n} risk, ${fixed(hoveredSite.risk * 100)}%`,
    ].forEach((t, i) => ctx.fillText(t, x + 8, y + 15 + i * 15));
    ctx.textAlign = 'center';
  }
}

function status(m, c) {
  $('st').innerHTML = m;
  $('st').className = 'note ' + (c || '');
}

function tick() {
  const targetSite = missionSite,
    s = mission;
  s.t += TIME_STEP;
  if (s.state == 'travel') {
    s.dist += CONVOY_SPEED * TIME_STEP;
    if (s.dist >= targetSite.rt.len) {
      s.state = 'mining';
      s.dist = targetSite.rt.len;
    } else {
      status(
        `Minute ${Math.floor(s.t)}. Crew travelling to site #${targetSite.id}: ${fixed(s.dist, 1)} / ${fixed(targetSite.rt.len, 1)} cells. ${decoysArmed ? 'Decoys switch on at arrival.' : 'No decoys armed.'}`
      );
      draw();
      return;
    }
  }
  if (s.state == 'mining') {
    s.el += TIME_STEP;
    s.mined = Math.min(targetSite.amt, (targetSite.amt * s.el) / targetSite.mt);
  }
  for (const w of worms) {
    const src = [];
    const dec = s.state == 'mining' && decoysArmed && decoyIndex < decoys.length;
    if (s.state == 'mining' && !dec) src.push({ x: targetSite.x, y: targetSite.y, s: 1 });
    if (dec) src.push({ x: decoys[decoyIndex].x, y: decoys[decoyIndex].y, s: 3.5 });
    if (decoysArmed && activeSensor >= 0) {
      const p = SENSORS[activeSensor];
      src.push({ x: p[0], y: p[1], s: 8 });
    }
    let b = null,
      bv = 0;
    src.forEach((q) => {
      const v = q.s / (distance(w.x, w.y, q.x, q.y) ** 2 + 1);
      if (v > bv) {
        bv = v;
        b = q;
      }
    });
    if (b) {
      const d = distance(w.x, w.y, b.x, b.y),
        st = Math.min(WORM_SPEED * TIME_STEP, d);
      if (d > 0.01) {
        w.x += ((b.x - w.x) / d) * st;
        w.y += ((b.y - w.y) / d) * st;
      }
    }
  }
  if (decoysArmed) advanceSensor();
  if (
    s.state == 'mining' &&
    decoysArmed &&
    decoyIndex < decoys.length &&
    worms.some((w) => distance(w.x, w.y, decoys[decoyIndex].x, decoys[decoyIndex].y) < 1.5)
  )
    decoyIndex++;
  updateSensors();
  const pw = (e) => {
      if (!(decoysArmed && decoyIndex < decoys.length))
        return distance(e.x, e.y, targetSite.x, targetSite.y) / WORM_SPEED;
      let L = distance(e.x, e.y, decoys[decoyIndex].x, decoys[decoyIndex].y);
      for (let k = decoyIndex; k < decoys.length - 1; k++)
        L += distance(decoys[k].x, decoys[k].y, decoys[k + 1].x, decoys[k + 1].y);
      return (
        (L +
          distance(
            decoys[decoys.length - 1].x,
            decoys[decoys.length - 1].y,
            targetSite.x,
            targetSite.y
          )) /
        WORM_SPEED
      );
    },
    win = estimates.length ? Math.min(...estimates.map(pw)) : 80;
  s.window = win;
  s.remaining = targetSite.mt - s.el + targetSite.rt.len / CONVOY_SPEED + 3;
  if (s.state == 'mining' && worms.some((w) => distance(w.x, w.y, targetSite.x, targetSite.y) < 1.5)) {
    s.state = 'lost';
    end('Harvesters lost. A worm reached the site. Use decoys earlier.', 'bad');
  } else if (s.state == 'mining' && s.el >= targetSite.mt) {
    s.state = 'done';
    end(
      `Mission complete. ${fixed(s.mined)} units mined; ${Math.min(s.mined, targetSite.rt.carry)} carried per trip.`,
      'ok'
    );
  } else if (s.state == 'mining') {
    const need = s.remaining;
    if (win < need) {
      s.state = 'evac';
      const a = $('alert');
      a.style.display = 'block';
      a.textContent = `EVACUATE site #${targetSite.id}: worm window ${fixed(win)} min is shorter than the ${fixed(need)} min needed to finish and leave.`;
      end(`Evacuated after ${Math.floor(s.el)} min with ${fixed(s.mined)} units mined.`, 'bad');
    } else
      status(
        `Minute ${Math.floor(s.t)}. Mined ${fixed(s.mined)} / ${targetSite.amt} units. Worm window ${fixed(win)} min (need ${fixed(need)}). ${decoysArmed ? `Sensor ${activeSensor >= 0 ? activeSensor + 1 : '—'} active; ${sensorSwitches} safe handoffs.` : 'Sensor chain off.'}`
      );
  }
  draw();
}

function end(m, c) {
  clearInterval(mission.h);
  mission.run = false;
  status(m, c);
}

function reset() {
  clearInterval(mission && mission.h);
  mission = null;
  seed = 11;
  decoyIndex = 0;
  worms = WORM_START.map((w) => ({ ...w }));
  tracks = [];
  previousHeat = null;
  initSensorChain();
  $('alert').style.display = 'none';
  status('Arm the sensor chain before starting to divert sandworms.');
  analyse();
}
$('bd').onclick = () => {
  decoysArmed = !decoysArmed;
  decoyIndex = 0;
  if (mission) mission.window = null;
  if (decoysArmed) initSensorChain();
  else {
    activeSensor = -1;
    usedSensors.clear();
    sensorSwitches = 0;
  }
  renderMining();
  draw();
};
$('bs').onclick = () => {
  reset();
  mission = { t: 0, el: 0, mined: 0, dist: 0, state: 'travel', run: true };
  mission.h = setInterval(tick, 100);
  status('Crew leaving base camp.');
};
$('br').onclick = () => {
  inspecting = false;
  selectedSite = null;
  chosenSite = null;
  decoysArmed = false;
  reset();
};
let menuSite = null;
const hideMenu = () => $('cm').classList.add('hide');

function siteAt(e) {
  const b = canvas.getBoundingClientRect(),
    x = ((e.clientX - b.left) / b.width) * GRID_WIDTH - 0.5,
    y = ((e.clientY - b.top) / b.height) * GRID_HEIGHT - 0.5;
  let best = null,
    bd = 3;
  SITES.forEach((s) => {
    const d = distance(x, y, s.x, s.y);
    if (d < bd) {
      bd = d;
      best = s;
    }
  });
  return best;
}
canvas.oncontextmenu = (e) => {
  e.preventDefault();
  if (mission?.run) return;
  const s = siteAt(e);
  if (!s) {
    hideMenu();
    return;
  }
  menuSite = s;
  $('cmi').innerHTML =
    `<b>Site #${s.id}</b> (${siteCategory(s).n})<br>Priority: #${s.pri} of ${SITES.length}<br>Coordinates: (${s.x}, ${s.y})<br>Spice: ${s.amt} units<br>Sandworm risk: ${fixed(s.risk * 100)}%<br>Route length: ${fixed(s.rt.len, 1)} cells<br>Mining time: ${s.mt} min`;
  $('cm1').textContent = `Mine site #${s.id}`;
  const m = $('cm');
  m.classList.remove('hide');
  m.style.left = Math.max(4, Math.min(e.clientX, innerWidth - m.offsetWidth - 8)) + 'px';
  m.style.top = Math.max(4, Math.min(e.clientY, innerHeight - m.offsetHeight - 8)) + 'px';
};
$('cm1').onclick = () => {
  inspecting = false;
  chosenSite = menuSite;
  selectedSite = menuSite;
  decoysArmed = true;
  reset();
  status(`Site #${menuSite.id} chosen and decoys planned for it. Press Start mission.`);
  hideMenu();
};
$('cm2').onclick = () => {
  selectedSite = menuSite;
  renderMining();
  draw();
  hideMenu();
};
document.addEventListener('click', (e) => {
  if (!e.target.closest('#cm')) hideMenu();
});
addEventListener('keydown', (e) => {
  if (e.key == 'Escape') hideMenu();
});
$('tb').onclick = (e) => {
  const r = e.target.closest('tr[data-id]');
  if (r) {
    selectedSite = SITES[r.dataset.id - 1];
    inspecting = true;
    renderMining();
    draw();
  }
};
canvas.onclick = (e) => {
  const site = siteAt(e);
  if (!site) return;
  if (!$('home').classList.contains('hide')) return pickSite(site.id);
  selectedSite = site;
  inspecting = true;
  renderMining();
  draw();
};

function inspect() {
  const p = $('insp');
  p.classList.toggle('hide', !inspecting);
  $('top').classList.toggle('hide', inspecting);
  $('tt').classList.toggle('hide', inspecting);
  if (!inspecting || !selectedSite) return;
  const s = selectedSite,
    t = tier(s.risk),
    path = s.rt.path,
    drag = path.reduce((a, q) => a + sandDrag(q[0], q[1]), 0) / path.length;
  const near = (l, x) =>
    l.reduce(
      (a, q, i) => {
        const d = distance(x.x, x.y, q.x ?? q[0], q.y ?? q[1]);
        return d < a.d ? { d, i } : a;
      },
      { d: 1e9, i: -1 }
    );
  const n = near(SENSORS, s),
    w = near(estimates, s),
    d = near(decoys, s),
    state = decoysArmed && n.i == activeSensor ? 'active' : usedSensors.has(n.i) ? 'used' : 'standby';
  const rows = [
    ['Coordinates', `(${s.x}, ${s.y})`],
    ['Spice amount', `${s.amt} units`],
    ['Mining time', `${s.mt} min`],
    ['Risk score', `${fixed(s.risk * 100)}%`],
    ['Category', siteCategory(s).n],
    ['Nearest worm now', w.i < 0 ? 'none detected' : `${fixed(w.d, 1)} cells`],
    ['Soft sand here', `${fixed(sandDrag(s.x, s.y) * 100)}%`],
    ['Average drag on route', `${fixed(drag * 100)}%`],
    ['Route from base', `${fixed(s.rt.len, 1)} cells, cost ${fixed(s.rt.cost, 1)}`],
    ['Nearest sensor', `#${n.i + 1}, ${state}`],
    [
      'Decoys',
      decoysArmed && d.i >= 0
        ? `armed, nearest is #${d.i + 1} at ${fixed(d.d, 1)} cells`
        : decoysArmed
          ? 'armed, none needed'
          : 'not armed',
    ],
  ];
  $('ib').innerHTML = `<p><b>Top site is #${rankedSites[0].id}</b></p>
      <h3>Site #${s.id}${s == missionSite ? (chosenSite ? ' (chosen)' : ' (top pick)') : ''}</h3>
      <span class="chip" style="background:${t.c}">${t.n} risk</span>
      <dl>${rows.map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`).join('')}</dl>`;
}

function hover(s) {
  if (s == hoveredSite) return;
  hoveredSite = s;
  canvas.style.cursor = s ? 'pointer' : 'default';
  cancelAnimationFrame(hoverFrame);
  const t0 = performance.now(),
    step = (t) => {
      hoverAmount = Math.max(0, Math.min(1, (t - t0) / 150));
      draw();
      if (hoverAmount < 1) hoverFrame = requestAnimationFrame(step);
    };
  hoverFrame = requestAnimationFrame(step);
}
canvas.onmousemove = (e) => hover(siteAt(e));
canvas.onmouseleave = () => hover(null);
$('ix').onclick = () => {
  inspecting = false;
  draw();
};
$('im').onclick = () => {
  menuSite = selectedSite;
  $('cm1').onclick();
};
$('ir').onclick = () => {
  renderMining();
  draw();
  canvas.scrollIntoView({ block: 'nearest' });
};
reset();
