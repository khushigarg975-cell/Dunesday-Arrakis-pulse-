const pageNames = {
  home: 'Dashboard',
  worm: 'Mining operations',
  fin: 'Spice ledger',
  water: 'Water reserves',
};
const formatNumber = (n) => Math.round(n).toLocaleString('en-US');
const pad = (n) => ('' + n).padStart(2, '0');
const missionClock = () => {
  const seconds = Math.round((mission?.t || 0) * 60);
  return pad(Math.floor(seconds / 60)) + ':' + pad(seconds % 60);
};
const mode = () =>
  !mission
    ? 'Standby'
    : mission.paused
      ? 'Paused'
      : { travel: 'In transit', mining: 'Mining', evac: 'Evacuated', done: 'Complete', lost: 'Lost' }[
          mission.state
        ];
const ink = '#33291f',
  orange = '#bf491b',
  red = '#b23721',
  blue = '#126864',
  light = '#eae3d6',
  gold = '#ce8218';
let currentPage = 'home',
  lastStock,
  previous,
  opened = -1,
  logCount = 0;

function note(message, tone = '') {
  const li = document.createElement('li');
  li.className = tone;
  li.innerHTML = `<time>${missionClock()}</time><span></span>`;
  li.lastChild.textContent = message;
  $('events').prepend(li);
  if ($('events').children.length > 40) $('events').lastChild.remove();
  $('eventCount').textContent = ++logCount;
}

function navigate() {
  const hash = location.hash.slice(1);
  currentPage = Object.hasOwn(pageNames, hash) ? hash : 'home';
  for (const key in pageNames) $(key).classList.toggle('hide', currentPage !== key);
  document.querySelectorAll('nav a').forEach((a) => {
    if (a.hash === '#' + currentPage) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  });
  document.title = 'Arrakis Pulse | ' + pageNames[currentPage];
  $('viewName').textContent = pageNames[currentPage];
  hideMenu();
  if (currentPage === 'fin') drawLedger();
  if (currentPage === 'home') {
    inspecting = false;
    selectedSite = missionSite;
    $('mapHost').append(canvas);
  }
  if (currentPage === 'worm') {
    $('fullMap').append(canvas);
    renderMining();
  }
  draw();
  syncReadings();
  scrollTo(0, 0);
}

function pickSite(id) {
  if (mission?.run) return;
  if (missionSite.id !== +id) {
    chosenSite = selectedSite = SITES[id - 1];
    inspecting = false;
    reset();
    note(`Selected Site ${pad(id)} · ${missionSite.amt} units of spice`);
  }
  syncReadings();
}

function setHtml(id, value) {
  const el = $(id);
  if (el._render !== value) {
    el.innerHTML = value;
    el._render = value;
  }
}

function saleDetail() {
  const item = evaluateSales()[opened];
  if (!item) return;
  const { r, t, risk, final, why, act } = item;
  $('saleTitle').textContent = 'Sale ' + pad(opened + 1);
  setHtml(
    'reviewData',
    `<h3>${SELLERS[r.s]}</h3>
      <p>${r.q} units × ${r.p} · ${r.b} · ${r.t}</p>
      <dl>
      <dt>Seller trust</dt><dd>${t}</dd>
      <dt>Risk points</dt><dd>${risk}</dd>
      <dt>Recommendation</dt><dd>${final} · ${act}</dd>
      </dl>
      <p>${why.charAt(0).toUpperCase()}${why.slice(1)}.</p>`
  );
}
$('queue').onclick = (e) => {
  const item = e.target.closest('[data-sale]');
  if (item) {
    opened = +item.dataset.sale;
    saleDetail();
    $('reviewSale').showModal();
  }
};
$('decisions').onclick = (e) => {
  if (e.target.tagName !== 'BUTTON') return;
  ledger[opened].done = e.target.textContent;
  note(`Sale ${pad(opened + 1)} · ${ledger[opened].done}`);
  $('reviewSale').close();
  drawLedger();
  syncReadings();
};

function circle(p, color, label) {
  return `<g transform="translate(51,28)">
      <circle r="23" fill="none" stroke="${light}" stroke-width="6"/>
      <circle r="23" stroke="${color}" stroke-width="6" fill="none" pathLength="100" stroke-dasharray="${p * 100} 100" transform="rotate(-90)"/>
      <text text-anchor="middle" y="4" font-size="12" font-family="JB" fill="${ink}">${label}</text></g>`;
}

function readDashboard(w, items) {
  const site = missionSite,
    stock = spiceStock(),
    warn = items.filter((a) => a.state !== 'Approve').sort((a, b) => b.final - a.final),
    blocked = warn.filter((a) => a.state === 'Block').length;
  const risk = mission
    ? Math.exp(-Math.min(...estimates.map((p) => distance(site.x, site.y, p.x, p.y))) / 13.5)
    : site.risk;
  const color = tier(risk).c;
  renderStock(site, stock);
  renderReserve(w);
  renderRisk(site, risk, color);
  renderSales(items, warn, blocked);
  renderMission(site, w);
  renderBudget(w);
  renderSites(site);
}

function renderStock(site, stock) {
  setHtml('stock', formatNumber(stock) + ' <sub>units</sub>');
  setHtml('stockNote', `+${Math.floor(mission?.mined || 0)} mined this mission`);
  setHtml(
    'oreChart',
    SITES.map(
      (s, i) =>
        `<rect x="${i * 7.4 + 1}" y="${53 - s.amt / 19}" width="5" height="${s.amt / 19}" rx="1" fill="${s === site ? orange : '#dfb991'}"/>`
    ).join('')
  );
  $('oreChart').parentElement.title = 'Spice at each deposit, Sites 1–11';
}

function renderReserve(w) {
  setHtml('pr', formatNumber(w.volume) + ' <sub>/ 1,000</sub>');
  setHtml('remaining', w.leak ? 'Leak detected' : w.cycles.toFixed(1) + ' cycles remaining');
  setHtml(
    'waterChart',
    circle(w.volume / 1000, w.volume > 150 ? blue : red, Math.round(w.volume / 10) + '%')
  );
}

function renderRisk(site, risk, color) {
  setHtml('wormRisk', Math.round(100 * risk) + '% <sub>' + tier(risk).n + '</sub>');
  setHtml('riskNote', `Site ${pad(site.id)} · ${estimates.length} worms tracked`);
  setHtml(
    'riskChart',
    `<path d="M8 45A33 33 0 0 1 74 45" stroke="${light}" stroke-width="7" fill="none"/>
      <path d="M8 45A33 33 0 0 1 74 45" pathLength="100" stroke-dasharray="${risk * 100} 100" stroke="${color}" stroke-width="7" fill="none"/>
      <path d="M41 45L17 45" stroke="${ink}" transform="rotate(${risk * 180} 41 45)" stroke-width="3"/>
      <circle cx="41" cy="45" r="4" fill="${ink}"/>`
  );
}

function renderSales(items, warn, blocked) {
  setHtml('flagged', warn.length + ' <sub>/ ' + items.length + '</sub>');
  const broken = !$('banner').classList.contains('hide');
  setHtml(
    'saleNote',
    broken ? 'Ledger integrity alert' : warn.length - blocked + ' to review · ' + blocked + ' blocked'
  );
  $('saleNote').classList.toggle('danger', broken);
  setHtml(
    'salesChart',
    items
      .slice(-8)
      .map(
        (s, i) =>
          `<rect x="${i * 10 + 2}" y="${52 - Math.max(5, s.final * 0.5)}" rx="2" width="7" height="${Math.max(5, s.final * 0.5)}" fill="${{ Approve: blue, Block: red, Investigate: gold }[s.state]}"/>`
      )
      .join('')
  );
  $('salesChart').parentElement.title = 'Risk scores of recent sales';
  setHtml(
    'queue',
    warn
      .slice(0, 3)
      .map(
        ({ r, i, final, state }) =>
          `<button data-sale="${i}">
            <span>${SELLERS[r.s]}<small>#${pad(i + 1)} · ${r.q} units</small></span>
            <b class="${state === 'Block' ? 'stop' : 'warn'}">${final} · ${state === 'Block' ? 'Block' : 'Review'}</b>
            </button>`
      )
      .join('') || '<p>No sales flagged</p>'
  );
}

function renderMission(site, w) {
  $('pick').value = site.id;
  $('pick').disabled = !!mission?.run;
  setHtml('rank', '#' + site.pri + ' of 11');
  setHtml('phase', mode());
  setHtml('yield', site.amt + ' <sub>units</sub>');
  setHtml('length', site.rt.len.toFixed(1) + ' <sub>cells</sub>');
  const eta = Math.round(mission?.window ?? (decoysArmed ? site.after : site.win)),
    need = Math.round(mission?.remaining ?? site.need),
    max = Math.max(need, eta);
  setHtml('need', need + ' min');
  setHtml('window', eta + ' min');
  $('needBar').style.width = (need / max) * 100 + '%';
  $('arrivalBar').style.width = (eta / max) * 100 + '%';
  $('arrivalBar').style.background = eta >= need ? blue : red;
  $('decoy').setAttribute('aria-checked', decoysArmed);
  $('conserve').setAttribute('aria-checked', w.conserve);
  const summary =
    mission?.state === 'mining'
      ? formatNumber(mission.mined) +
        ' of ' +
        site.amt +
        ' units mined · ' +
        (decoysArmed ? sensorSwitches + ' sensor handoffs' : 'Sensors off')
      : mission
        ? $('st').textContent
        : eta < need
          ? `Worm arrives ${need - eta} min too early.`
          : eta - need + ' min to spare' + (decoysArmed ? ' with ' + site.nd + ' decoys.' : '.');
  setHtml('prediction', summary);
  $('prediction').classList.toggle(
    'danger',
    mission ? ['lost', 'evac'].includes(mission.state) : eta < need
  );
  $('progress').firstElementChild.style.width = (mission ? mission.mined / site.amt : 0) * 100 + '%';
}

function renderBudget(w) {
  const balance = w.budget - w.total;
  setHtml('drawWater', formatNumber(mission ? w.volume : w.total));
  setHtml('drawLabel', mission ? 'units remaining' : 'units planned');
  $('demand').style.width = Math.min(100, (mission ? w.volume : w.total) / 10) + '%';
  $('demand').nextElementSibling.style.left = (mission ? 15 : w.budget / 10) + '%';
  $('demand').style.background = (mission ? w.volume <= 150 : balance < 0) ? orange : blue;
  setHtml(
    'headroom',
    w.leak
      ? 'Leak detected · check supply'
      : mission
        ? formatNumber(w.budget) + ' available above reserve'
        : formatNumber(Math.abs(balance)) +
          (balance < 0 ? ' over budget' : ' below budget') +
          ' · ' +
          formatNumber(w.budget) +
          ' available'
  );
  $('headroom').classList.toggle('danger', w.leak || (!mission && balance < 0));
}

function renderSites(site) {
  setHtml(
    'leaders',
    rankedSites
      .slice(0, 5)
      .map(
        (s) =>
          `<tr data-id="${s.id}" class="${site === s ? 'picked' : ''}">
            <td>${pad(s.pri)}</td>
            <td><button ${mission?.run ? 'disabled' : ''}>Site ${pad(s.id)}</button></td>
            <td><i class="mini"><u style="width:${s.amt / 9}%"></u></i>${s.amt}</td>
            <td>
            <b class="spot" style="background:${tier(s.risk).c}"></b>${Math.round(s.risk * 100)}%</td>
            <td>${s.rt.cost.toFixed(1)}</td>
            <td>${s.score.toFixed(1)}</td>
            </tr>`
      )
      .join('')
  );
}

function syncReadings() {
  const w = waterMeter(),
    stock = spiceStock();
  $('target').value = missionSite.id;
  for (const id of ['bs', 'target', 'im']) $(id).disabled = !!mission?.run;
  setHtml('bs', mission?.run ? 'In progress' : mission ? 'Restart mission' : 'Start mission');
  setHtml('wk', w.leak && $('wk').classList.contains('on') ? 'Stop leak' : 'Simulate leak');
  setHtml('wm', w.conserve ? 'End conservation' : 'Conserve water');
  setHtml('time', missionClock());
  setHtml(
    'launch',
    mission?.run
      ? mission.paused
        ? '▶ &nbsp; Resume'
        : 'Ⅱ &nbsp; Pause'
      : '▶ &nbsp; ' + (mission ? 'Restart mission' : 'Start mission')
  );
  const state = {
    sales: ledger.length,
    broken: !$('banner').classList.contains('hide'),
    phase: mode(),
    armed: decoysArmed,
    conserve: w.conserve,
    leak: w.leak,
    cycle: w.cycle,
  };
  if (previous) {
    if (state.broken && !previous.broken) note('Ledger mismatch at sale 02', 'danger');
    if (state.sales > previous.sales && previous.sales >= 7)
      note(`New sale recorded · ${state.sales} total`);
    if (state.phase !== previous.phase) note(`Site ${pad(missionSite.id)} · ${state.phase}`);
    if (state.armed !== previous.armed) note('Sensor chain ' + (decoysArmed ? 'armed' : 'disarmed'));
    if (w.conserve !== previous.conserve) note('Conservation ' + (w.conserve ? 'enabled' : 'disabled'));
    if (w.leak !== previous.leak)
      note(w.leak ? 'Water leak detected' : 'Leak cleared', w.leak ? 'danger' : '');
    if (w.cycle > previous.cycle) note(`Water cycle ${w.cycle} · ${formatNumber(w.volume)} units left`);
  }
  previous = state;
  if (currentPage === 'home') readDashboard(w, evaluateSales());
  if ($('reviewSale').open) saleDetail();
  if (stock !== lastStock && currentPage === 'fin' && !$('ft').contains(document.activeElement)) {
    lastStock = stock;
    drawLedger();
  }
}
$('target').innerHTML = $('pick').innerHTML = rankedSites
  .map((s) => `<option value="${s.id}">Site ${pad(s.id)}</option>`)
  .join('');
$('target').onchange = $('pick').onchange = (e) => pickSite(e.target.value);
$('leaders').onclick = (e) => {
  const r = e.target.closest('tr');
  if (r) pickSite(r.dataset.id);
};
$('help').onclick = () => $('guide').showModal();
$('decoy').onclick = () => {
  $('bd').click();
  syncReadings();
};
$('conserve').onclick = () => {
  $('wm').click();
  syncReadings();
};
$('layers').onclick = () => {
  zones = !zones;
  $('layers').setAttribute('aria-pressed', zones);
  draw();
};
$('launch').onclick = () => {
  if (!mission?.run) $('bs').click();
  else if (mission.paused) {
    mission.paused = false;
    mission.h = setInterval(tick, 100);
  } else {
    clearInterval(mission.h);
    mission.paused = true;
  }
  syncReadings();
};
$('restart').onclick = () => {
  $('br').click();
  syncReadings();
};
$('br').addEventListener('click', () => note('Mission and water reset'));
$('newSale').onclick = () => $('sale').showModal();
$('cancel').onclick = () => $('sale').close();
$('tb').onkeydown = (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    e.target.click();
  }
};
$('ft').onchange = (e) => {
  const a = e.target;
  if (a.matches('select')) {
    ledger[+a.dataset.i].done = a.value;
    drawLedger();
  }
};
addEventListener('hashchange', navigate);
document.querySelectorAll('a[href^="#"]').forEach((link) =>
  link.addEventListener('click', (e) => {
    if (e.metaKey || e.altKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    if (location.hash !== link.hash) history.pushState(null, '', link.hash);
    navigate();
  })
);
note(SENSORS.length + ' sensors online · ' + estimates.length + ' worm estimates');
note(`Site ${pad(rankedSites[0].id)} ranked first of ${rankedSites.length} deposits`);
note(
  `Water demand exceeds budget by ${formatNumber(waterMeter().total - waterMeter().budget)} units`,
  'danger'
);
navigate();
setInterval(syncReadings, 250);
