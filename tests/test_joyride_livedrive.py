"""Joyride live drive mode (Max t894u/t895u): starting Joyride hides the search box, filter
chips and the "Start set" sheet/sidebar on phone and wide screens; the bottom dock (nearby
spot chips, End Joyride, Recenter) never overlaps; tapping a nearby spot chip or glowing
pin routes from the cart to that spot. Also: no floating Satellite button, and the offline
note sentence is gone from Settings (Max t896u/t897u).

Screenshots go to $SHOTS_DIR (default: a temp dir), never the repo root.
"""
import functools
import os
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
except ImportError:
    from tests.test_live_nav import _Quiet, _S

try:
    from test_turn_by_turn import PUB
except ImportError:
    from tests.test_turn_by_turn import PUB

SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="joyride-live-")
HERE = (32.8569, -117.2560)
VIEWS = {"phone": {"width": 390, "height": 844}, "wide": {"width": 1024, "height": 768}}
FIXED = {"phone": "/tmp/joyride-fix-phone.png", "wide": "/tmp/joyride-fix-wide.png"}


def overlap(a, b):
    if not a or not b:
        return False
    return not (a["x"] + a["width"] <= b["x"] + 0.5 or b["x"] + b["width"] <= a["x"] + 0.5
                or a["y"] + a["height"] <= b["y"] + 0.5 or b["y"] + b["height"] <= a["y"] + 0.5)


@need_playwright()
class JoyrideLiveDrive(unittest.TestCase):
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

    def open(self, view):
        mob = view == "phone"
        ctx = self.b.new_context(viewport=VIEWS[view], has_touch=mob, is_mobile=mob,
                                 geolocation={"latitude": HERE[0], "longitude": HERE[1]},
                                 permissions=["geolocation"])
        pg = ctx.new_page()
        pg.goto(self.base + "/map/sandiego")
        pg.wait_for_function("window.ready===true", timeout=120000)
        pg.evaluate("fakeLocate(%f,%f)" % HERE)
        pg.wait_for_timeout(600)
        pg.evaluate("setSnap('half')")
        pg.wait_for_selector("#joyPill", state="visible")
        return ctx, pg

    def tap(self, pg, view, box):
        x, y = box["x"] + box["width"] / 2, box["y"] + box["height"] / 2
        if view == "phone":
            pg.touchscreen.tap(x, y)
        else:
            pg.mouse.click(x, y)

    def start_joyride(self, pg):
        pg.click("#joyPill")
        pg.wait_for_function("() => window.gcmJoyrideState && window.gcmJoyrideState().on")
        pg.wait_for_function("() => document.querySelectorAll('#joyNear button').length > 0", timeout=15000)
        pg.wait_for_timeout(700)

    def check_clean(self, pg, view):
        for sel in ("#top", "#chips", "#sheet", "#qf", "#q", "#loc", "#sat"):
            self.assertFalse(pg.is_visible(sel), "%s %s should be hidden during Joyride" % (view, sel))
        self.assertEqual(pg.locator("button#sat, .fab#sat").count(), 0)
        self.assertNotIn("gcm-navigating", pg.evaluate("document.body.className"))
        self.assertTrue(pg.is_visible("#joyDock"))
        self.assertTrue(pg.is_visible("#joyEnd"))
        self.assertTrue(pg.is_visible("#joyRecenter"))
        vw, vh = VIEWS[view]["width"], VIEWS[view]["height"]
        boxes = {"end": pg.locator("#joyEnd").bounding_box(), "recenter": pg.locator("#joyRecenter").bounding_box()}
        chips = pg.locator("#joyNear button")
        near0 = pg.locator("#joyNear").bounding_box()
        for i in range(chips.count()):
            bb = chips.nth(i).bounding_box()
            # only chips fully inside the scroll row (not clipped at its right edge)
            if bb and bb["x"] >= near0["x"] - 0.5 and bb["x"] + bb["width"] <= near0["x"] + near0["width"] + 0.5:
                boxes["chip%d" % i] = bb
        names = list(boxes)
        for i in range(len(names)):
            for j in range(i + 1, len(names)):
                self.assertFalse(overlap(boxes[names[i]], boxes[names[j]]),
                                 "%s: %s overlaps %s" % (view, names[i], names[j]))
        for n, bb in boxes.items():
            self.assertGreaterEqual(bb["x"], -0.5, (view, n))
            self.assertLessEqual(bb["x"] + bb["width"], vw + 0.5, (view, n))
            self.assertLessEqual(bb["y"] + bb["height"], vh + 0.5, (view, n))
        # chips sit in the bottom dock, not floating mid-map
        near = pg.locator("#joyNear").bounding_box()
        self.assertGreater(near["y"], vh * 0.6, (view, near))
        # every fully visible chip receives the tap at its center
        for n, bb in boxes.items():
            if n.startswith("chip"):
                hit = pg.evaluate("([x,y]) => { const e = document.elementFromPoint(x,y); return !!(e && e.closest('#joyNear button')); }",
                                  [bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2])
                self.assertTrue(hit, "%s %s is covered" % (view, n))

    def test_phone_joyride_is_clean_live_drive(self):
        ctx, pg = self.open("phone")
        self.start_joyride(pg)
        self.check_clean(pg, "phone")
        pg.screenshot(path=FIXED["phone"])
        pg.screenshot(path=os.path.join(SHOTS, "joyride-live-phone.png"))
        ctx.close()

    def test_wide_joyride_is_clean_live_drive(self):
        ctx, pg = self.open("wide")
        self.start_joyride(pg)
        self.check_clean(pg, "wide")
        pg.screenshot(path=FIXED["wide"])
        pg.screenshot(path=os.path.join(SHOTS, "joyride-live-wide.png"))
        ctx.close()

    def route_check(self, pg, view, label):
        pg.wait_for_function("() => !window.gcmJoyrideState().on", timeout=10000)
        pg.wait_for_function("() => window.getState().routed", timeout=60000)
        st = pg.evaluate("window.getState()")
        self.assertFalse(pg.evaluate("document.body.classList.contains('gcm-joyride')"))
        self.assertTrue(st["from"] and st["from"]["me"], (view, st))
        self.assertTrue(st["to"], (view, st))
        self.assertEqual(st["to"]["label"], label, (view, st))
        self.assertTrue(st["routed"], (view, st))
        self.assertFalse(pg.is_visible("#joyDock"))
        self.assertTrue(pg.is_visible("#sheet"))

    def chip_routes(self, view):
        ctx, pg = self.open(view)
        self.start_joyride(pg)
        chip = pg.locator("#joyNear button").nth(1)
        label = chip.get_attribute("aria-label").replace("Route to ", "", 1)
        self.tap(pg, view, chip.bounding_box())
        self.route_check(pg, view, label)
        pg.screenshot(path=os.path.join(SHOTS, "joyride-chip-route-%s.png" % view))
        ctx.close()

    def pin_routes(self, view):
        ctx, pg = self.open(view)
        self.start_joyride(pg)
        vw, vh = VIEWS[view]["width"], VIEWS[view]["height"]
        pins = pg.locator(".joy-mark")
        target = None
        for i in range(pins.count()):
            bb = pins.nth(i).bounding_box()
            if not bb:
                continue
            cx, cy = bb["x"] + bb["width"] / 2, bb["y"] + bb["height"] / 2
            if not (0 < cx < vw and 160 < cy < vh - 220):
                continue
            name = pg.evaluate("([x,y]) => { const e = document.elementFromPoint(x,y); const m = e && e.closest('.joy-mark'); return m ? m.querySelector('.joy-pin').title : null; }", [cx, cy])
            if name:
                target = (bb, name)
                break
        self.assertIsNotNone(target, "no tappable Joyride pin on screen")
        self.tap(pg, view, target[0])
        self.route_check(pg, view, target[1])
        ctx.close()

    def test_phone_chip_tap_routes_to_spot(self):
        self.chip_routes("phone")

    def test_wide_chip_tap_routes_to_spot(self):
        self.chip_routes("wide")

    def test_phone_pin_tap_routes_to_spot(self):
        self.pin_routes("phone")

    def test_wide_pin_tap_routes_to_spot(self):
        self.pin_routes("wide")

    def end_restores(self, view):
        ctx, pg = self.open(view)
        # no start chosen: Joyride must not leave a stray "Start set" after End
        pg.evaluate("resetRoute()")
        pg.wait_for_selector("#joyPill", state="visible")
        pg.evaluate("window.gcmJoyride.start()")
        pg.wait_for_function("() => window.gcmJoyrideState().on")
        pg.wait_for_timeout(500)
        self.assertFalse(pg.is_visible("#sheet"))
        pg.click("#joyEnd")
        pg.wait_for_function("() => !window.gcmJoyrideState().on")
        pg.wait_for_timeout(400)
        self.assertTrue(pg.is_visible("#sheet"))
        self.assertTrue(pg.is_visible("#top"))
        self.assertFalse(pg.is_visible("#joyDock"))
        self.assertIsNone(pg.evaluate("window.getState().from"))
        self.assertNotIn("Start set", pg.evaluate("document.getElementById('title').textContent"))
        ctx.close()

    def test_phone_end_joyride_leaves_no_stray_start_set(self):
        self.end_restores("phone")

    def test_wide_end_joyride_leaves_no_stray_start_set(self):
        self.end_restores("wide")

    def test_settings_has_satellite_switch_and_no_offline_sentence(self):
        ctx, pg = self.open("phone")
        self.assertEqual(pg.locator("button#sat").count(), 0)
        self.assertEqual(pg.locator("#setPanel #sat[type=checkbox]").count(), 1)
        pg.evaluate("setSnap('full')")
        pg.wait_for_timeout(400)
        self.assertNotIn("Street map images need a connection", pg.evaluate("document.getElementById('setPanel').textContent"))
        pg.locator("label[for=sat]").scroll_into_view_if_needed()
        pg.locator("label[for=sat]").tap()
        pg.wait_for_function("document.body.classList.contains('gcm-sat')")
        self.assertTrue(pg.evaluate("document.getElementById('sat').checked"))
        pg.screenshot(path="/tmp/joyride-fix-settings-satellite.png")
        ctx.close()


if __name__ == "__main__":
    unittest.main()
