// Sticker orders and printables (Max, Dec 14 2026). Price math from one table plus a configurable
// markup, order requests that only print the shop's own QR links and cart codes, the super admin
// status steps, the Sticker Mule flag (off by default, no network call while off), and rack card and
// placard rules that come only from region rule data. Real Worker + Durable Object on node:sqlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePartner } from './partner_worker_harness.mjs';
import price from '../public/stickerprice.js';
import roadrule from '../public/roadrule.js';
import { cleanStickerOrder, canMove, STATUS_NEXT } from '../lib/partner_stickers.js';
import { stickerMuleState, sendStickerMuleOrder, stickerMulePayload } from '../lib/stickermule.js';
import { printRules, shortCite } from '../lib/partner_printables.js';

const regions = JSON.parse(readFileSync(new URL('../public/data/regions.json', import.meta.url), 'utf8'));
const rules = JSON.parse(readFileSync(new URL('../public/data/rules.json', import.meta.url), 'utf8'));
const SHIP = { ship_name: 'Pat Owner', ship_address: '123 Beach Ave\nLa Jolla, CA 92037' };

async function setup({ env = {}, fetch } = {}) {
  const p = makePartner({ env, regions, fetch });
  const s = await p.seedShop({ patch: { color: '#0b6e86' } });
  const link = await p.call('/shop/qr', { as: s.owner, json: { label: 'Front desk' } });
  assert.equal(link.status, 201, JSON.stringify(link.body));
  const fleet = await p.call('/shop/fleet', { as: s.owner, json: { carts: '1-3', expires_days: null } });
  assert.equal(fleet.status, 201, JSON.stringify(fleet.body));
  return { p, ...s, qr: link.body.link.code, fleet: fleet.body.fleet };
}

test('price: base cost from the table, markup on top, tiers by total stickers', () => {
  const q = price.quote({ product: 'vinyl', size: '3x3', copies: 10, designs: 1, markup_pct: 30 }).quote;
  assert.deepEqual([q.total_stickers, q.unit_cost_cents, q.base_cents, q.markup_cents, q.total_cents], [10, 180, 1800, 540, 2340]);
  const big = price.quote({ product: 'vinyl', size: '3x3', copies: 5, designs: 20, markup_pct: 30 }).quote;
  assert.equal(big.total_stickers, 100);
  assert.equal(big.unit_cost_cents, price.BASE_CENTS['3x3'][2]);
  const refl = price.quote({ product: 'reflective', size: '2x2', copies: 10, designs: 1, markup_pct: 0 }).quote;
  assert.equal(refl.unit_cost_cents, Math.round(price.BASE_CENTS['2x2'][0] * 1.6));
  assert.equal(refl.markup_cents, 0);
  assert.match(price.quote({ product: 'vinyl', size: '3x3', copies: 5, designs: 1 }).error, /start at 10/);
  assert.ok(price.quote({ product: 'gold', size: '3x3', copies: 10, designs: 1 }).error);
  assert.ok(price.quote({ product: 'vinyl', size: '9x9', copies: 10, designs: 1 }).error);
  assert.ok(price.quote({ product: 'vinyl', size: '3x3', copies: 7, designs: 2 }).error);
  assert.equal(price.markupPct(undefined), price.DEFAULT_MARKUP_PCT);
  assert.equal(price.markupPct('45'), 45);
  for (const bad of ['-1', 'abc', '999']) assert.equal(price.markupPct(bad), price.DEFAULT_MARKUP_PCT);
  assert.equal(price.dollars(123456), '$1,234.56');
  // Every size has a cost for every break, cheaper per sticker as the run grows.
  for (const [size, row] of Object.entries(price.BASE_CENTS)) {
    assert.equal(row.length, price.BREAKS.length, size);
    for (let i = 1; i < row.length; i++) assert.ok(row[i] < row[i - 1], size);
  }
});

test('order fields: type, size, copies, picks, and a ship-to are required', () => {
  const ok = { product: 'vinyl', size: '3x3', copies: 10, items: [{ kind: 'qr', ref: 'abcd2345' }, { kind: 'qr', ref: 'ABCD2345' }], ...SHIP };
  const c = cleanStickerOrder(ok);
  assert.equal(c.value.items.length, 1);
  assert.match(cleanStickerOrder({ ...ok, items: [] }).error, /at least one/);
  assert.match(cleanStickerOrder({ ...ok, ship_address: 'short' }).error, /address/);
  assert.match(cleanStickerOrder({ ...ok, ship_name: '' }).error, /Who/);
  assert.match(cleanStickerOrder({ ...ok, ship_phone: '12' }).error, /10-digit/);
  assert.ok(cleanStickerOrder({ ...ok, items: [{ kind: 'qr', ref: '../x' }] }).error);
  assert.ok(cleanStickerOrder({ ...ok, items: [{ kind: 'shop', ref: 'abcd2345' }] }).error);
  assert.ok(canMove('requested', 'approved'));
  assert.ok(!canMove('requested', 'shipped'));
  assert.ok(!canMove('shipped', 'requested'));
  assert.deepEqual(STATUS_NEXT.cancelled, []);
});

test('shop sees its QR links and carts, orders a run, and the server keeps the price', async () => {
  const { p, owner, qr, shop } = await setup({ env: { STICKER_MARKUP_PCT: '50' } });
  const anon = await p.call('/shop/stickers');
  assert.equal(anon.status, 401);
  const g = await p.call('/shop/stickers', { as: owner });
  assert.equal(g.status, 200, JSON.stringify(g.body));
  assert.equal(g.body.catalog.markup_pct, 50);
  assert.deepEqual(g.body.targets.qr.map(x => x.ref), [qr]);
  assert.match(g.body.targets.qr[0].url, new RegExp('/q/' + qr + '$'));
  assert.deepEqual(g.body.targets.carts.map(x => x.cart), ['1', '2', '3']);
  assert.match(g.body.targets.carts[0].url, /\/p\/lajollacartco\/go\?code=[A-Z0-9]+$/);
  const items = [{ kind: 'qr', ref: qr }, ...g.body.targets.carts.map(c => ({ kind: 'cart', ref: c.ref }))];
  // A price sent by the browser is ignored; the server prices from the table.
  const made = await p.call('/shop/stickers', { as: owner, json: { product: 'vinyl', size: '3x3', copies: 5, items, total_cents: 1, markup_pct: 0, ...SHIP } });
  assert.equal(made.status, 201, JSON.stringify(made.body));
  const o = made.body.order;
  const want = price.quote({ product: 'vinyl', size: '3x3', copies: 5, designs: 4, markup_pct: 50 }).quote;
  assert.equal(o.status, 'requested');
  assert.equal(o.total_cents, want.total_cents);
  assert.equal(o.markup_pct, 50);
  assert.deepEqual(o.items.map(i => i.label), ['Front desk', 'Cart 1', 'Cart 2', 'Cart 3']);
  assert.equal(o.color, '#0b6e86');
  const again = await p.call('/shop/stickers', { as: owner });
  assert.equal(again.body.orders.length, 1);
  assert.equal(again.body.orders[0].id, o.id);
  // Another shop's QR code cannot be printed on this shop's order.
  const other = await p.seedShop({ name: 'Other Carts', slug: 'othercarts', owner: 'other@example.com' });
  const theirs = await p.call('/shop/qr', { as: other.owner, json: {} });
  const bad = await p.call('/shop/stickers', { as: owner, json: { product: 'vinyl', size: '3x3', copies: 10, items: [{ kind: 'qr', ref: theirs.body.link.code }], ...SHIP } });
  assert.equal(bad.status, 400);
  assert.match(bad.body.error, /not yours/);
  // A turned-off QR link drops out of the picker and cannot be ordered.
  await p.call('/shop/qr/' + qr, { as: owner, method: 'PATCH', json: { disabled: true } });
  const off = await p.call('/shop/stickers', { as: owner, json: { product: 'vinyl', size: '3x3', copies: 10, items: [{ kind: 'qr', ref: qr }], ...SHIP } });
  assert.equal(off.status, 400);
  assert.ok(shop.id);
});

test('super admin list, status steps, manual fulfillment while Sticker Mule is off (no network)', async () => {
  const calls = [];
  const { p, owner, boss, qr } = await setup({ fetch: async (url) => { calls.push(url); return null; } });
  const made = await p.call('/shop/stickers', { as: owner, json: { product: 'reflective', size: '4x4', copies: 10, items: [{ kind: 'qr', ref: qr }], ...SHIP } });
  const id = made.body.order.id;
  assert.equal((await p.call('/admin/sticker-orders', { as: owner })).status, 403);
  assert.equal((await p.call('/admin/sticker-orders/' + id, { as: owner, json: { status: 'approved' } })).status, 403);
  const list = await p.call('/admin/sticker-orders', { as: boss });
  assert.equal(list.status, 200);
  assert.equal(list.body.printer.stickermule, false);
  assert.equal(list.body.printer.reason, 'flag_off');
  assert.equal(list.body.orders[0].shop_name, 'La Jolla Cart Co');
  assert.equal(list.body.orders[0].ship_address, SHIP.ship_address);
  assert.equal((await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'shipped' } })).status, 409);
  assert.equal((await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'sent_to_printer' } })).status, 409);
  assert.equal((await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'approved' } })).body.order.status, 'approved');
  const sent = await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'sent_to_printer' } });
  assert.equal(sent.body.order.status, 'sent_to_printer');
  assert.equal(sent.body.order.printer, 'manual');
  const shipped = await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'shipped', tracking: 'USPS 9400 1000 0000' } });
  assert.equal(shipped.body.order.status, 'shipped');
  assert.deepEqual(shipped.body.order.history.map(h => h.status), ['requested', 'approved', 'sent_to_printer', 'shipped']);
  const mine = await p.call('/shop/stickers', { as: owner });
  assert.equal(mine.body.orders[0].tracking, 'USPS 9400 1000 0000');
  assert.equal(mine.body.orders[0].status_label, 'Shipped');
  assert.ok(!calls.some(u => /stickermule/i.test(u)), 'no Sticker Mule call while the flag is off');
});

test('Sticker Mule flag: needs flag, key and https URL; sends only on Send to printer', async () => {
  assert.equal(stickerMuleState({}).reason, 'flag_off');
  assert.equal(stickerMuleState({ STICKERMULE_ORDERS: 'on' }).reason, 'no_api_key');
  assert.equal(stickerMuleState({ STICKERMULE_ORDERS: 'on', STICKERMULE_API_KEY: 'k', STICKERMULE_API_URL: 'http://x.test' }).reason, 'no_api_url');
  assert.equal(stickerMuleState({ STICKERMULE_ORDERS: 'on', STICKERMULE_API_KEY: 'k', STICKERMULE_API_URL: 'https://api.stickermule.test/orders' }).on, true);
  const offCall = await sendStickerMuleOrder({}, { id: 'so_1' }, () => { throw new Error('must not call'); });
  assert.equal(offCall.status, 'off');
  const payload = stickerMulePayload({ id: 'so_1', size: '2x2', product: 'vinyl', copies: 2, items: [{ label: 'Cart 1', url: 'https://golfcartmap.com/p/x/go?code=A' }], ship_name: 'Pat', ship_address: '1 A St' });
  assert.equal(payload.width_in, 2);
  assert.equal(payload.items[0].quantity, 2);

  const seen = [];
  let fail = false;
  const env = { STICKERMULE_ORDERS: 'on', STICKERMULE_API_KEY: 'sk_test_key', STICKERMULE_API_URL: 'https://api.stickermule.test/orders' };
  const { p, owner, boss, qr } = await setup({ env, fetch: async (url, init) => {
    if (!/stickermule\.test/.test(url)) return null;
    seen.push({ url, init });
    return fail ? new Response('{}', { status: 500 }) : new Response(JSON.stringify({ id: 'SM-123' }), { status: 201 });
  } });
  const made = await p.call('/shop/stickers', { as: owner, json: { product: 'vinyl', size: '3x3', copies: 10, items: [{ kind: 'qr', ref: qr }], ...SHIP } });
  const id = made.body.order.id;
  assert.equal(seen.length, 0, 'a new request never reaches the printer');
  await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'approved' } });
  assert.equal(seen.length, 0, 'approving does not reach the printer');
  fail = true;
  const failed = await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'sent_to_printer' } });
  assert.equal(failed.status, 502);
  assert.equal((await p.call('/admin/sticker-orders', { as: boss })).body.orders[0].status, 'approved');
  fail = false;
  const sent = await p.call('/admin/sticker-orders/' + id, { as: boss, json: { status: 'sent_to_printer' } });
  assert.equal(sent.body.order.printer, 'stickermule');
  assert.equal(sent.body.order.printer_ref, 'SM-123');
  assert.equal(seen[1].init.headers.authorization, 'Bearer sk_test_key');
  assert.ok(!JSON.stringify(sent.body).includes('sk_test_key'), 'the key never comes back');
});

test('printables: town rules come from region data for the shop vehicle', async () => {
  const { p, owner, qr } = await setup();
  const r = await p.call('/shop/printables', { as: owner });
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.region.id, 'sd');
  const sd = regions.find(x => x.id === 'sd');
  const R = roadrule.ruleFor(rules, sd, 'golf_cart');
  assert.ok(r.body.rules.lines.includes('Golf carts may drive on roads posted ' + R.max_posted + ' mph or less.'));
  assert.equal(r.body.rules.cite, shortCite(R.cite));
  assert.ok(r.body.rules.lines.includes('Posted signs always take precedence. This is not legal advice.'));
  assert.equal(r.body.targets[0].ref, qr);
  assert.equal(r.body.targets.at(-1).kind, 'page');
  await p.call('/shop', { as: owner, method: 'PATCH', json: { vehicle: 'lsv' } });
  const lsv = await p.call('/shop/printables', { as: owner });
  assert.ok(lsv.body.rules.lines.includes('Street-legal LSVs may drive on roads posted ' + roadrule.ruleFor(rules, sd, 'lsv').max_posted + ' mph or less.'));
});

test('printables never invent a rule: every line maps to a data field, in every town', () => {
  const fixed = new Set([
    'Plain golf carts are not allowed on public roads here. Cart paths only.',
    'Only designated cart routes and cart paths.',
    'Daylight hours only.',
    'The green roads on the map are the legal ones. Scan the code to see them.',
    'Posted signs always take precedence. This is not legal advice.',
  ]);
  for (const region of regions) {
    for (const vehicle of ['golf_cart', 'lsv']) {
      const R = roadrule.ruleFor(rules, region, vehicle);
      const out = printRules({ rules, region, vehicle });
      for (const line of out.lines) {
        assert.doesNotMatch(line, /\u2014/);
        if (fixed.has(line)) continue;
        let m = /^(Golf carts|Street-legal LSVs) may drive on roads posted (\d+) mph or less\.$/.exec(line);
        if (m) { assert.equal(+m[2], +R.max_posted, region.id); continue; }
        m = /^Stay within (\d+(?:\.\d+)?) miles of where the cart is registered\.$/.exec(line);
        if (m) { assert.equal(+m[1], +R.radius_mi, region.id); continue; }
        m = /^Do not drive across roads posted over (\d+) mph\.$/.exec(line);
        if (m) { assert.equal(R.cross, false); assert.equal(+m[1], +R.max_posted); continue; }
        assert.fail('unmapped rule line in ' + region.id + ': ' + line);
      }
      if (R.daylight_only && !R.not_street_legal) assert.ok(out.lines.includes('Daylight hours only.'), region.id);
      if (R.not_street_legal) assert.equal(out.lines[0], 'Plain golf carts are not allowed on public roads here. Cart paths only.');
    }
  }
  const none = printRules({ rules, region: null, vehicle: 'golf_cart' });
  assert.equal(none.known, false);
  assert.equal(none.lines.at(-1), 'Posted signs always take precedence. This is not legal advice.');
  assert.equal(shortCite('S.C. Code 56-2-90 (2025 Act No. 64): long text'), 'S.C. Code 56-2-90');
});
