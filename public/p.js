/* Renter page at /p/<slug> and /p/<slug>/go?code=.
   Locked: waitlist-style landing. Unlocked: full-screen map, experience sheet, Start experience.
   A visit stores a 7-day partner pass. Renters are not subject to the consumer 3-route limit. */
const panel = document.getElementById('panel');
const titleEl = document.getElementById('title');
const blurbEl = document.getElementById('blurb');
const eyebrowEl = document.getElementById('eyebrow');
const fullMap = document.getElementById('fullMap');
const ticker = document.getElementById('ticker');
const mapCard = document.getElementById('mapCard');
const confetti = document.getElementById('confetti');
const logoEl = document.getElementById('logo');
const nextBar = document.getElementById('nextBar');
const nextLabel = document.getElementById('nextLabel');
const nextBtn = document.getElementById('nextBtn');

const AL = window.GCMAppLink;
const API = AL.apiBase(window);
function slugFromPath() { return AL.slugFrom(location.pathname, location.search); }

const slug = slugFromPath();
try { if (slug && window.GCMRouteLimit) GCMRouteLimit.grantPartner(localStorage, slug); } catch (e) {}
const params = new URLSearchParams(location.search);
const codeParam = (params.get('code') || '').trim().toUpperCase();
const handoffParam = (params.get('handoff') || '').trim();
const isGo = /\/go\/?$/.test(location.pathname) || !!codeParam || !!handoffParam;
const GRANT_KEY = 'gcm_partner_grant:' + slug;

// Shop activity (public/track.js). Tokens only: slug, access code, experience id, affiliate id.
function trackShop(e, props) {
  try {
    const T = window.GCMTrack;
    if (!T) return;
    const shop = ((unlocked && unlocked.shop && unlocked.shop.slug) || slug || '').toLowerCase();
    if (!shop) return;
    const p = { shop };
    const src = props || {};
    for (const k of ['code', 'ride', 'pin']) if (src[k]) p[k] = String(src[k]).toLowerCase();
    const town = (region && region.id) || (unlocked && unlocked.shop && unlocked.shop.region_id) || null;
    T.track(e, p, { town });
  } catch (_) {}
}

let map, pins = null, routeLayer = null, liveLayer = null, regions = [], region = null, rules = null;
// Seasonal rides (public/season.js) show only between the shop's dates, by this device's date.
// Español / English toggle (public/i18n.js swaps the words). The shop's own Spanish rules and the
// season dates are rendered here, so repaint them when the language flips.
(function wireLang() {
  const b = document.getElementById('langBtn');
  if (b && window.GCMLang) b.onclick = () => GCMLang.set(GCMLang.lang() === 'es' ? 'en' : 'es');
  window.addEventListener('gcm-lang', () => {
    const card = document.getElementById('rentalCard');
    if (card && unlocked && unlocked.shop) card.outerHTML = rentalCard(unlocked.shop) || '';
    document.querySelectorAll('.chip.season').forEach(c => {
      c.textContent = GCMSeason.label({ starts_on: c.dataset.from, ends_on: c.dataset.until }, GCMLang.lang());
    });
  });
})();
function seasonal(a) {
  if (!a || !Array.isArray(a.experiences) || !window.GCMSeason) return a;
  return { ...a, experiences: a.experiences.filter(e => GCMSeason.inSeason(e)) };
}
let unlocked = null, activeEx = null, stopIdx = 0, drawToken = 0, startToken = 0;
// baseEx: the partner's experience as saved. activeEx: the same ride in visit order (nearest-stop start, Max t441u).
let baseEx = null, riderShopOrder = false;
let roadApi = null, roadKey = '', roadChain = Promise.resolve();
let roadCanvas = null, roadCtx = null, routeR = null, roadTimer = 0, roadPaintToken = 0;
let meLL = null, meMarker = null, guided = false;
const affMarks = [];
const placeMarks = [];
const PLACE_UI = { restaurant: ['🍽️', 'Restaurant'], views: ['🌅', 'Views'], trivia: ['❓', 'Trivia'], fun_fact: ['💡', 'Fun fact'], other: ['📍', 'Other'] };
const placeUi = c => PLACE_UI[c] || PLACE_UI.other;

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function reduceMotion() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches;
}
function motion() {
  return reduceMotion() ? 'auto' : 'smooth';
}
function setRouteNote(text) {
  const el = document.getElementById('routeNote');
  if (el) el.textContent = text;
}
function setStartNote(text) {
  const el = document.getElementById('startNote');
  if (el) el.textContent = text;
}

// Max (Oct 29 2026): partner and renter maps can't be cached; they must have the latest map.
// Every data request skips the HTTP cache. public/sw.js marks a copy it served offline with X-GCM-Offline.
let roadStamp = '';
function offlineNotice(on) {
  let el = document.getElementById('mapStale');
  if (!on) { if (el) el.hidden = true; return; }
  if (!el) {
    el = document.createElement('div');
    el.id = 'mapStale';
    el.setAttribute('role', 'status');
    el.style.cssText = 'position:fixed;left:12px;right:12px;top:12px;z-index:9999;padding:10px 14px;border-radius:12px;background:#7a2e00;color:#fff;font:600 14px/1.3 system-ui,sans-serif;text-align:center;box-shadow:0 4px 14px rgba(0,0,0,.25)';
    el.textContent = 'Offline, map may be outdated. Reconnect to load the latest roads.';
    document.body.appendChild(el);
  }
  el.hidden = false;
}
async function freshFetch(url) {
  let r;
  try { r = await fetch(url, { cache: 'no-store' }); }
  catch (e) { offlineNotice(true); throw e; }
  offlineNotice(r.headers.get('X-GCM-Offline') === '1');
  if (/\/index\.json$/.test(url) && r.ok) {
    try { const m = (await r.clone().json()).meta || {}; roadStamp = `${m.generated}|${m.segments}|${m.ways}`; } catch (e) { /* keep old stamp */ }
  }
  return r;
}
// Re-check the road index when the page is opened again (tab focus, phone unlocked). New data: reload roads and redraw.
async function recheckRoads() {
  if (!region) return;
  const before = roadStamp;
  try { await freshFetch('/data/' + region.id + '/index.json'); } catch (e) { return; }
  if (before && roadStamp && roadStamp !== before && roadApi) {
    roadApi = null; roadKey = '';
    try { await drawUnlocked(); } catch (e) { /* the next draw retries */ }
  }
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') recheckRoads(); });
addEventListener('focus', () => recheckRoads());
addEventListener('pageshow', e => { if (e.persisted) recheckRoads(); });
window.GCMPartnerFresh = { recheckRoads, stamp: () => roadStamp };

async function loadRegions() {
  if (regions.length) return regions;
  regions = await freshFetch('/data/regions.json').then(r => r.json());
  return regions;
}
async function loadRules() {
  if (rules) return rules;
  rules = await freshFetch('/data/rules.json').then(r => r.json());
  return rules;
}

function onBrand(color) {
  const m = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(color || '').trim());
  if (!m) return null;
  let h = m[1];
  if (h.length === 3) h = h.split('').map(c => c + c).join('');
  const lin = c => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const r = lin(parseInt(h.slice(0, 2), 16) / 255);
  const g = lin(parseInt(h.slice(2, 4), 16) / 255);
  const b = lin(parseInt(h.slice(4, 6), 16) / 255);
  const L = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  const contrast = (a, c) => (Math.max(a, c) + 0.05) / (Math.min(a, c) + 0.05);
  return contrast(L, 1) >= contrast(L, 0.03) ? '#ffffff' : '#073044';
}
function applyColor(color) {
  const c = String(color || '').trim();
  if (!c || /[;{}]|url\s*\(/i.test(c)) return;
  const root = document.documentElement;
  root.style.setProperty('--brand', c);
  const on = onBrand(c);
  if (on) {
    root.style.setProperty('--cta', c);
    root.style.setProperty('--on-brand', on);
  } else {
    root.style.setProperty('--cta', '#0b6e86');
    root.style.setProperty('--on-brand', '#ffffff');
  }
}
function safeLogo(url) {
  try {
    const u = new URL(url, location.origin);
    if (u.protocol === 'https:' || u.protocol === 'http:') return u.href;
  } catch (e) { /* ignore bad logo urls */ }
  return '';
}
function pitchFor(shop, open) {
  const b = (shop.blurb || '').trim();
  if (b) return b;
  return open
    ? 'You’re in. Pick a ride and follow the stops.'
    : 'Your cart, the coast, and stops worth pulling over for.';
}
function applyRegion(id) {
  region = regions.find(r => r.id === id) || regions.find(r => r.id === 'sd') || regions[0] || null;
  if (!region) return;
  const citySlug = region.slug || 'sandiego';
  const code = unlocked ? (unlocked.code || codeParam) : '';
  fullMap.href = `/map/${citySlug}?r=${encodeURIComponent(region.id)}&partner=${encodeURIComponent(slug)}${code ? '&code=' + encodeURIComponent(code) : ''}${unlocked ? '&veh=' + shopVeh() : ''}`;
  eyebrowEl.textContent = `☀️ ${region.short || region.name} · hop in`;
}
function applyShop(shop, open) {
  fullMap.hidden = !!open;
  const hb = document.getElementById('goTop');
  if (hb) hb.hidden = !open;
  titleEl.textContent = shop.name || 'Golf Cart Maps';
  blurbEl.textContent = pitchFor(shop, open);
  document.title = `${shop.name || 'Partner'} · Golf Cart Maps`;
  applyColor(shop.color);
  const logo = safeLogo(shop.logo_url);
  if (logo) {
    logoEl.hidden = false;
    logoEl.src = logo;
    logoEl.onerror = () => { logoEl.hidden = true; };
  } else {
    logoEl.hidden = true;
    logoEl.removeAttribute('src');
  }
  applyRegion(shop.region_id || 'sd');
}

function setLockedChrome() {
  document.body.classList.remove('is-open', 'has-next');
  ticker.hidden = false;
  mapCard.hidden = true;
  confetti.hidden = true;
  nextBar.classList.remove('show');
  guided = false;
}

function telHref(phone) {
  const t = String(phone || '').trim();
  const digits = t.replace(/\D/g, '');
  if (digits.length < 7) return '';
  return 'tel:' + (t.startsWith('+') ? '+' : '') + digits;
}
function rentalCard(shop) {
  const r = shop && shop.rental;
  if (!r) return '';
  const rows = [];
  const add = (label, value, href) => {
    const v = String(value || '').trim();
    if (!v) return;
    const inner = href ? `<a href="${esc(href)}">${esc(v)}</a>` : esc(v);
    rows.push(`<div><dt>${label}</dt><dd translate="no">${inner}</dd></div>`);
  };
  add('Pickup', r.pickup);
  add('Return', r.return_spot);
  add('Return by', r.return_by);
  add('Shop phone', r.phone, telHref(r.phone));
  const es = window.GCMLang && GCMLang.lang() === 'es' && String(r.rules_es || '').trim();
  add('Cart rules', es ? r.rules_es : r.rules);
  add('If the cart dies', r.if_cart_dies);
  if (!rows.length) return '';
  return `<section class="rental" id="rentalCard"><h2 class="sec">Your rental</h2><dl>${rows.join('')}</dl></section>`;
}
function countWord(n, one, many) {
  return `${n} ${n === 1 ? one : many}`;
}
function statsHTML(data) {
  if (data.experience_count == null && data.affiliate_count == null) return '';
  const ex = Number(data.experience_count) || 0;
  const af = Number(data.affiliate_count) || 0;
  const waiting = ex + af === 0
    ? '<p class="fine">The shop is still packing the cooler. Ask the desk, or check back.</p>'
    : '';
  return `<div class="stats">
    <div class="stat"><b>${ex}</b><span>${countWord(ex, 'experience waiting', 'experiences waiting')}</span></div>
    <div class="stat"><b>${af}</b><span>${countWord(af, 'partner offer', 'partner offers')}</span></div>
  </div>${waiting}`;
}

function renderLocked(data, error) {
  setLockedChrome();
  if (data && data.shop) applyShop(data.shop, false);
  const ex = data && data.experience_count;
  const af = data && data.affiliate_count;
  panel.innerHTML = `${error ? `<div class="msg err" role="alert">${esc(error)}</div>` : ''}
    ${statsHTML({ experience_count: ex, affiliate_count: af })}
    <p class="ask">Got a code from the shop?</p>
    <form class="join" id="unlockForm">
      <label class="sr" for="codeIn">Access code</label>
      <input id="codeIn" name="code" placeholder="Access code" enterkeyhint="go" autocapitalize="characters" autocomplete="off" spellcheck="false" maxlength="64" value="${esc(codeParam)}">
      <button type="submit" id="unlockBtn">Unlock</button>
    </form>
    <p class="fine">Ask your rental shop for a code. Experiences unlock after you pay the add-on at checkout.</p>
    <p class="fine free">The city map is free to use.</p>`;
  document.getElementById('unlockForm').onsubmit = ev => {
    ev.preventDefault();
    const form = ev.currentTarget;
    const input = document.getElementById('codeIn');
    const c = (input.value || '').trim();
    if (!c) {
      form.classList.remove('shake');
      void form.offsetWidth;
      form.classList.add('shake');
      input.focus();
      return;
    }
    location.assign(`/p/${encodeURIComponent(slug)}/go?code=${encodeURIComponent(c.toUpperCase())}`);
  };
}

let leafletP = null;
function loadLeaflet() {
  if (window.L) return Promise.resolve();
  if (leafletP) return leafletP;
  leafletP = new Promise((resolve, reject) => {
    const css = document.createElement('link');
    css.rel = 'stylesheet';
    css.href = '/vendor/leaflet/leaflet.css';
    document.head.appendChild(css);
    const s = document.createElement('script');
    s.src = '/vendor/leaflet/leaflet.js';
    s.onload = () => resolve();
    s.onerror = () => reject(new Error('Map failed to load'));
    document.body.appendChild(s);
  });
  return leafletP;
}
function wideMap() {
  return matchMedia('(min-width:900px),(min-width:600px) and (min-height:600px)').matches;
}
function framePad() {
  const wide = wideMap();
  const dock = wide ? 36 : Math.round(window.innerHeight * 0.48) + 28;
  return {
    paddingTopLeft: wide ? [408, 78] : [28, 72],
    paddingBottomRight: wide ? [28, dock] : [28, dock],
    maxZoom: 15,
    animate: false,
  };
}
function panIntoView(ll, zoom) {
  if (!map) return;
  const size = map.getSize();
  const wide = wideMap();
  const dock = wide ? 24 : Math.round(window.innerHeight * 0.48);
  const left = wide ? 400 : 0;
  const top = 72;
  const cx = (left + size.x) / 2;
  const cy = (top + Math.max(top + 80, size.y - dock)) / 2;
  const z = zoom || map.getZoom();
  const want = L.point(cx, cy);
  const off = want.subtract(size.divideBy(2));
  const c = map.unproject(map.project(ll, z).subtract(off), z);
  map.setView(c, z, { animate: !reduceMotion() });
}
function frameLatLngs(latlngs) {
  if (!map || !latlngs.length) return;
  if (latlngs.length === 1) {
    panIntoView(L.latLng(latlngs[0][0], latlngs[0][1]), 15);
    return;
  }
  map.fitBounds(latlngs, framePad());
}

function ensureMap() {
  mapCard.hidden = false;
  if (!map) {
    map = L.map('map', { zoomControl: false, attributionControl: true }).setView(region ? region.center : [32.8565, -117.2555], (region && region.zoom) || 13);
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '© OpenStreetMap contributors',
    }).addTo(map);
    L.control.zoom({ position: 'topright' }).addTo(map);
    follow = GCMFollow.controller({
      map,
      getRoute: () => navRoute,
      reroute: navReroute,
      say: t => say(t),
      onStart: () => { if (window.GCMNavFx && GCMNavFx.unlockAudio) GCMNavFx.unlockAudio(); navSpoken = ''; navPlan.reset(); say(document.getElementById('navText') ? document.getElementById('navText').textContent : ''); },
      onEnd: () => { navVoice.stop(); if (window.GCMNavFx && GCMNavFx.stopAudio) GCMNavFx.stopAudio(); },
    });
    map.createPane('roads');
    const roadsPane = map.getPane('roads');
    roadsPane.style.zIndex = '410';
    roadsPane.style.pointerEvents = 'none';
    roadCanvas = document.createElement('canvas');
    roadCanvas.className = 'road-canvas';
    roadsPane.appendChild(roadCanvas);
    roadCtx = roadCanvas.getContext('2d');
    map.createPane('route');
    const routePane = map.getPane('route');
    routePane.style.zIndex = '450';
    routePane.style.pointerEvents = 'none';
    routeR = L.svg({ pane: 'route' });
    pins = L.layerGroup().addTo(map);
    routeLayer = L.layerGroup().addTo(map);
    liveLayer = L.layerGroup().addTo(map);
    map.on('moveend', scheduleRoads);
    // Fold/unfold (iPhone Duo), rotation, split view: resize the map, keep route and live position.
    const refit = () => requestAnimationFrame(() => { try { map.invalidateSize({ pan: false }); } catch (_) {} });
    addEventListener('resize', refit); addEventListener('orientationchange', refit);
    if (window.visualViewport) visualViewport.addEventListener('resize', refit);
    map.on('click', e => { if (freeOn) pickDest({ name: 'Dropped pin', lat: e.latlng.lat, lon: e.latlng.lng }); });
  }
  map.invalidateSize();
}

function scheduleRoads() {
  clearTimeout(roadTimer);
  roadTimer = setTimeout(paintRoads, 60);
}
function withRoads(fn) {
  const run = roadChain.then(fn, fn);
  roadChain = run.then(() => {}, () => {});
  return run;
}
async function paintRoads() {
  if (!map || !roadApi || !roadApi.cover) return;
  const token = ++roadPaintToken;
  const b = map.getBounds();
  const pad = 0.04;
  try {
    await withRoads(() => roadApi.cover(b.getSouth() - pad, b.getWest() - pad, b.getNorth() + pad, b.getEast() + pad));
  } catch (e) {
    return;
  }
  if (token !== roadPaintToken || !map) return;
  drawRoadCanvas();
}
function drawRoadCanvas() {
  if (!roadCanvas || !map || !roadApi || !roadApi.segments) return;
  // Heading-up turns the map (public/navfollow.js); then draw a margin (map.__gcmPad) so corners have roads.
  const pad = map.__gcmPad || L.point(0, 0);
  const size = map.getSize().add(pad.multiplyBy(2));
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  roadCanvas.width = Math.max(1, Math.round(size.x * dpr));
  roadCanvas.height = Math.max(1, Math.round(size.y * dpr));
  roadCanvas.style.width = size.x + 'px';
  roadCanvas.style.height = size.y + 'px';
  L.DomUtil.setPosition(roadCanvas, map.containerPointToLayerPoint([-pad.x, -pad.y]));
  const ctx = roadCtx;
  ctx.setTransform(dpr, 0, 0, dpr, pad.x * dpr, pad.y * dpr);
  ctx.clearRect(-pad.x, -pad.y, size.x, size.y);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const sz0 = map.getSize();
  const view = L.latLngBounds(map.containerPointToLatLng([-pad.x, -pad.y]), map.containerPointToLatLng([sz0.x + pad.x, sz0.y + pad.y])).pad(0.08);
  const south = view.getSouth(), north = view.getNorth(), west = view.getWest(), east = view.getEast();
  const segs = roadApi.segments();
  for (let n = 0; n < segs.length; n++) {
    const s = segs[n];
    const pts = s[7];
    if (!pts || pts.length < 2) continue;
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    for (let i = 0; i < pts.length; i++) {
      const lon = pts[i][0], lat = pts[i][1];
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    if (maxLat < south || minLat > north || maxLon < west || minLon > east) continue;
    const st = roadApi.roadStyle(s);
    ctx.beginPath();
    for (let i = 0; i < pts.length; i++) {
      const pt = map.latLngToContainerPoint([pts[i][1], pts[i][0]]);
      if (i === 0) ctx.moveTo(pt.x, pt.y);
      else ctx.lineTo(pt.x, pt.y);
    }
    ctx.globalAlpha = st.opacity == null ? 1 : st.opacity;
    ctx.strokeStyle = st.color;
    ctx.lineWidth = st.weight;
    ctx.setLineDash(st.dashArray ? st.dashArray.split(/[\s,]+/).map(Number) : []);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  ctx.setLineDash([]);
}

// Stop number in the shop's saved order (the ride may be shown in visit order).
function stopNumber(s, i) {
  const list = (baseEx && baseEx.stops) || [];
  let k = list.indexOf(s);
  if (k < 0) k = list.findIndex(x => x && +x.lat === +s.lat && +x.lon === +s.lon);
  return k >= 0 ? k + 1 : i + 1;
}
function stopPopupHtml(s, i) {
  const photo = safeLogo(s.photo);
  return `<b>${i + 1}. ${esc(s.label)}</b>${photo ? `<br><img src="${esc(photo)}" alt="" style="max-width:220px;border-radius:8px;margin-top:6px">` : ''}${s.note ? `<br>${esc(s.note)}` : ''}`;
}
function stopIcon(n) {
  return L.divIcon({
    className: '',
    html: `<div class="pin-stop"><span>${n}</span></div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 28],
  });
}
function affIcon() {
  return L.divIcon({
    className: '',
    html: '<div class="pin-aff">★</div>',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}
function placeIcon(cat) {
  return L.divIcon({
    className: '',
    html: `<div class="pin-place" data-cat="${esc(cat)}">${placeUi(cat)[0]}</div>`,
    iconSize: [32, 32],
    iconAnchor: [16, 16],
  });
}
function placePopup(p) {
  const [ico, lab] = placeUi(p.category);
  return `<b>${ico} ${esc(p.name)}</b><br><span class="muted">${esc(lab)}</span>${p.note ? `<br>${esc(p.note)}` : ''}${/^https:\/\//i.test(p.link || '') ? `<br><a href="${esc(p.link)}" target="_blank" rel="noopener">More</a>` : ''}`;
}
// "Take me there" on a partner offer or place: a legal route through the same free-route nav.
function goThereBtn(id) {
  return `<br><button type="button" class="popgo" data-go-pin="${esc(id)}">\u{1F9ED} Take me there</button>`;
}
function wireGoThere(popup) {
  const el = popup && popup.getElement && popup.getElement();
  const b = el && el.querySelector('[data-go-pin]');
  if (b) b.onclick = () => { goPartner(b.dataset.goPin); };
}
async function goPartner(id) {
  const all = [...(unlocked.affiliates || []), ...(unlocked.places || [])];
  const hit = all.find(x => x.id === id);
  if (!hit || !finite(hit.lat, hit.lon)) return;
  trackShop('partner_nav', { pin: hit.id });
  if (map) map.closePopup();
  freeMode(true);
  freeRisky = false;
  document.querySelectorAll('#goMode button').forEach(x => x.setAttribute('aria-pressed', x.dataset.mode === 'legal' ? 'true' : 'false'));
  await pickDest({ name: hit.name, lat: +hit.lat, lon: +hit.lon });
}
function meIcon() {
  return L.divIcon({
    className: '',
    html: GCMFollow.DOT,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}
function finite(lat, lon) {
  return Number.isFinite(+lat) && Number.isFinite(+lon);
}
function placeMe() {
  if (meMarker) {
    map.removeLayer(meMarker);
    meMarker = null;
  }
  if (!map || !meLL) return;
  meMarker = L.marker([meLL.lat, meLL.lon], { icon: meIcon(), zIndexOffset: 1000, interactive: false, keyboard: false }).addTo(map);
  if (follow) follow.paintHeading();
}

// Bold casing matches the city map route: dark edge, white, then #1d6fe0.
// A short off-network hop stays a thin dash, never this casing.
function addRouteLine(points, layer, dashed) {
  const base = { renderer: routeR, opacity: 1, lineCap: 'round', lineJoin: 'round', interactive: false, pane: 'route' };
  if (dashed) {
    L.polyline(points, { ...base, color: '#1d6fe0', weight: 3, opacity: 0.75, dashArray: '4 8' }).addTo(layer);
    return;
  }
  const lines = [['#0b3a78', 22], ['#fff', 18], ['#1d6fe0', 12]].map(([color, weight]) => L.polyline(points, { ...base, color, weight }).addTo(layer));
  if (layer === liveLayer) { navLines = lines; navFull = points; }
}
// Max t446u: during navigation only the road ahead stays blue; along = metres driven on navRoute.
let navLines = [], navFull = null, navFlagMk = null;
function trimNav(along) {
  const p = along > 0 && navRoute ? GCMNavFx.trim(navRoute.pts, along) : navFull;
  if (p && p.length > 1) navLines.forEach(l => l.setLatLngs(p));
}

// The shop's rental vehicle picks the road rules. Unset means golf cart (stricter).
function shopVeh() { const s = unlocked && unlocked.shop; return s && s.vehicle === 'lsv' ? 'lsv' : 'golf_cart'; }
function vehWord() { return shopVeh() === 'lsv' ? 'street-legal LSV' : 'golf cart'; }
function vehLegend() {
  return shopVeh() === 'lsv'
    ? 'Street-legal LSV rules: roads up to 35 mph.'
    : 'Golf cart rules: roads up to 25 mph.';
}

function routePoint(s) {
  const d = window.GCMPark ? GCMPark.dest(s) : { lat: +s.lat, lon: +s.lon, parked: false };
  return Object.assign({}, s, { lat: d.lat, lon: d.lon, parked: !!d.parked });
}
function connectStops(stops, opts) {
  return withRoads(async () => {
    await loadRules();
    const veh = shopVeh();
    const zs = zones();
    const key = (region && region.id || 'sd') + ':' + veh + ':' + zs.map(z => z.id).join(',');
    if (!roadApi || roadKey !== key) {
      // The shop's off-limits zones cost far more in the shared router, so routes go around them when they can.
      const avoid = window.GCMOffLimits ? GCMOffLimits.segAvoid(zs) : null;
      roadApi = await GCMRouter.openRegion(region, rules, veh, freshFetch, avoid ? { avoid } : undefined);
      roadKey = key;
    }
    return roadApi.legs(stops, opts);
  });
}
// Off-limits zones the shop drew (public/offlimits.js): shaded on the map, avoided by the router,
// called out when a route still has to cross one, and announced when the rider gets close.
function zones() { return (unlocked && Array.isArray(unlocked.offlimits)) ? unlocked.offlimits : []; }
function drawZones(layer) {
  for (const z of zones()) {
    if (!Array.isArray(z.points) || z.points.length < 2) continue;
    const pop = `<b>⛔ Off limits: ${esc(z.name)}</b>${z.note ? `<br>${esc(z.note)}` : ''}<br><span class="muted">Marked by the shop</span>`;
    const shape = z.kind === 'area'
      ? L.polygon(z.points, { color: '#b42318', weight: 2, dashArray: '6 4', fillColor: '#e5484d', fillOpacity: 0.2 })
      : L.polyline(z.points, { color: '#b42318', weight: 8, opacity: 0.55, dashArray: '2 10', lineCap: 'round' });
    shape.bindPopup(pop).addTo(layer);
  }
}
function zoneWarning(paths, stops, free) {
  if (!window.GCMOffLimits || !zones().length) return '';
  const hits = [];
  for (const p of paths) for (const h of GCMOffLimits.routeHits(p, zones())) if (!hits.some(x => x.id === h.id)) hits.push(h);
  const inside = GCMOffLimits.stopsInside(stops || [], zones());
  const parts = [];
  if (hits.length) parts.push(GCMOffLimits.warnText(hits));
  for (const s of inside) parts.push(free
    ? `⛔ ${s.label || 'That spot'} is inside ${s.zone}. Park outside it and walk in.`
    : `⛔ Stop ${s.index + 1}${s.label ? ` (${s.label})` : ''} is inside ${s.zone}. Park outside it and walk in.`);
  return parts.join(' ');
}
let zoneSaid = '';
function zoneAlert(ll) {
  const el = document.getElementById('zoneBar');
  if (!el || !window.GCMOffLimits || !zones().length || !ll) return;
  const z = GCMOffLimits.near(ll, zones(), zoneSaid ? 80 : 50);
  if (!z) { el.hidden = true; el.textContent = ''; zoneSaid = ''; return; }
  const text = (z.meters === 0 ? `⛔ You are in an off-limits area: ${z.name}.` : `⛔ Off limits ahead: ${z.name}.`) + (z.note ? ' ' + z.note : '');
  el.textContent = text;
  el.hidden = false;
  if (zoneSaid !== z.id + ':' + (z.meters === 0)) { zoneSaid = z.id + ':' + (z.meters === 0); say(text.replace(/^⛔ /, '')); }
}
function describeRoute(legs, nStops) {
  if (nStops < 2) return nStops ? 'One stop. Hit Start experience to route there from you.' : '';
  if (!legs) return 'Roads didn’t load. The stops are still pinned.';
  const skipped = legs.filter(l => !l.points).length;
  if (skipped) return `Follows legal ${vehWord()} roads. A hop off that network is left open.`;
  if (legs.some(l => l.dashed) && !legs.some(l => l.points && !l.dashed)) return 'A short hop off the mapped roads.';
  return `The line follows legal ${vehWord()} roads.`;
}

async function drawUnlocked(opts) {
  const token = ++drawToken;
  if (!map || !pins || !routeLayer) return;
  const stops = (activeEx && activeEx.stops) || [];
  const goodStops = stops.filter(s => finite(s.lat, s.lon)).map(routePoint);
  let legs = null;
  if (goodStops.length > 1) {
    setRouteNote(`Tracing ${vehWord()} roads…`);
    try { legs = await connectStops(goodStops); }
    catch (e) { legs = null; }
  }
  if (token !== drawToken || !pins) return;
  routeLayer.clearLayers();
  pins.clearLayers();
  affMarks.length = 0;
  placeMarks.length = 0;
  const bounds = [];
  (legs || []).forEach(leg => {
    if (!leg.points || leg.points.length < 2) return;
    addRouteLine(leg.points, routeLayer, leg.dashed);
    leg.points.forEach(p => bounds.push(p));
  });
  (unlocked.affiliates || []).forEach(a => {
    if (!finite(a.lat, a.lon)) return;
    const m = L.marker([+a.lat, +a.lon], { icon: affIcon(), zIndexOffset: 600 }).addTo(pins);
    m.bindPopup(`<b>${esc(a.name)}</b><br>${esc(a.offer || '')}${a.coupon ? `<br>Coupon: <code>${esc(a.coupon)}</code>` : ''}<br><span class="muted">Partner offer</span>${goThereBtn(a.id)}`);
    m.on('popupopen', e => wireGoThere(e.popup));
    m.on('click', () => trackShop('affiliate_tap', { pin: a.id }));
    affMarks.push({ id: a.id, marker: m });
    bounds.push([+a.lat, +a.lon]);
  });
  (unlocked.places || []).forEach(p => {
    if (!finite(p.lat, p.lon)) return;
    const m = L.marker([+p.lat, +p.lon], { icon: placeIcon(p.category), zIndexOffset: 500, title: p.name }).addTo(pins);
    m.bindPopup(placePopup(p) + goThereBtn(p.id));
    m.on('popupopen', e => { trackShop('place_opened', { pin: p.id }); wireGoThere(e.popup); });
    placeMarks.push({ id: p.id, marker: m });
    bounds.push([+p.lat, +p.lon]);
  });
  if (activeEx) {
    (activeEx.stops || []).forEach((s, i) => {
      if (!finite(s.lat, s.lon)) return;
      const m = L.marker([+s.lat, +s.lon], { icon: stopIcon(i + 1), zIndexOffset: 700 }).addTo(pins);
      m.bindPopup(stopPopupHtml(s, i));
      m.on('popupopen', () => trackShop('stop_opened', { ride: activeEx && activeEx.id, pin: String(stopNumber(s, i)) }));
      bounds.push([+s.lat, +s.lon]);
      const park = routePoint(s);
      if (park.parked) {
        const dot = L.marker([park.lat, park.lon], { icon: L.divIcon({ className: '', html: '<div style="width:22px;height:22px;border-radius:50%;background:#0b3c50;color:#fff;font:800 11px Nunito;display:flex;align-items:center;justify-content:center;border:2px solid #fff;box-shadow:0 1px 4px #0006">P</div>', iconSize: [22, 22], iconAnchor: [11, 11] }), zIndexOffset: 650 }).addTo(pins);
        dot.bindPopup(`<b>Park here</b><br>${esc(s.label || 'this stop')}`);
      }
    });
  }
  drawZones(pins);
  const warn = zoneWarning((legs || []).filter(l => l.points).map(l => l.points), activeEx ? activeEx.stops : []);
  setRouteNote([describeRoute(legs, goodStops.length), warn].filter(Boolean).join(' '));
  const rn = document.getElementById('routeNote');
  if (rn) rn.classList.toggle('zone-warn', !!warn);
  if (bounds.length && !(opts && opts.noFrame)) frameLatLngs(bounds);
  scheduleRoads();
  updateNext();
}

function updateNext(opts) {
  const stops = activeEx && activeEx.stops;
  if (!guided || !stops || !stops.length || !stops.some(s => finite(s.lat, s.lon))) {
    nextBar.classList.remove('show');
    document.body.classList.remove('has-next');
    return;
  }
  const usable = stops.map((s, i) => ({ s, i })).filter(x => finite(x.s.lat, x.s.lon));
  if (!usable.length) {
    nextBar.classList.remove('show');
    document.body.classList.remove('has-next');
    return;
  }
  if (!usable.some(x => x.i === stopIdx)) stopIdx = usable[0].i;
  nextBar.classList.add('show');
  document.body.classList.add('has-next');
  const s = stops[stopIdx];
  nextLabel.textContent = `Stop ${stopIdx + 1}/${stops.length}: ${s.label || 'Stop'}`;
  const photo = document.getElementById('nextPhoto');
  const src = safeLogo(s.photo);
  if (photo) {
    if (src) { photo.hidden = false; photo.src = src; }
    else { photo.hidden = true; photo.removeAttribute('src'); }
  }
  if (opts && opts.pan && map && finite(s.lat, s.lon)) panIntoView(L.latLng(+s.lat, +s.lon), 16);
}
nextBtn.onclick = () => {
  const stops = activeEx && activeEx.stops;
  if (!guided || !stops || !stops.length) return;
  stopIdx = (stopIdx + 1) % stops.length;
  updateNext({ pan: true });
  if (navWatch != null || navRoute) routeToStop(stopIdx);
};


// ---- Turn-by-turn (public/nav.js). Live GPS moves the banner; off route reroutes on legal roads.
const ARROWS = { straight: '↑', 'slight right': '↗', right: '↱', 'sharp right': '↘', 'slight left': '↖', left: '↰', 'sharp left': '↙', arrive: '⚑' };
let navRoute = null, navState = null, navStop = -1, navWatch = null, navSpoken = '', navRerouting = false, navArrived = false;
let follow = null;
let navMuted = (() => { try { return localStorage.getItem('gcm_nav_mute') === '1'; } catch (e) { return false; } })();
function navEl() {
  let el = document.getElementById('navBanner');
  if (el) return el;
  el = document.createElement('section');
  el.id = 'navBanner';
  el.setAttribute('aria-live', 'polite');
  el.innerHTML = `<div class="nav-row"><span class="nav-arrow" id="navArrow" aria-hidden="true">↑</span>
    <div class="nav-main"><b id="navText">Starting…</b><span id="navSub"></span></div>
    <button type="button" id="navMute" class="nav-btn" aria-pressed="false"></button></div>
    <p id="navStoryText" hidden></p>
    <div class="nav-acts"><button type="button" id="navListBtn" class="nav-link" aria-expanded="false">All steps</button>
    <button type="button" id="navStory" class="nav-go" hidden>Play story</button>
    <button type="button" id="navGo" class="nav-go" hidden></button></div>
    <div id="navOrder" class="nav-order" hidden></div>
    <ol id="navSteps" hidden></ol>`;
  document.body.appendChild(el);
  el.querySelector('#navMute').onclick = () => {
    navMuted = !navMuted;
    try { localStorage.setItem('gcm_nav_mute', navMuted ? '1' : '0'); } catch (e) {}
    if (navMuted) { navVoice.stop(); if (window.GCMNavFx && GCMNavFx.stopAudio) GCMNavFx.stopAudio(); }
    paintMute();
  };
  el.querySelector('#navListBtn').onclick = () => {
    const ol = el.querySelector('#navSteps'), b = el.querySelector('#navListBtn');
    ol.hidden = !ol.hidden;
    b.setAttribute('aria-expanded', ol.hidden ? 'false' : 'true');
    b.textContent = ol.hidden ? 'All steps' : 'Hide steps';
  };
  paintMute();
  return el;
}
function paintMute() {
  const b = document.querySelector('#navBanner #navMute');
  if (!b) return;
  b.textContent = navMuted ? '🔇' : '🔊';
  b.setAttribute('aria-pressed', navMuted ? 'true' : 'false');
  b.setAttribute('aria-label', navMuted ? 'Unmute voice directions' : 'Mute voice directions');
}
function say(text) {
  // Preview is silent; voice starts with Start.
  if (follow && !follow.state().navigating) return;
  if (navMuted || !text || text === navSpoken) return;
  navSpoken = text;
  navVoice.say(window.GCMLang ? GCMLang.t(text) : text);
}
// Shop note for this stop, spoken after the arrival callout. Same voice (mute + ducking).
let navStory = '';
function hideStory() {
  navStory = '';
  const el = document.getElementById('navBanner');
  if (!el) return;
  const t = el.querySelector('#navStoryText'), b = el.querySelector('#navStory');
  if (t) { t.hidden = true; t.textContent = ''; }
  if (b) b.hidden = true;
}
function showStory(note) {
  navStory = window.GCMStories ? GCMStories.storyLine(note) : '';
  const el = navEl();
  const t = el.querySelector('#navStoryText'), b = el.querySelector('#navStory');
  if (!navStory) { hideStory(); return; }
  t.hidden = false;
  t.textContent = navStory;
  b.hidden = false;
  b.onclick = () => {
    const off = navMuted || (window.GCMFollow && GCMFollow.isMuted && GCMFollow.isMuted());
    if (off) { t.textContent = 'Voice is muted. Unmute to hear this stop.'; return; }
    t.textContent = navStory;
    navVoice.stop();
    navSpoken = '';
    navVoice.say(navStory);
  };
}
function arrivedSpeech(place, note, nextLabel) {
  const lines = window.GCMStories
    ? GCMStories.arrivalLines(place, note, nextLabel)
    : { callout: `You’ve arrived at ${place || 'the stop'}.` + (nextLabel ? ` Next stop: ${nextLabel}.` : ''), story: '' };
  say(lines.callout);
  if (lines.story) say(lines.story);
  showStory(lines.story);
}
// One spoken sentence at a time, one per turn (Max t419u).
const navVoice = GCMFollow.voice(GCMFollow.bestEngine()), navPlan = GCMFollow.promptPlan();
// Read-only hook for browser tests (route points + steps).
window.GCMNavDebug = () => navRoute && { pts: navRoute.pts, steps: navRoute.steps, stop: navStop };
let navLastFixAt = 0, navWatchRetry = 0, navWatchdog = 0, navVisWired = false;
function startNavWatch(force) {
  if (!navigator.geolocation || !navigator.geolocation.watchPosition) return;
  if (navWatch != null && !force) return;
  clearTimeout(navWatchRetry); navWatchRetry = 0;
  if (navWatch != null) { try { navigator.geolocation.clearWatch(navWatch); } catch (_) {} navWatch = null; }
  if (!navVisWired) {
    navVisWired = true;
    const onResume = () => { if (navRoute) startNavWatch(true); };
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') onResume(); });
    addEventListener('pageshow', onResume);
  }
  if (!navWatchdog) {
    navWatchdog = setInterval(() => {
      if (navRoute && follow && follow.state().navigating && navLastFixAt && Date.now() - navLastFixAt > 15000) { navLastFixAt = Date.now(); startNavWatch(true); }
    }, 5000);
  }
  navWatch = navigator.geolocation.watchPosition(
    p => { navLastFixAt = Date.now(); onNavFix({ lat: p.coords.latitude, lon: p.coords.longitude, coords: p.coords }); },
    e => {
      if (e && e.code === 1) return;
      if (navRoute && follow && follow.state().navigating && !navWatchRetry) {
        navWatchRetry = setTimeout(() => {
          navWatchRetry = 0;
          if (navRoute && follow && follow.state().navigating && (!navLastFixAt || Date.now() - navLastFixAt > 14000)) startNavWatch(true);
        }, 3000);
      }
    },
    { enableHighAccuracy: true, maximumAge: 0, timeout: 15000 }); // fresh fixes only (t451u)
}
function stopNav() {
  clearTimeout(navWatchRetry); navWatchRetry = 0;
  if (navWatchdog) { clearInterval(navWatchdog); navWatchdog = 0; }
  navLastFixAt = 0;
  if (navWatch != null && navigator.geolocation) navigator.geolocation.clearWatch(navWatch);
  navWatch = null; navRoute = null; navState = null; navStop = -1; navArrived = false;
  hideStory();
  zoneSaid = '';
  const zb = document.getElementById('zoneBar'); if (zb) { zb.hidden = true; zb.textContent = ''; }
  if (navFlagMk) { navFlagMk.remove(); navFlagMk = null; }
  trimNav(0);
  const el = document.getElementById('navBanner');
  if (el) el.classList.remove('show');
  document.body.classList.remove('has-nav');
  if (follow) follow.preview(false);
  if (window.GCMNavFx && GCMNavFx.stopAudio) GCMNavFx.stopAudio();
  if (window.GCMNavFx && GCMNavFx.dismiss) GCMNavFx.dismiss();
}
function beginNav(leg, i, target) {
  const stops = activeEx && activeEx.stops;
  const stop = target || (stops && stops[i]);
  if (!stop || !leg || !leg.points || leg.points.length < 2) { stopNav(); return; }
  const runs = leg.runs && leg.runs.length ? leg.runs : [{ name: '', points: leg.points }];
  navRoute = GCMNav.buildSteps(runs, stop.label || `stop ${i + 1}`, { continuing: !!leg.ahead });
  navStop = target ? -1 : i; navState = null; navArrived = false; navSpoken = ''; navPlan.reset();
  hideStory();
  if (window.GCMNavFx && GCMNavFx.unlockAudio) GCMNavFx.unlockAudio();
  GCMNavFx.resetTrip();
  // Finish flag: the free-ride destination, or the experience's last stop.
  if (navFlagMk) navFlagMk.remove();
  const endRaw = target || (stops || []).filter(s => finite(s.lat, s.lon)).pop();
  const end = endRaw && (target ? endRaw : routePoint(endRaw));
  navFlagMk = end && map ? GCMNavFx.flag(L, map, [+end.lat, +end.lon]) : null;
  const el = navEl();
  el.classList.add('show');
  document.body.classList.add('has-nav');
  el.querySelector('#navGo').hidden = true;
  el.querySelector('#navSteps').innerHTML = navRoute.steps.map(st =>
    `<li data-i="${navRoute.steps.indexOf(st)}" tabindex="0"><span class="nav-arrow sm" aria-hidden="true">${ARROWS[st.mod] || '↑'}</span><span>${esc(st.text)}</span><span class="muted">${st.kind === 'arrive' ? '' : GCMNav.fmtDist(st.len).replace('Now', '<50 ft')}</span></li>`).join('');
  const first = navRoute.steps[0], second = navRoute.steps[1];
  paintNav(ARROWS[first.mod], first.text, second ? `Then ${second.text.charAt(0).toLowerCase() + second.text.slice(1)} in ${GCMNav.fmtDist(second.at)}` : '');
  // Tap a step to look at that maneuver. This pauses follow until Recenter.
  el.querySelectorAll('#navSteps li').forEach(li => {
    li.onclick = () => {
      const st = navRoute && navRoute.steps[+li.dataset.i];
      if (!st || !map) return;
      if (follow) follow.pause();
      map.setView(L.latLng(st.ll[0], st.ll[1]), 18, { animate: !reduceMotion() });
    };
  });
  if (follow) follow.preview(true);
  say(first.text);
  if (meLL) onNavFix({ lat: meLL.lat, lon: meLL.lon });
  startNavWatch();
}
function paintNav(arrow, text, sub) {
  const el = navEl();
  el.querySelector('#navArrow').textContent = arrow || '↑';
  el.querySelector('#navText').textContent = text;
  el.querySelector('#navSub').textContent = sub || '';
}
async function onNavFix(ll) {
  if (!finite(ll.lat, ll.lon)) return;
  meLL = { lat: ll.lat, lon: ll.lon };
  placeMe();
  zoneAlert(meLL);
  if (follow) follow.fix(ll.coords || { latitude: ll.lat, longitude: ll.lon });
  if (!navRoute || navArrived || navRerouting) return;
  const st = GCMNav.status(navRoute, [ll.lat, ll.lon], navState, ll.coords ? { course: ll.coords.heading, speed: ll.coords.speed } : null);
  navState = st;
  if (st.off < GCMNav.OFF_ROUTE_M) trimNav(st.along);
  const stops = (activeEx && activeEx.stops) || [];
  if (st.arrived && navStop < 0) {
    navArrived = true;
    paintNav('⚑', `You’ve arrived at ${freeDest.label}`, 'Back to experiences any time.');
    navEl().querySelector('#navGo').hidden = true;
    GCMNavFx.arrive(navRoute, { place: freeDest.label });
    return;
  }
  if (st.arrived) {
    navArrived = true;
    const here = stops[navStop];
    const nxt = stops.findIndex((s, k) => k > navStop && finite(s.lat, s.lon));
    const storyNote = here.note || '';
    paintNav('⚑', `You’ve arrived at ${here.label || 'the stop'}`, storyNote ? '' : (nxt >= 0 ? `Next: stop ${nxt + 1}, ${stops[nxt].label || ''}` : 'That was the last stop. Nice ride!'));
    const go = navEl().querySelector('#navGo');
    if (nxt >= 0) {
      go.hidden = false;
      go.textContent = `Go to stop ${nxt + 1}`;
      go.onclick = () => routeToStop(nxt);
    } else go.hidden = true;
    if (nxt < 0) {
      showStory(storyNote);
      GCMNavFx.arrive(navRoute, { place: here.label || '' });
      const storyLine = window.GCMStories ? GCMStories.storyLine(storyNote) : '';
      if (storyLine) {
        const speakStory = () => {
          if (window.GCMNavFx && GCMNavFx.audioPlaying && GCMNavFx.audioPlaying()) { setTimeout(speakStory, 200); return; }
          say(storyLine);
        };
        setTimeout(speakStory, 400);
      }
      trackShop('experience_finished', { ride: activeEx && activeEx.id });
    } else arrivedSpeech(here.label || 'the stop', storyNote, stops[nxt].label || '');
    return;
  }
  // Off route: GCMFollow waits ~5 s past 30 m, then calls navReroute (debounced).
  const after = navRoute.steps[st.idx + 1];
  paintNav(ARROWS[st.next.mod], st.text,
    (after ? `Then ${after.text.charAt(0).toLowerCase() + after.text.slice(1)} · ` : '') + `${GCMNav.fmtDist(st.remaining).replace('Now', 'under 50 ft')} to go`);
  if (follow) follow.eta(st.remaining, ll.coords && ll.coords.speed);
  // One prompt per maneuver, timed by speed so it ends before the turn (GCMFollow.promptPlan).
  const prompt = navPlan.update(st, ll.coords && ll.coords.speed);
  if (prompt) say(prompt);
}
// Off route for a while during navigation: new legal route from here to the same stop or place.
// Max t433u: course = GPS heading while driving (else null); the new route starts the way you are going.
let rerouteCourse = null;
async function navReroute(ll, course) {
  navRerouting = true;
  rerouteCourse = Number.isFinite(course) ? course : null;
  window._navRerouteCourse = rerouteCourse;
  paintNav('↻', 'Rerouting on legal roads…', '');
  try { if (navStop < 0) await routeFree(freeDest, true); else await routeToStop(navStop, true); } finally { navRerouting = false; rerouteCourse = null; }
}
// Route from the current position to stop i on legal roads, draw it, and guide.
async function routeToStop(i, quiet) {
  const stops = activeEx && activeEx.stops;
  const stop = stops && stops[i];
  if (!stop || !finite(stop.lat, stop.lon)) return;
  stopIdx = i;
  updateNext();
  const from = meLL || (map && { lat: map.getCenter().lat, lon: map.getCenter().lng });
  let legs = null;
  try { legs = await connectStops([from, routePoint(stop)], { heading: rerouteCourse }); } catch (e) { legs = null; }
  const leg = legs && legs[0];
  if (leg && leg.points && leg.points.length >= 2) {
    if (liveLayer) liveLayer.clearLayers();
    addRouteLine(leg.points, liveLayer, leg.dashed);
    if (!quiet) frameLatLngs(leg.points);
    beginNav(leg, i);
  } else if (quiet && navRoute) {
    return;
  } else {
    if (liveLayer) liveLayer.clearLayers();
    paintNav('⚠', 'No legal golf cart road from here', `Follow the pin to stop ${i + 1}.`);
    navRoute = null;
  }
}

// ---- Navigate somewhere else: normal search / drop pin / Legal only vs Risky, inside the renter page.
let freeDest = null, freeRisky = false, freeMark = null, freeOn = false, freeTimer = 0, poiList = null;
async function loadPois() {
  if (poiList) return poiList;
  try { poiList = await freshFetch(`/data/${region.id}/pois.json`).then(r => r.json()); } catch (e) { poiList = []; }
  return poiList;
}
let searchAc = null;
async function searchPlaces(q) {
  const n = q.toLowerCase().trim();
  if (n.length < 2) return [];
  const out = [];
  (await loadPois()).forEach(p => {
    const pn = String(p[0]).toLowerCase();
    if (pn.includes(n)) out.push({ name: p[0], sub: String(p[1] || 'place').replace('_', ' '), lat: p[3], lon: p[2], score: pn.startsWith(n) ? 0 : 1 });
  });
  if (roadApi) out.push(...roadApi.streets(n, 4));
  // Local first (t413u): bias to my location, else map center; rank by distance; far ones go below a label.
  const c = map && map.getCenter();
  const bp = GCMGeo.biasPoint(meLL, null, c && { lat: c.lat, lon: c.lng });
  let r = GCMGeo.rank(out, bp);
  if (r.near.length < 3 && n.length >= 3) {
    if (searchAc) searchAc.abort();
    const ac = searchAc = new AbortController(), to = setTimeout(() => ac.abort(), 3000);
    try {
      const rem = await GCMGeo.remote(q, bp, (u, sig) => fetch(u, { signal: sig }).then(x => x.json()), ac.signal);
      r = GCMGeo.rank(GCMGeo.dedupe([...out, ...rem], s => String(s).toLowerCase()), bp);
    } catch (e) {}
    clearTimeout(to);
  }
  const near = r.near.slice(0, 6);
  return near.length ? near : r.far.slice(0, 5).map((x, i) => ({ ...x, farLabel: i === 0 }));
}
function freeMode(on) {
  freeOn = !!on;
  document.body.classList.toggle('free-nav', freeOn);
  const pane = document.getElementById('goPane');
  if (pane) pane.hidden = !freeOn;
  if (freeOn) {
    guided = false;
    startToken++;
    stopNav();
    drawToken++;
    [liveLayer, routeLayer, pins].forEach(l => l && l.clearLayers());
    updateNext();
    const inp = document.getElementById('goQ');
    if (inp) inp.focus({ preventScroll: true });
    if (!meLL) locateMe().then(l => { if (l) { meLL = l; placeMe(); } });
  } else {
    stopNav();
    freeDest = null;
    if (freeMark && map) { map.removeLayer(freeMark); freeMark = null; }
    if (liveLayer) liveLayer.clearLayers();
    drawUnlocked();
  }
}
function setGoNote(t) { const el = document.getElementById('goNote'); if (el) el.textContent = t; }
async function pickDest(d) {
  freeDest = { label: d.name || 'Dropped pin', lat: +d.lat, lon: +d.lon, back: !!d.back };
  const sg = document.getElementById('goSugg'); if (sg) sg.innerHTML = '';
  const inp = document.getElementById('goQ'); if (inp) inp.value = freeDest.label;
  if (freeMark) map.removeLayer(freeMark);
  freeMark = L.marker([freeDest.lat, freeDest.lon], { icon: stopIcon('★'), zIndexOffset: 800 }).addTo(map);
  await routeFree(freeDest);
}
async function routeFree(dest, quiet) {
  if (!dest) return;
  if (!meLL) { const l = await locateMe(); if (l) { meLL = l; placeMe(); } }
  const from = meLL || { lat: map.getCenter().lat, lon: map.getCenter().lng };
  setGoNote('Finding a cart-friendly route…');
  let leg = null;
  try {
    await connectStops([]);
    leg = await withRoads(() => roadApi.trip(from, dest, { risky: freeRisky, heading: rerouteCourse }));
  } catch (e) { leg = null; }
  if (!freeOn) return;
  if (!leg || !leg.points || leg.points.length < 2) {
    if (quiet && navRoute) return;
    if (liveLayer) liveLayer.clearLayers();
    stopNav();
    const rule = roadApi && roadApi.rule;
    const stopped = leg && (leg.reason === 'timeout' || leg.reason === 'budget');
    setGoNote(rule && GCMRule.routeStop ? GCMRule.routeStop(rule, { risky: !!freeRisky, reason: stopped ? 'timeout' : 'none' }) : (freeRisky ? 'No way through, even with risky stretches.' : 'No legal route there. Try ⚠️ Risky to see short-stretch options.'));
    return;
  }
  if (liveLayer) liveLayer.clearLayers();
  addRouteLine(leg.points, liveLayer, leg.dashed);
  const risky = (leg.runs || []).filter(r => r.risky);
  risky.forEach(r => L.polyline(r.points, { renderer: routeR, pane: 'route', color: '#e5484d', weight: 6, dashArray: '8 8', interactive: false }).addTo(liveLayer));
  const mi = (navRouteLen(leg.points) / 1609.34).toFixed(1);
  const zw = zoneWarning([leg.points], [dest], true);
  setGoNote((risky.length ? `${mi} mi · ⚠️ ${risky.length} risky stretch${risky.length > 1 ? 'es' : ''} (red dashes). Use caution.` : `${mi} mi on legal golf cart roads.`) + (zw ? ' ' + zw : ''));
  if (!quiet) frameLatLngs(leg.points.concat([[from.lat, from.lon]]));
  beginNav(leg, -1, dest);
  if (!quiet) trackShop('partner_route');
}
function navRouteLen(pts) { let m = 0; for (let i = 1; i < pts.length; i++) m += GCMNav.hav(pts[i - 1], pts[i]); return m; }
function wireFree() {
  const inp = document.getElementById('goQ'), sg = document.getElementById('goSugg');
  if (!inp) return;
  inp.oninput = () => {
    clearTimeout(freeTimer);
    freeTimer = setTimeout(async () => {
      const q = inp.value;
      const list = await searchPlaces(q);
      if (inp.value !== q) return;
      sg.innerHTML = list.map((x, k) => (x.farLabel ? `<div class="sugg-far">Farther away (over ${GCMGeo.NEAR_MI} mi)</div>` : '') + `<button type="button" class="sugg" data-k="${k}"><b>${esc(x.name)}</b><span>${esc(x.sub || '')}</span></button>`).join('');
      sg.querySelectorAll('.sugg').forEach(b => { b.onclick = () => pickDest(list[+b.dataset.k]); });
    }, 200);
  };
  document.querySelectorAll('#goMode button').forEach(b => {
    b.onclick = () => {
      freeRisky = b.dataset.mode === 'risky';
      document.querySelectorAll('#goMode button').forEach(x => x.setAttribute('aria-pressed', x === b ? 'true' : 'false'));
      if (freeDest) routeFree(freeDest);
    };
  });
  document.getElementById('goBack').onclick = () => freeMode(false);
  document.querySelectorAll('.go-open').forEach(b => { b.onclick = () => freeMode(true); });
}

function locateMe() {
  if (!navigator.geolocation || !navigator.geolocation.getCurrentPosition) return Promise.resolve(null);
  return new Promise(resolve => {
    let done = false;
    const finish = v => {
      if (done) return;
      done = true;
      resolve(v);
    };
    const timer = setTimeout(() => finish(null), 8500);
    navigator.geolocation.getCurrentPosition(
      p => {
        clearTimeout(timer);
        const lat = p.coords.latitude, lon = p.coords.longitude;
        finish(finite(lat, lon) ? { lat, lon } : null);
      },
      () => { clearTimeout(timer); finish(null); },
      { enableHighAccuracy: true, timeout: 8000, maximumAge: 15000 }
    );
  });
}
function clearLiveRoute() {
  stopNav();
  if (liveLayer) liveLayer.clearLayers();
  setStartNote('');
}
async function startExperience() {
  const token = ++startToken;
  const btn = document.getElementById('startEx');
  const stops = ((activeEx && activeEx.stops) || []).filter(s => finite(s.lat, s.lon));
  if (!map || !stops.length) {
    setStartNote('This ride has no stops yet.');
    return;
  }
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Finding you…';
  }
  let from = meLL;
  let usedCenter = false;
  if (!from) {
    const loc = await locateMe();
    if (token !== startToken) return;
    if (loc) {
      meLL = loc;
      from = loc;
      placeMe();
    }
  }
  if (!from) {
    const c = map.getCenter();
    from = { lat: c.lat, lon: c.lng };
    usedCenter = true;
  }
  if (btn) btn.textContent = 'Routing…';
  // Nearest-stop start: on unless the partner turned it off; the rider can switch back to shop order.
  const allowed = !!(baseEx && baseEx.nearest_start !== false && !usedCenter);
  const plan = GCMStopOrder.plan((baseEx && baseEx.stops) || [], usedCenter ? null : from, allowed && !riderShopOrder);
  const reordered = plan.reordered;
  activeEx = reordered ? Object.assign({}, baseEx, { stops: plan.order.map(i => baseEx.stops[i]) }) : baseEx;
  setOrderNote(allowed, reordered, plan);
  const ordered = activeEx.stops.filter(s => finite(s.lat, s.lon));
  drawUnlocked({ noFrame: true });
  const first = ordered[0];
  let legs = null;
  try { legs = await connectStops([from, routePoint(first)]); }
  catch (e) { legs = null; }
  if (token !== startToken || !liveLayer) return;
  liveLayer.clearLayers();
  const leg = legs && legs[0];
  const drawn = !!(leg && leg.points && leg.points.length >= 2);
  if (drawn) addRouteLine(leg.points, liveLayer, leg.dashed);
  if (usedCenter && !drawn) {
    setStartNote(`Location is off, and there’s no legal ${vehWord()} road from the middle of the map to the first stop. Turn on location, or follow the pins.`);
  } else if (usedCenter) {
    setStartNote(leg.dashed
      ? 'Location is off. Turn it on to start from you. This short hop starts from the middle of the map.'
      : 'Location is off. Turn it on to start from you. This route starts from the middle of the map.');
  } else if (!drawn) {
    setStartNote(`No legal ${vehWord()} road from here to the first stop. The pins still mark each stop.`);
  } else if (leg.dashed) {
    setStartNote('A short hop from you to the first stop.');
  } else {
    setStartNote('Legal golf cart roads from you to the first stop.');
  }
  guided = true;
  trackShop('experience_started', { ride: activeEx && activeEx.id });
  stopIdx = activeEx.stops.indexOf(first);
  if (drawn) frameLatLngs(leg.points);
  else panIntoView(L.latLng(+first.lat, +first.lon), 15);
  updateNext();
  if (drawn) { beginNav(leg, ((activeEx && activeEx.stops) || []).indexOf(first)); if (follow) follow.start(); }
  paintOrder();
  focusEx(true);
  scheduleRoads();
  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Start experience';
  }
}

function setOrderNote(allowed, reordered, plan) {
  if (!allowed || (!reordered && !riderShopOrder)) { orderHTML = ''; paintOrder(); return; }
  const way = { 'loop-forward': 'then around the loop in the shop’s direction, the shorter way.',
    'loop-backward': 'then around the loop the other way, which is shorter from here.',
    'line-forward-first': 'then the stops after it, then back for the earlier ones. That’s the shorter way.',
    'line-backward-first': 'then back through the earlier stops, then on to the later ones. That’s the shorter way.' }[plan.mode] || '';
  orderHTML = riderShopOrder
    ? `<span>Following the shop’s order.</span> <button type="button" class="linkish order-toggle">Start at my nearest stop</button>`
    : `<span><b>Starting at your nearest stop</b>, ${esc(way)}</span> <button type="button" class="linkish order-toggle">Use shop order</button>`;
  paintOrder();
}
// Same note in the dock and on the turn-by-turn banner (the dock is hidden while navigating on a phone).
let orderHTML = '';
function paintOrder() {
  for (const id of ['orderNote', 'navOrder']) {
    const el = document.getElementById(id);
    if (!el) continue;
    el.hidden = !orderHTML;
    el.innerHTML = orderHTML;
    const b = el.querySelector('.order-toggle');
    if (b) b.onclick = () => { riderShopOrder = !riderShopOrder; startExperience(); };
  }
}

function markActive(id) {
  panel.querySelectorAll('.xcard').forEach(el => {
    const on = el.dataset.ex === id;
    el.classList.toggle('active', on);
    el.setAttribute('aria-pressed', on ? 'true' : 'false');
    const go = el.querySelector('.xgo');
    if (go) go.textContent = on ? 'Stops on the map' : 'Show stops';
  });
}
// Focus: once a renter picks a ride, the other rides fold away until "All experiences".
function focusEx(on) {
  document.body.classList.toggle('focus-ex', !!on && !!activeEx);
  const b = document.getElementById('allEx');
  if (b) b.hidden = !(on && activeEx);
}
function selectEx(id) {
  const ex = (unlocked && unlocked.experiences) || [];
  activeEx = baseEx = ex.find(x => x.id === id) || null;
  if (activeEx) trackShop('experience_opened', { ride: activeEx.id });
  riderShopOrder = false;
  setOrderNote(false);
  stopIdx = 0;
  guided = false;
  startToken++;
  clearLiveRoute();
  markActive(id);
  const btn = document.getElementById('startEx');
  if (btn) {
    btn.disabled = false;
    btn.textContent = 'Start experience';
  }
  drawUnlocked();
}

// Download this shop's town for offline (public/offline.js). Online, everything still loads live first;
// the saved copy is only used with no signal, and then the page says the map may be outdated.
function wireOffline() {
  const O = window.GCMOffline, b = document.getElementById('offBtn'), n = document.getElementById('offNote');
  if (!O || !b || !region) return;
  b.hidden = false;
  const extra = () => {
    const photos = [];
    const shop = unlocked && unlocked.shop;
    if (shop && safeLogo(shop.logo_url)) photos.push(shop.logo_url);
    for (const e of (unlocked && unlocked.experiences) || []) {
      for (const s of e.stops || []) if (safeLogo(s.photo)) photos.push(s.photo);
    }
    return [location.pathname + location.search, '/track.js', '/p.js', '/offline.js', '/roadrule.js', '/router.js', '/nav.js',
      '/vendor/leaflet/leaflet.js', '/vendor/leaflet/leaflet.css',
      `/api/partner/public/${encodeURIComponent(slug)}` + (codeParam ? `/unlock?code=${encodeURIComponent(codeParam)}` : ''),
      ...photos];
  };
  let busy = false;
  const paint = async () => {
    const m = O.list()[region.id];
    if (m) { b.textContent = `✅ ${region.name} saved for offline`; n.textContent = `Saved ${O.fmtDate(m.at)} (${O.fmtBytes(m.bytes)}). Updates itself when you are online. Tap to remove.`; }
    else { const sz = await O.sizeOf(region.id); b.textContent = `⬇️ Download map for offline${sz ? ` (${O.fmtBytes(sz)})` : ''}`; n.textContent = 'Keeps roads, stops and directions working with no signal.'; }
  };
  b.onclick = async () => {
    if (busy) return;
    if (O.isDownloaded(region.id)) { if (confirm(`Remove the offline copy of ${region.name}?`)) { await O.remove(region.id); paint(); } return; }
    busy = true; b.disabled = true;
    try { await O.download(region.id, { extra: extra(), optional: extra(), onProgress: (d, t, by) => { b.textContent = `⬇️ Downloading ${Math.round(100 * d / t)}% (${O.fmtBytes(by)})`; } }); }
    catch (e) { n.textContent = 'Download failed. Check your connection and try again.'; }
    busy = false; b.disabled = false; paint();
  };
  addEventListener('gcm-offline-refreshed', paint);
  paint();
}
// Rules quiz gate: when the shop turned it on, the map opens only after every answer is right.
// The pass is recorded by the partner Worker (code and time) and remembered on this device for a day.
async function quizGate() {
  const shop = unlocked && unlocked.shop;
  const code = (unlocked && unlocked.code) || codeParam;
  if (!shop || !shop.quiz_on || !window.GCMQuiz) return false;
  if (GCMQuiz.passed(localStorage, slug, code)) return false;
  applyShop(shop, true);
  ticker.hidden = true;
  const top = document.getElementById('goTop'); if (top) top.hidden = true;
  blurbEl.textContent = 'One quick rules check, then your map opens.';
  let rule = null;
  try {
    const [regs, rr] = [await loadRegions(), await loadRules()];
    const region = regs.find(r => r.id === shop.region_id);
    if (region && rr && rr[region.state]) rule = GCMRule.ruleFor(rr, region, shopVeh());
  } catch (e) { rule = null; }
  const qs = GCMQuiz.build({ rule, vehicle: shopVeh(), shopRules: shop.rental && shop.rental.rules });
  panel.innerHTML = `<div class="dock-scroll" id="dockScroll"><form id="quizForm" class="quiz" novalidate>
    <p class="yay-kicker">Before you drive</p>
    <h2 class="sec">Quick rules check</h2>
    <p class="fine">${esc(shop.name)} asks every renter to answer these first. It takes under a minute.</p>
    <p class="fine" id="quizNotice">${esc(GCMQuiz.NOTICE)}</p>
    ${qs.map((q, i) => `<fieldset class="qz" data-q="${esc(q.id)}"><legend>${i + 1}. ${esc(q.text)}</legend>
      ${q.options.map(o => `<label class="qz-opt"><input type="radio" name="qz_${esc(q.id)}" value="${esc(o.id)}"> ${esc(o.text)}</label>`).join('')}
      <p class="qz-why" hidden></p></fieldset>`).join('')}
    <p><button type="submit" class="start" id="quizSend">Check my answers</button></p>
    <p class="msg" id="quizMsg" hidden role="status"></p>
  </form></div>`;
  const form = document.getElementById('quizForm');
  const msg = document.getElementById('quizMsg');
  const say = (ok, t) => { msg.hidden = false; msg.className = 'msg' + (ok ? '' : ' err'); msg.textContent = t; };
  form.onsubmit = async e => {
    e.preventDefault();
    const answers = {};
    qs.forEach(q => { const c = form.querySelector(`input[name="qz_${q.id}"]:checked`); if (c) answers[q.id] = c.value; });
    const g = GCMQuiz.grade(qs, answers);
    form.querySelectorAll('.qz').forEach(fs => {
      const q = qs.find(x => x.id === fs.dataset.q);
      const bad = g.wrong.includes(q.id);
      fs.classList.toggle('bad', bad);
      const why = fs.querySelector('.qz-why');
      why.hidden = !bad;
      why.textContent = bad ? (answers[q.id] ? 'Not quite. Try again.' : 'Pick an answer.') : '';
    });
    if (!g.ok) { say(false, g.wrong.length === 1 ? 'One answer needs another look.' : g.wrong.length + ' answers need another look.'); return; }
    document.getElementById('quizSend').disabled = true;
    try {
      const r = await fetch(`${API}/public/${encodeURIComponent(slug)}/quiz`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, answers }),
      });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { say(false, j.error || 'Could not save your answers. Try again.'); return; }
      GCMQuiz.markPassed(localStorage, slug, code);
      await unlockedView();
    } catch (err) {
      say(false, 'Could not save your answers. Check your connection and try again.');
    } finally {
      const b = document.getElementById('quizSend'); if (b) b.disabled = false;
    }
  };
  return true;
}

// Cart home page (public/cartpage.js): a fresh scan of a fleet cart sticker opens that cart's page
// first (phone, return time, report, charging tips, local rules and sign-off, spots). Open the map goes on.
let cartHomeDone = false;
async function cartHome() {
  if (cartHomeDone || !window.GCMCartPage || !unlocked) return false;
  if (!GCMCartPage.shouldShow({ cart: unlocked.cart, codeParam, params })) return false;
  cartHomeDone = true;
  const shop = unlocked.shop || {};
  const code = unlocked.code || codeParam;
  applyShop(shop, true);
  blurbEl.textContent = 'Cart ' + unlocked.cart + ': help, rules, and the map for this cart.';
  ticker.hidden = true;
  const top = document.getElementById('goTop'); if (top) top.hidden = true;
  let rule = null;
  try {
    const [regs, rr] = [await loadRegions(), await loadRules()];
    const reg = regs.find(r => r.id === shop.region_id);
    if (reg && rr && rr[reg.state]) rule = GCMRule.ruleFor(rr, reg, shopVeh());
  } catch (e) { rule = null; }
  const r = shop.rental || {};
  const phoneText = (window.GCMHelp && GCMHelp.display && GCMHelp.display(r.phone || shop.phone)) || '';
  GCMCartPage.mount(panel, {
    api: API, slug, code, data: unlocked, rule, vehicle: shopVeh(), storage: localStorage, phoneText,
    report: slot => { if (window.GCMReport) GCMReport.mount(slot, { api: API, slug, code, cart: unlocked.cart || '', shopName: shop.name, phone: phoneText }); },
    onMap: () => { unlockedView(); },
  });
  return true;
}

async function unlockedView() {
  if (await cartHome()) return;
  if (await quizGate()) return;
  const shop = unlocked.shop;
  trackShop('partner_open', { code: unlocked.code || codeParam });
  applyShop(shop, true);
  document.body.classList.add('is-open');
  ticker.hidden = true;
  confetti.hidden = reduceMotion();
  const ex = unlocked.experiences || [];
  const af = unlocked.affiliates || [];
  const code = unlocked.code || codeParam;
  panel.innerHTML = `
    <div class="dock-scroll" id="dockScroll">
      <div class="yay">
        <p class="yay-kicker">You’re in</p>
        <p>Code <b>${esc(code)}</b>${unlocked.cart ? ` (cart ${esc(unlocked.cart)})` : ''} unlocked ${esc(shop.name)}. Pick a ride, then start from where you are.</p>
      </div>
      ${rentalCard(shop)}
      <div id="reportSlot"></div>
      <div class="offrow"><button class="allex" id="offBtn" type="button" hidden>⬇️ Download map for offline</button><p class="fine" id="offNote" aria-live="polite"></p></div>
      <div id="goPane" hidden>
        <button class="allex" id="goBack" type="button">‹ Back to experiences</button>
        <h2 class="sec">Navigate somewhere else</h2>
        <input id="goQ" class="goq" type="search" placeholder="Search a place or street" autocomplete="off" aria-label="Where to?">
        <div id="goSugg" class="gosugg"></div>
        <p class="fine">Or tap the map to drop a pin.</p>
        <div class="gomode" id="goMode" role="group" aria-label="Route mode"><button type="button" data-mode="legal" aria-pressed="true">✅ Legal only</button><button type="button" data-mode="risky" aria-pressed="false">⚠️ Risky</button></div>
        <p class="legend" id="goNote" aria-live="polite"></p>
      </div>
      <button class="go-open goopen" type="button">🧭 Navigate somewhere else</button>
      <button class="allex" id="allEx" type="button" hidden>‹ All experiences</button>
      <h2 class="sec">Experiences</h2>
      <p class="subsec">Tap one. Its stops light up on the map.</p>
      ${ex.map((e, i) => `<button class="xcard" type="button" data-ex="${esc(e.id)}" aria-pressed="false">
        <span class="xmeta"><span class="num">${String(i + 1).padStart(2, '0')}</span><span class="chip">${(e.stops || []).length} ${(e.stops || []).length === 1 ? 'stop' : 'stops'}</span>${window.GCMSeason && GCMSeason.label(e) ? `<span class="chip season" translate="no" data-from="${esc(e.starts_on || '')}" data-until="${esc(e.ends_on || '')}">${esc(GCMSeason.label(e, window.GCMLang ? GCMLang.lang() : 'en'))}</span>` : ''}</span>
        <span class="xtitle" translate="no">${esc(e.title)}</span>
        ${e.description ? `<span class="xdesc" translate="no">${esc(e.description)}</span>` : ''}
        <span class="xgo">Show stops</span>
      </button>`).join('') || '<p class="fine">No rides pinned yet. Ask the shop. Partner offers may still be on the map.</p>'}
      <div class="offers"><h2 class="sec">Partner offers</h2>
      ${af.map(a => `<button class="ocard" type="button" data-af="${esc(a.id)}">
        <span class="star" aria-hidden="true">★</span>
        <span><span class="xtitle">${esc(a.name)}</span><span class="xdesc">${esc(a.offer || 'Partner offer')}${a.coupon ? ` · coupon <code>${esc(a.coupon)}</code>` : ''}</span></span>
      </button>`).join('') || '<p class="fine">No partner offers yet.</p>'}
      ${(unlocked.places || []).length ? `<h2 class="sec">Places to see</h2>
      ${(unlocked.places || []).map(p => `<button class="ocard pcard" type="button" data-place="${esc(p.id)}">
        <span class="star" aria-hidden="true">${placeUi(p.category)[0]}</span>
        <span><span class="xtitle">${esc(p.name)}</span><span class="xdesc">${esc(placeUi(p.category)[1])}${p.note ? ` · ${esc(p.note)}` : ''}</span></span>
      </button>`).join('')}` : ''}</div>
      <p class="legend">Green roads are legal for a ${esc(vehWord())}. Red roads are off limits. The blue line is your route.</p>
      <p class="legend muted" id="vehLegend">${esc(vehLegend())}</p>
      ${zones().length ? '<p class="legend zone-legend">⛔ Red shaded areas and red dotted roads are off limits. The shop marked them. Routes go around them when there is a legal way.</p>' : ''}
      <p class="legend">Numbered pins are stops. Amber ★ pins are partner offers.${(unlocked.places || []).length ? ' Icon pins (🍽️ 🌅 ❓ 💡 📍) are places to see. Tap one to read about it.' : ''}</p>
      <p class="legend" id="routeNote" aria-live="polite"></p>
    </div>
    ${ex.length ? `<div class="dock-foot"><button class="start" id="startEx" type="button">Start experience</button><p class="fine" id="orderNote" aria-live="polite" hidden></p><p class="fine" id="startNote" aria-live="polite"></p></div>` : ''}`;
  wireOffline();

  panel.querySelectorAll('.xcard').forEach(el => {
    el.onclick = () => { selectEx(el.dataset.ex); focusEx(true); };
  });
  wireFree();
  const allBtn = document.getElementById('allEx');
  if (allBtn) allBtn.onclick = () => focusEx(false);
  panel.querySelectorAll('.ocard').forEach(el => {
    el.onclick = () => {
      if (el.dataset.af) trackShop('affiliate_tap', { pin: el.dataset.af });
      const hit = el.dataset.place ? placeMarks.find(a => a.id === el.dataset.place) : affMarks.find(a => a.id === el.dataset.af);
      if (hit && map) {
        panIntoView(hit.marker.getLatLng(), Math.max(map.getZoom(), 15));
        hit.marker.openPopup();
      }
    };
  });
  const startBtn = document.getElementById('startEx');
  if (startBtn) startBtn.onclick = () => { startExperience(); };
  if (ex[0]) {
    activeEx = baseEx = ex[0];
    markActive(ex[0].id);
  }
  try {
    await loadLeaflet();
    ensureMap();
    await new Promise(r => requestAnimationFrame(r));
    map.invalidateSize();
    await drawUnlocked();
  } catch (e) {
    setRouteNote('Map couldn’t load. Your stops are still listed above.');
    mapCard.hidden = false;
  }
  if (window.GCMHelp && unlocked && unlocked.shop && unlocked.shop.phone) {
    GCMHelp.mount(document, { phone: unlocked.shop.phone, shopName: unlocked.shop.name, getFix: () => meLL });
  }
  if (window.GCMReport && unlocked && unlocked.shop) {
    const r = unlocked.shop.rental || {};
    GCMReport.mount(document.getElementById('reportSlot'), {
      api: API, slug, code: unlocked.code || codeParam, cart: unlocked.cart || '',
      shopName: unlocked.shop.name, phone: (window.GCMHelp && GCMHelp.display && GCMHelp.display(r.phone || unlocked.shop.phone)) || '',
    });
  }
  armNudges();
  // The "head back soon" email links here with back=1: open straight to the route back.
  if (params.get('back') === '1' && map) routeBack().catch(() => {});
}

// Return-by and range reminders. The shop sets return_by (HH:MM), range_mi, and a return spot.
let nudgeTimer = 0, nudgeSaid = new Set();
function batteryPct() {
  try {
    const s = JSON.parse(localStorage.getItem('gcm-range') || '{}');
    if (s.battery == null || s.battery === '') return 100;
    const n = +s.battery;
    return Number.isFinite(n) ? n : 100;
  } catch (e) { return 100; }
}
function paintNudge(lines) {
  const el = document.getElementById('nudgeBar');
  if (!el) return;
  if (!lines || !lines.length) { el.hidden = true; el.textContent = ''; return; }
  el.hidden = false;
  const s = (unlocked && unlocked.shop) || {};
  const canRoute = finite(s.return_lat, s.return_lon) && !(freeOn && freeDest && freeDest.back);
  el.innerHTML = `<span class="nudge-text">${esc(lines.map(n => n.text).join(' '))}</span>` +
    (canRoute ? '<button type="button" id="nudgeBack" class="nudge-back">Route me back</button>' : '');
  const b = document.getElementById('nudgeBack');
  if (b) b.onclick = () => { routeBack(); };
}
// Cart-legal route to the shop's return spot, through the same free-route nav as any destination.
async function routeBack() {
  const s = (unlocked && unlocked.shop) || {};
  if (!finite(s.return_lat, s.return_lon) || !map) return false;
  freeMode(true);
  freeRisky = false;
  document.querySelectorAll('#goMode button').forEach(x => x.setAttribute('aria-pressed', x.dataset.mode === 'legal' ? 'true' : 'false'));
  const el = document.getElementById('nudgeBack'); if (el) el.remove();
  await pickDest({ name: 'Return spot: ' + ((s.rental && s.rental.return_spot) || s.name || 'shop'), lat: +s.return_lat, lon: +s.return_lon, back: true });
  return true;
}
function voiceBusy() {
  return !!(navVoice && (navVoice.speaking() || navVoice.pending()));
}
function nudgeMuted() {
  return navMuted || !!(window.GCMFollow && GCMFollow.isMuted && GCMFollow.isMuted());
}
async function homeTrip() {
  const s = (unlocked && unlocked.shop) || {};
  if (!meLL || !finite(s.return_lat, s.return_lon) || !window.GCMRemind || !window.GCMNav) return null;
  let leg = null;
  try {
    const legs = await connectStops([meLL, { lat: +s.return_lat, lon: +s.return_lon }]);
    leg = legs && legs[0];
  } catch (e) { leg = null; }
  if (!leg || !leg.points || leg.points.length < 2) return null;
  const homeMi = GCMRemind.pathMiles(leg.points, GCMNav.hav);
  if (homeMi == null) return null;
  return { homeMi, travelMin: GCMRemind.travelMinutes(homeMi, shopVeh()) };
}
async function refreshNudge() {
  if (!window.GCMRemind || !unlocked || !unlocked.shop) { paintNudge([]); return 60000; }
  const s = unlocked.shop;
  const plan = GCMRemind.returnPlan ? GCMRemind.returnPlan(s, unlocked.booking) : { returnBy: s.return_by || '' };
  const hasTime = GCMRemind.hasReturnTime ? GCMRemind.hasReturnTime(plan) : !!s.return_by;
  const hasRange = +s.range_mi > 0;
  if (!hasTime && !hasRange) { paintNudge([]); return 60000; }
  if (!meLL) { const loc = await locateMe(); if (loc) { meLL = loc; placeMe(); } }
  const pinned = finite(s.return_lat, s.return_lon);
  const trip = pinned ? await homeTrip() : null;
  if (pinned && !trip) return 5000;
  const lines = GCMRemind.nudges({
    now: new Date(),
    returnBy: plan.returnBy,
    returnAt: plan.returnAt,
    leadMin: plan.leadMin,
    travelMin: trip ? trip.travelMin : (hasTime ? 0 : null),
    homeMi: trip ? trip.homeMi : null,
    rangeMi: s.range_mi,
    batteryPct: batteryPct(),
  });
  paintNudge(lines);
  for (const n of lines) {
    if (nudgeSaid.has(n.id)) continue;
    if (nudgeMuted()) { nudgeSaid.add(n.id); continue; }
    if (voiceBusy()) continue;
    navVoice.say(n.text);
    nudgeSaid.add(n.id);
  }
  return 60000;
}
function armNudges() {
  if (nudgeTimer) clearTimeout(nudgeTimer);
  const tick = async () => {
    let wait = 60000;
    try { wait = await refreshNudge(); } catch (e) { wait = 15000; }
    nudgeTimer = setTimeout(tick, wait || 60000);
  };
  tick();
}

async function boot() {
  if (!slug) {
    setLockedChrome();
    titleEl.textContent = 'Missing shop';
    blurbEl.textContent = 'This link needs a shop name on the end.';
    panel.innerHTML = '<div class="msg err">Open a shop link like /p/your-shop.</div>';
    return;
  }
  try {
    await loadRegions();
  } catch (e) {
    panel.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
    return;
  }
  try {
    if (isGo && (codeParam || handoffParam)) {
      // A handoff token (from "Open in the app") gives the same unlock without counting another code use.
      const r = await fetch(handoffParam
        ? `${API}/public/${encodeURIComponent(slug)}/redeem?token=${encodeURIComponent(handoffParam)}`
        : `${API}/public/${encodeURIComponent(slug)}/unlock?code=${encodeURIComponent(codeParam)}`);
      const j = await r.json();
      if (!r.ok) {
        renderLocked(j.shop ? { shop: j.shop } : null, j.error || 'Could not unlock');
        return;
      }
      unlocked = seasonal(j);
      // A handoff redeem does not spend a code, so it is not another unlock.
      if (!handoffParam) trackShop('partner_unlock', { code: j.code || codeParam });
      // CarPlay Experiences (public/carplay.js experiences()) reads this to show the shop's rides in the car.
      // The whole unlock answer is saved because unlock counts a use (single-use codes would fail a second call).
      try { localStorage.setItem('gcm_partner_access', JSON.stringify({ slug, code: j.code || codeParam, cart: j.cart || '', at: Date.now(), shop: j.shop, experiences: j.experiences, affiliates: j.affiliates, booking: j.booking || null })); } catch (e) {}
      try { if (j.grant) localStorage.setItem(GRANT_KEY, j.grant); } catch (_) {}

      await unlockedView();
      addAppButton();
    } else if (savedAccess()) {
      // Unlocked earlier (rental code in Settings, or a code link): show it again without another code use.
      unlocked = seasonal(savedAccess());
      await unlockedView();
    } else {
      const r = await fetch(`${API}/public/${encodeURIComponent(slug)}`);
      const j = await r.json();
      if (!r.ok) {
        setLockedChrome();
        titleEl.textContent = 'Shop not found';
        blurbEl.textContent = 'That link doesn’t match a rental shop.';
        ticker.hidden = true;
        panel.innerHTML = `<div class="msg err">${esc(j.error || 'Shop not found')}</div>`;
        return;
      }
      renderLocked(j);
    }
  } catch (e) {
    panel.innerHTML = `<div class="msg err">${esc(e.message)}</div>`;
  }
}

// "Open in the app": trade the saved grant for a 10-minute single-use token, then open the app with it.
// If the app isn't installed the page stays put, so after a moment we offer the App Store instead (Google Play on Android).
function addAppButton() {
  if (!AL.wantsAppButton(window)) return;
  let grant = '';
  try { grant = localStorage.getItem(GRANT_KEY) || ''; } catch (_) {}
  const host = document.querySelector('.yay');
  if (!grant || !host || document.getElementById('openApp')) return;
  const b = document.createElement('button');
  b.type = 'button'; b.id = 'openApp'; b.className = 'allex'; b.textContent = 'Open in the Golf Cart Maps app';
  const note = document.createElement('p'); note.className = 'fine'; note.id = 'openAppNote';
  host.append(b, note);
  b.addEventListener('click', async () => {
    b.disabled = true; note.textContent = '';
    try {
      const r = await fetch(`${API}/public/${encodeURIComponent(slug)}/handoff`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant }),
      });
      const j = await r.json();
      if (!r.ok || !j.token) throw new Error(j.error || 'Could not open the app');
      const t = setTimeout(() => {
        if (document.visibilityState === 'visible') {
          const android = /Android/i.test(navigator.userAgent || '');
          const store = android && AL.PLAY_STORE ? AL.PLAY_STORE : AL.APP_STORE;
          const label = android && AL.PLAY_STORE ? 'Get it on Google Play' : 'Get it on the App Store';
          note.innerHTML = `Don’t have the app? <a href="${store}">${label}</a>, then tap this button again.`;
        }
      }, 1800);
      document.addEventListener('visibilitychange', () => clearTimeout(t), { once: true });
      location.href = AL.handoffUrl(slug, j.token);
    } catch (e) {
      note.textContent = e.message;
    } finally {
      b.disabled = false;
    }
  });
}

function savedAccess() {
  const a = window.GCMRental && window.GCMRental.load(localStorage);
  return a && a.slug === slug && a.shop ? { unlocked: true, ...a } : null;
}

boot();
