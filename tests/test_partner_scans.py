"""Scan dashboard (Max, Dec 14 2026): the owner sees scans per sticker and cart by day over 30 and 90
days, previews the Monday digest, and a visit that began on a sticker and then searches a route adds one to
"then searched a route". Real partner Worker locally (scripts/partner_dev.mjs); nothing leaves the machine."""
import json
import os
import sys
import unittest
import os as _env_os, sys as _env_sys
_env_dir = _env_os.path.dirname(_env_os.path.abspath(__file__))
if _env_dir not in _env_sys.path:
    _env_sys.path.insert(0, _env_dir)
from _env import need_node, need_playwright
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from partner_dev_server import PartnerDev, node_ok, sign_in

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SHOTS = os.environ.get("SHOTS_DIR") or os.environ.get("SHOTS") or ""

# Sixty days of made-up scans, backdated straight into the in-memory database.
DAYS = "WITH RECURSIVE d(i) AS (SELECT 1 UNION ALL SELECT i+1 FROM d WHERE i<60) "
SQL = [
    [DAYS + "INSERT INTO qr_scans(code,day,n) SELECT l.code, date('now','-'||i||' day'), "
     "CASE l.label WHEN 'Cart stickers' THEN 6 + (i*5 % 9) WHEN 'Front desk' THEN 1 + (i*7 % 5) ELSE (i*3 % 4) END FROM d, qr_links l"],
    [DAYS + "INSERT INTO qr_routes(code,day,n) SELECT l.code, date('now','-'||i||' day'), "
     "CASE l.label WHEN 'Cart stickers' THEN 2 + (i % 3) WHEN 'Front desk' THEN (i % 2) ELSE 0 END FROM d, qr_links l"],
    ["UPDATE qr_links SET scans=(SELECT COALESCE(SUM(n),0) FROM qr_scans WHERE code=qr_links.code)"],
    [DAYS + "INSERT INTO code_uses_day(code,day,n) SELECT c.code, date('now','-'||i||' day'), 1 + (i % 3) "
     "FROM d, codes c WHERE c.cart_label<>'' AND ((i + unicode(c.cart_label) + length(c.cart_label)) % 4)=0"],
    ["UPDATE codes SET uses=(SELECT COALESCE(SUM(n),0) FROM code_uses_day WHERE code=codes.code) WHERE cart_label<>''"],
]
SEED = {
    "slug": "lajollacartco", "name": "La Jolla Cart Co", "owner": "owner@example.com", "region_id": "sd",
    "shop": {"color": "#0b6e86"},
    "calls": [["/shop/qr", {"label": "Cart stickers"}], ["/shop/qr", {"label": "Front desk"}],
              ["/shop/qr", {"label": "Hotel lobby card"}], ["/shop/fleet", {"carts": "1-14"}]],
    "sql": SQL,
}


def shot(page, name, **kw):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name), **kw)


def get_json(url, cookie):
    req = urllib.request.Request(url, headers={"cookie": cookie})
    with urllib.request.urlopen(req) as r:
        return json.loads(r.read())


@need_playwright()
@need_node()
class ScanDashboard(unittest.TestCase):
    def test_dashboard_digest_and_route_attribution(self):
        with PartnerDev(SEED) as dev, sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = b.new_context(viewport={"width": 1000, "height": 1100})
            pg = ctx.new_page()
            for host in ("photon.komoot.io", "nominatim.openstreetmap.org"):
                pg.route("**://%s/**" % host, lambda r: r.abort())
            sign_in(pg, dev.url, "owner@example.com")
            pg.wait_for_selector("#scanBody #scanChart", timeout=30000)
            card = pg.inner_text("#scanCard")
            self.assertNotIn("\u2014", card)
            self.assertIn("Last 30 days", card)
            self.assertIn("Then searched a route", card)
            self.assertEqual(pg.locator("#scanLinks tbody tr").count(), 3)
            first = pg.inner_text("#scanLinks tbody tr:first-child")
            self.assertIn("Cart stickers", first, "busiest sticker first")
            total30 = int(pg.inner_text("#scanTotal").replace(",", ""))
            self.assertGreater(total30, 100)
            self.assertGreater(int(pg.inner_text("#scanRoutes").replace(",", "")), 10)
            self.assertIn("last 30 days", pg.get_attribute("#scanChart", "aria-label"))
            self.assertGreater(pg.locator("#scanChart rect[fill='#14b8c4']").count(), 20)
            # By cart: 14 carts, ten shown, then all.
            self.assertEqual(pg.locator("#scanCarts tbody tr").count(), 10)
            pg.click("#scanCartsMore")
            self.assertEqual(pg.locator("#scanCarts tbody tr").count(), 14)
            # 90 days shows more scans than 30.
            pg.click("[data-range='90']")
            pg.wait_for_function("document.querySelector('#scanChart') && document.querySelector('#scanChart').getAttribute('aria-label').includes('90 days')")
            total90 = int(pg.inner_text("#scanTotal").replace(",", ""))
            self.assertGreater(total90, total30)
            pg.click("[data-range='30']")
            pg.wait_for_function("document.querySelector('#scanChart').getAttribute('aria-label').includes('30 days')")
            pg.locator("#scanCard").scroll_into_view_if_needed()
            shot(pg, "dashboard-desktop.png", full_page=False)
            pg.locator("#scanCard").screenshot(path=os.path.join(SHOTS, "dashboard-card.png")) if SHOTS else None
            # The Monday digest preview: email is off, the owner can opt out.
            pg.click("#digestSee")
            pg.wait_for_selector("#digestFrame")
            self.assertIn("off for now", pg.inner_text("#digestState"))
            fr = pg.frame_locator("#digestFrame")
            fr.locator("text=Your week on Golf Cart Maps").wait_for()
            body = fr.locator("body").inner_text()
            self.assertIn("La Jolla Cart Co", body)
            self.assertIn("Top stickers", body)
            self.assertIn("Cart stickers", body)
            self.assertNotIn("\u2014", body)
            self.assertTrue(pg.is_checked("#digestOn"))
            pg.uncheck("#digestOn")
            pg.wait_for_selector("#scanMsg.ok:has-text('will not get')")
            pg.check("#digestOn")
            pg.wait_for_selector("#scanMsg.ok:has-text('will get')")
            pg.locator("#digestBox").scroll_into_view_if_needed()
            shot(pg, "digest-preview-desktop.png")
            if SHOTS:
                pg.locator("#digestBox").screenshot(path=os.path.join(SHOTS, "digest-card.png"))
            ph = ctx.new_page()
            ph.set_viewport_size({"width": 390, "height": 900})
            ph.goto(dev.url + "/partner", wait_until="domcontentloaded")
            ph.wait_for_selector("#scanBody #scanChart", timeout=30000)
            ph.locator("#scanCard").scroll_into_view_if_needed()
            shot(ph, "dashboard-phone.png")
            ph.close()

            # A renter scans a sticker, then searches a route: one more in "then searched a route".
            cookie = "; ".join("%s=%s" % (c["name"], c["value"]) for c in ctx.cookies())
            before = get_json(dev.url + "/api/partner/shop/scans", cookie)
            code = before["links"][0]["code"]
            rp = b.new_context(viewport={"width": 390, "height": 844}).new_page()
            sent = []
            rp.on("request", lambda r: sent.append(r.post_data) if r.url.endswith("/public/qr-route") else None)
            rp.goto(dev.url + "/q/" + code, wait_until="domcontentloaded")
            rp.wait_for_function("window.ready === true", timeout=60000)
            self.assertEqual(sent, [], "scanning alone sends nothing")
            with rp.expect_request(lambda r: r.url.endswith("/public/qr-route"), timeout=30000) as rq:
                rp.evaluate("trackRoute(true, 1.5)")
            self.assertEqual(json.loads(rq.value.post_data), {"code": code})
            rp.evaluate("trackRoute(true, 2.5)")
            rp.wait_for_timeout(500)
            self.assertEqual(len(sent), 1, "one count per visit")
            after = get_json(dev.url + "/api/partner/shop/scans", cookie)
            self.assertEqual(after["totals"]["routes"], before["totals"]["routes"] + 1)
            self.assertEqual(after["totals"]["scans"], before["totals"]["scans"] + 1, "the scan itself counted too")

            # A visitor who says do not track is never counted for the route search.
            dnt = b.new_context(viewport={"width": 390, "height": 844})
            dnt.add_init_script("Object.defineProperty(navigator, 'doNotTrack', {get: () => '1'})")
            dp = dnt.new_page()
            seen = []
            dp.on("request", lambda r: seen.append(r.url) if r.url.endswith("/public/qr-route") else None)
            dp.goto(dev.url + "/q/" + code, wait_until="domcontentloaded")
            dp.wait_for_function("window.ready === true", timeout=60000)
            dp.evaluate("trackRoute(true, 1.5)")
            dp.wait_for_timeout(500)
            self.assertEqual(seen, [])
            b.close()


if __name__ == "__main__":
    unittest.main()
