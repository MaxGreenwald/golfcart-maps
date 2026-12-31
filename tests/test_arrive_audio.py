"""Arrival banner speaks the legend line in an Arnold-style voice with a goofy jingle (Max t887u).

Checks the city map and the renter page: one playback per arrival, mute stays silent, End/dismiss stops audio.
"""
import functools
import json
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
    from test_live_nav import _S, _Quiet, PUB
    from test_nav_arrive import ME, DEST, NO_NET
    from test_turn_by_turn import START, UNLOCK
except ImportError:
    from tests.test_live_nav import _S, _Quiet, PUB
    from tests.test_nav_arrive import ME, DEST, NO_NET
    from tests.test_turn_by_turn import START, UNLOCK

SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="arriveaudio-")
LEGEND = "You have Arrived! Have a wonderful life you LEGEND"


def _audio(pg):
    return pg.evaluate("() => window.__gcmArriveAudio || {}")


@need_playwright()
class ArriveAudioMap(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = os.environ.get("GCM_BASE") or "http://127.0.0.1:%d" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()
        cls.b = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.b.close()
        cls.pw.stop()
        cls.srv.shutdown()

    def ctx(self):
        return self.b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
                                  geolocation={"latitude": ME[0], "longitude": ME[1], "accuracy": 5},
                                  permissions=["geolocation"])

    def start_map(self, ctx):
        pg = ctx.new_page()
        pg.route(NO_NET, lambda r: r.abort())
        pg.goto(self.base + "/map/pacific-beach")
        pg.wait_for_function("window.ready===true", timeout=120000)
        pg.evaluate("fakeLocate(%f,%f)" % ME)
        pg.evaluate("window._pll = L.latLng(%s); popSet('to')" % DEST)
        pg.wait_for_function("() => window._liveNav && window._liveNav.pts.length > 1", timeout=60000)
        pg.click("#navStart")
        pg.wait_for_timeout(400)
        return pg

    def arrive_map(self, ctx, pg):
        end = pg.evaluate("window._liveNav.pts.slice(-1)[0]")
        ctx.set_geolocation({"latitude": end[0], "longitude": end[1], "accuracy": 5})
        pg.wait_for_selector("#gcmArrive", timeout=8000)
        pg.wait_for_function("() => window.__gcmArriveAudio && (window.__gcmArriveAudio.plays === 1 || window.__gcmArriveAudio.mutedSkip)", timeout=5000)

    def test_city_map_speaks_legend_once_with_arnold_and_jingle(self):
        ctx = self.ctx()
        pg = self.start_map(ctx)
        unlocked = pg.evaluate("() => !!(window.__gcmArriveAudio && window.__gcmArriveAudio.unlocked)")
        self.assertTrue(unlocked, "Start tap unlocks AudioContext")
        self.arrive_map(ctx, pg)
        banner = pg.inner_text("#gcmArrive")
        self.assertIn("You have Arrived!", banner)
        self.assertIn("Have a wonderful life you LEGEND", banner)
        log = _audio(pg)
        self.assertEqual(log.get("plays"), 1, log)
        self.assertEqual(log.get("text"), LEGEND, log)
        self.assertLess(log.get("pitch"), 0.6, log)
        self.assertLess(log.get("rate"), 0.9, log)
        self.assertTrue(log.get("jingle"), log)
        said = pg.evaluate("() => window.__navSaid || []")
        self.assertFalse(any(t == "Arrive at " or str(t).startswith("Arrive at ") for t in said[-3:]), said)
        self.assertFalse(any("You have arrived! Have a wonderful life, you legend!" == t for t in said), said)
        pg.screenshot(path=os.path.join(SHOTS, "arrive-audio-map.png"))
        end = pg.evaluate("window._liveNav.pts.slice(-1)[0]")
        ctx.set_geolocation({"latitude": end[0] + 0.00002, "longitude": end[1], "accuracy": 5})
        pg.wait_for_timeout(600)
        self.assertEqual(_audio(pg).get("plays"), 1, "does not double-speak")
        pg.click("#gcmArrive")
        pg.wait_for_timeout(200)
        self.assertFalse(_audio(pg).get("live"), "dismiss stops arrival audio")
        ctx.close()

    def test_city_map_mute_and_end_cleanup(self):
        ctx = self.ctx()
        pg = self.start_map(ctx)
        pg.click("#navMute")
        self.assertEqual(pg.get_attribute("#navMute", "aria-pressed"), "true")
        self.arrive_map(ctx, pg)
        log = _audio(pg)
        self.assertTrue(log.get("mutedSkip"), log)
        self.assertEqual(log.get("plays") or 0, 0, log)
        self.assertFalse(log.get("jingle"), log)
        pg.click("#navEnd")
        pg.wait_for_timeout(300)
        self.assertEqual(pg.locator("#gcmArrive").count(), 0, "End dismisses the banner")
        self.assertFalse(_audio(pg).get("live"))
        ctx.close()


@need_playwright()
class ArriveAudioRenter(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%d" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()
        cls.b = cls.pw.chromium.launch()
        cls.wk = cls.pw.webkit.launch()

    @classmethod
    def tearDownClass(cls):
        cls.b.close()
        cls.wk.close()
        cls.pw.stop()
        cls.srv.shutdown()

    def open_renter(self, browser):
        ctx = browser.new_context(viewport={"width": 390, "height": 844}, geolocation=START, permissions=["geolocation"])
        pg = ctx.new_page()
        pg.route("**/api/partner/public/**", lambda r: r.fulfill(status=200, content_type="application/json", body=json.dumps(UNLOCK)))
        pg.route(re.compile(r"https://[a-c]?\.?tile|basemaps|openstreetmap"), lambda r: r.abort())
        pg.route("https://photon.komoot.io/**", lambda r: r.abort())
        pg.goto(self.base + "/p/beachmode/go?code=TEST123")
        pg.wait_for_selector(".xcard")
        return ctx, pg

    def test_renter_free_dest_uses_shared_arrival_audio(self):
        ctx, pg = self.open_renter(self.b)
        pg.click(".goopen")
        pg.fill("#goQ", "Crystal Pier")
        pg.wait_for_selector("#goSugg .sugg", timeout=15000)
        pg.click("#goSugg .sugg >> nth=0")
        pg.wait_for_selector("#navBanner.show", timeout=30000)
        if pg.locator("#navStart").count() and pg.locator("#navStart").is_visible():
            pg.click("#navStart")
        end = pg.evaluate("GCMNavDebug().pts.slice(-1)[0]")
        ctx.set_geolocation({"latitude": end[0], "longitude": end[1]})
        pg.wait_for_selector("#gcmArrive", timeout=10000)
        pg.wait_for_function("() => window.__gcmArriveAudio && window.__gcmArriveAudio.plays === 1", timeout=5000)
        log = _audio(pg)
        self.assertEqual(log.get("text"), LEGEND, log)
        self.assertTrue(log.get("jingle"), log)
        self.assertLess(log.get("pitch"), 0.6, log)
        said = pg.evaluate("() => window.__navSaid || []")
        legend_hits = [t for t in said if t == LEGEND]
        generic = [t for t in said if str(t).startswith("You’ve arrived at") or str(t).startswith("You've arrived at")]
        self.assertEqual(legend_hits, [], "legend is spoken by arrival audio, not the turn-by-turn queue")
        self.assertEqual(generic, [], said)
        pg.screenshot(path=os.path.join(SHOTS, "arrive-audio-renter.png"))
        ctx.close()

    def test_renter_mute_blocks_arrival_audio(self):
        ctx, pg = self.open_renter(self.b)
        pg.click(".goopen")
        pg.fill("#goQ", "Crystal Pier")
        pg.wait_for_selector("#goSugg .sugg", timeout=15000)
        pg.click("#goSugg .sugg >> nth=0")
        pg.wait_for_selector("#navBanner.show", timeout=30000)
        if pg.locator("#navStart").count() and pg.locator("#navStart").is_visible():
            pg.click("#navStart")
        pg.click("#navMute")
        end = pg.evaluate("GCMNavDebug().pts.slice(-1)[0]")
        ctx.set_geolocation({"latitude": end[0], "longitude": end[1]})
        pg.wait_for_selector("#gcmArrive", timeout=10000)
        pg.wait_for_function("() => window.__gcmArriveAudio && window.__gcmArriveAudio.mutedSkip", timeout=5000)
        log = _audio(pg)
        self.assertEqual(log.get("plays") or 0, 0, log)
        ctx.close()

    def test_webkit_arrive_records_arnold_profile(self):
        ctx = self.wk.new_context(viewport={"width": 390, "height": 844})
        pg = ctx.new_page()
        pg.goto(self.base + "/map/pacific-beach")
        pg.wait_for_function("window.GCMNavFx && window.GCMNavFx.arrive", timeout=60000)
        pg.click("body")
        pg.evaluate("GCMNavFx.resetTrip(); GCMNavFx.arrive('wk', {place: 'Crystal Pier'})")
        pg.wait_for_function("() => window.__gcmArriveAudio && window.__gcmArriveAudio.plays === 1", timeout=5000)
        log = _audio(pg)
        self.assertEqual(log.get("text"), LEGEND, log)
        self.assertLess(log.get("pitch"), 0.6, log)
        self.assertTrue(log.get("jingle") or log.get("unlocked"), log)
        pg.evaluate("GCMNavFx.dismiss()")
        self.assertFalse(_audio(pg).get("live"))
        ctx.close()


if __name__ == "__main__":
    unittest.main()
