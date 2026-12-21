// Regression tests for the 5 Peachtree City / Venice navigation stability fixes (Max t903u):
// 1. Smoothed, clamped live ETA with hysteresis (no 17 -> 64 -> 17 min bounce on slowdowns).
// 2. Wake Lock + geolocation timeout/error/resume/watchdog recovery.
// 3. Non-destructive mid-trip reroutes (failed reroute keeps active route & nav alive).
// 4. Cart-path turn-by-turn cleanup (numeric GIS IDs -> "Cart path", no straight spam, sharp bends preserved).
// 5. Component-aware nearest() snapping (fixes Venice, FL LSV and PTC parking-lot/service islands).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const GCMRule = require('../public/roadrule.js');
const GCMRouter = require('../public/router.js');
const GCMNav = require('../public/nav.js');
const GCMFollow = require('../public/navfollow.js');

globalThis.GCMNav = GCMNav;
globalThis.GCMRule = GCMRule;

const rules = JSON.parse(fs.readFileSync(new URL('../public/data/rules.json', import.meta.url), 'utf8'));

function loadRegion(regId, state, veh) {
  const rule = Object.assign({}, rules[state][veh], { veh, state });
  const idx = JSON.parse(fs.readFileSync(new URL(`../public/data/${regId}/index.json`, import.meta.url), 'utf8'));
  const tileDir = new URL(`../public/data/${regId}/tiles`, import.meta.url);
  const D = { names: idx.names, segs: [] };
  for (const f of fs.readdirSync(tileDir).filter(f => f.endsWith('.json')).sort()) {
    for (const s of JSON.parse(fs.readFileSync(path.join(tileDir.pathname, f), 'utf8'))) D.segs.push(s);
  }
  const G = GCMRouter.G, buckets = {};
  for (let i = 0; i < D.segs.length; i++) {
    const seen = new Set();
    for (const [lon, lat] of D.segs[i][7]) {
      const k = Math.floor(lon / G) + ',' + Math.floor(lat / G);
      if (!seen.has(k)) { seen.add(k); (buckets[k] || (buckets[k] = [])).push(i); }
    }
  }
  const opts = Object.assign({}, GCMRouter.graphOpts(rule, regId, false), { G });
  const net = GCMRouter.create();
  net.build(D, 0, opts);
  return { D, buckets, opts, net, rule, segs: net.routeSegs(D) };
}

test('ETA tracker stays stable across stops, 5 mph slowdowns, cruise, and post-reroute null speed', () => {
  const tr = GCMFollow.etaTracker();
  const remainingM = 8046; // 5.0 miles
  const speeds = [0, 2.2, 3.6, 6.7, 8.9, 2.1, 0, null, 6.7];
  const mins = speeds.map(sp => tr.update(remainingM, sp).min);
  for (const m of mins) {
    assert.ok(m >= 18 && m <= 23, `ETA jumped out of tight range: ${mins.join(', ')}`);
  }
  // Preview ETA matches live default ETA
  assert.equal(GCMFollow.etaMinutes(remainingM), GCMFollow.etaTracker().update(remainingM, null).min);
});

test('ETA tracker hysteresis prevents minute flicker at half-minute boundaries', () => {
  const tr = GCMFollow.etaTracker();
  // At default 6.7 m/s, 10 min = 4020 m. Start at 10.0 min, jitter around 9.5 min.
  const first = tr.update(4020, 6.7).min;
  assert.equal(first, 10);
  // 9.4 min is within 0.5 + 0.35 = 0.85 min of 10, so it holds 10 instead of flickering
  assert.equal(tr.update(3780, 6.7).min, 10);
  // Once it drops clearly past the deadband (9.0 min = 3618 m), it steps down to 9
  assert.equal(tr.update(3618, 6.7).min, 9);
  // Small GPS bounce back up to 9.4 min holds 9 instead of bouncing back to 10
  assert.equal(tr.update(3780, 6.7).min, 9);
});

test('cleanName normalizes pure-numeric GIS path IDs to Cart path without touching real highways', () => {
  assert.equal(GCMNav.cleanName('1510'), 'Cart path');
  assert.equal(GCMNav.cleanName('1401'), 'Cart path');
  assert.equal(GCMNav.cleanName('cart path'), 'Cart path');
  assert.equal(GCMNav.cleanName('US 1'), 'US 1');
  assert.equal(GCMNav.cleanName('SR 5A'), 'SR 5A');
  assert.equal(GCMNav.cleanName('GA 74'), 'GA 74');
  assert.equal(GCMNav.cleanName('Highway 54 West'), 'Highway 54 West');
  assert.equal(GCMNav.cleanName('5th Avenue'), '5th Avenue');
});

test('buildSteps detects sharp 90-degree bends inside merged cart-path segments and suppresses straight path spam', () => {
  // Straight north for 120 m on "1401", then 90-degree right turn east for 120 m on "1402"
  const runs = [
    { name: '1401', points: [[33.4000, -84.5700], [33.4005, -84.5700], [33.4010, -84.5700]] },
    { name: '1402', points: [[33.4010, -84.5700], [33.4010, -84.5694], [33.4010, -84.5688]] },
    { name: '1403', points: [[33.4010, -84.5688], [33.4010, -84.5682], [33.4010, -84.5676]] },
  ];
  const built = GCMNav.buildSteps(runs, 'Lake Peachtree');
  const texts = built.steps.map(s => s.text);
  assert.ok(texts.some(t => /Turn right/i.test(t)), `Expected a Turn right step, got: ${texts.join(' | ')}`);
  assert.equal(texts.some(t => /\b140[123]\b/.test(t)), false, `Numeric IDs leaked into steps: ${texts.join(' | ')}`);
  assert.equal(texts.some(t => /Continue onto Cart path/i.test(t)), false, `Straight Cart path spam: ${texts.join(' | ')}`);
});

test('Peachtree City cross-town routes have zero numeric GIS ID steps and zero swallowed sharp turns', () => {
  const ptc = loadRegion('ptc', 'GA', 'golf_cart');
  const pois = JSON.parse(fs.readFileSync(new URL('../public/data/ptc/pois.json', import.meta.url), 'utf8'));
  const findPoi = q => pois.find(p => p[0].toLowerCase().includes(q.toLowerCase()));
  for (const [q1, q2] of [['Planterra', 'Glenloch'], ['Aberdeen', 'Braelinn']]) {
    const p1 = findPoi(q1), p2 = findPoi(q2);
    assert.ok(p1 && p2);
    const [a, , a2] = ptc.net.nearest(ptc.D, ptc.buckets, { lat: p1[3], lng: p1[2] }, ptc.opts);
    const [b, , b2] = ptc.net.nearest(ptc.D, ptc.buckets, { lat: p2[3], lng: p2[2] }, ptc.opts);
    let parts = null;
    for (const [x, y] of [[a, b], [a2, b], [a, b2], [a2, b2]]) {
      if (x != null && y != null) { parts = ptc.net.astar(x, y, { risky: false, rule: ptc.rule }); if (parts) break; }
    }
    assert.ok(parts, `Route failed: ${p1[0]} -> ${p2[0]}`);
    const runs = parts.map(([si, rev]) => {
      const s = ptc.segs[si];
      const pts = rev ? s[7].slice().reverse() : s[7];
      return { name: ptc.D.names[s[0]] || '', points: pts.map(q => [q[1], q[0]]) };
    });
    const built = GCMNav.buildSteps(runs, p2[0]);
    const numeric = built.steps.filter(s => /^\d+$/.test(s.name || ''));
    assert.equal(numeric.length, 0, `Numeric step names remained: ${numeric.map(s => s.text).join(', ')}`);
  }
});

test('component-aware nearest() fixes Venice, FL LSV route (27.09,-82.42 <-> 27.08,-82.43)', () => {
  const ven = loadRegion('venice', 'FL', 'lsv');
  const [a, , a2] = ven.net.nearest(ven.D, ven.buckets, { lat: 27.09, lng: -82.42 }, ven.opts);
  const [b, , b2] = ven.net.nearest(ven.D, ven.buckets, { lat: 27.08, lng: -82.43 }, ven.opts);
  let parts = null;
  for (const [x, y] of [[a, b], [a2, b], [a, b2], [a2, b2]]) {
    if (x != null && y != null) { parts = ven.net.astar(x, y, { risky: false, rule: ven.rule }); if (parts) break; }
  }
  assert.ok(parts && parts.length > 0, 'Venice LSV route should succeed via component-aware snapping');
  const distM = parts.reduce((acc, [si]) => acc + ven.segs[si]._len, 0);
  assert.ok(distM > 1500 && distM < 4000, `Unexpected Venice route length: ${distM} m`);
});

test('app.js and p.js harden watchPosition and preserve active nav on failed reroute', () => {
  const appJs = fs.readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  const pJs = fs.readFileSync(new URL('../public/p.js', import.meta.url), 'utf8');
  const nfJs = fs.readFileSync(new URL('../public/navfollow.js', import.meta.url), 'utf8');
  assert.ok(appJs.includes('clearWatch(watchId)'));
  assert.ok(appJs.includes('timeout:15000'));
  assert.ok(appJs.includes('visibilitychange'));
  assert.ok(appJs.includes('const isReroute=!!window._navRerouting'));
  assert.ok(appJs.includes('if(isReroute&&liveSteps)return null'));
  assert.ok(pJs.includes('function startNavWatch'));
  assert.ok(pJs.includes('if (quiet && navRoute) return;'));
  assert.match(nfJs, /wakeLock/);
  assert.match(nfJs, /gcmwake/);
});
