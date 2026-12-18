// Shared helpers for Stripe subscriptions (Cloudflare Pages Functions).
// Charger layer ($10/yr) and Golf Cart Map Unlimited ($1/month) stay separate plans.
const API = 'https://api.stripe.com/v1/';
export const MAP_LOOKUP = 'map_unlimited_monthly';
export const MAP_PRICE_ID = 'price_1UnpcJRpJkhV2xqpwcwUlKyz';
export const MAP_PRODUCT_ID = 'prod_VpUbIXcCkPF1Kc';
export const CHARGER_LOOKUP = 'charger_map_yearly';
export async function stripe(env, path, params, method) {
  const opt = { method: method || (params ? 'POST' : 'GET'), headers: { Authorization: 'Bearer ' + env.STRIPE_SECRET_KEY } };
  let url = API + path;
  if (params) {
    const b = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) {
      if (v == null) continue;
      if (Array.isArray(v)) { for (const x of v) if (x != null) b.append(k, x); }
      else b.append(k, v);
    }
    if (opt.method === 'GET') url += (url.includes('?') ? '&' : '?') + b;
    else { opt.body = b; opt.headers['Content-Type'] = 'application/x-www-form-urlencoded'; }
  }
  const r = await fetch(url, opt); const j = await r.json(); if (!r.ok) throw new Error((j.error && j.error.message) || ('stripe ' + r.status)); return j;
}
export const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const b64u = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const ub64 = s => atob(s.replace(/-/g, '+').replace(/_/g, '/'));
async function key(env) { return crypto.subtle.importKey('raw', new TextEncoder().encode(env.UNLOCK_SIGNING_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']); }
async function sig(env, body) { return b64u(await crypto.subtle.sign('HMAC', await key(env), new TextEncoder().encode(body))); }
export async function sign(env, payload) { const body = b64u(new TextEncoder().encode(JSON.stringify(payload))); return body + '.' + await sig(env, body); }
export async function check(env, token) {
  if (!token || !token.includes('.')) return null; const [body, s] = token.split('.');
  if (s !== await sig(env, body)) return null; let p; try { p = JSON.parse(ub64(body)); } catch (_) { return null; }
  if (!p.exp || p.exp * 1000 < Date.now()) return null; return p;
}
export function checkoutPlan(body) { return body && body.plan === 'map' ? 'map' : 'charger'; }
export function priceFromLookup(list) { const row = list && list.data && list.data[0]; return (row && row.id) || ''; }
// Map price: lookup result, then STRIPE_MAP_PRICE_ID, then the live price. STRIPE_PRICE_ID is the charger price and is never used here.
export function priceIdFor(env, plan, lookupId) {
  if (plan === 'map') return lookupId || (env && env.STRIPE_MAP_PRICE_ID) || MAP_PRICE_ID;
  return (env && env.STRIPE_PRICE_ID) || lookupId || '';
}
function priceBits(sub) {
  const item = sub && sub.items && sub.items.data && sub.items.data[0];
  const price = item && item.price;
  if (!price) return { id: '', lookup: '', product: '' };
  if (typeof price === 'string') return { id: price, lookup: '', product: '' };
  const product = price.product;
  return { id: price.id || '', lookup: price.lookup_key || '', product: typeof product === 'string' ? product : (product && product.id) || '' };
}
export function planOfSub(sub, env) {
  const meta = sub && sub.metadata && sub.metadata.plan;
  if (meta === 'map' || meta === 'charger') return meta;
  const p = priceBits(sub);
  const mapPrice = new Set([MAP_PRICE_ID, env && env.STRIPE_MAP_PRICE_ID].filter(Boolean));
  if (p.lookup === MAP_LOOKUP || mapPrice.has(p.id) || p.product === MAP_PRODUCT_ID) return 'map';
  return 'charger';
}
const ACTIVE = ['active', 'trialing'];
export const periodEnd = sub => sub.current_period_end || (sub.items && sub.items.data[0] && sub.items.data[0].current_period_end) || Math.floor(Date.now() / 1000) + 86400;
// Token lasts until the paid period ends; client re-checks /api/refresh weekly so a cancel is noticed.
export async function tokenFor(env, sub) {
  if (!sub || !ACTIVE.includes(sub.status)) return null;
  const exp = periodEnd(sub), plan = planOfSub(sub, env);
  return { token: await sign(env, { sub: sub.id, exp, plan }), exp, plan };
}
export async function activeSubForEmail(env, email, plan) {
  const want = plan === 'map' ? 'map' : 'charger';
  const cs = await stripe(env, 'customers', { email, limit: 10 }, 'GET');
  for (const c of cs.data || []) {
    const ss = await stripe(env, 'subscriptions', { customer: c.id, status: 'all', limit: 10, 'expand[]': 'data.items.data.price' }, 'GET');
    const s = (ss.data || []).find(x => ACTIVE.includes(x.status) && planOfSub(x, env) === want);
    if (s) return s;
  }
  return null;
}
