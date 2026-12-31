// Sticker scan dashboard and the Monday digest for partner shops (Max, Dec 14 2026).
// Scans come from lib/partner_qr.js (qr_scans, one row per link per day). This file adds:
//   qr_routes       per link per day: visits that started on a sticker and then searched a route
//   code_uses_day   per access code per day: unlocks (fleet cart stickers carry one code per cart)
//   digest_prefs    a shop can turn its Monday email off
//   digest_log      one row per shop per week, claimed before sending so a retry never double sends
// No person is stored: no IP, no install id, no cookie. A route search is counted once per browser
// session (public/qrattrib.js), as a plain number on the link and the day.
// Reads stay small: one grouped query over a shop's own links, answers kept 60 seconds, and the
// digest reads 14 days for every shop in three queries.
import { cleanQrCode } from './partner_qr.js';
import { sendAccountMail } from './partner_mail.js';

export const SCAN_RANGES = [30, 90];
export const KEEP_DAYS = 400;
export const TOP_LINKS = 3;
export const TOP_CARTS = 3;
const CACHE_MS = 60 * 1000;

const now = () => Math.floor(Date.now() / 1000);
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), {
  status: s,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
});

export const dayStr = sec => new Date(sec * 1000).toISOString().slice(0, 10);

/** 30 or 90 (anything else reads as 30). */
export function cleanRange(raw) {
  const n = Math.floor(Number(raw));
  return SCAN_RANGES.includes(n) ? n : 30;
}

/** The last n UTC days ending today, oldest first. */
export function dayList(n, nowSec) {
  const out = [];
  const end = Math.floor(nowSec / 86400) * 86400;
  for (let i = n - 1; i >= 0; i--) out.push(dayStr(end - i * 86400));
  return out;
}

/** Additive tables only. Safe on every Durable Object start. */
export function ensureScanTables(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS qr_routes(code TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code, day));
    CREATE TABLE IF NOT EXISTS code_uses_day(code TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code, day));
    CREATE TABLE IF NOT EXISTS digest_prefs(shop_id TEXT PRIMARY KEY, off INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT '');
    CREATE TABLE IF NOT EXISTS digest_log(shop_id TEXT NOT NULL, week TEXT NOT NULL, at INTEGER NOT NULL, status TEXT NOT NULL DEFAULT 'sending', PRIMARY KEY(shop_id, week))
  `);
}

function prune(exec, table, t) {
  if (Math.random() < 0.01) exec('DELETE FROM ' + table + ' WHERE day<?', dayStr(t - KEEP_DAYS * 86400));
}
/** One more route search that began on this sticker today. */
export function bumpQrRoute(exec, code, t = now()) {
  exec('INSERT INTO qr_routes(code,day,n) VALUES(?,?,1) ON CONFLICT(code,day) DO UPDATE SET n=n+1', code, dayStr(t));
  prune(exec, 'qr_routes', t);
}
/** One more unlock of this access code today (fleet cart stickers carry one code each). */
export function bumpCodeUse(exec, code, t = now()) {
  exec('INSERT INTO code_uses_day(code,day,n) VALUES(?,?,1) ON CONFLICT(code,day) DO UPDATE SET n=n+1', code, dayStr(t));
  prune(exec, 'code_uses_day', t);
}

const sum = a => a.reduce((x, y) => x + y, 0);

/**
 * The dashboard answer. Pure. links: [{ code, label, disabled, scans (all time), last_scan_at }].
 * scanRows / routeRows: [{ code, day, n }] inside the window. carts: [{ code, cart, uses (all time) }].
 * cartRows: [{ code, day, n }].
 */
export function buildScanReport({ links, scanRows, routeRows, carts, cartRows, days, nowSec }) {
  const labels = dayList(days, nowSec);
  const at = new Map(labels.map((d, i) => [d, i]));
  const series = () => new Array(days).fill(0);
  const byLink = new Map(links.map(l => [l.code, { scans: series(), routes: series() }]));
  for (const r of scanRows) { const i = at.get(r.day); const s = byLink.get(r.code); if (s && i !== undefined) s.scans[i] += Number(r.n) || 0; }
  for (const r of routeRows) { const i = at.get(r.day); const s = byLink.get(r.code); if (s && i !== undefined) s.routes[i] += Number(r.n) || 0; }
  const outLinks = links.map(l => {
    const s = byLink.get(l.code);
    const scans = sum(s.scans), routes = sum(s.routes);
    return {
      code: l.code, label: l.label || 'QR code', disabled: !!l.disabled,
      scans, routes, scans_all_time: Number(l.scans) || 0, last_scan_at: l.last_scan_at || null,
      series: s.scans, route_series: s.routes,
    };
  });
  const byCart = new Map(carts.map(c => [c.code, series()]));
  for (const r of cartRows) { const i = at.get(r.day); const s = byCart.get(r.code); if (s && i !== undefined) s[i] += Number(r.n) || 0; }
  const outCarts = carts.map(c => ({ cart: c.cart, code: c.code, unlocks: sum(byCart.get(c.code)), unlocks_all_time: Number(c.uses) || 0, series: byCart.get(c.code) }))
    .sort((a, b) => b.unlocks - a.unlocks || String(a.cart).localeCompare(String(b.cart), 'en', { numeric: true }));
  const daily = labels.map((day, i) => ({
    day, scans: sum(outLinks.map(l => l.series[i])), routes: sum(outLinks.map(l => l.route_series[i])),
    unlocks: sum(outCarts.map(c => c.series[i])),
  }));
  const scans = sum(daily.map(d => d.scans)), routes = sum(daily.map(d => d.routes));
  return {
    days, from: labels[0], to: labels[labels.length - 1], timezone: 'UTC days',
    totals: { scans, routes, route_rate: scans ? Math.min(100, Math.round(routes / scans * 100)) : 0, unlocks: sum(daily.map(d => d.unlocks)) },
    daily,
    links: outLinks.sort((a, b) => b.scans - a.scans || a.label.localeCompare(b.label)),
    carts: outCarts,
  };
}

// ---- The weekly digest ----

/** Monday to Sunday (UTC) weeks: the last complete one and the one before it. */
export function weekRanges(nowSec) {
  const dayStart = Math.floor(nowSec / 86400) * 86400;
  const dow = (new Date(dayStart * 1000).getUTCDay() + 6) % 7; // Monday is 0
  const thisMonday = dayStart - dow * 86400;
  const a = thisMonday - 7 * 86400, b = thisMonday - 14 * 86400;
  return {
    week: { start: dayStr(a), end: dayStr(a + 6 * 86400) },
    prev: { start: dayStr(b), end: dayStr(b + 6 * 86400) },
    key: dayStr(a),
  };
}

const inRange = (day, r) => day >= r.start && day <= r.end;
export function pctChange(now_, before) {
  if (!before) return now_ ? null : 0;
  return Math.round((now_ - before) / before * 100);
}

/**
 * One shop's digest numbers. Pure. links: [{ code, label }], scanRows / routeRows: [{ code, day, n }],
 * cartRows: [{ cart, day, n }] (several codes for one cart add up).
 */
export function computeDigest({ shop, links, scanRows, routeRows, cartRows, nowSec }) {
  const w = weekRanges(nowSec);
  const tally = (rows, key) => {
    const m = new Map();
    for (const r of rows) {
      const k = r[key];
      const e = m.get(k) || { now: 0, before: 0 };
      if (inRange(r.day, w.week)) e.now += Number(r.n) || 0;
      else if (inRange(r.day, w.prev)) e.before += Number(r.n) || 0;
      m.set(k, e);
    }
    return m;
  };
  const scans = tally(scanRows, 'code'), routes = tally(routeRows, 'code'), carts = tally(cartRows, 'cart');
  const tot = m => ({ now: sum([...m.values()].map(e => e.now)), before: sum([...m.values()].map(e => e.before)) });
  const s = tot(scans), r = tot(routes), c = tot(carts);
  const top = links.map(l => ({
    code: l.code, label: l.label || 'QR code',
    scans: (scans.get(l.code) || {}).now || 0, routes: (routes.get(l.code) || {}).now || 0,
  })).filter(l => l.scans > 0 || l.routes > 0).sort((a, b) => b.scans - a.scans || b.routes - a.routes || a.label.localeCompare(b.label)).slice(0, TOP_LINKS);
  const topCarts = [...carts.entries()].map(([cart, e]) => ({ cart, unlocks: e.now })).filter(x => x.unlocks > 0)
    .sort((a, b) => b.unlocks - a.unlocks || String(a.cart).localeCompare(String(b.cart), 'en', { numeric: true })).slice(0, TOP_CARTS);
  return {
    shop: { id: shop.id, slug: shop.slug, name: shop.name },
    week: w.week, prev: w.prev, key: w.key,
    scans: { now: s.now, before: s.before, change_pct: pctChange(s.now, s.before) },
    routes: { now: r.now, before: r.before, change_pct: pctChange(r.now, r.before) },
    unlocks: { now: c.now, before: c.before, change_pct: pctChange(c.now, c.before) },
    top, top_carts: topCarts,
    has_activity: s.now + s.before + r.now + r.before + c.now + c.before > 0,
  };
}

const E = s => String(s == null ? '' : s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const prettyDay = d => { const [, m, dd] = String(d).split('-'); return MONTHS[+m - 1] + ' ' + +dd; };
const plural = (n, one, many) => n + ' ' + (n === 1 ? one : many);

/** "up 20% from last week", "same as last week", "new this week", or "". */
export function changeText(e) {
  if (e.change_pct === null) return e.now ? 'new this week' : '';
  if (e.change_pct === 0) return e.before ? 'same as last week' : '';
  return (e.change_pct > 0 ? 'up ' : 'down ') + Math.abs(e.change_pct) + '% from last week';
}

/** The email: { subject, html, text }. Inline styles only; every value is escaped. */
export function renderDigest(d, { origin = 'https://golfcartmap.com' } = {}) {
  const portal = String(origin).replace(/\/$/, '') + '/partner';
  const range = prettyDay(d.week.start) + ' to ' + prettyDay(d.week.end);
  const subject = d.scans.now
    ? 'Your Golf Cart Maps week: ' + plural(d.scans.now, 'sticker scan', 'sticker scans') + (changeText(d.scans) ? ' (' + changeText(d.scans) + ')' : '')
    : 'Your Golf Cart Maps week: ' + range;
  const stat = (label, e) => ({ label, value: e.now, note: changeText(e), last: e.before });
  const stats = [stat('Sticker scans', d.scans), stat('Then searched a route', d.routes)];
  if (d.unlocks.now || d.unlocks.before) stats.push(stat('Cart code unlocks', d.unlocks));
  const card = s => '<td style="padding:6px"><div style="background:#f4fafb;border:1px solid #cfe7ea;border-radius:12px;padding:12px 14px">' +
    '<div style="font:800 28px Arial,sans-serif;color:#0b6e86">' + E(s.value) + '</div>' +
    '<div style="font:700 13px Arial,sans-serif;color:#0b3c50">' + E(s.label) + '</div>' +
    '<div style="font:12px Arial,sans-serif;color:#557">' + E(s.note || ('last week: ' + s.last)) + '</div></div></td>';
  const list = (title, rows, line) => rows.length
    ? '<h3 style="font:800 15px Arial,sans-serif;color:#0b6e86;margin:20px 0 6px">' + E(title) + '</h3><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="font:14px Arial,sans-serif;color:#0b3c50">' +
      rows.map(r => '<tr><td style="padding:6px 0;border-bottom:1px solid #e3f0f2">' + line(r) + '</td></tr>').join('') + '</table>'
    : '';
  const html = '<!doctype html><html><body style="margin:0;background:#f4fafb"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:20px 10px">' +
    '<table role="presentation" width="600" cellspacing="0" cellpadding="0" style="max-width:600px;width:100%;background:#fff;border:1px solid #cfe7ea;border-radius:16px"><tr><td style="padding:22px 24px">' +
    '<div style="font:800 20px Arial,sans-serif;color:#0b3c50">Your week on Golf Cart Maps</div>' +
    '<div style="font:14px Arial,sans-serif;color:#557;margin:4px 0 14px">' + E(d.shop.name) + ' · ' + E(range) + ' (weeks run Monday to Sunday, UTC)</div>' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr>' + stats.map(card).join('') + '</tr></table>' +
    (d.has_activity ? '' : '<p style="font:14px Arial,sans-serif;color:#0b3c50">No scans yet. Put a QR sticker on each cart and this fills in.</p>') +
    list('Top stickers', d.top, r => '<b>' + E(r.label) + '</b>: ' + E(plural(r.scans, 'scan', 'scans')) + (r.routes ? ', ' + E(r.routes) + ' then searched a route' : '')) +
    list('Busiest carts', d.top_carts, r => '<b>Cart ' + E(r.cart) + '</b>: ' + E(plural(r.unlocks, 'unlock', 'unlocks'))) +
    '<p style="margin:22px 0 0"><a href="' + E(portal) + '" style="background:#14b8c4;color:#fff;text-decoration:none;font:800 14px Arial,sans-serif;padding:10px 16px;border-radius:12px;display:inline-block">Open your scan dashboard</a></p>' +
    '<p style="font:12px Arial,sans-serif;color:#557;margin:18px 0 0">You get this on Mondays because you run ' + E(d.shop.name) + ' on Golf Cart Maps. "Then searched a route" counts visits that began on a sticker and then searched for a route on the map. We count visits, never people. You can turn this email off in your partner portal, under Scan dashboard.</p>' +
    '</td></tr></table></td></tr></table></body></html>';
  const line = (label, e) => label + ': ' + e.now + (changeText(e) ? ' (' + changeText(e) + ')' : ' (last week: ' + e.before + ')');
  const text = ['Your week on Golf Cart Maps', d.shop.name + ', ' + range, '',
    line('Sticker scans', d.scans), line('Then searched a route', d.routes),
    ...(d.unlocks.now || d.unlocks.before ? [line('Cart code unlocks', d.unlocks)] : []),
    ...(d.top.length ? ['', 'Top stickers:', ...d.top.map(r => '  ' + r.label + ': ' + plural(r.scans, 'scan', 'scans'))] : []),
    ...(d.top_carts.length ? ['', 'Busiest carts:', ...d.top_carts.map(r => '  Cart ' + r.cart + ': ' + plural(r.unlocks, 'unlock', 'unlocks'))] : []),
    '', 'Open your scan dashboard: ' + portal, '',
    'You can turn this email off in your partner portal, under Scan dashboard.'].join('\n');
  return { subject, html, text };
}

/**
 * The weekly email is OFF unless WEEKLY_DIGEST is "on" and the mailer is set up
 * (MAILER_URL var and MAILER_KEY secret). Max turns it on; nothing here sends while it is off.
 */
export function digestState(env) {
  const e = env || {};
  if (String(e.WEEKLY_DIGEST || '').toLowerCase() !== 'on') return { on: false, reason: 'The weekly email is off for now. You can still preview it here.' };
  if (!e.MAILER_URL || !e.MAILER_KEY) return { on: false, reason: 'The weekly email is not set up yet.' };
  return { on: true };
}

// ---- Durable Object routes under /scans/ ----

const cache = new Map();
function remember(key, val) {
  if (cache.size > 200) cache.clear();
  cache.set(key, { at: Date.now(), val });
  return val;
}
function recall(key) {
  const h = cache.get(key);
  return h && Date.now() - h.at < CACHE_MS ? h.val : null;
}

/** Everything the digest needs for all live shops (or one), in four small queries over 14 days. */
function weekInputs(store, nowSec, shopId) {
  const w = weekRanges(nowSec);
  const since = w.prev.start;
  const until = w.week.end;
  const only = shopId ? ' AND l.shop_id=?' : '';
  const args = shopId ? [since, until, shopId] : [since, until];
  const links = store.q('SELECT l.code, l.shop_id, l.label FROM qr_links l' + (shopId ? ' WHERE l.shop_id=?' : ''), ...(shopId ? [shopId] : []));
  const scanRows = store.q('SELECT l.shop_id, d.code, d.day, d.n FROM qr_scans d JOIN qr_links l ON l.code=d.code WHERE d.day>=? AND d.day<=?' + only, ...args);
  const routeRows = store.q('SELECT l.shop_id, d.code, d.day, d.n FROM qr_routes d JOIN qr_links l ON l.code=d.code WHERE d.day>=? AND d.day<=?' + only, ...args);
  const cartRows = store.q("SELECT c.shop_id, c.cart_label AS cart, d.day, d.n FROM code_uses_day d JOIN codes c ON c.code=d.code WHERE c.cart_label<>'' AND d.day>=? AND d.day<=?" + (shopId ? ' AND c.shop_id=?' : ''), ...args);
  return { links, scanRows, routeRows, cartRows };
}
const group = (rows, key = 'shop_id') => { const m = new Map(); for (const r of rows) { if (!m.has(r[key])) m.set(r[key], []); m.get(r[key]).push(r); } return m; };

function digestsFor(store, nowSec, shopId) {
  const shops = shopId
    ? store.q('SELECT id, slug, name, owner_email FROM shops WHERE id=?', shopId)
    : store.q('SELECT id, slug, name, owner_email FROM shops WHERE disabled=0 AND (live IS NULL OR live=1) ORDER BY name');
  const inp = weekInputs(store, nowSec, shopId);
  const L = group(inp.links), S = group(inp.scanRows), R = group(inp.routeRows), C = group(inp.cartRows);
  const off = new Set(store.q('SELECT shop_id FROM digest_prefs WHERE off=1').map(r => r.shop_id));
  return shops.map(shop => ({
    shop, off: off.has(shop.id),
    digest: computeDigest({ shop, links: L.get(shop.id) || [], scanRows: S.get(shop.id) || [], routeRows: R.get(shop.id) || [], cartRows: C.get(shop.id) || [], nowSec }),
  }));
}

/** Send this week's digest to every shop that wants it. Claims each shop-week first. */
async function runDigests(store, env, nowSec, origin) {
  const st = digestState(env);
  if (!st.on) return { ran: false, reason: st.reason, sent: 0 };
  const out = { ran: true, sent: 0, skipped: 0, failed: 0 };
  for (const { shop, off, digest } of digestsFor(store, nowSec)) {
    const to = String(shop.owner_email || '').trim();
    if (off || !to || !digest.has_activity) { out.skipped++; continue; }
    const claimed = store.q("INSERT INTO digest_log(shop_id,week,at,status) VALUES(?,?,?,'sending') ON CONFLICT(shop_id,week) DO NOTHING RETURNING shop_id", shop.id, digest.key, nowSec);
    if (!claimed.length) { out.skipped++; continue; }
    const mail = renderDigest(digest, { origin });
    const res = await sendAccountMail(env, { to, subject: mail.subject, html: mail.html, text: mail.text });
    store.sql.exec('UPDATE digest_log SET status=? WHERE shop_id=? AND week=?', res.status, shop.id, digest.key);
    if (res.status === 'sent') out.sent++; else out.failed++;
  }
  return out;
}

/**
 * store: the PartnerStore ({ q, one, sql, env }). The outer Worker decides who is asking and for which
 * shop; these routes only read and count.
 */
export async function scansStoreRoute(store, path, method, body, u) {
  const b = body || {};
  const exec = (...a) => store.sql.exec(...a);
  const t = Number(u.searchParams.get('now')) > 0 ? Math.floor(Number(u.searchParams.get('now'))) : now();

  // A visit that began on a sticker searched a route. Counts a number on the link and the day.
  if (path === '/scans/route' && method === 'POST') {
    const code = cleanQrCode(b.code);
    if (!code) return J({ ok: false }, 400);
    const l = store.one('SELECT l.code FROM qr_links l JOIN shops s ON s.id=l.shop_id WHERE l.code=? AND l.disabled=0 AND s.disabled=0', code);
    if (!l) return J({ ok: false }, 404);
    bumpQrRoute(exec, code, t);
    cache.clear(); // the next dashboard read includes this count (and any scans since the last read)
    return J({ ok: true });
  }

  let m = /^\/scans\/shop\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const sid = m[1], days = cleanRange(u.searchParams.get('days'));
    const key = 'r:' + sid + ':' + days + ':' + dayStr(t);
    const hit = recall(key);
    if (hit) return J(hit);
    if (!store.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
    const since = dayList(days, t)[0];
    const links = store.q('SELECT code, label, disabled, scans, last_scan_at FROM qr_links WHERE shop_id=? ORDER BY created_at, rowid', sid);
    const scanRows = store.q('SELECT d.code, d.day, d.n FROM qr_scans d JOIN qr_links l ON l.code=d.code WHERE l.shop_id=? AND d.day>=?', sid, since);
    const routeRows = store.q('SELECT d.code, d.day, d.n FROM qr_routes d JOIN qr_links l ON l.code=d.code WHERE l.shop_id=? AND d.day>=?', sid, since);
    // One row per cart label: the newest code that has not been revoked.
    const cartCodes = store.q("SELECT code, cart_label AS cart, uses FROM codes WHERE shop_id=? AND cart_label<>'' AND revoked_at IS NULL ORDER BY created_at DESC", sid);
    const seen = new Set(), carts = [];
    for (const c of cartCodes) { const k = String(c.cart).toLowerCase(); if (!seen.has(k)) { seen.add(k); carts.push(c); } }
    const cartRows = carts.length
      ? store.q('SELECT d.code, d.day, d.n FROM code_uses_day d JOIN codes c ON c.code=d.code WHERE c.shop_id=? AND c.cart_label<>\'\' AND d.day>=?', sid, since)
      : [];
    const report = buildScanReport({ links, scanRows, routeRows, carts, cartRows, days, nowSec: t });
    return J(remember(key, report));
  }

  m = /^\/scans\/digest\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const r = digestsFor(store, t, m[1])[0];
    if (!r) return J({ error: 'not found' }, 404);
    const origin = String(u.searchParams.get('origin') || '');
    return J({ digest: r.digest, off: r.off, ...renderDigest(r.digest, origin ? { origin } : {}) });
  }

  if (path === '/scans/digests' && method === 'GET') {
    return J({ shops: digestsFor(store, t).map(r => ({ id: r.shop.id, slug: r.shop.slug, name: r.shop.name, off: r.off, has_owner: !!r.shop.owner_email, digest: r.digest })) });
  }

  m = /^\/scans\/digest-pref\/([^/]+)$/.exec(path);
  if (m && method === 'POST') {
    if (!store.one('SELECT id FROM shops WHERE id=?', m[1])) return J({ error: 'not found' }, 404);
    const off = b.off ? 1 : 0;
    exec('INSERT INTO digest_prefs(shop_id,off,updated_at,updated_by) VALUES(?,?,?,?) ON CONFLICT(shop_id) DO UPDATE SET off=excluded.off, updated_at=excluded.updated_at, updated_by=excluded.updated_by',
      m[1], off, t, String(b.actor || '').slice(0, 120));
    return J({ off: !!off });
  }

  if (path === '/scans/digest-run' && method === 'POST') {
    return J(await runDigests(store, store.env, t, String(b.origin || '') || undefined));
  }
  return J({ error: 'not found', path }, 404);
}
