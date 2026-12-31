// Golf Cart Map analytics: one shared, privacy-first event schema (used by the Pages Function
// /api/e, the gcm-analytics Worker and the tests). Anything not on these allowlists is dropped.
// Never stored: IP address, user agent, cookies, names, emails, phone numbers, free text,
// coordinates. Location is town level only (the region id the user is looking at). One exception: route_failed carries the
// search's start and end on a 0.01 degree grid (about 0.7 mi), so we can see where searches dead-end.
import { cleanInternal } from './analytics_exclude.js';
export { cleanInternal } from './analytics_exclude.js';
export const EVENTS = {
  session:          ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'utm_term', 'ref', 'landing', 'ft_source', 'ft_medium', 'ft_campaign', 'new_install'],
  town_viewed:      ['how'],
  route_searched:   ['ok', 'risky', 'mode', 'mi', 'reason'],
  route_failed:     ['from', 'to', 'reason', 'mode', 'risky'],
  route_recovery_click:['action'],      // tapped a recovery button on No legal route: action try_lsv or allow_risky   // a search that found no route: start/end rounded to 0.01 degree (about 0.7 mi), town in t
  route_started:    [],
  route_engaged:    [],                 // moved more than 25 ft after Start; once per trip
  route_completed:  ['mi'],
  road_report_filed:['issue'],
  landing_view:     [],
  cta_try_map_click:['position', 'region'],
  app_store_click:  ['position'],       // App Store badge (landing hero + app section)
  play_store_click: ['position'],       // Google Play badge
  testflight_click: ['position'],       // legacy name for app_store_click (cached pages); reports merge it in
  guide_view:       ['page'],           // town guide or /guides/* page opened; page is the normalized path
  guide_cta_click:  ['page', 'target', 'region', 'dest'],  // map / App Store / Play click from a guide page
  region_link_click:['region'],
  partner_click:    ['section'],
  sales_click:      ['section'],
  promo_video:      [],                 // home page shops/dealers video, fired once on play
  compare_link_click:[],
  remember_map_toggle:['on'],
  redirect_to_map:  ['reason'],
  map_open:         ['src', 'shop'],
  // Partner shop activity. Tokens only: shop slug, access code, experience id, affiliate id.
  partner_unlock:   ['shop', 'code'],
  experience_started:['shop', 'ride'],
  experience_finished:['shop', 'ride'],
  affiliate_tap:    ['shop', 'pin'],
  partner_open:     ['shop', 'code'],        // renter opened the unlocked shop map (any visit, not only the first unlock)
  partner_route:    ['shop'],                // renter started a route from "Navigate somewhere else"
  experience_opened:['shop', 'ride'],        // renter tapped a ride card
  stop_opened:      ['shop', 'ride', 'pin'], // renter opened a stop pin; pin is the stop number in the shop's order
  place_opened:     ['shop', 'pin'],         // renter opened a place-to-see pin; pin is the place id
  partner_nav:      ['shop', 'pin'],         // renter tapped "Take me there" on a partner offer or place; pin is its id
  // $1/month paywall funnel. trigger is where the sheet opened from; never an email, price choice or payment id.
  paywall_shown:    ['trigger'],        // the $1/month sheet opened
  paywall_cta_tap:  ['trigger'],        // tapped Subscribe (web) or the iOS link to golfcartmap.com
  paywall_dismiss:  ['trigger'],        // closed the sheet with the X or the backdrop
  paywall_checkout_start:['trigger'],   // asked our server for a Stripe Checkout link (web only)
  paywall_purchase: ['trigger'],        // came back from Stripe and the subscription was confirmed
  paywall_restore:  ['trigger'],        // Restore subscription found an active subscription
};
export const PLATFORMS = ['web', 'ios', 'android', 'carplay'];
const TOKEN = /^[a-z0-9][a-z0-9._-]{0,39}$/;          // utm values, region ids, enums
const SHOP_TOKEN = /^[a-z0-9][a-z0-9._-]{0,47}$/;     // shop slugs (up to 48) and code/ride/pin ids
const HOST = /^[a-z0-9.-]{1,80}$/;                    // referrer host only, never a path
const CELL = /^-?\d{1,3}\.\d{2},-?\d{1,3}\.\d{2}$/;   // 'lat,lon' on a 0.01 degree grid; anything more precise is dropped, not rounded
const ID = /^[A-Za-z0-9-]{8,40}$/;                    // random install / session ids
const ENUMS = {
  how: ['picker', 'auto', 'link', 'restore', 'carplay', 'default'],
  position: ['hero', 'footer', 'region', 'faq', 'town', 'compare', 'app_section'],
  reason: ['no_legal_route', 'no_road_nearby', 'other', 'cookie', 'param', 'hash'],
  src: ['landing', 'direct', 'qr', 'share'],
  section: ['oem', 'shops'],
  issue: ['wrong_speed', 'allow', 'block', 'closed', 'other'],
  mode: ['lsv', 'cart'],
  action: ['try_lsv', 'allow_risky'],
  target: ['map', 'app_store', 'play_store'],
  trigger: ['route_limit', 'golf', 'chargers', 'upgrade_link', 'other'],
};
const GUIDE_RESERVED = new Set(['map', 'golf-cart-maps', 'lsv', 'compare', 'app', 'privacy', 'partner', 'for-rental-shops', 'for-manufacturers', 'road-coverage', 'evolution', 'mfg', 'video', 'p', 's', 'q', 'cart', 'data', 'api', '_preview']);
const SLUG = /^[a-z0-9][a-z0-9-]{0,47}$/;
const PAGE = /^\/(?:guides(?:\/[a-z0-9][a-z0-9-]{0,47}){0,2}|[a-z0-9][a-z0-9-]{0,47}(?:\/[a-z0-9][a-z0-9-]{0,47})?)$/;
const DEST = /^\/(?:[a-z0-9._-]{1,80}\/?){0,6}$/;
function cleanToken(v) { if (typeof v !== 'string') return null; v = v.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 40); return TOKEN.test(v) ? v : null }
function cleanShopToken(v) { if (typeof v !== 'string') return null; v = v.trim().toLowerCase().replace(/\s+/g, '_').slice(0, 48); return SHOP_TOKEN.test(v) ? v : null }
function pathOnly(v) {
  if (typeof v !== 'string') return null;
  v = v.trim();
  if (!v) return null;
  try { if (/^https?:\/\//i.test(v)) v = new URL(v).pathname; } catch (_) { return null }
  v = v.split('#')[0].split('?')[0].toLowerCase();
  if (v.length > 1) v = v.replace(/\/+$/, '');
  return v || '/';
}
function cleanPage(v) {
  const p = pathOnly(v);
  if (!p || p.length > 96 || !PAGE.test(p)) return null;
  const first = p.split('/')[1];
  if (first !== 'guides' && GUIDE_RESERVED.has(first)) return null;
  return p;
}
function cleanDest(v) {
  const p = pathOnly(v);
  if (!p || p.length > 96) return null;
  if (p === '/' || p === '/map' || p.startsWith('/map/')) {
    const rest = p === '/' || p === '/map' ? '' : p.slice(5);
    if (!rest) return p;
    return SLUG.test(rest) ? p : null;
  }
  return DEST.test(p) ? p : null;
}
function cleanProp(k, v) {
  if (k === 'shop' || k === 'code' || k === 'ride' || k === 'pin') return cleanShopToken(v);
  if (k === 'from' || k === 'to') { if (typeof v !== 'string') return null; const [la, lo] = v.split(',').map(Number); return CELL.test(v) && Math.abs(la) <= 90 && Math.abs(lo) <= 180 ? v : null }
  if (k === 'ok' || k === 'risky' || k === 'new_install' || k === 'on') return typeof v === 'boolean' ? v : null;
  if (k === 'mi') { const n = +v; return Number.isFinite(n) && n >= 0 && n < 500 ? Math.round(n * 2) / 2 : null }   // 0.5 mi buckets
  if (k === 'ref') { if (typeof v !== 'string') return null; v = v.toLowerCase().replace(/^www\./, ''); return HOST.test(v) ? v : null }
  if (k === 'landing') { const t = cleanToken(typeof v === 'string' ? v.replace(/^\//, '') || 'home' : null); return t }
  if (k === 'page') return cleanPage(v);
  if (k === 'dest') return cleanDest(v);
  if (ENUMS[k]) return ENUMS[k].includes(v) ? v : null;
  return cleanToken(v);
}
/** Returns a clean event row, or null if the event is not allowed. */
export function sanitize(b) {
  if (!b || typeof b !== 'object' || !Object.prototype.hasOwnProperty.call(EVENTS, b.e)) return null;
  const keys = EVENTS[b.e], p = {};
  const src = b.p && typeof b.p === 'object' && !Array.isArray(b.p) ? b.p : {};
  for (const k of keys) if (k in src) { const v = cleanProp(k, src[k]); if (v !== null && v !== undefined) p[k] = v }
  // Channel set by the client (sim, tf, e2e, ...). Not part of the per-event allowlist.
  // Read top-level or p.internal so the Pages /api/e forward (which only sends p) keeps it.
  const internal = cleanInternal(b.internal != null ? b.internal : src.internal);
  if (internal) p.internal = internal;
  return {
    event: b.e,
    town: cleanToken(b.t),
    platform: PLATFORMS.includes(b.pl) ? b.pl : 'web',
    pwa: b.pwa === true ? 1 : 0,
    iid: typeof b.i === 'string' && ID.test(b.i) ? b.i : null,
    sid: typeof b.s === 'string' && ID.test(b.s) ? b.s : null,
    props: p,
  };
}
