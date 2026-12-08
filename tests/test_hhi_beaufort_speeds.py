"""Hilton Head / Bluffton (hhi): Beaufort County Engineering speed confirmations, Dec 8 2026.

Beaufort County Engineering (Kevin Sullivan), email Dec 8 2026:
- Foreman Hill Road 25 mph, confirmed. Now cited as county-verified (25, 'v').
- Buckingham Plantation Drive 25 mph, confirmed. Now cited as county-verified (25, 'v').
- Bluffton Parkway "toggles back and forth between 45 mph and 35 mph mostly". Per-segment tagging kept: the pieces
  our map shows as open are tagged 35 mph and the 45 mph and unknown-speed pieces are already closed. No official
  source shows a 45 mph sign on one of the open 35 mph pieces, so nothing on the parkway changes.
- School Road on Daufuskie Island: no information (outside his area). Left unchanged at 25 mph, noted as unconfirmed.
Config and notes: research/regions/hhi.json (speed_names, unverified)."""
import json, os, unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
HHI = os.path.join(ROOT, "public", "data", "hhi")
CITE = "Beaufort County Engineering (Kevin Sullivan), email Dec 8 2026"

IDX = json.load(open(os.path.join(HHI, "index.json")))
NAMES, SOURCES = IDX["names"], IDX["sources"]
SEGS = [s for t in IDX["meta"]["tiles"] for s in json.load(open(os.path.join(HHI, "tiles", t + ".json")))]
CFG = json.load(open(os.path.join(ROOT, "research", "regions", "hhi.json")))


def named(name):
    return [s for s in SEGS if NAMES[s[0]] == name]


def label(s):
    return SOURCES[s[8]][1] if len(s) > 8 else ""


def daufuskie_school_road():
    # Daufuskie Island is the south-west of the region (around 32.105, -80.878); the other School Road is near -80.73, 32.22.
    return [s for s in named("School Road") if s[7][0][0] < -80.85 and s[7][0][1] < 32.13]


class BeaufortSpeedsDec8(unittest.TestCase):
    def test_foreman_hill_confirmed_25(self):
        segs = named("Foreman Hill Road")
        self.assertTrue(segs)
        self.assertEqual({(s[2], s[3]) for s in segs}, {(25, "v")})
        for s in segs:
            self.assertIn(CITE, label(s))

    def test_buckingham_plantation_confirmed_25(self):
        segs = named("Buckingham Plantation Drive")
        self.assertTrue(segs)
        self.assertEqual({(s[2], s[3]) for s in segs}, {(25, "v")})
        for s in segs:
            self.assertIn(CITE, label(s))

    def test_bluffton_parkway_keeps_per_segment_tagging(self):
        # No blanket 45: the 35 mph (open) pieces stay 35, and no speed_names entry covers the parkway.
        segs = named("Bluffton Parkway")
        self.assertGreater(len(segs), 50)
        speeds = {s[2] for s in segs}
        self.assertIn(35, speeds)
        self.assertIn(45, speeds)
        self.assertFalse([o for o in CFG.get("speed_names", []) if "Bluffton Parkway" in o["names"]])
        self.assertFalse([s for s in segs if "Bluffton Parkway toggles" in label(s)])
        notes = [n for n in CFG.get("unverified", []) if n.startswith("Bluffton Parkway:")]
        self.assertEqual(len(notes), 1)
        self.assertIn(CITE, notes[0])

    def test_daufuskie_school_road_unchanged_and_noted(self):
        segs = daufuskie_school_road()
        self.assertTrue(segs)
        self.assertEqual({s[2] for s in segs}, {25})
        notes = [n for n in CFG.get("unverified", []) if "School Road on Daufuskie Island" in n]
        self.assertEqual(len(notes), 1)
        self.assertIn(CITE, notes[0])

    def test_no_em_dash_in_new_notes(self):
        text = json.dumps(CFG, ensure_ascii=False) + json.dumps(SOURCES, ensure_ascii=False)
        self.assertNotIn("\u2014", text)


class BeaufortRouteChecks(unittest.TestCase):
    def test_node_route_checks(self):
        # Runs tests/hhi_bluffton_parkway_routes.test.mjs (cross streets still cross Bluffton Parkway).
        import shutil, subprocess
        if not shutil.which("node"):
            self.skipTest("node not installed")
        r = subprocess.run(["node", "--test", os.path.join(ROOT, "tests", "hhi_bluffton_parkway_routes.test.mjs")],
                           capture_output=True, text=True, timeout=180)
        self.assertEqual(r.returncode, 0, r.stdout[-3000:] + r.stderr[-2000:])


if __name__ == "__main__":
    unittest.main()
