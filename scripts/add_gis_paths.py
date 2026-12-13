#!/usr/bin/env python3
"""Add official cart-path pieces (an extract of public GIS lines) to the committed tiles of a region, as cart paths (code c).
usage: add_gis_paths.py <region_id> <extract.json> [--dry-run]
extract.json: {"source": url, "label": text, "retrieved": date, "pieces": [{"objectid", "path_id", "label", "coords": [[lon, lat], ...]}]}
Nothing is removed and no speed, code or flag changes. The router joins segments only at shared node ids, so each piece end is joined like this:
  1. an existing node (any segment end) or another new piece's end within SNAP_M: take that node's id and position;
  2. else the nearest existing cart path (code c) within SNAP_M: that segment is split in two at the nearest point (same points, same
     attributes, the new point added on the line) and the piece end takes the new node;
  3. else a street (any other segment) within STREET_M: split the same way (both halves keep the street's speed, code and flags);
  4. else the end stays loose and is reported.
A piece already present (a segment from this source, present before the run, passes within SNAP_M of its middle point) is skipped, so a second run adds nothing.
Segment: [name, "path", 20, "c", 0, node_a, node_b, points, source index]; the source index shows as a link in the road popup."""
import glob, json, math, os, sys
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
SNAP_M, STREET_M, TS = 15.0, 8.0, 0.1
rid, ext = sys.argv[1], json.load(open(sys.argv[2])); dry = "--dry-run" in sys.argv
D = os.environ.get("GCM_OUT_DIR") or os.path.join(ROOT, "public", "data", rid)   # GCM_OUT_DIR: same as build_region.py, for builds written elsewhere
ix = json.load(open(os.path.join(D, "index.json"))); T = {}
for f in sorted(glob.glob(os.path.join(D, "tiles", "*.json"))): T[os.path.basename(f)] = json.load(open(f))
KX, KY = 92.9e3, 111e3
def dm(a, b): return math.hypot((a[0] - b[0]) * KX, (a[1] - b[1]) * KY)
def along(pts):
    """the point halfway along a line"""
    half = sum(dm(a, b) for a, b in zip(pts, pts[1:])) / 2
    for a, b in zip(pts, pts[1:]):
        L = dm(a, b)
        if L >= half and L: return [a[0] + (b[0] - a[0]) * half / L, a[1] + (b[1] - a[1]) * half / L]
        half -= L
    return pts[-1]
def near_line(pt, line):
    best = 1e9
    for a, b in zip(line, line[1:]):
        vx, vy = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY; L2 = vx * vx + vy * vy
        u = max(0.0, min(1.0, ((pt[0] - a[0]) * KX * vx + (pt[1] - a[1]) * KY * vy) / L2)) if L2 else 0.0
        best = min(best, math.hypot((a[0] + u * (b[0] - a[0]) - pt[0]) * KX, (a[1] + u * (b[1] - a[1]) - pt[1]) * KY))
    return best
def tkey(p): return "%d_%d" % (math.floor(p[0] / TS), math.floor(p[1] / TS))
def put(seg):
    k = tkey(seg[7][0]); T.setdefault(k + ".json", []).append(seg)
    if k not in ix["meta"]["tiles"]: ix["meta"]["tiles"] = sorted(ix["meta"]["tiles"] + [k])
nodes = {}; keys = set()
for segs in T.values():
    for s in segs:
        nodes[s[5]] = s[7][0]; nodes[s[6]] = s[7][-1]; keys.add((ix["names"][s[0]], tuple(s[7][0]), tuple(s[7][-1]), len(s[7])))
nxt = max(nodes) + 1
mine = set()
orig = {id(s) for segs in T.values() for s in segs if s[3] == "c"}
def nearest_node(pt):
    best = min(nodes.items(), key=lambda kv: dm(kv[1], pt), default=None)
    return best if best and dm(best[1], pt) <= SNAP_M else None
def split_near(pt, only_c=True, radius=SNAP_M):
    """nearest original segment (cart paths only, or any) within radius: split it at the nearest point, return (node id, point)"""
    global nxt
    best = None
    for fn, segs in T.items():
        for si_, s in enumerate(segs):
            if id(s) in mine or (only_c and id(s) not in orig): continue
            for j in range(len(s[7]) - 1):
                a, b = s[7][j], s[7][j + 1]; vx, vy = (b[0] - a[0]) * KX, (b[1] - a[1]) * KY; L2 = vx * vx + vy * vy
                u = max(0.0, min(1.0, ((pt[0] - a[0]) * KX * vx + (pt[1] - a[1]) * KY * vy) / L2)) if L2 else 0.0
                q = [round(a[0] + u * (b[0] - a[0]), 6), round(a[1] + u * (b[1] - a[1]), 6)]; d = dm(pt, q)
                if d <= radius and (best is None or d < best[0]): best = (d, fn, si_, j, q)
    if best is None: return None
    _, fn, si_, j, q = best; s = T[fn][si_]; n = nxt; nxt += 1
    first = [list(p) for p in s[7][:j + 1]] + [q]; second = [q] + [list(p) for p in s[7][j + 1:]]
    s1 = list(s); s1[6] = n; s1[7] = first; s2 = list(s); s2[5] = n; s2[7] = second
    T[fn][si_] = s1; put(s2); nodes[n] = q; orig.update((id(s1), id(s2)) if id(s) in orig else ())
    return n, q
src = [ext["source"], ext["label"] + ", retrieved " + ext["retrieved"]]
si = next((i for i, x in enumerate(ix["sources"]) if x == src), None)
added, loose, miles, skipped, splits, snapped = [], [], 0.0, 0, 0, 0
had = [s for segs in T.values() for s in segs if s[3] == "c" and len(s) > 8 and s[8] == si] if si is not None else []
for pc in ext["pieces"]:
    pts = [list(p) for p in pc["coords"]]; nm = pc["path_id"] if pc.get("path_id") and pc["path_id"] != "0000" else "Cart path"
    mid = along(pc["coords"])
    if any(near_line(mid, s[7]) <= SNAP_M for s in had): skipped += 1; continue
    ids = []
    for end in (0, -1):
        hit = nearest_node(pts[end])
        if hit: pts[end] = list(hit[1]); ids.append(hit[0]); snapped += 1; continue
        sp = split_near(pts[end]) or split_near(pts[end], False, STREET_M)
        if sp: ids.append(sp[0]); pts[end] = list(sp[1]); splits += 1; continue
        ids.append(nxt); nodes[nxt] = pts[end]; nxt += 1; loose.append((pc["objectid"], nm, pts[end]))
    if nm not in ix["names"]: ix["names"].append(nm)
    if si is None: ix["sources"].append(src); si = len(ix["sources"]) - 1
    seg = [ix["names"].index(nm), "path", 20, "c", 0, ids[0], ids[1], pts, si]
    put(seg); mine.add(id(seg)); added.append(seg); keys.add((nm, tuple(pts[0]), tuple(pts[-1]), len(pts)))
    miles += sum(dm(a, b) for a, b in zip(pts, pts[1:])) / 1609.344
if added: ix["meta"]["segments"] += len(added) + splits
print(f"{rid}: {len(added)} pieces added ({miles:.3f} mi), {skipped} already present; ends joined to an existing node: {snapped}, by splitting a segment: {splits}, left loose: {len(loose)}")
for l in loose: print("  loose end", l)
if not dry:
    for fn, segs in T.items(): open(os.path.join(D, "tiles", fn), "w").write(json.dumps(segs, separators=(",", ":")))
    open(os.path.join(D, "index.json"), "w").write(json.dumps(ix, separators=(",", ":")))
