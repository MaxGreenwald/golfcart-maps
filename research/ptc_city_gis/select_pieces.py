#!/usr/bin/env python3
"""Pick the public City of Peachtree City cart-path pieces that the committed ptc tiles do not have.
usage: select_pieces.py [--layer layer3.geojson] [--ref origin/master]      (writes extract.json next to this file)
Source: City of Peachtree City GIS, Public_Services/PeachtreeCityGolfCartPath/MapServer layer 3 "Cart Paths" (see README.md).
Rules: public only (PRIVATE != Yes); Type Path, Park, Bridge or Tunnel only (parking lot, walking path, road crossing and
road entrance/exit features are left out); a piece is a run of 8 m or more that sits more than 15 m from every cart path
already in the tiles (code c) or from a piece already taken; each end is extended up to 20 m toward the existing network."""
import datetime, json, math, os, subprocess, sys, urllib.request, urllib.parse
import numpy as np, shapely, shapely.ops
from shapely.geometry import LineString
from shapely import STRtree
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..", "..")
URL = "https://gis.peachtree-city.org/arcgis/rest/services/Public_Services/PeachtreeCityGolfCartPath/MapServer/3"
sys.path.insert(0, HERE)
from rules import eligible
KX = 111320 * math.cos(math.radians(33.4)); KY = 110540; LON0, LAT0 = -84.57, 33.395
NEAR, MINRUN, EXT, STEP = 15.0, 8.0, 20.0, 2.0
def to_m(c): return [((q[0] - LON0) * KX, (q[1] - LAT0) * KY) for q in c]
def to_ll(c): return [[round(q[0] / KX + LON0, 6), round(q[1] / KY + LAT0, 6)] for q in c]
def fetch():
    feats, off = [], 0
    while True:
        q = urllib.parse.urlencode({"where": "1=1", "outFields": "*", "outSR": 4326, "f": "geojson", "resultOffset": off, "resultRecordCount": 1000})
        part = json.load(urllib.request.urlopen(URL + "/query?" + q, timeout=120))["features"]
        if not part: return feats
        feats += part; off += len(part)
def tile_paths(ref):
    base = "public/data/ptc"; out = []
    for f in subprocess.check_output(["git", "-C", ROOT, "ls-tree", "--name-only", ref, base + "/tiles/"], text=True).split():
        out += [s for s in json.loads(subprocess.check_output(["git", "-C", ROOT, "show", ref + ":" + f], text=True)) if s[3] == "c"]
    return out
def covered(pts, lines):
    m = np.zeros(len(pts), bool)
    if lines: m[STRtree(lines).query(shapely.points(pts), predicate="dwithin", distance=NEAR)[0]] = True
    return m
def pieces_of(ln, props, ours, taken):
    n = max(2, int(ln.length / STEP) + 1); d = np.linspace(0, ln.length, n)
    xy = [(q.x, q.y) for q in (ln.interpolate(x) for x in d)]
    unc = ~covered(xy, ours + taken); near = covered(xy, ours); out = []; i = 0
    while i < n:
        if not unc[i]: i += 1; continue
        j = i
        while j + 1 < n and unc[j + 1]: j += 1
        if d[j] - d[i] >= MINRUN:
            k = i
            while k > 0 and d[i] - d[k - 1] <= EXT and not near[k]: k -= 1
            l = j
            while l + 1 < n and d[l + 1] - d[j] <= EXT and not near[l]: l += 1
            seg = shapely.ops.substring(ln, d[k], d[l]); taken.append(seg)
            out.append({"objectid": props["OBJECTID_1"], "path_id": props.get("PATH_ID"), "type": props["Type"], "private": props.get("PRIVATE"), "label": (props.get("Comments") or "").strip(), "coords": to_ll(list(seg.coords)), "meters": round(seg.length, 1)})
        i = j + 1
    return out
def main():
    ref = sys.argv[sys.argv.index("--ref") + 1] if "--ref" in sys.argv else "origin/master"
    feats = json.load(open(sys.argv[sys.argv.index("--layer") + 1]))["features"] if "--layer" in sys.argv else fetch()
    ours = [LineString(to_m(s[7])) for s in tile_paths(ref)]; taken = []; pieces = []
    for f in sorted(feats, key=lambda f: f["properties"]["OBJECTID_1"]):
        p = f["properties"]; g = f["geometry"]
        if not g or not eligible(p): continue
        for part in (g["coordinates"] if g["type"] == "MultiLineString" else [g["coordinates"]]):
            pieces += pieces_of(LineString(to_m(part)), p, ours, taken)
    json.dump({"source": URL, "operator": "City of Peachtree City GIS", "retrieved": datetime.date.today().isoformat(), "label": "City of Peachtree City GIS, Cart Paths layer (public cart path map)", "rule": __doc__.split("\n")[0], "pieces": pieces}, open(os.path.join(HERE, "extract.json"), "w"), indent=1)
    print(len(pieces), "pieces", round(sum(x["meters"] for x in pieces) / 1609.344, 3), "mi")
    for x in pieces: print(x["objectid"], x["path_id"], x["type"], x["meters"], x["label"][:50])
if __name__ == "__main__": main()
