// Email sign-in (magic links), self-serve shops, staff invites and the bot create/update routes,
// on the real partner Worker in process (tests/partner_worker_harness.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner } from './partner_worker_harness.mjs';
import { RATE_LIMITS, GENERIC_SENT, slugFromName, magicEmail } from '../lib/partner_auth.js';

const BOT = 'b'.repeat(40);
const REGIONS = [{ id: 'sd', slug: 'sandiego' }, { id: 'myrtle', slug: 'myrtlebeach' }];

function mp(env = {}) {
  return makePartner({
    regions: REGIONS,
    env: { MAILER_URL: 'https://mailer.test', MAILER_KEY: 'k'.repeat(32), BOT_ADMIN_TOKEN: BOT, ...env },
    fetch: async (url, init, outbox) => {
      if (url === 'https://mailer.test/send') {
        outbox.push(JSON.parse(init.body));
        return new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } });
      }
    },
  });
}

const ask = (p, email, ip = '203.0.113.9', extra = {}) =>
  p.call('/auth/email/start', { json: { email, ...extra }, headers: { 'x-partner-client-ip': ip } });

function lastLink(p, to) {
  const m = [...p.outbox].reverse().find(x => x.to[0] === to);
  assert.ok(m, 'no mail to ' + to);
  const link = /href="([^"]+auth\/email\/verify\?token=[a-f0-9]{64})"/.exec(m.html)[1];
  return new URL(link.replace(/&amp;/g, '&'));
}

async function verify(p, link) {
  return p.call('/auth/email/verify' + link.search, {
    method: 'POST', body: 'token=' + link.searchParams.get('token'),
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
  });
}

const cookieOf = res => (res.headers.getSetCookie().find(c => c.startsWith('gcm_partner=')) || '').split(';')[0];

async function signIn(p, email) {
  assert.equal((await ask(p, email)).status, 200);
  const res = await verify(p, lastLink(p, email));
  assert.equal(res.status, 303);
  const cookie = cookieOf(res);
  assert.ok(cookie, 'session cookie');
  return { headers: { cookie } };
}

test('a sign-in link is emailed, opens a confirm page, signs in once, and is stored hashed', async () => {
  const p = mp();
  const r = await ask(p, 'Renter.Owner@Example.com');
  assert.equal(r.status, 200);
  assert.equal(r.body.message, GENERIC_SENT);
  assert.equal(p.outbox.length, 1);
  const mail = p.outbox[0];
  assert.deepEqual(mail.to, ['renter.owner@example.com']);
  assert.match(mail.html, /<a href="https:\/\/golfcartmap\.test\/api\/partner\/auth\/email\/verify\?token=/);
  assert.equal(/\u2014/.test(mail.html + mail.text + mail.subject), false, 'no em dashes');
  const link = lastLink(p, 'renter.owner@example.com');
  const raw = link.searchParams.get('token');
  // Only the hash is stored.
  const rows = p.db.prepare('SELECT * FROM login_tokens').all();
  assert.equal(rows.length, 1);
  assert.notEqual(rows[0].token_hash, raw);
  assert.equal(JSON.stringify(rows).includes(raw), false);
  assert.ok(rows[0].expires_at - rows[0].created_at <= 15 * 60);
  // GET only shows the button; it does not use the link or sign in.
  const page = await p.call('/auth/email/verify' + link.search);
  assert.equal(page.status, 200);
  assert.match(page.body, /<form method="post"/);
  assert.equal(page.headers.get('set-cookie'), null);
  const ok = await verify(p, link);
  assert.equal(ok.status, 303);
  assert.equal(ok.headers.get('location'), 'https://golfcartmap.test/partner');
  const cookie = cookieOf(ok);
  assert.match(ok.headers.getSetCookie()[0], /HttpOnly; Secure; SameSite=Lax/);
  const me = await p.call('/auth/me', { headers: { cookie } });
  assert.equal(me.body.user.email, 'renter.owner@example.com');
  assert.equal(me.body.user.super, false);
  assert.equal(me.body.shop, null);
  // Reuse is refused.
  const again = await verify(p, link);
  assert.equal(again.status, 303);
  assert.equal(again.headers.get('location'), 'https://golfcartmap.test/partner?login_error=used');
  assert.equal(cookieOf(again), '');
});

test('an expired or made-up link does not sign in', async () => {
  const p = mp();
  await ask(p, 'late@example.com');
  const link = lastLink(p, 'late@example.com');
  p.db.prepare('UPDATE login_tokens SET expires_at=?').run(Math.floor(Date.now() / 1000) - 1);
  const res = await verify(p, link);
  assert.equal(res.headers.get('location'), 'https://golfcartmap.test/partner?login_error=expired');
  assert.equal(cookieOf(res), '');
  const fake = await p.call('/auth/email/verify', { method: 'POST', body: 'token=' + 'a'.repeat(64), headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(fake.headers.get('location'), 'https://golfcartmap.test/partner?login_error=invalid');
  const junk = await p.call('/auth/email/verify?token=nothex');
  assert.match(junk.body, /not valid/);
});

test('the answer is the same for an owner, a new address, and a throttled address', async () => {
  const p = mp();
  await p.seedShop({ owner: 'owner@example.com' });
  const a = await ask(p, 'owner@example.com');
  const b = await ask(p, 'nobody@example.com');
  assert.deepEqual(a.body, b.body);
  assert.equal(a.status, b.status);
  for (let i = 0; i < RATE_LIMITS.email.limit; i++) await ask(p, 'busy@example.com', '198.51.100.' + i);
  const sent = p.outbox.filter(m => m.to[0] === 'busy@example.com').length;
  assert.equal(sent, RATE_LIMITS.email.limit);
  const over = await ask(p, 'busy@example.com', '198.51.100.200');
  assert.equal(over.status, 200);
  assert.deepEqual(over.body, b.body);
  assert.equal(p.outbox.filter(m => m.to[0] === 'busy@example.com').length, sent, 'no mail past the per-address limit');
  const bad = await ask(p, 'not-an-email');
  assert.equal(bad.status, 400);
});

test('per-IP and global send limits answer 429 and send nothing', async () => {
  const p = mp();
  for (let i = 0; i < RATE_LIMITS.ip.limit; i++) assert.equal((await ask(p, `ip${i}@example.com`, '192.0.2.7')).status, 200);
  const n = p.outbox.length;
  const over = await ask(p, 'one-more@example.com', '192.0.2.7');
  assert.equal(over.status, 429);
  assert.equal(over.body.code, 'rate');
  assert.equal(p.outbox.length, n);
  assert.equal((await ask(p, 'other-ip@example.com', '192.0.2.8')).status, 200);
  // Global cap: fill the current bucket and check the next send is refused.
  const g = p.db.prepare("SELECT k FROM auth_rate WHERE k LIKE 'global:%'").get();
  p.db.prepare('UPDATE auth_rate SET n=? WHERE k=?').run(RATE_LIMITS.global.limit, g.k);
  const capped = await ask(p, 'fresh@example.com', '192.0.2.99');
  assert.equal(capped.status, 429);
});

test('email sign-in is off without the mailer, and health says so', async () => {
  const p = mp({ MAILER_KEY: '' });
  assert.equal((await p.call('/health')).body.email_login, false);
  const r = await ask(p, 'x@example.com');
  assert.equal(r.status, 503);
  assert.equal(p.outbox.length, 0);
  const on = mp();
  assert.equal((await on.call('/health')).body.email_login, true);
  assert.equal((await on.call('/health')).body.dev_auth, true, 'harness opts in; deployed config never does');
});

test('a signed-in user with no shop makes one: slug from the name, hidden until live, one per account', async () => {
  const p = mp();
  const me = await signIn(p, 'michael@example.com');
  const made = await p.call('/shop/create', { ...me, json: { name: 'Beach Golf Cart Rentals & Sales', region_id: 'myrtle', logo_url: 'https://img.example.com/logo.png' } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  assert.equal(made.body.shop.slug, 'beach-golf-cart-rentals-and-sales');
  assert.equal(made.body.shop.owner_email, 'michael@example.com');
  assert.equal(made.body.shop.region_id, 'myrtle');
  assert.equal(made.body.shop.live, false);
  const shop = await p.call('/shop', me);
  assert.equal(shop.status, 200);
  assert.equal(shop.body.shop.id, made.body.shop.id);
  assert.equal((await p.call('/auth/me', me)).body.shop.role, 'owner');
  // Not public until an admin marks it live.
  assert.equal((await p.call('/public/beach-golf-cart-rentals-and-sales')).status, 404);
  await p.call('/shop/codes', { ...me, json: { code: 'WXYZ' } });
  assert.equal((await p.call('/public-code/unlock?code=WXYZ')).status, 403);
  const again = await p.call('/shop/create', { ...me, json: { name: 'Second Shop', region_id: 'sd' } });
  assert.equal(again.status, 409);
  assert.equal(again.body.code, 'has_shop');
  const live = await p.call('/bot/shops/' + made.body.shop.id, { method: 'PATCH', json: { live: true }, headers: { authorization: 'Bearer ' + BOT } });
  assert.equal(live.status, 200);
  assert.equal((await p.call('/public/beach-golf-cart-rentals-and-sales')).status, 200);
  assert.equal((await p.call('/public-code/unlock?code=WXYZ')).status, 200);
});

test('self-serve shop creation checks slug collisions, region and logo', async () => {
  const p = mp();
  await p.seedShop({ slug: 'cartco', name: 'Cart Co' });
  const me = await signIn(p, 'new@example.com');
  const taken = await p.call('/shop/create', { ...me, json: { name: 'Cart Co', slug: 'cartco', region_id: 'sd' } });
  assert.equal(taken.status, 409);
  assert.equal(taken.body.code, 'slug_taken');
  assert.equal(taken.body.suggestion, 'cartco-2');
  const city = await p.call('/shop/create', { ...me, json: { name: 'X', slug: 'myrtlebeach', region_id: 'myrtle' } });
  assert.equal(city.status, 400);
  const region = await p.call('/shop/create', { ...me, json: { name: 'Cart Co', slug: 'cartco-2', region_id: 'atlantis' } });
  assert.equal(region.status, 400);
  const logo = await p.call('/shop/create', { ...me, json: { name: 'Cart Co', slug: 'cartco-2', region_id: 'sd', logo_url: 'http://x.example.com/a.png' } });
  assert.equal(logo.status, 400);
  const ok = await p.call('/shop/create', { ...me, json: { name: 'Cart Co', slug: taken.body.suggestion, region_id: 'sd' } });
  assert.equal(ok.status, 201);
  assert.equal((await p.call('/shop/create', { json: { name: 'Anon', region_id: 'sd' } })).status, 401);
  assert.equal(slugFromName("Mark's Karts"), 'marks-karts');
  assert.equal(slugFromName('30A Carts'), 'shop-30a-carts');
});

test('an owner invites staff by email; staff join through the link and cannot change staff', async () => {
  const p = mp();
  const owner = await signIn(p, 'boss@example.com');
  const made = await p.call('/shop/create', { ...owner, json: { name: 'Sun Carts', region_id: 'sd' } });
  assert.equal(made.status, 201);
  const inv = await p.call('/shop/staff', { ...owner, json: { email: 'Helper@Example.com' } });
  assert.equal(inv.status, 201, JSON.stringify(inv.body));
  assert.equal(inv.body.mail, 'sent');
  const mail = p.outbox.find(m => m.to[0] === 'helper@example.com');
  assert.match(mail.subject, /Sun Carts/);
  assert.deepEqual(mail.reply_to, ['boss@example.com']);
  assert.equal(/\u2014/.test(mail.html + mail.text + mail.subject), false);
  const res = await verify(p, lastLink(p, 'helper@example.com'));
  assert.equal(res.headers.get('location'), 'https://golfcartmap.test/partner?joined=1');
  const staff = { headers: { cookie: cookieOf(res) } };
  const sb = await p.call('/shop', staff);
  assert.equal(sb.status, 200);
  assert.equal(sb.body.shop.id, made.body.shop.id);
  assert.equal((await p.call('/auth/me', staff)).body.shop.role, 'staff');
  const list = await p.call('/shop/staff', staff);
  assert.equal(list.body.members[0].email, 'helper@example.com');
  assert.equal(list.body.members[0].accepted, true);
  const nope = await p.call('/shop/staff', { ...staff, json: { email: 'third@example.com' } });
  assert.equal(nope.status, 403);
  // Staff cannot make a second shop either: they already have one.
  assert.equal((await p.call('/shop/create', { ...staff, json: { name: 'Mine', region_id: 'sd' } })).body.code, 'has_shop');
  const rm = await p.call('/shop/staff/remove', { ...owner, json: { email: 'helper@example.com' } });
  assert.equal(rm.status, 200);
  assert.equal((await p.call('/shop', staff)).status, 404);
  // An outsider gets nothing.
  const other = await signIn(p, 'outsider@example.com');
  assert.equal((await p.call('/shop/staff', other)).status, 404);
});

test('a claim link works through email sign-in too', async () => {
  const p = mp();
  const boss = await p.login('max@golfcartmap.com');
  const made = await p.call('/admin/shops', { as: boss, json: { name: 'Claim Me', slug: 'claimme', region_id: 'sd' } });
  const cl = await p.call('/bot/shops/' + made.body.shop.id + '/claim-link', { method: 'POST', json: {}, headers: { authorization: 'Bearer ' + BOT } });
  assert.equal(cl.status, 201);
  await ask(p, 'claimer@example.com', '203.0.113.1', { invite: cl.body.invite_token });
  const res = await verify(p, lastLink(p, 'claimer@example.com'));
  assert.equal(res.headers.get('location'), 'https://golfcartmap.test/partner?claimed=1');
  const shop = await p.call('/shop', { headers: { cookie: cookieOf(res) } });
  assert.equal(shop.body.shop.slug, 'claimme');
});

test('bot create-shop and update-shop need the bot token and keep the existing routes', async () => {
  const p = mp();
  const body = { name: 'Beach Golf Cart Rentals & Sales', slug: 'beach-golf-cart-rentals', region_id: 'myrtle', logo_url: 'https://img1.example.com/blob.png', owner_email: 'NMB@example.com' };
  assert.equal((await p.call('/bot/shops', { json: body })).status, 401);
  assert.equal((await p.call('/bot/shops', { json: body, headers: { authorization: 'Bearer wrong' + BOT } })).status, 401);
  const short = makePartner({ regions: REGIONS, env: { BOT_ADMIN_TOKEN: 'short' } });
  assert.equal((await short.call('/bot/shops', { json: body, headers: { authorization: 'Bearer short' } })).status, 401);
  const auth = { authorization: 'Bearer ' + BOT };
  const made = await p.call('/bot/shops', { json: body, headers: auth });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const s = made.body.shop;
  assert.equal(s.slug, 'beach-golf-cart-rentals');
  assert.equal(s.owner_email, 'nmb@example.com');
  assert.equal(s.logo_url, 'https://img1.example.com/blob.png');
  assert.equal(s.live, true);
  assert.equal((await p.call('/public/beach-golf-cart-rentals')).status, 200);
  assert.equal((await p.call('/bot/shops', { json: body, headers: auth })).body.code, 'slug_taken');
  assert.equal((await p.call('/bot/shops', { json: { ...body, slug: 'x-y', region_id: 'nowhere' }, headers: auth })).status, 400);
  const found = await p.call('/bot/shops?slug=beach-golf-cart-rentals', { headers: auth });
  assert.equal(found.body.shop.id, s.id);
  const upd = await p.call('/bot/shops/' + s.id, { method: 'PATCH', json: { name: 'BGCR', logo_url: 'https://img1.example.com/new.png', live: false, owner_email: 'evil@example.com' }, headers: auth });
  assert.equal(upd.status, 200);
  assert.equal(upd.body.shop.name, 'BGCR');
  assert.equal(upd.body.shop.logo_url, 'https://img1.example.com/new.png');
  assert.equal(upd.body.shop.live, false);
  assert.equal(upd.body.shop.owner_email, 'nmb@example.com', 'update-shop does not touch the owner');
  assert.equal((await p.call('/public/beach-golf-cart-rentals')).status, 404);
  assert.equal((await p.call('/bot/shops/' + s.id, { method: 'PATCH', json: { owner_email: 'x@example.com' }, headers: auth })).status, 400);
  assert.equal((await p.call('/bot/shops/' + s.id, { method: 'PATCH', json: { logo_url: 'javascript:alert(1)' }, headers: auth })).status, 400);
  assert.equal((await p.call('/bot/shops/' + s.id, { method: 'PATCH', json: { live: true } })).status, 401);
  // The owner signs in by email with no admin step.
  const me = await signIn(p, 'nmb@example.com');
  assert.equal((await p.call('/shop', me)).body.shop.slug, 'beach-golf-cart-rentals');
  // Existing commands still answer.
  assert.equal((await p.call('/bot/shops/' + s.id, { headers: auth })).body.shop.owner_email, 'nmb@example.com');
  assert.equal((await p.call('/bot/shops/' + s.id + '/owner', { json: { email: 'new@example.com' }, headers: auth })).body.shop.owner_email, 'new@example.com');
});

test('sign-in email copy: clickable link, both purposes, no em dashes', () => {
  for (const purpose of ['login', 'staff']) {
    const m = magicEmail({ link: 'https://golfcartmap.com/api/partner/auth/email/verify?token=' + 'a'.repeat(64), purpose, shopName: 'A & B', inviter: 'o@example.com' });
    assert.match(m.html, /<a href="https:\/\/golfcartmap\.com\/api\/partner\/auth\/email\/verify\?token=a{64}"/);
    assert.match(m.text, /https:\/\/golfcartmap\.com\/api\/partner\/auth\/email\/verify/);
    assert.equal(/\u2014/.test(m.html + m.text + m.subject), false);
  }
});
