"""Joyride mode: start and end with no destination, cart icon and sparkles while moving,
nearby spots highlighted, and a normal destination leaves Joyride for routing.

Screenshots go to $SHOTS_DIR (default: a temp dir), never the repo root.
"""
import functools
import os
import re
import tempfile
import threading
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

try:
    from test_live_nav import _Quiet, _S
    from test_turn_by_turn import START, PUB
except ImportError:
    from tests.test_live_nav import _Quiet, _S
    from tests.test_turn_by_turn import START, PUB

SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="joyride-")
TILES = re.compile(r"https://[a-c]?\.?tile|basemaps|openstreetmap|photon|nominatim")
SOUTH_DEST = "32.7966,-117.2545"


@need_playwright()
class Joyride(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()
        cls.b = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.b.close()
        cls.pw.stop()
        cls.srv.shutdown()

    def open(self, reduced=False):
        kw = dict(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
                  geolocation=START, permissions=["geolocation"])
        if reduced:
            kw["reduced_motion"] = "reduce"
        ctx = self.b.new_context(**kw)
        pg = ctx.new_page()
        pg.route(TILES, lambda r: r.abort())
        pg.goto(self.base + "/map/pacific-beach")
        pg.wait_for_function("window.ready===true", timeout=120000)
        pg.wait_for_function("() => window.POIS ? true : true")
        pg.evaluate("fakeLocate(%f,%f)" % (START["latitude"], START["longitude"]))
        pg.evaluate("setSnap('half')")
        pg.wait_for_selector("#joyPill", state="visible")
        return ctx, pg

    def test_start_shows_cart_sparkles_and_nearby_then_ends(self):
        ctx, pg = self.open()
        self.assertTrue(pg.is_visible("#joyPill"))
        self.assertFalse(pg.evaluate("document.body.classList.contains('gcm-joyride')"))
        pg.click("#joyPill")
        pg.wait_for_function("() => window.gcmJoyrideState && window.gcmJoyrideState().on")
        self.assertTrue(pg.evaluate("document.body.classList.contains('gcm-joyride')"))
        self.assertTrue(pg.is_visible("#joyEnd"))
        self.assertFalse(pg.is_visible("#joyPill"))
        pg.wait_for_function("() => { const c = document.querySelector('.me-cart'); return c && getComputedStyle(c).display !== 'none'; }")
        pg.evaluate("""() => window.gcmJoyride.fix({latitude:%f, longitude:%f, speed: 4.2, heading: 90})"""
                    % (START["latitude"] + 0.0003, START["longitude"]))
        pg.wait_for_timeout(400)
        st = pg.evaluate("window.gcmJoyrideState()")
        self.assertTrue(st["on"], st)
        self.assertTrue(st["sparkles"], st)
        self.assertTrue(pg.locator("canvas.joy-spark").count() >= 1)
        pg.wait_for_function("() => window.gcmJoyrideState().pois > 0", timeout=15000)
        self.assertGreater(pg.evaluate("window.gcmJoyrideState().pois"), 0)
        self.assertTrue(pg.locator(".joy-pin").count() >= 1)
        self.assertTrue(pg.is_visible("#joyNear"))
        pg.screenshot(path=os.path.join(SHOTS, "joyride-on.png"))
        pg.click("#joyEnd")
        pg.wait_for_function("() => !window.gcmJoyrideState().on")
        self.assertFalse(pg.evaluate("document.body.classList.contains('gcm-joyride')"))
        self.assertEqual(pg.locator("canvas.joy-spark").count(), 0)
        self.assertEqual(pg.locator(".joy-pin").count(), 0)
        self.assertTrue(pg.is_visible("#joyPill"))
        self.assertFalse(pg.evaluate("window.gcmFollowState().navigating"))
        ctx.close()

    def test_destination_leaves_joyride_for_routing(self):
        ctx, pg = self.open()
        pg.click("#joyPill")
        pg.wait_for_function("() => window.gcmJoyrideState().on")
        pg.evaluate("window._pll = L.latLng(%s); popSet('to')" % SOUTH_DEST)
        pg.wait_for_function("() => window._liveNav && window._liveNav.pts.length > 1", timeout=60000)
        self.assertFalse(pg.evaluate("window.gcmJoyrideState().on"))
        self.assertFalse(pg.evaluate("document.body.classList.contains('gcm-joyride')"))
        self.assertEqual(pg.locator("canvas.joy-spark").count(), 0)
        self.assertTrue(pg.evaluate("!!window._liveNav"))
        pg.screenshot(path=os.path.join(SHOTS, "joyride-route.png"))
        ctx.close()

    def test_reduced_motion_skips_sparkle_canvas(self):
        ctx, pg = self.open(reduced=True)
        pg.click("#joyPill")
        pg.wait_for_function("() => window.gcmJoyrideState().on")
        pg.evaluate("""() => window.gcmJoyride.fix({latitude:%f, longitude:%f, speed: 4.2, heading: 45})"""
                    % (START["latitude"], START["longitude"]))
        pg.wait_for_timeout(300)
        st = pg.evaluate("window.gcmJoyrideState()")
        self.assertTrue(st["on"], st)
        self.assertTrue(st["reduced"], st)
        self.assertFalse(st["sparkles"], st)
        self.assertEqual(pg.locator("canvas.joy-spark").count(), 0)
        pg.click("#joyEnd")
        ctx.close()


if __name__ == "__main__":
    unittest.main()
