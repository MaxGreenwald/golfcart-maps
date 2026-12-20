// Sticker Mule hookup for partner sticker orders. OFF by default.
// It turns on only when all three are set on the partner Worker:
//   STICKERMULE_ORDERS = "on"                  (var)
//   STICKERMULE_API_URL                        (var: the order endpoint from Sticker Mule's API docs)
//   wrangler secret put STICKERMULE_API_KEY    (secret; never in [vars], never logged)
// Until then, "Send to printer" in the super admin only marks the order as placed by hand.
// Even when on, nothing is sent until a super admin approves the order and presses Send to printer.
// The request body below is a draft: confirm field names against Sticker Mule's API docs and run it
// against their test mode before turning the flag on. No call is made from tests or local dev.

/** { on, reason }. reason says what is missing, never the key itself. */
export function stickerMuleState(env) {
  const e = env || {};
  if (String(e.STICKERMULE_ORDERS || '').toLowerCase() !== 'on') return { on: false, reason: 'flag_off' };
  if (!e.STICKERMULE_API_KEY) return { on: false, reason: 'no_api_key' };
  let url;
  try { url = new URL(String(e.STICKERMULE_API_URL || '')); } catch { return { on: false, reason: 'no_api_url' }; }
  if (url.protocol !== 'https:') return { on: false, reason: 'no_api_url' };
  return { on: true, reason: '' };
}

export const STATE_TEXT = {
  flag_off: 'Sticker Mule is off (STICKERMULE_ORDERS is not on). Orders are placed by hand.',
  no_api_key: 'Sticker Mule is off: no STICKERMULE_API_KEY secret yet. Orders are placed by hand.',
  no_api_url: 'Sticker Mule is off: STICKERMULE_API_URL is not set. Orders are placed by hand.',
  '': 'Sticker Mule is on. Send to printer places the order with Sticker Mule.',
};

const INCHES = { '2x2': 2, '3x3': 3, '4x4': 4 };

/** The order body we would send. order: an orderRow from lib/partner_stickers.js. */
export function stickerMulePayload(order, { artworkBase } = {}) {
  const o = order || {};
  const inches = INCHES[o.size] || 3;
  return {
    reference: o.id,
    product: o.product === 'reflective' ? 'reflective-stickers' : 'rounded-corner-stickers',
    width_in: inches,
    height_in: inches,
    items: (o.items || []).map((it, i) => ({
      name: it.label,
      quantity: o.copies,
      artwork_url: artworkBase ? String(artworkBase).replace(/\/$/, '') + '/' + encodeURIComponent(o.id) + '/' + i + '.svg' : '',
      qr_url: it.url,
    })),
    ship_to: { name: o.ship_name, address: o.ship_address, phone: o.ship_phone || '' },
  };
}

/**
 * Place the order. Returns { status: 'off', reason } without any network call when the flag is off,
 * { status: 'sent', ref } on success, or { status: 'failed', error } (the order stays approved).
 */
export async function sendStickerMuleOrder(env, order, fetchImpl, opts = {}) {
  const st = stickerMuleState(env);
  if (!st.on) return { status: 'off', reason: st.reason };
  const f = fetchImpl || globalThis.fetch;
  let res;
  try {
    res = await f(String(env.STICKERMULE_API_URL), {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: 'Bearer ' + env.STICKERMULE_API_KEY, 'idempotency-key': String(order.id) },
      body: JSON.stringify(stickerMulePayload(order, opts)),
    });
  } catch {
    return { status: 'failed', error: 'Could not reach Sticker Mule' };
  }
  let j = {};
  try { j = await res.json(); } catch { j = {}; }
  if (!res.ok) return { status: 'failed', error: 'Sticker Mule said ' + res.status };
  const ref = String(j.id || j.order_id || j.reference || '').slice(0, 120);
  return { status: 'sent', ref };
}
