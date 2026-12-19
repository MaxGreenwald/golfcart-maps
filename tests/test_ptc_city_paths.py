"""Peachtree City: cart path pieces from the City of Peachtree City GIS Cart Paths layer (research/ptc_city_gis/README.md).
Public Path, Park, Bridge and Tunnel pieces only; nothing else about the region changed."""
import glob, importlib.util, json, math, os, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
D = os.path.join(ROOT, "public", "data", "ptc")
EXTRACT = json.load(open(os.path.join(ROOT, "research", "ptc_city_gis", "extract.json")))
IX = json.load(open(os.path.join(D, "index.json")))
SEGS = [s for f in sorted(glob.glob(os.path.join(D, "tiles", "*.json"))) for s in json.load(open(f))]
spec = importlib.util.spec_from_file_location("ptc_city_rules", os.path.join(ROOT, "research", "ptc_city_gis", "rules.py"))
RULES = importlib.util.module_from_spec(spec); spec.loader.exec_module(RULES)
KX, KY = 92.9e3, 111e3
def miles(pts): return sum(math.hypot((b[0]-a[0])*KX, (b[1]-a[1])*KY) for a, b in zip(pts, pts[1:])) / 1609.344
def dist(pt, line):
    best = 1e9
    for a, b in zip(line, line[1:]):
        vx, vy = (b[0]-a[0])*KX, (b[1]-a[1])*KY; L2 = vx*vx + vy*vy
        u = max(0.0, min(1.0, ((pt[0]-a[0])*KX*vx + (pt[1]-a[1])*KY*vy) / L2)) if L2 else 0.0
        best = min(best, math.hypot((a[0]+u*(b[0]-a[0])-pt[0])*KX, (a[1]+u*(b[1]-a[1])-pt[1])*KY))
    return best
def middle(pts):
    half = sum(math.hypot((b[0]-a[0])*KX, (b[1]-a[1])*KY) for a, b in zip(pts, pts[1:])) / 2
    for a, b in zip(pts, pts[1:]):
        L = math.hypot((b[0]-a[0])*KX, (b[1]-a[1])*KY)
        if L >= half and L: return [a[0]+(b[0]-a[0])*half/L, a[1]+(b[1]-a[1])*half/L]
        half -= L
    return pts[-1]
CITY = [i for i, x in enumerate(IX["sources"]) if x[0] == EXTRACT["source"]]
FROM_CITY = [s for s in SEGS if len(s) > 8 and s[8] in CITY]
def name(s): return IX["names"][s[0]]

class PtcCityPaths(unittest.TestCase):
    def test_source_is_credited(self):
        self.assertEqual(len(CITY), 1)
        self.assertIn("City of Peachtree City GIS", IX["sources"][CITY[0]][1])
        self.assertIn("retrieved 2026-12-12", IX["sources"][CITY[0]][1])
        cfg = json.load(open(os.path.join(ROOT, "research", "regions", "ptc.json")))
        self.assertEqual(cfg["gis_paths"]["credit"], "City of Peachtree City GIS")
        self.assertTrue(any(EXTRACT["source"] in s for s in cfg["sources"]))

    def test_each_named_piece_is_a_cart_path(self):
        want = {"0101": 2, "0837": 1, "1112": 1, "0120": 1, "1650": 1, "0836": 1, "1837": 1}
        for pid, n in want.items():
            got = [s for s in FROM_CITY if name(s) == pid]
            self.assertGreaterEqual(len(got), n, pid)
            self.assertTrue(all(s[3] == "c" and s[1] == "path" and s[2] == 20 for s in got), pid)

    def test_every_piece_is_in_the_tiles(self):
        for pc in EXTRACT["pieces"]:
            m = middle(pc["coords"])
            self.assertTrue(any(s[3] == "c" and dist(m, s[7]) <= 15 for s in FROM_CITY), (pc["path_id"], pc["objectid"]))

    def test_only_public_path_pieces_were_taken(self):
        for pc in EXTRACT["pieces"]:
            self.assertIn(pc["type"], ("Path", "Park", "Bridge", "Tunnel"), pc)
            self.assertNotEqual(pc["private"], "Yes", pc)
            self.assertTrue(RULES.eligible({"PRIVATE": pc["private"], "Type": pc["type"]}))
        for bad in ("Walking Path", "Parking Lot", "Road Crossing", "Road Entrance Exit"):
            self.assertFalse(RULES.eligible({"PRIVATE": "No", "Type": bad}), bad)
        self.assertFalse(RULES.eligible({"PRIVATE": "Yes", "Type": "Path"}))
        self.assertTrue(all(s[3] == "c" for s in FROM_CITY))

    def test_cart_path_miles_stay_in_range(self):
        # origin/master before this change: 116.67 mi of cart paths in 1,829 segments; the pieces add about 0.86 mi
        c = [s for s in SEGS if s[3] == "c"]
        self.assertGreater(sum(miles(s[7]) for s in c), 117.2); self.assertLess(sum(miles(s[7]) for s in c), 117.9)
        added = sum(miles(s[7]) for s in FROM_CITY)
        self.assertGreater(added, 0.7); self.assertLess(added, 1.0)
        self.assertEqual(len(FROM_CITY), len(EXTRACT["pieces"]))

    def test_new_pieces_join_the_network(self):
        ends = {}
        for s in SEGS: ends[s[5]] = ends.get(s[5], 0) + 1; ends[s[6]] = ends.get(s[6], 0) + 1
        loose = [(name(s), e) for s in FROM_CITY for e in (s[5], s[6]) if ends[e] == 1]
        self.assertLessEqual(len(loose), 4, loose)

    def test_graph_is_no_more_fragmented(self):
        parent = {}
        def find(x):
            while parent.setdefault(x, x) != x: parent[x] = parent[parent[x]]; x = parent[x]
            return x
        for s in SEGS: parent[find(s[5])] = find(s[6])
        comps = len({find(x) for x in list(parent)})
        self.assertLessEqual(comps, 55)   # 55 before this change
        self.assertEqual(IX["meta"]["segments"], len(SEGS))

if __name__ == "__main__": unittest.main()
