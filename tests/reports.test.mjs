// node --test tests/reports.test.mjs
// Road reports: the schema (lib/reports.js), the /api/road-report Pages Function, the real gcm-reports Worker on node:sqlite
// (rate limits, spam guards, dedupe, email to max@golfcartmap.com only), and the export into research/road_reports.json.
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { sanitizeReport, spamVerdict, rateVerdict, queued, review, activeAvoids, toResearchEntry, cleanContact, LIMITS, MIN_FILL_MS } from '../lib/reports.js';
import { NOTIFY_TO, buildEmail, isTest } from '../lib/report_notify.js';
import { onRequestPost, onRequestGet, onRequestOptions, queueFor, requesterKey } from '../functions/api/road-report.js';
import { merge } from '../scripts/export_reports.mjs';

const good = { issue: 'allow', lat: 32.97, lon: -117.27, region: 'sd', road: 'Camino del Mar', seg: 'sd:41-97', notes: 'Signed 25' };

test('sanitizeReport keeps the fields we need and drops everything else', () => {
  const r = sanitizeReport({ ...good, kind: 'road', hw: 'primary', shown: '30 mph (OSM tag), OK for LSV', speed: 25, contact: 'a@b.co', mode: 'cart', app: 'mr-1', built: '2026-10-29', ip: '1.2.3.4', ua: 'x', iid: 'abc', hp: '', ft: 5000 });
  assert.deepEqual(Object.keys(r).sort(), ['app', 'built', 'contact', 'from', 'hw', 'issue', 'kind', 'lat', 'lon', 'mode', 'notes', 'region', 'road', 'seg', 'shown', 'speed', 'to'].sort());
  assert.equal(r.seg, 'sd:41-97'); assert.equal(r.contact, 'a@b.co'); assert.equal(r.from, null);
  for (const bad of ['1.2.3.4', 'iid', 'hp', 'ft']) assert.ok(!JSON.stringify(r).includes(bad));
});

test('the four app choices map to stored issue types; unknown issues and bad coordinates are refused', () => {
  for (const issue of ['block', 'allow', 'wrong_speed', 'other']) assert.ok(sanitizeReport({ ...good, issue }), issue);
  for (const bad of [{ issue: 'nope' }, { lat: 'x' }, { lat: 91 }, { lon: 181 }, { lat: null }, { lat: true }, { lat: '' }]) assert.equal(sanitizeReport({ ...good, ...bad }), null, JSON.stringify(bad));
  assert.equal(sanitizeReport(null), null); assert.equal(sanitizeReport([]), null); assert.equal(sanitizeReport('x'), null);
});

test('dead-end reports carry the search start and end at 4 decimals; a normal road report never does', () => {
  const d = sanitizeReport({ ...good, kind: 'dead_end', from: { lat: 32.959512, lon: -117.265512 }, to: { lat: 32.7157, lon: -117.1611 } });
  assert.deepEqual(d.from, { lat: 32.9595, lon: -117.2655 }); assert.deepEqual(d.to, { lat: 32.7157, lon: -117.1611 });
  assert.equal(sanitizeReport({ ...good, from: { lat: 1, lon: 2 } }).from, null);
  assert.equal(sanitizeReport({ ...good, kind: 'dead_end', from: { lat: 'x', lon: 2 } }).from, null);
});

test('notes lose emails, phone numbers and links; contact is its own field and only a real email or phone survives', () => {
  const r = sanitizeReport({ ...good, notes: 'call 619-555-1212 or me@x.com see https://spam.example/buy and www.spam.example' });
  assert.ok(!/619|@|spam/.test(r.notes), r.notes);
  assert.equal(cleanContact('Me@Example.com'), 'Me@Example.com');
  assert.equal(cleanContact('(619) 555-1212'), '(619) 555-1212');
  for (const bad of ['', 'call me maybe', '12', '<script>@x.y</script>', 'x'.repeat(200), null, 5]) assert.equal(cleanContact(bad), null, String(bad));
});

test('free text is trimmed and capped; control characters are removed', () => {
  const r = sanitizeReport({ ...good, notes: 'a\u0000b\n\nc' + 'z'.repeat(900), road: 'R'.repeat(300), region: 'Bad Region!' });
  assert.ok(r.notes.length <= 500 && !/[\u0000-\u001f]/.test(r.notes)); assert.equal(r.road.length, 120); assert.equal(r.region, null);
});

test('spam guards: a filled honeypot and a form sent too fast are bots; a normal form is not', () => {
  assert.equal(spamVerdict({ ...good, hp: 'http://x' }), 'honeypot');
  assert.equal(spamVerdict({ ...good, hp: '', ft: MIN_FILL_MS - 1 }), 'too_fast');
  assert.equal(spamVerdict({ ...good, hp: '', ft: MIN_FILL_MS }), null);
  assert.equal(spamVerdict(good), null);
});

test('rate verdicts', () => {
  const z = { hour: 0, day: 0, noKeyHour: 0, key10: 0, keyDay: 0 };
  assert.equal(rateVerdict(z, true), null);
  assert.equal(rateVerdict({ ...z, key10: LIMITS.perKey10min }, true), 'slow_down');
  assert.equal(rateVerdict({ ...z, keyDay: LIMITS.perKeyDay }, true), 'daily_limit');
  assert.equal(rateVerdict({ ...z, hour: LIMITS.perHourAll }, true), 'busy');
  assert.equal(rateVerdict({ ...z, noKeyHour: LIMITS.noKeyPerHour }, false), 'busy');
  assert.equal(rateVerdict({ ...z, noKeyHour: LIMITS.noKeyPerHour - 1 }, false), null);
});

test('guard: reports never change legality data (reviewing changes status and a short avoid only)', () => {
  const row = queued(sanitizeReport({ ...good, issue: 'closed' }), 1000, 'id1');
  assert.equal(row.status, 'pending'); assert.deepEqual(activeAvoids([row], 2000), []);
  const acc = review(row, { status: 'accepted', avoid_days: 3 }, 5000);
  assert.equal(acc.lat, row.lat); assert.equal(acc.issue, 'closed'); assert.equal(activeAvoids([acc], 6000).length, 1);
  assert.throws(() => review(queued(sanitizeReport(good), 1, 'x'), { status: 'accepted', avoid_days: 3 }, 2), /closures\/hazards/);
  assert.throws(() => review(row, { status: 'accepted', avoid_days: 99 }, 2));
  assert.deepEqual(activeAvoids([acc], 5000 + 4 * 86400000), [], 'expired');
});

test('guard: no data build script and no app routing code reads reports', () => {
  for (const f of readdirSync('scripts').filter(f => /^(build_|overrides|roadrule|islands|apply_beta)/.test(f))) {
    assert.ok(!/gcm-reports|api\/report|lib\/reports|road_reports/.test(readFileSync('scripts/' + f, 'utf8')), f);
  }
  const app = readFileSync('public/app.js', 'utf8');
  assert.ok(!/AVOIDS|\/active/.test(app), 'the app does not steer by reports');
  const cls = app.match(/const cls=s=>[^\n]*/)[0]; assert.ok(!/report/i.test(cls));
});

test('the contact is kept out of the research file unless asked for', () => {
  const row = queued(sanitizeReport({ ...good, contact: 'a@b.co', shown: '30 mph (OSM tag)', kind: 'dead_end', from: { lat: 1, lon: 2 }, to: { lat: 3, lon: 4 } }), Date.parse('2026-12-02T01:30:00Z'), 'r1');
  const e = toResearchEntry(row);
  assert.equal(e.reported_by, 'app user'); assert.ok(!JSON.stringify(e).includes('a@b.co'));
  assert.equal(e.date, '2026-12-01'); assert.match(e.note, /segment sd:41-97/); assert.match(e.note, /no legal route from 1,2 to 3,4/);
  assert.equal(e.link, 'https://golfcartmap.com/?lat=32.97&lon=-117.27&z=18&r=sd');
  assert.equal(toResearchEntry(row, { withContact: true }).reported_by, 'a@b.co');
});

test('export adds new reports once, never touches existing entries, skips rejected', () => {
  const file = { _note: 'n', reports: [{ id: 'old', road: 'keep me' }] };
  const rows = [{ ...queued(sanitizeReport(good), 2000, 'a'), }, { ...queued(sanitizeReport(good), 1000, 'b'), status: 'rejected' }, queued(sanitizeReport(good), 1500, 'old')];
  const m = merge(file, rows);
  assert.deepEqual(m.added.map(x => x.id), ['a']); assert.equal(m.file.reports[0].road, 'keep me'); assert.equal(m.file._note, 'n');
  assert.equal(merge(m.file, rows).added.length, 0, 'second run adds nothing');
});

test('the email goes to max@golfcartmap.com and shows the segment, search points and contact', () => {
  assert.equal(NOTIFY_TO, 'max@golfcartmap.com');
  const r = queued(sanitizeReport({ ...good, contact: 'a@b.co', kind: 'dead_end', from: { lat: 32.9595, lon: -117.2655 }, to: { lat: 32.7157, lon: -117.1611 }, notes: '<b>hi</b>' }), Date.now(), 'r1');
  const m = buildEmail([r]);
  assert.match(m.text, /segment sd:41-97/); assert.match(m.text, /No legal route from 32.9595, -117.2655 to 32.7157, -117.1611/); assert.match(m.text, /Contact: a@b.co/);
  assert.ok(!m.html.includes('<b>hi</b>'), 'notes are escaped'); assert.match(m.html, / PT/);
  assert.ok(isTest({ notes: '[automated test] x' }) && !isTest({ notes: 'x' }));
  const src = readFileSync('workers/reports/src/index.js', 'utf8');
  assert.equal([...src.matchAll(/to:\s*([A-Za-z_.']+)/g)].map(x => x[1]).join(), 'NOTIFY_TO', 'the Worker only ever emails NOTIFY_TO');
});

// ---------- /api/road-report Pages Function
const reqOf = (b, o = {}) => new Request(o.url || 'https://golfcartmap.com/api/road-report', { method: 'POST', body: typeof b === 'string' ? b : JSON.stringify(b), headers: { 'cf-connecting-ip': '203.0.113.9', 'user-agent': 'UA-secret', cookie: 'a=b', ...(o.headers || {}) } });
async function withFetch(fn, impl) { const of = globalThis.fetch; const sent = []; globalThis.fetch = async (u, o) => { sent.push({ u, o, b: JSON.parse(o.body) }); return impl(u, o) }; try { return await fn(sent) } finally { globalThis.fetch = of } }

test('/api/road-report: host routing, cleaning, nothing identifying is forwarded', async () => {
  assert.match(queueFor('golfcartmap.com', {}), /\/\/gcm-reports\./); assert.match(queueFor('www.golfcartmap.com', {}), /\/\/gcm-reports\./);
  assert.match(queueFor('branch.golfcart-maps.pages.dev', {}), /\/\/gcm-reports-preview\./);
  await withFetch(async sent => {
    const r = await onRequestPost({ request: reqOf({ ...good, email: 'x@y.z', iid: 'i', hp: '', ft: 4000, contact: 'a@b.co' }), env: {} });
    assert.equal(r.status, 202); assert.deepEqual(await r.json(), { ok: true, id: 'z1', status: 'pending' });
    assert.equal(sent.length, 1); assert.match(sent[0].u, /gcm-reports\..*\/r$/);
    for (const k of ['email', 'iid', 'hp', 'ft']) assert.ok(!(k in sent[0].b), k);
    const h = JSON.stringify([...Object.entries(sent[0].o.headers)]), all = h + sent[0].o.body;
    assert.ok(!/203\.0\.113\.9|UA-secret|cookie/i.test(all), 'no IP, user agent or cookie is forwarded');
    assert.match(sent[0].o.headers['x-rl'], /^[a-f0-9]{24}$/); assert.ok(!('x-ingest-key' in sent[0].o.headers));
  }, async () => new Response(JSON.stringify({ id: 'z1', status: 'pending' }), { status: 202 }));
});

test('/api/road-report: bad input, bots, rate limits, outages, CORS', async () => {
  await withFetch(async sent => {
    assert.equal((await onRequestPost({ request: reqOf({ issue: 'nope' }), env: {} })).status, 400);
    assert.equal((await onRequestPost({ request: reqOf('{not json'), env: {} })).status, 400);
    assert.equal((await onRequestPost({ request: reqOf('x'.repeat(4001)), env: {} })).status, 413);
    const bot = await onRequestPost({ request: reqOf({ ...good, hp: 'buy now' }), env: {} }); assert.equal(bot.status, 202);
    const fast = await onRequestPost({ request: reqOf({ ...good, hp: '', ft: 200 }), env: {} }); assert.equal(fast.status, 202);
    assert.equal(sent.length, 0, 'bots look accepted but nothing is forwarded');
    const lim = await onRequestPost({ request: reqOf(good), env: {} }); assert.equal(lim.status, 429); assert.equal((await lim.json()).error, 'rate_limited');
    assert.equal(onRequestOptions().status, 204); assert.equal(onRequestOptions().headers.get('access-control-allow-origin'), '*');
    assert.equal(onRequestGet().status, 405);
    assert.equal(lim.headers.get('access-control-allow-origin'), '*', 'the iOS app posts from another origin');
  }, async () => new Response('{}', { status: 429 }));
  await withFetch(async () => { assert.equal((await onRequestPost({ request: reqOf(good), env: {} })).status, 502) }, async () => { throw new Error('down') });
  await withFetch(async () => { assert.equal((await onRequestPost({ request: reqOf(good), env: {} })).status, 502) }, async () => new Response('x', { status: 500 }));
});

test('/api/road-report: ingest key is sent when configured; the requester hash is salted and dated', async () => {
  await withFetch(async sent => { await onRequestPost({ request: reqOf(good), env: { REPORTS_INGEST_KEY: 'k-test' } }); assert.equal(sent[0].o.headers['x-ingest-key'], 'k-test') },
    async () => new Response(JSON.stringify({ id: 'q' }), { status: 202 }));
  const a = await requesterKey('1.1.1.1', {}, '2026-12-01'), b = await requesterKey('1.1.1.1', {}, '2026-12-02'), c = await requesterKey('1.1.1.1', { REPORT_RL_SALT: 's' }, '2026-12-01');
  assert.notEqual(a, b); assert.notEqual(a, c); assert.equal(await requesterKey('', {}), '');
});

// ---------- the real Worker on node:sqlite
const STUB = 'export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(spec, ctx, next) {
  if (spec === 'cloudflare:workers') return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(STUB)}), shortCircuit: true };
  return next(spec, ctx);
}`));
const { default: worker, Queue } = await import('../workers/reports/src/index.js');
function makeWorker(env = {}) {
  const db = new DatabaseSync(':memory:'); let alarm = null;
  const sql = { exec(q, ...b) { const st = db.prepare(q); const rows = /^\s*(select|pragma|with)\b/i.test(q) || /\breturning\b/i.test(q) ? st.all(...b).map(x => ({ ...x })) : (st.run(...b), []); return rows } };
  const storage = { sql, setAlarm: async t => { alarm = t }, getAlarm: async () => alarm };
  const mails = [];
  const e = { REVIEW_KEY: 'rk', MAILER_KEY: 'mk', MAILER: { fetch: async (u, o) => { mails.push(JSON.parse(o.body)); return new Response('{}') } }, ...env };
  const q = new Queue({ storage }, e); e.QUEUE = { idFromName: () => 'g', get: () => ({ fetch: (u, o) => q.fetch(new Request(u, o)) }) };
  const post = (b, h = {}) => worker.fetch(new Request('https://w/r', { method: 'POST', body: JSON.stringify(b), headers: h }), e);
  return { e, q, post, mails, db, alarm: () => alarm, call: (path, o) => worker.fetch(new Request('https://w' + path, o), e) };
}
const key = n => ({ 'x-rl': String(n).padStart(24, 'a').slice(-24).replace(/[^a-f0-9]/g, 'b') });

test('Worker: a report is stored pending and queued for an email to max only', async () => {
  const w = makeWorker();
  const r = await w.post({ ...good, contact: 'a@b.co', hp: '', ft: 3000 }, key(1)); assert.equal(r.status, 202);
  const list = await (await w.call('/queue', { headers: { 'x-review-key': 'rk' } })).json();
  assert.equal(list.length, 1); assert.equal(list[0].status, 'pending'); assert.equal(list[0].seg, 'sd:41-97'); assert.equal(list[0].contact, 'a@b.co');
  assert.ok(await w.alarm(), 'an email is scheduled');
  await w.q.alarm(); assert.equal(w.mails.length, 1); assert.equal(w.mails[0].to, 'max@golfcartmap.com'); assert.match(w.mails[0].text, /Contact: a@b.co/);
  assert.equal(JSON.stringify(list).match(/\d+\.\d+\.\d+\.\d+/), null, 'no IP stored');
});

test('Worker: test reports never email; bots are dropped quietly; the queue needs the review key', async () => {
  const w = makeWorker();
  await w.post({ ...good, notes: '[automated test] x' }, key(1)); assert.equal(await w.alarm(), null);
  const bot = await w.post({ ...good, hp: 'x' }, key(2)); assert.equal(bot.status, 202);
  const fast = await w.post({ ...good, lat: 33, hp: '', ft: 10 }, key(2)); assert.equal(fast.status, 202);
  const list = await (await w.call('/queue', { headers: { 'x-review-key': 'rk' } })).json(); assert.equal(list.length, 1, 'only the test report was stored');
  assert.equal((await w.call('/queue')).status, 401); assert.equal((await w.call('/queue', { headers: { 'x-review-key': 'bad' } })).status, 401);
  assert.equal((await w.call('/review', { method: 'POST', body: '{}' })).status, 401);
});

test('Worker: per-requester limit (5 in 10 minutes), a different requester is unaffected', async () => {
  const w = makeWorker();
  for (let i = 0; i < LIMITS.perKey10min; i++) assert.equal((await w.post({ ...good, lat: 32 + i / 100 }, key(7))).status, 202, 'report ' + i);
  const over = await w.post({ ...good, lat: 31 }, key(7)); assert.equal(over.status, 429); assert.equal((await over.json()).error, 'slow_down');
  assert.equal((await w.post({ ...good, lat: 30 }, key(8))).status, 202);
});

test('Worker: daily per-requester limit and the global hourly cap', async () => {
  const w = makeWorker(), now = Date.now();
  for (let i = 0; i < LIMITS.perKeyDay; i++) w.db.prepare('INSERT INTO rl VALUES(?,?)').run('c'.repeat(24), now - 3 * 3600e3 - i);
  const d = await w.post({ ...good, lat: 20 }, { 'x-rl': 'c'.repeat(24) }); assert.equal(d.status, 429); assert.equal((await d.json()).error, 'daily_limit');
  const g = makeWorker();
  for (let i = 0; i < LIMITS.perHourAll; i++) g.db.prepare('INSERT INTO reports VALUES(?,?,?,?)').run('id' + i, now - i, 'pending', JSON.stringify({ ...good, id: 'id' + i, ts: now - i }));
  const h = await g.post({ ...good, lat: 21 }, key(9)); assert.equal(h.status, 429); assert.equal((await h.json()).error, 'busy');
});

test('Worker: calls without a requester hash share one small bucket', async () => {
  const w = makeWorker();
  for (let i = 0; i < LIMITS.noKeyPerHour; i++) assert.equal((await w.post({ ...good, lat: 32 + i / 100 })).status, 202);
  assert.equal((await w.post({ ...good, lat: 12 })).status, 429);
});

test('Worker: the same report twice is stored once and does not use up the limit', async () => {
  const w = makeWorker();
  const a = await (await w.post(good, key(3))).json(), b = await (await w.post(good, key(3))).json();
  assert.equal(a.id, b.id); assert.equal((await (await w.call('/queue', { headers: { 'x-review-key': 'rk' } })).json()).length, 1);
});

test('Worker: with INGEST_KEY set, only a caller that has it can post', async () => {
  const w = makeWorker({ INGEST_KEY: 'ik' });
  assert.equal((await w.post(good, key(1))).status, 401);
  assert.equal((await w.post(good, { ...key(1), 'x-ingest-key': 'wrong' })).status, 401);
  assert.equal((await w.post(good, { ...key(1), 'x-ingest-key': 'ik' })).status, 202);
});

test('Worker: bad and oversize bodies', async () => {
  const w = makeWorker();
  assert.equal((await w.post({ issue: 'x' }, key(1))).status, 400);
  assert.equal((await w.call('/r', { method: 'POST', body: 'x'.repeat(4001) })).status, 413);
});

test('Worker: only closures and hazards can become a temporary avoid, and /active shows points only', async () => {
  const w = makeWorker();
  const id = (await (await w.post({ ...good, issue: 'closed' }, key(1))).json()).id;
  const rev = b => w.call('/review', { method: 'POST', headers: { 'x-review-key': 'rk' }, body: JSON.stringify(b) });
  assert.equal((await rev({ id, status: 'accepted', avoid_days: 2 })).status, 200);
  const act = await (await w.call('/active')).json(); assert.equal(act.length, 1); assert.deepEqual(Object.keys(act[0]).sort(), ['id', 'issue', 'lat', 'lon', 'road', 'until']);
  const id2 = (await (await w.post({ ...good, issue: 'allow', lat: 33 }, key(1))).json()).id;
  assert.equal((await rev({ id: id2, status: 'accepted', avoid_days: 2 })).status, 400);
});
