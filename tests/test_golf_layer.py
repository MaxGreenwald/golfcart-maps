"""Golf courses layer: free toggle, policy-colored pins, popup, and Directions."""
import functools, http.server, json, os, socketserver, threading, unittest
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
FIXTURE = {
    "source": "OpenStreetMap",
    "generated": "2026-12-18",
    "courses": [
        {
            "id": "osm:r1", "name": "Torrey Test Club", "lat": 32.7978, "lon": -117.2518,
            "website": "https://example.com/torrey", "phone": "(858) 555-0100",
            "personal_cart_policy": "allowed", "tire_rules": "10-inch tires only",
            "trail_fee": "$25", "cart_parking_available": True, "notes": None,
            "source_url": "https://example.com/torrey/carts", "checked_date": "2026-12-17",
        },
        {
            "id": "osm:w2", "name": "Fleet Only Links", "lat": 32.8002, "lon": -117.2485,
            "website": None, "phone": None, "personal_cart_policy": "fleet_only",
            "tire_rules": None, "trail_fee": None, "cart_parking_available": None,
            "notes": None, "source_url": "https://example.com/fleet", "checked_date": "2026-12-17",
        },
        {
            "id": "osm:w3", "name": "Unconfirmed Greens", "lat": 32.7955, "lon": -117.254,
            "website": None, "phone": None, "personal_cart_policy": "unknown",
            "tire_rules": None, "trail_fee": None, "cart_parking_available": None,
            "notes": None, "source_url": None, "checked_date": None,
        },
        {
            "id": "osm:w4", "name": "Members Only Club", "lat": 32.8012, "lon": -117.2468,
            "website": None, "phone": None, "personal_cart_policy": "private_members_only",
            "tire_rules": None, "trail_fee": None, "cart_parking_available": None,
            "notes": None, "source_url": "https://example.com/members", "checked_date": "2026-12-17",
        },
    ],
}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class _S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


@unittest.skipIf(sync_playwright is None, "playwright not installed (runs in the browser CI job)")
class GolfLayer(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.srv.shutdown()

    def page(self):
        ctx = self.browser.new_context(
            **self.pw.devices["iPhone 13"],
            geolocation={"latitude": 32.7975, "longitude": -117.2525},
            permissions=["geolocation"],
        )
        self.addCleanup(ctx.close)
        pg = ctx.new_page()
        hits = []

        def golf(route):
            hits.append(route.request.url)
            route.fulfill(status=200, content_type="application/json", body=json.dumps(FIXTURE))

        pg.route("**/data/sd/golf.json", golf)
        pg.route("**/*hubspot*", lambda r: r.abort())
        pg.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, body="", content_type="text/css"))
        pg.goto("http://127.0.0.1:%d/?r=sd" % self.srv.server_address[1])
        pg.wait_for_function("window.ready===true", timeout=60000)
        pg._golf_hits = hits
        return pg

    def test_toggle_pins_popup_and_directions(self):
        pg = self.page()
        pg.evaluate("setMenu(true)")
        self.assertNotIn("locked", pg.get_attribute("#cGolf", "class") or "")
        pg.click("#cGolf")
        pg.wait_for_function("document.querySelectorAll('.gpin').length===4", timeout=10000)
        self.assertTrue(any(u.endswith("/data/sd/golf.json") for u in pg._golf_hits), pg._golf_hits)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertIn("on", pg.get_attribute("#cGolf", "class") or "")
        colors = pg.evaluate("""() => {
          const css = sel => getComputedStyle(document.querySelector(sel)).backgroundColor;
          return {ok: css('.gpin.ok'), fleet: css('.gpin.fleet'), unk: document.querySelectorAll('.gpin.unk').length};
        }""")
        self.assertEqual(colors["ok"], "rgb(18, 161, 80)")
        self.assertEqual(colors["fleet"], "rgb(224, 122, 31)")
        self.assertEqual(colors["unk"], 2)

        pg.evaluate("setSnap('collapsed'); map.setView([32.7978, -117.2518], 16); 0")
        pg.locator('.leaflet-marker-icon:has(.gpin.ok)').click()
        pg.wait_for_selector(".leaflet-popup-content")
        card = pg.inner_text(".leaflet-popup-content")
        self.assertIn("Torrey Test Club", card)
        self.assertIn("Personal carts allowed", card)
        self.assertIn("10-inch tires only", card)
        self.assertIn("$25", card)
        self.assertIn("Cart parking available", card)
        self.assertIn("(858) 555-0100", card)
        self.assertIn("Website", card)
        self.assertIn("course page", card)
        self.assertIn("Dec 17, 2026", card)
        self.assertNotIn("Policy not confirmed", card)

        def open_pin(course_id):
            course = next(c for c in FIXTURE["courses"] if c["id"] == course_id)
            pg.evaluate(
                "setSnap('collapsed'); map.closePopup(); map.setView([%s, %s], 17); 0" % (course["lat"], course["lon"])
            )
            pg.wait_for_function("!document.querySelector('.leaflet-popup')")
            pg.locator('.leaflet-marker-icon:has(.gpin[data-id="%s"])' % course_id).click()
            pg.wait_for_function(
                "() => { const n = document.querySelector('.leaflet-popup-content'); return !!(n && n.textContent.includes(%s)); }"
                % json.dumps(course["name"])
            )
            return pg.inner_text(".leaflet-popup-content")

        unknown = open_pin("osm:w3")
        self.assertIn("Unconfirmed Greens", unknown)
        self.assertIn("Policy not confirmed, call the course", unknown)
        self.assertNotIn("Tires:", unknown)
        self.assertNotIn("Trail fee:", unknown)
        self.assertNotIn("course page", unknown)
        private = open_pin("osm:w4")
        self.assertIn("Members Only Club", private)
        self.assertIn("Private / members only", private)
        fleet = open_pin("osm:w2")
        self.assertIn("Fleet Only Links", fleet)
        self.assertIn("Fleet carts only", fleet)
        self.assertNotIn("Tires:", fleet)

        open_pin("osm:r1")
        pg.evaluate("fakeLocate(32.795, -117.255); 0")
        pg.click(".gdir")
        pg.wait_for_function("window.state && window.state.to && window.state.to.label==='Torrey Test Club'", timeout=10000)
        self.assertEqual(pg.input_value("#q"), "Torrey Test Club")
        pg.wait_for_function("window.lastRoute && window.lastRoute.mi > 0", timeout=30000)
        self.assertAlmostEqual(pg.evaluate("window.state.to.lat"), 32.7978, places=3)

        pg.evaluate("document.documentElement.classList.add('ios-app')")
        self.assertTrue(pg.locator("#cGolf").is_visible())
        self.assertFalse(pg.locator("#cChg").is_visible())
        pg.evaluate("document.documentElement.classList.remove('ios-app'); setSnap('full'); 0")
        pg.evaluate("setMenu(true)")
        pg.click("#cGolf")
        pg.wait_for_function("document.querySelectorAll('.gpin').length===0")
        self.assertEqual(pg.locator("#paySheet").count(), 0)
