// Sticker orders from the partner portal: a shop picks a sticker type, size and copies, picks which
// QR links and cart codes to print, sees the price, and sends a request. Nothing is charged and no
// printer is called here: an order is saved as "requested" and Golf Cart Maps fulfills it from the
// super admin list (lib/stickermule.js is the optional printer hookup, off by default).
// Storage lives in the PartnerStore Durable Object (SQLite); this file holds the table, the pure
// rules (order fields, status steps) and the Durable Object routes under /stickers/.
import price from '../public/stickerprice.js';
import qrkit from '../public/qrkit.js';
import { randomToken, cleanPhone } from './partner.js';
import { qrShortUrl } from './partner_qr.js';

export const STICKER_STATUSES = ['requested', 'approved', 'sent_to_printer', 'shipped', 'cancelled'];
export const STATUS_LABELS = {
  requested: 'Requested', approved: 'Approved', sent_to_printer: 'Sent to printer', shipped: 'Shipped', cancelled: 'Cancelled',
};
// Which status may follow which. Only Golf Cart Maps (super admin or bot) moves an order.
export const STATUS_NEXT = {
  requested: ['approved', 'cancelled'],
  approved: ['sent_to_printer', 'cancelled'],
  sent_to_printer: ['shipped'],
  shipped: [],
  cancelled: [],
};
export const ITEMS_MAX = 125; // 25 QR links plus 100 fleet carts
export const SHIP_NAME_MAX = 80;
export const SHIP_ADDRESS_MAX = 300;
export const NOTES_MAX = 500;
export const TRACKING_MAX = 200;
export const ORDERS_PER_SHOP_DAY = 5;
export const ITEM_KINDS = ['qr', 'cart'];

export function canMove(from, to) {
  return !!(STATUS_NEXT[from] && STATUS_NEXT[from].includes(to));
}

/**
 * Clean what a shop sends. Returns { value } or { error }.
 * items: [{ kind: 'qr' | 'cart', ref: QR code or access code }]; duplicates are dropped.
 */
export function cleanStickerOrder(body) {
  const b = body && typeof body === 'object' ? body : {};
  if (!price.PRODUCTS[b.product]) return { error: 'Pick a sticker type' };
  if (!price.SIZES[b.size]) return { error: 'Pick a sticker size' };
  const copies = Number(b.copies);
  if (!price.COPIES.includes(copies)) return { error: 'Pick how many copies of each sticker' };
  if (!Array.isArray(b.items) || !b.items.length) return { error: 'Pick at least one QR code or cart to print' };
  if (b.items.length > ITEMS_MAX) return { error: 'Up to ' + ITEMS_MAX + ' sticker designs in one order' };
  const items = [];
  const seen = new Set();
  for (const it of b.items) {
    const kind = it && String(it.kind || '');
    const ref = it && String(it.ref || '').trim();
    if (!ITEM_KINDS.includes(kind) || !/^[A-Za-z0-9]{4,24}$/.test(ref)) return { error: 'One of the picked stickers is not valid. Reload and pick again.' };
    const key = kind + ':' + ref.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    items.push({ kind, ref });
  }
  const name = String(b.ship_name ?? '').replace(/\s+/g, ' ').trim();
  if (!name) return { error: 'Who should the stickers go to?' };
  if ([...name].length > SHIP_NAME_MAX) return { error: 'Keep the name to ' + SHIP_NAME_MAX + ' characters' };
  const address = String(b.ship_address ?? '').replace(/\r\n?/g, '\n').replace(/[ \t]+/g, ' ').replace(/\n{2,}/g, '\n').trim();
  if (address.length < 10) return { error: 'Add the full shipping address (street, city, state, ZIP)' };
  if ([...address].length > SHIP_ADDRESS_MAX) return { error: 'The address is too long' };
  const ph = cleanPhone(b.ship_phone == null ? '' : b.ship_phone);
  if (ph.error) return { error: 'Phone must be a 10-digit US number' };
  const notes = String(b.notes ?? '').replace(/\r\n?/g, '\n').trim();
  if ([...notes].length > NOTES_MAX) return { error: 'Keep the note under ' + NOTES_MAX + ' characters' };
  return { value: { product: b.product, size: b.size, copies, items, ship_name: name, ship_address: address, ship_phone: ph.value || '', notes } };
}

export function cleanTracking(raw) {
  const s = String(raw ?? '').replace(/\s+/g, ' ').trim();
  if ([...s].length > TRACKING_MAX) return { error: 'Tracking is too long' };
  return { value: s };
}

const now = () => Math.floor(Date.now() / 1000);
const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Additive table (CREATE IF NOT EXISTS only). Safe to run on every Durable Object start. */
export function ensureStickerTables(sql) {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS sticker_orders(
      id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested',
      product TEXT NOT NULL, size TEXT NOT NULL, copies INTEGER NOT NULL, designs INTEGER NOT NULL,
      total_stickers INTEGER NOT NULL, unit_cost_cents INTEGER NOT NULL, base_cents INTEGER NOT NULL,
      markup_pct REAL NOT NULL, markup_cents INTEGER NOT NULL, total_cents INTEGER NOT NULL,
      items_json TEXT NOT NULL DEFAULT '[]', logo_url TEXT NOT NULL DEFAULT '', color TEXT NOT NULL DEFAULT '',
      ship_name TEXT NOT NULL DEFAULT '', ship_address TEXT NOT NULL DEFAULT '', ship_phone TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '', printer TEXT NOT NULL DEFAULT '', printer_ref TEXT NOT NULL DEFAULT '',
      tracking TEXT NOT NULL DEFAULT '', history_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL, created_by TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL, updated_by TEXT NOT NULL DEFAULT ''
    );
    CREATE INDEX IF NOT EXISTS sticker_orders_shop ON sticker_orders(shop_id, created_at)
  `);
}

/** An order as the portal shows it. full adds the ship-to and history (owner and admin views). */
export function orderRow(r, extra = {}) {
  if (!r) return null;
  const status = STICKER_STATUSES.includes(r.status) ? r.status : 'requested';
  let items = [], history = [];
  try { items = JSON.parse(r.items_json || '[]'); } catch { items = []; }
  try { history = JSON.parse(r.history_json || '[]'); } catch { history = []; }
  return {
    id: r.id, shop_id: r.shop_id, status, status_label: STATUS_LABELS[status],
    product: r.product, product_label: (price.PRODUCTS[r.product] || {}).label || r.product,
    size: r.size, size_label: (price.SIZES[r.size] || {}).label || r.size,
    copies: r.copies, designs: r.designs, total_stickers: r.total_stickers,
    unit_cost_cents: r.unit_cost_cents, base_cents: r.base_cents, markup_pct: r.markup_pct,
    markup_cents: r.markup_cents, total_cents: r.total_cents, items, logo_url: r.logo_url || '', color: r.color || '',
    ship_name: r.ship_name, ship_address: r.ship_address, ship_phone: r.ship_phone || '', notes: r.notes || '',
    printer: r.printer || '', printer_ref: r.printer_ref || '', tracking: r.tracking || '', history,
    created_at: r.created_at, created_by: r.created_by || '', updated_at: r.updated_at, updated_by: r.updated_by || '',
    ...extra,
  };
}

/** What a shop can print: its live QR links and the newest live code for each cart. */
export function printTargets(store, shopId, { site, origin, slug }) {
  const t = now();
  const qr = store.q('SELECT code, label FROM qr_links WHERE shop_id=? AND disabled=0 ORDER BY created_at, rowid', shopId)
    .map(l => ({ kind: 'qr', ref: l.code, label: l.label || 'QR code', url: qrShortUrl(site, l.code) }));
  const carts = [];
  const seen = new Set();
  const rows = store.q("SELECT code, cart_label, expires_at, revoked_at FROM codes WHERE shop_id=? AND cart_label IS NOT NULL AND cart_label<>'' ORDER BY created_at DESC", shopId);
  for (const c of rows) {
    const key = String(c.cart_label).toLowerCase();
    if (seen.has(key) || c.revoked_at || (c.expires_at && c.expires_at <= t)) continue;
    seen.add(key);
    carts.push({ kind: 'cart', ref: c.code, cart: c.cart_label, label: 'Cart ' + c.cart_label, url: qrkit.renterUrl(origin, slug, c.code) });
  }
  carts.sort((a, b) => String(a.cart).localeCompare(String(b.cart), 'en', { numeric: true, sensitivity: 'base' }));
  return { qr, carts };
}

/**
 * Durable Object routes under /stickers/. store: { q, one, sql }. The outer Worker decides who is
 * asking (owner of the shop, or super admin) and passes site/origin so links match the live site.
 */
export function stickerStoreRoute(store, path, method, body, u) {
  const q = (...a) => store.q(...a);
  const one = (...a) => store.one(...a);
  const exec = (...a) => store.sql.exec(...a);
  const b = body || {};
  const actor = String(b.actor || '').slice(0, 120) || 'unknown';

  let m = /^\/stickers\/shop\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const sh = one('SELECT id, slug, name, logo_url, color FROM shops WHERE id=?', m[1]);
    if (!sh) return J({ error: 'not found' }, 404);
    const site = u.searchParams.get('site') || '';
    const origin = u.searchParams.get('origin') || '';
    const orders = q('SELECT * FROM sticker_orders WHERE shop_id=? ORDER BY created_at DESC, rowid DESC LIMIT 50', sh.id).map(r => orderRow(r));
    return J({ shop: { id: sh.id, slug: sh.slug, name: sh.name, logo_url: sh.logo_url || '', color: sh.color || '' }, targets: printTargets(store, sh.id, { site, origin, slug: sh.slug }), orders });
  }

  if (m && method === 'POST') {
    const sh = one('SELECT id, slug, name, logo_url, color FROM shops WHERE id=?', m[1]);
    if (!sh) return J({ error: 'not found' }, 404);
    const c = cleanStickerOrder(b);
    if (c.error) return J({ error: c.error }, 400);
    const v = c.value;
    const t = now();
    const recent = one('SELECT COUNT(*) AS n FROM sticker_orders WHERE shop_id=? AND created_at>?', sh.id, t - 86400).n;
    if (recent >= ORDERS_PER_SHOP_DAY) return J({ error: 'That is ' + ORDERS_PER_SHOP_DAY + ' sticker requests today. Email us if you need more.' }, 429);
    // Every picked sticker must be one of this shop's live QR links or cart codes.
    const targets = printTargets(store, sh.id, { site: String(b.site || ''), origin: String(b.origin || ''), slug: sh.slug });
    const byKey = new Map([...targets.qr, ...targets.carts].map(x => [x.kind + ':' + x.ref.toLowerCase(), x]));
    const items = [];
    for (const it of v.items) {
      const hit = byKey.get(it.kind + ':' + it.ref.toLowerCase());
      if (!hit) return J({ error: it.kind === 'qr' ? 'A picked QR code is turned off or not yours. Reload and pick again.' : 'A picked cart code has expired or is not yours. Reload and pick again.' }, 400);
      items.push(hit);
    }
    const pq = price.quote({ product: v.product, size: v.size, copies: v.copies, designs: items.length, markup_pct: b.markup_pct });
    if (pq.error) return J({ error: pq.error }, 400);
    const p = pq.quote;
    const id = 'so_' + randomToken(8);
    const history = [{ at: t, by: actor, status: 'requested' }];
    exec(`INSERT INTO sticker_orders(id,shop_id,status,product,size,copies,designs,total_stickers,unit_cost_cents,base_cents,markup_pct,markup_cents,total_cents,
      items_json,logo_url,color,ship_name,ship_address,ship_phone,notes,history_json,created_at,created_by,updated_at,updated_by)
      VALUES(?,?,'requested',?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      id, sh.id, p.product, p.size, p.copies, p.designs, p.total_stickers, p.unit_cost_cents, p.base_cents, p.markup_pct, p.markup_cents, p.total_cents,
      JSON.stringify(items), sh.logo_url || '', sh.color || '', v.ship_name, v.ship_address, v.ship_phone, v.notes, JSON.stringify(history), t, actor, t, actor);
    return J({ order: orderRow(one('SELECT * FROM sticker_orders WHERE id=?', id)) }, 201);
  }

  // Every order, newest first, with the shop name (super admin list).
  if (path === '/stickers/all' && method === 'GET') {
    const status = u.searchParams.get('status') || '';
    const rows = STICKER_STATUSES.includes(status)
      ? q('SELECT o.*, s.name AS shop_name, s.slug AS shop_slug FROM sticker_orders o LEFT JOIN shops s ON s.id=o.shop_id WHERE o.status=? ORDER BY o.created_at DESC, o.rowid DESC LIMIT 500', status)
      : q('SELECT o.*, s.name AS shop_name, s.slug AS shop_slug FROM sticker_orders o LEFT JOIN shops s ON s.id=o.shop_id ORDER BY o.created_at DESC, o.rowid DESC LIMIT 500');
    return J({ orders: rows.map(r => orderRow(r, { shop_name: r.shop_name || '', shop_slug: r.shop_slug || '' })) });
  }

  m = /^\/stickers\/order\/([^/]+)$/.exec(path);
  if (m && method === 'GET') {
    const r = one('SELECT o.*, s.name AS shop_name, s.slug AS shop_slug FROM sticker_orders o LEFT JOIN shops s ON s.id=o.shop_id WHERE o.id=?', m[1]);
    if (!r) return J({ error: 'not found' }, 404);
    return J({ order: orderRow(r, { shop_name: r.shop_name || '', shop_slug: r.shop_slug || '' }) });
  }

  // Move an order one step. body: { status, tracking?, printer?, printer_ref?, actor }.
  m = /^\/stickers\/order\/([^/]+)\/status$/.exec(path);
  if (m && method === 'POST') {
    const cur = one('SELECT * FROM sticker_orders WHERE id=?', m[1]);
    if (!cur) return J({ error: 'not found' }, 404);
    const to = String(b.status || '');
    if (!STICKER_STATUSES.includes(to)) return J({ error: 'Unknown status' }, 400);
    const tr = cleanTracking(b.tracking);
    if (tr.error) return J({ error: tr.error }, 400);
    if (to === cur.status) {
      if (b.tracking === undefined) return J({ error: 'Nothing to change' }, 400);
      exec('UPDATE sticker_orders SET tracking=?, updated_at=?, updated_by=? WHERE id=?', tr.value, now(), actor, cur.id);
      return J({ order: orderRow(one('SELECT * FROM sticker_orders WHERE id=?', cur.id)) });
    }
    if (!canMove(cur.status, to)) return J({ error: 'An order that is ' + STATUS_LABELS[cur.status].toLowerCase() + ' cannot move to ' + STATUS_LABELS[to].toLowerCase() }, 409);
    const t = now();
    let history = [];
    try { history = JSON.parse(cur.history_json || '[]'); } catch { history = []; }
    history.push({ at: t, by: actor, status: to });
    const printer = to === 'sent_to_printer' ? (b.printer === 'stickermule' ? 'stickermule' : 'manual') : (cur.printer || '');
    const printerRef = to === 'sent_to_printer' ? String(b.printer_ref || '').slice(0, 120) : (cur.printer_ref || '');
    exec('UPDATE sticker_orders SET status=?, printer=?, printer_ref=?, tracking=?, history_json=?, updated_at=?, updated_by=? WHERE id=?',
      to, printer, printerRef, b.tracking === undefined ? (cur.tracking || '') : tr.value, JSON.stringify(history.slice(-30)), t, actor, cur.id);
    return J({ order: orderRow(one('SELECT * FROM sticker_orders WHERE id=?', cur.id)) });
  }

  return J({ error: 'not found', path }, 404);
}
