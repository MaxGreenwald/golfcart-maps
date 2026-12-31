// qrpopup.js: the shop's "brought to you by" popup when a renter scans a permanent QR sticker
// (golfcartmap.com/q/<code> 302s to /map/<town>?shop=<slug>&src=qr&qr=<code>). Max t668u, Dec 8 2026.
// The shop sets it up in the partner portal (QR codes card): logo, headline, short message, and a
// code setting with three choices:
//   off:  a card the renter can close (once per browser session).
//   ask:  code required. The map is locked (blurred, no pan, zoom, search or nav, popup can't be
//         closed) until a valid code is entered. Max t671u, Dec 8 2026.
//   auto: the QR redirect carries the shop code, the map overlay unlocks it, no lock.
// A required-code unlock is kept on this device as the server's grant (gcm_partner_grant:<slug>).
// On later visits the page asks /api/partner/public/<slug>/qr-grant-ok whether that grant's code
// still works, so the renter is not asked again until the shop turns that code off or it expires.
// Config comes from /api/partner/public/<slug>/popup (public, cached 5 min, no codes or emails in it).
// All text goes in with textContent; the logo must be an https image.
// The partner portal loads this file too, for its live preview (build()).
(function (root) {
  const KEY = 'gcm-qrpopup:';
  const GRANT_KEY = 'gcm_partner_grant:';
  // public/shopcard.js (the static Grand Strand card) skips a slug already marked in this key, so a
  // QR scan never shows two cards.
  const SHOPCARD_KEY = 'gcm-shopcard:';
  const LOCK_CLASS = 'qrMapLocked';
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
    codeLabel: 'Enter your rental code to unlock the map',
    codeBtn: 'Unlock',
    locate: 'Zoom to me',
    close: 'Start exploring',
    bad: 'That code did not work. Check it with the shop.',
    ok: 'Unlocked. Your shop rides and stops are on the map.',
  });
  const seen = (ss, slug) => { try { return !!ss && ss.getItem(KEY + slug) === '1'; } catch (_) { return false; } };
  const remember = (ss, slug) => { try { if (ss) { ss.setItem(KEY + slug, '1'); ss.setItem(SHOPCARD_KEY + slug, '1'); } } catch (_) {} };
  const getGrant = (ls, slug) => { try { return (ls && ls.getItem(GRANT_KEY + slug)) || ''; } catch (_) { return ''; } };
  const dropGrant = (ls, slug) => { try { if (ls) ls.removeItem(GRANT_KEY + slug); } catch (_) {} };

  const CSS = '#qrPopup{position:fixed;left:50%;bottom:calc(16px + env(safe-area-inset-bottom));transform:translateX(-50%);z-index:3000;width:min(92vw,400px)}' +
    '#qrPopup.qrLocked{top:50%;bottom:auto;transform:translate(-50%,-50%);z-index:100001}' +
    '#qrLockBack{position:fixed;inset:0;z-index:100000;background:rgba(11,60,80,.28);touch-action:none}' +
    'html.' + LOCK_CLASS + ' body>*:not(#qrPopup):not(#qrLockBack){filter:blur(7px);pointer-events:none!important;user-select:none}' +
    '.qrPop{box-sizing:border-box;background:#fff;color:#0b3c50;border-radius:18px;box-shadow:0 10px 40px #0b3c5040;padding:16px 16px 14px;font:600 15px/1.35 Nunito,system-ui,sans-serif;border-top:6px solid var(--qrc,#14b8c4)}' +
    '.qrPop .qrTop{display:flex;gap:12px;align-items:center}.qrPop img{width:64px;height:64px;object-fit:contain;border-radius:12px;background:#fff;border:1px solid #cfe7ea;flex:none}' +
    '.qrPop h2{margin:0;font-size:17px;line-height:1.25}.qrPop .qrHead{margin:10px 0 0;font-weight:800;font-size:16px}.qrPop .qrMsg{margin:6px 0 0;white-space:pre-wrap}' +
    '.qrPop form{margin:12px 0 0}.qrPop label{display:block;font-size:13px;font-weight:800;margin:0 0 6px}.qrPop .qrRow{display:flex;gap:8px}' +
    '.qrPop input{flex:1;min-width:0;padding:10px 12px;border:1px solid #cfe7ea;border-radius:10px;font:800 16px ui-monospace,Menlo,monospace;text-transform:uppercase}' +
    '.qrPop button{border:0;border-radius:12px;padding:10px 14px;font:800 14px Nunito,system-ui,sans-serif;background:var(--qrc,#14b8c4);color:#fff;cursor:pointer}' +
    '.qrPop button.alt{background:#e3f6f8;color:#0b6e86}.qrPop .qrBtns{display:flex;gap:8px;margin-top:12px}.qrPop .qrBtns button{flex:1}' +
    '.qrPop .qrNote{margin:8px 0 0;font-size:13px}.qrPop .qrNote.err{color:#b91c1c}.qrPop .qrNote.ok{color:#0e7a3c}';

  function ensureStyle(doc) {
    if (!doc.getElementById('qrPopupStyle')) {
      const st = doc.createElement('style'); st.id = 'qrPopupStyle'; st.textContent = CSS; (doc.head || doc.body).appendChild(st);
    }
  }

  /**
   * Build the popup element (not attached). cfg: { shop:{name,logo_url,color}, popup:{headline,message,code_mode} }.
   * h: { onCode(code) -> Promise<bool>, onLocate(), onClose(), onUnlocked() }.
   * preview: true in the portal (no actions run).
   * locked: code required and not entered yet: the code box shows and there is no way to close it.
   */
  function build(doc, cfg, h, preview, locked) {
    const shop = (cfg && cfg.shop) || {}, popup = (cfg && cfg.popup) || {};
    const t = copy(shop, popup);
    ensureStyle(doc);
    const box = doc.createElement('div');
    box.id = preview ? 'qrPopupPreview' : 'qrPopup';
    box.className = 'qrPop' + (locked ? ' qrLocked' : '');
    if (preview) box.setAttribute('data-preview', '1');
    box.setAttribute('role', 'dialog'); box.setAttribute('aria-labelledby', box.id + 'Title');
    if (locked) box.setAttribute('aria-modal', 'true');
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
    const wantBox = locked || popup.code_mode === 'ask';
    let input = null;
    if (wantBox) {
      const f = doc.createElement('form'); f.className = 'qrCode';
      const lab = doc.createElement('label'); lab.textContent = locked ? t.codeLabel : 'Got a rental code? Enter it to unlock your rides'; lab.htmlFor = box.id + 'Input';
      const row = doc.createElement('div'); row.className = 'qrRow';
      const inp = doc.createElement('input'); input = inp; inp.id = box.id + 'Input'; inp.autocomplete = 'off'; inp.autocapitalize = 'characters'; inp.maxLength = 16; inp.placeholder = 'CODE';
      const go = doc.createElement('button'); go.type = 'submit'; go.textContent = t.codeBtn;
      row.append(inp, go); f.append(lab, row); box.appendChild(f);
      f.addEventListener('submit', async e => {
        e.preventDefault();
        if (preview || !h || !h.onCode) return;
        const code = String(inp.value || '').replace(/[\s-]+/g, '').toUpperCase();
        const fail = () => { note.hidden = false; note.className = 'qrNote err'; note.textContent = t.bad; };
        if (!/^[0-9A-Z]{3,16}$/.test(code)) { fail(); return; }
        go.disabled = true;
        let ok = false;
        try { ok = await h.onCode(code); } catch (_) { ok = false; }
        go.disabled = false;
        if (!ok) { fail(); return; }
        note.hidden = false; note.className = 'qrNote ok'; note.textContent = t.ok;
        f.remove();
        if (h.onUnlocked) h.onUnlocked();
      });
    }
    box.appendChild(note);
    const btns = doc.createElement('div'); btns.className = 'qrBtns';
    const loc = doc.createElement('button'); loc.type = 'button'; loc.className = 'alt qrLocate'; loc.textContent = t.locate;
    const done = doc.createElement('button'); done.type = 'button'; done.className = 'qrClose'; done.textContent = t.close;
    // While locked there are no buttons that close the popup or use the map.
    if (!locked) { btns.append(loc, done); box.appendChild(btns); }
    else if (wantBox) {
      // After a good code the buttons appear.
      const showBtns = () => { if (!btns.parent) { btns.append(loc, done); box.appendChild(btns); } };
      const prevUnlocked = h && h.onUnlocked;
      h = { ...(h || {}), onUnlocked: () => { showBtns(); if (prevUnlocked) prevUnlocked(); } };
    }
    if (!preview && h) {
      loc.onclick = () => { if (h.onLocate) h.onLocate(); if (h.onClose) h.onClose(); };
      done.onclick = () => { if (h.onClose) h.onClose(); };
    }
    box._input = input;
    return box;
  }

  // The map lock: a full-screen shield above every control plus a class that blurs and disables
  // everything else on the page. Escape and Tab are kept inside the popup.
  function lockMap(doc) {
    const html = doc.documentElement;
    if (html && html.classList) html.classList.add(LOCK_CLASS);
    let back = doc.getElementById('qrLockBack');
    if (!back) {
      back = doc.createElement('div'); back.id = 'qrLockBack'; back.setAttribute('aria-hidden', 'true');
      doc.body.appendChild(back);
    }
    const guard = e => {
      const pop = doc.getElementById('qrPopup');
      if (!pop) return;
      if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); return; }
      if (e.key === 'Tab') {
        const f = Array.from(pop.querySelectorAll('input,button')).filter(x => !x.disabled);
        if (!f.length) { e.preventDefault(); return; }
        const i = f.indexOf(doc.activeElement);
        const next = e.shiftKey ? (i <= 0 ? f.length - 1 : i - 1) : (i === f.length - 1 || i < 0 ? 0 : i + 1);
        e.preventDefault();
        try { f[next].focus({ preventScroll: true }); } catch (_) {}
      }
    };
    doc.addEventListener('keydown', guard, true);
    return () => {
      if (html && html.classList) html.classList.remove(LOCK_CLASS);
      if (back) back.remove();
      doc.removeEventListener('keydown', guard, true);
    };
  }

  /**
   * o: { params, fetchJSON(url), postJSON(url, body) -> Promise<json>, doc, ss, ls, apiBase,
   *      onCode(slug, code) -> Promise<bool>, onLocate(), overlayDone: Promise }.
   * Resolves 'locked' | 'shown' | 'unlocked' | null.
   */
  async function run(o) {
    const slug = cleanSlug(o.params && o.params.get('shop'));
    const qr = cleanQr(o.params && o.params.get('qr'));
    if (!slug || !qr) return null;
    let cfg;
    try { cfg = await o.fetchJSON((o.apiBase || '') + '/api/partner/public/' + encodeURIComponent(slug) + '/popup'); } catch (_) { return null; }
    if (!cfg || !cfg.shop || cfg.shop.slug !== slug) return null;
    const mode = (cfg.popup && cfg.popup.code_mode) || 'off';
    const d = o.doc;

    if (mode === 'ask' || mode === 'auto') {
      // Auto: wait for the map overlay to finish unlocking the code carried in the link.
      if (mode === 'auto' && o.overlayDone) { try { await o.overlayDone; } catch (_) {} }
      const grant = getGrant(o.ls, slug);
      if (grant) {
        let ok = false, reached = true;
        try {
          const j = await o.postJSON((o.apiBase || '') + '/api/partner/public/' + encodeURIComponent(slug) + '/qr-grant-ok', { grant });
          ok = !!(j && j.ok);
        } catch (_) { reached = false; }
        // Offline: trust the saved unlock rather than locking out a renter who already entered a code.
        if (ok || !reached) { remember(o.ss, slug); return 'unlocked'; }
        dropGrant(o.ls, slug);
      }
      remember(o.ss, slug);
      let unlock;
      const close = () => { if (el) el.remove(); if (unlock) unlock(); };
      let el;
      unlock = lockMap(d);
      el = build(d, cfg, {
        onCode: code => o.onCode(slug, code),
        onLocate: o.onLocate, onClose: close,
        onUnlocked: () => { if (unlock) { unlock(); unlock = null; } const b = d.getElementById('qrLockBack'); if (b) b.remove(); },
      }, false, true);
      d.body.appendChild(el);
      try { if (el._input) el._input.focus({ preventScroll: true }); } catch (_) {}
      return 'locked';
    }

    if (seen(o.ss, slug)) return null;
    remember(o.ss, slug);
    let el;
    const close = () => { if (el) el.remove(); d.removeEventListener('keydown', esc); };
    const esc = e => { if (e.key === 'Escape') close(); };
    el = build(d, cfg, { onCode: code => o.onCode(slug, code), onLocate: o.onLocate, onClose: close }, false, false);
    d.body.appendChild(el);
    d.addEventListener('keydown', esc);
    try { const b = el.querySelector('.qrClose'); if (b) b.focus({ preventScroll: true }); } catch (_) {}
    return 'shown';
  }

  const api = { run, build, copy, cleanSlug, cleanQr, safeImg, lockMap, KEY, SHOPCARD_KEY, GRANT_KEY, LOCK_CLASS };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.GCMQrPopup = api;

  // On the map page: mark the slug for shopcard.js right away, then wait for the town to load.
  if (typeof window !== 'undefined' && typeof document !== 'undefined' && !/^\/partner(\/|$)/.test(location.pathname)) {
    let P;
    try { P = new URLSearchParams(location.search); } catch (_) { return; }
    const slug = cleanSlug(P.get('shop'));
    if (!slug || !cleanQr(P.get('qr'))) return;
    let ss = null, ls = null;
    try { ss = sessionStorage; } catch (_) {}
    try { ls = localStorage; } catch (_) {}
    try { if (ss) ss.setItem(SHOPCARD_KEY + slug, '1'); } catch (_) {}
    const native = (() => { try { return !!(window.Capacitor && window.Capacitor.isNativePlatform && window.Capacitor.isNativePlatform()); } catch (_) { return false; } })();
    let tries = 0;
    const start = () => {
      if (!window.ready) { if (++tries < 150) setTimeout(start, 200); return; }
      run({
        params: P, doc: document, ss, ls, apiBase: native ? 'https://golfcartmap.com' : '',
        overlayDone: window.gcmPartnerOverlayDone,
        fetchJSON: u => fetch(u).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
        postJSON: (u, body) => fetch(u, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => { if (!r.ok) throw new Error(String(r.status)); return r.json(); }),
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
