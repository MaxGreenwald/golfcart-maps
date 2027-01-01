// node --test tests/analytics.test.mjs  — event schema / PII guard (lib/analytics.js) and the /api/e proxy (functions/api/e.js)
import test from 'node:test';
import assert from 'node:assert/strict';
import { sanitize, EVENTS, PLATFORMS } from '../lib/analytics.js';
import { sinkFor, onRequestPost } from '../functions/api/e.js';

const base = { v: 1, t: 'sd', pl: 'web', pwa: false, i: '0b9c2a4e-1111-4222-8333-444455556666', s: '1c9c2a4e-1111-4222-8333-444455556666' };

test('internal channel survives sanitize and the /api/e forward, junk does not', () => {
  const once = sanitize({ ...base, e: 'session', internal: 'simulator', p: { utm_source: 'nextdoor' } });
  assert.equal(once.props.internal, 'sim');
  assert.equal(once.props.utm_source, 'nextdoor');
  const twice = sanitize({ e: once.event, t: once.town, pl: once.platform, pwa: false, i: once.iid, s: once.sid, p: once.props });
  assert.equal(twice.props.internal, 'sim');
  assert.equal(sanitize({ ...base, e: 'session', internal: 'Max Greenwald' }).props.internal, undefined);
  assert.equal(sanitize({ ...base, e: 'session', p: { internal: 'tf' } }).props.internal, 'tf');
});

test('route_engaged is allowlisted and keeps no location or distance', () => {
  assert.deepEqual(EVENTS.route_engaged, []);
  const r = sanitize({ ...base, e: 'route_engaged', pl: 'carplay', p: { lat: 32.96, lon: -117.27, mi: 1.2, ok: true } });
  assert.equal(r.event, 'route_engaged');
  assert.equal(r.platform, 'carplay');
  assert.deepEqual(r.props, {});
  assert.equal(sanitize({ ...base, e: 'route_started', p: { mi: 2 } }).props.mi, undefined);
});

test('unknown events are dropped', () => {
  assert.equal(sanitize({ ...base, e: 'pageview' }), null);
  assert.equal(sanitize({ ...base, e: '__proto__' }), null);
  assert.equal(sanitize(null), null);
  assert.equal(sanitize('session'), null);
});

test('only allowlisted props survive; PII never does', () => {
  const r = sanitize({ ...base, e: 'route_searched', p: { ok: true, risky: false, mode: 'lsv', mi: 2.44, reason: 'other',
    email: 'max@example.com', lat: 32.96, lon: -117.27, name: 'Max', phone: '867-5309', from: 'Del Mar Plaza', q: 'my house' } });
  assert.deepEqual(r.props, { ok: true, risky: false, mode: 'lsv', mi: 2.5, reason: 'other' });
  const s = JSON.stringify(r);
  for (const bad of ['@', '32.96', '-117.27', 'Max', '867', 'Plaza', 'house']) assert.ok(!s.includes(bad), `leaked ${bad}`);
});

test('every event has a fixed prop list and no free-text or location keys', () => {
  for (const [e, keys] of Object.entries(EVENTS)) for (const k of keys)
    assert.ok(!/lat|lon|email|name|phone|addr|ip|ua|text|query|q$/.test(k), `${e}.${k}`);
});

test('utm values are short lowercase tokens; anything else is dropped', () => {
  const r = sanitize({ ...base, e: 'session', p: { utm_source: 'Nextdoor', utm_medium: 'Paid Social', utm_campaign: '<script>alert(1)</script>',
    utm_content: 'x'.repeat(80), ref: 'www.Google.com', landing: '/delmar', new_install: true } });
  assert.equal(r.props.utm_source, 'nextdoor');
  assert.equal(r.props.utm_medium, 'paid_social');
  assert.ok(!('utm_campaign' in r.props));
  assert.equal(r.props.utm_content.length, 40);
  assert.equal(r.props.ref, 'google.com');
  assert.equal(r.props.landing, 'delmar');
  assert.equal(r.props.new_install, true);
});

test('referrer keeps the host only, never a path or query', () => {
  assert.ok(!('ref' in sanitize({ ...base, e: 'session', p: { ref: 'https://google.com/search?q=golf+carts' } }).props));
});

test('platforms, towns, ids', () => {
  assert.deepEqual(PLATFORMS, ['web', 'ios', 'android', 'carplay']);
  assert.equal(sanitize({ ...base, e: 'session', pl: 'carplay' }).platform, 'carplay');
  assert.equal(sanitize({ ...base, e: 'session', pl: 'windows' }).platform, 'web');
  assert.equal(sanitize({ ...base, e: 'session', t: 'San Diego, CA 92014' }).town, null);
  assert.equal(sanitize({ ...base, e: 'session', i: 'max@example.com' }).iid, null);
  assert.equal(sanitize({ ...base, e: 'session', s: 'x' }).sid, null);
});

test('enums and numbers are clamped', () => {
  assert.deepEqual(sanitize({ ...base, e: 'road_report_filed', p: { issue: 'wrong_speed' } }).props, { issue: 'wrong_speed' });
  assert.deepEqual(sanitize({ ...base, e: 'road_report_filed', p: { issue: 'the light at 5th is broken' } }).props, {});
  assert.deepEqual(sanitize({ ...base, e: 'route_completed', p: { mi: 9999 } }).props, {});
  assert.deepEqual(sanitize({ ...base, e: 'route_completed', p: { mi: -1 } }).props, {});
  assert.deepEqual(sanitize({ ...base, e: 'route_searched', p: { ok: 'yes' } }).props, {});
});

test('production host goes to the production worker, everything else to preview', () => {
  assert.match(sinkFor('golfcartmap.com', {}), /\/\/gcm-analytics\./);
  assert.match(sinkFor('www.golfcartmap.com', {}), /\/\/gcm-analytics\./);
  assert.match(sinkFor('analytics-v2.golfcart-maps.pages.dev', {}), /gcm-analytics-preview\./);
  assert.match(sinkFor('localhost', {}), /gcm-analytics-preview\./);
  assert.equal(sinkFor('golfcartmap.com', { ANALYTICS_URL: 'https://x/e' }), 'https://x/e');
});

test('/api/e forwards only the sanitized row and always answers 204', async () => {
  const calls = []; const realFetch = globalThis.fetch;
  globalThis.fetch = async (url, o) => { calls.push([url, JSON.parse(o.body)]); return new Response(null, { status: 204 }) };
  try {
    const req = b => new Request('https://analytics-v2.golfcart-maps.pages.dev/api/e', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b) });
    let r = await onRequestPost({ request: req({ ...base, e: 'town_viewed', p: { how: 'picker', email: 'a@b.c' } }), env: {} });
    assert.equal(r.status, 204); assert.equal(calls.length, 1);
    assert.match(calls[0][0], /gcm-analytics-preview/);
    assert.deepEqual(calls[0][1].p, { how: 'picker' });
    for (const b of ['not json', JSON.stringify({ e: 'nope' }), 'x'.repeat(5000)]) { r = await onRequestPost({ request: req(b), env: {} }); assert.equal(r.status, 204) }
    assert.equal(calls.length, 1);
  } finally { globalThis.fetch = realFetch }
});

test('partner shop events keep shop, code, ride and pin tokens and drop everything else', () => {
  const code = sanitize({ ...base, e: 'partner_unlock', t: 'sd', p: { shop: 'BeachMode', code: 'AB12CD3', email: 'a@b.c', lat: 32.8, name: 'Max' } });
  assert.deepEqual(code.props, { shop: 'beachmode', code: 'ab12cd3' });
  assert.ok(!JSON.stringify(code).includes('@'));
  assert.ok(!JSON.stringify(code).includes('32.8'));
  const ride = sanitize({ ...base, e: 'experience_started', p: { shop: 'beach-mode', ride: 'E1E1E1E1E1E1E1E1', note: 'meet at the pier' } });
  assert.deepEqual(ride.props, { shop: 'beach-mode', ride: 'e1e1e1e1e1e1e1e1' });
  const done = sanitize({ ...base, e: 'experience_finished', p: { shop: 'beach-mode', ride: 'e1e1e1e1e1e1e1e1' } });
  assert.equal(done.props.ride, 'e1e1e1e1e1e1e1e1');
  const tap = sanitize({ ...base, e: 'affiliate_tap', p: { shop: 'beach-mode', pin: 'A1A1A1A1A1A1A1A1', offer: '25% off' } });
  assert.deepEqual(tap.props, { shop: 'beach-mode', pin: 'a1a1a1a1a1a1a1a1' });
  assert.equal(sanitize({ ...base, e: 'partner_unlock', p: { shop: 'ok', code: 'not a code!!!' } }).props.code, undefined);
  assert.equal(sanitize({ ...base, e: 'affiliate_tap', p: { shop: 'has spaces' } }).props.shop, 'has_spaces');
});

test('App Store badge event is accepted (and legacy testflight_click still counts)', () => {
  for (const e of ['app_store_click', 'testflight_click']) {
    const r = sanitize({ v: 1, e, pl: 'web', i: 'abcdefgh12', s: 'abcdefgh34', p: { position: 'app_section' } });
    assert.ok(r, e); assert.equal(r.props.position, 'app_section');
  }
});

test('Google Play badge event is accepted', () => {
  const r = sanitize({ v: 1, e: 'play_store_click', pl: 'web', i: 'abcdefgh12', s: 'abcdefgh34', p: { position: 'app_section' } });
  assert.ok(r); assert.equal(r.event, 'play_store_click'); assert.equal(r.props.position, 'app_section');
});

test('guide view and CTA click keep a normalized path and drop query, coordinates, and PII', () => {
  const view = sanitize({ ...base, e: 'guide_view', p: { page: '/PortAransas/?utm_source=nextdoor', email: 'a@b.c' } });
  assert.equal(view.event, 'guide_view');
  assert.deepEqual(view.props, { page: '/portaransas' });
  const area = sanitize({ ...base, e: 'guide_view', p: { page: '/portaransas/port-aransas' } });
  assert.equal(area.props.page, '/portaransas/port-aransas');
  const essay = sanitize({ ...base, e: 'guide_view', p: { page: '/guides/golf-cart-laws-by-state-2026' } });
  assert.equal(essay.props.page, '/guides/golf-cart-laws-by-state-2026');
  const click = sanitize({ ...base, e: 'guide_cta_click', t: 'sd', p: {
    page: '/sandiego/la-jolla', target: 'map', region: 'sandiego',
    dest: '/map/sandiego?lat=32.96&lon=-117.27', lat: 32.96, lon: -117.27, email: 'max@example.com', name: 'Max',
  } });
  assert.deepEqual(click.props, { page: '/sandiego/la-jolla', target: 'map', region: 'sandiego', dest: '/map/sandiego' });
  const store = sanitize({ ...base, e: 'guide_cta_click', p: {
    page: '/guides/golf-cart-laws-by-state-2026', target: 'app_store',
    dest: 'https://apps.apple.com/us/app/golf-cart-maps/id6823958385?uo=4',
  } });
  assert.equal(store.props.dest, '/us/app/golf-cart-maps/id6823958385');
  assert.equal(store.props.target, 'app_store');
  const play = sanitize({ ...base, e: 'guide_cta_click', p: { page: '/portaransas', target: 'play_store', dest: 'https://play.google.com/store/apps/details?id=com.matchimus.golfcartmaps' } });
  assert.equal(play.props.dest, '/store/apps/details');
  const leaked = JSON.stringify(click) + JSON.stringify(store) + JSON.stringify(play);
  for (const bad of ['32.96', '-117.27', '@', 'Max', 'utm_source', 'uo=4', 'com.matchimus']) assert.ok(!leaked.includes(bad), `leaked ${bad}`);
  assert.equal(sanitize({ ...base, e: 'guide_view', p: { page: '/map' } }).props.page, undefined);
  assert.equal(sanitize({ ...base, e: 'guide_view', p: { page: '/privacy' } }).props.page, undefined);
  assert.equal(sanitize({ ...base, e: 'guide_cta_click', p: { page: '/portaransas', target: 'email' } }).props.target, undefined);
  assert.equal(sanitize({ ...base, e: 'guide_cta_click', p: { dest: '/map/sandiego?lat=32.9595' } }).props.dest, '/map/sandiego');
});

test('every data-ev used by the site generators is on the allowlist', async () => {
  const fs = await import('node:fs');
  const files = ['scripts/seo_landing.py', 'scripts/seo_common.py', 'scripts/seo_pages.py', 'scripts/seo_towns.py',
    'scripts/seo_compare.py', 'scripts/seo_hubs.py', 'public/app.js', 'public/carplay.js'];
  for (const f of files) {
    if (!fs.existsSync(f)) continue;
    for (const m of fs.readFileSync(f, 'utf8').matchAll(/data-ev=["'\\]*([a-z_]+)/g)) assert.ok(EVENTS[m[1]], `${f}: ${m[1]} not in EVENTS`);
  }
});

test('route_failed keeps only the reason and start/end cells on a 0.01 degree grid', () => {
  const r = sanitize({ ...base, e: 'route_failed', p: { from: '32.96,-117.27', to: '32.72,-117.16', reason: 'no_legal_route', mode: 'cart', risky: false, lat: 32.9595, name: 'Max' } });
  assert.deepEqual(r.props, { from: '32.96,-117.27', to: '32.72,-117.16', reason: 'no_legal_route', mode: 'cart', risky: false });
  assert.equal(sanitize({ ...base, e: 'route_failed', p: { mode: 'golf_cart' } }).props.mode, undefined);
  assert.equal(sanitize({ ...base, e: 'route_searched', p: { mode: 'lsv' } }).props.mode, 'lsv');
  // anything more precise than the grid, or not a cell at all, is dropped rather than rounded here
  for (const bad of ['32.9595,-117.2655', '32.96,-117.2655', '32.96', 'Del Mar Plaza', '999.00,-117.27', '32.96,-181.00', '32.96, -117.27', 5, null])
    assert.ok(!('from' in sanitize({ ...base, e: 'route_failed', p: { from: bad } }).props), String(bad));
  assert.deepEqual(sanitize({ ...base, e: 'route_failed', p: { reason: 'because I said so' } }).props, {});
  assert.equal(sanitize({ ...base, e: 'route_failed', t: 'sd' }).town, 'sd');
});

test('only route_failed may carry cells; other events never keep from/to', () => {
  for (const e of Object.keys(EVENTS)) if (e !== 'route_failed') assert.ok(!EVENTS[e].includes('from') && !EVENTS[e].includes('to'), e);
  assert.deepEqual(sanitize({ ...base, e: 'route_searched', p: { ok: false, from: '32.96,-117.27' } }).props, { ok: false });
});

test('route_recovery_click keeps only action try_lsv or allow_risky', () => {
  assert.deepEqual(EVENTS.route_recovery_click, ['action']);
  for (const action of ['try_lsv', 'allow_risky']) {
    const r = sanitize({ ...base, e: 'route_recovery_click', t: 'annamaria', p: { action, lat: 27.54, lon: -82.74, from: '27.54,-82.74' } });
    assert.equal(r.event, 'route_recovery_click');
    assert.equal(r.town, 'annamaria');
    assert.deepEqual(r.props, { action });
  }
  const bad = sanitize({ ...base, e: 'route_recovery_click', p: { action: 'my house 27.54' } });
  assert.equal(bad.event, 'route_recovery_click');
  assert.deepEqual(bad.props, {});
  const other = sanitize({ ...base, e: 'route_recovery_click', p: { action: 'report' } });
  assert.deepEqual(other.props, {});
});
