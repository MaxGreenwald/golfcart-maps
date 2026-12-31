"""Guessed-roads rules (scripts/guessed_roads.py, run by scripts/validate_data.py in web-ci).

Each test plants a bad road in a tiny throwaway region and runs the real validator on it (V.main), so a rule that stops
firing fails here. Rules: (a) tertiary/unclassified legal only on the assumed 25, (b) known 35+ and assumed 25 on one road,
(c) a banned or 'missing'-list road that still renders legal, (d) assumed share of road length. Run: python3 -m unittest discover -s tests"""
import contextlib, io, json, os, sys, tempfile, unittest

HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, "..", "scripts"))
import check_enforcement as CE
import guessed_roads as GR
import validate_data as V

NAMES = ["", "Clean Street", "Mixed Road", "Planted Road", "Banned Road", "Cart Road"]
REC = {"checked": "2026-10-01", "result": "none_found", "sources": [{"label": "x", "url": "https://example.com"}], "note": "n"}


def seg(name, hw, mph, code, a, b, lat, flag=None):
    """One ~0.2 mile piece along a parallel of latitude `lat`, from node a to node b (a, b consecutive so pieces connect)."""
    x0 = -117.0 + a * 0.003
    s = [name, hw, mph, code, 0, a, b, [[x0, lat], [x0 + 0.003, lat]], -1]
    return s + [flag] if flag is not None else s[:8]


def base_segs():
    return [seg(1, "residential", 25, "i", 1, 2, 32.00), seg(1, "residential", 25, "t", 2, 3, 32.00),
            seg(2, "secondary", 30, "t", 10, 11, 32.01), seg(2, "tertiary", 25, "i", 11, 12, 32.01)]   # Mixed Road: known 30 only, not 35+


class Tree:
    """A throwaway repo root with one region 't'. Patches the validator's paths to it."""
    def __init__(self, segs, cfg=None, record=REC, allow=None, names=NAMES):
        self.tmp = tempfile.TemporaryDirectory(); r = self.tmp.name
        for d in ("public/data/t/tiles", "research/regions", "research/city_limits"): os.makedirs(os.path.join(r, d))
        json.dump([{"id": "t", "name": "T"}], open(os.path.join(r, "public/data/regions.json"), "w"))
        json.dump({"names": names, "sources": [], "meta": {}}, open(os.path.join(r, "public/data/t/index.json"), "w"))
        json.dump(segs, open(os.path.join(r, "public/data/t/tiles/a.json"), "w"))
        json.dump({**(cfg or {}), "enforcement": record}, open(os.path.join(r, "research/regions/t.json"), "w"))
        json.dump({}, open(os.path.join(r, "research/golf_policies.json"), "w"))
        json.dump({"source": "OpenStreetMap", "generated": "2026-10-01", "courses": []}, open(os.path.join(r, "public/data/t/golf.json"), "w"))
        if allow is not None: json.dump(allow, open(os.path.join(r, "research/guessed_roads_allowlist.json"), "w"))
        self.root = r
        self.saved = (V.ROOT, V.BASE, V.ALLOW, GR.ROOT, GR.BASE, GR.ALLOW, CE.ROOT)
        V.ROOT = GR.ROOT = CE.ROOT = r
        V.BASE = os.path.join(r, "research/validation_baseline.json"); V.ALLOW = os.path.join(r, "research/red_island_allowlist.json")
        GR.BASE = os.path.join(r, "research/guessed_roads_baseline.json"); GR.ALLOW = os.path.join(r, "research/guessed_roads_allowlist.json")
    def close(self):
        V.ROOT, V.BASE, V.ALLOW, GR.ROOT, GR.BASE, GR.ALLOW, CE.ROOT = self.saved; self.tmp.cleanup()
    def write_segs(self, segs): json.dump(segs, open(os.path.join(self.root, "public/data/t/tiles/a.json"), "w"))
    def run(self, *argv):
        out = io.StringIO()
        with contextlib.redirect_stdout(out): code = V.main(list(argv))
        return code, out.getvalue()
    def baseline(self): self.run("t", "--update-guess-baseline")
    def guessed(self, *argv):
        code, out = self.run("t", *argv)
        return code, [l for l in out.splitlines() if "guessed" in l.lower() and (l.startswith("FAIL") or l.startswith("NOTE"))]


class Rules(unittest.TestCase):
    def tree(self, *a, **k):
        t = Tree(*a, **k); self.addCleanup(t.close); return t

    def test_clean_region_passes(self):
        t = self.tree(base_segs()); t.baseline(); code, lines = t.guessed(); self.assertEqual((code, lines), (0, []))

    # (a) tertiary / unclassified legal only on the assumed 25
    def test_a_new_assumed_tertiary_road_fails(self):
        t = self.tree(base_segs()); t.baseline()
        t.write_segs(base_segs() + [seg(3, "tertiary", 25, "i", 20, 21, 32.02)])
        code, lines = t.guessed(); self.assertEqual(code, 1)
        self.assertTrue(any("(a)" in l and "roads 2 > baseline 1" in l for l in lines), lines)
    def test_a_unclassified_counts_and_miles_alone_fail(self):
        t = self.tree(base_segs()); t.baseline()
        t.write_segs(base_segs() + [seg(2, "unclassified", 25, "i", 12, 13, 32.01)])   # same road name: count stays, miles go up
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(a)" in l and "miles" in l for l in lines), lines)
    def test_a_a_checked_speed_is_not_a_guess(self):
        t = self.tree(base_segs()); t.baseline()
        t.write_segs(base_segs() + [seg(3, "tertiary", 25, "t", 20, 21, 32.02)])   # tagged 25 is evidence
        self.assertFalse([l for l in t.guessed()[1] if l.startswith('FAIL')])   # share drops: only a NOTE

    # (d) assumed share
    def test_d_assumed_share_up_fails(self):
        t = self.tree(base_segs()); t.baseline()
        t.write_segs(base_segs() + [seg(3, "residential", 25, "i", 20, 21, 32.02)])   # residential: (a) does not see it, (d) does
        code, lines = t.guessed(); self.assertEqual(code, 1)
        self.assertTrue(any("(d)" in l for l in lines) and not any("(a)" in l for l in lines), lines)

    # ratchet direction
    def test_drop_is_a_note_not_a_failure_unless_strict(self):
        t = self.tree(base_segs() + [seg(3, "tertiary", 25, "i", 20, 21, 32.02)]); t.baseline()
        t.write_segs(base_segs())
        code, lines = t.guessed(); self.assertEqual(code, 0); self.assertTrue(any(l.startswith("NOTE") and "lower the baseline" in l for l in lines), lines)
        code, lines = t.guessed("--strict-ratchet"); self.assertEqual(code, 1)

    # (b) known 35+ on one stretch, assumed 25 on another
    def mixed(self, known=45):   # Mixed Road already has a connected assumed-25 piece (11-12); add a known piece next to it (12-13)
        return base_segs() + [seg(2, "secondary", known, "t", 12, 13, 32.01)]
    def test_b_mixed_speed_road_fails_until_listed_with_a_reason(self):
        t = self.tree(self.mixed()); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(b) NEW mixed-speed road 'Mixed Road'" in l for l in lines), lines)
        t.run("t", "--allowlist-guessed"); self.assertEqual(t.guessed(), (0, []))   # seeded as unreviewed
        al = json.load(open(GR.ALLOW)); self.assertEqual(al["mixed_speed"][0]["status"], "unreviewed")
        al["mixed_speed"][0]["status"] = "real"; al["mixed_speed"][0]["reason"] = ""; json.dump(al, open(GR.ALLOW, "w"))
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("needs a reason" in l for l in lines), lines)
        al["mixed_speed"][0]["reason"] = "posted 25 on the Mixed Road bridge (cite)"; json.dump(al, open(GR.ALLOW, "w")); self.assertEqual(t.guessed(), (0, []))
    def test_b_listed_road_cannot_grow_its_assumed_stretch(self):
        t = self.tree(self.mixed()); t.baseline(); t.run("t", "--allowlist-guessed")
        t.write_segs(self.mixed() + [seg(2, "residential", 25, "i", 13, 14, 32.01), seg(2, "residential", 25, "i", 14, 15, 32.01)]); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(b)" in l and "grew" in l for l in lines), lines)
    def test_b_known_35_counts_30_does_not_and_other_town_same_name_does_not(self):
        t = self.tree(self.mixed(known=35)); t.baseline(); self.assertTrue(any("(b)" in l for l in t.guessed()[1]))
        t.write_segs(self.mixed(known=30)); t.baseline(); self.assertEqual(t.guessed(), (0, []))
        t.write_segs(self.mixed(known=30) + [seg(2, "secondary", 45, "t", 40, 41, 32.07)])   # 45 on a piece not connected to the assumed one (another town's Mixed Road)
        t.baseline(); self.assertEqual(t.guessed(), (0, []))
    def test_b_a_ban_is_not_a_known_speed(self):
        t = self.tree(base_segs() + [seg(2, "secondary", 99, "v", 12, 13, 32.01)]); t.baseline(); self.assertEqual(t.guessed(), (0, []))

    # (c) bans that still render legal
    BANS = {"bans": [{"names": "^Banned Road$", "url": "https://example.com", "label": "Town ordinance"}]}
    def test_c_banned_road_that_renders_legal_fails(self):
        t = self.tree(base_segs() + [seg(4, "residential", 25, "i", 20, 21, 32.02)], cfg=self.BANS); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(c) bans entry still renders 'Banned Road' legal" in l for l in lines), lines)
    def test_c_banned_road_that_renders_red_passes(self):
        t = self.tree(base_segs() + [seg(4, "residential", 99, "v", 20, 21, 32.02, flag=1)], cfg=self.BANS); t.baseline(); self.assertEqual(t.guessed(), (0, []))
    def test_c_ban_hit_allowlist_and_cap(self):
        t = self.tree(base_segs() + [seg(4, "residential", 25, "i", 20, 21, 32.02)], cfg=self.BANS); t.baseline(); t.run("t", "--allowlist-guessed")
        self.assertEqual(t.guessed(), (0, [])); self.assertEqual(json.load(open(GR.ALLOW))["enforcement_hits"][0]["road"], "Banned Road")
        t.write_segs(base_segs() + [seg(4, "residential", 25, "i", 20, 21, 32.02), seg(4, "residential", 25, "i", 21, 22, 32.02)]); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(c)" in l and "grew" in l for l in lines), lines)
    def test_c_cart_only_ban_needs_a_ban_flag_unless_the_road_is_not_legal_for_carts_anyway(self):
        cfg = {"cart_only_bans": [{"names": "^Cart Road$", "bbox": [31.9, -117.1, 32.1, -116.9], "url": "https://example.com", "label": "Town: no carts"}]}
        t = self.tree(base_segs() + [seg(5, "residential", 25, "i", 20, 21, 32.02)], cfg=cfg); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("cart_only_bans entry still renders 'Cart Road' legal" in l for l in lines), lines)
        t.write_segs(base_segs() + [seg(5, "residential", 25, "i", 20, 21, 32.02, flag=4)]); t.baseline(); self.assertEqual(t.guessed(), (0, []))
        t.write_segs(base_segs() + [seg(5, "secondary", 40, "t", 20, 21, 32.02)]); t.baseline(); self.assertEqual(t.guessed(), (0, []))   # red for carts anyway

    # (c) enforcement record "missing" lines
    MISSING = {**REC, "result": "bans_pending", "missing": ["Banned Road: city bans LSVs; we show 0.2 mi as OK."]}
    GAP = {"region": "t", "missing": "Banned Road: city bans LSVs", "road": "^Banned Road$", "vehicle": "lsv", "max_mi": 0.18, "status": "real", "reason": "ordinance 5; not applied yet"}
    def gap_tree(self, gap=None, segs=None):
        allow = {"mixed_speed": [], "enforcement_hits": [], "enforcement_gaps": [gap] if gap else []}
        t = self.tree(segs or base_segs() + [seg(4, "residential", 25, "i", 20, 21, 32.02)], record=self.MISSING, allow=allow); t.baseline(); return t
    def test_c_missing_line_without_a_gap_entry_fails(self):
        code, lines = self.gap_tree().guessed(); self.assertEqual(code, 1); self.assertTrue(any("'missing' line has no entry" in l for l in lines), lines)
    def test_c_missing_line_with_a_listed_gap_passes_and_a_longer_legal_stretch_fails(self):
        t = self.gap_tree(dict(self.GAP)); self.assertEqual(t.guessed(), (0, []))
        t.write_segs(base_segs() + [seg(4, "residential", 25, "i", 20 + i, 21 + i, 32.02) for i in range(3)]); t.baseline()
        code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("(c)" in l and "> cap" in l for l in lines), lines)
    def test_c_gap_without_reason_or_for_a_vanished_line_fails(self):
        t = self.gap_tree({**self.GAP, "reason": ""}); code, lines = t.guessed(); self.assertEqual(code, 1); self.assertTrue(any("needs a reason" in l for l in lines), lines)
        t = self.gap_tree({**self.GAP, "missing": "Gone Road"}); code, lines = t.guessed(); self.assertEqual(code, 1)
        self.assertTrue(any("matches no line" in l for l in lines) and any("has no entry" in l for l in lines), lines)
    def test_c_applied_ban_is_a_note_to_fix_the_record(self):
        t = self.gap_tree(dict(self.GAP), segs=base_segs() + [seg(4, "residential", 99, "v", 20, 21, 32.02, flag=1)])
        code, lines = t.guessed(); self.assertEqual(code, 0); self.assertTrue(any("ban looks applied" in l for l in lines), lines)

    # a region with no baseline entry
    def test_new_region_needs_a_baseline_on_a_full_run(self):
        t = self.tree(base_segs()); code, out = t.run(); self.assertEqual(code, 1); self.assertIn("no entry in research/guessed_roads_baseline.json", out)
        t.baseline(); self.assertEqual(t.run()[0], 0)


class RealData(unittest.TestCase):
    """The committed baseline and allowlist match the committed regions (the CI run itself is scripts/validate_data.py)."""
    def test_every_region_with_tiles_has_a_baseline_and_nothing_stale(self):
        regions = [r["id"] for r in json.load(open(os.path.join(V.ROOT, "public", "data", "regions.json")))]
        have = {r for r in regions if os.path.isdir(os.path.join(V.ROOT, "public", "data", r, "tiles"))}
        base = json.load(open(GR.BASE))["regions"]
        self.assertEqual(sorted(have - set(base)), [])
        self.assertEqual(sorted(set(base) - set(regions)), [])
    def test_allowlist_entries_name_real_regions_and_unreviewed_or_reasoned(self):
        regions = {r["id"] for r in json.load(open(os.path.join(V.ROOT, "public", "data", "regions.json")))}
        al = json.load(open(GR.ALLOW))
        for k in ("mixed_speed", "enforcement_hits", "enforcement_gaps"):
            for a in al[k]:
                self.assertIn(a["region"], regions); self.assertTrue(a.get("status") == "unreviewed" or a.get("reason", "").strip(), a)
    def test_every_enforcement_missing_line_is_covered(self):
        for rid in CE.live_regions():
            rec = CE.record(rid) or {}
            for line in rec.get("missing") or []:
                self.assertTrue(any(g["region"] == rid and line.startswith(g["missing"]) for g in json.load(open(GR.ALLOW))["enforcement_gaps"]), (rid, line))


if __name__ == "__main__": unittest.main()
