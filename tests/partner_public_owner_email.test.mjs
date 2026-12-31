// Public and renter partner responses must not expose owner_email (Max t630u).
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner } from './partner_worker_harness.mjs';

const BOT = 'b'.repeat(64);
const OWNER = 'secret-owner@example.com';
const SLUG = 'lajollacartco';

function assertNoOwnerEmail(body, label) {
  const raw = typeof body === 'string' ? body : JSON.stringify(body);
  assert.equal(Object.prototype.hasOwnProperty.call(body && body.shop ? body.shop : {}, 'owner_email'), false, label + ' shop.owner_email key');
  assert.equal(/\bowner_email\b/.test(raw), false, label + ' owner_email in JSON');
  assert.equal(raw.toLowerCase().includes(OWNER), false, label + ' leaks owner email value');
}

async function setup() {
  const p = makePartner({ env: { BOT_ADMIN_TOKEN: BOT } });
  const { shop, owner, boss } = await p.seedShop({ owner: OWNER });
  const code = await p.call('/shop/codes', { as: owner, json: { code: 'ABCD' } });
  assert.equal(code.status, 201);
  return { p, shop, owner, boss, sid: shop.id, code: 'ABCD' };
}

test('public teaser, unlock, sales, and code unlock omit owner_email; admin and bot still return it', async () => {
  const { p, owner, boss, sid, code } = await setup();

  const teaser = await p.call('/public/' + SLUG);
  assert.equal(teaser.status, 200);
  assert.equal(teaser.body.unlocked, false);
  assert.equal(teaser.body.shop.slug, SLUG);
  assertNoOwnerEmail(teaser.body, 'teaser');

  const unlocked = await p.call('/public/' + SLUG + '/unlock?code=' + code);
  assert.equal(unlocked.status, 200);
  assert.equal(unlocked.body.unlocked, true);
  assertNoOwnerEmail(unlocked.body, 'unlock');

  const bad = await p.call('/public/' + SLUG + '/unlock?code=NOPE1');
  assert.equal(bad.status, 403);
  assert.ok(bad.body.shop);
  assertNoOwnerEmail(bad.body, 'unlock-error');

  const second = await p.call('/shop/codes', { as: owner, json: { code: 'EFGH' } });
  assert.equal(second.status, 201);
  const byCode = await p.call('/public-code/unlock?code=EFGH');
  assert.equal(byCode.status, 200, JSON.stringify(byCode.body));
  assert.equal(byCode.body.unlocked, true);
  assertNoOwnerEmail(byCode.body, 'public-code');

  const once = await p.call('/shop/codes', { as: owner, json: { code: 'ONCE1', multi_use: false } });
  assert.equal(once.status, 201);
  assert.equal((await p.call('/public/' + SLUG + '/unlock?code=ONCE1')).status, 200);
  const used = await p.call('/public/' + SLUG + '/unlock?code=ONCE1');
  assert.equal(used.status, 403);
  assert.ok(used.body.shop);
  assertNoOwnerEmail(used.body, 'unlock-used');

  const salesPatch = await p.call('/shop', { as: owner, method: 'PATCH', json: { sales: { on: true, headline: 'Carts', url: 'https://example.com/buy', reach_mi: 3 } } });
  assert.equal(salesPatch.status, 200, JSON.stringify(salesPatch.body));
  const sales = await p.call('/public/' + SLUG + '/sales');
  assert.equal(sales.status, 200);
  assertNoOwnerEmail(sales.body, 'sales');

  const asOwner = await p.call('/shop', { as: owner });
  assert.equal(asOwner.status, 200);
  assert.equal(asOwner.body.shop.owner_email, OWNER);

  const asAdmin = await p.call('/admin/shops', { as: boss });
  assert.equal(asAdmin.status, 200);
  const adminRow = (asAdmin.body.shops || []).find(s => s.id === sid);
  assert.ok(adminRow, 'admin list missing shop');
  assert.equal(adminRow.owner_email, OWNER);

  const asBot = await p.call('/bot/shops/' + sid, { headers: { authorization: 'Bearer ' + BOT } });
  assert.equal(asBot.status, 200);
  assert.equal(asBot.body.shop.owner_email, OWNER);
});

test('invite peek, quiz, and report public answers omit owner_email', async () => {
  const { p, owner, boss, sid, code } = await setup();

  const link = await p.call('/bot/shops/' + sid + '/claim-link', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + BOT },
  });
  // Shop already has an owner, so a new claim link is refused; peek an unowned shop instead.
  assert.equal(link.status, 409);

  const made = await p.call('/admin/shops', { as: boss, json: { name: 'Open Shop', slug: 'openshop', region_id: 'sd' } });
  assert.equal(made.status, 201);
  const openId = made.body.shop.id;
  const openLink = await p.call('/bot/shops/' + openId + '/claim-link', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + BOT },
  });
  assert.equal(openLink.status, 201);
  const tok = /^\/api\/partner\/claim\/([a-f0-9]{48})$/.exec(openLink.body.path)[1];
  const peek = await p.call('/invite/peek?token=' + tok);
  assert.equal(peek.status, 200);
  assert.equal(peek.body.invite.shop.id, openId);
  assertNoOwnerEmail(peek.body.invite, 'invite-peek');

  await p.call('/shop', { as: owner, method: 'PATCH', json: { quiz_on: true } });
  const quiz = await p.call('/public/' + SLUG + '/quiz', { json: { code, answers: {} } });
  assert.ok(quiz.status === 400 || quiz.status === 403 || quiz.status === 200, 'quiz status ' + quiz.status);
  assert.equal(JSON.stringify(quiz.body).toLowerCase().includes(OWNER), false, 'quiz leaks email');
  assert.equal(/\bowner_email\b/.test(JSON.stringify(quiz.body)), false, 'quiz owner_email key');

  const info = await p.call('/public/' + SLUG + '/report-info');
  assert.equal(info.status, 200);
  assert.equal(JSON.stringify(info.body).includes('owner_email'), false);
  const report = await p.call('/public/' + SLUG + '/report', { json: { code, kind: 'flat' } });
  assert.ok(report.status === 201 || report.status === 400 || report.status === 403, 'report status ' + report.status);
  assert.equal(JSON.stringify(report.body).toLowerCase().includes(OWNER), false, 'report leaks email');
  assert.equal(/\bowner_email\b/.test(JSON.stringify(report.body)), false, 'report owner_email key');
});
