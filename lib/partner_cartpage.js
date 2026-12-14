// Cart home page support in the partner Worker: the renter's "I've read the local cart rules"
// sign-off record (cart, shop, time, rules version and text shown), the shop's log and CSV export,
// and the shop's off-limits zones for the main map when a renter arrives from that shop's QR.
// The rules text comes from public/cartpage.js, the same lines the renter saw.
import cartpage from '../public/cartpage.js';
import roadrule from '../public/roadrule.js';
import { normalizeSlug, randomToken } from './partner.js';

export const SIGNOFF_KEEP_DAYS = 400;      // a bit over a year of records
export const SIGNOFFS_PER_CODE_DAY = 20;   // a cart code is shared by every renter of that cart
export const SIGNOFF_LIST_MAX = 2000;

const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), {
  status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
});
const nowS = () => Math.floor(Date.now() / 1000);

export function ensureCartpageTables(store) {
  store.sql.exec(`
    CREATE TABLE IF NOT EXISTS rules_signoffs(
      id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, code TEXT NOT NULL, cart TEXT DEFAULT '',
      name TEXT DEFAULT '', rules_version TEXT NOT NULL, rules_text TEXT NOT NULL, signed_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS rules_signoffs_shop ON rules_signoffs(shop_id, signed_at);
  `);
}

/** The rules lines and version for a shop, from the site's regions.json and rules.json. */
export function shopRules({ shop, regions, rules }) {
  const region = Array.isArray(regions) ? regions.find(r => r.id === shop.region_id) : null;
  const vehicle = shop.vehicle === 'lsv' ? 'lsv' : 'golf_cart';
  const rule = rules && region && rules[region.state] ? roadrule.ruleFor(rules, region, vehicle) : null;
  const lines = cartpage.rulesLines({ rule, vehicle, shopRules: shop.rental && shop.rental.rules });
  return { lines, version: cartpage.rulesVersion(lines) };
}

/** One CSV cell. Quotes when needed; a leading = + - @ gets a ' so spreadsheets never run it. */
export function csvCell(v) {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
}

/** The shop's sign-off log as CSV. Times in UTC (ISO) and in the shop's zone when given. */
export function signoffCsv(rows, tz) {
  const zone = tz || 'America/Los_Angeles';
  let fmt = null;
  try { fmt = new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }); } catch { fmt = null; }
  const head = ['signed_at_utc', 'signed_at_local', 'cart', 'code', 'name_or_initials', 'rules_version', 'rules_text'];
  const lines = [head.join(',')];
  for (const r of rows || []) {
    const d = new Date(r.signed_at * 1000);
    lines.push([d.toISOString(), fmt ? fmt.format(d) : '', r.cart, r.code, r.name, r.rules_version, r.rules_text].map(csvCell).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

/** Durable Object routes under /cartpage/. Returns a Response, or null when the path is not ours. */
export function cartpageStoreRoute(store, path, method, body) {
  if (!path.startsWith('/cartpage/')) return null;
  const b = body || {};
  if (path === '/cartpage/check' && method === 'POST') {
    const sh = store.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', normalizeSlug(b.slug));
    if (!sh) return J({ error: 'not found' }, 404);
    const code = String(b.code || '').replace(/\s+/g, '').toUpperCase();
    const c = code && store.one('SELECT * FROM codes WHERE code=? AND shop_id=?', code, sh.id);
    if (!c || c.revoked_at || (c.expires_at && c.expires_at < nowS())) return J({ error: 'Your access code is not active' }, 403);
    return J({ shop_id: sh.id, code, cart: c.cart_label || '', shop: store.shopRow(sh, { rental: true }) });
  }
  const so = /^\/cartpage\/signoffs\/([^/]+)$/.exec(path);
  if (so && method === 'POST') {
    const sid = so[1], t = nowS();
    const n = store.one('SELECT COUNT(*) AS n FROM rules_signoffs WHERE shop_id=? AND code=? AND signed_at>?', sid, String(b.code || ''), t - 86400).n;
    if (n >= SIGNOFFS_PER_CODE_DAY) return J({ error: 'This cart has saved ' + SIGNOFFS_PER_CODE_DAY + ' sign-offs today. Ask the shop.' }, 429);
    const rid = randomToken(10);
    store.sql.exec('INSERT INTO rules_signoffs(id,shop_id,code,cart,name,rules_version,rules_text,signed_at) VALUES(?,?,?,?,?,?,?,?)',
      rid, sid, String(b.code || ''), String(b.cart || ''), cartpage.cleanName(b.name), String(b.version || ''), String(b.text || ''), t);
    store.sql.exec('DELETE FROM rules_signoffs WHERE signed_at<?', t - SIGNOFF_KEEP_DAYS * 86400);
    return J({ id: rid, signed_at: t }, 201);
  }
  if (so && method === 'GET') {
    return J({ signoffs: store.q('SELECT id, code, cart, name, rules_version, rules_text, signed_at FROM rules_signoffs WHERE shop_id=? ORDER BY signed_at DESC LIMIT ?', so[1], SIGNOFF_LIST_MAX) });
  }
  const zm = /^\/cartpage\/zones\/([^/]+)$/.exec(path);
  if (zm && method === 'GET') {
    const sh = store.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', normalizeSlug(zm[1]));
    if (!sh) return J({ error: 'not found' }, 404);
    const zones = store.offlimits(sh.id).map(z => ({ id: z.id, kind: z.kind, name: z.name, note: z.note, points: z.points }));
    return J({ slug: sh.slug, name: sh.name, zones });
  }
  return J({ error: 'not found' }, 404);
}

/**
 * Worker routes: POST /public/<slug>/signoff, GET /public/<slug>/zones, GET /shop/signoffs[?format=csv].
 * ctx: { u, req, send, doFetch, access, deny, readBody, siteOrigin }. Returns a Response or null.
 */
export async function cartpageWorkerRoute(ctx) {
  const { u, req, send, doFetch, access, deny, readBody, siteOrigin } = ctx;
  const sm = /^\/public\/([a-z0-9-]{1,64})\/signoff$/.exec(u.pathname);
  if (sm && req.method === 'POST') {
    const body = await readBody();
    const chk = await send('/cartpage/check', 'POST', { slug: sm[1], code: body.code });
    const ck = await chk.json();
    if (!chk.ok) return J({ error: ck.error }, chk.status);
    const get = async p => { try { const r = await fetch(siteOrigin + p); return r.ok ? await r.json() : null; } catch { return null; } };
    const [regions, rules] = await Promise.all([get('/data/regions.json'), get('/data/rules.json')]);
    const now = shopRules({ shop: ck.shop, regions, rules });
    if (String(body.version || '') !== now.version) {
      return J({ error: 'The rules on this page changed. Reload the page to see the latest, then tap again.', version: now.version }, 409);
    }
    const made = await send('/cartpage/signoffs/' + ck.shop_id, 'POST', { code: ck.code, cart: ck.cart, name: body.name, version: now.version, text: now.lines.join('\n') });
    const j = await made.json();
    if (!made.ok) return J(j, made.status);
    return J({ ok: true, signed_at: j.signed_at, version: now.version }, 201);
  }
  const zm = /^\/public\/([a-z0-9-]{1,64})\/zones$/.exec(u.pathname);
  if (zm && req.method === 'GET') {
    const r = await doFetch('/cartpage/zones/' + zm[1]);
    return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': r.ok ? 'public, max-age=300' : 'no-store', 'access-control-allow-origin': '*' } });
  }
  if (u.pathname === '/shop/signoffs' && req.method === 'GET') {
    const a = await access(null);
    if (!a.shopId) return deny(a);
    const j = await (await doFetch('/cartpage/signoffs/' + a.shopId)).json();
    if (u.searchParams.get('format') !== 'csv') return J(j);
    const tz = u.searchParams.get('tz') || '';
    const day = new Date().toISOString().slice(0, 10);
    return new Response(signoffCsv(j.signoffs, tz), {
      headers: { 'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store', 'content-disposition': 'attachment; filename="rules-signoffs-' + day + '.csv"' },
    });
  }
  return null;
}
