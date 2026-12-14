// Renter texting and review requests: storage, the send queue, and the routes. Lives in the
// PartnerStore Durable Object (SQLite). Every message is a msg_log row: it is queued with a send time,
// and the Durable Object alarm walks the due rows through the same checks whether or not texting is
// on (opt-out, consent, quiet hours, rate limits). The last step is the only thing the flag changes:
// flag off records "would_send" and sends nothing; flag on calls the provider (lib/partner_sms.js).
import { randomToken } from './partner.js';
import { smsState, sendSms, verifyTwilioSignature } from './partner_sms.js';
import { sendMail, mailState } from './partner_mail.js';
import { backLink, REMIND_LATE_SEC } from './partner_bookings.js';
import {
  toE164, nationalKey, maskPhone, inboundKeyword, withOptOut, quietUntil, rateDecision, LIMITS,
  settingsFrom, cleanSettings, reminderSms, reviewSms, reviewEmail, reviewPage, cleanFeedback, DEFAULT_SETTINGS,
} from './partner_texting.js';

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const now = () => Math.floor(Date.now() / 1000);

export const LOG_KEEP_DAYS = 30;
export const REVIEW_TOKEN_DAYS = 30;
export const FEEDBACK_KEEP_DAYS = 180;
const REVIEW_LATE_SEC = 36 * 3600;
const STALE_SENDING_SEC = 600;
const SHOP_RETRY_SEC = 600;

/** A log status as the booking row's older sms field reads it. */
const BOOKING_SMS = { sent: 'sent', would_send: 'off', suppressed: 'off', cancelled: 'off', late: 'off', rate_limited: 'off', failed: 'failed', queued: 'pending', sending: 'pending' };

export function ensureTextingTables(sql) {
  sql.exec('CREATE TABLE IF NOT EXISTS texting_settings(shop_id TEXT PRIMARY KEY, json TEXT NOT NULL)');
  sql.exec('CREATE TABLE IF NOT EXISTS sms_optout(phone TEXT PRIMARY KEY, at INTEGER NOT NULL, source TEXT DEFAULT \'\')');
  sql.exec(
    'CREATE TABLE IF NOT EXISTS msg_log(' +
    'id TEXT PRIMARY KEY, shop_id TEXT NOT NULL, booking_id TEXT, kind TEXT NOT NULL, channel TEXT NOT NULL, ' +
    'to_addr TEXT DEFAULT \'\', renter_name TEXT DEFAULT \'\', body TEXT DEFAULT \'\', status TEXT NOT NULL, ' +
    'reason TEXT DEFAULT \'\', provider_id TEXT DEFAULT \'\', due_at INTEGER NOT NULL, send_at INTEGER NOT NULL, ' +
    'claimed_at INTEGER, done_at INTEGER, created_at INTEGER NOT NULL)',
  );
  sql.exec('CREATE INDEX IF NOT EXISTS msg_log_due ON msg_log(status, send_at)');
  sql.exec('CREATE INDEX IF NOT EXISTS msg_log_shop ON msg_log(shop_id, created_at)');
  sql.exec(
    'CREATE TABLE IF NOT EXISTS reviews(' +
    'token TEXT PRIMARY KEY, shop_id TEXT NOT NULL, booking_id TEXT, first_name TEXT DEFAULT \'\', created_at INTEGER NOT NULL, ' +
    'rating TEXT DEFAULT \'\', rated_at INTEGER, feedback TEXT DEFAULT \'\', contact TEXT DEFAULT \'\', feedback_at INTEGER)',
  );
  const bk = sql.exec('PRAGMA table_info(bookings)').toArray().map(c => c.name);
  if (!bk.includes('sms_consent')) sql.exec('ALTER TABLE bookings ADD COLUMN sms_consent INTEGER DEFAULT 0');
  if (!bk.includes('sms_consent_at')) sql.exec('ALTER TABLE bookings ADD COLUMN sms_consent_at INTEGER');
}

const q = (store, s, ...a) => store.sql.exec(s, ...a).toArray();
const one = (store, s, ...a) => q(store, s, ...a)[0] || null;
const run = (store, s, ...a) => { store.sql.exec(s, ...a); };

export function getSettings(store, sid) {
  const r = one(store, 'SELECT json FROM texting_settings WHERE shop_id=?', sid);
  return settingsFrom(r ? r.json : '{}');
}

// ---- Opt-out list (one list for our sending number; a STOP applies to every shop) ----
export function isOptedOut(store, phone) {
  const k = nationalKey(phone);
  return !!k && !!one(store, 'SELECT 1 AS x FROM sms_optout WHERE phone=?', k);
}
export function addOptOut(store, phone, source) {
  const k = nationalKey(phone);
  if (!k) return false;
  run(store, 'INSERT INTO sms_optout(phone,at,source) VALUES(?,?,?) ON CONFLICT(phone) DO UPDATE SET at=excluded.at, source=excluded.source', k, now(), String(source || ''));
  run(store, "UPDATE msg_log SET status='suppressed', reason='Renter replied STOP', done_at=? WHERE channel='sms' AND status='queued' AND to_addr=?", now(), '+1' + k);
  return true;
}
export function removeOptOut(store, phone) {
  const k = nationalKey(phone);
  if (k) run(store, 'DELETE FROM sms_optout WHERE phone=?', k);
}

// ---- Queue ----
export function enqueue(store, m) {
  const id = randomToken(8);
  const t = now();
  const at = Number.isFinite(m.send_at) ? Math.floor(m.send_at) : t;
  run(store,
    'INSERT INTO msg_log(id,shop_id,booking_id,kind,channel,to_addr,renter_name,body,status,reason,due_at,send_at,created_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',
    id, m.shop_id, m.booking_id || null, m.kind, m.channel, m.to_addr || '', m.renter_name || '', m.body || '', 'queued', '', at, at, t);
  // Old rows go with the bookings they belong to.
  run(store, 'DELETE FROM msg_log WHERE created_at<?', t - LOG_KEEP_DAYS * 86400);
  run(store, "DELETE FROM reviews WHERE created_at<? AND rating=''", t - REVIEW_TOKEN_DAYS * 86400);
  run(store, 'DELETE FROM reviews WHERE created_at<?', t - FEEDBACK_KEEP_DAYS * 86400);
  return id;
}

/** At booking time: queue the reminder text and the review request. (The welcome text goes through /texting/welcome.) */
export function enqueueBookingTexts(store, bid) {
  const bk = one(store, 'SELECT * FROM bookings WHERE id=?', bid);
  if (!bk) return;
  const st = getSettings(store, bk.shop_id);
  if (bk.phone && bk.sms_consent && st.remind_text && Number(bk.remind_at) > now()) {
    enqueue(store, { shop_id: bk.shop_id, booking_id: bid, kind: 'reminder', channel: 'sms', to_addr: toE164(bk.phone), renter_name: bk.renter_name, send_at: Number(bk.remind_at) });
  }
  const canText = !!(bk.phone && bk.sms_consent);
  if (st.review_via !== 'off' && st.review_url && (st.review_via === 'email' || canText)) {
    enqueue(store, { shop_id: bk.shop_id, booking_id: bid, kind: 'review', channel: st.review_via === 'text' ? 'sms' : 'email', renter_name: bk.renter_name, send_at: Number(bk.return_at) + st.review_delay_min * 60 });
  }
}

export function cancelBookingTexts(store, bid) {
  run(store, "UPDATE msg_log SET status='cancelled', reason='Renter removed', done_at=? WHERE booking_id=? AND status='queued'", now(), bid);
}

/** The shop changed its lead time: queued reminder texts move with it. */
export function moveReminderTexts(store, sid, minutes) {
  run(store, "UPDATE msg_log SET send_at=(SELECT b.return_at FROM bookings b WHERE b.id=msg_log.booking_id)-?, due_at=(SELECT b.return_at FROM bookings b WHERE b.id=msg_log.booking_id)-? WHERE shop_id=? AND kind='reminder' AND status='queued'", minutes * 60, minutes * 60, sid);
}

/** Unix seconds of the next queued message, or null. */
export function nextTextAt(store) {
  const r = one(store, "SELECT MIN(send_at) AS t FROM msg_log WHERE status='queued'");
  return r && r.t != null ? Number(r.t) : null;
}

function bookingSms(store, row, status) {
  if (row.kind !== 'welcome' || !row.booking_id) return;
  run(store, 'UPDATE bookings SET sms_status=? WHERE id=?', BOOKING_SMS[status] || 'off', row.booking_id);
}

function makeReviewToken(store, bk, sh) {
  const have = one(store, 'SELECT token FROM reviews WHERE booking_id=?', bk.id);
  if (have) return have.token;
  const token = randomToken(12);
  run(store, 'INSERT INTO reviews(token,shop_id,booking_id,first_name,created_at) VALUES(?,?,?,?,?)', token, sh.id, bk.id, String(bk.renter_name || '').split(' ')[0].slice(0, 40), now());
  return token;
}

async function handleRow(store, row) {
  const env = store.env;
  const t = now();
  const finish = (status, reason, providerId) => {
    run(store, 'UPDATE msg_log SET status=?, reason=?, provider_id=?, done_at=? WHERE id=?', status, reason || '', providerId || '', t, row.id);
    bookingSms(store, row, status);
    return status;
  };
  const hold = (at, reason) => {
    run(store, 'UPDATE msg_log SET send_at=?, reason=? WHERE id=?', at, reason, row.id);
    bookingSms(store, row, 'queued');
  };
  const bk = one(store, 'SELECT * FROM bookings WHERE id=?', row.booking_id);
  const shRow = one(store, 'SELECT * FROM shops WHERE id=?', row.shop_id);
  if (!bk || !shRow) return finish('cancelled', 'Renter removed');
  const st = getSettings(store, row.shop_id);
  if (row.kind === 'welcome' && !st.welcome_text) return finish('cancelled', 'Welcome texts are off for this shop');
  if (row.kind === 'reminder' && !st.remind_text) return finish('cancelled', 'Reminder texts are off for this shop');

  let channel = row.channel;
  let to = row.to_addr;
  if (row.kind === 'review') {
    if (st.review_via === 'off' || !st.review_url) return finish('cancelled', 'Review requests are off for this shop');
    const done = one(store, "SELECT rating FROM reviews WHERE booking_id=? AND rating<>''", bk.id);
    if (done) return finish('cancelled', 'Renter already answered');
    channel = st.review_via === 'text' ? 'sms' : 'email';
    to = channel === 'sms' ? toE164(bk.phone) : bk.email;
    if (!to) return finish('cancelled', channel === 'sms' ? 'No phone number on this booking' : 'No email on this booking');
  }
  if (channel === 'sms') {
    to = to || toE164(bk.phone);
    if (!bk.sms_consent) return finish('cancelled', 'No text consent recorded');
    if (!to) return finish('cancelled', 'No phone number on this booking');
  }

  const lateAfter = row.kind === 'welcome' ? Number(bk.return_at)
    : row.kind === 'reminder' ? Number(bk.return_at) + REMIND_LATE_SEC
    : Number(row.due_at) + REVIEW_LATE_SEC;
  if (t > lateAfter) return finish('late', 'Too late to be useful');

  if (channel === 'sms') {
    if (isOptedOut(store, to)) return finish('suppressed', 'Renter replied STOP');
    const wake = quietUntil(t, bk.tz, st.quiet_start, st.quiet_end);
    if (wake) return hold(wake, 'Held for quiet hours (' + st.quiet_start + ' to ' + st.quiet_end + ')');
    const shopLastHour = one(store, "SELECT COUNT(*) AS n FROM msg_log WHERE shop_id=? AND channel='sms' AND status IN ('sent','would_send','sending') AND done_at>?", row.shop_id, t - 3600).n;
    const numberLastDay = one(store, "SELECT COUNT(*) AS n FROM msg_log WHERE to_addr=? AND channel='sms' AND status IN ('sent','would_send','sending') AND done_at>?", to, t - 86400).n;
    const lim = { shopPerHour: Number(env.SMS_SHOP_PER_HOUR) > 0 ? Number(env.SMS_SHOP_PER_HOUR) : LIMITS.shopPerHour, numberPerDay: Number(env.SMS_NUMBER_PER_DAY) > 0 ? Number(env.SMS_NUMBER_PER_DAY) : LIMITS.numberPerDay };
    const rate = rateDecision({ shopLastHour, numberLastDay }, lim);
    if (rate === 'number_cap') return finish('rate_limited', 'This number already got ' + lim.numberPerDay + ' texts today');
    if (rate === 'shop_wait') return hold(t + SHOP_RETRY_SEC, 'Held: shop text limit for this hour');
  }

  // Build the message that goes out now.
  const shop = store.shopRow(shRow, { rental: true });
  let text = row.body;
  let subject = '';
  let html = '';
  if (row.kind === 'reminder') {
    if (!bk.link_origin) return finish('cancelled', 'No map link for this booking');
    text = reminderSms({ shop, booking: bk, link: backLink(bk.link_origin, shRow.slug, bk.code), minutes: Math.max(1, Math.round((Number(bk.return_at) - Number(row.due_at)) / 60)) });
  } else if (row.kind === 'review') {
    // Always our renter page: by default it shows the Google link to everyone, next to private feedback.
    if (!bk.link_origin) return finish('cancelled', 'No link origin for this booking');
    const link = String(bk.link_origin).replace(/\/+$/, '') + '/r/' + makeReviewToken(store, bk, shRow);
    if (channel === 'sms') text = reviewSms({ shop, booking: bk, link });
    else { const m = reviewEmail({ shop, booking: bk, link }); text = m.text; subject = m.subject; html = m.html; }
  }
  run(store, "UPDATE msg_log SET status='sending', claimed_at=?, channel=?, to_addr=?, body=? WHERE id=?", t, channel, to, text, row.id);

  if (channel === 'sms') {
    const s = smsState(env);
    if (!s.on) return finish('would_send', s.reason);
    const res = await sendSms(env, { to, text });
    if (res.status === 'sent') return finish('sent', '', res.id);
    if (res.optout) { addOptOut(store, to, 'provider'); return finish('suppressed', 'Provider says the renter opted out'); }
    return finish('failed', res.error || res.reason || 'Not sent');
  }
  const m = mailState(env);
  if (!m.on) return finish('would_send', m.reason);
  const res = await sendMail(env, { to, subject, html, text, reply_to: shRow.owner_email });
  if (res.status === 'sent') return finish('sent');
  if (res.status === 'off') return finish('would_send', res.reason || 'Email is off');
  return finish('failed', res.error || 'Not sent');
}

/** Walk every due row (or just one). Safe to run twice: a row is claimed before the provider call. */
export async function processDueTexts(store, only) {
  const t = now();
  run(store, "UPDATE msg_log SET status='failed', reason='Interrupted before the provider answered; not retried so it cannot send twice', done_at=? WHERE status='sending' AND claimed_at<?", t, t - STALE_SENDING_SEC);
  const rows = only
    ? q(store, "SELECT * FROM msg_log WHERE id=? AND status='queued'", only)
    : q(store, "SELECT * FROM msg_log WHERE status='queued' AND send_at<=? ORDER BY send_at, created_at LIMIT 50", t);
  for (const row of rows) {
    try { await handleRow(store, row); } catch (e) {
      run(store, "UPDATE msg_log SET status='failed', reason='Internal error', done_at=? WHERE id=? AND status IN ('queued','sending')", now(), row.id);
    }
  }
}

// ---- Rows for the portal ----
function logRow(r) {
  return {
    id: r.id, kind: r.kind, channel: r.channel,
    to: r.channel === 'sms' ? maskPhone(r.to_addr) : String(r.to_addr || ''),
    renter_name: r.renter_name || '', body: r.body || '', status: r.status, reason: r.reason || '',
    send_at: r.send_at, done_at: r.done_at || null, created_at: r.created_at,
  };
}

/** Shop-facing summary of the review gate: counts and the thumbs-down notes. */
function feedbackFor(store, sid) {
  const since = now() - 90 * 86400;
  const up = one(store, "SELECT COUNT(*) AS n FROM reviews WHERE shop_id=? AND rating='up' AND rated_at>?", sid, since).n;
  const down = one(store, "SELECT COUNT(*) AS n FROM reviews WHERE shop_id=? AND rating='down' AND rated_at>?", sid, since).n;
  const items = q(store, "SELECT first_name, feedback, contact, feedback_at FROM reviews WHERE shop_id=? AND feedback<>'' AND feedback_at>? ORDER BY feedback_at DESC LIMIT 50", sid, since)
    .map(r => ({ first_name: r.first_name || '', feedback: r.feedback, contact: r.contact || '', at: r.feedback_at }));
  return { up, down, items };
}

function reviewState(r, gate) {
  if (!r) return 'gone';
  if (r.rating === 'up') return 'thanks_up';
  if (r.rating === 'down') return r.feedback ? 'thanks_down' : 'feedback';
  if (r.feedback) return 'thanks_down';
  // Default: ask everyone. The Google link and the private feedback link sit side by side.
  return gate ? 'ask' : 'everyone';
}

/** Durable Object routes under /texting/. */
export async function textingStoreRoute(store, path, method, body) {
  const b = body || {};
  let m;
  if ((m = /^\/texting\/settings\/([^/]+)$/.exec(path))) {
    if (method === 'GET') return J({ settings: getSettings(store, m[1]), defaults: DEFAULT_SETTINGS });
    if (method === 'POST') {
      const c = cleanSettings(b, getSettings(store, m[1]));
      if (c.error) return J({ error: c.error }, 400);
      run(store, 'INSERT INTO texting_settings(shop_id,json) VALUES(?,?) ON CONFLICT(shop_id) DO UPDATE SET json=excluded.json', m[1], JSON.stringify(c.settings));
      return J({ settings: c.settings });
    }
  }
  if ((m = /^\/texting\/log\/([^/]+)$/.exec(path)) && method === 'GET') {
    const rows = q(store, 'SELECT * FROM msg_log WHERE shop_id=? ORDER BY created_at DESC, send_at DESC LIMIT 100', m[1]).map(logRow);
    return J({ rows });
  }
  if ((m = /^\/texting\/feedback\/([^/]+)$/.exec(path)) && method === 'GET') return J(feedbackFor(store, m[1]));
  if (path === '/texting/welcome' && method === 'POST') {
    const bk = one(store, 'SELECT * FROM bookings WHERE id=?', String(b.booking_id || ''));
    if (!bk) return J({ error: 'not found' }, 404);
    if (!bk.phone) return J({ status: 'none' });
    if (!bk.sms_consent) return J({ status: 'off', reason: 'No text consent recorded for this renter.' });
    if (!getSettings(store, bk.shop_id).welcome_text) return J({ status: 'off', reason: 'Welcome texts are off for this shop.' });
    const id = enqueue(store, { shop_id: bk.shop_id, booking_id: bk.id, kind: 'welcome', channel: 'sms', to_addr: toE164(bk.phone), renter_name: bk.renter_name, body: withOptOut(String(b.text || '')) });
    await processDueTexts(store, id);
    const r = one(store, 'SELECT status, reason FROM msg_log WHERE id=?', id);
    const status = r.status === 'sent' ? 'sent' : r.status === 'failed' ? 'failed' : r.status === 'queued' ? 'pending' : 'off';
    return J({ status, reason: r.reason || '', log: r.status });
  }
  if (path === '/texting/inbound' && method === 'POST') {
    const kw = inboundKeyword(b.text);
    const key = nationalKey(b.from);
    if (!key || !kw) return J({ keyword: '' });
    const e164 = '+1' + key;
    if (kw === 'stop') addOptOut(store, e164, 'reply');
    else removeOptOut(store, e164);
    // Tell each shop that texted this number lately.
    const shops = q(store, "SELECT DISTINCT shop_id, renter_name FROM msg_log WHERE channel='sms' AND to_addr=? AND created_at>?", e164, now() - LOG_KEEP_DAYS * 86400);
    const seen = new Set();
    for (const s of shops) {
      if (seen.has(s.shop_id)) continue;
      seen.add(s.shop_id);
      const id = enqueue(store, { shop_id: s.shop_id, kind: kw === 'stop' ? 'optout' : 'optin', channel: 'sms', to_addr: e164, renter_name: s.renter_name, body: kw === 'stop' ? 'STOP' : 'START' });
      run(store, "UPDATE msg_log SET status='received', done_at=? WHERE id=?", now(), id);
    }
    return J({ keyword: kw });
  }
  if ((m = /^\/texting\/review\/([0-9a-f]{16,64})$/.exec(path)) && method === 'GET') {
    const r = one(store, 'SELECT r.*, s.name, s.color FROM reviews r JOIN shops s ON s.id=r.shop_id WHERE r.token=?', m[1]);
    if (!r || r.created_at < now() - REVIEW_TOKEN_DAYS * 86400) return J({ state: 'gone' });
    const st = getSettings(store, r.shop_id);
    return J({ state: reviewState(r, st.review_gate), shop: { name: r.name, color: r.color || '' }, review_url: st.review_url });
  }
  if ((m = /^\/texting\/review\/([0-9a-f]{16,64})\/feedback$/.exec(path)) && method === 'GET') {
    // The private "tell the shop" form, opened from the ask-everyone page.
    const r = one(store, 'SELECT r.*, s.name, s.color FROM reviews r JOIN shops s ON s.id=r.shop_id WHERE r.token=?', m[1]);
    if (!r || r.created_at < now() - REVIEW_TOKEN_DAYS * 86400) return J({ state: 'gone' });
    const st = getSettings(store, r.shop_id);
    const s = reviewState(r, st.review_gate);
    return J({ state: s === 'everyone' || s === 'ask' ? 'feedback' : s, shop: { name: r.name, color: r.color || '' }, review_url: st.review_url });
  }
  if ((m = /^\/texting\/review\/([0-9a-f]{16,64})\/(rate|feedback)$/.exec(path)) && method === 'POST') {
    const r = one(store, 'SELECT r.*, s.name, s.color FROM reviews r JOIN shops s ON s.id=r.shop_id WHERE r.token=?', m[1]);
    if (!r || r.created_at < now() - REVIEW_TOKEN_DAYS * 86400) return J({ state: 'gone' });
    const st = getSettings(store, r.shop_id);
    const out = (state, extra) => J({ state, shop: { name: r.name, color: r.color || '' }, review_url: st.review_url, ...(extra || {}) });
    if (m[2] === 'rate') {
      const rating = b.rating === 'up' ? 'up' : b.rating === 'down' ? 'down' : '';
      if (!rating) return out(reviewState(r, st.review_gate), { error: 'Pick thumbs up or thumbs down' });
      if (!r.rating) run(store, 'UPDATE reviews SET rating=?, rated_at=? WHERE token=?', rating, now(), r.token);
      const final = r.rating || rating;
      return out(final === 'up' ? 'thanks_up' : (r.feedback ? 'thanks_down' : 'feedback'), { redirect: final === 'up' ? st.review_url : '' });
    }
    if (r.feedback) return out('thanks_down');
    const c = cleanFeedback(b);
    if (c.error) return out('feedback', { error: c.error });
    // Ask-everyone notes are not a thumbs down, so they do not count as one.
    run(store, "UPDATE reviews SET rating=CASE WHEN rating='' AND ? THEN 'down' ELSE rating END, rated_at=COALESCE(rated_at,?), feedback=?, contact=?, feedback_at=? WHERE token=?", st.review_gate ? 1 : 0, now(), c.feedback, c.contact, now(), r.token);
    return out('thanks_down');
  }
  return J({ error: 'not found' }, 404);
}

// ---- Public Worker routes (no sign-in): the how-was-it page and the provider's STOP webhook ----
const HTML = (h, status = 200) => new Response(h, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' } });
const TWIML = '<?xml version="1.0" encoding="UTF-8"?><Response></Response>';

async function formOf(req) {
  const text = (await req.text()).slice(0, 8000);
  const p = new URLSearchParams(text);
  const o = {};
  for (const [k, v] of p) o[k] = v;
  return o;
}

export async function textingPublicRoute(req, env, doFetch, u) {
  const post = (path, body) => doFetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const m = /^\/review\/([0-9a-f]{16,64})(?:\/(rate|feedback))?\/?$/.exec(u.pathname);
  if (m) {
    const token = m[1];
    let res;
    if (!m[2] && (req.method === 'GET' || req.method === 'HEAD')) res = await doFetch('/texting/review/' + token);
    else if (m[2] === 'feedback' && (req.method === 'GET' || req.method === 'HEAD')) res = await doFetch('/texting/review/' + token + '/feedback');
    else if (m[2] && req.method === 'POST') res = await post('/texting/review/' + token + '/' + m[2], await formOf(req));
    else return HTML(reviewPage({ state: 'gone' }), 405);
    const j = await res.json();
    if (j.redirect) return new Response(null, { status: 303, headers: { location: j.redirect, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer', 'x-robots-tag': 'noindex' } });
    return HTML(reviewPage({ state: j.state, shop: j.shop, token, reviewUrl: j.review_url || '', error: j.error }), j.state === 'gone' ? 404 : 200);
  }
  if (u.pathname === '/sms/inbound' && req.method === 'POST') {
    if (!env.TWILIO_AUTH_TOKEN) return J({ error: 'texting is not set up' }, 503);
    const params = await formOf(req);
    const url = env.SMS_WEBHOOK_URL || (u.origin + u.pathname);
    if (!(await verifyTwilioSignature(env, url, params, req.headers.get('x-twilio-signature')))) return J({ error: 'bad signature' }, 403);
    await post('/texting/inbound', { from: params.From, text: params.Body });
    return new Response(TWIML, { status: 200, headers: { 'content-type': 'text/xml', 'cache-control': 'no-store' } });
  }
  return null;
}
