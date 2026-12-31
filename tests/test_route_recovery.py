"""No legal route recovery buttons, and What's Risky copy in Settings.

Golf cart Del Mar Plaza to Fletcher Cove fails until LSV mode. LSV Mission Hills
to Bay Park fails until risky roads are on. Plaza to downtown stays failed, with
only the report button. Settings keep What's Risky help under the link, without
the vehicle or local-road-rules helper notes.
"""
import os
import unittest
import os as _env_os, sys as _env_sys
if _env_os.path.dirname(_env_os.path.abspath(__file__)) not in _env_sys.path:
    _env_sys.path.insert(0, _env_os.path.dirname(_env_os.path.abspath(__file__)))
from _env import need_playwright

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

URL = os.environ.get("URL", "http://localhost:8765/map/")
SHOTS = os.environ.get("SHOTS") or os.environ.get("SHOTS_DIR") or ""
LSV_A, LSV_B = (32.9595, -117.2655), (32.9918, -117.2717)
RISKY_A, RISKY_B = (32.75295, -117.18352), (32.78464, -117.2026)
NONE_A, NONE_B = (32.9595, -117.2655), (32.7157, -117.1611)
SINK = "window.GCM_TRACK_SINK=()=>{};try{Object.defineProperty(navigator,'webdriver',{configurable:true,get:()=>false})}catch(e){}"


def shot(pg, name):
    if SHOTS:
        os.makedirs(SHOTS, exist_ok=True)
        pg.screenshot(path=os.path.join(SHOTS, name))


@need_playwright()
class RouteRecovery(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def open_map(self, width=390, height=844, veh=None):
        ctx = self.browser.new_context(viewport={"width": width, "height": height}, service_workers="block")
        pg = ctx.new_page()
        pg.add_init_script(SINK)
        url = URL
        if veh:
            url += ("&" if "?" in url else "?") + "veh=" + veh
        pg.goto(url)
        pg.wait_for_function("window.ready===true", timeout=120000)
        return ctx, pg

    def fail_route(self, pg, a, b):
        pg.evaluate("testRoute(%s,%s)" % (list(a), list(b)))
        pg.wait_for_function("() => /No legal route/.test(document.getElementById('title').textContent)", timeout=60000)

    def test_golf_cart_fail_offers_lsv_and_click_shows_route(self):
        ctx, pg = self.open_map(veh="golf_cart")
        try:
            self.assertEqual(pg.evaluate("MODE"), "golf_cart")
            self.fail_route(pg, LSV_A, LSV_B)
            pg.wait_for_selector("#tryLsv", timeout=30000)
            self.assertIn("Try LSV mode", pg.inner_text("#tryLsv"))
            self.assertEqual(pg.locator("#deadRpt").count(), 1)
            self.assertIn("Is there a road we have wrong?", pg.inner_text("#deadRpt"))
            self.assertNotIn("\u2014", pg.inner_text("#sub"))
            shot(pg, "recovery-lsv-mobile.png")
            pg.click("#tryLsv")
            pg.wait_for_function("() => MODE==='lsv' && window.lastRoute && window.lastRoute.mi>0", timeout=120000)
            self.assertNotIn("No legal route", pg.inner_text("#title"))
            shot(pg, "recovery-lsv-route-mobile.png")
        finally:
            ctx.close()

    def test_risky_fail_offers_allow_risky_and_click_shows_route(self):
        ctx, pg = self.open_map()
        try:
            self.assertEqual(pg.evaluate("MODE"), "lsv")
            self.fail_route(pg, RISKY_A, RISKY_B)
            pg.wait_for_selector("#allowRisky", timeout=30000)
            self.assertIn("Allow risky roads", pg.inner_text("#allowRisky"))
            self.assertEqual(pg.locator("#tryLsv").count(), 0)
            self.assertEqual(pg.locator("#deadRpt").count(), 1)
            shot(pg, "recovery-risky-mobile.png")
            pg.click("#allowRisky")
            pg.wait_for_selector("#riskWarn", timeout=10000)
            warn = pg.inner_text("#riskWarn")
            self.assertIn("500 ft", warn)
            self.assertIn("likely do not allow carts", warn)
            self.assertIn("posted signs", warn)
            self.assertNotIn("\u2014", warn)
            pg.click("#riskWarn .rok")
            pg.wait_for_function("() => risky===true && window.lastRoute && window.lastRoute.mi>0", timeout=60000)
            self.assertTrue(pg.evaluate("document.getElementById('cRisk').classList.contains('on')"))
            shot(pg, "recovery-risky-route-mobile.png")
        finally:
            ctx.close()

    def test_unrecoverable_fail_keeps_report_and_hides_recovery(self):
        ctx, pg = self.open_map(width=1280, height=800)
        try:
            self.fail_route(pg, NONE_A, NONE_B)
            pg.wait_for_timeout(4000)
            self.assertIn("No legal route", pg.inner_text("#title"))
            self.assertEqual(pg.locator("#deadRpt").count(), 1)
            self.assertEqual(pg.locator("#tryLsv").count(), 0)
            self.assertEqual(pg.locator("#allowRisky").count(), 0)
            shot(pg, "recovery-none-desktop.png")
        finally:
            ctx.close()

    def test_whats_risky_is_separate_from_town_rule(self):
        ctx, pg = self.open_map(width=1280, height=800)
        try:
            pg.evaluate("setMenu(true)")
            pg.wait_for_timeout(400)
            order = pg.evaluate("""() => {
              const wr=document.getElementById('whatRisky'), help=document.getElementById('riskyHelp');
              const panel=document.getElementById('setPanel');
              return {
                noHint: !document.getElementById('vehHint'),
                noNote: !document.getElementById('rnote'),
                helpAfterLink: !!(wr && help && wr.compareDocumentPosition(help) & Node.DOCUMENT_POSITION_FOLLOWING),
                help: help && help.textContent,
                panel: panel && panel.innerText
              };
            }""")
            self.assertTrue(order["noHint"], order)
            self.assertTrue(order["noNote"], order)
            self.assertTrue(order["helpAfterLink"], order)
            self.assertEqual(order["help"], "Risky mode lets a route use short stretches (up to 500 ft) on roads that likely do not allow carts. Use at your own risk, and always follow posted signs.")
            self.assertNotIn("California, LSVs", order["help"])
            self.assertNotIn("Most street-legal LSVs can use 35 mph roads", order["panel"])
            self.assertNotIn("Local road rules are still being checked", order["panel"])
            self.assertNotIn("\u2014", order["help"])
            shot(pg, "whats-risky-desktop.png")
            pg.click("#whatRisky")
            pg.wait_for_selector("#riskWarn", timeout=5000)
            modal = pg.inner_text("#riskWarn")
            self.assertIn("Risky mode", modal)
            self.assertIn("500 ft", modal)
            self.assertIn("likely do not allow carts", modal)
            self.assertNotIn("California, LSVs: roads posted", modal)
            pg.click("#riskWarn .rno")
        finally:
            ctx.close()

        ctx, pg = self.open_map(width=390, height=844)
        try:
            pg.evaluate("setMenu(true)")
            pg.wait_for_timeout(400)
            pg.locator("#setPanel").scroll_into_view_if_needed()
            shot(pg, "whats-risky-mobile.png")
            help_txt = pg.inner_text("#riskyHelp")
            self.assertEqual(help_txt, "Risky mode lets a route use short stretches (up to 500 ft) on roads that likely do not allow carts. Use at your own risk, and always follow posted signs.")
            self.assertEqual(pg.locator("#vehHint,#rnote").count(), 0)
            panel = pg.inner_text("#setPanel")
            self.assertNotIn("Most street-legal LSVs can use 35 mph roads", panel)
            self.assertNotIn("Local road rules are still being checked", panel)
        finally:
            ctx.close()



AMI_A, AMI_B = (27.54, -82.74), (27.51, -82.71)
FMB_A, FMB_B = (26.45114, -81.94786), (26.44486, -81.93523)
SEA_A, SEA_B = (30.59, -81.42), (30.68, -81.42)
REC_SINK = "window.__ev=[];window.GCM_TRACK_SINK=(o)=>{window.__ev.push(o)};try{Object.defineProperty(navigator,'webdriver',{configurable:true,get:()=>false})}catch(e){}"


@need_playwright()
class DesignatedDeadEnd(unittest.TestCase):
    """Golf Cart mode in a designated-only town with no cart roads near the pins.

    Anna Maria Island and Fort Myers Beach have no designated cart roads, so Golf
    Cart mode used to say "No road near one of those points" with no recovery.
    It now says designated roads only and offers Try LSV mode. Pins out at sea
    (Amelia Island) still say no road nearby.
    """

    @classmethod
    def setUpClass(cls):
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def open_town(self, slug, veh="golf_cart"):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        pg = ctx.new_page()
        pg.add_init_script(REC_SINK)
        base = URL.split("/map")[0]
        pg.goto(base + "/map/" + slug + "?veh=" + veh)
        pg.wait_for_function("window.ready===true", timeout=120000)
        return ctx, pg

    def failed(self, pg, a, b):
        pg.evaluate("testRoute(%s,%s)" % (list(a), list(b)))
        pg.wait_for_function("() => /No legal route|No route/.test(document.getElementById('title').textContent)", timeout=60000)
        pg.wait_for_timeout(5000)
        return pg.evaluate("window.__ev.filter(o => o.e==='route_failed').map(o => o.p.reason)")

    def check_designated(self, slug, a, b):
        ctx, pg = self.open_town(slug)
        try:
            self.assertEqual(pg.evaluate("MODE"), "golf_cart")
            reasons = self.failed(pg, a, b)
            self.assertEqual(reasons, ["no_legal_route"])
            sub = pg.inner_text("#sub")
            self.assertIn("Designated cart roads only", sub)
            self.assertNotIn("No road near one of those points", sub)
            pg.wait_for_selector("#tryLsv", timeout=30000)
            shot(pg, "designated-dead-end-" + slug + ".png")
            pg.click("#tryLsv")
            pg.wait_for_function("() => MODE==='lsv' && window.lastRoute && window.lastRoute.mi>0", timeout=120000)
            clicks = pg.evaluate("window.__ev.filter(o => o.e==='route_recovery_click').map(o => o.p.action)")
            self.assertEqual(clicks, ["try_lsv"])
        finally:
            ctx.close()

    def test_anna_maria_golf_cart_offers_lsv(self):
        self.check_designated("annamaria", AMI_A, AMI_B)

    def test_fort_myers_beach_golf_cart_offers_lsv(self):
        self.check_designated("fortmyersbeach", FMB_A, FMB_B)

    def test_amelia_ocean_pins_still_no_road_nearby(self):
        ctx, pg = self.open_town("ameliaisland")
        try:
            reasons = self.failed(pg, SEA_A, SEA_B)
            self.assertEqual(reasons, ["no_road_nearby"])
            self.assertIn("No road near one of those points", pg.inner_text("#sub"))
            self.assertEqual(pg.locator("#tryLsv").count(), 0)
        finally:
            ctx.close()

    def test_allow_risky_click_is_tracked(self):
        ctx = self.browser.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
        pg = ctx.new_page()
        pg.add_init_script(REC_SINK)
        try:
            pg.goto(URL)
            pg.wait_for_function("window.ready===true", timeout=120000)
            pg.evaluate("testRoute(%s,%s)" % (list(RISKY_A), list(RISKY_B)))
            pg.wait_for_selector("#allowRisky", timeout=60000)
            pg.click("#allowRisky")
            clicks = pg.evaluate("window.__ev.filter(o => o.e==='route_recovery_click').map(o => o.p.action)")
            self.assertEqual(clicks, ["allow_risky"])
        finally:
            ctx.close()


if __name__ == "__main__":
    unittest.main()
