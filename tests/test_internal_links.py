"""Internal links across the static SEO pages (Gary GTM internal-linking pass, approved by Max Dec 28 2026).

Guards four things so they cannot regress:
1. Every region page that has child town guides links to each of them.
2. Every town guide has a nearby block: authored or same-region siblings in multi-guide regions, and for a guide that is
   the only one in its region, nearby guides in other regions (when any are close) plus its parent region page.
3. The laws-by-state guide links to the striking-distance town guides named in the audit, and every internal link on it
   resolves to a generated page.
4. /compare (in the sitemap) has inbound internal links: the shared footer links it from every static SEO page.
Also checks that every internal link added by these blocks resolves to a generated page."""
import glob, json, os, re, sys, tempfile, unittest
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import seo_common as C

LAWS = "/guides/golf-cart-laws-by-state-2026"
KEY_TOWNS = ["/coachella/palm-desert", "/keywest/key-west", "/fortmyersbeach/fort-myers-beach", "/venice/venice",
             "/peachtreecity/peachtree-city", "/senoia/senoia", "/dauphinisland/dauphin-island"]
HREF = re.compile(r'href="(/[^"#?]*)')

def page_file(out, path):
    path = path.rstrip("/") or "/"
    if path == "/": return os.path.join(out, "index.html")
    for cand in (path + ".html", os.path.join(path, "index.html"), path):
        f = os.path.join(out, cand.lstrip("/"))
        if os.path.isfile(f): return f
    return None

class InternalLinks(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(); cls.out = cls.tmp.name
        import build_web
        build_web.build(out=cls.out)
    @classmethod
    def tearDownClass(cls): cls.tmp.cleanup()

    def towns(self):
        return [json.load(open(f, encoding="utf-8")) for f in sorted(glob.glob(os.path.join(C.ROOT, "content", "towns", "*", "*.json")))]

    def html(self, path):
        f = page_file(self.out, path); self.assertTrue(f, "no generated page for " + path)
        with open(f, encoding="utf-8") as fh: return fh.read()

    def resolves(self, href):
        return page_file(self.out, href) is not None or os.path.exists(os.path.join(self.out, href.lstrip("/")))

    def test_region_pages_link_child_town_guides(self):
        kids = {}
        for t in self.towns(): kids.setdefault(t["region"], []).append("/%s/%s" % (t["region"], t["slug"]))
        self.assertGreaterEqual(len(kids), 300)
        for rslug, urls in sorted(kids.items()):
            h = self.html("/" + rslug)
            block = re.search(r"<h2>Town guides</h2><ul>(.*?)</ul>", h, re.S)
            self.assertTrue(block, "/%s has no Town guides block" % rslug)
            for u in urls:
                self.assertIn('href="%s"' % u, block.group(1), "/%s does not link %s" % (rslug, u))
                self.assertTrue(self.resolves(u), u)
            self.assertEqual(h.count("<h2>Town guides</h2>"), 1, "/%s repeats the Town guides block" % rslug)

    def test_town_guides_have_nearby_links(self):
        towns = self.towns(); byreg = {}
        for t in towns: byreg.setdefault(t["region"], []).append(t)
        for t in towns:
            url = "/%s/%s" % (t["region"], t["slug"])
            h = self.html(url)
            m = re.search(r"<h2>Nearby towns?</h2><ul>(.*?)</ul>|<h2>Nearby town guides</h2><ul>(.*?)</ul>", h, re.S)
            self.assertTrue(m, url + " has no nearby block")
            links = HREF.findall(m.group(1) or m.group(2) or "")
            self.assertNotIn(url, links, url + " links to itself")
            for l in links: self.assertTrue(self.resolves(l), "%s links missing %s" % (url, l))
            sibs = [o for o in byreg[t["region"]] if o["slug"] != t["slug"]]
            if t.get("nearby"):
                for s in t["nearby"]: self.assertIn("/%s/%s" % (t["region"], s), links, url)
            elif sibs:
                for o in sibs: self.assertIn("/%s/%s" % (o["region"], o["slug"]), links, "%s missing sibling %s" % (url, o["slug"]))
            else:
                self.assertIn("/" + t["region"], links, url + " (only guide in its region) does not link its region page")
                self.assertIn("<h2>Nearby town guides</h2>", h, url)

    def test_laws_guide_links_striking_distance_towns(self):
        h = self.html(LAWS)
        links = set(HREF.findall(h))
        for u in KEY_TOWNS:
            self.assertIn(u, links, "laws-by-state guide does not link " + u)
            self.assertTrue(self.resolves(u), u)
        for l in sorted(links):
            self.assertTrue(self.resolves(l), "laws-by-state guide links missing page " + l)

    def test_compare_has_inbound_links(self):
        self.assertIn("<loc>https://golfcartmap.com/compare</loc>", open(os.path.join(self.out, "sitemap.xml")).read())
        sources = []
        for f in glob.glob(os.path.join(self.out, "**", "*.html"), recursive=True):
            rel = os.path.relpath(f, self.out)
            if rel == "compare.html": continue
            foot = re.search(r"<footer>.*?</footer>", open(f, encoding="utf-8").read(), re.S)
            if foot and 'href="/compare"' in foot.group(0): sources.append(rel.replace(os.sep, "/"))
        self.assertGreaterEqual(len(sources), 100, "/compare needs inbound links from the shared footer")
        for p in ("index.html", "golf-cart-maps.html", "guides/golf-cart-laws-by-state-2026/index.html"):
            self.assertIn(p, sources, p)

if __name__ == "__main__": unittest.main()
