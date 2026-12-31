// Renter texting and Google review requests: the provider adapter, STOP handling, consent, quiet hours,
// rate limits, the message log, and the thumbs-up / thumbs-down page. Runs the real partner Worker and
// Durable Object on node:sqlite. With the flag off (how production starts) every message is logged as
// "would send" and nothing leaves the process.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { makePartner } from './partner_worker_harness.mjs';
import { smsState, smsProvider, sendSms, twilioSignature, verifyTwilioSignature } from '../lib/partner_sms.js';
import {
  toE164, nationalKey, maskPhone, inboundKeyword, withOptOut, quietUntil, rateDecision, cleanSettings, cleanReviewUrl,
  reminderSms, reviewSms, reviewEmail, reviewPage, cleanFeedback, DEFAULT_SETTINGS, settingsFrom,
} from '../lib/partner_texting.js';

const regions = JSON.parse(readFileSync(new URL('../public/data/regions.json', import.meta.url)));
const SID = 'AC' + 'a'.repeat(32);
const SMS_ON = { RENTER_SMS: 'on', TWILIO_ACCOUNT_SID: SID, TWILIO_AUTH_TOKEN: 'tok-for-tests', TWILIO_FROM: '+18585550199', SMS_WEBHOOK_URL: 'https://gcm-partner.test/sms/inbound' };
const MAIL_ON = { RENTER_EMAIL: 'on', MAILER_URL: 'https://mailer.test', MAILER_KEY: 'test-key' };
const GOOGLE = 'https://g.page/r/CexampleReview/review';
const nowSec = () => Math.floor(Date.now() / 1000);
const FORM = { 'content-type': 'application/x-www-form-urlencoded' };

/** A fetch stub: Twilio answers like the real API (and records the call), the mailer records too. */
function net(calls, { twilio = 'ok' } = {}) {
  return async (url, init) => {
    if (url.startsWith('https://api.twilio.com/')) {
      const form = Object.fromEntries(new URLSearchParams(init.body));
      calls.push({ kind: 'sms', url, form, auth: init.headers.authorization });
      if (twilio === 'optout') return new Response(JSON.stringify({ code: 21610, message: 'blocked' }), { status: 400 });
      if (twilio === 'down') return new Response('{}', { status: 500 });
      return new Response(JSON.stringify({ sid: 'SM' + 'b'.repeat(32) }), { status: 201 });
    }
    if (url.startsWith('https://mailer.test/')) {
      calls.push({ kind: 'mail', body: JSON.parse(init.body) });
      return new Response('{"ok":true}', { status: 200 });
    }
    return null;
  };
}

async function shop(env = {}, calls = []) {
  const p = makePartner({ env, fetch: net(calls), regions });
  const { owner } = await p.seedShop({ patch: { rental: { return_spot: 'Side lot' } } });
  // Never quiet unless a test asks (00:00 to 00:00), so the run does not depend on the clock.
  const s = await p.call('/shop/texting', { as: owner, json: { quiet_start: '00:00', quiet_end: '00:00' } });
  assert.equal(s.status, 200, JSON.stringify(s.body));
  return { p, owner, calls };
}
const book = (p, owner, extra = {}) => p.call('/shop/bookings', { as: owner, json: { renter_name: 'Jamie Rivera', email: 'jamie@example.com', phone: '858-555-0100', sms_consent: true, return_at: nowSec() + 4 * 3600, tz: 'America/Los_Angeles', ...extra } });
const log = async (p, owner) => (await p.call('/shop/texting/log', { as: owner })).body.rows;
const byKind = (rows, k) => rows.filter(r => r.kind === k);
const tokenOf = rows => /\/r\/([0-9a-f]{16,64})/.exec(rows.find(r => r.kind === 'review').body)[1];

// ---- pure rules ----
test('phone numbers: E.164, opt-out key, masked for the portal', () => {
  assert.equal(toE164('(858) 555-0100'), '+18585550100');
  assert.equal(toE164('1-858-555-0100'), '+18585550100');
  assert.equal(toE164('555-0100'), '');
  assert.equal(nationalKey('+18585550100'), '8585550100');
  assert.equal(maskPhone('8585550100'), '(858) ***-0100');
});

test('STOP words need the whole message; START turns texts back on', () => {
  for (const w of ['STOP', ' stop ', 'Stop.', 'UNSUBSCRIBE', 'cancel', 'END', 'quit', 'stopall']) assert.equal(inboundKeyword(w), 'stop', w);
  for (const w of ['START', 'yes', 'Unstop']) assert.equal(inboundKeyword(w), 'start', w);
  for (const w of ['please stop texting me', 'thanks', '', null, 'stop it']) assert.equal(inboundKeyword(w), '', String(w));
  assert.equal(withOptOut('Hi.'), 'Hi. Reply STOP to opt out.');
  assert.equal(withOptOut('Hi. Reply STOP to opt out.'), 'Hi. Reply STOP to opt out.');
});

test('quiet hours: the renter time zone, windows that cross midnight, equal times mean never quiet', () => {
  const at = h => Date.UTC(2026, 11, 14, h, 30) / 1000; // Dec 14 2026, h:30 UTC (PST = UTC-8)
  assert.equal(quietUntil(at(18), 'America/Los_Angeles', '21:00', '08:00'), 0, '10:30 AM in LA');
  const night = at(6); // 10:30 PM Dec 13 in LA
  const open = quietUntil(night, 'America/Los_Angeles', '21:00', '08:00');
  assert.equal(open, Date.UTC(2026, 11, 14, 16, 0) / 1000, 'opens 8:00 AM LA');
  const early = quietUntil(at(14), 'America/Los_Angeles', '21:00', '08:00'); // 6:30 AM LA
  assert.equal(early, Date.UTC(2026, 11, 14, 16, 0) / 1000);
  assert.equal(quietUntil(at(6), 'America/Los_Angeles', '00:00', '00:00'), 0);
  assert.equal(quietUntil(at(23), 'America/New_York', '13:00', '14:00'), 0, 'window is on the renter clock');
  assert.ok(quietUntil(Date.UTC(2026, 11, 14, 18, 30) / 1000, 'America/New_York', '13:00', '14:00') > 0, '1:30 PM Eastern is inside 13:00 to 14:00');
});

test('rate decision: per-number daily cap drops, per-shop hourly cap waits', () => {
  assert.equal(rateDecision({ shopLastHour: 0, numberLastDay: 0 }), 'ok');
  assert.equal(rateDecision({ shopLastHour: 60, numberLastDay: 0 }), 'shop_wait');
  assert.equal(rateDecision({ shopLastHour: 0, numberLastDay: 6 }), 'number_cap');
});

test('settings: review link must be a Google https link; review requests need it', () => {
  assert.equal(cleanReviewUrl('').value, '');
  assert.equal(cleanReviewUrl(GOOGLE).value, GOOGLE);
  assert.ok(cleanReviewUrl('https://search.google.com/local/writereview?placeid=abc').value);
  assert.ok(cleanReviewUrl('https://maps.app.goo.gl/abc').value);
  for (const bad of ['http://g.page/r/x', 'https://evil.example/r', 'https://google.com.evil.example/x', 'https://notgoogle.com/x', 'https://u:p@g.page/x', 'javascript:alert(1)', 'g.page/r/x']) {
    assert.ok(cleanReviewUrl(bad).error, bad);
  }
  assert.match(cleanSettings({ review_via: 'text' }, {}).error, /Google review link/);
  assert.match(cleanSettings({ quiet_start: '9pm' }, {}).error, /Quiet hours/);
  assert.match(cleanSettings({ review_via: 'carrier pigeon' }, {}).error, /off, text or email/);
  const ok = cleanSettings({ review_via: 'email', review_url: GOOGLE, review_delay_min: 60, review_gate: false }, {});
  assert.deepEqual([ok.settings.review_via, ok.settings.review_delay_min, ok.settings.review_gate], ['email', 60, false]);
  assert.equal(DEFAULT_SETTINGS.review_via, 'off', 'off by default');
  assert.equal(DEFAULT_SETTINGS.review_gate, false, 'ask everyone by default; the gate is opt-in');
  assert.equal(settingsFrom({}).review_gate, false);
  assert.equal(settingsFrom({ review_gate: true }).review_gate, true, 'a shop can turn the gate on');
});

test('message wording: link, STOP line, no em dash, review page escapes shop names', () => {
  const booking = { renter_name: 'Jamie Rivera', return_at: Date.UTC(2026, 10, 20, 1, 0) / 1000, tz: 'America/Los_Angeles' };
  const shop = { name: 'A & B <Carts>', color: '#14b8c4' };
  const r = reminderSms({ shop, booking, link: 'https://golfcartmap.com/p/ab/go?code=ABCD&back=1', minutes: 30 });
  assert.match(r, /due back in about 30 min, at 5:00 PM/);
  assert.match(r, /Reply STOP to opt out\.$/);
  const v = reviewSms({ shop, booking, link: 'https://golfcartmap.com/r/abc' });
  assert.match(v, /^Hi Jamie, thanks for riding with A & B <Carts>! How was it\? https:\/\/golfcartmap\.com\/r\/abc \. Reply STOP/);
  const m = reviewEmail({ shop, booking, link: 'https://golfcartmap.com/r/abc' });
  assert.equal(m.subject, 'How was your ride with A & B <Carts>?');
  assert.doesNotMatch(m.html, /<Carts>/);
  const page = reviewPage({ state: 'ask', shop, token: 'abc123' });
  assert.doesNotMatch(page, /<Carts>/);
  assert.match(page, /action="\/r\/abc123\/rate"/);
  assert.match(page, /name="rating" value="up"/);
  assert.match(page, /noindex/);
  for (const s of [r, v, m.subject, m.text, m.html, page, reviewPage({ state: 'feedback', shop, token: 'abc', reviewUrl: GOOGLE }), reviewPage({ state: 'gone' })]) assert.doesNotMatch(s, /\u2014/);
  assert.match(reviewPage({ state: 'feedback', shop, token: 'abc', reviewUrl: GOOGLE }), /leave a public Google review/);
  assert.match(cleanFeedback({ feedback: '  ' }).error, /what went wrong/);
  assert.match(cleanFeedback({ feedback: 'x'.repeat(1001) }).error, /1000/);
});

// ---- the provider adapter ----
test('texting is off unless the flag is on AND the provider is fully configured', async () => {
  const { RENTER_SMS, ...noFlag } = SMS_ON;
  assert.equal(smsState({}).on, false);
  assert.equal(smsState(noFlag).on, false, 'credentials alone do nothing');
  assert.equal(smsState({ RENTER_SMS: 'on' }).on, false, 'flag alone does nothing');
  assert.equal(smsState({ ...SMS_ON, TWILIO_FROM: '' }).on, false, 'needs a sender');
  assert.equal(smsState({ ...SMS_ON, TWILIO_ACCOUNT_SID: 'nope' }).on, false);
  assert.equal(smsState({ ...SMS_ON, SMS_PROVIDER: 'carrierpigeon' }).on, false);
  assert.equal(smsState(SMS_ON).on, true);
  assert.equal(smsState({ ...noFlag, RENTER_SMS: 'yes' }).on, false, 'only "on" turns it on');
  const { TWILIO_FROM, ...svc } = SMS_ON;
  assert.equal(smsState({ ...svc, TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'c'.repeat(32) }).on, true, 'a messaging service replaces the number');
  assert.equal(smsProvider({}).enabled, false);
  let called = 0;
  const off = await sendSms({}, { to: '+18585550100', text: 'x' }, () => { called++; });
  assert.equal(off.status, 'off');
  assert.equal(called, 0);
});

test('twilio adapter: one POST to the Messages API, Basic auth, From or MessagingServiceSid, errors mapped', async () => {
  const calls = [];
  const f = net(calls);
  const ok = await sendSms(SMS_ON, { to: '+18585550100', text: 'Hello' }, f);
  assert.deepEqual(ok, { status: 'sent', id: 'SM' + 'b'.repeat(32) });
  assert.equal(calls[0].url, 'https://api.twilio.com/2010-04-01/Accounts/' + SID + '/Messages.json');
  assert.deepEqual(calls[0].form, { To: '+18585550100', Body: 'Hello', From: '+18585550199' });
  assert.equal(calls[0].auth, 'Basic ' + btoa(SID + ':tok-for-tests'));
  const { TWILIO_FROM, ...svc } = SMS_ON;
  await sendSms({ ...svc, TWILIO_MESSAGING_SERVICE_SID: 'MG' + 'c'.repeat(32) }, { to: '+18585550100', text: 'Hi' }, f);
  assert.equal(calls[1].form.MessagingServiceSid, 'MG' + 'c'.repeat(32));
  assert.equal(calls[1].form.From, undefined);
  const stop = await sendSms(SMS_ON, { to: '+18585550100', text: 'x' }, net([], { twilio: 'optout' }));
  assert.deepEqual([stop.status, stop.optout], ['failed', true]);
  const down = await sendSms(SMS_ON, { to: '+18585550100', text: 'x' }, net([], { twilio: 'down' }));
  assert.deepEqual(down, { status: 'failed', error: 'provider error 500' });
  const boom = await sendSms(SMS_ON, { to: '+18585550100', text: 'x' }, async () => { throw new Error('secret-ish detail'); });
  assert.deepEqual(boom, { status: 'failed', error: 'provider unreachable' });
});

test('inbound webhook signature: signature matches an independent HMAC-SHA1 (openssl) of the documented Twilio example, and any change fails', async () => {
  const params = { CallSid: 'CA1234567890ABCDE', Caller: '+12349013030', Digits: '1234', From: '+12349013030', To: '+18005551212' };
  const url = 'https://mycompany.com/myapp.php?foo=1&bar=2';
  const sig = await twilioSignature('12345', url, params);
  assert.equal(sig, '0/KCTR6DLpKmkAf8muzZqo1nDgQ=');
  const env = { TWILIO_AUTH_TOKEN: '12345' };
  assert.equal(await verifyTwilioSignature(env, url, params, sig), true);
  assert.equal(await verifyTwilioSignature(env, url, { ...params, Digits: '9999' }, sig), false);
  assert.equal(await verifyTwilioSignature(env, url + 'x', params, sig), false);
  assert.equal(await verifyTwilioSignature({}, url, params, sig), false);
  assert.equal(await verifyTwilioSignature(env, url, params, ''), false);
});

// ---- flag off: everything queues and reads "would send" ----
test('flag off: welcome, reminder and review are logged as would send, and nothing is sent', async () => {
  const calls = [];
  const { p, owner } = await shop(MAIL_ON, calls);
  await p.call('/shop/texting', { as: owner, json: { review_via: 'text', review_url: GOOGLE } });
  const r = await book(p, owner);
  assert.equal(r.status, 201, JSON.stringify(r.body));
  assert.equal(r.body.sms.status, 'off');
  assert.equal(r.body.booking.sms, 'off');
  assert.equal(r.body.booking.sms_consent, true);
  assert.equal(calls.filter(c => c.kind === 'sms').length, 0);
  let rows = await log(p, owner);
  assert.deepEqual(rows.map(x => x.kind).sort(), ['review', 'reminder', 'welcome'].sort());
  const welcome = byKind(rows, 'welcome')[0];
  assert.equal(welcome.status, 'would_send');
  assert.match(welcome.reason, /off for now/);
  assert.equal(welcome.to, '(858) ***-0100', 'the portal masks the number');
  assert.match(welcome.body, /https:\/\/golfcartmap\.test\/p\/lajollacartco\/go\?code=[0-9A-Z]+ \./);
  assert.match(welcome.body, /Reply STOP to opt out\.$/);
  assert.equal(byKind(rows, 'reminder')[0].status, 'queued');
  assert.equal(byKind(rows, 'review')[0].status, 'queued');
  // The reminder comes due: the alarm logs it as would send; one send even if the alarm fires twice.
  p.db.prepare("UPDATE msg_log SET send_at=? WHERE kind='reminder'").run(nowSec() - 5);
  await p.alarm();
  await p.alarm();
  rows = await log(p, owner);
  assert.equal(byKind(rows, 'reminder')[0].status, 'would_send');
  assert.match(byKind(rows, 'reminder')[0].body, /due back in about 15 min.*\/go\?code=[0-9A-Z]+&back=1 \. Reply STOP/);
  assert.equal(calls.filter(c => c.kind === 'sms').length, 0);
  const list = (await p.call('/shop/bookings', { as: owner })).body;
  assert.equal(list.sms.on, false);
});

test('consent: a phone number without the box checked is never texted or queued', async () => {
  const { p, owner } = await shop();
  const r = await book(p, owner, { sms_consent: false });
  assert.equal(r.body.sms.status, 'off');
  assert.equal(r.body.booking.sms_consent, false);
  assert.deepEqual(await log(p, owner), []);
  const none = await book(p, owner, { phone: '', sms_consent: true });
  assert.equal(none.body.booking.sms, 'none');
  assert.equal(none.body.booking.sms_consent, false, 'consent needs a phone number');
  assert.deepEqual(await log(p, owner), []);
});

// ---- flag on ----
test('flag on: welcome goes out through Twilio, the reminder goes once, and the log says sent', async () => {
  const calls = [];
  const { p, owner } = await shop({ ...SMS_ON, ...MAIL_ON }, calls);
  const r = await book(p, owner);
  assert.equal(r.body.sms.status, 'sent');
  assert.equal(r.body.booking.sms, 'sent');
  const sms = calls.filter(c => c.kind === 'sms');
  assert.equal(sms.length, 1);
  assert.equal(sms[0].form.To, '+18585550100');
  assert.match(sms[0].form.Body, /Reply STOP to opt out\.$/);
  const rows0 = await log(p, owner);
  assert.equal(byKind(rows0, 'welcome')[0].status, 'sent');
  const raw = p.db.prepare("SELECT provider_id FROM msg_log WHERE kind='welcome'").get();
  assert.equal(raw.provider_id, 'SM' + 'b'.repeat(32));
  p.db.prepare("UPDATE msg_log SET send_at=? WHERE kind='reminder'").run(nowSec() - 5);
  await p.alarm();
  await p.alarm();
  assert.equal(calls.filter(c => c.kind === 'sms').length, 2, 'one reminder, not two');
  assert.match(calls.filter(c => c.kind === 'sms')[1].form.Body, /Route back: https:\/\/golfcartmap\.test\/p\/lajollacartco\/go\?code=[0-9A-Z]+&back=1/);
  const list = (await p.call('/shop/bookings', { as: owner })).body;
  assert.equal(list.sms.on, true);
  assert.doesNotMatch(JSON.stringify(list), /tok-for-tests|AC[a]{32}/, 'no credential in any answer');
});

test('provider failure is logged and not retried; a provider opt-out becomes a suppression', async () => {
  const calls = [];
  const bad = makePartner({ env: SMS_ON, fetch: net(calls, { twilio: 'down' }), regions });
  const { owner } = await bad.seedShop();
  await bad.call('/shop/texting', { as: owner, json: { quiet_start: '00:00', quiet_end: '00:00' } });
  const r = await book(bad, owner);
  assert.equal(r.body.sms.status, 'failed');
  assert.equal(r.body.booking.sms, 'failed');
  assert.equal(byKind(await log(bad, owner), 'welcome')[0].reason, 'provider error 500');
  await bad.alarm();
  assert.equal(calls.length, 1, 'no retry');
  const calls2 = [];
  const blocked = makePartner({ env: SMS_ON, fetch: net(calls2, { twilio: 'optout' }), regions });
  const { owner: o2 } = await blocked.seedShop();
  await blocked.call('/shop/texting', { as: o2, json: { quiet_start: '00:00', quiet_end: '00:00' } });
  const r2 = await book(blocked, o2);
  assert.equal(r2.body.sms.status, 'off');
  assert.equal(byKind(await log(blocked, o2), 'welcome')[0].status, 'suppressed');
  const again = await book(blocked, o2);
  assert.equal(again.body.sms.status, 'off');
  assert.equal(calls2.length, 1, 'the second booking never reaches the provider');
});

// ---- STOP ----
test('STOP reply: signed webhook suppresses the number across bookings and shops; START restores it', async () => {
  const calls = [];
  const { p, owner } = await shop(SMS_ON, calls);
  await book(p, owner);
  assert.equal(byKind(await log(p, owner), 'reminder')[0].status, 'queued');
  const params = { From: '+18585550100', Body: 'STOP', To: '+18585550199' };
  const send = async (pr, sig) => p.call('/sms/inbound', { method: 'POST', headers: { ...FORM, 'x-twilio-signature': sig }, body: new URLSearchParams(pr).toString() });
  assert.equal((await send(params, 'bad')).status, 403, 'unsigned or wrongly signed is refused');
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM sms_optout').get().n, 0);
  const sig = await twilioSignature(SMS_ON.TWILIO_AUTH_TOKEN, SMS_ON.SMS_WEBHOOK_URL, params);
  const ok = await send(params, sig);
  assert.equal(ok.status, 200);
  assert.match(ok.headers.get('content-type'), /xml/);
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM sms_optout').get().n, 1);
  let rows = await log(p, owner);
  assert.equal(byKind(rows, 'reminder')[0].status, 'suppressed', 'queued reminder is cancelled');
  assert.equal(byKind(rows, 'optout')[0].status, 'received', 'the shop sees the STOP');
  const before = calls.filter(c => c.kind === 'sms').length;
  const r2 = await book(p, owner, { renter_name: 'Jamie Again' });
  assert.equal(r2.body.sms.status, 'off');
  assert.equal(calls.filter(c => c.kind === 'sms').length, before, 'nothing sent to a number that said STOP');
  assert.equal(byKind(await log(p, owner), 'welcome').filter(x => x.status === 'suppressed').length, 1);
  // A different, non-keyword reply changes nothing.
  const chat = { From: '+18585550100', Body: 'please stop by the lot', To: '+18585550199' };
  await send(chat, await twilioSignature(SMS_ON.TWILIO_AUTH_TOKEN, SMS_ON.SMS_WEBHOOK_URL, chat));
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM sms_optout').get().n, 1);
  // START undoes it.
  const start = { From: '+18585550100', Body: 'START', To: '+18585550199' };
  await send(start, await twilioSignature(SMS_ON.TWILIO_AUTH_TOKEN, SMS_ON.SMS_WEBHOOK_URL, start));
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM sms_optout').get().n, 0);
  const r3 = await book(p, owner, { renter_name: 'Jamie Third' });
  assert.equal(r3.body.sms.status, 'sent');
});

test('inbound webhook is closed unless texting has an auth token', async () => {
  const p = makePartner({ regions });
  const r = await p.call('/sms/inbound', { method: 'POST', headers: FORM, body: 'From=%2B18585550100&Body=STOP' });
  assert.equal(r.status, 503);
  assert.equal(p.db.prepare('SELECT COUNT(*) n FROM sms_optout').get().n, 0);
});

// ---- quiet hours and limits ----
test('quiet hours hold a text until the window ends, then it goes', async () => {
  const calls = [];
  const { p, owner } = await shop(SMS_ON, calls);
  const d = new Date();
  const hh = n => String((d.getUTCHours() + n + 24) % 24).padStart(2, '0') + ':00';
  const s = await p.call('/shop/texting', { as: owner, json: { quiet_start: hh(-1), quiet_end: hh(1) } });
  assert.equal(s.status, 200);
  const r = await book(p, owner, { tz: 'UTC' });
  assert.equal(r.body.sms.status, 'pending', 'held, not sent');
  assert.equal(calls.filter(c => c.kind === 'sms').length, 0);
  const w = byKind(await log(p, owner), 'welcome')[0];
  assert.equal(w.status, 'queued');
  assert.match(w.reason, /Held for quiet hours/);
  assert.ok(w.send_at > nowSec());
  assert.ok(p.alarmAt() > 0, 'the alarm is set for the end of quiet hours');
  // Hours later (window changed), it goes out.
  await p.call('/shop/texting', { as: owner, json: { quiet_start: '00:00', quiet_end: '00:00' } });
  p.db.prepare("UPDATE msg_log SET send_at=? WHERE kind='welcome'").run(nowSec() - 1);
  await p.alarm();
  assert.equal(byKind(await log(p, owner), 'welcome')[0].status, 'sent');
  assert.equal(calls.filter(c => c.kind === 'sms').length, 1);
  assert.equal((await p.call('/shop/bookings', { as: owner })).body.bookings[0].sms, 'sent');
});

test('rate limits: a number gets a few texts a day, and a shop a few per hour', async () => {
  const calls = [];
  const { p, owner } = await shop({ ...SMS_ON, SMS_NUMBER_PER_DAY: '2', SMS_SHOP_PER_HOUR: '3' }, calls);
  const first = await book(p, owner);
  await p.call('/shop/bookings/' + first.body.booking.id + '/resend', { as: owner, json: {} });
  const third = await p.call('/shop/bookings/' + first.body.booking.id + '/resend', { as: owner, json: {} });
  assert.equal(third.body.sms.status, 'off');
  const rows = byKind(await log(p, owner), 'welcome');
  assert.deepEqual(rows.map(r => r.status).sort(), ['rate_limited', 'sent', 'sent']);
  assert.equal(calls.filter(c => c.kind === 'sms').length, 2);
  // Shop limit: 2 sent so far this hour, the limit is 3. One more number goes, the next waits.
  const a = await book(p, owner, { phone: '858-555-0111' });
  assert.equal(a.body.sms.status, 'sent');
  const b = await book(p, owner, { phone: '858-555-0122' });
  assert.equal(b.body.sms.status, 'pending');
  const held = byKind(await log(p, owner), 'welcome').find(r => r.status === 'queued');
  assert.match(held.reason, /shop text limit/);
  assert.equal(calls.filter(c => c.kind === 'sms').length, 3);
});

test('lateness and removal: a stale reminder is dropped, a removed renter gets nothing', async () => {
  const calls = [];
  const { p, owner } = await shop(SMS_ON, calls);
  const r = await book(p, owner);
  p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='reminder'").run(nowSec() - 5, nowSec() - 5);
  p.db.prepare('UPDATE bookings SET return_at=?').run(nowSec() - 7200);
  await p.alarm();
  assert.equal(byKind(await log(p, owner), 'reminder')[0].status, 'late');
  const r2 = await book(p, owner, { renter_name: 'Gone Soon' });
  await p.call('/shop/bookings/' + r2.body.booking.id, { as: owner, method: 'DELETE' });
  const gone = byKind(await log(p, owner), 'reminder').find(x => x.renter_name === 'Gone Soon');
  assert.equal(gone.status, 'cancelled');
  assert.equal(calls.filter(c => c.kind === 'sms' && /Gone Soon/.test(c.form.Body)).length, 0);
  assert.ok(r.body.booking.id);
});

test('changing the lead time moves queued reminder texts with it', async () => {
  const { p, owner } = await shop();
  const at = nowSec() + 4 * 3600;
  await book(p, owner, { return_at: at });
  assert.equal(byKind(await log(p, owner), 'reminder')[0].send_at, at - 900);
  await p.call('/shop', { as: owner, method: 'PATCH', json: { remind_min: 45 } });
  assert.equal(byKind(await log(p, owner), 'reminder')[0].send_at, at - 2700);
  await p.call('/shop/texting', { as: owner, json: { remind_text: false } });
  const r2 = await book(p, owner, { renter_name: 'No Reminder Text' });
  assert.equal(r2.status, 201);
  assert.equal(byKind(await log(p, owner), 'reminder').filter(x => x.renter_name === 'No Reminder Text').length, 0);
});

// ---- review requests and the gate ----
test('review gate on (shop opt-in): due after return, link goes to the how-was-it page, thumbs up goes to Google', async () => {
  const calls = [];
  const { p, owner } = await shop({ ...SMS_ON }, calls);
  const set = await p.call('/shop/texting', { as: owner, json: { review_via: 'text', review_url: GOOGLE, review_delay_min: 60, review_gate: true } });
  assert.equal(set.status, 200, JSON.stringify(set.body));
  const at = nowSec() + 2 * 3600;
  await book(p, owner, { return_at: at });
  let rows = await log(p, owner);
  assert.equal(byKind(rows, 'review')[0].status, 'queued');
  assert.equal(byKind(rows, 'review')[0].send_at, at + 3600);
  p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='review'").run(nowSec() - 5, nowSec() - 5);
  p.db.prepare('UPDATE bookings SET return_at=?').run(nowSec() - 4000);
  await p.alarm();
  rows = await log(p, owner);
  assert.equal(byKind(rows, 'review')[0].status, 'sent');
  const sms = calls.filter(c => c.kind === 'sms').at(-1);
  assert.match(sms.form.Body, /^Hi Jamie, thanks for riding with La Jolla Cart Co! How was it\? https:\/\/golfcartmap\.test\/r\/[0-9a-f]{24} \. Reply STOP/);
  const token = tokenOf(rows);
  const page = await p.call('/review/' + token);
  assert.equal(page.status, 200);
  assert.match(page.headers.get('content-type'), /text\/html/);
  assert.match(page.body, /How was your ride\?/);
  assert.match(page.headers.get('x-robots-tag'), /noindex/);
  const up = await p.call('/review/' + token + '/rate', { method: 'POST', headers: FORM, body: 'rating=up' });
  assert.equal(up.status, 303);
  assert.equal(up.headers.get('location'), GOOGLE);
  assert.match(up.headers.get('cache-control'), /no-store/);
  assert.equal(up.headers.get('referrer-policy'), 'no-referrer');
  const fb = (await p.call('/shop/feedback', { as: owner })).body;
  assert.deepEqual([fb.up, fb.down, fb.items.length], [1, 0, 0]);
  const again = await p.call('/review/' + token + '/rate', { method: 'POST', headers: FORM, body: 'rating=down' });
  assert.equal(again.status, 303, 'the first answer stands');
  assert.equal(again.headers.get('location'), GOOGLE);
});

test('gate on, thumbs down: private note to the shop, never to Google; the page still offers a public link', async () => {
  const { p, owner } = await shop({ ...SMS_ON }, []);
  await p.call('/shop/texting', { as: owner, json: { review_via: 'text', review_url: GOOGLE, review_gate: true } });
  await book(p, owner);
  p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='review'").run(nowSec() - 5, nowSec() - 5);
  await p.alarm();
  const token = tokenOf(await log(p, owner));
  const down = await p.call('/review/' + token + '/rate', { method: 'POST', headers: FORM, body: 'rating=down' });
  assert.equal(down.status, 200);
  assert.match(down.body, /What happened\?/);
  assert.match(down.body, /leave a public Google review/);
  const blank = await p.call('/review/' + token + '/feedback', { method: 'POST', headers: FORM, body: 'feedback=+&contact=' });
  assert.match(blank.body, /what went wrong/);
  const sent = await p.call('/review/' + token + '/feedback', { method: 'POST', headers: FORM, body: new URLSearchParams({ feedback: 'Cart 4 died on Pacific Beach Dr <b>twice</b>', contact: '858-555-0100' }).toString() });
  assert.equal(sent.status, 200);
  assert.match(sent.body, /will read this/);
  const fb = (await p.call('/shop/feedback', { as: owner })).body;
  assert.deepEqual([fb.up, fb.down], [0, 1]);
  assert.equal(fb.items[0].feedback, 'Cart 4 died on Pacific Beach Dr <b>twice</b>');
  assert.equal(fb.items[0].first_name, 'Jamie');
  assert.equal(fb.items[0].contact, '858-555-0100');
  const after = await p.call('/review/' + token);
  assert.match(after.body, /will read this/);
  assert.equal((await p.call('/review/' + '0'.repeat(24))).status, 404);
  assert.equal((await p.call('/review/' + 'zz')).status, 404);
});

test('default asks everyone: the page shows the Google link to every renter beside a private tell-the-shop link; review by email uses the mailer; email off reads would send', async () => {
  const calls = [];
  const { p, owner } = await shop({ ...MAIL_ON }, calls);
  const set = await p.call('/shop/texting', { as: owner, json: { review_via: 'email', review_url: GOOGLE } });
  assert.equal(set.body.settings.review_gate, false, 'gate is off unless the shop turns it on');
  await book(p, owner);
  p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='review'").run(nowSec() - 5, nowSec() - 5);
  await p.alarm();
  const mails = calls.filter(c => c.kind === 'mail');
  assert.equal(mails.length, 2, 'welcome email and the review email');
  assert.equal(mails[1].body.subject, 'How was your ride with La Jolla Cart Co?');
  assert.deepEqual(mails[1].body.to, ['jamie@example.com']);
  assert.equal(byKind(await log(p, owner), 'review')[0].status, 'sent');
  const token = tokenOf(await log(p, owner));
  assert.ok(mails[1].body.text.includes('/r/' + token), 'the email links to our page, which offers Google to everyone');
  assert.ok(!mails[1].body.text.includes(GOOGLE), 'the Google link is on the page, not a filter');
  const page = await p.call('/review/' + token);
  assert.equal(page.status, 200);
  assert.match(page.body, /Leave a Google review/);
  assert.ok(page.body.includes('href="' + GOOGLE + '"'), 'every renter gets the Google link');
  assert.ok(page.body.includes('href="/r/' + token + '/feedback"'), 'private feedback link beside it');
  assert.doesNotMatch(page.body, /rating/, 'no thumbs gate by default');
  const form = await p.call('/review/' + token + '/feedback');
  assert.equal(form.status, 200);
  assert.match(form.body, /What happened\?/);
  assert.match(form.body, /leave a public Google review/);
  const sent = await p.call('/review/' + token + '/feedback', { method: 'POST', headers: FORM, body: new URLSearchParams({ feedback: 'The charger was missing', contact: '' }).toString() });
  assert.match(sent.body, /will read this/);
  const fb = (await p.call('/shop/feedback', { as: owner })).body;
  assert.equal(fb.items.length, 1);
  assert.equal(fb.items[0].feedback, 'The charger was missing');
  assert.deepEqual([fb.up, fb.down], [0, 0], 'a private note without the gate is not a thumbs down');
  assert.match((await p.call('/review/' + token)).body, /will read this/);
  const off = await shop({}, []);
  await off.p.call('/shop/texting', { as: off.owner, json: { review_via: 'email', review_url: GOOGLE } });
  await book(off.p, off.owner);
  off.p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='review'").run(nowSec() - 5, nowSec() - 5);
  await off.p.alarm();
  const row = byKind(await log(off.p, off.owner), 'review')[0];
  assert.equal(row.status, 'would_send');
  assert.equal(row.channel, 'email');
  assert.match(row.body, /\/r\/[0-9a-f]{24}/);
});

test('review by text is only queued for renters who agreed; turning reviews off cancels what is queued', async () => {
  const { p, owner } = await shop({}, []);
  await p.call('/shop/texting', { as: owner, json: { review_via: 'text', review_url: GOOGLE } });
  await book(p, owner, { sms_consent: false });
  await book(p, owner, { renter_name: 'Turned Off' });
  await p.call('/shop/texting', { as: owner, json: { review_via: 'off' } });
  p.db.prepare("UPDATE msg_log SET send_at=?, due_at=? WHERE kind='review'").run(nowSec() - 5, nowSec() - 5);
  await p.alarm();
  const rows = byKind(await log(p, owner), 'review');
  assert.equal(rows.length, 1, 'no review text is queued for the renter who did not agree');
  assert.equal(rows[0].renter_name, 'Turned Off');
  assert.equal(rows[0].status, 'cancelled');
  assert.match(rows[0].reason, /off for this shop/);
});

// ---- who can see what ----
test('each shop sees only its own log, settings and feedback; sign-in is required', async () => {
  const p = makePartner({ regions });
  const a = await p.seedShop({ name: 'Shop A', slug: 'shopa', owner: 'a@example.com' });
  const b = await p.seedShop({ name: 'Shop B', slug: 'shopb', owner: 'b@example.com' });
  await p.call('/shop/texting', { as: a.owner, json: { quiet_start: '00:00', quiet_end: '00:00' } });
  await book(p, a.owner);
  assert.equal((await log(p, a.owner)).length, 2);
  assert.deepEqual(await log(p, b.owner), []);
  assert.equal((await p.call('/shop/texting/log')).status, 401);
  assert.equal((await p.call('/shop/texting')).status, 401);
  assert.equal((await p.call('/shop/feedback')).status, 401);
  assert.equal((await p.call('/shop/texting', { as: b.owner })).body.settings.quiet_start, '21:00');
  const log2 = JSON.stringify(await log(p, a.owner));
  assert.doesNotMatch(log2, /858-555-0100|8585550100/, 'the log never shows the full number');
});


// ---- the Pages function behind golfcartmap.com/r/<token> ----
import { onRequest as reviewPages } from '../functions/r/[[path]].js';

async function viaPages(handler, run) {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  try { return await run(calls); } finally { globalThis.fetch = orig; }
}
const pctx = (url, path, method = 'GET', body) => ({ request: new Request(url, { method, body, headers: body ? FORM : {} }), env: {}, params: { path } });

test('Pages /r/<token>: forwards GET and POST to the Worker, passes a 303 back, never caches, never indexes', async () => {
  const tok = 'a'.repeat(24);
  await viaPages(async () => new Response('<html>page</html>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }), async calls => {
    const r = await reviewPages(pctx('https://golfcartmap.com/r/' + tok, [tok]));
    assert.equal(r.status, 200);
    assert.equal(await r.text(), '<html>page</html>');
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.match(r.headers.get('x-robots-tag'), /noindex/);
    assert.equal(calls[0].url, 'https://gcm-partner.maxgreenwald-assistant.workers.dev/review/' + tok);
    assert.equal(new Headers(calls[0].init.headers).get('x-partner-origin'), 'https://golfcartmap.com');
  });
  await viaPages(async () => new Response(null, { status: 303, headers: { location: GOOGLE } }), async calls => {
    const r = await reviewPages(pctx('https://golfcartmap.com/r/' + tok + '/rate', [tok, 'rate'], 'POST', 'rating=up'));
    assert.equal(r.status, 303);
    assert.equal(r.headers.get('location'), GOOGLE);
    assert.equal(calls[0].url, 'https://gcm-partner.maxgreenwald-assistant.workers.dev/review/' + tok + '/rate');
    assert.equal(calls[0].init.method, 'POST');
    assert.equal(calls[0].init.redirect, 'manual');
    assert.equal(new TextDecoder().decode(calls[0].init.body), 'rating=up');
  });
  await viaPages(async () => new Response('ok'), async calls => {
    await reviewPages(pctx('https://feat-x.golfcart-maps.pages.dev/r/' + tok, [tok]));
    assert.match(calls[0].url, /^https:\/\/gcm-partner-preview\./);
  });
});

test('Pages /r/: anything that is not a review token path is a 404 and never reaches the Worker', async () => {
  await viaPages(async () => new Response('x'), async calls => {
    for (const path of [[], ['abc'], ['A'.repeat(24)], ['a'.repeat(24), 'admin'], ['a'.repeat(24), 'rate', 'x'], ['..']]) {
      assert.equal((await reviewPages(pctx('https://golfcartmap.com/r/x', path))).status, 404, JSON.stringify(path));
    }
    assert.equal((await reviewPages(pctx('https://golfcartmap.com/r/' + 'a'.repeat(24), ['a'.repeat(24)], 'DELETE'))).status, 404);
    assert.equal(calls.length, 0);
  });
  await viaPages(async () => { throw new Error('down'); }, async () => {
    const r = await reviewPages(pctx('https://golfcartmap.com/r/' + 'a'.repeat(24), ['a'.repeat(24)]));
    assert.equal(r.status, 502);
    assert.doesNotMatch(await r.text(), /down/);
  });
});
