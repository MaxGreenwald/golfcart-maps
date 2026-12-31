"""Shared helpers for recording feature clips from local PR worktrees (no prod, no email)."""
import json, os, re, sys, time, importlib.util
from urllib.parse import urlsplit

OUT = "/workspace/gcm/engineer/qr_videos/clips"
SHOP_NAME = "Tidepool Carts"
DEALER_NAME = "Tidepool Cart Sales"
SLUG = "tidepool"
BASE = "https://golfcartmap.com"   # every request to it is answered by the local server; nothing leaves the box
LOCAL = {"url": None}


def use_local(url):
    LOCAL["url"] = url.rstrip("/")

OWNER = "owner@example.com"
PHONE = dict(viewport={"width": 390, "height": 844}, device_scale_factor=1,
             record_video_size={"width": 780, "height": 1688}, is_mobile=True, has_touch=False,
             user_agent="Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1")
DESK = dict(viewport={"width": 1000, "height": 562}, device_scale_factor=1,
            record_video_size={"width": 1920, "height": 1080})

TAP_JS = r"""
(() => {
  window.GCM_TRACK_SINK = function(){};
  const add = () => {
    if (!document.body) return setTimeout(add, 50);
    const st = document.createElement('style');
    st.textContent = '.__tap{position:fixed;z-index:2147483647;width:44px;height:44px;margin:-22px 0 0 -22px;border-radius:50%;background:rgba(255,200,0,.45);border:3px solid rgba(255,170,0,.9);pointer-events:none;animation:__tp .7s ease-out forwards}@keyframes __tp{from{transform:scale(.4);opacity:1}to{transform:scale(1.6);opacity:0}}';
    document.head.appendChild(st);
    document.addEventListener('pointerdown', e => { const d = document.createElement('div'); d.className='__tap'; d.style.left=e.clientX+'px'; d.style.top=e.clientY+'px'; document.body.appendChild(d); setTimeout(()=>d.remove(), 800); }, true);
  };
  add();
})();
"""

ALLOW_HOSTS = ("127.0.0.1", "localhost", "tile.openstreetmap.org")


def guard(ctx):
    """Only local traffic and OSM map tiles (GET). Everything else is aborted: no prod, no analytics."""
    def h(route):
        u = urlsplit(route.request.url)
        host = u.hostname or ""
        if u.scheme in ("data", "blob"):
            return route.continue_()
        if host in ("127.0.0.1", "localhost"):
            return route.continue_()
        if host == "golfcartmap.com" and LOCAL["url"]:
            target = LOCAL["url"] + u.path + (("?" + u.query) if u.query else "")
            hdrs = {k: v for k, v in route.request.all_headers().items() if not k.startswith(":") and k not in ("host",)}
            resp = route.fetch(url=target, headers=hdrs, max_redirects=0)
            return route.fulfill(response=resp)
        if host.endswith("tile.openstreetmap.org") and route.request.method == "GET":
            return route.continue_(headers={**route.request.headers, "user-agent": "GolfCartMap-local-demo/1.0"})
        if route.request.method == "GET" and re.search(r"(unpkg\.com|jsdelivr\.net|cdnjs|fonts\.(googleapis|gstatic)\.com)", host):
            return route.continue_()
        return route.abort()
    ctx.route("**/*", h)
    ctx.add_init_script(TAP_JS)


def load_dev(worktree):
    sys.path.insert(0, os.path.join(worktree, "tests"))
    import partner_dev_server as pds
    return pds


class Clip:
    """Records pages with a CDP screencast at device resolution (crisp), frames + epoch times."""
    def __init__(self, browser, name, kind="phone", **extra):
        import shutil
        self.name = name
        self.dir = os.path.join(OUT, name)
        shutil.rmtree(self.dir, ignore_errors=True)
        os.makedirs(self.dir, exist_ok=True)
        opts = dict(PHONE if kind == "phone" else DESK)
        opts.pop("record_video_size")
        opts.update(extra)
        self.kind = kind
        self.size = (int(opts["viewport"]["width"] * opts["device_scale_factor"]), int(opts["viewport"]["height"] * opts["device_scale_factor"]))
        opts.setdefault("service_workers", "block")
        self.ctx = browser.new_context(**opts)
        guard(self.ctx)
        self.pages = []   # list of dicts {frames: [(t, file)]}
        self.marks = []
        self._n = 0

    def _rec(self, p):
        idx = len(self.pages)
        info = {"frames": []}
        self.pages.append(info)
        cdp = self.ctx.new_cdp_session(p)
        def on_frame(ev):
            import base64
            self._n += 1
            fn = os.path.join(self.dir, "p%d_%05d.jpg" % (idx, self._n))
            with open(fn, "wb") as f:
                f.write(base64.b64decode(ev["data"]))
            info["frames"].append((ev["metadata"].get("timestamp") or time.time(), fn))
            try:
                cdp.send("Page.screencastFrameAck", {"sessionId": ev["sessionId"]})
            except Exception:
                pass
        cdp.on("Page.screencastFrame", on_frame)
        cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": self.size[0], "maxHeight": self.size[1], "everyNthFrame": 1})
        p._gcm_idx = idx
        p._gcm_clip = self
        return p

    def page(self, record=True):
        p = self.ctx.new_page()
        if record:
            self._rec(p)
        return p

    def adopt(self, p):
        return self._rec(p)

    def mark(self, p, label):
        self.marks.append({"page": p._gcm_idx, "label": label, "t": time.time()})
        self.check(p, label)

    def check(self, p, label):
        try:
            hits = p.evaluate(r"""() => { const out = []; const vh = innerHeight, vw = innerWidth;
              const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
              for (let n = w.nextNode(); n; n = w.nextNode()) { if (!/\u2014|127\.0\.0\.1|localhost/.test(n.nodeValue)) continue;
                const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect();
                if (b.width && b.bottom > 0 && b.top < vh && b.right > 0 && b.left < vw) out.push(n.nodeValue.trim().slice(0, 80)); }
              document.querySelectorAll('input,textarea').forEach(i => { if (/127\.0\.0\.1|localhost/.test(i.value)) out.push('INPUT ' + i.value.slice(0, 60)); });
              return out; }""")
            if hits:
                print("VISIBLE-TEXT WARNING", self.name, label, hits)
        except Exception:
            pass

    def close(self):
        self.ctx.close()
        meta = {"kind": self.kind, "size": self.size, "pages": self.pages, "marks": self.marks}
        with open(os.path.join(self.dir, "meta.json"), "w") as f:
            json.dump(meta, f, indent=1)
        return meta


def _chk(p, label):
    c = getattr(p, "_gcm_clip", None)
    if c:
        c.check(p, label)


def slow_type(p, sel, text, delay=60):
    p.click(sel)
    p.fill(sel, "")
    p.type(sel, text, delay=delay)
    _chk(p, "type " + sel)


def sign_in_ctx(ctx_page, base):
    ctx_page.goto(base + "/partner", wait_until="domcontentloaded")
    ctx_page.evaluate("""async (email) => {
      const r = await fetch('/api/partner/auth/dev', {method:'POST', headers:{'content-type':'application/json'}, body: JSON.stringify({email, expect: email})});
      if (!r.ok) throw new Error('sign in failed ' + r.status);
    }""", OWNER)


def email_page(clip, subject, html, to="renter@example.com", frm="Tidepool Carts via Golf Cart Map"):
    """Desktop page showing a rendered email template (local preview only, nothing is sent)."""
    import html as H
    p = clip.page()
    wrap = f"""<!doctype html><html><body style="margin:0;background:#eef2f5;font-family:Inter,system-ui,sans-serif">
<div style="max-width:760px;margin:28px auto;background:#fff;border-radius:14px;box-shadow:0 4px 24px rgba(0,0,0,.12);overflow:hidden">
<div style="background:#0b3c50;color:#fff;padding:10px 18px;font-size:13px;letter-spacing:.04em">EMAIL PREVIEW &middot; local template render, not sent</div>
<div style="padding:16px 20px;border-bottom:1px solid #e3e8ec;font-size:15px;color:#33505e">
<div><b>From:</b> {H.escape(frm)}</div><div><b>To:</b> {H.escape(to)}</div>
<div style="margin-top:8px;font-size:19px;color:#0b3c50"><b>{H.escape(subject)}</b></div></div>
<iframe id="em" style="width:100%;height:520px;border:0"></iframe></div>
<script>document.getElementById('em').srcdoc = {json.dumps(html)};</script></body></html>"""
    p.set_content(wrap)
    p.wait_for_timeout(600)
    return p


def node_json(worktree, script):
    import subprocess
    out = subprocess.run(["node", "--input-type=module", "-e", script], capture_output=True, text=True, cwd=worktree, check=True)
    return json.loads(out.stdout)


def glide(p, dy, steps=None):
    """Scroll by dy CSS px in small steps so the recording looks smooth."""
    steps = steps or max(6, int(abs(dy) / 25))
    for i in range(steps):
        p.evaluate("d => window.scrollBy(0, d)", dy / steps)
        p.wait_for_timeout(25)
    _chk(p, "glide")


def glide_to(p, sel, block="start", offset=10):
    """Smoothly scroll the target's nearest scrollable container (page or bottom sheet)."""
    info = p.evaluate("""([s, b, o]) => {
      const el = document.querySelector(s); let sc = el.parentElement;
      while (sc && sc !== document.body) { const st = getComputedStyle(sc); if (/(auto|scroll)/.test(st.overflowY) && sc.scrollHeight > sc.clientHeight) break; sc = sc.parentElement; }
      const page = !sc || sc === document.body;
      const box = page ? {top: 0, height: innerHeight} : sc.getBoundingClientRect();
      const r = el.getBoundingClientRect();
      const dy = b === 'center' ? (r.top + r.height / 2) - (box.top + box.height / 2) : r.top - box.top - o;
      if (!page) { window.__gsc = sc; } else { window.__gsc = null; }
      return dy; }""", [sel, block, offset])
    steps = max(6, int(abs(info) / 25))
    for i in range(steps):
        p.evaluate("d => (window.__gsc || window).scrollBy(0, d)", info / steps)
        p.wait_for_timeout(25)
    _chk(p, "glide_to " + sel)
