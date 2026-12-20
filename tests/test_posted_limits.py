"""Posted-limit rule (scripts/overrides.py; CVC 22357): a stretch still signed above the LSV cap must not be shown
LSV-legal until its new signs are confirmed, whatever caution, note or override covers it, unless the entry carries a
permissive_decision (Max t687u, Dec 9 2026, "switch it back": the 3 Del Mar ordinance stretches are shown at the ordinance limit,
LSV-legal, with a caution note). Data: research/posted_limits.json. Guard: scripts/check_posted_limits.py.
Run: python3 -m unittest discover -s tests"""
import copy, io, json, os, sys, tempfile, unittest
from contextlib import redirect_stdout
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
sys.path.insert(0, os.path.join(ROOT, "scripts"))
import check_posted_limits as G
import overrides as O
LIM = os.path.join(ROOT, "research", "posted_limits.json")
PERMISSIVE = {"delmar-cdm-vdlv-bridge": 40, "delmar-jd-gate2-sdd": 45, "delmar-vdlv-cdm-jd": 40}


def run(limits_obj):
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False) as f:
        json.dump(limits_obj, f); p = f.name
    try:
        return G.check(ROOT, p)
    finally:
        os.unlink(p)


class PostedLimits(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.lim = json.load(open(LIM))

    def test_repo_passes_guard(self):
        buf = io.StringIO()
        with redirect_stdout(buf):
            rc = G.main(["--root", ROOT])
        self.assertEqual(rc, 0, buf.getvalue())

    def test_del_mar_permissive_stretches_declared(self):
        by = {e["id"]: e for e in self.lim["stretches"]}
        for i, mph in PERMISSIVE.items():
            e = by[i]
            self.assertEqual(e["posted_mph"], mph, i)
            self.assertFalse(e["map_uses_posted"], i)          # Max t687u: ordinance limit, LSV-legal
            self.assertFalse(e["new_signs_confirmed"], i)
            self.assertEqual(e["permissive_decision"]["ref"], "t687u", i)
            self.assertIn("_10202026-3943", e["posted_source"])
        others = [e["id"] for e in self.lim["stretches"] if e.get("permissive_decision") and e["id"] not in PERMISSIVE]
        self.assertEqual(others, [], "permissive_decision is a Max call for the 3 Del Mar stretches only")

    def test_guard_fails_when_a_signed_over_35_stretch_is_shown_legal(self):
        bad = copy.deepcopy(self.lim)
        e = next(x for x in bad["stretches"] if x["id"] == "delmar-cdm-coast-plaza")   # shown 30, LSV-legal
        e["posted_mph"] = 45
        fails, _ = run(bad)
        self.assertTrue(any(f.startswith("delmar-cdm-coast-plaza: signs posted 45") and "shown LSV-legal" in f for f in fails), fails)

    def test_guard_fails_on_an_undeclared_caution(self):
        bad = copy.deepcopy(self.lim)
        bad["stretches"] = [x for x in bad["stretches"] if x["id"] != "sd-lajolla-loring-colima"]
        fails, _ = run(bad)
        self.assertTrue(any("CAU caution 'La Jolla Blvd" in f for f in fails), fails)

    def test_guard_needs_evidence_to_confirm_signs(self):
        bad = copy.deepcopy(self.lim)
        next(x for x in bad["stretches"] if x["id"] == "delmar-vdlv-cdm-jd")["new_signs_confirmed"] = True
        fails, _ = run(bad)
        self.assertTrue(any("delmar-vdlv-cdm-jd: new_signs_confirmed needs signs_evidence" in f for f in fails), fails)

    def test_overrides_build_permissive_stretches_at_ordinance_limit(self):
        for road, seg, mph_, pid in O._DM:
            if pid not in PERMISSIVE:
                continue
            e = O.dm_entry(road, seg, mph_, O.POSTED[pid])
            self.assertEqual((e["speed_mph"], e["lsv_ok"]), (mph_, True), seg)
            self.assertEqual(e["from_to_segment_if_known"], seg + " \u2014 " + O.DM_NOTE, seg)   # pre-#123 label
            self.assertEqual(e["source_url"], O.DM_SRC, seg)

    def test_guard_fails_when_a_permissive_stretch_loses_its_caution_or_legality(self):
        bad = copy.deepcopy(self.lim)
        next(x for x in bad["stretches"] if x["id"] == "delmar-cdm-coast-plaza")["permissive_decision"] = {"ref": "test"}
        fails, _ = run(bad)   # Coast Blvd - Plaza is LSV-legal at 30, but has no CAU caution note
        self.assertTrue(any(f.startswith("delmar-cdm-coast-plaza: permissive") and "no CAU caution note" in f for f in fails), fails)
        bad = copy.deepcopy(self.lim)
        next(x for x in bad["stretches"] if x["id"] == "delmar-jd-vdlv-gate2")["permissive_decision"] = {"ref": "test"}
        fails, _ = run(bad)   # Via de la Valle - Gate 2 is 40, not LSV-legal, and has no caution
        self.assertTrue(any(f.startswith("delmar-jd-vdlv-gate2: permissive") and "not shown LSV-legal" in f for f in fails), fails)

    def test_guard_fails_on_stale_permissive_decision(self):
        bad = copy.deepcopy(self.lim)
        e = next(x for x in bad["stretches"] if x["id"] == "delmar-vdlv-cdm-jd")
        e["new_signs_confirmed"], e["signs_evidence"] = True, "photo"
        fails, _ = run(bad)
        self.assertTrue(any("delmar-vdlv-cdm-jd: permissive_decision is stale" in f for f in fails), fails)

if __name__ == "__main__":
    unittest.main()
