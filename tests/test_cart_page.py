"""Cart home page: scanning a fleet cart sticker opens that cart's page (shop phone, return time,
report, charging tips, local rules with an "I've read the local cart rules" sign-off, the shop's
zones and spots, Open the map). The shop sees the sign-off log and downloads a CSV. The main map
opened from the shop's QR shades the shop's zones and warns near one. Runs the real partner Worker
locally (scripts/partner_dev.mjs); nothing leaves the machine."""
import os
import sys
import time
import unittest
import os as _env_os, sys as _env_sys
_env_dir = _env_os.path.dirname(_env_os.path.abspath(__file__))
if _env_dir not in _env_sys.path:
    _env_sys.path.insert(0, _env_dir)
from _env import need_node, need_playwright

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from partner_dev_server import PartnerDev, node_ok, sign_in

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SHOTS = os.environ.get("SHOTS_DIR") or os.environ.get("SHOTS") or ""
EM = "\u2014"
ZONE = {"kind": "area", "name": "Boardwalk", "note": "Walkers only.",
        "points": [[32.7905, -117.2550], [32.7905, -117.2530], [32.7890, -117.2530], [32.7890, -117.2550]]}


def seed():
    return {
        "slug": "beachmode", "name": "Beach Mode Rentals", "owner": "owner@example.com",
        "shop": {"color": "#0b6e86", "vehicle": "golf_cart", "rental": {
            "phone": "(619) 555-0100", "rules": "Drivers 16 and up.", "return_spot": "Back lot on Mission Blvd",
            "charging": "Plug in at the shop overnight. Head back at a quarter charge.", "if_cart_dies": "Stay with the cart and call us."}},
        "codes": [{"code": "CARTSEVEN", "cart_label": "7"}, {"code": "DESKCODE"}],
        "affiliates": [{"name": "Taco Stand", "lat": 32.7935, "lon": -117.2540, "offer": "10% off for renters", "coupon": "CART10"}],
        "places": [{"name": "Crystal Pier", "category": "views", "lat": 32.7965, "lon": -117.2560, "note": "Best at sunset"}],
        "calls": [["/shop/offlimits", ZONE],
                  ["/shop/bookings", {"renter_name": "Jamie Rivera", "email": "jamie@example.com", "code": "CARTSEVEN",
                                      "return_at": int(time.time()) + 3 * 3600, "tz": "America/Los_Angeles"}]],
    }


def shot(page, name, full=False):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name), full_page=full)


def block_net(ctx):
    for host in ("photon.komoot.io", "nominatim.openstreetmap.org", "js.hs-scripts.com", "js.hs-analytics.net"):
        ctx.route("**://" + host + "/**", lambda r: r.abort())


@need_playwright()
@need_node()
class CartPage(unittest.TestCase):
    def test_cart_page_signoff_log_csv_and_main_map_zones(self):
        with PartnerDev(seed()) as dev, sync_playwright() as pw:
            b = pw.chromium.launch()
            # ---- Renter on a phone scans the cart 7 sticker ----
            phone = b.new_context(viewport={"width": 390, "height": 844}, device_scale_factor=2, is_mobile=True, has_touch=True)
            block_net(phone)
            rp = phone.new_page()
            rp.goto(dev.url + "/p/beachmode/go?code=CARTSEVEN", wait_until="domcontentloaded")
            rp.wait_for_selector("#cartPage")
            text = rp.inner_text("#cartPage")
            self.assertIn("Cart 7", text)
            self.assertEqual(rp.get_attribute("#cpCall", "href"), "tel:6195550100")
            self.assertTrue(rp.is_visible("#cpReturn"))
            self.assertIn("Back lot on Mission Blvd", text)
            self.assertRegex(text, r"Golf carts may drive on roads posted \d+ mph or less")
            self.assertIn("From the shop: Drivers 16 and up.", text)
            self.assertIn("not legal advice", text)
            self.assertIn("a record, not legal advice", text)
            self.assertIn("Plug in at the shop overnight.", text)
            self.assertIn("Boardwalk", text)
            self.assertIn("CART10", text)
            self.assertIn("Crystal Pier", text)
            self.assertNotIn(EM, text)
            rp.wait_for_selector("#cpReport #rpOpen")
            shot(rp, "renter-cart-page.png")
            shot(rp, "renter-cart-page-full.png", full=True)
            self.assertEqual(rp.locator("#cpSign input").count(), 0)
            self.assertNotIn("initials", text.lower())
            rp.click("#cpSignBtn")
            rp.wait_for_selector("#cpSigned")
            rp.locator("#cpSigned").scroll_into_view_if_needed()
            shot(rp, "renter-cart-signed.png")
            # The device remembers the sign-off for this cart and rules version.
            rp.reload(wait_until="domcontentloaded")
            rp.wait_for_selector("#cartPage #cpSigned")
            # Open the map goes on to the shop's normal renter view for this cart.
            rp.click("#cpMap")
            rp.wait_for_selector(".yay")
            self.assertIn("cart 7", rp.inner_text(".yay"))
            rp.wait_for_selector(".zone-legend")
            shot(rp, "renter-map-after-cart-page.png")
            # A desk code (no cart) skips the cart page.
            dp = phone.new_page()
            dp.goto(dev.url + "/p/beachmode/go?code=DESKCODE", wait_until="domcontentloaded")
            dp.wait_for_selector(".yay")
            self.assertEqual(dp.locator("#cartPage").count(), 0)

            # ---- Main map from the shop's QR: zones shaded, banner near one ----
            mp = phone.new_page()
            mp.goto(dev.url + "/map?shop=beachmode&src=qr", wait_until="domcontentloaded")
            mp.wait_for_function("window.ready === true", timeout=60000)
            mp.wait_for_function("document.getElementById('shopZoneBar') !== null", timeout=30000)
            mp.evaluate("window.fakeLocate(32.7897, -117.2540)")
            mp.wait_for_selector("#shopZoneBar:not([hidden])", timeout=10000)
            self.assertIn("You are in Boardwalk", mp.inner_text("#shopZoneBar"))
            self.assertIn("Beach Mode Rentals asks renters to stay out", mp.inner_text("#shopZoneBar"))
            mp.evaluate("map.setView([32.7897, -117.2540], 17), 0")
            mp.wait_for_timeout(800)
            shot(mp, "renter-main-map-zone-warning.png")
            mp.evaluate("window.fakeLocate(32.8200, -117.2700)")
            mp.wait_for_selector("#shopZoneBar[hidden]", state="attached", timeout=10000)

            # ---- Shop owner on a desktop: log, CSV, charging tips field ----
            desk = b.new_context(accept_downloads=True, viewport={"width": 1280, "height": 900})
            block_net(desk)
            pg = desk.new_page()
            sign_in(pg, dev.url, "owner@example.com")
            pg.wait_for_selector("#signoffCard tr[data-signoff]")
            row = pg.inner_text("#signoffCard tr[data-signoff]")
            self.assertIn("Cart 7", row)
            self.assertNotIn("initials", pg.inner_text("#signoffCard").lower())
            self.assertEqual(pg.locator("#signoffCard thead th").count(), 3)
            self.assertRegex(row, r"r-[0-9a-f]{8}")
            self.assertIn("not legal advice", pg.inner_text("#signoffCard"))
            self.assertEqual(pg.input_value("#rentalCharging"), "Plug in at the shop overnight. Head back at a quarter charge.")
            pg.locator("#signoffCard").scroll_into_view_if_needed()
            shot(pg, "portal-signoff-log.png")
            with pg.expect_download() as dl:
                pg.click("#soCsv")
            d = dl.value
            self.assertRegex(d.suggested_filename, r"^rules-signoffs-\d{4}-\d{2}-\d{2}\.csv$")
            with open(d.path(), encoding="utf-8") as f:
                csv = f.read()
            self.assertTrue(csv.startswith("signed_at_utc,signed_at_local,cart,code,rules_version,rules_text"))
            self.assertIn(",7,CARTSEVEN,r-", csv)
            self.assertNotIn("initials", csv)
            if SHOTS:
                d.save_as(os.path.join(SHOTS, "portal-signoffs.csv"))
            pg.locator("#rentalCharging").scroll_into_view_if_needed()
            shot(pg, "portal-charging-tips.png")
            b.close()


if __name__ == "__main__":
    unittest.main()
