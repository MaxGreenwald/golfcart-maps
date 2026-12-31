"""Partner invite pages and top nav (Max via Gary, Nov 6 2026)."""
import os, re, sys, unittest
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import gcm_built, seo_common as C, seo_partner as P, seo_landing as L

EM = "\u2014"
CAL = "calendar.app.google"
NAMES = ("Club Car", "Bintelli", "Evolution")

class PartnerPages(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.shops = P.shops_page()
        cls.mfg = P.manufacturers_page()
        cls.home = L.render()
        cls.out = gcm_built.web()

    def test_nav(self):
        for html in (self.home, self.shops, self.mfg):
            self.assertIn(">Map</a>", html)
            self.assertIn(">Towns</a>", html)
            self.assertIn(">Guides</a>", html)
            self.assertIn(">For Rental Shops</a>", html)
            self.assertIn(">For Manufacturers</a>", html)
            self.assertIn(">Get the App</a>", html)
            self.assertIn(C.APPSTORE, html)
            self.assertNotIn(EM, html)
        for html in (self.home, self.shops):
            self.assertNotIn(CAL, html)

    def test_shops_page(self):
        h = self.shops
        self.assertIn("Get your renters on the legal roads", h)
        self.assertIn("Get your shop on the map", h)
        self.assertNotRegex(h, r"(?i)design.partner shops get|at no cost")   # Max t829u
        self.assertIn("subject=Rental%20shop%3A%20get%20on%20the%20map", h)
        self.assertNotRegex(h, r"\$\d")
        self.assertNotIn("portal", h.lower())
        for n in NAMES: self.assertNotIn(n, h)
        self.assertTrue(os.path.exists(os.path.join(self.out, "for-rental-shops.html")))

    def test_manufacturers_page(self):
        h = self.mfg
        self.assertIn("Put legal-road maps on every cart", h)
        self.assertIn("Talk with our team about a pilot", h)
        self.assertIn(">Book a call</a>", h)
        self.assertNotRegex(h, r"(?i)(with|and) max\b")   # no first-name booking or contact copy
        self.assertIn("CarPlay", h)
        self.assertIn("Android Auto", h)
        self.assertIn("touchscreen", h.lower())
        self.assertIn("dealer pilot", h.lower())
        self.assertIn("subject=Manufacturer%20%2F%20dealer%20pilot", h)
        self.assertIn("https://calendar.app.google/hvY38eXj8zG1LsnKA", h)
        self.assertIn(CAL, h)
        self.assertNotRegex(h, r"\$\d")
        self.assertNotRegex(h, r"(?i)exclusiv")
        text = re.sub(r"<[^>]+>", " ", h)
        self.assertNotRegex(text, r"(?i)\bfree\s+(?:\w+\s+){0,4}pilot\b|\bpilot\b(?:\s+\w+){0,6}\s+free\b|\bfree\s+pilot\b")
        for name in ("carplay-home.webp", "carplay-preview.webp", "carplay-guidance.webp"):
            self.assertIn(f"/mfg/{name}", h)
            self.assertTrue(os.path.exists(os.path.join(C.PUB, "mfg", name)), name)
        for n in NAMES: self.assertNotIn(n, h)
        self.assertTrue(os.path.exists(os.path.join(self.out, "for-manufacturers.html")))

    def test_home_teasers_and_hero(self):
        h = self.home
        self.assertIn("Know which roads your golf cart can legally ride.", h)
        self.assertIn('id="townFind"', h)
        self.assertIn("How it works", h)
        self.assertIn('href="/for-rental-shops"', h)
        self.assertIn('href="/for-manufacturers"', h)
        self.assertIn("/hero-map.jpg", h)
        self.assertNotIn("For manufacturers and OEMs", h)  # buried bands gone
        # Exact old markup, not the substring, so the new video heading
        # "For rental shops and dealers" is allowed.
        self.assertNotIn('<section class="band shops"><h2>For shops and dealers</h2>', h)
        self.assertNotIn(EM, h)
        self.assertNotIn(CAL, h)

    def test_home_promo_video(self):
        h = self.home
        self.assertIn('id="shops-video"', h)
        self.assertIn("For rental shops and dealers", h)
        self.assertIn('poster="/video/home-prospect-poster.jpg"', h)
        self.assertIn('src="/video/home-prospect.mp4"', h)
        self.assertIn("playsinline", h)
        self.assertIn('preload="none"', h)
        self.assertIn("controls", h)
        pub = os.path.join(C.PUB, "video")
        self.assertTrue(os.path.exists(os.path.join(pub, "home-prospect.mp4")))
        self.assertTrue(os.path.exists(os.path.join(pub, "home-prospect-poster.jpg")))
        self.assertTrue(os.path.exists(os.path.join(self.out, "video", "home-prospect.mp4")))
        self.assertTrue(os.path.exists(os.path.join(self.out, "video", "home-prospect-poster.jpg")))
        built = open(os.path.join(self.out, "index.html")).read()
        self.assertIn('src="/video/home-prospect.mp4"', built)
        self.assertIn('poster="/video/home-prospect-poster.jpg"', built)
        self.assertIn("video[data-ev]", h)
        self.assertIn("{once:true}", h)

    def test_video_objects(self):
        """Both self-hosted videos carry a VideoObject whose uploadDate has a timezone (Max t831u)."""
        import json as J
        def vids(h):
            out = []
            for blk in re.findall(r'<script type="application/ld\+json">(.*?)</script>', h, re.S):
                d = J.loads(blk)
                out += [x for x in (d if isinstance(d, list) else [d]) if x.get("@type") == "VideoObject"]
            return out
        for h, src, poster in ((self.home, "/video/home-prospect.mp4", "/video/home-prospect-poster.jpg"),
                               (self.shops, "/video/shops-qr-walkthrough.mp4", "/video/shops-qr-walkthrough-poster.jpg")):
            v = vids(h)
            self.assertEqual(len(v), 1, src)
            v = v[0]
            self.assertEqual(v["contentUrl"], "https://golfcartmap.com" + src)
            self.assertEqual(v["thumbnailUrl"], "https://golfcartmap.com" + poster)
            self.assertRegex(v["uploadDate"], r"^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}([+-]\d{2}:\d{2}|Z)$")
            self.assertRegex(v["duration"], r"^PT(\d+M)?\d+S$")
            for k in ("name", "description"):
                self.assertTrue(v[k])
                self.assertNotRegex(v[k], r"(?i)\bfree\b|\blsv\b")
            self.assertIn(f'src="{src}"', h)
            self.assertIn(f'poster="{poster}"', h)
            self.assertNotIn(EM, h)
        self.assertEqual(vids(self.mfg), [])

    def test_shops_qr_video(self):
        h = self.shops
        self.assertIn('id="qr-video"', h)
        self.assertIn('src="/video/shops-qr-walkthrough.mp4"', h)
        self.assertIn('preload="none"', h)
        self.assertIn("playsinline", h)
        for f in ("shops-qr-walkthrough.mp4", "shops-qr-walkthrough-poster.jpg"):
            self.assertTrue(os.path.exists(os.path.join(C.PUB, "video", f)), f)
            self.assertTrue(os.path.exists(os.path.join(self.out, "video", f)), f)
        built = open(os.path.join(self.out, "for-rental-shops.html")).read()
        self.assertIn('src="/video/shops-qr-walkthrough.mp4"', built)

    def test_videos_stay_web_sized(self):
        for f, cap in (("home-prospect.mp4", 12_000_000), ("shops-qr-walkthrough.mp4", 8_000_000)):
            self.assertLessEqual(os.path.getsize(os.path.join(C.PUB, "video", f)), cap, f)

    def test_sitemap_and_llms(self):
        sm = open(os.path.join(C.PUB, "sitemap.xml")).read()
        self.assertIn("https://golfcartmap.com/for-rental-shops", sm)
        self.assertIn("https://golfcartmap.com/for-manufacturers", sm)
        llms = open(os.path.join(C.PUB, "llms.txt")).read()
        self.assertIn("for-rental-shops", llms)
        self.assertIn("for-manufacturers", llms)

if __name__ == "__main__":
    unittest.main()
