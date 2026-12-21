"""Guard (EEG-44): Peachtree City keeps the city-GIS-credited cart path pieces that scripts/add_gis_paths.py adds.

PR #166 (merge 97d723d) added 18 pieces from the City of Peachtree City GIS Cart Paths layer, including the
connectors 0101, 0120, 1112, 1650, 0837, 0836 and 1837. A rebuild of ptc from OSM used to drop them
(research/ptc_city_gis/README.md: "run the second step again after any rebuild"). tests/test_ptc_city_paths.py
checks the pieces too; this guard adds the exact per-piece match, the credit text, and checks that
scripts/build_region.py runs add_gis_paths.py itself, so a rebuild cannot ship without the pieces.

Keyed on the real identifiers:
- research/regions/ptc.json "gis_paths" names the tool and the extract (research/ptc_city_gis/extract.json).
- add_gis_paths.py writes the source [extract source, extract label + ", retrieved " + extract retrieved] into
  index.json "sources", and puts that source index at segment field 8 of each piece.
- a piece is named by its path_id (or "Cart path" when path_id is missing or "0000").
- add_gis_paths.py moves a piece end by at most SNAP_M (15 m) to join it, so every point of the extract piece
  stays within 15 m of the committed segment. Matching uses that, not the midpoint only.
"""
import glob, json, math, os, shutil, subprocess, sys, tempfile, unittest

ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
CFG = json.load(open(os.path.join(ROOT, "research", "regions", "ptc.json")))
GP = CFG["gis_paths"]
EXTRACT = json.load(open(os.path.join(ROOT, GP["extract"])))
CREDIT = "City of Peachtree City GIS"
CONNECTORS = ("0101", "0120", "1112", "1650", "0837", "0836", "1837")
SNAP_M = 15.0   # scripts/add_gis_paths.py SNAP_M
KX, KY = 92.9e3, 111e3


def piece_name(pc):
    return pc["path_id"] if pc.get("path_id") and pc["path_id"] != "0000" else "Cart path"


def dist_pt_line(pt, line):
    best = 1e9
    for a, b in zip(line, line[1:]):
        vx, vy = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY
        L2 = vx * vx + vy * vy
        u = max(0.0, min(1.0, ((pt[0] - a[0]) * KX * vx + (pt[1] - a[1]) * KY * vy) / L2)) if L2 else 0.0
        best = min(best, math.hypot((a[0] + u * (b[0] - a[0]) - pt[0]) * KX, (a[1] + u * (b[1] - a[1]) - pt[1]) * KY))
    if len(line) == 1:
        best = math.hypot((line[0][0] - pt[0]) * KX, (line[0][1] - pt[1]) * KY)
    return best


def load(data_dir):
    ix = json.load(open(os.path.join(data_dir, "index.json")))
    segs = [s for f in sorted(glob.glob(os.path.join(data_dir, "tiles", "*.json"))) for s in json.load(open(f))]
    return ix, segs


def missing_pieces(data_dir):
    """Problems with the city GIS pieces in data_dir (empty list means all present and credited)."""
    ix, segs = load(data_dir)
    src = [EXTRACT["source"], EXTRACT["label"] + ", retrieved " + EXTRACT["retrieved"]]
    if src not in ix["sources"]:
        return ["city GIS source missing from index.json sources: %s" % src[1]]
    si = ix["sources"].index(src)
    problems = []
    if CREDIT not in ix["sources"][si][1]:
        problems.append("city GIS source has no credit %r: %r" % (CREDIT, ix["sources"][si][1]))
    city = [s for s in segs if len(s) > 8 and s[8] == si]
    for pc in EXTRACT["pieces"]:
        nm = piece_name(pc)
        hit = [s for s in city if ix["names"][s[0]] == nm and s[3] == "c"
               and all(dist_pt_line(p, s[7]) <= SNAP_M for p in pc["coords"])]
        if not hit:
            problems.append("missing city GIS cart path piece %s (objectid %s, %r)" % (nm, pc["objectid"], pc.get("label")))
    return problems


class PtcGisPathsGuard(unittest.TestCase):
    data = os.path.join(ROOT, "public", "data", "ptc")

    def test_extract_lists_the_18_pieces_and_7_connectors(self):
        self.assertEqual(len(EXTRACT["pieces"]), 18)
        ids = {piece_name(pc) for pc in EXTRACT["pieces"]}
        for c in CONNECTORS:
            self.assertIn(c, ids)
        self.assertEqual(GP["tool"], "scripts/add_gis_paths.py")
        self.assertEqual(GP["credit"], CREDIT)

    def test_committed_ptc_has_every_city_gis_piece_with_credit(self):
        self.assertEqual(missing_pieces(self.data), [])
        ix, segs = load(self.data)
        si = ix["sources"].index([EXTRACT["source"], EXTRACT["label"] + ", retrieved " + EXTRACT["retrieved"]])
        self.assertEqual(sum(1 for s in segs if len(s) > 8 and s[8] == si), len(EXTRACT["pieces"]))

    def stripped_copy(self, drop):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        d = os.path.join(tmp, "ptc")
        shutil.copytree(self.data, d)
        ix, _ = load(d)
        src = [EXTRACT["source"], EXTRACT["label"] + ", retrieved " + EXTRACT["retrieved"]]
        si = ix["sources"].index(src)
        for f in glob.glob(os.path.join(d, "tiles", "*.json")):
            segs = json.load(open(f))
            keep = [s for s in segs if not drop(s, ix, si)]
            if len(keep) != len(segs):
                open(f, "w").write(json.dumps(keep, separators=(",", ":")))
        return d

    def test_fails_when_all_city_pieces_are_stripped(self):
        d = self.stripped_copy(lambda s, ix, si: len(s) > 8 and s[8] == si)
        probs = missing_pieces(d)
        print("STRIPPED-ALL problems=%d" % len(probs), flush=True)
        self.assertEqual(len(probs), len(EXTRACT["pieces"]), probs)

    def test_fails_when_one_connector_is_stripped(self):
        d = self.stripped_copy(lambda s, ix, si: len(s) > 8 and s[8] == si and ix["names"][s[0]] == "1112")
        probs = missing_pieces(d)
        print("STRIPPED-1112 problems=%s" % probs, flush=True)
        self.assertEqual(len(probs), 1, probs)
        self.assertIn("1112", probs[0])

    def test_fails_when_the_credit_is_removed(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        d = os.path.join(tmp, "ptc")
        shutil.copytree(self.data, d)
        ix = json.load(open(os.path.join(d, "index.json")))
        for x in ix["sources"]:
            if x[0] == EXTRACT["source"]:
                x[1] = x[1].replace(CREDIT, "GIS")
        open(os.path.join(d, "index.json"), "w").write(json.dumps(ix, separators=(",", ":")))
        probs = missing_pieces(d)
        print("CREDIT-REMOVED problems=%s" % probs, flush=True)
        # the label no longer matches the credited source, so the credited pieces count as missing
        self.assertTrue(probs, "credit removed but guard passed")

    def test_build_region_runs_add_gis_paths_for_regions_with_gis_paths(self):
        text = open(os.path.join(ROOT, "scripts", "build_region.py"), encoding="utf-8").read()
        self.assertIn('CFG.get("gis_paths")', text)
        hook = text.index('CFG.get("gis_paths")')
        self.assertLess(text.index("open(os.path.join(OUT, \"index.json\"), \"w\")"), hook,
                        "gis_paths step must run after the tiles and index are written")
        self.assertLess(hook, text.index("import validate_data"), "gis_paths step must run before data validation")

    @unittest.skipUnless(os.path.exists(os.path.join(ROOT, "cache", "ptc_osm.json")),
                         "ptc OSM cache not on this machine (cache/ is gitignored, so CI skips this)")
    def test_ptc_rebuild_from_osm_keeps_the_city_pieces(self):
        tmp = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, tmp)
        env = dict(os.environ, GCM_OUT_DIR=tmp, VALIDATE="warn")
        proc = subprocess.run([sys.executable, os.path.join(ROOT, "scripts", "build_region.py"), "ptc"],
                              cwd=ROOT, env=env, capture_output=True, text=True)
        self.assertEqual(proc.returncode, 0, proc.stdout[-2000:] + proc.stderr[-2000:])
        self.assertIn("gis_paths: running scripts/add_gis_paths.py ptc", proc.stdout)
        probs = missing_pieces(tmp)
        print("REBUILD-PTC problems=%d" % len(probs), flush=True)
        self.assertEqual(probs, [])


if __name__ == "__main__":
    unittest.main()
