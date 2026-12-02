// node --test tests/failed_searches.test.mjs
// Failed route searches for the daily dashboard: same install exclusion as /stats, only the day window, only route_failed rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { ensureSchema } from '../lib/analytics_store.js';
import { computeFailedSearches } from '../lib/failed_searches.js';
import { sanitize } from '../lib/analytics.js';
import { insertEvent } from '../lib/analytics_store.js';
import { EXCLUDE_IIDS } from '../lib/analytics_exclude.js';

const NOW = Date.parse('2026-12-01T18:00:00Z');
const REAL = '11111111-1111-4111-8111-111111111111', REAL2 = '22222222-2222-4222-8222-222222222222';
function store() {
  const db = new DatabaseSync(':memory:'); const exec = (s, ...a) => { db.prepare(s).run(...a); }, q = (s, ...a) => db.prepare(s).all(...a);
  ensureSchema(exec, q);
  const add = (e, p, o = {}) => { const r = sanitize({ e, t: o.t ?? 'sd', pl: o.pl || 'web', i: o.iid ?? REAL, s: 'sess-aaaaaaaa', p: { ...p, ...(o.internal ? { internal: o.internal } : {}) } }); insertEvent(q, exec, r, o.ts ?? NOW); };
  return { db, q, add };
}
const F = (from, to, reason = 'no_legal_route') => ({ from, to, reason });

test('counts failed searches by reason, town, day and repeated start/end cell', () => {
  const s = store();
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'));
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'), { iid: REAL2 });
  s.add('route_failed', F('32.96,-117.27', '32.99,-117.28', 'no_road_nearby'), { ts: NOW - 86400000 });
  s.add('route_failed', F('29.89,-81.31', '29.90,-81.30'), { t: 'staug', pl: 'carplay' });
  s.add('route_searched', { ok: false, reason: 'no_legal_route' });
  const r = computeFailedSearches(s.q, { days: 7, now: NOW });
  assert.equal(r.total, 4);
  assert.deepEqual(r.by_reason, [{ reason: 'no_legal_route', n: 3 }, { reason: 'no_road_nearby', n: 1 }]);
  assert.deepEqual(r.by_town, [{ town: 'sd', failed: 3, no_legal_route: 2 }, { town: 'staug', failed: 1, no_legal_route: 1 }]);
  assert.deepEqual(r.top_routes[0], { from: '32.96,-117.27', to: '32.72,-117.16', n: 2 });
  assert.deepEqual(r.daily, [{ day: '2026-12-01', failed: 3 }, { day: '2026-11-30', failed: 1 }]);
});

test('only the day window is read; internal, test and denylisted installs are left out', () => {
  const s = store();
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'));
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'), { ts: NOW - 40 * 86400000 });
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'), { iid: REAL2, internal: 'sim' });
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'), { iid: EXCLUDE_IIDS[0] });
  assert.equal(computeFailedSearches(s.q, { days: 7, now: NOW }).total, 1);
  assert.equal(computeFailedSearches(s.q, { days: 90, now: NOW }).total, 2, 'the old event counts once the window reaches it');
});

test('the query reads only route_failed rows through the (event, day) index', () => {
  const s = store();
  for (let i = 0; i < 200; i++) s.add('route_searched', { ok: true, mi: 1 });
  s.add('route_failed', F('32.96,-117.27', '32.72,-117.16'));
  const plan = s.q(`EXPLAIN QUERY PLAN SELECT day FROM events INDEXED BY ev_event_day WHERE event='route_failed' AND day>=?`, '2026-11-01').map(r => r.detail).join(' ');
  assert.match(plan, /ev_event_day \(event=\? AND day>\?\)/);
  assert.equal(computeFailedSearches(s.q, { days: 7, now: NOW }).total, 1);
});

test('an empty store gives empty tables, not an error', () => {
  const r = computeFailedSearches(store().q, { days: 7, now: NOW });
  assert.equal(r.total, 0); assert.deepEqual(r.by_reason, []); assert.deepEqual(r.top_routes, []);
});
