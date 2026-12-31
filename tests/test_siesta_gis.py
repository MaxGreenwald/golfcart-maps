"""Siesta Key, FL: Midnight Pass Road LSV ban (Sarasota County Res. 2014-150) and Sarasota County Street GIS posted speeds.

Official sources:
  Res. 2014-150, "prohibition of low-speed vehicles on Midnight Pass Road from Vista Hermosa Circle to Sanderling Road"
    (BCC minutes, research/siesta_sarasota_gis/bcc_minutes_2014-08-27_excerpt.txt); Res. 2014-149 lowered the same stretch 40 to 35.
  Street layer https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0, field speedlimit,
    extract research/siesta_sarasota_gis/street_speed_extract.json (queried 2026-12-01).
The ban ends are the county's own junctions: Sanderling Rd meets Midnight Pass Rd at (27.24286, -82.52843) and the Vista Hermosa Cir
stem meets it at (27.24804, -82.53216) (both read from the Street layer's feature endpoints)."""
import glob, json, math, os, sys, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import gis_lines as G
LAYER = "https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0"
EXTRACT = "research/siesta_sarasota_gis/street_speed_extract.json"
GIS_PREFIX = "Sarasota County GIS Street centerlines"
SOUTH_END, NORTH_END = (-82.52843, 27.24286), (-82.53216, 27.24804)

def J(p): return json.load(open(os.path.join(ROOT, p)))
IX = J("public/data/siesta/index.json")
SEGS = [s for f in sorted(glob.glob(os.path.join(ROOT, "public/data/siesta/tiles/*.json"))) for s in json.load(open(f))]
def name(s): return IX["names"][s[0]]
def src(s): return IX["sources"][s[8]] if len(s) > 8 else None
def miles(s): return sum(math.hypot((b[0]-a[0])*math.cos(math.radians(a[1]))*69.17, (b[1]-a[1])*69.17) for a, b in zip(s[7], s[7][1:]))
MPR = [s for s in SEGS if name(s) == "Midnight Pass Road"]
def inside(s):
    ys = [p[1] for p in s[7]]; return min(ys) >= SOUTH_END[1] - 1e-6 and max(ys) <= NORTH_END[1] + 1e-6

class T(unittest.TestCase):
    def test_config_cites_the_layer_and_extract(self):
        cfg = J("research/regions/siesta.json")
        self.assertEqual([(g["url"], g["extract"]) for g in cfg["gis_lines"]], [(LAYER, EXTRACT)])
        ex = J(EXTRACT); self.assertEqual(ex["source"], LAYER); self.assertEqual(ex["speed_field"], "speedlimit"); self.assertGreater(len(ex["features"]), 500)

    def test_midnight_pass_ban_runs_exactly_between_the_two_junctions(self):
        ban = [s for s in MPR if inside(s)]
        self.assertGreaterEqual(len(ban), 10)
        for s in ban:
            self.assertEqual((s[2], s[3], s[9] if len(s) > 9 else 0), (99, "v", 1), s[7])
            self.assertIn("Res. 2014-150", src(s)[1]); self.assertIn("Vista Hermosa Circle to Sanderling Road", src(s)[1])
        ends = sorted([ban_pt for s in ban for ban_pt in (tuple(s[7][0]), tuple(s[7][-1]))], key=lambda p: p[1])
        self.assertEqual((ends[0], ends[-1]), (SOUTH_END, NORTH_END))
        self.assertTrue(0.3 < sum(miles(s) for s in ban) < 0.5)
        # nothing just outside the two ends carries the ban
        for s in MPR:
            if not inside(s) and abs(min(p[1] for p in s[7]) - SOUTH_END[1]) < 0.002 or abs(max(p[1] for p in s[7]) - NORTH_END[1]) < 0.002:
                if not inside(s): self.assertFalse(len(s) > 9 and s[9] == 1, s[7])

    def test_midnight_pass_speeds_outside_the_ban_come_from_the_layer(self):
        south = [s for s in MPR if max(p[1] for p in s[7]) <= SOUTH_END[1] + 1e-6 and min(p[1] for p in s[7]) > 27.226]
        self.assertGreaterEqual(len(south), 6)
        for s in south: self.assertEqual((s[2], s[3]), (40, "v"))   # the layer posts 40 south of Sanderling Rd, where the ban's 40-to-35 cut ends
        north = [s for s in MPR if 27.2490 < min(p[1] for p in s[7]) and max(p[1] for p in s[7]) < 27.2515]
        self.assertTrue(north and all(s[2] == 35 and s[3] == "v" for s in north))

    def test_every_layer_sourced_segment_matches_the_extract(self):
        ix = G.Index(os.path.join(ROOT, EXTRACT), 27.3); n = edge = 0
        for s in SEGS:
            sr = src(s)
            if not sr or not sr[1].startswith(GIS_PREFIX) or s[3] != "v": continue   # n/r = healed or inherited from a neighbour that cites the layer
            n += 1; m = ix.match([tuple(p) for p in s[7]])
            if m is None: edge += 1; continue   # committed tiles round to 5 decimals (about 1 m), so a few borderline matches differ from the build's
            if not G.names_agree(name(s), m["names"]): edge += 1; continue   # junction pieces: rounding picks the crossing road
            self.assertEqual(m["mph"], s[2], (name(s), s[7][0]))
            self.assertIn("posted %d mph" % s[2], sr[1])
        self.assertGreater(n, 800); self.assertLess(edge, n * 0.01)

    def test_layer_over_35_is_never_cart_legal(self):
        ix = G.Index(os.path.join(ROOT, EXTRACT), 27.3)
        for s in SEGS:
            sr = src(s)
            if not sr or not sr[1].startswith(GIS_PREFIX) or s[3] != "v": continue
            m = ix.match([tuple(p) for p in s[7]])
            if m and m["mph"] > 35: self.assertGreater(s[2], 35)

    def test_signs_over_35_are_not_overruled_by_a_layer_value_under_35(self):
        # the layer says 30 where Mapillary reads 45 on these roads; they stay closed and are listed in research/siesta_sarasota_gis/README.md
        for road, lo in (("Gulf of Mexico Drive", 40), ("Stickney Point Road", 40), ("North Lockwood Ridge Road", 40)):
            self.assertTrue(any(name(s) == road and s[2] >= lo and s[3] in "mto" for s in SEGS), road)

    def test_enforcement_record_is_applied(self):
        e = J("research/regions/siesta.json")["enforcement"]
        self.assertEqual(e["result"], "bans_applied"); self.assertNotIn("missing", e); self.assertEqual(e["checked"], "2026-12-01")
        self.assertIn("Res. 2014-150", e["note"])
        self.assertTrue(os.path.exists(os.path.join(ROOT, "research/siesta_sarasota_gis/bcc_minutes_2014-08-27_excerpt.txt")))

    def test_assumed_share_is_down(self):
        tot = sum(miles(s) for s in SEGS); i = sum(miles(s) for s in SEGS if s[3] == "i")
        self.assertLess(i / tot, 0.72)

if __name__ == "__main__": unittest.main()
