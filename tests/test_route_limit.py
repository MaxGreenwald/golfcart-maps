"""Consumer map: 3 completed routes, then the $1/month sheet.

Web checkout starts Stripe. The native iOS app shows an external link to
https://golfcartmap.com/?upgrade=map plus Restore subscription, and does not
call checkout inside the WebView. A partner shop visit stores a 7-day pass
that keeps the main map unlimited until that pass expires.
"""
import json
import os
import re
import tempfile
import threading
import time
import unittest
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlsplit

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="route-limit-")
A = "[28.9095,-81.9745]"
B = "[28.9330,-81.9590]"
C = "[28.9505,-81.9935]"
D = "[28.9530,-81.9905]"
E = "[28.9080,-82.0110]"
F = "[28.9100,-82.0075]"
G = "[28.8640,-81.9068]"
H = "[28.8580,-81.9070]"
UNLOCK = {
    "unlocked": True,
    "code": "TEST123",
    "shop": {"id": "s1", "slug": "beachmode", "name": "Beach Mode Rentals", "region_id": "villages", "blurb": "", "logo_url": "", "color": "", "vehicle": "golf_cart"},
    "experiences": [{"id": "e1", "title": "Town square", "description": "", "stops": [
        {"label": "All Faiths Chapel", "lat": 28.94721, "lon": -81.95175, "note": ""}]}],
    "affiliates": [],
    "places": [],
}


class _Quiet(SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        parts = urlsplit(self.path)
        path = parts.path
        if path == "/map" or path.startswith("/map/"):
            path = "/index.html"
        elif re.fullmatch(r"/p/[^/]+(?:/go)?/?", path):
            path = "/p.html"
        self.path = path + (("?" + parts.query) if parts.query else "")
        return super().do_GET()


@unittest.skipIf(sync_playwright is None, "playwright not installed (runs in the browser CI job)")
class RouteLimit(unittest.TestCase):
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

    def page(self, **geo):
        opts = {"viewport": {"width": 390, "height": 844}}
        opts.update(geo)
        ctx = self.browser.new_context(**opts)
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

    def test_three_routes_then_upgrade_sheet(self):
        ctx, pg = self.page()
        self.open_map(pg)
        self.assertIsNone(self.route(pg, "[32.58,-117.11]", "[32.52,-117.11]"))
        self.assertEqual(pg.evaluate("PAY.uses()"), 0)
        first = self.route(pg, A, B)
        self.assertTrue(first and first["mi"] > 0, first)
        again = self.route(pg, A, B)
        self.assertTrue(again and again["mi"] > 0, again)
        self.assertEqual(pg.evaluate("PAY.uses()"), 1)
        self.assertEqual(pg.inner_text("#routeLeft"), "2 free routes left")
        second = self.route(pg, C, D)
        self.assertTrue(second and second["mi"] > 0, second)
        self.assertEqual(pg.inner_text("#routeLeft"), "1 free route left")
        third = self.route(pg, E, F)
        self.assertTrue(third and third["mi"] > 0, third)
        self.assertEqual(pg.evaluate("PAY.uses()"), 3)
        self.assertEqual(pg.inner_text("#routeLeft"), "Last free route")
        blocked = self.route(pg, G, H)
        self.assertIsNone(blocked)
        self.assertEqual(pg.evaluate("PAY.uses()"), 3)
        self.assertEqual(pg.evaluate("window.lastRoute.mi"), third["mi"])
        sheet = pg.inner_text("#paySheet")
        self.assertIn("Unlimited Golf Cart Routing", sheet)
        self.assertIn("$1/month, cancel anytime", sheet)
        self.assertIn("golf course pins and their cart policies", sheet)
        self.assertIn("public EV chargers", sheet)
        self.assertNotIn("$10/year", sheet)
        self.assertNotIn("$10/yr", sheet)
        self.assertEqual(pg.locator("#payMapSub").inner_text(), "Upgrade for $1/month")
        self.assertEqual(pg.locator("#payMapExt").count(), 0)
        self.assertNotIn("\u2014", sheet)
        self.assertNotIn("beta", sheet.lower())
        pg.screenshot(path=os.path.join(SHOTS, "upgrade-sheet.png"))
        posts = []

        def grab(route):
            posts.append(route.request.post_data)
            route.abort()

        pg.route("**/api/checkout", grab)
        pg.click("#payMapSub")
        pg.wait_for_timeout(400)
        self.assertEqual(posts, ['{"plan":"map"}'])
        self.assertNotIn("checkout.stripe.com", pg.url)

        def restore(route):
            body = json.loads(route.request.post_data or "{}")
            self.assertEqual(body.get("plan"), "map")
            self.assertIn("@", body.get("email", ""))
            route.fulfill(status=200, content_type="application/json", body=json.dumps({
                "token": "aa.bb", "exp": int(time.time()) + 86400, "plan": "map"}))

        pg.route("**/api/restore", restore)
        pg.click("#payMapRest summary")
        pg.fill("#payMapEmail", "rider@example.com")
        pg.click("#payMapRestBtn")
        pg.wait_for_selector("#payThanks")
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertIn("Unlimited routing is on", pg.inner_text("#payThanks"))
        unlocked = self.route(pg, G, H)
        self.assertTrue(unlocked and unlocked["mi"] > 0, unlocked)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_ios_external_purchase_link(self):
        # guard-change: iOS now uses native StoreKit 2 IAP instead of an external Safari/Stripe link (Max t919u + t920u)
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("""() => {
          window.GCM_IOS = true;
          window.__iapCalls = [];
          window.gcmPlug = (n, m, o) => {
            window.__iapCalls.push({n: n, m: m, o: o});
            if (n === 'GCMStoreKit' && m === 'getProduct') {
              return Promise.resolve({ ok: true, product: { id: 'com.matchimus.golfcartmaps.unlimited.monthly', displayPrice: '$1.00' } });
            }
            if (n === 'GCMStoreKit' && m === 'purchase') {
              return Promise.resolve({ ok: true, paid: true, product: 'com.matchimus.golfcartmaps.unlimited.monthly', exp: Math.floor(Date.now()/1000) + 86400*30 });
            }
            return Promise.resolve({ ok: true, paid: false });
          };
        }""")
        for pair in ((A, B), (C, D), (E, F)):
            got = self.route(pg, *pair)
            self.assertTrue(got and got["mi"] > 0, got)
        self.assertEqual(pg.evaluate("PAY.uses()"), 3)
        blocked = self.route(pg, G, H)
        self.assertIsNone(blocked)
        self.assertEqual(pg.locator("#payMapSub").count(), 0)
        self.assertEqual(pg.locator("#payMapExt").count(), 0)
        self.assertEqual(pg.locator("#payMapIap").count(), 1)
        self.assertEqual(pg.locator("#payMapIapRest").count(), 1)
        text = pg.inner_text("#paySheet")
        self.assertIn("Keep getting cart-legal routes", text)
        self.assertIn("$1/month, cancel anytime", text)
        self.assertIn("golf course pins and their cart policies", text)
        self.assertIn("public EV chargers", text)
        self.assertIn("Subscription automatically renews monthly", text)
        self.assertIn("Restore Purchases", text)
        self.assertIn("Terms of Use", text)
        self.assertIn("Privacy Policy", text)
        self.assertNotIn("Checkout happens on golfcartmap.com", text)
        self.assertNotIn("$10/year", text)
        posts = []
        pg.route("**/api/checkout", lambda r: posts.append(1) or r.abort())
        pg.screenshot(path=os.path.join(SHOTS, "ios-upgrade-sheet.png"))
        pg.click("#payMapIap")
        pg.wait_for_timeout(300)
        self.assertEqual(posts, [])
        calls = pg.evaluate("window.__iapCalls")
        self.assertTrue(any(c["n"] == "GCMStoreKit" and c["m"] == "purchase" and c["o"]["id"] == "com.matchimus.golfcartmaps.unlimited.monthly" for c in calls), calls)
        self.assertFalse(any(c["n"] == "Browser" for c in calls), calls)
        self.assertTrue(pg.evaluate("PAY.mapUnlocked()"))
        self.assertNotIn("checkout.stripe.com", pg.url)
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_upgrade_query_opens_sheet(self):
        ctx, pg = self.page()
        pg.goto(self.base + "/map?r=villages&upgrade=map")
        pg.wait_for_selector("#payMapSub")
        self.assertNotIn("upgrade=", pg.url)
        self.assertIn("$1/month, cancel anytime", pg.inner_text("#paySheet"))
        self.assertEqual(pg.locator("#payMapExt").count(), 0)
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_subscriber_token_bypasses_the_limit(self):
        ctx, pg = self.page()
        self.open_map(pg)
        pg.evaluate("""() => {
          localStorage.setItem('gcm_route_uses', JSON.stringify(['a','b','c']));
          localStorage.setItem('gcm_map_unlock', JSON.stringify({token:'aa.bb', exp: Math.floor(Date.now()/1000)+86400, plan:'map', at: Date.now()}));
        }""")
        pg.reload()
        pg.wait_for_function("window.ready===true && window.REG && REG.id==='villages'", timeout=90000)
        got = self.route(pg, A, B)
        self.assertTrue(got and got["mi"] > 0, got)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertEqual(pg.evaluate("PAY.uses()"), 3)
        self.assertTrue(pg.evaluate("PAY.unlocked()"))
        self.assertNotIn("locked", pg.get_attribute("#cChg", "class") or "")
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_partner_pass_keeps_the_main_map_open_for_seven_days(self):
        ctx, pg = self.page(geolocation={"latitude": 28.94036, "longitude": -81.95038}, permissions=["geolocation"])
        pg.route("**/api/partner/public/**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(UNLOCK)))
        pg.goto(self.base + "/p/beachmode/go?code=TEST123")
        pg.wait_for_function("() => { const p = JSON.parse(localStorage.getItem('gcm_partner_pass')||'null'); return !!(p && p.slug==='beachmode' && p.exp > Date.now()); }")
        rec = pg.evaluate("JSON.parse(localStorage.getItem('gcm_partner_pass'))")
        delta = rec["exp"] - time.time() * 1000
        self.assertGreater(delta, 7 * 86400 * 1000 - 120000)
        self.assertLess(delta, 7 * 86400 * 1000 + 120000)
        self.open_map(pg)
        pg.evaluate("localStorage.setItem('gcm_route_uses', JSON.stringify(['a','b','c']))")
        got = self.route(pg, A, B)
        self.assertTrue(got and got["mi"] > 0, got)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertEqual(pg.evaluate("PAY.uses()"), 3)
        pg.evaluate("""() => { const p = JSON.parse(localStorage.getItem('gcm_partner_pass')); p.exp = Date.now() - 1000; localStorage.setItem('gcm_partner_pass', JSON.stringify(p)); }""")
        blocked = self.route(pg, C, D)
        self.assertIsNone(blocked)
        self.assertIn("Upgrade for $1/month", pg.inner_text("#paySheet"))
        pg.goto(self.base + "/map?r=villages&partner=othership")
        pg.wait_for_function("() => { const p = JSON.parse(localStorage.getItem('gcm_partner_pass')||'null'); return !!(p && p.slug==='othership' && p.exp > Date.now()); }")
        self.assertEqual(pg.errs, [])
        ctx.close()

    def test_checkout_return_and_charger_plan(self):
        ctx, pg = self.page()

        def verify_map(route):
            route.fulfill(status=200, content_type="application/json", body=json.dumps({
                "token": "map.tok", "exp": int(time.time()) + 86400, "plan": "map", "email": "a@b.co"}))

        pg.route("**/api/verify**", verify_map)
        pg.goto(self.base + "/map?r=villages&paid=cs_test_abc&plan=map")
        pg.wait_for_selector("#payThanks")
        self.assertNotIn("paid=", pg.url)
        saved = pg.evaluate("JSON.parse(localStorage.getItem('gcm_map_unlock'))")
        self.assertEqual(saved["plan"], "map")
        self.assertEqual(saved["token"], "map.tok")
        self.assertEqual(pg.errs, [])
        ctx.close()

        ctx, pg = self.page()

        def verify_charger(route):
            route.fulfill(status=200, content_type="application/json", body=json.dumps({
                "token": "chg.tok", "exp": int(time.time()) + 86400}))

        pg.route("**/api/verify**", verify_charger)
        self.open_map(pg, "paid=cs_test_chg&r=villages")
        pg.wait_for_function("() => { const t = JSON.parse(localStorage.getItem('gcm_chg_unlock')||'null'); return !!(t && t.token==='chg.tok'); }")
        self.assertIsNone(pg.evaluate("JSON.parse(localStorage.getItem('gcm_map_unlock')||'null')"))
        self.assertTrue(pg.evaluate("PAY.unlocked()"))
        self.assertFalse(pg.evaluate("PAY.mapUnlocked()"))
        self.assertEqual(pg.errs, [])
        ctx.close()

        ctx, pg = self.page()
        self.open_map(pg)
        posts = []

        def grab(route):
            posts.append(route.request.post_data)
            route.abort()

        pg.route("**/api/checkout", grab)
        pg.evaluate("setMenu(true)")
        pg.click("#cChg")
        pg.wait_for_selector("#paySub")
        sheet = pg.inner_text("#paySheet")
        self.assertIn("$1/month", sheet)
        self.assertNotIn("$10/year", sheet)
        self.assertNotIn("$10/yr", sheet)
        self.assertEqual(pg.locator("#payMapSub").count(), 0)
        pg.click("#paySub")
        pg.wait_for_timeout(400)
        self.assertEqual(posts, ['{"plan":"map"}'])
        self.assertNotIn("checkout.stripe.com", pg.url)
        self.assertEqual(pg.errs, [])
        ctx.close()


if __name__ == "__main__":
    unittest.main()
