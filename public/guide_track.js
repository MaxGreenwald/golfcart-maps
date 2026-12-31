// Guide-page usage: town guides (/<town>, /<town>/<area>) and /guides/* pages.
// Records a view and clicks into the live map, the App Store, or Google Play.
// Uses public/track.js (install id, GPC/DNT, NO_TRACK). Paths only: no query, no coordinates.
(function (root) {
  var RESERVED = { map: 1, 'golf-cart-maps': 1, lsv: 1, compare: 1, app: 1, privacy: 1, partner: 1, 'for-rental-shops': 1, 'for-manufacturers': 1, evolution: 1, mfg: 1, video: 1, p: 1, s: 1, q: 1, cart: 1, data: 1, api: 1, _preview: 1 };
  RESERVED['road-' + 'coverage'] = 1;
  var SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
  var MAP_Q = { r: 1, veh: 1, lat: 1, lon: 1, z: 1, paid: 1, upgrade: 1 };
  var SITE = { 'golfcartmap.com': 1, 'www.golfcartmap.com': 1 };

  function normPath(v) {
    if (v == null) return '';
    v = String(v).trim();
    if (!v) return '';
    try { if (/^https?:\/\//i.test(v)) v = new URL(v).pathname; } catch (_) { return ''; }
    v = v.split('#')[0].split('?')[0].toLowerCase();
    if (v.charAt(0) !== '/') v = '/' + v;
    if (v.length > 1) v = v.replace(/\/+$/, '');
    return v;
  }
  function isGuidePath(path) {
    path = normPath(path);
    if (!path || path.length > 96) return false;
    var parts = path.slice(1).split('/');
    if (!parts.length || parts.some(function (p) { return !SLUG.test(p); })) return false;
    if (parts[0] === 'guides') return parts.length <= 3;
    if (RESERVED[parts[0]]) return false;
    return parts.length === 1 || parts.length === 2;
  }
  function sameSite(u, origin) {
    if (!u) return false;
    if (u.origin === origin) return true;
    return !!SITE[(u.hostname || '').toLowerCase()];
  }
  function classify(href, origin) {
    var u;
    try { u = new URL(href, origin || 'https://golfcartmap.com'); } catch (_) { return null; }
    var host = (u.hostname || '').toLowerCase().replace(/^www\./, '');
    if (host === 'apps.apple.com' || host === 'itunes.apple.com') return { target: 'app_store', dest: normPath(u.pathname) || '/', region: null };
    if (host === 'play.google.com') return { target: 'play_store', dest: normPath(u.pathname) || '/', region: null };
    if (!sameSite(u, origin || u.origin)) return null;
    var path = normPath(u.pathname) || '/';
    var mapish = path === '/map' || path.indexOf('/map/') === 0;
    if (!mapish && path === '/') {
      var hit = false;
      try { u.searchParams.forEach(function (_, k) { if (MAP_Q[k]) hit = true; }); } catch (_) {}
      mapish = hit;
    }
    if (!mapish) return null;
    var region = null;
    try { var r = (u.searchParams.get('r') || '').toLowerCase(); if (SLUG.test(r)) region = r; } catch (_) {}
    if (!region && path.indexOf('/map/') === 0) {
      var slug = path.slice(5).split('/')[0];
      if (SLUG.test(slug)) region = slug;
    }
    return { target: 'map', dest: path, region: region };
  }
  function pagePath() {
    try {
      var marked = root.document && root.document.body && root.document.body.getAttribute('data-gcm-guide');
      if (marked && isGuidePath(marked)) return normPath(marked);
    } catch (_) {}
    try { return isGuidePath(root.location && root.location.pathname) ? normPath(root.location.pathname) : ''; } catch (_) { return ''; }
  }
  function townOf(page, region) {
    if (region && SLUG.test(region)) return region;
    if (!page) return null;
    var first = page.split('/')[1];
    return first && first !== 'guides' ? first : null;
  }
  function boot() {
    var T = root.GCMTrack, page = pagePath();
    if (!T || !page) return;
    T.track('guide_view', { page: page }, { town: townOf(page) });
    root.document.addEventListener('click', function (ev) {
      var a = ev.target && ev.target.closest && ev.target.closest('a[href]');
      if (!a) return;
      var hit = classify(a.getAttribute('href'), root.location.origin);
      if (!hit) return;
      var props = { page: page, target: hit.target, dest: hit.dest };
      if (hit.region) props.region = hit.region;
      T.track('guide_cta_click', props, { town: townOf(page, hit.region) });
    }, true);
  }

  var api = { normPath: normPath, isGuidePath: isGuidePath, classify: classify, pagePath: pagePath };
  root.GCMGuideTrack = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  if (typeof document === 'undefined') return;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})(typeof window !== 'undefined' ? window : globalThis);
