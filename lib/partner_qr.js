// Permanent QR short links for partner shops (Max t668u, Dec 8 2026).
// A sticker prints golfcartmap.com/q/<code>. The code never changes; what it points at can.
// Default target: the shop's town map with its "brought to you by" popup. Custom: any http(s) URL.
// Storage lives in the PartnerStore Durable Object (SQLite); this file holds the tables, the
// pure rules (codes, URL checks, who may change what, the default target) and the DO routes.

export const QR_CODE_LEN = 8;
// Lowercase, no 0/o/1/l/i, so a code read off a sticker is never ambiguous. 31^8 is about 8.5e11.
export const QR_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
export const QR_MAX_PER_SHOP = 25;
export const QR_LABEL_MAX = 60;
export const QR_URL_MAX = 2000;
export const POPUP_HEADLINE_MAX = 80;
export const POPUP_MESSAGE_MAX = 240;
export const CODE_MODES = ['off', 'ask', 'auto'];
export const TARGET_MODES = ['default', 'custom'];
export const QR_AUDIT_KEEP = 200;

/** A new random short code (rejection sampling, so every letter is equally likely). */
export function newQrCode(len = QR_CODE_LEN) {
  const out = [];
  const n = QR_ALPHABET.length;
  const limit = 256 - (256 % n);
  while (out.length < len) {
    const a = new Uint8Array(len * 2);
    crypto.getRandomValues(a);
    for (const b of a) {
      if (b < limit && out.length < len) out.push(QR_ALPHABET[b % n]);
    }
  }
  return out.join('');
}

/** A code from a URL path, lowercased; '' when it can't be one of ours. */
export function cleanQrCode(raw) {
  const s = String(raw ?? '').trim().toLowerCase();
  return new RegExp('^[' + QR_ALPHABET + ']{6,16}$').test(s) ? s : '';
}

export function cleanLabel(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if (s.length > QR_LABEL_MAX) return { error: 'Keep the label to ' + QR_LABEL_MAX + ' characters' };
  return { value: s };
}

/**
 * A custom redirect target: http or https only, no user:pass@, no control characters,
 * and never another /q/ short link on our own site (that would loop).
 */
export function cleanTargetUrl(raw) {
  const s = String(raw ?? '').trim();
  if (!s) return { error: 'Paste the full link, starting with https://' };
  if (s.length > QR_URL_MAX) return { error: 'That link is too long' };
  if (/[\u0000-\u001f\u007f\s]/.test(s)) return { error: 'That link has spaces or hidden characters in it' };
  let u;
  try { u = new URL(s); } catch { return { error: 'Paste the full link, starting with https://' }; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return { error: 'Only http:// and https:// links can go on a QR code' };
  if (u.username || u.password) return { error: 'Links with a user name or password are not allowed' };
  if (!u.hostname || !u.hostname.includes('.')) return { error: 'That link needs a real web address' };
  const host = u.hostname.toLowerCase().replace(/^www\./, '');
  if (host === 'golfcartmap.com' && /^\/q(\/|$)/i.test(u.pathname)) return { error: 'A QR link cannot point at another QR link' };
  return { value: u.href };
}

/** Popup fields from a request body. Unknown keys are ignored; bad ones come back as { error }. */
export function cleanPopup(body, prev = {}) {
  const b = body || {};
  const out = {
    headline: prev.headline || '',
    message: prev.message || '',
    show_logo: prev.show_logo === undefined ? true : !!prev.show_logo,
    code_mode: CODE_MODES.includes(prev.code_mode) ? prev.code_mode : 'off',
  };
  if (b.headline !== undefined) {
    const h = String(b.headline ?? '').replace(/\s+/g, ' ').trim();
    if (h.length > POPUP_HEADLINE_MAX) return { error: 'Keep the headline to ' + POPUP_HEADLINE_MAX + ' characters' };
    out.headline = h;
  }
  if (b.message !== undefined) {
    const m = String(b.message ?? '').replace(/[ \t]+/g, ' ').replace(/\n{3,}/g, '\n\n').trim();
    if (m.length > POPUP_MESSAGE_MAX) return { error: 'Keep the message to ' + POPUP_MESSAGE_MAX + ' characters' };
    out.message = m;
  }
  if (b.show_logo !== undefined) out.show_logo = !!b.show_logo;
  if (b.code_mode !== undefined) {
    if (!CODE_MODES.includes(b.code_mode)) return { error: 'Code setting must be off, ask (code required) or auto' };
    out.code_mode = b.code_mode;
  }
  return { value: out };
}

/**
 * Who may do what. role: 'super' (Max and the assistant account), 'bot' (BOT_ADMIN_TOKEN),
 * 'owner', 'staff'. A super-admin lock freezes the link for owner and staff.
 *   create, disable/enable: owner, super, bot
 *   edit target and label:  staff, owner, super, bot (not while locked unless super/bot)
 *   lock/unlock, audit:     super, bot
 *   popup:                  staff, owner, super, bot
 */
export function qrCan(role, action, link) {
  const admin = role === 'super' || role === 'bot';
  const shop = role === 'owner' || role === 'staff';
  if (!admin && !shop) return false;
  if (action === 'lock' || action === 'audit') return admin;
  if (action === 'popup') return true;
  if (action === 'create') return admin || role === 'owner';
  const locked = !!(link && link.locked);
  if (locked && !admin) return false;
  if (action === 'disable') return admin || role === 'owner';
  if (action === 'edit') return true;
  return false;
}

/** Why an action was refused, in words a shop owner understands. */
export function qrDenied(role, action, link) {
  if (link && link.locked && role !== 'super' && role !== 'bot' && action !== 'popup') return 'Golf Cart Maps locked this QR link. Ask us if it needs to change.';
  if (action === 'create' || action === 'disable') return 'Only the shop owner can do that.';
  return 'You do not have access to that.';
}

/**
 * The default destination: the shop's town map, with the popup turned on by ?shop and ?qr.
 * regionSlug: the /map/<slug> path piece; falls back to /map?r=<region_id> when unknown.
 * Auto code entry adds partner=<slug>&code=<shop code> so the existing map overlay unlocks it.
 */
export function defaultTarget({ origin, shop, regionSlug, code, mainCode, codeMode }) {
  const base = String(origin || 'https://golfcartmap.com').replace(/\/$/, '');
  const p = new URLSearchParams();
  let path = '/map';
  if (regionSlug && /^[a-z0-9-]{2,48}$/.test(regionSlug)) path += '/' + regionSlug;
  else if (shop.region_id) p.set('r', shop.region_id);
  p.set('shop', shop.slug);
  p.set('src', 'qr');
  if (code) p.set('qr', code);
  if (Number.isFinite(shop.return_lat) && Number.isFinite(shop.return_lon)) {
    p.set('lat', shop.return_lat.toFixed(5));
    p.set('lon', shop.return_lon.toFixed(5));
    p.set('z', '15');
  }
  if (codeMode === 'auto' && mainCode) {
    p.set('partner', shop.slug);
    p.set('code', mainCode);
  }
  return base + path + '?' + p.toString();
}

export function qrShortUrl(origin, code) {
  return String(origin || 'https://golfcartmap.com').replace(/\/$/, '') + '/q/' + code;
}

const now = () => Math.floor(Date.now() / 1000);
const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), {
  status: s,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
});

/** Additive tables (CREATE IF NOT EXISTS only). Safe to run on every Durable Object start. */
export function ensureQrTables(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS qr_links(
      code TEXT PRIMARY KEY, shop_id TEXT NOT NULL, label TEXT NOT NULL DEFAULT '',
      target_mode TEXT NOT NULL DEFAULT 'default', custom_url TEXT NOT NULL DEFAULT '',
      disabled INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0,
      scans INTEGER NOT NULL DEFAULT 0, last_scan_at INTEGER,
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS qr_links_shop ON qr_links(shop_id);
    CREATE TABLE IF NOT EXISTS qr_scans(code TEXT NOT NULL, day TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(code, day));
    CREATE TABLE IF NOT EXISTS qr_audit(
      id INTEGER PRIMARY KEY AUTOINCREMENT, shop_id TEXT NOT NULL, code TEXT NOT NULL DEFAULT '',
      at INTEGER NOT NULL, actor TEXT NOT NULL, action TEXT NOT NULL,
      old_json TEXT NOT NULL DEFAULT '{}', new_json TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS qr_audit_shop ON qr_audit(shop_id, at);
    CREATE TABLE IF NOT EXISTS shop_popup(
      shop_id TEXT PRIMARY KEY, headline TEXT NOT NULL DEFAULT '', message TEXT NOT NULL DEFAULT '',
      show_logo INTEGER NOT NULL DEFAULT 1, code_mode TEXT NOT NULL DEFAULT 'off',
      updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT ''
    )
  `);
}

export function linkRow(r) {
  if (!r) return null;
  return {
    code: r.code, shop_id: r.shop_id, label: r.label || '',
    target_mode: r.target_mode === 'custom' ? 'custom' : 'default', custom_url: r.custom_url || '',
    disabled: !!r.disabled, locked: !!r.locked, scans: Number(r.scans) || 0, last_scan_at: r.last_scan_at || null,
    created_at: r.created_at, created_by: r.created_by || '', updated_at: r.updated_at, updated_by: r.updated_by || '',
  };
}
function popupRow(r) {
  const v = cleanPopup({}, r ? { headline: r.headline, message: r.message, show_logo: r.show_logo == null ? true : !!r.show_logo, code_mode: r.code_mode } : {}).value;
  return r ? { ...v, updated_at: r.updated_at, updated_by: r.updated_by || '' } : { ...v, updated_at: null, updated_by: '' };
}
const auditView = r => ({ id: r.id, code: r.code, at: r.at, actor: r.actor, action: r.action, old: JSON.parse(r.old_json || '{}'), new: JSON.parse(r.new_json || '{}') });
const pick = (l, keys) => Object.fromEntries(keys.map(k => [k, l[k]]));
const LINK_KEYS = ['label', 'target_mode', 'custom_url', 'disabled', 'locked'];

/**
 * Durable Object routes under /qr/. store: { q(sql,...), one(sql,...), sql }. The outer Worker
 * decides the actor's role and shop; these routes re-check that the link belongs to that shop.
 */
export function qrStoreRoute(store, path, method, body, u) {
  const { q, one } = { q: (...a) => store.q(...a), one: (...a) => store.one(...a) };
  const exec = (...a) => store.sql.exec(...a);
  const b = body || {};
  const actor = String(b.actor || '').slice(0, 120) || 'unknown';
  const role = String(b.role || '');
  const audit = (shopId, code, action, oldV, newV) => {
    exec('INSERT INTO qr_audit(shop_id,code,at,actor,action,old_json,new_json) VALUES(?,?,?,?,?,?,?)',
      shopId, code || '', now(), actor, action, JSON.stringify(oldV || {}), JSON.stringify(newV || {}));
    // Keep the newest QR_AUDIT_KEEP rows per shop.
    exec('DELETE FROM qr_audit WHERE shop_id=? AND id NOT IN (SELECT id FROM qr_audit WHERE shop_id=? ORDER BY id DESC LIMIT ?)', shopId, shopId, QR_AUDIT_KEEP);
  };

  // Redirect lookup. ?count=1 adds one scan (total, last time, and a per-day count; nothing about the scanner).
  let m = /^\/qr\/resolve\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const code = cleanQrCode(m[1]);
    const r = code && one('SELECT l.*, s.slug, s.region_id, s.return_lat, s.return_lon, s.main_code, s.disabled AS shop_off, s.live AS shop_live FROM qr_links l JOIN shops s ON s.id=l.shop_id WHERE l.code=?', code);
    if (!r) return J({ error: 'not found' }, 404);
    const live = r.shop_live == null ? true : !!r.shop_live;
    if (r.disabled || r.shop_off || !live) return J({ error: 'off', code }, 410);
    if (u.searchParams.get('count') === '1') {
      const t = now();
      exec('UPDATE qr_links SET scans=scans+1, last_scan_at=? WHERE code=?', t, code);
      exec('INSERT INTO qr_scans(code,day,n) VALUES(?,?,1) ON CONFLICT(code,day) DO UPDATE SET n=n+1', code, new Date(t * 1000).toISOString().slice(0, 10));
      if (Math.random() < 0.01) exec('DELETE FROM qr_scans WHERE day<?', new Date((t - 400 * 86400) * 1000).toISOString().slice(0, 10));
    }
    const pop = popupRow(one('SELECT * FROM shop_popup WHERE shop_id=?', r.shop_id));
    return J({
      code, target_mode: r.target_mode === 'custom' ? 'custom' : 'default', custom_url: r.custom_url || '',
      shop: { slug: r.slug, region_id: r.region_id, return_lat: Number.isFinite(r.return_lat) ? r.return_lat : null, return_lon: Number.isFinite(r.return_lon) ? r.return_lon : null },
      code_mode: pop.code_mode, main_code: r.main_code || '',
    });
  }

  // Public popup config by shop slug. No codes, no emails.
  m = /^\/qr\/popup-public\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const slug = String(m[1] || '').toLowerCase();
    const sh = one('SELECT * FROM shops WHERE slug=? AND disabled=0', slug);
    const live = sh && (sh.live == null ? true : !!sh.live);
    if (!sh || !live) return J({ error: 'not found' }, 404);
    const pop = popupRow(one('SELECT * FROM shop_popup WHERE shop_id=?', sh.id));
    const mode = pop.code_mode === 'auto' && !sh.main_code ? 'ask' : pop.code_mode;
    return J({
      shop: { slug: sh.slug, name: sh.name, region_id: sh.region_id, logo_url: pop.show_logo ? (sh.logo_url || '') : '', color: sh.color || '' },
      popup: { headline: pop.headline, message: pop.message, code_mode: mode },
    });
  }

  // Is a saved unlock (grant from an earlier code entry) still good for this shop? Max t671u:
  // a required code locks the map until it is entered, and the unlock lasts on that device until the
  // code stops working (turned off, expired, or rotated with "stop now"). Read only: no code use is
  // counted. The answer is only ok true or false; the code itself never comes back.
  m = /^\/qr\/grant-ok\/([^/]+)$/.exec(path);
  if (m && method === 'POST') {
    const slug = String(m[1] || '').toLowerCase();
    const grant = String((body && body.grant) || '');
    const no = () => J({ ok: false });
    if (!/^[a-f0-9]{16,128}$/.test(grant)) return no();
    const sh = one('SELECT id, disabled, live FROM shops WHERE slug=?', slug);
    if (!sh || sh.disabled || !(sh.live == null ? true : !!sh.live)) return no();
    const g = one('SELECT shop_id, code FROM grants WHERE grant=?', grant);
    if (!g || g.shop_id !== sh.id) return no();
    const c = one('SELECT expires_at, revoked_at FROM codes WHERE code=? AND shop_id=?', g.code, sh.id);
    const t = now();
    if (!c || c.revoked_at || (c.expires_at && c.expires_at <= t)) return no();
    return J({ ok: true });
  }

  // Portal list: links, popup, and (for admins) the change history.
  m = /^\/qr\/shop\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const sid = m[1];
    const sh = one('SELECT id, slug, name, region_id, logo_url, color, main_code FROM shops WHERE id=?', sid);
    if (!sh) return J({ error: 'not found' }, 404);
    const links = q('SELECT * FROM qr_links WHERE shop_id=? ORDER BY created_at, rowid', sid).map(linkRow);
    const since = new Date((now() - 29 * 86400) * 1000).toISOString().slice(0, 10);
    const days = q('SELECT d.code, SUM(d.n) n FROM qr_scans d JOIN qr_links l ON l.code=d.code WHERE l.shop_id=? AND d.day>=? GROUP BY d.code', sid, since);
    const last30 = Object.fromEntries(days.map(d => [d.code, Number(d.n) || 0]));
    for (const l of links) l.scans_30d = last30[l.code] || 0;
    const out = {
      shop: { id: sh.id, slug: sh.slug, name: sh.name, region_id: sh.region_id, logo_url: sh.logo_url || '', color: sh.color || '' },
      has_main_code: !!sh.main_code,
      links, popup: popupRow(one('SELECT * FROM shop_popup WHERE shop_id=?', sid)),
    };
    if (u.searchParams.get('audit') === '1') {
      out.audit = q('SELECT * FROM qr_audit WHERE shop_id=? ORDER BY id DESC LIMIT 100', sid).map(auditView);
    }
    return J(out);
  }

  // Create a link.
  if (m && method === 'POST') {
    const sid = m[1];
    if (!qrCan(role, 'create')) return J({ error: qrDenied(role, 'create') }, 403);
    if (!one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
    const n = one('SELECT COUNT(*) n FROM qr_links WHERE shop_id=?', sid).n;
    if (n >= QR_MAX_PER_SHOP) return J({ error: 'A shop can have up to ' + QR_MAX_PER_SHOP + ' QR links' }, 400);
    const label = cleanLabel(b.label === undefined ? 'Cart stickers' : b.label);
    if (label.error) return J({ error: label.error }, 400);
    const mode = b.target_mode === undefined ? 'default' : b.target_mode;
    if (!TARGET_MODES.includes(mode)) return J({ error: 'Pick the shop map or a custom link' }, 400);
    let custom = '';
    if (mode === 'custom' || (b.custom_url !== undefined && String(b.custom_url).trim())) {
      const c = cleanTargetUrl(b.custom_url);
      if (c.error) return J({ error: c.error }, 400);
      custom = c.value;
    }
    let code;
    do { code = newQrCode(); } while (one('SELECT code FROM qr_links WHERE code=?', code));
    const t = now();
    exec('INSERT INTO qr_links(code,shop_id,label,target_mode,custom_url,disabled,locked,scans,created_at,created_by,updated_at,updated_by) VALUES(?,?,?,?,?,0,0,0,?,?,?,?)',
      code, sid, label.value, mode, custom, t, actor, t, actor);
    const row = linkRow(one('SELECT * FROM qr_links WHERE code=?', code));
    audit(sid, code, 'create', {}, pick(row, LINK_KEYS));
    return J({ link: row }, 201);
  }

  // Change a link: label, target (default or custom), disabled, locked.
  m = /^\/qr\/link\/([^/]+)$/.exec(path);
  if (m && (method === 'PATCH' || method === 'POST')) {
    const code = cleanQrCode(m[1]);
    const cur = code && one('SELECT * FROM qr_links WHERE code=?', code);
    // Owners and staff only reach links on their own shop; a wrong shop looks like a missing link.
    if (!cur || (role !== 'bot' && role !== 'super' && cur.shop_id !== b.shop_id) || (role === 'super' && b.shop_id && cur.shop_id !== b.shop_id)) {
      return J({ error: 'not found' }, 404);
    }
    const old = linkRow(cur);
    const next = { ...old };
    const wants = [];
    if (b.label !== undefined) {
      const l = cleanLabel(b.label);
      if (l.error) return J({ error: l.error }, 400);
      next.label = l.value; wants.push('edit');
    }
    if (b.custom_url !== undefined && String(b.custom_url).trim()) {
      const c = cleanTargetUrl(b.custom_url);
      if (c.error) return J({ error: c.error }, 400);
      next.custom_url = c.value; wants.push('edit');
    }
    if (b.target_mode !== undefined) {
      if (!TARGET_MODES.includes(b.target_mode)) return J({ error: 'Pick the shop map or a custom link' }, 400);
      next.target_mode = b.target_mode; wants.push('edit');
    }
    if (next.target_mode === 'custom' && !next.custom_url) return J({ error: 'Paste the full link, starting with https://' }, 400);
    if (b.disabled !== undefined) { next.disabled = !!b.disabled; wants.push('disable'); }
    if (b.locked !== undefined) { next.locked = !!b.locked; wants.push('lock'); }
    if (!wants.length) return J({ error: 'Nothing to change' }, 400);
    for (const w of new Set(wants)) {
      // The lock check uses the link as it is now, so an admin unlock is never blocked by itself.
      if (!qrCan(role, w, old)) return J({ error: qrDenied(role, w, old) }, 403);
    }
    const changed = LINK_KEYS.filter(k => next[k] !== old[k]);
    if (!changed.length) return J({ link: old, changed: [] });
    const t = now();
    exec('UPDATE qr_links SET label=?, target_mode=?, custom_url=?, disabled=?, locked=?, updated_at=?, updated_by=? WHERE code=?',
      next.label, next.target_mode, next.custom_url, next.disabled ? 1 : 0, next.locked ? 1 : 0, t, actor, code);
    const action = changed.includes('locked') ? (next.locked ? 'lock' : 'unlock')
      : changed.includes('disabled') ? (next.disabled ? 'disable' : 'enable')
      : changed.some(k => k === 'target_mode' || k === 'custom_url') ? 'retarget' : 'relabel';
    audit(cur.shop_id, code, action, pick(old, changed), pick(next, changed));
    return J({ link: linkRow(one('SELECT * FROM qr_links WHERE code=?', code)), changed });
  }

  // Popup config for a shop.
  m = /^\/qr\/popup\/([^/]+)$/.exec(path);
  if (m && method === 'POST') {
    const sid = m[1];
    if (!qrCan(role, 'popup')) return J({ error: qrDenied(role, 'popup') }, 403);
    if (!one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
    const prevRow = one('SELECT * FROM shop_popup WHERE shop_id=?', sid);
    const prev = popupRow(prevRow);
    const c = cleanPopup(b, prev);
    if (c.error) return J({ error: c.error }, 400);
    const v = c.value;
    const t = now();
    exec(`INSERT INTO shop_popup(shop_id,headline,message,show_logo,code_mode,updated_at,updated_by) VALUES(?,?,?,?,?,?,?)
      ON CONFLICT(shop_id) DO UPDATE SET headline=excluded.headline, message=excluded.message, show_logo=excluded.show_logo,
      code_mode=excluded.code_mode, updated_at=excluded.updated_at, updated_by=excluded.updated_by`,
      sid, v.headline, v.message, v.show_logo ? 1 : 0, v.code_mode, t, actor);
    const keys = ['headline', 'message', 'show_logo', 'code_mode'];
    const changed = keys.filter(k => prev[k] !== v[k]);
    if (changed.length) audit(sid, '', 'popup', pick(prev, changed), pick(v, changed));
    return J({ popup: popupRow(one('SELECT * FROM shop_popup WHERE shop_id=?', sid)), changed });
  }

  return J({ error: 'not found', path }, 404);
}
