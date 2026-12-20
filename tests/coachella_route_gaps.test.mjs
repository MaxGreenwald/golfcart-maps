// Palm Desert official speeds close Haystack Road (45) and Mesa View Drive (40).
// The remaining failed trips in Coachella, Euharlee, and Naples have no legal public route.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const GCMRouter = require('../public/router.js');
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = p => JSON.parse(fs.readFileSync(path.join(ROOT, 'public', p), 'utf8'));
const fetchImpl = url => {
  const p = path.join(ROOT, 'public', String(url).replace(/^\//, ''));
  if (!fs.existsSync(p)) return Promise.resolve({ ok: false, status: 404, json: async () => ({}) });
  const body = JSON.parse(fs.readFileSync(p, 'utf8'));
  return Promise.resolve({ ok: true, status: 200, json: async () => body });
};

async function route(rid, veh, a, b) {
  const region = read('data/regions.json').find(r => r.id === rid);
  const api = await GCMRouter.openRegion(region, read('data/rules.json'), veh, fetchImpl);
  const legs = await api.legs([a, b]);
  return legs[0] || {};
}

test('Palm Desert local hop on Marrakesh Drive stays legal', { timeout: 60000 }, async () => {
  const a = { lat: 33.71032, lon: -116.3787 };
  const b = { lat: 33.70913, lon: -116.37891 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('coachella', veh, a, b);
    assert.equal(leg.reason, 'ok', veh);
    assert.ok(leg.points && leg.points.length > 1, veh);
  }
});

test('La Quinta Springtime Way local hop stays legal', { timeout: 60000 }, async () => {
  const a = { lat: 33.67957, lon: -116.30001 };
  const b = { lat: 33.68051, lon: -116.29916 };
  const leg = await route('coachella', 'lsv', a, b);
  assert.equal(leg.reason, 'ok');
});

test('Rancho Mirage Sherwood Road local hop stays legal', { timeout: 60000 }, async () => {
  const a = { lat: 33.79301, lon: -116.40976 };
  const b = { lat: 33.79203, lon: -116.41194 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('coachella', veh, a, b);
    assert.equal(leg.reason, 'ok', veh);
    assert.ok(leg.points && leg.points.length > 1, veh);
  }
});

test('Palm Desert Amir Drive to Silver Spur Trail has no legal LSV or golf cart route', { timeout: 60000 }, async () => {
  const a = { lat: 33.71032, lon: -116.3787 };
  const b = { lat: 33.70041, lon: -116.3793 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('coachella', veh, a, b);
    assert.notEqual(leg.reason, 'ok', veh);
    assert.equal(leg.points, null, veh);
  }
});

test('La Quinta Birkdale Court to Springtime Way stays unroutable', { timeout: 60000 }, async () => {
  const a = { lat: 33.669983, lon: -116.300386 };
  const b = { lat: 33.67957, lon: -116.30001 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('coachella', veh, a, b);
    assert.notEqual(leg.reason, 'ok', veh);
  }
});

test('Rancho Mirage Pebble Beach cell stays unroutable across Bob Hope Drive', { timeout: 60000 }, async () => {
  const a = { lat: 33.80, lon: -116.41 };
  const b = { lat: 33.7986, lon: -116.40638 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('coachella', veh, a, b);
    assert.notEqual(leg.reason, 'ok', veh);
  }
});

test('Euharlee Milam Bridge Road local hop stays legal', { timeout: 60000 }, async () => {
  const a = { lat: 34.1399, lon: -84.92186 };
  const b = { lat: 34.1405, lon: -84.9215 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('euharlee', veh, a, b);
    assert.equal(leg.reason, 'ok', veh);
  }
});

test('Euharlee Milam Bridge Road to Winding Water Cove stays unroutable', { timeout: 60000 }, async () => {
  const a = { lat: 34.1399, lon: -84.92186 };
  const b = { lat: 34.14032, lon: -84.93067 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('euharlee', veh, a, b);
    assert.notEqual(leg.reason, 'ok', veh);
  }
});

test('Naples downtown local hop stays legal', { timeout: 60000 }, async () => {
  const a = { lat: 26.14098, lon: -81.79096 };
  const b = { lat: 26.1425, lon: -81.7940 };
  const leg = await route('naples', 'lsv', a, b);
  assert.equal(leg.reason, 'ok');
});

test('Naples 12th Street South to Arnold Avenue stays unroutable', { timeout: 60000 }, async () => {
  const a = { lat: 26.14098, lon: -81.79096 };
  const b = { lat: 26.16774, lon: -81.75971 };
  for (const veh of ['lsv', 'golf_cart']) {
    const leg = await route('naples', veh, a, b);
    assert.notEqual(leg.reason, 'ok', veh);
  }
});
