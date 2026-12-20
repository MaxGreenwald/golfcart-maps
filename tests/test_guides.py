"""Evergreen /guides/ hub and article pages: HTML, Article and FAQPage JSON-LD, canonical URLs,
internal links, and sitemap inclusion. Fixture guides live under tests/fixtures/guides and are
not published. Production content/guides starts empty so the hub ships with no placeholder articles."""
import json, os, re, shutil, sys, tempfile, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import seo_common as C
import seo_guides as G
import gcm_built

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
FIX = os.path.join(os.path.dirname(os.path.abspath(__file__)), "fixtures", "guides")
EM = "\u2014"
SITE = "https://golfcartmap.com"


def ld(html):
    return json.loads(re.search(r'application/ld\+json">(.*?)</script>', html, re.S).group(1))


def visible(html):
    return re.sub(r"<[^>]+>", " ", html)


class GuidesHub(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = gcm_built.web()
        cls.hub = open(os.path.join(cls.out, "guides", "index.html"), encoding="utf-8").read()
        cls.public = open(os.path.join(ROOT, "public", "guides", "index.html"), encoding="utf-8").read()
        cls.sm = open(os.path.join(cls.out, "sitemap.xml"), encoding="utf-8").read()
        cls.pub_sm = open(os.path.join(ROOT, "public", "sitemap.xml"), encoding="utf-8").read()

    def test_hub_html_canonical_and_cta(self):
        h = self.hub
        self.assertIn("<h1>Golf cart guides</h1>", h)
        self.assertIn('<link rel="canonical" href="https://golfcartmap.com/guides/">', h)
        self.assertIn('href="/map"', h)
        self.assertIn('href="/golf-cart-maps"', h)
        self.assertIn("Open the interactive map", h)
        self.assertIn("Browse town guides", h)
        self.assertIn('href="/guides/"', h)
        self.assertIn(">Guides</a>", h)
        self.assertNotIn(EM, h)
        self.assertNotRegex(visible(h), r"(?i)\bbeta\b|verified|Book with Max")
        self.assertNotIn("coming soon", h.lower())
        types = {x["@type"] for x in ld(h)}
        self.assertTrue({"CollectionPage", "BreadcrumbList", "Organization"} <= types)

    def test_committed_hub_matches_generator(self):
        self.assertEqual(G._stable(self.public), G._stable(G.hub_page(G.load_all())))
        self.assertEqual(G.check_public(), [])

    def test_sitemap_lists_hub(self):
        self.assertIn("<loc>https://golfcartmap.com/guides/</loc>", self.sm)
        self.assertIn("<loc>https://golfcartmap.com/guides/</loc>", self.pub_sm)
        self.assertIn("<loc>https://golfcartmap.com/guides/golf-cart-laws-by-state-2026/</loc>", self.sm)
        self.assertIn("<loc>https://golfcartmap.com/guides/golf-cart-laws-by-state-2026/</loc>", self.pub_sm)

    def test_production_publishes_state_laws_guide_only(self):
        published = G.load_all()
        self.assertEqual([g["slug"] for g in published], ["golf-cart-laws-by-state-2026"])
        self.assertFalse(os.path.isdir(os.path.join(ROOT, "public", "guides", "map-and-town-pages")))
        self.assertNotIn("/guides/map-and-town-pages/", self.pub_sm)
        self.assertIn('href="/guides/golf-cart-laws-by-state-2026/"', self.hub)
        self.assertIn("Golf Cart Laws by State (2026)", self.hub)
        self.assertNotIn("Guides appear on this page when they are published.", self.hub)

    def test_redirects_fold_slashless_guides(self):
        red = open(os.path.join(ROOT, "public", "_redirects"), encoding="utf-8").read()
        self.assertIn("/guides /guides/ 301", red)
        self.assertIn("/guides/:slug /guides/:slug/ 301", red)


class GuideArticles(unittest.TestCase):
    def render(self, root=FIX):
        out = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, out)
        open(os.path.join(out, "sitemap.xml"), "w").write("<urlset></urlset>")
        made = G.build(out, root)
        return out, made

    def test_json_article_schema_faq_and_links(self):
        out, made = self.render()
        slugs = {g["slug"] for g in made}
        self.assertIn("map-and-town-pages", slugs)
        path = os.path.join(out, "guides", "map-and-town-pages", "index.html")
        h = open(path, encoding="utf-8").read()
        self.assertIn('<link rel="canonical" href="https://golfcartmap.com/guides/map-and-town-pages/">', h)
        self.assertIn('<meta property="og:type" content="article">', h)
        self.assertIn('<meta name="twitter:card" content="summary_large_image">', h)
        self.assertIn('<meta name="twitter:title"', h)
        self.assertIn('<meta name="description"', h)
        self.assertIn('property="og:title"', h)
        data = ld(h)
        article = next(x for x in data if x["@type"] == "Article")
        for key in ("headline", "description", "datePublished", "dateModified", "author", "publisher", "mainEntityOfPage"):
            self.assertIn(key, article)
        self.assertEqual(article["headline"], "How to use the Golf Cart Maps town pages")
        self.assertEqual(article["datePublished"], "2026-12-20")
        self.assertEqual(article["dateModified"], "2026-12-20")
        self.assertEqual(article["author"]["name"], "Golf Cart Maps")
        self.assertEqual(article["publisher"]["name"], "Golf Cart Maps")
        self.assertEqual(article["mainEntityOfPage"], SITE + "/guides/map-and-town-pages/")
        faq = next(x for x in data if x["@type"] == "FAQPage")["mainEntity"]
        self.assertEqual(len(faq), 2)
        for q in faq:
            self.assertEqual(q["@type"], "Question")
            self.assertEqual(q["acceptedAnswer"]["@type"], "Answer")
            self.assertIn(C.e(q["name"]), h)
            self.assertIn(C.e(q["acceptedAnswer"]["text"]), h)
        self.assertIn("<details>", h)
        self.assertIn('href="/sandiego/pacific-beach"', h)
        self.assertIn('href="/sandiego"', h)
        self.assertIn('href="/map?r=sd"', h)
        self.assertIn("apps.apple.com", h)
        self.assertIn("play.google.com", h)
        self.assertNotIn(EM, h)
        self.assertNotRegex(visible(h), r"(?i)\bbeta\b|verified|Book with Max")
        sm = open(os.path.join(out, "sitemap.xml"), encoding="utf-8").read()
        self.assertIn("<loc>https://golfcartmap.com/guides/</loc>", sm)
        self.assertIn("<loc>https://golfcartmap.com/guides/map-and-town-pages/</loc>", sm)
        hub = open(os.path.join(out, "guides", "index.html"), encoding="utf-8").read()
        self.assertIn('href="/guides/map-and-town-pages/"', hub)
        self.assertIn("How to use the Golf Cart Maps town pages", hub)
        self.assertIn("How to use the map", hub)
        self.assertIn("3 min read", hub)

    def test_markdown_article(self):
        out, made = self.render()
        self.assertIn("markdown-layout", {g["slug"] for g in made})
        h = open(os.path.join(out, "guides", "markdown-layout", "index.html"), encoding="utf-8").read()
        self.assertIn("Write the body in Markdown</h2>", h)
        self.assertIn('href="/villages/the-villages"', h)
        self.assertIn('href="/map?r=villages"', h)
        faq = next(x for x in ld(h) if x["@type"] == "FAQPage")["mainEntity"]
        self.assertEqual(faq[0]["name"], "Does Markdown work for a guide?")
        self.assertIn(C.e(faq[0]["acceptedAnswer"]["text"]), h)
        self.assertIn('<link rel="canonical" href="https://golfcartmap.com/guides/markdown-layout/">', h)

    def test_faq_omitted_when_absent(self):
        src = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, src)
        g = json.load(open(os.path.join(FIX, "map-and-town-pages.json"), encoding="utf-8"))
        g["slug"] = "no-faq-layout"
        g.pop("faq")
        json.dump(g, open(os.path.join(src, "no-faq-layout.json"), "w"))
        out, _ = self.render(src)
        h = open(os.path.join(out, "guides", "no-faq-layout", "index.html"), encoding="utf-8").read()
        types = {x["@type"] for x in ld(h)}
        self.assertIn("Article", types)
        self.assertNotIn("FAQPage", types)
        self.assertNotIn("<h2>FAQ</h2>", h)

    def test_published_state_laws_article(self):
        out = gcm_built.web()
        path = os.path.join(out, "guides", "golf-cart-laws-by-state-2026", "index.html")
        h = open(path, encoding="utf-8").read()
        src = G.load_file(os.path.join(ROOT, "content", "guides", "golf-cart-laws-by-state-2026.md"))
        self.assertIn('<link rel="canonical" href="https://golfcartmap.com/guides/golf-cart-laws-by-state-2026/">', h)
        self.assertIn('<meta property="og:type" content="article">', h)
        data = ld(h)
        article = next(x for x in data if x["@type"] == "Article")
        self.assertEqual(article["headline"], src["title"])
        self.assertEqual(article["datePublished"], "2026-12-20")
        self.assertEqual(article["dateModified"], "2026-12-20")
        self.assertEqual(article["author"]["name"], "Golf Cart Maps")
        self.assertEqual(article["publisher"]["name"], "Golf Cart Maps")
        self.assertEqual(article["mainEntityOfPage"], SITE + "/guides/golf-cart-laws-by-state-2026/")
        faq = next(x for x in data if x["@type"] == "FAQPage")["mainEntity"]
        self.assertEqual(len(faq), 6)
        self.assertEqual(len(src["faq"]), 6)
        for item, schema_q in zip(src["faq"], faq):
            self.assertEqual(schema_q["name"], item["q"])
            self.assertEqual(schema_q["acceptedAnswer"]["text"], item["a"])
            self.assertIn(C.e(item["q"]), h)
            self.assertIn(C.e(item["a"]), h)
        self.assertIn("F.S. 316.212", h)
        self.assertIn("https://www.flsenate.gov/Laws/Statutes/2026/316.212", h)
        self.assertIn("CVC 21716", h)
        self.assertIn('href="#florida"', h)
        self.assertIn('id="florida"', h)
        self.assertIn('id="south-carolina"', h)
        for href in ("/30a", "/lsv", "/villages", "/staugustine/st-augustine", "/naples/naples",
                     "/venice", "/keywest", "/portaransas", "/sandiego", "/coachella",
                     "/newportbeach", "/hiltonhead", "/hiltonhead/bluffton", "/myrtlebeach",
                     "/peachtreecity", "/suncity", "/outerbanks", "/gulfshores",
                     "/gulfshores/orange-beach", "/putinbay", "/poipu", "/kaanapali",
                     "/waikoloa", "/boothbay", "/map", "/golf-cart-maps", "/app"):
            self.assertIn('href="%s"' % href, h)
        self.assertIn("Golf Cart Maps colors every road", h)
        self.assertNotIn("Golf Cart Map colors", h)
        self.assertNotIn(EM, h)
        self.assertNotRegex(visible(h), r"(?i)\bbeta\b|verified|Book with Max")
        self.assertIn("<table>", h)
        self.assertIn("apps.apple.com", h)
        self.assertIn("play.google.com", h)

    def test_rejects_unknown_town_and_banned_copy(self):
        src = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, src)
        g = json.load(open(os.path.join(FIX, "map-and-town-pages.json"), encoding="utf-8"))
        g["towns"] = ["sandiego/not-a-real-town"]
        json.dump(g, open(os.path.join(src, "map-and-town-pages.json"), "w"))
        with self.assertRaises(SystemExit):
            G.load_all(src)
        g["towns"] = ["sandiego/pacific-beach"]
        g["summary"] = "This is beta copy."
        json.dump(g, open(os.path.join(src, "map-and-town-pages.json"), "w"))
        with self.assertRaises(SystemExit):
            G.load_all(src)


if __name__ == "__main__":
    unittest.main()
