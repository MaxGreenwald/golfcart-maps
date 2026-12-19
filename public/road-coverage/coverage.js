// /road-coverage dashboard (pages built by scripts/road_coverage.py; data in window.RC).
// Overview: coverage map, sortable, filterable, paged region table. Region page: road map drawn with public/roadrule.js,
// the same classes and styles as the main map (public/app.js and /evolution).
(function(){
  const RC = window.RC || {};
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const base = () => L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' });
  const COL = { pass: '#12a150', watch: '#e0a100', fail: '#e5484d' };

  // ---- overview ----
  if ($('usmap') && RC.regions) {
    const map = L.map('usmap', { scrollWheelZoom: false, preferCanvas: true, worldCopyJump: true });
    base().addTo(map);
    const pts = [];
    const dl = L.layerGroup();
    (RC.dealers || []).forEach(d => L.circleMarker([d[0], d[1]], { radius: 3.5, weight: 1, color: '#fff', fillColor: '#7456f1', fillOpacity: .9 })
      .bindTooltip(esc(d[2]) + '<br>' + esc(d[3]) + ', ' + esc(d[4])).addTo(dl));
    // Circles first, dealers after: preferCanvas paints later paths on top.
    // bringToFront keeps dealers on top after the checkbox removes and re-adds the layer.
    RC.regions.slice().sort((a, b) => b.mi - a.mi).forEach(r => {
      pts.push(r.c);
      L.circleMarker(r.c, { radius: Math.max(6, Math.min(18, Math.sqrt(r.mi) / 3.2)), weight: 2, color: '#fff', fillColor: COL[r.st] || COL.pass, fillOpacity: .88 })
        .bindPopup('<div class="rcpop"><b>' + esc(r.n) + '</b>' + r.mi.toLocaleString() + ' road mi, ' + r.ok.toLocaleString() + ' LSV-legal<br><a href="' + r.u + '">Open region</a></div>')
        .bindTooltip(esc(r.n)).addTo(map);
    });
    const onTop = () => { dl.addTo(map); dl.eachLayer(l => l.bringToFront()); };
    onTop();
    const fit = () => map.fitBounds(L.latLngBounds(pts.filter(p => p[1] > -130)).pad(0.08));
    fit();
    const cb = $('showDealers'); if (cb) cb.addEventListener('change', () => cb.checked ? onTop() : map.removeLayer(dl));
  }

  // ---- region table: sort + filter + 50-row pages ----
  const tbl = $('regions');
  if (tbl) {
    const body = tbl.tBodies[0], rows = Array.from(body.rows);
    const q = $('q'), stf = $('stf'), cnt = $('cnt');
    const pager = $('pager'), prev = $('pgPrev'), next = $('pgNext'), stat = $('pgStat');
    const PAGE = Math.max(1, parseInt((pager && pager.dataset.pageSize) || '50', 10) || 50);
    let page = 1;
    const matched = () => {
      const t = (q.value || '').toLowerCase().trim(), s = stf.value;
      return rows.filter(r => (!t || r.cells[0].textContent.toLowerCase().includes(t)) && (!s || r.dataset.st === s));
    };
    const paint = () => {
      const list = matched();
      const pages = Math.max(1, Math.ceil(list.length / PAGE));
      if (page > pages) page = pages;
      if (page < 1) page = 1;
      const show = new Set(list.slice((page - 1) * PAGE, page * PAGE));
      rows.forEach(r => { r.hidden = !show.has(r); });
      cnt.textContent = list.length + ' of ' + rows.length + ' regions';
      if (!pager) return;
      pager.hidden = list.length <= PAGE;
      prev.disabled = page <= 1;
      next.disabled = page >= pages;
      stat.textContent = 'Page ' + page + ' of ' + pages;
    };
    const reset = () => { page = 1; paint(); };
    q.addEventListener('input', reset);
    stf.addEventListener('change', reset);
    if (prev) prev.addEventListener('click', () => { if (page > 1) { page -= 1; paint(); } });
    if (next) next.addEventListener('click', () => { page += 1; paint(); });
    reset();
    tbl.tHead.rows[0].querySelectorAll('th').forEach((th, i) => th.addEventListener('click', () => {
      const num = th.dataset.t === 'n', asc = !th.classList.contains('asc');
      tbl.tHead.querySelectorAll('th').forEach(h => h.classList.remove('asc', 'desc')); th.classList.add(asc ? 'asc' : 'desc');
      rows.sort((a, b) => { const x = a.cells[i].dataset.v, y = b.cells[i].dataset.v; const c = num ? (+x) - (+y) : x.localeCompare(y); return asc ? c : -c; });
      rows.forEach(r => body.appendChild(r));
      reset();
    }));
  }

  // ---- region page road map ----
  if ($('rmap') && RC.region && window.GCMRule) {
    const reg = RC.region, b = reg.bbox, T = RC.tileSize || 0.1, tiles = new Set(RC.tiles || []);
    const map = L.map('rmap', { scrollWheelZoom: false, preferCanvas: true });
    base().addTo(map);
    map.fitBounds([[b[0], b[1]], [b[2], b[3]]]);
    L.rectangle([[b[0], b[1]], [b[2], b[3]]], { color: '#0b7d91', weight: 1.5, dashArray: '6 6', fill: false, interactive: false }).addTo(map);
    (RC.dealers || []).forEach(d => L.circleMarker([d[0], d[1]], { radius: 6, weight: 2, color: '#fff', fillColor: '#7456f1', fillOpacity: 1 }).bindTooltip(esc(d[2])).addTo(map));
    const STY = [{ color: '#12a150', weight: 3 }, { color: '#4cc38a', weight: 2.4, dashArray: '5 4' }, { color: '#0b9fb3', weight: 3.2 }, { color: '#e5484d', weight: 2.6, opacity: .75 }];
    const MAJOR = new Set(['path', 'cycleway', 'track', 'footway', 'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link']);
    const layer = L.layerGroup().addTo(map), cache = new Map(), drawn = new Map();
    let RULES = null, VEH = 'lsv', token = 0;
    const R = () => GCMRule.modeRule(RULES, reg, VEH);
    function cls(s, Rr) { const c0 = GCMRule.cls(s, Rr); if (s[3] === 'c') return 2;
      const unk = reg.id !== 'sd' && reg.id !== 'villages' && s[3] === 'i' && /^(secondary|tertiary|unclassified)/.test(s[1]) && c0 !== 3; return unk ? 1 : c0; }
    async function refresh() {
      if (!RULES) return;
      const my = ++token, z = map.getZoom(), bb = map.getBounds().pad(0.15), minor = z >= 14, Rr = R(), want = new Set();
      $('mapnote').textContent = minor ? 'Showing every street in view.' : 'Major roads and cart paths shown. Zoom in to see every street.';
      for (let x = Math.floor(bb.getWest() / T); x <= Math.floor(bb.getEast() / T); x++) for (let y = Math.floor(bb.getSouth() / T); y <= Math.floor(bb.getNorth() / T); y++) {
        const k = x + '_' + y; if (!tiles.has(k)) continue;
        const key = k + (minor ? 'm' : '') + VEH; want.add(key); if (drawn.has(key)) continue; drawn.set(key, null);
        let segs = cache.get(k);
        if (!segs) { try { segs = await fetch('/data/' + reg.id + '/tiles/' + k + '.json').then(r => r.json()); cache.set(k, segs); } catch (_) { drawn.delete(key); continue; } }
        if (my !== token) { drawn.delete(key); return; }
        const g = L.layerGroup();
        segs.forEach(s => { if (!minor && !MAJOR.has(s[1]) && s[3] !== 'c') return; g.addLayer(L.polyline(s[7].map(p => [p[1], p[0]]), { ...STY[cls(s, Rr)], interactive: false })); });
        drawn.set(key, g); layer.addLayer(g);
      }
      for (const [key, g] of drawn) if (!want.has(key)) { if (g) layer.removeLayer(g); drawn.delete(key); }
    }
    map.on('moveend', refresh);
    document.querySelectorAll('.seg button').forEach(btn => btn.addEventListener('click', () => {
      document.querySelectorAll('.seg button').forEach(x => x.classList.toggle('on', x === btn));
      VEH = btn.dataset.veh; layer.clearLayers(); drawn.clear(); refresh();
    }));
    fetch('/data/rules.json').then(r => r.json()).then(j => { RULES = j; refresh(); });
  }
})();
