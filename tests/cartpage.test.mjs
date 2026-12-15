// Cart home page (public/cartpage.js), the rules sign-off log (lib/partner_cartpage.js) and shop
// zones on the main map (public/shopzones.js). Runs the real partner Worker on node:sqlite.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { makePartner } from './partner_worker_harness.mjs';
import { rulesLines as emailRulesLines } from '../lib/partner_bookings.js';
import { signoffCsv, csvCell, shopRules, SIGNOFFS_PER_CODE_DAY } from '../lib/partner_cartpage.js';

const require = createRequire(import.meta.url);
const CP = require('../public/cartpage.js');
const SZ = require('../public/shopzones.js');
const RR = require('../public/roadrule.js');
const rules = JSON.parse(readFileSync(new URL('../public/data/rules.json', import.meta.url)));
const regions = JSON.parse(readFileSync(new URL('../public/data/regions.json', import.meta.url)));
const EM = '\u2014';
const AREA = { kind: 'area', name: 'Boardwalk', note: 'Walkers only.', points: [[32.7905, -117.2550], [32.7905, -117.2530], [32.7890, -117.2530], [32.7890, -117.2550]] };

test('cart rules come from the road rule and match the welcome email wording, for every live region and both vehicles', () => {
  let n = 0;
  for (const region of regions) {
    for (const vehicle of ['golf_cart', 'lsv']) {
      const rule = rules[region.state] ? RR.ruleFor(rules, region, vehicle) : null;
      const mine = CP.rulesLines({ rule, vehicle, shopRules: 'Drivers 16 and up.' });
      assert.deepEqual(mine, emailRulesLines({ rules, region, vehicle, shopRules: 'Drivers 16 and up.' }), region.id + ' ' + vehicle);
      assert.equal(mine.at(-1), 'Posted signs always take precedence. This is not legal advice.');
      for (const l of mine) assert.ok(!l.includes(EM));
      n++;
    }
  }
  assert.ok(n > 20);
  // No rule on file: no made-up speed.
  assert.deepEqual(CP.rulesLines({ rule: null }), ['Stay on the green roads on the map. They are the legal ones for your cart.', CP.DISCLAIMER]);
});

test('rules version is stable for the same text and changes when the rules change', () => {
  const a = CP.rulesLines({ rule: { max_posted: 25 }, vehicle: 'golf_cart' });
  const b = CP.rulesLines({ rule: { max_posted: 25 }, vehicle: 'golf_cart', shopRules: 'No kids driving.' });
  assert.match(CP.rulesVersion(a), /^r-[0-9a-f]{8}$/);
  assert.equal(CP.rulesVersion(a), CP.rulesVersion([...a]));
  assert.notEqual(CP.rulesVersion(a), CP.rulesVersion(b));
});

test('charging tips: shop text split into lines, default when empty', () => {
  assert.deepEqual(CP.chargingTips({}), CP.DEFAULT_CHARGING);
  assert.deepEqual(CP.chargingTips({ rental: { charging: 'Plug in overnight. Keep it above 20%! 3 bars lasts 2 hours.' } }), ['Plug in overnight.', 'Keep it above 20%!', '3 bars lasts 2 hours.']);
  for (const t of CP.DEFAULT_CHARGING) assert.ok(!t.includes(EM));
});

test('the cart page shows only for a fresh cart-code scan, not for desk codes or map links', () => {
  const P = q => new URLSearchParams(q);
  assert.equal(CP.shouldShow({ cart: '7', codeParam: 'ABC123', params: P('code=ABC123') }), true);
  assert.equal(CP.shouldShow({ cart: '', codeParam: 'ABC123', params: P('code=ABC123') }), false);
  assert.equal(CP.shouldShow({ cart: '7', codeParam: '', params: P('') }), false);
  assert.equal(CP.shouldShow({ cart: '7', codeParam: 'ABC123', params: P('code=ABC123&map=1') }), false);
  assert.equal(CP.shouldShow({ cart: '7', codeParam: 'ABC123', params: P('code=ABC123&back=1') }), false);
});

test('cart page html: call link, return time, rules, record note, zones, spots with coupon, escaped', () => {
  const data = {
    cart: '7', code: 'ABC123',
    shop: { name: 'Beach <Mode>', rental: { phone: '(619) 555-0100', return_spot: 'Back lot', if_cart_dies: 'Stay with the cart.' } },
    booking: { return_at: Date.UTC(2026, 11, 15, 1, 30) / 1000, tz: 'America/Los_Angeles' },
    offlimits: [{ id: 'z1', name: 'Boardwalk', note: 'Walkers only.' }],
    affiliates: [{ id: 'a1', name: 'Taco Spot', offer: '10% off', coupon: 'CART10' }],
    places: [{ id: 'p1', name: 'Sunset Cliffs', note: 'Best at 4 pm' }],
  };
  const lines = CP.rulesLines({ rule: { max_posted: 25 }, vehicle: 'golf_cart' });
  const h = CP.html(data, { lines, phoneText: '(619) 555-0100' });
  assert.match(h, /href="tel:6195550100"/);
  assert.match(h, /Mon 5:30\s?PM/);
  assert.match(h, /Back lot/);
  assert.match(h, /roads posted 25 mph or less/);
  assert.match(h, /not legal advice/);
  assert.ok(h.includes(CP.RECORD_NOTE));
  assert.match(h, /I\u2019ve read the local cart rules/);
  assert.ok(!h.includes('cpName') && !/initials/i.test(h), 'no name or initials field');
  assert.match(h, /Boardwalk/);
  assert.match(h, /<code>CART10<\/code>/);
  assert.match(h, /Sunset Cliffs/);
  assert.match(h, /Beach &lt;Mode&gt;/);
  assert.equal((h.match(/class="start cp-map"/g) || []).length, 2);
  assert.ok(!h.includes(EM));
  const signed = CP.html(data, { lines, signed: true });
  assert.ok(!signed.includes('id="cpSign"'));
  assert.match(signed, /The shop has a record/);
  const noBooking = CP.html({ ...data, booking: null, offlimits: [], affiliates: [], places: [] }, { lines });
  assert.ok(!noBooking.includes('cpReturn') && !noBooking.includes('cpZones') && !noBooking.includes('cpSpots'));
});

test('CSV: header, quoting, and no spreadsheet formulas', () => {
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('=HYPERLINK("x")'), '"\'=HYPERLINK(""x"")"');
  assert.equal(csvCell('+1'), "'+1");
  const csv = signoffCsv([{ signed_at: Date.UTC(2026, 11, 14, 20, 5) / 1000, cart: '@7', code: 'ABC123', rules_version: 'r-00000001', rules_text: 'Line 1\nLine 2' }], 'America/Los_Angeles');
  const [head, row] = csv.split('\r\n');
  assert.equal(head, 'signed_at_utc,signed_at_local,cart,code,rules_version,rules_text');
  assert.match(row, /^2026-12-14T20:05:00.000Z,"12\/14\/2026, 12:05\sPM PST",'@7,ABC123,r-00000001,"Line 1/);
});

test('worker: a cart scan signs off; the shop lists and exports the log; checks and limits hold', async () => {
  const p = makePartner({ regions });
  const { owner, shop } = await p.seedShop({ patch: { vehicle: 'golf_cart' } });
  await p.call('/shop', { as: owner, method: 'PATCH', json: { rental: { phone: '6195550100', rules: 'Drivers 16 and up.', charging: 'Plug in overnight.' } } });
  const fleet = await p.call('/shop/fleet', { as: owner, json: { carts: '1-3' } });
  assert.equal(fleet.status, 201, JSON.stringify(fleet.body));
  const cart2 = fleet.body.fleet.find(f => f.cart === '2');
  const unlock = await p.call('/public/' + shop.slug + '/unlock?code=' + cart2.code);
  assert.equal(unlock.body.cart, '2');
  assert.equal(unlock.body.shop.rental.charging, 'Plug in overnight.');
  // The renter page computes the version from the same data the Worker uses.
  const sd = regions.find(r => r.id === unlock.body.shop.region_id);
  const lines = CP.rulesLines({ rule: RR.ruleFor(rules, sd, 'golf_cart'), vehicle: 'golf_cart', shopRules: unlock.body.shop.rental.rules });
  const version = CP.rulesVersion(lines);
  assert.equal(version, shopRules({ shop: unlock.body.shop, regions, rules }).version);

  const ok = await p.call('/public/' + shop.slug + '/signoff', { json: { code: cart2.code.toLowerCase(), name: 'J.S.', version } });
  assert.equal(ok.status, 201, JSON.stringify(ok.body));
  const stale = await p.call('/public/' + shop.slug + '/signoff', { json: { code: cart2.code, version: 'r-deadbeef' } });
  assert.equal(stale.status, 409);
  assert.match(stale.body.error, /Reload/);
  assert.equal((await p.call('/public/' + shop.slug + '/signoff', { json: { code: 'NOPE99', version } })).status, 403);
  assert.equal((await p.call('/public/nosuchshop/signoff', { json: { code: cart2.code, version } })).status, 404);

  const list = await p.call('/shop/signoffs', { as: owner });
  assert.equal(list.status, 200);
  assert.equal(list.body.signoffs.length, 1);
  const row = list.body.signoffs[0];
  assert.equal(row.cart, '2');
  assert.equal(row.code, cart2.code);
  assert.ok(!('name' in row), 'the log keeps no renter name');
  assert.equal(row.rules_version, version);
  assert.equal(row.rules_text, lines.join('\n'));
  assert.match(row.rules_text, /From the shop: Drivers 16 and up\./);

  const csv = await p.call('/shop/signoffs?format=csv&tz=America/New_York', { as: owner });
  assert.equal(csv.status, 200);
  assert.match(csv.headers.get('content-type'), /text\/csv/);
  assert.ok(!csv.body.includes('J.S.'), 'a name posted by a client is not stored or exported');
  assert.match(csv.headers.get('content-disposition'), /attachment; filename="rules-signoffs-\d{4}-\d{2}-\d{2}\.csv"/);
  assert.match(csv.body, /^signed_at_utc,/);
  assert.match(csv.body, new RegExp(',2,' + cart2.code + ',' + version + ','));

  // Only the shop's own people see the log.
  assert.equal((await p.call('/shop/signoffs')).status, 401);
  await p.seedShop({ slug: 'othershop', owner: 'other@example.com' });
  const other = await p.call('/shop/signoffs', { as: 'other@example.com' });
  assert.equal(other.body.signoffs.length, 0);

  // A shared cart code has a daily cap.
  for (let i = 1; i < SIGNOFFS_PER_CODE_DAY; i++) assert.equal((await p.call('/public/' + shop.slug + '/signoff', { json: { code: cart2.code, version } })).status, 201);
  const capped = await p.call('/public/' + shop.slug + '/signoff', { json: { code: cart2.code, version } });
  assert.equal(capped.status, 429);
});

test('worker: public zones for the main map (live shop only, no codes or owner fields)', async () => {
  const p = makePartner({ regions });
  const { owner, shop } = await p.seedShop();
  assert.equal((await p.call('/shop/offlimits', { as: owner, json: AREA })).status, 201);
  const z = await p.call('/public/' + shop.slug + '/zones');
  assert.equal(z.status, 200);
  assert.equal(z.body.zones.length, 1);
  assert.deepEqual(Object.keys(z.body.zones[0]).sort(), ['id', 'kind', 'name', 'note', 'points']);
  assert.ok(!JSON.stringify(z.body).includes('owner'));
  assert.match(z.headers.get('cache-control'), /max-age=300/);
  assert.equal((await p.call('/public/nosuchshop/zones')).status, 404);
});

test('main map zones: shop from the link or the saved rental code; banner wording', () => {
  const P = q => new URLSearchParams(q);
  assert.equal(SZ.shopSlug(P('shop=beachmode&src=qr'), null), 'beachmode');
  assert.equal(SZ.shopSlug(P('partner=BeachMode&code=X'), null), 'beachmode');
  assert.equal(SZ.shopSlug(P(''), { slug: 'cartmart' }), 'cartmart');
  assert.equal(SZ.shopSlug(P('shop=../evil'), null), '');
  assert.equal(SZ.bannerText(null), '');
  assert.equal(SZ.bannerText({ name: 'Boardwalk', note: 'Walkers only.', meters: 0 }, 'Beach Mode'), '\u26D4 You are in Boardwalk. Beach Mode asks renters to stay out. Walkers only.');
  assert.match(SZ.bannerText({ name: 'Boardwalk', note: '', meters: 30 }), /^\u26D4 Close to Boardwalk\. Your rental shop asks renters to stay out\.$/);
});
