// Road reports from the app: one shared schema for the app form, /api/road-report, the gcm-reports Worker and the tests.
// TOP-OF-PYRAMID RULES (enforced here, tested in tests/reports.test.mjs):
//  1. Reports NEVER change legality data. Nothing in this module returns speed limits, road classes or allow/block
//     decisions, and no data build script (scripts/build_*.py, overrides.py) reads the queue. A "wrong speed" or
//     "should be open" report only becomes a data change when a person edits scripts/overrides.py with a source.
//  2. Routing only steers around a report after a person reviews it AND gives it a short expiry (temporary closures
//     and hazards). Unreviewed reports have no effect on anyone's map. (The app does not read /active today.)
//  3. Stored: issue type, road name, segment id, coordinates, region, optional suggested speed, short notes,
//     optional contact (only if the person typed one), search start and end for a dead-end report (4 decimals),
//     app version. Never stored: IP address, user agent, install or session ids. The contact goes into the email to
//     max@golfcartmap.com and the queue, and is left out of research/road_reports.json unless asked for.
export const ISSUES = ['wrong_speed', 'allow', 'block', 'closed', 'hazard', 'other'];
export const KINDS = ['road', 'dead_end'];
export const AVOIDABLE = ['closed', 'hazard'];          // only these can ever become a temporary routing avoid
export const MAX_AVOID_DAYS = 14;
// Spam guards (the Worker applies the limits; sanitizeReport and spamVerdict are pure so the tests can pin them).
export const MIN_FILL_MS = 1500;                        // faster than a person can pick an issue and tap Send
export const LIMITS = { perKey10min: 5, perKeyDay: 20, perHourAll: 120, perDayAll: 2000, noKeyPerHour: 10 };
const REGION = /^[a-z0-9]{1,20}$/;
const SEG = /^[A-Za-z0-9:_.-]{1,60}$/;
const clean = (v, n) => typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n) : '';
const num = (v, lo, hi) => { if (v === '' || v == null || typeof v === 'boolean') return null; const n = +v; return Number.isFinite(n) && n >= lo && n <= hi ? n : null };
const EMAIL = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/;
const NOTE_EMAIL = /[^\s@]+@[^\s@]+\.[^\s@]+/g, NOTE_PHONE = /\+?\d[\d ().-]{7,}\d/g, NOTE_LINK = /\b(?:https?:\/\/|www\.)\S+/gi;
/** A contact the person typed on purpose: an email address or a phone number. Anything else is dropped. */
export function cleanContact(v) {
  const s = clean(v, 100); if (!s) return null;
  if (EMAIL.test(s)) return s;
  const d = s.replace(/\D/g, ''); return /^[+(\d][\d ().+-]{6,}$/.test(s) && d.length >= 7 && d.length <= 15 ? s : null;
}
const pt = v => { if (!v || typeof v !== 'object') return null; const la = num(v.lat, -90, 90), lo = num(v.lon, -180, 180); return la == null || lo == null ? null : { lat: +la.toFixed(4), lon: +lo.toFixed(4) } };
/** Clean an incoming report; returns null if unusable. Unknown fields (honeypot, timing, anything else) are dropped. */
export function sanitizeReport(b) {
  if (!b || typeof b !== 'object' || Array.isArray(b)) return null;
  const issue = ISSUES.includes(b.issue) ? b.issue : null, lat = num(b.lat, -90, 90), lon = num(b.lon, -180, 180);
  if (!issue || lat == null || lon == null) return null;
  const region = typeof b.region === 'string' && REGION.test(b.region) ? b.region : null;
  // notes: drop anything that looks like an email, phone number or link (contact goes in its own field)
  const notes = clean(b.notes, 500).replace(NOTE_LINK, '[link removed]').replace(NOTE_EMAIL, '[email removed]').replace(NOTE_PHONE, '[number removed]');
  const sp = num(b.speed, 5, 70), kind = KINDS.includes(b.kind) ? b.kind : 'road';
  const seg = typeof b.seg === 'string' && SEG.test(b.seg) ? b.seg : null;
  const out = { issue, kind, lat: +lat.toFixed(5), lon: +lon.toFixed(5), region, road: clean(b.road, 120) || '(not a specific road)',
    seg, hw: clean(b.hw, 30) || null, shown: clean(b.shown, 80) || null, speed: sp == null ? null : Math.round(sp), notes,
    contact: cleanContact(b.contact), from: null, to: null, mode: ['lsv', 'cart'].includes(b.mode) ? b.mode : null,
    app: clean(b.app, 30) || null, built: clean(b.built, 30) || null };
  if (kind === 'dead_end') { out.from = pt(b.from); out.to = pt(b.to); }
  return out;
}
/** Bots: a filled honeypot field, or a form sent faster than a person can fill it. Returns a reason or null (silently dropped). */
export function spamVerdict(b) {
  if (!b || typeof b !== 'object') return null;
  if (typeof b.hp === 'string' && b.hp.trim()) return 'honeypot';
  const ft = Number(b.ft); if (Number.isFinite(ft) && ft >= 0 && ft < MIN_FILL_MS) return 'too_fast';
  return null;
}
/** Rate decision from counts the Worker read: returns null (allowed) or the reason. key = hashed requester, may be absent. */
export function rateVerdict(c, hasKey) {
  if (c.hour >= LIMITS.perHourAll) return 'busy';
  if (c.day >= LIMITS.perDayAll) return 'busy';
  if (!hasKey) return c.noKeyHour >= LIMITS.noKeyPerHour ? 'busy' : null;
  if (c.key10 >= LIMITS.perKey10min) return 'slow_down';
  if (c.keyDay >= LIMITS.perKeyDay) return 'daily_limit';
  return null;
}
/** A new queue row: always pending, never active. */
export function queued(r, now, id) { return { ...r, id, ts: now, status: 'pending', reviewed_at: null, avoid_until: null, review_note: null } }
/** Apply a reviewer's decision. Only status / temporary avoid can change; the report's facts never do. */
export function review(row, d, now) {
  if (!row || !d) throw new Error('bad review');
  const status = ['accepted', 'rejected', 'fixed'].includes(d.status) ? d.status : null; if (!status) throw new Error('bad status');
  let avoid_until = null;
  if (d.avoid_days != null) {
    if (status !== 'accepted') throw new Error('avoid needs accepted');
    if (!AVOIDABLE.includes(row.issue)) throw new Error('only closures/hazards can be avoided');
    const days = num(d.avoid_days, 0.04, MAX_AVOID_DAYS); if (days == null) throw new Error('avoid_days 1h..' + MAX_AVOID_DAYS + 'd');
    avoid_until = now + Math.round(days * 86400000);
  }
  return { ...row, status, reviewed_at: now, avoid_until, review_note: clean(d.note, 200) || null };
}
/** What the app may use: reviewed, accepted, avoidable, unexpired. Points only, nothing about legality. */
export function activeAvoids(rows, now) {
  return (rows || []).filter(r => r && r.status === 'accepted' && r.reviewed_at && AVOIDABLE.includes(r.issue) && r.avoid_until && r.avoid_until > now && r.avoid_until - (r.reviewed_at || 0) <= MAX_AVOID_DAYS * 86400000 + 1)
    .map(r => ({ id: r.id, issue: r.issue, lat: r.lat, lon: r.lon, road: r.road, until: r.avoid_until }));
}
const ISSUE_TEXT = { wrong_speed: 'Wrong speed limit', allow: 'Should be open to carts', block: 'Should be closed to carts', closed: 'Road closed or gone', hazard: 'Hazard', other: 'Other' };
/** One queue row as an entry for research/road_reports.json (rule 5). The contact is left out unless withContact. */
export function toResearchEntry(r, { withContact = false } = {}) {
  const day = new Date(r.ts).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });
  const note = [ISSUE_TEXT[r.issue] || r.issue, r.speed ? `suggested ${r.speed} mph` : '', r.shown ? `map shows ${r.shown}` : '', r.seg ? `segment ${r.seg}` : '',
    r.kind === 'dead_end' && r.from && r.to ? `no legal route from ${r.from.lat},${r.from.lon} to ${r.to.lat},${r.to.lon}` : '', r.notes].filter(Boolean).join('; ');
  const e = { id: r.id, region: r.region, lat: r.lat, lon: r.lon, road: r.road, note, reported_by: withContact && r.contact ? r.contact : 'app user', date: day,
    link: `https://golfcartmap.com/?lat=${r.lat}&lon=${r.lon}&z=18${r.region ? '&r=' + r.region : ''}`, status: r.status };
  return e;
}
