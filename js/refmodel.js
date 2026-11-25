/* 3D 參考模型：匯入別的軟體(SketchUp 等)匯出的通用 3D 檔(GLB／glTF／DAE／OBJ／STL／FBX／PLY)，
   當成半透明／實體參考放進 3D 場景對照著畫，不是可編輯的系統櫃。
   重點：只存在這次操作的記憶體裡，不寫進專案 .json、不進復原、不出現在報價單與圖面——
   因為這類檔可能很大(幾百 MB)，塞進專案檔會爆掉。關掉網站就要重新匯入。
   單位：各軟體匯出單位不一(公尺／公分／英吋)，載入後量尺寸自動猜一個合理縮放，再讓使用者填實際寬度(mm)微調。 */
(function () {
  const $ = s => document.querySelector(s);
  const UI = () => window.App && window.App.ui;
  let THREE = null;
  const items = [];   // { id, name, obj(THREE.Object3D), base:{w,d,h}, scale, x, z, rot, opacity, visible }
  let seq = 0;

  const EXT_LOADER = {
    glb: ['GLTFLoader', 'GLTFLoader'], gltf: ['GLTFLoader', 'GLTFLoader'],
    dae: ['ColladaLoader', 'ColladaLoader'], obj: ['OBJLoader', 'OBJLoader'],
    stl: ['STLLoader', 'STLLoader'], fbx: ['FBXLoader', 'FBXLoader'],
    ply: ['PLYLoader', 'PLYLoader']
  };
  const ACCEPT = '.glb,.gltf,.dae,.obj,.stl,.fbx,.ply';

  async function three() { if (!THREE) THREE = await import('three'); return THREE; }
  async function loaderFor(ext) {
    const L = EXT_LOADER[ext]; if (!L) return null;
    const mod = await import('three/addons/loaders/' + L[0] + '.js');
    return new mod[L[1]]();
  }

  // 載入器各自回傳不同結構，統一取出一個 Object3D
  function rootOf(ext, result) {
    if (ext === 'glb' || ext === 'gltf') return result.scene || result.scenes && result.scenes[0];
    if (ext === 'dae' || ext === 'fbx') return result.scene || result;
    if (ext === 'stl' || ext === 'ply') {   // 這兩種只有幾何，要自己包材質
      const geo = result; geo.computeVertexNormals();
      return new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xc9ccd1, roughness: 0.85, metalness: 0.0 }));
    }
    return result;   // OBJ 直接是 Group
  }

  const RefModel = {};

  RefModel.import = function () { const inp = $('#fileRefModel'); if (inp) inp.click(); };

  RefModel.load = async function (file) {
    if (!file) return;
    const ext = (file.name.split('.').pop() || '').toLowerCase();
    if (!EXT_LOADER[ext]) { UI().alert('不支援的格式', `參考模型只支援 ${ACCEPT}。\n如果是 SketchUp(.skp)，請在 SketchUp 裡匯出成 DAE 或 glTF(.glb) 再匯入。`); return; }
    const big = file.size > 80 * 1024 * 1024;
    if (big && !await UI().confirm('檔案較大', `這個檔有 ${(file.size / 1048576).toFixed(0)} MB，載入可能很慢甚至讓瀏覽器變卡或當掉。要繼續嗎？`)) return;
    App.busy(true, '載入 3D 參考模型…');
    try {
      await three();
      const loader = await loaderFor(ext);
      const url = URL.createObjectURL(file);
      let result;
      try { result = await new Promise((res, rej) => loader.load(url, res, undefined, rej)); }
      finally { URL.revokeObjectURL(url); }
      const root = rootOf(ext, result);
      if (!root) throw new Error('檔案裡找不到可顯示的模型');

      // 置中、落地；關閉陰影(參考模型不投影，省效能)；半透明讓它不擋住櫃體
      root.updateMatrixWorld(true);
      const box = new THREE.Box3().setFromObject(root);
      if (box.isEmpty()) throw new Error('模型是空的或無法解析');
      const size = box.getSize(new THREE.Vector3()), ctr = box.getCenter(new THREE.Vector3());
      const wrap = new THREE.Group();
      root.position.sub(new THREE.Vector3(ctr.x, box.min.y, ctr.z));   // XZ 置中、底部貼地
      wrap.add(root);
      wrap.traverse(o => {
        if (!o.isMesh) return;
        o.castShadow = o.receiveShadow = false;
        const mats = Array.isArray(o.material) ? o.material : [o.material];
        mats.forEach(m => { if (m) { m.transparent = true; m.opacity = 0.6; m.depthWrite = false; m.side = THREE.DoubleSide; } });
      });
      wrap.userData.isRef = true;

      // 單位自動猜：最大邊 < 100 當公尺(×1000)、< 2000 當公分(×10)、否則當 mm
      const maxDim = Math.max(size.x, size.y, size.z) || 1;
      const guess = maxDim < 100 ? 1000 : maxDim < 2000 ? 10 : 1;
      const it = { id: 'ref' + (++seq), name: file.name, obj: wrap, base: { w: size.x, d: size.z, h: size.y }, scale: guess, x: 0, z: 0, rot: 0, opacity: 0.6, visible: true };
      items.push(it);
      apply(it);
      window.Viewer.refGroup().add(wrap);
      window.Viewer.zoomExtents([1, 0.8, 1.15]);
      UI().refresh();
      App.toast(`已匯入參考模型「${file.name}」；可在右側「空間」面板下方調整位置、大小、透明度`);
    } catch (e) {
      console.error(e);
      UI().alert('載入失敗', (e && e.message || String(e)) + '\n\n建議請對方改匯出成 .glb(單一檔、最穩定) 或 .dae。');
    } finally { App.busy(false); }
  };

  function apply(it) {
    it.obj.visible = it.visible;
    it.obj.position.set(it.x, 0, it.z);
    it.obj.rotation.y = -(it.rot || 0) * Math.PI / 180;
    it.obj.scale.setScalar(it.scale);
    it.obj.traverse(o => {
      if (!o.isMesh) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      mats.forEach(m => { if (m) m.opacity = it.opacity; });
    });
  }

  RefModel.has = () => items.length > 0;

  /* ---------- 屬性面板(空間區塊內) ---------- */
  RefModel.panel = function () {
    const icon = UI().icon, esc = UI().esc;
    let html = `<div class="sec"><div class="sec-title">3D 參考模型 <small>GLB／DAE／OBJ…</small></div>`;
    if (!items.length) {
      html += `<p class="muted" style="font-size:12px;margin:0 0 6px">匯入別的軟體(SketchUp 等)匯出的 3D 檔當對照。<b>SketchUp 的 .skp 要先在 SketchUp 裡匯出成 DAE 或 glTF(.glb)</b>。只在這次操作顯示，不會存進專案檔。</p>
        <div class="btn-row"><button class="btn small" data-a="rm-import">${icon('image')}匯入 3D 參考模型</button></div></div>`;
      return html;
    }
    items.forEach(it => {
      const W = Math.round(it.base.w * it.scale), D = Math.round(it.base.d * it.scale), H = Math.round(it.base.h * it.scale);
      html += `<div class="ref-item" style="border:1px solid var(--line-2);border-radius:6px;padding:8px;margin-bottom:8px">
        <div style="display:flex;align-items:center;gap:6px;margin-bottom:6px"><b style="flex:1;font-size:12px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(it.name)}</b>
          <button class="btn small" data-a="rm-toggle" data-id="${it.id}">${it.visible ? '隱藏' : '顯示'}</button>
          <button class="icon-btn del" data-a="rm-del" data-id="${it.id}" title="移除">${icon('x')}</button></div>
        <div class="kv">
          <label>寬度</label><div class="inline"><input type="number" data-f="rm-w" data-id="${it.id}" value="${W}" min="10" step="10"><span class="unit">mm</span><span class="muted">×深${(D)} ×高${H}</span></div>
          <label>中心 X</label><div class="inline"><input type="number" data-f="rm-x" data-id="${it.id}" value="${it.x}" step="50"><span class="unit">mm</span></div>
          <label>中心 Z</label><div class="inline"><input type="number" data-f="rm-z" data-id="${it.id}" value="${it.z}" step="50"><span class="unit">mm</span></div>
          <label>旋轉</label><div class="inline"><input type="number" data-f="rm-rot" data-id="${it.id}" value="${it.rot}" step="15" min="-360" max="360"><span class="unit">°</span><button class="btn small" data-a="rm-rot90" data-id="${it.id}">⟳ 90°</button></div>
          <label>透明度</label><div class="inline"><input type="range" data-f="rm-op" data-id="${it.id}" value="${Math.round(it.opacity * 100)}" min="15" max="100" step="5"><span class="unit">${Math.round(it.opacity * 100)}%</span></div>
        </div></div>`;
    });
    html += `<div class="btn-row"><button class="btn small" data-a="rm-import">${icon('plus')}再匯入一個</button></div>
      <p class="muted" style="font-size:11.5px;margin:6px 0 0">先在參考模型上量一段已知長度，再把「寬度」調到實際尺寸就能對齊比例。參考模型不會存進專案檔，關閉網站後需重新匯入。</p></div>`;
    return html;
  };

  RefModel.click = async function (a, ds) {
    const it = ds && ds.id ? items.find(x => x.id === ds.id) : null;
    if (a === 'rm-import') { RefModel.import(); return; }
    if (a === 'rm-toggle' && it) { it.visible = !it.visible; apply(it); UI().refresh(); return; }
    if (a === 'rm-rot90' && it) { it.rot = ((it.rot || 0) + 90) % 360; apply(it); UI().refresh(); return; }
    if (a === 'rm-del' && it) {
      if (!await UI().confirm('移除參考模型', `移除「${it.name}」？(只是從畫面移除，原始檔不受影響)`)) return;
      window.Viewer.refGroup().remove(it.obj);
      it.obj.traverse(o => { if (o.geometry) o.geometry.dispose(); if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => m && m.dispose && m.dispose()); });
      items.splice(items.indexOf(it), 1); UI().refresh();
    }
  };

  RefModel.change = function (f, val, ds) {
    const it = ds && ds.id ? items.find(x => x.id === ds.id) : null; if (!it) return;
    const v = +val;
    if (f === 'rm-w') { if (!(v >= 10) || !it.base.w) return; it.scale = v / it.base.w; }
    else if (f === 'rm-x') it.x = Math.round(v || 0);
    else if (f === 'rm-z') it.z = Math.round(v || 0);
    else if (f === 'rm-rot') it.rot = ((Math.round(v) || 0) % 360 + 360) % 360;
    else if (f === 'rm-op') it.opacity = Math.max(0.15, Math.min(1, v / 100));
    apply(it);
    if (f === 'rm-w' || f === 'rm-rot' || f === 'rm-op') UI().refresh();
  };

  document.addEventListener('DOMContentLoaded', () => {
    let inp = $('#fileRefModel');
    if (!inp) { inp = document.createElement('input'); inp.type = 'file'; inp.id = 'fileRefModel'; inp.accept = ACCEPT; inp.hidden = true; document.body.appendChild(inp); }
    inp.addEventListener('change', e => { const f = e.target.files[0]; e.target.value = ''; RefModel.load(f); });
  });

  window.RefModel = RefModel;
})();
