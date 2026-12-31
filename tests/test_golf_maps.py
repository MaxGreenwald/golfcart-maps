"""Golf hole maps: OSM geometry assignment, simplification, and sample-course ranking."""
import json, os, sys, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_golf_maps as M


def way(ident, tags, coords):
    return {
        "type": "way",
        "id": ident,
        "tags": tags,
        "geometry": [{"lat": lat, "lon": lon} for lat, lon in coords],
    }


COURSES = [
    {"id": "osm:w1", "name": "Alpha Club", "lat": 32.8000, "lon": -117.2500, "personal_cart_policy": "unknown"},
    {"id": "osm:w2", "name": "Bravo Club", "lat": 32.8100, "lon": -117.2400, "personal_cart_policy": "allowed"},
]


class BuildMaps(unittest.TestCase):
    def test_assigns_hole_green_fairway_and_cart_path_to_nearest_course(self):
        elements = [
            way(1, {"golf": "hole", "ref": "1", "par": "4"}, [(32.8001, -117.2501), (32.8004, -117.2496)]),
            way(2, {"golf": "green"}, [
                (32.80035, -117.2497), (32.80045, -117.2497),
                (32.80045, -117.2495), (32.80035, -117.2495), (32.80035, -117.2497),
            ]),
            way(3, {"golf": "fairway"}, [
                (32.8001, -117.2502), (32.8004, -117.2502),
                (32.8004, -117.2494), (32.8001, -117.2494), (32.8001, -117.2502),
            ]),
            way(4, {"golf": "cartpath"}, [(32.8000, -117.2503), (32.8005, -117.2498)]),
            way(5, {"highway": "path", "golf_cart": "yes"}, [(32.8002, -117.2504), (32.8003, -117.2500)]),
            way(6, {"golf": "hole", "ref": "2"}, [(32.8101, -117.2401), (32.8104, -117.2396)]),
            way(7, {"highway": "path"}, [(32.8000, -117.2500), (32.8001, -117.2501)]),
        ]
        doc = M.maps_for_region(elements, COURSES, "2026-12-20")
        self.assertEqual(sorted(doc["courses"]), ["osm:w1", "osm:w2"])
        alpha = doc["courses"]["osm:w1"]
        self.assertEqual(alpha["h"][0][0], 1)
        self.assertEqual(alpha["h"][0][1], 4)
        self.assertEqual(len(alpha["g"]), 1)
        self.assertEqual(len(alpha["f"]), 1)
        self.assertEqual(len(alpha["p"]), 2)
        self.assertEqual(doc["courses"]["osm:w2"]["h"][0][0], 2)
        self.assertEqual(doc["courses"]["osm:w2"]["h"][0][1], 0)

    def test_far_geometry_is_dropped(self):
        elements = [way(8, {"golf": "hole", "ref": "1"}, [(33.5, -117.25), (33.51, -117.25)])]
        doc = M.maps_for_region(elements, COURSES, "2026-12-20")
        self.assertEqual(doc["courses"], {})

    def test_duplicate_hole_numbers_keep_the_first(self):
        elements = [
            way(9, {"golf": "hole", "ref": "7"}, [(32.8001, -117.2501), (32.8002, -117.2500)]),
            way(10, {"golf": "hole", "name": "Hole 7"}, [(32.8003, -117.2501), (32.8004, -117.2500)]),
        ]
        holes = M.maps_for_region(elements, COURSES, "2026-12-20")["courses"]["osm:w1"]["h"]
        self.assertEqual(len(holes), 1)
        self.assertEqual(holes[0][0], 7)

    def test_builder_docstring_names_the_refresh_commands(self):
        with open(os.path.join(ROOT, "scripts", "build_golf_maps.py"), encoding="utf-8") as fh:
            text = fh.read()
        self.assertIn("python3 scripts/build_golf_maps.py", text)
        self.assertIn("golf=hole", text)
        self.assertIn("golf=cartpath", text)
        self.assertNotIn("\u2014", text)


class SamplePick(unittest.TestCase):
    def test_prefers_confirmed_policy_and_mapped_geometry(self):
        # golf.js is loaded by the node test; this keeps a Python copy of the ranking rule.
        courses = [
            {"id": "osm:w1", "personal_cart_policy": "unknown"},
            {"id": "osm:w2", "personal_cart_policy": "allowed"},
            {"id": "osm:w3", "personal_cart_policy": "unknown"},
        ]
        mapped = {"osm:w3"}
        def score(c):
            return (2 if c["personal_cart_policy"] != "unknown" else 0) + (1 if c["id"] in mapped else 0)
        best = max(courses, key=lambda c: (score(c), -courses.index(c)))
        self.assertEqual(best["id"], "osm:w2")
        mapped.add("osm:w2")
        best = max(courses, key=lambda c: (score(c), -courses.index(c)))
        self.assertEqual(best["id"], "osm:w2")


if __name__ == "__main__":
    unittest.main()
