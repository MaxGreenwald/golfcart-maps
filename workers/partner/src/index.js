// gcm-partner Worker: rental-shop partner portal (super admin, shop admin, renter unlock).
// Storage: SQLite Durable Object. Auth: Google OAuth when secrets set. /auth/dev only when ALLOW_DEV_AUTH is 1 or true.
import { DurableObject } from 'cloudflare:workers';
import season from '../../../public/season.js';
import offlimits from '../../../public/offlimits.js';
import roadrule from '../../../public/roadrule.js';
import quizLib from '../../../public/quiz.js';
import sales from '../../../public/sales.js';
import { assertShopSlug, randomCode, randomToken, couponCode, normalizeSlug, shopAccess, codeExpiry, cleanPlace, SHOP_VEHICLES, shopVehicle, nearestStart, grantExpiry, handoffProblem, HANDOFF_TTL, cleanRental, rentalFromRow, cleanReturnBy, cleanRangeMi, cleanReturnSpot, cleanPhone, withPark, bytesFromB64, cleanStops, storeImage, MEDIA_MAX_COUNT } from '../../../lib/partner.js';
import { fetchShopStats } from '../../../lib/shop_stats.js';
import { handlePlacesRequest, quotaBuckets, quotaAllowed } from '../../../lib/partner_places.js';
import { sameTown, pushStops, brandFields, experiencePayload } from '../../../lib/partner_templates.js';
import { cleanBooking, bookingRow, rulesLines, welcomeEmail, welcomeSms, BOOKING_KEEP_DAYS, validZone, cleanRemindMin, remindMinutes, remindAt, reminderAction, reminderEmail, backLink, DEFAULT_REMIND_MIN } from '../../../lib/partner_bookings.js';
import { sendMail, sendAccountMail, mailState } from '../../../lib/partner_mail.js';
import { smsState } from '../../../lib/partner_sms.js';
import { ensureTextingTables, textingStoreRoute, textingPublicRoute, enqueueBookingTexts, cancelBookingTexts, moveReminderTexts, nextTextAt, processDueTexts } from '../../../lib/partner_texting_store.js';
import { cleanReport, reportPhotoKey, reportEmail, reportRow, REPORT_KINDS, REPORT_KEEP_DAYS, REPORTS_PER_CODE_DAY } from '../../../lib/partner_reports.js';
import { parseCarts, fleetPlan, cleanCartLabel, cartOrder } from '../../../lib/partner_fleet.js';
import { MAGIC_TTL_S, INVITE_TTL_S, SESSION_TTL_S, MAX_STAFF, GENERIC_SENT, LOGIN_ERRORS, cleanLoginEmail, authMailState, rateBucket, clientIp, slugFromName, cleanLogoUrl, cleanShopName, magicProblem, magicEmail, confirmPage } from '../../../lib/partner_auth.js';
import { CLAIM_TTL_S, CLAIM_MESSAGES, sha256Hex, botAuthorized, cleanClaimToken, claimProblem, signOAuthState, readOAuthState } from '../../../lib/partner_claim.js';
import { ensureQrTables, qrStoreRoute, cleanQrCode, defaultTarget, qrShortUrl } from '../../../lib/partner_qr.js';
import { ensureScanTables, scansStoreRoute, bumpCodeUse, digestState, cleanRange } from '../../../lib/partner_scans.js';
import { ensureStickerTables, stickerStoreRoute } from '../../../lib/partner_stickers.js';
import { printRoutes } from '../../../lib/partner_print_routes.js';
import { ensureCartpageTables, cartpageStoreRoute, cartpageWorkerRoute } from '../../../lib/partner_cartpage.js';

const J = (o, s = 200, extra = {}) => new Response(JSON.stringify(o), {
  status: s,
  headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...extra },
});
const TEXT = (t, s = 200, h = {}) => new Response(t, { status: s, headers: { 'cache-control': 'no-store', ...h } });

function supers(env) {
  return new Set(String(env.SUPER_ADMINS || 'max@golfcartmap.com,maxgreenwald.assistant@gmail.com')
    .split(',').map(s => s.trim().toLowerCase()).filter(Boolean));
}
function googleReady(env) { return !!(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET); }
// Mock login is opt-in only. Missing Google secrets must never turn it on (Max t652s3713).
function devAuthAllowed(env) {
  const v = String(env.ALLOW_DEV_AUTH || '').trim().toLowerCase();
  return v === '1' || v === 'true';
}
function devAuthOn(env) {
  return devAuthAllowed(env) && !googleReady(env) && !!env.DEV_AUTH_EMAIL;
}
function originOf(req, env) {
  if (env.PUBLIC_ORIGIN) return env.PUBLIC_ORIGIN.replace(/\/$/, '');
  const u = new URL(req.url);
  // When proxied from Pages, Prefer X-Forwarded / Origin.
  const o = req.headers.get('x-partner-origin') || req.headers.get('origin');
  if (o) return o.replace(/\/$/, '');
  return u.origin;
}

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', new TextEncoder().encode(secret || 'dev-only-partner-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
function b64u(buf) {
  const b = buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf;
  let s = ''; for (const x of b) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function ub64(s) {
  const pad = '='.repeat((4 - (s.length % 4)) % 4);
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
async function signSession(env, payload) {
  const body = b64u(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = b64u(await crypto.subtle.sign('HMAC', await hmacKey(env.PARTNER_SESSION_SECRET), new TextEncoder().encode(body)));
  return body + '.' + sig;
}
async function readSession(env, cookieHeader) {
  const m = /(?:^|;\s*)gcm_partner=([^;]+)/.exec(cookieHeader || '');
  if (!m) return null;
  const [body, sig] = decodeURIComponent(m[1]).split('.');
  if (!body || !sig) return null;
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(env.PARTNER_SESSION_SECRET), ub64(sig), new TextEncoder().encode(body));
  if (!ok) return null;
  try {
    const p = JSON.parse(new TextDecoder().decode(ub64(body)));
    if (!p.email || !p.exp || p.exp * 1000 < Date.now()) return null;
    return p;
  } catch { return null; }
}
function setCookie(token, maxAge = 60 * 60 * 24 * 14) {
  return `gcm_partner=${encodeURIComponent(token)}; Max-Age=${maxAge}; Path=/; HttpOnly; Secure; SameSite=Lax`;
}
function clearCookie() {
  return 'gcm_partner=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax';
}

function now() { return Math.floor(Date.now() / 1000); }
function id() { return randomToken(8); }

export class PartnerStore extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ensureReports();
    ensureCartpageTables(this);
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS shops(
        id TEXT PRIMARY KEY, slug TEXT UNIQUE NOT NULL, name TEXT NOT NULL,
        region_id TEXT NOT NULL DEFAULT 'sd', blurb TEXT DEFAULT '',
        logo_url TEXT DEFAULT '', color TEXT DEFAULT '',
        owner_email TEXT DEFAULT '', disabled INTEGER NOT NULL DEFAULT 0,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS invites(
        token TEXT PRIMARY KEY, shop_id TEXT NOT NULL, email TEXT NOT NULL,
        created_at INTEGER NOT NULL, used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS experiences(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, title TEXT NOT NULL,
        description TEXT DEFAULT '', stops_json TEXT NOT NULL DEFAULT '[]',
        created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS affiliates(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, name TEXT NOT NULL,
        lat REAL NOT NULL, lon REAL NOT NULL, offer TEXT DEFAULT '',
        coupon TEXT DEFAULT '', created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS places(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, name TEXT NOT NULL, category TEXT NOT NULL,
        lat REAL NOT NULL, lon REAL NOT NULL, note TEXT DEFAULT '', link TEXT DEFAULT '',
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS codes(
        code TEXT PRIMARY KEY, shop_id TEXT NOT NULL, experience_id TEXT,
        multi_use INTEGER NOT NULL DEFAULT 1, max_uses INTEGER NOT NULL DEFAULT 0,
        uses INTEGER NOT NULL DEFAULT 0, expires_at INTEGER, created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS meta(k TEXT PRIMARY KEY, v TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS grants(grant TEXT PRIMARY KEY, shop_id TEXT NOT NULL, code TEXT NOT NULL, expires_at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS handoffs(token TEXT PRIMARY KEY, shop_id TEXT NOT NULL, code TEXT NOT NULL, expires_at INTEGER NOT NULL, used INTEGER NOT NULL DEFAULT 0);
      CREATE TABLE IF NOT EXISTS media(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, kind TEXT NOT NULL,
        r2_key TEXT NOT NULL, content_type TEXT NOT NULL, bytes INTEGER NOT NULL, created_at INTEGER NOT NULL
      );
    `);
    // Per-shop rental vehicle (road rules on /p/<slug>). Added Oct 29 2026.
    const cols = this.sql.exec('PRAGMA table_info(shops)').toArray().map(c => c.name);
    if (!cols.includes('vehicle')) this.sql.exec("ALTER TABLE shops ADD COLUMN vehicle TEXT DEFAULT ''");
    // Pickup, return, phone, cart rules. Omitted from the locked teaser. Added Nov 10 2026.
    if (!cols.includes('rental_json')) this.sql.exec("ALTER TABLE shops ADD COLUMN rental_json TEXT DEFAULT ''");
    // Sales mode for dealers (/s/<slug>): settings JSON, off by default.
    if (!cols.includes('sales_json')) this.sql.exec("ALTER TABLE shops ADD COLUMN sales_json TEXT DEFAULT ''");
    // Shop phone for the renter Help button. A rental info card should keep this column name.
    if (!cols.includes('phone')) this.sql.exec("ALTER TABLE shops ADD COLUMN phone TEXT DEFAULT ''");
    // Per-experience nearest-stop start (on by default; existing rows read 1). Added Oct 31 2026.
    const exCols = this.sql.exec('PRAGMA table_info(experiences)').toArray().map(c => c.name);
    if (!exCols.includes('nearest_start')) this.sql.exec('ALTER TABLE experiences ADD COLUMN nearest_start INTEGER NOT NULL DEFAULT 1');
    // Return reminders. Names match the rental info card: return_by HH:MM, range_mi, return lat/lon.
    if (!cols.includes('return_by')) this.sql.exec("ALTER TABLE shops ADD COLUMN return_by TEXT DEFAULT ''");
    if (!cols.includes('range_mi')) this.sql.exec('ALTER TABLE shops ADD COLUMN range_mi REAL DEFAULT 0');
    if (!cols.includes('return_lat')) this.sql.exec('ALTER TABLE shops ADD COLUMN return_lat REAL');
    if (!cols.includes('return_lon')) this.sql.exec('ALTER TABLE shops ADD COLUMN return_lon REAL');
    if (!exCols.includes('template_id')) this.sql.exec('ALTER TABLE experiences ADD COLUMN template_id TEXT');
    const afCols = this.sql.exec('PRAGMA table_info(affiliates)').toArray().map(c => c.name);
    if (!afCols.includes('template_id')) this.sql.exec('ALTER TABLE affiliates ADD COLUMN template_id TEXT');
    const plCols = this.sql.exec('PRAGMA table_info(places)').toArray().map(c => c.name);
    if (!plCols.includes('template_id')) this.sql.exec('ALTER TABLE places ADD COLUMN template_id TEXT');
    if (!cols.includes('page_template_id')) this.sql.exec('ALTER TABLE shops ADD COLUMN page_template_id TEXT');
    // Claim links (t701s3633): 14-day expiry, admin revoke/reissue, which account claimed it.
    const invCols = this.sql.exec('PRAGMA table_info(invites)').toArray().map(c => c.name);
    if (!invCols.includes('expires_at')) this.sql.exec('ALTER TABLE invites ADD COLUMN expires_at INTEGER');
    if (!invCols.includes('revoked_at')) this.sql.exec('ALTER TABLE invites ADD COLUMN revoked_at INTEGER');
    if (!invCols.includes('claimed_email')) this.sql.exec("ALTER TABLE invites ADD COLUMN claimed_email TEXT DEFAULT ''");
    // Rental-day bookings (renter contact + return time). Rows are deleted 30 days after return.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS bookings(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, renter_name TEXT NOT NULL, email TEXT NOT NULL,
        phone TEXT DEFAULT '', return_at INTEGER NOT NULL, tz TEXT NOT NULL, code TEXT NOT NULL,
        welcome_status TEXT DEFAULT 'pending', welcome_at INTEGER, sms_status TEXT DEFAULT 'off',
        created_at INTEGER NOT NULL
      )
    `);
    // Return-time reminders: the shop picks how many minutes before return; each booking with an
    // email gets one "head back soon" email from the Durable Object alarm.
    if (!cols.includes('remind_min')) this.sql.exec('ALTER TABLE shops ADD COLUMN remind_min INTEGER DEFAULT ' + DEFAULT_REMIND_MIN);
    const bkCols = this.sql.exec('PRAGMA table_info(bookings)').toArray().map(c => c.name);
    if (!bkCols.includes('remind_at')) this.sql.exec('ALTER TABLE bookings ADD COLUMN remind_at INTEGER');
    if (!bkCols.includes('remind_status')) this.sql.exec("ALTER TABLE bookings ADD COLUMN remind_status TEXT DEFAULT 'none'");
    if (!bkCols.includes('reminded_at')) this.sql.exec('ALTER TABLE bookings ADD COLUMN reminded_at INTEGER');
    if (!bkCols.includes('link_origin')) this.sql.exec("ALTER TABLE bookings ADD COLUMN link_origin TEXT DEFAULT ''");
    ensureTextingTables(this.sql); // texts and review requests (lib/partner_texting_store.js), additive only
    // Fleet stickers: the cart number a code is printed for. Empty for desk codes.
    const codeCols = this.sql.exec('PRAGMA table_info(codes)').toArray().map(c => c.name);
    if (!codeCols.includes('cart_label')) this.sql.exec("ALTER TABLE codes ADD COLUMN cart_label TEXT DEFAULT ''");
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS places_quota(
        shop_id TEXT NOT NULL, bucket TEXT NOT NULL, count INTEGER NOT NULL,
        PRIMARY KEY (shop_id, bucket)
      )
    `);
    // Seasonal experiences: optional show-from / show-until dates (YYYY-MM-DD).
    const seCols = this.sql.exec('PRAGMA table_info(experiences)').toArray().map(c => c.name);
    if (!seCols.includes('starts_on')) this.sql.exec("ALTER TABLE experiences ADD COLUMN starts_on TEXT DEFAULT ''");
    if (!seCols.includes('ends_on')) this.sql.exec("ALTER TABLE experiences ADD COLUMN ends_on TEXT DEFAULT ''");
    // Off-limits zones a shop draws (areas or road segments). Renters see them; the router avoids them.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS offlimits(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, kind TEXT NOT NULL, name TEXT NOT NULL,
        note TEXT NOT NULL DEFAULT '', points_json TEXT NOT NULL, created_at INTEGER NOT NULL
      )
    `);
    // Rules quiz: the shop turns it on; each pass is kept (code, time, quiz version) as the shop's record.
    const qzCols = this.sql.exec('PRAGMA table_info(shops)').toArray().map(c => c.name);
    if (!qzCols.includes('quiz_on')) this.sql.exec('ALTER TABLE shops ADD COLUMN quiz_on INTEGER DEFAULT 0');
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS quiz_passes(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, code TEXT NOT NULL, questions INTEGER NOT NULL,
        version INTEGER NOT NULL, passed_at INTEGER NOT NULL
      )
    `);
    // One-time backfill (t697s3608): set Mark's Karts owner_email only if it is still empty.
    // Matches both shop id and slug so no other shop is touched. Leaves a filled owner_email alone.
    this.sql.exec(
      "UPDATE shops SET owner_email=? WHERE id=? AND slug=? AND (owner_email IS NULL OR owner_email='')",
      'msearcy22@gmail.com',
      'ff7a9dd8c05912bd',
      'markskarts',
    );
    this.ensureAuth();
    ensureQrTables(this.sql); // QR short links (lib/partner_qr.js), additive tables only
    ensureScanTables(this.sql); // scan dashboard and weekly digest (lib/partner_scans.js), additive tables only
    ensureStickerTables(this.sql); // sticker orders (lib/partner_stickers.js), additive tables only
  }
  ensureAuth() {
    // Email sign-in tokens (SHA-256 only), send rate buckets, shop staff, and the live flag.
    // A shop made from the portal starts with live=0: hidden from public pages until an admin
    // marks it live. Every shop that existed before this column reads as live (default 1).
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS login_tokens(
        token_hash TEXT PRIMARY KEY, email TEXT NOT NULL, purpose TEXT NOT NULL DEFAULT 'login',
        shop_id TEXT DEFAULT '', claim TEXT DEFAULT '', created_at INTEGER NOT NULL,
        expires_at INTEGER NOT NULL, used_at INTEGER
      );
      CREATE TABLE IF NOT EXISTS auth_rate(k TEXT PRIMARY KEY, n INTEGER NOT NULL, exp INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS shop_members(
        shop_id TEXT NOT NULL, email TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'staff',
        invited_by TEXT DEFAULT '', created_at INTEGER NOT NULL, accepted_at INTEGER,
        PRIMARY KEY(shop_id, email)
      )
    `);
    const cols = this.sql.exec('PRAGMA table_info(shops)').toArray().map(r => r.name);
    if (!cols.includes('live')) this.sql.exec('ALTER TABLE shops ADD COLUMN live INTEGER NOT NULL DEFAULT 1');
    // The shop code: one private, no-expiry code the QR link carries. Owners rotate it.
    if (!cols.includes('main_code')) this.sql.exec("ALTER TABLE shops ADD COLUMN main_code TEXT DEFAULT ''");
    const codeCols = this.sql.exec('PRAGMA table_info(codes)').toArray().map(r => r.name);
    if (!codeCols.includes('revoked_at')) this.sql.exec('ALTER TABLE codes ADD COLUMN revoked_at INTEGER');
  }
  /** Shops this email may manage: the ones it owns, then the ones it is staff on. */
  shopsFor(email) {
    if (!email) return [];
    const owned = this.q('SELECT * FROM shops WHERE lower(owner_email)=? AND disabled=0 ORDER BY created_at', email)
      .map(r => ({ ...this.shopRow(r), role: 'owner' }));
    const seen = new Set(owned.map(s => s.id));
    const staff = this.q('SELECT s.* FROM shop_members m JOIN shops s ON s.id=m.shop_id WHERE m.email=? AND s.disabled=0 ORDER BY m.created_at', email)
      .filter(r => !seen.has(r.id)).map(r => ({ ...this.shopRow(r), role: 'staff' }));
    return [...owned, ...staff];
  }
  /** Count one send against a bucket. False when the bucket is already full. */
  takeRate(b, nowS) {
    const cur = this.one('SELECT n FROM auth_rate WHERE k=?', b.k);
    if (cur && Number(cur.n) >= b.limit) return false;
    if (cur) this.sql.exec('UPDATE auth_rate SET n=n+1 WHERE k=?', b.k);
    else this.sql.exec('INSERT INTO auth_rate(k,n,exp) VALUES(?,1,?)', b.k, b.exp);
    if (Math.random() < 0.05) this.sql.exec('DELETE FROM auth_rate WHERE exp<?', nowS);
    return true;
  }
  /** Insert a shop (self-serve, bot, or super-admin). Returns a Response. */
  createShop(body) {
    const nm = cleanShopName(body.name);
    if (nm.error) return J({ error: nm.error }, 400);
    const regionIds = Array.isArray(body.region_ids) ? body.region_ids : [];
    const region_id = String(body.region_id || '').trim();
    if (!region_id) return J({ error: 'Pick a city or region' }, 400);
    if (regionIds.length && !regionIds.includes(region_id)) return J({ error: 'Unknown region: ' + region_id }, 400);
    const check = assertShopSlug(body.slug || slugFromName(nm.value), body.region_slugs || []);
    if (!check.ok) return J({ error: check.error }, 400);
    const logo = cleanLogoUrl(body.logo_url);
    if (logo.error) return J({ error: logo.error }, 400);
    const owner = body.owner_email ? cleanLoginEmail(body.owner_email) : '';
    if (body.owner_email && !owner) return J({ error: 'Valid owner email required' }, 400);
    if (body.self && this.shopsFor(owner).length) return J({ error: 'You already have a shop. Open it from the portal.', code: 'has_shop' }, 409);
    if (body.self && body.ip_hash && !this.takeRate(rateBucket('create', String(body.ip_hash).slice(0, 64), now()), now())) {
      return J({ error: 'Too many new shops from here. Try again in an hour.', code: 'rate' }, 429);
    }
    if (this.one('SELECT id FROM shops WHERE slug=?', check.slug)) {
      let n = 2, alt = '';
      do { alt = (check.slug.slice(0, 44) + '-' + n++); } while (this.one('SELECT id FROM shops WHERE slug=?', alt) && n < 100);
      return J({ error: 'That link name is taken. Try ' + alt + '.', code: 'slug_taken', suggestion: alt }, 409);
    }
    const sid = id();
    this.sql.exec(
      'INSERT INTO shops(id,slug,name,region_id,logo_url,owner_email,live,created_at) VALUES(?,?,?,?,?,?,?,?)',
      sid, check.slug, nm.value, region_id, logo.value, owner, body.live ? 1 : 0, now(),
    );
    return J({ shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', sid)) }, 201);
  }
  ensureReports() {
    // Renter problem reports (cart, what happened, optional note, contact, photo). Kept 90 days.
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS reports(
        id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, code TEXT NOT NULL, cart TEXT DEFAULT '',
        kind TEXT NOT NULL, note TEXT DEFAULT '', contact_name TEXT DEFAULT '', contact_phone TEXT DEFAULT '',
        photo_key TEXT, photo_type TEXT, photo_status TEXT DEFAULT 'none', mail_status TEXT DEFAULT 'pending',
        status TEXT DEFAULT 'open', fixed_at INTEGER, created_at INTEGER NOT NULL
      )
    `);
  }
  offRow(r) {
    let points = [];
    try { points = JSON.parse(r.points_json || '[]'); } catch { points = []; }
    return { id: r.id, kind: r.kind, name: r.name, note: r.note || '', points, created_at: r.created_at };
  }
  offlimits(sid) { return this.q('SELECT * FROM offlimits WHERE shop_id=? ORDER BY created_at', sid).map(r => this.offRow(r)); }
  q(s, ...a) { return this.sql.exec(s, ...a).toArray(); }
  one(s, ...a) { return this.q(s, ...a)[0] || null; }

  /** Point the alarm at the next scheduled reminder, or clear it. */
  async armReminders() {
    const next = this.one("SELECT MIN(remind_at) AS t FROM bookings WHERE remind_status='scheduled'");
    const times = [next && next.t != null ? Number(next.t) : null, nextTextAt(this)].filter(x => x != null);
    if (times.length) await this.ctx.storage.setAlarm(Math.max(Math.min(...times) * 1000, Date.now() + 1000));
    else await this.ctx.storage.deleteAlarm();
  }

  /** Send every due "head back soon" email. Mail off: the row says so and nothing is sent. */
  async alarm() {
    const t = now();
    for (const row of this.q("SELECT * FROM bookings WHERE remind_status='scheduled' AND remind_at<=?", t)) {
      const act = reminderAction(row, t);
      if (act === 'late') {
        this.sql.exec("UPDATE bookings SET remind_status='late' WHERE id=?", row.id);
        continue;
      }
      if (act !== 'send') continue;
      const sh = this.one('SELECT * FROM shops WHERE id=?', row.shop_id);
      if (!sh || !row.email || !row.link_origin) {
        this.sql.exec("UPDATE bookings SET remind_status='none' WHERE id=?", row.id);
        continue;
      }
      const shop = this.shopRow(sh, { rental: true });
      const link = backLink(row.link_origin, sh.slug, row.code);
      const mail = reminderEmail({ shop, booking: row, link, minutes: remindMinutes(sh) });
      // Claim the row first so a retried alarm cannot send twice.
      this.sql.exec("UPDATE bookings SET remind_status='sending' WHERE id=?", row.id);
      const res = await sendMail(this.env, { to: row.email, subject: mail.subject, html: mail.html, text: mail.text, reply_to: shop.owner_email });
      this.sql.exec('UPDATE bookings SET remind_status=?, reminded_at=? WHERE id=?', res.status, now(), row.id);
    }
    await processDueTexts(this); // due texts and review requests
    await this.armReminders();
  }

  takePlacesQuota(sid, kind, nowMs) {
    const allowedKind = kind === 'autocomplete' || kind === 'details' ? kind : '';
    if (!sid || !allowedKind) return { ok: false, retry: 'day' };
    const t = Number(nowMs) || Date.now();
    const { minute, day } = quotaBuckets(t, allowedKind);
    const countOf = (bucket) => {
      const r = this.one('SELECT count FROM places_quota WHERE shop_id=? AND bucket=?', sid, bucket);
      return r ? Number(r.count) || 0 : 0;
    };
    const allowed = quotaAllowed({ minute: countOf(minute), day: countOf(day) }, allowedKind);
    if (!allowed.ok) return { ok: false, retry: allowed.retry };
    const bump = (bucket) => {
      const cur = this.one('SELECT count FROM places_quota WHERE shop_id=? AND bucket=?', sid, bucket);
      if (cur) this.sql.exec('UPDATE places_quota SET count=count+1 WHERE shop_id=? AND bucket=?', sid, bucket);
      else this.sql.exec('INSERT INTO places_quota(shop_id, bucket, count) VALUES(?,?,1)', sid, bucket);
    };
    bump(minute);
    bump(day);
    const dayCut = new Date(t - 2 * 86400000).toISOString().slice(0, 10);
    this.sql.exec("DELETE FROM places_quota WHERE substr(bucket, instr(bucket, ':') + 1, 10) < ?", dayCut);
    return { ok: true };
  }

  shopRow(r, opts) {
    if (!r) return null;
    const row = {
      id: r.id, slug: r.slug, name: r.name, region_id: r.region_id,
      blurb: r.blurb || '', logo_url: r.logo_url || '', color: r.color || '',
      disabled: !!r.disabled, live: r.live == null ? true : !!r.live, created_at: r.created_at,
      vehicle: shopVehicle(r.vehicle),
      return_by: r.return_by || '',
      range_mi: Number(r.range_mi) > 0 ? Number(r.range_mi) : 0,
      return_lat: Number.isFinite(r.return_lat) ? r.return_lat : null,
      return_lon: Number.isFinite(r.return_lon) ? r.return_lon : null,
      phone: r.phone || '',
      page_template_id: r.page_template_id || '',
      remind_min: remindMinutes(r),
    };
    // Public / renter / brand-page answers omit owner_email (Max t630u). Owner, admin, and
    // bot routes keep it, as do internal DO helpers that send mail to the owner.
    if (!(opts && opts.public)) { row.owner_email = r.owner_email || ''; row.main_code = r.main_code || ''; }
    if (opts && opts.rental) row.rental = rentalFromRow(r.rental_json);
    row.quiz_on = !!r.quiz_on;
    if (opts && opts.rental) row.sales = sales.fromRow(r.sales_json);
    return row;
  }
  expRow(r) {
    if (!r) return null;
    let stops = [];
    try { stops = JSON.parse(r.stops_json || '[]'); } catch { stops = []; }
    return { id: r.id, shop_id: r.shop_id, title: r.title, description: r.description || '', stops, nearest_start: nearestStart(r.nearest_start), template_id: r.template_id || '', created_at: r.created_at, updated_at: r.updated_at, starts_on: r.starts_on || '', ends_on: r.ends_on || '' };
  }
  placeRow(r) {
    if (!r) return null;
    return { id: r.id, shop_id: r.shop_id, name: r.name, category: r.category, lat: r.lat, lon: r.lon, note: r.note || '', link: r.link || '', template_id: r.template_id || '', created_at: r.created_at };
  }
  places(sid) { return this.q('SELECT * FROM places WHERE shop_id=? ORDER BY created_at', sid).map(r => this.placeRow(r)); }
  affRow(r) {
    if (!r) return null;
    return { id: r.id, shop_id: r.shop_id, name: r.name, lat: r.lat, lon: r.lon, offer: r.offer || '', coupon: r.coupon || '', template_id: r.template_id || '', created_at: r.created_at };
  }

  /** The unlock answer for a code row; withGrant adds a grant for a later app handoff. */
  unlockAnswer(sh, shop, c, withGrant) {
    const experiences = this.q(
      c.experience_id
        ? 'SELECT * FROM experiences WHERE id=? AND shop_id=?'
        : 'SELECT * FROM experiences WHERE shop_id=? ORDER BY created_at DESC',
      ...(c.experience_id ? [c.experience_id, sh.id] : [sh.id]),
    ).map(r => this.expRow(r)).filter(e => season.maybeInSeason(e, Date.now()));
    const affiliates = this.q('SELECT * FROM affiliates WHERE shop_id=? ORDER BY created_at DESC', sh.id).map(r => this.affRow(r));
    const out = {
      unlocked: true,
      shop: { ...shop, rental: rentalFromRow(sh.rental_json) },
      experiences, affiliates, places: this.places(sh.id), code: c.code,
      offlimits: this.offlimits(sh.id),
      cart: c.cart_label || '',
    };
    // A booked renter's own return time drives the in-app "head back" banner. No contact details.
    const bk = this.one('SELECT return_at, tz FROM bookings WHERE shop_id=? AND code=? AND return_at>=? ORDER BY return_at LIMIT 1', sh.id, c.code, now() - 6 * 3600);
    if (bk) out.booking = { return_at: bk.return_at, tz: bk.tz, remind_min: remindMinutes(sh) };
    if (withGrant) {
      out.grant = randomToken(24);
      this.sql.exec('INSERT INTO grants(grant,shop_id,code,expires_at) VALUES(?,?,?,?)', out.grant, sh.id, c.code, grantExpiry(now(), c.expires_at));
    }
    return out;
  }
  async fetch(req) {
    const u = new URL(req.url);
    const path = u.pathname;
    const method = req.method;
    let body = null;
    if (method === 'POST' || method === 'PATCH' || method === 'PUT') {
      try { body = await req.json(); } catch { body = {}; }
    }
    try {
      // ---- QR short links (lib/partner_qr.js) ----
      if (path.startsWith('/qr/')) return qrStoreRoute(this, path, method, body, u);
      if (path.startsWith('/texting/')) return textingStoreRoute(this, path, method, body);
      if (path.startsWith('/scans/')) return scansStoreRoute(this, path, method, body, u);
      if (path.startsWith('/stickers/')) return stickerStoreRoute(this, path, method, body, u);
      if (path.startsWith('/cartpage/')) return cartpageStoreRoute(this, path, method, body);
      // ---- Email sign-in ----
      if (path === '/auth/magic/issue' && method === 'POST') {
        const email = cleanLoginEmail(body.email);
        if (!email) return J({ error: 'bad email' }, 400);
        const t = now();
        const buckets = [rateBucket('global', 'all', t), rateBucket('email', await sha256Hex('e:' + email), t)];
        if (body.ip_hash) buckets.push(rateBucket('ip', String(body.ip_hash).slice(0, 64), t));
        // Check every bucket before counting any, so a refused send costs nothing.
        for (const b of buckets) {
          const cur = this.one('SELECT n FROM auth_rate WHERE k=?', b.k);
          if (cur && Number(cur.n) >= b.limit) return J({ limited: b.k.split(':')[0] }, 429);
        }
        for (const b of buckets) this.takeRate(b, t);
        const purpose = body.purpose === 'staff' ? 'staff' : 'login';
        const ttl = purpose === 'staff' ? INVITE_TTL_S : MAGIC_TTL_S;
        const token = randomToken(32);
        this.sql.exec(
          'INSERT INTO login_tokens(token_hash,email,purpose,shop_id,claim,created_at,expires_at) VALUES(?,?,?,?,?,?,?)',
          await sha256Hex(token), email, purpose, String(body.shop_id || ''), cleanClaimToken(body.claim), t, t + ttl,
        );
        this.sql.exec('DELETE FROM login_tokens WHERE expires_at<?', t - 86400);
        return J({ token, expires_at: t + ttl });
      }
      if (path === '/auth/magic/consume' && method === 'POST') {
        const raw = String(body.token || '').trim().toLowerCase();
        if (!/^[a-f0-9]{64}$/.test(raw)) return J({ error: LOGIN_ERRORS.invalid, code: 'invalid' }, 404);
        const hashed = await sha256Hex(raw);
        // No await between the check and the used_at stamp: the DO input gate makes it one step.
        const row = this.one('SELECT * FROM login_tokens WHERE token_hash=?', hashed);
        const t = now();
        const problem = magicProblem(row, t);
        if (problem) return J({ error: LOGIN_ERRORS[problem], code: problem }, problem === 'invalid' ? 404 : 410);
        const won = this.q('UPDATE login_tokens SET used_at=? WHERE token_hash=? AND used_at IS NULL RETURNING email', t, hashed);
        if (!won.length) return J({ error: LOGIN_ERRORS.used, code: 'used' }, 410);
        this.sql.exec('UPDATE shop_members SET accepted_at=? WHERE email=? AND accepted_at IS NULL', t, row.email);
        return J({ email: row.email, purpose: row.purpose, shop_id: row.shop_id || '', claim: row.claim || '' });
      }
      if (path === '/members/accept' && method === 'POST') {
        const email = cleanLoginEmail(body.email);
        if (email) this.sql.exec('UPDATE shop_members SET accepted_at=? WHERE email=? AND accepted_at IS NULL', now(), email);
        return J({ ok: true });
      }
      // ---- Self-serve and bot shop creation ----
      if (path === '/shops/create' && method === 'POST') return this.createShop(body || {});
      if (path === '/shops/by-slug' && method === 'GET') {
        const sh = this.one('SELECT * FROM shops WHERE slug=?', normalizeSlug(u.searchParams.get('slug')));
        if (!sh) return J({ error: 'not found' }, 404);
        return J({ shop: this.shopRow(sh) });
      }
      // ---- Staff ----
      const mm = path.match(/^\/shops\/([^/]+)\/members(\/remove)?$/);
      if (mm) {
        const sid = mm[1];
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        const list = () => this.q('SELECT email, role, invited_by, created_at, accepted_at FROM shop_members WHERE shop_id=? ORDER BY created_at', sid)
          .map(r => ({ email: r.email, role: r.role, invited_by: r.invited_by || '', created_at: r.created_at, accepted: !!r.accepted_at }));
        if (!mm[2] && method === 'GET') return J({ owner_email: sh.owner_email || '', members: list() });
        if (!mm[2] && method === 'POST') {
          const email = cleanLoginEmail(body.email);
          if (!email) return J({ error: 'Valid email required' }, 400);
          if (email === String(sh.owner_email || '').toLowerCase()) return J({ error: 'That address already owns this shop' }, 409);
          const have = this.one('SELECT email FROM shop_members WHERE shop_id=? AND email=?', sid, email);
          if (!have && list().length >= MAX_STAFF) return J({ error: 'A shop can have up to ' + MAX_STAFF + ' staff' }, 400);
          if (!have) this.sql.exec("INSERT INTO shop_members(shop_id,email,role,invited_by,created_at) VALUES(?,?,'staff',?,?)", sid, email, cleanLoginEmail(body.invited_by), now());
          return J({ members: list(), added: !have, shop: { id: sh.id, name: sh.name, slug: sh.slug } }, have ? 200 : 201);
        }
        if (mm[2] && method === 'POST') {
          const email = cleanLoginEmail(body.email);
          const gone = this.q('DELETE FROM shop_members WHERE shop_id=? AND email=? RETURNING email', sid, email).length;
          if (!gone) return J({ error: 'not found' }, 404);
          return J({ members: list() });
        }
      }
      if (path === '/shops' && method === 'GET') {
        const all = u.searchParams.get('all') === '1';
        const rows = this.q(all ? 'SELECT * FROM shops ORDER BY created_at DESC' : 'SELECT * FROM shops WHERE disabled=0 ORDER BY created_at DESC');
        return J({ shops: rows.map(r => this.shopRow(r)) });
      }
      if (path === '/shops' && method === 'POST') {
        const name = String(body.name || '').trim();
        const region_id = String(body.region_id || 'sd').trim() || 'sd';
        const regionSlugs = body.region_slugs || [];
        const check = assertShopSlug(body.slug || name, regionSlugs);
        if (!check.ok) return J({ error: check.error }, 400);
        if (!name) return J({ error: 'Display name required' }, 400);
        if (this.one('SELECT id FROM shops WHERE slug=?', check.slug)) return J({ error: 'Slug already taken' }, 409);
        const sid = id();
        this.sql.exec(
          'INSERT INTO shops(id,slug,name,region_id,created_at) VALUES(?,?,?,?,?)',
          sid, check.slug, name, region_id, now(),
        );
        return J({ shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', sid)) }, 201);
      }
      if (path.startsWith('/shops/') && method === 'PATCH') {
        const sid = path.slice('/shops/'.length);
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        const name = body.name != null ? String(body.name).trim() : sh.name;
        const region_id = body.region_id != null ? String(body.region_id).trim() : sh.region_id;
        const blurb = body.blurb != null ? String(body.blurb) : sh.blurb;
        const logo_url = body.logo_url != null ? String(body.logo_url) : sh.logo_url;
        const color = body.color != null ? String(body.color) : sh.color;
        const owner_email = body.owner_email != null ? String(body.owner_email).trim().toLowerCase() : sh.owner_email;
        const disabled = body.disabled != null ? (body.disabled ? 1 : 0) : sh.disabled;
        if (body.vehicle != null && !SHOP_VEHICLES.includes(body.vehicle)) {
          return J({ error: 'vehicle must be one of ' + SHOP_VEHICLES.join(', ') }, 400);
        }
        const vehicle = body.vehicle != null ? body.vehicle : (sh.vehicle || '');
        let rental_json = sh.rental_json || '';
        if (body.rental != null) {
          const c = cleanRental(body.rental);
          if (c.error) return J({ error: c.error }, 400);
          rental_json = JSON.stringify(c.rental);
        }
        let sales_json = sh.sales_json || '';
        if (body.sales != null) {
          const c = sales.clean(body.sales);
          if (c.error) return J({ error: c.error }, 400);
          sales_json = JSON.stringify(c.sales);
        }
        const retBy = cleanReturnBy(body.return_by !== undefined ? body.return_by : null);
        if (retBy.error) return J({ error: retBy.error }, 400);
        const range = cleanRangeMi(body.range_mi !== undefined ? body.range_mi : null);
        if (range.error) return J({ error: range.error }, 400);
        const spotSent = body.return_lat !== undefined || body.return_lon !== undefined;
        const spot = cleanReturnSpot(body.return_lat, body.return_lon, spotSent);
        if (spot.error) return J({ error: spot.error }, 400);
        const return_by = retBy.skip ? (sh.return_by || '') : retBy.value;
        const range_mi = range.skip ? (Number(sh.range_mi) || 0) : range.value;
        const return_lat = spot.skip ? sh.return_lat : spot.lat;
        const return_lon = spot.skip ? sh.return_lon : spot.lon;
        const ph = cleanPhone(body.phone !== undefined ? body.phone : null);
        if (ph.error) return J({ error: ph.error }, 400);
        const phone = ph.skip ? (sh.phone || '') : ph.value;
        const rm = cleanRemindMin(body.remind_min);
        if (rm.error) return J({ error: rm.error }, 400);
        if (!rm.skip) {
          this.sql.exec('UPDATE shops SET remind_min=? WHERE id=?', rm.value, sid);
          this.sql.exec("UPDATE bookings SET remind_at=return_at-? WHERE shop_id=? AND remind_status='scheduled'", rm.value * 60, sid);
          moveReminderTexts(this, sid, rm.value);
          await this.armReminders();
        }
        this.sql.exec(
          'UPDATE shops SET name=?, region_id=?, blurb=?, logo_url=?, color=?, owner_email=?, disabled=?, vehicle=?, rental_json=?, return_by=?, range_mi=?, return_lat=?, return_lon=?, phone=? WHERE id=?',
          name, region_id, blurb, logo_url, color, owner_email, disabled, vehicle, rental_json, return_by, range_mi, return_lat, return_lon, phone, sid,
        );
        if (body.live !== undefined) this.sql.exec('UPDATE shops SET live=? WHERE id=?', body.live === true || body.live === 1 || body.live === '1' ? 1 : 0, sid);
        if (body.quiz_on !== undefined) this.sql.exec('UPDATE shops SET quiz_on=? WHERE id=?', body.quiz_on === true || body.quiz_on === 1 || body.quiz_on === '1' ? 1 : 0, sid);
        if (sales_json !== (sh.sales_json || '')) this.sql.exec('UPDATE shops SET sales_json=? WHERE id=?', sales_json, sid);
        let pushed = 0;
        if (body.push_page && sh.page_template_id) {
          const fields = brandFields({ blurb, logo_url, color, vehicle });
          const allow = Array.isArray(body.push_shop_ids) ? body.push_shop_ids : null;
          for (const sib of this.q('SELECT id FROM shops WHERE page_template_id=? AND id<>?', sh.page_template_id, sid)) {
            if (allow && !allow.includes(sib.id)) continue;
            this.sql.exec('UPDATE shops SET blurb=?, logo_url=?, color=?, vehicle=? WHERE id=?', fields.blurb, fields.logo_url, fields.color, fields.vehicle, sib.id);
            pushed++;
          }
        }
        return J({ shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', sid), { rental: true }), pushed });
      }
      // Claim links (t701s3633). Making a link revokes the shop's open links, so a reissue
      // turns the old one off. Only the SHA-256 of the token is stored.
      if (path.match(/^\/shops\/[^/]+\/invite$/) && method === 'POST') {
        const sid = path.split('/')[2];
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        if (sh.owner_email) return J({ error: CLAIM_MESSAGES.owned, code: 'owned' }, 409);
        const note = String(body.email || '').trim().toLowerCase().slice(0, 200);
        const token = randomToken(24);
        const t = now();
        const revoked = this.q('UPDATE invites SET revoked_at=? WHERE shop_id=? AND used_at IS NULL AND revoked_at IS NULL RETURNING token', t, sid).length;
        this.sql.exec('INSERT INTO invites(token,shop_id,email,created_at,expires_at) VALUES(?,?,?,?,?)', await sha256Hex(token), sid, note, t, t + CLAIM_TTL_S);
        // path works with the Worker alone (no portal page change needed); portal_path is the
        // portal page form, which also works once the portal page with claim support is live.
        return J({ invite_token: token, shop_id: sid, expires_at: t + CLAIM_TTL_S, revoked_previous: revoked, path: `/api/partner/claim/${token}`, portal_path: `/partner?invite=${token}` }, 201);
      }
      if (path.match(/^\/shops\/[^/]+\/invite\/revoke$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const revoked = this.q('UPDATE invites SET revoked_at=? WHERE shop_id=? AND used_at IS NULL AND revoked_at IS NULL RETURNING token', now(), sid).length;
        return J({ ok: true, shop_id: sid, revoked });
      }
      if (path.match(/^\/shops\/[^/]+\/owner$/) && method === 'GET') {
        const sid = path.split('/')[2];
        const sh = this.shopRow(this.one('SELECT * FROM shops WHERE id=?', sid));
        if (!sh) return J({ error: 'not found' }, 404);
        const t = now();
        const open = this.q('SELECT created_at, expires_at FROM invites WHERE shop_id=? AND used_at IS NULL AND revoked_at IS NULL ORDER BY created_at DESC', sid)
          .filter(r => (Number(r.expires_at) || Number(r.created_at) + CLAIM_TTL_S) > t);
        return J({ shop: { id: sh.id, slug: sh.slug, name: sh.name, region_id: sh.region_id, logo_url: sh.logo_url, owner_email: sh.owner_email, disabled: sh.disabled, live: sh.live, main_code: sh.main_code }, open_claim_links: open.length });
      }
      if (path.match(/^\/shops\/[^/]+\/owner$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const email = String(body.email || '').trim().toLowerCase();
        if (email && (!email.includes('@') || email.length > 200 || /\s/.test(email))) return J({ error: 'Valid email required (or empty to clear)' }, 400);
        this.sql.exec('UPDATE shops SET owner_email=? WHERE id=?', email, sid);
        const sh = this.one('SELECT id, slug, name, owner_email FROM shops WHERE id=?', sid);
        return J({ shop: { id: sh.id, slug: sh.slug, name: sh.name, owner_email: sh.owner_email || '' } });
      }
      if (path.startsWith('/invite/') && method === 'GET') {
        const token = cleanClaimToken(path.slice('/invite/'.length));
        const inv = token ? this.one('SELECT * FROM invites WHERE token IN (?,?)', await sha256Hex(token), token) : null;
        const sh = inv && this.one('SELECT * FROM shops WHERE id=?', inv.shop_id);
        const problem = claimProblem(inv, sh, now());
        if (problem) return J({ error: CLAIM_MESSAGES[problem], code: problem }, problem === 'invalid' ? 404 : 410);
        return J({ invite: { valid: true, expires_at: Number(inv.expires_at) || inv.created_at + CLAIM_TTL_S, shop: this.shopRow(sh, { public: true }) } });
      }
      if (path.startsWith('/invite/') && method === 'POST') {
        // Everything after the hash runs without an await, so the DO's input gate makes the
        // check, the used_at stamp and the owner write one atomic step: one link, one owner.
        const token = cleanClaimToken(path.slice('/invite/'.length));
        const hashed = token ? await sha256Hex(token) : '';
        const email = String(body.email || '').trim().toLowerCase();
        if (!email || !email.includes('@')) return J({ error: 'sign in first' }, 401);
        const inv = token ? this.one('SELECT * FROM invites WHERE token IN (?,?)', hashed, token) : null;
        const sh = inv && this.one('SELECT * FROM shops WHERE id=?', inv.shop_id);
        const problem = claimProblem(inv, sh, now());
        if (problem) return J({ error: CLAIM_MESSAGES[problem], code: problem }, problem === 'invalid' ? 404 : problem === 'owned' ? 409 : 410);
        const t = now();
        const won = this.q('UPDATE invites SET used_at=?, claimed_email=? WHERE token=? AND used_at IS NULL AND revoked_at IS NULL RETURNING token', t, email, inv.token);
        if (!won.length) return J({ error: CLAIM_MESSAGES.used, code: 'used' }, 410);
        const set = this.q("UPDATE shops SET owner_email=? WHERE id=? AND (owner_email IS NULL OR owner_email='') RETURNING id", email, inv.shop_id);
        if (!set.length) return J({ error: CLAIM_MESSAGES.owned, code: 'owned' }, 409);
        this.sql.exec('UPDATE invites SET revoked_at=? WHERE shop_id=? AND used_at IS NULL AND revoked_at IS NULL', t, inv.shop_id);
        return J({ shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', inv.shop_id)) });
      }
      if (path === '/shop-by-owner' && method === 'GET') {
        const email = (u.searchParams.get('email') || '').toLowerCase();
        return J({ shop: this.shopsFor(email)[0] || null });
      }
      if (path === '/shops-by-owner' && method === 'GET') {
        const email = (u.searchParams.get('email') || '').toLowerCase();
        return J({ shops: this.shopsFor(email) });
      }
      if (path.startsWith('/shops/') && path.endsWith('/bundle') && method === 'GET') {
        const sid = path.split('/')[2];
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        return J({
          shop: this.shopRow(sh, { rental: true }),
          experiences: this.q('SELECT * FROM experiences WHERE shop_id=? ORDER BY created_at DESC', sid).map(r => this.expRow(r)),
          affiliates: this.q('SELECT * FROM affiliates WHERE shop_id=? ORDER BY created_at DESC', sid).map(r => this.affRow(r)),
          places: this.places(sid),
          offlimits: this.offlimits(sid),
          codes: this.q('SELECT code,shop_id,experience_id,multi_use,max_uses,uses,expires_at,created_at,cart_label,revoked_at FROM codes WHERE shop_id=? ORDER BY created_at DESC', sid),
        });
      }
      // Experiences
      if (path.match(/^\/shops\/[^/]+\/experiences$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const title = String(body.title || '').trim();
        if (!title) return J({ error: 'Title required' }, 400);
        const stops = cleanStops(Array.isArray(body.stops) ? body.stops.map(withPark) : []);
        const sea = season.clean(body);
        if (sea.error) return J({ error: sea.error }, 400);
        const eid = id();
        const t = now();
        this.sql.exec(
          'INSERT INTO experiences(id,shop_id,title,description,stops_json,nearest_start,template_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
          eid, sid, title, String(body.description || ''), JSON.stringify(stops), nearestStart(body.nearest_start) ? 1 : 0, body.template_id || null, t, t,
        );
        if (!sea.skip) this.sql.exec('UPDATE experiences SET starts_on=?, ends_on=? WHERE id=?', sea.starts_on, sea.ends_on, eid);
        return J({ experience: this.expRow(this.one('SELECT * FROM experiences WHERE id=?', eid)) }, 201);
      }
      if (path.match(/^\/experiences\/[^/]+$/) && method === 'PATCH') {
        const eid = path.split('/')[2];
        const ex = this.one('SELECT * FROM experiences WHERE id=?', eid);
        if (!ex) return J({ error: 'not found' }, 404);
        const title = body.title != null ? String(body.title).trim() : ex.title;
        const description = body.description != null ? String(body.description) : ex.description;
        const stops = body.stops != null ? JSON.stringify(cleanStops(Array.isArray(body.stops) ? body.stops.map(withPark) : [])) : ex.stops_json;
        const ns = body.nearest_start != null ? (nearestStart(body.nearest_start) ? 1 : 0) : (nearestStart(ex.nearest_start) ? 1 : 0);
        const sea = season.clean(body);
        if (sea.error) return J({ error: sea.error }, 400);
        this.sql.exec('UPDATE experiences SET title=?, description=?, stops_json=?, nearest_start=?, updated_at=? WHERE id=?', title, description, stops, ns, now(), eid);
        if (!sea.skip) this.sql.exec('UPDATE experiences SET starts_on=?, ends_on=? WHERE id=?', sea.starts_on, sea.ends_on, eid);
        let pushed = 0;
        if (body.push && ex.template_id) {
          const saved = this.one('SELECT * FROM experiences WHERE id=?', eid);
          const srcShop = this.one('SELECT * FROM shops WHERE id=?', saved.shop_id);
          const allow = Array.isArray(body.push_shop_ids) ? body.push_shop_ids : null;
          let srcStops = [];
          try { srcStops = JSON.parse(saved.stops_json || '[]'); } catch { srcStops = []; }
          for (const sib of this.q('SELECT * FROM experiences WHERE template_id=? AND id<>?', ex.template_id, eid)) {
            if (allow && !allow.includes(sib.shop_id)) continue;
            const destShop = this.one('SELECT * FROM shops WHERE id=?', sib.shop_id);
            let destStops = [];
            try { destStops = JSON.parse(sib.stops_json || '[]'); } catch { destStops = []; }
            const next = pushStops(srcStops, destStops, sameTown(srcShop, destShop));
            this.sql.exec(
              'UPDATE experiences SET title=?, description=?, stops_json=?, nearest_start=?, updated_at=? WHERE id=?',
              saved.title, saved.description, JSON.stringify(next), saved.nearest_start, now(), sib.id,
            );
            pushed++;
          }
        }
        return J({ experience: this.expRow(this.one('SELECT * FROM experiences WHERE id=?', eid)), pushed });
      }
      // Off-limits zones
      if (path.match(/^\/shops\/[^/]+\/offlimits$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const c = offlimits.clean(body);
        if (c.error) return J({ error: c.error }, 400);
        if (this.one('SELECT COUNT(*) n FROM offlimits WHERE shop_id=?', sid).n >= offlimits.MAX_ZONES) return J({ error: 'Up to ' + offlimits.MAX_ZONES + ' off-limits zones per shop' }, 400);
        const oid = id();
        this.sql.exec('INSERT INTO offlimits(id,shop_id,kind,name,note,points_json,created_at) VALUES(?,?,?,?,?,?,?)', oid, sid, c.zone.kind, c.zone.name, c.zone.note, JSON.stringify(c.zone.points), now());
        return J({ zone: this.offRow(this.one('SELECT * FROM offlimits WHERE id=?', oid)) }, 201);
      }
      if (path.match(/^\/offlimits\/[^/]+$/) && method === 'PATCH') {
        const oid = path.split('/')[2];
        const cur = this.one('SELECT * FROM offlimits WHERE id=?', oid);
        if (!cur) return J({ error: 'not found' }, 404);
        const was = this.offRow(cur);
        const c = offlimits.clean({ kind: was.kind, name: body.name ?? was.name, note: body.note ?? was.note, points: body.points ?? was.points });
        if (c.error) return J({ error: c.error }, 400);
        this.sql.exec('UPDATE offlimits SET name=?, note=?, points_json=? WHERE id=?', c.zone.name, c.zone.note, JSON.stringify(c.zone.points), oid);
        return J({ zone: this.offRow(this.one('SELECT * FROM offlimits WHERE id=?', oid)) });
      }
      if (path.match(/^\/offlimits\/[^/]+$/) && method === 'DELETE') {
        this.sql.exec('DELETE FROM offlimits WHERE id=?', path.split('/')[2]);
        return J({ ok: true });
      }
      if (path.match(/^\/(experiences|affiliates|places|offlimits|bookings|reports)\/[^/]+\/owner$/) && method === 'GET') {
        const [, tbl, rid] = path.split('/');
        const table = { experiences: 'experiences', affiliates: 'affiliates', places: 'places', offlimits: 'offlimits', bookings: 'bookings', reports: 'reports' }[tbl];
        const r = this.one(`SELECT shop_id FROM ${table} WHERE id=?`, rid);
        return J({ shop_id: r ? r.shop_id : null });
      }
      if (path.match(/^\/experiences\/[^/]+$/) && method === 'DELETE') {
        const eid = path.split('/')[2];
        this.sql.exec('DELETE FROM experiences WHERE id=?', eid);
        return J({ ok: true });
      }
      // Affiliates
      if (path.match(/^\/shops\/[^/]+\/affiliates$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const name = String(body.name || '').trim();
        const lat = +body.lat, lon = +body.lon;
        if (!name || !Number.isFinite(lat) || !Number.isFinite(lon)) return J({ error: 'Name and lat/lon required' }, 400);
        const coupon = body.generate_coupon ? couponCode('OFFER') : String(body.coupon || '');
        const aid = id();
        this.sql.exec(
          'INSERT INTO affiliates(id,shop_id,name,lat,lon,offer,coupon,created_at) VALUES(?,?,?,?,?,?,?,?)',
          aid, sid, name, lat, lon, String(body.offer || ''), coupon, now(),
        );
        return J({ affiliate: this.affRow(this.one('SELECT * FROM affiliates WHERE id=?', aid)) }, 201);
      }
      if (path.match(/^\/affiliates\/[^/]+$/) && method === 'PATCH') {
        const aid = path.split('/')[2];
        const af = this.one('SELECT * FROM affiliates WHERE id=?', aid);
        if (!af) return J({ error: 'not found' }, 404);
        let coupon = body.coupon != null ? String(body.coupon) : af.coupon;
        if (body.generate_coupon) coupon = couponCode('OFFER');
        this.sql.exec(
          'UPDATE affiliates SET name=?, lat=?, lon=?, offer=?, coupon=? WHERE id=?',
          body.name != null ? String(body.name).trim() : af.name,
          body.lat != null ? +body.lat : af.lat,
          body.lon != null ? +body.lon : af.lon,
          body.offer != null ? String(body.offer) : af.offer,
          coupon, aid,
        );
        return J({ affiliate: this.affRow(this.one('SELECT * FROM affiliates WHERE id=?', aid)) });
      }
      if (path.match(/^\/affiliates\/[^/]+$/) && method === 'DELETE') {
        this.sql.exec('DELETE FROM affiliates WHERE id=?', path.split('/')[2]);
        return J({ ok: true });
      }
      // Places of interest (no offer / coupon)
      if (path.match(/^\/shops\/[^/]+\/places$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const c = cleanPlace(body);
        if (c.error) return J({ error: c.error }, 400);
        const p = c.place, pid = id();
        this.sql.exec('INSERT INTO places(id,shop_id,name,category,lat,lon,note,link,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
          pid, sid, p.name, p.category, p.lat, p.lon, p.note, p.link, now());
        return J({ place: this.placeRow(this.one('SELECT * FROM places WHERE id=?', pid)) }, 201);
      }
      if (path.match(/^\/places\/[^/]+$/) && method === 'PATCH') {
        const pid = path.split('/')[2];
        const cur = this.one('SELECT * FROM places WHERE id=?', pid);
        if (!cur) return J({ error: 'not found' }, 404);
        const c = cleanPlace(body, true);
        if (c.error) return J({ error: c.error }, 400);
        const p = { ...this.placeRow(cur), ...c.place };
        this.sql.exec('UPDATE places SET name=?, category=?, lat=?, lon=?, note=?, link=? WHERE id=?', p.name, p.category, p.lat, p.lon, p.note, p.link, pid);
        return J({ place: this.placeRow(this.one('SELECT * FROM places WHERE id=?', pid)) });
      }
      if (path.match(/^\/places\/[^/]+$/) && method === 'DELETE') {
        this.sql.exec('DELETE FROM places WHERE id=?', path.split('/')[2]);
        return J({ ok: true });
      }
      // Copy one experience, or the whole page, to another shop this partner owns.
      const copyEx = path.match(/^\/shops\/([^/]+)\/copy-experience$/);
      if (copyEx && method === 'POST') {
        const sid = copyEx[1];
        const srcShop = this.one('SELECT * FROM shops WHERE id=?', sid);
        const ex = this.one('SELECT * FROM experiences WHERE id=? AND shop_id=?', String(body.experience_id || ''), sid);
        const dest = this.one('SELECT * FROM shops WHERE id=? AND disabled=0', String(body.dest_shop_id || ''));
        if (!srcShop || !ex || !dest) return J({ error: 'not found' }, 404);
        if (dest.id === sid) return J({ error: 'Pick a different location' }, 400);
        const keep = sameTown(srcShop, dest);
        const sync = !!body.sync;
        const tid = sync ? (ex.template_id || randomToken(8)) : null;
        if (tid && !ex.template_id) this.sql.exec('UPDATE experiences SET template_id=? WHERE id=?', tid, ex.id);
        const payload = experiencePayload(this.expRow(this.one('SELECT * FROM experiences WHERE id=?', ex.id)), { keepPins: keep, templateId: tid });
        if (!payload.title) return J({ error: 'Title required' }, 400);
        const eid = id();
        const t = now();
        this.sql.exec(
          'INSERT INTO experiences(id,shop_id,title,description,stops_json,nearest_start,template_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
          eid, dest.id, payload.title, payload.description, JSON.stringify(payload.stops), payload.nearest_start ? 1 : 0, tid, t, t,
        );
        return J({ experience: this.expRow(this.one('SELECT * FROM experiences WHERE id=?', eid)), keep_pins: keep, synced: !!tid }, 201);
      }
      const copyPage = path.match(/^\/shops\/([^/]+)\/copy-page$/);
      if (copyPage && method === 'POST') {
        const sid = copyPage[1];
        const srcShop = this.one('SELECT * FROM shops WHERE id=?', sid);
        const dest = this.one('SELECT * FROM shops WHERE id=? AND disabled=0', String(body.dest_shop_id || ''));
        if (!srcShop || !dest) return J({ error: 'not found' }, 404);
        if (dest.id === sid) return J({ error: 'Pick a different location' }, 400);
        const keep = sameTown(srcShop, dest);
        const sync = !!body.sync;
        const pageId = sync ? (srcShop.page_template_id || randomToken(8)) : (dest.page_template_id || null);
        const brand = brandFields(this.shopRow(srcShop));
        if (sync && !srcShop.page_template_id) this.sql.exec('UPDATE shops SET page_template_id=? WHERE id=?', pageId, sid);
        this.sql.exec('UPDATE shops SET blurb=?, logo_url=?, color=?, vehicle=?, page_template_id=? WHERE id=?',
          brand.blurb, brand.logo_url, brand.color, brand.vehicle, sync ? pageId : dest.page_template_id, dest.id);
        const copied = { experiences: 0, affiliates: 0, places: 0 };
        for (const ex of this.q('SELECT * FROM experiences WHERE shop_id=? ORDER BY created_at', sid)) {
          const tid = sync ? (ex.template_id || randomToken(8)) : null;
          if (tid && !ex.template_id) this.sql.exec('UPDATE experiences SET template_id=? WHERE id=?', tid, ex.id);
          const payload = experiencePayload(this.expRow(this.one('SELECT * FROM experiences WHERE id=?', ex.id)), { keepPins: keep, templateId: tid });
          const eid = id();
          const t = now();
          this.sql.exec(
            'INSERT INTO experiences(id,shop_id,title,description,stops_json,nearest_start,template_id,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?,?)',
            eid, dest.id, payload.title, payload.description, JSON.stringify(payload.stops), payload.nearest_start ? 1 : 0, tid, t, t,
          );
          copied.experiences++;
        }
        if (keep) {
          for (const af of this.q('SELECT * FROM affiliates WHERE shop_id=? ORDER BY created_at', sid)) {
            const tid = sync ? (af.template_id || randomToken(8)) : null;
            if (tid && !af.template_id) this.sql.exec('UPDATE affiliates SET template_id=? WHERE id=?', tid, af.id);
            const aid = id();
            this.sql.exec(
              'INSERT INTO affiliates(id,shop_id,name,lat,lon,offer,coupon,template_id,created_at) VALUES(?,?,?,?,?,?,?,?,?)',
              aid, dest.id, af.name, af.lat, af.lon, af.offer || '', af.coupon || '', tid, now(),
            );
            copied.affiliates++;
          }
          for (const p of this.q('SELECT * FROM places WHERE shop_id=? ORDER BY created_at', sid)) {
            const tid = sync ? (p.template_id || randomToken(8)) : null;
            if (tid && !p.template_id) this.sql.exec('UPDATE places SET template_id=? WHERE id=?', tid, p.id);
            const pid = id();
            this.sql.exec(
              'INSERT INTO places(id,shop_id,name,category,lat,lon,note,link,template_id,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)',
              pid, dest.id, p.name, p.category, p.lat, p.lon, p.note || '', p.link || '', tid, now(),
            );
            copied.places++;
          }
        }
        return J({
          shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', dest.id)),
          keep_pins: keep, synced: sync, copied,
        }, 201);
      }
      if (path.match(/^\/shops\/[^/]+\/places-quota$/) && method === 'POST') {
        const sid = path.split('/')[2];
        return J(this.takePlacesQuota(sid, body && body.kind, body && body.now));
      }
      // Photos (bytes live in R2; this row is the lookup).
      if (path.match(/^\/shops\/[^/]+\/media-room$/) && method === 'GET') {
        const sid = path.split('/')[2];
        const n = this.one('SELECT COUNT(*) n FROM media WHERE shop_id=?', sid);
        const count = n ? n.n : 0;
        if (count >= MEDIA_MAX_COUNT) return J({ ok: false, error: 'This shop has ' + MEDIA_MAX_COUNT + ' photos. Remove one before adding another.' }, 400);
        return J({ ok: true, count });
      }
      if (path.match(/^\/shops\/[^/]+\/media$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const n = this.one('SELECT COUNT(*) n FROM media WHERE shop_id=?', sid);
        if ((n ? n.n : 0) >= MEDIA_MAX_COUNT) return J({ error: 'This shop has ' + MEDIA_MAX_COUNT + ' photos. Remove one before adding another.' }, 400);
        const key = String(body.r2_key || '');
        this.sql.exec(
          'INSERT INTO media(id,shop_id,kind,r2_key,content_type,bytes,created_at) VALUES(?,?,?,?,?,?,?)',
          String(body.id || ''), sid, String(body.kind || ''), key, String(body.content_type || ''), +body.bytes || 0, now(),
        );
        return J({ ok: true }, 201);
      }
      if (path.match(/^\/media\/[^/]+$/) && method === 'GET') {
        const mid = path.split('/')[2];
        const row = this.one(
          'SELECT m.r2_key, m.content_type FROM media m JOIN shops s ON s.id = m.shop_id WHERE m.id=? AND s.disabled=0',
          mid,
        );
        if (!row) return J({ error: 'not found' }, 404);
        return J({ r2_key: row.r2_key, content_type: row.content_type });
      }
      // Shop code (rotate). Old code: 'keep' working (default), 'week' (stops in 7 days) or 'now'.
      if (path.match(/^\/shops\/[^/]+\/main-code$/) && method === 'POST') {
        const sid = path.split('/')[2];
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        const retire = ['keep', 'week', 'now'].includes(body.retire) ? body.retire : 'keep';
        let code = String(body.code || '').replace(/\s+/g, '').toUpperCase();
        if (code) {
          if (!/^[A-Z0-9]{4,12}$/.test(code)) return J({ error: 'Use 4 to 12 letters or numbers for the code' }, 400);
          if (this.one('SELECT code FROM codes WHERE code=?', code)) return J({ error: 'That code is taken. Pick another.' }, 409);
        } else {
          do { code = randomCode(5); } while (this.one('SELECT code FROM codes WHERE code=?', code));
        }
        const t = now();
        const old = sh.main_code && this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', sh.main_code, sid);
        this.sql.exec(
          "INSERT INTO codes(code,shop_id,experience_id,multi_use,max_uses,uses,expires_at,created_at,cart_label) VALUES(?,?,NULL,1,0,0,NULL,?,'')",
          code, sid, t,
        );
        this.sql.exec('UPDATE shops SET main_code=? WHERE id=?', code, sid);
        let old_code = null;
        if (old) {
          if (retire === 'now') this.sql.exec('UPDATE codes SET expires_at=?, revoked_at=? WHERE code=?', t - 1, t, old.code);
          if (retire === 'week') this.sql.exec('UPDATE codes SET expires_at=? WHERE code=? AND (expires_at IS NULL OR expires_at>?)', t + 7 * 86400, old.code, t + 7 * 86400);
          const o = this.one('SELECT code, expires_at, revoked_at FROM codes WHERE code=?', old.code);
          old_code = { code: o.code, expires_at: o.expires_at, off: !!o.revoked_at };
        }
        return J({ code, path: '/p/' + sh.slug + '/go?code=' + code, retire, old_code }, 201);
      }
      // Turn a code off now. Expired codes already fail every unlock path, so off = expired now.
      const off = path.match(/^\/shops\/([^/]+)\/codes\/([A-Za-z0-9-]+)\/off$/);
      if (off && method === 'POST') {
        const t = now();
        const done = this.q('UPDATE codes SET expires_at=?, revoked_at=? WHERE shop_id=? AND code=? RETURNING code', t - 1, t, off[1], off[2].toUpperCase()).length;
        if (!done) return J({ error: 'not found' }, 404);
        this.sql.exec("UPDATE shops SET main_code='' WHERE id=? AND main_code=?", off[1], off[2].toUpperCase());
        return J({ ok: true, code: off[2].toUpperCase() });
      }
      // Codes
      if (path.match(/^\/shops\/[^/]+\/codes$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        let code = String(body.code || '').trim().toUpperCase() || randomCode(4);
        if (this.one('SELECT code FROM codes WHERE code=?', code)) code = randomCode(5);
        const multi = body.multi_use === false ? 0 : 1;
        const max_uses = +body.max_uses || 0;
        const exp = codeExpiry(body, now());
        if (exp.error) return J({ error: exp.error }, 400);
        const expires_at = exp.expires_at;
        this.sql.exec(
          'INSERT INTO codes(code,shop_id,experience_id,multi_use,max_uses,uses,expires_at,created_at,cart_label) VALUES(?,?,?,?,?,0,?,?,?)',
          code, sid, body.experience_id || null, multi, max_uses, expires_at, now(), cleanCartLabel(body.cart_label),
        );
        return J({ code: this.one('SELECT * FROM codes WHERE code=?', code) }, 201);
      }
      // Bookings: a renter's name, email, optional phone, and return time. The code is the shop's
      // pick, or a new multi-use code that lasts until a day after the return time.
      if (path.match(/^\/shops\/[^/]+\/bookings$/) && method === 'POST') {
        const sid = path.split('/')[2];
        const sh = this.one('SELECT * FROM shops WHERE id=?', sid);
        if (!sh) return J({ error: 'not found' }, 404);
        const c = cleanBooking(body, now());
        if (c.error) return J({ error: c.error }, 400);
        const bk = c.booking;
        let code = bk.code;
        if (code) {
          const row = this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', code, sid);
          if (!row || (row.expires_at && row.expires_at < now())) return J({ error: 'That access code is not active' }, 400);
        } else {
          code = randomCode(4);
          while (this.one('SELECT code FROM codes WHERE code=?', code)) code = randomCode(5);
          this.sql.exec(
            'INSERT INTO codes(code,shop_id,experience_id,multi_use,max_uses,uses,expires_at,created_at) VALUES(?,?,NULL,1,0,0,?,?)',
            code, sid, bk.return_at + 86400, now(),
          );
        }
        const bid = id();
        this.sql.exec(
          'INSERT INTO bookings(id,shop_id,renter_name,email,phone,return_at,tz,code,welcome_status,sms_status,created_at,remind_at,remind_status,link_origin) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
          bid, sid, bk.renter_name, bk.email, bk.phone, bk.return_at, bk.tz, code, 'pending', bk.phone ? 'pending' : 'none', now(),
          remindAt(bk.return_at, remindMinutes(sh)), bk.email ? 'scheduled' : 'none', String((body && body.link_origin) || ''),
        );
        const consent = bk.phone && body && (body.sms_consent === true || body.sms_consent === 'true' || body.sms_consent === 1 || body.sms_consent === '1');
        if (consent) this.sql.exec('UPDATE bookings SET sms_consent=1, sms_consent_at=? WHERE id=?', now(), bid);
        enqueueBookingTexts(this, bid);
        await this.armReminders();
        this.sql.exec('DELETE FROM bookings WHERE return_at<?', now() - BOOKING_KEEP_DAYS * 86400);
        return J({ booking: bookingRow(this.one('SELECT * FROM bookings WHERE id=?', bid)), shop: this.shopRow(sh, { rental: true }) }, 201);
      }
      if (path.match(/^\/shops\/[^/]+\/bookings$/) && method === 'GET') {
        const sid = path.split('/')[2];
        const rows = this.q('SELECT * FROM bookings WHERE shop_id=? AND return_at>=? ORDER BY return_at', sid, now() - 2 * 86400);
        return J({ bookings: rows.map(bookingRow) });
      }
      if (path.match(/^\/bookings\/[^/]+$/) && method === 'GET') {
        const r = this.one('SELECT * FROM bookings WHERE id=?', path.split('/')[2]);
        if (!r) return J({ error: 'not found' }, 404);
        return J({ booking: bookingRow(r), shop: this.shopRow(this.one('SELECT * FROM shops WHERE id=?', r.shop_id), { rental: true }) });
      }
      if (path.match(/^\/bookings\/[^/]+\/status$/) && method === 'POST') {
        const bid = path.split('/')[2];
        const ok = ['sent', 'off', 'failed', 'pending', 'none'];
        const w = ok.includes(body.welcome) ? body.welcome : null;
        const t = ok.includes(body.sms) ? body.sms : null;
        if (w) this.sql.exec('UPDATE bookings SET welcome_status=?, welcome_at=? WHERE id=?', w, w === 'sent' ? now() : null, bid);
        if (t) this.sql.exec('UPDATE bookings SET sms_status=? WHERE id=?', t, bid);
        return J({ booking: bookingRow(this.one('SELECT * FROM bookings WHERE id=?', bid)) });
      }
      if (path.match(/^\/bookings\/[^/]+$/) && method === 'DELETE') {
        cancelBookingTexts(this, path.split('/')[2]);
        this.sql.exec('DELETE FROM bookings WHERE id=?', path.split('/')[2]);
        await this.armReminders();
        return J({ ok: true });
      }
      // Problem reports. The renter's code must be live for the shop; at most 5 a code a day.
      if (path.match(/^\/public\/[^/]+\/report-check$/) && method === 'POST') {
        const sh = this.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', normalizeSlug(path.split('/')[2]));
        if (!sh) return J({ error: 'not found' }, 404);
        const code = String((body && body.code) || '').replace(/\s+/g, '').toUpperCase();
        const c = code && this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', code, sh.id);
        if (!c || (c.expires_at && c.expires_at < now())) return J({ error: 'Your access code is not active' }, 403);
        const n = this.one('SELECT COUNT(*) AS n FROM reports WHERE shop_id=? AND code=? AND created_at>?', sh.id, code, now() - 86400).n;
        if (n >= REPORTS_PER_CODE_DAY) return J({ error: 'This code has sent ' + REPORTS_PER_CODE_DAY + ' reports today. Call the shop.' }, 429);
        return J({ shop_id: sh.id, code, shop: this.shopRow(sh, { rental: true }) });
      }
      if (path.match(/^\/shops\/[^/]+\/reports$/) && method === 'POST') {
        const sid = path.split('/')[2];
        const r = body || {};
        const c = cleanReport(r);
        if (c.error) return J({ error: c.error }, 400);
        const rid = String(r.id || id());
        this.sql.exec(
          'INSERT INTO reports(id,shop_id,code,cart,kind,note,contact_name,contact_phone,photo_key,photo_type,photo_status,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',
          rid, sid, String(r.code || ''), c.report.cart, c.report.kind, c.report.note, c.report.contact_name, c.report.contact_phone,
          r.photo_key || null, r.photo_type || null, ['saved', 'failed', 'off'].includes(r.photo_status) ? r.photo_status : 'none', now(),
        );
        this.sql.exec('DELETE FROM reports WHERE created_at<?', now() - REPORT_KEEP_DAYS * 86400);
        return J({ report: reportRow(this.one('SELECT * FROM reports WHERE id=?', rid)) }, 201);
      }
      if (path.match(/^\/shops\/[^/]+\/reports$/) && method === 'GET') {
        const rows = this.q('SELECT * FROM reports WHERE shop_id=? ORDER BY created_at DESC LIMIT 200', path.split('/')[2]);
        return J({ reports: rows.map(reportRow) });
      }
      if (path.match(/^\/reports\/[^/]+$/) && method === 'GET') {
        const r = this.one('SELECT * FROM reports WHERE id=?', path.split('/')[2]);
        if (!r) return J({ error: 'not found' }, 404);
        return J({ report: reportRow(r), photo_key: r.photo_key || '', photo_type: r.photo_type || '' });
      }
      if (path.match(/^\/reports\/[^/]+\/status$/) && method === 'POST') {
        const rid = path.split('/')[2];
        if (!this.one('SELECT id FROM reports WHERE id=?', rid)) return J({ error: 'not found' }, 404);
        if (body && ['sent', 'off', 'failed'].includes(body.mail)) this.sql.exec('UPDATE reports SET mail_status=? WHERE id=?', body.mail, rid);
        if (body && ['open', 'fixed'].includes(body.status)) {
          this.sql.exec('UPDATE reports SET status=?, fixed_at=? WHERE id=?', body.status, body.status === 'fixed' ? now() : null, rid);
        }
        return J({ report: reportRow(this.one('SELECT * FROM reports WHERE id=?', rid)) });
      }
      // Fleet stickers: one multi-use code per cart number. A cart that already has a live code keeps it.
      if (path.match(/^\/shops\/[^/]+\/fleet$/) && method === 'POST') {
        const sid = path.split('/')[2];
        if (!this.one('SELECT id FROM shops WHERE id=?', sid)) return J({ error: 'not found' }, 404);
        const parsed = parseCarts(body.carts);
        if (parsed.error) return J({ error: parsed.error }, 400);
        const exp = codeExpiry({ expires_days: body.expires_days === undefined ? null : body.expires_days }, now());
        if (exp.error) return J({ error: exp.error }, 400);
        const plan = fleetPlan(parsed.carts, this.q('SELECT code,cart_label,expires_at FROM codes WHERE shop_id=? ORDER BY created_at DESC', sid), now());
        for (const cart of plan.make) {
          let code = randomCode(4);
          while (this.one('SELECT code FROM codes WHERE code=?', code)) code = randomCode(5);
          this.sql.exec(
            'INSERT INTO codes(code,shop_id,experience_id,multi_use,max_uses,uses,expires_at,created_at,cart_label) VALUES(?,?,NULL,1,0,0,?,?,?)',
            code, sid, exp.expires_at, now(), cart,
          );
        }
        const want = new Set(parsed.carts.map(c => c.toLowerCase()));
        const fresh = this.q("SELECT code,cart_label,expires_at,uses FROM codes WHERE shop_id=? AND cart_label<>'' ORDER BY created_at DESC", sid);
        const seen = new Set();
        const fleet = [];
        for (const r of fresh) {
          const key = r.cart_label.toLowerCase();
          if (!want.has(key) || seen.has(key) || (r.expires_at && r.expires_at < now())) continue;
          seen.add(key);
          fleet.push({ cart: r.cart_label, code: r.code, expires_at: r.expires_at, uses: r.uses });
        }
        fleet.sort((a, b) => cartOrder(a.cart, b.cart));
        return J({ fleet, created: plan.make.length, reused: plan.reuse.length }, 201);
      }
      // App handoff: grant (from an unlock in the browser) -> single-use token, 10 minutes.
      const hm = path.match(/^\/public\/([^/]+)\/handoff$/);
      if (hm && method === 'POST') {
        const sh = this.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', normalizeSlug(hm[1]));
        const g = this.one('SELECT * FROM grants WHERE grant=?', String((body && body.grant) || ''));
        const why = handoffProblem(g, now(), { shopId: sh && sh.id });
        if (!sh || why) return J({ error: 'Handoff ' + (why || 'not found') }, 403);
        const token = randomToken(18), expires_at = now() + HANDOFF_TTL;
        this.sql.exec('INSERT INTO handoffs(token,shop_id,code,expires_at,used) VALUES(?,?,?,?,0)', token, sh.id, g.code, expires_at);
        this.sql.exec('DELETE FROM handoffs WHERE expires_at<?', now() - 86400);
        return J({ token, expires_at });
      }
      // Rules quiz: a live code for the shop can record a pass.
      if (path.match(/^\/public\/[^/]+\/quiz-check$/) && method === 'POST') {
        const sh = this.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', normalizeSlug(path.split('/')[2]));
        if (!sh) return J({ error: 'not found' }, 404);
        const code = String((body && body.code) || '').replace(/\s+/g, '').toUpperCase();
        const c = code && this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', code, sh.id);
        if (!c || (c.expires_at && c.expires_at < now())) return J({ error: 'Your access code is not active' }, 403);
        return J({ shop_id: sh.id, code, shop: this.shopRow(sh, { rental: true }) });
      }
      if (path.match(/^\/shops\/[^/]+\/quiz-passes$/) && method === 'POST') {
        const sid = path.split('/')[2];
        const at = now();
        this.sql.exec('INSERT INTO quiz_passes(id,shop_id,code,questions,version,passed_at) VALUES(?,?,?,?,?,?)',
          id(), sid, String(body.code || ''), Number(body.questions) || 0, Number(body.version) || 1, at);
        this.sql.exec('DELETE FROM quiz_passes WHERE passed_at<?', at - 365 * 86400);
        return J({ passed_at: at }, 201);
      }
      if (path.match(/^\/shops\/[^/]+\/quiz-passes$/) && method === 'GET') {
        return J({ passes: this.q('SELECT code, questions, version, passed_at FROM quiz_passes WHERE shop_id=? ORDER BY passed_at DESC LIMIT 200', path.split('/')[2]) });
      }
      // Rental code typed in the app (Max t449u): no shop link, so find the shop from the code.
      // One code use, same checks and answer as /public/<slug>/unlock.
      if (path === '/public-code/unlock' && method === 'GET') {
        const code = String(u.searchParams.get('code') || '').replace(/\s+/g, '').toUpperCase();
        if (!code) return J({ error: 'code required' }, 400);
        const c = this.one('SELECT * FROM codes WHERE code=?', code);
        const sh = c && this.one('SELECT * FROM shops WHERE id=? AND disabled=0 AND live=1', c.shop_id);
        if (!c || !sh) return J({ error: 'Invalid access code' }, 403);
        const shop = this.shopRow(sh, { public: true });
        if (c.expires_at && c.expires_at < now()) return J({ error: 'Code expired', shop }, 403);
        if (!c.multi_use && c.uses > 0) return J({ error: 'Code already used', shop }, 403);
        if (c.max_uses > 0 && c.uses >= c.max_uses) return J({ error: 'Code use limit reached', shop }, 403);
        this.sql.exec('UPDATE codes SET uses=uses+1 WHERE code=?', code);
        bumpCodeUse((...a) => this.sql.exec(...a), code);
        return J({ ...this.unlockAnswer(sh, shop, c, true), slug: sh.slug });
      }
      // Public brand + unlock
      if (path.startsWith('/public/') && method === 'GET') {
        const parts = path.slice('/public/'.length).split('/');
        const slug = normalizeSlug(parts[0]);
        const sh = this.one('SELECT * FROM shops WHERE slug=? AND disabled=0 AND live=1', slug);
        if (!sh) return J({ error: 'not found' }, 404);
        const shop = this.shopRow(sh, { public: true });
        if (parts[1] === 'sales') {
          // Dealer sales page: public brand, sales card and the shop's places. No codes or rides.
          const sl = sales.fromRow(sh.sales_json);
          if (!sl.on) return J({ error: 'This shop has no sales page', shop: { name: shop.name, slug: shop.slug } }, 404);
          const { on, ...card } = sl;
          return J({
            shop: { slug: shop.slug, name: shop.name, region_id: shop.region_id, logo_url: shop.logo_url, color: shop.color, vehicle: shop.vehicle },
            sales: { ...card, phone: card.phone || shop.phone || '' },
            places: this.places(sh.id).map(p => ({ name: p.name, category: p.category, lat: p.lat, lon: p.lon })),
          });
        }
        if (parts[1] === 'unlock') {
          const code = String(u.searchParams.get('code') || '').trim().toUpperCase();
          if (!code) return J({ error: 'code required', shop }, 400);
          const c = this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', code, sh.id);
          if (!c) return J({ error: 'Invalid access code', shop }, 403);
          if (c.expires_at && c.expires_at < now()) return J({ error: 'Code expired', shop }, 403);
          if (!c.multi_use && c.uses > 0) return J({ error: 'Code already used', shop }, 403);
          if (c.max_uses > 0 && c.uses >= c.max_uses) return J({ error: 'Code use limit reached', shop }, 403);
          this.sql.exec('UPDATE codes SET uses=uses+1 WHERE code=?', code);
        bumpCodeUse((...a) => this.sql.exec(...a), code);
          return J(this.unlockAnswer(sh, shop, c, true));
        }
        if (parts[1] === 'redeem') {
          // App handoff: same answer as unlock, no code use counted; the token works once.
          const t = String(u.searchParams.get('token') || '');
          const h = this.one('SELECT * FROM handoffs WHERE token=?', t);
          const why = handoffProblem(h, now(), { shopId: sh.id, single: true });
          if (why) return J({ error: 'Handoff ' + why, shop }, 403);
          this.sql.exec('UPDATE handoffs SET used=1 WHERE token=?', t);
          const c = this.one('SELECT * FROM codes WHERE code=? AND shop_id=?', h.code, sh.id);
          if (!c || (c.expires_at && c.expires_at < now())) return J({ error: 'Code expired', shop }, 403);
          return J(this.unlockAnswer(sh, shop, c, true));
        }
        // Teaser (no paid content). Rental phone and rules stay off this response.
        const teaserShop = { ...shop };
        delete teaserShop.rental;
        return J({
          shop: teaserShop,
          unlocked: false,
          experience_count: this.q('SELECT starts_on, ends_on FROM experiences WHERE shop_id=?', sh.id).filter(e => season.maybeInSeason(e, Date.now())).length,
          affiliate_count: this.one('SELECT COUNT(*) n FROM affiliates WHERE shop_id=?', sh.id).n,
        });
      }
      return J({ error: 'not found', path }, 404);
    } catch (e) {
      return J({ error: e.message || String(e) }, 500);
    }
  }
}

async function stub(env) {
  return env.STORE.get(env.STORE.idFromName('global'));
}

async function requireUser(req, env) {
  return readSession(env, req.headers.get('cookie'));
}

async function regionSlugsFromOrigin(origin) {
  try {
    const r = await fetch(origin + '/data/regions.json');
    if (!r.ok) return [];
    const rs = await r.json();
    return rs.map(x => x.slug);
  } catch { return []; }
}

/** Region ids and slugs from the site. Bot calls reach workers.dev directly, so fall back to SITE_ORIGIN. */
async function siteRegions(req, env) {
  for (const o of [originOf(req, env), String(env.SITE_ORIGIN || 'https://golfcartmap.com').replace(/\/$/, '')]) {
    try {
      const r = await fetch(o + '/data/regions.json');
      if (!r.ok) continue;
      const rs = await r.json();
      if (Array.isArray(rs) && rs.length) return { ids: rs.map(x => x.id), slugs: rs.map(x => x.slug) };
    } catch { /* next origin */ }
  }
  return { ids: [], slugs: [] };
}

/** Add short_url (golfcartmap.com/q/<code>) and default_url previews to QR link answers. */
async function withQrUrls(res, origin) {
  let j;
  try { j = await res.clone().json(); } catch { return res; }
  const add = l => (l && l.code ? { ...l, short_url: qrShortUrl(origin, l.code) } : l);
  if (j.link) j.link = add(j.link);
  if (Array.isArray(j.links)) j.links = j.links.map(add);
  return J(j, res.status);
}

function redirect(location, cookies = [], status = 302) {
  const headers = new Headers({ location, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
  for (const c of cookies) headers.append('set-cookie', c);
  return new Response(null, { status, headers });
}

// ---- QR short links: where /q/<code> sends people ----
// The site origin the scan came through. Only our own hosts are trusted from the Pages proxy
// header, so a crafted header can never turn /q/ into an open redirect to someone else's site.
const QR_HOSTS = /^(?:(?:www\.)?golfcartmap\.com|[a-z0-9-]+\.golfcart-maps\.pages\.dev|golfcartmap\.test|localhost|127\.0\.0\.1)$/;
function qrSiteOrigin(req, env) {
  for (const raw of [req.headers.get('x-partner-origin'), env.PUBLIC_ORIGIN, env.SITE_ORIGIN]) {
    try {
      const o = new URL(String(raw || ''));
      if ((o.protocol === 'https:' || o.hostname === 'localhost' || o.hostname === '127.0.0.1') && QR_HOSTS.test(o.hostname)) return o.origin;
    } catch { /* next */ }
  }
  return 'https://golfcartmap.com';
}
let qrRegionCache = { at: 0, origin: '', map: null };
async function qrRegionSlug(req, env, regionId) {
  const t = Date.now();
  const origin = qrSiteOrigin(req, env);
  if (!qrRegionCache.map || qrRegionCache.origin !== origin || t - qrRegionCache.at > 10 * 60 * 1000) {
    const r = await siteRegions(req, env);
    if (r.ids.length) qrRegionCache = { at: t, origin, map: Object.fromEntries(r.ids.map((id, i) => [id, r.slugs[i]])) };
  }
  return (qrRegionCache.map && qrRegionCache.map[regionId]) || '';
}
async function qrRedirect(req, env, doFetch, rawCode) {
  const origin = qrSiteOrigin(req, env);
  const go = (location, why) => new Response(null, {
    status: 302,
    headers: { location, 'cache-control': 'private, no-store', 'x-robots-tag': 'noindex', 'x-gcm-qr': why },
  });
  const code = cleanQrCode(rawCode);
  if (!code) return go(origin + '/', 'unknown');
  let j;
  try {
    const r = await doFetch('/qr/resolve/' + code + (req.method === 'GET' ? '?count=1' : ''));
    if (!r.ok) return go(origin + '/', r.status === 410 ? 'off' : 'unknown');
    j = await r.json();
  } catch { return go(origin + '/', 'error'); }
  if (j.target_mode === 'custom' && j.custom_url) return go(j.custom_url, 'custom');
  const regionSlug = await qrRegionSlug(req, env, j.shop.region_id).catch(() => '');
  return go(defaultTarget({ origin, shop: j.shop, regionSlug, code, mainCode: j.main_code, codeMode: j.code_mode }), 'default');
}

// Shown when a logo or photo upload reaches a Worker with no R2 MEDIA binding.
const MEDIA_OFF = 'Photo storage is not configured yet, so uploads are off for now. Paste a link to your logo in the Logo URL box instead, or try again later.';

const HTML = (t, s = 200) => new Response(t, {
  status: s,
  headers: {
    'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'referrer-policy': 'no-referrer',
    'x-frame-options': 'DENY', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'",
  },
});

export default {
  /**
   * Monday cron (wrangler.toml [triggers]). Does nothing unless WEEKLY_DIGEST is "on" and the mailer
   * is set up, so a deploy alone never sends mail. Each shop-week is claimed once, so a retry is safe.
   */
  async scheduled(event, env) {
    if (!digestState(env).on) return;
    const store = await stub(env);
    await store.fetch(new Request('https://do/scans/digest-run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ origin: env.PUBLIC_ORIGIN || 'https://golfcartmap.com' }) }));
  },
  async fetch(req, env) {
    const u = new URL(req.url);
    if (req.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: {
          'access-control-allow-origin': req.headers.get('origin') || '*',
          'access-control-allow-methods': 'GET,POST,PATCH,DELETE,OPTIONS',
          'access-control-allow-headers': 'content-type',
          'access-control-allow-credentials': 'true',
          'access-control-max-age': '86400',
        },
      });
    }

    // Health
    if (u.pathname === '/' || u.pathname === '/health') {
      return J({ ok: true, service: 'gcm-partner', google: googleReady(env), dev_auth: devAuthOn(env), email_login: authMailState(env).on });
    }

    const store = await stub(env);
    const doFetch = (path, init) => store.fetch(new Request('https://do' + path, init));

    // ---- QR short link: golfcartmap.com/q/<code> (Pages function functions/q/[code].js forwards here) ----
    const qrm = /^\/q\/([^/]+)\/?$/.exec(u.pathname);
    if (qrm && (req.method === 'GET' || req.method === 'HEAD')) return qrRedirect(req, env, doFetch, qrm[1]);

    // ---- Renter how-was-it page (golfcartmap.com/r/<token>) and the text provider's STOP webhook ----
    const textingPublic = await textingPublicRoute(req, env, doFetch, u);
    if (textingPublic) return textingPublic;

    // ---- Auth ----
    if (u.pathname === '/auth/me' && req.method === 'GET') {
      const sess = await requireUser(req, env);
      if (!sess) return J({ user: null, google: googleReady(env), dev_auth: devAuthOn(env), email_login: authMailState(env).on });
      const isSuper = supers(env).has(sess.email);
      let shop = null;
      if (!isSuper) {
        const r = await (await doFetch('/shop-by-owner?email=' + encodeURIComponent(sess.email))).json();
        shop = r.shop;
      }
      return J({ user: { email: sess.email, name: sess.name || '', super: isSuper }, shop, google: googleReady(env), dev_auth: devAuthOn(env), email_login: authMailState(env).on });
    }

    if (u.pathname === '/auth/logout' && req.method === 'POST') {
      return J({ ok: true }, 200, { 'set-cookie': clearCookie() });
    }

    if (u.pathname === '/auth/dev' && req.method === 'POST') {
      if (!devAuthAllowed(env)) return J({ error: 'Dev auth is off' }, 403);
      if (googleReady(env)) return J({ error: 'Dev auth disabled when Google OAuth is configured' }, 400);
      if (!env.DEV_AUTH_EMAIL) return J({ error: 'DEV_AUTH_EMAIL not set' }, 400);
      let body = {};
      try { body = await req.json(); } catch { body = {}; }
      const email = String(body.email || env.DEV_AUTH_EMAIL).trim().toLowerCase();
      const allowed = new Set([...supers(env), String(env.DEV_AUTH_EMAIL).toLowerCase()]);
      if (body.invite) {
        // Claim links bind any account (t701s3633), so a valid link allows the typed email.
        const inv = await (await doFetch('/invite/' + encodeURIComponent(String(body.invite)))).json();
        if (inv.invite) allowed.add(email);
      }
      if (body.expect) allowed.add(String(body.expect).toLowerCase());
      const owned = await (await doFetch('/shop-by-owner?email=' + encodeURIComponent(email))).json();
      if (owned.shop) allowed.add(email);
      if (!allowed.has(email)) {
        return J({ error: 'Email not on allowlist for mock login', hint: 'Use a super-admin email, an invite expect=, or DEV_AUTH_EMAIL' }, 403);
      }
      const token = await signSession(env, { email, name: body.name || email.split('@')[0], exp: now() + 14 * 86400 });
      return J({ ok: true, email }, 200, { 'set-cookie': setCookie(token) });
    }

    // ---- Email sign-in (magic link) ----
    // Anyone may ask for a link; the answer is the same for every address. The link opens a
    // small page whose button (a POST) signs in, so mail scanners that open links do not use it up.
    if (u.pathname === '/auth/email/start' && req.method === 'POST') {
      const st = authMailState(env);
      if (!st.on) return J({ error: st.reason, code: 'off' }, 503);
      let body = {}; try { body = await req.json(); } catch { body = {}; }
      const email = cleanLoginEmail(body.email);
      if (!email) return J({ error: 'Enter a valid email address.' }, 400);
      const r = await doFetch('/auth/magic/issue', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email, purpose: 'login', claim: cleanClaimToken(body.invite), ip_hash: await sha256Hex('ip:' + clientIp(req)) }),
      });
      const j = await r.json().catch(() => ({}));
      if (r.status === 429) {
        // A full per-address bucket answers like a send, so the form says nothing about that address.
        if (j.limited === 'email') return J({ ok: true, message: GENERIC_SENT });
        return J({ error: 'Too many sign-in requests. Try again in an hour.', code: 'rate' }, 429);
      }
      if (!r.ok || !j.token) return J({ error: 'Could not start sign-in. Try again.' }, 500);
      const link = originOf(req, env) + '/api/partner/auth/email/verify?token=' + j.token;
      const mail = magicEmail({ link, purpose: 'login', minutes: Math.round(MAGIC_TTL_S / 60) });
      const sent = await sendAccountMail(env, { to: email, subject: mail.subject, html: mail.html, text: mail.text });
      console.log(JSON.stringify({ audit: 'magic_link', status: sent.status }));
      if (sent.status !== 'sent') return J({ error: 'We could not send the email right now. Try again in a few minutes.', code: 'mail' }, 502);
      return J({ ok: true, message: GENERIC_SENT });
    }
    if (u.pathname === '/auth/email/verify' && req.method === 'GET') {
      const tok = String(u.searchParams.get('token') || '').trim().toLowerCase();
      return HTML(confirmPage(/^[a-f0-9]{64}$/.test(tok) ? { token: tok } : { problem: 'invalid' }));
    }
    if (u.pathname === '/auth/email/verify' && req.method === 'POST') {
      const o = originOf(req, env);
      let tok = u.searchParams.get('token') || '';
      const ct = req.headers.get('content-type') || '';
      try {
        if (ct.includes('application/json')) tok = (await req.json()).token || tok;
        else tok = new URLSearchParams(await req.text()).get('token') || tok;
      } catch { /* keep the query token */ }
      const r = await doFetch('/auth/magic/consume', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ token: tok }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.email) return redirect(o + '/partner?login_error=' + encodeURIComponent(j.code || 'invalid'), [], 303);
      const token = await signSession(env, { email: j.email, name: j.email.split('@')[0], via: 'email', exp: now() + SESSION_TTL_S });
      let landing = o + '/partner';
      if (j.claim) {
        if (supers(env).has(j.email)) landing += '?claim_error=super';
        else {
          const c = await doFetch('/invite/' + j.claim, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: j.email }) });
          const cj = await c.json().catch(() => ({}));
          if (c.ok) {
            console.log(JSON.stringify({ audit: 'shop_claimed', via: 'email', shop_id: cj.shop && cj.shop.id }));
            landing += '?claimed=1';
          } else landing += '?claim_error=' + encodeURIComponent(cj.code || 'invalid');
        }
      } else if (j.purpose === 'staff') landing += '?joined=1';
      return redirect(landing, [setCookie(token)], 303);
    }

    if ((u.pathname === '/auth/start' || u.pathname === '/auth/google') && req.method === 'GET') {
      if (!googleReady(env)) return J({ error: 'Google OAuth not configured' }, 501);
      const o = originOf(req, env);
      const redirect = o + '/api/partner/auth/callback';
      // The nonce goes in an HttpOnly cookie; the signed state also carries ?invite= so a claim
      // link survives the Google round trip (t701s3633).
      const st = randomToken(12);
      const state = await signOAuthState(env.PARTNER_SESSION_SECRET, { nonce: st, invite: u.searchParams.get('invite') || '', nowS: now() });
      const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
      url.searchParams.set('client_id', env.GOOGLE_CLIENT_ID);
      url.searchParams.set('redirect_uri', redirect);
      url.searchParams.set('response_type', 'code');
      url.searchParams.set('scope', 'openid email profile');
      url.searchParams.set('access_type', 'online');
      url.searchParams.set('prompt', 'select_account');
      url.searchParams.set('state', state);
      return new Response(null, {
        status: 302,
        headers: {
          location: url.toString(),
          'set-cookie': `gcm_oauth_st=${st}; Max-Age=600; Path=/; HttpOnly; Secure; SameSite=Lax`,
          'cache-control': 'no-store',
        },
      });
    }

    if (u.pathname === '/auth/callback' && req.method === 'GET') {
      if (!googleReady(env)) return TEXT('Google OAuth not configured', 501);
      const o = originOf(req, env);
      const code = u.searchParams.get('code');
      const st = u.searchParams.get('state');
      const cst = (/(?:^|;\s*)gcm_oauth_st=([^;]+)/.exec(req.headers.get('cookie') || '') || [])[1];
      const state = code && st ? await readOAuthState(env.PARTNER_SESSION_SECRET, st, cst, now()) : null;
      if (!state) return TEXT('Bad OAuth state', 400);
      const redirect = o + '/api/partner/auth/callback';
      const tokRes = await fetch('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          code,
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          redirect_uri: redirect,
          grant_type: 'authorization_code',
        }),
      });
      const tok = await tokRes.json();
      if (!tok.access_token) return TEXT('Token exchange failed', 400);
      const ui = await (await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
        headers: { authorization: 'Bearer ' + tok.access_token },
      })).json();
      const email = String(ui.email || '').toLowerCase();
      if (!email) return TEXT('No email from Google', 400);
      const token = await signSession(env, { email, name: ui.name || '', exp: now() + 14 * 86400 });
      await doFetch('/members/accept', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
      let landing = o + '/partner';
      if (state.invite) {
        // Auto-accept the claim link carried in state, then land on the portal.
        if (supers(env).has(email)) landing += '?claim_error=super';
        else {
          const r = await doFetch('/invite/' + state.invite, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email }) });
          const j = await r.json().catch(() => ({}));
          if (r.ok) {
            console.log(JSON.stringify({ audit: 'shop_claimed', email, shop_id: j.shop && j.shop.id }));
            landing += '?claimed=1';
          } else landing += '?claim_error=' + encodeURIComponent(j.code || 'invalid');
        }
      }
      const headers = new Headers({
        location: landing,
        'cache-control': 'no-store',
      });
      headers.append('set-cookie', setCookie(token));
      headers.append('set-cookie', 'gcm_oauth_st=; Max-Age=0; Path=/; HttpOnly; Secure; SameSite=Lax');
      return new Response(null, { status: 302, headers });
    }

    // ---- Claim link entry (t701s3633) ----
    // /api/partner/claim/<token> needs nothing from the portal page: a valid link goes straight to
    // Google sign-in with the token in the signed state, and the callback claims the shop.
    if (req.method === 'GET' && u.pathname.startsWith('/claim/')) {
      const o = originOf(req, env);
      const token = cleanClaimToken(u.pathname.slice('/claim/'.length));
      const peek = token ? await doFetch('/invite/' + token) : null;
      const pj = peek ? await peek.json().catch(() => ({})) : {};
      const to = peek && peek.ok
        ? (googleReady(env) ? o + '/api/partner/auth/start?invite=' + token : o + '/partner?invite=' + token)
        : o + '/partner?claim_error=' + encodeURIComponent(pj.code || 'invalid');
      return new Response(null, { status: 302, headers: { location: to, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' } });
    }

    // ---- Bot admin token (t701s3633) ----
    // Bearer BOT_ADMIN_TOKEN reaches only these routes: read one shop, make (reissue) or revoke
    // a claim link, and set or clear owner_email. It is never a session, so no other admin route
    // accepts it.
    if (u.pathname.startsWith('/bot/')) {
      if (!(await botAuthorized(env, req.headers.get('authorization')))) return J({ error: 'unauthorized' }, 401);
      const post = (p, b, method = 'POST') => doFetch(p, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(b || {}) });
      if (u.pathname === '/bot/shops' && req.method === 'GET') {
        const slug = u.searchParams.get('slug');
        if (!slug) return J({ error: 'not found' }, 404);
        return doFetch('/shops/by-slug?slug=' + encodeURIComponent(slug));
      }
      if (u.pathname === '/bot/shops' && req.method === 'POST') {
        // create-shop: same token as set-owner. Live unless the caller sends live:false.
        let b = {}; try { b = await req.json(); } catch { b = {}; }
        const regions = await siteRegions(req, env);
        if (!regions.ids.length) return J({ error: 'Could not load the region list; try again' }, 503);
        const res = await post('/shops/create', {
          name: b.name, slug: b.slug, region_id: b.region_id, logo_url: b.logo_url, owner_email: b.owner_email,
          live: b.live === undefined ? true : !!b.live, region_ids: regions.ids, region_slugs: regions.slugs,
        });
        const rj = await res.clone().json().catch(() => ({}));
        console.log(JSON.stringify({ audit: 'bot_admin', action: 'create_shop', shop_id: rj.shop && rj.shop.id, status: res.status }));
        return res;
      }
      // QR links: list, create, change, and the shop popup. The bot acts with admin rights (role 'bot').
      const bq = /^\/bot\/shops\/([a-f0-9]{8,64})\/(qr|qr-popup)$/.exec(u.pathname);
      if (bq) {
        let b = {}; if (req.method !== 'GET') { try { b = await req.json(); } catch { b = {}; } }
        const who = { ...b, actor: 'bot', role: 'bot' };
        console.log(JSON.stringify({ audit: 'bot_admin', action: 'qr_' + bq[2] + '_' + req.method.toLowerCase(), shop_id: bq[1] }));
        if (bq[2] === 'qr' && req.method === 'GET') return withQrUrls(await doFetch('/qr/shop/' + bq[1] + '?audit=1'), qrSiteOrigin(req, env));
        if (bq[2] === 'qr' && req.method === 'POST') return withQrUrls(await post('/qr/shop/' + bq[1], who), qrSiteOrigin(req, env));
        if (bq[2] === 'qr-popup' && req.method === 'POST') return post('/qr/popup/' + bq[1], who);
        return J({ error: 'method not allowed' }, 405);
      }
      // Weekly digest preview for one shop (read only; nothing is sent).
      const bd = /^\/bot\/shops\/([a-f0-9]{8,64})\/digest$/.exec(u.pathname);
      if (bd && req.method === 'GET') return doFetch('/scans/digest/' + bd[1] + '?origin=' + encodeURIComponent(qrSiteOrigin(req, env)));
      const bl = /^\/bot\/qr\/([^/]+)$/.exec(u.pathname);
      if (bl && (req.method === 'PATCH' || req.method === 'POST')) {
        let b = {}; try { b = await req.json(); } catch { b = {}; }
        console.log(JSON.stringify({ audit: 'bot_admin', action: 'qr_link_update', code: cleanQrCode(bl[1]) }));
        return withQrUrls(await post('/qr/link/' + encodeURIComponent(bl[1]), { ...b, actor: 'bot', role: 'bot' }), qrSiteOrigin(req, env));
      }
      const m = /^\/bot\/shops\/([a-f0-9]{8,64})(\/claim-link|\/claim-link\/revoke|\/owner)?$/.exec(u.pathname);
      if (!m) return J({ error: 'not found' }, 404);
      const sid = m[1], sub = m[2] || '';
      const audit = action => console.log(JSON.stringify({ audit: 'bot_admin', action, shop_id: sid }));
      if (!sub && req.method === 'GET') return doFetch('/shops/' + sid + '/owner');
      if (!sub && req.method === 'PATCH') {
        // update-shop: only name, logo_url, disabled (enabled) and live.
        let b = {}; try { b = await req.json(); } catch { b = {}; }
        const patch = {};
        if (b.name !== undefined) { const n = cleanShopName(b.name); if (n.error) return J({ error: n.error }, 400); patch.name = n.value; }
        if (b.logo_url !== undefined) { const l = cleanLogoUrl(b.logo_url); if (l.error) return J({ error: l.error }, 400); patch.logo_url = l.value; }
        if (b.disabled !== undefined) patch.disabled = !!b.disabled;
        if (b.live !== undefined) patch.live = !!b.live;
        if (!Object.keys(patch).length) return J({ error: 'Nothing to change (name, logo_url, disabled, live)' }, 400);
        audit('update_shop:' + Object.keys(patch).join(','));
        const res = await post('/shops/' + sid, patch, 'PATCH');
        if (!res.ok) return res;
        return doFetch('/shops/' + sid + '/owner');
      }
      if (sub === '/claim-link' && req.method === 'POST') { audit('claim_link'); return post('/shops/' + sid + '/invite', {}); }
      if (sub === '/claim-link/revoke' && req.method === 'POST') { audit('claim_link_revoke'); return post('/shops/' + sid + '/invite/revoke'); }
      if (sub === '/owner' && req.method === 'POST') {
        let b = {}; try { b = await req.json(); } catch { b = {}; }
        audit(b.email ? 'set_owner' : 'clear_owner');
        return post('/shops/' + sid + '/owner', { email: String(b.email || '') });
      }
      return J({ error: 'method not allowed' }, 405);
    }

    // ---- Authed API ----
    const sess = await requireUser(req, env);
    const isSuper = sess && supers(env).has(sess.email);

    if (u.pathname === '/admin/shops' && req.method === 'GET') {
      if (!isSuper) return J({ error: 'forbidden' }, 403);
      return doFetch('/shops?all=1');
    }
    if (u.pathname === '/admin/shops' && req.method === 'POST') {
      if (!isSuper) return J({ error: 'forbidden' }, 403);
      const o = originOf(req, env);
      const region_slugs = await regionSlugsFromOrigin(o);
      const body = await req.json();
      return doFetch('/shops', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...body, region_slugs }) });
    }
    if (u.pathname.match(/^\/admin\/shops\/[^/]+$/) && req.method === 'PATCH') {
      if (!isSuper) return J({ error: 'forbidden' }, 403);
      const sid = u.pathname.split('/').pop();
      return doFetch('/shops/' + sid, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: await req.text() });
    }
    if (u.pathname.match(/^\/admin\/shops\/[^/]+\/invite$/) && req.method === 'POST') {
      if (!isSuper) return J({ error: 'forbidden' }, 403);
      const sid = u.pathname.split('/')[3];
      return doFetch('/shops/' + sid + '/invite', { method: 'POST', headers: { 'content-type': 'application/json' }, body: await req.text() });
    }
    if (u.pathname.match(/^\/admin\/shops\/[^/]+\/invite\/revoke$/) && req.method === 'POST') {
      if (!isSuper) return J({ error: 'forbidden' }, 403);
      const sid = u.pathname.split('/')[3];
      return doFetch('/shops/' + sid + '/invite/revoke', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    }

    if (u.pathname === '/invite/peek' && req.method === 'GET') {
      const token = cleanClaimToken(u.searchParams.get('token'));
      if (!token) return J({ error: 'This claim link is not valid. Ask Golf Cart Maps for a new one.', code: 'invalid' }, 404);
      return doFetch('/invite/' + token);
    }
    if (u.pathname === '/invite/accept' && req.method === 'POST') {
      if (!sess) return J({ error: 'sign in first' }, 401);
      if (isSuper) return J({ error: CLAIM_MESSAGES.super, code: 'super' }, 400);
      let body = {}; try { body = await req.json(); } catch { body = {}; }
      const token = cleanClaimToken(body.token);
      if (!token) return J({ error: CLAIM_MESSAGES.invalid, code: 'invalid' }, 404);
      return doFetch('/invite/' + token, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ email: sess.email }) });
    }

    async function ownedShops(sess) {
      if (!sess || supers(env).has(sess.email)) return [];
      const r = await (await doFetch('/shops-by-owner?email=' + encodeURIComponent(sess.email))).json();
      return r.shops || [];
    }

    // Owner endpoints. A super-admin may act on any shop by passing ?shop_id= (or body.shop_id);
    // an owner only on their own shop, and only on experiences/affiliates that belong to it.
    async function access(body, resource) {
      if (!sess) return { status: 401, error: 'unauthorized' };
      const owned = isSuper ? [] : await ownedShops(sess);
      const own = owned[0] || null;
      let resourceShopId;
      if (resource) {
        const r = await (await doFetch('/' + resource + '/owner')).json();
        resourceShopId = r.shop_id || null;
      }
      const a = shopAccess({
        isSuper, ownShopId: own && own.id, ownedShopIds: owned.map(s => s.id), resourceShopId,
        requestedShopId: u.searchParams.get('shop_id') || (body && body.shop_id) || '',
      });
      if (a.shopId && isSuper && req.method !== 'GET') {
        // Audit trail (Workers logs): which super-admin edited which shop.
        console.log(JSON.stringify({ audit: 'super_edit', email: sess.email, shop_id: a.shopId, method: req.method, path: u.pathname }));
      }
      return Object.assign(a, { owned });
    }
    function withPush(body, a) {
      const b = body && typeof body === 'object' ? { ...body } : {};
      delete b.push_shop_ids;
      delete b.shop_id;
      if (b.push || b.push_page) b.push_shop_ids = isSuper ? null : (a.owned || []).map(s => s.id);
      return b;
    }
    const deny = a => J({ error: a.error }, a.status);
    const readBody = async () => { try { return await req.json(); } catch { return {}; } };
    const send = (path, method, body) => doFetch(path, { method, headers: { 'content-type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });

    if ((u.pathname === '/places/autocomplete' || u.pathname === '/places/details') && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const kind = u.pathname.endsWith('/details') ? 'details' : 'autocomplete';
      const result = await handlePlacesRequest({
        kind,
        body,
        env,
        shopId: a.shopId,
        quota: async (shopId, qKind, nowMs) => {
          const res = await send('/shops/' + shopId + '/places-quota', 'POST', { kind: qKind, now: nowMs });
          try { return await res.json(); } catch { return { ok: false, retry: 'day' }; }
        },
      });
      return J(result.body, result.status);
    }

    if (u.pathname === '/shop/media' && req.method === 'POST') {
      // Photos live in R2 (MEDIA binding, bucket gcm-partner-media). Until R2 is on, say so plainly.
      if (!env.MEDIA) return J({ error: MEDIA_OFF, code: 'media_off' }, 503);
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const decoded = bytesFromB64(body.data_base64);
      if (decoded.error) return J({ error: decoded.error }, 400);
      const roomRes = await doFetch('/shops/' + a.shopId + '/media-room');
      const room = await roomRes.json();
      if (!roomRes.ok) return J({ error: room.error || 'Too many photos' }, roomRes.status);
      const mid = randomToken(16);
      let stored;
      try {
        stored = await storeImage({
          bytes: decoded.bytes, shopId: a.shopId, kind: body.kind, id: mid,
          put: (key, bytes, type) => env.MEDIA.put(key, bytes, { httpMetadata: { contentType: type } }),
        });
      } catch (e) {
        return J({ error: 'Could not store that image' }, 502);
      }
      if (stored.status !== 201) return J({ error: stored.error }, stored.status);
      const ins = await send('/shops/' + a.shopId + '/media', 'POST', stored.row);
      if (!ins.ok) return ins;
      const origin = originOf(req, env);
      return J({ id: mid, url: origin + '/api/partner/media/' + mid, content_type: stored.row.content_type, bytes: stored.row.bytes }, 201);
    }
    // ---- Self-serve shop and staff ----
    if (u.pathname === '/shop/create' && req.method === 'POST') {
      if (!sess) return J({ error: 'sign in first' }, 401);
      if (isSuper) return J({ error: 'Admins make shops from the Super admin page.' }, 400);
      const body = await readBody();
      const regions = await siteRegions(req, env);
      if (!regions.ids.length) return J({ error: 'Could not load the region list; try again' }, 503);
      const res = await send('/shops/create', 'POST', {
        self: true, live: false, name: body.name, slug: body.slug, region_id: body.region_id, logo_url: body.logo_url,
        owner_email: sess.email, region_ids: regions.ids, region_slugs: regions.slugs, ip_hash: await sha256Hex('ip:' + clientIp(req)),
      });
      if (res.status === 201) {
        const rj = await res.clone().json().catch(() => ({}));
        console.log(JSON.stringify({ audit: 'shop_created', via: 'self_serve', shop_id: rj.shop && rj.shop.id }));
      }
      return res;
    }
    if (u.pathname === '/shop/staff' || u.pathname === '/shop/staff/remove') {
      const body = req.method === 'POST' ? await readBody() : null;
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const role = isSuper ? 'super' : ((a.owned || []).find(s => s.id === a.shopId) || {}).role;
      if (req.method === 'GET' && u.pathname === '/shop/staff') return doFetch('/shops/' + a.shopId + '/members');
      if (req.method !== 'POST') return J({ error: 'method not allowed' }, 405);
      if (role !== 'owner' && role !== 'super') return J({ error: 'Only the shop owner can change staff.' }, 403);
      if (u.pathname === '/shop/staff/remove') return send('/shops/' + a.shopId + '/members/remove', 'POST', { email: body.email });
      const add = await send('/shops/' + a.shopId + '/members', 'POST', { email: body.email, invited_by: sess.email });
      const aj = await add.json().catch(() => ({}));
      if (!add.ok) return J(aj, add.status);
      // The seat is tied to the address; the email is a convenience link (7 days, single use).
      let mail = 'off';
      if (authMailState(env).on) {
        const iss = await send('/auth/magic/issue', 'POST', { email: cleanLoginEmail(body.email), purpose: 'staff', shop_id: a.shopId, ip_hash: await sha256Hex('ip:' + clientIp(req)) });
        const ij = await iss.json().catch(() => ({}));
        if (iss.ok && ij.token) {
          const link = originOf(req, env) + '/api/partner/auth/email/verify?token=' + ij.token;
          const m = magicEmail({ link, purpose: 'staff', shopName: aj.shop && aj.shop.name, inviter: sess.email });
          mail = (await sendAccountMail(env, { to: cleanLoginEmail(body.email), subject: m.subject, html: m.html, text: m.text, reply_to: sess.email })).status;
        } else mail = iss.status === 429 ? 'rate' : 'failed';
      }
      console.log(JSON.stringify({ audit: 'staff_invite', shop_id: a.shopId, mail }));
      return J({ members: aj.members, added: aj.added, mail }, add.status);
    }

    if (u.pathname === '/shop' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      return doFetch('/shops/' + a.shopId + '/bundle');
    }
    // ---- Sticker orders and printables (lib/partner_print_routes.js) ----
    const printed = await printRoutes({ req, env, u, sess, isSuper, access, deny, doFetch, send, readBody, site: qrSiteOrigin(req, env), dataOrigin: originOf(req, env) });
    if (printed) return printed;
    // ---- QR codes tab (lib/partner_qr.js decides who may change what) ----
    const qrPath = /^\/shop\/(qr|qr-popup)(?:\/([^/]+))?$/.exec(u.pathname);
    if (qrPath) {
      const body = req.method === 'GET' ? null : await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const role = isSuper ? 'super' : (((a.owned || []).find(s => s.id === a.shopId) || {}).role || 'owner');
      const who = { ...(body || {}), shop_id: a.shopId, actor: sess.email, role };
      const site = qrSiteOrigin(req, env);
      if (qrPath[1] === 'qr' && !qrPath[2] && req.method === 'GET') {
        const r = await doFetch('/qr/shop/' + a.shopId + (role === 'super' ? '?audit=1' : ''));
        const j = await r.json();
        if (!r.ok) return J(j, r.status);
        return withQrUrls(J({ ...j, role }), site);
      }
      if (qrPath[1] === 'qr' && !qrPath[2] && req.method === 'POST') return withQrUrls(await send('/qr/shop/' + a.shopId, 'POST', who), site);
      if (qrPath[1] === 'qr' && qrPath[2] && (req.method === 'PATCH' || req.method === 'POST')) {
        return withQrUrls(await send('/qr/link/' + encodeURIComponent(qrPath[2]), 'PATCH', who), site);
      }
      if (qrPath[1] === 'qr-popup' && !qrPath[2] && req.method === 'POST') return send('/qr/popup/' + a.shopId, 'POST', who);
      return J({ error: 'method not allowed' }, 405);
    }
    // ---- Scan dashboard and weekly digest (lib/partner_scans.js) ----
    const scanPath = /^\/shop\/(scans|digest|digest-pref|digests)$/.exec(u.pathname);
    if (scanPath) {
      const kind = scanPath[1];
      if (kind === 'digests') {
        if (!isSuper) return J({ error: 'forbidden' }, 403);
        return doFetch('/scans/digests');
      }
      const body = req.method === 'GET' ? null : await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const role = isSuper ? 'super' : (((a.owned || []).find(s => s.id === a.shopId) || {}).role || 'owner');
      if (kind === 'scans' && req.method === 'GET') return doFetch('/scans/shop/' + a.shopId + '?days=' + cleanRange(u.searchParams.get('days')));
      if (kind === 'digest' && req.method === 'GET') {
        const r = await doFetch('/scans/digest/' + a.shopId + '?origin=' + encodeURIComponent(qrSiteOrigin(req, env)));
        const j = await r.json();
        if (!r.ok) return J(j, r.status);
        if (u.searchParams.get('format') === 'html') return HTML(j.html);
        const { html, text, subject, digest, off } = j;
        return J({ subject, html, text, digest, off, email: digestState(env), role });
      }
      if (kind === 'digest-pref' && req.method === 'POST') {
        if (role === 'staff') return J({ error: 'Only the shop owner can do that.' }, 403);
        return send('/scans/digest-pref/' + a.shopId, 'POST', { off: !!(body && body.off), actor: sess.email });
      }
      return J({ error: 'method not allowed' }, 405);
    }
    // ---- Rules quiz ----
    async function quizFor(shop) {
      const o = originOf(req, env);
      const get = async p => { try { const r = await fetch(o + p); return r.ok ? await r.json() : null; } catch { return null; } };
      const [regs, rules] = await Promise.all([get('/data/regions.json'), get('/data/rules.json')]);
      const region = Array.isArray(regs) ? regs.find(x => x.id === shop.region_id) : null;
      const veh = shop.vehicle === 'lsv' ? 'lsv' : 'golf_cart';
      const rule = rules && region && rules[region.state] ? roadrule.ruleFor(rules, region, veh) : null;
      return quizLib.build({ rule, vehicle: veh, shopRules: shop.rental && shop.rental.rules });
    }
    const qz = u.pathname.match(/^\/public\/([^/]+)\/quiz$/);
    if (qz && req.method === 'POST') {
      const body = await readBody();
      const chk = await send('/public/' + encodeURIComponent(qz[1]) + '/quiz-check', 'POST', { code: body.code });
      const ck = await chk.json();
      if (!chk.ok) return J({ error: ck.error }, chk.status);
      const questions = await quizFor(ck.shop);
      const g = quizLib.grade(questions, body.answers);
      if (!g.ok) return J({ ok: false, wrong: g.wrong, error: 'Some answers are not right yet' }, 400);
      const rec = await (await send('/shops/' + ck.shop_id + '/quiz-passes', 'POST', { code: ck.code, questions: questions.length, version: quizLib.VERSION })).json();
      return J({ ok: true, passed_at: rec.passed_at });
    }
    if (u.pathname === '/shop/quiz' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const bundle = await (await doFetch('/shops/' + a.shopId + '/bundle')).json();
      const shop = bundle.shop || {};
      const questions = await quizFor({ ...shop, rental: shop.rental || bundle.rental });
      const p = await (await doFetch('/shops/' + a.shopId + '/quiz-passes')).json();
      return J({ on: !!shop.quiz_on, questions, passes: p.passes || [] });
    }
    if (u.pathname === '/shop/stats' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const bundle = await (await doFetch('/shops/' + a.shopId + '/bundle')).json();
      const slug = bundle.shop && bundle.shop.slug;
      if (!slug) return J({ error: 'not found' }, 404);
      const days = u.searchParams.get('days') || '30';
      // A workers.dev-to-workers.dev fetch fails with 1042, so the deployed Worker uses the
      // ANALYTICS service binding. Unit tests have no binding and keep global fetch.
      const statsFetch = env.ANALYTICS && typeof env.ANALYTICS.fetch === 'function'
        ? (url, init) => env.ANALYTICS.fetch(url, init)
        : globalThis.fetch.bind(globalThis);
      return J(await fetchShopStats(statsFetch, {
        base: env.ANALYTICS_STATS_URL, key: env.ANALYTICS_STATS_KEY, shop: slug, days,
      }));
    }
    if (u.pathname === '/shop' && req.method === 'PATCH') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      // Shop admins may not disable or reassign owner
      if (!isSuper) {
        delete body.disabled;
        delete body.owner_email;
        delete body.slug;
      }
      return send('/shops/' + a.shopId, 'PATCH', withPush(body, a));
    }
    if (u.pathname === '/shop/locations' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const bundle = await (await doFetch('/shops/' + a.shopId + '/bundle')).json();
      const email = (bundle.shop && bundle.shop.owner_email) || '';
      const listed = email
        ? (await (await doFetch('/shops-by-owner?email=' + encodeURIComponent(email))).json()).shops || []
        : [];
      const locations = listed.filter(s => s.id !== a.shopId).map(s => ({ id: s.id, name: s.name, slug: s.slug, region_id: s.region_id }));
      return J({ locations });
    }
    if ((u.pathname === '/shop/copy-experience' || u.pathname === '/shop/copy-page') && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const dest = String(body.dest_shop_id || '');
      if (!isSuper && !(a.owned || []).some(s => s.id === dest)) return J({ error: 'forbidden' }, 403);
      const kind = u.pathname === '/shop/copy-page' ? 'copy-page' : 'copy-experience';
      return send('/shops/' + a.shopId + '/' + kind, 'POST', { experience_id: body.experience_id, dest_shop_id: dest, sync: !!body.sync });
    }
    // ---- Rental-day welcome (bookings) ----
    async function siteData() {
      const o = originOf(req, env);
      const get = async p => { try { const r = await fetch(o + p); return r.ok ? await r.json() : null; } catch { return null; } };
      const [regionsJson, rulesJson] = await Promise.all([get('/data/regions.json'), get('/data/rules.json')]);
      return { regions: Array.isArray(regionsJson) ? regionsJson : [], rules: rulesJson };
    }
    async function welcomeFor(shop, booking) {
      const { regions, rules } = await siteData();
      const region = regions.find(r => r.id === shop.region_id) || null;
      const link = originOf(req, env) + '/p/' + encodeURIComponent(shop.slug) + '/go?code=' + encodeURIComponent(booking.code);
      const lines = rulesLines({ rules, region, vehicle: shop.vehicle, shopRules: shop.rental && shop.rental.rules });
      return { link, email: welcomeEmail({ shop, booking, link, rules: lines }), sms: welcomeSms({ shop, booking, link }) };
    }
    async function deliver(shop, booking) {
      const w = await welcomeFor(shop, booking);
      const mail = await sendMail(env, { to: booking.email, subject: w.email.subject, html: w.email.html, text: w.email.text, reply_to: shop.owner_email });
      const smsRes = booking.phone ? await send('/texting/welcome', 'POST', { booking_id: booking.id, text: w.sms }) : null;
      const sms = smsRes ? await smsRes.json() : { status: 'none' };
      const res = await send('/bookings/' + booking.id + '/status', 'POST', { welcome: mail.status, sms: sms.status });
      const j = await res.json();
      return { booking: j.booking, mail, sms: { status: sms.status, reason: sms.reason }, link: w.link };
    }
    if (u.pathname === '/shop/bookings' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const r = await (await doFetch('/shops/' + a.shopId + '/bookings')).json();
      const sms = smsState(env);
      return J({ ...r, mail: mailState(env), sms: { on: sms.on, reason: sms.reason || '' } });
    }
    // Texts and review requests: settings, the message log, and the thumbs-down notes.
    if (u.pathname === '/shop/texting' && (req.method === 'GET' || req.method === 'POST')) {
      const body = req.method === 'POST' ? await readBody() : null;
      const a = await access(body);
      if (!a.shopId) return deny(a);
      if (req.method === 'POST') return send('/texting/settings/' + a.shopId, 'POST', body);
      const r = await (await doFetch('/texting/settings/' + a.shopId)).json();
      const s = smsState(env);
      return J({ ...r, sms: { on: s.on, reason: s.reason || '' }, mail: mailState(env) });
    }
    if ((u.pathname === '/shop/texting/log' || u.pathname === '/shop/feedback') && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const r = await (await doFetch((u.pathname === '/shop/feedback' ? '/texting/feedback/' : '/texting/log/') + a.shopId)).json();
      const s = smsState(env);
      return J({ ...r, sms: { on: s.on, reason: s.reason || '' }, mail: mailState(env) });
    }
    if (u.pathname === '/shop/bookings/preview' && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const c = cleanBooking(body, now());
      if (c.error) return J({ error: c.error }, 400);
      const bundle = await (await doFetch('/shops/' + a.shopId + '/bundle')).json();
      const w = await welcomeFor(bundle.shop, { ...c.booking, code: c.booking.code || 'YOURCODE' });
      return J({ ...w.email, sms: w.sms, mail: mailState(env) });
    }
    if (u.pathname === '/shop/bookings' && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      const made = await send('/shops/' + a.shopId + '/bookings', 'POST', { ...(body || {}), link_origin: originOf(req, env) });
      const j = await made.json();
      if (!made.ok) return J(j, made.status);
      return J(await deliver(j.shop, j.booking), 201);
    }
    const bk = u.pathname.match(/^\/shop\/bookings\/([^/]+)(\/resend)?$/);
    if (bk && ((bk[2] && req.method === 'POST') || (!bk[2] && req.method === 'DELETE'))) {
      const a = await access(null, 'bookings/' + bk[1]);
      if (!a.shopId) return deny(a);
      if (!bk[2]) return send('/bookings/' + bk[1], 'DELETE');
      const j = await (await doFetch('/bookings/' + bk[1])).json();
      if (!j.booking) return J({ error: 'not found' }, 404);
      return J(await deliver(j.shop, j.booking));
    }
    if (u.pathname === '/shop/main-code' && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      return send('/shops/' + a.shopId + '/main-code', 'POST', { code: body.code, retire: body.retire });
    }
    const codeOff = u.pathname.match(/^\/shop\/codes\/([A-Za-z0-9-]{3,16})\/off$/);
    if (codeOff && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      return send('/shops/' + a.shopId + '/codes/' + codeOff[1] + '/off', 'POST', {});
    }
    if (u.pathname === '/shop/fleet' && req.method === 'POST') {
      const body = await readBody();
      const a = await access(body);
      if (!a.shopId) return deny(a);
      return send('/shops/' + a.shopId + '/fleet', 'POST', { carts: body.carts, expires_days: body.expires_days });
    }
    for (const kind of ['experiences', 'affiliates', 'places', 'codes', 'offlimits']) {
      if (u.pathname === '/shop/' + kind && req.method === 'POST') {
        const body = await readBody();
        const a = await access(body);
        if (!a.shopId) return deny(a);
        return send('/shops/' + a.shopId + '/' + kind, 'POST', body);
      }
    }
    const rm = u.pathname.match(/^\/shop\/(experiences|affiliates|places|offlimits)\/([^/]+)$/);
    if (rm && (req.method === 'PATCH' || req.method === 'DELETE')) {
      const body = req.method === 'PATCH' ? await readBody() : undefined;
      const a = await access(body, rm[1] + '/' + rm[2]);
      if (!a.shopId) return deny(a);
      const payload = req.method === 'PATCH' && rm[1] === 'experiences' ? withPush(body, a) : body;
      return send('/' + rm[1] + '/' + rm[2], req.method, payload);
    }

    // ---- Cart home page: rules sign-off log and shop zones (lib/partner_cartpage.js) ----
    const cp = await cartpageWorkerRoute({ u, req, send, doFetch, access, deny, readBody, siteOrigin: originOf(req, env) });
    if (cp) return cp;

    // ---- Problem reports ----
    if (u.pathname === '/shop/reports' && req.method === 'GET') {
      const a = await access(null);
      if (!a.shopId) return deny(a);
      const r = await (await doFetch('/shops/' + a.shopId + '/reports')).json();
      return J({ ...r, photos: !!env.MEDIA, mail: mailState(env) });
    }
    const rp = u.pathname.match(/^\/shop\/reports\/([^/]+)\/(fixed|photo)$/);
    if (rp) {
      const a = await access(null, 'reports/' + rp[1]);
      if (!a.shopId) return deny(a);
      if (rp[2] === 'fixed' && req.method === 'POST') {
        const body = await readBody();
        return send('/reports/' + rp[1] + '/status', 'POST', { status: body.fixed === false ? 'open' : 'fixed' });
      }
      if (rp[2] === 'photo' && req.method === 'GET') {
        if (!env.MEDIA) return J({ error: 'Photo storage is not configured' }, 503);
        const j = await (await doFetch('/reports/' + rp[1])).json();
        if (!j.photo_key) return J({ error: 'not found' }, 404);
        const obj = await env.MEDIA.get(j.photo_key);
        if (!obj) return J({ error: 'not found' }, 404);
        return new Response(obj.body, { headers: { 'content-type': j.photo_type || 'application/octet-stream', 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
      }
    }
    const pr = u.pathname.match(/^\/public\/([^/]+)\/(report|report-info)$/);
    if (pr && pr[2] === 'report-info' && req.method === 'GET') {
      return J({ photos: !!env.MEDIA, kinds: REPORT_KINDS });
    }
    if (pr && pr[2] === 'report' && req.method === 'POST') {
      // A renter with a live code reports a problem. Works without photos (no R2 binding).
      const body = await readBody();
      const c = cleanReport(body);
      if (c.error) return J({ error: c.error }, 400);
      const chk = await send('/public/' + encodeURIComponent(pr[1]) + '/report-check', 'POST', { code: body.code });
      const ck = await chk.json();
      if (!chk.ok) return J({ error: ck.error }, chk.status);
      const rid = randomToken(12);
      let photo = { photo_status: 'none' };
      if (body.photo_base64) {
        if (!env.MEDIA) photo = { photo_status: 'off' };
        else {
          const dec = bytesFromB64(body.photo_base64);
          const k = dec.error ? dec : reportPhotoKey(ck.shop_id, rid, dec.bytes);
          if (k.error) return J({ error: k.error }, 400);
          try {
            await env.MEDIA.put(k.key, dec.bytes, { httpMetadata: { contentType: k.content_type } });
            photo = { photo_status: 'saved', photo_key: k.key, photo_type: k.content_type };
          } catch (e) { photo = { photo_status: 'failed' }; }
        }
      }
      const made = await send('/shops/' + ck.shop_id + '/reports', 'POST', { ...c.report, id: rid, code: ck.code, ...photo });
      const j = await made.json();
      if (!made.ok) return J(j, made.status);
      const shop = ck.shop;
      const tz = validZone(body.tz) || 'America/Los_Angeles';
      let when = '';
      try { when = new Intl.DateTimeFormat('en-US', { timeZone: tz, hour: 'numeric', minute: '2-digit', weekday: 'short', month: 'short', day: 'numeric', timeZoneName: 'short' }).format(new Date()); } catch {}
      const m = reportEmail({ shop, report: { ...c.report, code: ck.code }, adminLink: originOf(req, env) + '/partner', photo: photo.photo_status === 'saved' ? 'saved' : photo.photo_status === 'failed' ? 'failed' : 'none', when });
      const mail = shop.owner_email ? await sendMail(env, { to: shop.owner_email, subject: m.subject, html: m.html, text: m.text }) : { status: 'failed' };
      await send('/reports/' + rid + '/status', 'POST', { mail: mail.status });
      return J({ ok: true, report: { id: rid, cart: c.report.cart, kind: c.report.kind }, photo: photo.photo_status, shop_phone: (shop.rental && shop.rental.phone) || shop.phone || '' }, 201);
    }

    // Public (no auth)
    if (u.pathname === '/public-code/unlock') return doFetch(u.pathname + u.search, { method: 'GET' });
    if (req.method === 'GET' && /^\/media\/[a-f0-9]{16,64}$/.test(u.pathname)) {
      if (!env.MEDIA) return J({ error: 'Photo storage is not configured' }, 503);
      const metaRes = await doFetch(u.pathname);
      const meta = await metaRes.json();
      if (!metaRes.ok || !meta.r2_key) return J({ error: 'not found' }, 404);
      const obj = await env.MEDIA.get(meta.r2_key);
      if (!obj) return J({ error: 'not found' }, 404);
      return new Response(obj.body, {
        headers: {
          'content-type': meta.content_type || 'application/octet-stream',
          'cache-control': 'public, max-age=86400',
          'x-content-type-options': 'nosniff',
          'access-control-allow-origin': '*',
        },
      });
    }
    // Popup config for the map (the "brought to you by" card on a QR scan). Public and cacheable:
    // shop name, logo, color, headline, message, and whether to ask for a code. Never the code itself.
    const pop = /^\/public\/([a-z0-9-]{1,64})\/popup$/.exec(u.pathname);
    if (pop && req.method === 'GET') {
      const r = await doFetch('/qr/popup-public/' + pop[1]);
      return new Response(r.body, {
        status: r.status,
        headers: { 'content-type': 'application/json', 'cache-control': r.ok ? 'public, max-age=300' : 'public, max-age=60', 'access-control-allow-origin': '*' },
      });
    }
    // Saved-unlock check for the QR map lock (Max t671u). POST so the grant is not in a URL or log line.
    const gk = /^\/public\/([a-z0-9-]{1,64})\/qr-grant-ok$/.exec(u.pathname);
    if (gk && req.method === 'POST') {
      let b = {}; try { b = await req.json(); } catch { b = {}; }
      const r = await doFetch('/qr/grant-ok/' + gk[1], { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ grant: String((b && b.grant) || '') }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    }
    // A visit that began on a sticker searched a route (public/qrattrib.js). Just a count on the link and day.
    if (u.pathname === '/public/qr-route' && req.method === 'POST') {
      let b = {}; try { b = await req.json(); } catch { b = {}; }
      const r = await doFetch('/scans/route', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code: String((b && b.code) || '') }) });
      return new Response(r.body, { status: r.status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'access-control-allow-origin': '*' } });
    }
    if (u.pathname.startsWith('/public/')) {
      if (req.method === 'POST' && /^\/public\/[^/]+\/handoff$/.test(u.pathname)) {
        return doFetch(u.pathname, { method: 'POST', headers: { 'content-type': 'application/json' }, body: await req.text() });
      }
      return doFetch(u.pathname + u.search, { method: 'GET' });
    }

    return J({ error: 'not found', path: u.pathname }, 404);
  },
};
