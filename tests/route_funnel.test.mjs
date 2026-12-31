// CarPlay route funnel: Go -> route_started, >25 ft -> route_engaged once, arrival -> route_completed once.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const N = require('../public/nav.js');
const F = require('../public/navfollow.js');

const S = [32.8, -117.25];
const north = (m) => [S[0] + m / 111320, S[1]];

function load(route) {
  const sent = [];
  const win = {
    GCMFollow: F,
    GCMNav: N,
    navStepsFor: () => route,
    testRoute: async () => ({ mi: 1.5, rt: 3, min: 4, range: {} }),
    _lastDetail: { legs: [], dist: 100, ahead: false },
    ready: true,
    GCMTrack: { track: (e, p, o) => sent.push({ e, p: p || {}, pl: o && o.platform }) },
  };
  const ctx = {
    window: win, GCMNav: N, GCMFollow: F, READY: Promise.resolve(),
    REG: { id: 't', bbox: [-90, -180, 90, 180] }, REGIONS: [], MODE: 'lsv',
    localStorage: { getItem: () => null }, console, setTimeout, Promise, JSON, Math, Date, isFinite, String, Number,
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(new URL('../public/carplay.js', import.meta.url), 'utf8'), ctx);
  return { cp: win.GCMCarPlay, sent };
}
const names = (sent, e) => sent.filter(x => x.e === e);

test('CarPlay fires started, one engage past 25 ft, and one completion on arrival', async () => {
  const end = north(80);
  const route = N.buildSteps([{ name: 'Pier', points: [S, end] }], 'Pier');
  const { cp, sent } = load(route);
  const plan = await cp.plan({ lat: S[0], lon: S[1] }, { lat: end[0], lon: end[1] }, 'lsv', false, null, 'Pier');
  assert.equal(plan.ok, true);
  assert.equal(cp.navStart().ok, true);
  const started = cp.track('route_started', { mi: 9 });
  assert.equal(started.ok, true);
  assert.equal(started.deduped, undefined);
  assert.equal(cp.track('route_started', {}).deduped, true, 'Go echoed while guidance is up does not count twice');
  assert.equal(names(sent, 'route_started').length, 1);
  assert.equal(names(sent, 'route_started')[0].pl, 'carplay');

  const fix = (ll, t) => cp.navFix({ lat: ll[0], lon: ll[1], course: 0, speed: 4, t });
  fix(S, 0);
  fix(north(4), 1000);
  assert.equal(names(sent, 'route_engaged').length, 0, '4 m is under 25 ft');
  fix(north(12), 2000);
  assert.equal(names(sent, 'route_engaged').length, 1);
  assert.equal(names(sent, 'route_engaged')[0].pl, 'carplay');
  fix(north(20), 3000);
  assert.equal(names(sent, 'route_engaged').length, 1, 'still one engage after another move');
  assert.equal(names(sent, 'route_completed').length, 0);

  for (let m = 30; m <= 80; m += 10) fix(north(m), 4000 + m * 10);
  assert.equal(names(sent, 'route_completed').length, 1);
  assert.equal(names(sent, 'route_completed')[0].pl, 'carplay');
  assert.equal(names(sent, 'route_completed')[0].p.mi, 1.5);
  fix(end, 9000);
  assert.equal(cp.track('route_completed', { mi: 1.5 }).deduped, true);
  assert.equal(names(sent, 'route_completed').length, 1);
  assert.equal(names(sent, 'route_engaged').length, 1);
});

test('a second CarPlay trip can engage and complete again', async () => {
  const end = north(40);
  const route = N.buildSteps([{ name: 'Pier', points: [S, end] }], 'Pier');
  const { cp, sent } = load(route);
  await cp.plan({ lat: S[0], lon: S[1] }, { lat: end[0], lon: end[1] }, 'lsv', false);
  cp.navStart();
  cp.track('route_started', {});
  cp.navFix({ lat: S[0], lon: S[1], course: 0, speed: 4, t: 0 });
  cp.navFix({ lat: north(12)[0], lon: north(12)[1], course: 0, speed: 4, t: 1000 });
  cp.navFix({ lat: end[0], lon: end[1], course: 0, speed: 4, t: 2000 });
  assert.equal(names(sent, 'route_engaged').length, 1);
  assert.equal(names(sent, 'route_completed').length, 1);
  cp.navEnd();
  cp.navStart();
  assert.equal(cp.track('route_started', {}).deduped, undefined);
  cp.navFix({ lat: S[0], lon: S[1], course: 0, speed: 4, t: 3000 });
  cp.navFix({ lat: north(12)[0], lon: north(12)[1], course: 0, speed: 4, t: 4000 });
  cp.navFix({ lat: end[0], lon: end[1], course: 0, speed: 4, t: 5000 });
  assert.equal(names(sent, 'route_started').length, 2);
  assert.equal(names(sent, 'route_engaged').length, 2);
  assert.equal(names(sent, 'route_completed').length, 2);
});
