// Isolated golf-course cart paths must join the legal street graph so a pin on
// the path can route to a nearby road. Connectors never land on a forbidden
// or over-limit street.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const GCMRouter = require('../public/router.js');
const GCMRule = require('../public/roadrule.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p), 'utf8'));
const fetchImpl = url => {
  const p = path.join(ROOT, 'public', String(url).replace(/^\//, ''));
  if (!fs.existsSync(p)) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  const body = JSON.parse(fs.readFileSync(p, 'utf8'));
  return Promise.resolve({ ok: true, status: 200, json: async () => body });
};

function loadGraph(segs, rule) {
  const D = { meta: {}, names: ['Cart path', 'Slow Street', 'Fast Road'], segs };
  const buckets = {};
  GCMRouter.bucketize(buckets, D.segs, 0);
  const net = GCMRouter.create();
  const cls = s => GCMRule.cls(s, rule);
  net.build(D, 0, { cls, unk: () => false, rule });
  return { D, buckets, net, cls, rule };
}

function route(g, a, b) {
  const near = { cls: g.cls, G: GCMRouter.G };
  const A = g.net.nearest(g.D, g.buckets, { lat: a.lat, lng: a.lon }, near);
  const B = g.net.nearest(g.D, g.buckets, { lat: b.lat, lng: b.lon }, near);
  const parts = g.net.astar(A[0], B[0], { risky: false, rule: g.rule });
  return { A, B, parts };
}

const LSV = { max_posted: 35, cross: true, veh: 'lsv' };

test('isolated cart path routes to a nearby legal street', () => {
  const g = loadGraph([
    [0, 'path', null, 'c', 0, 'c0', 'c1', [[-116.38416, 33.71139], [-116.38390, 33.71150]]],
    [1, 'residential', 25, 't', 0, 's0', 's1', [[-116.38459, 33.71161], [-116.38459, 33.71220]]],
    [1, 'residential', 25, 't', 0, 's1', 's2', [[-116.38459, 33.71220], [-116.38300, 33.71220]]],
  ], LSV);
  assert.ok(g.net.cartLinks().length >= 1, 'expected a cart-path access connector');
  const start = { lat: 33.71139, lon: -116.38416 };
  const end = { lat: 33.71220, lon: -116.38300 };
  const snap = g.net.nearest(g.D, g.buckets, { lat: start.lat, lng: start.lon }, { cls: g.cls, G: GCMRouter.G });
  assert.ok(snap[0] === 'c0' || snap[0] === 'c1', 'pin on the cart path snaps to the cart path');
  const got = route(g, start, end);
  assert.ok(got.parts && got.parts.length, 'cart path to street must find a legal route');
  const segs = g.net.routeSegs(g.D);
  assert.ok(got.parts.some(([si]) => segs[si] && segs[si]._cartLink), 'route uses the access connector');
});

test('cart-path connector skips a forbidden 40+ mph road', () => {
  const g = loadGraph([
    [0, 'path', null, 'c', 0, 'c0', 'c1', [[-116.38416, 33.71139], [-116.38390, 33.71150]]],
    [2, 'tertiary', 45, 't', 0, 'f0', 'f1', [[-116.38420, 33.71170], [-116.38300, 33.71170]]],
    [1, 'residential', 25, 't', 0, 's0', 's1', [[-116.38459, 33.71240], [-116.38300, 33.71240]]],
  ], LSV);
  const links = g.net.cartLinks();
  assert.equal(links.length, 1);
  assert.ok(links[0][6] === 's0' || links[0][6] === 's1' || links[0][5] === 's0' || links[0][5] === 's1');
  assert.ok(links[0][5] !== 'f0' && links[0][5] !== 'f1' && links[0][6] !== 'f0' && links[0][6] !== 'f1');
  const start = { lat: 33.71139, lon: -116.38416 };
  const end = { lat: 33.71240, lon: -116.38300 };
  const got = route(g, start, end);
  assert.ok(got.parts && got.parts.length, 'legal street remains reachable');
  const segs = g.net.routeSegs(g.D);
  for (const [si] of got.parts) {
    const s = segs[si];
    assert.notEqual(s[2], 45, 'route must not travel the 45 mph road');
    assert.notEqual(g.cls(s), 3, 'route must stay on legal segments');
  }
});

test('Coachella cart path near Wren Drive routes to Deep Canyon Road', { timeout: 60000 }, async () => {
  const region = read('data/regions.json').find(r => r.id === 'coachella');
  const api = await GCMRouter.openRegion(region, read('data/rules.json'), 'lsv', fetchImpl);
  const start = { lat: 33.7114, lon: -116.38416 };
  const end = { lat: 33.7152, lon: -116.3651 };
  const legs = await api.legs([start, end]);
  assert.equal(legs.length, 1);
  assert.equal(legs[0].reason, 'ok', 'Coachella cart path to Deep Canyon: ' + legs[0].reason);
  assert.ok(legs[0].points && legs[0].points.length > 2);
  assert.equal(legs[0].dashed, false);
});
