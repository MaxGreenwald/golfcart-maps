"""Web and iPhone Start funnel: route_started on Start, route_engaged once past 25 ft, route_completed once
when the arrival banner shows. Events stay in the page sink."""
import functools
import math
import os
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
except ImportError:
    from tests.test_live_nav import _S, _Quiet, PUB

ME = (32.7973, -117.24764)
DEST = "32.7955, -117.2510"
SINK = "window.GCM_TRACK_SINK=function(){};try{Object.defineProperty(navigator,'webdriver',{configurable:true,get:function(){return false}})}catch(e){}"


def hav(a, b):
    k = math.pi / 180
    x = math.sin((b[0] - a[0]) * k / 2) ** 2 + math.cos(a[0] * k) * math.cos(b[0] * k) * math.sin((b[1] - a[1]) * k / 2) ** 2
    return 2 * 6371000 * math.asin(math.sqrt(x))


def shift(lat, lng, north_m):
    return {"latitude": lat + north_m / 111320.0, "longitude": lng, "accuracy": 5}


def along(path, step):
    out = [tuple(path[0])]
    for a, b in zip(path, path[1:]):
        n = max(1, int(hav(a, b) // step))
        for i in range(1, n + 1):
            out.append((a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n))
    return out


def n_ev(pg, name):
    return pg.evaluate("(window.__gcmSent||[]).filter(x=>x.e===%s).length" % repr(name))


@need_playwright()
class RouteFunnel(unittest.TestCase):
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

    def test_start_engage_once_and_complete_on_the_banner(self):
        ctx = self.b.new_context(viewport={"width": 390, "height": 844}, has_touch=True, is_mobile=True,
                                  geolocation={"latitude": ME[0], "longitude": ME[1], "accuracy": 5}, permissions=["geolocation"])
        pg = ctx.new_page()
        pg.add_init_script(SINK)
        pg.goto(self.base + "/map/pacific-beach")
        pg.wait_for_function("window.ready===true", timeout=120000)
        pg.evaluate("fakeLocate(%f,%f)" % ME)
        pg.evaluate("window._pll = L.latLng(%s); popSet('to')" % DEST)
        pg.wait_for_function("() => window._liveNav && window._liveNav.pts.length > 1", timeout=60000)
        self.assertGreaterEqual(n_ev(pg, "route_searched"), 1)
        searched = pg.evaluate("(window.__gcmSent||[]).filter(x=>x.e==='route_searched')")
        self.assertTrue(any(x.get("p", {}).get("ok") is True for x in searched), searched)
        self.assertEqual(n_ev(pg, "route_started"), 0)
        self.assertEqual(n_ev(pg, "route_engaged"), 0)
        self.assertEqual(n_ev(pg, "route_completed"), 0)

        pg.click("#navStart")
        pg.wait_for_function("() => (window.__gcmSent||[]).some(x=>x.e==='route_started')", timeout=8000)
        self.assertEqual(n_ev(pg, "route_started"), 1)
        started = pg.evaluate("(window.__gcmSent||[]).find(x=>x.e==='route_started')")
        self.assertEqual(started["pl"], "web")
        pg.wait_for_timeout(600)

        ctx.set_geolocation(shift(ME[0], ME[1], 4))
        pg.wait_for_timeout(800)
        self.assertEqual(n_ev(pg, "route_engaged"), 0, "4 m is under 25 ft")
        self.assertEqual(n_ev(pg, "route_completed"), 0)

        ctx.set_geolocation(shift(ME[0], ME[1], 15))
        pg.wait_for_function("() => (window.__gcmSent||[]).filter(x=>x.e==='route_engaged').length>=1", timeout=8000)
        self.assertEqual(n_ev(pg, "route_engaged"), 1)
        engaged = pg.evaluate("(window.__gcmSent||[]).find(x=>x.e==='route_engaged')")
        self.assertEqual(engaged["pl"], "web")
        self.assertEqual(engaged["p"], {})

        ctx.set_geolocation(shift(ME[0], ME[1], 28))
        pg.wait_for_timeout(800)
        self.assertEqual(n_ev(pg, "route_engaged"), 1, "a second move does not engage again")
        self.assertEqual(n_ev(pg, "route_started"), 1)
        self.assertEqual(n_ev(pg, "route_completed"), 0)

        pts = pg.evaluate("window._liveNav.pts")
        drive = along(pts, 15)
        drive = [q for q in drive[:-1] if hav(q, drive[-1]) > 40] + [drive[-1]]
        for q in drive[1:]:
            ctx.set_geolocation({"latitude": q[0], "longitude": q[1], "accuracy": 5})
            pg.wait_for_timeout(200)
        pg.wait_for_selector("#gcmArrive", timeout=8000)
        banner = pg.inner_text("#gcmArrive")
        self.assertIn("You have Arrived!", banner)
        self.assertIn("Have a wonderful life you LEGEND", banner)
        self.assertEqual(n_ev(pg, "route_completed"), 1)
        done = pg.evaluate("(window.__gcmSent||[]).find(x=>x.e==='route_completed')")
        self.assertEqual(done["pl"], "web")
        end = drive[-1]
        ctx.set_geolocation({"latitude": end[0] + 0.00002, "longitude": end[1], "accuracy": 5})
        pg.wait_for_timeout(700)
        self.assertEqual(n_ev(pg, "route_completed"), 1, "arrival counts once")
        self.assertEqual(n_ev(pg, "route_engaged"), 1)
        self.assertEqual(n_ev(pg, "route_started"), 1)
        ctx.close()


if __name__ == "__main__":
    unittest.main()
