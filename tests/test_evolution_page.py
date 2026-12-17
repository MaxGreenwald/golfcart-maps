"""/evolution: Evolution dealer locator demo (Max t718u, Dec 16 2026). Unlisted, not in the sitemap,
and it must not change /for-manufacturers (which still bans manufacturer names)."""
import json, os, re, subprocess, sys, tempfile, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_web as B

SRC = os.path.join(ROOT, "public", "evolution")


class EvolutionPage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.t = tempfile.TemporaryDirectory()
        cls.out = os.path.join(cls.t.name, "w")
        B.build(out=cls.out, native=False)
        cls.html = open(os.path.join(cls.out, "evolution", "index.html"), encoding="utf-8").read()
        cls.js = open(os.path.join(cls.out, "evolution", "evolution.js"), encoding="utf-8").read()
        cls.data = json.load(open(os.path.join(cls.out, "evolution", "dealers.json"), encoding="utf-8"))

    @classmethod
    def tearDownClass(cls):
        cls.t.cleanup()

    def test_unlisted(self):
        self.assertRegex(self.html, r'<meta name="robots" content="noindex,nofollow">')
        headers = open(os.path.join(ROOT, "public", "_headers"), encoding="utf-8").read()
        self.assertRegex(headers, r"(?m)^/evolution\n  X-Robots-Tag: noindex, nofollow$")
        self.assertRegex(headers, r"(?m)^/evolution/\*\n  X-Robots-Tag: noindex, nofollow$")

    def test_not_in_sitemap_or_linked(self):
        sm = open(os.path.join(self.out, "sitemap.xml"), encoding="utf-8").read()
        self.assertNotIn("/evolution", sm)
        for page in ("index.html", "for-manufacturers.html", "for-rental-shops.html"):
            p = os.path.join(self.out, page)
            if os.path.exists(p):
                self.assertNotIn('href="/evolution', open(p, encoding="utf-8").read(), page)

    def test_dealer_data(self):
        ds = self.data["dealers"]
        self.assertEqual(self.data["count"], len(ds))
        self.assertEqual(len(ds), 288)
        self.assertEqual(len({d["id"] for d in ds}), len(ds))
        self.assertIn("evolutionelectricvehicle.com/dealer-locator", self.data["source"])
        for d in ds:
            self.assertTrue(d["name"].strip(), d)
            self.assertTrue(-90 <= d["lat"] <= 90 and -180 <= d["lng"] <= 180, d["name"])
            self.assertTrue(15 <= d["lat"] <= 50 and -125 <= d["lng"] <= -66 or d["state"] == "HI", d["name"])
            if d["website"]:
                self.assertRegex(d["website"], r"^https?://", d["name"])

    def test_default_order_is_dealer_name(self):
        """No nearby origin: A to Z by dealer name. Near me, city, and ZIP still sort by distance."""
        self.assertIn("if (origin) list.sort((a, b) => a.mi - b.mi)", self.js)
        self.assertIn("setOrigin(p.coords.latitude, p.coords.longitude, 'you')", self.js)
        self.assertIn("setOrigin(+p.lat, +p.lon, q)", self.js)
        self.assertIn("Legal-road map", self.js)
        self.assertIn("Road rules not mapped yet", self.js)
        m = re.search(r"else list\.sort\(\(a, b\) => (.+)\);", self.js)
        self.assertIsNotNone(m, "default name sort")
        expr = m.group(1)
        self.assertIn("a.d.name.localeCompare(b.d.name, 'en', { sensitivity: 'base' })", expr)
        self.assertNotIn("a.d.state.localeCompare(b.d.state) || a.d.city.localeCompare(b.d.city) || a.d.name", expr)
        node = (
            "const d=JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).dealers;"
            "const cmp=new Function('a','b','return ('+process.argv[2]+');');"
            "const got=d.map(x=>({d:x,mi:null})).sort(cmp).map(x=>x.d.id);"
            "const tie=(a,b)=>a.name.localeCompare(b.name,'en',{sensitivity:'base'})"
            "||a.city.localeCompare(b.city,'en',{sensitivity:'base'})"
            "||a.state.localeCompare(b.state,'en',{sensitivity:'base'});"
            "const exp=d.slice().sort(tie).map(x=>x.id);"
            "if(got.join('\\n')!==exp.join('\\n')){console.error('not name order');process.exit(1)}"
            "const miles=(a,b,c,e)=>{const R=3958.8,rad=x=>x*Math.PI/180;"
            "const x=Math.sin(rad(c-a)/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(rad(e-b)/2)**2;"
            "return 2*R*Math.asin(Math.sqrt(x))};"
            "const o={lat:32.8,lng:-117.2};"
            "const near=d.map(x=>({d:x,mi:miles(o.lat,o.lng,x.lat,x.lng)})).sort((a,b)=>a.mi-b.mi);"
            "if(!(near[0].mi<=near[1].mi&&near[1].mi<=near.at(-1).mi)){console.error('distance sort');process.exit(1)}"
            "if(near[0].d.id===got[0]){console.error('distance order matches name order');process.exit(1)}"
            "console.log(JSON.stringify(exp.slice(0,8).map(id=>d.find(x=>x.id===id).name)))"
        )
        p = subprocess.run(
            ["node", "-e", node, os.path.join(self.out, "evolution", "dealers.json"), expr],
            capture_output=True, text=True,
        )
        self.assertEqual(p.returncode, 0, p.stderr or p.stdout)
        names = json.loads(p.stdout)
        self.assertEqual(names, sorted(names, key=str.casefold))
        self.assertNotEqual(names[0], "Diamond Golf Cars")

    def test_features(self):
        for needle in ('id="nearMe"', 'id="list"', 'id="card"', 'id="map"', 'Dealers near me'):
            self.assertIn(needle, self.html)
        for needle in ("navigator.geolocation", ">Call</a>", ">Directions</a>", ">Website</a>", "tel:", "google.com/maps/dir/"):
            self.assertIn(needle, self.js)
        self.assertIn("GCMRule.modeRule", self.js)   # same road rule as the main map
        self.assertIn("/roadrule.js", self.html)

    def test_branding_and_demo_label(self):
        self.assertIn("Evolution dealer locator", self.html)
        self.assertIn("brought to you by Evolution", self.html)
        self.assertIn("Demo for review", self.html)
        self.assertNotIn("Not yet approved", self.html)
        self.assertNotIn("public dealer locator, checked", self.html)
        self.assertIn("Not allowed</span>", self.html)
        self.assertNotIn("Faster roads", self.html)
        phrase = "Automated Road-Class Model verified, likely legal"
        self.assertIn(">" + phrase + "<", self.html)
        self.assertEqual(self.html.count(phrase), 1)
        self.assertNotIn("Likely legal (check signs)", self.html)
        self.assertTrue(os.path.exists(os.path.join(self.out, "evolution", "evolution-logo.png")))

    def test_copy_rules(self):
        css = open(os.path.join(self.out, "evolution", "evolution.css"), encoding="utf-8").read()
        for txt in (self.html, self.js, css):
            self.assertNotIn("\u2014", txt)
            self.assertNotRegex(txt, r"(?i)\bfree\b")
            self.assertNotRegex(txt, r"(?i)exclusiv")
            self.assertNotRegex(txt, r"\$\d")

    def test_verified_guard_allows_only_exact_legend(self):
        import check_verified_wording as V
        phrase = "Automated Road-Class Model verified, likely legal"
        self.assertEqual(V.EVOLUTION_LEGEND, phrase)
        html = '<span><i class="la"></i>' + phrase + '</span>'
        hits = list(V.WORD.finditer(html))
        self.assertEqual(len(hits), 1)
        self.assertTrue(V.hit_allowed(html, hits[0]))
        kept = ">Unverified Neighborhood Road<"
        kept_hit = next(V.WORD.finditer(kept))
        self.assertTrue(V.hit_allowed(kept, kept_hit))
        blocked = (
            "verified",
            "This road is verified.",
            "unverified road",
            "Automated Road-Class Model verified",
            "Automated Road-Class Model Verified, likely legal",
            "automated road-class model verified, likely legal",
            "Automated Road-Class Model verified, likely legally",
            "Automated Road-Class Model verified, likely legal-roads",
        )
        for sample in blocked:
            found = list(V.WORD.finditer(sample))
            self.assertTrue(found, sample)
            for m in found:
                self.assertFalse(V.hit_allowed(sample, m), sample)
        both = phrase + " and verified again"
        matches = list(V.WORD.finditer(both))
        self.assertEqual(len(matches), 2)
        self.assertTrue(V.hit_allowed(both, matches[0]))
        self.assertFalse(V.hit_allowed(both, matches[1]))

    def test_manufacturers_page_unchanged_rule(self):
        mfg = open(os.path.join(self.out, "for-manufacturers.html"), encoding="utf-8").read()
        self.assertNotIn("Evolution", mfg)


if __name__ == "__main__":
    unittest.main()
