import { json, tokenFor, activeSubForEmail, checkoutPlan } from '../../lib/pay.js';
// NOTE abuse risk: anyone who knows a subscriber's email can unlock this layer. Acceptable for a low-price
// subscription on public data; replace with an emailed magic link before relying on it.
export async function onRequestPost({ request, env }) {
  let body = {}; try { body = await request.json(); } catch (_) {}
  const email = String((body && body.email) || '').trim().toLowerCase();
  const plan = checkoutPlan(body);
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return json({ error: 'bad email' }, 400);
  try { const t = await tokenFor(env, await activeSubForEmail(env, email, plan)); return t ? json(t) : json({ error: 'none' }, 404); }
  catch (e) { return json({ error: e.message }, 500); }
}
