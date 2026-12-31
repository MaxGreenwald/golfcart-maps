"""Permanent statistics page: SEO metadata, sitemap, content rules and internal links."""
import copy, glob, html, json, os, re, sys, unittest
from html.parser import HTMLParser
from urllib.parse import unquote, urlsplit

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
sys.path.insert(0, os.path.join(ROOT, "scripts"))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gcm_built
import region_urls
import seo_common as C
import seo_guides as G
import seo_stats as S

PATH = "/golf-cart-statistics"
URL = C.SITE + PATH
LAWS = "/guides/golf-cart-laws-by-state-2026/"
ANCHORS = ("key-findings", "proprietary-findings", "state-lsv-rules", "state-golf-cart-rules",
           "mapped-roads", "speed-limits", "federal-rules", "safety", "golf-participation",
           "communities", "methodology", "how-to-cite")


class Doc(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.links, self.ids, self.tags = [], [], []
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        self.tags.append((tag, a))
        if a.get("id"):
            self.ids.append(a["id"])
        if tag == "a" and "href" in a:
            self.links.append(a["href"])


def read(path):
    with open(path, encoding="utf-8") as f:
        return f.read()


def main(text):
    m = re.search(r"<main>(.*?)</main>", text, re.S)
    return m.group(1) if m else ""


class StatsPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = gcm_built.web()
        cls.file = os.path.join(cls.out, "golf-cart-statistics.html")
        cls.h = read(cls.file) if os.path.isfile(cls.file) else ""
        cls.doc = Doc(cls.h)

    def resolve(self, path):
        path = unquote(path)
        if path == "/":
            return os.path.join(self.out, "index.html")
        base = os.path.join(self.out, path.lstrip("/"))
        for candidate in (base.rstrip("/") + ".html", os.path.join(base, "index.html"), base):
            if os.path.isfile(candidate):
                return candidate
        return None

    def test_metadata_and_content_rules(self):
        self.assertTrue(self.h, "/golf-cart-statistics was not generated")
        h = self.h
        self.assertEqual([a.get("href") for t, a in self.doc.tags if t == "link" and a.get("rel") == "canonical"], [URL])
        title = re.search(r"<title>(.*?)</title>", h, re.S).group(1)
        h1 = re.findall(r"<h1(?:\s[^>]*)?>(.*?)</h1>", h, re.S)
        self.assertEqual(len(h1), 1)
        for text in [title] + h1:
            self.assertNotIn("LSV", text.upper())
        for ch in ("\u2014", "&mdash;", "&#8212;", "&#x2014;"):
            self.assertNotIn(ch, h)
            self.assertNotIn(ch, read(S.SOURCE))
        self.assertNotRegex(h, r"(?i)verified|\bbeta\b|Book with Max")
        visible = html.unescape(re.sub(r"<[^>]+>", " ", re.sub(r"<(script|style).*?</\1>", " ", h, flags=re.S)))
        self.assertNotRegex(visible, r"(?i)\b\d[\d,]*\s+(?:(?:US|U\.S\.)\s+)?(?:towns|regions|states)\b")
        self.assertIn("nationwide coverage", visible)
        self.assertIn("Last updated: December 2026", visible)
        for marker in ("BEGIN PAGE COPY", "END PAGE COPY", "Implementation notes for Emma", "{#"):
            self.assertNotIn(marker, h)
        self.assertNotIn("data-gcm-guide", h)

    def test_anchors_tables_and_schema(self):
        heading_ids = {a.get("id") for t, a in self.doc.tags if t in ("h2", "h3")}
        for anchor in ANCHORS:
            self.assertIn(anchor, heading_ids)
        self.assertEqual(len(self.doc.ids), len(set(self.doc.ids)), "duplicate HTML ids")
        tables = re.findall(r"<table>(.*?)</table>", main(self.h), re.S)
        self.assertEqual(len(tables), 5)
        for table in tables:
            self.assertIn("<caption>", table)
            self.assertIn('<th scope="col"', table)
            for value in re.findall(r'<td([^>]*)>([\d.,]+%)</td>', table):
                self.assertEqual(value[0], ' class="num"')
        data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)<\/script>', self.h, re.S).group(1))
        graph = [node for item in data for node in item.get("@graph", [item])]
        types = {node["@type"]: node for node in graph}
        for kind in ("Dataset", "Article", "BreadcrumbList"):
            self.assertIn(kind, types)
        self.assertEqual(types["Dataset"]["url"], URL)
        self.assertEqual(types["Article"]["url"], URL)
        self.assertNotIn("FAQPage", types)

    def test_sitemap(self):
        loc = "<loc>%s</loc>" % URL
        for path in (os.path.join(self.out, "sitemap.xml"), os.path.join(C.PUB, "sitemap.xml")):
            self.assertEqual(read(path).count(loc), 1, path)
        sm = read(os.path.join(C.PUB, "sitemap.xml"))
        self.assertEqual(S.patch_sitemap(sm), sm)
        cur = {key: read(path) for key, path in region_urls.FILES.items()}
        rebuilt = region_urls.want(region_urls.regions(), cur)
        self.assertEqual(rebuilt["sitemap"].count(loc), 1)
        self.assertIn("/golf-cart-statistics/ /golf-cart-statistics 301",
                      read(os.path.join(self.out, "_redirects")).splitlines())

    def test_inbound_links(self):
        footers = 0
        for path in glob.glob(os.path.join(self.out, "**", "*.html"), recursive=True):
            footer = re.search(r"<footer>.*?</footer>", read(path), re.S)
            if footer and 'href="/compare"' in footer.group(0):
                footers += 1
                self.assertIn('<a href="/golf-cart-statistics">Golf cart statistics</a>', footer.group(0), path)
        self.assertGreaterEqual(footers, 100)
        for path in ("/", "/golf-cart-maps"):
            footer = re.search(r"<footer>.*?</footer>", read(self.resolve(path)), re.S)
            self.assertTrue(footer)
            self.assertIn(PATH, Doc(footer.group(0)).links, path)
        for path in ("/compare", LAWS):
            self.assertIn(PATH, Doc(main(read(self.resolve(path)))).links, path)
        laws = read(self.resolve(LAWS))
        section = re.search(r'<h2 id="what-our-map-data-shows">.*?(?=<h2|$)', laws, re.S)
        self.assertTrue(section)
        self.assertIn(PATH, Doc(section.group(0)).links)
        self.assertIn(PATH + "#federal-rules", Doc(main(read(self.resolve("/lsv")))).links)

    def test_all_internal_links_resolve(self):
        checked = set()
        for href in self.doc.links:
            u = urlsplit(href)
            if u.scheme in ("mailto", "tel"):
                continue
            if u.netloc and u.netloc not in ("golfcartmap.com", "www.golfcartmap.com"):
                continue
            path = u.path or PATH
            target = self.resolve(path)
            self.assertTrue(target, "broken internal link " + href)
            if u.fragment and target.endswith(".html"):
                self.assertIn(unquote(u.fragment), Doc(read(target)).ids, "missing anchor for " + href)
            checked.add(path)
        for path in (LAWS, "/compare", "/golf-cart-maps", "/lsv", "/map"):
            self.assertIn(path, checked)

    def test_laws_guide_market_data_stays_in_sync(self):
        guide = G.load_file(os.path.join(C.ROOT, "content", "guides", "golf-cart-laws-by-state-2026.md"))
        S.check_laws_markets(guide)
        changed = copy.deepcopy(guide)
        changed["body_md"] = re.sub(r"(\| \[30A / South Walton, FL\]\(/30a\) \| [\d.]+% \| )[\d.]+%",
                                    r"\g<1>0.0%", changed["body_md"])
        self.assertNotEqual(changed["body_md"], guide["body_md"])
        with self.assertRaises(SystemExit):
            S.check_laws_markets(changed)


if __name__ == "__main__":
    unittest.main()
