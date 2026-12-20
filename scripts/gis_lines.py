"""Official posted-speed LINE layers (county street centerlines with a speed field) matched to built road segments.

One implementation shared by scripts/build_region.py ("gis_lines" in research/regions/<id>.json) and the tests.
An extract (research/<dir>/street_speed_extract.json) holds the layer's features inside the region:
  {"source": layer url, "features": [{"id": objectid, "name": "MIDNIGHT PASS RD", "mph": 40, "coords": [[lon, lat], ...]}, ...]}
match(coords) -> None or {"mph", "ids", "names", "n"}: the segment's sample points (edge midpoints, plus one about every 100 m on long edges; at most 12) each take the
nearest feature within RADIUS_M whose direction is within about 30 degrees of the segment's; at least 60% of samples must match and
every matched feature must carry the same speed. Anything else stays unmatched (a layer that disagrees with itself is not used)."""
import json, math, collections

RADIUS_M = 12
_SFX = set("road rd street st avenue ave boulevard blvd drive dr lane ln court ct circle cir way parkway pkwy highway hwy trail trl place pl terrace ter north south east west n s e w ne nw se sw the of".split())
def core(name):
    import re
    return {t for t in re.findall(r"[a-z0-9]+", (name or "").lower()) if t not in _SFX}
def names_agree(osm_name, layer_names):
    """The OSM way and the layer's feature must share a core name word (suffixes and compass words ignored): Washington Boulevard = N WASHINGTON BLVD."""
    c = core(osm_name)
    return bool(c) and any(c & core(n) for ln in layer_names for n in ln.split("/"))
MIN_SHARE = 0.6
COS_ALIGN = 0.85


class Index:
    def __init__(self, extract_path, lat0):
        self.fs = json.load(open(extract_path))["features"]
        self.kx = 111320 * math.cos(math.radians(lat0)); self.ky = 110540
        self.grid = collections.defaultdict(list)
        for fi, f in enumerate(self.fs):
            pt = f["coords"]
            for k in range(len(pt) - 1):
                for cx in range(int(min(pt[k][0], pt[k+1][0]) * 1000) - 1, int(max(pt[k][0], pt[k+1][0]) * 1000) + 2):
                    for cy in range(int(min(pt[k][1], pt[k+1][1]) * 1000) - 1, int(max(pt[k][1], pt[k+1][1]) * 1000) + 2):
                        self.grid[(cx, cy)].append((fi, k))

    def _d(self, p, a, b):
        kx, ky = self.kx, self.ky
        ax, ay, bx, by, px, py = a[0]*kx, a[1]*ky, b[0]*kx, b[1]*ky, p[0]*kx, p[1]*ky
        vx, vy = bx-ax, by-ay; L = vx*vx + vy*vy; u = max(0, min(1, ((px-ax)*vx + (py-ay)*vy) / L)) if L else 0
        return math.hypot(px-ax-u*vx, py-ay-u*vy)

    def _dir(self, a, b):
        vx, vy = (b[0]-a[0]) * self.kx, (b[1]-a[1]) * self.ky; n = math.hypot(vx, vy)
        return (vx / n, vy / n) if n else (0, 0)

    def match(self, coords):
        if len(coords) < 2: return None
        smp = []
        for i in range(len(coords) - 1):
            a, b = coords[i], coords[i+1]; d = self._dir(a, b)
            ln = math.hypot((b[0]-a[0]) * self.kx, (b[1]-a[1]) * self.ky); n = max(1, min(12, int(ln // 100) + 1))   # long edges: a point about every 100 m
            for j in range(n): t = (j + 0.5) / n; smp.append(((a[0] + (b[0]-a[0]) * t, a[1] + (b[1]-a[1]) * t), d))
        if len(smp) > 12:
            step = (len(smp) - 1) / 11; smp = [smp[round(i * step)] for i in range(12)]
        hit = []
        for p, d1 in smp:
            best = (RADIUS_M + 1e-9, None)
            for fi, k in self.grid.get((int(p[0] * 1000), int(p[1] * 1000)), ()):
                pt = self.fs[fi]["coords"]; dd = self._d(p, pt[k], pt[k+1])
                if dd < best[0]:
                    d2 = self._dir(pt[k], pt[k+1])
                    if abs(d1[0] * d2[0] + d1[1] * d2[1]) >= COS_ALIGN: best = (dd, fi)
            if best[1] is not None: hit.append(best[1])
        if len(hit) < MIN_SHARE * len(smp): return None
        mphs = {self.fs[i]["mph"] for i in hit}
        if len(mphs) != 1: return None
        ids = sorted({self.fs[i]["id"] for i in hit}); names = sorted({self.fs[i]["name"] for i in hit})
        return {"mph": mphs.pop(), "ids": ids, "names": names, "n": len(ids)}
