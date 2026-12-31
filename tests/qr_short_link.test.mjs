// golfcartmap.com/q/<code> on Pages (functions/q/[code].js), the proxy's popup cache header, and
// public/qrpopup.js (the map popup): 302 only, falls back to home, text-only rendering, one card.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { onRequest } from '../functions/q/[code].js';
import { onRequest as proxy } from '../functions/api/partner/[[path]].js';

const require = createRequire(import.meta.url);
const QP = require('../public/qrpopup.js');

async function withFetch(handler, run) {
  const orig = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (url, init = {}) => { calls.push({ url: String(url), init }); return handler(String(url), init); };
  try { return await run(calls); } finally { globalThis.fetch = orig; }
}
const ctx = (url, code, method = 'GET') => ({ request: new Request(url, { method }), env: {}, params: { code } });

test('the Pages function forwards the scan and passes the 302 back (never 301)', async () => {
  await withFetch(async () => new Response(null, { status: 302, headers: { location: 'https://golfcartmap.com/map/myrtlebeach?shop=x&src=qr&qr=abcd2345', 'x-gcm-qr': 'default' } }), async calls => {
    const r = await onRequest(ctx('https://golfcartmap.com/q/AbCd2345', 'AbCd2345'));
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://golfcartmap.com/map/myrtlebeach?shop=x&src=qr&qr=abcd2345');
    assert.match(r.headers.get('cache-control'), /no-store/);
    assert.equal(calls[0].url, 'https://gcm-partner.maxgreenwald-assistant.workers.dev/q/abcd2345');
    assert.equal(calls[0].init.redirect, 'manual');
    assert.equal(new Headers(calls[0].init.headers).get('x-partner-origin'), 'https://golfcartmap.com');
  });
  // a 301 from upstream is still sent on as a 302
  await withFetch(async () => new Response(null, { status: 301, headers: { location: 'https://example.com/' } }), async () => {
    const r = await onRequest(ctx('https://golfcartmap.com/q/abcd2345', 'abcd2345'));
    assert.equal(r.status, 302);
  });
});

test('previews use the preview Worker', async () => {
  await withFetch(async () => new Response(null, { status: 302, headers: { location: 'https://x.golfcart-maps.pages.dev/' } }), async calls => {
    await onRequest(ctx('https://feat-x.golfcart-maps.pages.dev/q/abcd2345', 'abcd2345'));
    assert.match(calls[0].url, /^https:\/\/gcm-partner-preview\./);
  });
});

test('Worker down, odd answers, bad codes and POSTs all land on the home page', async () => {
  await withFetch(async () => { throw new Error('down'); }, async () => {
    const r = await onRequest(ctx('https://golfcartmap.com/q/abcd2345', 'abcd2345'));
    assert.equal(r.status, 302);
    assert.equal(r.headers.get('location'), 'https://golfcartmap.com/');
  });
  await withFetch(async () => new Response('{}', { status: 200 }), async () => {
    assert.equal((await onRequest(ctx('https://golfcartmap.com/q/abcd2345', 'abcd2345'))).headers.get('location'), 'https://golfcartmap.com/');
  });
  await withFetch(async () => { throw new Error('should not be called'); }, async calls => {
    for (const bad of ['../x', 'a b', '', 'x'.repeat(40)]) {
      assert.equal((await onRequest(ctx('https://golfcartmap.com/q/x', bad))).headers.get('location'), 'https://golfcartmap.com/');
    }
    assert.equal((await onRequest(ctx('https://golfcartmap.com/q/abcd2345', 'abcd2345', 'POST'))).status, 302);
    assert.equal(calls.length, 0);
  });
});

test('the partner proxy keeps the popup cache header and stays no-store elsewhere', async () => {
  await withFetch(async () => new Response('{}', { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'public, max-age=300' } }), async () => {
    const pop = await proxy({ request: new Request('https://golfcartmap.com/api/partner/public/beach/popup'), env: {}, params: { path: ['public', 'beach', 'popup'] } });
    assert.equal(pop.headers.get('cache-control'), 'public, max-age=300');
    assert.equal(pop.headers.get('access-control-allow-origin'), '*');
    const teaser = await proxy({ request: new Request('https://golfcartmap.com/api/partner/public/beach'), env: {}, params: { path: ['public', 'beach'] } });
    assert.equal(teaser.headers.get('cache-control'), 'no-store');
    const shop = await proxy({ request: new Request('https://golfcartmap.com/api/partner/shop/qr'), env: {}, params: { path: ['shop', 'qr'] } });
    assert.equal(shop.headers.get('cache-control'), 'no-store');
  });
});

// A tiny DOM for qrpopup.build/run (textContent only, so no HTML parser is needed).
function fakeDoc() {
  const mk = tag => {
    const el = {
      tagName: tag.toUpperCase(), children: [], style: { setProperty(k, v) { this[k] = v; } }, attrs: {}, listeners: {},
      textContent: '', hidden: false, className: '', id: '',
      setAttribute(k, v) { this.attrs[k] = v; }, appendChild(c) { this.children.push(c); c.parent = this; return c; },
      append(...cs) { cs.forEach(c => this.appendChild(c)); }, addEventListener(k, f) { (this.listeners[k] ||= []).push(f); },
      removeEventListener(k, f) { this.listeners[k] = (this.listeners[k] || []).filter(x => x !== f); },
      async fire(k, ev) { for (const f of this.listeners[k] || []) await f(ev); },
      remove() { if (this.parent) this.parent.children = this.parent.children.filter(x => x !== this); this.parent = null; },
      get parentNode() { return this.parent || null; },
      querySelector(sel) { return all(this).find(e => (sel === 'input' && e.tagName === 'INPUT') || (sel.startsWith('.') && e.className.split(' ').includes(sel.slice(1)))) || null; },
      focus() {},
    };
    return el;
  };
  const all = el => el.children.flatMap(c => [c, ...all(c)]);
  const classes = new Set();
  const dl = {};
  const doc = { addEventListener(k, f) { (dl[k] ||= []).push(f); }, removeEventListener(k, f) { dl[k] = (dl[k] || []).filter(x => x !== f); },
    key(k, extra = {}) { const ev = { key: k, prevented: false, stopped: false, preventDefault() { this.prevented = true; }, stopPropagation() { this.stopped = true; }, ...extra }; for (const f of dl[k === 'Escape' || k === 'Tab' ? 'keydown' : 'keydown'] || []) f(ev); return ev; },
    documentElement: { classList: { add: c => classes.add(c), remove: c => classes.delete(c), contains: c => classes.has(c) } }, classes, body: mk('body'), head: mk('head'), createElement: mk, getElementById: id => all(doc.head).concat(all(doc.body)).find(e => e.id === id) || null };
  doc.text = el => [el.textContent, ...el.children.map(c => doc.text(c))].join(' ');
  doc.all = all;
  return doc;
}
const memStore = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m }; };
const CFG = { shop: { slug: 'beach-golf-cart-rentals', name: 'Beach Golf Cart Rentals & Sales', logo_url: 'https://img.example.com/logo.png', color: '#0b6e86' }, popup: { headline: 'Hi <b>there</b>', message: 'Stay safe', code_mode: 'ask' } };

test('popup builds with text only, an https logo, and a code box when asked', () => {
  const d = fakeDoc();
  const el = QP.build(d, CFG, null, true);
  const text = d.text(el);
  assert.match(text, /Golf Cart Maps, brought to you by Beach Golf Cart Rentals & Sales/);
  assert.match(text, /Hi <b>there<\/b>/, 'markup stays text');
  assert.ok(d.all(el).some(e => e.tagName === 'INPUT'));
  assert.equal(d.all(el).find(e => e.tagName === 'IMG').src, 'https://img.example.com/logo.png');
  assert.ok(!text.includes('\u2014'));
  for (const bad of ['javascript:alert(1)', 'http://img.example.com/x.png', 'data:image/png;base64,AAAA', 'https://u:p@x.com/a.png']) assert.equal(QP.safeImg(bad), '', bad);
  assert.equal(QP.safeImg('/api/partner/media/' + 'a'.repeat(32)), '/api/partner/media/' + 'a'.repeat(32));
  const off = QP.build(fakeDoc(), { ...CFG, popup: { code_mode: 'off' } }, null, true);
  assert.ok(!fakeDoc().all(off).some(e => e.tagName === 'INPUT'));
});

const P = q => new URLSearchParams(q);
const SCAN = 'shop=beach-golf-cart-rentals&qr=abcd2345';
const isLocked = d => d.classes.has(QP.LOCK_CLASS) && !!d.getElementById('qrLockBack');
const popup = d => d.getElementById('qrPopup');

test('run: needs ?shop and ?qr; off mode is a dismissible card once per session; marks the shopcard key', async () => {
  const d = fakeDoc(), ss = memStore();
  const fetched = [];
  const off = { ...CFG, popup: { ...CFG.popup, code_mode: 'off' } };
  const o = { doc: d, ss, fetchJSON: async u => { fetched.push(u); return off; }, onCode: async () => true, onLocate() {} };
  assert.equal(await QP.run({ ...o, params: P('shop=beach-golf-cart-rentals') }), null);
  assert.equal(fetched.length, 0);
  assert.equal(await QP.run({ ...o, params: P(SCAN) }), 'shown');
  assert.equal(fetched[0], '/api/partner/public/beach-golf-cart-rentals/popup');
  assert.equal(ss.getItem('gcm-shopcard:beach-golf-cart-rentals'), '1');
  assert.ok(!isLocked(d), 'off mode never locks the map');
  const el = popup(d);
  assert.ok(d.all(el).some(e => e.className.includes('qrClose')), 'off mode has Start exploring');
  d.key('Escape');
  assert.equal(popup(d), null, 'Escape closes the off-mode card');
  assert.equal(await QP.run({ ...o, params: P(SCAN) }), null, 'once per session');
  // a config for another shop is ignored
  assert.equal(await QP.run({ ...o, ss: memStore(), fetchJSON: async () => ({ ...off, shop: { ...CFG.shop, slug: 'other' } }), params: P(SCAN) }), null);
  for (const bad of ['<x>', '../a', '']) assert.equal(QP.cleanSlug(bad), '');
});

test('code required: the map locks, the popup has no way out, a wrong code keeps it locked, the right code unlocks', async () => {
  const d = fakeDoc(), ss = memStore(), ls = memStore();
  const codes = [];
  const o = {
    doc: d, ss, ls, params: P(SCAN), fetchJSON: async () => CFG,
    postJSON: async () => ({ ok: false }),
    onCode: async (slug, code) => { codes.push(code); if (code !== 'DESKCODE') return false; ls.setItem('gcm_partner_grant:' + slug, 'a'.repeat(48)); return true; },
    onLocate() {},
  };
  assert.equal(await QP.run(o), 'locked');
  assert.ok(d.classes.has(QP.LOCK_CLASS), 'blur class');
  assert.ok(d.getElementById('qrLockBack'), 'shield: ' + d.body.children.map(c => c.id).join(','));
  const el = popup(d);
  assert.ok(d.all(el).some(e => e.tagName === 'INPUT'));
  assert.ok(!d.all(el).some(e => e.className.includes('qrClose') || e.className.includes('qrLocate')), 'no close or locate while locked');
  assert.match(d.text(el), /Enter your rental code to unlock the map/);
  const esc = d.key('Escape');
  assert.ok(esc.prevented && esc.stopped);
  assert.ok(popup(d) && isLocked(d), 'Escape does not close a locked popup');
  // wrong code
  const form = d.all(el).find(e => e.tagName === 'FORM');
  el._input.value = 'wrong1';
  await form.fire('submit', { preventDefault() {} });
  assert.deepEqual(codes, ['WRONG1']);
  assert.ok(isLocked(d) && popup(d), 'wrong code keeps it locked');
  const note = d.all(el).find(e => e.className.startsWith('qrNote'));
  assert.equal(note.textContent, 'That code did not work. Check it with the shop.');
  // right code
  el._input.value = 'desk-code';
  await form.fire('submit', { preventDefault() {} });
  assert.ok(!isLocked(d), 'right code unlocks the map');
  assert.ok(d.all(el).some(e => e.className.includes('qrClose')), 'after unlock, Start exploring appears');
  assert.equal(ls.getItem('gcm_partner_grant:beach-golf-cart-rentals'), 'a'.repeat(48));
});

test('code required: a saved unlock on this device skips the lock while its code still works, and locks again once it does not', async () => {
  const ls = memStore();
  ls.setItem('gcm_partner_grant:beach-golf-cart-rentals', 'b'.repeat(48));
  const sent = [];
  const base = { ss: memStore(), ls, params: P(SCAN), fetchJSON: async () => CFG, onCode: async () => true, onLocate() {} };
  const d1 = fakeDoc();
  assert.equal(await QP.run({ ...base, doc: d1, postJSON: async (u, b) => { sent.push([u, b]); return { ok: true }; } }), 'unlocked');
  assert.deepEqual(sent, [['/api/partner/public/beach-golf-cart-rentals/qr-grant-ok', { grant: 'b'.repeat(48) }]]);
  assert.ok(!isLocked(d1) && !popup(d1));
  // new browser session, same device: still unlocked
  const d2 = fakeDoc();
  assert.equal(await QP.run({ ...base, doc: d2, ss: memStore(), postJSON: async () => ({ ok: true }) }), 'unlocked');
  // the shop turned the code off: locked again, and the dead grant is dropped
  const d3 = fakeDoc();
  assert.equal(await QP.run({ ...base, doc: d3, ss: memStore(), postJSON: async () => ({ ok: false }) }), 'locked');
  assert.ok(isLocked(d3));
  assert.equal(ls.getItem('gcm_partner_grant:beach-golf-cart-rentals'), null);
});

test('auto mode: waits for the map overlay, unlocks when the link code worked, locks when it did not', async () => {
  const auto = { ...CFG, popup: { code_mode: 'auto' } };
  const ls = memStore();
  const d = fakeDoc();
  let checked = 0;
  const overlayDone = Promise.resolve().then(() => ls.setItem('gcm_partner_grant:beach-golf-cart-rentals', 'c'.repeat(48)));
  const r = await QP.run({ doc: d, ss: memStore(), ls, params: P(SCAN), overlayDone, fetchJSON: async () => auto, postJSON: async () => { checked++; return { ok: true }; }, onCode: async () => true });
  assert.equal(r, 'unlocked');
  assert.equal(checked, 1);
  assert.ok(!isLocked(d) && !popup(d));
  const d2 = fakeDoc();
  const r2 = await QP.run({ doc: d2, ss: memStore(), ls: memStore(), params: P(SCAN), overlayDone: Promise.resolve(false), fetchJSON: async () => auto, postJSON: async () => ({ ok: false }), onCode: async () => true });
  assert.equal(r2, 'locked', 'auto without a working code falls back to the locked code box');
});

// After #155 (public/shopcard.js) lands next to this, a QR scan must show one card, not two:
// qrpopup.js marks the slug in the shop card's own session key before app.js runs the shop card.
test('one card per scan: qrpopup loads before shopcard and app, and shares its session key', async () => {
  const fs = await import('node:fs');
  const html = fs.readFileSync(new URL('../public/index.html', import.meta.url), 'utf8');
  const at = name => html.indexOf('<script src="' + name + '"></script>');
  assert.ok(at('qrpopup.js') >= 0 && at('qrpopup.js') < at('app.js'), 'qrpopup.js loads before app.js');
  const cardPath = new URL('../public/shopcard.js', import.meta.url);
  if (!fs.existsSync(cardPath)) return;
  assert.ok(at('shopcard.js') < 0 || at('qrpopup.js') < at('shopcard.js'), 'qrpopup.js loads before shopcard.js');
  assert.equal(require('../public/shopcard.js').KEY, QP.SHOPCARD_KEY);
});
