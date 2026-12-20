// Partner portal helpers (slug rules, access codes). Used by the Worker and by Node tests.
// Brand pages live at /p/<slug> so they never collide with city SEO pages at /<cityslug>.

export const SYSTEM_SLUGS = new Set([
  'map', 'p', 'partner', 'admin', 'api', 'privacy', 'compare', 'llms', 'robots',
  'lsv', 'golf-cart-maps', 'guides',
  'sitemap', 'sw', 'vendor', 'data', 'assets', 'static', 'login', 'logout',
  'auth', 'go', 'x', 'app', 'ios', 'android', 'download', 'checkout', 'pay',
]);

export const SLUG_RE = /^[a-z][a-z0-9-]{1,47}$/;

export function normalizeSlug(s) {
  return String(s || '').trim().toLowerCase().replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48);
}

/** regionSlugs: Set or array of city slugs from regions.json */
export function assertShopSlug(raw, regionSlugs) {
  const slug = normalizeSlug(raw);
  if (!SLUG_RE.test(slug)) return { ok: false, error: 'Slug must be 2–48 chars: start with a letter, then letters, digits, or hyphens.' };
  if (SYSTEM_SLUGS.has(slug)) return { ok: false, error: `Slug "${slug}" is reserved.` };
  const regions = regionSlugs instanceof Set ? regionSlugs : new Set(regionSlugs || []);
  if (regions.has(slug)) return { ok: false, error: `Slug "${slug}" is a city page. Pick another.` };
  return { ok: true, slug };
}

export function randomCode(bytes = 4) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  // Crockford-ish base32 without I/L/O/U — easy to read aloud at the rental desk.
  const abc = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
  let n = 0n;
  for (const b of a) n = (n << 8n) | BigInt(b);
  let out = '';
  for (let i = 0; i < Math.ceil(bytes * 8 / 5); i++) {
    out = abc[Number(n & 31n)] + out;
    n >>= 5n;
  }
  return out;
}

export function randomToken(bytes = 18) {
  const a = new Uint8Array(bytes);
  crypto.getRandomValues(a);
  return [...a].map(b => b.toString(16).padStart(2, '0')).join('');
}

export function couponCode(prefix = 'GCM') {
  return `${prefix}-${randomCode(3)}`;
}

/**
 * Who may act on a shop's owner endpoints (/shop/*). Pure, so tests cover every branch.
 * isSuper: super-admin session. ownShopId: shop the session owns (owners). requestedShopId: ?shop_id= / body.shop_id.
 * resourceShopId: shop that owns the experience/affiliate being edited (undefined for shop-level routes).
 * Returns { shopId } or { status, error }.
 */
export function shopAccess({ isSuper, ownShopId, ownedShopIds, requestedShopId, resourceShopId }) {
  if (resourceShopId === null) return { status: 404, error: 'not found' };
  // ownedShopIds: every shop this owner may open. Missing falls back to the single ownShopId.
  const owned = Array.isArray(ownedShopIds) && ownedShopIds.length ? ownedShopIds : (ownShopId ? [ownShopId] : []);
  if (isSuper) {
    const sid = requestedShopId || resourceShopId;
    if (!sid) return { status: 400, error: 'shop_id required for super-admin' };
    if (resourceShopId && resourceShopId !== sid) return { status: 403, error: 'forbidden' };
    return { shopId: sid };
  }
  if (!owned.length) return { status: 404, error: 'no shop' };
  const sid = requestedShopId || owned[0];
  if (!owned.includes(sid)) return { status: 403, error: 'forbidden' };
  if (resourceShopId && resourceShopId !== sid) return { status: 403, error: 'forbidden' };
  return { shopId: sid };
}

/**
 * Access-code expiry from a POST body. expires_days: 1..30 (whole days) or null / 'never' = never expires.
 * Missing expires_days keeps the old default (30 days) unless expires_at was sent.
 * Returns { expires_at } (unix seconds or null) or { error }.
 */
export const CODE_MAX_DAYS = 30;
export function codeExpiry(body, nowSec) {
  const d = body ? body.expires_days : undefined;
  if (d === undefined) return { expires_at: body && body.expires_at ? +body.expires_at : nowSec + CODE_MAX_DAYS * 86400 };
  if (d === null || d === 'never') return { expires_at: null };
  const n = Number(d);
  if (!Number.isInteger(n) || n < 1 || n > CODE_MAX_DAYS) return { error: `expires_days must be 1-${CODE_MAX_DAYS} or null (never expires)` };
  return { expires_at: nowSec + n * 86400 };
}

/** Places of interest a shop pins for renters. Not affiliates: no offer, no coupon. */
export const PLACE_CATEGORIES = ['restaurant', 'views', 'trivia', 'fun_fact', 'other'];
export const PLACE_LABEL = { restaurant: 'Restaurant', views: 'Views', trivia: 'Trivia', fun_fact: 'Fun fact', other: 'Other' };
export const PLACE_ICON = { restaurant: '🍽️', views: '🌅', trivia: '❓', fun_fact: '💡', other: '📍' };

/**
 * Validate a place body. partial=true (PATCH) only checks the fields sent.
 * Returns { place: {name, category, lat, lon, note, link} (only sent fields when partial) } or { error }.
 */
export function cleanPlace(body, partial = false) {
  const b = body || {};
  const out = {};
  if (!partial || b.name != null) {
    const name = String(b.name ?? '').trim();
    if (!name) return { error: 'Name required' };
    out.name = name.slice(0, 120);
  }
  if (!partial || b.category != null) {
    if (!PLACE_CATEGORIES.includes(b.category)) return { error: 'category must be one of ' + PLACE_CATEGORIES.join(', ') };
    out.category = b.category;
  }
  for (const k of ['lat', 'lon']) {
    if (!partial || b[k] != null) {
      const v = Number(b[k]);
      if (b[k] === '' || b[k] == null || !Number.isFinite(v) || Math.abs(v) > (k === 'lat' ? 90 : 180)) return { error: 'Pick a place (lat/lon required)' };
      out[k] = v;
    }
  }
  if (!partial || b.note != null) out.note = String(b.note ?? '').slice(0, 1000);
  if (!partial || b.link != null) {
    const link = String(b.link ?? '').trim();
    if (link && !/^https:\/\/[^\s<>"']+$/i.test(link)) return { error: 'Link must start with https://' };
    out.link = link;
  }
  return { place: out };
}

// Rental vehicle per shop. Unset rows read as golf_cart: the stricter rule, and
// what /p/<slug> showed before this field existed (a road never turns green by default).
export const SHOP_VEHICLES = ['golf_cart', 'lsv'];
export function shopVehicle(v) { return SHOP_VEHICLES.includes(v) ? v : 'golf_cart'; }

// Rental desk card. Shown only after a renter unlocks. Empty strings are fine.
export const RENTAL_KEYS = ['pickup', 'return_spot', 'return_by', 'phone', 'rules', 'if_cart_dies', 'rules_es', 'charging'];
const RENTAL_MAX = { pickup: 200, return_spot: 200, return_by: 80, phone: 40, rules: 800, if_cart_dies: 800, rules_es: 800, charging: 600 };
const RENTAL_LABEL = {
  pickup: 'Pickup spot', return_spot: 'Return spot', return_by: 'Return by',
  phone: 'Shop phone', rules: 'Cart rules', if_cart_dies: 'If the cart dies',
  rules_es: 'Cart rules in Spanish', charging: 'Battery and charging tips',
};

export function cleanRental(body) {
  const src = body && typeof body === 'object' ? body : {};
  const out = {};
  for (const k of RENTAL_KEYS) {
    const v = String(src[k] ?? '').replace(/[\r\n\t]+/g, ' ').replace(/ {2,}/g, ' ').trim();
    if ([...v].length > RENTAL_MAX[k]) return { error: RENTAL_LABEL[k] + ' is too long' };
    if (k === 'phone' && v) {
      const digits = v.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15 || !/^[0-9+().\-\s]+$/.test(v)) {
        return { error: 'Shop phone should be a phone number' };
      }
    }
    out[k] = v;
  }
  return { rental: out };
}

export function rentalFromRow(raw) {
  let o = {};
  if (raw && typeof raw === 'object') o = raw;
  else { try { o = JSON.parse(raw || '{}') || {}; } catch { o = {}; } }
  const c = cleanRental(o);
  if (c.error) return Object.fromEntries(RENTAL_KEYS.map(k => [k, '']));
  return c.rental;
}

export function rentalFilled(r) {
  return !!(r && RENTAL_KEYS.some(k => String(r[k] || '').trim()));
}
// Shop logo and stop photos. Bytes live in the Worker R2 binding MEDIA.
// 1.5 MB after the browser shrinks them. JPEG, PNG, or WebP only (no SVG).
export const MEDIA_MAX_BYTES = 1500000;
export const MEDIA_MAX_COUNT = 80;
export const MEDIA_KINDS = ['logo', 'stop'];

export function sniffImage(bytes) {
  const b = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes || []);
  if (!b.length) return { error: 'Choose an image' };
  if (b.length > MEDIA_MAX_BYTES) return { error: 'Image must be 1.5 MB or smaller' };
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return { content_type: 'image/jpeg', ext: 'jpg' };
  if (b.length >= 8 && b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return { content_type: 'image/png', ext: 'png' };
  if (b.length >= 12 && b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46
    && b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50) {
    return { content_type: 'image/webp', ext: 'webp' };
  }
  return { error: 'Use a JPEG, PNG, or WebP image' };
}

export function bytesFromB64(raw) {
  const clean = String(raw || '').replace(/\s/g, '');
  if (!clean) return { error: 'Choose an image' };
  if (clean.length > Math.ceil(MEDIA_MAX_BYTES * 4 / 3) + 16) return { error: 'Image must be 1.5 MB or smaller' };
  let bin;
  try { bin = atob(clean); } catch { return { error: 'Image could not be read' }; }
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return { bytes };
}

/** http(s) image URL only. javascript: and other schemes are dropped. */
export function safeImageUrl(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length > 500) return '';
  try {
    const u = new URL(s);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
    if (u.username || u.password) return '';
    return u.href;
  } catch { return ''; }
}

export function cleanStops(stops) {
  if (!Array.isArray(stops)) return [];
  return stops.map(s => {
    if (!s || typeof s !== 'object') return s;
    const photo = safeImageUrl(s.photo);
    const out = { ...s };
    if (photo) out.photo = photo;
    else delete out.photo;
    return out;
  });
}

/**
 * Validate bytes and write them through put(key, bytes, contentType).
 * Returns { status, row } or { status, error }.
 */
export async function storeImage({ bytes, shopId, kind, id, put }) {
  if (!MEDIA_KINDS.includes(kind)) return { status: 400, error: 'kind must be logo or stop' };
  const sniff = sniffImage(bytes);
  if (sniff.error) return { status: 400, error: sniff.error };
  const key = 'shops/' + shopId + '/' + id + '.' + sniff.ext;
  await put(key, bytes, sniff.content_type);
  return {
    status: 201,
    row: { id, shop_id: shopId, kind, r2_key: key, content_type: sniff.content_type, bytes: bytes.length },
  };
}

// Per-experience "Start riders at their nearest stop". Missing or junk reads as on (Max, Oct 31 2026, t441u).
export function nearestStart(v) { return !(v === false || v === 0 || v === '0' || v === 'false'); }

// Rental handoff the renter reminders read. A rental info card should keep these names:
// return_by "HH:MM" (24-hour, the renter's local clock; "" if unset),
// range_mi full-charge miles (0 if unset),
// return_lat / return_lon where the cart goes back (null if unset).
export function cleanReturnBy(v) {
  if (v == null) return { skip: true };
  const t = String(v).trim();
  if (!t) return { value: '' };
  const m = /^(\d{1,2}):(\d{2})$/.exec(t);
  if (!m) return { error: 'return_by must be HH:MM or empty' };
  const h = +m[1], min = +m[2];
  if (h > 23 || min > 59) return { error: 'return_by must be HH:MM or empty' };
  return { value: String(h).padStart(2, '0') + ':' + String(min).padStart(2, '0') };
}
export function cleanRangeMi(v) {
  if (v == null) return { skip: true };
  if (v === '') return { value: 0 };
  const n = Number(v);
  if (!Number.isFinite(n) || n < 0 || n > 200) return { error: 'range_mi must be 0 to 200' };
  return { value: Math.round(n * 10) / 10 };
}
export function cleanReturnSpot(lat, lon, sent) {
  if (!sent) return { skip: true };
  if (lat === '' || lat == null || lon === '' || lon == null) return { lat: null, lon: null };
  const la = Number(lat), lo = Number(lon);
  if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
    return { error: 'Return spot needs a latitude and longitude' };
  }
  return { lat: la, lon: lo };
}
// Shop phone for the renter Help button. Stored as 10 digits. A rental info card should keep the name `phone`.
export function cleanPhone(v) {
  if (v == null) return { skip: true };
  const d = String(v).replace(/\D/g, '');
  if (!d) return { value: '' };
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  if (!/^[2-9]\d{9}$/.test(ten)) return { error: 'Phone must be a 10-digit US number' };
  return { value: ten };
}
export function phoneDisplay(v) {
  const ten = (cleanPhone(v).value) || '';
  if (ten.length !== 10) return '';
  return '(' + ten.slice(0, 3) + ') ' + ten.slice(3, 6) + '-' + ten.slice(6);
}
// Cart parking for an experience stop. Navigation ends here instead of the address.
// Farther than PARK_MAX_M from the stop is ignored (a bad pin must not route across town).
export const PARK_MAX_M = 800;
function parkMeters(aLat, aLon, bLat, bLon) {
  const R = 6371000, rad = Math.PI / 180;
  const dLat = (bLat - aLat) * rad, dLon = (bLon - aLon) * rad;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(x)));
}
export function parkPoint(stop) {
  if (!stop) return null;
  const lat = +stop.lat, lon = +stop.lon, plat = +stop.park_lat, plon = +stop.park_lon;
  if (![lat, lon, plat, plon].every(Number.isFinite)) return null;
  if (Math.abs(plat) > 90 || Math.abs(plon) > 180) return null;
  if (parkMeters(lat, lon, plat, plon) > PARK_MAX_M) return null;
  return { lat: plat, lon: plon };
}
export function withPark(stop) {
  if (!stop || typeof stop !== 'object') return stop;
  const out = { ...stop };
  const p = parkPoint(stop);
  if (p) { out.park_lat = p.lat; out.park_lon = p.lon; }
  else { delete out.park_lat; delete out.park_lon; }
  return out;
}

// App handoff (Max t448u): a renter who unlocked in Safari moves the unlock into the app without counting
// another code use. Unlock returns a grant (kept by the browser); the grant mints a short single-use
// handoff token; the app redeems the token for the same unlock answer. Seconds throughout.
export const GRANT_DAYS = 14;
export const HANDOFF_TTL = 600;
/** Grant lifetime: 14 days, never past the code's own expiry. */
export function grantExpiry(nowSec, codeExpiresAt) {
  const max = nowSec + GRANT_DAYS * 86400;
  return codeExpiresAt ? Math.min(max, codeExpiresAt) : max;
}
/** Why a grant or handoff row can't be used, or '' when it can. */
export function handoffProblem(row, nowSec, { shopId, single = false } = {}) {
  if (!row) return 'not found';
  if (shopId && row.shop_id !== shopId) return 'not found';
  if (row.expires_at <= nowSec) return 'expired';
  if (single && row.used) return 'already used';
  return '';
}
