// Same-origin road report endpoint (the app's "Report this road" form and the dead-end prompt post here).
// Cleans the report (lib/reports.js) and forwards it to the gcm-reports Worker review queue.
// Forwards no IP, user agent, cookies or headers. What it adds is x-rl: a salted hash of the requester and the UTC day
// (the raw IP never leaves this function and the Worker only keeps the hash for 24 hours, to rate-limit).
// golfcartmap.com -> gcm-reports; previews -> gcm-reports-preview. Always JSON; the app falls back to an email draft
// when this answers anything but 202, so a failure never loses a report. Reports are notes for a person to review:
// they never change legality data (lib/reports.js).
import { sanitizeReport, spamVerdict } from '../../lib/reports.js';
const SUB = 'maxgreenwald-assistant.workers.dev';
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '86400' };
export function queueFor(host, env) {
  if (env && env.REPORTS_URL) return env.REPORTS_URL;
  return (host === 'golfcartmap.com' || host === 'www.golfcartmap.com') ? `https://gcm-reports.${SUB}` : `https://gcm-reports-preview.${SUB}`;
}
const J = (o, s) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...CORS } });
/** Hash of the requester for rate limiting. Salt: REPORT_RL_SALT secret if set, else a fixed string (the hash is still dated and short-lived). */
export async function requesterKey(ip, env, day = new Date().toISOString().slice(0, 10)) {
  if (!ip) return '';
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${(env && env.REPORT_RL_SALT) || 'gcm-report'}|${day}|${ip}`));
  return [...new Uint8Array(d)].slice(0, 12).map(b => b.toString(16).padStart(2, '0')).join('');
}
export async function onRequestPost({ request, env }) {
  let raw = null;
  try { const t = await request.text(); if (t.length > 4000) return J({ ok: false, error: 'too big' }, 413); raw = JSON.parse(t) } catch (_) { return J({ ok: false, error: 'bad report' }, 400) }
  if (!sanitizeReport(raw)) return J({ ok: false, error: 'bad report' }, 400);
  // Bots (honeypot filled, or sent faster than a person can fill the form) get a normal-looking answer and nothing is stored.
  if (spamVerdict(raw)) return J({ ok: true, id: 'ok', status: 'pending' }, 202);
  try {
    const headers = { 'content-type': 'application/json' };
    const rl = await requesterKey(request.headers.get('cf-connecting-ip'), env); if (rl) headers['x-rl'] = rl;
    if (env && env.REPORTS_INGEST_KEY) headers['x-ingest-key'] = env.REPORTS_INGEST_KEY;
    const f = await fetch(queueFor(new URL(request.url).hostname, env) + '/r', { method: 'POST', body: JSON.stringify(sanitizeReport(raw)), headers });
    if (f.status === 429) return J({ ok: false, error: 'rate_limited' }, 429);
    if (!f.ok) return J({ ok: false }, 502);
    const j = await f.json(); return J({ ok: true, id: j.id, status: 'pending' }, 202);
  } catch (_) { return J({ ok: false }, 502) }
}
export const onRequestOptions = () => new Response(null, { status: 204, headers: CORS });
export const onRequestGet = () => new Response('POST only', { status: 405, headers: CORS });
