// Cart home page: what a renter sees after scanning the sticker on a fleet cart (a cart code).
// Shop name and logo, tap-to-call, the booked return time, "Report a problem", battery and charging
// tips (the shop's own, or a short default), the town's cart rules from the same road rule the map
// uses, a "I've read the local cart rules" sign-off, the shop's spots and deals, and Open the map.
// Pure helpers are shared with the partner Worker (rules text and version) and node tests.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.GCMCartPage = api;
})(typeof self !== 'undefined' ? self : this, function () {
  const NAME_MAX = 60;
  const DEFAULT_CHARGING = [
    'Plug in with the shop\u2019s charger whenever you park for a while.',
    'Hills, extra riders, lights and speakers drain the battery faster.',
    'Head back when the gauge hits about a quarter, or call the shop.',
  ];
  const DISCLAIMER = 'Posted signs always take precedence. This is not legal advice.';
  const RECORD_NOTE = 'This saves a record for the shop that you saw these rules on this cart. It is a record, not legal advice or a contract.';

  function esc(s) {
    return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  /**
   * The town's cart rules as short lines, from the resolved road rule (roadrule.ruleFor) or null
   * when the town has no rule on file. Same wording as the booking welcome email
   * (lib/partner_bookings.js rulesLines); tests/cartpage.test.mjs keeps the two in step.
   */
  function rulesLines({ rule, vehicle, shopRules } = {}) {
    const out = [];
    const R = rule || {};
    const who = vehicle === 'lsv' ? 'Street-legal LSVs' : 'Golf carts';
    if (!rule) out.push('Stay on the green roads on the map. They are the legal ones for your cart.');
    else if (R.not_street_legal) out.push('Plain golf carts are not allowed on public roads here. Stay on cart paths.');
    else if (+R.max_posted > 0) out.push(who + ' may drive on roads posted ' + (+R.max_posted) + ' mph or less. The green roads on the map are the legal ones.');
    if (R.designated_only) out.push('Only designated cart routes and cart paths are allowed.');
    if (R.daylight_only) out.push('Drive in daylight only.');
    const own = String(shopRules || '').trim();
    if (own) out.push('From the shop: ' + own);
    out.push(DISCLAIMER);
    return out;
  }

  /** Short, stable id for the exact rules text shown ("r-" + FNV-1a of the lines). */
  function rulesVersion(lines) {
    let h = 0x811c9dc5;
    const s = (lines || []).join('\n');
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
    return 'r-' + h.toString(16).padStart(8, '0');
  }

  /** The shop's charging tips (one per line) or the defaults. */
  function chargingTips(shop) {
    const own = String((shop && shop.rental && shop.rental.charging) || '').trim();
    if (!own) return DEFAULT_CHARGING.slice();
    return own.split(/(?<=[.!?])\s+(?=[A-Z0-9])/).map(s => s.trim()).filter(Boolean).slice(0, 8);
  }

  function telHref(phone) {
    const t = String(phone || '').trim();
    const digits = t.replace(/\D/g, '');
    if (digits.length < 7) return '';
    return 'tel:' + (t.startsWith('+') ? '+' : '') + digits;
  }

  /** "4:30 PM" style return time in the booking's zone; '' when no booking. */
  function returnLabel(booking) {
    if (!booking || !Number.isFinite(+booking.return_at)) return '';
    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: booking.tz || undefined, weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(+booking.return_at * 1000));
    } catch (e) { return ''; }
  }

  /** Show the cart page for a fresh sticker scan of a cart code, unless the link asks for the map. */
  function shouldShow({ cart, codeParam, params } = {}) {
    if (!cart || !codeParam) return false;
    const p = params && typeof params.get === 'function' ? params : null;
    return !(p && (p.get('map') === '1' || p.get('back') === '1'));
  }

  function signedKey(slug, code, version) { return 'gcm_rules_signed:' + String(slug).toLowerCase() + ':' + String(code).toUpperCase() + ':' + version; }
  function cleanName(v) { return String(v || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX); }

  /** Spots and deals the shop pinned: places (note) and partner offers (offer and coupon). */
  function spots(data) {
    const out = [];
    for (const a of (data && data.affiliates) || []) out.push({ kind: 'deal', id: a.id, name: a.name, note: a.offer || '', coupon: a.coupon || '' });
    for (const p of (data && data.places) || []) out.push({ kind: 'spot', id: p.id, name: p.name, note: p.note || '', coupon: '' });
    return out;
  }

  /** The page body (no wiring). data: unlock answer; extra: { lines, version, signed, phoneText }. */
  function html(data, extra) {
    const shop = (data && data.shop) || {};
    const r = shop.rental || {};
    const phone = r.phone || shop.phone || '';
    const tel = telHref(phone);
    const ret = returnLabel(data && data.booking);
    const lines = (extra && extra.lines) || rulesLines({});
    const signed = !!(extra && extra.signed);
    const zones = ((data && data.offlimits) || []).slice(0, 6);
    const sp = spots(data).slice(0, 8);
    return '<div class="dock-scroll cartpage" id="cartPage">' +
      '<div class="yay cp-hero"><p class="yay-kicker">Cart ' + esc(data.cart) + '</p>' +
        '<p>' + esc(shop.name || 'Your rental shop') + ' put this sticker here. Everything for this cart is on this page.</p></div>' +
      (ret ? '<section class="rental cp-return" id="cpReturn"><h2 class="sec">Return time</h2><p class="cp-big">' + esc(ret) + '</p>' + (r.return_spot ? '<p class="fine">' + esc(r.return_spot) + '</p>' : '') + '</section>' : '') +
      '<p><button class="start cp-map" id="cpMap" type="button">Open the map</button></p>' +
      (tel ? '<p><a class="cp-call" id="cpCall" href="' + esc(tel) + '">\u{1F4DE} Call ' + esc(shop.name || 'the shop') + ' <span translate="no">' + esc((extra && extra.phoneText) || phone) + '</span></a></p>' : '') +
      '<div id="cpReport"></div>' +
      '<section class="rental cp-rules" id="cpRules"><h2 class="sec">Local cart rules</h2><ul>' + lines.map(l => '<li>' + esc(l) + '</li>').join('') + '</ul>' +
        (signed
          ? '<p class="msg" id="cpSigned" role="status">\u2705 Thanks. The shop has a record that you read these rules.</p>'
          : '<form id="cpSign" class="cp-sign" novalidate><label class="rp-l" for="cpName">Your name or initials (optional)</label>' +
            '<input id="cpName" maxlength="' + NAME_MAX + '" autocomplete="name" placeholder="For example: J.S.">' +
            '<button class="start" id="cpSignBtn" type="submit">I\u2019ve read the local cart rules</button>' +
            '<p class="fine">' + esc(RECORD_NOTE) + '</p><p class="msg" id="cpSignMsg" hidden role="status"></p></form>') +
      '</section>' +
      (zones.length ? '<section class="rental cp-zones" id="cpZones"><h2 class="sec">\u26D4 Stay out of</h2><ul>' + zones.map(z => '<li><b>' + esc(z.name) + '</b>' + (z.note ? ' \u00B7 ' + esc(z.note) : '') + '</li>').join('') + '</ul><p class="fine">The shop marked these. The map shades them and routes go around them when there is a legal way.</p></section>' : '') +
      '<section class="rental cp-charge" id="cpCharge"><h2 class="sec">Battery and charging</h2><ul>' + chargingTips(shop).map(t => '<li>' + esc(t) + '</li>').join('') + '</ul>' +
        (r.if_cart_dies ? '<p class="fine"><b>If the cart dies:</b> ' + esc(r.if_cart_dies) + '</p>' : '') + '</section>' +
      (sp.length ? '<section class="rental cp-spots" id="cpSpots"><h2 class="sec">Favorite spots from ' + esc(shop.name || 'the shop') + '</h2><ul>' + sp.map(s => '<li data-spot="' + esc(s.id) + '"><b translate="no">' + esc(s.name) + '</b>' + (s.note ? ' \u00B7 ' + esc(s.note) : '') + (s.coupon ? ' \u00B7 code <code>' + esc(s.coupon) + '</code>' : '') + '</li>').join('') + '</ul><p class="fine">They are pinned on the map.</p></section>' : '') +
      '<p><button class="start cp-map" id="cpMap2" type="button">Open the map</button></p>' +
      '</div>';
  }

  /**
   * Render into panel and wire it. o: { api, slug, code, data, rule, vehicle, storage, fetch, report, onMap }.
   * report(slot) mounts the existing problem report form. onMap() opens the normal map view.
   */
  function mount(panel, o) {
    const data = o.data;
    const shop = data.shop || {};
    const lines = rulesLines({ rule: o.rule || null, vehicle: o.vehicle, shopRules: shop.rental && shop.rental.rules });
    const version = rulesVersion(lines);
    const key = signedKey(o.slug, o.code, version);
    let signed = false;
    try { signed = !!(o.storage && o.storage.getItem(key)); } catch (e) { signed = false; }
    panel.innerHTML = html(data, { lines, version, signed, phoneText: o.phoneText });
    const go = () => { if (o.onMap) o.onMap(); };
    panel.querySelectorAll('.cp-map').forEach(b => { b.onclick = go; });
    if (o.report) o.report(panel.querySelector('#cpReport'));
    const form = panel.querySelector('#cpSign');
    if (!form) return { version, lines };
    const msg = panel.querySelector('#cpSignMsg');
    const say = (ok, t) => { msg.hidden = false; msg.className = 'msg' + (ok ? '' : ' err'); msg.textContent = t; };
    form.onsubmit = async e => {
      e.preventDefault();
      const btn = panel.querySelector('#cpSignBtn');
      btn.disabled = true;
      try {
        const res = await (o.fetch || fetch)((o.api || '/api/partner') + '/public/' + encodeURIComponent(o.slug) + '/signoff', {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ code: o.code, name: cleanName(panel.querySelector('#cpName').value), version }),
        });
        const j = await res.json().catch(() => ({}));
        if (!res.ok) { say(false, j.error || 'Could not save. Try again.'); return; }
        try { o.storage && o.storage.setItem(key, String(j.signed_at || Date.now())); } catch (err) { /* private mode */ }
        form.outerHTML = '<p class="msg" id="cpSigned" role="status">\u2705 Thanks. The shop has a record that you read these rules.</p>';
      } catch (err) {
        say(false, 'Could not save. Check your connection and try again.');
      } finally { btn.disabled = false; }
    };
    return { version, lines };
  }

  return { NAME_MAX, DEFAULT_CHARGING, DISCLAIMER, RECORD_NOTE, rulesLines, rulesVersion, chargingTips, returnLabel, shouldShow, signedKey, cleanName, spots, html, mount, telHref };
});
