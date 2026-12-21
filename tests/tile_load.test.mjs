// Multi-area road tiles: every index entry has a file, and the map loader
// settles a failed or timed-out tile instead of leaving "Loading roads…" up.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const dataDir = path.join(root, 'public', 'data');

function readJSON(p) {
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

test('every multi-area region index lists tile files that exist and parse', () => {
  const regions = readJSON(path.join(dataDir, 'regions.json'));
  assert.ok(Array.isArray(regions) && regions.length > 0);
  const missing = [];
  const bad = [];
  let multi = 0;
  for (const region of regions) {
    if (!region || !region.id || region.general) continue;
    const indexPath = path.join(dataDir, region.id, 'index.json');
    if (!fs.existsSync(indexPath)) {
      missing.push(region.id + '/index.json');
      continue;
    }
    const index = readJSON(indexPath);
    const tiles = index && index.meta && index.meta.tiles;
    if (!Array.isArray(tiles) || !tiles.length) {
      bad.push(region.id + ' has no tiles');
      continue;
    }
    if (tiles.length > 1) multi++;
    const tileDir = path.join(dataDir, region.id, 'tiles');
    for (const key of tiles) {
      const file = path.join(tileDir, key + '.json');
      if (!fs.existsSync(file)) {
        missing.push(region.id + '/tiles/' + key + '.json');
        continue;
      }
      let segs;
      try {
        segs = readJSON(file);
      } catch (err) {
        bad.push(region.id + '/' + key + ' ' + err.message);
        continue;
      }
      if (!Array.isArray(segs)) bad.push(region.id + '/' + key + ' is not a segment list');
    }
  }
  assert.equal(missing.length, 0, 'missing tile files: ' + missing.join(', '));
  assert.equal(bad.length, 0, 'bad tile files: ' + bad.join(', '));
  assert.ok(multi > 0, 'expected multi-area regions');
  const coachella = readJSON(path.join(dataDir, 'coachella', 'index.json'));
  assert.ok(coachella.meta.tiles.length >= 8, 'Coachella is a multi-area town');
});

test('the map tile loader times out, settles every area, and never restores Loading roads', () => {
  const app = fs.readFileSync(path.join(root, 'public', 'app.js'), 'utf8');
  assert.match(app, /Promise\.allSettled/);
  assert.match(app, /AbortController/);
  assert.match(app, /TILE_TIMEOUT_MS/);
  assert.match(app, /finally\{clearTimeout\(timer\)\}/);
  assert.match(app, /finally\{if\(gen===roadLoadGen\)/);
  assert.match(app, /function keepSub\(prev\)\{if\(!prev\|\|loadingSub\(prev\)/);
  assert.match(app, /Loading roads/);
  assert.doesNotMatch(app, /\$\('sub'\)\.innerHTML=window\.ready\?\(prev&&prev\.indexOf\('tileRetry'\)<0\?prev:idle\):idle/);
});
