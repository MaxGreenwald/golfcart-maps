"""Golf course layer: build_golf.py dedupe and policy merge, and validate_data.py golf rules."""
import datetime, json, os, sys, tempfile, unittest
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import build_golf as G
import validate_data as V

DAY = "2026-12-17"
BBOX = (32.5, -117.5, 33.0, -117.0)  # south, west, north, east


def way(ident, name, south, west, north, east, **tags):
    el = {
        "type": "way", "id": ident,
        "bounds": {"minlat": south, "minlon": west, "maxlat": north, "maxlon": east},
        "tags": {"name": name, "leisure": "golf_course"},
    }
    el["tags"].update(tags)
    return el


def relation(ident, name, south, west, north, east, **tags):
    el = way(ident, name, south, west, north, east, **tags)
    el["type"] = "relation"
    return el


def policy(kind="allowed", **extra):
    row = {
        "personal_cart_policy": kind,
        "source_url": "https://example.com/carts",
        "checked_date": DAY,
    }
    row.update(extra)
    return row


class Build(unittest.TestCase):
    def test_drops_unnamed_miniature_and_driving_range(self):
        elements = [
            way(1, "Golf Course", 32.7, -117.2, 32.71, -117.19),
            way(2, "Pirate Cove Mini Golf", 32.7, -117.2, 32.71, -117.19),
            way(7, "Spindrift Pitch & Putt", 32.7, -117.2, 32.71, -117.19),
            way(9, "Mulligans Golf Range", 32.7, -117.2, 32.71, -117.19),
            way(3, "City Driving Range", 32.7, -117.2, 32.71, -117.19),
            way(4, "Disc Golf at the Park", 32.7, -117.2, 32.71, -117.19),
            way(5, "Named Club", 32.7, -117.2, 32.71, -117.19, golf="miniature"),
            way(6, "Aviara Golf Club", 32.7, -117.2, 32.71, -117.19),
        ]
        doc = G.courses_for_region(elements, BBOX, {}, DAY)
        self.assertEqual([c["name"] for c in doc["courses"]], ["Aviara Golf Club"])
        self.assertEqual(doc["courses"][0]["personal_cart_policy"], "unknown")
        self.assertIsNone(doc["courses"][0]["source_url"])
        self.assertIsNone(doc["courses"][0]["tire_rules"])

    def test_same_name_polygons_collapse_and_far_names_stay(self):
        elements = [
            way(10, "Torrey Pines", 32.90, -117.25, 32.91, -117.24),
            relation(11, "Torrey Pines", 32.905, -117.248, 32.915, -117.238, website="https://example.com/tp"),
            way(12, "Torrey Pines", 32.60, -117.40, 32.61, -117.39),
        ]
        doc = G.courses_for_region(elements, BBOX, {}, DAY)
        ids = [c["id"] for c in doc["courses"]]
        self.assertEqual(ids.count("osm:r11"), 1)
        self.assertIn("osm:w12", ids)
        self.assertNotIn("osm:w10", ids)
        kept = next(c for c in doc["courses"] if c["id"] == "osm:r11")
        self.assertEqual(kept["website"], "https://example.com/tp")

    def test_course_outside_the_region_is_left_out(self):
        elements = [way(3, "Far Club", 31.0, -118.0, 31.01, -117.99)]
        doc = G.courses_for_region(elements, BBOX, {}, DAY)
        self.assertEqual(doc["courses"], [])

    def test_bounds_that_touch_the_region_are_kept(self):
        elements = [way(4, "Edge Club", 32.49, -117.2, 32.51, -117.19)]
        doc = G.courses_for_region(elements, BBOX, {}, DAY)
        self.assertEqual([c["name"] for c in doc["courses"]], ["Edge Club"])

    def test_policy_merge_defaults_unknown_and_copies_a_checked_policy(self):
        elements = [way(8, "Civic Golf Club", 32.8, -117.2, 32.81, -117.19, phone="858-555-0100")]
        policies = {"osm:w8": policy(
            "fleet_only", tire_rules="14-inch maximum", trail_fee="$20",
            cart_parking_available=False, notes="Call the pro shop",
        )}
        course = G.courses_for_region(elements, BBOX, policies, DAY)["courses"][0]
        self.assertEqual(course["personal_cart_policy"], "fleet_only")
        self.assertEqual(course["tire_rules"], "14-inch maximum")
        self.assertEqual(course["trail_fee"], "$20")
        self.assertIs(course["cart_parking_available"], False)
        self.assertEqual(course["phone"], "858-555-0100")
        self.assertEqual(course["source_url"], "https://example.com/carts")
        self.assertEqual(course["checked_date"], DAY)


class Validate(unittest.TestCase):
    def write(self, courses, policies):
        d = tempfile.mkdtemp()
        os.makedirs(os.path.join(d, "data", "sd"))
        with open(os.path.join(d, "data", "sd", "golf.json"), "w", encoding="utf-8") as fh:
            json.dump({"source": "OpenStreetMap", "generated": DAY, "courses": courses}, fh)
        with open(os.path.join(d, "golf_policies.json"), "w", encoding="utf-8") as fh:
            json.dump(policies, fh)
        return d

    def course(self, **extra):
        row = {
            "id": "osm:w8", "name": "Civic Golf Club", "lat": 32.8, "lon": -117.2,
            "website": None, "phone": None, "personal_cart_policy": "unknown",
            "tire_rules": None, "trail_fee": None, "cart_parking_available": None,
            "notes": None, "source_url": None, "checked_date": None,
        }
        row.update(extra)
        return row

    def problems(self, courses, policies):
        d = self.write(courses, policies)
        return V.golf_problems(os.path.join(d, "data"), os.path.join(d, "golf_policies.json"), ["sd"])

    def test_unknown_without_details_passes(self):
        self.assertEqual(self.problems([self.course()], {"_note": "do not guess"}), [])

    def test_allowed_without_source_fails(self):
        errs = self.problems([self.course(personal_cart_policy="allowed")], {})
        self.assertTrue(any("source_url" in e for e in errs), errs)

    def test_detail_without_source_fails(self):
        errs = self.problems([self.course(trail_fee="$10")], {})
        self.assertTrue(any("source_url" in e for e in errs), errs)

    def test_bad_enum_and_lat_fail(self):
        errs = self.problems([self.course(personal_cart_policy="maybe", lat=120)], {})
        self.assertTrue(any("personal_cart_policy" in e for e in errs), errs)
        self.assertTrue(any("lat/lon" in e for e in errs), errs)

    def test_checked_policy_passes(self):
        course = self.course(**policy("allowed", tire_rules="10-inch maximum", cart_parking_available=True))
        errs = self.problems([course], {"osm:w8": policy("allowed", tire_rules="10-inch maximum", cart_parking_available=True)})
        self.assertEqual(errs, [])

    def test_policy_registry_requires_a_source(self):
        errs = self.problems([self.course()], {"osm:w9": {"personal_cart_policy": "private_members_only"}})
        self.assertTrue(any("golf_policies.json[osm:w9]" in e and "source_url" in e for e in errs), errs)

    def test_missing_file_fails(self):
        d = tempfile.mkdtemp()
        with open(os.path.join(d, "golf_policies.json"), "w", encoding="utf-8") as fh:
            json.dump({}, fh)
        errs = V.golf_problems(os.path.join(d, "data"), os.path.join(d, "golf_policies.json"), ["sd"])
        self.assertTrue(any("missing" in e for e in errs), errs)

    def test_future_checked_date_fails(self):
        future = (datetime.date.today() + datetime.timedelta(days=2)).isoformat()
        errs = self.problems([self.course(**policy("allowed", checked_date=future))], {})
        self.assertTrue(any("future" in e for e in errs), errs)


class Playbook(unittest.TestCase):
    def test_new_region_step_is_written_down(self):
        with open(os.path.join(ROOT, "README.md"), encoding="utf-8") as fh:
            readme = fh.read()
        with open(os.path.join(ROOT, "scripts", "build_region.py"), encoding="utf-8") as fh:
            builder = fh.read()
        self.assertIn("## New region", readme)
        self.assertIn("scripts/build_golf.py", readme)
        self.assertIn("research/golf_policies.json", readme)
        self.assertIn("scripts/build_golf.py", builder)
        section = readme.split("## New region", 1)[1].split("\n## ", 1)[0]
        self.assertNotIn("\u2014", section)


if __name__ == "__main__":
    unittest.main()
