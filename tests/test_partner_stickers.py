"""Order stickers and print cards (Max, Dec 14 2026). A shop picks a sticker type, size and copies,
ticks its carts and a QR code, sees the live proof and price, and sends a request; the super admin
sees it, approves it, marks it sent to the printer by hand (Sticker Mule is off) and shipped. The shop
also opens a 4 x 9 in rack card and a 5 x 7 in dash placard with its town's cart rules. Real partner
Worker locally (scripts/partner_dev.mjs); nothing leaves the machine and nothing is charged."""
import os
import sys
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

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SHOTS = os.environ.get("SHOTS_DIR") or os.environ.get("SHOTS") or ""
LOGO = "https://logo.example/beach.svg"
LOGO_SVG = ('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18" fill="#f59e0b"/>'
            '<path d="M8 26h24l-4-8H12z" fill="#0b6e86"/></svg>')
SEED = {
    "slug": "myrtlecartco", "name": "Myrtle Cart Co", "owner": "owner@example.com", "region_id": "myrtle",
    "shop": {"color": "#0b6e86", "logo_url": LOGO},
    "calls": [["/shop/fleet", {"carts": "1-6", "expires_days": None}], ["/shop/qr", {"label": "Front desk"}]],
}


def show_logo(page):
    """Playwright does not route requests from a document.write popup, so the test logo is swapped
    for the same SVG as a data URL before a screenshot. The shop's real https logo loads normally."""
    page.evaluate("""(svg) => {
      const url = 'data:image/svg+xml;base64,' + btoa(svg);
      document.querySelectorAll('img').forEach(i => { i.src = url; });
      document.querySelectorAll('svg image').forEach(i => i.setAttribute('href', url));
    }""", LOGO_SVG)
    page.wait_for_function("() => [...document.images].every(i => i.complete && i.naturalWidth > 0)")


def shot(target, name, **kw):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        target.screenshot(path=os.path.join(SHOTS, name), **kw)


class StickerSource(unittest.TestCase):
    def test_wired_once_and_no_em_dashes(self):
        with open(os.path.join(ROOT, "public", "partner", "index.html"), encoding="utf-8") as f:
            page = f.read()
        with open(os.path.join(ROOT, "public", "partner", "admin.js"), encoding="utf-8") as f:
            admin = f.read()
        for src in ("/stickerprice.js", "/partner/stickers.js", "/partner/printables.js"):
            self.assertEqual(page.count('src="%s"' % src), 1, src)
        for hook in ("GCMStickers.card()", "GCMPrintables.card()", "GCMStickerAdmin.card()",
                     "GCMStickers.bind()", "GCMPrintables.bind()", "GCMStickerAdmin.bind()"):
            self.assertEqual(admin.count(hook), 1, hook)
        for rel in ("public/partner/stickers.js", "public/partner/printables.js", "public/stickerprice.js",
                    "lib/partner_stickers.js", "lib/stickermule.js", "lib/partner_printables.js", "lib/partner_print_routes.js"):
            with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
                self.assertNotIn("\u2014", f.read(), rel)


@need_playwright()
@need_node()
class StickerOrders(unittest.TestCase):
    def ctx(self, b, **kw):
        ctx = b.new_context(viewport={"width": 1100, "height": 1000}, **kw)
        ctx.route(LOGO, lambda r: r.fulfill(body=LOGO_SVG, content_type="image/svg+xml"))
        for host in ("photon.komoot.io", "nominatim.openstreetmap.org", "fonts.googleapis.com", "fonts.gstatic.com"):
            ctx.route("**://%s/**" % host, lambda r: r.abort())
        return ctx

    def test_order_stickers_print_cards_and_fulfill(self):
        with PartnerDev(SEED) as dev, sync_playwright() as pw:
            b = pw.chromium.launch()
            ctx = self.ctx(b)
            pg = ctx.new_page()
            sign_in(pg, dev.url, "owner@example.com")
            pg.wait_for_selector("#stickerCard #stickerProducts")
            card = pg.locator("#stickerCard")
            self.assertIn("Tick a QR code or a cart", card.inner_text())
            self.assertTrue(pg.locator("#stickerSend").is_disabled())
            # All six carts plus the front desk QR: seven designs, ten copies each.
            pg.check("#stickerAllCarts")
            pg.check("[data-sticker-pick^='qr:']")
            self.assertEqual(pg.locator("#stickerProof figure").count(), 4)
            self.assertIn("and 3 more", pg.inner_text("#stickerProof"))
            first = pg.locator("#stickerProof figure").first
            self.assertEqual(first.locator("svg image").get_attribute("href"), LOGO)
            self.assertIn("Myrtle Cart Co", first.inner_text())
            self.assertIn("Front desk", first.inner_text())
            self.assertIn("Cart 1", pg.locator("#stickerProof figure").nth(1).inner_text())
            self.assertGreater(first.locator("svg path").first.get_attribute("d").count("M"), 100)
            pg.select_option("#stickerCopies", "10")
            pg.click("[data-sticker-size='2x2']")
            pg.check("input[name=stickerProduct][value=reflective]")
            want = pg.evaluate("() => GCMStickerPrice.dollars(GCMStickerPrice.quote({product:'reflective', size:'2x2', copies:10, designs:7, markup_pct:GCMStickerPrice.DEFAULT_MARKUP_PCT}).quote.total_cents)")
            self.assertEqual(pg.inner_text("#stickerTotal"), want)
            self.assertIn("70 stickers", pg.inner_text("#stickerPrice"))
            self.assertIn("Nothing is charged now", pg.inner_text("#stickerPrice"))
            self.assertEqual(pg.evaluate("() => getComputedStyle(document.querySelector('#stickerProof figure')).width"), "120px")
            pg.fill("#stickerShipName", "Pat Owner")
            pg.fill("#stickerShipAddress", "100 Ocean Blvd\nMyrtle Beach, SC 29577")
            shot(card, "sticker-order-card.png")
            pg.click("#stickerSend")
            pg.wait_for_selector("#stickerMsg.ok")
            self.assertIn("70 stickers, " + want, pg.inner_text("#stickerMsg"))
            self.assertIn("Requested", pg.inner_text("#stickerOrders"))
            self.assertNotIn("\u2014", card.inner_text())

            # Rack card and dash placard: the town's rules from region data, the QR, the logo.
            pg.wait_for_selector("#printablesCard #printRules li")
            rules = [li.inner_text() for li in pg.locator("#printRules li").all()]
            self.assertIn("Daylight hours only.", rules)
            self.assertIn("Posted signs always take precedence. This is not legal advice.", rules)
            self.assertTrue(any("mph or less" in r for r in rules))
            shot(pg.locator("#printablesCard"), "printables-card.png")
            for kind, w, h, name in (("rack_card", 384, 864, "rack-card-4x9.png"), ("placard", 480, 672, "dash-placard-5x7.png")):
                with pg.expect_popup() as pop:
                    pg.click("[data-print-kind='%s']" % kind)
                sheet_pg = pop.value
                sheet_pg.wait_for_selector(".sheet svg")
                self.assertEqual(sheet_pg.get_attribute(".band img", "src"), LOGO)
                show_logo(sheet_pg)
                box = sheet_pg.locator(".sheet").bounding_box()
                self.assertEqual((round(box["width"]), round(box["height"])), (w, h))
                text = sheet_pg.inner_text(".sheet")
                for r in rules:
                    self.assertIn(r, text)
                self.assertIn("Myrtle Cart Co", text)
                self.assertNotIn("\u2014", text)
                over = sheet_pg.evaluate("() => { const s = document.querySelector('.sheet'); return s.scrollHeight > s.clientHeight + 1; }")
                self.assertFalse(over, kind + " content spills past the page")
                shot(sheet_pg.locator(".sheet"), name)
                sheet_pg.close()

            # Phone width: the card fits without sideways scroll.
            pg.set_viewport_size({"width": 390, "height": 900})
            spill = pg.evaluate("() => document.querySelector('#stickerCard').scrollWidth - document.querySelector('#stickerCard').clientWidth")
            self.assertLessEqual(spill, 1)
            shot(card, "sticker-order-card-390.png")

            # Super admin: the request is listed; approve, place by hand, ship with tracking.
            boss_ctx = self.ctx(b)
            bp = boss_ctx.new_page()
            sign_in(bp, dev.url, "max@golfcartmap.com")
            bp.wait_for_selector("#stickerAdminTable [data-admin-order]")
            self.assertIn("Sticker Mule is off", bp.inner_text("#stickerPrinterState"))
            row = bp.locator("#stickerAdminTable [data-admin-order]").first
            self.assertIn("Myrtle Cart Co", row.inner_text())
            self.assertIn("100 Ocean Blvd", row.inner_text())
            shot(bp.locator("#stickerAdminCard"), "sticker-admin-requested.png")
            bp.click("[data-to='approved']")
            bp.wait_for_selector("#stickerAdminTable .pill:has-text('Approved')")
            bp.click("[data-to='sent_to_printer']:has-text('Mark sent to printer')")
            bp.wait_for_selector("#stickerAdminTable .pill:has-text('Sent to printer')")
            self.assertIn("Placed by hand", bp.inner_text("#stickerAdminTable"))
            bp.fill("[data-tracking]", "USPS 9400 1111")
            bp.click("[data-to='shipped']")
            bp.wait_for_selector("#stickerAdminTable .pill:has-text('Shipped')")
            with bp.expect_popup() as pop:
                bp.click("[data-so-files]")
            files = pop.value
            files.wait_for_selector("figure svg")
            show_logo(files)
            self.assertEqual(files.locator("figure").count(), 7)
            self.assertEqual(round(files.locator("figure").first.bounding_box()["width"]), 192)
            shot(files, "sticker-print-files.png", full_page=True)
            shot(bp.locator("#stickerAdminCard"), "sticker-admin-shipped.png")
            # The shop sees the new status and tracking.
            pg.set_viewport_size({"width": 1100, "height": 1000})
            pg.reload(wait_until="domcontentloaded")
            pg.wait_for_selector("#stickerOrders")
            self.assertIn("Shipped", pg.inner_text("#stickerOrders"))
            self.assertIn("USPS 9400 1111", pg.inner_text("#stickerOrders"))
            b.close()


if __name__ == "__main__":
    unittest.main()
