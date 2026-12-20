"""Greenwich and the next 10 (Oct 28 2026): boxes do not overlap a live region, every rule is cited
over https, the access check is recorded, key bans are on the drawn roads, the beta flag follows v3,
and town pages cite a source. Sarasota is not a region: it sits inside live siesta. Cocoa Beach replaces it."""
import json, os, glob, re, unittest
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
def J(p): return json.load(open(os.path.join(ROOT, p)))
IDS = ["greenwich", "tyrone", "fayetteville", "senoia", "conyers", "augusta", "euharlee", "stmarys", "lowerkeys", "cocoabeach", "venice"]
# (region, road-name regex, flag) that must be applied on drawn segments; flag 1 = full ban (99 mph), 4 = golf-cart-only ban
KEY_BANS = [("greenwich", r"^I 95$", 1),
            ("fayetteville", r"^Glynn Street", 4),
            ("senoia", r"^Wells Street$", 4),
            ("conyers", r"^Purple Heart Highway$", 1),
            ("augusta", r"^Walton Way$", 4),
            ("euharlee", r"^Euharlee Road", 4),
            ("stmarys", r"^Winding Road$", 4),
            ("stmarys", r"^Osborne Road$", 4),
            ("cocoabeach", r"Atlantic Avenue$", 4)]
SEGS = {}
def segs(rid):
    if rid not in SEGS:
        N = J(f"public/data/{rid}/index.json")["names"]
        SEGS[rid] = [(N[s[0]], s) for f in glob.glob(os.path.join(ROOT, f"public/data/{rid}/tiles/*.json")) for s in json.load(open(f))]
    return SEGS[rid]
def overlap(a, b):
    return a[0] < b[2] and b[0] < a[2] and a[1] < b[3] and b[1] < a[3]

class Regions11(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.R = {r["id"]: r for r in J("public/data/regions.json")}
        cls.ST = J("research/beta_status.json")["regions"]
        a = J("research/access_sources.json")
        cls.ACC = {**a.get("state_law", {}), **a["regions"]}
    def test_eleven_and_no_sarasota_duplicate(self):
        for rid in IDS: self.assertIn(rid, self.R, rid)
        self.assertNotIn("sarasota", self.R)
        self.assertIn("CT", J("public/data/rules.json"))
        ct = J("public/data/rules.json")["CT"]
        self.assertEqual(ct["lsv"]["max_posted"], 25)
        self.assertTrue(ct["golf_cart"]["not_street_legal"])
        self.assertIn("14-289m", ct["lsv"]["cite"])
        self.assertIn("14-300g", ct["golf_cart"]["cite"])
    def test_bboxes_do_not_overlap(self):
        live = list(self.R.values())
        for a in live:
            if a["id"] not in IDS: continue
            for b in live:
                if a["id"] == b["id"]: continue
                self.assertFalse(overlap(a["bbox"], b["bbox"]), (a["id"], b["id"], a["bbox"], b["bbox"]))
        # the keys strip named in the request is already siesta; lowerkeys stays north of keywest
        self.assertGreaterEqual(self.R["lowerkeys"]["bbox"][0], self.R["keywest"]["bbox"][2])
        self.assertGreaterEqual(self.R["tyrone"]["bbox"][0], self.R["ptc"]["bbox"][2])
        self.assertGreaterEqual(self.R["fayetteville"]["bbox"][1], self.R["ptc"]["bbox"][3])
        self.assertLessEqual(self.R["senoia"]["bbox"][2], self.R["ptc"]["bbox"][0])
        self.assertLessEqual(self.R["venice"]["bbox"][2], self.R["siesta"]["bbox"][0])
        self.assertGreaterEqual(self.R["stmarys"]["bbox"][0], self.R["amelia"]["bbox"][2])
    def test_all_built(self):
        for rid in IDS:
            self.assertGreater(len(segs(rid)), 80, rid)
    def test_beta_flag_follows_v3(self):
        for rid in IDS:
            self.assertEqual(bool(self.R[rid].get("beta")), not self.ST[rid]["passes"], rid)
    def test_every_rule_cited_https(self):
        for rid in IDS:
            cfg = J(f"research/regions/{rid}.json")
            for o in cfg.get("speed_names", []) + cfg.get("bans", []) + cfg.get("cart_only_bans", []) + cfg.get("designated_names", []):
                self.assertTrue(o["url"].startswith("https://"), (rid, o)); self.assertTrue(o.get("label"), (rid, o))
            self.assertTrue(cfg["enforcement"]["sources"], rid)
            self.assertIn(cfg["enforcement"]["result"], ("bans_applied", "none_found", "bans_pending"), rid)
            self.assertTrue(all(s["url"].startswith("https://") for s in cfg["enforcement"]["sources"]), rid)
    def test_access_check_recorded(self):
        for rid in IDS:
            self.assertIn(rid, self.ACC, rid)
            self.assertTrue(self.ST[rid]["access_check"], rid)
    def test_key_bans_applied(self):
        for rid, pat, flag in KEY_BANS:
            hit = [s for nm, s in segs(rid) if re.search(pat, nm) and len(s) > 9 and s[9] == flag]
            self.assertTrue(hit, (rid, pat, flag))
            if flag == 1: self.assertTrue(all(s[2] == 99 for s in hit), (rid, pat))
    def test_undesignated_lists_stay_designated_only(self):
        # street lists we could not digitize must not fall through to "every slow street is a cart street"
        for rid in ("tyrone", "fayetteville", "conyers", "augusta", "cocoabeach"):
            self.assertTrue(self.R[rid]["rule"]["golf_cart"].get("designated_only"), rid)
        for rid in ("senoia", "euharlee", "stmarys"):
            self.assertFalse(self.R[rid]["rule"]["golf_cart"].get("designated_only"), rid)
    def test_town_pages(self):
        for rid in IDS:
            slug = self.R[rid]["slug"]; towns = glob.glob(os.path.join(ROOT, f"content/towns/{slug}/*.json"))
            self.assertTrue(towns, rid)
            for t in towns:
                d = json.load(open(t)); self.assertTrue(d["rules"], t)
                self.assertTrue(all(x["source_url"].startswith("https://") for x in d["rules"]), t)
                blob = json.dumps(d)
                self.assertNotRegex(blob, r"(?i)\bbeta\b|verified|\u2014")
    def test_greenwich_lsv_cap_is_25_not_35(self):
        self.assertEqual(self.R["greenwich"]["state"], "CT")
        self.assertNotIn("rule", self.R["greenwich"])  # state profile is the cap; no looser region override
    def test_euharlee_pd_speeds_and_citations(self):
        # Lt. Chris Flowers, Euharlee PD, Dec 19 2026: three city stretches posted 35 mph.
        stretches = [
            (r"^Cliff Nelson Road$", [34.1510, -84.95910, 34.1550, -84.94490], 7),
            (r"^Euharlee Five Forks Road( Southwest)?$", [34.1435, -84.95380, 34.1460, -84.93300], 8),
            (r"^McCormick Road$", [34.1480, -84.90500, 34.15660, -84.90100], 3),
        ]
        cfg = J("research/regions/euharlee.json")
        self.assertEqual(len(cfg["segment_speeds"]), 3)
        for o, (pat, bb, n) in zip(cfg["segment_speeds"], stretches):
            self.assertEqual(o["names"], pat)
            self.assertEqual(o["bbox"], bb)
            self.assertEqual(o["mph"], 35)
            self.assertIn("Lt. Chris Flowers, Dec 19, 2026", o["label"])
        ix = J("public/data/euharlee/index.json")
        total = 0
        for pat, bb, n in stretches:
            # Count the PD 35 mph source-v segments. Tile midpoints can sit a few metres off the OSM midpoint the builder used.
            hit = [s for nm, s in segs("euharlee") if re.search(pat, nm) and s[2] == 35 and s[3] == "v"]
            self.assertEqual(len(hit), n, (pat, [(s[2], s[3]) for s in hit]))
            total += len(hit)
        self.assertEqual(total, 18)
        self.assertEqual(ix["meta"]["stats"].get("segment_speeds"), 18)
        euh_road = [s for nm, s in segs("euharlee") if re.search(r"^Euharlee Road", nm)]
        self.assertTrue(euh_road)
        self.assertTrue(all(len(s) > 9 and s[9] == 4 for s in euh_road))
        live = [
            json.dumps(J("research/regions/euharlee.json")),
            json.dumps(next(r for r in J("public/data/regions.json") if r["id"] == "euharlee")),
            json.dumps(J("content/region_resources.json")["euharlee"]),
            json.dumps(J("content/towns/euharlee/euharlee.json")),
            json.dumps(J("research/access_sources.json")["regions"]["euharlee"]),
            json.dumps(ix),
        ]
        blob = "\n".join(live)
        self.assertNotIn("Ordinance-2025-03-Golf-Cart-Amended-5-6-2025-1.pdf", blob)
        self.assertNotIn("GA 113", blob)
        self.assertIn("https://library.municode.com/ga/euharlee/codes/code_of_ordinances?nodeId=PTIICOOR_CH22TRVE", blob)
if __name__ == "__main__": unittest.main()
