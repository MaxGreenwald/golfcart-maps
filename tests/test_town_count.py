"""Public pages and llms.txt do not cite town, region, guide, or state counts.

Max, Dec 16 2026 (t744u): "yeah drop the counts". The homepage, /golf-cart-maps, /lsv, /app,
/compare, /for-rental-shops, /for-manufacturers, and llms.txt used to say things like
"golf cart map for 249 towns", "249 beach and golf towns in 18 states", "241 of our 249 regions",
"249 regions live", and "299 town guides". They no longer do, and the generators that write them
must not put a count back on a later regeneration.

This replaces the earlier rule that those counts equal the number of regions in regions.json.
guard-change: test_town_count.py now forbids public count phrases instead of requiring them.
"""
import glob, os, re, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import gcm_built
import gen_llms

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")

# A number (or "N of our M") right before a town, region, guide, state, or city word.
COUNT = re.compile(
    r"\b\d[\d,]*\+?\s+(?:[\w&;-]+\s+){0,3}?(?:towns|regions|guides|states|cities|communities)\b"
    r"|\b\d[\d,]* of (?:our|the) \d[\d,]*\b"
    r"|<b>\s*\d[\d,]*\s*</b>\s*<span>\s*(?:regions live|town guides|states|towns|regions)\s*</span>"
    r'|"numberOfItems"',
    re.I)
# Road and speed-limit phrases that carry a number but are not coverage counts.
NOT_A_COUNT = re.compile(r"mph|state (?:law|highway|road|route|park)|by Golf Cart Maps|State (?:Rd|Hwy|Rte|St)\b|\b(?:19|20)\d{2}\b", re.I)

PUBLIC = ["index.html", "golf-cart-maps.html", "lsv.html", "app.html", "compare.html",
          "for-rental-shops.html", "for-manufacturers.html", "llms.txt", "map.html",
          "guides/index.html"]


def hits(text):
    out = []
    for m in COUNT.finditer(text):
        s = text[max(0, m.start() - 40):m.end() + 30]
        if NOT_A_COUNT.search(m.group(0)):
            continue
        out.append(re.sub(r"\s+", " ", s))
    return out


class NoPublicCounts(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = gcm_built.web()

    def _pages(self):
        files = [os.path.join(self.out, p) for p in PUBLIC]
        # Every generated region page and town guide, plus the committed llms.txt.
        files += glob.glob(os.path.join(self.out, "*.html"))
        files += glob.glob(os.path.join(self.out, "*", "*.html"))
        files += glob.glob(os.path.join(self.out, "*", "*", "*.html"))
        files = [f for f in sorted(set(files)) if os.path.isfile(f) and "/road-coverage/" not in f]
        files.append(os.path.join(ROOT, "public", "llms.txt"))
        return files

    def test_no_count_phrases_on_public_pages(self):
        bad = {}
        for f in self._pages():
            with open(f, encoding="utf-8", errors="replace") as fh:
                h = hits(fh.read())
            if h:
                bad[os.path.relpath(f, self.out)] = h[:3]
        self.assertEqual(bad, {}, "public town/region/guide/state count found")

    def test_llms_generated_matches_committed_and_has_no_counts(self):
        with open(os.path.join(ROOT, "public", "llms.txt"), encoding="utf-8") as fh:
            committed = fh.read()
        self.assertEqual(committed, gen_llms.render(), "run scripts/gen_llms.py")
        self.assertEqual(hits(gen_llms.render()), [])
        self.assertIn("free to use", committed.lower())

    def test_generators_do_not_format_a_count(self):
        # The generators themselves must not interpolate a region, state, or guide count.
        bad = []
        for name in ("seo_landing.py", "seo_hubs.py", "seo_partner.py", "seo_compare.py", "gen_llms.py", "seo_common.py", "seo_guides.py"):
            with open(os.path.join(ROOT, "scripts", name), encoding="utf-8") as fh:
                src = fh.read()
            for pat in (r"\{n\}", r"\{ns\}", r"\{guides\}", r"%\(n\)d", r"%\(s\)d", r"%d of our %d", r"numberOfItems"):
                if re.search(pat, src):
                    bad.append((name, pat))
        self.assertEqual(bad, [], "a generator still interpolates a public count")

    def test_detector_catches_the_old_phrases(self):
        for s in ("golf cart map for 249 towns", "249 beach and golf towns in 18 states",
                  "posted 35 mph or less in 241 of our 249 regions", "<b>249</b><span>regions live</span>",
                  "<b>299</b><span>town guides</span>", "Live in 249 regions", "Search any of 249 beach and golf towns",
                  '"numberOfItems": 249'):
            self.assertTrue(hits(s), s)
        for s in ("roads posted 35 mph or less", "AL 182, a state highway", "Rules last checked 2026-12-16 by Golf Cart Maps",
                  "This guide compares the 2026 rules in the states where golf carts are most common"):
            self.assertEqual(hits(s), [], s)


if __name__ == "__main__":
    unittest.main()
