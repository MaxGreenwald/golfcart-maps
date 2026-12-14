/* Partner admin: texts and review requests. Settings (welcome and reminder texts, quiet hours,
   Google review link and the "how was it?" gate), the message log, and renter feedback.
   Texting stays off until Golf Cart Maps turns on a provider; until then the log shows each message
   as "Would send". Uses admin.js globals: api, esc, $. */
(function () {
  const STATUS = {
    would_send: ['', 'Would send'], sent: ['ok', 'Sent'], queued: ['', 'Waiting'], sending: ['', 'Sending'],
    failed: ['off', 'Failed'], suppressed: ['off', 'Opted out'], late: ['', 'Skipped, too late'],
    rate_limited: ['off', 'Skipped, limit'], cancelled: ['', 'Cancelled'], received: ['', 'Reply received'],
  };
  const KIND = { welcome: 'Welcome text', reminder: 'Reminder text', review: 'Review request', optout: 'Replied STOP', optin: 'Replied START' };
  const DELAYS = [15, 30, 60, 120, 240];
  let info = { settings: null, sms: { on: false, reason: '' }, mail: { on: false }, rows: [], fb: { up: 0, down: 0, items: [] } };
  let token = 0;

  function when(t) {
    try {
      return new Intl.DateTimeFormat('en-US', { hour: 'numeric', minute: '2-digit', weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(t * 1000));
    } catch (e) { return new Date(t * 1000).toLocaleString(); }
  }
  function delayLabel(m) { return m < 60 ? m + ' minutes' : (m / 60) + (m === 60 ? ' hour' : ' hours'); }

  function card() {
    return '<div class="card" id="textingCard"><h2>Texts and review requests</h2>' +
      '<p class="muted">Text renters a welcome and a "head back soon" reminder, then ask renters for a Google review. Renters only get texts if you check the box when you add them, and every text says how to reply STOP.</p>' +
      '<p class="msg" id="txState"></p>' +
      '<div id="txForm"><p class="muted">Loading…</p></div>' +
      '<h3 style="margin:18px 0 6px">Message log</h3>' +
      '<table id="txTable"><thead><tr><th>When</th><th>Message</th><th>Status</th></tr></thead><tbody id="txRows"><tr><td colspan="3" class="muted">Loading…</td></tr></tbody></table>' +
      '<h3 style="margin:18px 0 6px">Renter feedback</h3>' +
      '<p class="muted" id="fbSummary"></p><div id="fbList"></div></div>';
  }

  function formHtml(s) {
    const delays = DELAYS.map(m => '<option value="' + m + '"' + (s.review_delay_min === m ? ' selected' : '') + '>' + delayLabel(m) + ' after return</option>').join('');
    const via = [['off', 'Off'], ['text', 'By text'], ['email', 'By email']].map(o => '<option value="' + o[0] + '"' + (s.review_via === o[0] ? ' selected' : '') + '>' + o[1] + '</option>').join('');
    return '<label class="tx-row"><input type="checkbox" id="txWelcome"' + (s.welcome_text ? ' checked' : '') + '> Text a welcome with the map link when you add a renter</label>' +
      '<label class="tx-row"><input type="checkbox" id="txRemind"' + (s.remind_text ? ' checked' : '') + '> Text a reminder before the return time (set how many minutes in Return reminders)</label>' +
      '<div class="row"><div><label for="txQuietStart">No texts after</label><input id="txQuietStart" type="time" value="' + esc(s.quiet_start) + '"></div>' +
      '<div><label for="txQuietEnd">No texts before</label><input id="txQuietEnd" type="time" value="' + esc(s.quiet_end) + '"></div></div>' +
      '<p class="muted">Texts that come due in quiet hours wait until they end. Quiet hours use the renter\'s time zone.</p>' +
      '<h3 style="margin:14px 0 6px">Google review requests</h3>' +
      '<div class="row"><div><label for="txReviewVia">Ask renters for a review</label><select id="txReviewVia">' + via + '</select></div>' +
      '<div><label for="txReviewDelay">When</label><select id="txReviewDelay">' + delays + '</select></div></div>' +
      '<label for="txReviewUrl">Your Google review link</label>' +
      '<input id="txReviewUrl" inputmode="url" autocomplete="off" placeholder="https://g.page/r/..." value="' + esc(s.review_url) + '">' +
      '<p class="muted">In Google Business Profile, open "Ask for reviews" and copy the link. Review requests apply to renters you add from now on.</p>' +
      '<label class="tx-row"><input type="checkbox" id="txGate"' + (s.review_gate ? ' checked' : '') + '> Ask "how was it?" first: thumbs up goes to Google, thumbs down goes privately to you. Off by default: every renter gets the Google review link, with a private note to you beside it. The Google policy discourages review gating, so leave this off unless you accept that risk.</label>' +
      '<p><button class="btn" id="saveTexting" type="button">Save texting settings</button></p><p class="msg" id="txNote" hidden></p>';
  }

  function stateText() {
    const bits = [];
    bits.push(info.sms.on ? 'Texting is on.' : (info.sms.reason || 'Text messages are off for now.') + ' Texts are saved below as "Would send" so you can see exactly what renters will get.');
    if (info.settings && info.settings.review_via === 'email' && !(info.mail && info.mail.on)) bits.push('Renter email is off for now, so review emails also show as "Would send".');
    return bits.join(' ');
  }

  function rowsHtml() {
    const rows = info.rows || [];
    if (!rows.length) return '<tr><td colspan="3" class="muted">No messages yet. Add a renter with a phone number and the text box checked.</td></tr>';
    return rows.map(r => {
      const st = STATUS[r.status] || ['', r.status];
      const kind = (KIND[r.kind] || r.kind) + (r.kind === 'review' ? (r.channel === 'email' ? ' (email)' : ' (text)') : '');
      const preview = r.body ? '<div class="muted" style="white-space:pre-wrap;word-break:break-word">' + esc(r.body.length > 240 ? r.body.slice(0, 240) + '…' : r.body) + '</div>' : '';
      return '<tr data-msg="' + esc(r.kind) + '"><td>' + esc(when(r.status === 'queued' ? r.send_at : (r.done_at || r.created_at))) + '</td>' +
        '<td><b>' + esc(kind) + '</b> to ' + esc(r.renter_name || 'renter') + (r.to ? ' <span class="muted">' + esc(r.to) + '</span>' : '') + preview + '</td>' +
        '<td><span class="pill ' + st[0] + '" data-status="' + esc(r.status) + '">' + esc(st[1]) + '</span>' + (r.reason ? '<div class="muted">' + esc(r.reason) + '</div>' : '') + '</td></tr>';
    }).join('');
  }

  function feedbackHtml() {
    const f = info.fb || { up: 0, down: 0, items: [] };
    const sum = $('#fbSummary');
    if (sum) sum.textContent = (f.up + f.down)
      ? 'Last 90 days: ' + f.up + ' thumbs up, ' + f.down + ' thumbs down.'
      : 'No answers yet. When review requests go out, thumbs-down notes show up here.';
    if (!f.items.length) return '';
    return '<table id="fbTable"><thead><tr><th>When</th><th>What the renter said</th></tr></thead><tbody>' + f.items.map(i =>
      '<tr><td>' + esc(when(i.at)) + '</td><td><b>' + esc(i.first_name || 'A renter') + '</b><div style="white-space:pre-wrap;word-break:break-word">' + esc(i.feedback) + '</div>' +
      (i.contact ? '<div class="muted">Reach them at ' + esc(i.contact) + '</div>' : '') + '</td></tr>').join('') + '</tbody></table>';
  }

  function paint() {
    const st = $('#txState');
    if (st) st.textContent = stateText();
    const form = $('#txForm');
    if (form && info.settings && !form.dataset.ready) { form.innerHTML = formHtml(info.settings); form.dataset.ready = '1'; wire(); }
    const rows = $('#txRows');
    if (rows) rows.innerHTML = rowsHtml();
    const fb = $('#fbList');
    if (fb) fb.innerHTML = feedbackHtml();
  }

  // A note inside the card (the page-wide flash redraws everything and would wipe unsaved edits).
  function note(ok, text) {
    const n = $('#txNote');
    if (!n) return;
    n.hidden = false;
    n.className = 'msg ' + (ok ? 'ok' : 'err');
    n.textContent = text;
  }

  function wire() {
    const save = $('#saveTexting');
    if (!save) return;
    save.onclick = async () => {
      try {
        const j = await api('/shop/texting', { method: 'POST', body: JSON.stringify({
          welcome_text: $('#txWelcome').checked, remind_text: $('#txRemind').checked,
          quiet_start: $('#txQuietStart').value, quiet_end: $('#txQuietEnd').value,
          review_via: $('#txReviewVia').value, review_delay_min: Number($('#txReviewDelay').value),
          review_url: $('#txReviewUrl').value, review_gate: $('#txGate').checked,
        }) });
        info.settings = j.settings;
        note(true, 'Texting settings saved');
        await refresh();
      } catch (e) { note(false, e.message); }
    };
  }

  async function refresh() {
    const my = ++token;
    try {
      const [s, l, f] = await Promise.all([api('/shop/texting'), api('/shop/texting/log'), api('/shop/feedback')]);
      if (my !== token) return;
      info = { settings: s.settings, sms: s.sms, mail: s.mail, rows: l.rows || [], fb: { up: f.up || 0, down: f.down || 0, items: f.items || [] } };
    } catch (e) {
      const st = $('#txState');
      if (st) { st.className = 'msg'; st.textContent = 'Texting settings could not load right now. ' + e.message; }
      return;
    }
    paint();
  }

  function bind() { if ($('#textingCard')) refresh(); }

  window.GCMTexting = { card, bind, refresh };
})();
