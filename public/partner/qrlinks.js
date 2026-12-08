/* Partner admin: QR codes card (Max t668u, Dec 8 2026).
   Permanent sticker links (golfcartmap.com/q/<code>). The code never changes; the shop or Golf Cart
   Maps can point it at the shop map (default, with the shop popup) or any https link, and back.
   Downloads: print-quality PNG (2048 px) and SVG at error correction H, optional logo in the middle.
   Uses admin.js globals: api, esc, $, flash, state. Needs /qrkit.js and /qrpopup.js (preview). */
(function () {
  let info = null;
  let editing = '';
  let token = 0;
  const logoCache = new Map();

  function when(t) {
    if (!t) return '';
    try { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' }).format(new Date(t * 1000)); }
    catch (e) { return new Date(t * 1000).toLocaleString(); }
  }
  const role = () => (info && info.role) || 'owner';
  const isAdmin = () => role() === 'super';
  const canCreate = () => role() === 'owner' || role() === 'super';
  const canEdit = l => !l.locked || isAdmin();
  const canDisable = l => (role() === 'owner' || role() === 'super') && canEdit(l);

  function card() {
    return `<div class="card" id="qrLinksCard"><h2>QR codes</h2>
      <p class="muted">Each QR code is a permanent short link for stickers and signs. It opens your town map with your shop popup. You can point it somewhere else later (a sale page, your booking site) and back, without reprinting.</p>
      <div id="qrLinksBody" class="muted">Loading QR codes...</div>
    </div>`;
  }

  function targetLine(l) {
    if (l.target_mode === 'custom') return `Goes to <a href="${esc(l.custom_url)}" target="_blank" rel="noopener noreferrer">${esc(l.custom_url)}</a>`;
    return 'Goes to your shop map with your popup';
  }

  function linkRow(l) {
    const pills = [l.disabled ? '<span class="pill off">Turned off</span>' : '', l.locked ? '<span class="pill">Locked by Golf Cart Maps</span>' : ''].join(' ');
    const ed = editing === l.code;
    return `<tr data-qr="${esc(l.code)}">
      <td><div class="qr-thumb" data-qr-thumb="${esc(l.code)}" aria-hidden="true"></div></td>
      <td><b>${esc(l.label || 'QR code')}</b> ${pills}
        <div><a href="${esc(l.short_url)}" target="_blank" rel="noopener"><code>${esc(l.short_url.replace(/^https?:\/\//, ''))}</code></a>
          <button class="btn alt qr-small" type="button" data-qr-copy="${esc(l.code)}">Copy</button></div>
        <div class="muted qr-target">${targetLine(l)}</div>
        <div class="muted">Scans: <b class="qr-scans">${l.scans}</b> total, ${l.scans_30d || 0} in the last 30 days${l.last_scan_at ? ' · last ' + esc(when(l.last_scan_at)) : ''}</div>
        <div class="muted">Changed ${esc(when(l.updated_at))}${l.updated_by ? ' by ' + esc(l.updated_by) : ''}</div>
        ${ed ? editForm(l) : ''}
      </td>
      <td><div class="ex-actions qr-actions">
        <button class="btn alt" type="button" data-qr-png="${esc(l.code)}">PNG</button>
        <button class="btn alt" type="button" data-qr-svg="${esc(l.code)}">SVG</button>
        ${canEdit(l) && !ed ? `<button class="btn alt" type="button" data-qr-edit="${esc(l.code)}">Change where it goes</button>` : ''}
        ${canDisable(l) ? `<button class="btn ${l.disabled ? 'alt' : 'warn'}" type="button" data-qr-off="${esc(l.code)}" data-off="${l.disabled ? '0' : '1'}">${l.disabled ? 'Turn on' : 'Turn off'}</button>` : ''}
        ${isAdmin() ? `<button class="btn alt" type="button" data-qr-lock="${esc(l.code)}" data-lock="${l.locked ? '0' : '1'}">${l.locked ? 'Unlock' : 'Lock'}</button>` : ''}
      </div></td>
    </tr>`;
  }

  function editForm(l) {
    const custom = l.target_mode === 'custom';
    return `<div class="qr-edit" id="qrEdit">
      <label for="qrEditLabel">Label (only you see this)</label>
      <input id="qrEditLabel" maxlength="60" value="${esc(l.label)}">
      <fieldset class="qr-mode"><legend>Where should this QR code go?</legend>
        <label><input type="radio" name="qrMode" value="default"${custom ? '' : ' checked'}> Your shop map with your popup (recommended)</label>
        <label><input type="radio" name="qrMode" value="custom"${custom ? ' checked' : ''}> A different link</label>
      </fieldset>
      <input id="qrEditUrl" type="url" inputmode="url" placeholder="https://your-site.com/page" value="${esc(l.custom_url)}"${custom ? '' : ' hidden'}>
      <p class="muted">Changes take effect on the next scan. Printed stickers keep working.</p>
      <p class="ex-actions"><button class="btn" type="button" id="qrEditSave">Save</button> <button class="btn alt" type="button" id="qrEditCancel">Cancel</button></p>
    </div>`;
  }

  function popupForm(p, hasCode) {
    return `<div id="qrPopupForm"><h3>Your map popup</h3>
      <p class="muted">Renters see this on your map after they scan. It always says "Golf Cart Maps, brought to you by" your shop name, with your logo from the Brand card.</p>
      <label for="qrPopHeadline">Headline (optional)</label>
      <input id="qrPopHeadline" maxlength="80" value="${esc(p.headline)}" placeholder="Welcome to North Myrtle Beach!">
      <label for="qrPopMessage">Short message (optional)</label>
      <textarea id="qrPopMessage" maxlength="240" placeholder="Stay on the green roads. Call us at the number on your key tag if you need help.">${esc(p.message)}</textarea>
      <label><input type="checkbox" id="qrPopLogo"${p.show_logo ? ' checked' : ''}> Show my logo</label>
      <label for="qrPopCode">Rental code box</label>
      <select id="qrPopCode">
        <option value="off"${p.code_mode === 'off' ? ' selected' : ''}>No code: renters see a card they can close</option>
        <option value="ask"${p.code_mode === 'ask' ? ' selected' : ''}>Code required: the map stays locked until they enter a code</option>
        <option value="auto"${p.code_mode === 'auto' ? ' selected' : ''}>Code in the QR link: unlocks automatically, no typing</option>
      </select>
      <p class="muted" id="qrPopCodeHint">${hasCode ? '"Code in the QR link" uses your shop code from the "Your shop code" card. If you change that code, every sticker follows it.' : '"Code in the QR link" needs a shop code first (see "Your shop code"). Until then the map is locked and renters are asked to type one.'} If you turn an old code off, renters who unlocked with it have to enter a code again.</p>
      <p class="ex-actions"><button class="btn" type="button" id="qrPopSave">Save popup</button></p>
      <div class="qr-preview-wrap"><div class="muted">Preview</div><div id="qrPopPreview"></div></div>
    </div>`;
  }

  function auditTable(rows) {
    if (!rows || !rows.length) return '<p class="muted">No changes yet.</p>';
    const fmt = o => Object.entries(o || {}).map(([k, v]) => esc(k) + ': ' + esc(typeof v === 'string' ? (v || '(empty)') : JSON.stringify(v))).join('<br>');
    return `<table id="qrAudit"><thead><tr><th>When</th><th>Who</th><th>What</th><th>Before</th><th>After</th></tr></thead><tbody>
      ${rows.map(a => `<tr><td>${esc(when(a.at))}</td><td>${esc(a.actor)}</td><td>${esc(a.action)}${a.code ? ' <code>' + esc(a.code) + '</code>' : ''}</td><td>${fmt(a.old)}</td><td>${fmt(a.new)}</td></tr>`).join('')}
    </tbody></table>`;
  }

  function paint() {
    const box = $('#qrLinksBody');
    if (!box || !info) return;
    box.classList.remove('muted');
    const links = info.links || [];
    box.innerHTML = `
      ${links.length ? `<table id="qrLinkTable"><tbody>${links.map(linkRow).join('')}</tbody></table>` : '<p class="muted" id="qrNone">No QR codes yet.</p>'}
      ${canCreate() ? `<div class="row qr-new"><div><label for="qrNewLabel">New QR code label</label><input id="qrNewLabel" maxlength="60" placeholder="Cart stickers" value="${links.length ? '' : 'Cart stickers'}"></div>
        <div style="flex:0 0 auto;align-self:flex-end"><button class="btn" type="button" id="qrNew">Make a QR code</button></div></div>` : ''}
      <label class="qr-logo-opt"><input type="checkbox" id="qrWithLogo" checked> Put my logo in the middle of downloads</label>
      <p class="muted" id="qrLogoNote">Downloads use the strongest error correction (H), so the code still scans with a logo or a scuff.</p>
      ${popupForm(info.popup || {}, info.has_main_code)}
      ${isAdmin() ? `<h3>Change history (Golf Cart Maps admins)</h3>${auditTable(info.audit)}` : ''}
      <p class="msg hidden" id="qrMsg" role="status"></p>`;
    wire();
    preview();
    thumbs();
  }

  function note(ok, text) {
    const m = $('#qrMsg');
    if (!m) return;
    m.className = 'msg ' + (ok ? 'ok' : 'err');
    m.textContent = text;
  }

  function popupDraft() {
    return {
      headline: ($('#qrPopHeadline') || {}).value || '',
      message: ($('#qrPopMessage') || {}).value || '',
      show_logo: !!($('#qrPopLogo') || {}).checked,
      code_mode: ($('#qrPopCode') || {}).value || 'off',
    };
  }
  function preview() {
    const host = $('#qrPopPreview');
    if (!host || !window.GCMQrPopup || !info) return;
    const d = popupDraft();
    const shop = { ...info.shop, logo_url: d.show_logo ? info.shop.logo_url : '' };
    host.innerHTML = '';
    // Preview what a renter first sees: "Code required" shows the locked popup (code box, no close buttons).
    host.appendChild(GCMQrPopup.build(document, { shop, popup: { ...d, code_mode: d.code_mode === 'auto' ? 'off' : d.code_mode } }, null, true, d.code_mode === 'ask'));
  }

  async function logoDataUrl() {
    const url = info && info.shop && info.shop.logo_url;
    if (!url) return '';
    if (logoCache.has(url)) return logoCache.get(url);
    let out = '';
    try {
      const sameSite = new URL(url, location.href).origin === location.origin;
      const r = await fetch(url, sameSite ? { credentials: 'same-origin' } : { mode: 'cors', credentials: 'omit' });
      if (r.ok) {
        const blob = await r.blob();
        if (/^image\/(png|jpeg|webp|gif)$/.test(blob.type)) {
          out = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(String(fr.result)); fr.onerror = no; fr.readAsDataURL(blob); });
        }
      }
    } catch (e) { out = ''; }
    logoCache.set(url, out);
    return out;
  }

  function save(name, blob) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }
  async function download(code, kind) {
    const l = (info.links || []).find(x => x.code === code);
    if (!l || !window.GCMQrKit) return;
    const rows = GCMQrKit.modules(l.short_url, 'H');
    const want = !!($('#qrWithLogo') || {}).checked && !!info.shop.logo_url;
    const logo = want ? await logoDataUrl() : '';
    if (want && !logo) note(false, 'Your logo is on another website, so this download has no logo. Upload your logo in the Brand card to add it.');
    const base = (info.shop.slug || 'shop') + '-qr-' + code;
    if (kind === 'svg') {
      save(base + '.svg', new Blob([GCMQrKit.stickerSvg(rows, { logo })], { type: 'image/svg+xml' }));
      return;
    }
    const px = 2048;
    const c = document.createElement('canvas');
    c.width = px; c.height = px;
    let img = null;
    if (logo) {
      img = new Image();
      await new Promise(ok => { img.onload = ok; img.onerror = () => { img = null; ok(); }; img.src = logo; });
    }
    GCMQrKit.drawQr(c.getContext('2d'), rows, px, img);
    const blob = await new Promise(ok => c.toBlob(ok, 'image/png'));
    save(base + '.png', blob);
  }

  function thumbs() {
    if (!window.GCMQrKit) return;
    document.querySelectorAll('[data-qr-thumb]').forEach(el => {
      const l = (info.links || []).find(x => x.code === el.dataset.qrThumb);
      if (l) el.innerHTML = GCMQrKit.svg(GCMQrKit.modules(l.short_url, 'H'));
    });
  }

  async function change(code, body, okText) {
    try {
      const j = await api('/shop/qr/' + encodeURIComponent(code), { method: 'PATCH', body: JSON.stringify(body) });
      editing = '';
      await load();
      note(true, okText || (j.changed && j.changed.length ? 'Saved.' : 'No change.'));
    } catch (e) { note(false, e.message); }
  }

  function wire() {
    const mk = $('#qrNew');
    if (mk) mk.onclick = async () => {
      mk.disabled = true;
      try {
        await api('/shop/qr', { method: 'POST', body: JSON.stringify({ label: $('#qrNewLabel').value || 'QR code' }) });
        await load();
        note(true, 'QR code made. Download it as PNG or SVG for printing.');
      } catch (e) { note(false, e.message); mk.disabled = false; }
    };
    document.querySelectorAll('[data-qr-copy]').forEach(b => b.onclick = async () => {
      const l = info.links.find(x => x.code === b.dataset.qrCopy);
      try { await navigator.clipboard.writeText(l.short_url); note(true, 'Link copied.'); } catch (e) { note(false, 'Copy did not work. The link is ' + l.short_url); }
    });
    document.querySelectorAll('[data-qr-png]').forEach(b => b.onclick = () => download(b.dataset.qrPng, 'png'));
    document.querySelectorAll('[data-qr-svg]').forEach(b => b.onclick = () => download(b.dataset.qrSvg, 'svg'));
    document.querySelectorAll('[data-qr-edit]').forEach(b => b.onclick = () => { editing = b.dataset.qrEdit; paint(); const u = $('#qrEditLabel'); if (u) u.focus(); });
    document.querySelectorAll('[data-qr-off]').forEach(b => b.onclick = () => {
      const off = b.dataset.off === '1';
      if (off && !confirm('Turn this QR code off? Scans will go to the Golf Cart Maps home page until you turn it back on.')) return;
      change(b.dataset.qrOff, { disabled: off }, off ? 'Turned off. Scans now go to the Golf Cart Maps home page.' : 'Turned back on.');
    });
    document.querySelectorAll('[data-qr-lock]').forEach(b => b.onclick = () => {
      const lock = b.dataset.lock === '1';
      change(b.dataset.qrLock, { locked: lock }, lock ? 'Locked. The shop can no longer change this QR code.' : 'Unlocked.');
    });
    const ed = $('#qrEdit');
    if (ed) {
      ed.querySelectorAll('input[name=qrMode]').forEach(r => r.onchange = () => { $('#qrEditUrl').hidden = ed.querySelector('input[name=qrMode]:checked').value !== 'custom'; });
      $('#qrEditCancel').onclick = () => { editing = ''; paint(); };
      $('#qrEditSave').onclick = () => {
        const mode = ed.querySelector('input[name=qrMode]:checked').value;
        const body = { label: $('#qrEditLabel').value, target_mode: mode };
        if (mode === 'custom') body.custom_url = $('#qrEditUrl').value;
        change(editing, body, mode === 'custom' ? 'Saved. Scans now go to your link.' : 'Saved. Scans now go to your shop map.');
      };
    }
    ['#qrPopHeadline', '#qrPopMessage', '#qrPopLogo', '#qrPopCode'].forEach(s => { const el = $(s); if (el) el.oninput = el.onchange = preview; });
    const ps = $('#qrPopSave');
    if (ps) ps.onclick = async () => {
      try {
        await api('/shop/qr-popup', { method: 'POST', body: JSON.stringify(popupDraft()) });
        await load();
        note(true, 'Popup saved. New scans show it within about 5 minutes.');
      } catch (e) { note(false, e.message); }
    };
  }

  async function load() {
    const my = ++token;
    try {
      const j = await api('/shop/qr');
      if (my !== token) return;
      info = j;
    } catch (e) {
      const box = $('#qrLinksBody');
      if (box) box.textContent = e.message;
      return;
    }
    paint();
  }
  function ensure(src, name) {
    if (window[name]) return Promise.resolve();
    return new Promise(ok => { const s = document.createElement('script'); s.src = src; s.onload = ok; s.onerror = ok; document.body.appendChild(s); });
  }
  async function bind() {
    if (!$('#qrLinksCard')) return;
    editing = '';
    await Promise.all([ensure('/qrkit.js', 'GCMQrKit'), ensure('/qrpopup.js', 'GCMQrPopup')]);
    load();
  }
  window.GCMQrLinks = { card, bind };
})();
