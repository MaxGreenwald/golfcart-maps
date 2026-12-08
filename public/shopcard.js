// shopcard.js: the "brought to you by" card on a shop's QR link (/map/<town>?shop=<slug>&src=qr). Max, card t775s4145 (Dec 8 2026).
// After the town loads: "Golf Cart Maps, brought to you by <shop>" and an offer to zoom to where you are.
// Yes: one location request; inside the town's box the app's own locate() takes over (blue dot, zoom in);
// outside it the map stays on the whole area with a short note. Not now is remembered for this browser session.
// Only slugs listed in data/shops.json get a card (no free text from the URL is ever shown). All text goes in with textContent.
(function (root) {
  const KEY = 'gcm-shopcard:';
  const cleanSlug = v => { v = String(v == null ? '' : v).trim().toLowerCase(); return /^[a-z0-9][a-z0-9-]{0,63}$/.test(v) ? v : ''; };
  function shopFor(shops, slug) {
    const s = slug && shops && Object.prototype.hasOwnProperty.call(shops, slug) ? shops[slug] : null;
    return s && typeof s.name === 'string' && s.name.trim() ? { slug, name: s.name.trim().slice(0, 80) } : null;
  }
  const copy = (shop, area) => ({
    title: 'Golf Cart Maps, brought to you by ' + shop.name,
    ask: 'Use your location to zoom in to where you are?',
    out: 'You look to be outside ' + (area || 'this area') + ' right now, so the map stays on the whole area.',
    denied: 'No problem. Tap 📍 any time to zoom to where you are.',
  });
  const seen = (ss, slug) => { try { return ss && ss.getItem(KEY + slug) === '1'; } catch (_) { return false; } };
  const remember = (ss, slug) => { try { ss && ss.setItem(KEY + slug, '1'); } catch (_) {} };

  // o: {params, fetchJSON(url), region() -> current region, inRegion(lat, lon), locate(pos) (starts the app's own tracking from this fix), note(text), doc, ss, geo}
  async function run(o) {
    const slug = cleanSlug(o.params && o.params.get('shop'));
    if (!slug || seen(o.ss, slug)) return null;
    let shops = null;
    try { shops = await o.fetchJSON('data/shops.json'); } catch (_) { return null; }
    const shop = shopFor(shops, slug);
    if (!shop) return null;
    const reg = o.region() || {}, t = copy(shop, reg.short || reg.name);
    const d = o.doc, card = d.createElement('div');
    card.id = 'shopCard'; card.setAttribute('role', 'dialog'); card.setAttribute('aria-labelledby', 'shopCardTitle'); card.setAttribute('aria-describedby', 'shopCardAsk');
    const h = d.createElement('h2'); h.id = 'shopCardTitle'; h.textContent = t.title;
    const p = d.createElement('p'); p.id = 'shopCardAsk'; p.textContent = t.ask;
    const row = d.createElement('div'); row.className = 'shopCardBtns';
    const yes = d.createElement('button'); yes.type = 'button'; yes.id = 'shopCardYes'; yes.textContent = 'Yes, zoom to me';
    const no = d.createElement('button'); no.type = 'button'; no.id = 'shopCardNo'; no.className = 'alt'; no.textContent = 'Not now';
    row.append(yes, no); card.append(h, p, row); d.body.appendChild(card);
    try { yes.focus({ preventScroll: true }); } catch (_) {}
    return new Promise(resolve => {
      const close = r => { remember(o.ss, slug); card.remove(); d.removeEventListener('keydown', esc); resolve(r); };
      const esc = e => { if (e.key === 'Escape') close('no'); };
      d.addEventListener('keydown', esc);
      no.onclick = () => close('no');
      yes.onclick = () => {
        yes.disabled = true; yes.textContent = 'Finding you…';
        const geo = o.geo;
        if (!geo || !geo.getCurrentPosition) { o.note(t.denied); close('denied'); return; }
        geo.getCurrentPosition(pos => {
          const { latitude: la, longitude: lo } = pos.coords;
          if (o.inRegion(la, lo)) { close('in'); o.locate(pos); } else { o.note(t.out); close('out'); }
        }, () => { o.note(t.denied); close('denied'); }, { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 });
      };
    });
  }
  const api = { run, shopFor, cleanSlug, copy, KEY };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GCMShopCard = api;
})(typeof window !== 'undefined' ? window : globalThis);
