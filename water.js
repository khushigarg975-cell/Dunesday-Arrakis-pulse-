(() => {
  const TANK_SIZE = 1000,
    CYCLE_LENGTH = 2,
    CYCLES_PER_DAY = 10,
    TIERS = { Low: '#acd8ba', Medium: '#f1ce73', High: '#efa069', Extreme: '#fa9e89' };
  const WATER_USES = {
    harvest: 'Harvesting',
    crew: 'Crew and base',
    cooling: 'Cooling',
    emergency: 'Diversion / emergency',
  };
  let waterState,
    run = null,
    last = 0,
    decoyUsed = false,
    evacUsed = false,
    log = '',
    target = 1,
    seen = '';
  const sum = (a) => a.reduce((x, v) => x + v, 0);
  const blank = () => ({
    reserve: TANK_SIZE,
    maxReserve: TANK_SIZE,
    minFloor: 150,
    totalConsumed: 0,
    cycleCount: 0,
    burnHistory: [],
    buckets: { harvest: 0, crew: 0, cooling: 0, emergency: 0 },
    highIntensityFlag: false,
    leakSimulated: false,
    conserve: false,
    shortageLevel: 'Low',
    cyclesRemaining: 99,
    spikeDetected: false,
    recommendations: [],
  });

  function view(id) {
    target = id;
    if (waterState) render();
  }
  function resetWater() {
    waterState = blank();
    decoyUsed = evacUsed = false;
    log = '';
    render();
  }
  function updateWaterCycle(context = {}) {
    const on = !context.manual && !!(mission && mission.run),
      w = waterState,
      mining = on && mission.state == 'mining',
      targetSite = missionSite;
    const drag = targetSite ? sandDrag(targetSite.x, targetSite.y) : 0,
      load = targetSite ? targetSite.amt / targetSite.mt : 0,
      b = { harvest: 0, crew: w.reserve > 0 ? 12 : 0, cooling: 0, emergency: 0 };
    if (on) {
      b.harvest = (mining ? 18 : 10) * (1 + drag) + targetSite.rt.len * 0.2;
    }
    if (mining) {
      b.cooling = load >= 12 ? 16 : 9;
      if (decoysArmed && !decoyUsed) {
        b.emergency += 30;
        decoyUsed = true;
      }
    }
    if (on && !evacUsed && getComputedStyle($('alert')).display != 'none') {
      b.emergency += 35;
      evacUsed = true;
    }
    if (w.conserve) {
      b.harvest *= 0.8;
      b.cooling *= 0.6;
    }
    if (!on) Object.assign(b, siteUse(SITES[target - 1]));
    const spare = Math.max(0, w.reserve - w.minFloor - b.crew - b.emergency),
      want = b.harvest + b.cooling;
    if (want > spare) {
      b.harvest *= spare / want;
      b.cooling *= spare / want;
    }
    const leak = w.leakSimulated ? 45 : 0,
      step = sum(Object.values(b)) + leak,
      actual = Math.min(w.reserve, step);
    w.highIntensityFlag = on || b.emergency > 0 || !!context.action;
    w.spikeDetected =
      w.leakSimulated ||
      (w.burnHistory.length >= 2 &&
        step > (1.5 * sum(w.burnHistory)) / w.burnHistory.length &&
        !w.highIntensityFlag);
    w.reserve -= actual;
    w.totalConsumed += actual;
    w.cycleCount++;
    w.buckets = b;
    w.lastSite = on ? missionSite.id : target;
    w.burnHistory = [...w.burnHistory, step].slice(-10);
    render();
  }

  function waterPlan(s) {
    const d = sandDrag(s.x, s.y),
      k = waterState.conserve,
      travel = 12 + (10 * (1 + d) + s.rt.len * 0.2) * (k ? 0.8 : 1),
      mine =
        12 +
        (18 * (1 + d) + s.rt.len * 0.2) * (k ? 0.8 : 1) +
        (s.amt / s.mt >= 12 ? 16 : 9) * (k ? 0.6 : 1),
      total = (travel * s.rt.len) / CONVOY_SPEED / CYCLE_LENGTH + (mine * s.mt) / CYCLE_LENGTH;
    return { mine, total, unit: total / s.amt, score: (s.amt * (1 - s.risk)) / total, d };
  }
  const kind = (s) =>
    `${s.amt >= 600 ? 'High' : s.amt >= 350 ? 'Moderate' : 'Low'} yield, ${level(s.risk).toLowerCase()} risk`;

  const daily = (s) =>
    Math.round(
      (waterPlan(s).total / (s.rt.len / CONVOY_SPEED / CYCLE_LENGTH + s.mt / CYCLE_LENGTH) +
        30 * s.risk) *
        CYCLES_PER_DAY
    );

  function siteUse(s) {
    const p = waterPlan(s),
      n = s.rt.len / CONVOY_SPEED / CYCLE_LENGTH + s.mt / CYCLE_LENGTH,
      cooling =
        ((s.amt / s.mt >= 12 ? 16 : 9) * (waterState.conserve ? 0.6 : 1) * (s.mt / CYCLE_LENGTH)) / n;
    return { harvest: p.total / n - 12 - cooling, crew: 12, cooling, emergency: 30 * s.risk };
  }
  const level = (r) => tier(r).n;
  function render() {
    const w = waterState,
      avg = sum(Object.values(siteUse(SITES[target - 1]))) + (w.leakSimulated ? 45 : 0);
    w.cyclesRemaining = avg > 0 ? Number((w.reserve / avg).toFixed(1)) : 99;
    const c = w.cyclesRemaining,
      low = w.reserve <= w.minFloor;
    w.shortageLevel = low || c < 3 ? 'Extreme' : c < 6 ? 'High' : c <= 10 ? 'Medium' : 'Low';
    const list = [...SITES].sort((a, b) => waterPlan(b).score - waterPlan(a).score),
      best = list[0],
      targetSite = SITES[target - 1],
      p = waterPlan(targetSite),
      bp = waterPlan(best),
      r = [];
    if (w.spikeDetected)
      r.push('Check lines for pressure loss or unexplained drain before any long route.');
    if (low)
      r.push(
        `Reserve is at the ${w.minFloor} floor: stop harvesting. Keep water for crew and emergencies.`
      );
    else if (w.shortageLevel == 'High' || w.shortageLevel == 'Extreme')
      r.push(
        `Cap cooling and pause low-efficiency sites such as #${list.at(-1).id} (${fixed(waterPlan(list.at(-1)).unit, 2)} water per spice).`
      );
    r.push(
      best == targetSite
        ? `Site #${targetSite.id} gives the best risk-adjusted spice per water. Keep it as the target.`
        : `Shift from site #${targetSite.id} (${fixed(p.unit, 2)} water per spice) to #${best.id} (${fixed(bp.unit, 2)}), ranked best after worm risk.`
    );
    if (p.total > w.reserve - w.minFloor)
      r.push(
        `Site #${targetSite.id} needs about ${Math.round(p.total)} units, more than the ${Math.max(0, Math.round(w.reserve - w.minFloor))} available above the floor.`
      );
    r.push(`Keep at least ${w.minFloor} units for crew survival and worm emergencies.`);
    w.recommendations = r.slice(0, 3);

    $('wsel').value = target;
    $('wsn').textContent = `Site #${targetSite.id}`;
    $('wty').textContent =
      `${targetSite.amt >= 600 ? 'High' : targetSite.amt >= 350 ? 'Moderate' : 'Low'} yield with ${level(targetSite.risk).toLowerCase()} risk and ${p.d < 0.35 ? 'low' : p.d < 0.65 ? 'moderate' : 'high'} drag`;
    const lastUse = siteUse(targetSite),
      leakNow = w.leakSimulated ? 45 : 0;
    $('wlt').textContent = w.cycleCount
      ? `Last Water Cycle (Site #${w.lastSite})`
      : 'Last Water Cycle (estimate)';
    $('wlc').textContent =
      `${Math.round(w.cycleCount ? w.burnHistory.at(-1) : sum(Object.values(lastUse)))} units`;
    $('wday').textContent = `${daily(targetSite)} units / day`;
    const max = Math.max(...SITES.map(daily));
    $('wg2').innerHTML = SITES.map((s) => {
      const id = String(s.id).padStart(2, '0'),
        v = daily(s),
        tip = `Site #${id}: ${v} units/day, ${kind(s)}`;
      return `<button class="bar${s == targetSite ? ' sel' : ''}" data-id="${s.id}" title="${tip}" aria-label="${tip}" aria-pressed="${s == targetSite}">
        <span>#${id}</span><i><u style="width:${(v / max) * 100}%"></u></i>
        <span>${v}</span>
        <small>${kind(s)}</small>
        </button>`;
    }).join('');
    $('wal').classList.toggle('hide', !w.spikeDetected);
    $('wx').innerHTML =
      [
        ['Coordinates', `(${targetSite.x}, ${targetSite.y})`],
        ['Worm risk', `${level(targetSite.risk)}, ${fixed(targetSite.risk * 100)}%`],
        ['Terrain drag', `${fixed(p.d * 100)}%`],
        ['Water per mining cycle', p.mine.toFixed(1)],
      ]
        .map(([a, b]) => `<dt>${a}</dt><dd>${b}</dd>`)
        .join('') +
      (mission && mission.run && missionSite != targetSite
        ? `<dt>Mission now drawing water</dt><dd>Site #${missionSite.id}</dd>`
        : '');
    $('wb').textContent = w.shortageLevel.toUpperCase() + ' risk';
    $('wb').style.background = TIERS[w.shortageLevel];
    $('ws').classList.toggle('hide', !w.spikeDetected);
    $('wf').style.cssText =
      `height:${(w.reserve / w.maxReserve) * 100}%;background:${TIERS[w.shortageLevel]}`;
    $('wl').textContent = `${Math.round(w.reserve)} / ${w.maxReserve} units · ${c} cycles left`;
    $('wn').textContent =
      `This site: ${avg.toFixed(1)} per cycle · used ${Math.round(w.totalConsumed)} · cycle ${w.cycleCount} · protected floor ${w.minFloor}`;
    $('wd').innerHTML =
      Object.entries(WATER_USES)
        .map(([k, n]) => `<dt>${n}</dt><dd>${lastUse[k].toFixed(1)}</dd>`)
        .join('') + (leakNow ? `<dt>Unexplained loss</dt><dd>${leakNow.toFixed(1)}</dd>` : '');
    $('wt').innerHTML = w.recommendations.map((t) => `<li>${t}</li>`).join('');
    $('wg').textContent = log;
    $('wk').classList.toggle('on', w.leakSimulated);
    $('wm').classList.toggle('on', w.conserve);
  }
  $('wsel').innerHTML = SITES.map((s) => `<option value="${s.id}">Site #${s.id}</option>`).join('');
  $('wg2').onclick = (e) => {
    const b = e.target.closest('[data-id]');
    if (b) {
      view(+b.dataset.id);
    }
  };
  $('wsel').onchange = (e) => {
    view(+e.target.value);
  };

  function sync() {
    const s = selectedSite || missionSite,
      key = s.id + ':' + missionSite.id;
    if (key != seen) {
      seen = key;
      view(s.id);
    }
  }
  setInterval(() => {
    sync();
    if (mission !== run) {
      run = mission;
      last = 0;
      decoyUsed = evacUsed = false;
    }
    if (mission && mission.run && mission.t - last >= CYCLE_LENGTH) {
      last = mission.t;
      updateWaterCycle();
    }
  }, 100);
  $('wc').onclick = () => updateWaterCycle({ manual: true });
  $('wk').onclick = () => {
    waterState.leakSimulated = !waterState.leakSimulated;
    if (waterState.leakSimulated) updateWaterCycle({ manual: true });
    else {
      waterState.spikeDetected = false;
      render();
    }
  };
  $('wm').onclick = () => {
    waterState.conserve = !waterState.conserve;
    log = waterState.conserve
      ? 'Conservation on: harvesting water cut 20%, cooling cut 40%. Crew and emergency unchanged.'
      : 'Conservation off: normal allocation restored.';
    render();
  };
  $('wr').onclick = resetWater;
  $('br').addEventListener('click', resetWater);
  document.querySelector('[data-go="water"]').addEventListener('click', render);
  window.waterMeter = () => {
    const w = waterState;
    const total = waterPlan(missionSite).total;
    const rate = sum(Object.values(siteUse(missionSite))) + (w.leakSimulated ? 45 : 0);
    return {
      volume: w.reserve,
      cycle: w.cycleCount,
      rate,
      cycles: w.reserve / rate,
      conserve: w.conserve,
      leak: w.spikeDetected,
      budget: Math.max(0, w.reserve - w.minFloor),
      total,
    };
  };
  resetWater();
  sync();
})();
