// Email sign-in (magic links), self-serve shops and shop staff for the partner portal
// (Max, Dec 8 2026: "login by email where you don't need my input every time", "magic link is fine").
// Pure helpers only; the Worker and the Durable Object call these.
//
// A sign-in link is single use and expires after MAGIC_TTL_S. Only the SHA-256 of a link token is
// stored. A staff invite link lasts INVITE_TTL_S, but the staff seat itself is tied to the email,
// so an invitee whose link expired can still sign in with any email link or Google later.

export const MAGIC_TTL_S = 15 * 60;
export const INVITE_TTL_S = 7 * 86400;
export const SESSION_TTL_S = 14 * 86400;

// Sends per window. Per email and per IP are counted on hashed keys; global caps the mailer.
export const RATE_LIMITS = {
  email: { limit: 5, window: 3600 },
  ip: { limit: 20, window: 3600 },
  global: { limit: 300, window: 3600 },
  create: { limit: 10, window: 3600 },
};

export const MAX_STAFF = 20;
export const ROLES = ['owner', 'staff'];

const ADDR = /^[^\s@<>,;"'()]+@[^\s@<>,;"'()]+\.[a-z]{2,}$/;
export function cleanLoginEmail(v) {
  const s = String(v ?? '').trim().toLowerCase();
  return s.length <= 254 && ADDR.test(s) ? s : '';
}

/** Email sign-in is on when the partner Worker can reach gcm-mailer. AUTH_EMAIL=off turns it off. */
export function authMailState(env) {
  const e = env || {};
  if (String(e.AUTH_EMAIL || '').toLowerCase() === 'off') return { on: false, reason: 'Email sign-in is off.' };
  if (!e.MAILER_URL || !e.MAILER_KEY) return { on: false, reason: 'Email sign-in is not set up yet.' };
  return { on: true };
}

/** Fixed window start for a rate bucket. */
export function rateBucket(kind, keyHash, nowS) {
  const w = RATE_LIMITS[kind].window;
  const start = Math.floor(nowS / w) * w;
  return { k: `${kind}:${keyHash}:${start}`, exp: start + w, limit: RATE_LIMITS[kind].limit };
}

/** The client IP. The Pages proxy forwards cf-connecting-ip as x-partner-client-ip. */
export function clientIp(req) {
  const h = req.headers;
  return String(h.get('x-partner-client-ip') || h.get('cf-connecting-ip') || 'unknown').trim().slice(0, 64) || 'unknown';
}

/** A shop slug from a display name: lowercase letters, digits and single hyphens. */
export function slugFromName(name) {
  let s = String(name || '').toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  s = s.replace(/&/g, ' and ').replace(/['\u2019]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  if (s && !/^[a-z]/.test(s)) s = 'shop-' + s;
  return s.slice(0, 48).replace(/-+$/g, '');
}

/** Optional logo link: empty, or an https URL up to 500 chars. */
export function cleanLogoUrl(v) {
  const s = String(v ?? '').trim();
  if (!s) return { value: '' };
  if (s.length > 500) return { error: 'Logo link is too long' };
  let u;
  try { u = new URL(s); } catch { return { error: 'Logo link must be a full https:// address' }; }
  if (u.protocol !== 'https:') return { error: 'Logo link must start with https://' };
  return { value: u.toString() };
}

export function cleanShopName(v) {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim();
  if (!s) return { error: 'Shop name required' };
  if (s.length > 80) return { error: 'Shop name is too long (80 characters max)' };
  return { value: s };
}

/** Why a stored sign-in token row cannot be used now, or '' when it can. */
export function magicProblem(row, nowS) {
  if (!row) return 'invalid';
  if (row.used_at) return 'used';
  if (!(Number(row.expires_at) > nowS)) return 'expired';
  return '';
}

export const LOGIN_ERRORS = {
  invalid: 'That sign-in link is not valid. Ask for a new one.',
  used: 'That sign-in link was already used. Ask for a new one.',
  expired: 'That sign-in link expired. Ask for a new one.',
};

/** Same answer for every address so the form never says which emails have accounts. */
export const GENERIC_SENT = 'If that address can sign in, a link is on its way. Check your inbox.';

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/**
 * The sign-in or staff invite email. purpose 'login' | 'staff'. HTML with a clickable link plus
 * plain text. No em dashes in any copy.
 */
export function magicEmail({ link, purpose, shopName, inviter, minutes }) {
  const staff = purpose === 'staff';
  const subject = staff ? `You're invited to help run ${shopName || 'a shop'} on Golf Cart Maps` : 'Your Golf Cart Maps sign-in link';
  const lead = staff
    ? `${inviter ? esc(inviter) + ' added you' : 'You were added'} as staff for <b>${esc(shopName || 'a shop')}</b> on Golf Cart Maps. Use the button below to sign in and open the shop portal.`
    : 'Use the button below to sign in to the Golf Cart Maps shop portal.';
  const leadText = staff
    ? `${inviter ? inviter + ' added you' : 'You were added'} as staff for ${shopName || 'a shop'} on Golf Cart Maps. Open this link to sign in and open the shop portal:`
    : 'Open this link to sign in to the Golf Cart Maps shop portal:';
  const life = staff ? 'This link works once and expires in 7 days.' : `This link works once and expires in ${minutes || 15} minutes.`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f7f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2b22">
<div style="max-width:480px;margin:0 auto;background:#fff;border-radius:12px;padding:28px">
<p style="margin:0 0 16px;font-size:18px;font-weight:600">Golf Cart Maps</p>
<p style="margin:0 0 20px;line-height:1.5">${lead}</p>
<p style="margin:0 0 24px"><a href="${esc(link)}" style="display:inline-block;background:#1f7a3f;color:#fff;text-decoration:none;padding:12px 20px;border-radius:8px;font-weight:600">Sign in to Golf Cart Maps</a></p>
<p style="margin:0 0 12px;font-size:13px;color:#5b6b60;line-height:1.5">${life} If the button does not work, copy this link into your browser:<br><a href="${esc(link)}" style="color:#1f7a3f;word-break:break-all">${esc(link)}</a></p>
<p style="margin:0;font-size:13px;color:#5b6b60;line-height:1.5">If you did not ask for this, you can ignore this email. Nobody can sign in without the link.</p>
<p style="margin:16px 0 0;font-size:13px"><a href="https://golfcartmap.com" style="color:#1f7a3f">golfcartmap.com</a></p>
</div></body></html>`;
  const text = `${leadText}\n\n${link}\n\n${life}\nIf you did not ask for this, you can ignore this email.\n\nGolf Cart Maps\nhttps://golfcartmap.com\n`;
  return { subject, html, text };
}

/** The small page a sign-in link opens. The POST button, not the GET, signs in, so mail scanners that open links do not use them up. */
export function confirmPage({ token, problem }) {
  const head = '<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Sign in to Golf Cart Maps</title></head>'
    + '<body style="margin:0;padding:32px 16px;background:#f5f7f5;font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#1d2b22">'
    + '<div style="max-width:420px;margin:0 auto;background:#fff;border-radius:12px;padding:28px;text-align:center"><p style="font-size:18px;font-weight:600;margin:0 0 16px">Golf Cart Maps</p>';
  const tail = '</div></body></html>';
  if (problem) {
    return head + `<p style="line-height:1.5">${esc(LOGIN_ERRORS[problem] || LOGIN_ERRORS.invalid)}</p><p><a href="/partner" style="color:#1f7a3f">Back to sign in</a></p>` + tail;
  }
  return head + '<p style="line-height:1.5;margin:0 0 20px">Tap the button to finish signing in.</p>'
    + `<form method="post" action=""><input type="hidden" name="token" value="${esc(token)}">`
    + '<button type="submit" style="background:#1f7a3f;color:#fff;border:0;padding:12px 20px;border-radius:8px;font-size:16px;font-weight:600;cursor:pointer">Sign in</button></form>' + tail;
}
