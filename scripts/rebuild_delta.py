#!/usr/bin/env python3
"""Apply only what a config change did to the committed tiles of a region whose OSM cache no longer reproduces them.
usage: rebuild_delta.py <region_id> <before_dir> <after_dir> [--dry-run] [--also-drifted <source label prefix>]
Build the region twice from the same cache and the same code, once before and once after your config edit, each with
`GCM_OUT_DIR=<dir> VALIDATE=warn python3 scripts/build_region.py <id>`. Every segment whose speed, source code, legal flag or source
differs between the two builds is then patched into public/data/<id> (matched on road name + first point + last point + point count);
all other committed segments stay byte-for-byte as they were, so none of the cache drift since the data was built reaches the PR.
--also-drifted PREFIX: a drifted committed segment is still patched when its new source label starts with PREFIX (the county layer) and the patch does not open it.
Then scripts/islands.py heal() runs over the committed tiles, as at the end of a build, so a patched neighbour cannot leave a stretch with no limit between two known limits.
Segments the committed tiles do not hold (geometry drift), or whose committed speed/code is not what the before build gives (cache drift), are listed and skipped."""
import glob, json, os, sys, collections
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, ".."); sys.path.insert(0, HERE)
rid, bdir, adir = sys.argv[1:4]; dry = "--dry-run" in sys.argv
PFX = sys.argv[sys.argv.index("--also-drifted") + 1] if "--also-drifted" in sys.argv else None
def load(d):
    ix = json.load(open(os.path.join(d, "index.json"))); T = {}
    for f in sorted(glob.glob(os.path.join(d, "tiles/*.json"))): T[os.path.basename(f)] = json.load(open(f))
    return ix, T
def key(ix, s): return (ix["names"][s[0]], tuple(s[7][0]), tuple(s[7][-1]), len(s[7]))
def tail(ix, s):
    t = s[8:]; src = lambda i: tuple(ix["sources"][i])
    if not t: return None
    return (src(t[0]),) + tuple(t[1:2]) + ((src(t[2]),) if len(t) > 2 else ())
def sig(ix, s): return (s[2], s[3], tail(ix, s))
bix, bT = load(bdir); aix, aT = load(adir); cdir = os.path.join(ROOT, "public/data", rid); cix, cT = load(cdir)
B = {key(bix, s): s for t in bT.values() for s in t}
A = {key(aix, s): s for t in aT.values() for s in t}
C = {key(cix, s): s for t in cT.values() for s in t}
csrc = {tuple(x): i for i, x in enumerate(cix["sources"])}
def cs(pair):
    if pair not in csrc: cix["sources"].append(list(pair)); csrc[pair] = len(cix["sources"]) - 1
    return csrc[pair]
changed = patched = missing = drift = forced = 0; miss = collections.Counter(); drifted = collections.Counter()
for k, a in A.items():
    b = B.get(k)
    if b is None or sig(aix, a) == sig(bix, b): continue
    changed += 1; c = C.get(k)
    if c is None: missing += 1; miss[k[0]] += 1; continue
    if (c[2], c[3]) != (b[2], b[3]):
        lay = PFX and len(a) > 8 and aix["sources"][a[8]][1].startswith(PFX) and a[3] == "v"
        if not lay or (c[2] is not None and c[2] > 35 and a[2] <= 35): drift += 1; drifted[k[0]] += 1; continue   # never open a drifted committed segment
        forced += 1   # the committed segment was not what the 'before' build made (cache drift): leave it alone
    t = tail(aix, a); c[2], c[3] = a[2], a[3]; del c[8:]
    if t:
        c.append(cs(t[0]))
        if len(t) > 1: c.append(t[1])
        if len(t) > 2: c.append(cs(t[2]))
    patched += 1
# The builder's last pass: a short stretch with no limit of its own between two known limits on the same road takes that limit
# (scripts/islands.py). A patched neighbour can make a committed stretch healable, so run the same rule over the committed tiles.
import islands as ISL
flat = [s for segs in cT.values() for s in segs]
healed = ISL.heal(flat, cix["names"], cix["sources"])
for h in healed: print("  healed after patch:", h)
print(f"{rid}: {changed} segments differ between the two builds; {patched} patched into committed tiles, {missing} not found in them, {drift} left alone because the committed speed/code differs from the before build ({forced} patched anyway because they cite the --also-drifted source)", dict(miss) or "", dict(drifted) or "")
if not dry:
    for fn, segs in cT.items(): open(os.path.join(cdir, "tiles", fn), "w").write(json.dumps(segs, separators=(",", ":")))
    open(os.path.join(cdir, "index.json"), "w").write(json.dumps(cix, separators=(",", ":")))
