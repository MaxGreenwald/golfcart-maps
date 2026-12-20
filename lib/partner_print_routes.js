// Partner Worker routes for sticker orders and printables, kept out of workers/partner/src/index.js
// so that file only needs one call. Returns a Response, or null when the path is not ours.
//   GET  /shop/stickers              catalog, effective markup, printable QR links and carts, this shop's orders
//   POST /shop/stickers              request an order (owner or super admin; staff cannot spend)
//   GET  /admin/sticker-orders       every order (super admin), plus the Sticker Mule flag state
//   POST /admin/sticker-orders/<id>  move an order: approved, sent_to_printer, shipped, cancelled (super admin)
//   GET  /shop/printables            shop brand, QR choices and the town's cart rules for rack cards and placards
import price from '../public/stickerprice.js';
import { stickerMuleState, sendStickerMuleOrder, STATE_TEXT } from './stickermule.js';
import { printRules } from './partner_printables.js';
import { qrShortUrl } from './partner_qr.js';

const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/**
 * ctx: { req, env, u, sess, isSuper, access, deny, doFetch, send, readBody, site, dataOrigin }
 * site: the trusted public origin for printed links; dataOrigin: where /data/*.json is read from.
 */
export async function printRoutes(ctx) {
  const { req, env, u, sess, isSuper, access, deny, doFetch, send, readBody, site, dataOrigin } = ctx;
  const p = u.pathname;
  const markup = price.markupPct(env.STICKER_MARKUP_PCT);
  const roleOf = a => (isSuper ? 'super' : (((a.owned || []).find(s => s.id === a.shopId) || {}).role || 'owner'));

  if (p === '/shop/stickers' && req.method === 'GET') {
    const a = await access(null);
    if (!a.shopId) return deny(a);
    const r = await doFetch('/stickers/shop/' + a.shopId + '?site=' + encodeURIComponent(site) + '&origin=' + encodeURIComponent(site));
    const j = await r.json();
    if (!r.ok) return J(j, r.status);
    return J({ ...j, role: roleOf(a), catalog: price.catalog(markup) });
  }
  if (p === '/shop/stickers' && req.method === 'POST') {
    const body = await readBody();
    const a = await access(body);
    if (!a.shopId) return deny(a);
    const role = roleOf(a);
    if (role !== 'owner' && role !== 'super') return J({ error: 'Only the shop owner can order stickers.' }, 403);
    const r = await send('/stickers/shop/' + a.shopId, 'POST', { ...body, actor: sess.email, site, origin: site, markup_pct: markup });
    const j = await r.json();
    if (r.ok) console.log(JSON.stringify({ audit: 'sticker_order', shop_id: a.shopId, order: j.order && j.order.id, total_cents: j.order && j.order.total_cents }));
    return J(j, r.status);
  }

  if (p === '/admin/sticker-orders' && req.method === 'GET') {
    if (!isSuper) return J({ error: 'forbidden' }, 403);
    const st = stickerMuleState(env);
    const r = await doFetch('/stickers/all' + u.search);
    const j = await r.json();
    return J({ ...j, printer: { stickermule: st.on, reason: st.reason, text: STATE_TEXT[st.reason] }, markup_pct: markup }, r.status);
  }
  const am = /^\/admin\/sticker-orders\/([A-Za-z0-9_]{4,40})$/.exec(p);
  if (am && req.method === 'POST') {
    if (!isSuper) return J({ error: 'forbidden' }, 403);
    const body = await readBody();
    const status = String(body.status || '');
    const move = { status, actor: sess.email };
    if (body.tracking !== undefined) move.tracking = body.tracking;
    if (status === 'sent_to_printer') {
      const cur = await doFetch('/stickers/order/' + am[1]);
      const cj = await cur.json();
      if (!cur.ok) return J(cj, cur.status);
      if (cj.order.status !== 'approved') return J({ error: 'Approve the order first' }, 409);
      const sent = await sendStickerMuleOrder(env, cj.order, null, { artworkBase: '' });
      if (sent.status === 'failed') return J({ error: sent.error + '. The order is still approved.' }, 502);
      move.printer = sent.status === 'sent' ? 'stickermule' : 'manual';
      move.printer_ref = sent.ref || '';
    }
    const r = await send('/stickers/order/' + am[1] + '/status', 'POST', move);
    const j = await r.json();
    if (r.ok) console.log(JSON.stringify({ audit: 'sticker_status', email: sess.email, order: am[1], status }));
    return J(j, r.status);
  }

  if (p === '/shop/printables' && req.method === 'GET') {
    const a = await access(null);
    if (!a.shopId) return deny(a);
    const bundle = await (await doFetch('/shops/' + a.shopId + '/bundle')).json();
    const shop = bundle.shop || {};
    const get = async path => { try { const r = await fetch(dataOrigin + path); return r.ok ? await r.json() : null; } catch { return null; } };
    const [regs, rules] = await Promise.all([get('/data/regions.json'), get('/data/rules.json')]);
    const region = Array.isArray(regs) ? regs.find(x => x.id === shop.region_id) : null;
    const veh = shop.vehicle === 'lsv' ? 'lsv' : 'golf_cart';
    const qr = await doFetch('/qr/shop/' + a.shopId);
    const qj = qr.ok ? await qr.json() : { links: [] };
    const targets = (qj.links || []).filter(l => !l.disabled).map(l => ({ kind: 'qr', ref: l.code, label: l.label || 'QR code', url: qrShortUrl(site, l.code) }));
    if (shop.slug) targets.push({ kind: 'page', ref: shop.slug, label: 'Your shop page', url: site + '/p/' + encodeURIComponent(shop.slug) });
    return J({
      shop: { id: shop.id, name: shop.name || '', slug: shop.slug || '', color: shop.color || '', logo_url: shop.logo_url || '', vehicle: veh, phone: (shop.rental || bundle.rental || {}).phone || '' },
      region: region ? { id: region.id, name: region.name, short: region.short || region.name, state: region.state } : null,
      rules: printRules({ rules, region, vehicle: veh }),
      targets,
    });
  }
  return null;
}
