/* Partner admin: Rack cards and dash placards card.
   Print-ready pages (CSS page size, Print or save as PDF): a 4 x 9 in rack card and a 5 x 7 in dash
   placard with the shop's logo, color and name, one QR code, and the main cart rules for the shop's
   town. The rules come from GET /shop/printables (lib/partner_printables.js reads region rule data);
   this file never writes rule text of its own.
   Builders are pure (node tests load them); card() and bind() use admin.js globals: api, esc, $, loadQrKit. */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  root.GCMPrintables = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  const KINDS = {
    rack_card: { label: 'Rack card', w: 4, h: 9, size: '4 x 9 in' },
    placard: { label: 'Dash placard', w: 5, h: 7, size: '5 x 7 in' },
  };
  const e = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /**
   * A full print page. o: { kind, shop, region, rules, target, kit } where kit is GCMQrKit and
   * rules is the /shop/printables rules object ({ lines, cite, state }).
   */
  function pieceHtml(o) {
    const k = KINDS[o.kind];
    if (!k) throw new Error('Unknown print size');
    const kit = o.kit;
    const shop = o.shop || {};
    const name = String(shop.name || 'Golf cart rentals');
    const color = kit.hexColor(shop.color) || '#14b8c4';
    const ink = kit.bandInk(color);
    const logo = kit.safeLogo(shop.logo_url);
    const url = o.target && o.target.url;
    if (!url) throw new Error('Pick a QR code first');
    const qr = kit.svg(kit.modules(url, 'H'));
    const town = o.region ? (o.region.short || o.region.name) : '';
    const rules = (o.rules && o.rules.lines) || [];
    const law = o.rules && o.rules.cite ? 'Law: ' + o.rules.cite + (o.rules.state ? ' (' + o.rules.state + ')' : '') : '';
    const phone = String(shop.phone || '').replace(/\D/g, '');
    const phoneText = phone.length === 10 ? '(' + phone.slice(0, 3) + ') ' + phone.slice(3, 6) + '-' + phone.slice(6) : '';
    const rack = o.kind === 'rack_card';
    const css =
      '*{box-sizing:border-box}body{margin:0;font:700 14px/1.3 Nunito,system-ui,sans-serif;color:#0b3c50;background:#eef6f7}' +
      '.bar{display:flex;gap:10px;align-items:center;justify-content:space-between;padding:12px 16px;background:#fff;border-bottom:1px solid #cfe7ea}' +
      '.bar button{border:0;border-radius:12px;padding:10px 14px;font:800 14px system-ui;background:#14b8c4;color:#fff;cursor:pointer}' +
      '.hint{margin:0;font-size:13px;font-weight:600}' +
      '.sheet{width:' + k.w + 'in;height:' + k.h + 'in;margin:18px auto;background:#fff;overflow:hidden;display:flex;flex-direction:column;box-shadow:0 2px 14px #0b3c5030}' +
      '.band{background:' + color + ';color:' + ink + ';padding:' + (rack ? '.18in' : '.12in') + ' .22in;display:flex;gap:.14in;align-items:center}' +
      '.band img{width:.62in;height:.62in;object-fit:contain;border-radius:.1in;background:#fff;padding:.04in}' +
      '.band h1{margin:0;font-size:' + (rack ? '.27in' : '.3in') + ';line-height:1.1}' +
      '.body{flex:1;min-height:0;padding:' + (rack ? '.2in .26in' : '.12in .26in') + ';display:flex;flex-direction:column;justify-content:space-around;gap:.12in}' +
      '.lead{margin:0;font-size:' + (rack ? '.22in' : '.19in') + ';font-weight:900;line-height:1.15}' +
      '.qr{display:flex;flex-direction:column;align-items:center}.qr svg{width:' + (rack ? '2.9in' : '1.9in') + ';height:' + (rack ? '2.9in' : '1.9in') + '}' +
      '.qr p{margin:.04in 0 0;font-size:.15in;text-align:center;font-weight:800}' +
      '.rules h2{margin:0 0 .06in;font-size:.2in}.rules ul{margin:0;padding-left:.2in}.rules li{margin:0 0 .06in;font-size:' + (rack ? '.16in' : '.14in') + '}' +
      '.law{font-size:.11in;font-weight:600;color:#3e6270;margin:.04in 0 0}' +
      '.foot{padding:.1in .24in;border-top:1px solid #cfe7ea;display:flex;justify-content:space-between;font-size:.12in}' +
      '@media print{body{background:#fff}.bar{display:none}.sheet{margin:0;box-shadow:none}}' +
      '@page{size:' + k.w + 'in ' + k.h + 'in;margin:0}';
    const qrBlock = '<div class="qr">' + qr + '<p>Scan for the legal roads, rides and a route back</p></div>';
    const rulesBlock = '<div class="rules"><h2>Cart rules' + (town ? ' in ' + e(town) : '') + '</h2><ul>' + rules.map(l => '<li>' + e(l) + '</li>').join('') + '</ul>' +
      (law ? '<p class="law">' + e(law) + '</p>' : '') + '</div>';
    const main = rack
      ? '<p class="lead">' + e(town ? 'Your golf cart map for ' + town : 'Your golf cart map') + '</p>' + qrBlock + rulesBlock
      : '<p class="lead">' + e(town ? 'Cart rules and your map for ' + town : 'Cart rules and your map') + '</p>' + qrBlock + rulesBlock;
    return '<!doctype html><html lang="en"><head><meta charset="utf-8"><title>' + e(k.label) + ' · ' + e(name) + '</title><style>' + css + '</style></head><body>' +
      '<div class="bar"><p class="hint">' + e(k.label) + ', ' + e(k.size) + '. Print at 100% scale, or save as PDF from the print dialog.</p><button type="button" id="doPrint">Print or save as PDF</button></div>' +
      '<div class="sheet" data-kind="' + e(o.kind) + '"><div class="band">' + (logo ? '<img alt="" src="' + e(logo) + '">' : '') + '<h1>' + e(name) + '</h1></div>' +
      '<div class="body">' + main + '</div>' +
      '<div class="foot"><span>' + e(phoneText ? 'Call us: ' + phoneText : name) + '</span><span>golfcartmap.com</span></div></div>' +
      '<script>document.getElementById("doPrint").onclick=function(){window.print();};</' + 'script></body></html>';
  }

  let info = null;
  function card() {
    return '<div class="card" id="printablesCard"><h2>Rack cards and dash placards</h2>' +
      '<p class="muted">Print-ready cards with your logo, a QR code, and the main cart rules for your town. Print them at 100% or save a PDF for a print shop.</p>' +
      '<div id="printablesBody" class="muted">Loading...</div></div>';
  }
  function body() {
    const t = info.targets || [];
    const r = info.rules || { lines: [] };
    const town = info.region ? (info.region.short || info.region.name) : 'your town';
    return '<label for="printTarget">QR code on the card</label><select id="printTarget">' + t.map((x, i) =>
      '<option value="' + i + '">' + e(x.label) + ' (' + e(x.url.replace(/^https?:\/\//, '')) + ')</option>').join('') + '</select>' +
      '<p class="muted">Rules that print, from Golf Cart Maps road rules for ' + e(town) + ' (' + (info.shop.vehicle === 'lsv' ? 'LSV' : 'golf cart') + ' shop):</p>' +
      '<ul id="printRules">' + r.lines.map(l => '<li>' + e(l) + '</li>').join('') + '</ul>' +
      (r.cite ? '<p class="muted" id="printLaw">Law: ' + e(r.cite) + '</p>' : '') +
      '<p class="ex-actions"><button class="btn" type="button" data-print-kind="rack_card">Rack card (4 x 9 in)</button>' +
      '<button class="btn" type="button" data-print-kind="placard">Dash placard (5 x 7 in)</button></p>' +
      '<div id="printMsg" class="msg hidden" role="status"></div>';
  }
  async function bind() {
    const box = typeof document !== 'undefined' && document.querySelector('#printablesBody');
    if (!box) return;
    try {
      const [j] = await Promise.all([api('/shop/printables'), loadQrKit()]);
      info = j;
      box.classList.remove('muted');
      box.innerHTML = body();
      box.querySelectorAll('[data-print-kind]').forEach(b => b.onclick = () => {
        const target = info.targets[+document.querySelector('#printTarget').value] || info.targets[0];
        const w = window.open('', 'gcm-print-' + b.dataset.printKind);
        const m = document.querySelector('#printMsg');
        if (!w) { m.className = 'msg err'; m.textContent = 'Allow pop-ups to open the print page.'; return; }
        w.document.open();
        w.document.write(pieceHtml({ kind: b.dataset.printKind, shop: info.shop, region: info.region, rules: info.rules, target, kit: window.GCMQrKit }));
        w.document.close();
      });
    } catch (err) {
      box.textContent = 'Print cards could not load: ' + err.message;
    }
  }
  return { KINDS, pieceHtml, card, bind };
});
