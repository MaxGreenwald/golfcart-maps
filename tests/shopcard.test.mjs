// public/shopcard.js pure helpers: only listed shops get a card, slugs are tokens, copy has no em dash.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const SC = require('../public/shopcard.js');
const shops = JSON.parse(readFileSync(new URL('../public/data/shops.json', import.meta.url)));

test('Beach Golf Cart Rentals & Sales is listed', () => {
  assert.deepEqual(SC.shopFor(shops, 'beach-golf-cart-rentals'), { slug: 'beach-golf-cart-rentals', name: 'Beach Golf Cart Rentals & Sales' });
});
test('unknown, inherited or empty slugs get no card', () => {
  for (const s of ['nope', '__proto__', 'constructor', '_note', '']) assert.equal(SC.shopFor(shops, s), null, s);
});
test('slugs are lowercase tokens; anything else is dropped', () => {
  assert.equal(SC.cleanSlug(' Beach-Golf-Cart-Rentals '), 'beach-golf-cart-rentals');
  for (const s of ['<img src=x>', 'a b', 'a/b', '-x', 'x'.repeat(65), null, undefined]) assert.equal(SC.cleanSlug(s), '', String(s));
});
test('card copy', () => {
  const t = SC.copy({ name: 'Beach Golf Cart Rentals & Sales' }, 'Grand Strand');
  assert.equal(t.title, 'Golf Cart Maps, brought to you by Beach Golf Cart Rentals & Sales');
  assert.match(t.out, /outside Grand Strand/);
  for (const v of Object.values(t)) assert.ok(!v.includes('\u2014'), v);
});
