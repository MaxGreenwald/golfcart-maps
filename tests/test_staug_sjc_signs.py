"""St. Augustine, FL (Dec 1 2026): posted speeds from the St. Johns County Public Works sign inventory.

Official source: https://maps.sjcpw.us/pwags/rest/services/Open_Data/TrafficSign/MapServer/0 (MUTCD R2-1 speed limit signs,
field SIGNTEXT); extract in research/staug_sjc_gis/speed_signs_extract.json. The county's other layers (CountyMaintainedRoads,
Road, Posted speed) carry no usable speed field, and the City of St. Augustine publishes none.
Rules (scripts/build_region.py "gis_signs"): a sign belongs to the one nearest way within 15 m; a way whose signs straddle 35 mph is
decided per segment; opening a closed road needs 2+ agreeing signs; FDOT/FHWA lines, bans and overrides still win.
LSV rule: SJC Ord. 2018-42 Sec. 6.D (county roads posted 35 mph or less, unless a Prohibited County Road), F.S. 316.2122.
"""
import glob, json, math, os, re, unittest

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
LAYER = "https://maps.sjcpw.us/pwags/rest/services/Open_Data/TrafficSign/MapServer/0"


def J(p):
    return json.load(open(os.path.join(ROOT, p)))


EXTRACT = J("research/staug_sjc_gis/speed_signs_extract.json")
SIGN = {s["id"]: s for s in EXTRACT["signs"]}
CFG = J("research/regions/staug.json")
IX = J("public/data/staug/index.json")
NAMES, SOURCES = IX["names"], IX["sources"]
SEGS = [(NAMES[s[0]], s) for f in glob.glob(os.path.join(ROOT, "public/data/staug/tiles/*.json")) for s in json.load(open(f))]


def miles(s):
    return sum(math.hypot((b[0] - a[0]) * math.cos(math.radians(a[1])) * 69.17, (b[1] - a[1]) * 69.17) for a, b in zip(s[7], s[7][1:]))


def sign_label(s):
    return SOURCES[s[8]][1] if len(s) > 8 and s[8] is not None and s[8] >= 0 else ""


SJC = [(n, s) for n, s in SEGS if sign_label(s).startswith("St. Johns County Public Works sign inventory")]


class StAugSjcSigns(unittest.TestCase):
    def test_extract_is_the_cited_layer(self):
        self.assertEqual(EXTRACT["source"], LAYER)
        self.assertEqual(EXTRACT["count_parsed"], len(EXTRACT["signs"]))
        self.assertGreater(len(EXTRACT["signs"]), 1300)
        for s in EXTRACT["signs"]:
            self.assertIn(s["mph"], range(10, 75, 5))
            self.assertTrue(29.74 <= s["lat"] <= 29.96 and -81.37 <= s["lon"] <= -81.24, s["id"])

    def test_config_points_at_the_layer(self):
        g = CFG["gis_signs"][0]
        self.assertEqual(g["url"], LAYER)
        self.assertTrue(os.path.exists(os.path.join(ROOT, g["file"])))
        self.assertIn("queried 2026-12-01", g["name"])

    def test_many_segments_confirmed(self):
        self.assertGreater(len(SJC), 2000)
        assumed = sum(miles(s) for _, s in SEGS if s[3] == "i") / sum(miles(s) for _, s in SEGS)
        self.assertLess(assumed, 0.5)   # was 73.6% before the sign inventory

    def test_every_sjc_segment_cites_real_signs_that_agree(self):
        for n, s in SJC:
            lab = sign_label(s)
            ids = re.findall(r"SN\d+|OID\d+", lab.split("Sign ids:")[1].split(". Extract")[0])
            self.assertTrue(ids, lab)
            mphs = {SIGN[i]["mph"] for i in ids}
            self.assertIn(s[2], mphs, (n, lab))
            if s[2] <= 35:
                self.assertTrue(all(m <= 35 for m in mphs), (n, lab))   # a legal speed is never taken from a >35 sign
            else:
                self.assertTrue(all(m > 35 for m in mphs), (n, lab))
            self.assertTrue(s[3] == "v" and SOURCES[s[8]][0] == LAYER, (n, lab))
            self.assertNotIn("\u2014", lab)

    def test_rolling_hills_over_35_closed(self):
        segs = [s for n, s in SJC if n == "Rolling Hills Drive" and s[2] == 40]
        self.assertGreater(sum(map(miles, segs)), 0.4)
        for s in segs:
            self.assertIn("read 40 mph", sign_label(s))

    def test_four_mile_road_45_closed(self):
        segs = [s for n, s in SJC if n == "Four Mile Road" and s[2] == 45]
        self.assertGreater(sum(map(miles, segs)), 0.2)

    def test_avenue_a_open_on_four_county_signs(self):
        segs = [s for n, s in SJC if n == "Avenue A"]
        self.assertGreater(sum(map(miles, segs)), 1.0)
        for s in segs:
            self.assertEqual(s[2], 35)
            self.assertIn("4 sign(s)", sign_label(s))

    def test_one_sign_never_opens_a_road(self):
        # CR 214 is primary-class and has a single 35 mph sign: it stays closed.
        for n, s in SEGS:
            if n == "CR 214":
                self.assertEqual(s[2], 99, n)
        old_moultrie = [s for n, s in SEGS if n == "Old Moultrie Road" and s[2] == 40]
        self.assertTrue(old_moultrie)   # a lone 35 mph sign does not open Old Moultrie Road's 40 mph (Mapillary) stretches

    def test_state_bans_still_closed(self):
        ban = [s for n, s in SEGS if re.match(r"^US ?1\b|^SR ?(312|207|16)\b", n)]
        self.assertTrue(ban)
        for s in ban:
            self.assertEqual(s[2], 99)

    def test_ordinance_texts_and_enforcement_note(self):
        t = open(os.path.join(ROOT, "research/staug_ordinance/sjc_ord_2018-42.txt")).read()
        self.assertIn("Prohibited County Road", t)
        self.assertRegex(t, r"posted\s+speed\s+limit\s+is\s+35\s+miles\s+per\s+hour\s+or\s+less")
        city = open(os.path.join(ROOT, "research/staug_ordinance/city_ord_2019-02.txt")).read()
        self.assertIn("ORDINANCE NO. 2019-02", city)
        self.assertNotRegex(city, r"(?i)designat\w+ (streets|roads?) for golf cart")
        note = CFG["enforcement"]["note"]
        self.assertIn("2019-02", note)
        self.assertNotIn("\u2014", note)

    def test_other_regions_do_not_use_signs(self):
        for f in glob.glob(os.path.join(ROOT, "research/regions/*.json")):
            if os.path.basename(f) != "staug.json":
                self.assertNotIn("gis_signs", json.load(open(f)), f)


if __name__ == "__main__":
    unittest.main()
