// QR short links (Max t668u): permanent /q/<code> stickers whose target the shop or we can change.
// Redirects (default, custom, unknown, disabled), URL checks, who may change what, the audit log,
// the public popup config, and the bot routes. Real Worker + Durable Object on node:sqlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner } from './partner_worker_harness.mjs';
import { cleanTargetUrl, cleanQrCode, newQrCode, qrCan, defaultTarget, cleanPopup, QR_ALPHABET } from '../lib/partner_qr.js';

const BOT = 'b'.repeat(40);
const ORIGIN = 'https://golfcartmap.test';
const regions = [{ id: 'sd', slug: 'sandiego' }, { id: 'myrtle', slug: 'myrtlebeach' }];

async function setup(extraEnv = {}) {
  const p = makePartner({ env: { BOT_ADMIN_TOKEN: BOT, ...extraEnv }, regions });
  const s = await p.seedShop();
  return { p, ...s };
}
const scan = (p, code, method = 'GET', headers = {}) => p.call('/q/' + code, { method, headers });
const loc = r => r.headers.get('location');

test('codes are short, unguessable, and read cleanly off a sticker', () => {
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const c = newQrCode();
    assert.equal(c.length, 8);
    assert.match(c, /^[a-z2-9]+$/);
    assert.doesNotMatch(c, /[01oli]/);
    seen.add(c);
  }
  assert.equal(seen.size, 500);
  assert.equal(QR_ALPHABET.length, 31);
  assert.equal(cleanQrCode(' AbCd2345 '), 'abcd2345');
  for (const bad of ['', 'abc', 'abcd-234', '../admin', 'abcd0123', 'x'.repeat(17)]) assert.equal(cleanQrCode(bad), '', bad);
});

test('custom URLs: http(s) only, no javascript:, data:, credentials, spaces, or QR loops', () => {
  assert.equal(cleanTargetUrl('https://beachgolfcarts.com/rentals').value, 'https://beachgolfcarts.com/rentals');
  assert.equal(cleanTargetUrl('http://example.com').value, 'http://example.com/');
  for (const bad of [
    'javascript:alert(1)', 'JAVASCRIPT:alert(1)', 'data:text/html,<script>alert(1)</script>', 'ftp://example.com/x',
    'file:///etc/passwd', 'https://user:pw@example.com', 'https://exa mple.com', 'https://example.com/\u0000',
    '//example.com', 'example.com', '', 'https://localhost/', 'https://golfcartmap.com/q/abcd2345',
    'https://www.golfcartmap.com/Q/abcd2345', 'https://' + 'a'.repeat(2000) + '.com', ' \tjavascript:alert(1)',
  ]) assert.ok(cleanTargetUrl(bad).error, 'should refuse: ' + bad.slice(0, 60));
});

test('permission table: staff edits, owner creates and disables, only admins lock and see the audit', () => {
  const open = { locked: false }, locked = { locked: true };
  assert.equal(qrCan('staff', 'edit', open), true);
  assert.equal(qrCan('staff', 'create'), false);
  assert.equal(qrCan('staff', 'disable', open), false);
  assert.equal(qrCan('owner', 'create'), true);
  assert.equal(qrCan('owner', 'disable', open), true);
  assert.equal(qrCan('owner', 'edit', locked), false);
  assert.equal(qrCan('owner', 'lock', open), false);
  assert.equal(qrCan('owner', 'audit'), false);
  assert.equal(qrCan('super', 'edit', locked), true);
  assert.equal(qrCan('super', 'lock', locked), true);
  assert.equal(qrCan('bot', 'audit'), true);
  assert.equal(qrCan('', 'edit', open), false);
  assert.equal(qrCan('renter', 'popup'), false);
});

test('default target: town map path, shop prompt, qr code, location, and auto code entry', () => {
  const shop = { slug: 'beach-golf-cart-rentals', region_id: 'myrtle', return_lat: 33.8361234, return_lon: -78.6512345 };
  assert.equal(defaultTarget({ origin: 'https://golfcartmap.com/', shop, regionSlug: 'myrtlebeach', code: 'abcd2345' }),
    'https://golfcartmap.com/map/myrtlebeach?shop=beach-golf-cart-rentals&src=qr&qr=abcd2345&lat=33.83612&lon=-78.65123&z=15');
  const noLoc = { slug: 'x-shop', region_id: 'sd', return_lat: null, return_lon: null };
  assert.equal(defaultTarget({ origin: 'https://golfcartmap.com', shop: noLoc, regionSlug: '', code: 'abcd2345' }),
    'https://golfcartmap.com/map?r=sd&shop=x-shop&src=qr&qr=abcd2345');
  assert.match(defaultTarget({ origin: 'https://golfcartmap.com', shop: noLoc, regionSlug: 'sandiego', code: 'abcd2345', mainCode: 'BEACH1', codeMode: 'auto' }), /&partner=x-shop&code=BEACH1$/);
  assert.doesNotMatch(defaultTarget({ origin: 'https://golfcartmap.com', shop: noLoc, regionSlug: 'sandiego', code: 'abcd2345', mainCode: 'BEACH1', codeMode: 'ask' }), /code=BEACH1/);
});

test('popup fields are checked', () => {
  assert.deepEqual(cleanPopup({}).value, { headline: '', message: '', show_logo: true, code_mode: 'off' });
  assert.ok(cleanPopup({ headline: 'x'.repeat(81) }).error);
  assert.ok(cleanPopup({ message: 'x'.repeat(241) }).error);
  assert.ok(cleanPopup({ code_mode: 'always' }).error);
  assert.equal(cleanPopup({ code_mode: 'ask', show_logo: false }).value.code_mode, 'ask');
});

test('a scan of a default link 302s to the shop map and counts once; HEAD does not count', async () => {
  const { p, owner, shop } = await setup();
  const made = await p.call('/shop/qr', { as: owner, json: { label: 'Cart stickers' } });
  assert.equal(made.status, 201);
  const code = made.body.link.code;
  assert.equal(made.body.link.short_url, ORIGIN + '/q/' + code);
  assert.equal(made.body.link.target_mode, 'default');
  const r = await scan(p, code);
  assert.equal(r.status, 302, 'never 301: browsers would cache a permanent redirect');
  assert.equal(loc(r), ORIGIN + '/map/sandiego?shop=' + shop.slug + '&src=qr&qr=' + code);
  assert.match(r.headers.get('cache-control'), /no-store/);
  assert.equal((await scan(p, code.toUpperCase())).status, 302, 'codes are case-insensitive');
  await scan(p, code, 'HEAD');
  const list = await p.call('/shop/qr', { as: owner });
  assert.equal(list.body.links[0].scans, 2);
  assert.equal(list.body.links[0].scans_30d, 2);
  assert.ok(list.body.links[0].last_scan_at);
  const days = p.db.prepare('SELECT * FROM qr_scans').all();
  assert.equal(days.length, 1);
  assert.deepEqual(Object.keys(days[0]).sort(), ['code', 'day', 'n'], 'scan log keeps no personal data');
});

test('custom target, back to default, unknown and disabled codes go home', async () => {
  const { p, owner } = await setup();
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  const bad = await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'javascript:alert(1)' } });
  assert.equal(bad.status, 400);
  const noUrl = await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'custom' } });
  assert.equal(noUrl.status, 400);
  const ok = await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://example.com/winter-deal' } });
  assert.equal(ok.status, 200);
  assert.equal(loc(await scan(p, code)), 'https://example.com/winter-deal');
  await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'default' } });
  assert.match(loc(await scan(p, code)), /\/map\/sandiego\?shop=/);
  const list = (await p.call('/shop/qr', { as: owner })).body.links[0];
  assert.equal(list.custom_url, 'https://example.com/winter-deal', 'the custom link is kept for next time');
  const unknown = await scan(p, 'zzzz2345');
  assert.equal(unknown.status, 302);
  assert.equal(loc(unknown), ORIGIN + '/');
  assert.equal(loc(await scan(p, '..%2F..%2Fadmin')), ORIGIN + '/');
  await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { disabled: true } });
  const off = await scan(p, code);
  assert.equal(off.status, 302);
  assert.equal(loc(off), ORIGIN + '/');
  assert.equal(off.headers.get('x-gcm-qr'), 'off');
  await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { disabled: false } });
  assert.match(loc(await scan(p, code)), /\/map\/sandiego/);
});

test('a disabled shop sends its stickers home', async () => {
  const { p, owner, boss, shop } = await setup();
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  await p.call('/admin/shops/' + shop.id, { as: boss, method: 'PATCH', json: { disabled: true } });
  assert.equal(loc(await scan(p, code)), ORIGIN + '/');
});

test('a forged origin header can not turn /q/ into an open redirect', async () => {
  const { p, owner } = await setup();
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  const req = new Request('https://gcm-partner.test/q/zzzz2345', { headers: { 'x-partner-origin': 'https://evil.example' } });
  const { default: worker } = await import('../workers/partner/src/index.js');
  const r = await worker.fetch(req, p.env);
  assert.equal(r.headers.get('location'), 'https://golfcartmap.com/');
  const r2 = await worker.fetch(new Request('https://gcm-partner.test/q/' + code, { headers: { 'x-partner-origin': 'https://evil.example' } }), p.env);
  assert.match(r2.headers.get('location'), /^https:\/\/golfcartmap\.com\/map/);
});

test('location and auto code entry in the default target', async () => {
  const { p, owner, boss, shop } = await setup();
  p.db.prepare('UPDATE shops SET return_lat=?, return_lon=? WHERE id=?').run(32.8455, -117.2731, shop.id);
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  assert.match(loc(await scan(p, code)), /&lat=32\.84550&lon=-117\.27310&z=15$/);
  // auto without a shop code falls back to asking
  await p.call('/shop/qr-popup', { as: owner, json: { code_mode: 'auto' } });
  assert.doesNotMatch(loc(await scan(p, code)), /partner=/);
  assert.equal((await p.call('/public/' + shop.slug + '/popup')).body.popup.code_mode, 'ask');
  const main = (await p.call('/shop/main-code', { as: owner, json: { code: 'SUN2026' } })).body.code;
  assert.match(loc(await scan(p, code)), new RegExp('&partner=' + shop.slug + '&code=' + main + '$'));
  // rotating the shop code repoints every sticker at once, no reprint
  await p.call('/shop/main-code', { as: owner, json: { code: 'FALL2026' } });
  assert.match(loc(await scan(p, code)), /&code=FALL2026$/);
  void boss;
});

test('public popup config: logo, headline, message, code mode; cacheable; no secrets', async () => {
  const { p, owner, boss, shop } = await setup();
  await p.call('/admin/shops/' + shop.id, { as: boss, method: 'PATCH', json: { logo_url: 'https://cdn.example.com/logo.png', color: '#0b6e86' } });
  await p.call('/shop/main-code', { as: owner, json: { code: 'SECRET9' } });
  const save = await p.call('/shop/qr-popup', { as: owner, json: { headline: 'Welcome to the beach!', message: 'Stay on the green roads.', code_mode: 'ask' } });
  assert.equal(save.status, 200);
  const r = await p.call('/public/' + shop.slug + '/popup');
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /public, max-age=300/);
  assert.equal(r.headers.get('access-control-allow-origin'), '*');
  assert.deepEqual(r.body, {
    shop: { slug: shop.slug, name: shop.name, region_id: 'sd', logo_url: 'https://cdn.example.com/logo.png', color: '#0b6e86' },
    popup: { headline: 'Welcome to the beach!', message: 'Stay on the green roads.', code_mode: 'ask' },
  });
  const text = JSON.stringify(r.body);
  for (const secret of ['SECRET9', 'owner@example.com', 'main_code', 'owner_email']) assert.equal(text.includes(secret), false, secret);
  await p.call('/shop/qr-popup', { as: owner, json: { show_logo: false } });
  assert.equal((await p.call('/public/' + shop.slug + '/popup')).body.shop.logo_url, '');
  assert.equal((await p.call('/public/no-such-shop/popup')).status, 404);
  assert.equal((await p.call('/shop/qr-popup', { as: owner, json: { headline: 'x'.repeat(81) } })).status, 400);
  // The plain teaser route still answers as before.
  assert.equal((await p.call('/public/' + shop.slug)).body.unlocked, false);
});

test('other shops can not see or change a link; signed-out users get 401', async () => {
  const { p, owner } = await setup();
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  const other = await p.seedShop({ name: 'Other', slug: 'othershop', owner: 'other@example.com' });
  const r = await p.call('/shop/qr/' + code, { as: other.owner, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://evil.example' } });
  assert.equal(r.status, 404);
  assert.equal((await p.call('/shop/qr', { as: other.owner })).body.links.length, 0);
  assert.equal((await p.call('/shop/qr?shop_id=' + (await p.call('/shop', { as: owner })).body.shop.id, { as: other.owner })).status, 403);
  assert.equal((await p.call('/shop/qr', {})).status, 401);
  assert.equal((await p.call('/shop/qr', { json: {} })).status, 401);
  assert.match(loc(await scan(p, code)), /\/map\/sandiego/);
});

test('staff edit targets and the popup; only the owner creates and disables; locks hold', async () => {
  const { p, owner, boss, shop } = await setup();
  await p.call('/shop/staff', { as: owner, json: { email: 'helper@example.com' } });
  const staff = await p.login('helper@example.com');
  const code = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  const staffList = await p.call('/shop/qr', { as: staff });
  assert.equal(staffList.body.role, 'staff');
  assert.equal(staffList.body.audit, undefined, 'only admins see the history');
  assert.equal((await p.call('/shop/qr', { as: staff, json: {} })).status, 403);
  assert.equal((await p.call('/shop/qr/' + code, { as: staff, method: 'PATCH', json: { disabled: true } })).status, 403);
  assert.equal((await p.call('/shop/qr/' + code, { as: staff, method: 'PATCH', json: { locked: true } })).status, 403);
  assert.equal((await p.call('/shop/qr/' + code, { as: staff, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://example.com/staff' } })).status, 200);
  assert.equal((await p.call('/shop/qr-popup', { as: staff, json: { headline: 'Hi' } })).status, 200);
  assert.equal((await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { locked: true } })).status, 403);
  // super-admin locks it
  const lock = await p.call('/shop/qr/' + code + '?shop_id=' + shop.id, { as: boss, method: 'PATCH', json: { locked: true } });
  assert.equal(lock.status, 200);
  for (const who of [owner, staff]) {
    const r = await p.call('/shop/qr/' + code, { as: who, method: 'PATCH', json: { target_mode: 'default' } });
    assert.equal(r.status, 403);
    assert.match(r.body.error, /locked/);
  }
  assert.equal((await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { disabled: true } })).status, 403);
  assert.equal(loc(await scan(p, code)), 'https://example.com/staff');
  // super can still change it while locked, and unlock it
  assert.equal((await p.call('/shop/qr/' + code + '?shop_id=' + shop.id, { as: boss, method: 'PATCH', json: { target_mode: 'default' } })).status, 200);
  assert.equal((await p.call('/shop/qr/' + code + '?shop_id=' + shop.id, { as: boss, method: 'PATCH', json: { locked: false } })).status, 200);
  assert.equal((await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { label: 'Front desk' } })).status, 200);
  // super-admin acting on the wrong shop id gets nothing
  const other = await p.seedShop({ name: 'Other', slug: 'othershop', owner: 'other@example.com' });
  assert.equal((await p.call('/shop/qr/' + code + '?shop_id=' + other.shop.id, { as: boss, method: 'PATCH', json: { label: 'x' } })).status, 404);
});

test('audit history: who, when, old, new; visible to super-admins and the bot', async () => {
  const { p, owner, boss, shop } = await setup();
  const code = (await p.call('/shop/qr', { as: owner, json: { label: 'Cart stickers' } })).body.link.code;
  await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://example.com/a' } });
  await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://example.com/a' } }); // no-op, no row
  await p.call('/shop/qr/' + code + '?shop_id=' + shop.id, { as: boss, method: 'PATCH', json: { locked: true } });
  await p.call('/shop/qr-popup', { as: owner, json: { headline: 'Hello' } });
  const list = await p.call('/shop/qr?shop_id=' + shop.id, { as: boss });
  assert.equal(list.body.role, 'super');
  const a = list.body.audit;
  assert.deepEqual(a.map(x => x.action), ['popup', 'lock', 'retarget', 'create']);
  const re = a.find(x => x.action === 'retarget');
  assert.equal(re.actor, owner);
  assert.equal(re.code, code);
  assert.deepEqual(re.old, { target_mode: 'default', custom_url: '' });
  assert.deepEqual(re.new, { target_mode: 'custom', custom_url: 'https://example.com/a' });
  assert.ok(Math.abs(re.at - Date.now() / 1000) < 10);
  assert.equal(a.find(x => x.action === 'lock').actor, 'max@golfcartmap.com');
  assert.equal((await p.call('/shop/qr', { as: owner })).body.audit, undefined);
  const bot = await p.call('/bot/shops/' + shop.id + '/qr', { headers: { authorization: 'Bearer ' + BOT } });
  assert.equal(bot.body.audit.length, 4);
});

test('bot routes: create, retarget, lock, popup; token required', async () => {
  const { p, owner, shop } = await setup();
  const auth = { authorization: 'Bearer ' + BOT };
  assert.equal((await p.call('/bot/shops/' + shop.id + '/qr', { json: {} })).status, 401);
  assert.equal((await p.call('/bot/shops/' + shop.id + '/qr', { json: {}, headers: { authorization: 'Bearer wrong' } })).status, 401);
  const made = await p.call('/bot/shops/' + shop.id + '/qr', { json: { label: 'Counter card' }, headers: auth });
  assert.equal(made.status, 201);
  assert.equal(made.body.link.created_by, 'bot');
  const code = made.body.link.code;
  assert.equal(made.body.link.short_url, ORIGIN + '/q/' + code);
  const re = await p.call('/bot/qr/' + code, { method: 'PATCH', json: { target_mode: 'custom', custom_url: 'https://example.com/b', locked: true }, headers: auth });
  assert.equal(re.status, 200);
  assert.deepEqual(re.body.changed.sort(), ['custom_url', 'locked', 'target_mode']);
  assert.equal(loc(await scan(p, code)), 'https://example.com/b');
  assert.equal((await p.call('/shop/qr/' + code, { as: owner, method: 'PATCH', json: { target_mode: 'default' } })).status, 403);
  assert.equal((await p.call('/bot/qr/' + code, { method: 'PATCH', json: { custom_url: 'data:text/html,hi' }, headers: auth })).status, 400);
  const pop = await p.call('/bot/shops/' + shop.id + '/qr-popup', { json: { headline: 'From the bot', code_mode: 'ask' }, headers: auth });
  assert.equal(pop.status, 200);
  assert.equal((await p.call('/public/' + shop.slug + '/popup')).body.popup.headline, 'From the bot');
  assert.equal((await p.call('/bot/qr/zzzz2345', { method: 'PATCH', json: { label: 'x' }, headers: auth })).status, 404);
});

test('a shop can hold up to 25 links; codes never change on edit', async () => {
  const { p, owner } = await setup();
  const first = (await p.call('/shop/qr', { as: owner, json: {} })).body.link.code;
  for (let i = 1; i < 25; i++) assert.equal((await p.call('/shop/qr', { as: owner, json: { label: 'L' + i } })).status, 201);
  assert.equal((await p.call('/shop/qr', { as: owner, json: {} })).status, 400);
  await p.call('/shop/qr/' + first, { as: owner, method: 'PATCH', json: { label: 'Renamed', target_mode: 'custom', custom_url: 'https://example.com' } });
  const list = (await p.call('/shop/qr', { as: owner })).body.links;
  assert.equal(list[0].code, first);
  assert.equal(list[0].label, 'Renamed');
  assert.equal(new Set(list.map(l => l.code)).size, 25);
});

test('saved unlock check: ok while the code works, not ok once it is turned off, never returns the code', async () => {
  const { p, owner, shop } = await setup();
  await p.call('/shop/main-code', { as: owner, json: { code: 'SUN2026' } });
  const un = await p.call('/public/' + shop.slug + '/unlock?code=SUN2026');
  assert.equal(un.status, 200);
  const grant = un.body.grant;
  assert.match(grant, /^[a-f0-9]{16,}$/);
  const uses = () => p.db.prepare('SELECT uses FROM codes WHERE code=?').get('SUN2026').uses;
  const before = uses();
  const chk = (slug, g) => p.call('/public/' + slug + '/qr-grant-ok', { method: 'POST', json: { grant: g } });
  const ok = await chk(shop.slug, grant);
  assert.equal(ok.status, 200);
  assert.deepEqual(ok.body, { ok: true });
  assert.equal(ok.headers.get('cache-control'), 'no-store');
  assert.equal(uses(), before, 'checking a saved unlock counts no code use');
  assert.equal(JSON.stringify(ok.body).includes('SUN2026'), false);
  assert.deepEqual((await chk(shop.slug, 'f'.repeat(48))).body, { ok: false }, 'made-up grant');
  assert.deepEqual((await chk(shop.slug, 'nope')).body, { ok: false }, 'bad format');
  assert.deepEqual((await chk('other-shop', grant)).body, { ok: false }, 'another shop');
  // Rotate the shop code and stop the old one now: the saved unlock stops working.
  await p.call('/shop/main-code', { as: owner, json: { code: 'FALL2026', retire: 'now' } });
  assert.deepEqual((await chk(shop.slug, grant)).body, { ok: false });
  const un2 = await p.call('/public/' + shop.slug + '/unlock?code=FALL2026');
  assert.deepEqual((await chk(shop.slug, un2.body.grant)).body, { ok: true });
});

test('rotating and keeping the old code keeps saved unlocks for the old code', async () => {
  const { p, owner, shop } = await setup();
  await p.call('/shop/main-code', { as: owner, json: { code: 'KEEPME1' } });
  const grant = (await p.call('/public/' + shop.slug + '/unlock?code=KEEPME1')).body.grant;
  await p.call('/shop/main-code', { as: owner, json: { code: 'KEEPME2', retire: 'keep' } });
  assert.deepEqual((await p.call('/public/' + shop.slug + '/qr-grant-ok', { method: 'POST', json: { grant } })).body, { ok: true });
});
