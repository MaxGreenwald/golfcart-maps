// Shop off-limits zones on the main map. A renter who opens /map from a shop's QR (?shop=<slug>)
// or partner link (?partner=<slug>), or who entered that shop's rental code, sees the zones the shop
// drew shaded, and a banner when their location is in one or close to it. Routing on the main map
// does not detour around them (the shop's /p/<slug> page does); the banner and shading are the warning.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GCMShopZones = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const SLUG = /^[a-z0-9-]{1,64}$/;
  const NEAR_M = 60;
  /** Which shop's zones to show: the link's shop, else a saved rental code's shop. '' for none. */
  function shopSlug(params, saved) {
    for (const k of ['partner', 'shop']) {
      const v = String((params && params.get && params.get(k)) || '').trim().toLowerCase();
      if (SLUG.test(v)) return v;
    }
    const s = String((saved && saved.slug) || '').trim().toLowerCase();
    return SLUG.test(s) ? s : '';
  }
  function bannerText(z, shopName) {
    if (!z) return '';
    const who = shopName || 'Your rental shop';
    return (z.meters === 0 ? '\u26D4 You are in ' + z.name + '. ' : '\u26D4 Close to ' + z.name + '. ') + who + ' asks renters to stay out.' + (z.note ? ' ' + z.note : '');
  }
  function esc(s) { return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  /** Browser: fetch, draw, and watch the location. o: { win, doc, getMap, getFix, OffLimits, fetch, apiBase, saved } */
  async function start(o) {
    const P = new URLSearchParams(o.win.location.search);
    const slug = shopSlug(P, o.saved);
    if (!slug || !o.OffLimits) return null;
    let j;
    try {
      const r = await o.fetch(o.apiBase + '/public/' + encodeURIComponent(slug) + '/zones');
      if (!r.ok) return null;
      j = await r.json();
    } catch (e) { return null; }
    const zones = (j && Array.isArray(j.zones)) ? j.zones : [];
    if (!zones.length) return { slug, zones };
    let map = null;
    for (let i = 0; i < 100 && !(map = o.getMap()); i++) await new Promise(r => setTimeout(r, 150));
    if (map && o.win.L) {
      const L = o.win.L;
      const layer = L.layerGroup().addTo(map);
      for (const z of zones) {
        if (!Array.isArray(z.points) || z.points.length < 2) continue;
        const pop = '<b>\u26D4 Off limits: ' + esc(z.name) + '</b>' + (z.note ? '<br>' + esc(z.note) : '') + '<br>Marked by ' + esc(j.name || 'the shop');
        const shape = z.kind === 'area'
          ? L.polygon(z.points, { color: '#b42318', weight: 2, dashArray: '6 4', fillColor: '#e5484d', fillOpacity: 0.2, className: 'gcm-zone' })
          : L.polyline(z.points, { color: '#b42318', weight: 8, opacity: 0.55, dashArray: '2 10', lineCap: 'round', className: 'gcm-zone' });
        shape.bindPopup(pop).addTo(layer);
      }
    }
    const bar = o.doc.createElement('div');
    bar.id = 'shopZoneBar';
    bar.setAttribute('role', 'status');
    bar.hidden = true;
    bar.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 150px);z-index:1200;background:#fee2e2;color:#7a1414;border:2px solid #b42318;border-radius:14px;padding:10px 12px;font:800 14px system-ui,sans-serif;box-shadow:0 6px 20px rgba(0,0,0,.18)';
    o.doc.body.appendChild(bar);
    const tick = () => {
      const f = o.getFix();
      const z = f ? o.OffLimits.near({ lat: f.lat, lon: f.lon }, zones, NEAR_M) : null;
      bar.hidden = !z;
      bar.textContent = bannerText(z, j.name);
    };
    tick();
    o.win.setInterval(tick, 3000);
    return { slug, zones };
  }
  return { shopSlug, bannerText, start, NEAR_M };
});

if (typeof window !== 'undefined' && typeof document !== 'undefined' && document.getElementById('map')) {
  (function () {
    let saved = null;
    try { saved = window.GCMRental ? window.GCMRental.load(localStorage) : null; } catch (e) { saved = null; }
    const native = (() => { try { const C = window.Capacitor; return !!(C && C.isNativePlatform && C.isNativePlatform()); } catch (_) { return false; } })();
    window.GCMShopZones.start({
      win: window, doc: document, saved,
      getMap: () => { try { return window.ready && typeof map !== 'undefined' ? map : null; } catch (e) { return null; } },
      getFix: () => (window.gcmMyFix ? window.gcmMyFix() : null),
      OffLimits: window.GCMOffLimits, fetch: (u) => fetch(u),
      apiBase: (native ? 'https://golfcartmap.com' : '') + '/api/partner',
    });
  })();
}
