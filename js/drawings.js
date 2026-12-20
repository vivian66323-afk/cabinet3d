/* 2D 圖面繪製（三視圖、平面圖、立面圖），輸出至 canvas */
(function () {
  const D = window.DATA;
  const M = () => window.Model;
  const FONT = '"Microsoft JhengHei","PingFang TC","Noto Sans TC","Heiti TC",sans-serif';
  const Dr = { FONT };

  /* ---------- 色板貼圖 ---------- */
  const imgs = {};
  const loading = new Map();   // key → Promise
  const load = (key, src) => {
    if (!loading.has(key)) loading.set(key, new Promise(res => { const im = new Image(); im.onload = () => { imgs[key] = im; res(); }; im.onerror = res; im.src = src; }));
    return loading.get(key);
  };
  // 目前專案用到的色號（各樓層櫃體＋預設值）
  function usedCodes() {
    const st = window.App && App.state, set = new Set();
    if (!st) return set;
    const scan = cabs => (cabs || []).forEach(c => ['bodyColor', 'doorColor', 'topColor', 'kickColor'].forEach(k => c[k] && set.add(c[k])));
    scan(st.cabinets); (st.floors || []).forEach(f => scan(f.cabinets)); Object.values(st.defaults || {}).forEach(v => typeof v === 'string' && set.add(v));
    return set;
  }
  Dr.ready = function () {
    const used = usedCodes();
    const jobs = (window.SWATCHES || []).filter(sw => sw.img && used.has(sw.code)).map(sw => load(sw.code, sw.img));
    jobs.push(load('__logo', window.LOGO_DATA || 'logo-puyu.png'));   // 圖框 Logo：預設用事務所 Logo
    return Promise.all(jobs);
  };
  // 色板庫變更後重新載入貼圖
  Dr.resetSwatches = function () { Object.keys(imgs).forEach(k => { if (k !== '__logo') { delete imgs[k]; loading.delete(k); } }); };
  const matOf = code => ((window.App && App.state && App.state.pricing.materials) || D.MATERIALS).find(m => m.code === code) || { code, name: '', hex: '#e8e2d6' };
  Dr.matName = code => { const m = matOf(code); return `${code} ${m.name || ''}`.trim(); };
  // 取得填色：色板貼圖（依比例 s 縮放，vertical=木紋直向）或色碼
  Dr.fill = function (pg, code, s, vertical) {
    const im = imgs[code];
    if (!im) return matOf(code).hex || '#e8e2d6';
    if (window.Model && Model.imgGrainOf && Model.imgGrainOf(code, im) === 'v') vertical = !vertical;   // 圖片本身是直紋
    const pat = pg.g.createPattern(im, 'repeat');
    const sc = (D.TEX_TILE.u / s) * pg.k / im.width;
    const m = new DOMMatrix();
    pat.setTransform(vertical ? m.rotate(90).scale(sc) : m.scale(sc));
    return pat;
  };
  // 立面上該部位要不要直紋：使用者設定優先，'auto' 時用各圖原本的預設
  Dr.gv = (cab, key, auto) => { const g = window.Model && Model.grainOf ? Model.grainOf(cab, key) : 'auto'; return g === 'v' ? true : g === 'h' ? false : !!auto; };
  // 色板小方塊
  Dr.swatch = function (pg, x, y, w, h, code) {
    const im = imgs[code], g = pg.g, k = pg.k;
    if (im) { const sw = Math.min(im.width * 0.5, im.height * w / h), sh = sw * h / w; g.drawImage(im, 0, 0, sw, sh, x * k, y * k, w * k, h * k); }
    else { g.fillStyle = matOf(code).hex || '#ccc'; g.fillRect(x * k, y * k, w * k, h * k); }
    pg.rect(x, y, w, h, { w: 0.15, color: '#8a8f96' });
  };
  // 材質圖例：items = [[部位, 色號], ...]
  Dr.legend = function (pg, x, y, items, o = {}) {
    const rowH = o.rowH || 6.2, sw = o.sw || 9;
    items.forEach(([label, code], i) => {
      const yy = y + i * rowH;
      Dr.swatch(pg, x, yy, sw, rowH - 1.4, code);
      pg.text(x + sw + 2, yy + 2.7, label, { size: 6, color: '#69727d' });
      pg.text(x + sw + 2, yy + 5.2, Dr.matName(code), { size: 6.8, bold: true, maxW: o.maxW || 60 });
    });
    return y + items.length * rowH;
  };
  Dr.cabParts = function (cab) {
    if (cab.kind === 'desk') return [['桌面', cab.topColor]];
    if (cab.kind === 'filler') return [['補板', cab.bodyColor]];
    if (cab.kind === 'appl') return (D.byCode[cab.code] || {}).finish === 'panel' ? [['嵌門板', cab.doorColor]] : [];
    const hasDoor = cab.fronts && cab.fronts.some(r => !M().OPEN_ROW(r.t));
    const it = [['櫃身', cab.bodyColor]];
    if (hasDoor) it.push(['門片', cab.doorColor]);
    if (cab.top && cab.top !== 'none') it.push(['桌面', cab.topColor || cab.doorColor]);
    if (cab.kick && !cab.hanging && cab.kind !== 'tri') it.push(['踢腳板', cab.kickColor || cab.bodyColor]);
    return it;
  };
  // 文字加白底（貼圖上可讀）
  Dr.tag = function (pg, x, y, text, o = {}) {
    pg.font(o.size || 6, o.bold);
    const w = pg.g.measureText(text).width / pg.k + 2, h = (o.size || 6) * 0.3528 + 1.6;
    pg.g.fillStyle = 'rgba(255,255,255,0.88)';
    pg.g.fillRect((x - w / 2) * pg.k, (y - h / 2) * pg.k, w * pg.k, h * pg.k);
    pg.text(x, y + 0.1, text, { ...o, align: 'center', base: 'middle' });
  };

  // 多行標籤：依可用寬度 maxW(mm) 等比縮字（最小 60%），anchor 為 center／top（往下排）／bottom（往上排）
  Dr.tagLines = function (pg, x, y, lines, maxW, anchor = 'center') {
    lines = lines.filter(l => l && l.t);
    if (!lines.length) return;
    const wOf = l => { pg.font(l.size, l.bold); return pg.g.measureText(l.t).width / pg.k + 2; };
    const f = Math.max(0.6, Math.min(1, maxW / Math.max(...lines.map(wOf))));
    const hs = lines.map(l => l.size * f * 0.3528 + 1.5);
    const tot = hs.reduce((a, b) => a + b, 0);
    let cy = anchor === 'top' ? y : anchor === 'bottom' ? y - tot : y - tot / 2;
    lines.forEach((l, i) => { Dr.tag(pg, x, cy + hs[i] / 2, l.t, { ...l, size: l.size * f }); cy += hs[i]; });
  };
  /* 引線說明（比照菩語 CAD 立面）：notes = [{ x, y（圓點位置）, lines:[字串…] }]，文字排在 yTop 往下的幾列（rows 列），
     灰字、細引線；同一列放不下就換列，靠右邊界放不下改放引線左側 */
  Dr.leaderNotes = function (pg, notes, yTop, rows, xMax, size = 7) {
    const col = '#6b7280', lh = size * 0.3528 + 0.9, ends = Array.from({ length: rows }, () => -Infinity);
    const rowH = n => n * lh + 1.2, maxLines = Math.max(1, ...notes.map(n => n.lines.length));
    // 內容相同的說明（例如連續幾座同型號的櫃子）合併成一則：文字只寫一次，各自的引線用一條橫線串起來
    const groups = new Map();
    notes.forEach(n => { const k = n.lines.join('|'); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(n); });
    [...groups.values()].map(g => g.sort((a, b) => a.x - b.x)).sort((a, b) => a[0].x - b[0].x).forEach(grp => {
      const n = grp[0], xEnd = grp[grp.length - 1].x;
      pg.font(size);
      const tw = Math.max(...n.lines.map(t => pg.g.measureText(t).width / pg.k));
      let r = ends.findIndex(e => e < n.x - 1); if (r < 0) r = ends.indexOf(Math.min(...ends));
      const left = n.x + 2 + tw > xMax, ty = yTop + r * rowH(maxLines);
      ends[r] = left ? Math.max(xEnd + 1, n.x) : (grp.length > 1 ? xEnd : n.x) + 2.5 + tw;
      grp.slice(1).forEach(m => { pg.line(m.x, m.y, m.x, ty + lh * 0.5, 0.1, col); pg.g.fillStyle = '#000000'; pg.g.beginPath(); pg.g.arc(m.x * pg.k, m.y * pg.k, 0.35 * pg.k, 0, Math.PI * 2); pg.g.fill(); });
      if (grp.length > 1) pg.line(n.x, ty + lh * 0.5, xEnd, ty + lh * 0.5, 0.1, col);
      const tx0 = grp.length > 1 && !left ? xEnd : n.x;   // 合併時文字接在橫線尾端
      pg.line(n.x, n.y, n.x, ty + lh * 0.5, 0.1, col);
      n.lines.forEach((t, j) => {
        const yy = ty + lh * (j + 0.5);
        pg.line(tx0, yy, tx0 + (left ? -1.4 : 1.4), yy, 0.1, col);
        if (j > 0 && tx0 !== n.x) pg.line(tx0, ty + lh * 0.5, tx0, yy, 0.1, col);
        pg.text(tx0 + (left ? -2 : 2), yy, t, { size, color: col, align: left ? 'right' : 'left', base: 'middle' });
      });
      pg.g.fillStyle = '#000000'; pg.g.beginPath(); pg.g.arc(n.x * pg.k, n.y * pg.k, 0.35 * pg.k, 0, Math.PI * 2); pg.g.fill();
    });
  };
  /* 平面圖櫃體以小編號圈標示（圖面乾淨、不壓長字串），完整尺寸／門型／色號集中到圖旁的「櫃體明細表」。
     相同規格（同品名＋同色號）的櫃體共用同一編號；回傳明細表資料給呼叫端畫表。 */
  Dr.cabColorStr = function (c) {
    if (c.kind === 'appl') return (D.byCode[c.code] || {}).finish === 'panel' ? (c.doorColor || '—') : '—';
    if (c.kind === 'desk') return c.topColor || '';
    const hasDoor = (c.fronts || []).some(r => !M().OPEN_ROW(r.t));
    return `${c.bodyColor}${hasDoor && c.doorColor && c.doorColor !== c.bodyColor ? '/' + c.doorColor : ''}`;
  };
  Dr.cabTagMark = function (pg, x, y, no, hanging) {
    const g = pg.g, k = pg.k, r = 2.4;
    g.save();
    g.beginPath(); g.arc(x * k, y * k, r * k, 0, Math.PI * 2);
    g.fillStyle = '#ffffff'; g.fill();
    g.lineWidth = 0.25 * k; g.strokeStyle = hanging ? Dr.PEN.mid : '#1f2328';
    if (hanging) g.setLineDash([1.2 * k, 0.8 * k]);
    g.stroke(); g.setLineDash([]); g.restore();
    pg.text(x, y + 0.1, String(no), { size: 6, bold: true, color: hanging ? Dr.PEN.mid : '#1f2328', align: 'center', base: 'middle' });
  };
  /* 櫃體編號對照（cab.id → 平面圖上的編號）：和 planCabTags 同一套算法，給建造動畫等地方顯示「編號 N」用；不列入明細表的櫃體沒有編號 */
  Dr.cabNumbers = function (cabs) {
    const map = new Map(), out = new Map(); let no = 0;
    const lay = c => c.hanging ? 3 : c.kind === 'appl' ? 2 : c.kind === 'desk' ? 1 : 0;   // 和 Dr.plan 同一個順序：地櫃 → 桌面 → 設備 → 吊櫃
    cabs.filter(c => !c.noSched).sort((a, b) => lay(a) - lay(b)).forEach(c => { const key = M().cabName(c) + '|' + Dr.cabColorStr(c); if (!map.has(key)) map.set(key, ++no); out.set(c.id, map.get(key)); });
    return out;
  };
  Dr.planCabTags = function (pg, cabs, P) {
    const map = new Map(); let no = 0;
    cabs.forEach(c => {
      const key = M().cabName(c) + '|' + Dr.cabColorStr(c);
      if (!map.has(key)) map.set(key, { no: ++no, sample: c, count: 0 });
      const v = map.get(key); v.count++;
      const wp = Dr.cabWorldPoly(c);
      const ctr = wp.reduce((a, p) => [a[0] + p[0] / wp.length, a[1] + p[1] / wp.length], [0, 0]);
      const C = P(...ctr);
      Dr.cabTagMark(pg, C[0], C[1] + (c.hanging ? 4 : 0), v.no, c.hanging);   // 吊櫃編號略往下，避開下方地櫃編號
    });
    /* 明細表的高度印「總高」：落地櫃含踢腳（櫃身 2300＋踢腳 100 → H2400），不是只印櫃身 */
    const nameOf = c => { const n = M().cabName(c); return (!c.hanging && c.kick && c.kind !== 'appl' && c.y > 0 && c.y <= 100) ? n.replace(/H\d+/, 'H' + Math.round(c.y + c.h)) : n; };
    return [...map.values()].map(v => ({ no: v.no, name: nameOf(v.sample), color: Dr.cabColorStr(v.sample), count: v.count, hanging: v.sample.hanging }));
  };
  /* 立面索引符號（畫在平面圖上）：圓圈上半是立面編號、下半是那張立面圖的圖號，黑色三角指向觀看的牆面。
     c＝圓心（紙面 mm），dir＝指向牆面的單位向量 */
  Dr.elevMark = function (pg, c, dir, no, sheet) {
    const g = pg.g, k = pg.k, r = 3.6, px = -dir[1], py = dir[0];
    g.save(); g.setLineDash([]);
    g.fillStyle = '#000000'; g.beginPath();
    g.moveTo((c[0] + dir[0] * (r + 2.4)) * k, (c[1] + dir[1] * (r + 2.4)) * k);
    g.lineTo((c[0] + px * r * 1.05) * k, (c[1] + py * r * 1.05) * k);
    g.lineTo((c[0] - px * r * 1.05) * k, (c[1] - py * r * 1.05) * k);
    g.closePath(); g.fill();
    g.beginPath(); g.arc(c[0] * k, c[1] * k, r * k, 0, Math.PI * 2); g.fillStyle = '#ffffff'; g.fill(); g.strokeStyle = '#000000'; g.lineWidth = 0.2 * k; g.stroke();
    g.restore();
    pg.line(c[0] - r, c[1], c[0] + r, c[1], 0.15, '#000000');
    pg.text(c[0], c[1] - r * 0.42, String(no), { size: 7, bold: true, color: '#000000', align: 'center', base: 'middle' });
    pg.text(c[0], c[1] + r * 0.45, String(sheet), { size: 4.2, color: '#000000', align: 'center', base: 'middle' });
  };
  // 櫃名拆兩行：W…D…H… ／ 門片-S/M
  Dr.nameLines = function (name) {
    const m = /^(W\d+D\d+H\d+)-(.+)$/.exec(name);
    return m ? [m[1], m[2]] : [name];
  };

  /* ---------- 頁面 ---------- */
  // A4：portrait 210x297 / landscape 297x210；px 每 mm
  Dr.Page = function (orient = 'landscape', dpi = 200, size = 'a4') {
    const [L0, S0] = size === 'a3' ? [420, 297] : [297, 210];
    const wmm = orient === 'landscape' ? L0 : S0, hmm = orient === 'landscape' ? S0 : L0;
    const k = Math.min(dpi / 25.4, Math.sqrt(16e6 / (wmm * hmm)));   // iPad Safari 畫布上限約 1677 萬像素：A3 300dpi 會超過，自動降到約 290dpi
    const c = document.createElement('canvas');
    c.width = Math.round(wmm * k); c.height = Math.round(hmm * k);
    const g = c.getContext('2d');
    g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
    g.lineCap = 'round'; g.lineJoin = 'round';
    // 線寬比照施工圖：所有設定的線寬 ×0.42，最細 0.07mm（主線 0.3→約 0.13mm、外框 0.5→約 0.2mm），輕重改用深淺表現
    const lwd = Object.getOwnPropertyDescriptor(CanvasRenderingContext2D.prototype, 'lineWidth');
    Object.defineProperty(g, 'lineWidth', { get() { return lwd.get.call(this); }, set(v) { lwd.set.call(this, Math.max(v * Dr.PEN.scale, Dr.PEN.min * k)); } });
    const pg = { canvas: c, g, k, wmm, hmm, orient, size };
    pg.mm = v => v * k;
    pg.font = (size, bold) => { g.font = `${bold ? '700 ' : ''}${size * k * 0.3528}px ${FONT}`; };
    pg.text = (x, y, s, o = {}) => {
      pg.font(o.size || 9, o.bold);
      g.fillStyle = o.color || '#1f2328';
      g.textAlign = o.align || 'left'; g.textBaseline = o.base || 'alphabetic';
      if (o.maxW) { let t = String(s); while (t.length > 1 && g.measureText(t).width > o.maxW * k) t = t.slice(0, -1); s = t === String(s) ? s : t.slice(0, -1) + '…'; }
      g.fillText(s, x * k, y * k);
    };
    pg.line = (x1, y1, x2, y2, w = 0.25, color = '#1f2328', dash) => {
      g.strokeStyle = color; g.lineWidth = w * k; g.setLineDash(dash ? dash.map(v => v * k) : []);
      g.beginPath(); g.moveTo(x1 * k, y1 * k); g.lineTo(x2 * k, y2 * k); g.stroke(); g.setLineDash([]);
    };
    pg.rect = (x, y, w, h, o = {}) => {
      if (o.fill) { g.fillStyle = o.fill; g.fillRect(x * k, y * k, w * k, h * k); }
      if (o.stroke !== false) { g.strokeStyle = o.color || '#1f2328'; g.lineWidth = (o.w || 0.25) * k; g.setLineDash(o.dash ? o.dash.map(v => v * k) : []); g.strokeRect(x * k, y * k, w * k, h * k); g.setLineDash([]); }
    };
    pg.image = (url, x, y, w, h) => new Promise(res => { const im = new Image(); im.onload = () => { g.drawImage(im, x * k, y * k, w * k, h * k); res(); }; im.onerror = res; im.src = url; });
    return pg;
  };

  // 筆：線寬縮放與深淺（比照事務所施工圖：細黑線為主、牆體灰填、次要物件灰線）
  Dr.PEN = { scale: 0.42, min: 0.07, ink: '#000000', mid: '#404040', grey: '#8c8c8c', light: '#bdbdbd', wall: '#8c8c8c', wallLock: '#5c5c5c', gold: '#bd9c6e' };
  // 圖框 + 標題欄：比照事務所現行圖框（A3 實測尺寸，A4 等比縮小）
  // 由左至右：Logo 框｜公司名＋電話 Email｜案名/案號｜圖名/圖號｜設計/繪圖｜比例/單位｜提交日/修正日｜簽名/核准｜修正內容｜附註 a~d
  Dr.FIRM = { name: '菩語國際設計', en: 'Purely interior design', tel: '03-335-8080', email: 'vivian66323@yahoo.com.tw' };
  Dr.frame = function (pg, title, info) {
    const { wmm, hmm } = pg, P = Dr.PEN, u = wmm / 420;   // u：以 A3 為基準的縮放
    const L = 7.8 * u, T = 7 * u, Rr = wmm - 7.6 * u, B = hmm - 7 * u, tbH = 21.9 * u, y0 = B - tbH;
    const X = v => L + (v - 7.8) * u;                     // A3 實測 x（mm）→ 本頁
    const txt = (x, y, t, size, o = {}) => pg.text(x, y, t, { size: size * u, color: o.color || '#000', maxW: o.maxW, align: o.align });
    pg.rect(L, T, Rr - L, B - T, { w: 0.6, color: P.ink });
    pg.rect(L, y0, Rr - L, tbH, { w: 0.6, color: P.ink, fill: '#fff' });
    // Logo 框與公司資料
    const firm = { ...Dr.FIRM, ...(info.firm || {}) };
    const lb = { x: X(10.9), y: y0 + 0.9 * u, w: 33.2 * u, h: tbH - 1.8 * u };
    pg.rect(lb.x, lb.y, lb.w, lb.h, { w: 0.25, color: P.ink });
    if (imgs.__logo) { const im = imgs.__logo, r = Math.min((lb.w - 3 * u) / im.width, (lb.h - 3 * u) / im.height), w = im.width * r, h = im.height * r; pg.g.drawImage(im, (lb.x + (lb.w - w) / 2) * pg.k, (lb.y + (lb.h - h) / 2) * pg.k, w * pg.k, h * pg.k); }
    const cx = X(47.9), cmax = X(93.8) - cx - 1;
    txt(cx, y0 + 7.7 * u, info.org || firm.name, 16, { maxW: cmax });
    txt(cx, y0 + 12.8 * u, firm.en, 12.5, { maxW: cmax });
    if (firm.tel) txt(cx, y0 + 15.9 * u, '電話 : ' + firm.tel, 6.2, { maxW: cmax });
    if (firm.email) txt(cx, y0 + 18.6 * u, 'Email : ' + firm.email, 6.2, { maxW: cmax });
    // 欄位格線
    const cols = [93.8, 128.8, 163.7, 183.5, 203.6, 233.6, 253.7, 350.0].map(X), h2 = tbH / 2;
    cols.forEach(x => pg.line(x, y0, x, B, 0.3, P.ink));
    pg.line(cols[0], y0 + h2, cols[6], y0 + h2, 0.3, P.ink);
    const no = 'ID-' + String(info.page || 1).padStart(2, '0');
    const cell = (ci, row, zh, en, val, vs = 9.5) => {
      const x = cols[ci] + 0.6 * u, y = y0 + row * h2, w = cols[ci + 1] - cols[ci] - 1.2 * u;
      txt(x, y + 2.4 * u, zh + '  ' + en, 5.6, { maxW: w });
      if (val) txt(x, y + 7.9 * u, val, vs, { maxW: w });
    };
    const sc = info.scale && info.scale !== '—' ? `${pg.size.toUpperCase()}=${String(info.scale).replace('1:', '1/')}` : '';
    cell(0, 0, '案名', 'PROJECT', [info.project, info.client].filter(Boolean).join(' ')); cell(0, 1, '案號', 'PROJECT NO', info.projectNo || '');
    cell(1, 0, '圖名', 'DRAWING TITLE', title, 9); cell(1, 1, '圖號', 'DRAWING NO', `${no}${info.pages > 1 ? `（${info.page}/${info.pages}）` : ''}`);
    cell(2, 0, '設計', 'DESIGNED', info.designer || ''); cell(2, 1, '繪圖', 'DRAWN', info.drawn || info.designer || '');
    cell(3, 0, '比例', 'SCALE', sc); cell(3, 1, '單位', 'UNIT', '公分 ( cm )', 9.5);
    cell(4, 0, '提交日', 'DRAWN DATE', info.date || ''); cell(4, 1, '修正日', 'REVISIONS DATE', info.rev || '');
    cell(5, 0, '簽名', 'SIGN', ''); cell(5, 1, '核准', 'APPROVED BY', '');
    txt(cols[6] + 0.6 * u, y0 + 2.4 * u, '修正內容  DESCRIPTION', 5.6);
    ['a.本圖面均有著作權權利', 'b.圖面標註尺寸僅供參考施做均以現場放樣檢討之.', 'c.圖面標註尺寸,材料及文字敘述因版本不同之差異,', '   均以出圖章簽認日期之最後日期為依據 .', 'd.電腦圖檔除由合約訂定外 均不得以任何方式外流.']
      .forEach((t, i) => txt(cols[7] + 1.2 * u, y0 + (4.2 + i * 4.1) * u, t, 6.6, { maxW: Rr - cols[7] - 1.5 * u }));
    // 圖名泡泡（有比例時＝第二次呼叫，畫在圖面區下方中央）
    const box = { x0: L + 4 * u, y0: T + 4 * u, x1: Rr - 4 * u, y1: y0 - 12 * u };
    if (info.scale && info.scale !== '—') Dr.caption(pg, wmm / 2, y0 - 8 * u, info.no || 1, no, title, info.scale, u);
    return box;
  };
  // 圖名泡泡：圓圈內上為序號、下為圖號，右側圖名加底線，下方 S=1/xx
  Dr.caption = function (pg, cx, cy, n, no, title, scale, u = 1) {
    const g = pg.g, k = pg.k, z = u * 1.25;   // A3 上放大一些，比照事務所圖面
    pg.font(8.5 * z); const tw = g.measureText(title).width / k;
    const r = 3.2 * z, x = cx - (tw + 3 * r) / 2;
    g.strokeStyle = '#000'; g.lineWidth = 0.3 * k; g.beginPath(); g.arc((x + r) * k, cy * k, r * k, 0, Math.PI * 2); g.stroke();
    pg.line(x, cy, x + 2 * r, cy, 0.2, '#000');
    pg.text(x + r, cy - 0.6 * z, String(n), { size: 6.5 * z, align: 'center', color: '#000' });
    pg.text(x + r, cy + 2.4 * z, no, { size: 3.6 * z, align: 'center', color: '#000' });
    pg.text(x + 2 * r + 1.6 * z, cy - 0.7 * z, title, { size: 8.5 * z, color: '#000' });
    pg.line(x + 2 * r, cy, x + 2 * r + tw + 4 * z, cy, 0.3, '#000');
    pg.text(x + 2 * r + tw + 4 * z, cy + 3.4 * z, 'S=' + String(scale).replace('1:', '1/'), { size: 7 * z, align: 'right', color: '#000' });
  };

  // 出圖標註單位：公分（內部尺寸仍是 mm，這裡換算；去掉多餘的 .0）
  Dr.cm = v => { const r = Math.round(v) / 10; return String(Number.isInteger(r) ? r : r.toFixed(1)); };
  // 尺寸標註（x,y 為 mm 紙面座標；text 為純數字時視為 mm，標註成公分）
  Dr.dim = function (pg, x1, y1, x2, y2, text, off = 6, o = {}) {
    if (/^-?\d+(\.\d+)?$/.test(String(text))) text = Dr.cm(+text);
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy); if (L < 0.3) return;
    const nx = -dy / L * off, ny = dx / L * off;
    const a1 = [x1 + nx, y1 + ny], a2 = [x2 + nx, y2 + ny];
    const col = o.color || '#000000';
    pg.line(x1 + nx * 0.15, y1 + ny * 0.15, a1[0] + nx / Math.abs(off) * 1.2, a1[1] + ny / Math.abs(off) * 1.2, 0.13, col);
    pg.line(x2 + nx * 0.15, y2 + ny * 0.15, a2[0] + nx / Math.abs(off) * 1.2, a2[1] + ny / Math.abs(off) * 1.2, 0.13, col);
    pg.line(a1[0], a1[1], a2[0], a2[1], 0.15, col);
    const t = 1.1, ux = dx / L, uy = dy / L;
    [a1, a2].forEach(a => pg.line(a[0] - (ux + uy) * t / 1.4, a[1] - (uy - ux) * t / 1.4, a[0] + (ux + uy) * t / 1.4, a[1] + (uy - ux) * t / 1.4, 0.3, col));
    const g = pg.g, k = pg.k;
    g.save();
    g.translate((a1[0] + a2[0]) / 2 * k, (a1[1] + a2[1]) / 2 * k);
    let ang = Math.atan2(dy, dx); if (ang > Math.PI / 2 + 0.01 || ang < -Math.PI / 2 - 0.01) ang += Math.PI;
    g.rotate(ang);
    pg.font(o.size || 7.5);
    g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'bottom';
    g.fillText(text, 0, -0.6 * k);
    g.restore();
  };

  // 剖面斜線（45°，灰細線＋黑外框）
  Dr.hatch = function (pg, x, y, w, h, gap = 1.1) {
    const g = pg.g, k = pg.k;
    g.save(); g.beginPath(); g.rect(x * k, y * k, w * k, h * k); g.clip();
    for (let t = -h; t < w; t += gap) pg.line(x + t, y + h, x + t + h, y, 0.12, Dr.PEN.grey);
    g.restore();
    pg.rect(x, y, w, h, { w: 0.45, color: Dr.PEN.ink });
  };
  const niceScales = [5, 10, 15, 20, 25, 30, 40, 50, 75, 100, 150, 200, 250, 300];
  Dr.fitScale = function (realW, realH, boxW, boxH) {
    const need = Math.max(realW / boxW, realH / boxH);
    return niceScales.find(s => s >= need) || Math.ceil(need / 50) * 50;
  };


  /* ---------- 廚房設備 ---------- */
  const APPL_FILL = { steel: '#c9cdd1', glass: '#2b2f33', white: '#f3f3f1' };
  Dr.applFill = (pg, cab, s) => { const it = D.byCode[cab.code] || {}; return it.finish === 'panel' ? Dr.fill(pg, cab.doorColor, s, true) : APPL_FILL[it.finish] || '#c9cdd1'; };
  /* 床的平面畫法（軟裝版）：圓角床墊、鼓鼓的枕頭、抱枕、掀一角的棉被、床尾披毯。床頭在局部 z = -d/2。map 把局部座標(mm)換成紙面座標(mm) */
  Dr.BED_AT = { bed: 1, daybed: 1, kidsbed: 1, cot: 1 };
  Dr.bedSoft = function (pg, cab, map) {
    const g = pg.g, k = pg.k, w = cab.w, d = cab.d, hw = w / 2, z0 = -d / 2, z1 = d / 2;
    if (w < 500 || d < 900) return false;
    const m = (x, z) => { const q = map(x, z); return [q[0] * k, q[1] * k]; };
    const M_ = (x, z) => { const q = m(x, z); g.moveTo(q[0], q[1]); }, L_ = (x, z) => { const q = m(x, z); g.lineTo(q[0], q[1]); };
    const Q_ = (cx, cz, x, z) => { const c = m(cx, cz), q = m(x, z); g.quadraticCurveTo(c[0], c[1], q[0], q[1]); };
    const C_ = (ax, az, bx, bz, x, z) => { const a = m(ax, az), b = m(bx, bz), q = m(x, z); g.bezierCurveTo(a[0], a[1], b[0], b[1], q[0], q[1]); };
    const rr = (xa, za, xb, zb, r) => { g.beginPath(); M_(xa + r, za); L_(xb - r, za); Q_(xb, za, xb, za + r); L_(xb, zb - r); Q_(xb, zb, xb - r, zb); L_(xa + r, zb); Q_(xa, zb, xa, zb - r); L_(xa, za + r); Q_(xa, za, xa + r, za); g.closePath(); };
    // 枕頭／抱枕：四邊往外鼓、四角收尖一點，看起來是軟的
    const puff = (cx, cz, pw, pd, b) => { const a = cx - pw / 2, e = cx + pw / 2, f = cz - pd / 2, h = cz + pd / 2; g.beginPath(); M_(a, f); Q_(cx, f - b, e, f); Q_(e + b, cz, e, h); Q_(cx, h + b, a, h); Q_(a - b, cz, a, f); g.closePath(); };
    const ink = '#000000', thin = 0.1 * k, bold = 0.2 * k, fs = () => { g.fillStyle = '#ffffff'; g.fill(); }, st = lw => { g.lineWidth = lw; g.strokeStyle = ink; g.stroke(); };
    g.save(); g.setLineDash([]); g.lineJoin = 'round'; g.lineCap = 'round';
    const hb = Math.min(60, d * 0.04), mz = z0 + hb;
    rr(-hw, z0, hw, mz, 8); fs(); st(bold);                                   // 床頭板
    rr(-hw + 15, mz, hw - 15, z1, Math.min(90, w * 0.08)); fs(); st(bold);     // 床墊（圓角）
    // 棉被：上緣微微起伏，右上掀一角
    const dz = mz + d * 0.3, e = hw - 15, r = Math.min(90, w * 0.08), fold = Math.min(380, w * 0.24);
    g.beginPath(); M_(-e, dz + 20); C_(-e * 0.5, dz - 25, -e * 0.1, dz + 30, e - fold, dz); L_(e, dz + fold); L_(e, z1 - r); Q_(e, z1, e - r, z1); L_(-e + r, z1); Q_(-e, z1, -e, z1 - r); g.closePath(); fs(); st(thin);
    g.beginPath(); M_(e - fold, dz); C_(e - fold * 0.75, dz + fold * 0.55, e - fold * 0.45, dz + fold * 0.8, e, dz + fold); L_(e - fold * 0.12, dz + fold * 0.1); g.closePath(); fs(); st(thin);   // 掀起來的被角
    // 棉被上的兩道軟皺摺
    g.beginPath(); M_(-e * 0.55, dz + d * 0.12); C_(-e * 0.5, dz + d * 0.22, -e * 0.62, dz + d * 0.3, -e * 0.5, dz + d * 0.4);
    M_(e * 0.15, dz + d * 0.16); C_(e * 0.22, dz + d * 0.24, e * 0.08, dz + d * 0.3, e * 0.18, dz + d * 0.38); g.lineWidth = thin * 0.8; g.strokeStyle = '#8a8f96'; g.stroke();
    // 床尾披毯：斜斜披過去，兩側垂到床外一點
    const tz = z1 - d * 0.2, tw = d * 0.11;
    g.beginPath(); M_(-hw - 20, tz + 30); C_(-hw * 0.4, tz - 20, hw * 0.3, tz + 35, hw + 20, tz - 10); L_(hw + 20, tz - 10 + tw); C_(hw * 0.3, tz + 35 + tw, -hw * 0.4, tz - 20 + tw, -hw - 20, tz + 30 + tw); g.closePath(); fs(); st(thin);
    g.beginPath(); for (let i = 1; i <= 3; i++) { const o = tw * i / 4; M_(-hw - 20, tz + 30 + o); C_(-hw * 0.4, tz - 20 + o, hw * 0.3, tz + 35 + o, hw + 20, tz - 10 + o); } g.lineWidth = thin * 0.7; g.strokeStyle = '#9aa0a6'; g.stroke();
    // 枕頭（雙人床兩顆）＋前面一顆小抱枕
    const two = w > 1200, pw = Math.min(680, two ? (w - 160) / 2 : w - 160), pd = Math.min(420, d * 0.2), pz = mz + 50 + pd / 2;
    (two ? [-1, 1] : [0]).forEach(s => { puff(s * (pw / 2 + 25), pz, pw, pd, 22); fs(); st(thin); });
    const cw = Math.min(400, w * 0.24);
    (two ? [-0.32, 0.3] : [0.1]).forEach((s, i) => { puff(s * w / 2, pz + pd * 0.42 + (i ? 15 : 0), cw, cw * 0.72, 16); fs(); st(thin); });
    g.restore();
    return true;
  };
  /* 沙發／單椅／沙發床的平面畫法（軟裝版）：圓角外形、靠背、扶手、一塊塊座墊、抱枕、扶手上披毯。靠背在局部 z = -d/2。L 型（有貴妃椅）先不套用 */
  Dr.SOFA_AT = { sofa: 1, armchair: 1, sofabed: 1 };
  Dr.sofaSoft = function (pg, cab, map) {
    const g = pg.g, k = pg.k, w = cab.w, d = cab.d, hw = w / 2, z0 = -d / 2, z1 = d / 2;
    const nm = cab.name || (D.byCode[cab.code] || {}).name || '';
    if (w < 500 || d < 500 || (/L 型|L型|轉角|躺椅|U型/i.test(nm) && d >= 1200)) return false;
    const m = (x, z) => { const q = map(x, z); return [q[0] * k, q[1] * k]; };
    const M_ = (x, z) => { const q = m(x, z); g.moveTo(q[0], q[1]); }, L_ = (x, z) => { const q = m(x, z); g.lineTo(q[0], q[1]); };
    const Q_ = (cx, cz, x, z) => { const c = m(cx, cz), q = m(x, z); g.quadraticCurveTo(c[0], c[1], q[0], q[1]); };
    const C_ = (ax, az, bx, bz, x, z) => { const a = m(ax, az), b = m(bx, bz), q = m(x, z); g.bezierCurveTo(a[0], a[1], b[0], b[1], q[0], q[1]); };
    const rr = (xa, za, xb, zb, r) => { r = Math.min(r, (xb - xa) / 2, (zb - za) / 2); g.beginPath(); M_(xa + r, za); L_(xb - r, za); Q_(xb, za, xb, za + r); L_(xb, zb - r); Q_(xb, zb, xb - r, zb); L_(xa + r, zb); Q_(xa, zb, xa, zb - r); L_(xa, za + r); Q_(xa, za, xa + r, za); g.closePath(); };
    // 抱枕：鼓起來的方形，可以歪一點（ang 弧度）
    const puff = (cx, cz, pw, pd, b, ang) => { const cs = Math.cos(ang || 0), sn = Math.sin(ang || 0), R = (x, z) => [cx + x * cs - z * sn, cz + x * sn + z * cs], a = pw / 2, h = pd / 2;
      const pt = [R(-a, -h), R(0, -h - b), R(a, -h), R(a + b, 0), R(a, h), R(0, h + b), R(-a, h), R(-a - b, 0)];
      g.beginPath(); M_(...pt[0]); Q_(...pt[1], ...pt[2]); Q_(...pt[3], ...pt[4]); Q_(...pt[5], ...pt[6]); Q_(...pt[7], ...pt[0]); g.closePath(); };
    const thin = 0.1 * k, bold = 0.2 * k, fs = () => { g.fillStyle = '#ffffff'; g.fill(); }, st = (lw, c) => { g.lineWidth = lw; g.strokeStyle = c || '#000000'; g.stroke(); };
    g.save(); g.setLineDash([]); g.lineJoin = 'round'; g.lineCap = 'round';
    const armW = Math.min(180, w * 0.1), backD = Math.min(250, d * 0.28), sx0 = -hw + armW, sx1 = hw - armW, sz0 = z0 + backD, sw = sx1 - sx0;
    rr(-hw, z0, hw, z1, 70); fs(); st(bold);                                              // 外形
    rr(-hw + armW * 0.4, z0 + 12, hw - armW * 0.4, sz0 + 20, 60); fs(); st(thin);        // 靠背
    const n = sw > 2000 ? 3 : sw > 1150 ? 2 : 1, cw = sw / n;
    for (let i = 0; i < n; i++) {                                                         // 座墊：前緣微微鼓出
      const a = sx0 + cw * i + 6, b = sx0 + cw * (i + 1) - 6, f = z1 - 14, r = 45;
      g.beginPath(); M_(a + r, sz0); L_(b - r, sz0); Q_(b, sz0, b, sz0 + r); L_(b, f - r); Q_(b, f, b - r, f); Q_((a + b) / 2, f + 16, a + r, f); Q_(a, f, a, f - r); L_(a, sz0 + r); Q_(a, sz0, a + r, sz0); g.closePath(); fs(); st(thin);
    }
    [-1, 1].forEach(s => { const xa = s < 0 ? -hw : hw - armW; rr(xa, z0 + backD * 0.35, xa + armW, z1 - 18, 55); fs(); st(thin); });   // 扶手
    const ps = Math.min(420, cw * 0.55, (d - backD) * 0.6), pz = sz0 + ps * 0.42;
    if (n >= 2) {
      // 披毯：搭在右扶手上，垂到座墊
      const bx = sx1 - cw * 0.42, bz = sz0 + (z1 - sz0) * 0.38, bw = (z1 - sz0) * 0.34;
      g.beginPath(); M_(bx, bz + 20); C_(bx + cw * 0.15, bz - 25, hw - armW * 0.6, bz + 25, hw + 25, bz - 5); L_(hw + 25, bz - 5 + bw); C_(hw - armW * 0.6, bz + 25 + bw, bx + cw * 0.15, bz - 25 + bw, bx, bz + 20 + bw); g.closePath(); fs(); st(thin);
      g.beginPath(); for (let i = 1; i <= 3; i++) { const o = bw * i / 4; M_(bx, bz + 20 + o); C_(bx + cw * 0.15, bz - 25 + o, hw - armW * 0.6, bz + 25 + o, hw + 25, bz - 5 + o); } st(thin * 0.7, '#9aa0a6');
      puff(sx0 + ps * 0.62, pz, ps, ps, 18, -0.16); fs(); st(thin);                       // 左邊兩顆抱枕（一大一小、疊著）
      puff(sx0 + ps * 1.25, pz + ps * 0.12, ps * 0.78, ps * 0.78, 14, 0.2); fs(); st(thin);
      puff(sx1 - ps * 0.6, pz - ps * 0.02, ps * 0.9, ps * 0.9, 16, 0.12); fs(); st(thin);   // 右邊一顆
    } else { puff(sx0 + sw * 0.36, pz, ps, ps, 16, -0.18); fs(); st(thin); }                 // 單椅：一顆抱枕
    g.restore();
    return true;
  };
  // 家具／設備線稿（Model.outline2D 的投影結果）：先鋪白底再描可見線；map 把局部座標(mm)換成紙面座標(mm)。畫成功回傳 true
  Dr.outline = function (pg, cab, view, map, w, clip, color, ghost) {
    const o = M().outline2D ? M().outline2D(cab, view) : null;
    if (!o) return false;
    const g = pg.g, k = pg.k;
    g.save(); g.setLineDash([]); g.lineJoin = 'round'; g.lineCap = 'round';
    if (clip) { g.beginPath(); g.rect(clip[0] * k, clip[1] * k, clip[2] * k, clip[3] * k); g.clip(); }
    if (ghost) {   // 淡虛線：只描外輪廓，不鋪底
      g.strokeStyle = '#9aa0a6'; g.lineWidth = 0.1 * k; g.setLineDash([1.4 * k, 1 * k]);
      g.beginPath();
      o.segs.forEach(sg => { if (!sg[4]) return; const a = map(sg[0], sg[1]), b = map(sg[2], sg[3]); g.moveTo(a[0] * k, a[1] * k); g.lineTo(b[0] * k, b[1] * k); });
      g.stroke(); g.restore();
      return true;
    }
    g.fillStyle = '#ffffff';
    o.polys.forEach(h => { g.beginPath(); h.forEach((p, i) => { const q = map(p[0], p[1]); i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k); }); g.closePath(); g.fill(); });
    // 線寬比照菩語 CAD 出圖（大吾疆寶琚案 PDF）：細線 0.1mm 為主、外輪廓 0.2mm，一律黑色實線
    g.strokeStyle = color || '#000000';
    [0, 1].forEach(sil => {
      g.lineWidth = (w || 0.1) * (sil ? 2 : 1) * k;
      g.beginPath();
      o.segs.forEach(sg => { if ((sg[4] ? 1 : 0) !== sil) return; const a = map(sg[0], sg[1]), b = map(sg[2], sg[3]); g.moveTo(a[0] * k, a[1] * k); g.lineTo(b[0] * k, b[1] * k); });
      g.stroke();
    });
    g.restore();
    return true;
  };
  Dr.applFront = function (pg, cab, x, y, s) {
    const f = v => v / s, it = D.byCode[cab.code] || {};
    if (Dr.outline(pg, cab, 'front', (X, Y) => [x + f(X + cab.w / 2), y - f(Y)])) return;
    const W = f(cab.w), y0 = y - f(cab.y), H = f(cab.h), fill = Dr.applFill(pg, cab, s);
    if (cab.at === 'sink') {
      pg.rect(x + f(25), y0 - H, W - f(50), H, { w: 0.2, dash: [1, 0.7], color: '#6b7280' });
      pg.rect(x, y0 - H - f(2), W, f(4), { w: 0.25, fill: APPL_FILL.steel });
      pg.line(x + W / 2, y0 - H, x + W / 2, y0 - H - f(300), 0.5, '#6b7280');
      pg.line(x + W / 2, y0 - H - f(300), x + W / 2 + f(40), y0 - H - f(300), 0.5, '#6b7280');
      return;
    }
    if (cab.at === 'hob') {
      const cut = it.cut || [cab.w - 60];
      pg.rect(x + (W - f(cut[0])) / 2, y0 - H + f(8), f(cut[0]), H - f(8), { w: 0.2, dash: [1, 0.7], color: '#6b7280' });
      pg.rect(x, y0 - H, W, f(8), { w: 0.3, fill });
      [0.25, 0.75].forEach(k => pg.rect(x + W * k - f(70), y0 - H - f(20), f(140), f(20), { w: 0.2, fill: '#2a2a2a' }));
      return;
    }
    pg.rect(x, y0 - H, W, H, { w: 0.3, fill });
    const ln = it.finish === 'glass' ? '#9aa0a6' : '#555';
    if (cab.at === 'dw') { pg.rect(x, y0 - H, W, f(90), { w: 0.2, fill: it.finish === 'panel' ? fill : '#2b2f33' }); pg.line(x + W / 2 - f(150), y0 - H + f(130), x + W / 2 + f(150), y0 - H + f(130), 0.5, ln); }
    else if (cab.at === 'oven') { pg.rect(x, y0 - H, W, f(90), { w: 0.2, fill: APPL_FILL.steel }); pg.rect(x + f(60), y0 - H + f(160), W - f(120), H - f(200), { w: 0.2, fill: '#3d4349' }); pg.line(x + f(70), y0 - H + f(120), x + W - f(70), y0 - H + f(120), 0.5, '#bfc3c7'); }
    else if (cab.at === 'dryer') { pg.line(x + f(10), y0 - H * 0.48, x + W - f(10), y0 - H * 0.48, 0.2, ln); }
    else if (cab.at === 'hood') { pg.rect(x, y0 - f(40), W, f(40), { w: 0.2, fill: '#2a2a2a' }); if (it.style !== 'near') pg.rect(x + W / 2 - f(90), y0 - H - f(200), f(180), f(200), { w: 0.2, fill: APPL_FILL.steel }); }
    pg.text(x + W / 2, y0 - H / 2 + 1, cab.code, { size: 5.5, align: 'center', color: it.finish === 'glass' ? '#ffffff' : '#1f2328' });
  };
  Dr.applTop = function (pg, cab, x, y, s) {
    const f = v => v / s, it = D.byCode[cab.code] || {}, W = f(cab.w), Dd = f(cab.d);
    if (Dr.outline(pg, cab, 'top', (X, Z) => [x + f(X + cab.w / 2), y + f(Z + cab.d / 2)])) return;
    pg.rect(x, y, W, Dd, { w: 0.3, fill: Dr.applFill(pg, cab, s) });
    if (cab.at === 'sink') { const c = it.cut || [cab.w - 30, cab.d - 30]; pg.rect(x + (W - f(c[0] - 30)) / 2, y + (Dd - f(c[1] - 30)) / 2, f(c[0] - 30), f(c[1] - 30), { w: 0.2, fill: '#e9ecef' }); }
    if (cab.at === 'hob') {
      const g = pg.g, k = pg.k, n = it.burners || 2;
      for (let i = 0; i < n; i++) { g.beginPath(); g.arc((x + W * (i + 0.5) / n) * k, (y + Dd * 0.44) * k, f(68) * k, 0, Math.PI * 2); g.strokeStyle = it.finish === 'glass' ? '#9aa0a6' : '#2a2a2a'; g.lineWidth = 0.3 * k; g.stroke(); }
    }
  };

  // 把手正視符號：(x,y)=門片左上角，w/h=門片寬高（紙面 mm），hinge=null 表抽屜
  Dr.handleMark = function (pg, cab, x, y, w, h, hinge, f, tallY) {
    const hd = M().handleOf(cab), col = '#555';
    if (hd.type === 'j' || hd.type === 'bev') {
      const e = M().handleEdge(hd.pos, hinge), th = hd.type === 'j' ? f(22) : f(14);
      const fill = hd.type === 'j' ? '#bfc3c7' : '#3a3a3a';
      if (e === 'top') pg.rect(x, y, w, th, { w: 0.15, fill });
      else if (e === 'bottom') pg.rect(x, y + h - th, w, th, { w: 0.15, fill });
      else if (e === 'left') pg.rect(x, y, th, h, { w: 0.15, fill });
      else pg.rect(x + w - th, y, th, h, { w: 0.15, fill });
      return;
    }
    if (hd.type === 'inset') {
      const [lx, ly] = M().insetPos(hd.pos, hinge, w * f.s, h * f.s);
      pg.rect(x + w / 2 + f(lx) - f(55), y + h / 2 - f(ly) - f(18), f(110), f(36), { w: 0.15, fill: '#3a3a3a' });
      return;
    }
    const style = hd.type === 'style' ? hd.style : hd.type;
    if (!hinge) {
      const yy = y + Math.min(h / 2, f(50));
      if (style === 'knob') { pg.g.beginPath(); pg.g.arc((x + w / 2) * pg.k, yy * pg.k, f(14) * pg.k, 0, Math.PI * 2); pg.g.fillStyle = col; pg.g.fill(); }
      else if (style === 'bar' || style === 'slot') pg.line(x + w / 2 - f(80), yy, x + w / 2 + f(80), yy, 0.5, col);
      else pg.line(x, y + f(8), x + w, y + f(8), 0.5, style === 'alu' || style === 'channel' ? '#9aa0a6' : col);
      return;
    }
    const hxx = hinge === 'L' ? x + w - f(40) : x + f(40);
    const hy = tallY != null ? tallY : y + h / 2 - f(80);
    if (style === 'knob') { pg.g.beginPath(); pg.g.arc(hxx * pg.k, (hy + f(80)) * pg.k, f(14) * pg.k, 0, Math.PI * 2); pg.g.fillStyle = col; pg.g.fill(); }
    else if (style === 'bar' || style === 'slot') pg.line(hxx, hy, hxx, hy + f(160), 0.5, col);
    else if (style === 'alu') pg.rect(hinge === 'L' ? x + w - f(20) : x, y, f(20), h, { w: 0.12, fill: '#bfc3c7' });
    else pg.line(x, y + f(8), x + w, y + f(8), 0.5, style === 'channel' ? '#9aa0a6' : col);
  };

  /* ---------- 櫃體正視 ---------- */
  function rowsOf(cab) { return M().rowsWithFiller(cab); }
  // 以 (x,y)=紙面左下角（地面），s=比例分母
  Dr.cabFront = function (pg, cab, x, y, s, o = {}) {
    const f = v => v / s; f.s = s;
    const W = f(cab.w), y0 = y - f(cab.y), H = f(cab.h);
    const col = '#000000', thin = 0.1, mid = 0.2;
    if (cab.kind === 'desk') { pg.rect(x, y0 - f(cab.thick), W, f(cab.thick), { w: 0.3, fill: Dr.fill(pg, cab.topColor, s) }); return; }
    if (cab.kind === 'appl') { Dr.applFront(pg, cab, x, y, s); return; }
    if (cab.kind === 'filler') { pg.rect(x, y0 - H, W, H, { w: 0.3, fill: Dr.fill(pg, cab.bodyColor, s, true) }); return; }
    const bodyFill = Dr.fill(pg, cab.bodyColor, s, Dr.gv(cab, 'bodyColor', true));
    const doorFill = v => Dr.fill(pg, cab.doorColor, s, Dr.gv(cab, 'doorColor', v));
    if (cab.kind === 'tri') {
      pg.rect(x, y0 - H, W, H, { w: mid, fill: bodyFill });
      cab.shelves.forEach(sh => pg.line(x, y0 - f(sh.y + 9), x + W, y0 - f(sh.y + 9), thin));
      pg.line(x, y0 - f(D.BOARD), x + W, y0 - f(D.BOARD), thin); pg.line(x, y0 - H + f(D.BOARD), x + W, y0 - H + f(D.BOARD), thin);
      return;
    }
    // 踢腳
    if (cab.kick && !cab.hanging && cab.y > 50) pg.rect(x + f(2), y0, W - f(4), f(Math.min(cab.y, D.KICK)), { w: thin, fill: Dr.fill(pg, cab.kickColor || cab.bodyColor, s, Dr.gv(cab, 'kickColor', false)) });
    // 檯面
    if (cab.top && cab.top !== 'none') { const th = D.PARTS.TOP[cab.top].thick; pg.rect(x, y0 - H - f(th), W, f(th), { w: thin, fill: Dr.fill(pg, cab.topColor || cab.doorColor, s, Dr.gv(cab, 'topColor', false)) }); }
    pg.rect(x, y0 - H, W, H, { w: mid, fill: bodyFill });
    if (o.inside) pg.rect(x + f(D.BOARD), y0 - H + f(D.BOARD), W - f(2 * D.BOARD), H - f(2 * D.BOARD), { stroke: false, fill: '#ffffff' });   // 內部視圖：櫃內留白
    else pg.rect(x + f(D.BOARD), y0 - H + f(D.BOARD), W - f(2 * D.BOARD), H - f(2 * D.BOARD), { stroke: false, fill: 'rgba(0,0,0,0.10)' });
    let fx = x, fw = W;
    if (cab.kind === 'corner') {
      const dd = f(cab.d);
      pg.rect(x, y0 - H, dd, H, { w: thin, fill: bodyFill });
      fx = x + dd; fw = W - dd;
    } else {
      pg.line(x + f(D.BOARD), y0 - H, x + f(D.BOARD), y0, thin, '#000000');
      pg.line(x + W - f(D.BOARD), y0 - H, x + W - f(D.BOARD), y0, thin, '#000000');
    }
    // 層板（被門擋住者以虛線表示）
    const rows = rowsOf(cab);
    const covered = yy => { let top = cab.h; for (const r of rows) { const lo = top - r.h * 10; if (yy >= lo && yy <= top) return !M().OPEN_ROW(r.t); top = lo; } return false; };
    cab.shelves.forEach(sh => {
      const yy = sh.y + D.BOARD / 2;
      const hid = !o.inside && covered(yy);
      if (o.inside && fw > 13) pg.text(fx + f(D.BOARD) + 1, y0 - f(yy) - 0.9, sh.fixed ? '固定層板' : '活動層板', { size: 4.2, color: '#8a9099' });
      pg.line(fx + f(D.BOARD), y0 - f(yy), fx + fw - f(D.BOARD), y0 - f(yy), sh.fixed ? 0.25 : 0.15, hid ? '#404040' : col, hid ? [1.2, 0.8] : null);
    });
    // 門片
    let top = y0 - H;
    const gap = f(2);
    rows.forEach((r, ri) => {
      const rh = f(r.h * 10), lipF = f(M().rowLip(cab, rows, ri));
      const leaf = (lx, lw, hinge, glass) => {
        if (o.inside) return;   // 內部視圖：門片拿掉
        pg.rect(lx + gap, top + gap, lw - 2 * gap, rh - 2 * gap + lipF, { w: 0.22, fill: glass ? 'rgba(210,232,238,0.85)' : doorFill(rh > lw) });
        const hx = hinge === 'L' ? lx + gap : lx + lw - gap, fxx = hinge === 'L' ? lx + lw - gap : lx + gap;
        [['rgba(255,255,255,0.8)', 0.3, null], ['#3a3a3a', 0.13, [1.2, 0.8]]].forEach(([c, w, d]) => {
          pg.line(fxx, top + gap, hx, top + rh / 2, w, c, d);
          pg.line(fxx, top + rh - gap, hx, top + rh / 2, w, c, d);
        });
        const hy = rh > f(900) ? top + rh - f(Math.min(1000, r.h * 10 * 0.45)) - f(80) : null;
        Dr.handleMark(pg, glass ? { ...cab, handle: 'bar' } : cab, lx + gap, top + gap, lw - 2 * gap, rh - 2 * gap, hinge, f, hy);
        if (glass) { pg.line(lx + lw * 0.3, top + rh * 0.3, lx + lw * 0.5, top + rh * 0.18, 0.12, '#6c98a6'); pg.line(lx + lw * 0.35, top + rh * 0.55, lx + lw * 0.65, top + rh * 0.38, 0.12, '#6c98a6'); }
      };
      if (r.t === 'E') {
        // 電器抽：底部 H50 抽頭（門片色），上方為開放格
        pg.rect(fx + gap, top + rh - f(M().E_FRONT) + gap, fw - 2 * gap, f(M().E_FRONT) - 2 * gap, { w: 0.22, fill: doorFill(false) });
      } else if (r.t === 'D') {
        pg.rect(fx + gap, top + gap, fw - 2 * gap, rh - 2 * gap, { w: 0.22, fill: o.inside ? '#ffffff' : doorFill(false) });
        if (o.inside) { if (rh > 3.2 && fw > 9) pg.text(fx + fw / 2, top + rh / 2, '抽屜', { size: 4.2, color: '#8a9099', align: 'center', base: 'middle' }); }
        else Dr.handleMark(pg, cab, fx + gap, top + gap, fw - 2 * gap, rh - 2 * gap, null, f);
      } else if (r.t === 'L' || r.t === 'R') leaf(fx, fw, r.t);
      else if (r.t === 'G') leaf(fx, fw, 'L', true);
      else if (r.t === 'P') { leaf(fx, fw / 2, 'L'); leaf(fx + fw / 2, fw / 2, 'R'); }
      else if (r.t === 'GP') { leaf(fx, fw / 2, 'L', true); leaf(fx + fw / 2, fw / 2, 'R', true); }
      else if (r.t === 'F') [0, 1, 2, 3].forEach(i => leaf(fx + i * fw / 4, fw / 4, i % 2 ? 'R' : 'L'));
      top += rh;
    });
    if (cab.rod) { const ry = y0 - H + f(80); pg.line(fx + f(20), ry, fx + fw - f(20), ry, 0.5, '#777'); }
  };

  /* ---------- 側視（右側，前面朝右） ---------- */
  Dr.cabSide = function (pg, cab, x, y, s) {
    const f = v => v / s;
    const dep = M().footDepth(cab);
    const Dd = f(dep), y0 = y - f(cab.y), H = f(cab.h);
    if (cab.kind === 'desk') { pg.rect(x, y0 - f(cab.thick), Dd, f(cab.thick), { w: 0.3, fill: Dr.fill(pg, cab.topColor, s) }); return; }
    if (cab.kind === 'appl') { if (!Dr.outline(pg, cab, 'side', (Z, Y) => [x + f(Z + cab.d / 2), y - f(Y)])) pg.rect(x, y0 - H, Dd, H, { w: 0.3, fill: Dr.applFill(pg, cab, s) }); return; }
    if (cab.kind === 'filler') { pg.rect(x + Dd - f(D.BOARD), y0 - H, f(D.BOARD), H, { w: 0.3, fill: Dr.fill(pg, cab.bodyColor, s, true) }); pg.rect(x, y0 - H, Dd - f(D.BOARD), H, { w: 0.15, color: '#404040', dash: [1.2, 0.8] }); return; }
    if (cab.kick && !cab.hanging && cab.kind !== 'tri' && cab.y > 50) pg.rect(x + Dd - f(40 + 18), y0, f(18), f(Math.min(cab.y, D.KICK)), { w: 0.15, fill: Dr.fill(pg, cab.kickColor || cab.bodyColor, s) });
    if (cab.top && cab.top !== 'none') { const th = D.PARTS.TOP[cab.top].thick; pg.rect(x, y0 - H - f(th), Dd + f(30), f(th), { w: 0.15, fill: Dr.fill(pg, cab.topColor || cab.doorColor, s) }); }
    pg.rect(x, y0 - H, Dd, H, { w: 0.3, fill: Dr.fill(pg, cab.bodyColor, s, Dr.gv(cab, 'bodyColor', H > Dd)) });
    if (cab.hoodHang) {
      // 抽油煙機吊櫃：無頂底板、無背板；前上、前下、後上檔板（80mm）
      const R = f(80), t = f(D.BOARD);
      pg.rect(x, y0 - H, t, R, { w: 0.15 }); pg.rect(x + Dd - t, y0 - H, t, R, { w: 0.15 }); pg.rect(x + Dd - t, y0 - R, t, R, { w: 0.15 });
    } else if (cab.sinkBase) {
      // 水槽櫃：無頂板；前上、後上、後下檔板（80mm）＋後檔板內背板
      const R = f(80), t = f(D.BOARD);
      pg.line(x + t + f(D.BACK), y0 - H, x + t + f(D.BACK), y0 - t, 0.15, '#404040');
      pg.rect(x, y0 - H, t, R, { w: 0.15 }); pg.rect(x, y0 - t - R, t, R, { w: 0.15 }); pg.rect(x + Dd - t, y0 - H, t, R, { w: 0.15 });
      pg.line(x, y0 - t, x + Dd, y0 - t, 0.15);
    } else {
    if (!cab.noBack && cab.kind !== 'tri') pg.line(x + f(14), y0 - H + f(D.BOARD), x + f(14), y0 - f(D.BOARD), 0.15, '#404040');
    pg.line(x, y0 - f(D.BOARD), x + Dd, y0 - f(D.BOARD), 0.15);
    pg.line(x, y0 - H + f(D.BOARD), x + Dd, y0 - H + f(D.BOARD), 0.15);
    }
    cab.shelves.forEach(sh => {
      const inset = sh.fixed ? 0 : 20;
      pg.rect(x + f(18), y0 - f(sh.y + D.BOARD), Dd - f(18 + inset), f(D.BOARD), { w: 0.12, fill: sh.fixed ? 'rgba(255,255,255,0.55)' : 'rgba(255,255,255,0.35)' });
    });
    // 門片厚度
    if (cab.kind !== 'tri') {
      let top = y0 - H;
      rowsOf(cab).forEach(r => {
        const rh = f(r.h * 10);
        if (!M().OPEN_ROW(r.t)) pg.rect(x + Dd, top + f(2), f(18), rh - f(4), { w: 0.18, fill: r.t === 'G' || r.t === 'GP' ? '#e3f0f3' : Dr.fill(pg, cab.doorColor, s, Dr.gv(cab, 'doorColor', true)) });
        if (r.t === 'D') pg.rect(x + Dd - f(Math.min(cab.d - 80, 520)), top + rh - f(Math.max(60, r.h * 10 - 70)) - f(20), f(Math.min(cab.d - 80, 520)), f(Math.max(60, r.h * 10 - 70)), { w: 0.12, dash: [1, 0.8], color: '#404040' });
        top += rh;
      });
    }
  };

  /* ---------- 俯視（前面朝下） ---------- */
  Dr.cabTop = function (pg, cab, x, y, s) {
    // (x,y) = 紙面左上角
    const f = v => v / s;
    const g = pg.g, k = pg.k;
    if (cab.kind === 'appl') { Dr.applTop(pg, cab, x, y, s); return; }
    if (cab.kind === 'desk') {
      const gm = M().deskGeom(cab), ox = cab.w / 2, oz = M().footDepth(cab) / 2;
      g.beginPath(); gm.pts.forEach(([a, b], i) => i ? g.lineTo((x + f(a + ox)) * k, (y + f(b + oz)) * k) : g.moveTo((x + f(a + ox)) * k, (y + f(b + oz)) * k));
      g.closePath(); g.fillStyle = Dr.fill(pg, cab.topColor, s); g.fill(); g.strokeStyle = '#1f2328'; g.lineWidth = 0.3 * k; g.stroke();
      return;
    }
    if (cab.kind === 'corner') {
      const W = f(cab.w), d = f(cab.d);
      g.beginPath();
      [[0, 0], [W, 0], [W, d], [d, d], [d, W], [0, W]].forEach(([a, b], i) => i ? g.lineTo((x + a) * k, (y + b) * k) : g.moveTo((x + a) * k, (y + b) * k));
      g.closePath(); g.fillStyle = Dr.fill(pg, cab.top && cab.top !== 'none' ? cab.topColor : cab.bodyColor, s); g.fill(); g.strokeStyle = '#1f2328'; g.lineWidth = 0.3 * k; g.stroke();
      if (cab.fronts.some(r => !M().OPEN_ROW(r.t))) pg.rect(x + d, y + d, W - d, f(18), { w: 0.2, fill: Dr.fill(pg, cab.doorColor, s) });
      return;
    }
    if (cab.kind === 'tri') {
      const pts = M().triShape(cab).map(([a, b]) => [a + cab.w / 2, b + cab.d / 2]);
      g.beginPath();
      (cab.triType === '00' ? [[0, 0], [cab.w, 0], [cab.w, cab.d]] : pts).forEach(([a, b], i) => i ? g.lineTo((x + f(a)) * k, (y + f(b)) * k) : g.moveTo((x + f(a)) * k, (y + f(b)) * k));
      if (cab.triType !== '00') { g.closePath(); g.fillStyle = Dr.fill(pg, cab.bodyColor, s); g.fill(); }
      g.strokeStyle = '#1f2328'; g.lineWidth = (cab.triType === '00' ? 0.8 : 0.3) * k; g.stroke();
      return;
    }
    const W = f(cab.w), Dd = f(cab.d);
    pg.rect(x, y, W, Dd, { w: 0.3, fill: Dr.fill(pg, cab.top && cab.top !== 'none' ? cab.topColor : cab.bodyColor, s) });
    pg.line(x + f(D.BOARD), y, x + f(D.BOARD), y + Dd, 0.12, '#98a2ad');
    pg.line(x + W - f(D.BOARD), y, x + W - f(D.BOARD), y + Dd, 0.12, '#98a2ad');
    if (!cab.noBack) pg.line(x, y + f(14), x + W, y + f(14), 0.12, '#98a2ad');
    if (cab.fronts.some(r => !M().OPEN_ROW(r.t))) pg.rect(x, y + Dd, W, f(18), { w: 0.2, fill: Dr.fill(pg, cab.doorColor, s) });
    if (cab.top && cab.top !== 'none') pg.rect(x, y, W, Dd + f(30), { w: 0.15, dash: [1.5, 1], color: '#8a7a66', stroke: true });
  };

  /* ---------- 空間幾何 ---------- */
  /* 吊衣櫃的平面記號：一支吊桿（沿櫃寬、在櫃深中央）＋一排衣架（短斜線，左右交錯）。回傳世界座標線段 [x1,z1,x2,z2,是否吊桿] */
  Dr.rodSegs = function (cab) {
    if (!cab.rod || cab.hanging || cab.kind === 'appl' || cab.kind === 'filler' || cab.kind === 'tri') return [];
    const hw = cab.w / 2 - 40, L = Math.min(460, cab.d - 120) / 2;
    if (hw < 100 || L < 80) return [];
    const W = (x, z) => M().toWorld(cab, x, z), out = [];
    const a = W(-hw, 0), b = W(hw, 0); out.push([a[0], a[1], b[0], b[1], true]);
    const n = Math.max(2, Math.round((2 * hw - 120) / 130));
    for (let i = 0; i <= n; i++) { const x = -hw + 60 + (2 * hw - 120) * i / n, t = (i % 2 ? 1 : -1) * 28, p = W(x - t, -L), q = W(x + t, L); out.push([p[0], p[1], q[0], q[1], false]); }
    return out;
  };
  /* 高櫃（製圖標準：平面圖在離地 150cm 平切，櫃頂高過 150 的落地櫃畫對角交叉線）。有吊桿的衣櫃改畫吊桿＋衣架，不重複畫交叉 */
  Dr.isTallCab = cab => !cab.hanging && !cab.rod && cab.kind !== 'appl' && cab.kind !== 'filler' && cab.kind !== 'desk' && cab.kind !== 'tri' && (cab.y || 0) + cab.h >= 1500;
  Dr.cabWorldPoly = function (cab) {
    let pts;
    if (cab.kind === 'desk') pts = M().deskGeom(cab).pts;
    else if (cab.kind === 'corner') { const L = -cab.w / 2, d = cab.d, W = cab.w / 2; pts = [[L, L], [W, L], [W, L + d], [L + d, L + d], [L + d, W], [L, W]]; }
    else if (cab.kind === 'tri') pts = M().triShape(cab);
    else pts = [[-cab.w / 2, -cab.d / 2], [cab.w / 2, -cab.d / 2], [cab.w / 2, cab.d / 2], [-cab.w / 2, cab.d / 2]];
    const r = cab.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r), m = cab.mirror ? -1 : 1;
    // 旋轉 y：local (x,z) → world (x c + z s, -x s + z c)
    return pts.map(([x, z]) => [cab.x + m * x * c + z * s, cab.z - m * x * s + z * c]);
  };
  Dr.cabFrontEdge = function (cab) {
    if (cab.kind === 'corner') { const L = -cab.w / 2; return [[L + cab.d, L + cab.d], [cab.w / 2, L + cab.d]]; }
    return [[-cab.w / 2, cab.d / 2], [cab.w / 2, cab.d / 2]];
  };

  // 本樓層全部房間（舊資料只有 room）
  Dr.roomsOf = st => (st.rooms && st.rooms.length ? st.rooms : (st.room ? [st.room] : []));
  /* 平面類圖面的方向（0／90／180／270，順時針轉）：
     入戶門固定在圖的下方；戶型是長條形（長邊 ≥ 短邊 1.5 倍）而且這樣擺長邊跟圖框的長邊不同向時，改成入戶門在左側，讓圖放得大。
     入戶門＝樣式屬於入戶門類的門（單玄關門、雙玄關門、子母門、雙開大門…）。找不到入戶門就不轉。st.planRot 可手動指定。 */
  Dr.ENTRY_STYLES = ['entry', 'entry2', 'mother', 'entrydouble', 'iron', 'fire'];
  Dr.rotXZ = (deg, x, z) => { const c = [1, 0, -1, 0][deg / 90], s = [0, 1, 0, -1][deg / 90]; return [x * c - z * s, x * s + z * c]; };
  Dr.planRot = function (st, pts, box) {
    if (st.planRot != null && [0, 90, 180, 270].includes(+st.planRot)) return +st.planRot;
    let n = null;
    Dr.roomsOf(st).some(room => (room.walls || []).some((w, i) => { if (w.off || !(w.openings || []).some(op => op.type === 'door' && Dr.ENTRY_STYLES.includes(op.style))) return false; n = M().wallInfo(room, i).nOut; return true; }));
    if (!n) return 0;
    const toward = (tx, ty) => [0, 90, 180, 270].map(a => { const q = Dr.rotXZ(a, n[0], n[1]); return [a, q[0] * tx + q[1] * ty]; }).sort((a, b) => b[1] - a[1])[0][0];
    const down = toward(0, 1);
    if (!box || !pts || !pts.length) return down;
    const q = pts.map(p => Dr.rotXZ(down, p[0], p[1])), xs = q.map(p => p[0]), zs = q.map(p => p[1]);
    const w = Math.max(...xs) - Math.min(...xs), h = Math.max(...zs) - Math.min(...zs), bw = box.x1 - box.x0, bh = box.y1 - box.y0;
    const long = Math.max(w, h) >= 1.5 * Math.min(w, h);
    return long && (h > w) !== (bh > bw) ? toward(-1, 0) : down;
  };
  // 平面圖（同一層的全部房間畫在同一張）
  Dr.plan = function (pg, st, box, opts = {}) {
    const rooms = Dr.roomsOf(st), CEIL = !!opts.ceiling, LAYER = opts.layer || 'ceiling';
    const pts = [];
    rooms.forEach(room => room.points.forEach((_, i) => { const wi = M().wallInfo(room, i); pts.push(wi.p, [wi.p[0] + wi.nOut[0] * room.thickness, wi.p[1] + wi.nOut[1] * room.thickness]); }));
    st.cabinets.forEach(c => Dr.cabWorldPoly(c).forEach(p => pts.push(p)));
    if (!pts.length) return null;
    const ROT = opts.strip ? 0 : Dr.planRot(st, pts, box);   // 圖面方向：入戶門朝下（見 Dr.planRot）
    let minx = Infinity, maxx = -Infinity, minz = Infinity, maxz = -Infinity;
    pts.forEach(p => { const [x, z] = Dr.rotXZ(ROT, p[0], p[1]); minx = Math.min(minx, x); maxx = Math.max(maxx, x); minz = Math.min(minz, z); maxz = Math.max(maxz, z); });
    const margin = 900;
    // opts.strip = { P, s, clip:[x,y,w,h] }：用呼叫端給的座標轉換畫局部平面（立面圖上方那一條），不畫標註、標籤與圖例
    const SP = opts.strip || null;
    if (!SP && !box) return null;
    const s = SP ? SP.s : Dr.fitScale(maxx - minx + 2 * margin, maxz - minz + 2 * margin, box.x1 - box.x0, box.y1 - box.y0);
    const cx = SP ? 0 : (box.x0 + box.x1) / 2, cy = SP ? 0 : (box.y0 + box.y1) / 2;
    const mx = (minx + maxx) / 2, mz = (minz + maxz) / 2;
    const P = SP ? SP.P : (x, z) => { const q = Dr.rotXZ(ROT, x, z); return [cx + (q[0] - mx) / s, cy + (q[1] - mz) / s]; };
    const g = pg.g, k = pg.k;
    if (SP) { g.save(); g.beginPath(); g.rect(SP.clip[0] * k, SP.clip[1] * k, SP.clip[2] * k, SP.clip[3] * k); g.clip(); }
    const poly = (arr, fill, stroke, w, dash) => {
      g.beginPath(); arr.forEach((p, i) => { const q = P(p[0], p[1]); i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k); }); g.closePath();
      if (fill) { g.fillStyle = fill; g.fill(); }
      if (stroke) { g.strokeStyle = stroke; g.lineWidth = w * k; g.setLineDash(dash ? dash.map(v => v * k) : []); g.stroke(); g.setLineDash([]); }
    };
    const DOOR_SWINGS = [];   // 門扇與開啟弧線等所有房間的地板畫完再畫，往隔壁房間開的門才不會被隔壁地板蓋掉
    let ELEV_MARKS = null;   // 立面索引符號最後才畫，蓋在櫃體與標籤上面
    rooms.forEach((room, ri) => {
      const wtag = rooms.length > 1 ? (ri + 1) + '-' : '';   // 多房間：牆編號加房間序號（1-W1、2-W1…），與立面圖標題一致
      const fl = M().floorDef(room);
      poly(room.points, '#ffffff', null);   // 施工圖慣例：地坪留白
      if (CEIL && window.Ceiling) window.Ceiling.drawPlan(pg, room, P, poly, s, LAYER);
      if (fl.type === 'tile' && !CEIL) {
        // 磁磚格線（裁切在室內）
        g.save();
        g.beginPath(); room.points.forEach((p, i) => { const q = P(p[0], p[1]); i ? g.lineTo(q[0] * k, q[1] * k) : g.moveTo(q[0] * k, q[1] * k); }); g.closePath(); g.clip();
        const xs = room.points.map(p => p[0]), zs = room.points.map(p => p[1]);
        const x0 = Math.floor(Math.min(...xs) / fl.size) * fl.size, x1 = Math.max(...xs), z0 = Math.floor(Math.min(...zs) / fl.size) * fl.size, z1 = Math.max(...zs);
        for (let x = x0; x <= x1; x += fl.size) { const a = P(x, z0), b = P(x, z1); pg.line(a[0], a[1], b[0], b[1], 0.08, Dr.PEN.light); }
        for (let z = z0; z <= z1; z += fl.size) { const a = P(x0, z), b = P(x1, z); pg.line(a[0], a[1], b[0], b[1], 0.08, Dr.PEN.light); }
        g.restore();
      }
      // 牆：先全部填灰，再只描室內面與室外面輪廓（牆與轉角之間不出現接縫線），最後才畫門窗開口
      {   // 逐面畫：刪掉的那段留空、相鄰的牆齊頭收；轉角外側取兩面牆外側面的交點（以前用「兩個法線相加」只有直角才對，斜牆或共線的牆會畫成楔形）
        const T = room.thickness, n = room.points.length, off = j => !!room.walls[(j + n) % n].off;
        const OR = M().outerRing(room);
        const corner = (j, self) => {
          j = (j + n) % n; const p = room.points[j], a2 = M().wallInfo(room, j), b2 = M().wallInfo(room, (j - 1 + n) % n);
          if (!off(j) && !off(j - 1)) return OR[j];   // 兩面牆外側面的交點（任何角度都維持牆厚；共線時就是往外一個牆厚）
          const w = M().wallInfo(room, self); return [p[0] + w.nOut[0] * T, p[1] + w.nOut[1] * T];
        };
        const quads = [];
        const ln = (a, b, w) => { const A = P(...a), B = P(...b); pg.line(A[0], A[1], B[0], B[1], w || 0.35, Dr.PEN.ink); };
        // 矮牆（wall.lowH，例：陽台女兒牆）：沒被剖到，只畫細外框、不填灰；和到頂的牆相接時，轉角那一塊歸到頂的牆
        const low = j => { const w = room.walls[(j + n) % n]; return !w.off && w.lowH > 0 && w.lowH < room.height; };
        const anyLow = room.points.some((_, i) => low(i));
        const outPt = (j, w) => { const p = room.points[(j + n) % n], k2 = M().wallInfo(room, (w + n) % n); return [p[0] + k2.nOut[0] * T, p[1] + k2.nOut[1] * T]; };
        if (anyLow) room.points.forEach((_, i) => {   // 先畫矮牆
          if (off(i) || !low(i)) return; const wi = M().wallInfo(room, i);
          const c0 = low(i - 1) ? corner(i, i) : outPt(i, i), c1 = low(i + 1) ? corner(i + 1, i) : outPt(i + 1, i), q = [wi.p, wi.q, c1, c0];
          poly(q, '#ffffff', null); ln(q[0], q[1], 0.18); ln(q[3], q[2], 0.18); if (!low(i - 1)) ln(q[0], q[3], 0.18); if (!low(i + 1)) ln(q[1], q[2], 0.18);
        });
        room.points.forEach((_, i) => {
          if (off(i) || (anyLow && low(i))) return; const wi = M().wallInfo(room, i);
          const q = [wi.p, wi.q, corner(i + 1, i), corner(i, i)];
          if (!anyLow) { quads.push([i, q]); poly(q, room.walls[i].locked ? Dr.PEN.wallLock : Dr.PEN.wall, null); return; }
          const pl = [wi.p, wi.q]; if (low(i + 1)) pl.push(outPt(i + 1, i + 1)); pl.push(q[2], q[3]); if (low(i - 1)) pl.push(outPt(i, i - 1));
          poly(pl, room.walls[i].locked ? Dr.PEN.wallLock : Dr.PEN.wall, null); quads.push([i, q, pl]);
        });
        quads.forEach(([i, q, pl]) => {
          ln(q[0], q[1]); ln(q[3], q[2]); if (off(i - 1)) ln(q[0], q[3]); if (off(i + 1)) ln(q[1], q[2]);
          if (pl && low(i + 1)) { const e = outPt(i + 1, i + 1); ln(q[1], e); ln(e, q[2]); }
          if (pl && low(i - 1)) { const e = outPt(i, i - 1); ln(q[0], e); ln(e, q[3]); }
        });
      }
      room.points.forEach((_, i) => {
        if (room.walls[i].off) return;   // 已刪除的牆面
        const wi = M().wallInfo(room, i), T = room.thickness;
        const o = (p, t) => [p[0] + wi.nOut[0] * t, p[1] + wi.nOut[1] * t];
        // 門窗
        room.walls[i].openings.forEach(op => {
          const a = [wi.p[0] + wi.dir[0] * op.offset, wi.p[1] + wi.dir[1] * op.offset];
          const b = [a[0] + wi.dir[0] * op.width, a[1] + wi.dir[1] * op.width];
          poly([a, b, o(b, T), o(a, T)], '#ffffff', null);
          const A = P(...a), Bp = P(...b), Ao = P(...o(a, T)), Bo = P(...o(b, T));
          pg.line(A[0], A[1], Ao[0], Ao[1], 0.3); pg.line(Bp[0], Bp[1], Bo[0], Bo[1], 0.3);
          if (op.type === 'window') {
            [0.2, 0.5, 0.8].forEach(t => { const u = o(a, T * t), v = o(b, T * t); const U = P(...u), W2 = P(...v); pg.line(U[0], U[1], W2[0], W2[1], 0.2); });
          } else if (op.style !== 'open') {   // 門洞（style: 'open'）不畫門扇與弧線
            // 門扇與開啟弧線（開向室內）
            const r = op.width / s;
            DOOR_SWINGS.push(() => {
            // op.hingeEnd＝鉸鏈在開口的另一端；op.swingOut＝門扇開向牆的另一側（從牆外側面起算）
            const nn = op.swingOut ? wi.nOut : wi.nIn, h0 = op.hingeEnd ? b : a, e0 = op.hingeEnd ? a : b;
            const hg = op.swingOut ? o(h0, T) : h0, A2 = P(...hg), E2 = P(...(op.swingOut ? o(e0, T) : e0));
            const leafEnd = [hg[0] + nn[0] * op.width, hg[1] + nn[1] * op.width];
            const L2 = P(...leafEnd);
            pg.line(A2[0], A2[1], L2[0], L2[1], 0.35);
            const a0 = Math.atan2(L2[1] - A2[1], L2[0] - A2[0]), a1 = Math.atan2(E2[1] - A2[1], E2[0] - A2[0]);
            g.strokeStyle = Dr.PEN.grey; g.lineWidth = 0.15 * k; g.setLineDash([1 * k, 0.7 * k]);
            g.beginPath();
            let d = a1 - a0; while (d > Math.PI) d -= 2 * Math.PI; while (d < -Math.PI) d += 2 * Math.PI;
            g.arc(A2[0] * k, A2[1] * k, r * k, a0, a0 + d, d < 0); g.stroke(); g.setLineDash([]);
            });
          }
          // 出入口符號（製圖標準 表8「出入口」）：入戶門外側畫一個指向室內的實心三角形＋「入口」
          if (!SP && op.type === 'door' && Dr.ENTRY_STYLES.includes(op.style)) {
            const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], t0 = P(...o(mid, T + 120)), t1 = P(...o(mid, T + 1120));
            const L = Math.hypot(t1[0] - t0[0], t1[1] - t0[1]) || 1, ux = (t1[0] - t0[0]) / L, uy = (t1[1] - t0[1]) / L, hh = 3, hw = 1.8;
            g.fillStyle = '#000000'; g.beginPath(); g.moveTo(t0[0] * k, t0[1] * k);
            g.lineTo((t0[0] + ux * hh - uy * hw) * k, (t0[1] + uy * hh + ux * hw) * k); g.lineTo((t0[0] + ux * hh + uy * hw) * k, (t0[1] + uy * hh - ux * hw) * k); g.closePath(); g.fill();
            pg.text(t0[0] + ux * (hh + 3.2), t0[1] + uy * (hh + 3.2) + 1.2, '入口', { size: 8, align: 'center' });
          }
        });
        if (SP || opts.clean) return;   // opts.clean＝乾淨版平面圖：不畫牆長標註、牆面編號、立面索引
        // 牆長標註
        const offMM = (T + 420) / s;
        const A = P(...wi.p), Bq = P(...wi.q);
        const sgn = (() => { const dx = Bq[0] - A[0], dy = Bq[1] - A[1]; const nx = -dy, ny = dx; const on = [wi.nOut[0], wi.nOut[1]]; return nx * on[0] + ny * on[1] > 0 ? 1 : -1; })();
        Dr.dim(pg, A[0], A[1], Bq[0], Bq[1], Math.round(wi.len) + '', sgn * offMM, { size: 9 });
        const lab = P(wi.mid[0] + wi.nOut[0] * (T + 420 + 7.5 * s), wi.mid[1] + wi.nOut[1] * (T + 420 + 7.5 * s));
        pg.rect(lab[0] - 3.2, lab[1] - 2.2, 6.4, 4.4, { fill: '#fff', color: '#d0342c', w: 0.25 });
        pg.text(lab[0], lab[1] + 0.1, wtag + 'W' + (i + 1), { size: 6.5, bold: true, color: '#d0342c', align: 'center', base: 'middle' });
        // 立面索引：這面牆有出立面圖時，在室內側（靠牆櫃體前方）標編號與圖號
        const ei = opts.elevIndex && opts.elevIndex(room, i);
        if (ei) (ELEV_MARKS = ELEV_MARKS || []).push(() => {
          const deep = Math.max(0, ...Dr.wallCabinets({ room, cabinets: st.cabinets }, i).list.map(l => M().footDepth(l.cab)));
          const far = Math.min(deep + 10 * s, Math.max(10 * s, deep + 10 * s)), c = P(wi.mid[0] + wi.nIn[0] * far, wi.mid[1] + wi.nIn[1] * far), t = P(wi.mid[0], wi.mid[1]);
          const dl = Math.hypot(t[0] - c[0], t[1] - c[1]) || 1;
          Dr.elevMark(pg, c, [(t[0] - c[0]) / dl, (t[1] - c[1]) / dl], ei.no, ei.sheet);
        });
      });
      /* room.labels = [{ x, z, text, size }]：一個房間裡分好幾區（例：客廳＋主臥＋更衣室）時，各區名稱自己指定位置，取代房間中心那一個名稱 */
      if (!CEIL && !SP && room.labels && room.labels.length) room.labels.forEach(lb => { const C = P(lb.x, lb.z); pg.text(C[0], C[1], lb.text || '', { size: lb.size || 7, bold: true, color: '#1f2328', align: 'center', base: 'middle' }); });
      else if (rooms.length > 1 && !CEIL && !SP) { const n = room.points.length, c = room.points.reduce((a, p) => [a[0] + p[0] / n, a[1] + p[1] / n], [0, 0]), C = P(c[0], c[1]); pg.text(C[0], C[1], room.name || '', { size: 7, bold: true, color: '#1f2328', align: 'center', base: 'middle' }); }
    });
    // 樑柱：柱＝實心灰塊，樑＝紫色虛線框
    DOOR_SWINGS.forEach(fn => fn());
    rooms.forEach(room => M().structBoxes(room).forEach(b => { if (b.s.kind === 'col') poly(b.poly, '#8d939b', '#1f2328', 0.35); else poly(b.poly, null, '#7b52ab', 0.3, [1.6, 1]); }));
    // 櫃體：先地櫃後吊櫃
    const lay = c => c.hanging ? 3 : c.kind === 'appl' ? 2 : c.kind === 'desk' ? 1 : 0;
    const cabs = (CEIL ? [] : st.cabinets.slice()).sort((a, b) => lay(a) - lay(b));
    cabs.forEach(c => {
      const wp = Dr.cabWorldPoly(c);
      if (c.hanging) { poly(wp, null, Dr.PEN.mid, 0.3, [1.6, 1]); const q = wp.map(p => P(...p)); pg.line(q[0][0], q[0][1], q[2][0], q[2][1], 0.15, Dr.PEN.grey, [1.6, 1]); pg.line(q[1][0], q[1][1], q[3][0], q[3][1], 0.15, Dr.PEN.grey, [1.6, 1]); }   // 吊櫃：虛線框＋交叉
      else if (c.kind === 'appl') {
        if (Dr.SOFA_AT[c.at] && Dr.sofaSoft(pg, c, (X, Z) => P(...M().toWorld(c, X, Z)))) return;   // 沙發／單椅：軟裝畫法
        if (Dr.BED_AT[c.at] && Dr.bedSoft(pg, c, (X, Z) => P(...M().toWorld(c, X, Z)))) return;   // 床：軟裝畫法（枕頭、棉被、披毯）
        if (Dr.outline(pg, c, 'top', (X, Z) => P(...M().toWorld(c, X, Z)), 0.1)) return;   // 家具：畫實際外形（圓桌、沙發扶手、床頭…）
        poly(wp, '#ffffff', Dr.PEN.ink, 0.3);
        if (c.at === 'sink') { const cut = (D.byCode[c.code] || {}).cut || [c.w - 30, c.d - 30]; poly([[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => M().toWorld(c, a * (cut[0] - 30) / 2, b * (cut[1] - 30) / 2)), '#ffffff', Dr.PEN.ink, 0.2); }
        if (c.at === 'hob') [-0.25, 0.25].forEach(kx => { const q = P(...M().toWorld(c, kx * c.w, -c.d * 0.06)); g.beginPath(); g.arc(q[0] * k, q[1] * k, 68 / s * k, 0, Math.PI * 2); g.strokeStyle = '#9aa0a6'; g.lineWidth = 0.3 * k; g.stroke(); });
      }
      else { poly(wp, '#ffffff', Dr.PEN.ink, 0.3); if (Dr.isTallCab(c) && wp.length === 4) { const q = wp.map(p => P(...p)); pg.line(q[0][0], q[0][1], q[2][0], q[2][1], 0.1, Dr.PEN.ink); pg.line(q[1][0], q[1][1], q[3][0], q[3][1], 0.1, Dr.PEN.ink); } }   // 高櫃：對角交叉線。施工圖慣例：櫃體白底細線（色板留在立面與三視圖）
      if (c.kind !== 'tri') {
        const fe = Dr.cabFrontEdge(c).map(([x, z]) => {
          const r = c.rot * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r);
          return [c.x + x * cs + z * sn, c.z - x * sn + z * cs];
        });
        const A = P(...fe[0]), Bq = P(...fe[1]);
        if (!c.hanging && c.kind !== 'appl' && c.fronts.some(r => !M().OPEN_ROW(r.t))) { const ix = (P(c.x, c.z)[0] - (A[0] + Bq[0]) / 2), iy = (P(c.x, c.z)[1] - (A[1] + Bq[1]) / 2), il = Math.hypot(ix, iy) || 1, d = Math.min(0.6, il * 0.15); pg.line(A[0] + ix / il * d, A[1] + iy / il * d, Bq[0] + ix / il * d, Bq[1] + iy / il * d, 0.25, Dr.PEN.ink); }   // 門片線：前緣內側細線
      }
    });
    // 吊衣櫃：吊桿＋衣架（畫在最後，才不會被上方吊櫃的虛線蓋住）
    cabs.forEach(c => Dr.rodSegs(c).forEach(sg => { const A = P(sg[0], sg[1]), B = P(sg[2], sg[3]); pg.line(A[0], A[1], B[0], B[1], sg[4] ? 0.25 : 0.12, sg[4] ? Dr.PEN.ink : Dr.PEN.mid); }));
    if (SP) { g.restore(); return s; }
    // 型號標籤最後繪製，避免被吊櫃虛線覆蓋
    if (opts.noCabInfo) { /* 不放任何櫃體文字：編號圈、型號都不畫 */ } else
    if (opts.externLabels) { /* noSched＝不列入櫃體明細表（例如廚具），圖上也不放編號圈 */ pg._cabSchedule = Dr.planCabTags(pg, cabs.filter(c => !c.noSched), P); } else
    cabs.forEach(c => {
      const wp = Dr.cabWorldPoly(c);
      const under = c.hanging && st.cabinets.some(o => !o.hanging && Math.hypot(o.x - c.x, o.z - c.z) < 300);
      const ctr = wp.reduce((a, p) => [a[0] + p[0] / wp.length, a[1] + p[1] / wp.length], [0, 0]);
      const C = P(...ctr);
      const xs = wp.map(p => P(...p)[0]), maxW = Math.max(...xs) - Math.min(...xs) - 1;
      const col = c.hanging ? Dr.PEN.mid : '#000', sub = { size: 4.6, color: '#555' };
      const lines = Dr.nameLines(M().cabName(c)).map(t => ({ t, size: 5.8, bold: true, color: col }));
      if (c.kind === 'appl') lines.push({ ...sub, t: `${D.APPL_TYPES[c.at]}　${c.w}×${c.d}` });
      else if (c.kind === 'desk') lines.push({ ...sub, t: `${c.w}×${M().footDepth(c)}　${c.topColor}　${window.Pricing.deskMatName(c.deskMat)}${c.thick}` });
      else if (!c.hanging) lines.push({ ...sub, t: `${c.bodyColor}${c.fronts.some(r => !M().OPEN_ROW(r.t)) ? '/' + c.doorColor : ''}` });
      if (c.kind === 'desk') {
        // 桌面蓋在櫃體上方：標籤移到後緣（靠牆側），避免壓到櫃體標籤
        const fe = Dr.cabFrontEdge(c).map(([x, z]) => { const r = c.rot * Math.PI / 180; return P(c.x + x * Math.cos(r) + z * Math.sin(r), c.z - x * Math.sin(r) + z * Math.cos(r)); });
        const F = [(fe[0][0] + fe[1][0]) / 2, (fe[0][1] + fe[1][1]) / 2], vx = C[0] - F[0], vy = C[1] - F[1], L = Math.hypot(vx, vy) || 1;
        const t = Math.max(0, L - 3.2) / L;
        Dr.tagLines(pg, C[0] + vx * t, C[1] + vy * t, [{ ...lines[0], t: `${lines[0].t}　${lines[1].t}` }], maxW);
        return;
      }
      // 吊櫃在其他櫃體正上方：標籤移到下方櫃體前緣外側（地板上），避免和下方櫃體標籤重疊
      const base = c.hanging ? st.cabinets.find(o => !o.hanging && o.kind !== 'desk' && o.kind !== 'appl' && Math.hypot(o.x - c.x, o.z - c.z) < 400) : null;
      if (base) {
        const r = base.rot * Math.PI / 180, fe = Dr.cabFrontEdge(base).map(([x, z]) => P(base.x + x * Math.cos(r) + z * Math.sin(r), base.z - x * Math.sin(r) + z * Math.cos(r)));
        const F = [(fe[0][0] + fe[1][0]) / 2, (fe[0][1] + fe[1][1]) / 2], Cb = P(base.x, base.z), vx = F[0] - Cb[0], vy = F[1] - Cb[1], L = Math.hypot(vx, vy) || 1;
        Dr.tagLines(pg, F[0] + vx / L * 4.5, F[1] + vy / L * 4.5, lines, maxW * 1.4);
        return;
      }
      Dr.tagLines(pg, C[0], C[1] + (c.hanging && under ? 5.2 : 0), lines, maxW);
    });
    if (ELEV_MARKS && !CEIL) ELEV_MARKS.forEach(f => f());
    if (CEIL) { if (st.room && window.Ceiling) window.Ceiling.drawLegend(pg, st.room, box.x1 - 50, box.y0 + 4, LAYER); pg.text(box.x0 + 2, box.y1 - 3, `${{ ceiling: '天花板配置圖', lights: '燈具配置圖', hvac: '空調配置圖', power: '插座配置圖' }[LAYER]}　比例 1:${s}　單位 cm`, { size: 6.5, color: '#69727d' }); return s; }
    // 圖例
    const lx = box.x0 + 2, ly = box.y1 - 12;
    if (!opts.noCabInfo) { pg.rect(lx, ly, 6, 3.5, { fill: '#ffffff', w: 0.3, color: Dr.PEN.ink }); pg.text(lx + 8, ly + 3, '地櫃 / 高櫃', { size: 6.5 });
    pg.rect(lx + 44, ly, 6, 3.5, { w: 0.3, color: Dr.PEN.mid, dash: [1.2, 0.8] }); pg.line(lx + 44, ly, lx + 50, ly + 3.5, 0.15, Dr.PEN.grey); pg.line(lx + 44, ly + 3.5, lx + 50, ly, 0.15, Dr.PEN.grey); pg.text(lx + 52, ly + 3, '吊櫃（虛線）', { size: 6.5 }); }
    if (!opts.clean) { pg.rect(lx + 76, ly, 6, 3.5, { fill: Dr.PEN.wallLock, w: 0.25 }); pg.text(lx + 84, ly + 3, '已鎖定牆面', { size: 6.5 }); }
    pg.text(lx, ly + 9, `比例 1:${s}　單位 cm${st.room ? '　地板：' + M().floorDef(st.room).name : ''}`, { size: 6.5, color: '#69727d' });
    return s;
  };

  /* 立面的「面」：站在房間裡朝某個方向看到的完整一面——同一個房間裡朝向相同（10° 內）的牆合成一個面，
     中間有凹凸轉折（例如牆面 5、7、9 被兩小段垂直的牆隔開）也算同一面，不再一段牆出一張。
     回傳 [{ key, walls:[牆 index…], segs:[{ i, left, width, depth }], wi（虛擬的整面牆：p 在最左最深處、dir＝往右、len＝總寬）, off（整面都刪除）, on（要出圖） }]
     要不要出圖沿用牆上的 elev 旗標：面裡只要有一面牆沒被關掉就出圖；切換時整個面一起切 */
  Dr.roomFaces = function (room) {
    const groups = [];
    room.points.forEach((_, i) => {
      const wi = M().wallInfo(room, i); if (wi.len < 1) return;
      let g = groups.find(q => q.nIn[0] * wi.nIn[0] + q.nIn[1] * wi.nIn[1] > 0.985);
      if (!g) { g = { nIn: wi.nIn.slice(), walls: [] }; groups.push(g); }
      g.walls.push(i);
    });
    return groups.map(g => {
      const nIn = g.nIn, nOut = [-nIn[0], -nIn[1]], right = [-nOut[1], nOut[0]];
      const R = p => p[0] * right[0] + p[1] * right[1], Dp = p => p[0] * nIn[0] + p[1] * nIn[1];
      let lo = Infinity, hi = -Infinity, back = Infinity;
      const segs = g.walls.map(i => { const wi = M().wallInfo(room, i), a = R(wi.p), b = R(wi.q); lo = Math.min(lo, a, b); hi = Math.max(hi, a, b); back = Math.min(back, Dp(wi.p), Dp(wi.q)); return { i, a: Math.min(a, b), b: Math.max(a, b), d: (Dp(wi.p) + Dp(wi.q)) / 2 }; });
      const p = [right[0] * lo + nIn[0] * back, right[1] * lo + nIn[1] * back], L = hi - lo, q = [p[0] + right[0] * L, p[1] + right[1] * L];
      segs.forEach(sg => { sg.left = sg.a - lo; sg.width = sg.b - sg.a; sg.depth = sg.d - back; });
      segs.sort((a, b) => a.left - b.left);
      const live = segs.filter(sg => !room.walls[sg.i].off);
      const main = live.slice().sort((a, b) => b.width - a.width)[0];
      return { key: room.walls[g.walls[0]].id, walls: g.walls, segs, main: main ? main.i : g.walls[0], wi: { p, q, dir: right, len: L, nIn, nOut, mid: [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2] },
        off: !live.length, on: live.some(sg => room.walls[sg.i].elev !== false), name: live.map(sg => 'W' + (sg.i + 1)).join('＋') };
    });
  };
  // 活動家具／軟裝：不進立面圖（平面圖照常畫）。固定的設備（廚具、衛浴、門片、固定牆板、外掛門組、窗簾、吸頂／壁燈／吊燈）不算
  const LOOSE = new Set(['bed', 'nightstand', 'sofa', 'coffeetable', 'sidetable', 'diningtable', 'chair', 'barstool', 'armchair', 'studydesk', 'tvstand', 'wardrobe', 'sofabed', 'footstool', 'daybed', 'dresser', 'drawers', 'bartable', 'bench', 'stool', 'officechair', 'bookcase', 'shelf', 'shoecab',
    'kidsbed', 'bunkbed', 'cot', 'changingtable', 'highchair', 'kidsdesk', 'kidstable', 'kidschair', 'kidsstorage', 'lamp_table', 'lamp_floor', 'lamp_portable']);
  Dr.isLoose = cab => !!cab && cab.kind === 'appl' && LOOSE.has(cab.at);
  const isFace = i => !!i && typeof i === 'object';
  const WI = (room, i) => isFace(i) ? i.wi : M().wallInfo(room, i);
  // 取得靠此牆（或此面）的櫃體與其左側位置
  Dr.wallCabinets = function (st, i) {
    if (isFace(i)) {   // 面：各段牆的櫃體合在一起，位置換成從整面左端起算
      const f = i, rt = f.wi.dir, seen = new Set(), list = [];
      f.segs.forEach(sg => { if (st.room.walls[sg.i].off) return; Dr.wallCabinets(st, sg.i).list.forEach(l => { if (seen.has(l.cab)) return; seen.add(l.cab); list.push({ cab: l.cab, left: (l.cab.x - f.wi.p[0]) * rt[0] + (l.cab.z - f.wi.p[1]) * rt[1] - l.cab.w / 2 }); }); });
      return { wi: f.wi, list, base: 0, right: rt };
    }
    const room = st.room, wi = M().wallInfo(room, i);
    const right = [-wi.nOut[1], wi.nOut[0]];
    const sP = 0, sQ = (wi.q[0] - wi.p[0]) * right[0] + (wi.q[1] - wi.p[1]) * right[1];
    const base = Math.min(sP, sQ);
    const faceRot = Math.atan2(wi.nIn[0], wi.nIn[1]) * 180 / Math.PI;
    const list = [];
    st.cabinets.forEach(c => {
      const dr = ((c.rot - faceRot) % 360 + 540) % 360 - 180;
      if (Math.abs(dr) > 2) return;
      const fd = c.kind === 'corner' ? c.w : c.d;
      const dist = (c.x - wi.p[0]) * wi.nIn[0] + (c.z - wi.p[1]) * wi.nIn[1] - fd / 2;
      if (dist < -60 || dist > 250) return;
      const sc = (c.x - wi.p[0]) * right[0] + (c.z - wi.p[1]) * right[1] - base;
      const left = sc - c.w / 2;
      if (left > wi.len + 10 || left + c.w < -10) return;
      list.push({ cab: c, left });
    });
    return { wi, list, base, right };
  };

  /* 立面圖的周邊環境：站在房間裡看向這面牆時，除了貼牆的櫃體（wallCabinets）之外還看得到的物件——
     側牆櫃體的側面、房間中間的家具、獨立門片／固定牆板／外掛門組等。由遠到近排序，畫的時候近的蓋住遠的。
     不畫：背靠其他牆、正面朝向這面牆的物件（例如對面牆的衣櫃），它們在觀看者背後，畫了會整片擋住。
     回傳 [{ cab, sc（中心沿牆位置，從左起算）, dist（離牆距離）, view（給 Model.outline2D 的視角）}] */
  Dr.wallOthers = function (st, i) {
    const room = st.room, { wi, list, base, right } = Dr.wallCabinets(st, i);
    const own = new Set(list.map(l => l.cab)), out = [];
    const segDist = (p, a, b) => { const dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1))); return Math.hypot(p[0] - a[0] - dx * t, p[1] - a[1] - dy * t); };
    st.cabinets.forEach(c => {
      if (own.has(c) || !M().pointInPoly(c.x, c.z, room.points)) return;
      const dist = (c.x - wi.p[0]) * wi.nIn[0] + (c.z - wi.p[1]) * wi.nIn[1];
      if (dist <= 0) return;
      const r = c.rot * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), ex = [cs, -sn], ez = [sn, cs], fd = M().footDepth(c);
      const hx = [ex[0] * right[0] + ex[1] * right[1], ez[0] * right[0] + ez[1] * right[1]];
      const dz = [ex[0] * wi.nIn[0] + ex[1] * wi.nIn[1], ez[0] * wi.nIn[0] + ez[1] * wi.nIn[1]];
      const sc = (c.x - wi.p[0]) * right[0] + (c.z - wi.p[1]) * right[1] - base;
      const hw = Math.abs(hx[0]) * c.w / 2 + Math.abs(hx[1]) * fd / 2;
      if (sc + hw < 0 || sc - hw > wi.len) return;
      if (dz[1] < -0.7) {   // 正面朝向這面牆：背靠別面牆的不畫
        const back = M().toWorld(c, 0, -fd / 2);
        if (room.walls.some((w, j) => { if (isFace(i) ? i.walls.includes(j) : j === i) return false; const q = M().wallInfo(room, j); return segDist(back, q.p, q.q) < 300; })) return;
      }
      out.push({ cab: c, sc, dist, view: { hx, dz } });
    });
    return out.sort((a, b) => a.dist - b.dist);
  };
  // 天花板在立面上的範圍：{ h 基本高, zones:[{ left, width, h, kind, name }] }；沒做天花板回傳 null
  Dr.wallCeiling = function (st, i) {
    const room = st.room, c = room.ceiling;
    if (!c || c.on === false || !(c.h > 0) || c.h >= room.height) return null;
    const wi = WI(room, i), right = [-wi.nOut[1], wi.nOut[0]];
    const base = Math.min(0, (wi.q[0] - wi.p[0]) * right[0] + (wi.q[1] - wi.p[1]) * right[1]);
    const K = (window.Ceiling && window.Ceiling.KINDS) || {};
    const zones = [];
    (c.zones || []).forEach(zn => {
      if (!zn.pts || zn.pts.length < 3 || !(zn.h > 0) || zn.h === c.h) return;
      const ss = zn.pts.map(q => (q[0] - wi.p[0]) * right[0] + (q[1] - wi.p[1]) * right[1] - base);
      const l = Math.max(0, Math.min(...ss)), r = Math.min(wi.len, Math.max(...ss));
      if (r - l < 5) return;
      zones.push({ left: l, width: r - l, h: Math.min(zn.h, room.height), kind: zn.kind, name: zn.label || K[zn.kind] || '' });
    });
    return { h: c.h, zones };
  };
  /* 天花板角材骨架（立面用，比照木作天花施工圖）：樓板下一支橫角材、板上一支橫角材、中間每 1.2 台尺一支吊筋，最下面是封板；
     高度不同的區段（降板／包樑／較高區）各自一組，交界處畫立板。回傳 [[x, y, w, h]]（mm，x 從牆左起算，y 從地坪往上） */
  Dr.ceilingFrame = function (ceil, L, H) {
    const S = 30, Bd = 9, PITCH = 364, xs = new Set([0, L]);
    ceil.zones.forEach(z => { xs.add(z.left); xs.add(z.left + z.width); });
    const bp = [...xs].filter(x => x >= 0 && x <= L).sort((a, b) => a - b), ivs = [];
    for (let k = 0; k < bp.length - 1; k++) {
      const a = bp[k], b = bp[k + 1]; if (b - a < 1) continue;
      const m = (a + b) / 2, cov = ceil.zones.filter(z => m > z.left && m < z.left + z.width);
      const drops = cov.filter(z => z.h < ceil.h), ups = cov.filter(z => z.h > ceil.h);
      const h = drops.length ? Math.min(...drops.map(z => z.h)) : ups.length ? Math.max(...ups.map(z => z.h)) : ceil.h;
      const last = ivs[ivs.length - 1]; if (last && last.h === h) last.b = b; else ivs.push({ a, b, h });
    }
    const rects = [], framed = v => H - v.h >= 2 * S + Bd + 10;
    if (ivs.some(framed)) rects.push([0, H - S, L, S]);                       // 樓板下橫角材
    ivs.forEach((v, k) => {
      rects.push([v.a, v.h, v.b - v.a, Bd, 'board']);                         // 封板
      const nx = ivs[k + 1];
      if (nx && nx.h !== v.h) { const lo = Math.min(v.h, nx.h), hi = Math.max(v.h, nx.h); rects.push([v.b - Bd / 2, lo, Bd, hi - lo + Bd, 'board']); }   // 高低差立板
      if (!framed(v)) return;
      rects.push([v.a, v.h + Bd, v.b - v.a, S]);                              // 板上橫角材
      if (v.b - v.a < 2 * S) return;
      const y0 = v.h + Bd + S, y1 = H - S, n = Math.max(1, Math.round((v.b - v.a - S) / PITCH));
      for (let j = 0; j <= n; j++) { const hx = v.a + (v.b - v.a - S) * j / n; rects.push([hx, y0, S, y1 - y0]); rects.push([hx, y1, S, S, 'x']); rects.push([hx, v.h + Bd, S, S, 'x']); }   // 吊筋＋上下兩端的角材斷面（方框打叉）
    });
    return rects;
  };
  // 貼著此牆（300 mm 內）的樑柱在立面上的範圍：left／width 為從左邊起算（已裁到牆長內），y0／y1 為高度
  Dr.wallStructs = function (st, i) {
    if (isFace(i)) {   // 面：各段牆的樑柱合在一起
      const best = new Map();
      i.segs.forEach(sg => { if (st.room.walls[sg.i].off) return; Dr.wallStructs(st, sg.i).forEach(q => { const v = { ...q, left: q.left + sg.left }, o = best.get(q.s.id); if (!o || v.width > o.width) best.set(q.s.id, v); }); });
      return [...best.values()];
    }
    const room = st.room, wi = M().wallInfo(room, i), right = [-wi.nOut[1], wi.nOut[0]];
    const base = Math.min(0, (wi.q[0] - wi.p[0]) * right[0] + (wi.q[1] - wi.p[1]) * right[1]);
    const out = [];
    M().structBoxes(room).forEach(b => {
      const ss = b.poly.map(q => (q[0] - wi.p[0]) * right[0] + (q[1] - wi.p[1]) * right[1] - base), ds = b.poly.map(q => (q[0] - wi.p[0]) * wi.nIn[0] + (q[1] - wi.p[1]) * wi.nIn[1]);
      if (Math.min(...ds) > 300 || Math.max(...ds) < -50) return;
      const l = Math.max(0, Math.min(...ss)), r = Math.min(wi.len, Math.max(...ss));
      if (r - l < 5) return;
      out.push({ s: b.s, left: l, width: r - l, y0: b.y0, y1: b.y1, name: M().structName(room, b.s) });
    });
    return out;
  };
  Dr.elevation = function (pg, st, i, box, opt = {}) {
    const room = st.room;
    // 活動家具（床組、沙發、桌椅、活動櫃、檯燈…）不畫進立面圖：立面只留固定的木作、系統櫃與設備
    const WC = Dr.wallCabinets(st, i), { wi, base, right } = WC, list = WC.list.filter(l => !Dr.isLoose(l.cab));
    const L = wi.len, H = room.height;
    // 版面由上到下：局部平面（與立面同寬、同比例，牆在上、室內在下）→ 引線說明 → 總長標註 → 立面 → 分段標註
    const FACE = isFace(i) ? i : null;
    const Tw = room.thickness, deep = Math.max(0, ...list.map(l => M().footDepth(l.cab))) + (FACE ? Math.max(0, ...FACE.segs.map(sg => sg.depth)) : 0);
    const stripD = Tw + Math.min(1600, Math.max(700, deep + 450));
    const NOTE = 24, TOPDIM = 12, BOT = 22;
    const s = Dr.fitScale(L + 1400, H + 150 + stripD, box.x1 - box.x0, box.y1 - box.y0 - NOTE - TOPDIM - BOT - 4);
    const W = L / s, Hh = H / s, slabH = Math.max(2, 150 / s);
    const x0 = (box.x0 + box.x1) / 2 - W / 2;
    const totalH = stripD / s + NOTE + TOPDIM + slabH + Hh + BOT;
    const sy0 = Math.max(box.y0 + 2, (box.y0 + box.y1) / 2 - totalH / 2);
    const noteY = sy0 + stripD / s + 2.5;
    const y0 = sy0 + stripD / s + NOTE + TOPDIM + slabH + Hh;
    { // 局部平面
      const PP = (x, z) => { const dx = x - wi.p[0], dz = z - wi.p[1]; return [x0 + (dx * right[0] + dz * right[1] - base) / s, sy0 + (Tw + dx * wi.nIn[0] + dz * wi.nIn[1]) / s]; };
      const ext = Tw / s + 1;
      Dr.plan(pg, st, null, { strip: { P: PP, s, clip: [x0 - ext, sy0, W + 2 * ext, stripD / s] } });
    }
    pg.rect(x0, y0 - Hh, W, Hh, { w: 0.25, fill: '#ffffff', color: '#000000' });   // 剖到的牆／樓板輪廓
    // 剖切：兩側牆與樓板以斜線表示（比照施工圖），地坪線加粗
    { const T = Math.max(2, room.thickness / s), slab = Math.max(2, 150 / s);
      Dr.hatch(pg, x0 - T, y0 - Hh - slab, T, Hh + slab); Dr.hatch(pg, x0 + W, y0 - Hh - slab, T, Hh + slab); Dr.hatch(pg, x0, y0 - Hh - slab, W, slab); }
    pg.line(x0 - 8, y0, x0 + W + 8, y0, 0.35, '#000000');   // 地坪線
    // 面裡各段牆的交界（前後有落差的轉折）：畫一條直線
    if (FACE) FACE.segs.forEach(sg => [sg.left, sg.left + sg.width].forEach(xx => { if (xx > 5 && xx < L - 5) pg.line(x0 + xx / s, y0 - Hh, x0 + xx / s, y0, 0.2, '#000000'); }));
    // 門窗
    (FACE ? FACE.segs.filter(sg => !room.walls[sg.i].off).map(sg => ({ w: room.walls[sg.i], k: M().wallInfo(room, sg.i), sh: sg.left })) : [{ w: room.walls[i], k: wi, sh: 0 }]).forEach(({ w: wl, k: wk, sh }) => wl.openings.forEach(o => {
      const sA = sh + ((wk.dir[0] * right[0] + wk.dir[1] * right[1]) > 0 ? o.offset : wk.len - o.offset - o.width);
      const ox = x0 + sA / s, ow = o.width / s, oy = y0 - (o.sill + o.height) / s, oh = o.height / s;
      pg.rect(ox, oy, ow, oh, { w: 0.35, fill: '#ffffff' });
      if (o.type === 'window') { pg.line(ox + ow / 2, oy, ox + ow / 2, oy + oh, 0.15); pg.line(ox, oy + oh / 2, ox + ow, oy + oh / 2, 0.15); }
      else { pg.line(ox, oy, ox + ow, oy + oh / 2, 0.12, '#8a7a66', [1.2, 0.8]); pg.line(ox, oy + oh, ox + ow, oy + oh / 2, 0.12, '#8a7a66', [1.2, 0.8]); }
      pg.text(ox + ow / 2, oy - 1.2, `${o.type === 'door' ? '門' : '窗'} ${Dr.cm(o.width)}×${Dr.cm(o.height)}${o.sill ? ' 抬高' + Dr.cm(o.sill) : ''}`, { size: 5.5, align: 'center', color: '#69727d' });
    }));
    // 天花板：以角材骨架呈現（樓板下橫角材、吊筋、板上橫角材、封板），降板／包樑／較高區各自一組
    const ceil = Dr.wallCeiling(st, i);
    if (ceil) {
      Dr.ceilingFrame(ceil, L, H).forEach(r => {
        const rx = x0 + r[0] / s, ry = y0 - (r[1] + r[3]) / s, rw = r[2] / s, rh = r[3] / s;
        pg.rect(rx, ry, rw, rh, { w: r[4] === 'board' ? 0.2 : 0.1, fill: '#ffffff', color: '#000000' });
        if (r[4] === 'x') { pg.line(rx, ry, rx + rw, ry + rh, 0.1, '#000000'); pg.line(rx + rw, ry, rx, ry + rh, 0.1, '#000000'); }   // 角材斷面：方框打叉
      });
      ceil.zones.forEach(zn => pg.text(x0 + (zn.left + zn.width / 2) / s, y0 - zn.h / s + 2.6, `${zn.name} H${Dr.cm(zn.h)}`, { size: 4.8, align: 'center', color: '#3d4550' }));
      if (!ceil.zones.some(z => z.left <= 1 && z.left + z.width > 300)) pg.text(x0 + 1.5, y0 - ceil.h / s + 2.8, `天花板 H${Dr.cm(ceil.h)}`, { size: 5, color: '#3d4550' });   // 左端被降板等蓋住時不標基本高度
    }
    // 樑柱：樑在前、柱在後，灰底；櫃體畫在它們前面
    Dr.wallStructs(st, i).sort((a, b) => (a.s.kind === 'col' ? 1 : 0) - (b.s.kind === 'col' ? 1 : 0)).forEach(q => {
      const sx = x0 + q.left / s, sw = q.width / s, sy = y0 - q.y1 / s, sh = (q.y1 - q.y0) / s;
      pg.rect(sx, sy, sw, sh, { w: 0.35, fill: q.s.kind === 'col' ? '#dcdfe3' : '#e9e4f1', color: '#3d4550' });
      if (q.s.kind === 'col') pg.text(sx + sw / 2, y0 - Hh / 2, `${q.name} ${Dr.cm(q.s.w)}×${Dr.cm(q.s.d)}`, { size: 5.2, align: 'center', color: '#3d4550' });
      else pg.text(sx + sw / 2, sy + sh / 2 + 1.5, `${q.name} 樑深${Dr.cm(q.s.drop)}　樑下${Dr.cm(Math.round(q.y0))}`, { size: 5.2, align: 'center', color: '#5a3d8a' });
    });
    const lay = c => c.hanging ? 3 : c.kind === 'appl' ? 2 : c.kind === 'desk' ? 1 : 0;
    list.sort((a, b) => lay(a.cab) - lay(b.cab));
    const notes = [];
    list.forEach(({ cab, left }) => {
      Dr.cabFront(pg, cab, x0 + left / s, y0, s, { inside: !!opt.inside });
      if (cab.kind !== 'appl' && cab.kind !== 'desk') pg.rect(x0 + left / s, y0 - (cab.y + cab.h) / s, cab.w / s, cab.h / s, { w: 0.2, color: '#000000' });   // 櫃體外框 0.2，內部門片層板細線
      // 說明文字：灰字＋引線，排在局部平面與立面之間
      const hh = cab.kind === 'desk' ? cab.thick : cab.h;
      const nx = x0 + (left + cab.w * 0.5) / s, ny = y0 - (cab.y + hh * (cab.kind === 'desk' ? 0.5 : 0.6)) / s;
      let lines;
      if (cab.kind === 'appl') lines = [`${cab.code} ${D.APPL_TYPES[cab.at] || ''}`];
      else if (cab.kind === 'desk') lines = [`${window.Pricing.describe(cab).split('　')[0]}  ${cab.topColor}`];
      else lines = [M().cabName(cab), `${cab.bodyColor}${cab.fronts.some(r => !M().OPEN_ROW(r.t)) ? '/' + cab.doorColor : ''}`];
      notes.push({ x: nx, y: ny, lines });
    });
    // 周邊環境：側牆櫃體的側面、房間中間的家具、獨立門片…（由遠到近，黑色實線、外輪廓較粗，裁在牆面範圍內）
    //   家具、椅子、燈具等軟裝（非系統櫃）：淡色虛線、不鋪白底，不會遮住後面的櫃體
    //   只畫牆前「局部平面看得到的深度」以內的東西（最靠牆的一緣在範圍內）：房間另一頭、站的人背後的櫃體不該出現在這面立面上
    const reach = stripD - Tw;
    Dr.wallOthers(st, i).filter(o => !Dr.isLoose(o.cab) && o.dist - (Math.abs(o.view.dz[0]) * o.cab.w / 2 + Math.abs(o.view.dz[1]) * M().footDepth(o.cab) / 2) < reach).forEach(o => {
      const ok = Dr.outline(pg, o.cab, o.view, (X, Y) => [x0 + (o.sc + X) / s, y0 - Y / s], 0.1, [x0, y0 - Hh, W, Hh], null, o.cab.kind === 'appl');
      // 相鄰牆的櫃體側面：加一則說明，免得看不出這塊是什麼
      if (ok && o.cab.kind !== 'appl' && o.sc > 0 && o.sc < L) notes.push({ x: x0 + o.sc / s, y: y0 - (o.cab.y + (o.cab.kind === 'desk' ? o.cab.thick : o.cab.h) * 0.5) / s, lines: [M().cabName(o.cab), '（相鄰牆的櫃體，側面）'] });
    });
    Dr.leaderNotes(pg, notes, noteY, 3, box.x1 + 40);
    // 標註
    Dr.dim(pg, x0, y0 - Hh, x0 + W, y0 - Hh, Math.round(L) + '', -5 - slabH, { size: 9 });
    if (ceil) Dr.dim(pg, x0 + W, y0, x0 + W, y0 - ceil.h / s, Math.round(ceil.h) + '', 8 + Tw / s, { size: 8 });
    Dr.dim(pg, x0 + W, y0, x0 + W, y0 - Hh, H + '', 16 + Tw / s, { size: 9 });
    const floor = list.filter(l => !l.cab.hanging && l.cab.kind !== 'desk' && (l.cab.kind !== 'appl' || l.cab.mount === 'floor')).sort((a, b) => a.left - b.left);
    if (floor.length) {
      let cur = 0;
      floor.forEach(({ cab, left }) => {
        if (left - cur > 5) Dr.dim(pg, x0 + cur / s, y0, x0 + left / s, y0, Math.round(left - cur) + '', 9, { size: 8 });
        Dr.dim(pg, x0 + left / s, y0, x0 + (left + cab.w) / s, y0, cab.w + '', 9, { size: 8 });
        cur = Math.max(cur, left + cab.w);
      });
      if (L - cur > 5) Dr.dim(pg, x0 + cur / s, y0, x0 + W, y0, Math.round(L - cur) + '', 9, { size: 8 });
    }
    const hs = [...new Set(list.map(l => l.cab))];
    const tallest = hs.filter(c => !c.hanging).sort((a, b) => (b.y + b.h) - (a.y + a.h))[0];
    if (tallest) Dr.dim(pg, x0, y0, x0, y0 - (tallest.y + tallest.h) / s, (tallest.y + tallest.h) + '', -8 - Tw / s, { size: 8 });
    return { s, count: list.length, cabs: list.map(l => l.cab) };
  };

  window.Drawings = Dr;
})();
