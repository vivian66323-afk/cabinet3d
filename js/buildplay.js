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
    // 畫面上只顯示平面圖的「編號 N」，不顯示型錄代號或型號（Vivian 2026-12-20）；沒編號的（不列入明細表）只寫櫃體／設備
    const nos = window.Drawings && window.Drawings.cabNumbers ? window.Drawings.cabNumbers(st.cabinets) : new Map();
    cabs.forEach(cab => {
      const g = src.cabs.get(cab.id); if (!g) return;
      const no = nos.get(cab.id), name = no ? `編號 ${no}` : (cab.kind === 'appl' ? '設備' : '櫃體');
      if (cab.kind === 'appl') {
        const item = window.DATA && window.DATA.byCode ? window.DATA.byCode[cab.code] : null;
        const cat = (cab.group || (item && item.group)) === 'lamp' ? 'lamp' : 'furn';
        push(cat, [g], name, name);
        return;
      }
      const kids = g.children.filter(hasMesh);
      const before = buckets.cab.length;
      kids.forEach(k => push('cab', [k], name));
      const n = buckets.cab.length - before;
      if (n) buckets.cab[before].line = `${name}｜${n} 片`;
    });
    const out = [];
    ['floor', 'wall', 'struct', 'opening', 'cab', 'furn', 'lamp', 'mep', 'ceil', 'other'].forEach(k => {
      const list = buckets[k]; if (!list.length) return;
      if (!list[0].line) list[0].line = `${CATS[k][0]} × ${list.length}`;
      out.push(...list);
    });
    return out;
  }

  /* 空間名稱：播放時把各空間的名稱標在地板上（影片要看得出哪裡是客廳、主臥…）。
     房間有設分區名稱（room.labels）就用分區的，沒有就用房間名稱放在中心 */
  function roomLabels() {
    const st = window.App.state, out = [];
    (st.rooms && st.rooms.length ? st.rooms : (st.room ? [st.room] : [])).forEach(r => {
      if (r.labels && r.labels.length) r.labels.forEach(l => { if (l.text) out.push({ t: l.text, x: l.x, z: l.z }); });
      else if (r.name && r.points && r.points.length) { const n = r.points.length; out.push({ t: r.name, x: r.points.reduce((a, p) => a + p[0] / n, 0), z: r.points.reduce((a, p) => a + p[1] / n, 0) }); }
    });
    return out;
  }
  let roomRaf = 0;
  function roomLoop() {
    roomRaf = 0; if (!active || !hud) return;
    const box = hud.querySelector('#bpRooms'), list = shown > 0 || !playing ? roomLabels() : [], r = hud.getBoundingClientRect();
    while (box.children.length < list.length) box.appendChild(document.createElement('div'));
    while (box.children.length > list.length) box.lastChild.remove();
    list.forEach((l, i) => { const el = box.children[i], q = V().project(l.x, 0, l.z); el.textContent = l.t; el.hidden = !!q.behind; el.style.left = (q.x - r.left) + 'px'; el.style.top = (q.y - r.top) + 'px'; });
    roomRaf = requestAnimationFrame(roomLoop);
  }

  /* ---------- 畫面上的資訊（計數、訊息、標籤、控制列） ---------- */
  function ensureHud() {
    if (hud) return hud;
    const vp = document.getElementById('viewport');
    hud = document.createElement('div'); hud.className = 'bp-hud';
    hud.innerHTML = `
      <div class="bp-mode">建造動畫模式</div>
      <div class="bp-rooms" id="bpRooms"></div>
      <div class="bp-count" id="bpCount"></div>
      <div class="bp-log" id="bpLog"></div>
      <div class="bp-tag" id="bpTag" hidden><svg viewBox="0 0 24 24"><path d="M4 2l15 9-7 1.6L8.5 20z"/></svg><span></span></div>
      <div class="bp-bar">
        <button class="btn primary" data-bp="replay">↻ 重新播放</button>
        <button class="btn" data-bp="stop">■ 停止</button>
        <span class="bp-speed">速度${Object.keys(SPEEDS).map(k => `<button class="btn" data-bp="speed" data-v="${k}">${SPEEDS[k][0]}</button>`).join('')}</span>
        <button class="btn" data-bp="rec" title="直式錄影版面：畫面變成手機直式 9:16，只留模型、標題和字幕，客戶名稱不入鏡；可以直接錄成影片檔">▯ 直式錄影版面</button>
        <button class="btn" data-bp="exit">✕ 離開</button>
      </div>`;
    vp.appendChild(hud);
    hud.addEventListener('click', e => {
      const b = e.target.closest('[data-bp]'); if (!b) return;
      const a = b.dataset.bp;
      if (a === 'replay') B.play();
      else if (a === 'stop') B.stop();
      else if (a === 'exit') B.exit();
      else if (a === 'rec') setRec(true);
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
    syncStage();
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
    if (shown >= units.length && !busy) { finish(`建造完成：共 ${units.length} 個構件`, true); return; }
    raf = requestAnimationFrame(tick);
  }
  function finish(msg, natural) {
    playing = false; if (raf) cancelAnimationFrame(raf); raf = 0;
    if (recorder) { clearTimeout(recEnd); if (natural) recEnd = setTimeout(stopRec, 2000); else stopRec(); }   // 錄影中：蓋完多停 2 秒再收尾；中途停止就直接存檔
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
    if (!roomRaf) roomRaf = requestAnimationFrame(roomLoop);
  };
  B.stop = function () { if (playing) finish('已停止，場景已還原'); };
  B.exit = function () {
    if (!active) return;
    finish(); setRec(false); active = false; units = []; shown = 0; log.length = 0;
    document.getElementById('viewport').classList.remove('bp-on');
    if (hud) hud.hidden = true;
    if (window.UI && window.UI.syncToolbar) window.UI.syncToolbar();
  };
  B.toggle = function () { if (active) B.exit(); else B.play(); };

  /* ---------- 直式錄影版面（9:16）----------
     把 3D 畫面＋標題＋字幕合成到一張 1080×1920 的畫布上顯示：看到的就是錄到的，客戶名稱與左右面板都不入鏡。
     可以用螢幕錄影，也可以按「錄成影片檔」直接下載。3D 視窗疊在畫布正下方，所以滑鼠照樣能轉動模型。 */
  const RW = 1080, RH = 1920, RTOP = 330, RMH = 1260;
  const FONT = '"Microsoft JhengHei", "PingFang TC", "Noto Sans TC", sans-serif';
  const TXT = { title: '一片一片，把家蓋出來', cap: '每一片板材，都先在電腦裡蓋過一次' };
  const getTxt = k => { try { const v = localStorage.getItem('cab3d.bprec.' + k); return v == null ? TXT[k] : v; } catch (e) { return TXT[k]; } };
  const setTxt = (k, v) => { try { localStorage.setItem('cab3d.bprec.' + k, v); } catch (e) { /* 無痕 */ } };
  let backdrop = null, stage = null, cv2 = null, cx = null, recOn = false, recRaf = 0, recorder = null, chunks = [], recEnd = 0, vpCss = null;

  function ensureStage() {
    if (stage) return stage;
    stage = document.createElement('div'); stage.className = 'bp-stage';
    const escA = t => t.replace(/[&"<]/g, c => ({ '&': '&amp;', '"': '&quot;', '<': '&lt;' }[c]));
    stage.innerHTML = `
      <canvas class="bp-stage-cv" width="${RW}" height="${RH}"></canvas>
      <div class="bp-panel">
        <h3>直式錄影版面（9:16）</h3>
        <p>左邊畫面就是影片內容。滑鼠可以直接在模型上拖曳、滾輪，調整角度和遠近。</p>
        <label>標題<input type="text" data-t="title" maxlength="24" value="${escA(getTxt('title'))}"></label>
        <label>字幕<input type="text" data-t="cap" maxlength="30" value="${escA(getTxt('cap'))}"></label>
        <div class="bp-row"><button class="btn primary" data-bp="record">● 錄成影片檔</button></div>
        <p class="bp-note" id="bpRecNote">按下後會自動從頭播一次，蓋完自動下載影片檔。</p>
        <div class="bp-row"><button class="btn" data-bp="replay">↻ 重新播放</button><button class="btn" data-bp="stop">■ 停止</button></div>
        <div class="bp-row">速度${Object.keys(SPEEDS).map(k => `<button class="btn" data-bp="speed" data-v="${k}">${SPEEDS[k][0]}</button>`).join('')}</div>
        <div class="bp-row"><button class="btn" data-bp="back">← 回一般版面</button><button class="btn" data-bp="exit">✕ 離開</button></div>
      </div>`;
    backdrop = document.createElement('div'); backdrop.className = 'bp-backdrop'; document.body.appendChild(backdrop);
    document.body.appendChild(stage);
    cv2 = stage.querySelector('canvas'); cx = cv2.getContext('2d');
    stage.addEventListener('click', e => {
      const b = e.target.closest('[data-bp]'); if (!b) return;
      const a = b.dataset.bp;
      if (a === 'record') B.record();
      else if (a === 'replay') B.play();
      else if (a === 'stop') B.stop();
      else if (a === 'back') setRec(false);
      else if (a === 'exit') B.exit();
      else if (a === 'speed') { speed = b.dataset.v; try { localStorage.setItem('cab3d.bpspeed', speed); } catch (er) { /* 無痕 */ } syncHud(); if (playing) retime(); }
    });
    stage.addEventListener('input', e => { const k = e.target.dataset && e.target.dataset.t; if (k) setTxt(k, e.target.value); });
    stage.addEventListener('keydown', e => { if (e.target.tagName === 'INPUT' && e.key !== 'Escape') e.stopPropagation(); });   // 打字時不要觸發系統的快速鍵
    window.addEventListener('resize', () => { if (recOn) layoutStage(); });
    return stage;
  }
  function layoutStage() {
    const vp = document.getElementById('viewport'), r = cv2.getBoundingClientRect();
    vp.style.cssText = `position:fixed;left:${r.left}px;top:${r.top + r.height * RTOP / RH}px;width:${r.width}px;height:${r.height * RMH / RH}px;z-index:8999;`;
  }
  function syncStage() {
    if (!stage || !recOn) return;
    stage.querySelectorAll('[data-bp="speed"]').forEach(b => b.classList.toggle('primary', b.dataset.v === speed));
    stage.querySelector('[data-bp="stop"]').disabled = !playing;
    const rb = stage.querySelector('[data-bp="record"]');
    rb.textContent = recorder ? '■ 結束錄影並存檔' : '● 錄成影片檔';
    rb.classList.toggle('bp-recording', !!recorder);
  }
  function setRec(on) {
    on = !!on; if (on === recOn) return;
    const vp = document.getElementById('viewport');
    if (on) {
      if (!active) return;
      ensureStage().hidden = false; backdrop.hidden = false; recOn = true;
      vpCss = vp.style.cssText; layoutStage(); syncStage();
      if (!recRaf) recRaf = requestAnimationFrame(recLoop);
    } else {
      if (recorder) stopRec();
      recOn = false; if (recRaf) cancelAnimationFrame(recRaf); recRaf = 0;
      vp.style.cssText = vpCss || ''; vpCss = null;
      if (stage) { stage.hidden = true; backdrop.hidden = true; }
    }
  }
  B.isRecLayout = () => recOn;
  B.setRecLayout = setRec;

  function fitText(t, size, weight, maxW) {
    do { cx.font = `${weight} ${size}px ${FONT}`; if (cx.measureText(t).width <= maxW) break; size -= 2; } while (size > 20);
  }
  function pill(x, y, w, h, r, fill) { cx.beginPath(); cx.roundRect(x, y, w, h, r); cx.fillStyle = fill; cx.fill(); }
  function drawStage() {
    const src = document.querySelector('#viewport canvas');
    cx.fillStyle = '#26211d'; cx.fillRect(0, 0, RW, RH);
    if (src && src.width) cx.drawImage(src, 0, RTOP, RW, RMH);
    cx.textAlign = 'center'; cx.textBaseline = 'alphabetic';
    // 上方：品牌＋標題
    cx.fillStyle = '#c9a45c'; cx.font = `500 32px ${FONT}`;
    cx.fillText('菩 語 國 際 設 計　PURELY DESIGN', RW / 2, 128);
    cx.fillStyle = '#ffffff'; fitText(getTxt('title'), 72, 700, RW - 120);
    cx.fillText(getTxt('title'), RW / 2, 228);
    cx.fillStyle = '#c9a45c'; cx.fillRect(RW / 2 - 60, 262, 120, 4);
    // 空間名稱（標在地板位置）
    if (src && (shown > 0 || !playing)) {
      const vr0 = src.getBoundingClientRect(); cx.font = `600 30px ${FONT}`;
      roomLabels().forEach(l => {
        const q = V().project(l.x, 0, l.z); if (q.behind) return;
        const x = (q.x - vr0.left) / vr0.width * RW, y = RTOP + (q.y - vr0.top) / vr0.height * RMH;
        if (y < RTOP + 30 || y > RTOP + RMH - 30) return;
        const w = cx.measureText(l.t).width + 36;
        pill(x - w / 2, y - 25, w, 50, 25, 'rgba(38,33,29,.78)'); cx.fillStyle = '#fff'; cx.fillText(l.t, x, y + 11);
      });
    }
    // 構件計數
    const total = units.length, cnt = `構件 ${shown} / ${total}`;
    cx.font = `600 34px ${FONT}`; const cw = cx.measureText(cnt).width + 56;
    pill(RW - cw - 28, RTOP + 26, cw, 62, 31, 'rgba(38,33,29,.86)');
    cx.fillStyle = '#fff'; cx.fillText(cnt, RW - 28 - cw / 2, RTOP + 69);
    // 跟著構件走的標籤：目前這個最清楚，前幾個不同名稱的慢慢淡掉
    if (playing && shown) {
      const vr = src.getBoundingClientRect(), seen = new Set(), list = [];
      for (let i = shown - 1; i >= 0 && list.length < 4 && i > shown - 80; i--) { const u = units[i]; if (!seen.has(u.label)) { seen.add(u.label); list.push(u); } }
      list.reverse().forEach((u, k) => {
        const a = u.parts[0].anchor, q = V().project(a.x, a.y, a.z); if (q.behind) return;
        const x = (q.x - vr.left) / vr.width * RW, y = RTOP + (q.y - vr.top) / vr.height * RMH;
        if (y < RTOP + 10 || y > RTOP + RMH - 60) return;
        const col = CATS[u.cat][1];
        cx.globalAlpha = [1, 0.6, 0.4, 0.25][list.length - 1 - k];
        cx.beginPath(); cx.moveTo(x, y); cx.lineTo(x + 30, y + 18); cx.lineTo(x + 16, y + 22); cx.lineTo(x + 9, y + 36); cx.closePath();
        cx.fillStyle = col; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = '#fff'; cx.stroke();
        let lab = u.label; cx.font = `600 30px ${FONT}`;
        while (lab.length > 4 && cx.measureText(lab).width > 420) lab = lab.slice(0, -2) + '…';
        const w = cx.measureText(lab).width + 36, lx = Math.max(8, Math.min(RW - w - 8, x + 22));
        pill(lx, y + 30, w, 50, 14, col); cx.fillStyle = '#fff'; cx.textAlign = 'left'; cx.fillText(lab, lx + 18, y + 66); cx.textAlign = 'center';
        cx.globalAlpha = 1;
      });
    }
    // 下方：字幕＋目前在蓋什麼
    const done = total && shown >= total && !playing;
    const cap = done ? `${total} 個構件，蓋好了` : getTxt('cap');
    cx.fillStyle = '#ffffff'; fitText(cap, 52, 700, RW - 120); cx.fillText(cap, RW / 2, RTOP + RMH + 118);
    const line = done ? '' : (log[log.length - 1] || '');
    if (line) { cx.fillStyle = '#c9a45c'; fitText(line, 30, 500, RW - 120); cx.fillText(line, RW / 2, RTOP + RMH + 180); }
    cx.fillStyle = 'rgba(255,255,255,.45)'; cx.font = `400 24px ${FONT}`;
    cx.fillText('菩語繪圖系統　實際畫面', RW / 2, RH - 56);
  }
  function recLoop() { recRaf = 0; if (!recOn) return; drawStage(); recRaf = requestAnimationFrame(recLoop); }

  function stopRec() { clearTimeout(recEnd); if (recorder && recorder.state !== 'inactive') recorder.stop(); }
  function saveVideo(blob, ext) {
    const d = new Date(), p = n => String(n).padStart(2, '0'), a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `菩語_建造動畫_${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}.${ext}`;
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    window.App.toast('影片已下載：' + a.download);
  }
  /* 標準 MP4 錄影（WebCodecs＋mp4-muxer）：固定 30 格／秒、H.264、索引在檔頭、附一條無聲音軌。
     瀏覽器內建的 MediaRecorder 存出來是「分段式 MP4」（沒有總長度、格數不固定、沒有音軌），剪輯軟體和社群上傳常常讀不了，所以改成自己一格一格編。
     回傳的物件和 MediaRecorder 一樣有 state／stop()；瀏覽器不支援時回傳 null，由呼叫端退回 MediaRecorder */
  async function mp4Recorder() {
    const FPS = 30, SR = 44100, W = cv2.width, H = cv2.height;
    const vcfg = { codec: 'avc1.640028', width: W, height: H, bitrate: 10e6, framerate: FPS };
    const acfg = { codec: 'mp4a.40.2', sampleRate: SR, numberOfChannels: 2, bitrate: 96000 };
    let audioOK = false;
    try {
      if (!window.VideoEncoder || !window.VideoFrame || !(await VideoEncoder.isConfigSupported(vcfg)).supported) return null;
      await window.Lazy.load('mp4mux');
      if (!window.Mp4Muxer) return null;
      audioOK = !!window.AudioEncoder && !!window.AudioData && (await AudioEncoder.isConfigSupported(acfg)).supported;
    } catch (e) { return null; }
    const MM = window.Mp4Muxer;
    const muxer = new MM.Muxer({ target: new MM.ArrayBufferTarget(), fastStart: 'in-memory', video: { codec: 'avc', width: W, height: H, frameRate: FPS }, ...(audioOK ? { audio: { codec: 'aac', sampleRate: SR, numberOfChannels: 2 } } : {}) });
    let failed = null, n = 0;
    const venc = new VideoEncoder({ output: (c, m) => muxer.addVideoChunk(c, m), error: e => { failed = e; } });
    venc.configure(vcfg);
    const t0 = performance.now();
    // 照實際經過的時間補格：時間戳一律是 n/30 秒，畫面來不及更新就重複上一格，確保格數固定
    const tick = () => {
      if (failed || venc.state !== 'configured') return;
      const want = Math.floor((performance.now() - t0) * FPS / 1000) + 1;
      for (let k = 0; n < want && k < 6; k++, n++) { const f = new VideoFrame(cv2, { timestamp: Math.round(n * 1e6 / FPS), duration: Math.round(1e6 / FPS) }); venc.encode(f, { keyFrame: n % 60 === 0 }); f.close(); }
    };
    tick();
    const timer = setInterval(tick, 1000 / 60);
    const rec = { state: 'recording', mp4: true };
    rec.stop = async function () {
      if (rec.state === 'inactive') return; rec.state = 'inactive'; clearInterval(timer);
      try {
        tick(); await venc.flush(); venc.close();
        if (failed) throw failed;
        if (audioOK) {   // 無聲音軌，長度和畫面一樣
          const aenc = new AudioEncoder({ output: (c, m) => muxer.addAudioChunk(c, m), error: e => { failed = e; } });
          aenc.configure(acfg);
          const total = Math.ceil(n / FPS * SR);
          for (let s = 0; s < total; s += SR) { const fr = Math.min(SR, total - s), ad = new AudioData({ format: 'f32-planar', sampleRate: SR, numberOfFrames: fr, numberOfChannels: 2, timestamp: Math.round(s / SR * 1e6), data: new Float32Array(fr * 2) }); aenc.encode(ad); ad.close(); }
          await aenc.flush(); aenc.close();
          if (failed) throw failed;
        }
        muxer.finalize();
        saveVideo(new Blob([muxer.target.buffer], { type: 'video/mp4' }), 'mp4');
      } catch (e) { console.error(e); window.App.toast('影片存檔失敗：' + (e && e.message || e)); }
      recorder = null; syncStage();
    };
    return rec;
  }
  B.record = async function () {
    if (recorder) { stopRec(); return; }
    if (!recOn) return;
    if (playing) finish();
    let rec = await mp4Recorder();
    if (!rec) {   // 舊瀏覽器：退回 MediaRecorder（存出來是分段式 MP4 或 WebM）
      const mime = window.MediaRecorder && ['video/mp4;codecs=avc1.640028', 'video/mp4', 'video/webm;codecs=vp9', 'video/webm'].find(m => MediaRecorder.isTypeSupported(m));
      if (!mime) { window.App.toast('這個瀏覽器不支援直接錄成影片檔，請改用螢幕錄影（Win＋Alt＋R）'); return; }
      rec = new MediaRecorder(cv2.captureStream(30), { mimeType: mime, videoBitsPerSecond: 12e6 });
      chunks = [];
      rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
      rec.onstop = () => { recorder = null; syncStage(); saveVideo(new Blob(chunks, { type: mime.split(';')[0] }), mime.indexOf('mp4') > 0 ? 'mp4' : 'webm'); };
      rec.start(500);
    }
    recorder = rec; syncStage();
    await B.play();
  };

  window.addEventListener('keydown', e => { if (active && e.key === 'Escape') { e.stopPropagation(); B.exit(); } }, true);

  window.BuildPlay = B;
})();
