// No-legal-route recovery: only offer LSV or risky roads when that search actually finds a path.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const R = require('../public/router.js');
const Rule = require('../public/roadrule.js');
const regions = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/regions.json'), 'utf8'));
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/rules.json'), 'utf8'));
const region = regions.find(r => r.id === 'sd');

async function load(veh) {
  const rule = Rule.modeRule(rules, region, veh);
  const cls = s => Rule.cls(s, rule);
  const unk = () => false;
  const o = { cls, unk, rule, risky: false, G: R.G };
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data/sd/index.json'), 'utf8'));
  const D = { meta: index.meta, names: index.names || [], segs: [] };
  const buckets = {};
  const net = R.create();
  const loaded = new Set();
  async function ensure(south, west, north, east) {
    const ks = R.tilesIn(index.meta, south, west, north, east).filter(k => !loaded.has(k));
    for (const k of ks) {
      const p = path.join(ROOT, 'public/data/sd/tiles', k + '.json');
      if (!fs.existsSync(p)) continue;
      const segs = JSON.parse(fs.readFileSync(p, 'utf8'));
      loaded.add(k);
      const from = D.segs.length;
      D.segs.push(...segs);
      R.bucketize(buckets, D.segs, from);
      net.build(D, from, o);
    }
  }
  async function trip(a, b, risky) {
    const pad = 0.04;
    await ensure(Math.min(a.lat, b.lat) - pad, Math.min(a.lon, b.lon) - pad, Math.max(a.lat, b.lat) + pad, Math.max(a.lon, b.lon) + pad);
    return R.routePair(net, D, buckets, a, b, { ...o, risky: !!risky });
  }
  return { trip };
}
const ok = leg => !!(leg && leg.reason === 'ok' && leg.points && leg.points.length > 1 && !leg.dashed);

const LSV_PAIR = [{ lat: 32.9595, lon: -117.2655 }, { lat: 32.9918, lon: -117.2717 }];
const RISKY_PAIR = [{ lat: 32.75295, lon: -117.18352 }, { lat: 32.78464, lon: -117.2026 }];
const NONE_PAIR = [{ lat: 32.9595, lon: -117.2655 }, { lat: 32.7157, lon: -117.1611 }];

test('golf cart fails Del Mar Plaza to Fletcher Cove, LSV finds a route', { timeout: 30000 }, async () => {
  const cart = await load('golf_cart');
  const lsv = await load('lsv');
  assert.equal(ok(await cart.trip(...LSV_PAIR, false)), false);
  assert.equal(ok(await lsv.trip(...LSV_PAIR, false)), true);
});

test('LSV fails Mission Hills to Bay Park until risky roads are on', { timeout: 30000 }, async () => {
  const lsv = await load('lsv');
  assert.equal(ok(await lsv.trip(...RISKY_PAIR, false)), false);
  assert.equal(ok(await lsv.trip(...RISKY_PAIR, true)), true);
});

test('Del Mar Plaza to downtown San Diego stays unroutable in LSV, cart, and risky', { timeout: 30000 }, async () => {
  const cart = await load('golf_cart');
  const lsv = await load('lsv');
  for (const api of [cart, lsv]) {
    assert.equal(ok(await api.trip(...NONE_PAIR, false)), false);
    assert.equal(ok(await api.trip(...NONE_PAIR, true)), false);
  }
});

test('the map probes LSV and risky before showing recovery buttons', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  const html = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
  assert.match(app, /offerRouteRecovery\(gen\)/);
  assert.match(app, /id="tryLsv">Try LSV mode/);
  assert.match(app, /id="allowRisky">Allow risky roads/);
  assert.match(app, /id="deadRpt"/);
  assert.match(app, /pathExists\(GCMRule\.modeRule\(RULES,REG,'lsv'\)/);
  assert.equal(/Try LSV mode[\s\S]{0,80}\u2014/.test(app), false);
  assert.equal(html.includes('\u2014') && html.includes('Risky mode lets a route'), false);
  assert.equal(html.includes('id="rnote"'), false);
  assert.equal(html.includes('id="vehHint"'), false);
  assert.match(html, /id="whatRisky"/);
  assert.match(html, /id="riskyHelp"/);
  const HELP = 'Risky mode lets a route use short stretches (up to 500 ft) on roads that likely do not allow carts. Use at your own risk, and always follow posted signs.';
  assert.ok(html.includes(HELP));
  assert.ok(app.includes(HELP));
  assert.equal(html.includes('roads posted over 35 mph to bridge gaps'), false);
  assert.equal(app.includes('bridge gaps between legal streets'), false);
});

test('Golf Cart mode dead ends beside an LSV street offer recovery, offshore pins stay no road nearby', () => {
  const app = fs.readFileSync(path.join(ROOT, 'public/app.js'), 'utf8');
  assert.match(app, /function designatedDeadEnd\(a,b\)/);
  assert.match(app, /if\(why==='no_road_nearby'&&designatedDeadEnd\(a,b\)\)why='no_legal_route'/);
  assert.match(app, /why==='no_road_nearby'\?'No road near one of those points/);
  assert.match(app, /route_recovery_click',\{action:'try_lsv'\}/);
  assert.match(app, /route_recovery_click',\{action:'allow_risky'\}/);
});

async function snapRegion(rid, veh, a, b) {
  const region = regions.find(r => r.id === rid);
  const rule = Rule.modeRule(rules, region, veh);
  const o = { cls: s => Rule.cls(s, rule), unk: () => false, rule, risky: false, G: R.G };
  const index = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/data', rid, 'index.json'), 'utf8'));
  const D = { meta: index.meta, names: index.names || [], segs: [] };
  const buckets = {};
  const net = R.create();
  const pad = 0.06;
  for (const k of R.tilesIn(index.meta, Math.min(a.lat, b.lat) - pad, Math.min(a.lon, b.lon) - pad, Math.max(a.lat, b.lat) + pad, Math.max(a.lon, b.lon) + pad)) {
    const p = path.join(ROOT, 'public/data', rid, 'tiles', k + '.json');
    if (!fs.existsSync(p)) continue;
    const from = D.segs.length;
    D.segs.push(...JSON.parse(fs.readFileSync(p, 'utf8')));
    R.bucketize(buckets, D.segs, from);
    net.build(D, from, o);
  }
  const near = ll => net.nearest(D, buckets, { lat: ll.lat, lng: ll.lon }, o)[0] != null;
  return { rule, a: near(a), b: near(b) };
}

test('Anna Maria Island has no Golf Cart roads to snap to, but LSV streets are beside both pins', { timeout: 30000 }, async () => {
  const A = { lat: 27.54, lon: -82.74 }, B = { lat: 27.51, lon: -82.71 };
  const cart = await snapRegion('annamaria', 'golf_cart', A, B);
  assert.equal(cart.rule.designated_only, true);
  assert.equal(cart.a || cart.b, false);
  const lsv = await snapRegion('annamaria', 'lsv', A, B);
  assert.equal(lsv.a && lsv.b, true);
});

test('Amelia Island ocean pins have no LSV street beside the south pin', { timeout: 30000 }, async () => {
  const A = { lat: 30.59, lon: -81.42 }, B = { lat: 30.68, lon: -81.42 };
  const lsv = await snapRegion('amelia', 'lsv', A, B);
  assert.equal(lsv.a, false);
});
