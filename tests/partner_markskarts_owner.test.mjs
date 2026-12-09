// Startup backfill: markskarts (ff7a9dd8c05912bd) gets owner_email only when that field is empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import { makePartner, PartnerStore } from './partner_worker_harness.mjs';

const MARKS_ID = 'ff7a9dd8c05912bd';
const MARKS_SLUG = 'markskarts';
const MARKS_EMAIL = 'msearcy22@gmail.com';

function insertShop(p, { id, slug, owner_email = '', name = 'Test Shop' }) {
  p.store.sql.exec(
    'INSERT INTO shops(id,slug,name,region_id,owner_email,disabled,created_at) VALUES(?,?,?,?,?,?,?)',
    id, slug, name, 'sd', owner_email, 0, 1,
  );
}

function restart(p) {
  return new PartnerStore(p.store.ctx, p.env);
}

function ownerOf(store, id) {
  const row = store.one('SELECT id, slug, owner_email FROM shops WHERE id=?', id);
  return row ? row.owner_email : null;
}

test('empty owner_email on markskarts id and slug is set on startup', () => {
  const p = makePartner();
  insertShop(p, { id: MARKS_ID, slug: MARKS_SLUG, name: "Mark's Karts", owner_email: '' });
  const store = restart(p);
  assert.equal(ownerOf(store, MARKS_ID), MARKS_EMAIL);
  assert.equal(store.one('SELECT slug FROM shops WHERE id=?', MARKS_ID).slug, MARKS_SLUG);
});

test('a second startup leaves the backfilled email in place', () => {
  const p = makePartner();
  insertShop(p, { id: MARKS_ID, slug: MARKS_SLUG, owner_email: '' });
  restart(p);
  const again = restart(p);
  assert.equal(ownerOf(again, MARKS_ID), MARKS_EMAIL);
});

test('an already-set owner_email is not overwritten', () => {
  const p = makePartner();
  insertShop(p, { id: MARKS_ID, slug: MARKS_SLUG, owner_email: 'already@example.com' });
  const store = restart(p);
  assert.equal(ownerOf(store, MARKS_ID), 'already@example.com');
});

test('the matching email already in place stays put', () => {
  const p = makePartner();
  insertShop(p, { id: MARKS_ID, slug: MARKS_SLUG, owner_email: MARKS_EMAIL });
  const store = restart(p);
  assert.equal(ownerOf(store, MARKS_ID), MARKS_EMAIL);
});

test('a different shop with an empty owner_email is not touched', () => {
  const p = makePartner();
  insertShop(p, { id: 'abcd1234efgh5678', slug: 'othershop', owner_email: '' });
  insertShop(p, { id: MARKS_ID, slug: MARKS_SLUG, owner_email: '' });
  const store = restart(p);
  assert.equal(ownerOf(store, 'abcd1234efgh5678'), '');
  assert.equal(ownerOf(store, MARKS_ID), MARKS_EMAIL);
});

test('matching id with a different slug is not updated', () => {
  const p = makePartner();
  insertShop(p, { id: MARKS_ID, slug: 'not-markskarts', owner_email: '' });
  const store = restart(p);
  assert.equal(ownerOf(store, MARKS_ID), '');
});

test('matching slug with a different id is not updated', () => {
  const p = makePartner();
  insertShop(p, { id: '0000000000000000', slug: MARKS_SLUG, owner_email: '' });
  const store = restart(p);
  assert.equal(ownerOf(store, '0000000000000000'), '');
});

test('startup with no markskarts row is a no-op', () => {
  const p = makePartner();
  const store = restart(p);
  assert.equal(store.one('SELECT id FROM shops WHERE id=? OR slug=?', MARKS_ID, MARKS_SLUG), null);
});
