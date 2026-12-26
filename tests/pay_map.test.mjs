// Map subscription ($1/month) unlocks routes, golf, and chargers: price selection, tokens, restore, and the device route counter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  MAP_LOOKUP, MAP_PRICE_ID, MAP_PRODUCT_ID, CHARGER_LOOKUP,
  checkoutPlan, priceFromLookup, priceIdFor, planOfSub, tokenFor, check, sign,
} from '../lib/pay.js';
import { onRequestPost as checkout } from '../functions/api/checkout.js';
import { onRequestPost as restore } from '../functions/api/restore.js';
import { onRequestGet as verify } from '../functions/api/verify.js';
import { onRequestPost as refresh } from '../functions/api/refresh.js';
import { target } from '../functions/index.js';

const require = createRequire(import.meta.url);
const Limit = require('../public/routelimit.js');
const read = (p) => readFileSync(p, 'utf8');
const EXP = () => Math.floor(Date.now() / 1000) + 86400 * 30;
const envBase = {
  STRIPE_SECRET_KEY: 'sk_test_x',
  STRIPE_PRICE_ID: 'price_charger_env',
  STRIPE_MAP_PRICE_ID: 'price_map_env',
  UNLOCK_SIGNING_SECRET: 'test-secret-key',
};
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };

function installFetch(handler) {
  const calls = [];
  const prev = globalThis.fetch;
  globalThis.fetch = async (url, opt = {}) => {
    const u = new URL(url);
    const body = opt.body ? String(opt.body) : '';
    calls.push({ path: u.pathname, search: u.search, method: opt.method, body });
    const hit = await handler(u, body);
    const status = hit.status || 200;
    return { ok: status < 400, status, json: async () => hit.json };
  };
  return { calls, restore() { globalThis.fetch = prev; } };
}
const post = (url, body) => new Request(url, { method: 'POST', headers: body == null ? undefined : { 'Content-Type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) });
function mapSub(over = {}) {
  return { id: 'sub_map', status: 'active', current_period_end: EXP(), metadata: { plan: 'map' }, items: { data: [{ price: { id: MAP_PRICE_ID, lookup_key: MAP_LOOKUP, product: MAP_PRODUCT_ID } }] }, ...over };
}
function chargerSub(over = {}) {
  return { id: 'sub_chg', status: 'active', current_period_end: EXP(), metadata: { plan: 'charger' }, items: { data: [{ price: { id: 'price_charger_env', lookup_key: CHARGER_LOOKUP, product: 'prod_charger' } }] }, ...over };
}

test('every checkout uses the $1/month map price; lookup wins, then STRIPE_MAP_PRICE_ID, then the live price', () => {
  const env = { STRIPE_PRICE_ID: 'price_charger_env', STRIPE_MAP_PRICE_ID: 'price_map_env' };
  assert.equal(priceIdFor(env, 'map', 'price_lookup'), 'price_lookup');
  assert.equal(priceIdFor(env, 'map', ''), 'price_map_env');
  assert.equal(priceIdFor({ STRIPE_PRICE_ID: 'price_charger_env' }, 'map', ''), MAP_PRICE_ID);
  assert.equal(priceIdFor(env, 'charger', 'price_lookup'), 'price_lookup');
  assert.equal(priceIdFor(env, 'charger', ''), 'price_map_env');
  assert.equal(priceIdFor({}, 'charger', ''), MAP_PRICE_ID);
  assert.equal(checkoutPlan({ plan: 'map' }), 'map');
  assert.equal(checkoutPlan({ plan: 'charger' }), 'map');
  assert.equal(checkoutPlan({}), 'map');
  assert.equal(checkoutPlan(null), 'map');
  assert.equal(priceFromLookup({ data: [{ id: 'price_a' }] }), 'price_a');
  assert.equal(priceFromLookup({ data: [] }), '');
});

test('planOfSub tells a map subscription from a charger subscription', () => {
  assert.equal(planOfSub(mapSub(), envBase), 'map');
  assert.equal(planOfSub(chargerSub(), envBase), 'charger');
  const byPrice = mapSub({ metadata: {} });
  assert.equal(planOfSub(byPrice, envBase), 'map');
  const byProduct = { id: 'sub_x', status: 'active', items: { data: [{ price: { id: 'price_other', product: MAP_PRODUCT_ID } }] } };
  assert.equal(planOfSub(byProduct, {}), 'map');
  const idOnly = { id: 'sub_y', status: 'active', items: { data: [{ price: MAP_PRICE_ID }] } };
  assert.equal(planOfSub(idOnly, {}), 'map');
  assert.equal(planOfSub({ id: 'sub_z', status: 'active', items: { data: [{ price: 'price_unknown' }] } }, {}), 'charger');
});

test('checkout plan=map looks up map_unlimited_monthly and never sends the charger price', async () => {
  const seen = installFetch((u) => {
    if (u.pathname.endsWith('/prices')) {
      assert.equal(u.searchParams.get('lookup_keys[]'), MAP_LOOKUP);
      return { json: { data: [{ id: 'price_from_lookup' }] } };
    }
    return { json: { url: 'https://checkout.stripe.com/c/pay/cs_test_map' } };
  });
  try {
    const res = await checkout({ request: post('https://golfcartmap.com/api/checkout', { plan: 'map' }), env: envBase });
    assert.equal(res.status, 200);
    const session = seen.calls.find(c => c.path.endsWith('/checkout/sessions'));
    const form = new URLSearchParams(session.body);
    assert.equal(form.get('line_items[0][price]'), 'price_from_lookup');
    assert.notEqual(form.get('line_items[0][price]'), 'price_charger_env');
    assert.equal(form.get('subscription_data[metadata][plan]'), 'map');
    assert.match(form.get('success_url'), /\/map\?paid=\{CHECKOUT_SESSION_ID\}&plan=map$/);
  } finally { seen.restore(); }
});

test('map checkout falls back when lookup is empty or down, still not the charger price', async () => {
  for (const mode of ['empty', 'down']) {
    const seen = installFetch((u) => {
      if (u.pathname.endsWith('/prices')) {
        if (mode === 'down') return { status: 500, json: { error: { message: 'down' } } };
        return { json: { data: [] } };
      }
      return { json: { url: 'https://checkout.stripe.com/c/pay/cs_test_map' } };
    });
    try {
      const env = mode === 'down' ? { ...envBase, STRIPE_MAP_PRICE_ID: '' } : envBase;
      const res = await checkout({ request: post('https://golfcartmap.com/api/checkout', { plan: 'map' }), env });
      assert.equal(res.status, 200, mode);
      const form = new URLSearchParams(seen.calls.find(c => c.path.endsWith('/checkout/sessions')).body);
      assert.equal(form.get('line_items[0][price]'), mode === 'down' ? MAP_PRICE_ID : 'price_map_env');
      assert.notEqual(form.get('line_items[0][price]'), 'price_charger_env');
    } finally { seen.restore(); }
  }
});

test('charger and empty checkout bodies still use map_unlimited_monthly', async () => {
  for (const body of [{ plan: 'charger' }, {}, null]) {
    const seen = installFetch((u) => {
      if (u.pathname.endsWith('/prices')) {
        assert.equal(u.searchParams.get('lookup_keys[]'), MAP_LOOKUP);
        return { json: { data: [{ id: 'price_from_lookup' }] } };
      }
      return { json: { url: 'https://checkout.stripe.com/c/pay/cs_test_map' } };
    });
    try {
      const res = await checkout({ request: post('https://golfcartmap.com/api/checkout', body), env: envBase });
      assert.equal(res.status, 200);
      const form = new URLSearchParams(seen.calls.find(c => c.path.endsWith('/checkout/sessions')).body);
      assert.equal(form.get('line_items[0][price]'), 'price_from_lookup');
      assert.notEqual(form.get('line_items[0][price]'), 'price_charger_env');
      assert.equal(form.get('subscription_data[metadata][plan]'), 'map');
      assert.match(form.get('success_url'), /\/map\?paid=\{CHECKOUT_SESSION_ID\}&plan=map$/);
    } finally { seen.restore(); }
  }
});

test('verify and refresh stamp the plan; restore by email prefers the $1/month plan', async () => {
  const both = [mapSub(), chargerSub()];
  const seen = installFetch((u) => {
    if (u.pathname.endsWith('/customers')) return { json: { data: [{ id: 'cus_1' }] } };
    if (u.pathname.endsWith('/subscriptions') && !u.pathname.includes('/subscriptions/')) return { json: { data: both } };
    if (u.pathname.includes('/checkout/sessions/cs_map')) return { json: { status: 'complete', payment_status: 'paid', customer_details: { email: 'a@b.co' }, subscription: mapSub() } };
    if (u.pathname.includes('/checkout/sessions/cs_chg')) return { json: { status: 'complete', payment_status: 'paid', customer_details: { email: 'a@b.co' }, subscription: chargerSub() } };
    if (u.pathname.includes('/checkout/sessions/cs_wait')) return { json: { status: 'open', payment_status: 'unpaid', subscription: null } };
    if (u.pathname.endsWith('/subscriptions/sub_map')) return { json: mapSub() };
    if (u.pathname.endsWith('/subscriptions/sub_dead')) return { json: mapSub({ id: 'sub_dead', status: 'canceled' }) };
    return { status: 404, json: { error: { message: 'missing' } } };
  });
  try {
    const mapTok = await (await verify({ request: new Request('https://golfcartmap.com/api/verify?session_id=cs_map'), env: envBase })).json();
    assert.equal(mapTok.plan, 'map');
    assert.equal(mapTok.email, 'a@b.co');
    assert.equal((await check(envBase, mapTok.token)).plan, 'map');
    assert.equal((await check(envBase, mapTok.token)).sub, 'sub_map');
    const chgTok = await (await verify({ request: new Request('https://golfcartmap.com/api/verify?session_id=cs_chg'), env: envBase })).json();
    assert.equal(chgTok.plan, 'charger');
    const bad = await verify({ request: new Request('https://golfcartmap.com/api/verify?session_id=nope'), env: envBase });
    assert.equal(bad.status, 400);
    const unpaid = await verify({ request: new Request('https://golfcartmap.com/api/verify?session_id=cs_wait'), env: envBase });
    assert.equal(unpaid.status, 402);
  } finally { seen.restore(); }

  const again = installFetch((u) => {
    if (u.pathname.endsWith('/customers')) return { json: { data: [{ id: 'cus_1' }] } };
    if (u.pathname.endsWith('/subscriptions')) return { json: { data: [mapSub(), chargerSub()] } };
    if (u.pathname.endsWith('/subscriptions/sub_map')) return { json: mapSub() };
    if (u.pathname.endsWith('/subscriptions/sub_dead')) return { json: { id: 'sub_dead', status: 'canceled', metadata: { plan: 'map' } } };
    return { status: 404, json: { error: { message: 'missing' } } };
  });
  try {
    const mapOnly = await restore({ request: post('https://golfcartmap.com/api/restore', { email: 'A@B.co', plan: 'map' }), env: envBase });
    assert.equal(mapOnly.status, 200);
    const mapBody = await mapOnly.json();
    assert.equal(mapBody.plan, 'map');
    assert.equal((await check(envBase, mapBody.token)).sub, 'sub_map');
    const either = await restore({ request: post('https://golfcartmap.com/api/restore', { email: 'a@b.co' }), env: envBase });
    assert.equal((await check(envBase, (await either.json()).token)).sub, 'sub_map');
    const badEmail = await restore({ request: post('https://golfcartmap.com/api/restore', { email: 'nope', plan: 'map' }), env: envBase });
    assert.equal(badEmail.status, 400);
    const minted = await tokenFor(envBase, mapSub());
    const refreshed = await refresh({ request: post('https://golfcartmap.com/api/refresh', { token: minted.token }), env: envBase });
    assert.equal(refreshed.status, 200);
    assert.equal((await refreshed.json()).plan, 'map');
    const dead = await tokenFor(envBase, mapSub());
    const deadTok = await sign(envBase, { sub: 'sub_dead', exp: EXP(), plan: 'map' });
    const gone = await refresh({ request: post('https://golfcartmap.com/api/refresh', { token: deadTok }), env: envBase });
    assert.equal(gone.status, 402);
    assert.equal((await refresh({ request: post('https://golfcartmap.com/api/refresh', { token: 'nope.sig' }), env: envBase })).status, 401);
    assert.equal(dead.plan, 'map');
    const tampered = minted.token.slice(0, -1) + (minted.token.endsWith('a') ? 'b' : 'a');
    assert.equal(await check(envBase, tampered), null);
  } finally { again.restore(); }

  const chargerOnly = installFetch((u) => {
    if (u.pathname.endsWith('/customers')) return { json: { data: [{ id: 'cus_1' }] } };
    if (u.pathname.endsWith('/subscriptions')) return { json: { data: [chargerSub()] } };
    return { status: 404, json: { error: { message: 'missing' } } };
  });
  try {
    const leftover = await restore({ request: post('https://golfcartmap.com/api/restore', { email: 'a@b.co', plan: 'map' }), env: envBase });
    assert.equal(leftover.status, 200);
    const body = await leftover.json();
    assert.equal(body.plan, 'charger');
    assert.equal((await check(envBase, body.token)).sub, 'sub_chg');
  } finally { chargerOnly.restore(); }
});

test('home page ?upgrade=map opens the map', () => {
  assert.deepEqual(target('https://golfcartmap.com/?upgrade=map', ''), { location: '/map?upgrade=map', reason: 'param' });
  assert.equal(target('https://golfcartmap.com/?utm_source=qr', ''), null);
});

test('route counter stores distinct completed pairs and ignores repeats and bad points', () => {
  const s = mem();
  const a = { lat: 28.90951, lng: -81.97451 }, b = { lat: 28.93302, lng: -81.95902 };
  assert.equal(Limit.note(s, a, b).length, 1);
  assert.equal(Limit.note(s, { lat: 28.909512, lng: -81.974512 }, { lat: 28.933021, lng: -81.959019 }).length, 1);
  assert.equal(Limit.note(s, b, a).length, 2);
  assert.equal(Limit.note(s, null, b).length, 2);
  assert.equal(Limit.used(s), 2);
  assert.equal(Limit.copy(0), '');
  assert.equal(Limit.copy(1), '2 free routes left');
  assert.equal(Limit.copy(2), '1 free route left');
  assert.equal(Limit.copy(3), 'Last free route');
  s.setItem(Limit.KEY, '{');
  assert.deepEqual(Limit.read(s), []);
});

test('partner shop visit writes a 7-day pass and an expired pass does not count', () => {
  const s = mem();
  const now = 1_700_000_000_000;
  const rec = Limit.grantPartner(s, 'BeachMode', now);
  assert.equal(rec.slug, 'beachmode');
  assert.equal(rec.exp, now + 7 * 86400 * 1000);
  assert.deepEqual(Limit.partnerPass(s, now + 1000), rec);
  assert.equal(Limit.partnerPass(s, rec.exp), null);
  assert.equal(Limit.grantPartner(s, '../x', now), null);
  assert.equal(Limit.partnerExempt({ pathname: '/p/beachmode/go', search: '' }), true);
  assert.equal(Limit.partnerExempt({ pathname: '/p.html', search: '?slug=beachmode' }), true);
  assert.equal(Limit.partnerExempt({ pathname: '/map', search: '?r=villages&partner=beachmode' }), true);
  assert.equal(Limit.partnerExempt({ pathname: '/map', search: '?r=villages' }), false);
  assert.equal(Limit.partnerExempt({ pathname: '/partner', search: '' }), false);
});

test('the route gate counts only a drawn route, and the iOS app is not exempt', () => {
  const app = read('public/app.js');
  const routeFn = app.slice(app.indexOf('async function route()'), app.indexOf('async function showRoute'));
  const show = app.slice(app.indexOf('async function showRoute'), app.indexOf('Outside our mapped towns'));
  assert.match(routeFn, /blockRoute\(start,end\)/);
  assert.doesNotMatch(routeFn, /noteRoute/);
  assert.match(show, /noteRoute\(start,end\)/);
  const pay = read('public/pay.js');
  const block = pay.slice(pay.indexOf('function blockRoute'), pay.indexOf('function noteRoute'));
  assert.equal(block.includes('GCM_IOS'), false);
  assert.match(pay, /https:\/\/golfcartmap\.com\/\?upgrade=map/);
  assert.match(pay, /Subscribe on golfcartmap.com \(\$1\/month\)/);
  // guard-change: web paywall button now reads "Subscribe for $1/month" (Max t919u, t920u); price stays $1/month
  assert.match(pay, /Subscribe for \$1\/month/);
  assert.doesNotMatch(pay, /Upgrade for \$1\/month/);
  assert.match(pay, /function sheet\(\)\{close\(\);if\(IOS\)return;/);
  assert.doesNotMatch(pay, /\$10\/year|\$10\/yr|charger_map_yearly|Renews yearly/);
  assert.match(pay, /if\(mapUnlocked\(\)\)return true/);
  const fresh = pay.slice(pay.indexOf('function mapSheet'), pay.indexOf('function blockRoute'));
  assert.equal(fresh.includes('\u2014'), false);
  assert.equal(/\bbeta\b/i.test(fresh), false);
  assert.equal(/verified/i.test(fresh), false);
  // guard-change: value list now reads "Golf course cart policies and course maps" and "Public EV chargers near your route" (Max t919u)
  assert.match(pay, /Golf course cart policies and course maps/);
  assert.match(pay, /Public EV chargers near your route/);
  assert.match(pay, /function mapOpen\(\)\{return FREE_APP\|\|partnerOn\(\)\|\|mapUnlocked\(\)\}/); // guard-change: Android v1.3 is free (Max, Dec 19 2026)
  const showGolf = app.slice(app.indexOf('async function showGolf'), app.indexOf('window.showGolf'));
  // guard-change: Golf courses toggle shows pins for free users; the $1/month sheet opens from a locked course card (Max t848u)
  assert.doesNotMatch(showGolf, /PAY\.mapSheet\(\)/);
  assert.match(app, /function golfUnlock\(\)\{if\(window\.PAY\)PAY\.mapSheet\(\)\}/);
  assert.doesNotMatch(showGolf, /PAY\.unlocked\(\)/);
  assert.doesNotMatch(showGolf, /PAY\.sheet\(\)/);
  assert.match(read('public/p.js'), /grantPartner\(localStorage, slug\)/);
  assert.match(read('public/p.html'), /routelimit\.js/);
  assert.doesNotMatch(read('public/p.html'), /pay\.js/);
  assert.match(read('public/index.html'), /src="routelimit\.js"><\/script><script src="pay\.js"/);
  assert.match(read('public/index.html'), /Free to use\./);
});

// Android v1.3 on Google Play is free (Max, Dec 19 2026): run the real native.js + pay.js in a stub DOM.
import vm from 'node:vm';
function bootPay({ platform = null, search = '' } = {}) {
  const els = {};
  const mk = (id) => ({ id, hidden: false, textContent: '', innerHTML: '', classList: { s: new Set(), toggle(c, on) { on ? this.s.add(c) : this.s.delete(c); }, add(c) { this.s.add(c); }, contains(c) { return this.s.has(c); } }, setAttribute() {}, appendChild() {}, querySelector() { return { onclick: null, parentNode: { insertBefore() {} } }; }, remove() { delete els[id]; }, parentNode: { insertBefore() {} } });
  for (const id of ['cChg', 'cGolf', 'routeLeft']) els[id] = mk(id);
  const listeners = {};
  const store = new Map();
  const document = {
    documentElement: mk('html'),
    body: { appendChild(d) { els[d.id] = d; } },
    getElementById: (id) => els[id] || null,
    createElement: () => { const d = mk('new'); d.remove = () => { delete els[d.id]; }; return d; },
    addEventListener: (t, f) => { (listeners[t] ||= []).push(f); },
  };
  const localStorage = { getItem: k => (store.has(k) ? store.get(k) : null), setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) };
  const window = { localStorage, location: { search, pathname: '/map', hash: '' } };
  if (platform) window.Capacitor = { isNativePlatform: () => true, getPlatform: () => platform };
  window.window = window;
  const ctx = vm.createContext({ window, document, localStorage, location: window.location, history: { replaceState() {} }, URLSearchParams, setTimeout, Date, JSON, Promise, Math, Number, console, fetch: async () => ({ ok: false, status: 0, json: async () => ({}) }) });
  window.GCMRouteLimit = Limit;
  vm.runInContext(read('public/native.js'), ctx);
  vm.runInContext(read('public/pay.js'), ctx);
  for (const f of listeners.DOMContentLoaded || []) f();
  return { window, els, store, ls: localStorage };
}

test('Android native v1.3 is free and unlocked; web and iOS still enforce the 3-route gate', () => {
  const a = { lat: 28.90951, lng: -81.97451 };
  for (const platform of [null, 'web', 'ios']) {
    const h = bootPay({ platform });
    for (let i = 0; i < 3; i++) { assert.equal(h.window.PAY.blockRoute(), false, String(platform)); Limit.note(h.ls, { lat: a.lat + i / 100, lng: a.lng }, a); }
    assert.equal(h.window.PAY.uses(), 3);
    assert.equal(h.window.PAY.mapOpen(), false, String(platform));
    assert.equal(h.window.PAY.unlocked(), false, String(platform));
    assert.equal(h.window.PAY.blockRoute(), true, String(platform));
    assert.ok(h.els.paySheet, 'gate sheet opens on ' + platform);
    assert.equal(h.els.cGolf.classList.contains('locked'), false, 'golf pins show by default since #208, no chip lock');
  }
  const d = bootPay({ platform: 'android', search: '?upgrade=map' });
  assert.equal(d.window.GCM_ANDROID, true);
  for (let i = 0; i < 6; i++) { assert.equal(d.window.PAY.blockRoute(), false); d.window.PAY.noteRoute({ lat: a.lat + i / 100, lng: a.lng }, a); }
  assert.equal(d.window.PAY.uses(), 0, 'Android never counts free routes');
  assert.equal(d.window.PAY.mapOpen(), true);
  assert.equal(d.window.PAY.unlocked(), true, 'chargers unlocked on Android');
  d.window.PAY.mapSheet();
  d.window.PAY.sheet();
  assert.equal(d.els.paySheet, undefined, 'no upgrade, restore or charger sheet on Android');
  assert.equal(d.els.payThanks, undefined, 'no ?upgrade=map handling on Android');
  assert.equal(d.els.routeLeft.hidden, true);
  assert.equal(d.els.routeLeft.textContent, '');
  assert.equal(d.els.cGolf.classList.contains('locked'), false);
  assert.equal(d.els.cChg.classList.contains('locked'), false);
  const html = read('public/index.html');
  assert.doesNotMatch(html, /\.android-app #cChg/);
});
