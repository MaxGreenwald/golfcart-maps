// Joyride helpers: nearby fun spots, moving/cruising checks (public/joyride.js).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const J = require('../public/joyride.js');

const HERE = [32.7980, -117.2466];

test('nearby keeps fun spots inside the cruise radius and drops the rest', () => {
  const pois = [
    ['Taco Stand', 'restaurant', -117.2466, 32.7982, ''],
    ['Office Park', 'school', -117.2466, 32.7981, ''],
    ['Far Cafe', 'cafe', -117.2000, 32.8500, ''],
    ['City Hall', 'city', -117.2465, 32.7980, ''],
    ['Shore Park', 'park', -117.2470, 32.7984, ''],
  ];
  const golf = [{ name: 'Local Links', lat: 32.7990, lon: -117.2460 }];
  const near = J.nearby(HERE[0], HERE[1], pois, golf);
  const names = near.map(p => p.name);
  assert.deepEqual(names, ['Taco Stand', 'Shore Park', 'Local Links']);
  assert.ok(near.every(p => p.m <= J.NEAR_M));
  assert.equal(near[0].kind, 'restaurant');
});

test('nearby caps the list and skips duplicate names at the same spot', () => {
  const pois = [];
  for (let i = 0; i < 12; i++) pois.push(['Cafe ' + i, 'cafe', -117.2466, 32.7980 + i * 0.0002, '']);
  pois.push(['Cafe 0', 'cafe', -117.2466, 32.7980, '']);
  const near = J.nearby(HERE[0], HERE[1], pois, [], { limit: 8 });
  assert.equal(near.length, 8);
  assert.equal(near.filter(p => p.name === 'Cafe 0').length, 1);
});

test('moving and cruising use GPS speed, not a missing value', () => {
  assert.equal(J.moving({ speed: 0.9 }), true);
  assert.equal(J.moving({ speed: 0.2 }), false);
  assert.equal(J.moving({}), false);
  assert.equal(J.cruising({ speed: 2 }), true);
  assert.equal(J.cruising({ speed: 1 }), false);
});
