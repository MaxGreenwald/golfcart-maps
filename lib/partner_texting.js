// Renter texting and review requests: the pure rules. Phone numbers, STOP keywords, quiet hours,
// rate limits, the message wording, shop settings, and the "how was it?" page. No I/O here, so the
// Worker, the Durable Object and node tests share it. Storage and sending: partner_texting_store.js.
import { returnLabel } from './partner_bookings.js';

// ---- Phone numbers ----
/** +1XXXXXXXXXX for a US number typed any way, else ''. */
export function toE164(v) {
  const d = String(v == null ? '' : v).replace(/\D/g, '');
  const ten = d.length === 11 && d.startsWith('1') ? d.slice(1) : d;
  return /^[2-9]\d{9}$/.test(ten) ? '+1' + ten : '';
}
/** The 10 digits used as the opt-out key, from E.164 or anything toE164 accepts. */
export function nationalKey(v) { return toE164(v).slice(2); }
/** (858) ***-0100, for the portal log. */
export function maskPhone(v) {
  const k = nationalKey(v);
  return k ? '(' + k.slice(0, 3) + ') ***-' + k.slice(6) : '';
}

// ---- STOP and START ----
export const STOP_WORDS = ['stop', 'stopall', 'unsubscribe', 'cancel', 'end', 'quit', 'revoke', 'optout'];
export const START_WORDS = ['start', 'yes', 'unstop'];
/** 'stop', 'start', or '' for any other reply. The whole message must be the keyword, like carriers expect. */
export function inboundKeyword(text) {
  const w = String(text == null ? '' : text).trim().toLowerCase().replace(/[.!?\s]+$/g, '');
  if (STOP_WORDS.includes(w)) return 'stop';
  if (START_WORDS.includes(w)) return 'start';
  return '';
}
export const OPT_OUT_NOTICE = 'Reply STOP to opt out.';
export function withOptOut(text) {
  const t = String(text || '').trim();
  return /reply stop/i.test(t) ? t : t + ' ' + OPT_OUT_NOTICE;
}

// ---- Quiet hours (the renter's time zone, the booking's tz) ----
export const DEFAULT_QUIET = Object.freeze({ start: '21:00', end: '08:00' });
export function cleanHHMM(v) {
  const m = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(String(v == null ? '' : v).trim());
  return m ? m[0] : '';
}
function mins(hhmm) { const [h, m] = hhmm.split(':').map(Number); return h * 60 + m; }
function localClock(sec, tz) {
  let parts;
  try {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: tz, hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(sec * 1000));
  } catch (e) {
    parts = new Intl.DateTimeFormat('en-US', { timeZone: 'America/Los_Angeles', hourCycle: 'h23', hour: '2-digit', minute: '2-digit' }).formatToParts(new Date(sec * 1000));
  }
  const h = Number(parts.find(p => p.type === 'hour').value) % 24;
  const m = Number(parts.find(p => p.type === 'minute').value);
  return h * 60 + m;
}
/** 0 when texting is allowed now; otherwise the unix second the quiet window ends. */
export function quietUntil(sec, tz, start, end) {
  const s = cleanHHMM(start) || DEFAULT_QUIET.start;
  const e = cleanHHMM(end) || DEFAULT_QUIET.end;
  const a = mins(s), b = mins(e);
  if (a === b) return 0;
  const now = localClock(sec, tz);
  const quiet = a < b ? (now >= a && now < b) : (now >= a || now < b);
  if (!quiet) return 0;
  const wait = (b - now + 1440) % 1440 || 1440;
  return sec - (sec % 60) + wait * 60;
}

// ---- Rate limits ----
export const LIMITS = Object.freeze({ shopPerHour: 60, numberPerDay: 6 });
/** 'ok', 'shop_wait' (try again soon) or 'number_cap' (drop it). */
export function rateDecision({ shopLastHour, numberLastDay }, limits = LIMITS) {
  if (numberLastDay >= limits.numberPerDay) return 'number_cap';
  if (shopLastHour >= limits.shopPerHour) return 'shop_wait';
  return 'ok';
}

// ---- Shop settings ----
export const REVIEW_DELAYS = [15, 30, 60, 120, 240];
export const REVIEW_VIA = ['off', 'text', 'email'];
export const DEFAULT_SETTINGS = Object.freeze({
  welcome_text: true, remind_text: true,
  quiet_start: DEFAULT_QUIET.start, quiet_end: DEFAULT_QUIET.end,
  review_via: 'off', review_url: '', review_delay_min: 30, review_gate: false,
});

const GOOGLE_HOSTS = ['google.com', 'g.page', 'g.co', 'goo.gl'];
/** An https link on a Google domain (review page, Maps share link, g.page). '' when not allowed. */
export function cleanReviewUrl(v) {
  const s = String(v == null ? '' : v).trim();
  if (!s) return { value: '' };
  if (s.length > 500 || /[\u0000-\u001f\u007f\s]/.test(s)) return { error: 'That Google review link is not valid' };
  let u;
  try { u = new URL(s); } catch { return { error: 'Paste the full Google review link, starting with https://' }; }
  if (u.protocol !== 'https:' || u.username || u.password) return { error: 'The Google review link must start with https://' };
  const host = u.hostname.toLowerCase();
  if (!GOOGLE_HOSTS.some(d => host === d || host.endsWith('.' + d))) return { error: 'Use the review link Google gives you (g.page, google.com or maps.app.goo.gl)' };
  return { value: u.toString() };
}

export function settingsFrom(raw) {
  let j = {};
  try { j = typeof raw === 'string' ? JSON.parse(raw || '{}') : (raw || {}); } catch { j = {}; }
  const out = { ...DEFAULT_SETTINGS };
  if (typeof j.welcome_text === 'boolean') out.welcome_text = j.welcome_text;
  if (typeof j.remind_text === 'boolean') out.remind_text = j.remind_text;
  if (cleanHHMM(j.quiet_start)) out.quiet_start = j.quiet_start;
  if (cleanHHMM(j.quiet_end)) out.quiet_end = j.quiet_end;
  if (REVIEW_VIA.includes(j.review_via)) out.review_via = j.review_via;
  if (cleanReviewUrl(j.review_url).value) out.review_url = cleanReviewUrl(j.review_url).value;
  if (REVIEW_DELAYS.includes(Number(j.review_delay_min))) out.review_delay_min = Number(j.review_delay_min);
  if (typeof j.review_gate === 'boolean') out.review_gate = j.review_gate;
  return out;
}

const bool = v => v === true || v === 1 || v === '1' || v === 'true' || v === 'on';
/** Merge a portal save over the current settings. { settings } or { error }. */
export function cleanSettings(body, current) {
  const b = body && typeof body === 'object' ? body : {};
  const s = { ...settingsFrom(current) };
  if (b.welcome_text !== undefined) s.welcome_text = bool(b.welcome_text);
  if (b.remind_text !== undefined) s.remind_text = bool(b.remind_text);
  for (const k of ['quiet_start', 'quiet_end']) {
    if (b[k] === undefined) continue;
    const t = cleanHHMM(b[k]);
    if (!t) return { error: 'Quiet hours must look like 21:00' };
    s[k] = t;
  }
  if (b.review_via !== undefined) {
    if (!REVIEW_VIA.includes(b.review_via)) return { error: 'Review requests must be off, text or email' };
    s.review_via = b.review_via;
  }
  if (b.review_url !== undefined) {
    const u = cleanReviewUrl(b.review_url);
    if (u.error) return { error: u.error };
    s.review_url = u.value;
  }
  if (b.review_delay_min !== undefined) {
    if (!REVIEW_DELAYS.includes(Number(b.review_delay_min))) return { error: 'Send review requests ' + REVIEW_DELAYS.join(', ') + ' minutes after return' };
    s.review_delay_min = Number(b.review_delay_min);
  }
  if (b.review_gate !== undefined) s.review_gate = bool(b.review_gate);
  if (s.review_via !== 'off' && !s.review_url) return { error: 'Add your Google review link before turning on review requests' };
  return { settings: s };
}

// ---- Message wording ----
function first(booking) { return String((booking && booking.renter_name) || '').split(' ')[0] || 'there'; }
function shopName(shop) { return String((shop && shop.name) || 'Your rental shop'); }

/** Reminder text, sent a shop-chosen number of minutes before the return time. */
export function reminderSms({ shop, booking, link, minutes }) {
  const when = returnLabel(booking.return_at, booking.tz).split(',')[0];
  const mins = Number(minutes) > 0 ? Number(minutes) : 15;
  return withOptOut(shopName(shop) + ': your cart is due back in about ' + mins + ' min, at ' + when + '. Route back: ' + link + ' .');
}

/** Review ask by text. link is the renter page (/r/<token>): Google link plus private feedback, or the how-was-it gate. */
export function reviewSms({ shop, booking, link }) {
  return withOptOut('Hi ' + first(booking) + ', thanks for riding with ' + shopName(shop) + '! How was it? ' + link + ' .');
}

function esc(s) {
  return String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function hex(c) { return /^#[0-9a-f]{6}$/i.test(String(c || '')) ? c : '#14b8c4'; }

/** Review ask by email: { subject, html, text }. */
export function reviewEmail({ shop, booking, link }) {
  const name = shopName(shop);
  const f = first(booking);
  const c = hex(shop && shop.color);
  const subject = 'How was your ride with ' + name + '?';
  const text = ['Hi ' + f + ',', '', 'Thanks for riding with ' + name + '. It takes five seconds to tell us how it went:', link, '', 'Thank you. ' + name].join('\n');
  const html = '<!doctype html><html><body style="margin:0;background:#eef6f7;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0b3c50">' +
    '<table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px">' +
    '<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden" cellspacing="0" cellpadding="0">' +
    '<tr><td style="background:' + c + ';padding:16px 20px;color:#073044;font-weight:800;font-size:18px">' + esc(name) + '</td></tr>' +
    '<tr><td style="padding:20px"><p style="margin:0 0 12px;font-size:16px">Hi ' + esc(f) + ',</p>' +
    '<p style="margin:0 0 16px;font-size:15px;line-height:1.45">Thanks for riding with ' + esc(name) + '. It takes five seconds to tell us how it went.</p>' +
    '<p style="margin:0 0 18px"><a href="' + esc(link) + '" style="display:inline-block;background:' + c + ';color:#073044;font-weight:800;text-decoration:none;padding:12px 18px;border-radius:12px">How was your ride?</a></p>' +
    '<p style="margin:18px 0 0;font-size:12px;color:#3e6270">If the button does not work, open ' + esc(link) + '</p></td></tr></table></td></tr></table></body></html>';
  return { subject, html, text };
}

// ---- The "how was it?" page (served by the partner Worker at /review/<token>, public at /r/<token>) ----
export const FEEDBACK_MAX = 1000;
export const CONTACT_MAX = 120;

/** Clean the thumbs-down form. { feedback, contact } or { error }. */
export function cleanFeedback(body) {
  const b = body && typeof body === 'object' ? body : {};
  const feedback = String(b.feedback == null ? '' : b.feedback).replace(/\r/g, '').trim();
  if (!feedback) return { error: 'Tell the shop a little about what went wrong' };
  if ([...feedback].length > FEEDBACK_MAX) return { error: 'Please keep it under ' + FEEDBACK_MAX + ' characters' };
  const contact = String(b.contact == null ? '' : b.contact).replace(/\s+/g, ' ').trim();
  if ([...contact].length > CONTACT_MAX) return { error: 'That contact detail is too long' };
  return { feedback, contact };
}

/**
 * state: 'everyone' | 'ask' | 'feedback' | 'thanks_up' | 'thanks_down' | 'gone'.
 * 'everyone' (default): the Google review link for every renter, with a private "tell the shop" link beside it.
 * shop: { name, color }; reviewUrl: the Google link ('' when the shop has none).
 */
export function reviewPage({ state, shop, token, reviewUrl, error }) {
  const name = esc(shopName(shop));
  const c = hex(shop && shop.color);
  const t = encodeURIComponent(token || '');
  let inner;
  if (state === 'everyone') {
    inner = '<h1>Thanks for riding with ' + name + '!</h1><p>Would you share how it went?</p>' +
      (reviewUrl ? '<p><a class="big up" href="' + esc(reviewUrl) + '" rel="noopener noreferrer">Leave a Google review</a></p>' : '') +
      '<p class="small">Or <a href="/r/' + t + '/feedback">tell ' + name + ' privately</a>. Private notes go only to the shop.</p>';
  } else if (state === 'ask') {
    inner = '<h1>How was your ride?</h1><p>Thanks for riding with ' + name + '.</p>' +
      '<form method="post" action="/r/' + t + '/rate" class="two">' +
      '<button class="big up" name="rating" value="up" type="submit"><span aria-hidden="true">&#128077;</span> Great</button>' +
      '<button class="big down" name="rating" value="down" type="submit"><span aria-hidden="true">&#128078;</span> Not great</button></form>';
  } else if (state === 'feedback') {
    inner = '<h1>Sorry about that</h1><p>Tell ' + name + ' what went wrong. This goes to the shop, not onto the internet.</p>' +
      (error ? '<p class="err">' + esc(error) + '</p>' : '') +
      '<form method="post" action="/r/' + t + '/feedback"><label for="fb">What happened?</label>' +
      '<textarea id="fb" name="feedback" rows="5" maxlength="' + FEEDBACK_MAX + '" required></textarea>' +
      '<label for="ct">Phone or email, if you want the shop to reply (optional)</label>' +
      '<input id="ct" name="contact" maxlength="' + CONTACT_MAX + '" autocomplete="off">' +
      '<button class="big send" type="submit">Send to the shop</button></form>' +
      (reviewUrl ? '<p class="small">You can also <a href="' + esc(reviewUrl) + '" rel="noopener noreferrer">leave a public Google review</a> any time.</p>' : '');
  } else if (state === 'thanks_up') {
    inner = '<h1>Thank you!</h1><p>We are glad you had a great ride.</p>' +
      (reviewUrl ? '<p><a class="big up" href="' + esc(reviewUrl) + '" rel="noopener noreferrer">Share it on Google</a></p>' : '');
  } else if (state === 'thanks_down') {
    inner = '<h1>Thank you</h1><p>' + name + ' will read this.</p>' +
      (reviewUrl ? '<p class="small">You can also <a href="' + esc(reviewUrl) + '" rel="noopener noreferrer">leave a public Google review</a> any time.</p>' : '');
  } else {
    inner = '<h1>This link is not active</h1><p>It may have expired. Thanks for riding with us.</p>';
  }
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
    '<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer"><title>How was your ride?</title>' +
    '<style>body{margin:0;background:#eef6f7;font-family:system-ui,-apple-system,Segoe UI,sans-serif;color:#0b3c50}' +
    'main{max-width:480px;margin:0 auto;padding:20px 14px}.bar{background:' + c + ';color:#073044;font-weight:800;font-size:18px;padding:14px 18px;border-radius:16px 16px 0 0}' +
    '.card{background:#fff;padding:20px 18px 24px;border-radius:0 0 16px 16px}h1{margin:0 0 8px;font-size:24px}p{font-size:16px;line-height:1.45}' +
    '.two{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-top:18px}.big{display:block;text-align:center;border:0;border-radius:14px;padding:16px 10px;font:inherit;font-weight:800;font-size:18px;text-decoration:none;cursor:pointer}' +
    '.up{background:' + c + ';color:#073044}.down{background:#e8eef0;color:#0b3c50}.send{background:' + c + ';color:#073044;width:100%;margin-top:14px;box-sizing:border-box}' +
    'label{display:block;margin:14px 0 6px;font-weight:700;font-size:14px}textarea,input{width:100%;box-sizing:border-box;border:1px solid #b9d5da;border-radius:10px;padding:10px;font:inherit}' +
    '.small{font-size:13px;color:#3e6270}.err{color:#a02020;font-weight:700}a{color:#0b6b80}</style></head><body><main>' +
    '<div class="bar">' + name + '</div><div class="card">' + inner + '</div></main></body></html>';
}
