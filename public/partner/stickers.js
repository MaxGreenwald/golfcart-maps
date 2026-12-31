/* Partner admin: Order stickers card (shop) and Sticker orders card (super admin).
   A shop picks a sticker type, size and copies, ticks which QR links and cart codes to print, sees a
   live proof (logo, QR, cart number) and the price, and sends a request. Nothing is charged: Golf
   Cart Maps approves and places the order (lib/partner_stickers.js, lib/stickermule.js).
   Uses admin.js globals: api, esc, $, loadQrKit. Price math: /stickerprice.js (GCMStickerPrice). */
(function () {
  const P = () => window.GCMStickerPrice;
  const PROOF_PX = { '2x2': 120, '3x3': 170, '4x4': 220 };
  let info = null;
  const st = { product: 'vinyl', size: '3x3', copies: 10, picked: new Set(), ship_name: '', ship_address: '', ship_phone: '', notes: '' };

  function when(t) {
    try { return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(t * 1000)); }
    catch (e) { return new Date(t * 1000).toDateString(); }
  }
  const key = it => it.kind + ':' + it.ref;

  /** One sticker proof as SVG: brand band with logo and name, the QR, and the cart number or label. */
  function proofSvg(o) {
    const K = window.GCMQrKit;
    const color = (K && K.hexColor(o.color)) || '#14b8c4';
    const ink = K ? K.bandInk(color) : '#ffffff';
    const logo = K ? K.safeLogo(o.logo) : '';
    const rows = K ? K.modules(o.url, 'H') : [];
    const n = rows.length || 1;
    const qr = 176, qx = (300 - qr) / 2, qy = 74, cell = qr / (n + 2);
    let d = '';
    for (let r = 0; r < rows.length; r++) for (let c = 0; c < n; c++) {
      if (rows[r][c] === '1') d += 'M' + (qx + (c + 1) * cell).toFixed(2) + ' ' + (qy + (r + 1) * cell).toFixed(2) + 'h' + cell.toFixed(2) + 'v' + cell.toFixed(2) + 'h-' + cell.toFixed(2) + 'z';
    }
    const name = String(o.name || 'Golf cart rentals');
    const label = String(o.label || '');
    const nameX = logo ? 62 : 18;
    return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300" role="img" aria-label="Sticker proof: ' + esc(label) + '">' +
      '<defs><clipPath id="pc' + o.idx + '"><rect x="4" y="4" width="292" height="292" rx="26"/></clipPath></defs>' +
      '<g clip-path="url(#pc' + o.idx + ')"><rect width="300" height="300" fill="#ffffff"/>' +
      '<rect width="300" height="62" fill="' + color + '"/>' +
      (logo ? '<rect x="14" y="11" width="40" height="40" rx="8" fill="#ffffff"/><image x="16" y="13" width="36" height="36" preserveAspectRatio="xMidYMid meet" href="' + esc(logo) + '"/>' : '') +
      '<text x="' + nameX + '" y="38" font-family="Nunito,system-ui,sans-serif" font-weight="800" font-size="19" fill="' + ink + '" textLength="' + Math.min(232, Math.max(40, name.length * 10.5)) + '" lengthAdjust="spacingAndGlyphs">' + esc(name.slice(0, 26)) + '</text>' +
      '<rect x="' + qx + '" y="' + qy + '" width="' + qr + '" height="' + qr + '" fill="#ffffff"/><path fill="#000000" d="' + d + '"/>' +
      '<text x="150" y="282" text-anchor="middle" font-family="Nunito,system-ui,sans-serif" font-weight="900" font-size="24" fill="#0b3c50">' + esc(label.slice(0, 22)) + '</text></g>' +
      '<rect x="4" y="4" width="292" height="292" rx="26" fill="none" stroke="#94a3b8" stroke-width="2" stroke-dasharray="6 5"/></svg>';
  }

  function card() {
    return '<div class="card" id="stickerCard"><h2>Order stickers</h2>' +
      '<p class="muted">Pick a sticker, choose which QR codes and carts to print, and check the proof. Send the request and Golf Cart Maps confirms the price and ships them. Nothing is charged now.</p>' +
      '<div id="stickerBody" class="muted">Loading sticker options...</div></div>';
  }

  function allTargets() {
    const t = (info && info.targets) || { qr: [], carts: [] };
    return [...t.qr, ...t.carts];
  }
  function pickedItems() { return allTargets().filter(it => st.picked.has(key(it))); }

  function quoteNow() {
    const n = pickedItems().length;
    if (!P()) return { error: 'Prices did not load' };
    return P().quote({ product: st.product, size: st.size, copies: st.copies, designs: n, markup_pct: info.catalog.markup_pct });
  }

  function targetList() {
    const t = info.targets;
    const row = it => '<label class="sticker-pick"><input type="checkbox" data-sticker-pick="' + esc(key(it)) + '"' + (st.picked.has(key(it)) ? ' checked' : '') + '> ' + esc(it.label) +
      (it.kind === 'qr' ? ' <span class="muted">' + esc(it.url.replace(/^https?:\/\//, '')) + '</span>' : '') + '</label>';
    const qr = t.qr.length ? t.qr.map(row).join('') : '<p class="muted">No QR codes yet. Make one on the QR codes card.</p>';
    const carts = t.carts.length
      ? '<label class="sticker-pick"><input type="checkbox" id="stickerAllCarts"' + (t.carts.every(c => st.picked.has(key(c))) ? ' checked' : '') + '> <b>All ' + t.carts.length + ' carts</b></label>' +
        '<div class="sticker-carts">' + t.carts.map(row).join('') + '</div>'
      : '<p class="muted">No cart codes yet. Make them under Fleet stickers.</p>';
    return '<h3 class="dash-h">QR codes</h3>' + qr + '<h3 class="dash-h">Carts (one sticker per cart, with its own code)</h3>' + carts;
  }

  function ordersTable() {
    const os = info.orders || [];
    if (!os.length) return '<p class="muted" id="stickerNoOrders">No sticker requests yet.</p>';
    return '<table id="stickerOrders"><thead><tr><th>Sent</th><th>Stickers</th><th>Price</th><th>Status</th></tr></thead><tbody>' + os.map(o =>
      '<tr data-order="' + esc(o.id) + '"><td>' + esc(when(o.created_at)) + '</td><td>' + o.total_stickers + ' x ' + esc(o.size_label) + ' ' + esc(o.product_label.toLowerCase()) +
      '<div class="muted">' + o.designs + ' design' + (o.designs === 1 ? '' : 's') + ', ' + o.copies + ' cop' + (o.copies === 1 ? 'y' : 'ies') + ' each</div></td><td>' + esc(P().dollars(o.total_cents)) + '</td>' +
      '<td><span class="pill' + (o.status === 'cancelled' ? ' off' : '') + '">' + esc(o.status_label) + '</span>' + (o.tracking ? '<div class="muted">Tracking: ' + esc(o.tracking) + '</div>' : '') + '</td></tr>').join('') + '</tbody></table>';
  }

  function body() {
    const c = info.catalog;
    const canOrder = info.role === 'owner' || info.role === 'super';
    return '<div class="sticker-grid"><div>' +
      '<fieldset class="qr-mode" id="stickerProducts"><legend><b>Sticker type</b></legend>' + c.products.map(p =>
        '<label><input type="radio" name="stickerProduct" value="' + esc(p.id) + '"' + (st.product === p.id ? ' checked' : '') + '> ' + esc(p.label) + ' <span class="muted">' + esc(p.blurb) + '</span></label>').join('') + '</fieldset>' +
      '<label>Size</label><div class="mode-row" id="stickerSizes">' + c.sizes.map(s =>
        '<button type="button" class="btn alt' + (st.size === s.id ? ' on' : '') + '" data-sticker-size="' + esc(s.id) + '">' + esc(s.label) + '</button>').join('') + '</div>' +
      '<label for="stickerCopies">Copies of each sticker</label><select id="stickerCopies">' + c.copies.map(n =>
        '<option value="' + n + '"' + (st.copies === n ? ' selected' : '') + '>' + n + '</option>').join('') + '</select>' +
      '<div id="stickerTargets">' + targetList() + '</div>' +
      '</div><div><h3 class="dash-h">Proof</h3><div id="stickerProof" class="sticker-proof" aria-live="polite"></div>' +
      '<div id="stickerPrice" class="sticker-price" aria-live="polite"></div></div></div>' +
      '<h3 class="dash-h">Ship to</h3>' +
      '<div class="row"><div><label for="stickerShipName">Name</label><input id="stickerShipName" maxlength="80" value="' + esc(st.ship_name) + '"></div>' +
      '<div><label for="stickerShipPhone">Phone (optional)</label><input id="stickerShipPhone" inputmode="tel" maxlength="20" value="' + esc(st.ship_phone) + '"></div></div>' +
      '<label for="stickerShipAddress">Address</label><textarea id="stickerShipAddress" maxlength="300" placeholder="Street, city, state, ZIP">' + esc(st.ship_address) + '</textarea>' +
      '<label for="stickerNotes">Notes (optional)</label><input id="stickerNotes" maxlength="500" value="' + esc(st.notes) + '" placeholder="Need them by a date? Tell us here.">' +
      '<div id="stickerMsg" class="msg hidden" role="status"></div>' +
      (canOrder ? '<p><button class="btn" type="button" id="stickerSend">Send sticker request</button></p>' : '<p class="muted">Only the shop owner can order stickers.</p>') +
      '<h3 class="dash-h">Your sticker requests</h3><div id="stickerOrderList">' + ordersTable() + '</div>';
  }

  function live() {
    const items = pickedItems();
    const proof = $('#stickerProof');
    const priceBox = $('#stickerPrice');
    if (!proof || !priceBox) return;
    const s = info.shop || {};
    const px = PROOF_PX[st.size] || 170;
    if (!items.length) proof.innerHTML = '<p class="muted" id="stickerProofEmpty">Tick a QR code or a cart to see its sticker.</p>';
    else {
      const show = items.slice(0, 4);
      proof.innerHTML = show.map((it, i) => '<figure class="sticker-fig" style="width:' + px + 'px" data-proof="' + esc(key(it)) + '">' +
        proofSvg({ idx: i, name: s.name, color: s.color, logo: s.logo_url, url: it.url, label: it.label }) + '</figure>').join('') +
        (items.length > show.length ? '<p class="muted">and ' + (items.length - show.length) + ' more</p>' : '') +
        '<p class="muted">Shown at relative size: ' + esc(P().SIZES[st.size].label) + '. Dashed line is the cut.</p>';
    }
    const q = quoteNow();
    if (q.error) priceBox.innerHTML = '<p class="muted" id="stickerPriceNote">' + esc(q.error) + '</p>';
    else {
      const v = q.quote;
      priceBox.innerHTML = '<p class="sticker-total"><b id="stickerTotal">' + esc(P().dollars(v.total_cents)) + '</b></p>' +
        '<p class="muted">' + v.total_stickers + ' stickers (' + v.designs + ' design' + (v.designs === 1 ? '' : 's') + ' x ' + v.copies + '), about ' + esc(P().dollars(v.unit_price_cents)) + ' each. Golf Cart Maps confirms the final price before printing. Nothing is charged now.</p>';
    }
    const btn = $('#stickerSend');
    if (btn) btn.disabled = !!q.error;
  }

  function msg(ok, text) {
    const m = $('#stickerMsg');
    if (!m) return;
    m.className = 'msg ' + (ok ? 'ok' : 'err');
    m.textContent = text;
  }

  function wire() {
    const root = $('#stickerCard');
    root.querySelectorAll('input[name=stickerProduct]').forEach(r => r.onchange = () => { st.product = r.value; live(); });
    root.querySelectorAll('[data-sticker-size]').forEach(b => b.onclick = () => {
      st.size = b.dataset.stickerSize;
      root.querySelectorAll('[data-sticker-size]').forEach(x => x.classList.toggle('on', x === b));
      live();
    });
    $('#stickerCopies').onchange = e => { st.copies = +e.target.value; live(); };
    root.querySelectorAll('[data-sticker-pick]').forEach(c => c.onchange = () => {
      if (c.checked) st.picked.add(c.dataset.stickerPick); else st.picked.delete(c.dataset.stickerPick);
      const all = $('#stickerAllCarts');
      if (all) all.checked = info.targets.carts.every(x => st.picked.has(key(x)));
      live();
    });
    const all = $('#stickerAllCarts');
    if (all) all.onchange = () => {
      for (const c of info.targets.carts) { if (all.checked) st.picked.add(key(c)); else st.picked.delete(key(c)); }
      root.querySelectorAll('.sticker-carts [data-sticker-pick]').forEach(x => { x.checked = all.checked; });
      live();
    };
    for (const [id, k] of [['stickerShipName', 'ship_name'], ['stickerShipAddress', 'ship_address'], ['stickerShipPhone', 'ship_phone'], ['stickerNotes', 'notes']]) {
      const el = $('#' + id);
      if (el) el.oninput = () => { st[k] = el.value; };
    }
    const send = $('#stickerSend');
    if (send) send.onclick = async () => {
      send.disabled = true;
      try {
        const j = await api('/shop/stickers', { method: 'POST', body: JSON.stringify({
          product: st.product, size: st.size, copies: st.copies,
          items: pickedItems().map(it => ({ kind: it.kind, ref: it.ref })),
          ship_name: st.ship_name, ship_address: st.ship_address, ship_phone: st.ship_phone, notes: st.notes,
        }) });
        info.orders = [j.order, ...(info.orders || [])];
        $('#stickerOrderList').innerHTML = ordersTable();
        msg(true, 'Sticker request sent: ' + j.order.total_stickers + ' stickers, ' + P().dollars(j.order.total_cents) + '. We will confirm before printing.');
      } catch (e) {
        msg(false, e.message);
      } finally {
        send.disabled = !!quoteNow().error;
      }
    };
  }

  async function bind() {
    const box = $('#stickerBody');
    if (!box) return;
    try {
      const [j] = await Promise.all([api('/shop/stickers'), loadQrKit()]);
      info = j;
      if (!$('#stickerBody')) return;
      $('#stickerBody').classList.remove('muted');
      $('#stickerBody').innerHTML = body();
      wire();
      live();
    } catch (e) {
      box.textContent = 'Sticker options could not load: ' + e.message;
    }
  }

  window.GCMStickers = { card, bind, proofSvg };

  // ---- Super admin: every sticker request, with the steps to fulfill it ----
  let adminInfo = null;
  const NEXT = {
    requested: [['approved', 'Approve', ''], ['cancelled', 'Cancel', 'warn']],
    approved: [['sent_to_printer', 'Send to printer', ''], ['cancelled', 'Cancel', 'warn']],
    sent_to_printer: [['shipped', 'Mark shipped', '']],
  };
  function adminCard() {
    return '<div class="card" id="stickerAdminCard"><h2>Sticker orders</h2><div id="stickerAdminBody" class="muted">Loading sticker orders...</div></div>';
  }
  function adminBody() {
    const pr = adminInfo.printer || {};
    const rows = (adminInfo.orders || []).map(o => {
      const acts = (NEXT[o.status] || []).map(([to, label, cls]) =>
        '<button class="btn ' + (cls || 'alt') + ' qr-small" type="button" data-so="' + esc(o.id) + '" data-to="' + to + '">' +
        esc(to === 'sent_to_printer' && !pr.stickermule ? 'Mark sent to printer' : label) + '</button>').join(' ');
      return '<tr data-admin-order="' + esc(o.id) + '"><td><b>' + esc(o.shop_name || o.shop_id) + '</b><div class="muted">' + esc(when(o.created_at)) + ' by ' + esc(o.created_by) + '</div></td>' +
        '<td>' + o.total_stickers + ' x ' + esc(o.size_label) + ' ' + esc(o.product_label.toLowerCase()) + '<div class="muted">' + esc(o.items.map(i => i.label).join(', ')) + '</div>' +
        (o.notes ? '<div class="muted">Note: ' + esc(o.notes) + '</div>' : '') + '</td>' +
        '<td>' + esc(o.ship_name) + '<div class="muted rp-note">' + esc(o.ship_address) + '</div>' + (o.ship_phone ? '<div class="muted">' + esc(o.ship_phone) + '</div>' : '') + '</td>' +
        '<td><b>' + esc(P().dollars(o.total_cents)) + '</b><div class="muted">cost ' + esc(P().dollars(o.base_cents)) + ' + ' + o.markup_pct + '%</div></td>' +
        '<td><span class="pill' + (o.status === 'cancelled' ? ' off' : '') + '">' + esc(o.status_label) + '</span>' +
        (o.printer ? '<div class="muted">' + esc(o.printer === 'manual' ? 'Placed by hand' : 'Sticker Mule ' + o.printer_ref) + '</div>' : '') +
        (o.tracking ? '<div class="muted">Tracking: ' + esc(o.tracking) + '</div>' : '') + '</td>' +
        '<td><div class="ex-actions qr-actions">' + acts +
        (o.status === 'sent_to_printer' ? '<input class="qr-small" data-tracking="' + esc(o.id) + '" placeholder="Tracking (optional)">' : '') +
        '<button class="btn alt qr-small" type="button" data-so-files="' + esc(o.id) + '">Print files</button></div></td></tr>';
    }).join('');
    return '<p class="msg" id="stickerPrinterState">' + esc(pr.text || '') + '</p>' +
      '<p class="muted">Markup on new orders: ' + adminInfo.markup_pct + '% (STICKER_MARKUP_PCT). Base costs are estimates in /stickerprice.js until the printer confirms them.</p>' +
      '<div id="stickerAdminMsg" class="msg hidden" role="status"></div>' +
      (rows ? '<table id="stickerAdminTable"><thead><tr><th>Shop</th><th>Order</th><th>Ship to</th><th>Price</th><th>Status</th><th></th></tr></thead><tbody>' + rows + '</tbody></table>'
        : '<p class="muted" id="stickerAdminNone">No sticker requests yet.</p>');
  }

  /** Print sheet: each design once at its real size, for uploading to the printer by hand. */
  function filesHtml(o) {
    const inches = (P().SIZES[o.size] || { inches: 3 }).inches;
    const figs = o.items.map((it, i) => '<figure style="width:' + inches + 'in;height:' + inches + 'in">' +
      proofSvg({ idx: i, name: o.shop_name, color: o.color, logo: o.logo_url, url: it.url, label: it.label }) + '<figcaption>' + esc(it.label) + '</figcaption></figure>').join('');
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Sticker files ' + esc(o.id) + '</title><style>' +
      'body{margin:0;font:700 13px Nunito,system-ui,sans-serif;color:#0b3c50}.bar{padding:12px 16px;border-bottom:1px solid #cfe7ea;display:flex;gap:12px;align-items:center}' +
      '.bar button{border:0;border-radius:10px;padding:8px 12px;background:#14b8c4;color:#fff;font:800 14px system-ui}' +
      '.grid{display:flex;flex-wrap:wrap;gap:.3in;padding:.3in}figure{margin:0 0 .3in}figure svg{width:100%;height:100%;display:block}figcaption{text-align:center;margin-top:4px}' +
      '@media print{.bar{display:none}}@page{size:letter;margin:.4in}</style></head><body>' +
      '<div class="bar"><span>' + esc(o.shop_name) + ': ' + o.items.length + ' designs at ' + esc(o.size_label) + ', ' + o.copies + ' copies each.</span><button type="button" onclick="print()">Print or save as PDF</button></div>' +
      '<div class="grid">' + figs + '</div></body></html>';
  }

  async function adminLoad() {
    adminInfo = await api('/admin/sticker-orders');
    const box = $('#stickerAdminBody');
    if (!box) return;
    box.classList.remove('muted');
    box.innerHTML = adminBody();
    box.querySelectorAll('[data-so]').forEach(b => b.onclick = async () => {
      const id = b.dataset.so;
      const t = box.querySelector('[data-tracking="' + id + '"]');
      const payload = { status: b.dataset.to };
      if (t && t.value.trim()) payload.tracking = t.value.trim();
      b.disabled = true;
      try {
        await api('/admin/sticker-orders/' + encodeURIComponent(id), { method: 'POST', body: JSON.stringify(payload) });
        await adminLoad();
      } catch (e) {
        const m = $('#stickerAdminMsg');
        m.className = 'msg err';
        m.textContent = e.message;
        b.disabled = false;
      }
    });
    box.querySelectorAll('[data-so-files]').forEach(b => b.onclick = () => {
      const o = adminInfo.orders.find(x => x.id === b.dataset.soFiles);
      const w = window.open('', 'gcm-sticker-files');
      if (!w || !o) return;
      w.document.open(); w.document.write(filesHtml(o)); w.document.close();
    });
  }
  async function adminBind() {
    if (!$('#stickerAdminBody')) return;
    try { await loadQrKit(); await adminLoad(); }
    catch (e) { $('#stickerAdminBody').textContent = 'Sticker orders could not load: ' + e.message; }
  }
  window.GCMStickerAdmin = { card: adminCard, bind: adminBind, filesHtml };
})();
