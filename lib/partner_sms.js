// Renter text messages. Off by default: nothing is sent unless RENTER_SMS is "on" AND a provider is
// fully configured (same pattern as RENTER_EMAIL in partner_mail.js). A provider implements:
//   { name, enabled: true, async send({ to, text }, fetchImpl) -> { status: 'sent', id }
//                                                         | { status: 'failed', error, optout? } }
// to is E.164 (+18585550100). Providers are picked by SMS_PROVIDER (default "twilio"), so another
// provider (Telnyx, Plivo, Vonage) is one more entry in SMS_PROVIDERS and its own env vars.
//
// Twilio env (Worker secrets and vars; nothing here is read from the repo):
//   RENTER_SMS                    var, "on" to turn texting on (anything else keeps it off)
//   TWILIO_ACCOUNT_SID            secret, starts with AC
//   TWILIO_AUTH_TOKEN             secret (also signs inbound webhooks)
//   TWILIO_FROM                   var, the sending number in E.164, or
//   TWILIO_MESSAGING_SERVICE_SID  var, starts with MG (used instead of TWILIO_FROM when set)
//   SMS_WEBHOOK_URL               var, the exact public URL Twilio posts STOP replies to

const OFF_REASON = 'Text messages are off for now.';

const DISABLED = Object.freeze({
  name: 'none',
  enabled: false,
  reason: OFF_REASON,
  async send() { return { status: 'off', reason: OFF_REASON }; },
});

function twilioConfig(env) {
  const e = env || {};
  const sid = String(e.TWILIO_ACCOUNT_SID || '').trim();
  const token = String(e.TWILIO_AUTH_TOKEN || '').trim();
  const from = String(e.TWILIO_FROM || '').trim();
  const svc = String(e.TWILIO_MESSAGING_SERVICE_SID || '').trim();
  if (!/^AC[0-9a-f]{32}$/i.test(sid) || !token) return null;
  if (!svc && !/^\+[1-9]\d{7,14}$/.test(from)) return null;
  return { sid, token, from, svc };
}

function twilioProvider(env) {
  const cfg = twilioConfig(env);
  if (!cfg) return null;
  return Object.freeze({
    name: 'twilio',
    enabled: true,
    async send({ to, text }, fetchImpl = globalThis.fetch) {
      const form = new URLSearchParams();
      form.set('To', String(to));
      form.set('Body', String(text));
      if (cfg.svc) form.set('MessagingServiceSid', cfg.svc); else form.set('From', cfg.from);
      let res;
      try {
        res = await fetchImpl('https://api.twilio.com/2010-04-01/Accounts/' + cfg.sid + '/Messages.json', {
          method: 'POST',
          headers: { authorization: 'Basic ' + btoa(cfg.sid + ':' + cfg.token), 'content-type': 'application/x-www-form-urlencoded' },
          body: form.toString(),
        });
      } catch (e) {
        return { status: 'failed', error: 'provider unreachable' };
      }
      let j = {};
      try { j = await res.json(); } catch { j = {}; }
      if (res.ok && j.sid) return { status: 'sent', id: String(j.sid) };
      // 21610: the number replied STOP to us before. Never retry it.
      if (Number(j.code) === 21610) return { status: 'failed', error: 'recipient opted out', optout: true };
      return { status: 'failed', error: 'provider error ' + (Number(j.code) || res.status) };
    },
  });
}

export const SMS_PROVIDERS = Object.freeze({ twilio: twilioProvider });

/** { on, reason, provider } for the portal and the log. Never includes a credential. */
export function smsState(env) {
  const e = env || {};
  if (String(e.RENTER_SMS || '').trim().toLowerCase() !== 'on') return { on: false, reason: OFF_REASON };
  const want = String(e.SMS_PROVIDER || 'twilio').trim().toLowerCase();
  const make = SMS_PROVIDERS[want];
  const p = make && make(e);
  if (!p) return { on: false, reason: 'Text messages are not set up yet.' };
  return { on: true, provider: want };
}

export function smsProvider(env) {
  const st = smsState(env);
  if (!st.on) return DISABLED;
  return SMS_PROVIDERS[st.provider](env);
}

/** Send a text through the configured provider, or record that texts are off. Never throws. */
export async function sendSms(env, msg, fetchImpl) {
  const p = smsProvider(env);
  if (!p.enabled) return { status: 'off', reason: p.reason };
  try { return await p.send(msg, fetchImpl); } catch (e) { return { status: 'failed', error: 'sms provider error' }; }
}

function b64(buf) {
  let s = '';
  for (const x of new Uint8Array(buf)) s += String.fromCharCode(x);
  return btoa(s);
}

/** Twilio's X-Twilio-Signature: base64 HMAC-SHA1 over the URL plus every POST field, sorted by name. */
export async function twilioSignature(authToken, url, params) {
  const keys = Object.keys(params || {}).sort();
  let data = String(url);
  for (const k of keys) data += k + String(params[k]);
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(String(authToken)), { name: 'HMAC', hash: 'SHA-1' }, false, ['sign']);
  return b64(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}

/** True only when the signature matches. No auth token configured means false. */
export async function verifyTwilioSignature(env, url, params, signature) {
  const token = String((env && env.TWILIO_AUTH_TOKEN) || '');
  if (!token || !signature) return false;
  const want = await twilioSignature(token, url, params);
  const got = String(signature);
  if (want.length !== got.length) return false;
  let diff = 0;
  for (let i = 0; i < want.length; i++) diff |= want.charCodeAt(i) ^ got.charCodeAt(i);
  return diff === 0;
}
