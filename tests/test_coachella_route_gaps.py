"""Palm Desert speed zones on the failed corridor, plus route checks for Coachella, Euharlee, and Naples."""
import glob, json, os, subprocess, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def J(p):
    with open(os.path.join(ROOT, p)) as f:
        return json.load(f)


def segs(rid):
    ix = J(f"public/data/{rid}/index.json")
    names = ix["names"]
    out = []
    for f in glob.glob(os.path.join(ROOT, f"public/data/{rid}/tiles/*.json")):
        with open(f) as fh:
            tile = json.load(fh)
        for s in tile:
            out.append((names[s[0]], s, ix["sources"][s[8]] if len(s) > 8 and s[8] >= 0 else None))
    return out


class CoachellaRouteGaps(unittest.TestCase):
    def test_speed_names_cite_palm_desert_code(self):
        cfg = J("research/regions/coachella.json")
        self.assertTrue(cfg.get("speed_names"))
        for o in cfg["speed_names"]:
            self.assertTrue(o["url"].startswith("https://ecode360.com/43846537"), o)
            self.assertIn("10.36.010", o["label"])
            self.assertIn("bbox", o)

    def test_haystack_and_mesa_view_use_official_speeds(self):
        hay = [s for nm, s, src in segs("coachella") if nm == "Haystack Road"]
        mesa = [s for nm, s, src in segs("coachella") if nm == "Mesa View Drive"]
        self.assertGreaterEqual(len(hay), 6)
        self.assertGreaterEqual(len(mesa), 10)
        self.assertTrue(all(s[2] == 45 and s[3] == "v" for s in hay), [(s[2], s[3]) for s in hay])
        self.assertTrue(all(s[2] == 40 and s[3] == "v" for s in mesa), [(s[2], s[3]) for s in mesa])
        for nm, s, src in segs("coachella"):
            if nm in ("Haystack Road", "Mesa View Drive"):
                self.assertTrue(src and "ecode360.com/43846537" in src[0], (nm, src))

    def test_alamo_shadow_mountain_grapevine_fairway_official(self):
        expect = {
            "Alamo Drive": 35,
            "Shadow Mountain Drive": 30,
            "Grapevine Street": 30,
        }
        for nm, mph in expect.items():
            hit = [s for n, s, src in segs("coachella") if n == nm]
            self.assertTrue(hit, nm)
            self.assertTrue(all(s[2] == mph and s[3] == "v" for s in hit), (nm, [(s[2], s[3]) for s in hit]))
        fair = []
        for n, s, src in segs("coachella"):
            if n != "Fairway Drive":
                continue
            mid = s[7][len(s[7]) // 2]
            if 33.7138 <= mid[1] <= 33.7156 and -116.3745 <= mid[0] <= -116.3555:
                fair.append(s)
        self.assertGreaterEqual(len(fair), 15)
        self.assertTrue(all(s[2] == 30 and s[3] == "v" for s in fair), [(s[2], s[3]) for s in fair])

    def test_portola_inferred_stubs_are_not_25(self):
        stubs = []
        for n, s, src in segs("coachella"):
            if n != "Portola Avenue":
                continue
            mid = s[7][len(s[7]) // 2]
            if 33.6922 <= mid[1] <= 33.7358 and -116.3790 <= mid[0] <= -116.3728:
                stubs.append(s)
        self.assertTrue(stubs)
        self.assertTrue(all(s[2] is not None and s[2] >= 35 for s in stubs), [(s[2], s[3]) for s in stubs if s[2] is None or s[2] < 35])

    def test_birkdale_court_is_not_in_the_public_graph(self):
        names = J("public/data/coachella/index.json")["names"]
        self.assertNotIn("Birkdale Court", names)
        self.assertNotIn("Birkdale Ct", names)

    def test_rancho_mirage_pebble_beach_drive_is_not_in_the_public_graph(self):
        # Mission Hills East Pebble Beach Drive is OSM access=private. A different
        # public Pebble Beach Drive exists farther east in the same region.
        hits = []
        for nm, s, src in segs("coachella"):
            if nm != "Pebble Beach Drive":
                continue
            mid = s[7][len(s[7]) // 2]
            if 33.795 <= mid[1] <= 33.805 and -116.415 <= mid[0] <= -116.405:
                hits.append(mid)
        self.assertEqual(hits, [])
        names = J("public/data/coachella/index.json")["names"]
        self.assertNotIn("Oak Tree Drive", names)

    def test_node_route_gaps(self):
        script = os.path.join(ROOT, "tests", "coachella_route_gaps.test.mjs")
        r = subprocess.run(["node", "--test", script], capture_output=True, text=True, timeout=120)
        self.assertEqual(r.returncode, 0, r.stdout + "\n" + r.stderr)


if __name__ == "__main__":
    unittest.main()
