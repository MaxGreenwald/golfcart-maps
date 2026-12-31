"""Guide pages load click tracking for map, App Store, and Google Play links."""
import os
import sys
import tempfile
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "scripts"))
import seo_common as C
import seo_pages as P
import seo_towns as T
import seo_landing as L
import seo_hubs as H


class GuideCtaWiring(unittest.TestCase):
    def test_guide_path_helper(self):
        self.assertTrue(C.is_guide_path("/portaransas"))
        self.assertTrue(C.is_guide_path("/portaransas/port-aransas"))
        self.assertTrue(C.is_guide_path("/guides/golf-cart-laws-by-state-2026"))
        for path in ("/", "/map", "/golf-cart-maps", "/lsv", "/app", "/compare", "/privacy"):
            self.assertFalse(C.is_guide_path(path), path)

    def test_region_and_town_pages_include_the_tracker(self):
        html = C.page("Town", "A town page.", "/portaransas", "<p>Hello</p>", [])
        self.assertIn('data-gcm-guide="/portaransas"', html)
        self.assertIn('<script defer src="/guide_track.js"></script>', html)
        self.assertIn('href="/map"', html)
        self.assertNotIn("\u2014", html)
        self.assertNotRegex(html, r"(?i)\bbeta\b")

        out = tempfile.mkdtemp()
        P.build(out)
        region = open(os.path.join(out, "portaransas.html"), encoding="utf-8").read()
        self.assertIn('data-gcm-guide="/portaransas"', region)
        self.assertIn("/guide_track.js", region)
        self.assertRegex(region, r'class="cta" href="/map\?r=[a-z0-9]+"')

        towns = tempfile.mkdtemp()
        open(os.path.join(towns, "sitemap.xml"), "w").write("<urlset></urlset>")
        made = T.build(towns)
        sample = next(t for t in made if t["region"] == "portaransas")
        town = open(os.path.join(towns, sample["region"], sample["slug"] + ".html"), encoding="utf-8").read()
        self.assertIn('data-gcm-guide="/%s/%s"' % (sample["region"], sample["slug"]), town)
        self.assertIn("/guide_track.js", town)
        self.assertIn('href="/map/%s?lat=' % sample["region"], town)

    def test_guides_path_is_wired_the_same_way(self):
        html = C.page("Laws", "State rules.", "/guides/golf-cart-laws-by-state-2026",
                      '<p><a href="/map">Open the map</a> <a href="%s">App Store</a> <a href="%s">Google Play</a></p>'
                      % (C.APPSTORE, C.PLAYSTORE), [])
        self.assertIn('data-gcm-guide="/guides/golf-cart-laws-by-state-2026"', html)
        self.assertIn("/guide_track.js", html)
        self.assertIn(C.APPSTORE, html)
        self.assertIn(C.PLAYSTORE, html)

    def test_landing_and_hubs_do_not_mark_themselves_as_guides(self):
        home = L.render()
        self.assertNotIn("data-gcm-guide", home)
        self.assertNotIn("guide_track.js", home)
        maps = H.maps_page()
        self.assertNotIn("data-gcm-guide", maps)
        self.assertNotIn("guide_track.js", maps)
        sample = C.page("Compare", "Compare.", "/compare", "<p>Hello</p>", [])
        self.assertNotIn("data-gcm-guide", sample)
        self.assertNotIn("guide_track.js", sample)

    def test_tracker_source_uses_beacon_conventions_from_track_js(self):
        src = open(os.path.join(C.PUB, "guide_track.js"), encoding="utf-8").read()
        self.assertIn("guide_cta_click", src)
        self.assertIn("guide_view", src)
        self.assertIn("GCMTrack", src)
        track = open(os.path.join(C.PUB, "track.js"), encoding="utf-8").read()
        self.assertIn("sendBeacon", track)
        self.assertIn("keepalive: true", track)


if __name__ == "__main__":
    unittest.main()
