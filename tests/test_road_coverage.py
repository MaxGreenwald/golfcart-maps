"""/road-coverage: unlisted Road Coverage dashboard (Max t727u, Dec 16 2026). Noindex, not in the sitemap, not linked
from any other page; one drill-down per live region; numbers come from the data (scripts/road_coverage_stats.js)."""
import html, json, os, re, subprocess, sys, tempfile, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_web as B
import road_coverage as RC


class RoadCoverage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.t = tempfile.TemporaryDirectory()
        cls.out = os.path.join(cls.t.name, "w")
        B.build(out=cls.out, native=False)
        cls.dir = os.path.join(cls.out, "road-coverage")
        cls.index = RC.read(os.path.join(cls.dir, "index.html"))
        cls.regions = [r for r in json.loads(RC.read(os.path.join(ROOT, "public", "data", "regions.json"))) if not r.get("hidden")]
        cls.pages = {}
        for a, _, fs in os.walk(cls.dir):
            for f in fs:
                if f.endswith(".html"):
                    cls.pages[os.path.relpath(os.path.join(a, f), cls.dir)] = RC.read(os.path.join(a, f))

    @classmethod
    def tearDownClass(cls):
        cls.t.cleanup()

    def test_noindex_everywhere(self):
        for name, html in self.pages.items():
            self.assertIn('<meta name="robots" content="noindex,nofollow">', html, name)
        headers = RC.read(os.path.join(ROOT, "public", "_headers"))
        self.assertRegex(headers, r"(?m)^/road-coverage\n  X-Robots-Tag: noindex, nofollow$")
        self.assertRegex(headers, r"(?m)^/road-coverage/\*\n  X-Robots-Tag: noindex, nofollow$")

    def test_not_in_sitemap_llms_or_robots(self):
        for f in ("sitemap.xml", "llms.txt", "robots.txt"):
            p = os.path.join(self.out, f)
            if os.path.exists(p):
                self.assertNotIn("road-coverage", RC.read(p), f)

    def test_no_links_from_other_pages(self):
        """Nothing outside /road-coverage (built pages, the map, scripts, the nav) points at it."""
        hits = []
        for a, _, fs in os.walk(self.out):
            if os.path.abspath(a).startswith(os.path.abspath(self.dir)):
                continue
            for f in fs:
                if f == "_headers" or not f.endswith((".html", ".js", ".json", ".xml", ".txt", ".webmanifest")):
                    continue
                p = os.path.join(a, f)
                if "road-coverage" in RC.read(p):
                    hits.append(os.path.relpath(p, self.out))
        self.assertEqual(hits, [])

    def test_every_region_has_a_drilldown(self):
        for r in self.regions:
            p = os.path.join(r["slug"], "index.html")
            self.assertIn(p, self.pages, r["id"])
            self.assertIn(f'href="/road-coverage/{r["slug"]}/"', self.index, r["id"])
            self.assertIn(html.escape(r["name"], quote=True), self.pages[p], r["id"])
        self.assertEqual(len(self.pages), len(self.regions) + 1)

    def test_header_date_badge(self):
        """Header date badge reads Last Updated, not Built."""
        shown = html.escape(RC.nice(RC.C.today()), quote=True)
        badge = f'<div class="live"><span class="dot" aria-hidden="true"></span>Last Updated: {shown}</div>'
        for name, page in self.pages.items():
            self.assertIn(badge, page, name)
            header = page.split("</header>", 1)[0]
            self.assertIn("Last Updated: ", header, name)
            self.assertNotIn("Built ", header, name)

    def test_copy_rules(self):
        label = RC.LIKELY_LABEL
        for name, html in self.pages.items():
            vis = re.sub(r"<[^>]+>", " ", re.sub(r"<script>window\.RC=.*?</script>", " ", html, flags=re.S))
            self.assertNotIn("\u2014", html, name)
            self.assertIn(label, html, name)
            self.assertNotIn("Likely legal, check signs", html, name)
            self.assertNotRegex(vis.replace(label, " "), r"(?i)verified", name)
            self.assertNotRegex(vis, r"(?i)\bfree\b|\bbeta\b|exclusiv|\$\d", name)
        for f in ("coverage.js", "coverage.css"):
            txt = RC.read(os.path.join(self.dir, f))
            self.assertNotIn("\u2014", txt)
            self.assertNotRegex(txt, r"(?i)verified")

    def test_overview_drops_weekly_charts(self):
        self.assertNotIn("Road data updates per week", self.index)
        self.assertNotIn("Regions on the map over time", self.index)
        self.assertNotIn("chartwrap", self.index)
        self.assertNotIn('class="chart"', self.index)

    def test_all_regions_pager(self):
        self.assertIn('id="pager"', self.index)
        self.assertIn('data-page-size="50"', self.index)
        self.assertIn('id="pgPrev"', self.index)
        self.assertIn('id="pgNext"', self.index)
        self.assertIn('id="pgStat"', self.index)
        self.assertIn(">Previous<", self.index)
        self.assertIn(">Next<", self.index)
        for r in self.regions:
            page = self.pages[os.path.join(r["slug"], "index.html")]
            self.assertNotIn('id="pager"', page, r["id"])

    def test_numbers_come_from_the_data(self):
        st = json.loads(subprocess.run(["node", os.path.join(ROOT, "scripts", "road_coverage_stats.js")], capture_output=True, text=True, check=True).stdout)
        self.assertEqual(len(st), len(self.regions))
        road = sum(s["road_mi"] for s in st)
        self.assertIn(f'<div class="kv">{len(self.regions)}</div>', self.index)
        self.assertIn(f'<div class="kv">{RC.fmt_mi(road)}</div>', self.index)
        for s in st:
            self.assertAlmostEqual(sum(s["lsv"].values()), s["road_mi"], places=3)
            self.assertAlmostEqual(sum(s["cart"].values()), s["road_mi"], places=3)

    def test_feed_skips_internal_subjects(self):
        short = {"hhi": "Hilton Head"}
        self.assertEqual(RC.clean_subject("hhi: close Foo Rd (#12)", short), "Hilton Head: close Foo Rd")
        for s in ("Merge branch 'master' into x", "Galveston: Mark's Dec 8 fixes (#99)", "Del Mar: switch back #123's block", "WIP checkpoint", "Fix typo", "Add a 3-route limit and a $1/month map subscription"):
            self.assertIsNone(RC.clean_subject(s, short), s)
        self.assertEqual(RC.clean_subject("Venice: close Laurel Rd (Max OK, Dec 1)"), "Venice: close Laurel Rd")
        self.assertEqual(RC.clean_subject("Galveston: Mile Rds green per Max t672u"), "Galveston: Mile Rds green")

    def test_region_page_parts(self):
        r = next(r for r in self.regions if r["id"] == "staug")
        html = self.pages[os.path.join(r["slug"], "index.html")]
        for needle in ('id="rmap"', "Validation checks", "Miles by class", "Change history", "Key dates", "/roadrule.js", 'data-veh="golf_cart"'):
            self.assertIn(needle, html)

    def test_automated_road_class_model_in_total_coverage(self):
        """Max t731u / t731s4190: high-confidence small residential roads count toward total speed coverage."""
        st = json.loads(subprocess.run(["node", os.path.join(ROOT, "scripts", "road_coverage_stats.js")], capture_output=True, text=True, check=True).stdout)
        road = sum(s["road_mi"] for s in st)
        posted = sum(RC.posted_mi(s) for s in st)
        model = sum(RC.model_mi(s) for s in st)
        self.assertGreater(model, 0)
        for s in st:
            self.assertGreaterEqual(RC.posted_mi(s) + RC.model_mi(s), RC.posted_mi(s), s["id"])
            self.assertLessEqual(RC.posted_mi(s) + RC.model_mi(s) + RC.cartpath_mi(s), s["road_mi"] + 1e-6, s["id"])
        self.assertGreaterEqual(posted + model, posted)
        self.assertIn("Total speed coverage", self.index)
        self.assertIn(f'<div class="kv">{RC.pct1(posted + model, road)}%</div>', self.index)
        self.assertIn(f"{RC.fmt_mi(posted + model)} mi covered", self.index)
        self.assertNotIn("% posted/official +", self.index)
        self.assertIn("Automated Road-Class Model", self.index)
        self.assertIn(">Speed coverage</th>", self.index)
        self.assertNotIn("Posted or official speed on record", self.index)
        staug = next(r for r in self.regions if r["id"] == "staug")
        html = self.pages[os.path.join(staug["slug"], "index.html")]
        self.assertIn("Total speed coverage", html)
        self.assertIn("Automated Road-Class Model", html)
        for name, page in self.pages.items():
            self.assertIn("Not legal advice; posted signs and local law win.", page, name)


class RoadCoverageCopy(unittest.TestCase):
    def test_topbar_says_last_updated(self):
        bar = RC.topbar("2026-12-17")
        self.assertIn("Last Updated: Dec 17, 2026", bar)
        self.assertNotIn("Built ", bar)

    def test_label_allowed_and_other_verified_banned(self):
        RC.check_copy("ok", "<p>Automated Road-Class Model verified, likely legal</p>")
        with self.assertRaises(SystemExit):
            RC.check_copy("bad", "<p>This road is verified.</p>")
        with self.assertRaises(SystemExit):
            RC.check_copy("bad", "<p>Automated Road-Class Model verified, likely legal and also verified.</p>")
        with self.assertRaises(SystemExit):
            RC.check_copy("bad", "<p>Likely legal, check signs. This map is free.</p>")


if __name__ == "__main__":
    unittest.main()
