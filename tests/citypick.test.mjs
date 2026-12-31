// Searchable town picker helpers in public/regions.js. pickerList order stays A-Z.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const G = createRequire(import.meta.url)('../public/regions.js');
const R = JSON.parse(readFileSync(new URL('../public/data/regions.json', import.meta.url)));

test('pickerList stays A-Z and still the city-chip source', () => {
  const ids = G.pickerList(R, null, false).map(o => o.id);
  const names = G.pickerList(R, null, false).map(o => o.text);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
  assert.equal(ids.length, R.filter(r => !r.hidden).length);
});

test('search by city name, short label, and id', () => {
  const byCity = G.filterList(R, null, false, 'Tybee');
  assert.ok(byCity.some(o => o.id === 'tybee'));
  assert.ok(G.filterList(R, null, false, 'san diego').some(o => o.id === 'sd'));
  assert.ok(G.filterList(R, null, false, 'villages').some(o => o.id === 'villages'));
});

test('search by state name and 2-letter state code', () => {
  const fl = G.filterList(R, null, false, 'Florida');
  const flCode = G.filterList(R, null, false, 'FL');
  assert.ok(fl.length > 5);
  assert.ok(fl.every(o => (R.find(r => r.id === o.id) || {}).state === 'FL'));
  assert.ok(flCode.some(o => o.id === 'villages'));
  assert.ok(G.matchesQuery({ id: 'x', short: 'X', state: 'CA' }, 'California'));
});

test('search matches slug, label, and alias fields when present', () => {
  const extra = R.concat([{ id: 'hid', short: 'Hidden Town', name: 'Hidden Town', slug: 'hiddentown', label: 'Secret Cove', aliases: ['Palm Key'], state: 'FL', hidden: true }]);
  assert.equal(G.filterList(extra, null, false, 'Secret Cove').length, 0);
  const kept = G.filterList(extra, 'hid', false, 'Palm Key');
  assert.ok(kept.some(o => o.id === 'hid'));
  assert.ok(G.filterList(R, null, false, 'sandiego').some(o => o.id === 'sd'));
});

test('filtered rows keep A-Z order', () => {
  const rows = G.filterList(R, null, false, 'FL');
  const names = rows.map(o => o.text);
  assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
});

test('empty query returns the full pickerList', () => {
  assert.deepEqual(G.filterList(R, null, false, ''), G.pickerList(R, null, false));
});
