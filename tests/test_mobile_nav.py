"""Phone header on marketing pages: one row, then a menu for the other links.

scripts/seo_common.page builds the header for the homepage, town hub, rental
shops, manufacturers, region pages, and town guides. Wider than 768px the
links stay in a row and the menu button stays hidden. /partner/ is the shop
editor and does not use this header.
"""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import seo_common as C

try:
    from playwright.sync_api import sync_playwright
except ImportError:
    sync_playwright = None

SHOTS = os.environ.get("SHOTS_DIR") or tempfile.mkdtemp(prefix="mobile-nav-")
LINKS = ("Map", "Towns", "Guides", "For Rental Shops", "For Manufacturers")
PILL = "Golf cart & LSV map · beach & golf towns · iPhone + Android · CarPlay + Android Auto"  # guard-change: Android/Google Play now on the site (Max, Dec 19 2026, t827u/t828u)


def _metrics(page):
    return page.evaluate(
        """() => {
      const box = (el) => {
        if (!el) return null;
        const r = el.getBoundingClientRect();
        const s = getComputedStyle(el);
        return {d: s.display, t: r.top, l: r.left, r: r.right, b: r.bottom, w: r.width, h: r.height,
                sw: el.scrollWidth, cw: el.clientWidth};
      };
      const q = (s) => document.querySelector(s);
      const head = q('header');
      const nav = q('#site-nav');
      const links = [...nav.querySelectorAll('a')].map((a) => Object.assign({text: a.textContent.trim()}, box(a)));
      return {
        iw: innerWidth, sw: document.documentElement.scrollWidth,
        hh: head.getBoundingClientRect().height,
        home: box(q('a.home')),
        app: box(q('a.nav-app-bar')),
        toggle: box(q('.nav-toggle')),
        expanded: q('.nav-toggle').getAttribute('aria-expanded'),
        nav: box(nav),
        open: nav.classList.contains('is-open'),
        links
      };
    }"""
    )


class MobileNavMarkup(unittest.TestCase):
    def test_shared_header_has_a_menu_button(self):
        html = C.page("Title", "Description.", "/example", "<p>Hello</p>", [])
        self.assertIn('class="nav-toggle"', html)
        self.assertIn('aria-expanded="false"', html)
        self.assertIn('aria-controls="site-nav"', html)
        self.assertIn('aria-label="Menu"', html)
        self.assertIn('id="site-nav"', html)
        self.assertIn('aria-label="Site"', html)
        for label in LINKS:
            self.assertIn(">%s</a>" % label, html)
        self.assertIn(">Get the App</a>", html)
        self.assertIn("@media(max-width:768px)", html)
        self.assertIn(".nav-app-bar,.nav-toggle{display:none}", html)
        self.assertNotIn("\u2014", html)


@unittest.skipIf(sync_playwright is None, "playwright not installed (runs in the browser CI job)")
class MobileNavBrowser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        import seo_landing as L
        import seo_partner as P

        cls.home = L.render()
        cls.shops = P.shops_page()
        cls.mfg = P.manufacturers_page()
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch()

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()

    def setUp(self):
        self.ctx = None

    def tearDown(self):
        if self.ctx:
            self.ctx.close()

    def show(self, html, width, height):
        self.ctx = self.browser.new_context(viewport={"width": width, "height": height})
        page = self.ctx.new_page()
        page.set_content(html, wait_until="domcontentloaded")
        return page

    def assert_no_overflow(self, m):
        self.assertLessEqual(m["sw"], m["iw"] + 1, m)

    def assert_compact_row(self, m):
        self.assert_no_overflow(m)
        self.assertLessEqual(m["hh"], 80, m["hh"])
        self.assertGreater(m["hh"], 40)
        self.assertEqual(m["toggle"]["d"], "flex")
        self.assertEqual(m["app"]["d"], "block")
        self.assertGreater(m["home"]["w"], 80)
        self.assertFalse(m["open"])
        self.assertEqual(m["nav"]["d"], "none")
        # Brand, Get the App, and the menu button share one row inside the header.
        for part in (m["home"], m["app"], m["toggle"]):
            self.assertGreaterEqual(part["t"], 0)
            self.assertLessEqual(part["b"], m["hh"] + 1)
            self.assertGreaterEqual(part["l"], 0)
            self.assertLessEqual(part["r"], m["iw"] + 1)
        self.assertLess(m["home"]["l"], m["app"]["l"])
        self.assertLess(m["app"]["r"], m["toggle"]["l"] + 1)
        self.assertLess(max(p["t"] for p in (m["home"], m["app"], m["toggle"])),
                        min(p["b"] for p in (m["home"], m["app"], m["toggle"])))

    def assert_menu_open(self, page):
        m = _metrics(page)
        self.assertEqual(m["expanded"], "true")
        self.assertTrue(m["open"])
        self.assertEqual(m["nav"]["d"], "flex")
        self.assertLessEqual(m["hh"], 80)
        self.assert_no_overflow(m)
        shown = [link["text"] for link in m["links"] if link["d"] != "none" and link["w"] > 0]
        self.assertEqual(shown, list(LINKS))
        for link in m["links"]:
            if link["text"] == "Get the App":
                self.assertEqual(link["d"], "none")
                continue
            self.assertGreaterEqual(link["l"], 0)
            self.assertLessEqual(link["r"], m["iw"] + 1)
            self.assertGreaterEqual(link["h"], 40)
        return m

    def assert_menu_closed(self, page):
        m = _metrics(page)
        self.assertEqual(m["expanded"], "false")
        self.assertFalse(m["open"])
        self.assertEqual(m["nav"]["d"], "none")
        self.assertLessEqual(m["hh"], 80)
        return m

    def test_phone_header_and_hero(self):
        for width, height in ((390, 844), (375, 812)):
            page = self.show(self.home, width, height)
            m = _metrics(page)
            self.assert_compact_row(m)
            self.assertIn("Golf Cart Maps", page.inner_text("a.home"))
            self.assertEqual(page.inner_text("a.nav-app-bar"), "Get the App")
            hero = page.evaluate(
                """() => {
              const pill = document.querySelector('.pill');
              const input = document.querySelector('#townQ');
              const btn = document.querySelector('#townFind button');
              const b = (el) => el.getBoundingClientRect();
              const pr = b(pill), ir = b(input), br = b(btn);
              return {pill: pill.textContent, ph: pr.height, pl: pr.left, pr: pr.right,
                      psw: pill.scrollWidth, pcw: pill.clientWidth,
                      it: ir.top, bt: br.top, ih: ir.height, bh: br.height,
                      il: ir.left, ir: ir.right, bl: br.left, br: br.right,
                      iw: innerWidth, h1: document.querySelector('h1').textContent};
            }"""
            )
            self.assertEqual(hero["pill"], PILL)
            self.assertEqual(hero["h1"], "Know which roads your golf cart can legally ride.")
            self.assertGreater(hero["ph"], 36)  # the yellow badge wraps to a second line
            self.assertGreaterEqual(hero["pl"], 0)
            self.assertLessEqual(hero["pr"], hero["iw"] + 1)
            self.assertLessEqual(hero["psw"], hero["pcw"] + 1)
            self.assertAlmostEqual(hero["it"], hero["bt"], delta=1)
            self.assertAlmostEqual(hero["ih"], hero["bh"], delta=1)
            self.assertLessEqual(hero["ir"], hero["bl"] + 1)
            self.assertLessEqual(hero["br"], hero["iw"] - 8)
            self.assertGreater(hero["ir"] - hero["il"], 160)
            if width == 390:
                page.screenshot(path=os.path.join(SHOTS, "mobile-nav-closed.png"))
            self.ctx.close()
            self.ctx = None

    def test_menu_opens_and_closes(self):
        page = self.show(self.home, 390, 844)
        page.click(".nav-toggle")
        self.assert_menu_open(page)
        page.screenshot(path=os.path.join(SHOTS, "mobile-nav-open.png"))
        page.keyboard.press("Escape")
        self.assert_menu_closed(page)
        page.click(".nav-toggle")
        self.assert_menu_open(page)
        nav = page.evaluate("() => document.querySelector('#site-nav').getBoundingClientRect()")
        page.mouse.click(nav["left"] + 24, nav["bottom"] + 36)
        self.assert_menu_closed(page)
        page.click(".nav-toggle")
        page.locator('#site-nav a[href="/map"]').evaluate(
            "el => el.addEventListener('click', (e) => e.preventDefault())"
        )
        page.click('#site-nav a[href="/map"]')
        self.assert_menu_closed(page)
        self.assert_no_overflow(_metrics(page))

    def test_desktop_keeps_inline_links(self):
        page = self.show(self.home, 1280, 800)
        m = _metrics(page)
        self.assert_no_overflow(m)
        self.assertEqual(m["toggle"]["d"], "none")
        self.assertEqual(m["app"]["d"], "none")
        self.assertFalse(m["open"])
        shown = [link for link in m["links"] if link["d"] != "none" and link["w"] > 0]
        self.assertEqual([link["text"] for link in shown], list(LINKS) + ["Get the App"])
        tops = [link["t"] for link in shown]
        self.assertLess(max(tops) - min(tops), 20)
        self.assertLess(m["nav"]["h"], 56)
        page.screenshot(path=os.path.join(SHOTS, "desktop-nav.png"))

    def test_other_marketing_pages_use_the_same_header(self):
        for html in (self.shops, self.mfg):
            page = self.show(html, 390, 844)
            self.assert_compact_row(_metrics(page))
            page.click(".nav-toggle")
            self.assert_menu_open(page)
            self.ctx.close()
            self.ctx = None
            page = self.show(html, 1280, 800)
            m = _metrics(page)
            self.assertEqual(m["toggle"]["d"], "none")
            self.assert_no_overflow(m)
            shown = [link["text"] for link in m["links"] if link["d"] != "none" and link["w"] > 0]
            self.assertEqual(shown, list(LINKS) + ["Get the App"])
            self.ctx.close()
            self.ctx = None


if __name__ == "__main__":
    unittest.main()
