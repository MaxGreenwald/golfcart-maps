import { stripe, json, checkoutPlan, priceFromLookup, priceIdFor, MAP_LOOKUP, CHARGER_LOOKUP } from '../../lib/pay.js';
export async function onRequestPost({ request, env }) {
  try {
    let body = {};
    try { body = await request.json(); } catch (_) { body = {}; }
    const plan = checkoutPlan(body);
    const o = new URL(request.url).origin;
    let lookupId = '';
    if (plan === 'map') {
      try { lookupId = priceFromLookup(await stripe(env, 'prices', { 'lookup_keys[]': MAP_LOOKUP, active: 'true' }, 'GET')); } catch (_) { lookupId = ''; }
    } else {
      lookupId = priceFromLookup(await stripe(env, 'prices', { 'lookup_keys[]': CHARGER_LOOKUP, active: 'true' }, 'GET'));
    }
    const price = priceIdFor(env, plan, lookupId);
    if (!price) return json({ error: 'no price' }, 500);
    const success = o + '/map?paid={CHECKOUT_SESSION_ID}' + (plan === 'map' ? '&plan=map' : '');
    const s = await stripe(env, 'checkout/sessions', {
      mode: 'subscription', 'managed_payments[enabled]': 'false',
      'line_items[0][price]': price, 'line_items[0][quantity]': 1,
      success_url: success, cancel_url: o + '/map?paid=cancel', allow_promotion_codes: 'true',
      'subscription_data[metadata][plan]': plan,
    });
    return json({ url: s.url });
  } catch (e) { return json({ error: e.message }, 500); }
}
