import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright
"""Golf courses layer: default pins, one free sample course, teaser cards, and course maps.

A free visitor sees golf course pins by default. The Golf courses toggle shows
and hides those pins. One sample course per town opens the full card. Other
courses open a locked teaser whose unlock button opens the $1/month sheet.
A map subscriber or a partner visit sees full policy details and course maps.
A charger-layer subscription does not unlock the other courses.
View course map switches to satellite imagery, frames the course, and draws
cart paths plus numbered holes without fairway or green polygon boxes.
"""
import functools, http.server, json, os, re, socketserver, threading, unittest
try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

PUB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "public")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c489"
    "0000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)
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
MAPS = {
    "source": "OpenStreetMap",
    "generated": "2026-12-20",
    "courses": {
        "osm:r1": {
            "b": [32.7968, -117.2530, 32.7988, -117.2506],
            "h": [
                [1, 4, [-117.2524, 32.7972, -117.2518, 32.7978, -117.2512, 32.7984]],
                [2, 3, [-117.2520, 32.7970, -117.2514, 32.7976]],
            ],
            "g": [[-117.2513, 32.7983, -117.2511, 32.7983, -117.2511, 32.7985, -117.2513, 32.7985, -117.2513, 32.7983]],
            "f": [[-117.2525, 32.7971, -117.2511, 32.7971, -117.2511, 32.7985, -117.2525, 32.7985, -117.2525, 32.7971]],
            "p": [[-117.2526, 32.7970, -117.2516, 32.7979, -117.2510, 32.7984]],
        },
        "osm:w2": {
            "b": [32.7994, -117.2494, 32.8010, -117.2476],
            "h": [[1, 0, [-117.2490, 32.7998, -117.2482, 32.8004]]],
            "p": [[-117.2492, 32.7996, -117.2484, 32.8003]],
        },
    },
}


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class _S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


@need_playwright()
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

    def page(self, query="r=sd", unlock=None, ios=False, maps=False):
        ctx = self.browser.new_context(
            **self.pw.devices["iPhone 13"],
            geolocation={"latitude": 32.7975, "longitude": -117.2525},
            permissions=["geolocation"],
        )
        self.addCleanup(ctx.close)
        if ios:
            ctx.add_init_script("window.Capacitor={isNativePlatform:()=>true,getPlatform:()=>'ios',Plugins:{}}")
        if unlock == "map":
            ctx.add_init_script(
                "try{localStorage.setItem('gcm_map_unlock', JSON.stringify({token:'aa.bb', exp: Math.floor(Date.now()/1000)+86400, plan:'map', at: Date.now()}))}catch(e){}"
            )
        elif unlock == "charger":
            ctx.add_init_script(
                "try{localStorage.setItem('gcm_chg_unlock', JSON.stringify({token:'chg.tok', exp: Math.floor(Date.now()/1000)+86400, at: Date.now()}))}catch(e){}"
            )
        pg = ctx.new_page()
        hits = []

        def golf(route):
            hits.append(route.request.url)
            route.fulfill(status=200, content_type="application/json", body=json.dumps(FIXTURE))

        def golf_maps(route):
            hits.append(route.request.url)
            if maps:
                route.fulfill(status=200, content_type="application/json", body=json.dumps(MAPS))
            else:
                route.fulfill(status=404, content_type="application/json", body="{}")

        pg.route("**/data/sd/golf.json", golf)
        pg.route("**/data/sd/golf_maps.json", golf_maps)
        pg.route("**/*hubspot*", lambda r: r.abort())
        pg.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, body="", content_type="text/css"))
        pg.route("**/server.arcgisonline.com/**", lambda r: r.fulfill(status=200, content_type="image/png", body=PNG))
        pg.goto("http://127.0.0.1:%d/?%s" % (self.srv.server_address[1], query))
        pg.wait_for_function("window.ready===true", timeout=60000)
        pg._golf_hits = hits
        return pg

    def wait_pins(self, pg, n=4):
        pg.wait_for_function("document.querySelectorAll('.gpin').length===%d" % n, timeout=10000)

    def open_pin(self, pg, course_id):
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

    def test_free_visitor_sees_default_pins_and_sample_course(self):
        # guard-change: free users now see golf pins by default; the toggle no longer opens the $1/month sheet (Max t848u)
        pg = self.page()
        pg.evaluate("setMenu(true)")
        self.assertTrue(pg.locator("#cGolf").is_visible())
        self.assertNotIn("locked", pg.get_attribute("#cGolf", "class") or "")
        self.wait_pins(pg)
        self.assertIn("on", pg.get_attribute("#cGolf", "class") or "")
        self.assertTrue(any(u.endswith("/data/sd/golf.json") for u in pg._golf_hits), pg._golf_hits)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertGreaterEqual(pg.locator(".gpin.soft").count(), 3)
        pg.click("#cGolf")
        pg.wait_for_function("document.querySelectorAll('.gpin').length===0")
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        pg.click("#cGolf")
        self.wait_pins(pg)

        sample = self.open_pin(pg, "osm:r1")
        self.assertIn("Torrey Test Club", sample)
        self.assertIn("Free sample course", sample)
        self.assertIn("Personal carts allowed", sample)
        self.assertIn("10-inch tires only", sample)
        self.assertIn("$25", sample)
        self.assertIn("View course map", sample)
        self.assertNotIn("View hole map", sample)
        self.assertNotIn("Unlock all courses", sample)
        self.assertNotIn("beta", sample.lower())
        self.assertNotIn("verified", sample.lower())
        self.assertNotIn("\u2014", sample)

        locked = self.open_pin(pg, "osm:w2")
        self.assertIn("Fleet Only Links", locked)
        self.assertIn("Personal-cart policy", locked)
        self.assertIn("Trail fee and tire rules", locked)
        self.assertIn("Hole and cart-path map", locked)
        self.assertIn("Unlock all courses for $1/mo", locked)
        self.assertNotIn("Fleet carts only", locked)
        self.assertNotIn("Free sample course", locked)
        pg.click(".gunlock")
        pg.wait_for_selector("#paySheet")
        sheet = pg.inner_text("#paySheet")
        # guard-change: paywall copy updated to an outcome headline and "Subscribe for $1/month" (Max t919u, t920u); price stays $1/month
        self.assertIn("See every golf course cart policy", sheet)
        self.assertIn("Renews monthly at $1. Cancel anytime.", sheet)
        self.assertEqual(pg.locator("#payMapSub").inner_text(), "Subscribe for $1/month")
        self.assertNotIn("beta", sheet.lower())
        self.assertNotIn("verified", sheet.lower())
        shot = os.environ.get("SHOTS_DIR") or "/tmp"
        os.makedirs(shot, exist_ok=True)
        pg.screenshot(path=os.path.join(shot, "golf-teaser-card.png"))
        art = "/opt/cursor/artifacts"
        try:
            if os.path.abspath(art) != os.path.abspath(shot):
                os.makedirs(art, exist_ok=True)
                pg.screenshot(path=os.path.join(art, "golf-teaser-card.png"))
        except OSError:
            pass

    def test_charger_plan_does_not_unlock_golf(self):
        # guard-change: charger plan still cannot open locked course details; pins themselves stay visible (Max t848u)
        pg = self.page(unlock="charger")
        self.wait_pins(pg)
        self.assertNotIn("locked", pg.get_attribute("#cChg", "class") or "")
        locked = self.open_pin(pg, "osm:w3")
        self.assertIn("Unconfirmed Greens", locked)
        self.assertIn("Unlock all courses for $1/mo", locked)
        pg.click(".gunlock")
        pg.wait_for_selector("#payMapSub")
        self.assertEqual(pg.locator("#paySub").count(), 0)
        self.assertNotIn("$10/year", pg.inner_text("#paySheet"))

    def test_partner_visitor_toggles_pins_and_opens_popup(self):
        pg = self.page(query="r=sd&partner=beachmode")
        pg.evaluate("setMenu(true)")
        self.assertNotIn("locked", pg.get_attribute("#cGolf", "class") or "")
        self.wait_pins(pg)
        self.assertEqual(pg.locator("#paySheet").count(), 0)
        self.assertIn("on", pg.get_attribute("#cGolf", "class") or "")
        card = self.open_pin(pg, "osm:r1")
        self.assertIn("Torrey Test Club", card)
        self.assertIn("Personal carts allowed", card)
        pg.evaluate("setMenu(true)")
        pg.click("#cGolf")
        pg.wait_for_function("document.querySelectorAll('.gpin').length===0")
        self.assertEqual(pg.locator("#paySheet").count(), 0)

    def test_ios_locked_course_opens_external_sheet_not_stripe(self):
        # guard-change: iOS free users see pins; the external subscribe link opens from a locked course card (Max t848u)
        pg = self.page(ios=True)
        pg.evaluate("setMenu(true)")
        self.assertTrue(pg.locator("#cGolf").is_visible())
        self.assertFalse(pg.locator("#cChg").is_visible())
        self.wait_pins(pg)
        locked = self.open_pin(pg, "osm:w2")
        self.assertIn("Unlock all courses for $1/mo", locked)
        pg.click(".gunlock")
        pg.wait_for_selector("#payMapExt")
        self.assertEqual(pg.locator("#payMapSub").count(), 0)
        self.assertEqual(pg.locator("#paySub").count(), 0)
        text = pg.inner_text("#paySheet")
        self.assertIn("Checkout happens on golfcartmap.com", text)
        self.assertIn("Golf course pins and their cart policies are included.", text)
        self.assertEqual(pg.locator("#payMapExt").get_attribute("href"), "https://golfcartmap.com/?upgrade=map")
        self.assertNotIn("beta", text.lower())
        self.assertNotIn("verified", text.lower())
        try:
            os.makedirs("/opt/cursor/artifacts", exist_ok=True)
            pg.screenshot(path="/opt/cursor/artifacts/golf-paywall-sheet-ios.png")
        except OSError:
            pass

    def test_toggle_pins_popup_and_directions(self):
        pg = self.page(unlock="map")
        pg.evaluate("setMenu(true)")
        self.assertNotIn("locked", pg.get_attribute("#cGolf", "class") or "")
        self.wait_pins(pg)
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

        card = self.open_pin(pg, "osm:r1")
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
        self.assertNotIn("Free sample course", card)

        unknown = self.open_pin(pg, "osm:w3")
        self.assertIn("Unconfirmed Greens", unknown)
        self.assertIn("Policy not confirmed, call the course", unknown)
        self.assertNotIn("Tires:", unknown)
        self.assertNotIn("Trail fee:", unknown)
        self.assertNotIn("course page", unknown)
        private = self.open_pin(pg, "osm:w4")
        self.assertIn("Members Only Club", private)
        self.assertIn("Private / members only", private)
        fleet = self.open_pin(pg, "osm:w2")
        self.assertIn("Fleet Only Links", fleet)
        self.assertIn("Fleet carts only", fleet)
        self.assertNotIn("Tires:", fleet)

        self.open_pin(pg, "osm:r1")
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

    def test_hole_map_renders_for_sample_and_paid_courses(self):
        # guard-change: course maps no longer draw fairway or green polygon boxes; satellite imagery shows the turf.
        pg = self.page(maps=True)
        self.wait_pins(pg)
        self.open_pin(pg, "osm:r1")
        pg.click(".gmap")
        pg.wait_for_function("!document.querySelector('.leaflet-popup')", timeout=10000)
        pg.wait_for_function("document.querySelectorAll('.ghole').length>=2", timeout=10000)
        self.assertGreaterEqual(pg.locator(".ghole").count(), 2)
        self.assertEqual(pg.locator(".gfairway").count(), 0)
        self.assertEqual(pg.locator(".ggreen").count(), 0)
        self.assertGreaterEqual(pg.locator(".gpath").count(), 1)
        self.assertTrue(pg.evaluate("document.body.classList.contains('gcm-sat')"))
        self.assertGreaterEqual(pg.evaluate("map.getZoom()"), 16)
        labels = pg.locator(".ghole span").all_inner_texts()
        self.assertIn("1", labels)
        self.assertIn("2", labels)
        shot = os.environ.get("SHOTS_DIR") or "/tmp"
        os.makedirs(shot, exist_ok=True)
        pg.screenshot(path=os.path.join(shot, "golf-hole-map.png"))

        locked = self.page(maps=True)
        self.wait_pins(locked)
        locked.evaluate("setSnap('collapsed'); map.setView([32.8002, -117.2485], 17); 0")
        locked.wait_for_timeout(400)
        self.assertEqual(locked.locator(".ghole").count(), 0)

        paid = self.page(unlock="map", maps=True)
        self.wait_pins(paid)
        paid.evaluate("setSnap('collapsed'); map.setView([32.8002, -117.2485], 17); 0")
        paid.wait_for_function("document.querySelectorAll('.ghole').length>=1", timeout=10000)
        self.assertGreaterEqual(paid.locator(".gpath").count(), 1)
        self.assertEqual(paid.locator(".gfairway").count(), 0)
        self.assertEqual(paid.locator(".ggreen").count(), 0)

    def tile_srcs(self, pg):
        return pg.evaluate(
            "() => [...document.querySelectorAll('.leaflet-tile-pane img')].map(i => i.src)"
        )

    def test_satellite_toggle_switches_street_and_imagery(self):
        # guard-change: Max t896u moved the Satellite button off the map overlay into Settings,
        # so this now checks there is no floating Satellite button and drives the Settings switch.
        pg = self.page()
        self.wait_pins(pg)
        self.assertEqual(pg.locator("button#sat, .fab#sat").count(), 0)
        self.assertEqual(pg.locator("#setPanel label[for=sat] #sat").count(), 1)
        self.assertFalse(pg.evaluate("document.getElementById('sat').checked"))
        street = self.tile_srcs(pg)
        self.assertTrue(any("tile.openstreetmap.org" in src for src in street), street[:4])
        pg.evaluate("setSnap('full')")
        pg.locator("label[for=sat]").scroll_into_view_if_needed()
        self.assertTrue(pg.locator("label[for=sat]").is_visible())
        row = pg.locator("label[for=sat]").bounding_box()
        panel = pg.locator("#setPanel").bounding_box()
        self.assertIsNotNone(row)
        self.assertGreaterEqual(row["x"], panel["x"] - 1)
        self.assertLessEqual(row["x"] + row["width"], panel["x"] + panel["width"] + 1)
        pg.click("label[for=sat]")
        pg.wait_for_function("document.body.classList.contains('gcm-sat')")
        self.assertTrue(pg.evaluate("document.getElementById('sat').checked"))
        pg.wait_for_function(
            "() => [...document.querySelectorAll('.leaflet-tile-pane img')].some(i => i.src.includes('server.arcgisonline.com'))",
            timeout=10000,
        )
        pg.click("label[for=sat]")
        pg.wait_for_function("!document.body.classList.contains('gcm-sat')")
        self.assertFalse(pg.evaluate("document.getElementById('sat').checked"))
        pg.wait_for_function(
            "() => [...document.querySelectorAll('.leaflet-tile-pane img')].some(i => i.src.includes('tile.openstreetmap.org'))",
            timeout=10000,
        )

    def test_view_course_map_frames_rancho_santa_fe_on_satellite(self):
        ctx = self.browser.new_context(
            **self.pw.devices["iPhone 13"],
            geolocation={"latitude": 33.02549, "longitude": -117.2105},
            permissions=["geolocation"],
        )
        self.addCleanup(ctx.close)
        ctx.add_init_script(
            "try{localStorage.setItem('gcm_map_unlock', JSON.stringify({token:'aa.bb', exp: Math.floor(Date.now()/1000)+86400, plan:'map', at: Date.now()}))}catch(e){}"
        )
        pg = ctx.new_page()
        pg.route("**/*hubspot*", lambda r: r.abort())
        pg.route("**/fonts.googleapis.com/**", lambda r: r.fulfill(status=200, body="", content_type="text/css"))
        pg.route("**/server.arcgisonline.com/**", lambda r: r.fulfill(status=200, content_type="image/png", body=PNG))
        pg.goto("http://127.0.0.1:%d/?r=sd" % self.srv.server_address[1])
        pg.wait_for_function("window.ready===true", timeout=60000)
        pg.wait_for_selector('.gpin[data-id="osm:w44501629"]', timeout=15000)
        pg.evaluate("setSnap('collapsed'); map.closePopup(); map.setView([33.02549, -117.2105], 16); 0")
        pg.locator('.leaflet-marker-icon:has(.gpin[data-id="osm:w44501629"])').click()
        pg.wait_for_selector(".leaflet-popup-content .gmap")
        card = pg.inner_text(".leaflet-popup-content")
        self.assertIn("Rancho Santa Fe Golf Club", card)
        self.assertIn("View course map", card)
        pg.click(".gmap")
        pg.wait_for_function("!document.querySelector('.leaflet-popup')", timeout=10000)
        pg.wait_for_function("document.body.classList.contains('gcm-sat')", timeout=10000)
        pg.wait_for_function("document.querySelectorAll('.gpath').length>=1", timeout=10000)
        self.assertGreaterEqual(pg.evaluate("map.getZoom()"), 16)
        self.assertLessEqual(pg.evaluate("map.getZoom()"), 17)
        self.assertEqual(pg.locator(".gfairway").count(), 0)
        self.assertEqual(pg.locator(".ggreen").count(), 0)
        center = pg.evaluate("() => { const c = map.getCenter(); return [c.lat, c.lng] }")
        self.assertAlmostEqual(center[0], 33.0256, delta=0.02)
        self.assertAlmostEqual(center[1], -117.2097, delta=0.03)
        shot = os.environ.get("SHOTS_DIR") or "/tmp"
        os.makedirs(shot, exist_ok=True)
        pg.screenshot(path=os.path.join(shot, "golf-rsf-course-map.png"))


class GolfCourseViewSources(unittest.TestCase):
    def test_satellite_tiles_and_course_map_copy(self):
        def read(rel):
            with open(os.path.join(ROOT, rel), encoding="utf-8") as fh:
                return fh.read()

        app = read("public/app.js")
        html = read("public/index.html")
        headers = read("public/_headers")
        self.assertIn("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", app)
        self.assertIn("Tiles © Esri", app)
        self.assertIn("maxNativeZoom:19", app)
        self.assertIn("View course map", app)
        self.assertNotIn("View hole map", app)
        self.assertNotIn("gfairway", app)
        self.assertNotIn("ggreen", app)
        self.assertIn('id="sat"', html)
        self.assertIn("server.arcgisonline.com", headers)
        self.assertNotIn("\u2014", "View course map Satellite Show satellite imagery Show street map")
        self.assertNotRegex("View course map Satellite", r"(?i)\bbeta\b")
        policies = []
        for line in headers.splitlines():
            s = line.strip()
            if s.lower().startswith("content-security-policy:"):
                policies.append(s.split(":", 1)[1].strip())
        meta = re.search(r'http-equiv=["\']Content-Security-Policy["\'][^>]*content=["\']([^"\']+)', html, re.I)
        if meta:
            policies.append(meta.group(1))
        for policy in policies:
            self.assertTrue(
                "server.arcgisonline.com" in policy or "img-src *" in policy or "img-src https:" in policy,
                policy,
            )
