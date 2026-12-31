#!/usr/bin/env python3
"""Per-road before/after diff of a built region against a git ref (default origin/master).
usage: region_diff.py <region_id> [ref] [--cap 35]
Segments are keyed by (road name, first point, last point, point count). A change is a different speed, source code or legal flag.
Legal = same test as public/roadrule.js cls() for an LSV: speed known, not 99, <= cap (cap defaults to rules.json lsv.max_posted)."""
import glob, json, math, os, subprocess, sys, collections
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
rid = sys.argv[1]; ref = next((a for a in sys.argv[2:] if not a.startswith("--")), "origin/master")
cap = int(sys.argv[sys.argv.index("--cap") + 1]) if "--cap" in sys.argv else 35
def git(*a): return subprocess.check_output(["git", "-C", ROOT, *a], text=True)
def miles(g): return sum(math.hypot((b[0]-a[0])*math.cos(math.radians(a[1]))*69.17, (b[1]-a[1])*69.17) for a, b in zip(g, g[1:]))
def legal(s): return s[3] == "c" or (s[2] is not None and s[2] <= cap and not (len(s) > 9 and s[9] == 1 and s[1].split("_")[0] in ("motorway", "trunk", "primary")))
def load_new():
    ix = json.load(open(os.path.join(ROOT, "public/data", rid, "index.json")))
    segs = [s for f in sorted(glob.glob(os.path.join(ROOT, "public/data", rid, "tiles/*.json"))) for s in json.load(open(f))]
    return ix, segs
def load_old():
    base = f"public/data/{rid}"
    ix = json.loads(git("show", f"{ref}:{base}/index.json"))
    segs = []
    for f in git("ls-tree", "--name-only", ref, base + "/tiles/").split():
        segs += json.loads(git("show", f"{ref}:{f}"))
    return ix, segs
def key(ix, s): return (ix["names"][s[0]], tuple(s[7][0]), tuple(s[7][-1]), len(s[7]))
oix, oseg = load_old(); nix, nseg = load_new()
O = {key(oix, s): s for s in oseg}; Nn = {key(nix, s): s for s in nseg}
rows = collections.defaultdict(lambda: [0.0, 0.0, 0.0, set(), set(), set(), set()])
tot = {"opened": 0.0, "closed": 0.0, "speed_only": 0.0, "src_only": 0.0}
for k, n in Nn.items():
    o = O.get(k)
    if o is None: continue
    if o[2] == n[2] and o[3] == n[3] and legal(o) == legal(n): continue
    m = miles(n[7]); r = rows[k[0]]
    if legal(o) and not legal(n): r[0] += m; tot["closed"] += m
    elif not legal(o) and legal(n): r[1] += m; tot["opened"] += m
    elif o[2] != n[2]: r[2] += m; tot["speed_only"] += m
    else: tot["src_only"] += m; r[2] += m
    r[3].add(o[2]); r[4].add(n[2]); r[5].add(o[3]); r[6].add(n[3])
added = [k for k in Nn if k not in O]; removed = [k for k in O if k not in Nn]
print(f"# {rid} vs {ref} (LSV cap {cap} mph). Miles closed = legal before, not legal now.")
print(f"segments: before {len(O)}, after {len(Nn)}, added {len(added)}, removed {len(removed)}")
print("TOTAL miles opened %.2f closed %.2f speed-or-source-only %.2f (src-only %.2f)" % (tot["opened"], tot["closed"], tot["speed_only"] + tot["src_only"], tot["src_only"]))
tm = sum(miles(s[7]) for s in Nn.values()); 
def share(segs, codes): return 100 * sum(miles(s[7]) for s in segs if s[3] in codes) / max(1e-9, sum(miles(s[7]) for s in segs))
print("assumed (inferred 'i') share of miles: before %.1f%%, after %.1f%%" % (share(O.values(), "i"), share(Nn.values(), "i")))
print("%-38s %8s %8s %8s  %-14s %-14s" % ("road", "closed", "opened", "chg-only", "mph before", "mph after"))
for nm, r in sorted(rows.items(), key=lambda x: -(x[1][0] + x[1][1] + x[1][2])):
    print("%-38s %8.2f %8.2f %8.2f  %-14s %-14s src %s->%s" % (nm[:38], r[0], r[1], r[2], ",".join(map(str, sorted(r[3], key=str))), ",".join(map(str, sorted(r[4], key=str))), "".join(sorted(r[5])), "".join(sorted(r[6]))))
