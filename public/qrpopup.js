// qrpopup.js: the shop's "brought to you by" popup when a renter scans a permanent QR sticker
// (golfcartmap.com/q/<code> 302s to /map/<town>?shop=<slug>&src=qr&qr=<code>). Max t668u, Dec 8 2026.
// The shop sets it up in the partner portal (QR codes card): logo, headline, short message, and an
// optional access-code box. Config comes from /api/partner/public/<slug>/popup (public, cached 5 min,
// no codes or emails in it). All text goes in with textContent; the logo must be an https image.
// The partner portal loads this file too, for its live preview (build()).
(function (root) {
  const KEY = 'gcm-qrpopup:';
  // public/shopcard.js (the static Grand Strand card) skips a slug already marked in this key, so a
  // QR scan never shows two cards.
  const SHOPCARD_KEY = 'gcm-shopcard:';
  const cleanSlug = v => { v = String(v == null ? '' : v).trim().toLowerCase(); return /^[a-z0-9][a-z0-9-]{0,63}$/.test(v) ? v : ''; };
  const cleanQr = v => { v = String(v == null ? '' : v).trim().toLowerCase(); return /^[a-z0-9]{6,16}$/.test(v) ? v : ''; };
  function safeImg(url) {
    const s = String(url || '').trim();
    if (/^\/api\/partner\/media\/[a-f0-9]{16,64}$/.test(s)) return s;
    try {
      const u = new URL(s);
      return u.protocol === 'https:' && !u.username && !u.password ? u.href : '';
    } catch (_) { return ''; }
  }
  function hexColor(raw) {
    const m = /^#([0-9a-f]{6})$/i.exec(String(raw || '').trim());
    return m ? '#' + m[1].toLowerCase() : '';
  }
  const copy = (shop, popup) => ({
    title: 'Golf Cart Maps, brought to you by ' + String((shop && shop.name) || 'your rental shop').slice(0, 80),
    headline: String((popup && popup.headline) || '').slice(0, 80),
    message: String((popup && popup.message) || '').slice(0, 240),
    codeLabel: 'Got a rental code? Enter it to unlock your rides',
    codeBtn: 'Unlock',
    locate: 'Zoom to me',
    close: 'Start exploring',
    bad: 'That code did not work. Check it with the shop.',
    ok: 'Unlocked. Your shop rides and stops are on the map.',
  });
  const seen = (ss, slug) => { try { return !!ss && ss.getItem(KEY + slug) === '1'; } catch (_) { return false; } };
  const remember = (ss, slug) => { try { if (ss) { ss.setItem(KEY + slug, '1'); ss.setItem(SHOPCARD_KEY + slug, '1'); } } catch (_) {} };

  const CSS = '#qrPopup{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:3000;width:min(92vw,400px)}' +
    '.qrPop{box-sizing:border-box;background:#fff;color:#0b3c50;border-radius:18px;box-shadow:0 10px 40px #0b3c5040;padding:16px 16px 14px;font:600 15px/1.35 Nunito,system-ui,sans-serif;border-top:6px solid var(--qrc,#14b8c4)}' +
    '.qrPop .qrTop{display:flex;gap:12px;align-items:center}.qrPop img{width:64px;height:64px;object-fit:contain;border-radius:12px;background:#fff;border:1px solid #cfe7ea;flex:none}' +
    '.qrPop h2{margin:0;font-size:17px;line-height:1.25}.qrPop .qrHead{margin:10px 0 0;font-weight:800;font-size:16px}.qrPop .qrMsg{margin:6px 0 0;white-space:pre-wrap}' +
    '.qrPop form{margin:12px 0 0}.qrPop label{display:block;font-size:13px;font-weight:800;margin:0 0 6px}.qrPop .qrRow{display:flex;gap:8px}' +
    '.qrPop input{flex:1;min-width:0;padding:10px 12px;border:1px solid #cfe7ea;border-radius:10px;font:800 16px ui-monospace,Menlo,monospace;text-transform:uppercase}' +
    '.qrPop button{border:0;border-radius:12px;padding:10px 14px;font:800 14px Nunito,system-ui,sans-serif;background:var(--qrc,#14b8c4);color:#fff;cursor:pointer}' +
    '.qrPop button.alt{background:#e3f6f8;color:#0b6e86}.qrPop .qrBtns{display:flex;gap:8px;margin-top:12px}.qrPop .qrBtns button{flex:1}' +
    '.qrPop .qrNote{margin:8px 0 0;font-size:13px}.qrPop .qrNote.err{color:#b91c1c}.qrPop .qrNote.ok{color:#0e7a3c}';

  /**
   * Build the popup element (not attached). cfg: { shop:{name,logo_url,color}, popup:{headline,message,code_mode} }.
   * h: { onCode(code) -> Promise<bool>, onLocate(), onClose() }. preview: true in the portal (no actions run).
   */
  function build(doc, cfg, h, preview) {
    const shop = (cfg && cfg.shop) || {}, popup = (cfg && cfg.popup) || {};
    const t = copy(shop, popup);
    if (!doc.getElementById('qrPopupStyle')) {
      const st = doc.createElement('style'); st.id = 'qrPopupStyle'; st.textContent = CSS; (doc.head || doc.body).appendChild(st);
    }
    const box = doc.createElement('div');
    box.id = preview ? 'qrPopupPreview' : 'qrPopup';
    box.className = 'qrPop';
    if (preview) box.setAttribute('data-preview', '1');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', box.id + 'Title');
    const color = hexColor(shop.color);
    if (color) box.style.setProperty('--qrc', color);
    const top = doc.createElement('div'); top.className = 'qrTop';
    const logo = safeImg(shop.logo_url);
    if (logo) { const img = doc.createElement('img'); img.alt = ''; img.src = logo; img.referrerPolicy = 'no-referrer'; top.appendChild(img); }
    const h2 = doc.createElement('h2'); h2.id = box.id + 'Title'; h2.textContent = t.title; top.appendChild(h2);
    box.appendChild(top);
    if (t.headline) { const p = doc.createElement('p'); p.className = 'qrHead'; p.textContent = t.headline; box.appendChild(p); }
    if (t.message) { const p = doc.createElement('p'); p.className = 'qrMsg'; p.textContent = t.message; box.appendChild(p); }
    const note = doc.createElement('p'); note.className = 'qrNote'; note.setAttribute('role', 'status'); note.hidden = true;
    if (popup.code_mode === 'ask') {
      const f = doc.createElement('form'); f.className = 'qrCode';
      const lab = doc.createElement('label'); lab.textContent = t.codeLabel; lab.htmlFor = box.id + 'Input';
      const row = doc.createElement('div'); row.className = 'qrRow';
      const inp = doc.createElement('input'); inp.id = box.id + 'Input'; inp.autocomplete = 'off'; inp.autocapitalize = 'characters'; inp.maxLength = 16; inp.placeholder = 'CODE';
      const go = doc.createElement('button'); go.type = 'submit'; go.textContent = t.codeBtn;
      row.append(inp, go); f.append(lab, row); box.appendChild(f);
      f.addEventListener('submit', async e => {
        e.preventDefault();
        if (preview || !h || !h.onCode) return;
        const code = String(inp.value || '').replace(/[\s-]+/g, '').toUpperCase();
        if (!/^[0-9A-Z]{3,16}$/.test(code)) { note.hidden = false; note.className = 'qrNote err'; note.textContent = t.bad; return; }
        go.disabled = true;
        let ok = false;
        try { ok = await h.onCode(code); } catch (_) { ok = false; }
        go.disabled = false;
        note.hidden = false; note.className = 'qrNote ' + (ok ? 'ok' : 'err'); note.textContent = ok ? t.ok : t.bad;
        if (ok) f.remove();
      });
    }
    box.appendChild(note);
    const btns = doc.createElement('div'); btns.className = 'qrBtns';
    const loc = doc.createElement('button'); loc.type = 'button'; loc.className = 'alt qrLocate'; loc.textContent = t.locate;
    const done = doc.createElement('button'); done.type = 'button'; done.className = 'qrClose'; done.textContent = t.close;
    btns.append(loc, done); box.appendChild(btns);
    if (!preview && h) {
      loc.onclick = () => { if (h.onLocate) h.onLocate(); if (h.onClose) h.onClose(); };
      done.onclick = () => { if (h.onClose) h.onClose(); };
    }
    return box;
  }

  /**
   * o: { params, fetchJSON(url), doc, ss, apiBase, onCode(slug, code) -> Promise<bool>, onLocate() }.
   * Resolves 'shown' | null. Shows once per browser session per shop.
   */
  async function run(o) {
    const slug = cleanSlug(o.params && o.params.get('shop'));
    const qr = cleanQr(o.params && o.params.get('qr'));
    if (!slug || !qr || seen(o.ss, slug)) return null;
    let cfg;
    try { cfg = await o.fetchJSON((o.apiBase || '') + '/api/partner/public/' + encodeURIComponent(slug) + '/popup'); } catch (_) { return null; }
    if (!cfg || !cfg.shop || cfg.shop.slug !== slug) return null;
    // Auto code entry already unlocked through ?partner=&code= (app.js overlay), so no box.
    if (cfg.popup && cfg.popup.code_mode === 'auto') cfg = { ...cfg, popup: { ...cfg.popup, code_mode: 'off' } };
    remember(o.ss, slug);
    const d = o.doc;
    let el;
    const close = () => { if (el) el.remove(); d.removeEventListener('keydown', esc); };
    const esc = e => { if (e.key === 'Escape') close(); };
    el = build(d, cfg, { onCode: code => o.onCode(slug, code), onLocate: o.onLocate, onClose: close }, false);
    d.body.appendChild(el);
    d.addEventListener('keydown', esc);
    try { const b = el.querySelector('input') || el.querySelector('.qrClose'); b.focus({ preventScroll: true }); } catch (_) {}
    return 'shown';
  }

  const api = { run, build, copy, cleanSlug, cleanQr, safeImg, KEY, SHOPCARD_KEY };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GCMQrPopup = api;

  // On the map page: mark the slug for shopcard.js right away, then wait for the town to load.
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && !/^\/partner(\/|$)/.test(location.pathname)) {
    let P;
    try { P = new URLSearchParams(location.search); } catch (_) { return; }
    const slug = cleanSlug(P.get('shop'));
    if (!slug || !cleanQr(P.get('qr'))) return;
    let ss = null;
    try { ss = sessionStorage; } catch (_) {}
    const already = seen(ss, slug);
    try { if (ss && !already) ss.setItem(SHOPCARD_KEY + slug, '1'); } catch (_) {}
    if (already) return;
    const native = (() => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (_) { return false; } })();
    let tries = 0;
    const start = () => {
      if (!window.ready) { if (++tries < 150) setTimeout(start, 200); return; }
      run({
        params: P, doc: document, ss, apiBase: native ? 'https://golfcartmap.com' : '',
        fetchJSON: u => fetch(u).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
        onCode: async (s, code) => {
          if (typeof window.gcmPartnerOverlay !== 'function') return false;
          return (await window.gcmPartnerOverlay(new URLSearchParams({ partner: s, code }))) === true;
        },
        onLocate: () => { const b = document.getElementById('showloc') || document.getElementById('loc'); if (b) b.click(); },
      }).catch(() => {});
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
  }
})(typeof window !== 'undefined' ? window : globalThis);
