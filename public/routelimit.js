// Free route quota on this device, plus a 7-day pass for renters who opened a partner shop.
// Nothing here is sent to a server. Incognito and a cleared browser start over.
(function (root, f) { const m = f(); if (typeof module === 'object' && module.exports) module.exports = m; else root.GCMRouteLimit = m; })(this, function () {
  const KEY = 'gcm_route_uses';
  const PASS = 'gcm_partner_pass';
  const FREE = 3;
  const PASS_MS = 7 * 86400 * 1000;

  function ll(p) {
    if (!p) return null;
    const lat = +p.lat, lng = +(p.lng != null ? p.lng : p.lon);
    if (!isFinite(lat) || !isFinite(lng)) return null;
    return { lat: lat, lng: lng };
  }
  function round(n) { return (Math.round(n * 1e5) / 1e5).toFixed(5); }
  function keyOf(a, b) {
    const A = ll(a), B = ll(b);
    if (!A || !B) return null;
    return round(A.lat) + ',' + round(A.lng) + '>' + round(B.lat) + ',' + round(B.lng);
  }
  function read(storage) {
    try {
      const j = JSON.parse(storage.getItem(KEY) || '[]');
      return Array.isArray(j) ? j.filter(x => typeof x === 'string') : [];
    } catch (e) { return []; }
  }
  function write(storage, keys) { try { storage.setItem(KEY, JSON.stringify(keys)); } catch (e) {} }
  // One entry per distinct origin and destination. The same pair again does not add another.
  function note(storage, a, b) {
    const keys = read(storage);
    const k = keyOf(a, b);
    if (!k || keys.indexOf(k) >= 0) return keys;
    keys.push(k);
    write(storage, keys);
    return keys;
  }
  function used(storage) { return read(storage).length; }
  function copy(n) {
    n = +n || 0;
    if (n <= 0) return '';
    const left = FREE - n;
    if (left >= 2) return left + ' free routes left';
    if (left === 1) return '1 free route left';
    return 'Last free route';
  }
  function partnerExempt(loc) {
    const path = String((loc && loc.pathname) || '');
    if (path === '/p' || path === '/p/' || path === '/p.html' || path.indexOf('/p/') === 0) return true;
    const raw = String((loc && loc.search) || '');
    const q = new URLSearchParams(raw.charAt(0) === '?' ? raw.slice(1) : raw);
    return !!q.get('partner');
  }
  function slugOk(slug) { return /^[a-z0-9-]{1,64}$/.test(slug); }
  function grantPartner(storage, slug, now) {
    const s = String(slug || '').trim().toLowerCase();
    if (!slugOk(s)) return null;
    const rec = { slug: s, exp: (now == null ? Date.now() : now) + PASS_MS };
    try { storage.setItem(PASS, JSON.stringify(rec)); } catch (e) {}
    return rec;
  }
  function partnerPass(storage, now) {
    let rec = null;
    try { rec = JSON.parse(storage.getItem(PASS) || 'null'); } catch (e) { return null; }
    if (!rec || !slugOk(String(rec.slug || '')) || !isFinite(+rec.exp)) return null;
    if (+rec.exp <= (now == null ? Date.now() : now)) return null;
    return { slug: String(rec.slug), exp: +rec.exp };
  }
  return { KEY, PASS, FREE, PASS_MS, keyOf, read, note, used, copy, partnerExempt, grantPartner, partnerPass };
});
