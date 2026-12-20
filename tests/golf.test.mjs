// Free sample course ranking and unlock checks for public/golf.js.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';

const G = createRequire(import.meta.url)('../public/golf.js');
const courses = [
  { id: 'osm:w1', name: 'Alpha Club', personal_cart_policy: 'unknown' },
  { id: 'osm:w2', name: 'Bravo Club', personal_cart_policy: 'allowed' },
  { id: 'osm:w3', name: 'Charlie Club', personal_cart_policy: 'unknown' },
];

test('sample course prefers a confirmed policy, then mapped geometry, then the first course', () => {
  assert.equal(G.sampleId(courses, []), 'osm:w2');
  assert.equal(G.sampleId(courses, ['osm:w3']), 'osm:w2');
  assert.equal(G.sampleId(courses, ['osm:w2', 'osm:w3']), 'osm:w2');
  const unknown = courses.map(c => ({ ...c, personal_cart_policy: 'unknown' }));
  assert.equal(G.sampleId(unknown, ['osm:w3']), 'osm:w3');
  assert.equal(G.sampleId(unknown, []), 'osm:w1');
  assert.equal(G.sampleId([], ['osm:w1']), null);
});

test('free users unlock only the sample course; a map plan unlocks every course', () => {
  assert.equal(G.courseOpen(courses[1], 'osm:w2', false), true);
  assert.equal(G.courseOpen(courses[0], 'osm:w2', false), false);
  assert.equal(G.courseOpen(courses[0], 'osm:w2', true), true);
});

test('mapped ids come from golf_maps.json', () => {
  assert.deepEqual(G.mappedIds({ mapped: ['osm:w2'], courses: { 'osm:w9': {} } }), ['osm:w2']);
  assert.deepEqual(G.mappedIds({ courses: { 'osm:w3': { holes: [] } } }), ['osm:w3']);
  assert.equal(G.hasGeometry({ holes: [{ n: 1, pts: [] }] }), true);
  assert.equal(G.hasGeometry({ h: [[1, 4, [-117.25, 32.8, -117.24, 32.81]]] }), true);
  assert.equal(G.hasGeometry({ holes: [], greens: [], fairways: [], paths: [] }), false);
  assert.deepEqual(G.courseFeat({ h: [[1, 4, [-117.25, 32.8, -117.24, 32.81]]], p: [[-117.25, 32.8, -117.24, 32.81]] }).holes[0].n, 1);
});

test('golf helpers stay free of banned UI words', () => {
  const src = readFileSync('public/golf.js', 'utf8');
  assert.equal(src.includes('\u2014'), false);
  assert.equal(/\bbeta\b/i.test(src), false);
  assert.equal(/verified/i.test(src), false);
});
