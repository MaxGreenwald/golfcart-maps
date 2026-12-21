// Joyride mode: cruise with the map open and no destination. The live GPS puck becomes the
// cart icon, sparkles trail while moving, and nearby fun spots light up. Turn-by-turn stays
// on GCMFollow; this module never starts a route or changes road rules.
(function (root) {
  const FUN = {
    restaurant: 1, cafe: 1, ice_cream: 1, bar: 1, park: 1, attraction: 1,
    museum: 1, theatre: 1, golf_course: 1, beach: 1,
  };
  const KIND = {
    restaurant: 'Food', cafe: 'Cafe', ice_cream: 'Treat', bar: 'Drinks', park: 'Park',
    attraction: 'Spot', museum: 'Museum', theatre: 'Show', golf_course: 'Golf', beach: 'Beach',
  };
  const EMO = {
    restaurant: '🌮', cafe: '☕', ice_cream: '🍦', bar: '🍹', park: '🌳',
    attraction: '⭐', museum: '🏛️', theatre: '🎭', golf_course: '⛳', beach: '🏖️',
  };
  const NEAR_M = 900, NEAR_N = 8, MOVE_MS = 0.8, ASK_MS = 1.5, ASK_HOLD_MS = 2500;
  const rad = Math.PI / 180;
  function hav(a, b) {
    const dl = (b[0] - a[0]) * rad, dn = (b[1] - a[1]) * rad;
    const x = Math.sin(dl / 2) ** 2 + Math.cos(a[0] * rad) * Math.cos(b[0] * rad) * Math.sin(dn / 2) ** 2;
    return 2 * 6371000 * Math.asin(Math.sqrt(x));
  }
  function reducedMotion() {
    try { return !!(root.matchMedia && root.matchMedia('(prefers-reduced-motion: reduce)').matches); }
    catch (_) { return false; }
  }
  // pois: region rows [name, kind, lon, lat, extra]. golf: [{name, lat, lon}].
  // Returns the closest fun spots within NEAR_M, at most NEAR_N, nearest first.
  function nearby(lat, lon, pois, golf, o) {
    o = o || {};
    const maxM = o.maxM == null ? NEAR_M : o.maxM, limit = o.limit == null ? NEAR_N : o.limit;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return [];
    const here = [lat, lon], out = [];
    (pois || []).forEach(p => {
      if (!p || !FUN[p[1]]) return;
      const plat = +p[3], plon = +p[2];
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) return;
      const d = hav(here, [plat, plon]);
      if (d <= maxM) out.push({ name: String(p[0] || 'Place'), kind: p[1], lat: plat, lon: plon, m: d, src: 'poi' });
    });
    (golf || []).forEach(c => {
      const plat = +c.lat, plon = +c.lon;
      if (!Number.isFinite(plat) || !Number.isFinite(plon)) return;
      const d = hav(here, [plat, plon]);
      if (d <= maxM) out.push({ name: String(c.name || 'Golf course'), kind: 'golf_course', lat: plat, lon: plon, m: d, src: 'golf', id: c.id });
    });
    out.sort((a, b) => a.m - b.m);
    const seen = new Set(), uniq = [];
    for (const x of out) {
      const k = x.name.toLowerCase() + '|' + x.lat.toFixed(4) + '|' + x.lon.toFixed(4);
      if (seen.has(k)) continue;
      seen.add(k); uniq.push(x);
      if (uniq.length >= limit) break;
    }
    return uniq;
  }
  function moving(coords) {
    const sp = coords && coords.speed;
    return Number.isFinite(sp) && sp >= MOVE_MS;
  }
  function cruising(coords) {
    const sp = coords && coords.speed;
    return Number.isFinite(sp) && sp >= ASK_MS;
  }

  const CSS = `
#joyPill{position:absolute;right:52px;top:10px;z-index:2;border:0;border-radius:999px;padding:8px 12px;font:800 13px Nunito,system-ui,sans-serif;background:#fff8dc;color:#5a4300;box-shadow:0 2px 8px rgba(11,60,80,.15);cursor:pointer;min-height:36px}
#shead #title,#shead #sub{padding-right:118px}
#joyPill[hidden],#joyAsk[hidden],#joyNear[hidden],#joyEnd[hidden],#joyRecenter[hidden]{display:none!important}
#joyPill.on{background:#ffd23f}
#joyAsk{position:absolute;z-index:1105;left:50%;transform:translateX(-50%);bottom:calc(var(--joy-bot, 90px) + 58px);width:min(340px,calc(100% - 28px));background:#fff;border-radius:16px;box-shadow:var(--sh);padding:12px 14px;font:700 14px Nunito,system-ui,sans-serif;color:var(--ink)}
#joyAsk p{margin:0 0 10px}
#joyAsk .row{display:flex;gap:8px}
#joyAsk button{flex:1;border:0;border-radius:12px;padding:10px;font:800 14px Nunito;cursor:pointer}
#joyAsk .go{background:#ffd23f;color:#5a4300}#joyAsk .no{background:#eef5f7;color:#43606b}
#joyNear{position:absolute;z-index:1002;left:calc(var(--sal) + 12px);right:calc(var(--sar) + 12px);display:flex;gap:6px;overflow-x:auto;scrollbar-width:none;-webkit-overflow-scrolling:touch;padding:2px 0}
#joyNear::-webkit-scrollbar{display:none}
#joyNear button{flex:none;border:0;border-radius:999px;padding:8px 12px;font:800 12px Nunito,system-ui,sans-serif;background:#fffffff2;color:var(--ink);box-shadow:0 2px 8px rgba(11,60,80,.18);cursor:pointer;max-width:180px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
#joyEnd,#joyRecenter{position:absolute;z-index:1003;border:0;border-radius:999px;font:800 14px Nunito,system-ui,sans-serif;padding:10px 16px;box-shadow:var(--sh);cursor:pointer;min-height:44px}
#joyEnd{left:50%;transform:translateX(-50%);background:#e5484d;color:#fff}
#joyRecenter{right:calc(var(--sar) + 14px);background:#fff;color:#0b3a78}
body.gcm-joyride .me-cart,body.gcm-joyride .me-wrap.has-hd .me-chev{display:block}
body.gcm-joyride .me-wrap .me-dot,body.gcm-joyride .me-wrap .me-cone{display:none}
body.gcm-joyride .me-cart{filter:drop-shadow(0 0 10px rgba(255,210,63,.85))}
body.gcm-joyride:not(.gcm-joy-still) .me-cart{animation:joyBob 1.1s ease-in-out infinite}
@keyframes joyBob{0%,100%{transform:rotate(var(--mb,0deg)) translateY(0)}50%{transform:rotate(var(--mb,0deg)) translateY(-3px)}}
.joy-spark{position:absolute;inset:0;pointer-events:none;z-index:650;overflow:hidden}
.joy-pin{width:34px;height:34px;border-radius:50%;background:#fff8dc;border:2px solid #ffd23f;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 0 0 4px rgba(255,210,63,.35),0 3px 10px rgba(11,60,80,.25)}
body.gcm-navigating #joyPill,body.gcm-navigating #joyAsk,body.gcm-navigating #joyNear,body.gcm-navigating #joyEnd,body.gcm-navigating #joyRecenter{display:none!important}
@media (prefers-reduced-motion:reduce){
  body.gcm-joyride .me-cart{animation:none}
  .joy-spark{display:none}
}
@media (min-width:900px),(min-width:600px) and (min-height:600px){
  #joyNear{left:calc(var(--sal) + min(380px,50vw - 30px) + 32px);right:90px}
}`;

  function injectCss() {
    if (typeof document === 'undefined' || document.getElementById('joyrideCss')) return;
    const s = document.createElement('style'); s.id = 'joyrideCss'; s.textContent = CSS; document.head.appendChild(s);
  }

  function attach(opts) {
    injectCss();
    const map = opts.map, L = opts.L || root.L;
    const doc = document;
    let on = false, following = false, asked = false, dismissed = false, cruiseSince = 0;
    let last = null, spark = null, raf = 0, parts = [], poiL = null, lastNearKey = '', glowAt = 0;
    const pill = doc.getElementById('joyPill') || el('button');
    if (!pill.id) { pill.type = 'button'; pill.id = 'joyPill'; pill.textContent = 'Joyride'; (doc.getElementById('shead') || doc.body).appendChild(pill); }
    const ask = el('div', 'joyAsk'); ask.id = 'joyAsk'; ask.hidden = true; ask.setAttribute('role', 'dialog');
    ask.innerHTML = '<p>Cruising with no destination? Start Joyride for the cart icon, sparkles, and nearby spots.</p><div class="row"><button type="button" class="go">Start Joyride</button><button type="button" class="no">Not now</button></div>';
    const near = el('div', 'joyNear'); near.id = 'joyNear'; near.hidden = true; near.setAttribute('aria-label', 'Nearby spots');
    const endB = el('button', 'joyEnd'); endB.type = 'button'; endB.id = 'joyEnd'; endB.hidden = true; endB.textContent = 'End Joyride';
    const recB = el('button', 'joyRecenter'); recB.type = 'button'; recB.id = 'joyRecenter'; recB.hidden = true; recB.textContent = 'Recenter';
    doc.body.appendChild(ask); doc.body.appendChild(near); doc.body.appendChild(endB); doc.body.appendChild(recB);

    function el(tag) { return doc.createElement(tag); }
    function blocked() { return !!(opts.hasDest && opts.hasDest()); }
    function place() {
      const loc = doc.getElementById('loc');
      const bot = loc && loc.style.bottom ? loc.style.bottom : '90px';
      endB.style.bottom = bot; recB.style.bottom = bot;
      near.style.bottom = 'calc(' + bot + ' + 110px)';
      doc.documentElement.style.setProperty('--joy-bot', bot);
    }
    function paintUi() {
      const hideStart = on || blocked() || (doc.body.classList.contains('gcm-navigating'));
      pill.hidden = hideStart;
      pill.classList.toggle('on', on);
      endB.hidden = !on;
      recB.hidden = !on || following;
      near.hidden = !on || !near.childElementCount;
      if (!on) ask.hidden = true;
      place();
    }
    function stopSpark() {
      if (raf) { (root.cancelAnimationFrame || clearTimeout)(raf); raf = 0; }
      parts = [];
      if (spark) { spark.remove(); spark = null; }
    }
    function startSpark() {
      if (reducedMotion() || spark) return;
      spark = doc.createElement('canvas'); spark.className = 'joy-spark'; spark.setAttribute('aria-hidden', 'true');
      map.getContainer().appendChild(spark);
      const tick = () => {
        if (!on || !spark) return;
        const box = map.getContainer(), w = box.clientWidth, h = box.clientHeight;
        if (spark.width !== w || spark.height !== h) { spark.width = w; spark.height = h; }
        const g = spark.getContext('2d'); g.clearRect(0, 0, w, h);
        const ll = opts.getPos && opts.getPos();
        let cx = w / 2, cy = h * 0.55;
        if (ll && map.latLngToContainerPoint) {
          const p = map.latLngToContainerPoint(ll); cx = p.x; cy = p.y;
        }
        if (moving(last) && parts.length < 48) {
          for (let i = 0; i < 3; i++) parts.push({
            x: cx + (Math.random() - 0.5) * 22, y: cy + 12 + Math.random() * 10,
            vx: (Math.random() - 0.5) * 1.1, vy: 0.7 + Math.random() * 1.3,
            life: 1, s: 3 + Math.random() * 3.5, hue: Math.random() < 0.45 ? '#ffd23f' : (Math.random() < 0.5 ? '#fff6c2' : '#7ee0ea'),
          });
        }
        parts = parts.filter(p => p.life > 0);
        parts.forEach(p => {
          p.x += p.vx; p.y += p.vy; p.life -= 0.028;
          g.globalAlpha = Math.max(0, p.life);
          g.fillStyle = p.hue;
          g.beginPath(); g.arc(p.x, p.y, p.s, 0, Math.PI * 2); g.fill();
        });
        g.globalAlpha = 1;
        raf = (root.requestAnimationFrame || (f => setTimeout(f, 16)))(tick);
      };
      raf = (root.requestAnimationFrame || (f => setTimeout(f, 16)))(tick);
    }
    function clearPois() {
      if (poiL) { map.removeLayer(poiL); poiL = null; }
      near.innerHTML = ''; lastNearKey = '';
    }
    function popupHtml(p) {
      const kind = KIND[p.kind] || 'Spot';
      const dist = p.m < 100 ? 'Nearby' : (p.m < 1609 ? Math.round(p.m) + ' m' : (p.m / 1609.34).toFixed(1) + ' mi');
      return '<div class="cpop"><b>' + esc(p.name) + '</b><br>' + esc(kind) + ' · ' + dist +
        '<div style="display:flex;gap:6px;margin-top:6px"><button type="button" class="pbtn joyGo">Route here</button></div></div>';
    }
    function esc(t) { return String(t ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
    function paintPois(force) {
      if (!on) return;
      const ll = opts.getPos && opts.getPos();
      if (!ll) return;
      const now = Date.now();
      if (!force && now - glowAt < 1200) return;
      glowAt = now;
      const list = nearby(ll.lat, ll.lng, opts.getPois && opts.getPois(), opts.getGolf && opts.getGolf());
      const key = list.map(p => p.name + p.lat.toFixed(4)).join('|');
      if (!force && key === lastNearKey) return;
      lastNearKey = key;
      if (poiL) { map.removeLayer(poiL); poiL = null; }
      const marks = list.map(p => {
        const m = L.marker([p.lat, p.lon], {
          icon: L.divIcon({ className: 'tapm joy-mark', html: '<div class="joy-pin" title="' + esc(p.name) + '">' + (EMO[p.kind] || '⭐') + '</div>', iconSize: [44, 44], iconAnchor: [22, 22] }),
          zIndexOffset: 400, keyboard: false,
        });
        m.bindPopup(popupHtml(p), { autoPanPaddingTopLeft: L.point(10, 80) });
        m.on('popupopen', e => {
          const rootEl = e.popup.getElement(); if (!rootEl) return;
          const go = rootEl.querySelector('.joyGo');
          if (go) go.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); map.closePopup(); api.routeHere(p); };
        });
        return typeof opts.tapMarker === 'function' ? opts.tapMarker(m) : m;
      });
      poiL = L.layerGroup(marks).addTo(map);
      near.innerHTML = '';
      list.slice(0, 5).forEach(p => {
        const b = doc.createElement('button'); b.type = 'button';
        b.textContent = (EMO[p.kind] || '⭐') + ' ' + p.name;
        b.onclick = () => { map.setView([p.lat, p.lon], Math.max(map.getZoom(), 16)); const mk = marks[list.indexOf(p)]; if (mk) mk.openPopup(); };
        near.appendChild(b);
      });
      paintUi();
    }
    function center() {
      const ll = opts.getPos && opts.getPos();
      if (!map || !ll || !following) return;
      const z = Math.max(map.getZoom(), 16);
      map.panTo(ll, { animate: true, duration: 0.25, easeLinearity: 1, noMoveStart: true });
      if (map.getZoom() < 16) map.setZoom(z, { animate: false });
    }
    function userMoved() { if (on && following) { following = false; paintUi(); } }
    if (map) {
      map.on('dragstart', userMoved);
      map.on('zoomstart', e => { if (e && e.originalEvent) userMoved(); });
    }

    const api = {
      start() {
        if (on || blocked()) return false;
        if (doc.body.classList.contains('gcm-navigating')) return false;
        on = true; following = true; ask.hidden = true; asked = true;
        doc.body.classList.add('gcm-joyride');
        if (opts.locate) opts.locate();
        startSpark();
        if (opts.followPaint) opts.followPaint();
        paintPois(true); center(); paintUi();
        return true;
      },
      end() {
        if (!on) { paintUi(); return; }
        on = false; following = false;
        doc.body.classList.remove('gcm-joyride', 'gcm-joy-still');
        stopSpark(); clearPois(); paintUi();
      },
      routeHere(p) {
        api.end();
        if (opts.routeHere) opts.routeHere(p.lat, p.lon, p.name);
      },
      fix(coords) {
        last = coords || last;
        if (blocked() && on) api.end();
        if (on) {
          doc.body.classList.toggle('gcm-joy-still', !moving(coords));
          if (following) center();
          paintPois(false);
          if (opts.followPaint) opts.followPaint();
        } else if (!blocked() && !dismissed && !asked && cruising(coords)) {
          const now = Date.now();
          if (!cruiseSince) cruiseSince = now;
          if (now - cruiseSince >= ASK_HOLD_MS) { ask.hidden = false; asked = true; place(); }
        } else if (!cruising(coords)) cruiseSince = 0;
        paintUi();
      },
      refresh() { if (blocked() && on) api.end(); else { paintPois(true); paintUi(); } },
      place,
      state: () => ({ on, following, sparkles: !!spark, pois: poiL ? poiL.getLayers().length : 0, asked, reduced: reducedMotion() }),
      nearby,
    };
    pill.onclick = () => api.start();
    endB.onclick = () => api.end();
    recB.onclick = () => { following = true; center(); paintUi(); };
    ask.querySelector('.go').onclick = () => api.start();
    ask.querySelector('.no').onclick = () => { dismissed = true; ask.hidden = true; };
    paintUi();
    root.gcmJoyrideState = api.state;
    return api;
  }

  const api = { FUN, NEAR_M, NEAR_N, nearby, moving, cruising, reducedMotion, attach, hav };
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.GCMJoyride = api;
})(typeof globalThis !== 'undefined' ? globalThis : this);
