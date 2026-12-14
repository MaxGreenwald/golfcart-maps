/* Partner admin: rules sign-off log. Each row is a renter who tapped "I've read the local cart
   rules" on a cart's sticker page: when, which cart and code, optional name or initials, and the
   rules version they saw. A record for the shop, not legal advice. CSV export for the files.
   Uses admin.js globals: api, esc, $, scoped. */
(function () {
  let rows = [];
  let token = 0;
  const zone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ''; } catch (e) { return ''; } };
  function when(t) {
    try {
      return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t * 1000));
    } catch (e) { return new Date(t * 1000).toLocaleString(); }
  }
  function csvHref() {
    const p = '/shop/signoffs?format=csv&tz=' + encodeURIComponent(zone());
    return '/api/partner' + (typeof scoped === 'function' ? scoped(p) : p);
  }
  function fileName() {
    const d = new Date();
    const pad = n => String(n).padStart(2, '0');
    return 'rules-signoffs-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.csv';
  }
  function card() {
    return '<div class="card" id="signoffCard"><h2>Rules sign-offs</h2>' +
      '<p class="muted">When a renter scans a cart sticker, the cart page shows your town\u2019s cart rules and your own rules. ' +
      'Renters can tap \u201CI\u2019ve read the local cart rules\u201D and add a name or initials. Each tap is saved here with the cart, time, and the exact rules version shown. ' +
      'It is a record that the rules were shown, not legal advice and not a signed contract.</p>' +
      '<p><a class="btn alt" id="soCsv" href="' + esc(csvHref()) + '" download="' + esc(fileName()) + '">Download CSV</a> <span class="muted" id="soState"></span></p>' +
      '<table id="soTable"><thead><tr><th>When</th><th>Cart</th><th>Name or initials</th><th>Rules version</th></tr></thead>' +
      '<tbody id="soRows"><tr><td colspan="4" class="muted">Loading sign-offs\u2026</td></tr></tbody></table></div>';
  }
  function paint() {
    const body = $('#soRows');
    if (body) {
      body.innerHTML = rows.length ? rows.slice(0, 200).map(r => '<tr data-signoff="' + esc(r.id) + '">' +
        '<td>' + esc(when(r.signed_at)) + '</td>' +
        '<td>' + (r.cart ? 'Cart ' + esc(r.cart) : '<span class="muted">No cart</span>') + '<div class="muted">Code <code>' + esc(r.code) + '</code></div></td>' +
        '<td>' + (r.name ? esc(r.name) : '<span class="muted">Not given</span>') + '</td>' +
        '<td><code title="' + esc(r.rules_text) + '">' + esc(r.rules_version) + '</code></td></tr>').join('')
        : '<tr><td colspan="4" class="muted">No sign-offs yet. They show up after renters scan a cart sticker.</td></tr>';
    }
    const st = $('#soState');
    if (st) st.textContent = rows.length === 1 ? '1 sign-off saved.' : rows.length + ' sign-offs saved.' + (rows.length > 200 ? ' The newest 200 show here; the CSV has all of them.' : '');
    const a = $('#soCsv');
    if (a) a.href = csvHref();
  }
  async function load() {
    const my = ++token;
    try {
      const j = await api('/shop/signoffs');
      if (my !== token) return;
      rows = j.signoffs || [];
    } catch (e) { rows = []; }
    paint();
  }
  function bind() { if ($('#signoffCard')) load(); }
  window.GCMSignoffs = { card, bind };
})();
