// The shop code: one private, no-expiry code the QR link carries. Owners rotate it and choose
// whether the old code keeps working, stops in 7 days, or stops now. Any code can be turned off.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner } from './partner_worker_harness.mjs';

const unlock = (p, slug, code) => p.call('/public/' + slug + '/unlock?code=' + code);

test('owner makes a shop code; the QR link unlocks; the code never shows publicly', async () => {
  const p = makePartner();
  const { owner, shop } = await p.seedShop();
  const r = await p.call('/shop/main-code', { as: owner, json: {} });
  assert.equal(r.status, 201);
  assert.match(r.body.code, /^[0-9A-Z]{8}$/);
  assert.equal(r.body.path, '/p/' + shop.slug + '/go?code=' + r.body.code);
  assert.equal(r.body.old_code, null);
  const b = await p.call('/shop', { as: owner });
  assert.equal(b.body.shop.main_code, r.body.code);
  const code = b.body.codes.find(c => c.code === r.body.code);
  assert.equal(code.expires_at, null);
  assert.equal(code.multi_use, 1);
  assert.equal((await unlock(p, shop.slug, r.body.code)).status, 200);
  const teaser = await p.call('/public/' + shop.slug);
  assert.equal(JSON.stringify(teaser.body).includes(r.body.code), false);
  assert.equal(teaser.body.shop.main_code, undefined);
  const un = await unlock(p, shop.slug, r.body.code);
  assert.equal(un.body.shop.main_code, undefined);
  assert.equal((await unlock(p, shop.slug, 'WRONG1')).status, 403);
});

test('rotating keeps the old code by default, or stops it in 7 days, or now', async () => {
  const p = makePartner();
  const { owner, shop } = await p.seedShop();
  const first = (await p.call('/shop/main-code', { as: owner, json: { code: 'beach01' } })).body;
  assert.equal(first.code, 'BEACH01');
  const kept = (await p.call('/shop/main-code', { as: owner, json: { code: 'BEACH02' } })).body;
  assert.equal(kept.retire, 'keep');
  assert.deepEqual(kept.old_code, { code: 'BEACH01', expires_at: null, off: false });
  assert.equal((await unlock(p, shop.slug, 'BEACH01')).status, 200);
  assert.equal((await unlock(p, shop.slug, 'BEACH02')).status, 200);
  const week = (await p.call('/shop/main-code', { as: owner, json: { code: 'BEACH03', retire: 'week' } })).body;
  const t = Math.floor(Date.now() / 1000);
  assert.ok(Math.abs(week.old_code.expires_at - (t + 7 * 86400)) < 5);
  assert.equal((await unlock(p, shop.slug, 'BEACH02')).status, 200, 'still works during the 7 days');
  p.db.prepare('UPDATE codes SET expires_at=? WHERE code=?').run(t - 1, 'BEACH02');
  assert.equal((await unlock(p, shop.slug, 'BEACH02')).status, 403);
  const now = (await p.call('/shop/main-code', { as: owner, json: { code: 'BEACH04', retire: 'now' } })).body;
  assert.equal(now.old_code.off, true);
  assert.equal((await unlock(p, shop.slug, 'BEACH03')).status, 403);
  assert.equal((await p.call('/public-code/unlock?code=BEACH03')).status, 403);
  assert.equal((await unlock(p, shop.slug, 'BEACH04')).status, 200);
  assert.equal((await p.call('/shop', { as: owner })).body.shop.main_code, 'BEACH04');
});

test('shop code input is checked and unique', async () => {
  const p = makePartner();
  const { owner } = await p.seedShop();
  assert.equal((await p.call('/shop/main-code', { as: owner, json: { code: 'a!' } })).status, 400);
  await p.call('/shop/codes', { as: owner, json: { code: 'TAKEN1' } });
  assert.equal((await p.call('/shop/main-code', { as: owner, json: { code: 'taken1' } })).status, 409);
  assert.equal((await p.call('/shop/main-code', { json: {} })).status, 401);
});

test('an owner turns any of their codes off; other shops cannot', async () => {
  const p = makePartner();
  const { owner, shop } = await p.seedShop();
  const c = (await p.call('/shop/codes', { as: owner, json: { code: 'DESK1', expires_days: null } })).body.code.code;
  assert.equal((await unlock(p, shop.slug, c)).status, 200);
  const other = await p.seedShop({ name: 'Other', slug: 'othershop', owner: 'other@example.com' });
  assert.equal((await p.call('/shop/codes/' + c + '/off', { as: other.owner, json: {} })).status, 404);
  assert.equal((await unlock(p, shop.slug, c)).status, 200);
  const off = await p.call('/shop/codes/' + c + '/off', { as: owner, json: {} });
  assert.equal(off.status, 200);
  assert.equal((await unlock(p, shop.slug, c)).status, 403);
  const row = (await p.call('/shop', { as: owner })).body.codes.find(x => x.code === c);
  assert.ok(row.revoked_at);
  // Turning off the shop code clears it so the portal offers a new one.
  const m = (await p.call('/shop/main-code', { as: owner, json: { code: 'MAIN77' } })).body;
  await p.call('/shop/codes/' + m.code + '/off', { as: owner, json: {} });
  assert.equal((await p.call('/shop', { as: owner })).body.shop.main_code, '');
});
