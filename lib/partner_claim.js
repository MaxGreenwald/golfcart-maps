// Self-serve shop claim links and the bot admin token (Max, card t701s3633, Nov 30 2026).
// A claim link is single use, expires 14 days after it is made, and binds the first Google
// account that signs in through it as the shop's owner_email, only while the shop has no owner.
// Only the SHA-256 of a link token is stored. The bot token is compared in constant time.

export const CLAIM_TTL_S = 14 * 86400;
export const OAUTH_STATE_TTL_S = 600;

const enc = new TextEncoder();

function hex(buf) {
  return [...new Uint8Array(buf)].map(b => b.toString(16).padStart(2, '0')).join('');
}
function b64u(bytes) {
  let s = ''; for (const x of bytes) s += String.fromCharCode(x);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function ub64(s) {
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(bin, c => c.charCodeAt(0));
}

export async function sha256Hex(s) {
  return hex(await crypto.subtle.digest('SHA-256', enc.encode(String(s))));
}

/** Constant-time string compare: both sides are hashed first, so length does not leak either. */
export async function safeEqual(a, b) {
  const [x, y] = await Promise.all([
    crypto.subtle.digest('SHA-256', enc.encode(String(a))),
    crypto.subtle.digest('SHA-256', enc.encode(String(b))),
  ]);
  const p = new Uint8Array(x), q = new Uint8Array(y);
  let d = 0;
  for (let i = 0; i < p.length; i++) d |= p[i] ^ q[i];
  return d === 0;
}

/** True only when BOT_ADMIN_TOKEN is set (32+ chars) and the request carries it as a Bearer token. */
export async function botAuthorized(env, authHeader) {
  const want = String((env && env.BOT_ADMIN_TOKEN) || '');
  if (want.length < 32) return false;
  const m = /^Bearer\s+(\S+)\s*$/i.exec(String(authHeader || ''));
  if (!m) return false;
  return safeEqual(m[1], want);
}

/** Claim tokens are lowercase hex from randomToken(); anything else is not a token. */
export function cleanClaimToken(t) {
  const s = String(t || '').trim().toLowerCase();
  return /^[a-f0-9]{16,128}$/.test(s) ? s : '';
}

/** Why a stored invite row cannot be claimed now, or '' when it can. */
export function claimProblem(inv, shop, nowS) {
  if (!inv || !shop) return 'invalid';
  if (inv.revoked_at) return 'revoked';
  if (inv.used_at) return 'used';
  const exp = Number(inv.expires_at) || (Number(inv.created_at) + CLAIM_TTL_S);
  if (exp <= nowS) return 'expired';
  if (shop.owner_email) return 'owned';
  return '';
}

export const CLAIM_MESSAGES = {
  invalid: 'This claim link is not valid. Ask Golf Cart Maps for a new one.',
  revoked: 'This claim link was replaced or turned off. Ask Golf Cart Maps for a new one.',
  used: 'This claim link was already used.',
  expired: 'This claim link expired. Ask Golf Cart Maps for a new one.',
  owned: 'This shop already has an owner. Ask Golf Cart Maps if you need access.',
  super: 'Admins cannot claim a shop. Sign in with the shop owner\'s Google account.',
};

async function hmac(secret, body) {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret || 'dev-only-partner-secret'), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64u(new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode('oauth-state:' + body))));
}

/** Signed OAuth state that carries an optional claim token through Google sign-in. */
export async function signOAuthState(secret, { nonce, invite, nowS }) {
  const body = b64u(enc.encode(JSON.stringify({ n: nonce, i: cleanClaimToken(invite), e: nowS + OAUTH_STATE_TTL_S })));
  return body + '.' + await hmac(secret, body);
}

/** Returns { invite } when the state is signed, fresh and matches the cookie nonce; otherwise null. */
export async function readOAuthState(secret, state, cookieNonce, nowS) {
  const [body, sig] = String(state || '').split('.');
  if (!body || !sig || !cookieNonce) return null;
  if (!(await safeEqual(sig, await hmac(secret, body)))) return null;
  let p;
  try { p = JSON.parse(new TextDecoder().decode(ub64(body))); } catch { return null; }
  if (!p || typeof p.n !== 'string' || !(await safeEqual(p.n, cookieNonce))) return null;
  if (!(Number(p.e) > nowS)) return null;
  return { invite: cleanClaimToken(p.i) };
}
