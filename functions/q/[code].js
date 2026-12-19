// golfcartmap.com/q/<code>: the permanent QR sticker link (Max t668u, Dec 8 2026).
// The code lives in the gcm-partner Worker (shop data); this Pages function only forwards the scan
// and passes the Worker's 302 back. Always 302 (never 301), so a browser never caches where a sticker
// points and the shop or Golf Cart Maps can repoint it later. If the Worker can't be reached, the
// scan still lands on the home page instead of an error.
import { partnerBase } from '../api/partner/[[path]].js';

const home = (origin, why) => new Response(null, {
  status: 302,
  headers: { location: origin + '/', 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-gcm-qr': why },
});

export async function onRequest(context) {
  const { request, env, params } = context;
  const url = new URL(request.url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return home(url.origin, 'method');
  const code = String([].concat(params.code || [])[0] || '').toLowerCase();
  if (!/^[a-z0-9]{1,32}$/.test(code)) return home(url.origin, 'unknown');
  const headers = new Headers({ 'x-partner-origin': url.origin });
  const ip = request.headers.get('cf-connecting-ip');
  if (ip) headers.set('x-partner-client-ip', ip);
  let res;
  try {
    res = await fetch(partnerBase(url.hostname, env) + '/q/' + code, { method: request.method, headers, redirect: 'manual' });
  } catch (e) {
    return home(url.origin, 'unreachable');
  }
  const loc = res.headers.get('location');
  if (res.status < 300 || res.status > 399 || !loc) return home(url.origin, 'bad-answer');
  return new Response(null, {
    status: 302,
    headers: {
      location: loc,
      'cache-control': 'private, no-store',
      'x-robots-tag': 'noindex',
      'x-gcm-qr': res.headers.get('x-gcm-qr') || 'default',
    },
  });
}
