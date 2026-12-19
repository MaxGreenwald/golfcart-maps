"""Regions added around Evolution dealers (Max, Dec 16 2026, t719u). research/evolution_regions_setup.py.
Safety (Max t562u): LSVs follow the state LSV statute; plain golf carts are opened only where the statute itself allows them
(CA CVC 21716, SC 56-2-90) and stay red where a town ordinance is needed and not drawn (NC, AZ, AL, GA).
Texas (Max t743u, Dec 16 2026, "texas yes"): plain golf carts use the same roads as LSVs in every Texas region.
guard-change: the Texas checks below now require the statewide same-roads rule instead of plain carts red (Max t743u)."""
import glob, json, os, subprocess, sys, unittest
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "research"))
import evolution_regions_setup as S
import evolution_regions_batch4 as B4
def J(p): return json.load(open(os.path.join(ROOT, p), encoding="utf-8"))
IDS = [r[0] for r in S.NEW]
NEEDS_LOCAL_ACT = ("NC", "AZ", "AL", "GA")
# Batch 3 (t730u): every region keeps plain golf carts red; LSVs at the state statute cap (IL 30, PA and NJ 25, Kansas planned at 35).
LSV_CAP = {"IL": 30, "PA": 25, "NJ": 25}

class EvolutionRegions(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.R = {r["id"]: r for r in J("public/data/regions.json")}
        cls.rules = J("public/data/rules.json")
        a = J("research/access_sources.json"); cls.ACC = {**a.get("state_law", {}), **a["regions"]}

    def test_all_present_with_data(self):
        for rid in IDS:
            self.assertIn(rid, self.R, rid)
            self.assertTrue(os.path.exists(os.path.join(ROOT, f"public/data/{rid}/index.json")), rid)
            self.assertTrue(glob.glob(os.path.join(ROOT, f"public/data/{rid}/tiles/*.json")), rid)

    def test_dealer_pins_inside_their_box(self):
        for r in S.NEW:
            b = self.R[r[0]]["bbox"]
            for la, lo in r[5]:
                self.assertTrue(b[0] <= la <= b[2] and b[1] <= lo <= b[3], r[0])

    def test_no_box_overlaps_another_region(self):
        regs = list(self.R.values())
        for rid in IDS:
            b = self.R[rid]["bbox"]
            for o in regs:
                if o["id"] != rid: self.assertFalse(S.overlap(b, o["bbox"]), (rid, o["id"]))

    def merged(self, rid, veh):
        r = self.R[rid]
        return {**self.rules[r["state"]][veh], **{k: v for k, v in (r.get("rule") or {}).items() if k not in ("golf_cart", "lsv")}, **(r.get("rule") or {}).get(veh, {})}

    def test_plain_golf_carts_red_where_a_local_act_is_needed(self):
        for rid in IDS:
            st = self.R[rid]["state"]
            gc = self.merged(rid, "golf_cart")
            if st in NEEDS_LOCAL_ACT or rid == "yorksc" or rid in S.BATCH3:
                self.assertTrue(gc.get("not_street_legal") or gc.get("designated_only"), rid)
            if st == "FL": self.assertTrue(gc.get("designated_only"), rid)
            if st == "DE": self.assertTrue(gc.get("not_street_legal"), rid)
            if st == "TX":   # Max t743u: no Texas opt-out, golf carts on the LSV roads (35 mph or less)
                self.assertNotIn("rule", self.R[rid], rid)
                self.assertFalse(gc.get("not_street_legal") or gc.get("designated_only"), rid)
                self.assertEqual(gc.get("max_posted"), self.merged(rid, "lsv").get("max_posted"), rid)
            if rid in S.BATCH4 and (st == "WY" or rid in B4.OPEN_IDS):
                self.assertFalse(gc.get("not_street_legal") or gc.get("designated_only"), rid)
            elif rid in S.BATCH4:
                self.assertTrue(gc.get("not_street_legal"), rid)

    def expected_lsv_cap(self, rid):
        if rid in S.BATCH3: return LSV_CAP.get(self.R[rid]["state"], 35)
        if rid not in S.BATCH4: return 35
        if rid in B4.OPEN_IDS: return B4.OPEN_MS[rid][0]
        return {"MT": 25, "WY": B4.WY_CAP, "TN": 45}.get(self.R[rid]["state"], 0)

    def test_texas_golf_cart_mode_uses_the_lsv_map_and_other_states_do_not(self):
        node = ("const R=require(process.argv[1]);const rules=require(process.argv[2]);const regs=require(process.argv[3]);"
                "const ids=JSON.parse(process.argv[4]);const out={};for(const r of regs)if(ids.includes(r.id)){const g=R.modeRule(rules,r,'golf_cart'),l=R.modeRule(rules,r,'lsv');out[r.id]=[R.sameRule(r,rules),!!g.not_street_legal||!!g.designated_only,l.max_posted]}console.log(JSON.stringify(out))")
        p = subprocess.run(["node", "-e", node, os.path.join(ROOT, "public/roadrule.js"), os.path.join(ROOT, "public/data/rules.json"),
                            os.path.join(ROOT, "public/data/regions.json"), json.dumps(IDS)], capture_output=True, text=True)
        self.assertEqual(p.returncode, 0, p.stderr)
        out = json.loads(p.stdout)
        for rid in IDS:
            same, red, lsv_cap = out[rid]
            st = self.R[rid]["state"]
            self.assertEqual(same, st == "TX" or st == "WY", rid)   # Max t743u: Texas yes. Wyoming has no separate LSV rule.
            self.assertEqual(lsv_cap, self.expected_lsv_cap(rid), rid)
            if rid in S.BATCH4 and (st == "WY" or rid in B4.OPEN_IDS): self.assertFalse(red, rid)
            elif st in NEEDS_LOCAL_ACT or rid in S.BATCH3 or rid in S.BATCH4: self.assertTrue(red, rid)
            if st == "TX": self.assertFalse(red, rid)

    def test_citations_enforcement_and_access(self):
        for rid in IDS:
            cfg = J(f"research/regions/{rid}.json")
            for o in cfg.get("bans", []):
                self.assertTrue(o["url"].startswith("https://") and o["label"], rid)
            enf = cfg["enforcement"]
            self.assertIn(enf["result"], ("bans_applied", "none_found"), rid)
            self.assertTrue(enf["sources"] and all(s["url"].startswith("https://") for s in enf["sources"]), rid)
            self.assertIn(rid, self.ACC, rid)
            rule = self.R[rid].get("rule") or {}
            for v in ("golf_cart", "lsv"):
                if v in rule: self.assertTrue(rule[v]["url"].startswith("https://") and rule[v]["cite"], (rid, v))

    def test_town_ordinance_bans_applied(self):
        self.assertIn("Lohmans Spur", J("research/regions/lakeway.json")["bans"][0]["names"])
        self.assertIn("Katy Mills Circle", J("research/regions/katy.json")["bans"][0]["names"])

    def test_batch3_states_have_their_own_rules(self):
        # roadrule.js falls back to California when a state has no entry; California opens 25 mph streets to plain golf carts.
        for rid in S.BATCH3:
            st = self.R[rid]["state"]
            self.assertIn(st, self.rules, rid)
            if st != "OH":   # Ohio's state entry predates batch 3 (local cart ordinances in Put-in-Bay, Kelleys, Celina); new Ohio regions set red below
                self.assertTrue(self.rules[st]["golf_cart"].get("not_street_legal") or self.rules[st]["golf_cart"].get("designated_only"), st)
            self.assertTrue(self.R[rid]["rule"]["golf_cart"]["not_street_legal"], rid)
        for st in ("WA",):
            for rid in [r for r in S.BATCH3 if self.R[r]["state"] == st]:
                self.assertTrue(J(f"research/regions/{rid}.json")["bans"], rid)

    def test_texas_town_guides_say_golf_carts_use_the_lsv_roads(self):
        """Max t743u (Dec 16 2026, "texas yes"): Texas guides must match the map, where plain golf carts use the LSV roads."""
        stale = ("red here for now", "cart streets yet", "not on this map yet", "not drawn on this map yet")
        checked = 0
        for f in sorted(glob.glob(os.path.join(ROOT, "content/towns/*/*.json"))):
            d = json.load(open(f, encoding="utf-8"))
            if d.get("state") != "TX": continue
            checked += 1
            txt = json.dumps(d).lower()
            for s in stale: self.assertNotIn(s, txt, f"{f}: {s}")
            self.assertNotEqual(d["golf_cart"].get("allowed"), "limited", f)
        self.assertGreaterEqual(checked, 52)

    def test_batch4_opens_only_sourced_roads(self):
        """Dec 17 2026: a road is open only from the statute or a town rule that was read. The rest stay closed."""
        for rid in S.BATCH4:
            st = self.R[rid]["state"]
            lsv, gc = self.merged(rid, "lsv"), self.merged(rid, "golf_cart")
            self.assertEqual(lsv.get("max_posted") or 0, self.expected_lsv_cap(rid), rid)
            if st == "TN":
                self.assertTrue(lsv.get("designated_only"), rid)
                self.assertEqual(lsv.get("public_band"), B4.TN_BAND, rid)
                self.assertTrue(J(f"research/regions/{rid}.json").get("designate_refs"), rid)
            if st in ("AL", "AR") or rid in B4.CLOSED_MS:
                self.assertTrue(lsv.get("not_street_legal") and gc.get("not_street_legal"), rid)
            if st == "WY":
                # Same roads live on the Wyoming state rule. The region flag stays Galveston-only.
                self.assertTrue(lsv.get("no_posted_cap") and self.rules["WY"].get("carts_same_as_lsv"), rid)
                self.assertFalse((self.R[rid].get("rule") or {}).get("carts_same_as_lsv"), rid)
                self.assertTrue(J(f"research/regions/{rid}.json")["bans"], rid)
            if st == "MT":
                self.assertEqual(lsv.get("max_posted"), 25, rid)
                self.assertIn("restricted", lsv.get("note", "").lower(), rid)
                self.assertTrue(gc.get("not_street_legal"), rid)

    def test_fairhope_north_dealer_is_inside_the_box(self):
        b = self.R["fairhope"]["bbox"]
        la, lo = S.FAIRHOPE_DEALER
        self.assertTrue(b[0] <= la <= b[2] and b[1] <= lo <= b[3])
        self.assertGreater(b[2], 30.56)
        self.assertTrue(self.R["fairhope"]["rule"]["golf_cart"]["not_street_legal"])

    def test_town_pages(self):
        for r in S.NEW:
            slug = self.R[r[0]]["slug"]
            files = glob.glob(os.path.join(ROOT, f"content/towns/{slug}/*.json"))
            self.assertEqual(len(files), len(r[4]), r[0])
            for f in files:
                d = json.load(open(f, encoding="utf-8"))
                self.assertTrue(all(x["source_url"].startswith("https://") for x in d["rules"]), f)
                txt = json.dumps(d)
                self.assertNotIn("\u2014", txt, f); self.assertNotIn("verified", txt.lower(), f); self.assertNotIn("beta", txt.lower(), f)

if __name__ == "__main__":
    unittest.main()
