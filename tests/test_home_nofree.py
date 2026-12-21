"""Homepage copy (Max t826u, t827u) and the design-partner no-cost line (Max t829u), Dec 9 2026.

t826u: "change our homepage to remove \"free map\"". t827u: remove the line
"Works in any browser. App Store live with Apple CarPlay." t829u: remove "design partners get it free at no cost"
(and its variants) on every static page. The homepage is built by scripts/seo_landing.py; other pages are listed, not changed.
"""
import glob, os, re, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gcm_built

def read(path, errors="strict"):
    with open(path, encoding="utf-8", errors=errors) as f: return f.read()

BROWSER_LINE = "Works in any browser. App Store live with Apple CarPlay."
DESIGN_PARTNER_NO_COST = re.compile(r"(?i)design.partner[^.<>]*\b(no cost|free)\b")

class HomeNoFree(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = gcm_built.web()
        cls.home = read(os.path.join(cls.out, "index.html"))

    def test_homepage_has_no_free(self):
        # Whole document, head included: title, meta description, og tags, JSON-LD, visible copy, footer.
        hits = [self.home[max(0, m.start() - 60):m.end() + 40] for m in re.finditer(r"(?i)\bfree\b", self.home)]
        self.assertEqual(hits, [], "homepage still says free")

    def test_homepage_browser_line_removed(self):
        self.assertNotIn(BROWSER_LINE, self.home)
        self.assertNotIn("App Store live with Apple CarPlay", self.home)

    def test_homepage_keeps_map_meaning(self):
        self.assertNotIn('<span class="pill">', self.home)  # guard-change: Max t937u Dec 20 2026 asked to drop the busy homepage chip
        self.assertNotIn("Golf cart &amp; LSV map · beach &amp; golf towns", self.home)
        self.assertIn("<h1>Know which roads your golf cart can legally ride.</h1>", self.home)

    def test_design_partner_no_cost_gone_everywhere(self):
        bad = []
        for f in sorted(glob.glob(os.path.join(self.out, "**", "*.html"), recursive=True) + glob.glob(os.path.join(self.out, "**", "*.txt"), recursive=True)):
            t = read(f, errors="replace")
            if DESIGN_PARTNER_NO_COST.search(t): bad.append(os.path.relpath(f, self.out))
        self.assertEqual(bad, [], "design-partner no-cost line still present")

    def test_homepage_footer_other_pages_keep_status(self):
        self.assertIn("Golf Cart Maps (golfcartmap.com). Not legal advice", self.home)
        shops = read(os.path.join(self.out, "for-rental-shops.html"))
        self.assertIn("Golf Cart Maps (golfcartmap.com) is free to use.", shops)

if __name__ == "__main__": unittest.main()
