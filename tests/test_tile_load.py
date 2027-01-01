"""Road-tile loader: multi-area files exist, and a failed load clears the header.

A hung or overlapping Coachella tile load used to leave "Loading roads… 5/8 areas"
on screen after the map was ready. The loader now times out, settles every area,
and always leaves the loading subtitle.
"""
import functools
import http.server
import os
import socketserver
import threading
import time
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
PUB = os.path.join(ROOT, "public")
SHOTS = os.environ.get("SHOTS") or os.environ.get("SHOTS_DIR") or ""


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class _S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name))


class RegionTileFiles(unittest.TestCase):
    def test_every_region_index_tile_exists_and_parses(self):
        import json

        def load(path):
            with open(path, encoding="utf-8") as handle:
                return json.load(handle)

        regions = load(os.path.join(PUB, "data", "regions.json"))
        missing = []
        bad = []
        multi = 0
        for region in regions:
            rid = region.get("id")
            if not rid or region.get("general"):
                continue
            index_path = os.path.join(PUB, "data", rid, "index.json")
            if not os.path.isfile(index_path):
                missing.append(rid + "/index.json")
                continue
            index = load(index_path)
            tiles = (index.get("meta") or {}).get("tiles") or []
            if len(tiles) > 1:
                multi += 1
            for key in tiles:
                path = os.path.join(PUB, "data", rid, "tiles", key + ".json")
                if not os.path.isfile(path):
                    missing.append("%s/tiles/%s.json" % (rid, key))
                    continue
                try:
                    segs = load(path)
                except Exception as err:
                    bad.append("%s/%s %s" % (rid, key, err))
                    continue
                if not isinstance(segs, list):
                    bad.append("%s/%s is not a segment list" % (rid, key))
        self.assertEqual(missing, [], "missing tile files")
        self.assertEqual(bad, [], "bad tile files")
        self.assertGreater(multi, 0)
        coachella = load(os.path.join(PUB, "data", "coachella", "index.json"))
        self.assertGreaterEqual(len(coachella["meta"]["tiles"]), 8)


@need_playwright()
class TileLoadUi(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.srv = _S(("127.0.0.1", 0), functools.partial(_Quiet, directory=PUB))
        threading.Thread(target=cls.srv.serve_forever, daemon=True).start()
        cls.base = "http://127.0.0.1:%s/" % cls.srv.server_address[1]
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.srv.shutdown()

    def open_coachella(self, timeout_ms=None, hang_tile=None):
        ctx = self.browser.new_context(viewport={"width": 1600, "height": 1000}, service_workers="block")
        pg = ctx.new_page()
        if timeout_ms:
            pg.add_init_script("window.GCM_TILE_TIMEOUT_MS=%d" % timeout_ms)
        if hang_tile:
            def hang(route):
                if hang_tile in route.request.url:
                    return
                route.continue_()
            pg.route("**/data/coachella/tiles/*.json", hang)
        pg.goto(self.base + "?r=coachella")
        return ctx, pg

    def wait_not_loading(self, pg, timeout=20000):
        pg.wait_for_function(
            """() => {
              const sub = (document.getElementById('sub') || {}).textContent || '';
              return sub.indexOf('Loading roads') < 0;
            }""",
            timeout=timeout,
        )
        return pg.evaluate("() => ({sub: document.getElementById('sub').textContent, ready: window.ready===true, title: document.getElementById('title').textContent})")

    def test_coachella_loads_and_clears_loading_text(self):
        ctx, pg = self.open_coachella()
        try:
            pg.wait_for_function("window.ready===true", timeout=30000)
            st = self.wait_not_loading(pg)
            self.assertNotIn("Loading roads", st["sub"])
            self.assertTrue(st["ready"])
            shot(pg, "coachella-loaded.png")
        finally:
            ctx.close()

    def test_overlapping_zoom_does_not_leave_loading_text(self):
        ctx, pg = self.open_coachella()
        try:
            pg.wait_for_function("window.ready===true", timeout=30000)
            pg.evaluate("map.setZoom(13)")
            pg.evaluate("map.panBy([120,80])")
            st = self.wait_not_loading(pg, timeout=20000)
            self.assertNotIn("Loading roads", st["sub"])
            self.assertTrue(st["ready"])
            shot(pg, "coachella-overlap-settled.png")
        finally:
            ctx.close()

    def test_timed_out_tile_clears_loading_text(self):
        ctx, pg = self.open_coachella(timeout_ms=400, hang_tile="-1164_337")
        try:
            st = self.wait_not_loading(pg, timeout=25000)
            self.assertNotIn("Loading roads", st["sub"])
            self.assertIn("Retry", st["sub"] + st["title"])
            shot(pg, "coachella-timeout-retry.png")
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
