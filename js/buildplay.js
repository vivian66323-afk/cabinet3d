/* 建造動畫：把目前 3D 場景「一個構件一個構件蓋出來」播一次，拿來錄影或給客戶看。
   順序：地坪 → 牆體 → 樑柱 → 門窗 → 系統櫃（逐片板材）→ 設備家具 → 燈具 → 水電空調 → 天花。
   只是把畫面上現成的物件暫時縮到看不見再依序放大回來，不動專案資料、不進復原、不影響報價與圖面；
   停止或離開時全部還原。播放中若場景被重建（改了櫃體等），就直接結束並還原。 */
(function () {
  const V = () => window.Viewer;
  const M = () => window.Model;
  const HIDE = 0.0001;
  const CATS = {
    floor: ['地坪', '#4f8fd0'], wall: ['牆體', '#d9a12a'], struct: ['樑柱', '#8a7f72'], opening: ['門窗', '#3f9fb8'],
    cab: ['系統櫃', '#d9534f'], furn: ['設備家具', '#5aa469'], lamp: ['燈具', '#e0a100'], mep: ['水電空調', '#7b68c9'],
    ceil: ['天花', '#9aa3ad'], other: ['其他', '#777777']
  };
  const SPEEDS = { fast: ['快', 15], normal: ['標準', 30], slow: ['慢', 60] };
  let THREE = null, hud = null, raf = 0;
  let units = [], shown = 0, t0 = 0, interval = 100, pop = 220, playing = false, active = false;
  let speed = (() => { try { return localStorage.getItem('cab3d.bpspeed') || 'normal'; } catch (e) { return 'normal'; } })();
  if (!SPEEDS[speed]) speed = 'normal';
  const log = [];

  const B = {};
  B.isActive = () => active;

  function hasMesh(o) { let f = false; o.traverse(c => { if (c.isMesh) f = true; }); return f; }

  // 把一個物件包成可動畫的零件：以世界外框的「底部中心」為基準點縮放，看起來像從原地長出來
  function part(obj) {
    if (!obj.parent || !hasMesh(obj)) return null;
    obj.parent.updateWorldMatrix(true, false); obj.updateWorldMatrix(false, true);
    const box = new THREE.Box3().setFromObject(obj);
    if (box.isEmpty() || !isFinite(box.min.x)) return null;
    const ctr = box.getCenter(new THREE.Vector3());
    const pivot = obj.parent.worldToLocal(new THREE.Vector3(ctr.x, box.min.y, ctr.z));
    return { obj, pivot, p0: obj.position.clone(), s0: obj.scale.clone(), anchor: new THREE.Vector3(ctr.x, box.max.y, ctr.z) };
  }
  function setPart(p, s) {
    p.obj.position.copy(p.p0).sub(p.pivot).multiplyScalar(s).add(p.pivot);
    p.obj.scale.copy(p.s0).multiplyScalar(s);
  }

  function collect() {
    const v = V(), src = v.buildParts(), st = window.App.state;
    const buckets = { floor: [], wall: [], struct: [], opening: [], cab: [], furn: [], lamp: [], mep: [], ceil: [], other: [] };
    const push = (cat, objs, label, line) => {
      const parts = objs.map(part).filter(Boolean);
      if (parts.length) buckets[cat].push({ cat, parts, label: label || CATS[cat][0], line });
    };
    src.rooms.forEach(g => {
      const walls = new Map();
      g.children.forEach(o => {
        const u = o.userData;
        if (u.isFloor) push('floor', [o]);
        else if (u.wallIndex != null) { if (!walls.has(u.wallIndex)) walls.set(u.wallIndex, []); walls.get(u.wallIndex).push(o); }
        else if (u.structId) push('struct', [o]);
        else if (u.opening) push('opening', [o]);
        else if (u.ceilGroup) { if (o.visible) o.children.forEach(c => push('ceil', [c])); }   // 天花被隱藏時（鏡頭在上方）就不播
        else if (u.mepGroup) o.children.forEach(c => push('mep', [c]));
        else push('other', [o]);
      });
      [...walls.keys()].sort((a, b) => a - b).forEach(i => push('wall', walls.get(i)));
    });
    // 櫃體：落地的先、吊櫃後；同一層由左到右
    const cabs = st.cabinets.slice().sort((a, b) => (a.hanging ? 1 : 0) - (b.hanging ? 1 : 0) || (a.y || 0) - (b.y || 0) || a.x - b.x || a.z - b.z);
    cabs.forEach(cab => {
      const g = src.cabs.get(cab.id); if (!g) return;
      const name = M().cabName(cab);
      if (cab.kind === 'appl') {
        const item = window.DATA && window.DATA.byCode ? window.DATA.byCode[cab.code] : null;
        const cat = (cab.group || (item && item.group)) === 'lamp' ? 'lamp' : 'furn';
        push(cat, [g], name, `${CATS[cat][0]}｜${name}`);
        return;
      }
      const kids = g.children.filter(hasMesh);
      const before = buckets.cab.length;
      kids.forEach(k => push('cab', [k], name));
      const n = buckets.cab.length - before;
      if (n) buckets.cab[before].line = `系統櫃｜${name}，${n} 片`;
    });
    const out = [];
    ['floor', 'wall', 'struct', 'opening', 'cab', 'furn', 'lamp', 'mep', 'ceil', 'other'].forEach(k => {
      const list = buckets[k]; if (!list.length) return;
      if (!list[0].line) list[0].line = `${CATS[k][0]} × ${list.length}`;
      out.push(...list);
    });
    return out;
  }

  /* ---------- 畫面上的資訊（計數、訊息、標籤、控制列） ---------- */
  function ensureHud() {
    if (hud) return hud;
    const vp = document.getElementById('viewport');
    hud = document.createElement('div'); hud.className = 'bp-hud';
    hud.innerHTML = `
      <div class="bp-mode">建造動畫模式</div>
      <div class="bp-count" id="bpCount"></div>
      <div class="bp-log" id="bpLog"></div>
      <div class="bp-tag" id="bpTag" hidden><svg viewBox="0 0 24 24"><path d="M4 2l15 9-7 1.6L8.5 20z"/></svg><span></span></div>
      <div class="bp-bar">
        <button class="btn primary" data-bp="replay">↻ 重新播放</button>
        <button class="btn" data-bp="stop">■ 停止</button>
        <span class="bp-speed">速度${Object.keys(SPEEDS).map(k => `<button class="btn" data-bp="speed" data-v="${k}">${SPEEDS[k][0]}</button>`).join('')}</span>
        <button class="btn" data-bp="exit">✕ 離開</button>
      </div>`;
    vp.appendChild(hud);
    hud.addEventListener('click', e => {
      const b = e.target.closest('[data-bp]'); if (!b) return;
      const a = b.dataset.bp;
      if (a === 'replay') B.play();
      else if (a === 'stop') B.stop();
      else if (a === 'exit') B.exit();
      else if (a === 'speed') { speed = b.dataset.v; try { localStorage.setItem('cab3d.bpspeed', speed); } catch (er) { /* 無痕 */ } syncHud(); if (playing) retime(); }
    });
    return hud;
  }
  function syncHud() {
    if (!hud) return;
    hud.querySelectorAll('[data-bp="speed"]').forEach(b => b.classList.toggle('primary', b.dataset.v === speed));
    hud.querySelector('[data-bp="stop"]').disabled = !playing;
    hud.querySelector('#bpCount').textContent = `構件 ${shown} / ${units.length}`;
    hud.querySelector('#bpLog').innerHTML = log.slice(-3).map(t => `<div>${t.replace(/[<&]/g, c => ({ '<': '&lt;', '&': '&amp;' }[c]))}</div>`).join('');
    hud.querySelector('#bpLog').hidden = !log.length;
  }
  function placeTag(u) {
    const tag = hud.querySelector('#bpTag');
    if (!u) { tag.hidden = true; return; }
    const a = u.parts[0].anchor, q = V().project(a.x, a.y, a.z), r = hud.getBoundingClientRect();
    if (q.behind) { tag.hidden = true; return; }
    tag.hidden = false;
    tag.style.left = Math.max(4, Math.min(r.width - 40, q.x - r.left)) + 'px';
    tag.style.top = Math.max(4, Math.min(r.height - 30, q.y - r.top)) + 'px';
    tag.style.setProperty('--c', CATS[u.cat][1]);
    tag.querySelector('span').textContent = u.label;
  }

  /* ---------- 播放 ---------- */
  function retime() {
    const now = performance.now();
    const total = SPEEDS[speed][1] * 1000;
    interval = Math.max(12, Math.min(420, total / Math.max(1, units.length)));
    pop = Math.max(160, Math.min(380, interval * 3));
    t0 = now - shown * interval;   // 換速度時從目前進度接著播
  }
  const ease = t => 1 - Math.pow(1 - t, 3);
  function alive() { return units.length && units.every(u => u.parts[0].obj.parent); }
  function restore() { units.forEach(u => { if (u.parts[0].obj.parent) u.parts.forEach(p => setPart(p, 1)); }); }

  function tick() {
    raf = 0;
    if (!playing) return;
    if (!alive()) { finish('場景有變動，建造動畫已結束'); return; }   // 物件被重建了：手上的參照已失效
    const now = performance.now();
    const target = Math.min(units.length, Math.floor((now - t0) / interval) + 1);
    while (shown < target) { const u = units[shown]; u.at = t0 + shown * interval; if (u.line) log.push(u.line); shown++; }
    let busy = false;
    for (let i = Math.max(0, shown - 60); i < shown; i++) {   // 只需照顧最近幾個還在放大的
      const u = units[i]; if (u.done) continue;
      const k = Math.min(1, (now - u.at) / pop);
      u.parts.forEach(p => setPart(p, HIDE + (1 - HIDE) * ease(k)));
      if (k >= 1) u.done = true; else busy = true;
    }
    for (let i = 0; i < shown - 60; i++) if (!units[i].done) { units[i].parts.forEach(p => setPart(p, 1)); units[i].done = true; }
    syncHud(); placeTag(units[shown - 1]);
    if (shown >= units.length && !busy) { finish(`建造完成：共 ${units.length} 個構件`); return; }
    raf = requestAnimationFrame(tick);
  }
  function finish(msg) {
    playing = false; if (raf) cancelAnimationFrame(raf); raf = 0;
    restore();
    if (alive()) shown = units.length; else { units = []; shown = 0; }
    if (hud) { syncHud(); placeTag(null); }
    if (msg) window.App.toast(msg);
  }

  B.play = async function () {
    const App = window.App, v = V();
    if (!App.state.room && !App.state.cabinets.length) { App.toast('場景還是空的，先建立空間或放櫃體再播放'); return; }
    if (!THREE) THREE = await import('three');
    if (playing) finish();
    if (!active) {
      active = true;
      App.select(null); v.setTool('select');
      if (v.ceilEdit) v.setCeilEdit(false);
      document.getElementById('viewport').classList.add('bp-on');
      ensureHud().hidden = false;
      if (window.UI && window.UI.syncToolbar) window.UI.syncToolbar();
    }
    units = collect(); shown = 0; log.length = 0;
    if (!units.length) { App.toast('沒有可以播放的構件'); B.exit(); return; }
    units.forEach(u => { u.done = false; u.parts.forEach(p => setPart(p, HIDE)); });
    playing = true; retime(); syncHud();
    if (!raf) raf = requestAnimationFrame(tick);
  };
  B.stop = function () { if (playing) finish('已停止，場景已還原'); };
  B.exit = function () {
    if (!active) return;
    finish(); active = false; units = []; shown = 0; log.length = 0;
    document.getElementById('viewport').classList.remove('bp-on');
    if (hud) hud.hidden = true;
    if (window.UI && window.UI.syncToolbar) window.UI.syncToolbar();
  };
  B.toggle = function () { if (active) B.exit(); else B.play(); };

  window.addEventListener('keydown', e => { if (active && e.key === 'Escape') { e.stopPropagation(); B.exit(); } }, true);

  window.BuildPlay = B;
})();
