// Self-serve shop claim links and the bot admin token (Max, card t701s3633).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner } from './partner_worker_harness.mjs';
import { signOAuthState, readOAuthState, safeEqual, botAuthorized, claimProblem, CLAIM_TTL_S } from '../lib/partner_claim.js';

const BOT = 'b'.repeat(64);
const GOOGLE = { GOOGLE_CLIENT_ID: 'test-client-id', GOOGLE_CLIENT_SECRET: 'test-client-secret' };
const nowS = () => Math.floor(Date.now() / 1000);
const auth = t => ({ authorization: 'Bearer ' + t });

async function setup(opts = {}) {
  let who = 'claimer@example.com';
  const p = makePartner({
    env: { BOT_ADMIN_TOKEN: BOT },
    fetch: async (url) => {
      if (url.startsWith('https://oauth2.googleapis.com/token')) return Response.json({ access_token: 'atok' });
      if (url.startsWith('https://www.googleapis.com/oauth2/v2/userinfo')) return Response.json({ email: who, name: 'Claimer' });
    },
  });
  const boss = await p.login('max@golfcartmap.com');
  const made = await p.call('/admin/shops', { as: boss, json: { name: 'Open Shop', slug: 'openshop', region_id: 'sd' } });
  assert.equal(made.status, 201);
  // Google keys go on after the shop exists, because mock login is off once Google is set.
  Object.assign(p.env, opts.env || {});
  return { p, boss, sid: made.body.shop.id, setWho: e => { who = e; } };
}
const bot = (p, path, method = 'GET', json, token = BOT) => p.call(path, { method, headers: auth(token), ...(json !== undefined ? { json } : {}) });
const tokenOf = r => /^\/api\/partner\/claim\/([a-f0-9]{48})$/.exec(r.body.path)[1];

test('bot token is required and only reaches the bot routes', async () => {
  const { p, sid } = await setup();
  for (const t of [null, 'wrong', BOT + 'x', BOT.slice(1)]) {
    const headers = t === null ? {} : auth(t);
    assert.equal((await p.call('/bot/shops/' + sid, { headers })).status, 401, String(t));
    assert.equal((await p.call('/bot/shops/' + sid + '/claim-link', { method: 'POST', headers })).status, 401);
    assert.equal((await p.call('/bot/shops/' + sid + '/owner', { headers, json: { email: 'x@y.com' } })).status, 401);
  }
  // Basic auth or a bare token is not a bearer token.
  assert.equal((await p.call('/bot/shops/' + sid, { headers: { authorization: BOT } })).status, 401);
  // A missing or short server secret turns the routes off entirely.
  const off = makePartner({ env: { BOT_ADMIN_TOKEN: '' } });
  assert.equal((await off.call('/bot/shops/' + sid, { headers: auth('') })).status, 401);
  assert.equal(await botAuthorized({ BOT_ADMIN_TOKEN: 'short' }, 'Bearer short'), false);
  // The right token gives no other admin power.
  for (const [path, method, json] of [
    ['/admin/shops', 'GET'], ['/admin/shops', 'POST', { name: 'X', slug: 'xshop' }],
    ['/admin/shops/' + sid, 'PATCH', { owner_email: 'evil@example.com' }],
    ['/admin/shops/' + sid + '/invite', 'POST', {}], ['/admin/shops/' + sid + '/invite/revoke', 'POST', {}],
    ['/shop', 'GET'], ['/invite/accept', 'POST', { token: 'a'.repeat(48) }],
  ]) {
    const r = await bot(p, path, method, json);
    assert.ok(r.status === 401 || r.status === 403, path + ' gave ' + r.status);
  }
  assert.equal((await bot(p, '/bot/shops')).status, 404);
  assert.equal((await bot(p, '/bot/shops/' + sid + '/bundle')).status, 404);
  assert.equal((await bot(p, '/bot/shops/' + sid, 'DELETE')).status, 405);
  const show = await bot(p, '/bot/shops/' + sid);
  assert.equal(show.status, 200);
  assert.deepEqual(Object.keys(show.body.shop).sort(), ['disabled', 'id', 'live', 'logo_url', 'main_code', 'name', 'owner_email', 'region_id', 'slug']);
  assert.equal(show.body.shop.owner_email, '');
  assert.equal(await safeEqual('abc', 'abc'), true);
  assert.equal(await safeEqual('abc', 'abd'), false);
});

test('bot sets and clears owner_email and reads it back', async () => {
  const { p, sid } = await setup();
  const set = await bot(p, '/bot/shops/' + sid + '/owner', 'POST', { email: 'Owner@Example.com ' });
  assert.equal(set.status, 200);
  assert.equal(set.body.shop.owner_email, 'owner@example.com');
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, 'owner@example.com');
  assert.equal((await bot(p, '/bot/shops/' + sid + '/owner', 'POST', { email: 'not an email' })).status, 400);
  const clear = await bot(p, '/bot/shops/' + sid + '/owner', 'POST', { email: '' });
  assert.equal(clear.body.shop.owner_email, '');
  assert.equal((await bot(p, '/bot/shops/ffffffffffffffff')).status, 404);
});

test('a claim link works once, binds any account, and lands the owner in their shop', async () => {
  const { p, sid } = await setup();
  const link = await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST');
  assert.equal(link.status, 201);
  const tok = tokenOf(link);
  assert.match(tok, /^[a-f0-9]{48}$/);
  assert.ok(Math.abs(link.body.expires_at - (nowS() + CLAIM_TTL_S)) < 5);
  // Only the hash is stored.
  assert.equal(p.db.prepare('SELECT count(*) n FROM invites WHERE token=?').get(tok).n, 0);
  const peek = await p.call('/invite/peek?token=' + tok);
  assert.equal(peek.status, 200);
  assert.equal(peek.body.invite.valid, true);
  assert.equal(peek.body.invite.shop.id, sid);
  assert.equal('owner_email' in peek.body.invite.shop, false);
  const owner = await p.login('anyone@gmail.com');
  const ok = await p.call('/invite/accept', { as: owner, json: { token: tok } });
  assert.equal(ok.status, 200);
  assert.equal(ok.body.shop.owner_email, 'anyone@gmail.com');
  assert.equal((await p.call('/shop', { as: owner })).body.shop.id, sid);
  const other = await p.login('second@gmail.com');
  const again = await p.call('/invite/accept', { as: other, json: { token: tok } });
  assert.equal(again.status, 410);
  assert.equal(again.body.code, 'used');
  assert.equal((await p.call('/invite/peek?token=' + tok)).status, 410);
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, 'anyone@gmail.com');
});

test('an expired claim link fails', async () => {
  const { p, sid } = await setup();
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  p.db.prepare('UPDATE invites SET expires_at=? WHERE shop_id=?').run(nowS() - 1, sid);
  const peek = await p.call('/invite/peek?token=' + tok);
  assert.equal(peek.status, 410);
  assert.equal(peek.body.code, 'expired');
  const who = await p.login('late@gmail.com');
  const r = await p.call('/invite/accept', { as: who, json: { token: tok } });
  assert.equal(r.status, 410);
  assert.equal(r.body.code, 'expired');
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, '');
  assert.equal(claimProblem({ created_at: nowS() - CLAIM_TTL_S - 1 }, { owner_email: '' }, nowS()), 'expired');
});

test('a shop that already has an owner cannot be claimed or get a new link', async () => {
  const { p, sid } = await setup();
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  await bot(p, '/bot/shops/' + sid + '/owner', 'POST', { email: 'real@owner.com' });
  const who = await p.login('thief@gmail.com');
  const r = await p.call('/invite/accept', { as: who, json: { token: tok } });
  assert.equal(r.status, 409);
  assert.equal(r.body.code, 'owned');
  assert.match(r.body.error, /already has an owner/);
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, 'real@owner.com');
  assert.equal((await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST')).status, 409);
});

test('admin revoke and reissue turn off the old link', async () => {
  const { p, boss, sid } = await setup();
  const first = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const re = await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST');
  assert.equal(re.body.revoked_previous, 1);
  const second = tokenOf(re);
  assert.equal((await p.call('/invite/peek?token=' + first)).body.code, 'revoked');
  assert.equal((await p.call('/invite/peek?token=' + second)).status, 200);
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.open_claim_links, 1);
  const rv = await bot(p, '/bot/shops/' + sid + '/claim-link/revoke', 'POST');
  assert.equal(rv.status, 200);
  assert.equal(rv.body.revoked, 1);
  assert.equal((await p.call('/invite/peek?token=' + second)).body.code, 'revoked');
  const who = await p.login('x@gmail.com');
  assert.equal((await p.call('/invite/accept', { as: who, json: { token: second } })).status, 410);
  // Super-admin UI uses the same flow: copy link, then revoke.
  const ui = await p.call('/admin/shops/' + sid + '/invite', { as: boss, json: {} });
  assert.equal(ui.status, 201);
  assert.match(ui.body.path, /^\/api\/partner\/claim\/[a-f0-9]{48}$/);
  assert.equal(ui.body.portal_path, '/partner?invite=' + tokenOf(ui));
  assert.equal((await p.call('/invite/peek?token=' + tokenOf(ui))).status, 200);
  assert.equal((await p.call('/admin/shops/' + sid + '/invite/revoke', { as: boss, json: {} })).body.revoked, 1);
  assert.equal((await p.call('/admin/shops/' + sid + '/invite/revoke', { as: who, json: {} })).status, 403);
});

test('two people claiming the same link at once: exactly one wins', async () => {
  const { p, sid } = await setup();
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const people = ['a@gmail.com', 'b@gmail.com', 'c@gmail.com', 'd@gmail.com'];
  for (const e of people) await p.login(e);
  const rs = await Promise.all(people.map(e => p.call('/invite/accept', { as: e, json: { token: tok } })));
  const wins = rs.filter(r => r.status === 200);
  assert.equal(wins.length, 1, JSON.stringify(rs.map(r => r.status)));
  const owner = (await bot(p, '/bot/shops/' + sid)).body.shop.owner_email;
  assert.equal(wins[0].body.shop.owner_email, owner);
  assert.ok(people.includes(owner));
  assert.equal(p.db.prepare('SELECT claimed_email FROM invites WHERE shop_id=?').get(sid).claimed_email, owner);
});

test('a super admin cannot claim, and the link stays usable', async () => {
  const { p, boss, sid } = await setup();
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const r = await p.call('/invite/accept', { as: boss, json: { token: tok } });
  assert.equal(r.status, 400);
  assert.equal((await p.call('/invite/peek?token=' + tok)).status, 200);
});

test('the claim token survives the Google OAuth round trip and auto-claims', async () => {
  const { p, sid, setWho } = await setup({ env: GOOGLE });
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const start = await p.call('/auth/start?invite=' + tok);
  assert.equal(start.status, 302);
  const state = new URL(start.headers.get('location')).searchParams.get('state');
  const nonce = /gcm_oauth_st=([^;]+)/.exec(start.headers.get('set-cookie'))[1];
  assert.equal(state.includes(tok), false, 'token is not readable in plain text in the state');
  setWho('newvisitor@gmail.com');
  const cb = await p.call('/auth/callback?code=c1&state=' + encodeURIComponent(state), { headers: { cookie: 'gcm_oauth_st=' + nonce } });
  assert.equal(cb.status, 302);
  assert.equal(cb.headers.get('location'), 'https://golfcartmap.test/partner?claimed=1');
  assert.ok(cb.headers.getSetCookie().some(c => c.startsWith('gcm_partner=') && !/Max-Age=0/.test(c)));
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, 'newvisitor@gmail.com');
  // Replaying the same state for another account cannot claim again.
  setWho('second@gmail.com');
  const cb2 = await p.call('/auth/callback?code=c2&state=' + encodeURIComponent(state), { headers: { cookie: 'gcm_oauth_st=' + nonce } });
  assert.equal(cb2.headers.get('location'), 'https://golfcartmap.test/partner?claim_error=used');
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, 'newvisitor@gmail.com');
});

test('OAuth callback reports a bad link, and a super admin through a link does not claim', async () => {
  const { p, sid, setWho } = await setup({ env: GOOGLE });
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const go = async (invite, who) => {
    const start = await p.call('/auth/start?invite=' + invite);
    const state = new URL(start.headers.get('location')).searchParams.get('state');
    const nonce = /gcm_oauth_st=([^;]+)/.exec(start.headers.get('set-cookie'))[1];
    setWho(who);
    return p.call('/auth/callback?code=c&state=' + encodeURIComponent(state), { headers: { cookie: 'gcm_oauth_st=' + nonce } });
  };
  assert.equal((await go(tok, 'maxgreenwald.assistant@gmail.com')).headers.get('location'), 'https://golfcartmap.test/partner?claim_error=super');
  assert.equal((await go('f'.repeat(48), 'x@gmail.com')).headers.get('location'), 'https://golfcartmap.test/partner?claim_error=invalid');
  assert.equal((await bot(p, '/bot/shops/' + sid)).body.shop.owner_email, '');
  // No invite: plain sign-in lands on /partner as before.
  assert.equal((await go('', 'plain@gmail.com')).headers.get('location'), 'https://golfcartmap.test/partner');
});

test('OAuth state handling: signed, nonce-bound, expiring, tamper-proof', async () => {
  const secret = 'test-secret', t = nowS(), inv = 'a'.repeat(48);
  const st = await signOAuthState(secret, { nonce: 'n1', invite: inv, nowS: t });
  assert.deepEqual(await readOAuthState(secret, st, 'n1', t), { invite: inv });
  assert.equal(await readOAuthState(secret, st, 'n2', t), null, 'nonce must match the cookie');
  assert.equal(await readOAuthState(secret, st, '', t), null, 'no cookie, no sign-in');
  assert.equal(await readOAuthState('other-secret', st, 'n1', t), null, 'wrong key');
  assert.equal(await readOAuthState(secret, st, 'n1', t + 601), null, 'state expires after 10 minutes');
  const [body, sig] = st.split('.');
  const forged = Buffer.from(JSON.stringify({ n: 'n1', i: 'b'.repeat(48), e: t + 600 })).toString('base64url');
  assert.equal(await readOAuthState(secret, forged + '.' + sig, 'n1', t), null, 'swapped invite fails the signature');
  assert.equal(await readOAuthState(secret, body, 'n1', t), null);
  const none = await signOAuthState(secret, { nonce: 'n1', invite: '', nowS: t });
  assert.deepEqual(await readOAuthState(secret, none, 'n1', t), { invite: '' });
  const junk = await signOAuthState(secret, { nonce: 'n1', invite: '../admin', nowS: t });
  assert.deepEqual(await readOAuthState(secret, junk, 'n1', t), { invite: '' });
  // Tampered state at the Worker is a 400.
  const p = makePartner({ env: GOOGLE });
  const res = await p.call('/auth/callback?code=c&state=' + encodeURIComponent(forged + '.' + sig), { headers: { cookie: 'gcm_oauth_st=n1' } });
  assert.equal(res.status, 400);
});

test('the claim link entry sends a valid link to Google with the token, and a bad one to an error', async () => {
  const { p, sid } = await setup({ env: GOOGLE });
  const tok = tokenOf(await bot(p, '/bot/shops/' + sid + '/claim-link', 'POST'));
  const go = await p.call('/claim/' + tok);
  assert.equal(go.status, 302);
  assert.equal(go.headers.get('location'), 'https://golfcartmap.test/api/partner/auth/start?invite=' + tok);
  // Opening the entry does not use up the link.
  assert.equal((await p.call('/invite/peek?token=' + tok)).status, 200);
  assert.equal((await p.call('/claim/' + 'f'.repeat(48))).headers.get('location'), 'https://golfcartmap.test/partner?claim_error=invalid');
  await bot(p, '/bot/shops/' + sid + '/claim-link/revoke', 'POST');
  assert.equal((await p.call('/claim/' + tok)).headers.get('location'), 'https://golfcartmap.test/partner?claim_error=revoked');
});
