"""Overview map: purple Evolution dealer dots paint on top of green and yellow region circles.

The overview uses Leaflet preferCanvas, which draws later paths over earlier ones on one canvas.
A dealer at a region center must stay purple, the ring around it must stay the region color, and
turning the Evolution dealers checkbox off and back on must put the dealers on top again.

Screenshots go to $SHOTS_DIR (default: a temp dir), never the repo root.
"""
import functools
import http.server
import os
import socketserver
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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUB = os.path.join(ROOT, "public")
SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="rc-dealers-")

GREEN = (32.7, -117.1)   # all checks passing
YELLOW = (33.5, -112.1)  # tracked items
# Region radius is 18px at mi=4000. Dealer radius is 3.5px. 12px is on the circle, off the dot.
RING = 12

PAGE = """<!DOCTYPE html>
<html><head><meta charset="utf-8">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<style>html,body{margin:0;background:#fff}#usmap{width:800px;height:460px}</style>
</head><body>
<div id="usmap"></div>
<label><input type="checkbox" id="showDealers" checked> Evolution dealers</label>
<script src="/vendor/leaflet/leaflet.js"></script>
<script>
L.Map.addInitHook(function () {
  if (this._container && this._container.id === 'usmap') window.__rcMap = this;
});
window.RC = {regions: [
  {n: 'Green Town', c: [32.7, -117.1], mi: 4000, ok: 100, st: 'pass', u: '/g'},
  {n: 'Yellow Town', c: [33.5, -112.1], mi: 4000, ok: 80, st: 'watch', u: '/y'}
], dealers: [
  [32.7, -117.1, 'Green Dealer', 'San Diego', 'CA'],
  [33.5, -112.1, 'Yellow Dealer', 'Phoenix', 'AZ']
]};
</script>
<script src="/road-coverage/coverage.js"></script>
</body></html>"""

SAMPLE = """([lat, lng, dx, dy]) => {
  const map = window.__rcMap;
  const c = document.querySelector('#usmap .leaflet-overlay-pane canvas');
  if (!map || !c || !c.style.width) return null;
  const pt = map.latLngToContainerPoint([lat, lng]);
  const layerPt = map.containerPointToLayerPoint(L.point(pt.x + dx, pt.y + dy));
  const pos = L.DomUtil.getPosition(c);
  const m = c.width / parseFloat(c.style.width);
  const x = Math.round((layerPt.x - pos.x) * m);
  const y = Math.round((layerPt.y - pos.y) * m);
  if (x < 0 || y < 0 || x >= c.width || y >= c.height) return {x, y, rgba: null};
  let d;
  try { d = c.getContext('2d').getImageData(x, y, 1, 1).data; }
  catch (e) { return {x, y, rgba: null, error: String(e)}; }
  return {x, y, rgba: [d[0], d[1], d[2], d[3]]};
}"""


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


class _S(socketserver.ThreadingMixIn, http.server.HTTPServer):
    daemon_threads = True


def kind(rgba):
    """Canvas pixel class for a dealer dot or a region circle. None if it is not one of those."""
    if not rgba or rgba[3] < 40:
        return None
    r, g, b = rgba[0], rgba[1], rgba[2]
    if b > 180 and b > g + 50 and b > r + 40:
        return "purple"
    if g > 120 and g > r + 40 and g > b:
        return "green"
    if r > 150 and g > 100 and b < 90:
        return "yellow"
    return None


@need_playwright()
class DealerDotsOnTop(unittest.TestCase):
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
        cls.srv.server_close()

    def setUp(self):
        self.ctx = self.b.new_context(viewport={"width": 900, "height": 700}, device_scale_factor=1)
        self.pg = self.ctx.new_page()
        self.errors = []
        self.pg.on("pageerror", lambda e: self.errors.append(str(e)))
        self.pg.route("**/tile.openstreetmap.org/**", lambda r: r.abort())
        self.pg.route("**/__dealer_stack__.html", lambda r: r.fulfill(
            status=200, content_type="text/html; charset=utf-8", body=PAGE))
        self.pg.goto(self.base + "/__dealer_stack__.html")

    def tearDown(self):
        self.ctx.close()

    def sample(self, lat, lng, dx=0, dy=0):
        return self.pg.evaluate(SAMPLE, [lat, lng, dx, dy])

    def wait_kind(self, lat, lng, dx, expect):
        last = None
        for _ in range(40):
            last = self.sample(lat, lng, dx, 0)
            if last and kind(last.get("rgba")) == expect:
                return last
            self.pg.wait_for_timeout(50)
        self.fail("expected %s at %s,%s +%spx, got %s" % (expect, lat, lng, dx, last))

    def shot(self, name):
        os.makedirs(SHOTS, exist_ok=True)
        self.pg.locator("#usmap").screenshot(path=os.path.join(SHOTS, name))

    def shot_centers(self, name):
        """Tight crops of each region circle so the dealer dot is easy to see."""
        os.makedirs(SHOTS, exist_ok=True)
        pts = self.pg.evaluate("""() => {
          const map = window.__rcMap;
          const box = document.getElementById('usmap').getBoundingClientRect();
          return [[32.7, -117.1], [33.5, -112.1]].map(([lat, lng]) => {
            const p = map.latLngToContainerPoint([lat, lng]);
            return {x: box.x + p.x, y: box.y + p.y};
          });
        }""")
        for i, p in enumerate(pts):
            self.pg.screenshot(path=os.path.join(SHOTS, "%s-%d.png" % (name, i)), clip={
                "x": p["x"] - 48, "y": p["y"] - 48, "width": 96, "height": 96})

    def test_dealers_stay_above_green_and_yellow(self):
        # Centers are the dealer dots. The ring is the region circle outside the dot.
        self.wait_kind(*GREEN, 0, "purple")
        self.wait_kind(*GREEN, RING, "green")
        self.wait_kind(*YELLOW, 0, "purple")
        self.wait_kind(*YELLOW, RING, "yellow")
        self.shot("dealers-on.png")
        self.shot_centers("center-on")

        self.pg.locator("#showDealers").click()
        self.wait_kind(*GREEN, 0, "green")
        self.wait_kind(*YELLOW, 0, "yellow")
        self.shot("dealers-off.png")

        self.pg.locator("#showDealers").click()
        self.wait_kind(*GREEN, 0, "purple")
        self.wait_kind(*GREEN, RING, "green")
        self.wait_kind(*YELLOW, 0, "purple")
        self.wait_kind(*YELLOW, RING, "yellow")
        self.shot("dealers-back-on.png")
        self.shot_centers("center-back-on")
        # The ring around the dot still opens the region popup. The dot is on top, the circle is still there.
        spot = self.pg.evaluate("""(dx) => {
          const map = window.__rcMap;
          const box = document.getElementById('usmap').getBoundingClientRect();
          const p = map.latLngToContainerPoint([32.7, -117.1]);
          return {x: box.x + p.x + dx, y: box.y + p.y};
        }""", RING)
        self.pg.mouse.click(spot["x"], spot["y"])
        popup = self.pg.locator(".leaflet-popup-content")
        popup.wait_for()
        self.assertIn("Green Town", popup.inner_text())
        self.assertEqual(self.errors, [])


if __name__ == "__main__":
    unittest.main()
