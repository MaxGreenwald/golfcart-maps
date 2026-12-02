// node --test tests/roadreport_client.test.mjs
// public/roadreport.js: what the app sends. The server cleans it again (tests/reports.test.mjs); this pins the client side.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { sanitizeReport } from '../lib/reports.js';
const R = createRequire(import.meta.url)('../public/roadreport.js');

const seg = { road: 'Camino del Mar', hw: 'primary', seg: 'sd:41-97', sp: '30 mph', src: 'OSM tag', status: 'OK for LSV', ll: { lat: 32.971234567, lng: -117.271234567 } };

test('a road report carries segment, region, lat/lng, issue, note, contact and how long the form was open', () => {
  const p = R.payload({ seg, issue: 'wrong_speed', speed: '25', notes: ' signed 25 ', contact: ' a@b.co ', hp: '', region: 'sd', mode: 'golf_cart', app: 'mr-1', built: '2026-10-29', openedAt: 1000, now: 4000 });
  assert.deepEqual(p, { issue: 'wrong_speed', kind: 'road', lat: 32.97123, lon: -117.27123, region: 'sd', road: 'Camino del Mar', seg: 'sd:41-97', hw: 'primary', shown: '30 mph (OSM tag), OK for LSV',
    speed: 25, notes: 'signed 25', contact: 'a@b.co', mode: 'cart', app: 'mr-1', built: '2026-10-29', hp: '', ft: 3000 });
  assert.ok(sanitizeReport(p), 'the server accepts what the app builds');
});

test('a dead-end report has the start and end (4 decimals) and a midpoint; without the checkbox only a coarse position', () => {
  const dead = { from: { lat: 32.959512, lon: -117.265512 }, to: { lat: 32.7157, lon: -117.1611 } };
  const s = { road: '(no legal route found)', dead, ll: { lat: (32.959512 + 32.7157) / 2, lng: (-117.265512 - 117.1611) / 2 } };
  const p = R.payload({ seg: s, issue: 'allow', region: 'sd', openedAt: 0, now: 5000 });
  assert.equal(p.kind, 'dead_end'); assert.deepEqual(p.from, { lat: 32.9595, lon: -117.2655 }); assert.deepEqual(p.to, { lat: 32.7157, lon: -117.1611 });
  assert.deepEqual(sanitizeReport(p).from, { lat: 32.9595, lon: -117.2655 });
  const c = R.payload({ seg: s, issue: 'allow', region: 'sd', openedAt: 0, now: 5000, withPoints: false });
  assert.ok(!('from' in c) && !('to' in c)); assert.equal(c.lat, +c.lat.toFixed(2)); assert.equal(c.lon, +c.lon.toFixed(2));
});

test('send posts text/plain JSON (no preflight), waits for the minimum fill time, and reports ok, limited or failed', async () => {
  const calls = [];
  const mk = status => async (u, o) => { calls.push({ u, o }); return { status } };
  const p = R.payload({ seg, issue: 'other', region: 'sd', openedAt: Date.now(), now: Date.now() + 1400 });
  const t0 = Date.now(); const ok = await R.send(p, { fetch: mk(202), url: '/api/road-report' });
  assert.deepEqual(ok, { ok: true }); assert.ok(Date.now() - t0 >= 80, 'waited out the rest of the minimum');
  assert.equal(calls[0].o.headers['content-type'], 'text/plain'); assert.equal(JSON.parse(calls[0].o.body).ft, R.MIN_FILL_MS);
  assert.deepEqual(await R.send({ ...p, ft: 5000 }, { fetch: mk(429) }), { ok: false, limited: true });
  assert.deepEqual(await R.send({ ...p, ft: 5000 }, { fetch: mk(502) }), { ok: false });
  assert.deepEqual(await R.send({ ...p, ft: 5000 }, { fetch: async () => { throw new Error('offline') } }), { ok: false });
});

test('the four choices are the stored issue types', () => {
  assert.deepEqual(R.ISSUES.map(x => x[0]), ['block', 'allow', 'wrong_speed', 'other']);
  assert.deepEqual(R.ISSUES.map(x => x[1]), ['Should be closed to carts', 'Should be open to carts', 'Wrong speed limit', 'Something else']);
});
