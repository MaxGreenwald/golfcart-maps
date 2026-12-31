"""Signed-out /partner/ is a marketing page. Signed-in admin hides it.

The login card keeps its ids. The landing does not invent counts, quotes, or a waiver.
"""
import functools
import http.server
import os
import re
import socketserver
import threading
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
SHOTS = os.environ.get("SHOTS_DIR")

COUNT = re.compile(
    r"\b\d[\d,]*\+?\s+(?:[\w&;-]+\s+){0,3}?(?:towns|regions|guides|states|cities|communities)\b",
    re.I,
)


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as handle:
        return handle.read()


class PartnerLandingSource(unittest.TestCase):
    def test_signed_out_markup_and_signed_in_hide(self):
        html = read("public/partner/index.html")
        admin = read("public/partner/admin.js")
        self.assertIn('id="partnerLanding"', html)
        self.assertIn('id="loginMount"', html)
        self.assertIn('id="plHeroTitle"', html)
        self.assertIn("Turn every cart into your branded local guide.", html)
        self.assertIn("Works on any phone", html)
        self.assertIn("Set up in minutes", html)
        self.assertNotIn("Free to get started", html)
        self.assertNotIn("Live in 5 minutes", html)
        self.assertIn("No app download required for renters", html)
        self.assertIn("Drivers can still open the city map free, with no account.", html)
        self.assertIn("What your renters see, and what you get", html)
        self.assertIn("Everything included", html)
        self.assertIn("How it works", html)
        self.assertIn('data-scroll-login', html)
        self.assertIn("Posted signs always take precedence over the map.", html)
        self.assertIn("not a waiver", html)
        self.assertIn("body.signed-in #partnerLanding{display:none", html)
        self.assertIn("body:not(.signed-in) #app{display:none}", html)
        self.assertIn("function setPortalMode", admin)
        self.assertIn("function bindLandingCtas", admin)
        self.assertIn("land.hidden = !!signedIn", admin)
        self.assertIn("bindLandingCtas();", admin)
        self.assertIn("mount.innerHTML = html", admin)
        self.assertIn('document.title = signedIn ? \'Partner admin · Golf Cart Maps\'', admin)
        ids = re.findall(r'\sid="([^"]+)"', html)
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        self.assertEqual(dupes, [])
        for src in ("/partner/stickers.js", "/partner/printables.js", "/partner/admin.js"):
            self.assertEqual(html.count('src="%s"' % src), 1, src)

    def test_login_card_ids_unchanged(self):
        admin = read("public/partner/admin.js")
        login = admin[admin.find("function loginView"):admin.find("function superView")]
        for bit in (
            'id="login"', 'id="loginEmail"', 'id="emailLogin"', 'id="emailLoginForm"',
            'id="googleStart"', 'href="/api/partner/auth/start"', 'id="devLogin"',
            'id="devEmail"', 'id="inviteTok"', "You opened a shop claim link",
            "Email me a sign-in link", "Continue with Google", "Sign in (mock)",
        ):
            self.assertIn(bit, login, bit)

    def test_no_banned_words_or_counts(self):
        html = read("public/partner/index.html")
        admin = read("public/partner/admin.js")
        landing = html[html.find('id="partnerLanding"'):html.find('<main id="app">')]
        for label, text in (("landing", landing), ("page", html)):
            self.assertIsNone(re.search(r"(?i)\bbeta\b", text), label)
            self.assertNotIn("\u2014", text, label)
            self.assertIsNone(re.search(r"(?i)verified", text), label)
            self.assertEqual(COUNT.findall(text), [], label)
        # New portal-mode helpers stay free of the same words.
        helper = admin[admin.find("function setPortalMode"):admin.find("function rentalCard")]
        self.assertIsNone(re.search(r"(?i)\bbeta\b", helper))
        self.assertNotIn("\u2014", helper)
        self.assertIsNone(re.search(r"(?i)verified", helper))


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        parts = urlsplit(self.path)
        path = parts.path
        if path.rstrip("/") == "/partner":
            path = "/partner/index.html"
        self.path = path + (("?" + parts.query) if parts.query else "")
        return super().do_GET()


class _S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def _shot(page, name):
    if not SHOTS:
        return
    os.makedirs(SHOTS, exist_ok=True)
    page.screenshot(path=os.path.join(SHOTS, name), full_page=True)


def _contrast(page):
    return page.evaluate(
        """() => {
          function lum(c) {
            const m = String(c).match(/[\\d.]+/g);
            if (!m) return 1;
            const ch = m.slice(0, 3).map(v => {
              v = Number(v) / 255;
              return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
            });
            return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
          }
          function contrast(a, b) {
            const x = lum(a), y = lum(b);
            const hi = Math.max(x, y), lo = Math.min(x, y);
            return (hi + 0.05) / (lo + 0.05);
          }
          function bg(el) {
            let e = el;
            while (e) {
              const c = getComputedStyle(e).backgroundColor;
              const m = c && c.match(/[\\d.]+/g);
              if (m && (m.length < 4 || Number(m[3]) > 0.2)) return c;
              e = e.parentElement;
            }
            return 'rgb(255,255,255)';
          }
          const pick = (sel) => {
            const el = document.querySelector(sel);
            const cs = getComputedStyle(el);
            return contrast(cs.color, bg(el));
          };
          return {
            title: pick('#plHeroTitle'),
            lede: pick('.pl-lede'),
            trust: pick('.pl-trust li'),
            card: pick('.pl-card h3'),
            login: pick('#login h2'),
            muted: pick('#login .muted'),
            cta: pick('.pl-cta'),
            bottom: pick('#plBottomTitle'),
          };
        }"""
    )


@need_playwright()
class PartnerLandingBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()

    @classmethod
    def tearDownClass(cls):
        cls.pw.stop()
        cls.srv.shutdown()

    def _engines(self):
        found = []
        for name in ("chromium", "webkit"):
            try:
                browser = getattr(self.pw, name).launch()
            except Exception:
                continue
            found.append((name, browser))
        self.assertTrue(found, "no browser launched")
        return found

    def test_signed_out_layout_and_signed_in_hides_it(self):
        gate = {"user": None}

        def me():
            return {"user": gate["user"], "dev_auth": False, "google": True, "email_login": True}

        def handle(route):
            path = urlsplit(route.request.url).path
            if path == "/api/partner/auth/me":
                return route.fulfill(json=me())
            if path == "/api/partner/auth/logout":
                gate["user"] = None
                return route.fulfill(json={"ok": True})
            if path.startswith("/api/partner/shop"):
                return route.fulfill(status=404, json={"error": "no shop"})
            return route.fallback()

        browsers = self._engines()
        try:
            for name, browser in browsers:
                for width, height, shot in ((1280, 900, name == "chromium"), (390, 844, name == "chromium")):
                    ctx = browser.new_context(viewport={"width": width, "height": height})
                    for host in ("fonts.googleapis.com", "fonts.gstatic.com"):
                        ctx.route("**://%s/**" % host, lambda route: route.abort())
                    ctx.route("**/api/partner/**", handle)
                    page = ctx.new_page()
                    gate["user"] = None
                    page.goto(self.base + "/partner/", wait_until="domcontentloaded")
                    page.wait_for_selector("#login #loginEmail")
                    self.assertTrue(page.locator("#partnerLanding").is_visible())
                    self.assertIn("Turn every cart into your branded local guide.", page.inner_text("#plHeroTitle"))
                    trust = page.inner_text(".pl-trust")
                    self.assertIn("Works on any phone", trust)
                    self.assertIn("Set up in minutes", trust)
                    self.assertNotIn("Free to get started", trust)
                    self.assertNotIn("Live in 5 minutes", trust)
                    self.assertIn("Email me a sign-in link", page.inner_text("#login"))
                    self.assertEqual(page.locator("#googleStart").get_attribute("href"), "/api/partner/auth/start")
                    self.assertNotIn("Partner admin", page.inner_text("header h1"))
                    slack = page.evaluate("() => document.documentElement.scrollWidth - document.documentElement.clientWidth")
                    self.assertLessEqual(slack, 1, "%s %d overflow %s" % (name, width, slack))
                    ratios = _contrast(page)
                    for key, value in ratios.items():
                        self.assertGreaterEqual(value, 4.5, "%s %d %s %s" % (name, width, key, value))
                    page.locator("[data-scroll-login]").click()
                    page.wait_for_function("() => document.activeElement && document.activeElement.id === 'loginEmail'")
                    if shot and width == 1280:
                        _shot(page, "partner-landing-desktop.png")
                    if shot and width == 390:
                        _shot(page, "partner-landing-mobile.png")
                    if name == "chromium" and width == 1280:
                        gate["user"] = {"email": "owner@shop.example", "name": "", "super": False}
                        page.goto(self.base + "/partner/", wait_until="domcontentloaded")
                        page.wait_for_selector("#createShopCard")
                        self.assertTrue(page.locator("#partnerLanding").is_hidden())
                        self.assertEqual(page.locator("#login").count(), 0)
                        self.assertIn("Partner admin", page.inner_text("header h1"))
                        self.assertIn("owner@shop.example", page.inner_text("#who"))
                        _shot(page, "partner-admin-signed-in.png")
                        page.locator("#logoutBtn").click()
                        page.wait_for_selector("#login #loginEmail")
                        self.assertTrue(page.locator("#partnerLanding").is_visible())
                        self.assertEqual(page.locator("#createShopCard").count(), 0)
                        page.goto(self.base + "/partner/?invite=tok123", wait_until="domcontentloaded")
                        page.wait_for_selector("#login .msg")
                        self.assertIn("shop claim link", page.inner_text("#login"))
                        page.wait_for_function(
                            "() => (document.getElementById('googleStart') || {}).href.includes('invite=tok123')"
                        )
                    ctx.close()
        finally:
            for _name, browser in browsers:
                browser.close()


if __name__ == "__main__":
    unittest.main()
