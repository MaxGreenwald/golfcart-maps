// qrattrib.js: did a sticker scan lead to a route search? (Max, Dec 14 2026)
// A QR link lands on /map/<town>?shop=<slug>&src=qr&qr=<code>. This file remembers that code for the
// browser tab (sessionStorage only: no cookie, no install id, no location) and, the first time that
// visit searches for a route, sends one number to the partner Worker: "+1 on this sticker today".
// Nothing about the person goes with it. Off when the browser says do not track (GPC or DNT),
// when the visitor opted out of analytics (gcm-notrack), and for internal traffic (NO_TRACK).
// app.js calls GCMQrAttrib.routed() from trackRoute(); the partner portal reads the totals.
(function (root) {
  const KEY = 'gcm-qr-attrib';
  const cleanQr = v => { v = String(v == null ? '' : v).trim().toLowerCase(); return /^[a-z0-9]{6,16}$/.test(v) ? v : ''; };
  const cleanSlug = v => { v = String(v == null ? '' : v).trim().toLowerCase(); return /^[a-z0-9][a-z0-9-]{0,63}$/.test(v) ? v : ''; };

  /** Keep the code from a QR landing for this tab. Returns the code, or ''. */
  function remember(params, ss) {
    const code = cleanQr(params && params.get && params.get('qr'));
    if (!code || !cleanSlug(params.get('shop'))) return '';
    try { if (ss) ss.setItem(KEY, JSON.stringify({ code, sent: false })); } catch (_) { /* private mode */ }
    return code;
  }

  /**
   * First route search of a visit that began on a sticker: tell the Worker once.
   * o: { ss, post(url, body), apiBase, optedOut() }. Returns 'sent' | 'none' | 'done' | 'off'.
   */
  function routed(o) {
    const ss = o && o.ss;
    let st = null;
    try { st = ss && JSON.parse(ss.getItem(KEY) || 'null'); } catch (_) { st = null; }
    if (!st || !cleanQr(st.code)) return 'none';
    if (st.sent) return 'done';
    if (o.optedOut && o.optedOut()) return 'off';
    try { ss.setItem(KEY, JSON.stringify({ code: st.code, sent: true })); } catch (_) {}
    try { Promise.resolve(o.post((o.apiBase || '') + '/api/partner/public/qr-route', { code: st.code })).catch(() => {}); } catch (_) {}
    return 'sent';
  }

  const api = { remember, routed, cleanQr, KEY };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GCMQrAttrib = api;

  if (typeof window === 'undefined' || typeof document === 'undefined' || /^\/partner(\/|$)/.test(location.pathname)) return;
  let ss = null;
  try { ss = sessionStorage; } catch (_) {}
  try { remember(new URLSearchParams(location.search), ss); } catch (_) {}
  const native = (() => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (_) { return false; } })();
  const optedOut = () => { try { return !!(window.NO_TRACK || localStorage.getItem('gcm-notrack') || navigator.globalPrivacyControl === true || navigator.doNotTrack === '1'); } catch (_) { return true; } };
  api.routedHere = () => routed({
    ss, apiBase: native ? 'https://golfcartmap.com' : '', optedOut,
    post: (u, body) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }),
  });
})(typeof self !== 'undefined' ? self : this);
