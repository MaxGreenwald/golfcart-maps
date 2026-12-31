"""Published town pages (content/towns/<region>/*.json -> dist/<region>/<town>.html): JSON-LD valid with FAQPage that
matches the visible FAQ, every page cites an http(s) source and shows 'Rules last checked YYYY-MM-DD', no 'beta'
wording, Open-the-map link goes to /map/<live region slug> with a center inside that region, nearby links resolve,
and every page is in the sitemap. Set URL=https://<preview>/ to also fetch every page and map link over HTTP."""
import glob, json, os, re, shutil, sys, tempfile, unittest, urllib.request
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import seo_towns as T, seo_common as C
FILES = sorted(glob.glob(os.path.join(T.TOWNS, "*", "*.json")))
REGS = {r["slug"]: r for r in C.regions()}
class TownPages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.out = tempfile.mkdtemp(); open(os.path.join(cls.out, "sitemap.xml"), "w").write("<urlset></urlset>")
        cls.made = T.build(cls.out); cls.sm = open(os.path.join(cls.out, "sitemap.xml")).read()
    @classmethod
    def tearDownClass(cls): shutil.rmtree(cls.out)
    def pages(self):
        for t in self.made: yield t, open(os.path.join(self.out, t["region"], t["slug"] + ".html")).read()
    def test_count(self): self.assertGreaterEqual(len(self.made), 50)
    def test_schema(self):
        for t, h in self.pages():
            ld = json.loads(re.search(r'application/ld\+json">(.*?)</script>', h, re.S).group(1))
            types = {x["@type"] for x in ld}; self.assertTrue({"WebPage", "BreadcrumbList", "FAQPage"} <= types, t["slug"])
            for x in ld: self.assertEqual(x["@context"], "https://schema.org")
            fq = [x for x in ld if x["@type"] == "FAQPage"][0]["mainEntity"]
            self.assertEqual(len(fq), len(t["faq"])); self.assertGreaterEqual(len(fq), 2)
            for q in fq:
                self.assertEqual(q["@type"], "Question"); self.assertEqual(q["acceptedAnswer"]["@type"], "Answer")
                self.assertIn(C.e(q["name"]), h); self.assertIn(C.e(q["acceptedAnswer"]["text"]), h)
    def test_source_and_checked_date(self):
        for t, h in self.pages():
            self.assertTrue(t["rules"] and all(re.match(r"^https?://", r["source_url"]) for r in t["rules"]), t["slug"])
            self.assertRegex(h, r'<td><a href="https?://[^"]+" rel=nofollow>')
            self.assertRegex(h, r"Rules last checked \d{4}-\d{2}-\d{2}")
    def test_no_beta_wording(self):
        for t, h in self.pages():
            self.assertNotRegex(re.sub(r"<[^>]+>", " ", h), r"(?i)\bbeta\b|verified", t["slug"])
            self.assertIn("is free to use", h); self.assertNotIn("is in beta", h); self.assertIn("Golf Cart Maps", h)
    def test_map_and_nearby_links(self):
        for t, h in self.pages():
            r = REGS[t["region"]]; lat, lon = t["map_center"]; b = r["bbox"]
            self.assertTrue(b[0] <= lat <= b[2] and b[1] <= lon <= b[3], f"{t['slug']} center outside {r['id']}")
            self.assertIn(f'href="/map/{t["region"]}?lat=', h)
            for n in t["nearby"]: self.assertTrue(os.path.exists(os.path.join(self.out, t["region"], n + ".html")), (t["slug"], n))
            self.assertIn(f"<loc>{C.SITE}/{t['region']}/{t['slug']}</loc>", self.sm)
    def test_borrowed_local_sources(self):
        # Gary GTM, Dec 17 2026: Weatherford and Largo linked another town's golf cart page, and Aledo's local rule
        # carried a leftover Weatherford sentence. Pinellas Park's and Aledo's own guides keep their sources.
        load = lambda reg, slug: json.load(open(os.path.join(T.TOWNS, reg, slug + ".json")))
        aledo_url = "https://aledoledger.com/news/aledo-golf-cart-ordinance-what-the-adopted-rules-say-2026-o-24-bicycles-e-bikes-2026-o-25/"
        pp_url = "https://www.pinellaspark.gov/847/Golf-Cart-Community"
        wf = load("weatherford", "weatherford")
        self.assertNotIn(aledo_url, wf["sources"]); self.assertFalse([r for r in wf["rules"] if "aledoledger" in r["source_url"]])
        self.assertNotIn("Weatherford", " ".join(r["rule"] for r in wf["rules"]))
        lg = load("pinellaspark", "largo")
        self.assertNotIn(pp_url, lg["sources"]); self.assertFalse([r for r in lg["rules"] if "pinellaspark.gov" in r["source_url"]])
        al = load("weatherford", "aledo")
        al_loc = [r for r in al["rules"] if r["topic"] == "Local rules"]
        self.assertEqual(len(al_loc), 1); self.assertNotIn("Weatherford", al_loc[0]["rule"])
        self.assertIn("Aledo adopted a golf cart ordinance in 2026", al_loc[0]["rule"]); self.assertEqual(al_loc[0]["source_url"], aledo_url)
        pp_loc = [r for r in load("pinellaspark", "pinellas-park")["rules"] if r["topic"] == "Local rules"]
        self.assertEqual(len(pp_loc), 1); self.assertEqual(pp_loc[0]["source_url"], pp_url)
        for t in (wf, lg):   # state statute rows stay
            self.assertGreaterEqual(len(t["rules"]), 2, t["slug"])
    def test_batch3_roads_to_avoid(self):
        # Gary GTM, Dec 17 2026: "Roads to avoid" said "Roads posted over 35 mph" on batch 3 guides whose state LSV cap is
        # lower, and said crossing at intersections is OK where the cited Idaho and Kentucky rules are narrower.
        load = lambda reg, slug: json.load(open(os.path.join(T.TOWNS, reg, slug + ".json")))
        caps = {"IL": (30, ["amboyil/amboy-il", "fairburyil/fairbury-il", "forsythil/forsyth-il", "fultonil/fulton-il", "glencarbon/glen-carbon", "mahomet/mahomet"]),
                "PA": (25, ["hatfieldpa/hatfield-pa", "leola/leola", "longpond/long-pond"]),
                "NJ": (25, ["bayvillenj/bayville-nj"])}
        for st, (cap, guides) in caps.items():
            for g in guides:
                names = [b["name"] for b in load(*g.split("/"))["banned_roads"]]
                self.assertIn(f"Roads posted over {cap} mph", names, g); self.assertNotIn("Roads posted over 35 mph", names, g)
        cross = {"LSVs may not cross a highway posted over 45 mph": ["haydenid/hayden-id", "starid/star-id", "twinfalls/twin-falls"],
                 "LSVs cross faster roads only at a signalized intersection": ["smithsgrove/smiths-grove"]}
        for rule, guides in cross.items():
            for g in guides:
                rows = [b for b in load(*g.split("/"))["banned_roads"] if b["name"] == "Roads posted over 35 mph"]
                self.assertEqual(len(rows), 1, g); self.assertEqual(rows[0]["rule"], rule, g); self.assertFalse(rows[0]["crossings_ok"], g)
        for g in ["commercecity/commerce-city", "branson/branson"]:   # other batch 3 guides keep the 35 mph line
            self.assertEqual(load(*g.split("/"))["banned_roads"], [{"name": "Roads posted over 35 mph", "rule": "LSVs cross only, at an intersection", "crossings_ok": True}], g)
    def test_live_http(self):
        base = os.environ.get("URL")
        if not base: self.skipTest("set URL to fetch pages over HTTP")
        base = base.rstrip("/")
        for t, _ in self.pages():
            for p in (f"/{t['region']}/{t['slug']}", f"/map/{t['region']}"):
                with urllib.request.urlopen(urllib.request.Request(base + p, headers={"User-Agent": "gcm-test"})) as r:
                    self.assertEqual(r.status, 200, p); body = r.read().decode()
                    if p.startswith("/map/"): self.assertIn("leaflet", body.lower())
                    else: self.assertIn(t["question_title"].replace("'", "&#x27;"), body)
if __name__ == "__main__": unittest.main()
