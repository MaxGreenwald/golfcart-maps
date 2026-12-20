// Bluffton Parkway keeps its per-segment tagging (Beaufort County Engineering, Kevin Sullivan, email Dec 8 2026: it
// toggles 45/35 mph). Cross streets may cross it at intersections (S.C. Code 56-2-90, 56-2-100: cross: true), and the
// Hampton Hall Boulevard loop at the Buckwalter Parkway intersection stays reachable on a legal route.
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

const PAIRS = [
  ['Foreman Hill Road crossing', { lat: 32.23881, lon: -80.83223 }, { lat: 32.24295, lon: -80.82731 }],
  ['Buckingham Plantation Drive crossing', { lat: 32.23368, lon: -80.81297 }, { lat: 32.23575, lon: -80.81118 }],
  ['Burnt Church Road crossing', { lat: 32.24876, lon: -80.84413 }, { lat: 32.24167, lon: -80.84899 }],
  ['Persimmon Street crossing', { lat: 32.25534, lon: -80.8663 }, { lat: 32.25746, lon: -80.86431 }],
  ['Hampton Hall loop to Shell Hall Way', { lat: 32.25795, lon: -80.90397 }, { lat: 32.26194, lon: -80.90405 }],
  ['Crossings Boulevard to Pinecrest Way', { lat: 32.25967, lon: -80.89502 }, { lat: 32.25612, lon: -80.89307 }],
];

for (const veh of ['golf_cart', 'lsv']) {
  test(`hhi ${veh}: Bluffton Parkway crossings and nearby routes stay legal`, { timeout: 60000 }, async () => {
    const region = read('data/regions.json').find(r => r.id === 'hhi');
    const api = await GCMRouter.openRegion(region, read('data/rules.json'), veh, fetchImpl);
    for (const [name, a, b] of PAIRS) {
      const legs = await api.legs([a, b]);
      assert.equal(legs.length, 1, name);
      assert.equal(legs[0].reason, 'ok', `${name}: ${legs[0].reason}`);
      assert.ok(legs[0].points && legs[0].points.length > 1, name);
    }
  });
}
