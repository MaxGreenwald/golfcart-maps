// golfcartmap.com/r/<token>: the renter "how was it?" page from a review request text or email.
// The page, the thumbs, and the private feedback form live in the gcm-partner Worker; this Pages
// function only forwards GET and POST and passes back the HTML, or the 303 to the shop's Google
// review link. Never cached, never indexed. A token that does not look like ours is a plain 404.
import { partnerBase } from '../api/partner/[[path]].js';

const NOT_FOUND = () => new Response('Not found', { status: 404, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });

export async function onRequest(context) {
  const { request, env, params } = context;
  if (request.method !== 'GET' && request.method !== 'POST') return NOT_FOUND();
  const url = new URL(request.url);
  const parts = [].concat(params.path || []).map(String);
  if (!/^[0-9a-f]{16,64}$/.test(parts[0] || '') || parts.length > 2 || (parts[1] && !/^(rate|feedback)$/.test(parts[1]))) return NOT_FOUND();
  const headers = new Headers({ 'x-partner-origin': url.origin });
  const ct = request.headers.get('content-type');
  if (ct) headers.set('content-type', ct);
  const body = request.method === 'POST' ? await request.arrayBuffer() : undefined;
  let res;
  try {
    res = await fetch(partnerBase(url.hostname, env) + '/review/' + parts.join('/'), { method: request.method, headers, body, redirect: 'manual' });
  } catch (e) {
    return new Response('The page is not available right now. Please try again in a minute.', { status: 502, headers: { 'content-type': 'text/plain', 'cache-control': 'no-store', 'x-robots-tag': 'noindex' } });
  }
  const out = new Headers({ 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' });
  const type = res.headers.get('content-type');
  if (type) out.set('content-type', type);
  const loc = res.headers.get('location');
  if (loc) out.set('location', loc);
  return new Response(res.status >= 300 && res.status < 400 ? null : res.body, { status: res.status, headers: out });
}
