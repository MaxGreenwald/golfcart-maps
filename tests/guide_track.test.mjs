// node --test tests/guide_track.test.mjs
// Guide pages record a view and map / App Store / Play clicks through public/guide_track.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';

const require = createRequire(import.meta.url);
const src = readFileSync(new URL('../public/guide_track.js', import.meta.url), 'utf8');
const G = require('../public/guide_track.js');

test('guide paths are town guides and /guides pages, not the map or hubs', () => {
  assert.equal(G.isGuidePath('/portaransas'), true);
  assert.equal(G.isGuidePath('/portaransas/port-aransas'), true);
  assert.equal(G.isGuidePath('/PortAransas/'), true);
  assert.equal(G.isGuidePath('/guides/golf-cart-laws-by-state-2026'), true);
  assert.equal(G.isGuidePath('/guides'), true);
  for (const p of ['/', '/map', '/map/sandiego', '/golf-cart-maps', '/lsv', '/app', '/compare', '/privacy', '/partner', '/for-rental-shops', '/road-coverage'])
    assert.equal(G.isGuidePath(p), false, p);
});

test('classify keeps map, App Store, and Play targets and drops query strings', () => {
  const origin = 'https://golfcartmap.com';
  assert.deepEqual(G.classify('/map/sandiego?lat=32.96&lon=-117.27&z=14', origin), { target: 'map', dest: '/map/sandiego', region: 'sandiego' });
  assert.deepEqual(G.classify('/map?r=sd', origin), { target: 'map', dest: '/map', region: 'sd' });
  assert.deepEqual(G.classify('/?r=sd', origin), { target: 'map', dest: '/', region: 'sd' });
  assert.equal(G.classify('/', origin), null);
  assert.equal(G.classify('/portaransas/port-aransas', origin), null);
  const apple = G.classify('https://apps.apple.com/us/app/golf-cart-maps/id6823958385', origin);
  assert.equal(apple.target, 'app_store');
  assert.equal(apple.dest, '/us/app/golf-cart-maps/id6823958385');
  const play = G.classify('https://play.google.com/store/apps/details?id=com.matchimus.golfcartmaps', origin);
  assert.equal(play.target, 'play_store');
  assert.equal(play.dest, '/store/apps/details');
  assert.ok(!JSON.stringify(G.classify('/map/sandiego?lat=32.96&lon=-117.27', origin)).includes('32.96'));
});

test('a guide page view and CTA click go through GCMTrack and honor the tracker', () => {
  const sent = [];
  const listeners = {};
  const body = { getAttribute: (k) => k === 'data-gcm-guide' ? '/portaransas' : null };
  const document = {
    readyState: 'complete',
    body,
    addEventListener(type, fn) { (listeners[type] = listeners[type] || []).push(fn); },
  };
  const window = {
    document,
    location: { pathname: '/portaransas', origin: 'https://golfcartmap.com' },
    GCMTrack: { track: (e, p, o) => sent.push({ e, p, o }) },
    GCMGuideTrack: null,
  };
  vm.runInNewContext(src, { window, document, module: { exports: {} }, URL, globalThis: window });
  assert.equal(sent[0].e, 'guide_view');
  assert.equal(sent[0].p.page, '/portaransas');
  const click = listeners.click[0];
  const a = { getAttribute: () => '/map/portaransas?lat=27.83&lon=-97.07', closest() { return this; } };
  click({ target: a });
  const cta = sent.find(x => x.e === 'guide_cta_click');
  assert.ok(cta);
  assert.equal(cta.p.page, '/portaransas');
  assert.equal(cta.p.target, 'map');
  assert.equal(cta.p.dest, '/map/portaransas');
  assert.equal(cta.p.region, 'portaransas');
  assert.ok(!JSON.stringify(cta).includes('27.83'));
});

test('opt-out stays in track.js; guide_track.js only calls GCMTrack', () => {
  assert.match(src, /GCMTrack/);
  assert.doesNotMatch(src, /sendBeacon/);
  assert.match(readFileSync(new URL('../public/track.js', import.meta.url), 'utf8'), /globalPrivacyControl/);
});
