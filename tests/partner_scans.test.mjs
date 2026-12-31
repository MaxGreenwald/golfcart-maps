// Scan dashboard and Monday digest for partner shops (Max, Dec 14 2026): scans by day per sticker and per
// cart, visits that went on to a route search, the digest numbers and email, and the flag that keeps the
// weekly email off. Real Worker + Durable Object on node:sqlite. Nothing is sent anywhere.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { makePartner } from './partner_worker_harness.mjs';
import {
  cleanRange, dayList, weekRanges, pctChange, buildScanReport, computeDigest, renderDigest, changeText, digestState, dayStr,
} from '../lib/partner_scans.js';

const require = createRequire(import.meta.url);
const QA = require('../public/qrattrib.js');
const BOT = 'b'.repeat(40);
const regions = [{ id: 'sd', slug: 'sandiego' }];
const ORIGIN = 'https://golfcartmap.test';
const MAIL_ON = { WEEKLY_DIGEST: 'on', MAILER_URL: 'https://mailer.test', MAILER_KEY: 'test-key' };
const t0 = Math.floor(Date.UTC(2026, 11, 14, 16, 0) / 1000); // Monday Dec 14 2026, 16:00 UTC
const dayAgo = n => dayStr(t0 - n * 86400);

async function setup(env = {}) {
  const p = makePartner({ env: { BOT_ADMIN_TOKEN: BOT, ...env }, regions });
  const s = await p.seedShop();
  const link = async (as, label) => (await p.call('/shop/qr', { as, json: { label } })).body.link;
  return { p, ...s, link };
}
const seedScans = (p, code, rows, table = 'qr_scans') => {
  for (const [day, n] of rows) p.db.prepare('INSERT INTO ' + table + '(code,day,n) VALUES(?,?,?)').run(code, day, n);
};
const scanNow = (p, code) => p.call('/q/' + code);

test('ranges are 30 or 90 days, and day lists end today', () => {
  assert.equal(cleanRange('90'), 90);
  assert.equal(cleanRange('30'), 30);
  for (const bad of [undefined, '7', '1000', 'abc', -1, 0]) assert.equal(cleanRange(bad), 30);
  const d = dayList(30, t0);
  assert.equal(d.length, 30);
  assert.equal(d[29], '2026-12-14');
  assert.equal(d[0], '2026-11-15');
});

test('digest weeks run Monday to Sunday and always name the last complete week', () => {
  const mon = weekRanges(t0);
  assert.deepEqual(mon.week, { start: '2026-12-07', end: '2026-12-13' });
  assert.deepEqual(mon.prev, { start: '2026-11-30', end: '2026-12-06' });
  assert.equal(mon.key, '2026-12-07');
  const wed = weekRanges(t0 + 2 * 86400), sun = weekRanges(t0 + 6 * 86400);
  assert.equal(wed.key, '2026-12-07');
  assert.equal(sun.key, '2026-12-07');
  assert.equal(weekRanges(t0 + 7 * 86400).key, '2026-12-14');
});

test('percent change: a zero week has no percent, and the words match', () => {
  assert.equal(pctChange(12, 10), 20);
  assert.equal(pctChange(5, 10), -50);
  assert.equal(pctChange(0, 0), 0);
  assert.equal(pctChange(3, 0), null);
  assert.equal(changeText({ now: 12, before: 10, change_pct: 20 }), 'up 20% from last week');
  assert.equal(changeText({ now: 5, before: 10, change_pct: -50 }), 'down 50% from last week');
  assert.equal(changeText({ now: 3, before: 0, change_pct: null }), 'new this week');
  assert.equal(changeText({ now: 4, before: 4, change_pct: 0 }), 'same as last week');
  assert.equal(changeText({ now: 0, before: 0, change_pct: 0 }), '');
});

test('report: per link and per cart series add up, rows outside the window are ignored', () => {
  const links = [{ code: 'aaaaaaaa', label: 'Cart stickers', scans: 40 }, { code: 'bbbbbbbb', label: 'Counter card', scans: 3, disabled: 1 }];
  const r = buildScanReport({
    links,
    scanRows: [{ code: 'aaaaaaaa', day: '2026-12-14', n: 5 }, { code: 'aaaaaaaa', day: '2026-12-13', n: 2 }, { code: 'bbbbbbbb', day: '2026-12-13', n: 1 }, { code: 'aaaaaaaa', day: '2026-01-01', n: 99 }],
    routeRows: [{ code: 'aaaaaaaa', day: '2026-12-14', n: 3 }, { code: 'zzzzzzzz', day: '2026-12-14', n: 50 }],
    carts: [{ code: 'C7', cart: '7', uses: 9 }, { code: 'C2', cart: '2', uses: 1 }],
    cartRows: [{ code: 'C7', day: '2026-12-12', n: 2 }, { code: 'C2', day: '2026-12-14', n: 1 }],
    days: 30, nowSec: t0,
  });
  assert.equal(r.totals.scans, 8);
  assert.equal(r.totals.routes, 3);
  assert.equal(r.totals.route_rate, 38);
  assert.equal(r.totals.unlocks, 3);
  assert.equal(r.daily.length, 30);
  assert.equal(r.daily[29].scans, 5);
  assert.equal(r.links[0].code, 'aaaaaaaa');
  assert.equal(r.links[0].series.length, 30);
  assert.equal(r.links[0].scans, 7);
  assert.equal(r.links[0].scans_all_time, 40);
  assert.equal(r.links[1].disabled, true);
  assert.deepEqual(r.carts.map(c => [c.cart, c.unlocks, c.unlocks_all_time]), [['7', 2, 9], ['2', 1, 1]]);
});

test('digest numbers: this week vs last, top stickers, busiest carts, no activity flag', () => {
  const shop = { id: 's1', slug: 'x-carts', name: 'X Carts' };
  const links = [{ code: 'aaaaaaaa', label: 'Cart stickers' }, { code: 'bbbbbbbb', label: 'Front desk' }, { code: 'cccccccc', label: 'Idle' }];
  const d = computeDigest({
    shop, links, nowSec: t0,
    scanRows: [
      { code: 'aaaaaaaa', day: '2026-12-08', n: 10 }, { code: 'aaaaaaaa', day: '2026-12-02', n: 5 },
      { code: 'bbbbbbbb', day: '2026-12-10', n: 4 }, { code: 'bbbbbbbb', day: '2026-12-14', n: 100 },
    ],
    routeRows: [{ code: 'aaaaaaaa', day: '2026-12-09', n: 6 }],
    cartRows: [{ cart: '7', day: '2026-12-11', n: 3 }, { cart: '7', day: '2026-12-12', n: 1 }, { cart: '2', day: '2026-12-11', n: 1 }],
  });
  assert.deepEqual(d.scans, { now: 14, before: 5, change_pct: 180 });
  assert.equal(d.routes.now, 6);
  assert.deepEqual(d.top.map(t => [t.label, t.scans, t.routes]), [['Cart stickers', 10, 6], ['Front desk', 4, 0]]);
  assert.deepEqual(d.top_carts, [{ cart: '7', unlocks: 4 }, { cart: '2', unlocks: 1 }]);
  assert.equal(d.has_activity, true);
  const none = computeDigest({ shop, links, scanRows: [], routeRows: [], cartRows: [], nowSec: t0 });
  assert.equal(none.has_activity, false);
  assert.deepEqual(none.top, []);
});

test('digest email: escaped, plain words, no phone number, no em dash, link to the portal', () => {
  const shop = { id: 's1', slug: 'x', name: '<b>Sun & Surf</b> "Carts"' };
  const d = computeDigest({
    shop, nowSec: t0, links: [{ code: 'aaaaaaaa', label: '<script>alert(1)<\/script>' }],
    scanRows: [{ code: 'aaaaaaaa', day: '2026-12-08', n: 12 }], routeRows: [{ code: 'aaaaaaaa', day: '2026-12-08', n: 2 }], cartRows: [{ cart: '<i>9</i>', day: '2026-12-08', n: 2 }],
  });
  const m = renderDigest(d, { origin: ORIGIN });
  assert.match(m.subject, /^Your Golf Cart Maps week: 12 sticker scans \(new this week\)$/);
  assert.doesNotMatch(m.html, /<script>|<b>Sun|<i>9/);
  assert.match(m.html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(m.html, /href="https:\/\/golfcartmap\.test\/partner"/);
  assert.match(m.html, /Dec 7 to Dec 13/);
  assert.match(m.text, /Sticker scans: 12/);
  for (const s of [m.subject, m.html, m.text]) {
    assert.doesNotMatch(s, /\u2014|\u2013/);
    assert.doesNotMatch(s, /tel:|\b\d{3}[-. ]\d{3}[-. ]\d{4}\b/);
    assert.doesNotMatch(s, /\bbeta\b/i);
  }
  const quiet = renderDigest(computeDigest({ shop, nowSec: t0, links: [], scanRows: [], routeRows: [], cartRows: [] }));
  assert.match(quiet.html, /No scans yet/);
  assert.equal(quiet.subject, 'Your Golf Cart Maps week: Dec 7 to Dec 13');
});

test('the weekly email is off unless WEEKLY_DIGEST is on and the mailer is set up', () => {
  assert.equal(digestState({}).on, false);
  assert.equal(digestState({ MAILER_URL: 'https://m', MAILER_KEY: 'k' }).on, false);
  assert.equal(digestState({ WEEKLY_DIGEST: 'on' }).on, false);
  assert.equal(digestState({ WEEKLY_DIGEST: 'yes', MAILER_URL: 'https://m', MAILER_KEY: 'k' }).on, false);
  assert.equal(digestState(MAIL_ON).on, true);
});

test('portal: scans land per sticker per day, the owner sees them, nobody else does', async () => {
  const { p, owner, link } = await setup();
  const a = await link(owner, 'Cart stickers'), b = await link(owner, 'Front desk');
  for (let i = 0; i < 3; i++) assert.equal((await scanNow(p, a.code)).status, 302);
  await scanNow(p, b.code);
  seedScans(p, a.code, [[dayAgo(5), 4], [dayAgo(40), 7], [dayAgo(95), 9]]);
  const r30 = await p.call('/shop/scans', { as: owner });
  assert.equal(r30.status, 200);
  assert.equal(r30.body.days, 30);
  assert.equal(r30.body.totals.scans, 3 + 1 + 4);
  assert.equal(r30.body.links.find(l => l.code === a.code).scans, 7);
  const r90 = (await p.call('/shop/scans?days=90', { as: owner })).body;
  assert.equal(r90.days, 90);
  assert.equal(r90.daily.length, 90);
  assert.equal(r90.links.find(l => l.code === a.code).scans, 14);
  assert.equal((await p.call('/shop/scans?days=400', { as: owner })).body.days, 30);
  assert.equal((await p.call('/shop/scans')).status, 401);
  const stranger = await p.login('other@example.com');
  assert.notEqual((await p.call('/shop/scans', { as: stranger })).status, 200);
});

test('a route search after a sticker scan is counted once per link and day, nothing else is stored', async () => {
  const { p, owner, link } = await setup();
  const a = await link(owner, 'Cart stickers');
  await scanNow(p, a.code);
  const post = code => p.call('/public/qr-route', { json: { code } });
  assert.equal((await post(a.code)).status, 200);
  assert.equal((await post(a.code.toUpperCase())).status, 200);
  const rep = (await p.call('/shop/scans', { as: owner })).body;
  assert.equal(rep.totals.routes, 2);
  assert.equal(rep.links[0].routes, 2);
  assert.equal(rep.totals.route_rate, 100);
  assert.equal((await post('nope')).status, 400);
  assert.equal((await post('')).status, 400);
  assert.equal((await post('abcd2345')).status, 404, 'unknown code');
  assert.deepEqual(p.db.prepare("SELECT name FROM pragma_table_info('qr_routes') ORDER BY cid").all().map(r => r.name), ['code', 'day', 'n']);
  await p.call('/shop/qr/' + a.code, { as: owner, method: 'PATCH', json: { disabled: true } });
  assert.equal((await post(a.code)).status, 404, 'a turned-off sticker counts nothing');
});

test('fleet carts: each unlock of a cart code lands on that cart and day', async () => {
  const { p, owner, shop } = await setup();
  const fleet = (await p.call('/shop/fleet', { as: owner, json: { carts: '1-3' } })).body.fleet;
  const c2 = fleet.find(f => f.cart === '2').code;
  for (let i = 0; i < 2; i++) assert.equal((await p.call('/public/' + shop.slug + '/unlock?code=' + c2)).status, 200);
  const rep = (await p.call('/shop/scans', { as: owner })).body;
  assert.deepEqual(rep.carts.map(c => [c.cart, c.unlocks]), [['2', 2], ['1', 0], ['3', 0]]);
  assert.equal(rep.carts[0].unlocks_all_time, 2);
  assert.equal(rep.totals.unlocks, 2);
  assert.equal(rep.carts[0].series[29], 2);
});

test('digest preview: the owner sees their week, the email stays off, staff cannot change the setting', async () => {
  const { p, owner, shop, link } = await setup();
  const a = await link(owner, 'Cart stickers');
  const lastMonday = weekRanges(Date.now() / 1000).week.start;
  seedScans(p, a.code, [[dayStr(Date.parse(lastMonday) / 1000 + 86400), 6]]);
  const j = (await p.call('/shop/digest', { as: owner })).body;
  assert.equal(j.email.on, false);
  assert.match(j.email.reason, /off for now/);
  assert.equal(j.digest.scans.now, 6);
  assert.match(j.subject, /6 sticker scans/);
  assert.match(j.html, /Cart stickers/);
  const page = await p.call('/shop/digest?format=html', { as: owner });
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.headers.get('content-security-policy'), /default-src 'none'/);
  const off = await p.call('/shop/digest-pref', { as: owner, json: { off: true } });
  assert.deepEqual(off.body, { off: true });
  assert.equal((await p.call('/shop/digest', { as: owner })).body.off, true);
  assert.equal((await p.call('/shop/digest')).status, 401);
  assert.equal(shop.slug, 'lajollacartco');
  // staff can read the dashboard but not change the Monday setting
  await p.call('/shop/staff', { as: owner, json: { email: 'helper@example.com' } });
  const staff = await p.login('helper@example.com');
  assert.equal((await p.call('/shop/scans', { as: staff })).status, 200);
  assert.equal((await p.call('/shop/digest-pref', { as: staff, json: { off: false } })).status, 403);
  assert.equal((await p.call('/shop/digest', { as: owner })).body.off, true, 'still off');
});

test('admin preview: only a super-admin lists every shop, and the bot can read one digest', async () => {
  const { p, owner, boss, shop, link } = await setup();
  const a = await link(owner, 'Cart stickers');
  assert.equal((await p.call('/shop/digests', { as: owner })).status, 403);
  const all = await p.call('/shop/digests', { as: boss });
  assert.equal(all.status, 200);
  assert.equal(all.body.shops.length, 1);
  assert.equal(all.body.shops[0].has_owner, true);
  const asBoss = await p.call('/shop/digest?shop_id=' + shop.id, { as: boss });
  assert.equal(asBoss.status, 200);
  const bot = await p.call('/bot/shops/' + shop.id + '/digest', { headers: { authorization: 'Bearer ' + BOT } });
  assert.equal(bot.status, 200);
  assert.match(bot.body.html, /Your week on Golf Cart Maps/);
  assert.equal((await p.call('/bot/shops/' + shop.id + '/digest')).status === 200, false);
  assert.ok(a.code);
});

async function withMail(fn) {
  const sent = [];
  const real = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).startsWith('https://mailer.test/')) { sent.push(JSON.parse(init.body)); return new Response('{"ok":true}'); }
    return new Response('{}', { status: 599 });
  };
  try { await fn(sent); } finally { globalThis.fetch = real; }
  return sent;
}
const run = (p, now = t0) => p.store.fetch(new Request('https://do/scans/digest-run?now=' + now, { method: 'POST', body: '{}' })).then(r => r.json());

test('flag off: the Monday job sends nothing, reads nothing, and leaves no log', async () => {
  const { p, owner, link } = await setup();
  const a = await link(owner, 'Cart stickers');
  seedScans(p, a.code, [['2026-12-08', 5]]);
  const sent = await withMail(async () => {
    const r = await run(p);
    assert.equal(r.ran, false);
    assert.equal(r.sent, 0);
    const { default: worker } = await import('../workers/partner/src/index.js');
    await worker.scheduled({}, p.env);
  });
  assert.equal(sent.length, 0);
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM digest_log').get().n, 0);
});

test('flag on: one email per shop per week to the owner, never twice, skips quiet and opted-out shops', async () => {
  const { p, owner, shop, link } = await setup(MAIL_ON);
  const a = await link(owner, 'Cart stickers');
  seedScans(p, a.code, [['2026-12-08', 5], ['2026-12-01', 2]]);
  const sent = await withMail(async () => {
    const r1 = await run(p);
    assert.deepEqual([r1.ran, r1.sent, r1.failed], [true, 1, 0]);
    const r2 = await run(p);
    assert.equal(r2.sent, 0, 'the same week is never sent twice');
    const r3 = await run(p, t0 + 7 * 86400);
    assert.equal(r3.sent, 1, 'a quiet week right after a busy one still gets its summary');
    const r4 = await run(p, t0 + 14 * 86400);
    assert.equal(r4.sent, 0, 'two quiet weeks in a row send nothing');
  });
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[0].to, ['owner@example.com']);
  assert.match(sent[0].subject, /5 sticker scans/);
  assert.match(sent[0].html, /Cart stickers/);
  assert.equal(p.db.prepare('SELECT status FROM digest_log WHERE shop_id=?').get(shop.id).status, 'sent');
  // opted out
  p.db.prepare('DELETE FROM digest_log').run();
  await p.call('/shop/digest-pref', { as: owner, json: { off: true } });
  const none = await withMail(async () => { assert.equal((await run(p)).sent, 0); });
  assert.equal(none.length, 0);
  // opted back in, no owner email
  await p.call('/shop/digest-pref', { as: owner, json: { off: false } });
  p.db.prepare("UPDATE shops SET owner_email='' WHERE id=?").run(shop.id);
  const noOwner = await withMail(async () => { assert.equal((await run(p)).sent, 0); });
  assert.equal(noOwner.length, 0);
});

test('flag on but the mailer is down: the shop-week is marked failed, not retried into a double send', async () => {
  const { p, owner, shop, link } = await setup(MAIL_ON);
  const a = await link(owner, 'Cart stickers');
  seedScans(p, a.code, [['2026-12-08', 5]]);
  const real = globalThis.fetch;
  globalThis.fetch = async () => new Response('{"ok":false}', { status: 500 });
  try {
    const r = await run(p);
    assert.deepEqual([r.sent, r.failed], [0, 1]);
    assert.equal((await run(p)).failed, 0);
  } finally { globalThis.fetch = real; }
  assert.equal(p.db.prepare('SELECT status FROM digest_log WHERE shop_id=?').get(shop.id).status, 'failed');
});

test('browser attribution: remembers the sticker code per tab, sends one number, honors do not track', async () => {
  const store = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)) }; };
  const ss = store();
  const sent = [];
  const post = (u, b) => { sent.push([u, b]); return Promise.resolve({}); };
  assert.equal(QA.routed({ ss, post }), 'none', 'no sticker visit yet');
  assert.equal(QA.remember(new URLSearchParams('?shop=x&src=qr'), ss), '', 'no code, no attribution');
  assert.equal(QA.remember(new URLSearchParams('?qr=abcd2345'), ss), '', 'a code without a shop is ignored');
  assert.equal(QA.remember(new URLSearchParams('?shop=x&qr=../etc'), ss), '');
  assert.equal(QA.remember(new URLSearchParams('?shop=x&src=qr&qr=AbCd2345'), ss), 'abcd2345');
  assert.equal(QA.routed({ ss, post, optedOut: () => true }), 'off');
  assert.equal(sent.length, 0);
  assert.equal(QA.routed({ ss, post, apiBase: 'https://golfcartmap.com' }), 'sent');
  assert.equal(QA.routed({ ss, post }), 'done', 'once per visit');
  assert.deepEqual(sent, [['https://golfcartmap.com/api/partner/public/qr-route', { code: 'abcd2345' }]]);
  assert.deepEqual(Object.keys(sent[0][1]), ['code'], 'only the code goes out');
  // a failed send never throws into the map
  const ss2 = store();
  QA.remember(new URLSearchParams('?shop=x&qr=abcd2345'), ss2);
  assert.equal(QA.routed({ ss: ss2, post: () => Promise.reject(new Error('offline')) }), 'sent');
});
