// "Report this road": builds the report and posts it to /api/road-report (the gcm-reports review queue).
// Shared by the phone map, the iOS app (it bundles this file) and the dead-end prompt. Nothing here decides legality:
// a report is a note for a person to review (lib/reports.js). Failures never lose the report: the caller falls back to an email draft.
(function (root) {
  const W = typeof window !== 'undefined' ? window : {};
  const native = () => { try { return !!(W.Capacitor && W.Capacitor.isNativePlatform && W.Capacitor.isNativePlatform()) } catch (_) { return false } };
  const ENDPOINT = () => W.GCM_REPORT_URL || (native() || (W.location && W.location.protocol === 'file:') ? 'https://golfcartmap.com/api/road-report' : '/api/road-report');
  const MIN_FILL_MS = 1500;     // same floor as lib/reports.js: the server drops forms filled faster than a person can
  // The four things a person can say about a road. Values are the stored issue types (lib/reports.js).
  const ISSUES = [['block', 'Should be closed to carts'], ['allow', 'Should be open to carts'], ['wrong_speed', 'Wrong speed limit'], ['other', 'Something else']];
  const r5 = v => +(+v).toFixed(5), r4 = v => +(+v).toFixed(4);
  /** Build the report body. o: {seg, issue, speed, notes, contact, hp, region, mode, app, built, openedAt, now, withPoints} */
  function payload(o) {
    const s = o.seg || {}, ll = s.ll || {}, dead = s.dead && o.withPoints !== false ? s.dead : null;
    const D = s.dead, lat = ll.lat != null ? ll.lat : (D ? (D.from.lat + D.to.lat) / 2 : null), lon = ll.lng != null ? ll.lng : ll.lon != null ? ll.lon : (D ? (D.from.lon + D.to.lon) / 2 : null);
    // A dead-end report without the search points keeps only a town-sized position (2 decimals, about 0.7 mi).
    const coarse = s.dead && !dead, rl = v => v == null ? null : coarse ? +(+v).toFixed(2) : r5(v);
    const p = { issue: o.issue, kind: s.dead ? 'dead_end' : 'road', lat: rl(lat), lon: rl(lon), region: o.region || null,
      road: s.road || '(not a specific road)', seg: s.seg || null, hw: s.hw || null, shown: s.sp ? `${s.sp} (${s.src || 'assumed'}), ${s.status || ''}`.replace(/,\s*$/, '') : null,
      speed: o.speed ? +o.speed : null, notes: (o.notes || '').trim(), contact: (o.contact || '').trim() || null,
      mode: o.mode === 'golf_cart' ? 'cart' : o.mode === 'lsv' ? 'lsv' : null, app: o.app || null, built: o.built || null,
      hp: o.hp || '', ft: Math.max(0, (o.now || Date.now()) - (o.openedAt || 0)) };
    if (dead) { p.from = { lat: r4(dead.from.lat), lon: r4(dead.from.lon) }; p.to = { lat: r4(dead.to.lat), lon: r4(dead.to.lon) } }
    return p;
  }
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  /** POST it. Resolves {ok:true} | {ok:false, limited:true} | {ok:false}. Waits so the form was open at least MIN_FILL_MS. */
  async function send(p, o) {
    o = o || {};
    try {
      const wait = MIN_FILL_MS - p.ft; if (wait > 0) { await sleep(wait); p = Object.assign({}, p, { ft: MIN_FILL_MS }) }
      const f = await (o.fetch || W.fetch.bind(W))(o.url || ENDPOINT(), { method: 'POST', body: JSON.stringify(p), headers: { 'content-type': 'text/plain' }, keepalive: true });
      if (f.status === 429) return { ok: false, limited: true };
      return f.status === 202 || f.status === 200 ? { ok: true } : { ok: false };
    } catch (_) { return { ok: false } }
  }
  const api = { payload, send, ISSUES, ENDPOINT, MIN_FILL_MS };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.GCMRoadReport = api;
})(typeof window !== 'undefined' ? window : globalThis);
