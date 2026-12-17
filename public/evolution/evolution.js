/* /evolution: Evolution dealer locator demo (Max t718u, Dec 16 2026). Unlisted (noindex), not in the sitemap.
   Dealer list: public/evolution/dealers.json, copied from Evolution's public dealer locator.
   Legal-road colors reuse the map's own rule (roadrule.js) and the region tiles in /data/<region>/. */
(function () {
  'use strict';
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const R_MI = 3958.8, rad = x => x * Math.PI / 180;
  function miles(a, b, c, d) {
    const x = Math.sin(rad(c - a) / 2) ** 2 + Math.cos(rad(a)) * Math.cos(rad(c)) * Math.sin(rad(d - b) / 2) ** 2;
    return 2 * R_MI * Math.asin(Math.sqrt(x));
  }
  const fmtMi = m => m < 10 ? m.toFixed(1) + ' mi' : Math.round(m) + ' mi';
  const telHref = p => { const d = String(p || '').replace(/[^\d+]/g, ''); return d ? 'tel:' + d : ''; };
  const prettyPhone = p => { const d = String(p || '').replace(/\D/g, '').replace(/^1(?=\d{10}$)/, ''); return d.length === 10 ? '(' + d.slice(0, 3) + ') ' + d.slice(3, 6) + '-' + d.slice(6) : p; };
  const safeWeb = u => /^https?:\/\//i.test(String(u || '')) ? u : '';
  const dirHref = d => 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(d.lat + ',' + d.lng);

  const map = L.map('map', { zoomControl: true }).setView([38.5, -96.5], 4);
  L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; OpenStreetMap contributors' }).addTo(map);
  const roadLayer = L.layerGroup().addTo(map);
  const pinLayer = L.layerGroup().addTo(map);

  let DEALERS = [], REGIONS = [], RULES = {}, VEH = 'lsv', origin = null, selected = null, meMarker = null;
  const markers = new Map();

  function inBox(lat, lng, b) { return lat >= b[0] && lat <= b[2] && lng >= b[1] && lng <= b[3]; }
  function regionFor(d) { return REGIONS.find(r => !r.hidden && inBox(d.lat, d.lng, r.bbox)) || null; }

  // ---- legal-road overlay (same classification and styles as the main map, public/app.js) ----
  const STY = [{ color: '#12a150', weight: 3.2 }, { color: '#4cc38a', weight: 2.6, dashArray: '5 4' }, { color: '#0b9fb3', weight: 3.4 }, { color: '#e5484d', weight: 3, opacity: .75 }];
  const MAJOR = new Set(['path', 'cycleway', 'track', 'footway', 'motorway', 'motorway_link', 'trunk', 'trunk_link', 'primary', 'primary_link', 'secondary', 'secondary_link', 'tertiary', 'tertiary_link']);
  const loadedRegions = new Map(); // id -> {meta, tiles:Set, segs:Map tile->drawn layer key}
  const drawn = new Map();         // region/tile -> layer
  const ROAD_MIN_ZOOM = 11;
  async function regionData(r) {
    if (!loadedRegions.has(r.id)) loadedRegions.set(r.id, fetch('/data/' + r.id + '/index.json').then(x => x.json()).then(j => ({ meta: j.meta, tiles: new Set(j.meta.tiles), cache: new Map() })));
    return loadedRegions.get(r.id);
  }
  function ruleFor(r) { return GCMRule.modeRule(RULES, r, VEH); }
  function drawSeg(s, r, R, minor, g) {
    if (!minor && !MAJOR.has(s[1])) return;
    const unk = r.id !== 'sd' && r.id !== 'villages' && s[3] === 'i' && /^(secondary|tertiary|unclassified)/.test(s[1]) && GCMRule.cls(s, R) !== 3;
    const c0 = GCMRule.cls(s, R), c = s[3] === 'c' ? 2 : unk ? 1 : c0;
    g.addLayer(L.polyline(s[7].map(p => [p[1], p[0]]), { ...STY[c], interactive: false }));
  }
  let roadToken = 0;
  async function refreshRoads() {
    const my = ++roadToken, z = map.getZoom(), b = map.getBounds().pad(0.1);
    if (z < ROAD_MIN_ZOOM) { roadLayer.clearLayers(); drawn.clear(); $('mapNote').textContent = 'Zoom in on a mapped town to see which roads golf carts and LSVs can use.'; return; }
    const vis = REGIONS.filter(r => !r.hidden && !(b.getSouth() > r.bbox[2] || b.getNorth() < r.bbox[0] || b.getWest() > r.bbox[3] || b.getEast() < r.bbox[1]));
    $('mapNote').textContent = vis.length ? 'Green roads are legal for ' + (VEH === 'lsv' ? 'street-legal LSVs' : 'golf carts') + ' in mapped towns. Elsewhere we do not have road rules yet.'
      : 'We do not have golf cart and LSV road rules for this area yet. Dealer pins are still shown.';
    const want = new Set();
    for (const r of vis) {
      let rd; try { rd = await regionData(r); } catch (_) { continue; }
      if (my !== roadToken) return;
      const T = rd.meta.tileSize, R = ruleFor(r), minor = z >= 14;
      for (let x = Math.floor(b.getWest() / T); x <= Math.floor(b.getEast() / T); x++) for (let y = Math.floor(b.getSouth() / T); y <= Math.floor(b.getNorth() / T); y++) {
        const k = x + '_' + y; if (!rd.tiles.has(k)) continue;
        const key = r.id + '/' + k + (minor ? 'm' : '') + VEH; want.add(key);
        if (drawn.has(key)) continue;
        drawn.set(key, null);
        let segs = rd.cache.get(k);
        if (!segs) { try { segs = await fetch('/data/' + r.id + '/tiles/' + k + '.json').then(x => x.json()); rd.cache.set(k, segs); } catch (_) { drawn.delete(key); continue; } }
        if (my !== roadToken) { drawn.delete(key); return; }
        const g = L.layerGroup(); segs.forEach(s => drawSeg(s, r, R, minor, g));
        drawn.set(key, g); roadLayer.addLayer(g);
      }
    }
    for (const [key, g] of drawn) if (!want.has(key)) { if (g) roadLayer.removeLayer(g); drawn.delete(key); }
  }
  map.on('moveend zoomend', refreshRoads);

  // ---- dealers ----
  function pinIcon(sel) { return L.divIcon({ className: '', html: '<div class="pin' + (sel ? ' sel' : '') + '"></div>', iconSize: sel ? [32, 32] : [26, 26], iconAnchor: sel ? [6, 32] : [5, 26] }); }
  function drawPins() {
    pinLayer.clearLayers(); markers.clear();
    DEALERS.forEach(d => {
      const m = L.marker([d.lat, d.lng], { icon: pinIcon(selected && selected.id === d.id), title: d.name, keyboard: true, alt: d.name });
      m.on('click', () => select(d, false));
      m.addTo(pinLayer); markers.set(d.id, m);
    });
  }
  function sorted() {
    const list = DEALERS.map(d => ({ d, mi: origin ? miles(origin.lat, origin.lng, d.lat, d.lng) : null }));
    // No origin: A to Z by dealer name. Near me, a city, or a ZIP sets origin and sorts by distance.
    if (origin) list.sort((a, b) => a.mi - b.mi);
    else list.sort((a, b) => a.d.name.localeCompare(b.d.name, 'en', { sensitivity: 'base' }) || a.d.city.localeCompare(b.d.city, 'en', { sensitivity: 'base' }) || a.d.state.localeCompare(b.d.state, 'en', { sensitivity: 'base' }));
    return list;
  }
  function drawList() {
    const list = sorted(), lim = origin ? 25 : list.length;
    $('listTitle').textContent = origin ? 'Dealers near ' + origin.label : 'All Evolution dealers';
    $('listSub').textContent = origin ? 'Sorted by straight-line distance. Showing the closest ' + Math.min(lim, list.length) + ' of ' + list.length + '.' : list.length + ' dealers from Evolution\u2019s public dealer locator. Tap "Dealers near me" to sort by distance.';
    $('list').innerHTML = list.slice(0, lim).map(({ d, mi }) => {
      const reg = regionFor(d);
      return '<li><button type="button" data-id="' + esc(d.id) + '"' + (selected && selected.id === d.id ? ' aria-current="true"' : '') + '>' +
        (mi != null ? '<span class="dist">' + fmtMi(mi) + '</span>' : '') +
        '<b>' + esc(d.name) + '</b><small>' + esc(d.city) + ', ' + esc(d.state) + '</small>' +
        (reg ? '<span class="tag">Legal-road map</span>' : '<span class="tag out">Road rules not mapped yet</span>') + '</button></li>';
    }).join('');
    $('list').querySelectorAll('button[data-id]').forEach(b => b.onclick = () => select(DEALERS.find(d => d.id === b.dataset.id), true));
  }
  function hoursHtml(h) {
    if (!h) return '';
    return '<details><summary>Hours as listed</summary>' + h.split('; ').map(x => '<div>' + esc(x) + '</div>').join('') + '</details>';
  }
  function drawCard() {
    const c = $('card');
    if (!selected) { c.hidden = true; c.innerHTML = ''; return; }
    const d = selected, reg = regionFor(d), web = safeWeb(d.website), tel = telHref(d.phone);
    const mi = origin ? miles(origin.lat, origin.lng, d.lat, d.lng) : null;
    c.hidden = false;
    c.innerHTML = '<button type="button" class="close" aria-label="Close dealer card">&times;</button>' +
      '<h2>' + esc(d.name) + '</h2>' +
      '<p>' + esc(d.street) + '<br>' + esc(d.city) + ', ' + esc(d.state) + ' ' + esc(d.zip) + '</p>' +
      (mi != null ? '<p class="muted">' + fmtMi(mi) + ' from ' + esc(origin.label) + ' (straight line)</p>' : '') +
      (d.phone ? '<p>' + esc(prettyPhone(d.phone)) + '</p>' : '') +
      '<p class="muted">' + (reg ? 'Inside our ' + esc(reg.name) + ' legal-road map.' : 'We do not have golf cart and LSV road rules for this area yet.') + '</p>' +
      '<div class="acts">' +
      (tel ? '<a href="' + esc(tel) + '" data-act="call">Call</a>' : '') +
      '<a class="' + (tel ? 'alt' : '') + '" href="' + esc(dirHref(d)) + '" target="_blank" rel="noopener" data-act="directions">Directions</a>' +
      (web ? '<a class="alt" href="' + esc(web) + '" target="_blank" rel="noopener" data-act="website">Website</a>' : '') +
      '</div>' +
      (reg ? '<p><a href="/map/' + esc(reg.slug) + '?lat=' + d.lat + '&lon=' + d.lng + '&z=15">Plan a legal-road route on the full map</a></p>' : '') +
      hoursHtml(d.hours);
    c.querySelector('.close').onclick = () => { selected = null; drawCard(); drawPins(); drawList(); };
  }
  function select(d, pan) {
    selected = d; drawCard(); drawPins(); drawList();
    if (pan || map.getZoom() < 12) map.setView([d.lat, d.lng], Math.max(map.getZoom(), 13));
    else if (!map.getBounds().pad(-0.1).contains([d.lat, d.lng])) map.panTo([d.lat, d.lng]);
    if (window.innerWidth <= 800) $('card').scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function setOrigin(lat, lng, label) {
    origin = { lat, lng, label };
    if (meMarker) map.removeLayer(meMarker);
    meMarker = L.marker([lat, lng], { icon: L.divIcon({ className: '', html: '<div class="me"></div>', iconSize: [18, 18], iconAnchor: [9, 9] }), title: label, interactive: false, zIndexOffset: 1000 }).addTo(map);
    const near = sorted().slice(0, 8).map(x => [x.d.lat, x.d.lng]);
    map.fitBounds(L.latLngBounds(near.concat([[lat, lng]])).pad(0.15), { maxZoom: 13 });
    selected = null; drawCard(); drawList();
  }
  $('nearMe').onclick = () => {
    if (!navigator.geolocation) { $('listSub').textContent = 'Location is not available in this browser. Search a city or ZIP instead.'; return; }
    $('nearMe').textContent = 'Locating\u2026';
    navigator.geolocation.getCurrentPosition(p => { $('nearMe').textContent = 'Dealers near me'; setOrigin(p.coords.latitude, p.coords.longitude, 'you'); },
      () => { $('nearMe').textContent = 'Dealers near me'; $('listSub').textContent = 'Location is off. Search a city or ZIP to see dealers near it.'; },
      { timeout: 10000, maximumAge: 300000 });
  };
  $('searchForm').onsubmit = async ev => {
    ev.preventDefault();
    const q = $('q').value.trim(); if (!q) return;
    let res = [];
    try { res = await GCMGeo.remote(q, null, (u, sig) => fetch(u, { signal: sig }).then(x => x.json())); } catch (_) { res = []; }
    if (!res.length) { $('listSub').textContent = 'No match for "' + q + '". Try a city and state, or a ZIP.'; return; }
    const p = res[0]; setOrigin(+p.lat, +p.lon, q);
  };
  $('veh').onchange = e => { VEH = e.target.value === 'golf_cart' ? 'golf_cart' : 'lsv'; roadLayer.clearLayers(); drawn.clear(); refreshRoads(); };

  Promise.all([
    fetch('/evolution/dealers.json').then(r => r.json()),
    fetch('/data/regions.json').then(r => r.json()),
    fetch('/data/rules.json').then(r => r.json()),
  ]).then(([dj, regs, rules]) => {
    DEALERS = (dj.dealers || []).filter(d => Number.isFinite(+d.lat) && Number.isFinite(+d.lng));
    REGIONS = regs; RULES = rules;
    drawPins(); drawList();
    const P = new URLSearchParams(location.search), la = +P.get('lat'), lo = +P.get('lon');
    if (P.has('lat') && P.has('lon') && Number.isFinite(la) && Number.isFinite(lo)) setOrigin(la, lo, 'this spot');
    window.EVO_READY = true;
  }).catch(() => { $('listSub').textContent = 'The dealer list did not load. Check your connection and reload.'; });

  window.EVO = { dealers: () => DEALERS, sorted, select: id => select(DEALERS.find(d => d.id === id), true), setOrigin, regionFor };
})();
