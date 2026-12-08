"""Grand Strand (Max, card t775s4145, Dec 8 2026): golf-cart-only bans in myrtle and pawleys from the audit
(/workspace/gcm/engineer/grand_strand_audit_2026-12-08.md) and the grandstrand area region merged from both."""
import glob, json, os, subprocess, sys, tempfile, unittest
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
D = os.path.join(ROOT, "public", "data")
sys.path.insert(0, os.path.join(ROOT, "scripts"))


def load(rid):
    ix = json.load(open(os.path.join(D, rid, "index.json")))
    segs = [s for f in sorted(glob.glob(os.path.join(D, rid, "tiles", "*.json"))) for s in json.load(open(f))]
    return ix, segs


def mid(s): return s[7][len(s[7]) // 2]
def flag(s): return s[9] if len(s) > 9 else None
# roadrule.cls: flag 1 bans everyone only on primary-class roads; on smaller roads it bans nobody
def blocked_all(s): return flag(s) == 1 and s[1].startswith(("motorway", "trunk", "primary"))


class CartOnlyBans(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.R = {rid: load(rid) for rid in ("myrtle", "pawleys", "grandstrand")}

    def segs(self, rid, name, s_, w_, n_, e_):
        ix, segs = self.R[rid]
        return [s for s in segs if ix["names"][s[0]] == name and s_ <= mid(s)[1] <= n_ and w_ <= mid(s)[0] <= e_]

    def banned_for_carts(self, rid, name, box, open_for_lsv=True):
        ss = self.segs(rid, name, *box)
        self.assertTrue(ss, f"{rid}: no {name} in {box}")
        ix = self.R[rid][0]
        for s in ss:
            if s[3] == "c" or flag(s) == 3 or blocked_all(s): continue
            self.assertEqual(flag(s), 4, f"{rid}: {name} at {mid(s)} not golf-cart banned")
            self.assertTrue(ix["sources"][s[10]][0].startswith("https://"))
        if open_for_lsv:   # flag 4 leaves LSVs on roads posted 35 or less
            self.assertTrue(any(flag(s) == 4 and s[2] is not None and s[2] <= 35 for s in ss))
        return ss

    def test_nmb_ocean_blvd_27th_sea_mountain(self):
        for rid in ("myrtle", "grandstrand"):
            self.banned_for_carts(rid, "South Ocean Boulevard", (33.803, -78.71, 33.8188, -78.672))
            self.banned_for_carts(rid, "North Ocean Boulevard", (33.8188, -78.672, 33.83, -78.64))
            self.banned_for_carts(rid, "27th Avenue South", (33.802, -78.716, 33.8076, -78.71))
            self.banned_for_carts(rid, "Sea Mountain Highway", (33.842, -78.66, 33.85, -78.645))

    def test_ocean_blvd_south_of_27th_and_27th_west_of_us17_stay_open(self):
        ix, _ = self.R["myrtle"]
        for name, box in (("South Ocean Boulevard", (33.79, -78.74, 33.8015, -78.715)), ("27th Avenue South", (33.808, -78.72, 33.813, -78.7155))):
            ss = self.segs("myrtle", name, *box)
            self.assertTrue(ss)
            self.assertFalse(any(flag(s) == 4 for s in ss), name)

    def test_conway_cultra_mill_pond_inside_city_limits(self):
        import apply_cart_only_bans as A
        ring = A.ring_of("conway_sc.json")
        for name in ("Cultra Road", "Mill Pond Road", "El Bethel Road"):
            ss = self.segs("myrtle", name, 33.75, -79.2, 33.95, -78.95)
            inside = [s for s in ss if A.in_poly(mid(s)[0], mid(s)[1], ring) and flag(s) not in (1, 3)]
            outside = [s for s in ss if not A.in_poly(mid(s)[0], mid(s)[1], ring)]
            self.assertTrue(inside, name)
            self.assertTrue(all(flag(s) == 4 for s in inside), name)
            self.assertFalse(any(flag(s) == 4 for s in outside), name + ": Horry County outside Conway keeps the state rule")

    def test_murrells_inlet_us17_business_marshwalk(self):
        for rid in ("pawleys", "grandstrand"):
            ss = self.banned_for_carts(rid, "US 17 Business", (33.50, -79.08, 33.549, -79.02))
            self.assertTrue(any(s[2] == 35 and flag(s) == 4 for s in ss), "the posted-35 MarshWalk stretch")

    def test_little_river_sc57_sc90(self):
        self.banned_for_carts("myrtle", "Highway 57", (33.84, -78.72, 33.92, -78.55))

    def test_rerun_changes_nothing(self):
        import apply_cart_only_bans as A
        for rid in ("myrtle", "pawleys"):
            self.assertEqual(sum(r["segs"] for r in A.apply(rid, dry=True)), 0, rid)

    def test_configs_cite_sources(self):
        for rid in ("myrtle", "pawleys", "grandstrand"):
            cfg = json.load(open(os.path.join(ROOT, "research", "regions", rid + ".json")))
            self.assertTrue(cfg.get("cart_only_bans"))
            for b in cfg["cart_only_bans"]:
                self.assertTrue(b["url"].startswith("https://") and b["label"], b)
                if "poly" in b: self.assertTrue(os.path.exists(os.path.join(ROOT, "research", "city_limits", b["poly"])))


class GrandStrandRegion(unittest.TestCase):
    def test_region_entry(self):
        R = {r["id"]: r for r in json.load(open(os.path.join(D, "regions.json")))}
        g = R["grandstrand"]
        self.assertEqual(g["short"], "Grand Strand")
        self.assertIn("Grand Strand", g["name"])
        self.assertFalse(g.get("hidden"))
        S, W, N, E = g["bbox"]
        for la, lo in ((33.87, -78.64), (33.82, -78.68), (33.70, -78.87), (33.605, -78.97), (33.58, -79.0), (33.53, -79.06), (33.43, -79.13)):
            self.assertTrue(S <= la <= N and W <= lo <= E, (la, lo))   # Little River, NMB, Myrtle Beach, Surfside, Garden City, Murrells Inlet, Pawleys
        self.assertIn("Surfside Beach (SC)", g["cover"]); self.assertIn("Surfside Beach (SC)", R["myrtle"]["cover"])
        self.assertTrue(S <= g["center"][0] <= N and W <= g["center"][1] <= E)

    def test_merged_tiles_are_current(self):
        with tempfile.TemporaryDirectory() as t:
            subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "merge_regions.py"), "grandstrand", "myrtle", "pawleys"],
                           check=True, capture_output=True, env={**os.environ, "GCM_OUT_DIR": t})
            for f in ["index.json", "pois.json"] + ["tiles/" + os.path.basename(x) for x in glob.glob(os.path.join(t, "tiles", "*.json"))]:
                self.assertEqual(open(os.path.join(t, f)).read(), open(os.path.join(D, "grandstrand", f)).read(), f + " stale: rerun scripts/merge_regions.py grandstrand myrtle pawleys")
            self.assertEqual(len(os.listdir(os.path.join(t, "tiles"))), len(os.listdir(os.path.join(D, "grandstrand", "tiles"))))

    def test_routes_cross_the_old_region_line(self):
        ix, segs = load("grandstrand")
        adj = {}
        for s in segs:
            adj.setdefault(s[5], set()).add(s[6]); adj.setdefault(s[6], set()).add(s[5])
        def comp(n):
            seen, st = {n}, [n]
            while st:
                for m in adj[st.pop()]:
                    if m not in seen: seen.add(m); st.append(m)
            return seen
        north = next(s[5] for s in segs if ix["names"][s[0]] == "Wachesaw Road" and mid(s)[1] > 33.552)
        south = next(s[5] for s in segs if ix["names"][s[0]] == "Wesley Road")
        self.assertIn(south, comp(north))


if __name__ == "__main__":
    unittest.main()
