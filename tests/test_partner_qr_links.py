"""QR codes card (Max t668u): a shop makes a permanent QR short link, downloads it (PNG and SVG),
sets up its map popup (headline, message, code box) with a live preview, points the link at
another site and back, and a renter's scan lands on the shop map with the popup and can unlock
with a code. Real partner Worker locally (scripts/partner_dev.mjs); nothing leaves the machine."""
import os
import sys
import unittest
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from partner_dev_server import PartnerDev, node_ok, sign_in

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SHOTS = os.environ.get("SHOTS_DIR") or os.environ.get("SHOTS") or ""
SEED = {"slug": "lajollacartco", "name": "La Jolla Cart Co", "owner": "owner@example.com", "region_id": "sd",
        "shop": {"color": "#0b6e86"}, "codes": [{"code": "DESKCODE", "expires_days": None}]}


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def head_location(url):
    op = urllib.request.build_opener(_NoRedirect)
    try:
        op.open(url)
    except urllib.error.HTTPError as e:
        return e.code, e.headers.get("location")
    return 200, None


def shot(page, name, **kw):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        page.screenshot(path=os.path.join(SHOTS, name), **kw)


@unittest.skipIf(sync_playwright is None or not node_ok(), "needs playwright and node 22+ (browser CI job)")
class QrLinksCard(unittest.TestCase):
    def test_make_download_popup_retarget_and_scan(self):
        with PartnerDev(SEED) as dev, sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = b.new_context(accept_downloads=True, viewport={"width": 1000, "height": 1000})
            pg = ctx.new_page()
            for host in ("photon.komoot.io", "nominatim.openstreetmap.org"):
                pg.route("**://%s/**" % host, lambda r: r.abort())
            sign_in(pg, dev.url, "owner@example.com")
            pg.wait_for_selector("#qrLinksCard #qrNone")
            pg.click("#qrNew")
            pg.wait_for_selector("#qrLinkTable [data-qr]")
            code = pg.get_attribute("#qrLinkTable [data-qr]", "data-qr")
            self.assertRegex(code, r"^[a-z2-9]{8}$")
            body = pg.inner_text("#qrLinksCard")
            self.assertIn("/q/" + code, body)
            self.assertIn("Goes to your shop map with your popup", body)
            self.assertIn("Cart stickers", body)
            self.assertNotIn("\u2014", body)
            self.assertEqual(pg.locator("[data-qr-thumb] svg").count(), 1)
            # Downloads: 2048 px PNG and a standalone SVG.
            with pg.expect_download() as dl:
                pg.click("[data-qr-png]")
            d = dl.value
            self.assertEqual(d.suggested_filename, "lajollacartco-qr-%s.png" % code)
            with open(d.path(), "rb") as f:
                head = f.read(24)
            self.assertEqual(head[:8], b"\x89PNG\r\n\x1a\n")
            self.assertEqual(int.from_bytes(head[16:20], "big"), 2048)
            if SHOTS:
                d.save_as(os.path.join(SHOTS, "qr-download.png"))
            with pg.expect_download() as dl2:
                pg.click("[data-qr-svg]")
            with open(dl2.value.path(), encoding="utf-8") as f:
                svg = f.read()
            self.assertIn("<svg", svg)
            self.assertNotIn("<script", svg)
            # Popup: fields drive the live preview, then save.
            pg.fill("#qrPopHeadline", "Welcome to La Jolla!")
            pg.fill("#qrPopMessage", "Stay on the green roads.")
            pg.select_option("#qrPopCode", "ask")
            prev = pg.inner_text("#qrPopupPreview")
            self.assertIn("Golf Cart Maps, brought to you by La Jolla Cart Co", prev)
            self.assertIn("Welcome to La Jolla!", prev)
            self.assertEqual(pg.locator("#qrPopupPreview input").count(), 1)
            pg.click("#qrPopSave")
            pg.wait_for_selector("#qrMsg.ok:has-text('Popup saved')")
            if SHOTS:
                os.makedirs(SHOTS, exist_ok=True)
                pg.locator("#qrLinksCard").screenshot(path=os.path.join(SHOTS, "qr-admin-card.png"))
            # Point it somewhere else: a bad link is refused, a good one sticks.
            pg.click("[data-qr-edit]")
            pg.check("input[name=qrMode][value=custom]")
            pg.fill("#qrEditUrl", "javascript:alert(1)")
            pg.click("#qrEditSave")
            pg.wait_for_selector("#qrMsg.err")
            pg.fill("#qrEditUrl", "https://example.com/winter")
            pg.click("#qrEditSave")
            pg.wait_for_selector("#qrMsg.ok:has-text('your link')")
            self.assertIn("https://example.com/winter", pg.inner_text(".qr-target"))
            self.assertEqual(head_location(dev.url + "/q/" + code), (302, "https://example.com/winter"))
            pg.click("[data-qr-edit]")
            pg.check("input[name=qrMode][value=default]")
            pg.click("#qrEditSave")
            pg.wait_for_selector("#qrMsg.ok:has-text('shop map')")
            status, loc = head_location(dev.url + "/q/" + code)
            self.assertEqual(status, 302)
            self.assertEqual(loc, dev.url + "/map/sandiego?shop=lajollacartco&src=qr&qr=" + code)
            # A renter scans: "Code required" locks the map behind the popup.
            rp = ctx.new_page()
            rp.set_viewport_size({"width": 390, "height": 844})
            rp.goto(dev.url + "/q/" + code, wait_until="domcontentloaded")
            rp.wait_for_selector("#qrPopup.qrLocked", timeout=30000)
            self.assertIn("/map/sandiego", rp.url)
            txt = rp.inner_text("#qrPopup")
            self.assertIn("brought to you by La Jolla Cart Co", txt)
            self.assertIn("Welcome to La Jolla!", txt)
            self.assertIn("Enter your rental code to unlock the map", txt)
            self.assertEqual(rp.locator("#qrPopup .qrClose").count(), 0, "no close while locked")
            self.assertEqual(rp.locator("#qrLockBack").count(), 1)
            self.assertTrue(rp.evaluate("document.documentElement.classList.contains('qrMapLocked')"))
            rp.wait_for_timeout(400)
            shot(rp, "qr-locked-phone.png")
            # The map underneath takes no input: a drag and a wheel over the map do not move it.
            pane = "() => { const e = document.querySelector('#map .leaflet-map-pane'); return e ? e.style.transform : null; }"
            before = rp.evaluate(pane)
            top = rp.evaluate("document.elementFromPoint(195, 120).id")
            self.assertEqual(top, "qrLockBack", "the shield is on top of the map")
            rp.mouse.move(195, 120)
            rp.mouse.down()
            rp.mouse.move(260, 200, steps=5)
            rp.mouse.up()
            rp.mouse.wheel(0, -400)
            rp.keyboard.press("Escape")
            self.assertEqual(rp.locator("#qrPopup.qrLocked").count(), 1, "Escape does not close it")
            if before is not None:
                self.assertIsNotNone(before)
                self.assertEqual(rp.evaluate(pane), before, "map did not move")
            self.assertEqual(rp.evaluate("getComputedStyle(document.getElementById('top')).pointerEvents"), "none", "search is disabled")
            self.assertNotEqual(rp.evaluate("getComputedStyle(document.getElementById('sheet')).filter"), "none", "the sheet is blurred")
            # Wrong code keeps it locked.
            rp.fill("#qrPopupInput", "WRONG1")
            rp.click("#qrPopup button[type=submit]")
            rp.wait_for_selector("#qrPopup .qrNote.err")
            self.assertTrue(rp.evaluate("document.documentElement.classList.contains('qrMapLocked')"))
            # Right code unlocks the map.
            rp.fill("#qrPopupInput", "deskcode")
            rp.click("#qrPopup button[type=submit]")
            rp.wait_for_selector("#qrPopup .qrNote.ok")
            rp.wait_for_selector("#partnerTip")
            rp.wait_for_function("!document.documentElement.classList.contains('qrMapLocked')")
            self.assertEqual(rp.locator("#qrLockBack").count(), 0)
            rp.wait_for_selector("#qrPopup .qrClose")
            rp.wait_for_timeout(400)
            shot(rp, "qr-unlocked-phone.png")
            rp.click("#qrPopup .qrClose")
            self.assertEqual(rp.locator("#qrPopup").count(), 0)
            # Same device, new browser session (session storage cleared): no lock, no popup.
            rp.evaluate("sessionStorage.clear()")
            rp.reload(wait_until="domcontentloaded")
            rp.wait_for_function("window.ready === true", timeout=30000)
            rp.wait_for_timeout(1500)
            self.assertEqual(rp.locator("#qrPopup").count(), 0)
            self.assertFalse(rp.evaluate("document.documentElement.classList.contains('qrMapLocked')"))
            # A different device (fresh context) is locked.
            fresh = b.new_context(viewport={"width": 390, "height": 844})
            fp = fresh.new_page()
            fp.goto(dev.url + "/q/" + code, wait_until="domcontentloaded")
            fp.wait_for_selector("#qrPopup.qrLocked", timeout=30000)
            fresh.close()
            # Scans counted (two navigations to /q/; HEAD-less urllib GETs count too).
            pg.reload(wait_until="domcontentloaded")
            pg.wait_for_selector("#qrLinkTable .qr-scans")
            self.assertGreaterEqual(int(pg.inner_text("#qrLinkTable .qr-scans")), 3)
            b.close()


if __name__ == "__main__":
    unittest.main()
