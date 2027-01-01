"""$1/month paywall: funnel analytics, new copy, auto-renew line, footer links, and the /terms page.

Events go through track.js like every other event. The test records them with
GCM_TRACK_SINK, so nothing is sent anywhere. The price stays $1/month.
"""
import json
import os
import re
import threading
import time
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
A = "[28.9095,-81.9745]"
B = "[28.9330,-81.9590]"
C = "[28.9505,-81.9935]"
D = "[28.9530,-81.9905]"
E = "[28.9080,-82.0110]"
F = "[28.9100,-82.0075]"
G = "[28.8640,-81.9068]"
H = "[28.8580,-81.9070]"
SINK = "window.GCM_TRACK_SINK = (o) => { (window.__pay = window.__pay || []).push(o); };"
VALUES = ["Unlimited routes on cart-legal roads", "Golf course cart policies and course maps", "Public EV chargers near your route"]


class _Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        parts = urlsplit(self.path)
        path = parts.path
        if path == "/map" or path.startswith("/map/"):
            path = "/index.html"
        elif path in ("/terms", "/terms/"):
            path = "/terms.html"
        elif path in ("/privacy", "/privacy/"):
            path = "/privacy.html"
        self.path = path + (("?" + parts.query) if parts.query else "")
        return super().do_GET()


@need_playwright()
class PaywallTracking(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = ThreadingHTTPServer(("127.0.0.1", 0), lambda *a, **k: _Quiet(*a, directory=PUB, **k))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.srv.shutdown()
        cls.srv.server_close()

    def page(self, sink=True):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844})
        if sink:
            ctx.add_init_script(SINK)
        pg = ctx.new_page()
        pg.set_default_timeout(60000)
        errs = []
        pg.on("pageerror", lambda e: errs.append(str(e)))
        pg.errs = errs
        return ctx, pg

    def open_map(self, pg, query="r=villages"):
        pg.goto(self.base + "/map?" + query)
        pg.wait_for_function("window.ready===true && window.REG && REG.id==='villages'", timeout=90000)

    def route(self, pg, a, b):
        return pg.evaluate("testRoute(%s,%s)" % (a, b))

    def pay_events(self, pg):
        return pg.evaluate("(window.__pay||[]).filter(o => String(o.e).indexOf('paywall_')===0).map(o => [o.e, (o.p||{}).trigger])")

    def check_sheet(self, pg, head, cta="Subscribe for $1/month"):
        sheet = pg.inner_text("#paySheet")
        self.assertIn(head, sheet)
        for v in VALUES:
            self.assertIn(v, sheet)
        self.assertEqual(pg.locator("#paySheet .pvals li").count(), 3)
        self.assertIn("Renews monthly at $1. Cancel anytime.", sheet)
        self.assertIn("$1/month", sheet)
        self.assertNotIn("$10", sheet)
        self.assertNotIn("/year", sheet)
        self.assertNotIn("/yr", sheet)
        self.assertNotIn("\u2014", sheet)
        self.assertNotIn("beta", sheet.lower())
        foot = pg.locator("#paySheet .pfoot")
        self.assertEqual(foot.locator("summary").inner_text(), "Restore subscription")
        self.assertEqual(foot.locator('a[href="/terms"]').inner_text(), "Terms of Use")
        self.assertEqual(foot.locator('a[href="/privacy"]').inner_text(), "Privacy Policy")
        if cta:
            self.assertIn(cta, sheet)
        return sheet

    def test_route_limit_funnel_events_and_copy(self):
        ctx, pg = self.page()
        self.open_map(pg)
        for pair in ((A, B), (C, D), (E, F)):
            self.assertTrue(self.route(pg, *pair))
        self.assertEqual(self.pay_events(pg), [])
        self.assertIsNone(self.route(pg, G, H))
        pg.wait_for_selector("#payMapSub")
        sheet = self.check_sheet(pg, "Keep getting cart-legal routes")
        self.assertIn("You have used your 3 free routes.", sheet)
        self.assertEqual(self.pay_events(pg), [["paywall_shown", "route_limit"]])

        # closing with the X is a dismiss
        pg.click("#paySheet .px")
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertEqual(self.pay_events(pg)[-1], ["paywall_dismiss", "route_limit"])

        # reopen, close with the backdrop, reopen, tap Subscribe
        self.assertIsNone(self.route(pg, G, H))
        pg.wait_for_selector("#payMapSub")
        pg.mouse.click(195, 40)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertIsNone(self.route(pg, G, H))
        pg.wait_for_selector("#payMapSub")
        posts = []
        pg.route("**/api/checkout", lambda r: (posts.append(r.request.post_data), r.abort()))
        pg.click("#payMapSub")
        pg.wait_for_timeout(400)
        self.assertEqual(posts, ['{"plan":"map"}'])
        self.assertEqual(self.pay_events(pg), [
            ["paywall_shown", "route_limit"], ["paywall_dismiss", "route_limit"],
            ["paywall_shown", "route_limit"], ["paywall_dismiss", "route_limit"],
            ["paywall_shown", "route_limit"], ["paywall_cta_tap", "route_limit"],
            ["paywall_checkout_start", "route_limit"]])

        # restore keeps the trigger and logs a successful restore
        pg.route("**/api/restore", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "token": "aa.bb", "exp": int(time.time()) + 86400, "plan": "map"})))
        pg.click("#payMapRest summary")
        pg.fill("#payMapEmail", "rider@example.com")
        pg.click("#payMapRestBtn")
        pg.wait_for_selector("#payThanks")
        self.assertEqual(self.pay_events(pg)[-1], ["paywall_restore", "route_limit"])
        self.assertNotIn(["paywall_dismiss", "route_limit"], self.pay_events(pg)[-1:])
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_golf_and_upgrade_link_triggers(self):
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("PAY.mapSheet()")
        pg.wait_for_selector("#payMapSub")
        self.check_sheet(pg, "See every golf course cart policy")
        self.assertEqual(self.pay_events(pg), [["paywall_shown", "golf"]])
        ctx.close()

        ctx, pg = self.page()
        pg.goto(self.base + "/map?r=villages&upgrade=map")
        pg.wait_for_selector("#payMapSub")
        self.check_sheet(pg, "Get unlimited cart-legal routes")
        self.assertEqual(self.pay_events(pg), [["paywall_shown", "upgrade_link"]])
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_chargers_trigger_and_copy(self):
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("setMenu(true)")
        pg.click("#cChg")
        pg.wait_for_selector("#paySub")
        self.check_sheet(pg, "Find chargers near your route")
        self.assertEqual(self.pay_events(pg), [["paywall_shown", "chargers"]])
        posts = []
        pg.route("**/api/checkout", lambda r: (posts.append(r.request.post_data), r.abort()))
        pg.click("#paySub")
        pg.wait_for_timeout(400)
        self.assertEqual(posts, ['{"plan":"map"}'])
        self.assertEqual(self.pay_events(pg)[1:], [["paywall_cta_tap", "chargers"], ["paywall_checkout_start", "chargers"]])
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_purchase_event_after_stripe_return_keeps_the_trigger(self):
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("PAY.mapSheet()")
        pg.wait_for_selector("#payMapSub")
        pg.route("**/api/verify**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps({
            "token": "map.tok", "exp": int(time.time()) + 86400, "plan": "map"})))
        pg.goto(self.base + "/map?r=villages&paid=cs_test_abc&plan=map")
        pg.wait_for_selector("#payThanks")
        self.assertIn(["paywall_purchase", "golf"], self.pay_events(pg))
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_ios_sheet_logs_cta_and_keeps_external_link(self):
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("""() => {
          window.GCM_IOS = true;
          window.__opens = [];
          window.gcmPlug = (n, m, o) => { window.__opens.push({n: n, m: m, o: o}); return Promise.resolve(); };
        }""")
        pg.evaluate("PAY.mapSheet('route_limit')")
        pg.wait_for_selector("#payMapExt")
        self.check_sheet(pg, "Keep getting cart-legal routes", cta="Subscribe on golfcartmap.com ($1/month)")
        pg.click("#payMapExt")
        pg.wait_for_timeout(300)
        self.assertEqual(self.pay_events(pg), [["paywall_shown", "route_limit"], ["paywall_cta_tap", "route_limit"]])
        self.assertEqual(pg.evaluate("window.__opens.length"), 1)
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_opt_out_sends_no_paywall_events(self):
        ctx, pg = self.page(sink=False)
        sent = []
        pg.route("**/api/e", lambda r: (sent.append(r.request.post_data), r.fulfill(status=204, body="")))
        pg.add_init_script("try{localStorage.setItem('gcm-notrack','1')}catch(_){}")
        self.open_map(pg)
        pg.evaluate("PAY.mapSheet()")
        pg.wait_for_selector("#payMapSub")
        pg.wait_for_timeout(300)
        self.assertEqual([s for s in sent if "paywall_" in (s or "")], [])
        ctx.close()

    def test_terms_page(self):
        ctx, pg = self.page()
        resp = pg.goto(self.base + "/terms")
        self.assertEqual(resp.status, 200)
        text = pg.inner_text("main")
        for s in ("Terms of Use", "Golf Cart Maps LLC", "Golf Cart Map Unlimited", "$1 per month",
                  "renews automatically every month", "Renews monthly at $1. Cancel anytime.", "Stripe",
                  "Apple App Store", "posted signs", "local laws", "partner rental shop"):
            self.assertIn(s, text)
        self.assertEqual(pg.locator('a[href="mailto:max@golfcartmap.com"]').count() >= 1, True)
        self.assertEqual(pg.locator('a[href="/privacy"]').count(), 1)
        html = pg.content()
        self.assertNotIn("\u2014", html)
        self.assertNotIn("beta", text.lower())
        self.assertNotRegex(html, r"\(?\d{3}\)?[-. ]\d{3}[-. ]\d{4}")
        self.assertNotRegex(text, r"\$\d+(\.\d\d)?\s*(/|per)\s*(year|yr)")
        ctx.close()


class PaywallSource(unittest.TestCase):
    def read(self, p):
        with open(os.path.join(ROOT, p), encoding="utf-8") as f:
            return f.read()

    def test_analytics_allowlist_has_paywall_events(self):
        lib = self.read("lib/analytics.js")
        for e in ("paywall_shown", "paywall_cta_tap", "paywall_dismiss", "paywall_checkout_start", "paywall_purchase", "paywall_restore"):
            self.assertRegex(lib, r"\n  %s:\s*\['trigger'\]," % e)

    def test_price_stays_one_dollar_a_month(self):
        pay = self.read("public/pay.js")
        self.assertNotRegex(pay, r"\$\d+(\.\d\d)?\s*/\s*(year|yr)|annual")
        self.assertIn("Subscribe for $1/month", pay)
        self.assertIn("Renews monthly at $1. Cancel anytime.", pay)


if __name__ == "__main__":
    unittest.main()
