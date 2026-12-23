/* 櫃體 / 空間資料模型與 3D 建構 */
(function () {
  const D = window.DATA;
  const B = D.BOARD;
  let THREE;
  const uid = (p = 'c') => p + Math.random().toString(36).slice(2, 9);

  /* ================= 資料 ================= */
  function rowsWithFiller(cab) {
    const sum = cab.fronts.reduce((s, r) => s + r.h, 0);
    const rows = cab.fronts.map(r => ({ ...r }));
    const rest = Math.round(cab.h / 10 - sum);
    if (rest > 0) rows.unshift({ t: 'O', h: rest, filler: true });
    return rows;
  }

  // 依門片配置產生預設層板（shelf.y = 層板底面距櫃體底部 mm）
  function genShelves(cab) {
    const shelves = [];
    if (cab.kind === 'desk' || cab.kind === 'appl' || cab.kind === 'filler') return shelves;
    if (cab.kind === 'tri') {
      if (cab.triType === '00') return shelves;
      const n = Math.max(0, Math.round((cab.h - 2 * B) / 320) - 1);
      for (let i = 1; i <= n; i++) shelves.push({ y: Math.round(B + (cab.h - 2 * B) * i / (n + 1) - B / 2), fixed: false });
      return shelves;
    }
    const rows = rowsWithFiller(cab).reverse(); // 由下往上
    let acc = 0;
    const segs = [];
    rows.forEach((r, i) => {
      const lo = acc, hi = acc + r.h * 10;
      segs.push({ lo, hi, t: r.t });
      acc = hi;
      if (i < rows.length - 1) {
        const nx = rows[i + 1];
        if (!(r.t === 'D' && nx.t === 'D') && nx.t !== 'E') shelves.push({ y: hi - B / 2, fixed: true });   // 電器抽底部是拉出托盤，下方不另加隔板
      }
    });
    segs.forEach(sg => {
      if (sg.t === 'D' || sg.t === 'E' || cab.sinkBase || cab.hoodHang) return;   // 水槽櫃：預設不放活動層板（留管線空間），使用者可自行加
      const lo = sg.lo === 0 ? B : sg.lo + B / 2;
      const hi = sg.hi >= cab.h ? cab.h - B : sg.hi - B / 2;
      const usable = hi - lo;
      if (cab.dc === 'A' && usable >= 1200 && sg.t !== 'O') {
        shelves.push({ y: Math.round(hi - 350), fixed: false });
        return;
      }
      const n = Math.max(0, Math.round(usable / 340) - 1);
      for (let i = 1; i <= n; i++) shelves.push({ y: Math.round(lo + usable * i / (n + 1) - B / 2), fixed: false });
    });
    // 高櫃 4H(含) 以上須加一片固隔
    if (cab.h >= 1280 && !shelves.some(s => s.fixed) && shelves.length) {
      let best = shelves[0];
      shelves.forEach(s => { if (Math.abs(s.y - cab.h / 2) < Math.abs(best.y - cab.h / 2)) best = s; });
      best.fixed = true;
    }
    return shelves.sort((a, b) => a.y - b.y);
  }

  function createCabinet(code, defaults = {}) {
    const it = D.byCode[code];
    if (!it) return null;
    const hanging = it.hanging;
    const cab = {
      id: uid(), code, kind: it.kind === 'hangcorner' ? 'corner' : it.kind, dc: it.dc, hc: it.hc,
      w: it.w, d: it.d, h: it.h, hanging, noBack: !!it.noBack, ...(it.sink ? { sinkBase: true } : {}), ...(it.hood ? { hoodHang: true } : {}), ...(it.applCab ? { applCab: true } : {}), ...(it.doorLip ? { doorLip: it.doorLip } : {}),
      triType: it.triType || null, mirror: false,
      x: 0, z: 0, rot: 0,
      y: hanging ? Math.max(1200, 2340 - it.h) : it.kind === 'filler' ? 0 : D.KICK,
      kick: !hanging && it.kind !== 'tri' && it.kind !== 'filler',
      bodyColor: defaults.bodyColor || '110',
      doorColor: defaults.doorColor || '110',
      topColor: defaults.topColor || '407',
      kickColor: defaults.kickColor || '110',
      doorStyle: defaults.doorStyle || 'STD',
      handle: defaults.handle || '',
      fronts: it.fronts.map(r => ({ ...r })),
      top: 'none', rod: false, note: ''
    };
    if (defaults.grain && Object.keys(defaults.grain).length) cab.grain = { ...defaults.grain };
    if (it.kind === 'appl') {
      Object.assign(cab, { at: it.at, mount: it.mount, y: it.y != null ? it.y : 850 - it.h, kick: false, bodyColor: '', doorColor: defaults.doorColor || '110', kickColor: '', topColor: '' });
      if (it.cstyle) cab.cstyle = it.cstyle;
      if (it.at === 'slidedoor') { cab.panels = 2; cab.sstyle = 'board'; cab.doorColor = defaults.doorColor || '110'; cab.aluColor = 'silver'; cab.glassType = 'glass'; cab.y = 0; }
      if (it.group === 'lamp') {   // 燈具：依類別決定預設離地高度（吊燈底部離地約 天花－700），預設開燈 2700K
        const RH = (window.App && App.state && App.state.room) ? App.state.room.height : 2800;
        cab.y = it.at === 'lamp_pendant' ? Math.max(1200, RH - 700 - it.h) : it.at === 'lamp_ceiling' ? RH - it.h : it.at === 'lamp_wall' ? 1700 : 0;
        cab.lit = true; cab.kelvin = 2700; cab.lum = it.at === 'lamp_portable' ? 300 : it.at === 'lamp_wall' ? 500 : 800; cab.lcolor = 'white';
      }
    }
    if (it.kind === 'desk') {
      Object.assign(cab, { shape: it.shape, l2: it.l2, thick: 18, h: 18, deskMat: 'SYS', edge: 'none', y: 750 - 18, kick: false, topColor: defaults.topColor || '407' });
    }
    cab.shelves = genShelves(cab);
    cab.base = { S: cab.shelves.filter(s => !s.fixed).length, F: cab.shelves.filter(s => s.fixed).length, fronts: cab.fronts.map(r => ({ ...r })) };
    return cab;
  }

  // 改變櫃高時，門片/抽屜列依比例調整（單位 cm），並重排層板
  function resizeCabinet(cab, w, h, d) {
    const oldH = cab.h;
    cab.w = w;
    if (d != null && d > 0) cab.d = d;
    if (h !== oldH) {
      const k = h / oldH;
      cab.fronts = cab.fronts.map(r => ({ ...r, h: Math.max(10, Math.round(r.h * k)) }));
      let over = cab.fronts.reduce((a, r) => a + r.h, 0) - Math.floor(h / 10);
      for (let i = cab.fronts.length - 1; over > 0 && i >= 0; i--) { const cut = Math.min(over, cab.fronts[i].h - 10); cab.fronts[i].h -= cut; over -= cut; }
      cab.h = h;
    }
    cab.shelves = genShelves(cab);
  }

  /* 這個櫃體有沒有被改過（寬／深／高／層板數／抽屜數任一項和型錄不同）。
     不看 cab.base —— 舊專案檔的 base 是事後補的、數字不可靠；
     改拿型錄原款現場重算一次來比，比較保險。結果依型號快取。 */
  const pristineCache = new Map();
  function pristineOf(code) {
    if (pristineCache.has(code)) return pristineCache.get(code);
    const it = D.byCode[code];
    let out = null;
    if (it && it.kind !== 'desk' && it.kind !== 'appl') {
      const c = createCabinet(code);
      if (c) out = { w: it.w, d: it.d, h: it.h, shelves: c.shelves.length, drawers: (c.fronts || []).filter(r => r.t === 'D').length };
    }
    pristineCache.set(code, out);
    return out;
  }
  function isModified(cab) {
    if (!cab || cab.kind === 'desk' || cab.kind === 'appl') return false;
    const p = pristineOf(cab.code);
    if (!p) return false;
    if (cab.w !== p.w || cab.d !== p.d || cab.h !== p.h) return true;
    if ((cab.shelves || []).length !== p.shelves) return true;
    if ((cab.fronts || []).filter(r => r.t === 'D').length !== p.drawers) return true;
    return false;
  }
  /* 櫃體命名：W寬D深H高-櫃型門片-S/M
     門片：連續同型合併，高度全同用 ×N、不同用 / 串接
       D24,D24,D24        → 抽屜24×3
       L128,D16,D16,D32   → 左開128＋抽屜16/16/32
     櫃型：吊／雙開／轉角／吊轉角／電視／水槽櫃／吊櫃-抽油煙機（一般櫃省略）；三角邊櫃用形狀名
     加上深度、櫃型與門片之後，614 款型錄櫃體各自有不重複的名稱 */
  const FRONT_SHORT = { O: '開放', L: '左開', R: '右開', P: '對開', G: '玻璃', GP: '玻璃對開', D: '抽屜', F: '折疊', E: '電器抽' };
  const OPEN_ROW = t => t === 'O' || t === 'E';
  const E_FRONT = 50;   // 電器抽抽頭高（mm）   // 沒有門片的列（開放、電器抽）
  const DOOR_ROW = t => ['L', 'R', 'P', 'G', 'GP', 'F'].includes(t);
  // 門片下凸（取手縫）：門片列下方是開放／電器抽時，門片往下延伸 cab.doorLip mm
  function rowLip(cab, rows, i) { return cab.doorLip && DOOR_ROW(rows[i].t) && rows[i + 1] && OPEN_ROW(rows[i + 1].t) ? cab.doorLip : 0; }
  function frontSpec(cab) {
    if (cab.kind === 'tri') return D.TRI_TYPE_NAME[cab.triType] || '';
    const fronts = cab.fronts || [];
    if (!fronts.length) return '開放';
    const g = [];
    fronts.forEach(r => {
      // 抽油煙機吊櫃的單門不分左右，統稱「單開」（可按「⇄ 換邊」）
      const n = (cab.hoodHang || cab.hood) && (r.t === 'L' || r.t === 'R') ? '單開' : FRONT_SHORT[r.t] || r.t;
      const last = g[g.length - 1];
      if (last && last.n === n) last.h.push(r.h); else g.push({ n, h: [r.h] });
    });
    return g.map(p => {
      const same = p.h.every(x => x === p.h[0]);
      return p.n + (same ? p.h[0] + (p.h.length > 1 ? '×' + p.h.length : '') : p.h.join('/'));
    }).join('＋');
  }
  function kindTag(cab) {
    if (cab.hoodHang || cab.hood) return '吊櫃-抽油煙機';   // 型錄項目用 hood／sink，櫃體用 hoodHang／sinkBase
    return (cab.hanging ? '吊' : '')
      + (cab.kind === 'corner' || cab.kind === 'hangcorner' ? '轉角' : cab.kind === 'double' ? '雙開' : cab.kind === 'tv' ? '電視' : cab.sinkBase || cab.sink ? '水槽櫃' : cab.applCab ? '電器櫃' : '');
  }
  // std=true 時固定標 -S（型錄項目沒有 shelves，不能拿去跑 isModified）
  function cabName(cab, std) {
    if (!cab) return '';
    if (cab.kind === 'desk') return `${D.DESK_SHAPES[cab.shape] || ''}桌面`;
    if (cab.kind === 'appl') return cab.code;
    if (cab.kind === 'filler') return `W${cab.w}D${cab.d}H${cab.h}-補板`;
    return `W${cab.w}D${cab.d}H${cab.h}-${kindTag(cab)}${frontSpec(cab)}-${std === true || !isModified(cab) ? 'S' : 'M'}`;
  }

  function footprint(cab) {
    // 回傳局部座標 [minx,maxx,minz,maxz]
    if (cab.kind === 'corner') return [-cab.w / 2, cab.w / 2, -cab.w / 2, cab.w / 2];
    return [-cab.w / 2, cab.w / 2, -cab.d / 2, cab.d / 2];
  }
  function footDepth(cab) { return cab.kind === 'corner' ? cab.w : cab.kind === 'desk' && cab.shape !== 'R' ? cab.l2 : cab.d; }

  /* ---------- 桌面幾何 ---------- */
  // 局部座標外框：寬 w（x）、深 footDepth（z），背面在 -z；L 形靠左、ㄇ形兩側
  function deskGeom(cab) {
    const W = cab.w, Dz = footDepth(cab), d = cab.d, L = -W / 2, T = -Dz / 2;
    let pts, rects, wallSide;
    if (cab.shape === 'L') {
      pts = [[L, T], [L + W, T], [L + W, T + d], [L + d, T + d], [L + d, T + Dz], [L, T + Dz]];
      rects = [[L, L + W, T, T + d], [L, L + d, T + d, T + Dz]];
      wallSide = W + Dz;
    } else if (cab.shape === 'U') {
      pts = [[L, T], [L + W, T], [L + W, T + Dz], [L + W - d, T + Dz], [L + W - d, T + d], [L + d, T + d], [L + d, T + Dz], [L, T + Dz]];
      rects = [[L, L + W, T, T + d], [L, L + d, T + d, T + Dz], [L + W - d, L + W, T + d, T + Dz]];
      wallSide = W + 2 * Dz;
    } else {
      pts = [[L, T], [L + W, T], [L + W, T + d], [L, T + d]];
      rects = [[L, L + W, T, T + d]];
      wallSide = W;
    }
    let per = 0;
    const edges = pts.map((p, i) => {
      const q = pts[(i + 1) % pts.length]; const len = Math.hypot(q[0] - p[0], q[1] - p[1]); per += len;
      // 靠牆邊：背面(z=T)、L/ㄇ 左外側(x=L)、ㄇ 右外側(x=L+W)
      const wall = (p[1] === T && q[1] === T) || (cab.shape !== 'R' && p[0] === L && q[0] === L) || (cab.shape === 'U' && p[0] === L + W && q[0] === L + W);
      return { p, q, len, wall };
    });
    return { pts, rects, edges, area: Math.abs(polyArea(pts)), perimeter: per, exposed: per - wallSide };
  }

  /* ---------- 空間 ---------- */
  function polyArea(pts) {
    let a = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; a += p[0] * q[1] - q[0] * p[1]; }
    return a / 2;
  }
  function pointInPoly(x, z, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], zi = pts[i][1], xj = pts[j][0], zj = pts[j][1];
      if (((zi > z) !== (zj > z)) && (x < (xj - xi) * (z - zi) / (zj - zi) + xi)) inside = !inside;
    }
    return inside;
  }
  function createRoom(points, height, thickness) {
    return {
      id: uid('r'),
      points: points.map(p => [Math.round(p[0]), Math.round(p[1])]),
      height: height || 2800, thickness: thickness || 120,
      walls: points.map(() => ({ id: uid('w'), locked: false, openings: [] }))
    };
  }
  /* 新房間與舊牆結合（共用牆）：
     outerRing(room)＝房間外牆面的角點（牆厚往外的那一圈，第 i 點對應 points[i]）；
     onOuter(room, p)＝p 是否落在某段外牆面上（回傳 { i, t } 或 null）；
     joinPath(room, a, b)＝沿外牆面從 b 走回 a 要經過的角點（取較短的一邊），給「只畫新牆、頭尾接在舊牆上」封閉用；
     markShared(room, others)＝新房間裡整段貼在舊房間外牆面上的牆標成 off（不重複蓋牆），回傳段數 */
  function outerRing(room) {
    const n = room.points.length, t = room.thickness;
    return room.points.map((q, i) => {
      const a = wallInfo(room, (i - 1 + n) % n), b = wallInfo(room, i), na = a.nOut, nb = b.nOut, det = na[0] * nb[1] - na[1] * nb[0];
      if (Math.abs(det) < 1e-6) return [q[0] + nb[0] * t, q[1] + nb[1] * t];
      const c1 = na[0] * q[0] + na[1] * q[1] + t, c2 = nb[0] * q[0] + nb[1] * q[1] + t;
      const o = [(c1 * nb[1] - c2 * na[1]) / det, (c2 * na[0] - c1 * nb[0]) / det];
      const dl = Math.hypot(o[0] - q[0], o[1] - q[1]);            // 很尖的角：斜接點會飛很遠，限制在 2.5 倍牆厚內
      return dl > 2.5 * t ? [q[0] + (o[0] - q[0]) / dl * 2.5 * t, q[1] + (o[1] - q[1]) / dl * 2.5 * t] : o;
    });
  }
  function onOuter(room, p, tol = 15) {
    const O = outerRing(room);
    for (let i = 0; i < O.length; i++) {
      const a = O[i], b = O[(i + 1) % O.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L, d = Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L;
      if (d <= tol && t >= -tol && t <= L + tol) return { i, t };
    }
    return null;
  }
  function joinPath(room, a, b) {
    const ha = onOuter(room, a), hb = onOuter(room, b); if (!ha || !hb) return null;
    const O = outerRing(room), n = O.length;
    if (ha.i === hb.i) return [];
    const fwd = [], bwd = [];
    for (let k = (hb.i + 1) % n; ; k = (k + 1) % n) { fwd.push(O[k]); if (k === ha.i) break; }
    for (let k = hb.i; ; k = (k - 1 + n) % n) { bwd.push(O[k]); if (k === (ha.i + 1) % n) break; }
    const len = arr => [b, ...arr, a].reduce((s, p, i, A) => i ? s + Math.hypot(p[0] - A[i - 1][0], p[1] - A[i - 1][1]) : 0, 0);
    return (len(fwd) <= len(bwd) ? fwd : bwd).map(p => [Math.round(p[0]), Math.round(p[1])]);
  }
  function markShared(room, others) {
    let cnt = 0;
    room.points.forEach((p, i) => {
      const q = room.points[(i + 1) % room.points.length];
      if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 50) return;
      const hit = (others || []).some(o => { if (!o || o === room) return false; const h1 = onOuter(o, p), h2 = onOuter(o, q); return sameEdge(o, p, q); });
      if (hit) { room.walls[i].off = true; room.walls[i].shared = true; cnt++; }
    });
    return cnt;
  }
  // p、q 與兩點中點都貼在同一段外牆面上（整段共線）
  function sameEdge(o, p, q) {
    const O = outerRing(o), m = [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2];
    return O.some((a, i) => {
      const b = O[(i + 1) % O.length], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      return [p, q, m].every(v => { const t = ((v[0] - a[0]) * dx + (v[1] - a[1]) * dz) / L, d = Math.abs((v[0] - a[0]) * dz - (v[1] - a[1]) * dx) / L; return d <= 15 && t >= -15 && t <= L + 15; });
    });
  }
  function rectRoom(W, Dp, H, T) {
    return createRoom([[-W / 2, -Dp / 2], [W / 2, -Dp / 2], [W / 2, Dp / 2], [-W / 2, Dp / 2]], H, T);
  }
  // 空間周長（mm）與牆面面積（mm²）：牆面面積＝各面牆長×牆高，扣掉門窗洞；整面打開的牆（已刪除且不是共用牆）不算
  function roomMeasure(room) {
    let per = 0, wall = 0; const H = room.height || 0;
    room.points.forEach((_, i) => {
      const L = wallInfo(room, i).len, w = room.walls[i] || {};
      per += L;
      if (w.off && !w.shared) return;
      let a = L * H;
      (w.openings || []).forEach(o => { a -= Math.min(o.width, L) * Math.min(o.height || H, H - (o.sill || 0)); });
      wall += Math.max(0, a);
    });
    return { perimeter: per, wallArea: wall };
  }
  function wallInfo(room, i) {
    const pts = room.points, p = pts[i], q = pts[(i + 1) % pts.length];
    const dx = q[0] - p[0], dz = q[1] - p[1];
    const len = Math.hypot(dx, dz) || 1;
    const dir = [dx / len, dz / len];
    let n = [dir[1], -dir[0]];
    const mx = (p[0] + q[0]) / 2, mz = (p[1] + q[1]) / 2;
    if (pointInPoly(mx + n[0] * 5, mz + n[1] * 5, pts)) n = [-n[0], -n[1]];
    return { p, q, dir, len, nOut: n, nIn: [-n[0], -n[1]], mid: [mx, mz] };
  }
  function wallName(i) { return '牆面 ' + (i + 1); }

  /* ================= 局部牆面修改 =================
     wallPush：整面牆沿法線推拉（d>0 往室內、d<0 往室外），相鄰牆跟著變長／變短
     wallJog ：牆上一段做凹凸（從牆起點 a 起、寬 w、深 d；d>0 往室內凸、d<0 往室外凹），插入 4 個轉角
     兩者都直接改 room，回傳 { err } 或 { dropped: 放不下而移除的門窗數, id: 被修改的那面牆的 id }。呼叫端先在複本上試跑確認沒有 err 再套用 */
  const segLen = (a, b) => Math.hypot(b[0] - a[0], b[1] - a[1]);
  function wallEditBegin(room) {
    const outs = (room.outlets || []).filter(o => o.wall != null && room.walls[o.wall]).map(o => { const wi = wallInfo(room, o.wall); return { o, x: wi.p[0] + wi.dir[0] * o.offset, z: wi.p[1] + wi.dir[1] * o.offset }; });
    return { outs, ids: room.walls.map(w => w.id) };
  }
  function selfCross(pts) {
    const n = pts.length, cr = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      if (j === i + 1 || (i === 0 && j === n - 1)) continue;
      const a = pts[i], b = pts[(i + 1) % n], c = pts[j], d = pts[(j + 1) % n];
      if (cr(a, b, c) * cr(a, b, d) < -1e-6 && cr(c, d, a) * cr(c, d, b) < -1e-6) return true;
    }
    return false;
  }
  // 清掉 0 長度的牆、合併同方向共線且同色未鎖定的相鄰牆
  function cleanupWalls(room) {
    for (let guard = 0; guard < 50 && room.points.length > 3; guard++) {
      const n = room.points.length; let done = false;
      for (let i = 0; i < n && !done; i++) {
        if (segLen(room.points[i], room.points[(i + 1) % n]) < 1) { room.points.splice(i < n - 1 ? i + 1 : i, 1); room.walls.splice(i, 1); done = true; }
      }
      for (let i = 0; i < n && !done; i++) {
        const a = room.points[(i - 1 + n) % n], b = room.points[i], c = room.points[(i + 1) % n], la = segLen(a, b), lb = segLen(b, c);
        const cross = ((b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0])) / (la * lb), dot = (b[0] - a[0]) * (c[0] - b[0]) + (b[1] - a[1]) * (c[1] - b[1]);
        const w0 = room.walls[(i - 1 + n) % n], w1 = room.walls[i];
        if (Math.abs(cross) < 1e-4 && dot > 0 && !w0.locked && !w1.locked && !w0.off === !w1.off && (w0.color || '') === (w1.color || '')) {
          w1.openings.forEach(o => { o.offset += la; w0.openings.push(o); });
          room.points.splice(i, 1); room.walls.splice(i, 1); done = true;
        }
      }
      if (!done) break;
    }
  }
  function wallEditEnd(room, ctx) {
    cleanupWalls(room);
    let dropped = 0;
    room.points.forEach((_, i) => {
      const L = wallInfo(room, i).len, w = room.walls[i], keep = w.openings.filter(o => o.width <= L - 20 && o.offset > -o.width / 2 && o.offset < L - o.width / 2);
      dropped += w.openings.length - keep.length; w.openings = keep;
      keep.forEach(o => { o.offset = Math.round(Math.max(10, Math.min(L - o.width - 10, o.offset))); });
    });
    ctx.outs.forEach(({ o, x, z }) => {   // 插座跟著牆走：回到最近的新牆面
      let best = null;
      room.points.forEach((_, i) => { const wi = wallInfo(room, i), t = Math.max(0, Math.min(wi.len, (x - wi.p[0]) * wi.dir[0] + (z - wi.p[1]) * wi.dir[1])), dd = Math.hypot(wi.p[0] + wi.dir[0] * t - x, wi.p[1] + wi.dir[1] * t - z); if (!best || dd < best.dd) best = { dd, i, t }; });
      if (best) { o.wall = best.i; o.offset = Math.round(best.t); }
    });
    const c = room.ceiling;
    if (c && c.zones) c.zones.forEach(z => { if (z.wall != null) { const k = room.walls.findIndex(w => w.id === ctx.ids[z.wall]); if (k >= 0) z.wall = k; else delete z.wall; } });
    if (room.points.length < 3 || Math.abs(polyArea(room.points)) < 1e4) return { err: '修改後空間太小或不成形' };
    if (selfCross(room.points)) return { err: '修改後牆面會互相交叉，請減少距離' };
    return { dropped };
  }
  /* 在既有房間新增／改畫牆面：path 是畫出來的折線，頭尾都要落在這個房間的牆線（室內面，含已刪除的牆）上。
     頭尾之間原本的那一段邊界換成這條折線：牆刪掉後補一道位置不同的牆、把某段牆往內外移、加一段凹凸都用它。
     兩個方向都能換時，優先換掉含「已刪除牆面」的那一側，否則換較短的那一側。
     保留下來的牆維持原本的門窗、顏色與鎖定；被切短的牆上放不下的門窗會移除。回傳 { err } 或 { dropped } */
  function onInner(room, p, tol = 30) {
    const P = room.points, n = P.length;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L, d = Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L;
      if (d <= tol && t >= -tol && t <= L + tol) return { i, t: Math.max(0, Math.min(L, t)) };
    }
    return null;
  }
  /* ---------- 空間分區（看不到牆的切割） ----------
     room.dividers = [{ id, pts:[[x,z],…] }]：分區線，頭尾落在牆線或別條分區線上，不蓋牆、平面圖不畫。
     例：客廳那一間其實是客廳＋主臥＋更衣室，中間沒有隔牆，但各有各的用途、面積（Vivian 2026-12-20）。
     分區名稱沿用 room.labels（落在哪一塊就是那一塊的名稱）。 */
  function onPoly(P, p, tol = 30) {
    const n = P.length; let best = null;
    for (let i = 0; i < n; i++) {
      const a = P[i], b = P[(i + 1) % n], dx = b[0] - a[0], dz = b[1] - a[1], L = Math.hypot(dx, dz) || 1;
      const t = ((p[0] - a[0]) * dx + (p[1] - a[1]) * dz) / L, d = Math.abs((p[0] - a[0]) * dz - (p[1] - a[1]) * dx) / L;
      if (d <= tol && t >= -tol && t <= L + tol && (!best || d < best.d)) { const tt = Math.max(0, Math.min(L, t)); best = { i, t: tt, d, p: [Math.round(a[0] + dx / L * tt), Math.round(a[1] + dz / L * tt)] }; }
    }
    return best;
  }
  function splitPoly(P, path) {
    const n = P.length, a = onPoly(P, path[0]), b = onPoly(P, path[path.length - 1]); if (!a || !b) return null;
    const mid = path.slice(1, -1), walk = (from, to) => { const out = []; if (from.i === to.i && from.t < to.t) return out; let k = (from.i + 1) % n; for (let c = 0; c < n; c++) { out.push(P[k]); if (k === to.i) break; k = (k + 1) % n; } return out; };
    const clean = q => q.filter((p, i) => { const o = q[(i + q.length - 1) % q.length]; return Math.hypot(p[0] - o[0], p[1] - o[1]) > 1; });
    const A = clean([a.p, ...walk(a, b), b.p, ...mid.slice().reverse()]), B = clean([b.p, ...walk(b, a), a.p, ...mid]);
    if (A.length < 3 || B.length < 3 || Math.abs(polyArea(A)) < 1e4 || Math.abs(polyArea(B)) < 1e4) return null;
    return [A, B];
  }
  function zonePolys(room) {
    let polys = [room.points.map(p => p.slice())];
    (room.dividers || []).forEach(dv => { for (let k = 0; k < polys.length; k++) { const s = dv.pts && dv.pts.length >= 2 && splitPoly(polys[k], dv.pts); if (s) { polys.splice(k, 1, s[0], s[1]); return; } } });
    return polys;
  }
  // 各分區：外框、名稱（取落在裡面的 room.labels）、面積、周長、中心。沒有分區線回傳空陣列
  function roomZones(room) {
    if (!room || !room.points || !(room.dividers || []).length) return [];
    const labels = room.labels || [], used = new Set();
    const zs = zonePolys(room).map(pts => {
      const A = polyArea(pts); let cx = 0, cz = 0, per = 0;
      pts.forEach((p, i) => { const q = pts[(i + 1) % pts.length], f = p[0] * q[1] - q[0] * p[1]; cx += (p[0] + q[0]) * f; cz += (p[1] + q[1]) * f; per += Math.hypot(q[0] - p[0], q[1] - p[1]); });
      const s = pts.reduce((m, p, i) => { const q = pts[(i + 1) % pts.length]; return m + (p[0] * q[1] - q[0] * p[1]); }, 0) / 2 || 1;
      const li = labels.findIndex((l, i) => !used.has(i) && l.text && pointInPoly(l.x, l.z, pts)); if (li >= 0) used.add(li);
      return { pts, li, name: li >= 0 ? labels[li].text : '', area: Math.abs(A), perimeter: per, cx: cx / (6 * s), cz: cz / (6 * s) };
    });
    zs.sort((p, q) => (p.li < 0 ? 1e6 : p.li) - (q.li < 0 ? 1e6 : q.li));
    let k = 0; zs.forEach(z => { if (!z.name) z.auto = '分區 ' + (++k); });
    return zs;
  }
  // 游標點貼到最近的分區邊界（牆線或既有分區線）
  function zoneEdgeSnap(room, p, tol = 60) { let best = null; zonePolys(room).forEach(P => { const r = onPoly(P, p, tol); if (r && (!best || r.d < best.d)) best = r; }); return best ? best.p : null; }
  function addDivider(room, path) {
    path = (path || []).map(p => [Math.round(p[0]), Math.round(p[1])]);
    if (path.length < 2) return { err: '分區線至少要兩個點' };
    const a = zoneEdgeSnap(room, path[0]), b = zoneEdgeSnap(room, path[path.length - 1]);
    if (!a || !b) return { err: '分區線的起點和終點都要點在牆線（或另一條分區線）上' };
    path[0] = a; path[path.length - 1] = b;
    if (!zonePolys(room).some(P => splitPoly(P, path))) return { err: '這條線沒有把空間切成兩塊（頭尾要落在同一個分區的邊上）' };
    (room.dividers = room.dividers || []).push({ id: uid('dv'), pts: path });
    return { ok: true };
  }
  function reshapeRoom(room, path) {
    path = (path || []).map(p => [Math.round(p[0]), Math.round(p[1])]);
    if (path.length < 2) return { err: '至少要點兩個點' };
    if (!onInner(room, path[0]) || !onInner(room, path[path.length - 1])) return { err: '起點和終點都要點在這個房間的牆線上' };
    const ctx = wallEditBegin(room), P = room.points, W = room.walls, n = P.length;
    const elen = k => segLen(P[k], P[(k + 1) % n]);
    // 牆被切開時，門窗只留在「中心點所在」的那一段（lo～hi 是這一段在原牆上的範圍）
    const cloneW = (w, lo, hi, newId) => { const c = JSON.parse(JSON.stringify(w)); if (newId) c.id = uid('w'); c.openings = c.openings.filter(o => { const m = o.offset + o.width / 2; return m >= lo && m < hi; }); c.openings.forEach(o => { o.offset -= isFinite(lo) ? lo : 0; }); return c; };
    const before = W.reduce((a, w) => a + w.openings.length, 0);
    const build = pth => {   // 把「從 pth 起點沿邊界往前走到 pth 終點」的那一段換成 pth
      const ha = onInner(room, pth[0]), hb = onInner(room, pth[pth.length - 1]);
      let rep = 0, offs = 0;
      if (ha.i === hb.i && hb.t >= ha.t) { rep = hb.t - ha.t; if (W[ha.i].off) offs++; }
      else { rep = elen(ha.i) - ha.t; if (W[ha.i].off) offs++; for (let k = (ha.i + 1) % n; k !== hb.i; k = (k + 1) % n) { rep += elen(k); if (W[k].off) offs++; } rep += hb.t; if (W[hb.i].off) offs++; }
      const pts = [], walls = [];
      pth.forEach((p, k) => { pts.push(p.slice()); if (k < pth.length - 1) walls.push({ id: uid('w'), locked: false, openings: [] }); });
      walls.push(cloneW(W[hb.i], hb.t, Infinity, false));             // 終點 → 原牆剩下的後半段
      for (let k = (hb.i + 1) % n, guard = 0; guard <= n; k = (k + 1) % n, guard++) {
        pts.push(P[k].slice());
        if (k === ha.i) { walls.push(cloneW(W[ha.i], -Infinity, ha.t, ha.i === hb.i)); break; }   // 原牆的前半段 → 回到起點
        walls.push(W[k]);
      }
      return { pts, walls, rep, offs };
    };
    const c1 = build(path), c2 = build(path.slice().reverse());
    const pick = (c1.offs > 0 && c2.offs === 0) ? c1 : (c2.offs > 0 && c1.offs === 0) ? c2 : (c1.rep <= c2.rep ? c1 : c2);
    room.points = pick.pts; room.walls = pick.walls;
    const res = wallEditEnd(room, ctx);
    if (!res.err) res.dropped = before - room.walls.reduce((a, w) => a + w.openings.length, 0);   // 實際少掉的門窗數
    return res;
  }
  function wallPush(room, i, d) {
    const n = room.points.length, W = room.walls[i];
    if (!W) return { err: '找不到牆面' };
    if (W.locked) return { err: '此牆面已鎖定，請先解鎖' };
    if (!isFinite(d) || Math.abs(d) < 1) return { err: '請輸入推拉距離（mm）' };
    const ctx = wallEditBegin(room), wi = wallInfo(room, i), j = (i + 1) % n, h = (i - 1 + n) % n, k = (j + 1) % n;
    const P = room.points[i], Q = room.points[j], A = room.points[h], B = room.points[k];
    const nP = [P[0] + wi.nIn[0] * d, P[1] + wi.nIn[1] * d], nQ = [Q[0] + wi.nIn[0] * d, Q[1] + wi.nIn[1] * d];
    const dPrev = [P[0] - A[0], P[1] - A[1]], dNext = [B[0] - Q[0], B[1] - Q[1]];
    if ((nP[0] - A[0]) * dPrev[0] + (nP[1] - A[1]) * dPrev[1] < -1e-6 || (B[0] - nQ[0]) * dNext[0] + (B[1] - nQ[1]) * dNext[1] < -1e-6) return { err: '推拉距離超過相鄰牆的長度' };
    // 下一面牆的起點被移動：門窗的「距起點」跟著改，世界位置才不會跑掉
    { const ln = Math.hypot(dNext[0], dNext[1]) || 1, sh = ((Q[0] - nQ[0]) * dNext[0] + (Q[1] - nQ[1]) * dNext[1]) / ln; room.walls[j].openings.forEach(o => { o.offset += sh; }); }
    room.points[i] = nP.map(Math.round); room.points[j] = nQ.map(Math.round);
    const res = wallEditEnd(room, ctx);
    return res.err ? res : { ...res, id: W.id };
  }
  function wallJog(room, i, a, w, d) {
    const W = room.walls[i];
    if (!W) return { err: '找不到牆面' };
    if (W.locked) return { err: '此牆面已鎖定，請先解鎖' };
    const wi = wallInfo(room, i), L = wi.len;
    if (![a, w, d].every(isFinite)) return { err: '請輸入距離、寬度與深度（mm）' };
    if (w < 50) return { err: '寬度至少 50 mm' };
    if (Math.abs(d) < 20) return { err: '深度至少 20 mm' };
    if (a < -0.5 || a + w > L + 0.5) return { err: `範圍超出牆面（牆長 ${Math.round(L)} mm）` };
    a = Math.max(0, a); const e = Math.min(L, a + w);
    const ctx = wallEditBegin(room);
    const at = t => [wi.p[0] + wi.dir[0] * t, wi.p[1] + wi.dir[1] * t], off = p => [Math.round(p[0] + wi.nIn[0] * d), Math.round(p[1] + wi.nIn[1] * d)];
    const mk = () => ({ id: uid('w'), locked: false, openings: [], ...(W.color ? { color: W.color } : {}), ...(W.paint ? { paint: W.paint } : {}) });
    const hasL = a >= 1, hasR = e <= L - 1, olds = W.openings; W.openings = [];
    const seg0 = hasL ? W : null, mid = hasL ? mk() : W, seg2 = hasR ? mk() : null;
    olds.forEach(o => {
      if (seg0 && o.offset + o.width <= a + 1) seg0.openings.push(o);
      else if (o.offset >= a - 1 && o.offset + o.width <= e + 1) { o.offset -= a; mid.openings.push(o); }
      else if (seg2 && o.offset >= e - 1) { o.offset -= e; seg2.openings.push(o); }
      else o.width = Infinity;   // 跨在轉角上：交給 wallEditEnd 移除並計數
    });
    olds.filter(o => o.width === Infinity).forEach(o => mid.openings.push(o));
    const pts = [], walls = [];
    if (hasL) { pts.push(at(a).map(Math.round)); walls.push(seg0); }
    walls.push(hasL ? mk() : mk());                    // 回折牆（起點側）
    pts.push(off(at(a)), off(at(e))); walls.push(mid);
    if (hasR) { pts.push(at(e).map(Math.round)); walls.push(mk(), seg2); } else walls.push(mk());
    // 原牆 i 換成 walls；pts 插在 P 之後
    room.points.splice(i + 1, 0, ...pts);
    room.walls.splice(i, 1, ...walls);
    const res = wallEditEnd(room, ctx);
    return res.err ? res : { ...res, id: mid.id };
  }

  /* ================= 3D ================= */
  const matCache = new Map();
  let grainTex = null;
  function getGrain() {
    if (grainTex) return grainTex;
    const c = document.createElement('canvas'); c.width = 256; c.height = 256;
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 90; i++) {
      const x = Math.random() * 256, a = 0.03 + Math.random() * 0.07;
      g.strokeStyle = `rgba(80,50,20,${a})`; g.lineWidth = 0.5 + Math.random() * 2.2;
      g.beginPath(); g.moveTo(x, 0);
      for (let y = 0; y <= 256; y += 16) g.lineTo(x + Math.sin(y / 40 + i) * 3, y);
      g.stroke();
    }
    grainTex = new THREE.CanvasTexture(c);
    grainTex.colorSpace = THREE.SRGBColorSpace;
    grainTex.wrapS = grainTex.wrapT = THREE.RepeatWrapping;
    return grainTex;
  }
  const texCache = new Map();
  const texWaiters = new Map();
  function getSwatchTex(code, onReady) {
    const sw = D.SWATCH_BY_CODE[code];
    if (!sw) return null;
    if (texCache.has(code)) { const t = texCache.get(code); if (t.userData.ready) onReady(t); else texWaiters.get(code).push(onReady); return t; }
    const t = new THREE.Texture();
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    texCache.set(code, t); texWaiters.set(code, [onReady]);
    const img = new Image();
    img.onload = () => {
      t.image = img;
      if (imgGrainOf(code, img) === 'v') { t.center.set(0.5, 0.5); t.rotation = Math.PI / 2; t.repeat.set(1, 0.390625); }   // 0.39＝旋轉後維持像素比例（640×400 圖 vs 1200×750mm 磚）
      t.needsUpdate = true; t.userData.ready = true; texWaiters.get(code).forEach(f => f(t)); texWaiters.set(code, []);
    };
    img.src = sw.img;
    return t;
  }
  /* 色板圖片本身的紋路方向：'h'＝紋路沿圖片寬度（橫向）、'v'＝沿圖片高度（直向）
     色板可指定 sw.imgGrain；未指定時依圖片偵測：紋路方向上的明暗變化小（梯度小） */
  const imgGrainCache = new Map();
  function imgGrainOf(code, img) {
    const sw = D.SWATCH_BY_CODE[code];
    if (sw && (sw.imgGrain === 'h' || sw.imgGrain === 'v')) return sw.imgGrain;
    if (imgGrainCache.has(code)) return imgGrainCache.get(code);
    if (!img) return 'h';
    let g = 'h';
    try {
      const W = 96, H = 60, c = document.createElement('canvas'); c.width = W; c.height = H;
      const x = c.getContext('2d'); x.drawImage(img, 0, 0, W, H);
      const p = x.getImageData(0, 0, W, H).data, L = i => p[i] * 0.3 + p[i + 1] * 0.59 + p[i + 2] * 0.11;
      let dx = 0, dy = 0;
      for (let yy = 1; yy < H; yy++) for (let xx = 1; xx < W; xx++) { const i = (yy * W + xx) * 4; dx += Math.abs(L(i) - L(i - 4)); dy += Math.abs(L(i) - L(i - W * 4)); }
      if (dx > dy * 1.25) g = 'v';   // 左右變化大＝直紋
    } catch (e) { /* 跨網域圖片無法分析：當作橫向 */ }
    imgGrainCache.set(code, g);
    return g;
  }
  // 櫃體某部位的紋路設定：'auto'（沿板材長邊）／'v' 直紋／'h' 橫紋
  const grainOf = (cab, key) => (cab && cab.grain && cab.grain[key]) || 'auto';
  const gOpt = (cab, key) => { const g = grainOf(cab, key); return g === 'auto' ? {} : { grain: g }; };
  function matInfo(code) {
    const list = (window.App && App.state && App.state.pricing.materials) || D.MATERIALS;
    return list.find(m => m.code === code) || D.MATERIALS[0];
  }
  function getMat(code, opts = {}) {
    const key = code + JSON.stringify(opts) + (window.App && App.renderMode || '');
    if (matCache.has(key)) return matCache.get(key);
    const mi = matInfo(code);
    const mode = window.App && App.renderMode;
    let m;
    if (mode === 'white') m = new THREE.MeshStandardMaterial({ color: 0xf7f7f5, roughness: 0.9 });
    else if (opts.gloss) m = new THREE.MeshPhysicalMaterial({ color: mi.hex, roughness: 0.18, clearcoat: 1, clearcoatRoughness: 0.08 });
    else m = new THREE.MeshStandardMaterial({ color: mi.hex, roughness: 0.72, map: mi.grain ? getGrain() : null });
    if (mode !== 'white' && D.SWATCH_BY_CODE[code]) {
      const metal = /^BR/.test(code);
      if (metal) { m.metalness = 0.55; m.roughness = 0.35; }
      getSwatchTex(code, t => { m.map = t; m.color.set(0xffffff); m.needsUpdate = true; });
    }
    if (mode === 'xray') { m.transparent = true; m.opacity = 0.35; m.depthWrite = false; }
    m.userData.matCode = code;
    if (opts.grain) m.userData.grain = opts.grain;
    matCache.set(key, m);
    return m;
  }
  const special = {};
  function sMat(name) {
    if (special[name]) return special[name];
    const P = {
      glass: () => new THREE.MeshPhysicalMaterial({ color: 0xcfe6ec, roughness: 0.05, transmission: 0, transparent: true, opacity: 0.28, depthWrite: false }),
      alu: () => new THREE.MeshStandardMaterial({ color: 0xbfc3c7, metalness: 0.75, roughness: 0.32 }),
      dark: () => new THREE.MeshStandardMaterial({ color: 0x2c2c2c, roughness: 0.6 }),
      handle: () => new THREE.MeshStandardMaterial({ color: 0x9aa0a6, metalness: 0.85, roughness: 0.25 }),
      back: () => new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.9 }),
      wall: () => new THREE.MeshStandardMaterial({ color: 0xf2f0eb, roughness: 0.95 }),
      doorLeaf: () => new THREE.MeshStandardMaterial({ color: 0xb58d62, roughness: 0.6, map: getGrain() }),
      frame: () => new THREE.MeshStandardMaterial({ color: 0xe8e6e1, roughness: 0.7 }),
      floor: () => new THREE.MeshStandardMaterial({ color: 0xd9c7a8, roughness: 0.85 }),
      rod: () => new THREE.MeshStandardMaterial({ color: 0xc9ccd0, metalness: 0.9, roughness: 0.2 }),
      doorWhite: () => new THREE.MeshStandardMaterial({ color: 0xf4f2ee, roughness: 0.55 }),
      doorWalnut: () => new THREE.MeshStandardMaterial({ color: 0x6b4a33, roughness: 0.6, map: getGrain() }),
      doorBlack: () => new THREE.MeshStandardMaterial({ color: 0x2a2a2c, roughness: 0.5 }),
      doorGray: () => new THREE.MeshStandardMaterial({ color: 0x8e8e8a, roughness: 0.55 }),
      frameBlack: () => new THREE.MeshStandardMaterial({ color: 0x2b2b2b, roughness: 0.5, metalness: 0.3 }),
      frameIron: () => new THREE.MeshStandardMaterial({ color: 0x6a6f76, roughness: 0.6, metalness: 0.1 }),   // 鐵灰框
      frameSilver: () => new THREE.MeshStandardMaterial({ color: 0xc4c7cb, roughness: 0.35, metalness: 0.7 }),
      frameWood: () => new THREE.MeshStandardMaterial({ color: 0xb58d62, roughness: 0.6, map: getGrain() }),
      aluChampagne: () => new THREE.MeshStandardMaterial({ color: 0xc8b48a, roughness: 0.35, metalness: 0.7 }),
      aluBronze: () => new THREE.MeshStandardMaterial({ color: 0x6b5340, roughness: 0.4, metalness: 0.6 }),
      aluGray: () => new THREE.MeshStandardMaterial({ color: 0x5c6066, roughness: 0.4, metalness: 0.6 }),
      glassFrost: () => new THREE.MeshPhysicalMaterial({ color: 0xe9eef0, roughness: 0.6, transparent: true, opacity: 0.62, depthWrite: false }),
      glassReeded: () => new THREE.MeshPhysicalMaterial({ color: 0xdfe8ea, roughness: 0.35, transparent: true, opacity: 0.5, depthWrite: false }),
      screen: () => new THREE.MeshStandardMaterial({ color: 0x3a3a3a, transparent: true, opacity: 0.22, depthWrite: false })
    };
    special[name] = P[name]();
    return special[name];
  }
  const edgeMat = () => special.edge || (special.edge = new THREE.LineBasicMaterial({ color: 0x1e1e1e, transparent: true, opacity: 0.38 }));

  // 依實際尺寸設定 UV（貼圖 1200x750mm）；紋路（貼圖寬度方向）：
  //   auto＝沿板材長邊、v＝直紋（立面沿高度）、h＝橫紋（立面沿水平）；水平面（頂底板、層板）一律沿該面長邊
  function boxUV(geo, w, h, d, mode) {
    const uv = geo.attributes.uv, dims = { x: w, y: h, z: d };
    const L = w >= h && w >= d ? 'x' : h >= d ? 'y' : 'z';
    const faces = [['z', 'y'], ['z', 'y'], ['x', 'z'], ['x', 'z'], ['x', 'y'], ['x', 'y']];
    const TU = D.TEX_TILE.u, TV = D.TEX_TILE.v;
    faces.forEach(([ua, va], f) => {
      let G = L;
      if (mode === 'v' || mode === 'h') {
        if (va === 'y') G = mode === 'v' ? 'y' : ua;
        else G = dims[ua] >= dims[va] ? ua : va;
      }
      const swap = va === G;
      const du = dims[ua], dv = dims[va];
      for (let j = 0; j < 4; j++) {
        const i = f * 4 + j, a = uv.getX(i), b = uv.getY(i);
        if (swap) uv.setXY(i, b * dv / TU, a * du / TV); else uv.setXY(i, a * du / TU, b * dv / TV);
      }
    });
    uv.needsUpdate = true;
  }
  function addBox(parent, w, h, d, x, y, z, mat, edges = true) {
    const geo = new THREE.BoxGeometry(Math.max(w, 0.5), Math.max(h, 0.5), Math.max(d, 0.5));
    boxUV(geo, Math.max(w, 0.5), Math.max(h, 0.5), Math.max(d, 0.5), mat && mat.userData && mat.userData.grain);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = true; mesh.receiveShadow = true;
    if (edges && !(window.App && App.renderMode === 'xray' && false)) {
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo), edgeMat());
      e.userData.isEdge = true;
      mesh.add(e);
    }
    parent.add(mesh);
    return mesh;
  }
  function scaleUV(geo, swap) {
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) { const a = uv.getX(i), b = uv.getY(i); if (swap) uv.setXY(i, b / D.TEX_TILE.u, a / D.TEX_TILE.v); else uv.setXY(i, a / D.TEX_TILE.u, b / D.TEX_TILE.v); }
    uv.needsUpdate = true;
  }
  function addExtrude(parent, shapePts, depth, mat, y) {
    // shapePts: [[x,z]...] 局部平面；沿 y 擠出
    const s = new THREE.Shape();
    shapePts.forEach((p, i) => i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1]));
    const geo = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false, curveSegments: 16 });
    scaleUV(geo);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = y;
    mesh.castShadow = true; mesh.receiveShadow = true;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 25), edgeMat()); e.userData.isEdge = true;
    mesh.add(e);
    parent.add(mesh);
    return mesh;
  }

  // 橢圓輪廓點（給 addExtrude 用）：半徑 rx／rz、中心 cx／cz
  function ovalPts(rx, rz, cx = 0, cz = 0, seg = 32) {
    const a = [];
    for (let i = 0; i < seg; i++) { const t = i / seg * Math.PI * 2; a.push([cx + Math.cos(t) * rx, cz + Math.sin(t) * rz]); }
    return a;
  }
  // 圓角矩形輪廓點：寬 w、深 d、圓角半徑 r、中心 cx／cz
  function roundRectPts(w, d, r, cx = 0, cz = 0, seg = 6) {
    r = Math.max(0.5, Math.min(r, w / 2 - 0.5, d / 2 - 0.5));
    const hw = w / 2 - r, hd = d / 2 - r, pts = [];
    [[hw, hd, 0], [-hw, hd, Math.PI / 2], [-hw, -hd, Math.PI], [hw, -hd, -Math.PI / 2]].forEach(([ox, oz, a0]) => {
      for (let i = 0; i <= seg; i++) { const t = a0 + i / seg * Math.PI / 2; pts.push([cx + ox + Math.cos(t) * r, cz + oz + Math.sin(t) * r]); }
    });
    return pts;
  }

  /* ---------- 門片 ---------- */
  function styleOf(cab) { return D.DOOR_STYLES.find(s => s.id === cab.doorStyle) || D.DOOR_STYLES[0]; }

  // 建立單片門（局部：寬 w 高 h，門片中心於原點，正面朝 +z）；hinge: 'L'|'R'|null(抽屜)
  // 把手：cab.handle 為空時沿用門板款式預設（一字 / 鈕扣 / 款式一體把手）
  function handleOf(cab) {
    if (cab.handle && D.HANDLE_BY_ID[cab.handle]) return D.HANDLE_BY_ID[cab.handle];
    const v = (styleOf(cab).visual || {}).handle || 'bar';
    return D.HANDLE_BY_ID[v] || { id: 'style:' + v, type: 'style', style: v };
  }
  // 解析把手所在邊：mid＝對開門的中縫側（單門為開啟側、抽屜為上緣）
  function handleEdge(pos, hinge) {
    if (pos !== 'mid') return pos;
    return !hinge ? 'top' : hinge === 'L' ? 'right' : 'left';
  }
  function insetPos(pos, hinge, w, h) {
    const mx = !hinge ? 0 : hinge === 'L' ? w / 2 - 70 : -w / 2 + 70;
    const x = pos[1] === 'R' ? w / 2 - 70 : pos[1] === 'L' ? -w / 2 + 70 : mx;
    const y = pos[0] === 'T' ? h / 2 - 40 : -h / 2 + 40;
    return [x, y];
  }
  function addHandle(g, cab, w, h, t, hinge, handleY) {
    const hd = handleOf(cab), drawer = !hinge;
    if (hd.type === 'j' || hd.type === 'bev') {
      const e = handleEdge(hd.pos, hinge), horiz = e === 'top' || e === 'bottom';
      const len = horiz ? w : h, sgn = e === 'top' || e === 'right' ? 1 : -1;
      if (hd.type === 'j') {
        // J型鋁擠：沿邊外凸的鋁條＋內側勾槽
        const m1 = addBox(g, horiz ? len : 22, horiz ? 22 : len, 14, 0, 0, t / 2 + 7, sMat('alu'), false);
        const m2 = addBox(g, horiz ? len : 6, horiz ? 6 : len, 10, 0, 0, t / 2 + 3, sMat('dark'), false);
        if (horiz) { m1.position.y = sgn * (h / 2 - 11); m2.position.y = sgn * (h / 2 - 25); }
        else { m1.position.x = sgn * (w / 2 - 11); m2.position.x = sgn * (w / 2 - 25); }
      } else {
        // 斜邊：門片邊緣 45° 斜切（以深色斜面表示）
        const m = addBox(g, horiz ? len : 14, horiz ? 14 : len, 6, 0, 0, t / 2 - 2, sMat('dark'), false);
        if (horiz) { m.position.y = sgn * (h / 2 - 7); m.rotation.x = sgn * Math.PI / 4; }
        else { m.position.x = sgn * (w / 2 - 7); m.rotation.y = -sgn * Math.PI / 4; }
      }
      return;
    }
    if (hd.type === 'inset') {
      const [x, y] = insetPos(hd.pos, hinge, w, h);
      addBox(g, 110, 36, 3, x, y, t / 2 + 0.5, sMat('dark'), false);
      addBox(g, 110, 6, 8, x, y + (hd.pos[0] === 'T' ? 15 : -15), t / 2 + 2, sMat('alu'), false);
      return;
    }
    const hx = drawer ? 0 : (hinge === 'L' ? w / 2 - 40 : -w / 2 + 40);
    const hy = drawer ? h / 2 - Math.min(50, h / 3) : (handleY != null ? handleY : 0);
    if (hd.type === 'ikea') {   // IKEA 把手：依實際長度／直徑與表面色
      const fm = { '黑色': 'frameBlack', '白色': 'frame', '古銅色': 'aluBronze', '棕色': 'doorWalnut', '黃銅色': 'aluChampagne', '不鏽鋼色': 'rod', '鎳': 'frameSilver', '木質': 'doorLeaf', '皮革': 'doorWalnut', '灰色': 'doorGray' }[hd.finish] || 'handle';
      const mat = sMat(fm);
      if (hd.kind === 'knob') { const r = Math.max(8, (hd.dia || 25) / 2); const k = new THREE.Mesh(new THREE.CylinderGeometry(r, r * 0.8, Math.max(14, hd.dp || 22), 20), mat); k.rotation.x = Math.PI / 2; k.position.set(hx, hy, t / 2 + Math.max(7, (hd.dp || 22) / 2)); k.castShadow = true; g.add(k); return; }
      if (hd.kind === 'edge') { const len = Math.min(hd.len || 100, drawer ? w : h); if (drawer) addBox(g, len, Math.max(12, hd.wd || 30), Math.max(14, hd.dp || 20), 0, h / 2 - (hd.wd || 30) / 2 + 4, t / 2 + 2, mat, false); else addBox(g, Math.max(12, hd.wd || 30), len, Math.max(14, hd.dp || 20), hinge === 'L' ? w / 2 - (hd.wd || 30) / 2 + 4 : -w / 2 + (hd.wd || 30) / 2 - 4, hy, t / 2 + 2, mat, false); return; }
      if (hd.kind === 'cup') { const len = Math.min(hd.len || 90, w * 0.6); const c = new THREE.Mesh(new THREE.CylinderGeometry(len / 2, len / 2, Math.max(16, hd.dp || 24), 24, 1, false, 0, Math.PI), mat); c.rotation.x = Math.PI / 2; c.rotation.z = drawer ? Math.PI : (hinge === 'L' ? Math.PI / 2 : -Math.PI / 2); c.position.set(hx, hy, t / 2 + 2); g.add(c); return; }
      const len = Math.min(hd.len || 128, drawer ? w * 0.8 : h * 0.8), th = Math.max(8, hd.wd || 12), dp = Math.max(12, hd.dp || 30);
      if (drawer) addBox(g, len, th, dp, hx, hy, t / 2 + dp / 2, mat, false); else addBox(g, th, len, dp, hx, hy, t / 2 + dp / 2, mat, false);
      if (hd.kind === 'bar' && len > 60) { const legs = Math.max(2, Math.min(3, Math.round(len / 300)));   // 把手腳座
        for (let i = 0; i < legs; i++) { const p = -len / 2 + 20 + (len - 40) * i / (legs - 1); if (drawer) addBox(g, 8, 8, dp, hx + p, hy, t / 2 + dp / 2 - 2, mat, false); else addBox(g, 8, 8, dp, hx, hy + p, t / 2 + dp / 2 - 2, mat, false); } }
      return;
    }
    const style = hd.type === 'style' ? hd.style : hd.type;
    if (style === 'bar') {
      if (drawer) addBox(g, Math.min(160, w * 0.5), 12, 14, hx, hy, t / 2 + 14, sMat('handle'), false);
      else addBox(g, 12, Math.min(160, h * 0.5), 14, hx, hy, t / 2 + 14, sMat('handle'), false);
    } else if (style === 'knob') {
      const k = new THREE.Mesh(new THREE.SphereGeometry(14, 16, 12), sMat('handle'));
      k.position.set(hx, hy, t / 2 + 14); g.add(k);
    } else if (style === 'slot') {
      if (drawer) addBox(g, 120, 16, 3, 0, h / 2 - 22, t / 2, sMat('dark'), false);
      else addBox(g, 16, 120, 3, hx + (hinge === 'L' ? 10 : -10), hy, t / 2, sMat('dark'), false);
    } else if (style === 'channel') {
      addBox(g, w - 4, 14, 3, 0, h / 2 - 9, t / 2, sMat('alu'), false);
    } else if (style === 'alu') {
      if (drawer) addBox(g, w, 20, 22, 0, h / 2 - 10, 2, sMat('alu'), false);
      else addBox(g, 20, h, 22, hinge === 'L' ? w / 2 - 10 : -w / 2 + 10, 0, 2, sMat('alu'), false);
    } else if (style === 'bevel') {
      addBox(g, w, 10, 4, 0, h / 2 - 5, t / 2 + 1, sMat('dark'), false);
    }
  }
  function buildLeaf(cab, w, h, opts) {
    const g = new THREE.Group();
    const st = styleOf(cab);
    const v = st.visual || {};
    const t = 18;
    const dm = getMat(cab.doorColor, { gloss: !!v.gloss, ...gOpt(cab, 'doorColor') });
    const glass = opts.glass;
    if (glass) {
      const fw = cab.aluSlim ? 20 : 32, am = cab.aluColor ? aluMat(cab.aluColor) : sMat('alu');
      addBox(g, w, fw, t, 0, h / 2 - fw / 2, 0, am);
      addBox(g, w, fw, t, 0, -h / 2 + fw / 2, 0, am);
      addBox(g, fw, h - 2 * fw, t, -w / 2 + fw / 2, 0, 0, am);
      addBox(g, fw, h - 2 * fw, t, w / 2 - fw / 2, 0, 0, am);
      const gl = addBox(g, w - 2 * fw, h - 2 * fw, 5, 0, 0, 0, glassMat(cab.glassType || 'glass'), false);
      gl.castShadow = false;
    } else if (v.frame) {
      const f = Math.min(v.frame, w / 4, h / 4);
      const fm = v.alu ? sMat('alu') : dm;
      addBox(g, w, f, t, 0, h / 2 - f / 2, 0, fm);
      addBox(g, w, f, t, 0, -h / 2 + f / 2, 0, fm);
      addBox(g, f, h - 2 * f, t, -w / 2 + f / 2, 0, 0, fm);
      addBox(g, f, h - 2 * f, t, w / 2 - f / 2, 0, 0, fm);
      const pz = v.raised ? 2 : -4;
      addBox(g, w - 2 * f, h - 2 * f, t - 8, 0, 0, pz, dm);
      if (v.raised && w - 2 * f > 80 && h - 2 * f > 80) addBox(g, w - 2 * f - 50, h - 2 * f - 50, 4, 0, 0, t / 2 + 1, dm);
    } else {
      addBox(g, w, h, t, 0, 0, 0, dm);
    }
    if (v.louver && !glass) {
      const n = Math.max(3, Math.floor((h - 120) / 40));
      for (let i = 0; i < n; i++) addBox(g, w - 90, 8, 4, 0, -h / 2 + 60 + (h - 120) * (i + 0.5) / n, t / 2 + 2, sMat('alu'), false);
    }
    if (v.trim && !glass) addBox(g, w - 40, 10, 3, 0, h / 2 - 50, t / 2 + 1.5, sMat('alu'), false);
    // 把手（玻璃門固定為一字型）
    if (glass) addHandle(g, { ...cab, handle: 'bar' }, w, h, t, opts.hinge, opts.handleY);
    else addHandle(g, cab, w, h, t, opts.hinge, opts.handleY);
    return g;
  }

  /* ---------- 櫃體 ---------- */
  // 補板：前方一片補板（前緣對齊門片面）＋後方一支 50mm 固定條；補滿櫃體與牆之間的空隙
  function buildFiller(g, cab, y0) {
    const { w, d, h } = cab;
    const bm = getMat(cab.bodyColor, gOpt(cab, 'bodyColor'));
    addBox(g, w, h, B, 0, y0 + h / 2, d / 2 - B / 2, bm);
    const sw = Math.min(50, w);
    addBox(g, sw, h, Math.max(10, d - B), 0, y0 + h / 2, -B / 2, bm);
  }
  const SINK_RAIL = 80;   // 水槽櫃檔板高
  function buildStdBody(g, cab, y0, open) {
    const { w, d, h } = cab;
    const bm = getMat(cab.bodyColor, gOpt(cab, 'bodyColor'));
    const zb = -d / 2;
    /* noSideL／noSideR：不做左／右側板，和隔壁櫃相通（例：更衣室轉角的 L 形吊衣區，中間不要隔板） */
    if (!cab.noSideL) addBox(g, B, h, d, -w / 2 + B / 2, y0 + h / 2, 0, bm);
    if (!cab.noSideR) addBox(g, B, h, d, w / 2 - B / 2, y0 + h / 2, 0, bm);
    if (cab.hoodHang) {
      // 抽油煙機吊櫃：無頂板、無底板、無背板；前緣上下各一支、後緣上方一支 80mm 檔板（夾在左右側板中間）
      const R = SINK_RAIL;
      addBox(g, w - 2 * B, R, B, 0, y0 + h - R / 2, d / 2 - B / 2, bm);
      addBox(g, w - 2 * B, R, B, 0, y0 + R / 2, d / 2 - B / 2, bm);
      addBox(g, w - 2 * B, R, B, 0, y0 + h - R / 2, zb + B / 2, bm);
    } else addBox(g, w - 2 * B, B, d, 0, y0 + B / 2, 0, bm);
    if (cab.hoodHang) { /* 上方已處理 */ }
    else if (cab.sinkBase) {
      // 水槽櫃：無頂板；前緣上方、後緣上下各一支 80mm 檔板（夾在左右側板中間），後檔板內側一片 8mm 背板
      const R = SINK_RAIL;
      addBox(g, w - 2 * B, R, B, 0, y0 + h - R / 2, d / 2 - B / 2, bm);
      addBox(g, w - 2 * B, R, B, 0, y0 + h - R / 2, zb + B / 2, bm);
      addBox(g, w - 2 * B, R, B, 0, y0 + B + R / 2, zb + B / 2, bm);
      addBox(g, w - 2 * B, h - B, D.BACK, 0, y0 + B + (h - B) / 2, zb + B + D.BACK / 2, bm);
    } else if (!cab.hanging && counterOver(cab).length) {
      // 水槽 / 爐具下方：頂板改為前後橫料
      addBox(g, w - 2 * B, B, 90, 0, y0 + h - B / 2, d / 2 - 45, bm);
      addBox(g, w - 2 * B, B, 90, 0, y0 + h - B / 2, -d / 2 + 45, bm);
    } else addBox(g, w - 2 * B, B, d, 0, y0 + h - B / 2, 0, bm);
    if (!cab.noBack && !cab.sinkBase) addBox(g, w - 2 * B + 10, h - 2 * B + 10, D.BACK, 0, y0 + h / 2, zb + 14, getMat(cab.bodyColor, gOpt(cab, 'bodyColor')));
    const backFace = cab.sinkBase ? zb + B + D.BACK : cab.noBack ? zb : zb + 18;
    cab.shelves.forEach(s => {
      const inset = s.fixed ? 0 : 20;
      const sd = d - (backFace - zb) - inset - 2;
      addBox(g, w - 2 * B - (s.fixed ? 0 : 4), B, sd, 0, y0 + s.y + B / 2, backFace + sd / 2, bm).userData.shelf = true;
    });
    if (cab.rod) {
      const top = cab.shelves.filter(s => s.y < h - 200).reduce((m, s) => Math.max(m, s.y), 0);
      const ry = y0 + (top ? top - 60 : h - B - 60);
      const r = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, w - 2 * B, 16), sMat('rod'));
      r.rotation.z = Math.PI / 2; r.position.set(0, ry, 0); g.add(r);
    }
    buildFronts(g, cab, y0, w, d / 2, 0, open);
  }

  function buildFronts(g, cab, y0, w, zFront, xCenter, open) {
    const rows = rowsWithFiller(cab);
    let yTop = y0 + cab.h;
    const gap = 2, t = 18;
    const zf = zFront + t / 2 + 1;
    rows.forEach((r, ri) => {
      const rh = r.h * 10;
      const yc = yTop - rh / 2;
      const hh = rh - 2 * gap;
      const lip = rowLip(cab, rows, ri);
      if (r.t === 'E') {
        // 電器抽：開放格，底部一片可拉出的托盤（櫃身色）＋前方 H50 抽頭（門片色）
        const tg = new THREE.Group(), tw = w - 2 * B - 26, td = cab.d - 60, fh = E_FRONT;
        addBox(tg, w - 2 * gap, fh - 2 * gap, t, 0, fh / 2, 0, getMat(cab.doorColor, gOpt(cab, 'doorColor')));
        addBox(tg, tw, B, td, 0, fh - B / 2 - 4, -t / 2 - td / 2, getMat(cab.bodyColor, gOpt(cab, 'bodyColor')));
        tg.position.set(xCenter, yTop - rh, zf + (open ? td * 0.6 : 0));
        tg.userData.front = 'tray';
        g.add(tg);
      } else if (r.t === 'D') {
        const dg = new THREE.Group();
        const leaf = buildLeaf(cab, w - 2 * gap, hh, { hinge: null });
        dg.add(leaf);
        // 屜身
        const bd = Math.min(cab.d - 80, 520), bh = Math.max(60, rh - 70);
        const box = new THREE.Group();
        const bm = sMat('back');
        addBox(box, w - 2 * B - 30, bh, 12, 0, 0, -bd, bm);
        addBox(box, 12, bh, bd, -(w - 2 * B - 30) / 2 + 6, 0, -bd / 2, bm);
        addBox(box, 12, bh, bd, (w - 2 * B - 30) / 2 - 6, 0, -bd / 2, bm);
        addBox(box, w - 2 * B - 30, 8, bd, 0, -bh / 2, -bd / 2, bm);
        box.position.set(0, -(rh - bh) / 2 + 20, -t / 2);
        dg.add(box);
        dg.position.set(xCenter, yc, zf + (open ? bd * 0.65 : 0));
        dg.userData.front = 'drawer';
        g.add(dg);
      } else if (!OPEN_ROW(r.t)) {
        const glass = r.t === 'G' || r.t === 'GP';
        const leaves = [];
        if (r.t === 'P' || r.t === 'GP') leaves.push(['L', -w / 4, w / 2], ['R', w / 4, w / 2]);
        else if (r.t === 'F') [-3, -1, 1, 3].forEach((k, i) => leaves.push([i % 2 ? 'R' : 'L', k * w / 8, w / 4]));
        else leaves.push([r.t === 'R' ? 'R' : 'L', 0, w]);
        leaves.forEach(([hinge, cx, lw]) => {
          const leaf = buildLeaf(cab, lw - 2 * gap, hh + lip, { hinge, glass, handleY: rh > 900 ? -hh / 2 + Math.min(1000, hh * 0.45) : 0 });
          const pivot = new THREE.Group();
          const px = hinge === 'L' ? cx - lw / 2 + gap : cx + lw / 2 - gap;
          pivot.position.set(xCenter + px, yc - lip / 2, zFront + 1);
          leaf.position.set(hinge === 'L' ? (lw - 2 * gap) / 2 : -(lw - 2 * gap) / 2, 0, t / 2);
          pivot.add(leaf);
          if (open) pivot.rotation.y = (hinge === 'L' ? -1 : 1) * (95 * Math.PI / 180);
          pivot.userData.front = 'door';
          g.add(pivot);
        });
      }
      yTop -= rh;
    });
  }

  function buildCorner(g, cab, y0, open) {
    const { w, d, h } = cab;
    const bm = getMat(cab.bodyColor, gOpt(cab, 'bodyColor'));
    const L = -w / 2;
    // 背側 (沿 -z)
    addBox(g, w, h, B, 0, y0 + h / 2, L + B / 2, bm);
    // 左側 (沿 -x)
    addBox(g, B, h, w - B, L + B / 2, y0 + h / 2, B / 2, bm);
    // 右端側板、前端側板
    addBox(g, B, h, d - B, w / 2 - B / 2, y0 + h / 2, L + B + (d - B) / 2, bm);
    addBox(g, d - B, h, B, L + B + (d - B) / 2, y0 + h / 2, w / 2 - B / 2, bm);
    const lshape = [[L + B, L + B], [w / 2 - B, L + B], [w / 2 - B, L + d], [L + d, L + d], [L + d, w / 2 - B], [L + B, w / 2 - B]];
    addExtrude(g, lshape, B, bm, y0);
    addExtrude(g, lshape, B, bm, y0 + h - B);
    cab.shelves.forEach(s => addExtrude(g, lshape, B, bm, y0 + s.y));
    // 內角面：面 A（朝 +z，x 從 L+d 到 w/2）放門；面 B（朝 +x）封板或開放
    const faceW = w / 2 - (L + d);
    const hasDoor = cab.fronts.some(r => !OPEN_ROW(r.t));
    if (hasDoor) {
      buildFronts(g, { ...cab, w: faceW }, y0, faceW, L + d, (L + d + w / 2) / 2, open);
      addBox(g, B, h, faceW, L + d + B / 2 + 1, y0 + h / 2, (L + d + w / 2) / 2, bm);
    }
  }

  function triShape(cab) {
    const { w, d } = cab;
    const s = cab.triSize;
    const L = -w / 2, T0 = -d / 2;
    const P = (x, z) => [L + x, T0 + z];
    if (cab.triType === '02') {
      let cx, cz, r;
      if (s === '5535') { cx = 121; cz = 341; r = 220; } else { cx = 0; cz = 0; r = w; }
      const pts = [P(0, 0), P(w, 0)];
      if (cz > 0) pts.push(P(w, cz));
      for (let i = 0; i <= 16; i++) { const a = (i / 16) * Math.PI / 2; pts.push(P(cx + r * Math.cos(a), cz + r * Math.sin(a))); }
      pts.push(P(0, d));
      return pts;
    }
    if (s === '5535') return [P(0, 0), P(w, 0), P(w, 341), P(121, d), P(0, d)];
    return [P(0, 0), P(w, 0), P(w, 94), P(94, d), P(0, d)];
  }
  function buildTri(g, cab, y0) {
    const { w, d, h } = cab;
    const bm = getMat(cab.bodyColor, gOpt(cab, 'bodyColor'));
    if (cab.triType === '00') {
      addBox(g, w, h, B, 0, y0 + h / 2, -d / 2 + B / 2, bm);
      addBox(g, B, h, d - B, w / 2 - B / 2, y0 + h / 2, B / 2, bm);
      return;
    }
    const sh = triShape(cab);
    addBox(g, w, h, B, 0, y0 + h / 2, -d / 2 + B / 2, bm);
    addBox(g, B, h, d - B, -w / 2 + B / 2, y0 + h / 2, B / 2, bm);
    addExtrude(g, sh, B, bm, y0);
    addExtrude(g, sh, B, bm, y0 + h - B);
    cab.shelves.forEach(s => addExtrude(g, sh, B, bm, y0 + s.y));
    // 腳
    [[-w / 2 + 40, -d / 2 + 40], [w / 2 - 50, -d / 2 + 40], [-w / 2 + 40, d / 2 - 50]].forEach(([x, z]) => {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(14, 14, y0, 10), sMat('dark'));
      leg.position.set(x, y0 / 2, z); g.add(leg);
    });
  }

  function buildDesk(g, cab) {
    const geo0 = deskGeom(cab), t = cab.thick;
    const s = new THREE.Shape();
    geo0.pts.forEach((p, i) => i ? s.lineTo(p[0], -p[1]) : s.moveTo(p[0], -p[1]));
    deskHoles(cab).forEach(hp => { const hl = new THREE.Path(); hp.forEach((p, i) => i ? hl.lineTo(p[0], -p[1]) : hl.moveTo(p[0], -p[1])); hl.closePath(); s.holes.push(hl); });
    let b = 0, seg = 1;
    if (cab.edge === 'q') { b = Math.min(6, t / 3); seg = 4; }
    else if (cab.edge === 'h') { b = t / 2 - 0.5; seg = 6; }
    else if (cab.edge === 'c') { b = Math.min(5, t / 2 - 1); seg = 1; }
    const geo = new THREE.ExtrudeGeometry(s, b ? { depth: t - 2 * b, bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelOffset: -b, bevelSegments: seg, curveSegments: 8 } : { depth: t, bevelEnabled: false });
    if (b) geo.translate(0, 0, b);
    scaleUV(geo, grainOf(cab, 'topColor') === 'v');
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, getMat(cab.topColor || '407'));
    mesh.position.y = cab.y; mesh.castShadow = mesh.receiveShadow = true;
    const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 30), edgeMat()); e.userData.isEdge = true; mesh.add(e);
    g.add(mesh);
    // 止水溝槽：外露邊下方 12mm 處
    if (cab.edge === 'drip') {
      geo0.edges.filter(ed => !ed.wall).forEach(ed => {
        const mx = (ed.p[0] + ed.q[0]) / 2, mz = (ed.p[1] + ed.q[1]) / 2, ang = Math.atan2(ed.q[1] - ed.p[1], ed.q[0] - ed.p[0]);
        const nx = -(ed.q[1] - ed.p[1]) / ed.len, nz = (ed.q[0] - ed.p[0]) / ed.len;
        // 內側方向（朝多邊形內）
        const inside = pointInPoly(mx + nx * 20, mz + nz * 20, geo0.pts) ? 1 : -1;
        const gm = addBox(g, Math.max(10, ed.len - 30), 3, 6, mx + nx * 12 * inside, cab.y - 1, mz + nz * 12 * inside, sMat('dark'), false);
        gm.rotation.y = -ang;
      });
    }
  }


  /* ---------- 廚房設備 ---------- */
  const stateCabs = () => (window.App && App.state && App.state.cabinets) || [];
  // 世界座標 ↔ 物件局部座標
  function toLocal(o, wx, wz) {
    const r = o.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), dx = wx - o.x, dz = wz - o.z;
    return [c * dx - s * dz, s * dx + c * dz];
  }
  function toWorld(o, lx, lz) {
    const r = o.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return [o.x + lx * c + lz * s, o.z - lx * s + lz * c];
  }
  const isCounterAppl = c => !!c && c.kind === 'appl' && c.mount === 'counter';
  // 位於此落地櫃上方的水槽 / 爐具
  function counterOver(cab) {
    const top = cab.y + cab.h;
    return stateCabs().filter(a => isCounterAppl(a) && a.id !== cab.id).filter(a => {
      const [lx, lz] = toLocal(cab, a.x, a.z), at = a.y + a.h;
      return Math.abs(lx) < cab.w / 2 - 20 && Math.abs(lz) < cab.d / 2 + 60 && at > top - 5 && at < top + 80;
    });
  }
  // 桌面開孔（桌面局部座標多邊形）
  function deskHoles(desk) {
    const g = deskGeom(desk), top = desk.y + desk.thick;
    return stateCabs().filter(isCounterAppl).filter(a => {
      const at = a.y + a.h, [lx, lz] = toLocal(desk, a.x, a.z);
      return at > top - 12 && at < top + 30 && pointInPoly(lx, lz, g.pts);
    }).map(a => {
      const it = D.byCode[a.code] || a, cut = it.cut || [a.w - 40, a.d - 40], cw = cut[0] / 2, cd = cut[1] / 2;
      // 開孔限制在桌面外框內（留 5mm），避免超出外框造成無法開孔
      const xs = g.pts.map(p => p[0]), zs = g.pts.map(p => p[1]);
      const cx = v => Math.max(Math.min(...xs) + 5, Math.min(Math.max(...xs) - 5, v)), cz = v => Math.max(Math.min(...zs) + 5, Math.min(Math.max(...zs) - 5, v));
      return [[-cw, -cd], [cw, -cd], [cw, cd], [-cw, cd]].map(([x, z]) => { const w = toWorld(a, x, z), l = toLocal(desk, w[0], w[1]); return [cx(l[0]), cz(l[1])]; });
    });
  }
  function applMat(name) {
    const P = {
      steel: () => new THREE.MeshStandardMaterial({ color: 0xc9cdd1, metalness: 0.65, roughness: 0.32 }),
      glassBlack: () => new THREE.MeshStandardMaterial({ color: 0x18191b, metalness: 0.25, roughness: 0.12 }),
      white: () => new THREE.MeshStandardMaterial({ color: 0xf3f3f1, roughness: 0.45 }),
      burner: () => new THREE.MeshStandardMaterial({ color: 0x2a2a2a, metalness: 0.4, roughness: 0.5 }),
      window: () => new THREE.MeshStandardMaterial({ color: 0x3b4148, metalness: 0.3, roughness: 0.1, transparent: true, opacity: 0.85 }),
      led: () => new THREE.MeshBasicMaterial({ color: 0x7fd13b }),
      gold: () => new THREE.MeshStandardMaterial({ color: 0xc9a24a, metalness: 0.8, roughness: 0.3 }),
      gray: () => new THREE.MeshStandardMaterial({ color: 0x6e7074, metalness: 0.6, roughness: 0.45 }),
      black: () => new THREE.MeshStandardMaterial({ color: 0x2b2b2d, metalness: 0.5, roughness: 0.55 }),
      mirror: () => new THREE.MeshStandardMaterial({ color: 0xcfd8e0, metalness: 0.95, roughness: 0.05 }),
      fabric: () => new THREE.MeshStandardMaterial({ color: 0xb3a596, roughness: 0.95 }),   // 沙發布面（暖灰）
      mattress: () => new THREE.MeshStandardMaterial({ color: 0xf5f1ea, roughness: 0.9 }),
      duvet: () => new THREE.MeshStandardMaterial({ color: 0xe6ded1, roughness: 1 }),      // 棉被（亞麻米）
      cushion: () => new THREE.MeshStandardMaterial({ color: 0xa9866a, roughness: 1 }),    // 抱枕（焦糖）
      throwBlanket: () => new THREE.MeshStandardMaterial({ color: 0x8f9a8c, roughness: 1 })   // 披毯（灰綠）
    };
    const k = 'appl_' + name;
    if (!special[k]) special[k] = P[name]();
    return special[k];
  }
  // 軟裝用的圓角軟塊（枕頭、棉被、床墊）：方塊的每個頂點往圓角半徑 r 收，沒有硬邊也不畫輪廓線；o.wave 讓上表面有一點布的起伏
  function softBox(parent, w, h, d, x, y, z, mat, r, o) {
    o = o || {}; r = Math.max(1, Math.min(r, w / 2, h / 2, d / 2));
    const seg = o.seg || 10, geo = new THREE.BoxGeometry(w, h, d, seg, Math.max(4, Math.round(seg / 2)), seg), pos = geo.attributes.position, nor = geo.attributes.normal;
    const hx = w / 2 - r, hy = h / 2 - r, hz = d / 2 - r, cl = (v, m) => Math.max(-m, Math.min(m, v));
    for (let i = 0; i < pos.count; i++) {
      const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i), cx = cl(px, hx), cy = cl(py, hy), cz = cl(pz, hz);
      let dx = px - cx, dy = py - cy, dz = pz - cz; const L = Math.hypot(dx, dy, dz);
      if (L > 1e-6) { dx /= L; dy /= L; dz /= L; nor.setXYZ(i, dx, dy, dz); }
      let ny = cy + dy * r;
      if (o.wave && py > 0) ny += o.wave * Math.sin(px / w * 9 + pz / d * 4) * Math.cos(pz / d * 7) * (1 - Math.abs(dy) * 0.3);
      if (o.puff) ny += (py > 0 ? 1 : -1) * o.puff * Math.cos(cl(px / (w / 2), 1) * Math.PI / 2) * Math.cos(cl(pz / (d / 2), 1) * Math.PI / 2);
      pos.setXYZ(i, cx + dx * r, ny, cz + dz * r);
    }
    if (o.wave || o.puff) geo.computeVertexNormals();
    const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z);
    if (o.rx) m.rotation.x = o.rx; if (o.ry) m.rotation.y = o.ry; if (o.rz) m.rotation.z = o.rz;
    m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
  }
  function cyl(g, r, h, x, y, z, mat, seg = 24) {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), mat);
    m.position.set(x, y, z); m.castShadow = true; g.add(m); return m;
  }
  /* ---------- 玻璃材質庫（門片、鋁框門、固定隔屏、櫃體玻璃門共用） ---------- */
  const GLASS_TYPES = [
    ['glass', '清玻璃'], ['ultra', '超白玻璃'], ['frost', '霧面（噴砂）玻璃'], ['reeded', '長虹玻璃'], ['bronze', '茶色玻璃'], ['grayglass', '灰色玻璃'], ['blackglass', '黑色玻璃'],
    ['checker', '方格壓花玻璃'], ['water', '水波紋玻璃'], ['flower', '海棠花壓花玻璃'], ['wire', '鐵絲網玻璃'], ['laminated', '夾紗玻璃'],
    ['mirror', '明鏡'], ['bronzemirror', '茶鏡'], ['graymirror', '灰鏡'], ['blackmirror', '墨鏡'], ['goldmirror', '金鏡'],
    ['lacwhite', '烤漆玻璃 白'], ['lacblack', '烤漆玻璃 黑'], ['lacgray', '烤漆玻璃 灰'], ['lacgreen', '烤漆玻璃 墨綠'], ['lacblue', '烤漆玻璃 灰藍']
  ];
  const GLASS_KEYS = new Set(GLASS_TYPES.map(x => x[0]));
  const glassCache = new Map(), glassTexCache = new Map();
  // 程序紋理：長虹直條、方格、水波、海棠花、鐵絲網、夾紗
  function glassPattern(kind) {
    if (glassTexCache.has(kind)) return glassTexCache.get(kind);
    const c = document.createElement('canvas'); c.width = c.height = 256; const g = c.getContext('2d');
    g.fillStyle = '#ffffff'; g.fillRect(0, 0, 256, 256);
    const line = (a) => { g.strokeStyle = `rgba(120,135,140,${a})`; };
    if (kind === 'reeded') { for (let x = 0; x < 256; x += 16) { const gr = g.createLinearGradient(x, 0, x + 16, 0); gr.addColorStop(0, '#dfe6e8'); gr.addColorStop(0.5, '#ffffff'); gr.addColorStop(1, '#c9d3d6'); g.fillStyle = gr; g.fillRect(x, 0, 16, 256); } }
    else if (kind === 'checker') { for (let x = 0; x < 256; x += 32) for (let y = 0; y < 256; y += 32) { const gr = g.createRadialGradient(x + 16, y + 16, 2, x + 16, y + 16, 20); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#cfd8db'); g.fillStyle = gr; g.fillRect(x, y, 32, 32); } }
    else if (kind === 'water') { line(0.35); g.lineWidth = 2; for (let y = 0; y < 256; y += 10) { g.beginPath(); for (let x = 0; x <= 256; x += 8) g.lineTo(x, y + Math.sin((x + y) / 18) * 4); g.stroke(); } }
    else if (kind === 'flower') { for (let x = 0; x < 256; x += 32) for (let y = 0; y < 256; y += 32) { g.fillStyle = '#e3eaec'; for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2; g.beginPath(); g.ellipse(x + 16 + Math.cos(a) * 7, y + 16 + Math.sin(a) * 7, 7, 4, a, 0, Math.PI * 2); g.fill(); } g.fillStyle = '#c9d3d6'; g.beginPath(); g.arc(x + 16, y + 16, 3, 0, Math.PI * 2); g.fill(); } }
    else if (kind === 'wire') { g.strokeStyle = 'rgba(70,75,80,0.9)'; g.lineWidth = 1.5; for (let i = -256; i < 512; i += 24) { g.beginPath(); g.moveTo(i, 0); g.lineTo(i + 256, 256); g.stroke(); g.beginPath(); g.moveTo(i + 256, 0); g.lineTo(i, 256); g.stroke(); } }
    else if (kind === 'laminated') { for (let i = 0; i < 1500; i++) { g.strokeStyle = `rgba(255,255,255,${0.3 + Math.random() * 0.5})`; g.lineWidth = 1; const x = Math.random() * 256, y = Math.random() * 256; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (Math.random() - 0.5) * 30, y + (Math.random() - 0.5) * 30); g.stroke(); } g.fillStyle = 'rgba(225,232,234,0.5)'; g.fillRect(0, 0, 256, 256); }
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    glassTexCache.set(kind, t); return t;
  }
  function glassMat(key) {
    key = GLASS_KEYS.has(key) ? key : 'glass';
    if (glassCache.has(key)) return glassCache.get(key);
    const P = (o) => new THREE.MeshPhysicalMaterial({ roughness: 0.05, transparent: true, depthWrite: false, side: THREE.DoubleSide, ...o });
    const M2 = (o) => new THREE.MeshStandardMaterial({ roughness: 0.06, metalness: 0.45, side: THREE.DoubleSide, ...o });   // 無環境貼圖，鏡面以高光淺色近似
    const tex = (kind, rep) => { const t = glassPattern(kind).clone(); t.needsUpdate = true; t.repeat.set(rep, rep); return t; };
    let m;
    switch (key) {
      case 'glass': m = P({ color: 0xcfe6ec, opacity: 0.28 }); break;
      case 'ultra': m = P({ color: 0xeef6f8, opacity: 0.18 }); break;
      case 'frost': m = P({ color: 0xe9eef0, roughness: 0.6, opacity: 0.62 }); break;
      case 'reeded': m = P({ color: 0xffffff, map: tex('reeded', 4), roughness: 0.3, opacity: 0.55 }); break;
      case 'bronze': m = P({ color: 0x8a6a4a, opacity: 0.55 }); break;
      case 'grayglass': m = P({ color: 0x6f7378, opacity: 0.55 }); break;
      case 'blackglass': m = P({ color: 0x1e2022, opacity: 0.8 }); break;
      case 'checker': m = P({ color: 0xffffff, map: tex('checker', 6), roughness: 0.35, opacity: 0.6 }); break;
      case 'water': m = P({ color: 0xffffff, map: tex('water', 5), roughness: 0.3, opacity: 0.6 }); break;
      case 'flower': m = P({ color: 0xffffff, map: tex('flower', 6), roughness: 0.4, opacity: 0.65 }); break;
      case 'wire': m = P({ color: 0xdfe8ea, map: tex('wire', 6), roughness: 0.15, opacity: 0.55 }); break;
      case 'laminated': m = P({ color: 0xffffff, map: tex('laminated', 3), roughness: 0.5, opacity: 0.75 }); break;
      case 'mirror': m = M2({ color: 0xe6ebee }); break;
      case 'bronzemirror': m = M2({ color: 0xb08f6a }); break;
      case 'graymirror': m = M2({ color: 0x9aa1a7 }); break;
      case 'blackmirror': m = M2({ color: 0x4a4d52 }); break;
      case 'goldmirror': m = M2({ color: 0xc9a85a }); break;
      case 'lacwhite': m = new THREE.MeshStandardMaterial({ color: 0xf4f4f2, roughness: 0.08, metalness: 0.1 }); break;
      case 'lacblack': m = new THREE.MeshStandardMaterial({ color: 0x1c1c1e, roughness: 0.08, metalness: 0.15 }); break;
      case 'lacgray': m = new THREE.MeshStandardMaterial({ color: 0x8c8f93, roughness: 0.08, metalness: 0.1 }); break;
      case 'lacgreen': m = new THREE.MeshStandardMaterial({ color: 0x3d5a4b, roughness: 0.08, metalness: 0.1 }); break;
      case 'lacblue': m = new THREE.MeshStandardMaterial({ color: 0x4a5e74, roughness: 0.08, metalness: 0.1 }); break;
      default: m = P({ color: 0xcfe6ec, opacity: 0.28 });
    }
    glassCache.set(key, m); return m;
  }
  const isGlassKey = k => GLASS_KEYS.has(k);
  const ALU_COLORS = [['silver', '銀色（陽極）'], ['black', '黑色'], ['white', '白色'], ['champagne', '香檳金'], ['bronze', '古銅'], ['gray', '鐵灰']];
  const aluMat = c => ({ silver: () => sMat('frameSilver'), black: () => sMat('frameBlack'), white: () => sMat('frame'), champagne: () => sMat('aluChampagne'), bronze: () => sMat('aluBronze'), gray: () => sMat('aluGray') }[c] || (() => sMat('alu')))();

  /* ---------- 窗簾 ---------- */
  const CURTAIN_STYLES = [['wave', '蛇形簾（S 形）'], ['pleat', '打摺布簾'], ['sheer', '紗簾'], ['roller', '捲簾'], ['zebra', '斑馬簾（調光簾）'], ['venetian', '橫式百葉'], ['vertical', '直立百葉'], ['roman', '羅馬簾'], ['honeycomb', '蜂巢簾']];
  const CURTAIN_COLORS = [['white', '白'], ['beige', '米白'], ['sand', '奶茶'], ['gray', '淺灰'], ['dark', '深灰'], ['blue', '灰藍'], ['green', '墨綠'], ['brown', '咖啡'], ['pink', '粉'], ['wood', '木色']];
  const CURTAIN_HEX = { white: 0xf5f3ee, beige: 0xe6ddcc, sand: 0xcdb79a, gray: 0xb9b9b6, dark: 0x5c5c5e, blue: 0x8798a8, green: 0x4f6a5b, brown: 0x7a5c48, pink: 0xe3c1c4, wood: 0xb58d62 };
  const ROLLS = ['roller', 'zebra', 'roman', 'honeycomb'];
  function buildCurtain(g, cab) {
    const { w, d, h } = cab, y0 = cab.y, st = cab.cstyle || 'wave';
    const open = Math.max(0, Math.min(1, (cab.copen != null ? +cab.copen : 0) / 100));
    const hex = CURTAIN_HEX[cab.ccolor || 'beige'] || CURTAIN_HEX.beige;
    const sheer = st === 'sheer';
    const fab = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.92, side: THREE.DoubleSide, ...(sheer ? { transparent: true, opacity: 0.42, depthWrite: false } : {}) });
    const rail = sMat('rod'), rodDark = applMat('gray');
    const zb = -d / 2 + 25;   // 軌道／布面位置（靠牆側，正面朝 +z）
    const top = y0 + h;
    if (!ROLLS.includes(st) && st !== 'venetian' && st !== 'vertical') {
      // 布簾：軌道 + 波浪狀布面（ExtrudeGeometry：XZ 波形往下擠出）
      addBox(g, w, 24, 30, 0, top - 12, zb, rail, false);
      const panels = cab.cpanels === '1' ? 1 : 2, covered = w * (1 - open), A = st === 'pleat' ? 22 : 34, P = st === 'pleat' ? 95 : 150, t = 7, fh = h - 40;
      const makePanel = (x0, pw) => {
        if (pw < 40) return;
        const sh = new THREE.Shape(), n = Math.max(4, Math.round(pw / 10));
        const zAt = x => zb + A * Math.sin(2 * Math.PI * x / P);
        sh.moveTo(x0, zAt(0) + t / 2);
        for (let i = 1; i <= n; i++) { const x = pw * i / n; sh.lineTo(x0 + x, zAt(x) + t / 2); }
        for (let i = n; i >= 0; i--) { const x = pw * i / n; sh.lineTo(x0 + x, zAt(x) - t / 2); }
        sh.closePath();
        const geo = new THREE.ExtrudeGeometry(sh, { depth: fh, bevelEnabled: false, steps: 1 });
        geo.rotateX(Math.PI / 2);   // (x, z, 擠出) → (x, 往下, z)
        const m = new THREE.Mesh(geo, fab); m.position.y = top - 30; m.castShadow = !sheer; m.receiveShadow = true; g.add(m);
      };
      if (panels === 1) makePanel(-w / 2, covered);
      else { makePanel(-w / 2, covered / 2); makePanel(w / 2 - covered / 2, covered / 2); }
    } else if (st === 'venetian') {
      addBox(g, w, 50, 50, 0, top - 25, zb, rodDark, false);
      const fh = (h - 60) * (1 - open), pitch = 50, n = Math.max(1, Math.floor(fh / pitch));
      const slat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.6, side: THREE.DoubleSide });
      for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(w - 10, 2, 40), slat); m.position.set(0, top - 60 - pitch * i, zb); m.rotation.x = -0.35; m.castShadow = true; g.add(m); }
      addBox(g, w - 10, 14, 30, 0, top - 60 - pitch * n, zb, slat, false);   // 底軌
      [-w / 2 + 80, w / 2 - 80].forEach(x => addBox(g, 3, fh, 3, x, top - 50 - fh / 2, zb + 24, rodDark, false));
    } else if (st === 'vertical') {
      addBox(g, w, 40, 50, 0, top - 20, zb, rodDark, false);
      const pitch = 80, n = Math.max(1, Math.floor(w * (1 - open) / pitch));
      const slat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.85, side: THREE.DoubleSide });
      for (let i = 0; i < n; i++) { const m = new THREE.Mesh(new THREE.BoxGeometry(89, h - 60, 2), slat); m.position.set(-w / 2 + 45 + pitch * i, top - 40 - (h - 60) / 2, zb); m.rotation.y = 0.5; m.castShadow = true; g.add(m); }
    } else {
      // 捲簾類：上盒 + 平面布 + 底桿；斑馬簾加橫條、蜂巢簾加橫紋、羅馬簾分段摺
      addBox(g, w, 60, 60, 0, top - 30, zb, st === 'honeycomb' ? rail : rodDark, false);
      const fh = Math.max(30, (h - 70) * (1 - open)), ftop = top - 60;
      if (st === 'roman') {
        const seg = 320, n = Math.max(1, Math.ceil(fh / seg));
        for (let i = 0; i < n; i++) { const sh = Math.min(seg, fh - seg * i); addBox(g, w, sh, 6, 0, ftop - seg * i - sh / 2, zb + 4 + i * 2, fab, false); addBox(g, w, 18, 26, 0, ftop - seg * i - sh + 9, zb + 8 + i * 2, fab, false); }
      } else {
        addBox(g, w, fh, 5, 0, ftop - fh / 2, zb, fab, false);
        if (st === 'zebra') { const lite = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9, transparent: true, opacity: 0.55 }); for (let y = 60; y + 70 < fh; y += 150) addBox(g, w, 70, 7, 0, ftop - y - 35, zb, lite, false); }
        if (st === 'honeycomb') { const line = applMat('gray'); for (let y = 0; y < fh; y += 60) addBox(g, w, 1.5, 9, 0, ftop - y, zb, line, false); }
        addBox(g, w, 12, 14, 0, ftop - fh - 6, zb, st === 'zebra' ? rodDark : fab, false);   // 底桿
      }
    }
  }
  /* ---------- 燈具（北歐設計燈：依外型分類近似建模 + 點光源） ---------- */
  const LAMP_COLORS = [['white', '白'], ['black', '黑'], ['brass', '黃銅'], ['gray', '灰'], ['beige', '米'], ['green', '墨綠'], ['blue', '藍'], ['red', '紅'], ['orange', '橘'], ['pink', '粉']];
  const LAMP_HEX = { white: 0xf2f1ed, black: 0x2a2a2c, brass: 0xc9a24a, gray: 0x9a9a98, beige: 0xd8cbb4, green: 0x4f6a5b, blue: 0x3f5a78, red: 0xb34a3a, orange: 0xd97b2f, pink: 0xe3b4b8 };
  const KELVIN_HEX = { 2200: 0xffa757, 2700: 0xffb86c, 3000: 0xffc78f, 3500: 0xffd6ad, 4000: 0xffe3c7, 5000: 0xfff3e5, 6500: 0xffffff };
  function buildLamp(g, cab) {
    const it = D.byCode[cab.code] || cab, { w, d, h } = cab, y0 = cab.y, at = cab.at, shape = it.shape || 'dome';
    const dia = Math.min(w, d), lit = cab.lit !== false && !(window.Viewer && window.Viewer.lampsOn === false);
    const hex = LAMP_HEX[cab.lcolor] || LAMP_HEX.white, kel = KELVIN_HEX[cab.kelvin] || KELVIN_HEX[2700];
    const shadeMat = new THREE.MeshStandardMaterial({ color: hex, roughness: 0.55, metalness: cab.lcolor === 'brass' ? 0.7 : 0.1, side: THREE.DoubleSide, ...(lit ? { emissive: kel, emissiveIntensity: cab.lcolor === 'black' ? 0.08 : 0.35 } : {}) });
    const metal = sMat('frameBlack'), chrome = sMat('rod'), glow = new THREE.MeshBasicMaterial({ color: kel });
    const RH = (window.App && App.state && App.state.room) ? App.state.room.height : 2800;
    const mesh = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; m.castShadow = true; g.add(m); return m; };
    const cone = (rTop, rBot, hh, mat, y, open = true) => mesh(new THREE.CylinderGeometry(rTop, rBot, hh, 40, 1, open), mat, 0, y, 0);
    const dome = (r, y, mat = shadeMat, s = 1) => { const m = mesh(new THREE.SphereGeometry(r, 36, 18, 0, Math.PI * 2, 0, Math.PI / 2), mat, 0, y, 0); m.scale.y = s; return m; };
    const sphere = (r, y, mat = shadeMat) => mesh(new THREE.SphereGeometry(r, 32, 20), mat, 0, y, 0);
    const bulb = (y) => mesh(new THREE.SphereGeometry(Math.max(18, dia * 0.07), 14, 10), glow, 0, y, 0);
    // 燈罩：以頂部 y=top、直徑 dia、高 sh 畫出；回傳光源中心高度
    const shade = (top, sh) => {
      const r = dia / 2;
      switch (shape) {
        case 'ph': { const t1 = sh * 0.45, t2 = sh * 0.3, t3 = sh * 0.25; cone(r * 0.12, r, t1, shadeMat, top - t1 / 2); cone(r * 0.1, r * 0.62, t2, shadeMat, top - t1 - t2 / 2 + 10); cone(r * 0.08, r * 0.38, t3, shadeMat, top - t1 - t2 - t3 / 2 + 18); bulb(top - t1 * 0.7); return top - t1 * 0.7; }
        case 'artichoke': { sphere(r * 0.55, top - sh / 2, metal); for (let ring = 0; ring < 6; ring++) { const n = 12, rr = r * (0.55 + 0.45 * Math.sin((ring + 1) / 7 * Math.PI)), yy = top - sh * (ring + 0.7) / 7; for (let k = 0; k < n; k++) { const a = (k + ring * 0.5) / n * Math.PI * 2, m = mesh(new THREE.BoxGeometry(r * 0.3, sh / 6, 2), shadeMat, Math.sin(a) * rr, yy, Math.cos(a) * rr); m.rotation.y = a; m.rotation.x = -0.6; } } bulb(top - sh / 2); return top - sh / 2; }
        case 'mushroom': { dome(r, top - r * 0.55, shadeMat, 0.55); bulb(top - r * 0.5); return top - r * 0.5; }
        case 'dome': { const rr = Math.min(r, sh); dome(r, top - rr, shadeMat, rr / r); if (/vp1|vp3|vp9|flowerpot/i.test(it.name)) { dome(r * 0.52, top - rr - r * 0.42, shadeMat, 0.9); } bulb(top - rr * 0.6); return top - rr * 0.6; }
        case 'lantern': { const m = sphere(r, top - sh / 2, shadeMat); m.scale.y = sh / dia; return top - sh / 2; }
        case 'sphere': sphere(Math.min(r, sh / 2), top - Math.min(r, sh / 2)); return top - Math.min(r, sh / 2);
        case 'bell': cone(r * 0.35, r, sh * 0.7, shadeMat, top - sh * 0.35); cone(r * 0.98, r, sh * 0.3, shadeMat, top - sh * 0.85); bulb(top - sh * 0.5); return top - sh * 0.5;
        case 'bulb': mesh(new THREE.CylinderGeometry(r * 0.3, r * 0.3, sh * 0.3, 16), metal, 0, top - sh * 0.15, 0); sphere(r, top - sh * 0.3 - r, glow); return top - sh * 0.3 - r;
        case 'disc': cone(r, r * 0.92, sh, shadeMat, top - sh / 2, false); return top - sh;
        case 'cylinder': cone(r, r, sh, shadeMat, top - sh / 2); bulb(top - sh / 2); return top - sh / 2;
        case 'tube': { const m = mesh(new THREE.CylinderGeometry(sh / 2, sh / 2, w, 24), shadeMat, 0, top - sh / 2, 0); m.rotation.z = Math.PI / 2; return top - sh / 2; }
        case 'aj': { const m = cone(r * 0.2, r, sh, shadeMat, top - sh / 2); m.rotation.x = -0.5; bulb(top - sh * 0.6); return top - sh * 0.6; }
        default: cone(r * 0.3, r, sh, shadeMat, top - sh / 2); bulb(top - sh * 0.6); return top - sh * 0.6;
      }
    };
    let ly = y0 + h / 2;
    if (at === 'lamp_pendant') {
      const sh = Math.min(h, shape === 'sphere' || shape === 'lantern' ? h : Math.max(80, h * 0.9));
      const cordLen = Math.max(0, RH - (y0 + h));
      mesh(new THREE.CylinderGeometry(2, 2, cordLen || 1, 8), metal, 0, y0 + h + cordLen / 2, 0);
      mesh(new THREE.CylinderGeometry(50, 50, 20, 24), metal, 0, RH - 10, 0);   // 天花座
      ly = shade(y0 + h, sh);
    } else if (at === 'lamp_ceiling') {
      ly = shade(y0 + h, h); ly = y0 + h * 0.3;
    } else if (at === 'lamp_wall') {
      const sh = Math.min(h, dia * 0.8);
      mesh(new THREE.BoxGeometry(60, 90, 20), metal, 0, y0 + h / 2, -d / 2 + 10);   // 壁座
      const arm = mesh(new THREE.CylinderGeometry(6, 6, d - 40, 10), metal, 0, y0 + h - sh * 0.5, -d / 2 + (d - 40) / 2); arm.rotation.x = Math.PI / 2;
      ly = shade(y0 + h, sh);
    } else {   // 桌燈／立燈／無線燈：底座 + 燈桿 + 燈罩
      const sh = Math.min(h * 0.45, Math.max(60, dia * 0.6)), stemH = h - sh;
      mesh(new THREE.CylinderGeometry(Math.max(40, dia * 0.35), Math.max(40, dia * 0.38), 14, 32), shape === 'mushroom' ? shadeMat : metal, 0, y0 + 7, 0);
      mesh(new THREE.CylinderGeometry(Math.max(8, dia * 0.03), Math.max(10, dia * 0.04), stemH - 14, 12), shape === 'mushroom' ? shadeMat : chrome, 0, y0 + 14 + (stemH - 14) / 2, 0);
      ly = shade(y0 + h, sh);
    }
    if (lit) {
      const pl = new THREE.PointLight(kel, (cab.lum || 800) * 1500, 0, 2);
      pl.position.set(0, ly - 20, 0); pl.castShadow = false; g.add(pl);
    }
  }
  function buildAppl(g, cab, open = false) {
    const it = D.byCode[cab.code] || cab, { w, d, h } = cab, y0 = cab.y;
    const steel = applMat('steel'), black = applMat('glassBlack');
    const face = it.finish === 'glass' ? black : it.finish === 'white' ? applMat('white') : steel;
    if (cab.at === 'slidedoor') {   // 外掛推拉門組：上下軌 + 交錯門片（板材或鋁框玻璃）
      const n = Math.max(2, Math.min(4, +cab.panels || 2)), ov = 40, pw = (w + ov * (n - 1)) / n, pt = 28, top = y0 + h;
      const trackMat = cab.aluColor ? aluMat(cab.aluColor) : sMat('alu');
      addBox(g, w, 30, d, 0, top - 15, 0, trackMat); addBox(g, w, 12, d, 0, y0 + 6, 0, trackMat);
      const alu = cab.sstyle === 'alu', swing = cab.smode === 'swing';
      const boardMat = cab.sstyle === 'wood' ? doorMat(cab.dcolor || 'wood') : getMat(cab.doorColor || '110', gOpt(cab, 'doorColor'));
      for (let i = 0; i < n; i++) {
        const lane = swing ? 1 : (i % 2 ? -1 : 1), z = swing ? d / 2 - pt / 2 : lane * (d / 2 - pt / 2 - 6);
        let cx = swing ? -w / 2 + (w / n) * (i + 0.5) : -w / 2 + pw / 2 + (pw - ov) * i;
        if (!swing && open && i === 0) cx += (pw - ov) * 0.92;   // 推拉開門預覽：第一片推到第二片後方
        const ph = h - 42, cy = y0 + 21 + ph / 2;
        if (swing) {   // 平開：每片以外側為鉸鏈，開門預覽旋開 95°
          const lw = w / n - 4, hingeL = i < n / 2, sgn = hingeL ? -1 : 1, pivot = new THREE.Group();
          pivot.position.set(cx + sgn * lw / 2, 0, z);
          const grp = new THREE.Group(); pivot.add(grp);
          if (alu) { const fw = cab.aluSlim ? 20 : 32, am = aluMat(cab.aluColor || 'silver'); addBox(grp, lw, fw, pt, -sgn * lw / 2, cy + ph / 2 - fw / 2, 0, am); addBox(grp, lw, fw, pt, -sgn * lw / 2, cy - ph / 2 + fw / 2, 0, am); addBox(grp, fw, ph - 2 * fw, pt, -sgn * lw / 2 - lw / 2 + fw / 2, cy, 0, am); addBox(grp, fw, ph - 2 * fw, pt, -sgn * lw / 2 + lw / 2 - fw / 2, cy, 0, am); addBox(grp, lw - 2 * fw, ph - 2 * fw, 6, -sgn * lw / 2, cy, 0, glassMat(cab.glassType || 'glass'), false).castShadow = false; }
          else { addBox(grp, lw, ph, pt, -sgn * lw / 2, cy, 0, boardMat); addBox(grp, 14, 160, 10, -sgn * lw / 2 - sgn * (lw / 2 - 50), cy, pt / 2 + 5, sMat('handle'), false); }
          if (open) pivot.rotation.y = -sgn * (95 * Math.PI / 180);
          g.add(pivot); continue;
        }
        if (alu) {
          const fw = cab.aluSlim ? 20 : 32, am = aluMat(cab.aluColor || 'silver');
          addBox(g, pw, fw, pt, cx, cy + ph / 2 - fw / 2, z, am); addBox(g, pw, fw, pt, cx, cy - ph / 2 + fw / 2, z, am);
          addBox(g, fw, ph - 2 * fw, pt, cx - pw / 2 + fw / 2, cy, z, am); addBox(g, fw, ph - 2 * fw, pt, cx + pw / 2 - fw / 2, cy, z, am);
          const gl = addBox(g, pw - 2 * fw, ph - 2 * fw, 6, cx, cy, z, glassMat(cab.glassType || 'glass'), false); gl.castShadow = false;
        } else {
          addBox(g, pw, ph, pt, cx, cy, z, boardMat);
          addBox(g, 14, 400, 8, cx + (lane > 0 ? pw / 2 - 40 : -pw / 2 + 40), cy, z + lane * (pt / 2 + 4), sMat('handle'), false);   // 嵌入式拉手
        }
      }
      return;
    }
    if (/^lamp_/.test(cab.at)) { buildLamp(g, cab); return; }
    if (cab.at === 'partition') {   // 固定牆板：一塊實心板，面材可選
      const pc = cab.pcolor || 'wall';
      const isG = isGlassKey(pc);
      const mat = isG ? glassMat(pc) : pc === 'wood' ? sMat('doorLeaf') : pc === 'walnut' ? sMat('doorWalnut') : pc === 'gray' ? sMat('doorGray') : pc === 'dark' ? sMat('doorBlack') : sMat('wall');
      const m = addBox(g, w, h, d, 0, y0 + h / 2, 0, mat, !isG);
      if (isG) { m.castShadow = false; addBox(g, w, 40, d + 4, 0, y0 + 20, 0, sMat('frameSilver'), false); addBox(g, w, 40, d + 4, 0, y0 + h - 20, 0, sMat('frameSilver'), false); }
      return;
    }
    if (cab.at === 'curtain') { buildCurtain(g, cab); return; }
    if (cab.at === 'doorleaf') {   // 獨立門片：重用牆面門的款式幾何（局部 x 沿寬、z 朝前），d = 門框深
      const Tk = Math.max(40, d - 20);
      const og = buildOpening(null, null, { id: 'leaf', type: 'door', width: w, height: h, sill: 0, style: cab.dstyle || 'single', color: cab.dcolor || 'wood', frame: cab.dframe || 'white', noframe: cab.noframe === '1' || cab.noframe === true }, Tk, h, -1);
      og.position.set(-w / 2, y0, -Tk / 2);
      const p = new THREE.Group(); p.add(og);
      if (cab.hinge === 'L') p.scale.x = -1;   // 鉸鏈在左：左右鏡射（把手換邊）
      g.add(p);
      return;
    }
    if (cab.at === 'sink') {
      const cut = it.cut || [w - 30, d - 30], t = 3, bw = cut[0] - 30, bd = cut[1] - 30;
      // 上緣框（含槽口）
      const rim = new THREE.Shape([[-w / 2, d / 2], [w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]].map(p => new THREE.Vector2(p[0], p[1])));
      // 槽數：bowls 為各槽寬度比例，槽間留 40mm 隔板
      const ratios = it.bowls || [1], gapB = 40, avail = bw - gapB * (ratios.length - 1);
      let bx0 = -bw / 2;
      const bowls = ratios.map(r => { const ww = avail * r, b = { x: bx0 + ww / 2, w: ww }; bx0 += ww + gapB; return b; });
      bowls.forEach(b => rim.holes.push(new THREE.Path([[b.x - b.w / 2, bd / 2], [b.x - b.w / 2, -bd / 2], [b.x + b.w / 2, -bd / 2], [b.x + b.w / 2, bd / 2]].map(p => new THREE.Vector2(p[0], p[1])))));
      const rg = new THREE.ExtrudeGeometry(rim, { depth: 2, bevelEnabled: false }); rg.rotateX(-Math.PI / 2);
      const rm = new THREE.Mesh(rg, steel); rm.position.y = y0 + h - 2; g.add(rm);
      const re = new THREE.LineSegments(new THREE.EdgesGeometry(rg), edgeMat()); re.userData.isEdge = true; rm.add(re);
      // 槽身
      const bh = h - 2;
      bowls.forEach((b, i) => {
        const hh = i ? bh * 0.8 : bh, yb = y0 + bh - hh;
        addBox(g, b.w, t, bd, b.x, yb + t / 2, 0, steel);
        addBox(g, t, hh, bd, b.x - b.w / 2, yb + hh / 2, 0, steel); addBox(g, t, hh, bd, b.x + b.w / 2, yb + hh / 2, 0, steel);
        addBox(g, b.w, hh, t, b.x, yb + hh / 2, -bd / 2, steel); addBox(g, b.w, hh, t, b.x, yb + hh / 2, bd / 2, steel);
        cyl(g, Math.min(45, b.w / 5), 2, b.x + b.w * 0.25, yb + t + 1, 0, applMat('burner'));
      });
      // 龍頭
      const fz = -d / 2 + 30, top = y0 + h;
      cyl(g, 22, 30, 0, top + 15, fz, steel);
      cyl(g, 13, 300, 0, top + 150, fz, steel);
      cyl(g, 11, 200, 0, top + 300, fz + 90, steel).rotation.x = Math.PI / 2;
      cyl(g, 8, 60, 0, top + 270, fz + 190, steel);
      return;
    }
    if (cab.at === 'hob') {
      const cut = it.cut || [w - 60, d - 60], pt = 8, top = y0 + h;
      addBox(g, cut[0] - 10, h - pt, cut[1] - 10, 0, y0 + (h - pt) / 2, 0, applMat('burner'));
      addBox(g, w, pt, d, 0, top - pt / 2, 0, face);
      const n = it.burners || 2;
      for (let i = 0; i < n; i++) {
        const bx = (i - (n - 1) / 2) * w / n, bz = -d * 0.06;
        cyl(g, 68, 6, bx, top + 3, bz, applMat('burner'), 32);
        cyl(g, 42, 16, bx, top + 8, bz, applMat('burner'), 32);
        cyl(g, 24, 20, bx, top + 10, bz, steel, 24);
        [0, 1].forEach(k => { const b = addBox(g, 200, 10, 10, bx, top + 18, bz, applMat('burner'), false); b.rotation.y = k * Math.PI / 2 + Math.PI / 4; });
        cyl(g, 20, 22, bx * 0.55, top + 11, d / 2 - 45, it.finish === 'glass' ? steel : applMat('burner'));
      }
      return;
    }
    if (cab.at === 'dw' || (cab.at === 'dryer' && cab.mount === 'floor')) {
      addBox(g, w - 4, h, d - 20, 0, y0 + h / 2, -10, steel);
      if (it.finish === 'panel') {
        addBox(g, w, h - 10, 18, 0, y0 + (h - 10) / 2 + 10, d / 2 - 9, getMat(cab.doorColor || '1143'));
        addBox(g, 160, 12, 22, 0, y0 + h - 70, d / 2 + 11, sMat('handle'));
      } else {
        addBox(g, w, h, 16, 0, y0 + h / 2, d / 2 - 8, face);
        if (cab.at === 'dw') {
          addBox(g, w, 90, 17, 0, y0 + h - 45, d / 2 - 8, black);
          addBox(g, 60, 8, 2, w / 2 - 70, y0 + h - 45, d / 2 + 1, applMat('led'));
          addBox(g, 300, 14, 24, 0, y0 + h - 130, d / 2 + 10, sMat('handle'));
        } else {
          addBox(g, w - 20, 3, 2, 0, y0 + h * 0.52, d / 2 + 1, steel);
          [0.8, 0.3].forEach(k => addBox(g, 160, 10, 16, 0, y0 + h * k, d / 2 + 8, sMat('handle')));
          addBox(g, 40, 6, 2, w / 2 - 50, y0 + h - 40, d / 2 + 1, applMat('led'));
        }
      }
      return;
    }
    if (cab.at === 'dryer') { // 懸掛式
      addBox(g, w, h - 70, d, 0, y0 + 70 + (h - 70) / 2, 0, applMat('white'));
      addBox(g, w - 10, 70, d - 10, 0, y0 + 35, 0, steel);
      addBox(g, w - 60, 4, 2, 0, y0 + h * 0.6, d / 2 + 1, steel);
      addBox(g, 30, 6, 2, w / 2 - 40, y0 + h - 40, d / 2 + 1, applMat('led'));
      return;
    }
    if (cab.at === 'oven') {
      addBox(g, w - 36, h - 10, d - 20, 0, y0 + (h - 10) / 2, -10, applMat('burner'));
      addBox(g, w, h, 20, 0, y0 + h / 2, d / 2 - 10, black);
      addBox(g, w, 90, 21, 0, y0 + h - 45, d / 2 - 10, steel);
      addBox(g, w - 120, h - 200, 2, 0, y0 + (h - 110) / 2, d / 2 + 1, applMat('window'));
      addBox(g, w - 140, 16, 26, 0, y0 + h - 120, d / 2 + 13, sMat('handle'));
      [-1, 1].forEach(k => { cyl(g, 18, 20, k * (w / 2 - 70), y0 + h - 45, d / 2 + 10, sMat('handle')).rotation.x = Math.PI / 2; });
      return;
    }
    if (cab.at === 'hood') {
      if (it.style === 'deep') {
        // 斜背深罩式：後段箱體＋前傾集煙罩
        addBox(g, w, h, d * 0.45, 0, y0 + h / 2, -d / 2 + d * 0.225, steel);
        const L = Math.hypot(d * 0.55, h * 0.55), pn = addBox(g, w, 10, L, 0, y0 + h * 0.72, -d / 2 + d * 0.45 + d * 0.275, steel);
        pn.rotation.x = Math.atan2(h * 0.55, d * 0.55);
        addBox(g, w, h * 0.45, 12, 0, y0 + h * 0.225, d / 2 - 6, steel);
        addBox(g, w - 20, 4, d - 20, 0, y0 + 2, 0, applMat('burner'));
        cyl(g, 90, 300, 0, y0 + h + 150, -d / 2 + 110, steel);
      } else if (it.style === 'std') {
        // 單層標準型
        addBox(g, w, h - 30, d, 0, y0 + 30 + (h - 30) / 2, 0, steel);
        addBox(g, w - 20, 30, d - 20, 0, y0 + 15, 0, applMat('burner'));
        addBox(g, 160, 30, 40, 0, y0 - 10, d / 2 - 40, applMat('white'));
        cyl(g, 75, 300, 0, y0 + h + 150, -d / 2 + 110, steel);
      } else if (it.style === 'near') {
        addBox(g, w, 120, d - 60, 0, y0 + h - 60, -30, black);
        const pn = addBox(g, w, Math.hypot(h - 120, 200), 12, 0, y0 + (h - 120) / 2, d / 2 - 110, black);
        pn.rotation.x = -Math.atan2(200, h - 120);
        addBox(g, w - 40, h - 130, d - 260, 0, y0 + (h - 130) / 2 + 10, -d / 2 + (d - 260) / 2, applMat('burner'));
        addBox(g, 300, 480, 260, 0, y0 + h + 240, -d / 2 + 130, steel);
      } else {
        addBox(g, w, h - 40, d, 0, y0 + 40 + (h - 40) / 2, 0, steel);
        addBox(g, w, 40, d, 0, y0 + 20, 0, applMat('burner'));
        addBox(g, w - 40, 3, 60, 0, y0 + 1, d / 2 - 50, black);
        [-1, 1].forEach(k => addBox(g, 80, 2, 30, k * w * 0.3, y0 - 1, 0, applMat('white')));
        cyl(g, 90, 200, 0, y0 + h + 100, -d / 2 + 110, steel);
      }
      return;
    }
    const wire = ['gold', 'gray', 'black'].includes(it.finish) ? applMat(it.finish) : steel;
    if (cab.at === 'rod' || cab.at === 'towel' || cab.at === 'grab') {
      // 掛桿／毛巾桿／扶手：圓管＋兩端固定座（貼牆，牆在 -z 側）
      const rr = cab.at === 'grab' ? 16 : cab.at === 'towel' ? 9 : 8, zr = -d / 2 + Math.min(d, 62) / 2;
      cyl(g, rr, w, 0, y0 + h / 2, -d / 2 + d - rr, wire, 16).rotation.z = Math.PI / 2;
      [-1, 1].forEach(k => { cyl(g, rr + 4, d, k * (w / 2 - rr - 12), y0 + h / 2, 0, wire, 16).rotation.x = Math.PI / 2; });
      return;
    }
    const white = applMat('white');
    if (cab.at === 'bunkbed') {
      // 上下舖／高腳床：四根立柱＋上層床板（含床墊）＋下層床板（上下舖）＋梯子
      const wood = getMat(cab.doorColor || '110'), mat = applMat('mattress'), post = 50, upper = h - 350, twoBeds = /上下舖|雙層/.test(cab.name || (D.byCode[cab.code] || {}).name || '');
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => addBox(g, post, h, post, kx * (w / 2 - post / 2), y0 + h / 2, kz * (d / 2 - post / 2), wood));
      addBox(g, w, 60, d, 0, y0 + upper - 30, 0, wood); addBox(g, w - 100, 120, d - 100, 0, y0 + upper + 60, 0, mat);
      [-1, 1].forEach(kz => addBox(g, w, 250, 20, 0, y0 + upper + 125, kz * (d / 2 - 10), wood));
      if (twoBeds) { addBox(g, w, 60, d, 0, y0 + 280, 0, wood); addBox(g, w - 100, 120, d - 100, 0, y0 + 370, 0, mat); }
      for (let i = 0; i < Math.floor(upper / 280); i++) addBox(g, 30, 30, 300, w / 2 - 30, y0 + 140 + i * 280, 0, wood, false);
      return;
    }
    if (cab.at === 'bed' || cab.at === 'daybed' || cab.at === 'kidsbed' || cab.at === 'cot') {
      // 床組（軟裝畫法）：床架＋圓角床墊＋分片軟包床頭＋蓬枕頭、抱枕、有起伏的棉被（反摺一段）＋床尾披毯。床頭在 -z
      const wood = getMat(cab.doorColor || '110'), mat = applMat('mattress'), fab = applMat('fabric'), duv = applMat('duvet'), cus = applMat('cushion'), thr = applMat('throwBlanket');
      const bedH = Math.min(500, h * 0.55), hbT = 90, mTop = y0 + bedH * 0.95, mD = d - hbT - 30, mZ = -d / 2 + hbT + mD / 2, small = w <= 1200;
      softBox(g, w, bedH * 0.5, d - hbT + 10, 0, y0 + bedH * 0.25, hbT / 2 - 5, wood, 30);                                     // 床架
      softBox(g, w - 40, bedH * 0.45, mD, 0, y0 + bedH * 0.5 + bedH * 0.225, mZ, mat, 70);                                      // 床墊
      { const n = Math.max(2, Math.round(w / 320)), pw2 = w / n, y1 = y0 + bedH * 0.3, hh = h - bedH * 0.3;                      // 軟包床頭（直向分片）
        for (let i = 0; i < n; i++) softBox(g, pw2 - 6, hh, hbT, -w / 2 + pw2 * (i + 0.5), y1 + hh / 2, -d / 2 + hbT / 2, fab, 38); }
      const pw = Math.min(680, (w - 100) / (small ? 1 : 2)), pz = -d / 2 + hbT + 190;
      (small ? [0] : [-1, 1]).forEach(k => softBox(g, pw, 150, 430, k * (pw / 2 + 15), mTop + 95, pz, mat, 70, { puff: 35, rx: -0.42, seg: 12 }));   // 枕頭（斜靠床頭）
      (small ? [0] : [-1, 1]).forEach(k => softBox(g, 430, 120, 400, k * (small ? 0 : pw / 2 - 30), mTop + 185, pz + 215, cus, 58, { puff: 30, rx: -1.08, ry: k * 0.12, seg: 12 }));   // 抱枕
      if (!small) softBox(g, 520, 110, 260, 0, mTop + 75, pz + 430, duv, 54, { puff: 22, rx: -0.6, seg: 12 });                 // 腰枕
      const dvZ0 = -d / 2 + hbT + mD * 0.36, dvZ1 = d / 2 + 15, dvH = bedH * 0.36 + 70;
      softBox(g, w + 36, dvH, dvZ1 - dvZ0, 0, mTop + 62 - dvH / 2, (dvZ0 + dvZ1) / 2, duv, 62, { wave: 9, seg: 28 });         // 棉被（蓋過床墊兩側）
      softBox(g, w + 40, 78, 300, 0, mTop + 68, dvZ0 + 120, mat, 38, { wave: 5, seg: 20 });                                     // 反摺的被頭
      softBox(g, w + 64, dvH + 26, Math.min(520, mD * 0.26), 0, mTop + 74 - (dvH + 26) / 2, d / 2 - 60 - Math.min(520, mD * 0.26) / 2, thr, 66, { wave: 7, seg: 24 });   // 床尾披毯
      return;
    }
    if (cab.at === 'sofa' || cab.at === 'armchair' || cab.at === 'sofabed') {
      // 沙發：座墊、靠背、扶手；L 型在右側加貴妃椅（可旋轉 180° 改左）
      const fab = applMat('fabric'), base = applMat('burner'), armW = Math.min(180, w * 0.1), seatH = Math.min(430, h * 0.5), backD = Math.min(250, d * 0.28), seatD = Math.min(950, d);
      const nm = cab.name || (D.byCode[cab.code] || {}).name || '', isL = /L 型|L型|轉角|躺椅|U型/i.test(nm) && d >= 1200, chaiseLeft = /左側|左貴妃/.test(nm);
      const mainD = isL ? seatD : d;
      addBox(g, w, seatH - 80, mainD - 20, 0, y0 + 80 + (seatH - 80) / 2, (d - mainD) / 2 + 10, fab);
      addBox(g, w - 2 * armW, 120, mainD - backD - 40, 0, y0 + seatH + 40, (d - mainD) / 2 + backD / 2 + 10, fab);
      addBox(g, w - 2 * armW, h - seatH, backD, 0, y0 + seatH + (h - seatH) / 2, (d - mainD) / 2 - mainD / 2 + backD / 2 + 10, fab);
      [-1, 1].forEach(k => addBox(g, armW, h - seatH - 150, mainD - 20, k * (w / 2 - armW / 2), y0 + seatH + (h - seatH - 150) / 2, (d - mainD) / 2 + 10, fab));
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => cyl(g, 25, 80, kx * (w / 2 - 60), y0 + 40, (d - mainD) / 2 + 10 + kz * (mainD / 2 - 80), base, 12));
      if (isL) { const cw = Math.min(900, w * 0.35); addBox(g, cw, seatH + 40, d - mainD + 40, (chaiseLeft ? -1 : 1) * (w / 2 - cw / 2), y0 + 80 + (seatH - 40) / 2, -d / 2 + (d - mainD + 40) / 2 + 0, fab); }
      return;
    }
    if (['coffeetable', 'sidetable', 'diningtable', 'studydesk', 'bartable', 'dresser', 'kidsdesk', 'kidstable'].includes(cab.at)) {
      // 桌几：桌面（門板色）＋四腳；圓形者用圓柱桌面
      const wood = getMat(cab.doorColor || '110'), tt = cab.at === 'diningtable' ? 40 : 30, round = /圓/.test((D.byCode[cab.code] || {}).name || '');
      if (round) cyl(g, Math.min(w, d) / 2, tt, 0, y0 + h - tt / 2, 0, wood, 40);
      else addBox(g, w, tt, d, 0, y0 + h - tt / 2, 0, wood);
      const lw = cab.at === 'sidetable' ? 30 : 50, leg = applMat('burner');
      if (round) cyl(g, Math.min(w, d) * 0.08 + 20, h - tt, 0, y0 + (h - tt) / 2, 0, leg, 16);
      else [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => addBox(g, lw, h - tt, lw, kx * (w / 2 - lw / 2 - 20), y0 + (h - tt) / 2, kz * (d / 2 - lw / 2 - 20), leg, false));
      if (cab.at === 'dresser') addBox(g, w * 0.6, Math.min(600, h * 0.8), 20, 0, y0 + h + Math.min(600, h * 0.8) / 2, -d / 2 + 10, applMat('mirror'));
      if (cab.at === 'studydesk' || cab.at === 'dresser' || cab.at === 'kidsdesk') addBox(g, Math.min(420, w * 0.35), h - tt - 60, d - 60, w / 2 - Math.min(420, w * 0.35) / 2 - 20, y0 + 60 + (h - tt - 60) / 2, 0, wood);
      return;
    }
    if (cab.at === 'footstool' || cab.at === 'stool' || cab.at === 'bench') {
      // 椅凳／板凳／長凳：座面＋四腳（椅凳用布面）
      const top = cab.at === 'footstool' ? applMat('fabric') : getMat(cab.doorColor || '110'), leg = applMat('burner'), th = cab.at === 'footstool' ? Math.min(200, h * 0.5) : 40;
      addBox(g, w, th, d, 0, y0 + h - th / 2, 0, top);
      [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => addBox(g, 30, h - th, 30, kx * (w / 2 - 25), y0 + (h - th) / 2, kz * (d / 2 - 25), leg, false));
      return;
    }
    if (cab.at === 'officechair') {
      // 辦公椅：座墊、靠背、氣壓柱、五星腳
      const fab = applMat('black'), base = applMat('burner'), seatH = Math.min(480, h * 0.5);
      addBox(g, w, 60, d * 0.9, 0, y0 + seatH - 30, 0, fab);
      addBox(g, w * 0.9, h - seatH, 60, 0, y0 + seatH + (h - seatH) / 2, -d / 2 + 60, fab);
      cyl(g, 25, seatH - 60, 0, y0 + (seatH - 60) / 2, 0, base, 12);
      for (let i = 0; i < 5; i++) { const a = i / 5 * Math.PI * 2, r = Math.min(w, d) / 2 - 20; addBox(g, 30, 30, r, Math.sin(a) * r / 2, y0 + 30, Math.cos(a) * r / 2, base, false).rotation.y = a; }
      return;
    }
    if (cab.at === 'bookcase' || cab.at === 'shelf' || cab.at === 'kidsstorage') {
      // 書櫃／層架：側板＋頂底板＋層板（櫃身色）
      const body = getMat(cab.bodyColor || cab.doorColor || '110'), t = 18, n = Math.max(2, Math.round(h / 380));
      [-1, 1].forEach(k => addBox(g, t, h, d, k * (w / 2 - t / 2), y0 + h / 2, 0, body));
      for (let i = 0; i <= n; i++) addBox(g, w - 2 * t, t, d, 0, y0 + t / 2 + (h - t) * i / n, 0, body);
      if (cab.at === 'bookcase' || cab.at === 'kidsstorage') addBox(g, w, h, 6, 0, y0 + h / 2, -d / 2 + 3, body);
      return;
    }
    if (cab.at === 'chair' || cab.at === 'barstool' || cab.at === 'kidschair' || cab.at === 'highchair') {
      const wood = getMat(cab.doorColor || '110'), leg = applMat('burner'), seatH = (cab.at === 'barstool' || cab.at === 'highchair') ? Math.min(700, h * 0.7) : Math.min(450, h * 0.55);
      if (cab.at === 'barstool' || cab.at === 'highchair') { cyl(g, Math.min(w, d) / 2, 40, 0, y0 + seatH - 20, 0, wood, 24); cyl(g, 22, seatH - 40, 0, y0 + (seatH - 40) / 2, 0, leg, 12); cyl(g, Math.min(w, d) / 2 - 20, 12, 0, y0 + 6, 0, leg, 24); }
      else {
        addBox(g, w, 40, d, 0, y0 + seatH - 20, 0, wood);
        addBox(g, w, h - seatH, 30, 0, y0 + seatH + (h - seatH) / 2, -d / 2 + 15, wood);
        [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => addBox(g, 30, seatH - 40, 30, kx * (w / 2 - 25), y0 + (seatH - 40) / 2, kz * (d / 2 - 25), leg, false));
      }
      return;
    }
    if (cab.at === 'nightstand' || cab.at === 'tvstand' || cab.at === 'wardrobe' || cab.at === 'drawers' || cab.at === 'shoecab' || cab.at === 'changingtable') {
      // 箱型家具：櫃體用櫃身色、門片／抽屜面用門板色
      const body = getMat(cab.bodyColor || cab.doorColor || '110'), door = getMat(cab.doorColor || '110');
      const T = 18, isDrawer = cab.at === 'drawers' || cab.at === 'shoecab' || cab.at === 'changingtable';
      if (!open) addBox(g, w, h, d, 0, y0 + h / 2, 0, body);
      else {   // 開門預覽：空心櫃身（側板、頂底板、背板）＋內裝
        addBox(g, T, h, d - 20, -w / 2 + T / 2, y0 + h / 2, -10, body); addBox(g, T, h, d - 20, w / 2 - T / 2, y0 + h / 2, -10, body);
        addBox(g, w - 2 * T, T, d - 20, 0, y0 + h - T / 2, -10, body); addBox(g, w - 2 * T, T, d - 20, 0, y0 + T / 2, -10, body);
        addBox(g, w, h, 6, 0, y0 + h / 2, -d / 2 + 3, body);
        if (!isDrawer) {
          if (cab.at === 'wardrobe') { addBox(g, w - 2 * T, T, d - 60, 0, y0 + h - 300, -10, body); const rod = new THREE.Mesh(new THREE.CylinderGeometry(12, 12, w - 2 * T - 10, 14), sMat('rod')); rod.rotation.z = Math.PI / 2; rod.position.set(0, y0 + h - 380, -10); g.add(rod); if (h > 1500) addBox(g, w - 2 * T, T, d - 60, 0, y0 + 300, -10, body); }
          else addBox(g, w - 2 * T, T, d - 60, 0, y0 + h / 2, -10, body);
        }
      }
      const n = cab.at === 'wardrobe' ? Math.max(2, Math.round(w / 600)) : cab.at === 'tvstand' ? Math.max(2, Math.round(w / 600)) : 1;
      if (isDrawer) {
        const rows = Math.max(2, Math.round(h / (cab.at === 'drawers' ? 220 : 300))), fh = (h - 8) / rows, pull = open ? Math.round(d * 0.55) : 0;
        for (let i = 0; i < rows; i++) {
          const yc = y0 + 4 + fh * i + fh / 2;
          if (open) { const dd = d - 40; addBox(g, w - 2 * T - 20, 12, dd, 0, yc - fh / 2 + 12, pull - 20, body); [-1, 1].forEach(k => addBox(g, 12, fh * 0.55, dd, k * (w / 2 - T - 16), yc - fh * 0.1, pull - 20, body)); addBox(g, w - 2 * T - 20, fh * 0.55, 12, 0, yc - fh * 0.1, pull - d / 2 + 6, body); }
          addBox(g, w - 8, fh - 6, 18, 0, yc, d / 2 - 9 + 2 + pull, door); addBox(g, Math.min(120, w * 0.3), 10, 20, 0, yc, d / 2 + 10 + pull, sMat('handle'));
        }
        return;
      }
      const fw = (w - 8) / n;
      for (let i = 0; i < n; i++) {
        const cx = -w / 2 + 4 + fw * i + fw / 2, hy = y0 + (cab.at === 'wardrobe' ? h * 0.5 : h - 40);
        if (!open) { addBox(g, fw - 6, h - 8, 18, cx, y0 + h / 2, d / 2 - 9 + 2, door); addBox(g, 120, 10, 20, cx, hy, d / 2 + 10, sMat('handle')); continue; }
        // 開門：以鉸鏈側為軸轉 95°，左半邊門鉸鏈在左、右半邊在右
        const hingeL = i < n / 2, sgn = hingeL ? -1 : 1, pivot = new THREE.Group();
        pivot.position.set(cx + sgn * (fw - 6) / 2, 0, d / 2 - 7);
        addBox(pivot, fw - 6, h - 8, 18, -sgn * (fw - 6) / 2, y0 + h / 2, 0, door); addBox(pivot, 120, 10, 20, -sgn * (fw - 6) / 2, hy, 17, sMat('handle'));
        pivot.rotation.y = -sgn * (95 * Math.PI / 180); g.add(pivot);
      }
      return;
    }
    if (cab.at === 'vanity') {
      // 浴櫃：櫃體（用門板色）＋ 上方檯面臉盆
      addBox(g, w, h - 180, d, 0, y0 + (h - 180) / 2, 0, getMat(cab.doorColor || '110'));
      addBox(g, w, 20, d, 0, y0 + h - 170, 0, white);
      cyl(g, Math.min(w, d) * 0.4, 150, 0, y0 + h - 85, 0, white, 28).scale.z = Math.min(1, (d - 40) / (Math.min(w, d) * 0.8));
      return;
    }
    if (cab.at === 'mirrorcab') {
      addBox(g, w, h, d - 4, 0, y0 + h / 2, -2, applMat('white'));
      addBox(g, w - 8, h - 8, 2, 0, y0 + h / 2, d / 2 - 1, applMat('mirror'), false);
      return;
    }
    if (cab.at === 'showerdoor') {
      // 淋浴拉門：鋁框＋玻璃
      addBox(g, w, h, 20, 0, y0 + h / 2, 0, applMat('window'), false);
      [-1, 1].forEach(k => addBox(g, 30, h, 30, k * (w / 2 - 15), y0 + h / 2, 0, steel));
      addBox(g, w, 30, 30, 0, y0 + h - 15, 0, steel);
      return;
    }
    if (cab.at === 'toilet') {
      // 馬桶：圓弧造型（一體式）＝圓角水箱＋橢圓裙身座體＋橢圓便座與上蓋
      const tankD = Math.min(230, d * 0.3), seatTop = Math.min(430, h * 0.56);
      const bowlRz = (d - tankD) / 2 - 10, bowlCz = -d / 2 + tankD + bowlRz;   // 座體橢圓（往前）
      // 水箱：圓角方柱，落地到頂（一體式裙身），正面朝下彎的圓角
      addExtrude(g, roundRectPts(w * 0.9, tankD, Math.min(w * 0.9, tankD) * 0.28, 0, -d / 2 + tankD / 2, 5), h, white, y0);
      // 水箱上蓋（微凸）
      addExtrude(g, roundRectPts(w * 0.94, tankD + 8, Math.min(w, tankD) * 0.3, 0, -d / 2 + tankD / 2, 5), 24, white, y0 + h);
      // 座體裙身：橢圓柱，落地到座面高
      addExtrude(g, ovalPts(w * 0.47, bowlRz + 8, 0, bowlCz, 36), seatTop, white, y0);
      // 便座（環）＋上蓋
      addExtrude(g, ovalPts(w * 0.47, bowlRz + 14, 0, bowlCz, 36), 26, white, y0 + seatTop);
      const seatIn = ovalPts(w * 0.3, bowlRz * 0.62, 0, bowlCz + bowlRz * 0.12, 32);
      addExtrude(g, seatIn, 3, applMat('window'), y0 + seatTop + 3);   // 內緣開口（深色薄盤示意）
      return;
    }
    if (cab.at === 'seat') { cyl(g, w / 2, h, 0, y0 + h / 2, 0, white, 36).scale.z = d / w; return; }
    if (cab.at === 'washbasin') {
      // 臉盆：外殼＋內凹（用深色薄盤表示）
      const wall = cab.mount === 'wall';
      cyl(g, w / 2, h, 0, y0 + h / 2, 0, white, 28).scale.z = d / w;
      cyl(g, w / 2 - 25, 2, 0, y0 + h - 1, 0, applMat('window'), 28).scale.z = (d - 50) / (w - 50);
      if (wall) addBox(g, w * 0.5, 60, d * 0.5, 0, y0 + h + 30, -d / 2 + d * 0.25, white);
      return;
    }
    if (cab.at === 'urinal') {
      addBox(g, w, h * 0.35, d * 0.7, 0, y0 + h - h * 0.175, -d / 2 + d * 0.35, white);
      cyl(g, w / 2, h * 0.65, 0, y0 + h * 0.325, -d / 2 + d / 2, white, 24).scale.z = d / w;
      return;
    }
    if (cab.at === 'bathtub') {
      addBox(g, w, h, d, 0, y0 + h / 2, 0, white);
      addBox(g, w - 120, 2, d - 120, 0, y0 + h - 1, 0, applMat('window'));
      return;
    }
    if (cab.at === 'flushvalve') {
      addBox(g, w, h * 0.5, d, 0, y0 + h * 0.75, 0, wire);
      cyl(g, 16, h * 0.5, 0, y0 + h * 0.25, -d / 2 + 16, wire, 12);
      return;
    }
    if (cab.at === 'dryerfan' || cab.at === 'handdryer') { addBox(g, w, h, d, 0, y0 + h / 2, 0, cab.at === 'handdryer' ? applMat('white') : white); if (cab.at === 'dryerfan') addBox(g, w - 40, 2, d - 40, 0, y0 - 1, 0, applMat('burner')); return; }
    if (cab.at === 'faucet' || cab.at === 'basin' || cab.at === 'wallfaucet') {
      // 龍頭：底座＋立管＋彎出水嘴（壁式：由牆面水平伸出）
      const r = cab.at === 'basin' ? 14 : 18, top = y0 + h;
      if (cab.at === 'wallfaucet') {
        cyl(g, r + 6, 12, 0, y0 + h / 2, -d / 2 + 6, wire, 20).rotation.x = Math.PI / 2;
        cyl(g, r - 4, d - 40, 0, y0 + h / 2, -d / 2 + (d - 40) / 2 + 6, wire, 16).rotation.x = Math.PI / 2;
        cyl(g, r - 6, 40, 0, y0 + h / 2 - 20, d / 2 - 20, wire, 16);
        cyl(g, 6, 50, 0, y0 + h / 2 + 10, -d / 2 + 30, wire, 12).rotation.z = Math.PI / 2;
        return;
      }
      const zb = -d / 2 + r + 10;
      cyl(g, r + 6, 24, 0, y0 + 12, zb, wire, 20);
      cyl(g, r - 4, h - 60, 0, y0 + (h - 60) / 2 + 24, zb, wire, 16);
      cyl(g, r - 6, d - r - 30, 0, top - 30, zb + (d - r - 30) / 2, wire, 16).rotation.x = Math.PI / 2;
      cyl(g, r - 6, 50, 0, top - 55, d / 2 - 20, wire, 16);
      cyl(g, 6, 70, 35, y0 + h * 0.45, zb, wire, 12).rotation.z = Math.PI / 2;
      return;
    }
    if (cab.at === 'shower') {
      // 沐浴龍頭組：壁掛混合閥本體＋把手＋蓮蓬頭
      cyl(g, 30, w - 60, 0, y0 + h - 40, -d / 2 + 45, wire, 20).rotation.z = Math.PI / 2;
      [-1, 1].forEach(k => { cyl(g, 24, 50, k * (w / 2 - 30), y0 + h - 40, -d / 2 + 25, wire, 20).rotation.x = Math.PI / 2; });
      cyl(g, 7, 60, 0, y0 + h - 40, -d / 2 + 75, wire, 12).rotation.x = Math.PI / 2;
      cyl(g, 10, 40, w / 2 - 40, y0 + h - 70, -d / 2 + 60, wire, 12);
      cyl(g, 30, 10, w / 2 - 40, y0 + 5, -d / 2 + 60, wire, 20);
      return;
    }
    if (cab.at === 'showercol' || cab.at === 'slidebar') {
      // 淋浴柱／滑桿：直桿＋固定座（淋浴柱加頂部花灑）
      const r = cab.at === 'slidebar' ? 11 : 14;
      cyl(g, r, h - 20, 0, y0 + h / 2, -d / 2 + 40, wire, 16);
      [60, h - 60].forEach(yy => { cyl(g, r + 4, 40, 0, y0 + yy, -d / 2 + 20, wire, 16).rotation.x = Math.PI / 2; });
      if (cab.at === 'showercol') {
        cyl(g, 10, d - 60, 0, y0 + h - 10, 0, wire, 12).rotation.x = Math.PI / 2;
        cyl(g, Math.min(110, w / 2), 10, 0, y0 + h - 10, d / 2 - 110, wire, 32);
        addBox(g, 160, 40, 70, 0, y0 + h * 0.55, -d / 2 + 60, wire, false);
      }
      cyl(g, 18, 90, 0, y0 + h * 0.6, -d / 2 + 60, wire, 12);
      return;
    }
    if (cab.at === 'bidet') {
      cyl(g, 14, 30, 0, y0 + h - 15, -d / 2 + 20, wire, 12).rotation.x = Math.PI / 2;
      cyl(g, 12, h - 40, 0, y0 + (h - 40) / 2, -d / 2 + 40, wire, 12);
      cyl(g, 20, 30, 0, y0 + h - 20, -d / 2 + 40, wire, 16);
      return;
    }
    if (cab.at === 'mirror') {
      // 鏡子：鏡面＋細邊框，貼牆
      addBox(g, w, h, d - 4, 0, y0 + h / 2, -2, wire, false);
      addBox(g, w - 16, h - 16, 2, 0, y0 + h / 2, d / 2 - 1, applMat('mirror'), false);
      return;
    }
    if (cab.at === 'hook') {
      // 掛勾：底座＋彎勾
      addBox(g, w, Math.min(h, 40), 6, 0, y0 + h - Math.min(h, 40) / 2, -d / 2 + 3, wire, false);
      cyl(g, 5, d - 6, 0, y0 + h - 12, 0, wire, 12).rotation.x = Math.PI / 2;
      cyl(g, 5, Math.max(10, h - 20), 0, y0 + (h - 20) / 2 + 4, d / 2 - 5, wire, 12);
      return;
    }
    if (['rack', 'spice', 'knife', 'cup', 'util', 'basket', 'bath', 'paper', 'mshelf', 'toothcup', 'soap', 'brush', 'hairdryer', 'bathacc'].includes(cab.at)) {
      // DAY&DAY 線架：每層＝底部直條＋四邊圍欄；多層加四角立柱；掛式在背面加掛勾
      const tiers = it.tiers || 1, r = 3;
      const lip = tiers > 1 ? Math.min(90, h / tiers * 0.45) : h;
      const bar = (bw, bh, bd, x, y, z) => addBox(g, bw, bh, bd, x, y, z, wire, false);
      for (let t = 0; t < tiers; t++) {
        const yb = y0 + (tiers > 1 ? (h - lip) * t / (tiers - 1) : 0);
        [yb + r / 2, yb + lip - r / 2].forEach(y => {
          bar(w, r, r, 0, y, -d / 2 + r / 2); bar(w, r, r, 0, y, d / 2 - r / 2);
          bar(r, r, d, -w / 2 + r / 2, y, 0); bar(r, r, d, w / 2 - r / 2, y, 0);
        });
        const n = Math.max(2, Math.round(w / 35));
        for (let i = 1; i < n; i++) bar(1.5, 1.5, d - r * 2, -w / 2 + w * i / n, yb + r / 2, 0);
        const m = Math.max(2, Math.round(w / 60));
        for (let i = 0; i <= m; i++) { const x = -w / 2 + r / 2 + (w - r) * i / m; bar(r, lip, r, x, yb + lip / 2, -d / 2 + r / 2); bar(r, lip, r, x, yb + lip / 2, d / 2 - r / 2); }
        const md = Math.max(1, Math.round(d / 60));
        for (let i = 1; i < md; i++) { const z = -d / 2 + d * i / md; bar(r, lip, r, -w / 2 + r / 2, yb + lip / 2, z); bar(r, lip, r, w / 2 - r / 2, yb + lip / 2, z); }
      }
      if (tiers > 1) [[-1, -1], [1, -1], [-1, 1], [1, 1]].forEach(([kx, kz]) => bar(r * 2, h, r * 2, kx * (w / 2 - r), y0 + h / 2, kz * (d / 2 - r)));
      if (cab.mount === 'wall') [-1, 1].forEach(k => bar(r * 2, 40, 14, k * (w / 2 - 20), y0 + h - 20, -d / 2 - 6));
      return;
    }
    addBox(g, w, h, d, 0, y0 + h / 2, 0, face);
  }

  function buildCabinet(cab, opts = {}) {
    const g = new THREE.Group();
    const y0 = cab.y;
    const open = !!opts.open;
    if (cab.kind === 'appl') buildAppl(g, cab, open);
    else if (cab.kind === 'desk') buildDesk(g, cab);
    else if (cab.kind === 'corner') buildCorner(g, cab, y0, open);
    else if (cab.kind === 'tri') buildTri(g, cab, y0);
    else if (cab.kind === 'filler') buildFiller(g, cab, y0);
    else buildStdBody(g, cab, y0, open);
    // 踢腳
    if (cab.kick && !cab.hanging && cab.kind !== 'tri' && y0 >= 60) {
      const km = getMat(cab.kickColor || cab.bodyColor, gOpt(cab, 'kickColor'));
      const kh = Math.min(D.KICK, y0) - 4;
      if (cab.kind === 'corner') {
        addBox(g, cab.w - cab.d, kh, B, cab.d / 2, y0 - kh / 2 - 2, -cab.w / 2 + cab.d - 40, km);
        addBox(g, B, kh, cab.w - cab.d, -cab.w / 2 + cab.d - 40, y0 - kh / 2 - 2, cab.d / 2, km);
      } else addBox(g, cab.w, kh, B, 0, y0 - kh / 2 - 2, cab.d / 2 - 40, km);
    }
    // 檯面
    if (cab.top && cab.top !== 'none') {
      const tp = D.PARTS.TOP[cab.top];
      const tm = getMat(cab.topColor || cab.doorColor, gOpt(cab, 'topColor'));
      if (cab.kind === 'corner') {
        const L = -cab.w / 2, dd = cab.d + 30;
        addExtrude(g, [[L, L], [cab.w / 2, L], [cab.w / 2, L + dd], [L + dd, L + dd], [L + dd, cab.w / 2], [L, cab.w / 2]], tp.thick, tm, y0 + cab.h);
      } else addBox(g, cab.w, tp.thick, cab.d + 30, 0, y0 + cab.h + tp.thick / 2, 15, tm);
    }
    g.position.set(cab.x, 0, cab.z);
    g.rotation.y = cab.rot * Math.PI / 180;
    if (cab.mirror) g.scale.x = -1;
    g.userData.cabId = cab.id;
    g.traverse(o => { o.userData.cabId = cab.id; });
    return g;
  }

  /* ---------- 空間 3D ---------- */
  /* 樑柱：room.structs = [{id, kind:'col', x, z, w, d, rot}（落地到頂的柱）, {id, kind:'beam', x1, z1, x2, z2, w, drop}（貼樓板的樑，drop＝樑深）]
     回傳每件的平面外框（世界座標四點）與高度範圍，3D、重疊檢查、平面圖、DXF 共用 */
  function structBoxes(room) {
    const H = room.height;
    return (room.structs || []).map(s => {
      if (s.kind === 'col') {
        const r = (s.rot || 0) * Math.PI / 180, c = Math.cos(r), sn = Math.sin(r), hw = s.w / 2, hd = s.d / 2;
        const W = (x, z) => [s.x + x * c + z * sn, s.z - x * sn + z * c];
        return { s, poly: [W(-hw, -hd), W(hw, -hd), W(hw, hd), W(-hw, hd)], y0: 0, y1: H };
      }
      const dx = s.x2 - s.x1, dz = s.z2 - s.z1, l = Math.hypot(dx, dz) || 1, nx = -dz / l * s.w / 2, nz = dx / l * s.w / 2;
      return { s, poly: [[s.x1 + nx, s.z1 + nz], [s.x2 + nx, s.z2 + nz], [s.x2 - nx, s.z2 - nz], [s.x1 - nx, s.z1 - nz]], y0: Math.max(0, H - s.drop), y1: H };
    });
  }
  const structName = (room, s) => { const same = (room.structs || []).filter(q => q.kind === s.kind); return (s.kind === 'col' ? '柱' : '樑') + (same.indexOf(s) + 1); };
  function buildRoom(room, opts = {}) {
    const g = new THREE.Group();
    const pts = room.points;
    // 地板
    const fs = new THREE.Shape();
    pts.forEach((p, i) => i ? fs.lineTo(p[0], -p[1]) : fs.moveTo(p[0], -p[1]));
    const fg = new THREE.ShapeGeometry(fs);
    fg.rotateX(-Math.PI / 2);
    const floorMat = floorMaterial(room);
    const floor = new THREE.Mesh(fg, floorMat);
    floor.receiveShadow = true;
    floor.position.y = 0.5;
    floor.userData.isFloor = true;
    g.add(floor);
    const RH = room.height, Tk = room.thickness, wallH = w => w.lowH > 0 ? Math.min(w.lowH, RH) : RH;   // wall.lowH＝矮牆高度（例：陽台女兒牆 1200），沒設就是到頂
    pts.forEach((_, i) => {
      const wi = wallInfo(room, i);
      const wall = room.walls[i];
      if (wall.off) return;   // 已刪除的牆面：不蓋牆、不畫門窗
      const L = wi.len, H = wallH(wall);
      // 外框 + 門洞缺口
      const doors = wall.openings.filter(o => o.sill <= 1).sort((a, b) => a.offset - b.offset);
      const wins = wall.openings.filter(o => o.sill > 1);
      const s = new THREE.Shape();
      s.moveTo(0, 0);
      doors.forEach(o => {
        const a = Math.max(1, o.offset), b = Math.min(L - 1, o.offset + o.width), hh = Math.min(o.height, H - 1);
        s.lineTo(a, 0); s.lineTo(a, hh); s.lineTo(b, hh); s.lineTo(b, 0);
      });
      s.lineTo(L, 0); s.lineTo(L, H); s.lineTo(0, H); s.lineTo(0, 0);
      wins.forEach(o => {
        const a = Math.max(1, o.offset), b = Math.min(L - 1, o.offset + o.width);
        const y1 = Math.max(1, o.sill), y2 = Math.min(H - 1, o.sill + o.height);
        const hole = new THREE.Path();
        hole.moveTo(a, y1); hole.lineTo(b, y1); hole.lineTo(b, y2); hole.lineTo(a, y2); hole.lineTo(a, y1);
        s.holes.push(hole);
      });
      const geo = new THREE.ExtrudeGeometry(s, { depth: Tk, bevelEnabled: false });
      const X = new THREE.Vector3(wi.dir[0], 0, wi.dir[1]);
      const Y = new THREE.Vector3(0, 1, 0);
      const Z = new THREE.Vector3().crossVectors(X, Y);
      const nOut = new THREE.Vector3(wi.nOut[0], 0, wi.nOut[1]);
      if (Z.dot(nOut) < 0) geo.translate(0, 0, -Tk);
      const m = new THREE.Matrix4().makeBasis(X, Y, Z);
      m.setPosition(wi.p[0], 0, wi.p[1]);
      geo.applyMatrix4(m);
      const paint = wall.color || room.wallColor;
      const color = wall.locked ? 0x9c9c9c : (opts.selectedWall === i ? 0xbcd6f7 : (paint && !(window.App && App.renderMode === 'white') ? new THREE.Color(paint) : 0xf1efea));
      const wm = new THREE.MeshStandardMaterial({ color, roughness: 0.95, transparent: true, opacity: 1, side: THREE.DoubleSide });
      const mesh = new THREE.Mesh(geo, wm);
      mesh.castShadow = true; mesh.receiveShadow = true;
      mesh.userData.wallIndex = i;
      mesh.userData.nOut = wi.nOut; mesh.userData.mid = wi.mid;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.45 }));
      e.userData.isEdge = true; e.userData.wallEdge = true;
      mesh.add(e);
      g.add(mesh);
      // 轉角補塊
      const prev = wallInfo(room, (i - 1 + pts.length) % pts.length);
      const p = wi.p;
      const quad = [[p[0], p[1]], [p[0] + prev.nOut[0] * Tk, p[1] + prev.nOut[1] * Tk],
        [p[0] + prev.nOut[0] * Tk + wi.nOut[0] * Tk, p[1] + prev.nOut[1] * Tk + wi.nOut[1] * Tk], [p[0] + wi.nOut[0] * Tk, p[1] + wi.nOut[1] * Tk]];
      if (polyArea(quad) < 0) quad.reverse();
      const cs = new THREE.Shape(); quad.forEach((q, k) => k ? cs.lineTo(q[0], -q[1]) : cs.moveTo(q[0], -q[1]));
      const cg = new THREE.ExtrudeGeometry(cs, { depth: Math.max(H, wallH(room.walls[(i - 1 + pts.length) % pts.length])), bevelEnabled: false }); cg.rotateX(-Math.PI / 2);   // 轉角跟著兩面牆裡比較高的那面
      const cm = new THREE.Mesh(cg, wm);
      cm.userData.wallIndex = i; cm.userData.cornerOf = i;
      cm.userData.nOut = wi.nOut; cm.userData.mid = wi.mid;
      if (!room.walls[(i - 1 + pts.length) % pts.length].off) g.add(cm);   // 前一面牆已刪除：這面牆齊頭收，不補轉角
      // 門窗配件
      wall.openings.forEach(o => buildOpening(g, wi, o, Tk, H, i));
    });
    // 分區線（看不到牆的切割）：只在 3D 地板上畫一條金色虛線當提示，平面圖不畫
    (room.dividers || []).forEach(dv => {
      const lg = new THREE.BufferGeometry().setFromPoints(dv.pts.map(p => new THREE.Vector3(p[0], 4, p[1])));
      const ln = new THREE.Line(lg, new THREE.LineDashedMaterial({ color: 0xc9a45c, dashSize: 140, gapSize: 90 })); ln.computeLineDistances();
      ln.userData.divider = dv.id; ln.userData.isEdge = true; g.add(ln);
    });
    // 樑柱（跟牆同色；選取中的標成淺藍）
    structBoxes(room).forEach(b => {
      const pl = polyArea(b.poly) < 0 ? b.poly.slice().reverse() : b.poly;
      const sh = new THREE.Shape(); pl.forEach((q, k) => k ? sh.lineTo(q[0], -q[1]) : sh.moveTo(q[0], -q[1]));
      const geo = new THREE.ExtrudeGeometry(sh, { depth: Math.max(1, b.y1 - b.y0), bevelEnabled: false }); geo.rotateX(-Math.PI / 2); geo.translate(0, b.y0, 0);
      const paint = room.wallColor;
      const color = opts.selectedStruct === b.s.id ? 0xbcd6f7 : (paint && !(window.App && App.renderMode === 'white') ? new THREE.Color(paint) : 0xe6e3dc);
      const mesh = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color, roughness: 0.95 }));
      mesh.castShadow = true; mesh.receiveShadow = true; mesh.userData.structId = b.s.id;
      const e = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 20), new THREE.LineBasicMaterial({ color: 0x333333, transparent: true, opacity: 0.45 }));
      e.userData.isEdge = true; mesh.add(e);
      g.add(mesh);
    });
    if (window.Ceiling) { try { g.add(window.Ceiling.build(room, THREE, { sMat, addBox })); } catch (e) { console.warn('ceiling', e); } try { const mep = window.Ceiling.buildMEP(room, THREE, { sMat, addBox }); mep.userData.mepGroup = true; g.add(mep); } catch (e) { console.warn('mep', e); } }
    return g;
  }

  // 門款式（依台灣常見分類：房間門／陽台門／入戶門）
  const DOOR_STYLE_GROUPS = [
    ['房間門', [['single', '平板門（單開）'], ['aluslim', '細鋁框玻璃門（單開）'], ['aluslide2', '細鋁框玻璃推拉門（兩扇）'], ['aluslide3', '細鋁框玻璃推拉門（三扇）'], ['aluswing2', '細鋁框玻璃雙開門'], ['panel', '造型門（凹線門板）'], ['double', '雙開門'], ['louver', '百葉門'], ['barn', '穀倉門（外露軌道橫拉）'], ['pocket', '隱藏拉門（無框）'], ['flush', '隱藏門（平開、與牆同色）'], ['open', '門洞（無門片、無門框）'], ['glass', '玻璃框門'], ['sliding', '玻璃推拉門（兩扇）']]],
    ['陽台門', [['balcony3', '三合一通風門（鋁門＋紗窗＋格柵）'], ['aluglass', '鋁框玻璃單開門'], ['patio2', '落地推拉門（兩扇）'], ['patio4', '落地推拉門（四扇）'], ['bifold', '折疊門（四扇）']]],
    ['入戶門', [['entry', '單玄關門（鋼木／硫化銅）'], ['entry2', '雙玄關門（外白鐵、內鋼木）'], ['mother', '子母門'], ['entrydouble', '雙開大門'], ['iron', '鍛造門（鐵花＋玻璃）'], ['fire', '防火門（鋼製）']]]
  ];
  const DOOR_STYLES = DOOR_STYLE_GROUPS.flatMap(g => g[1]);
  const DOOR_COLORS = [['wood', '原木'], ['walnut', '胡桃'], ['white', '白色'], ['gray', '灰色'], ['black', '黑色'], ...GLASS_TYPES];
  const GLASSY = Object.fromEntries(GLASS_TYPES.map(([k]) => [k, k]));
  const WIN_STYLES = [['slide', '橫拉窗（兩扇）'], ['slide3', '三扇橫拉'], ['fixed', '固定窗（景觀窗）'], ['picture', '中間景觀固定＋兩側推射窗'], ['casement', '推開窗（兩扇）'], ['awning', '推射窗（上懸）'], ['grid', '格子窗']];
  const FRAME_COLORS = [['white', '白框'], ['silver', '銀框'], ['black', '黑框'], ['iron', '鐵灰框'], ['wood', '木框']];
  const doorMat = c => sMat({ wood: 'doorLeaf', walnut: 'doorWalnut', white: 'doorWhite', gray: 'doorGray', black: 'doorBlack' }[c] || 'doorLeaf');
  const frameMat = c => sMat({ white: 'frame', silver: 'frameSilver', black: 'frameBlack', iron: 'frameIron', wood: 'frameWood' }[c] || 'frame');
  function buildOpening(g, wi, o, Tk, H, wallIndex) {
    const og = new THREE.Group();
    const fm = frameMat(o.frame || (o.type === 'door' ? 'white' : 'white'));
    const w = o.width, h = Math.min(o.height, H - o.sill);
    const fd = Tk + 20, fw = o.type === 'window' && o.fw > 0 ? Math.max(20, Math.min(+o.fw, w / 3, h / 3)) : 45;   // 窗框寬可改（o.fw，mm）；沒填＝4.5 公分；門框不受影響
    // 局部：x 沿牆、y 上、z 朝外
    if (o.type === 'door' && o.style === 'open') { /* 門洞：只有牆上的開口，不做門框與門片 */ }
    else if (o.type === 'door') {
      const ds = o.style || 'single';
      const ALU = ['balcony3', 'aluglass', 'patio2', 'patio4', 'bifold', 'aluslim', 'aluslide2', 'aluslide3', 'aluswing2'].includes(ds), ENTRY = ['entry', 'entry2', 'mother', 'entrydouble', 'iron', 'fire'].includes(ds);
      const dm = ds === 'fire' ? doorMat(o.color || 'gray') : ENTRY ? doorMat(o.color || 'walnut') : ds === 'flush' ? sMat('wall') : doorMat(o.color || 'wood');
      const fmD = ALU ? frameMat(o.frame || 'silver') : ENTRY ? frameMat(o.frame || 'black') : fm;
      const knob = (x, y) => { const k = new THREE.Mesh(new THREE.SphereGeometry(22, 16, 12), sMat('handle')); k.position.set(x, y, -12); og.add(k); const k2 = k.clone(); k2.position.z = Tk + 12; og.add(k2); };
      const bar = (x, y, len) => { addBox(og, 22, len, 22, x, y, -16, sMat('handle'), false); addBox(og, 22, len, 22, x, y, Tk + 16, sMat('handle'), false); };
      const frame = (thick) => { addBox(og, fw, h, fd, fw / 2, h / 2, Tk / 2, fmD); addBox(og, fw, h, fd, w - fw / 2, h / 2, Tk / 2, fmD); addBox(og, w, fw, fd, w / 2, h - fw / 2, Tk / 2, fmD); };
      const noFrame = ['pocket', 'flush', 'barn'].includes(ds) || !!o.noframe;   // 獨立門片可選「無門框」
      if (!noFrame) frame();
      const iw = noFrame ? w : w - 2 * fw - 6, ih = noFrame ? h : h - fw - 10, cy = noFrame ? h / 2 : (h - fw) / 2, x0 = noFrame ? 0 : fw + 3;
      const gk = GLASSY[o.color];
      const leafOf = (x, wd, th = 40, mat = dm, z = Tk / 2) => {
        if (gk && mat === dm) {   // 玻璃門片：四邊門框＋整片玻璃（清／霧面／長虹）
          const b = 55, fmL = frameMat(o.frame || (ENTRY ? 'black' : ALU ? 'silver' : 'black'));
          addBox(og, b, ih, th, x - wd / 2 + b / 2, cy, z, fmL); addBox(og, b, ih, th, x + wd / 2 - b / 2, cy, z, fmL);
          addBox(og, wd - 2 * b, b, th, x, cy + ih / 2 - b / 2, z, fmL); addBox(og, wd - 2 * b, b, th, x, cy - ih / 2 + b / 2, z, fmL);
          const g2 = addBox(og, wd - 2 * b, ih - 2 * b, 8, x, cy, z, glassMat(gk), false); g2.castShadow = false;
          if (o.color === 'reeded') for (let k = 1; k < Math.round((wd - 2 * b) / 60); k++) addBox(og, 2, ih - 2 * b, 10, x - (wd - 2 * b) / 2 + 60 * k, cy, z, sMat('frameSilver'), false);
          const l = addBox(og, wd, ih, 2, x, cy, z - th / 2 - 2, sMat('glass'), false); l.visible = false; l.userData.doorLeaf = true; return l;
        }
        const l = addBox(og, wd, ih, th, x, cy, z, mat); l.userData.doorLeaf = true; return l;
      };
      const glassIn = (x, wd, hh, y, z = Tk / 2) => { const g2 = addBox(og, wd, hh, 6, x, y, z, glassMat(gk || 'glass'), false); g2.castShadow = false; return g2; };
      const panels = (n, x0p, tw, zoff) => { for (let i = 0; i < n; i++) { const pw = tw / n, cx = x0p + pw * i + pw / 2, z = Tk / 2 + (zoff ? (i % 2 ? 24 : -24) : 0); addBox(og, pw, 40, 50, cx, cy + ih / 2 - 20, z, fmD); addBox(og, pw, 40, 50, cx, cy - ih / 2 + 20, z, fmD); addBox(og, 40, ih, 50, cx - pw / 2 + 20, cy, z, fmD); addBox(og, 40, ih, 50, cx + pw / 2 - 20, cy, z, fmD); glassIn(cx, pw - 80, ih - 80, cy, z); } };
      switch (ds) {
        case 'single': leafOf(w / 2, iw); knob(w - fw - 90, 1000); break;
        case 'panel': { leafOf(w / 2, iw); [[cy + ih * 0.2, ih * 0.42], [cy - ih * 0.3, ih * 0.3]].forEach(([y, hh]) => { addBox(og, iw - 200, hh, 8, w / 2, y, Tk / 2 - 24, sMat('dark'), false); addBox(og, iw - 230, hh - 30, 12, w / 2, y, Tk / 2 - 26, dm, false); }); knob(w - fw - 90, 1000); break; }
        case 'double': [0, 1].forEach(i => leafOf(x0 + iw / 2 * i + (iw / 2 - 3) / 2, iw / 2 - 3)); knob(w / 2 - 60, 1000); knob(w / 2 + 60, 1000); break;
        case 'louver': { leafOf(w / 2, iw); const n = Math.max(6, Math.round(ih / 110)); for (let k = 0; k < n; k++) addBox(og, iw - 140, 14, 60, w / 2, cy - ih / 2 + 70 + (ih - 140) * k / (n - 1), Tk / 2 - 10, dm, false); knob(w - fw - 90, 1000); break; }
        case 'barn': { const lw = w + 120, lh = h + 40; const l = addBox(og, lw, lh, 40, w / 2, lh / 2, -40, dm); l.userData.doorLeaf = true; const np = Math.max(3, Math.round(lw / 150)); for (let k = 1; k < np; k++) addBox(og, 4, lh, 6, w / 2 - lw / 2 + lw * k / np, lh / 2, -62, sMat('dark'), false); addBox(og, lw * 2, 30, 30, w / 2, lh + 60, -40, sMat('dark')); [w / 2 - lw / 2 + 120, w / 2 + lw / 2 - 120].forEach(x => addBox(og, 20, 140, 20, x, lh + 10, -72, sMat('dark'), false)); bar(w / 2 - lw / 2 + 110, h * 0.5, 300); break; }
        case 'pocket': [0, 1].forEach(i => { leafOf(iw / 4 + iw / 2 * i, iw / 2 + 20, 35, dm, Tk / 2 + (i ? 22 : -22)); }); addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fm); break;
        case 'flush': { const l = addBox(og, w, h, Tk, w / 2, h / 2, Tk / 2, sMat('wall'), false); l.userData.doorLeaf = true; addBox(og, 4, h, Tk + 4, 4, h / 2, Tk / 2, sMat('dark'), false); addBox(og, 4, h, Tk + 4, w - 4, h / 2, Tk / 2, sMat('dark'), false); addBox(og, w, 4, Tk + 4, w / 2, h - 2, Tk / 2, sMat('dark'), false); break; }
        case 'glass': leafOf(w / 2, iw); glassIn(w / 2, iw - 160, ih - 200, cy + 40); knob(w - fw - 90, 1000); break;
        case 'sliding': [0, 1].forEach(i => { const z = Tk / 2 + (i ? 22 : -22), cx = x0 + iw / 4 + iw / 2 * i, pw = iw / 2 + 20; addBox(og, pw, ih, 30, cx, cy, z, fmD); glassIn(cx, pw - 90, ih - 90, cy, z); addBox(og, 30, ih * 0.35, 10, cx + (i ? -pw / 2 + 40 : pw / 2 - 40), cy, z + (i ? 20 : -20), sMat('handle'), false); }); addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fmD); break;
        case 'balcony3': {   // 三合一通風門（對照市售實品）：整扇寬邊鋁框，中間從上到下是通風口——玻璃分上下兩片（可上下拉）＋內側紗網＋外側整面橫格柵，側邊水平把手
          const b = Math.min(100, iw * 0.14), bt = b, bb = Math.min(180, ih * 0.09), xl = w / 2 - iw / 2, gw = iw - 2 * b, gh = ih - bt - bb, y0 = cy - ih / 2, gcy = y0 + bb + gh / 2;
          addBox(og, b, ih, 40, xl + b / 2, cy, Tk / 2, fmD); addBox(og, b, ih, 40, xl + iw - b / 2, cy, Tk / 2, fmD);   // 左右直料
          addBox(og, gw, bt, 40, w / 2, y0 + ih - bt / 2, Tk / 2, fmD); addBox(og, gw, bb, 40, w / 2, y0 + bb / 2, Tk / 2, fmD);   // 上橫料、下橫料（下面較寬）
          const g2 = addBox(og, gw, gh, 6, w / 2, gcy, Tk / 2, glassMat(gk || 'glass'), false); g2.castShadow = false;   // 玻璃
          addBox(og, gw, 30, 30, w / 2, gcy, Tk / 2, fmD, false);   // 上下兩片玻璃交接的中橫料
          addBox(og, gw, gh, 2, w / 2, gcy, Tk / 2 - 14, sMat('screen'), false).castShadow = false;   // 紗網（內側）
          const n = Math.max(6, Math.round(gh / 150));   // 橫格柵：整面，約每 15 公分一支
          for (let k = 0; k < n; k++) addBox(og, gw, 55, 10, w / 2, y0 + bb + gh * (k + 0.5) / n, Tk / 2 + 24, fmD, false);
          [-12, Tk + 12].forEach(z => { addBox(og, 34, 150, 8, xl + iw - b / 2, 1000, z, sMat('handle'), false); addBox(og, 120, 20, 20, xl + iw - b / 2 - 43, 1000, z + (z < 0 ? -18 : 18), sMat('handle'), false); });   // 面板＋水平把手（內外各一）
          break; }
        case 'aluglass': leafOf(w / 2, iw, 40, fmD); glassIn(w / 2, iw - 140, ih - 160, cy); knob(w - fw - 90, 1000); break;
        case 'aluslim': {   // 細鋁框（25mm）玻璃單開門，可加中橫檔
          const b = 25; addBox(og, b, ih, 36, x0 + b / 2, cy, Tk / 2, fmD); addBox(og, b, ih, 36, x0 + iw - b / 2, cy, Tk / 2, fmD); addBox(og, iw, b, 36, w / 2, cy + ih / 2 - b / 2, Tk / 2, fmD); addBox(og, iw, b, 36, w / 2, cy - ih / 2 + b / 2, Tk / 2, fmD);
          const gl = addBox(og, iw - 2 * b, ih - 2 * b, 6, w / 2, cy, Tk / 2, glassMat(gk || 'glass'), false); gl.castShadow = false; const l = addBox(og, iw, ih, 2, w / 2, cy, Tk / 2 - 20, sMat('glass'), false); l.visible = false; l.userData.doorLeaf = true; bar(w - fw - 60, 1000, 300); break; }
        case 'aluslide2': case 'aluslide3': {   // 細鋁框玻璃推拉門（兩扇／三扇，交錯前後）
          const n = ds === 'aluslide3' ? 3 : 2, b = 25, pw = iw / n + 30;
          for (let i = 0; i < n; i++) { const z = Tk / 2 + (i % 2 ? 22 : -22), cx = x0 + iw / n * i + iw / n / 2; addBox(og, b, ih, 30, cx - pw / 2 + b / 2, cy, z, fmD); addBox(og, b, ih, 30, cx + pw / 2 - b / 2, cy, z, fmD); addBox(og, pw, b, 30, cx, cy + ih / 2 - b / 2, z, fmD); addBox(og, pw, b, 30, cx, cy - ih / 2 + b / 2, z, fmD); const gl = addBox(og, pw - 2 * b, ih - 2 * b, 6, cx, cy, z, glassMat(gk || 'glass'), false); gl.castShadow = false; addBox(og, 12, ih * 0.3, 8, cx + (i % 2 ? -pw / 2 + 40 : pw / 2 - 40), cy, z + (i % 2 ? 18 : -18), sMat('handle'), false); }
          addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fmD); break; }
        case 'aluswing2': {   // 細鋁框玻璃雙開門
          const b = 25; [0, 1].forEach(i => { const pw = iw / 2 - 3, cx = x0 + iw / 2 * i + pw / 2; addBox(og, b, ih, 36, cx - pw / 2 + b / 2, cy, Tk / 2, fmD); addBox(og, b, ih, 36, cx + pw / 2 - b / 2, cy, Tk / 2, fmD); addBox(og, pw, b, 36, cx, cy + ih / 2 - b / 2, Tk / 2, fmD); addBox(og, pw, b, 36, cx, cy - ih / 2 + b / 2, Tk / 2, fmD); const gl = addBox(og, pw - 2 * b, ih - 2 * b, 6, cx, cy, Tk / 2, glassMat(gk || 'glass'), false); gl.castShadow = false; const l = addBox(og, pw, ih, 2, cx, cy, Tk / 2 - 20, sMat('glass'), false); l.visible = false; l.userData.doorLeaf = true; });
          bar(w / 2 - 50, 1000, 300); bar(w / 2 + 50, 1000, 300); break; }
        case 'patio2': panels(2, x0, iw, true); addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fmD); break;
        case 'patio4': panels(4, x0, iw, true); addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fmD); break;
        case 'bifold': panels(4, x0, iw, false); addBox(og, w, 30, fd + 60, w / 2, h + 15, Tk / 2, fmD); break;
        case 'entry': leafOf(w / 2, iw, 55); bar(w - fw - 110, 1050, 600); break;
        case 'entry2': { leafOf(w / 2, iw, 50, dm, Tk / 2 - 30); const outer = leafOf(w / 2, iw, 40, sMat('alu'), Tk + 24); [[cy + ih * 0.36], [cy - ih * 0.36]].forEach(([y]) => { for (let k = 0; k < 6; k++) addBox(og, iw - 160, 10, 6, w / 2, y - 50 + k * 20, Tk + 48, sMat('dark'), false); }); bar(w - fw - 110, 1050, 500); break; }
        case 'mother': { const mw = iw * 0.66, cw = iw - mw - 3; leafOf(x0 + mw / 2, mw, 55); leafOf(x0 + mw + 3 + cw / 2, cw, 55); bar(x0 + mw - 70, 1050, 500); break; }
        case 'entrydouble': [0, 1].forEach(i => leafOf(x0 + iw / 2 * i + (iw / 2 - 3) / 2, iw / 2 - 3, 55)); bar(w / 2 - 60, 1050, 500); bar(w / 2 + 60, 1050, 500); break;
        case 'iron': { leafOf(w / 2, iw, 30, fmD); glassIn(w / 2, iw - 120, ih - 140, cy, Tk / 2 - 10); const nb = Math.max(4, Math.round(iw / 110)); for (let k = 1; k < nb; k++) addBox(og, 16, ih - 160, 16, w / 2 - iw / 2 + 60 + (iw - 120) * k / nb, cy, Tk / 2 + 20, sMat('dark'), false); [0.25, 0.5, 0.75].forEach(f => addBox(og, iw - 120, 16, 16, w / 2, cy - ih / 2 + 70 + (ih - 140) * f, Tk / 2 + 20, sMat('dark'), false)); bar(w - fw - 110, 1050, 500); break; }
        case 'fire': leafOf(w / 2, iw, 50); addBox(og, iw - 200, 40, 50, w / 2, 1000, -30, sMat('handle'), false); knob(w - fw - 90, 1000); break;
        default: leafOf(w / 2, iw); knob(w - fw - 90, 1000);
      }
    } else {
      addBox(og, fw, h, fd, fw / 2, o.sill + h / 2, Tk / 2, fm);
      addBox(og, fw, h, fd, w - fw / 2, o.sill + h / 2, Tk / 2, fm);
      addBox(og, w, fw, fd, w / 2, o.sill + h - fw / 2, Tk / 2, fm);
      addBox(og, w + 80, 25, fd + 40, w / 2, o.sill - 12, Tk / 2 - 20, fm);
      const ws = o.style || 'slide';
      const gl = addBox(og, w - 2 * fw, h - 2 * fw, 6, w / 2, o.sill + h / 2, Tk / 2, sMat('glass'), false);
      gl.castShadow = false;
      const mull = (x) => addBox(og, 40, h - 2 * fw, 60, x, o.sill + h / 2, Tk / 2, fm);
      const trans = (y) => addBox(og, w - 2 * fw, 40, 60, w / 2, y, Tk / 2, fm);
      if (ws === 'slide') { if (w > 900) mull(w / 2); }
      else if (ws === 'slide3') { mull(fw + (w - 2 * fw) / 3); mull(fw + (w - 2 * fw) * 2 / 3); }
      else if (ws === 'picture') {   // 中間 50% 固定景觀玻璃，兩側各 25% 推射窗（有內框、斜開示意）
        const gw = w - 2 * fw, sw = gw * 0.25;
        mull(fw + sw); mull(fw + gw - sw);
        [fw + sw / 2, fw + gw - sw / 2].forEach(cx => { addBox(og, sw - 10, h - 2 * fw - 10, 30, cx, o.sill + h / 2, Tk / 2 - 20, fm, false); addBox(og, sw - 70, h - 2 * fw - 70, 4, cx, o.sill + h / 2, Tk / 2 - 24, sMat('glass'), false).castShadow = false; });
      }
      else if (ws === 'awning') {   // 推射窗：整扇內框，上緣為軸
        addBox(og, w - 2 * fw - 10, h - 2 * fw - 10, 30, w / 2, o.sill + h / 2, Tk / 2 - 20, fm, false);
        addBox(og, w - 2 * fw - 70, h - 2 * fw - 70, 4, w / 2, o.sill + h / 2, Tk / 2 - 24, sMat('glass'), false).castShadow = false;
        addBox(og, 60, 20, 30, w / 2, o.sill + fw + 30, Tk / 2 - 40, sMat('handle'), false);
      }
      else if (ws === 'casement') { mull(w / 2); [0, 1].forEach(i => addBox(og, (w - 2 * fw) / 2 - 10, h - 2 * fw - 10, 30, fw + (w - 2 * fw) / 4 + (w - 2 * fw) / 2 * i, o.sill + h / 2, Tk / 2 - 20, fm, false)); }
      else if (ws === 'grid') { const nx = Math.max(2, Math.round(w / 350)), ny = Math.max(2, Math.round(h / 350)); for (let i = 1; i < nx; i++) addBox(og, 20, h - 2 * fw, 40, fw + (w - 2 * fw) * i / nx, o.sill + h / 2, Tk / 2, fm, false); for (let i = 1; i < ny; i++) addBox(og, w - 2 * fw, 20, 40, w / 2, o.sill + fw + (h - 2 * fw) * i / ny, Tk / 2, fm, false); }
      // fixed：整片玻璃，不加分隔
    }
    if (!wi) return og;   // 獨立門片：由呼叫端自行定位
    const X = new THREE.Vector3(wi.dir[0], 0, wi.dir[1]);
    const Z = new THREE.Vector3(wi.nOut[0], 0, wi.nOut[1]);
    const m = new THREE.Matrix4().makeBasis(X, new THREE.Vector3(0, 1, 0), Z);
    // (沿牆, 上, 朝外) 若為左手座標，改用反向 z 並鏡射子物件深度位置
    if (m.determinant() < 0) {
      og.children.forEach(c => { c.position.z = Tk - c.position.z; });
      m.makeBasis(X, new THREE.Vector3(0, 1, 0), Z.clone().negate());
      m.setPosition(wi.p[0] + wi.dir[0] * o.offset + wi.nOut[0] * Tk, 0, wi.p[1] + wi.dir[1] * o.offset + wi.nOut[1] * Tk);
    } else {
      m.setPosition(wi.p[0] + wi.dir[0] * o.offset, 0, wi.p[1] + wi.dir[1] * o.offset);
    }
    og.applyMatrix4(m);
    og.userData.opening = o.id;
    og.userData.ofWall = wallIndex;
    g.add(og);
  }

  /* ---------- 地板貼圖（程序產生） ---------- */
  const floorTex = new Map();
  function floorDef(room) { return D.FLOORS.find(f => f.id === (room.floor || 'wood-light')) || D.FLOORS[0]; }
  function makeFloorTexture(f) {
    if (floorTex.has(f.id)) return floorTex.get(f.id);
    const c = document.createElement('canvas');
    const g = c.getContext('2d');
    let tile = 1200; // 貼圖代表的實際尺寸 mm
    const rnd = (a, b) => a + Math.random() * (b - a);
    if (f.type === 'wood') {
      // 1200×1200mm：8 條 150mm 寬木條，每條一個錯縫接頭
      c.width = c.height = 1024;
      const base = new THREE.Color(f.color);
      const rows = 8, rh = 1024 / rows;
      for (let r = 0; r < rows; r++) {
        const joint = rnd(0.1, 0.9) * 1024;
        [[0, joint], [joint, 1024]].forEach(([x0, x1]) => {
          const tone = base.clone().offsetHSL(rnd(-0.01, 0.01), rnd(-0.05, 0.05), rnd(-0.06, 0.06));
          g.fillStyle = '#' + tone.getHexString(); g.fillRect(x0, r * rh, x1 - x0, rh);
          for (let k = 0; k < 14; k++) {
            g.strokeStyle = `rgba(${f.id === 'wood-dark' ? '20,10,5' : '90,60,30'},${rnd(0.04, 0.12)})`; g.lineWidth = rnd(0.6, 2.2);
            const y = r * rh + rnd(4, rh - 4);
            g.beginPath(); g.moveTo(x0, y);
            for (let x = x0; x <= x1; x += 32) g.lineTo(x, y + Math.sin(x / rnd(60, 140) + k) * rnd(0.5, 2.5));
            g.stroke();
          }
          g.fillStyle = 'rgba(40,25,15,0.55)'; g.fillRect(x0, r * rh, 2, rh);
        });
        g.fillStyle = 'rgba(40,25,15,0.5)'; g.fillRect(0, r * rh, 1024, 2);
      }
    } else {
      // 一片磁磚＝一張貼圖，四邊為填縫
      tile = f.size;
      c.width = c.height = 512;
      g.fillStyle = f.color; g.fillRect(0, 0, 512, 512);
      for (let k = 0; k < 2500; k++) { g.fillStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '120,110,100'},${rnd(0.02, 0.07)})`; g.fillRect(rnd(0, 512), rnd(0, 512), rnd(1, 4), rnd(1, 4)); }
      const gw = Math.max(6, Math.round(512 * 5 / f.size)); // 填縫約 5mm（視覺上略加粗）
      g.fillStyle = f.grout;
      g.fillRect(0, 0, 512, gw / 2); g.fillRect(0, 512 - gw / 2, 512, gw / 2);
      g.fillRect(0, 0, gw / 2, 512); g.fillRect(512 - gw / 2, 0, gw / 2, 512);
    }
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.anisotropy = 8;
    t.userData.tile = tile;
    floorTex.set(f.id, t);
    return t;
  }
  // 品牌地板：實拍貼圖（非同步載入，載入前先用平均色）
  const imgTexCache = new Map();
  function imgFloorTexture(f) {
    if (imgTexCache.has(f.id)) return imgTexCache.get(f.id);
    const t = new THREE.TextureLoader().load(f.img, () => { t.needsUpdate = true; });
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; t.userData.tile = f.tile || 1100;
    imgTexCache.set(f.id, t); return t;
  }
  function floorMaterial(room) {
    const f = floorDef(room);
    if (window.App && App.renderMode === 'white') return new THREE.MeshStandardMaterial({ color: 0xf2f2f0, roughness: 0.95 });
    if (f.type === 'img') {
      const t = imgFloorTexture(f).clone(); t.needsUpdate = true;
      const k = 1 / (f.tile || 1100); t.repeat.set(k, k);
      if (room.floorRot) t.rotation = room.floorRot * Math.PI / 180;
      return new THREE.MeshStandardMaterial({ map: t, color: 0xffffff, roughness: 0.7 });
    }
    if (f.type === 'plain') return new THREE.MeshStandardMaterial({ color: f.color, roughness: f.id === 'plain-grey' ? 0.8 : 0.9 });
    const t = makeFloorTexture(f).clone();
    t.needsUpdate = true;
    t.repeat.set(1 / t.userData.tile, 1 / t.userData.tile);
    return new THREE.MeshStandardMaterial({ map: t, roughness: f.type === 'tile' ? 0.45 : 0.8 });
  }

  function clearMatCache() { matCache.clear(); }
  // 色板變更：清除貼圖快取（codes 未指定＝全部）
  function clearSwatchTex(codes) {
    if (!codes) { texCache.clear(); texWaiters.clear(); }
    else codes.forEach(c => { texCache.delete(c); texWaiters.delete(c); });
    matCache.clear();
  }

  /* ---------- 家具／設備線稿：把 3D 模型正投影成 2D（三視圖、平面、立面、DXF 共用） ----------
     IKEA／無印良品／通用家具／衛浴／燈具等都只有 3D 模型、沒有另外畫的 2D 圖，以前出圖只剩一個方框。
     這裡把每個零件投影成凸多邊形，再把被前面零件擋住的線段裁掉。
     view：'front' 正視（X＝局部 x，Y＝離地高度）／'side' 右側視（X＝局部 z，前面在 +；Y＝高度）／'top' 俯視（X＝局部 x，Y＝局部 z，前面在 +）
     回傳 { polys: [[[x,y]…]…]（由遠到近，給 PDF 鋪白底）, segs: [[x1,y1,x2,y2]…] }；沒有 THREE 或建模失敗回傳 null（呼叫端退回畫方框） */
  const OUTLINE_SKIP = { sink: 1, hob: 1, dw: 1, oven: 1, dryer: 1, hood: 1 };   // 廚房設備有自己的施工圖畫法
  const outlineCache = new Map();
  function hull2(pts) {
    pts = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [], up = [];
    for (const p of pts) { while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], p) <= 1e-7) lo.pop(); lo.push(p); }
    for (let i = pts.length - 1; i >= 0; i--) { const p = pts[i]; while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], p) <= 1e-7) up.pop(); up.push(p); }
    lo.pop(); up.pop();
    return lo.concat(up);   // 逆時針
  }
  // 線段 a→b 落在凸多邊形（逆時針）內部的參數區間；不相交回傳 null
  function clipConvex(a, b, poly) {
    let t0 = 0, t1 = 1;
    const dx = b[0] - a[0], dy = b[1] - a[1];
    for (let i = 0; i < poly.length; i++) {
      const p = poly[i], q = poly[(i + 1) % poly.length];
      const nx = -(q[1] - p[1]), ny = q[0] - p[0];                 // 內側法線
      const len = Math.hypot(nx, ny) || 1;
      const da = ((a[0] - p[0]) * nx + (a[1] - p[1]) * ny) / len - 0.3;   // 內縮 0.3mm：貼在邊界上的線不算被擋
      const dd = (dx * nx + dy * ny) / len;
      if (Math.abs(dd) < 1e-9) { if (da < 0) return null; continue; }
      const t = -da / dd;
      if (dd > 0) { if (t > t0) t0 = t; } else if (t < t1) t1 = t;
      if (t0 >= t1) return null;
    }
    return [t0, t1];
  }
  function outline2D(cab, view) {
    // view 也可以是 { hx:[a,b], dz:[c,d] }：畫面水平＝局部 x*a+z*b、朝觀看者的深度＝x*c+z*d（立面圖從任意方向看；所有櫃體種類都可用）
    const free = view && typeof view === 'object';
    if (!THREE || !cab) return null;
    if (!free && (cab.kind !== 'appl' || OUTLINE_SKIP[cab.at])) return null;
    const B = free ? view : view === 'side' ? { hx: [0, 1], dz: [1, 0] } : { hx: [1, 0], dz: [0, 1] };
    const { id, x, z, rot, locked, name, ...rest } = cab;   // 位置／旋轉不影響形狀
    const key = (free ? 'v' + B.hx.concat(B.dz).map(n => n.toFixed(3)).join(',') : view) + '|' + JSON.stringify(rest);
    if (outlineCache.has(key)) return outlineCache.get(key);
    let out = null;
    try {
      const g = buildCabinet(cab);          // 含踢腳、檯面與鏡射
      g.position.set(0, 0, 0); g.rotation.set(0, 0, 0);
      g.updateMatrixWorld(true);
      const v = new THREE.Vector3(), items = [];
      g.traverse(o => {
        if (!o.isMesh || !o.visible || !o.geometry || !o.geometry.attributes || !o.geometry.attributes.position) return;
        for (let p = o.parent; p; p = p.parent) if (!p.visible) return;
        const pos = o.geometry.attributes.position, n = pos.count, step = Math.max(1, Math.floor(n / 600));
        const pts = []; let depth = -Infinity;
        for (let i = 0; i < n; i += step) {
          v.fromBufferAttribute(pos, i).applyMatrix4(o.matrixWorld);
          if (view === 'top') { pts.push([v.x, v.z]); if (v.y > depth) depth = v.y; }
          else { pts.push([v.x * B.hx[0] + v.z * B.hx[1], v.y]); const dp = v.x * B.dz[0] + v.z * B.dz[1]; if (dp > depth) depth = dp; }
        }
        if (pts.some(p => !isFinite(p[0]) || !isFinite(p[1]))) return;
        const h = hull2(pts);
        if (h.length < 3) return;
        let area = 0; h.forEach((p, i) => { const q = h[(i + 1) % h.length]; area += p[0] * q[1] - q[0] * p[1]; });
        if (Math.abs(area) / 2 < 4) return;                        // 投影後只剩一條線的薄片
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        const clear = mats.some(mt => mt && mt.transparent && mt.opacity < 0.6);   // 玻璃：畫外框但不擋後面
        items.push({ h, depth, clear });
      });
      items.sort((a, b) => a.depth - b.depth);
      const segs = [], seen = new Set();
      items.forEach((it, ii) => {
        for (let e = 0; e < it.h.length; e++) {
          const a = it.h[e], b = it.h[(e + 1) % it.h.length];
          let vis = [[0, 1]];
          for (let j = ii + 1; j < items.length && vis.length; j++) {
            const oc = items[j];
            if (oc.clear || oc.depth <= it.depth + 1) continue;
            const c = clipConvex(a, b, oc.h);
            if (!c) continue;
            const nx = [];
            vis.forEach(([s, t]) => { if (c[1] <= s || c[0] >= t) { nx.push([s, t]); return; } if (c[0] > s) nx.push([s, c[0]]); if (c[1] < t) nx.push([c[1], t]); });
            vis = nx;
          }
          vis.forEach(([s, t]) => {
            const p = [a[0] + (b[0] - a[0]) * s, a[1] + (b[1] - a[1]) * s], q = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
            if (Math.hypot(q[0] - p[0], q[1] - p[1]) < 2) return;
            const r = n => Math.round(n), k1 = `${r(p[0])},${r(p[1])},${r(q[0])},${r(q[1])}`, k2 = `${r(q[0])},${r(q[1])},${r(p[0])},${r(p[1])}`;
            if (seen.has(k1) || seen.has(k2)) return;
            seen.add(k1);
            // 外輪廓：線段中點往任一側偏 2mm 後不在任何零件內
            const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2, ll = Math.hypot(q[0] - p[0], q[1] - p[1]), ox = -(q[1] - p[1]) / ll * 2, oy = (q[0] - p[0]) / ll * 2;
            const inside = (X, Y) => items.some(o => o.h.every((a2, i2) => { const b2 = o.h[(i2 + 1) % o.h.length]; return (b2[0] - a2[0]) * (Y - a2[1]) - (b2[1] - a2[1]) * (X - a2[0]) >= -0.01; }));
            segs.push([p[0], p[1], q[0], q[1], (!inside(mx + ox, my + oy) || !inside(mx - ox, my - oy)) ? 1 : 0]);
          });
        }
      });
      if (segs.length) out = { polys: items.map(it => it.h), segs };
      g.traverse(o => { if (o.geometry && o.geometry.dispose) o.geometry.dispose(); });
    } catch (e) { out = null; }
    if (outlineCache.size > 400) outlineCache.clear();
    outlineCache.set(key, out);
    return out;
  }

  window.Model = {
    init(T) { THREE = T; },
    outline2D, onInner, roomZones, zoneEdgeSnap, addDivider, reshapeRoom, outerRing, onOuter, joinPath, markShared, uid, structBoxes, structName, wallPush, wallJog, rowsWithFiller, genShelves, createCabinet, footprint, footDepth, DOOR_STYLES, DOOR_STYLE_GROUPS, DOOR_COLORS, WIN_STYLES, FRAME_COLORS, CURTAIN_STYLES, CURTAIN_COLORS, LAMP_COLORS, GLASS_TYPES, ALU_COLORS, glassMat,
    createRoom, rectRoom, wallInfo, roomMeasure, wallName, polyArea, pointInPoly, isModified, cabName,
    rowLip, OPEN_ROW, E_FRONT, buildCabinet, buildRoom, triShape, getMat, clearMatCache, clearSwatchTex, grainOf, imgGrainOf, floorDef, deskGeom, resizeCabinet, handleOf, handleEdge, insetPos, counterOver, deskHoles, isCounterAppl, toLocal, toWorld
  };
})();
