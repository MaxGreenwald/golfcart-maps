"""scripts/gis_lines.py: matching built road segments to an official line layer's speed field."""
import json, os, sys, tempfile, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import gis_lines as G

def idx(features):
    f = tempfile.NamedTemporaryFile("w", suffix=".json", delete=False); json.dump({"features": features}, f); f.close()
    return G.Index(f.name, 27.2)

def feat(i, name, mph, coords): return {"id": i, "name": name, "mph": mph, "coords": coords}
LINE = [[-82.50, 27.20], [-82.50, 27.21]]   # runs north-south

class T(unittest.TestCase):
    def test_match_along_the_line(self):
        m = idx([feat(1, "MAIN ST", 40, LINE)]).match([(-82.50002, 27.201), (-82.50002, 27.205)])
        self.assertEqual((m["mph"], m["ids"], m["names"]), (40, [1], ["MAIN ST"]))
    def test_too_far_is_unmatched(self):
        self.assertIsNone(idx([feat(1, "MAIN ST", 40, LINE)]).match([(-82.4995, 27.201), (-82.4995, 27.205)]))   # about 50 m east
    def test_crossing_road_is_unmatched(self):
        self.assertIsNone(idx([feat(1, "MAIN ST", 40, LINE)]).match([(-82.5003, 27.205), (-82.4997, 27.205)]))   # east-west road through the line
    def test_layer_that_disagrees_with_itself_is_unmatched(self):
        two = [feat(1, "MAIN ST", 35, [[-82.50, 27.20], [-82.50, 27.2055]]), feat(2, "MAIN ST", 45, [[-82.50, 27.2055], [-82.50, 27.21]])]
        self.assertIsNone(idx(two).match([(-82.50, 27.203), (-82.50, 27.2055), (-82.50, 27.208)]))
        self.assertEqual(idx(two).match([(-82.50, 27.201), (-82.50, 27.203)])["mph"], 35)   # one sample, one feature
    def test_two_agreeing_features_count_as_two(self):
        two = [feat(1, "MAIN ST", 30, [[-82.50, 27.20], [-82.50, 27.2055]]), feat(2, "MAIN ST", 30, [[-82.50, 27.2055], [-82.50, 27.21]])]
        self.assertEqual(idx(two).match([(-82.50, 27.203), (-82.50, 27.2055), (-82.50, 27.208)])["n"], 2)
    def test_names_agree(self):
        self.assertTrue(G.names_agree("Washington Boulevard", ["N WASHINGTON BLVD"]))
        self.assertTrue(G.names_agree("Siesta Drive", ["HIGEL AVE/SIESTA DR"]))
        self.assertFalse(G.names_agree("John Ringling Boulevard", ["N GULFSTREAM AVE"]))
        self.assertFalse(G.names_agree("", ["OCEAN BLVD"]))
        self.assertFalse(G.names_agree("South Road", ["NORTH ST"]))   # only suffix and compass words in common

if __name__ == "__main__": unittest.main()
