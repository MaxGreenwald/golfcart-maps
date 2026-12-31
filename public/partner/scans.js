/* Partner admin: Scan dashboard card (Max, Dec 14 2026).
   Scans per QR sticker by day (30 or 90 days), how many visits that began on a sticker went on to
   search a route, unlocks per fleet cart, and the Monday digest preview. Numbers come from
   /api/partner/shop/scans and /shop/digest (lib/partner_scans.js). Visits are counted, never people.
   Uses admin.js globals: api, esc, $, me. */
(function () {
  const COLORS = ['#14b8c4', '#0b6e86', '#f59e0b', '#8b5cf6', '#ef4444'];
  const OTHER = '#94a3b8';
  const CART_ROWS = 10;
  let range = 30;
  let report = null;
  let token = 0;
  let showAllCarts = false;
  let isSuper = false;

  const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const pretty = d => { const p = String(d).split('-'); return MON[+p[1] - 1] + ' ' + +p[2]; };
  const num = n => Number(n || 0).toLocaleString('en-US');

  function card() {
    return `<div class="card" id="scanCard"><h2>Scan dashboard</h2>
      <p class="muted">How often your stickers get scanned, which ones, and how many of those visits went on to search a route. We count visits, never people. Days are UTC.</p>
      <div id="scanBody" class="muted">Loading scans...</div>
    </div>`;
  }

  /** Stacked bars by day: the five busiest stickers get a color, the rest share grey. */
  function chart(r) {
    const top = r.links.filter(l => l.scans > 0).slice(0, COLORS.length);
    const rest = r.links.filter(l => !top.includes(l));
    const cols = r.daily.map((d, i) => {
      const parts = top.map(l => l.series[i]);
      const other = rest.reduce((n, l) => n + l.series[i], 0);
      return { day: d.day, parts, other, total: d.scans };
    });
    const max = Math.max(1, ...cols.map(c => c.total));
    const W = 720, H = 200, L = 34, B = 22, T = 8, R = 6;
    const pw = W - L - R, ph = H - T - B;
    const bw = pw / cols.length;
    const y = v => T + ph - (v / max) * ph;
    let bars = '';
    cols.forEach((c, i) => {
      let acc = 0;
      const x = L + i * bw + bw * 0.12, w = Math.max(1, bw * 0.76);
      const seg = (v, color) => { if (!v) return; const y1 = y(acc + v), y0 = y(acc); bars += `<rect x="${x.toFixed(2)}" y="${y1.toFixed(2)}" width="${w.toFixed(2)}" height="${Math.max(0, y0 - y1).toFixed(2)}" fill="${color}"></rect>`; acc += v; };
      c.parts.forEach((v, k) => seg(v, COLORS[k]));
      seg(c.other, OTHER);
      bars += `<rect x="${(L + i * bw).toFixed(2)}" y="${T}" width="${bw.toFixed(2)}" height="${ph}" fill="transparent"><title>${esc(pretty(c.day))}: ${c.total} scan${c.total === 1 ? '' : 's'}</title></rect>`;
    });
    const mid = cols[Math.floor(cols.length / 2)].day;
    const axis = `<line x1="${L}" y1="${y(0)}" x2="${W - R}" y2="${y(0)}" stroke="#cfe7ea"></line>
      <text x="${L - 6}" y="${y(0) + 4}" text-anchor="end" font-size="11" fill="#557">0</text>
      <text x="${L - 6}" y="${y(max) + 4}" text-anchor="end" font-size="11" fill="#557">${max}</text>
      <text x="${L}" y="${H - 6}" font-size="11" fill="#557">${esc(pretty(cols[0].day))}</text>
      <text x="${L + pw / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="#557">${esc(pretty(mid))}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end" font-size="11" fill="#557">${esc(pretty(cols[cols.length - 1].day))}</text>`;
    const legend = top.map((l, k) => `<span class="scan-key"><i style="background:${COLORS[k]}"></i>${esc(l.label)}</span>`).join('') +
      (rest.some(l => l.scans > 0) ? `<span class="scan-key"><i style="background:${OTHER}"></i>Other stickers</span>` : '');
    return `<svg id="scanChart" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Scans per day, last ${r.days} days, ${r.totals.scans} in total">${axis}${bars}</svg>
      <div class="scan-legend">${legend}</div>`;
  }

  function linkTable(r) {
    if (!r.links.length) return '<p class="muted" id="scanNone">No QR codes yet. Make one in the QR codes card below and put it on your carts.</p>';
    return `<h3 class="dash-h">By sticker</h3><table id="scanLinks"><thead><tr><th>Sticker</th><th>Scans</th><th>Then searched a route</th><th>All time</th></tr></thead><tbody>
      ${r.links.map(l => `<tr data-code="${esc(l.code)}"><td><b>${esc(l.label)}</b>${l.disabled ? ' <span class="pill off">Turned off</span>' : ''}</td>
        <td>${num(l.scans)}</td><td>${num(l.routes)}${l.scans ? ' <span class="muted">(' + Math.min(100, Math.round(l.routes / l.scans * 100)) + '%)</span>' : ''}</td><td>${num(l.scans_all_time)}</td></tr>`).join('')}
      </tbody></table>`;
  }

  function cartTable(r) {
    if (!r.carts.length) return '';
    const rows = showAllCarts ? r.carts : r.carts.slice(0, CART_ROWS);
    return `<h3 class="dash-h">By cart</h3>
      <p class="muted">Each cart sticker carries its own code, so a cart's number is how many times that code unlocked your map.</p>
      <table id="scanCarts"><thead><tr><th>Cart</th><th>Unlocks</th><th>All time</th></tr></thead><tbody>
      ${rows.map(c => `<tr><td><b>${esc(c.cart)}</b></td><td>${num(c.unlocks)}</td><td>${num(c.unlocks_all_time)}</td></tr>`).join('')}
      </tbody></table>
      ${r.carts.length > CART_ROWS ? `<p><button class="btn alt" type="button" id="scanCartsMore">${showAllCarts ? 'Show fewer carts' : 'Show all ' + r.carts.length + ' carts'}</button></p>` : ''}`;
  }

  function paint() {
    const box = $('#scanBody');
    if (!box || !report) return;
    box.classList.remove('muted');
    const r = report;
    box.innerHTML = `
      <div class="mode-row" id="scanRange">${[30, 90].map(d => `<button type="button" class="btn alt${d === range ? ' on' : ''}" data-range="${d}">Last ${d} days</button>`).join('')}</div>
      <div class="stats">
        <div class="stat"><b id="scanTotal">${num(r.totals.scans)}</b><span>Sticker scans</span></div>
        <div class="stat"><b id="scanRoutes">${num(r.totals.routes)}</b><span>Then searched a route${r.totals.scans ? ' (' + r.totals.route_rate + '%)' : ''}</span></div>
        <div class="stat"><b>${num(r.totals.unlocks)}</b><span>Cart code unlocks</span></div>
        <div class="stat"><b>${r.links.filter(l => l.scans > 0).length}</b><span>Stickers scanned</span></div>
      </div>
      ${r.totals.scans ? chart(r) : '<p class="muted" id="scanEmpty">No scans in this period yet. They show up here the day after a renter scans a sticker.</p>'}
      ${linkTable(r)}
      ${cartTable(r)}
      <div id="digestBox"></div>
      <p class="msg hidden" id="scanMsg" role="status"></p>`;
    wire();
    digestShell();
  }

  function note(ok, text) {
    const m = $('#scanMsg');
    if (!m) return;
    m.className = 'msg ' + (ok ? 'ok' : 'err');
    m.textContent = text;
  }

  function wire() {
    document.querySelectorAll('#scanRange [data-range]').forEach(b => b.onclick = () => { range = +b.dataset.range; load(); });
    const more = $('#scanCartsMore');
    if (more) more.onclick = () => { showAllCarts = !showAllCarts; paint(); };
  }

  // ---- Monday digest preview ----
  function digestShell() {
    const host = $('#digestBox');
    if (!host) return;
    host.innerHTML = `<h3 class="dash-h">Your Monday summary</h3>
      <p class="muted">Every Monday we can email you last week's scans, your top stickers and your busiest carts. Preview it any time.</p>
      <p class="ex-actions"><button class="btn" type="button" id="digestSee">See this week's digest</button>
        <a class="btn alt" id="digestFull" href="#" target="_blank" rel="noopener" hidden>Open full page</a>
        ${isSuper ? '<button class="btn alt" type="button" id="digestAll">All shops this week</button>' : ''}</p>
      <div id="digestOut"></div>`;
    $('#digestSee').onclick = () => showDigest('');
    const all = $('#digestAll');
    if (all) all.onclick = showAll;
  }

  async function showDigest(shopId) {
    const out = $('#digestOut');
    out.innerHTML = '<p class="muted">Building the preview...</p>';
    const q = shopId ? '?shop_id=' + encodeURIComponent(shopId) : '';
    try {
      const j = await api('/shop/digest' + q);
      const canPref = j.role !== 'staff';
      out.innerHTML = `<p class="msg" id="digestState">${esc(j.email && j.email.on ? 'The Monday email is on.' : (j.email && j.email.reason) || 'The weekly email is off for now.')} <b>Subject:</b> ${esc(j.subject)}</p>
        ${canPref && !shopId ? `<label><input type="checkbox" id="digestOn"${j.off ? '' : ' checked'}> Email me this every Monday (once Golf Cart Maps turns the weekly email on)</label>` : ''}
        <iframe id="digestFrame" title="This week's digest" sandbox="" style="width:100%;height:560px;border:1px solid var(--line);border-radius:12px;background:#fff"></iframe>`;
      $('#digestFrame').srcdoc = j.html;
      const full = $('#digestFull');
      if (full) { full.href = '/api/partner/shop/digest?format=html' + (shopId ? '&shop_id=' + encodeURIComponent(shopId) : ''); full.hidden = false; }
      const on = $('#digestOn');
      if (on) on.onchange = async () => {
        try { await api('/shop/digest-pref', { method: 'POST', body: JSON.stringify({ off: !on.checked }) }); note(true, on.checked ? 'Saved. You will get the Monday email once it is turned on.' : 'Saved. You will not get the Monday email.'); }
        catch (e) { on.checked = !on.checked; note(false, e.message); }
      };
    } catch (e) { out.innerHTML = ''; note(false, e.message); }
  }

  async function showAll() {
    const out = $('#digestOut');
    out.innerHTML = '<p class="muted">Loading every shop...</p>';
    try {
      const j = await api('/shop/digests');
      out.innerHTML = `<table id="digestShops"><thead><tr><th>Shop</th><th>Scans (last week)</th><th>Then searched a route</th><th>Would send</th><th></th></tr></thead><tbody>
        ${j.shops.map(s => `<tr><td><b>${esc(s.name)}</b></td><td>${num(s.digest.scans.now)} <span class="muted">(${num(s.digest.scans.before)} before)</span></td><td>${num(s.digest.routes.now)}</td>
          <td>${s.off ? 'Turned off by shop' : !s.has_owner ? 'No owner email' : s.digest.has_activity ? 'Yes' : 'No scans yet'}</td>
          <td><button class="btn alt" type="button" data-digest-shop="${esc(s.id)}">Preview</button></td></tr>`).join('')}</tbody></table><div id="digestOne"></div>`;
      out.querySelectorAll('[data-digest-shop]').forEach(b => b.onclick = async () => {
        const host = $('#digestOne');
        host.innerHTML = '<p class="muted">Building the preview...</p>';
        try {
          const d = await api('/shop/digest?shop_id=' + encodeURIComponent(b.dataset.digestShop));
          host.innerHTML = `<p class="msg"><b>Subject:</b> ${esc(d.subject)}</p><iframe title="Digest preview" sandbox="" style="width:100%;height:560px;border:1px solid var(--line);border-radius:12px;background:#fff"></iframe>`;
          host.querySelector('iframe').srcdoc = d.html;
        } catch (e) { host.innerHTML = ''; note(false, e.message); }
      });
    } catch (e) { out.innerHTML = ''; note(false, e.message); }
  }

  async function load() {
    const my = ++token;
    try {
      const j = await api('/shop/scans?days=' + range);
      if (my !== token) return;
      report = j;
    } catch (e) {
      const box = $('#scanBody');
      if (box) box.textContent = e.message;
      return;
    }
    paint();
  }

  function bind() {
    if (!$('#scanCard')) return;
    showAllCarts = false;
    isSuper = typeof me !== 'undefined' && !!(me && me.user && me.user.super);
    load();
  }
  window.GCMScans = { card, bind };
})();
