"""Venice, FL: Sarasota County Street GIS posted speeds applied to every non-local road (research/regions/venice.json "gis_lines").
Layer https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0, field speedlimit,
extract research/venice_sarasota_gis/street_speed_extract.json (queried 2026-12-01).
Closed by the layer (were assumed 25 'i'): Honore Avenue 45, Knights Trail Road 45 (4.6 mi), Border Road 40 (1.6 mi), Shamrock Drive 45 (west piece),
plus Tamiami Trail and East Venice Avenue stretches that OSM tags 35 and the layer posts 45."""
import glob, json, math, os, sys, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import gis_lines as G
LAYER = "https://ags3.scgov.net/server/rest/services/Hosted/Street/FeatureServer/0"
EXTRACT = "research/venice_sarasota_gis/street_speed_extract.json"
PREFIX = "Sarasota County GIS Street centerlines"
def J(p): return json.load(open(os.path.join(ROOT, p)))
IX = J("public/data/venice/index.json")
SEGS = [s for f in sorted(glob.glob(os.path.join(ROOT, "public/data/venice/tiles/*.json"))) for s in json.load(open(f))]
def name(s): return IX["names"][s[0]]
def src(s): return IX["sources"][s[8]] if len(s) > 8 else None
def miles(s): return sum(math.hypot((b[0]-a[0])*math.cos(math.radians(a[1]))*69.17, (b[1]-a[1])*69.17) for a, b in zip(s[7], s[7][1:]))
def road(n, hw="tertiary"): return [s for s in SEGS if name(s) == n and s[1] == hw]

class T(unittest.TestCase):
    def test_config_cites_the_layer_and_extract(self):
        cfg = J("research/regions/venice.json")
        self.assertEqual([(g["url"], g["extract"]) for g in cfg["gis_lines"]], [(LAYER, EXTRACT)])
        ex = J(EXTRACT); self.assertEqual(ex["source"], LAYER); self.assertEqual(ex["speed_field"], "speedlimit"); self.assertGreater(len(ex["features"]), 300)

    def test_roads_the_layer_closes(self):
        for rd, mph, lo, hi in (("Honore Avenue", 45, 1.8, 2.0), ("Knights Trail Road", 45, 4.5, 4.7), ("Border Road", 40, 1.5, 1.7)):
            ss = road(rd); self.assertTrue(ss, rd)
            closed = [s for s in ss if s[2] == mph]
            for s in closed: self.assertEqual(s[3], "v", rd); self.assertTrue(src(s)[1].startswith(PREFIX)); self.assertIn("posted %d mph" % mph, src(s)[1])
            self.assertTrue(lo < sum(miles(s) for s in closed) < hi, (rd, sum(miles(s) for s in closed)))

    def test_center_road_stays_open_and_albee_farm_stays_closed_with_the_county_value(self):
        c = [s for s in SEGS if name(s) == "Center Road"]; self.assertEqual(len(c), 68)
        self.assertTrue(all(s[2] <= 35 for s in c)); self.assertTrue(sum(1 for s in c if s[3] == "v" and s[2] in (30, 35)) > 20)
        a = [s for s in SEGS if name(s) == "Albee Farm Road"]; self.assertEqual(len(a), 34)
        self.assertTrue(all(s[2] == 40 and s[3] == "v" and src(s)[1].startswith(PREFIX) for s in a))

    def test_south_pinebrook_is_at_most_35_with_the_county_value(self):
        ss = [s for s in road("Pinebrook Road") if s[2] <= 35]
        self.assertGreater(len(ss), 20); self.assertTrue(any(s[3] == "v" and s[2] in (30, 35) for s in ss))

    def test_every_layer_sourced_segment_matches_the_extract(self):
        ix = G.Index(os.path.join(ROOT, EXTRACT), 27.1); n = edge = 0
        for s in SEGS:
            sr = src(s)
            if not sr or not sr[1].startswith(PREFIX) or s[3] != "v": continue
            n += 1; m = ix.match([tuple(p) for p in s[7]])
            if m is None: edge += 1; continue   # tiles round to 5 decimals
            if not G.names_agree(name(s), m["names"]): edge += 1; continue   # junction pieces: rounding picks the crossing road
            self.assertEqual(m["mph"], s[2], (name(s), s[7][0]))
            if m["mph"] > 35: self.assertGreater(s[2], 35)
        self.assertGreater(n, 600); self.assertLess(edge, n * 0.01)

    def test_osm_45_is_not_overruled_by_a_layer_value_under_35(self):
        self.assertTrue(any(name(s) == "East Venice Avenue" and s[2] == 45 and s[3] in "tov" for s in SEGS))

    def test_assumed_share_is_down(self):
        tot = sum(miles(s) for s in SEGS); self.assertLess(sum(miles(s) for s in SEGS if s[3] == "i") / tot, 0.82)

if __name__ == "__main__": unittest.main()
