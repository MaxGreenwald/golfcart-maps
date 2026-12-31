#!/usr/bin/env python3
"""Generic region builder (non-San Diego). usage: build_region.py <region_id>
Input: cache/<id>_osm.json (from pbf_extract.py) + optional research/regions/<id>.json (overrides/bans/notes).
Priority: overrides/bans > cart paths (OSM golf_cart tags) > Mapillary (2+ signs to flip) > OSM maxspeed > default.
Output: public/data/<id>/{index.json,pois.json,tiles/*.json}; same segment format as San Diego, plus
src 'c' = cart path, 'd' = OSM-designated golf cart road (golf_cart=yes|designated on a road).

New region, after this build: python3 scripts/build_golf.py <id> and python3 scripts/build_golf_maps.py <id>. Then check each course's
public page for personal-cart rules (allowed vs fleet carts only, tire-size limits, trail fee,
cart parking) and record them in research/golf_policies.json with source_url and checked_date.
Leave personal_cart_policy unknown until that page is checked. Do not guess."""
import json, os, sys, math, gzip, time, re
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, "..")
sys.path.insert(0, HERE)
import mapillary_signs as M
import trusted_osm as _TO
EXPL = []
from build_data_lib import mph, simplify, classify
RID = sys.argv[1]
REG = next(r for r in json.load(open(os.path.join(ROOT, "public/data/regions.json"))) if r["id"] == RID)
S, W, N, E = REG["bbox"]
cfgp = os.path.join(ROOT, "research/regions", RID + ".json")
CFG = json.load(open(cfgp)) if os.path.exists(cfgp) else {}
OUT = os.environ.get("GCM_OUT_DIR") or os.path.join(ROOT, "public/data", RID)   # GCM_OUT_DIR: build elsewhere (scripts/rebuild_delta.py)
d = json.load(open(os.path.join(ROOT, "cache", RID + "_osm.json")))
CARTV = {"yes", "designated", "permissive"}
ROADS = set("motorway motorway_link trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link unclassified residential living_street service".split())
ways = {}
for el in d["elements"]:
    t = el["tags"]; hw = t.get("highway")
    if t.get("access") in ("private", "no") and t.get("golf_cart") not in CARTV: continue
    if t.get("area") == "yes": continue
    if hw in ROADS:
        if t.get("service") in ("parking_aisle", "driveway", "drive-through") and t.get("golf_cart") not in CARTV: continue
    elif t.get("golf_cart") not in CARTV: continue   # paths only when carts are tagged
    el["nodes"] = [f'{q["lat"]:.7f},{q["lon"]:.7f}' for q in el["geometry"]]; ways[el["id"]] = el
if CFG.get("poly"):   # clip ways to region polygon (midpoint + any vertex inside)
    PG = CFG["poly"]
    def _inp(x, y):
        c = False; j = len(PG) - 1
        for i in range(len(PG)):
            xi, yi = PG[i]; xj, yj = PG[j]
            if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi: c = not c
            j = i
        return c
    ways = {k: w for k, w in ways.items() if any(_inp(q["lon"], q["lat"]) for q in w["geometry"][:: max(1, len(w["geometry"]) // 4)] + [w["geometry"][-1]])}
# Private gated towns (research/regions/<id>.json "private_polys": [research/city_limits/<file>.json, ...]): their roads are
# closed to the public even when OSM has no access tag, so a way whose middle vertex is inside is not drawn at all.
# "private_keep": regex on name for public roads that run along or through the town's line (e.g. Palos Verdes Drive North).
for _pf in CFG.get("private_polys", []):
    _gj = json.load(open(os.path.join(ROOT, "research/city_limits", _pf)))["geojson"]
    _pr = _gj["coordinates"][0] if _gj["type"] == "Polygon" else max((p[0] for p in _gj["coordinates"]), key=len)
    def _inpr(x, y, r=_pr):
        c = False
        for i in range(len(r)):
            (x1, y1), (x2, y2) = r[i - 1][:2], r[i][:2]
            if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
        return c
    _drop = [k for k, w in ways.items() if not re.search(CFG.get("private_keep", "^\\b$"), w["tags"].get("name", "")) and _inpr(w["geometry"][len(w["geometry"]) // 2]["lon"], w["geometry"][len(w["geometry"]) // 2]["lat"])]
    print("private_polys", _pf, "dropped ways", len(_drop), sorted({ways[k]["tags"].get("name", "") for k in _drop} - {""}))
    for k in _drop: del ways[k]
cnt = {}
for w in ways.values():
    for n in w["nodes"]: cnt[n] = cnt.get(n, 0) + 1
wl = list(ways.values())
# ---- Mapillary (signs cached per 0.05 deg tile in ../golfcart-maps/cache/mapillary) ----
mly, mst = {}, {"signs": 0}
try:
    M.ROOT = os.environ.get("MLY_ROOT", "/workspace/golfcart-maps"); M.CACHE = os.path.join(M.ROOT, "cache", "mapillary"); tk = M.token()
    bbs = []; la = S
    while la < N - 1e-9:
        lo = W
        while lo < E - 1e-9: bbs.append((round(la, 4), round(lo, 4), round(min(la + .05, N), 4), round(min(lo + .05, E), 4))); lo += .05
        la += .05
    from concurrent.futures import ThreadPoolExecutor
    with ThreadPoolExecutor(4) as ex: res = list(ex.map(lambda b: M.tile(b, tk), bbs))  # cached after first run
    signs = {x["id"]: x for r in res for x in r}
    sl = [{"id": k, "mph": int(v["object_value"].split("-limit-")[1].split("--")[0]), "lon": v["geometry"]["coordinates"][0], "lat": v["geometry"]["coordinates"][1], "dir": v.get("aligned_direction")} for k, v in signs.items() if v.get("geometry") and "-limit-" in v.get("object_value", "")]
    M.load = lambda: sl
    mly, mst = M.match([(w["tags"], [[q["lon"], q["lat"]] for q in w["geometry"]]) for w in wl])
except Exception as e: print("mapillary skipped:", e)
print("mapillary", mst)
import re
BAN = re.compile(CFG["cart_ban_names"]) if CFG.get("cart_ban_names") else None
OV = {o["way"]: o for o in CFG.get("overrides", [])}
import streetview_signs as _SV
SVS = _SV.for_region(RID); SV_APPLIED = []
SV_CONFLICT = [{"way": k, "road": e["road"], "check_id": e["check_id"], "sign_mph": e["mph"], "kept_mph": OV[k]["mph"], "kept_source": OV[k]["label"]} for k, e in SVS.items() if k in OV and OV[k]["mph"] != e["mph"]]   # {"way": osm id, "mph": n, "url":..., "label":...}
XING = CFG.get("crossings", []); XN = set()
def near(la, lo, R=40):
    return any(math.hypot((la - x["lat"]) * 110540, (lo - x["lon"]) * 111320 * math.cos(math.radians(la))) < R for x in XING)
# ---- Wildwood golf cart district map (ArcGIS export) -> per-way flag via nearest line within 20 m + boundary ----
WW = {}
if CFG.get("wildwood"):
    wc = CFG["wildwood"]; lines = []
    for f in json.load(open(os.path.join(ROOT, wc["roads"])))["features"]:
        a = f["properties"].get("Approved"); fl = {"PERMITTED": 2, "PROHIBITED": 1}.get(a)
        if not fl or not f.get("geometry"): continue
        gm = f["geometry"]; parts = gm["coordinates"] if gm["type"] == "MultiLineString" else [gm["coordinates"]]
        for pt in parts: lines.append((fl, pt))
    for f in json.load(open(os.path.join(ROOT, wc["state"])))["features"]:
        gm = f.get("geometry") or {}; parts = gm.get("coordinates", []) if gm.get("type") == "MultiLineString" else [gm.get("coordinates", [])]
        for pt in parts: lines.append((1, pt))
    grid = {}
    for li, (fl, pt) in enumerate(lines):
        for k in range(len(pt) - 1):
            for cx in range(int(min(pt[k][0], pt[k+1][0]) * 500), int(max(pt[k][0], pt[k+1][0]) * 500) + 1):
                for cy in range(int(min(pt[k][1], pt[k+1][1]) * 500), int(max(pt[k][1], pt[k+1][1]) * 500) + 1): grid.setdefault((cx, cy), []).append((li, k))
    kx, ky = 111320 * math.cos(math.radians(28.9)), 110540
    def dseg(p, a, b):
        ax, ay, bx, by, px, py = a[0]*kx, a[1]*ky, b[0]*kx, b[1]*ky, p[0]*kx, p[1]*ky
        vx, vy = bx-ax, by-ay; L = vx*vx + vy*vy; u = max(0, min(1, ((px-ax)*vx + (py-ay)*vy) / L)) if L else 0
        return math.hypot(px-ax-u*vx, py-ay-u*vy)
    for wi, w in enumerate(wl):
        if w["tags"]["highway"] not in ROADS: continue
        g = w["geometry"]; votes = {}
        for q in g[:: max(1, len(g) // 5)] + [g[-1]]:
            p = (q["lon"], q["lat"]); best = (21, None)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for li, k in grid.get((int(p[0]*500)+dx, int(p[1]*500)+dy), ()):
                        dd = dseg(p, lines[li][1][k], lines[li][1][k+1])
                        if dd < best[0]: best = (dd, lines[li][0])
            if best[1]: votes[best[1]] = votes.get(best[1], 0) + 1
        n = len(g[:: max(1, len(g) // 5)]) + 1
        if votes:
            fl, v = max(votes.items(), key=lambda x: x[1])
            if v * 2 > n: WW[wi] = fl
    print("wildwood matched ways", len(WW), "permitted", sum(1 for v in WW.values() if v == 2), "prohibited", sum(1 for v in WW.values() if v == 1))
# ---- State DOT / FHWA posted speed lines (cache/<id>_dot.json from fetch_dot.py) -> per-way speed via >=60% of samples within 12 m ----
DOT = {}; dotp = os.path.join(ROOT, "cache", RID + "_dot.json")
if os.path.exists(dotp) and not CFG.get("no_dot"):
    dl = json.load(open(dotp)); dg = {}
    kx2, ky2 = 111320 * math.cos(math.radians((S + N) / 2)), 110540
    for li, o in enumerate(dl):
        pt = o["coords"]
        for k in range(len(pt) - 1):
            for cx in range(int(min(pt[k][0], pt[k+1][0]) * 1000), int(max(pt[k][0], pt[k+1][0]) * 1000) + 1):
                for cy in range(int(min(pt[k][1], pt[k+1][1]) * 1000), int(max(pt[k][1], pt[k+1][1]) * 1000) + 1): dg.setdefault((cx, cy), []).append((li, k))
    def dseg2(p, a, b):
        ax, ay, bx, by, px, py = a[0]*kx2, a[1]*ky2, b[0]*kx2, b[1]*ky2, p[0]*kx2, p[1]*ky2
        vx, vy = bx-ax, by-ay; L = vx*vx + vy*vy; u = max(0, min(1, ((px-ax)*vx + (py-ay)*vy) / L)) if L else 0
        return math.hypot(px-ax-u*vx, py-ay-u*vy)
    def _len_m(g): return sum(math.hypot((g[k+1]["lon"]-g[k]["lon"])*kx2, (g[k+1]["lat"]-g[k]["lat"])*ky2) for k in range(len(g)-1))
    def dot_aligned(u, v, max_deg=30):
        ux, uy, vx, vy = u[0] * kx2, u[1] * ky2, v[0] * kx2, v[1] * ky2
        nu, nv = math.hypot(ux, uy), math.hypot(vx, vy)
        if not nu or not nv: return True
        return abs(ux * vx + uy * vy) / (nu * nv) >= math.cos(math.radians(max_deg))   # undirected: either way along the line
    DOTCLS = set("motorway motorway_link trunk trunk_link primary primary_link secondary secondary_link tertiary tertiary_link unclassified".split())
    for wi, w in enumerate(wl):
        if w["tags"]["highway"] not in DOTCLS and not (CFG.get("dot_all_classes") and w["tags"]["highway"] in ROADS): continue
        g = w["geometry"]; smp = g[:: max(1, len(g) // 8)] + [g[-1]]; votes = {}
        for q in smp:
            p = (q["lon"], q["lat"]); best = (12, None, None)
            for dx in (-1, 0, 1):
                for dy in (-1, 0, 1):
                    for li, k in dg.get((int(p[0]*1000)+dx, int(p[1]*1000)+dy), ()):
                        dd = dseg2(p, dl[li]["coords"][k], dl[li]["coords"][k+1])
                        if dd < best[0]: best = (dd, li, k)
            if best[1] is not None:
                o = dl[best[1]]; votes.setdefault(o["mph"], []).append((o, best[2]))
        if votes and _len_m(g) < 150:
            # A short side street that meets a DOT road lies within 12 m of it near the junction and used to take the DOT road's
            # 45-55 mph (red stubs at junctions; scripts/islands.py found ~70). A short way only takes a DOT speed when it runs
            # along the DOT line (chord within 45 degrees of the matched DOT segment), not across it.
            ch = (g[-1]["lon"] - g[0]["lon"], g[-1]["lat"] - g[0]["lat"])
            votes = {m_: [(o, k) for o, k in v if dot_aligned(ch, (o["coords"][k+1][0] - o["coords"][k][0], o["coords"][k+1][1] - o["coords"][k][1]), 45)] for m_, v in votes.items()}
            votes = {m_: v for m_, v in votes.items() if v}
        votes = {m_: [o for o, k in v] for m_, v in votes.items()}
        if votes:
            mph_, vs = max(votes.items(), key=lambda x: (len(x[1]), x[0]))
            if len(vs) >= 0.6 * len(smp): DOT[wi] = vs[0]
    print("dot matched ways", len(DOT))
# ---- Official posted-speed sign points (research/regions/<id>.json "gis_signs") -> per-way speed ----
# Each entry: {"file": extract json {"signs": [{"id","mph","lon","lat"}...]}, "url": layer URL, "name": label prefix, "radius_m": 15}.
# A sign belongs to the ONE nearest way within radius_m. A way takes a speed only when its signs do not straddle 35 mph:
# all equal -> that speed; all <=35 -> the highest; all >35 -> the lowest. Mixed either side of 35 stays untouched (printed).
GP = {}; GP_SKIP = []; GP_ST = {}   # GP_ST: ways whose signs straddle 35 mph, decided per segment below
for gs in CFG.get("gis_signs", []):
    pts = json.load(open(os.path.join(ROOT, gs["file"])))["signs"]; R_ = gs.get("radius_m", 15)
    kxg, kyg = 111320 * math.cos(math.radians((S + N) / 2)), 110540; gg = {}
    for wi, w in enumerate(wl):
        if w["tags"]["highway"] not in ROADS: continue
        g = w["geometry"]
        for k in range(len(g) - 1):
            for cx in range(int(min(g[k]["lon"], g[k+1]["lon"]) * 1000) - 1, int(max(g[k]["lon"], g[k+1]["lon"]) * 1000) + 2):
                for cy in range(int(min(g[k]["lat"], g[k+1]["lat"]) * 1000) - 1, int(max(g[k]["lat"], g[k+1]["lat"]) * 1000) + 2): gg.setdefault((cx, cy), []).append((wi, k))
    def _dg(p, a, b):
        ax, ay, bx, by, px, py = a["lon"]*kxg, a["lat"]*kyg, b["lon"]*kxg, b["lat"]*kyg, p[0]*kxg, p[1]*kyg
        vx, vy = bx-ax, by-ay; L = vx*vx + vy*vy; u = max(0, min(1, ((px-ax)*vx + (py-ay)*vy) / L)) if L else 0
        return math.hypot(px-ax-u*vx, py-ay-u*vy)
    per = {}
    for pt in pts:
        best = (R_ + 1e-9, None)
        for wi, k in gg.get((int(pt["lon"] * 1000), int(pt["lat"] * 1000)), ()):
            dd = _dg((pt["lon"], pt["lat"]), wl[wi]["geometry"][k], wl[wi]["geometry"][k+1])
            if dd < best[0]: best = (dd, wi)
        if best[1] is not None: per.setdefault(best[1], []).append(pt)
    for wi, ps in per.items():
        ms = sorted({q["mph"] for q in ps})
        if len(ms) == 1: m_ = ms[0]
        elif ms[-1] <= 35: m_ = ms[-1]
        elif ms[0] > 35: m_ = ms[0]
        else: GP_ST[wi] = (ps, gs); GP_SKIP.append((wl[wi]["tags"].get("name"), ms, [q["id"] for q in ps])); continue
        ids = ", ".join(q["id"] for q in ps[:6]) + (" and %d more" % (len(ps) - 6) if len(ps) > 6 else "")
        rng = "" if len(ms) == 1 else " (signs read %s mph; shown at the %s)" % ("/".join(map(str, ms)), "highest" if m_ == ms[-1] else "lowest")
        GP.setdefault(wi, (m_, gs["url"], f'{gs["name"]}: {len(ps)} sign(s) within {R_} m read {m_} mph{rng}. Sign ids: {ids}. Extract: {gs["file"]}.', len(ps)))
print("official sign points: ways with a speed", len(GP), "skipped (signs straddle 35)", len(GP_SKIP), GP_SKIP[:12])
DES = {}   # wi -> (url,label): ordinance-designated cart streets
def _norm(x): return re.sub(r"[^a-z0-9 ]", "", x.lower().replace("avenue", "ave").replace("street", "st").replace("drive", "dr").replace("boulevard", "blvd").replace("road", "rd").replace("lane", "ln").replace("court", "ct").replace("circle", "cir").replace("west ", "w ").replace("east ", "e ").replace("saint ", "st "))
import difflib
for dsg in CFG.get("designated_names", []):
    nl = [_norm(n) for n in dsg["names"]]; bb = dsg["bbox"]
    for wi, w in enumerate(wl):
        nm_ = w["tags"].get("name")
        if not nm_ or w["tags"]["highway"] not in ROADS: continue
        q = w["geometry"][len(w["geometry"])//2]
        if not (bb[0] <= q["lat"] <= bb[2] and bb[1] <= q["lon"] <= bb[3]): continue
        n0 = _norm(nm_)
        if n0 in nl or (dsg.get("fuzzy") and difflib.get_close_matches(n0, nl, 1, dsg["fuzzy"])): DES[wi] = (dsg["url"], dsg["label"])
# Route-number designation (research/regions/<id>.json "designate_refs"): open only ways whose name or ref
# matches an official route class. A way with no route number is not designated. designate_max is the
# highest posted speed that can be marked (default 35, the golf-cart street cap).
DR = CFG.get("designate_refs")
if DR:
    rx = re.compile(DR["refs"]); skip = re.compile(DR["skip"]) if DR.get("skip") else None
    for wi, w in enumerate(wl):
        t = w["tags"]
        if t.get("highway") not in ROADS or str(t.get("highway", "")).startswith("motorway"): continue
        if t.get("expressway") == "yes": continue   # controlled-access; a statute that excludes those stays closed
        blob = ";".join(t.get(k, "") for k in ("name", "ref"))
        if skip and skip.search(blob): continue
        if rx.search(blob): DES[wi] = (DR["url"], DR["label"])
print("designated (ordinance list) ways", len(DES))
# Hand-entered posted limits by road name (research/regions/<id>.json "speed_names"), for main roads OSM doesn't tag:
# {"names": regex on name/ref, "mph": n, "url": source, "label": text, optional "highway": regex, "bbox": [S,W,N,E],
#  "north_of"/"south_of"/"east_of"/"west_of": the way's midpoint must be past that lat/lon,
#  "bboxes": [[S,W,N,E], ...] (midpoint inside any one), "poly": research/city_limits/<file>.json (midpoint inside)}. First match wins.
def _ring_of(f):
    gj = json.load(open(os.path.join(ROOT, "research/city_limits", f)))["geojson"]
    return gj["coordinates"][0] if gj["type"] == "Polygon" else max((p[0] for p in gj["coordinates"]), key=len)
def _inr(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i - 1][:2], ring[i][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
for o in CFG.get("speed_names", []):
    if "poly" in o: o["_ring"] = _ring_of(o["poly"])
for o in CFG.get("bans", []):   # per-segment bans may also carry "poly" (research/city_limits/<file>.json, segment midpoint inside) and "not_names" (regex: public roads that stay open)
    if "poly" in o: o["_ring"] = _ring_of(o["poly"])
def speed_name(t, mid):
    for o in CFG.get("speed_names", []):
        if not any(re.search(o["names"], t.get(k, "")) for k in ("name", "ref")): continue
        if "highway" in o and not re.search(o["highway"], t.get("highway", "")): continue
        la, lo = mid["lat"], mid["lon"]
        if "bbox" in o and not (o["bbox"][0] <= la <= o["bbox"][2] and o["bbox"][1] <= lo <= o["bbox"][3]): continue
        if "bboxes" in o and not any(b[0] <= la <= b[2] and b[1] <= lo <= b[3] for b in o["bboxes"]): continue
        if "poly" in o and not _inr(lo, la, o["_ring"]): continue
        if ("north_of" in o and la <= o["north_of"]) or ("south_of" in o and la >= o["south_of"]): continue
        if ("east_of" in o and lo <= o["east_of"]) or ("west_of" in o and lo >= o["west_of"]): continue
        return o
    return None
# Official county street-line speed layers (research/regions/<id>.json "gis_lines"), see scripts/gis_lines.py. Per segment, non-residential
# classes only: a layer speed over 35 closes the segment; at or under 35 sets the speed (confirm), and opens a closed one only when the
# segment was assumed (code 'i') and 2+ layer features agree. Independent evidence over 35 (OSM tag, Mapillary, Street View) is never overruled.
import gis_lines as _GL, urllib.parse
GLI = [(_GL.Index(os.path.join(ROOT, gl["extract"]), (S + N) / 2), gl) for gl in CFG.get("gis_lines", [])]
GL_CONFLICT = []; GL_SMALLDIFF = []
GL_NAMEMISS = {}
def gis_line_for(gcoords, hw, cur_mph, cur_code, osm_name=""):
    for ix_, gl in GLI:
        if not re.search(gl.get("classes", "^(primary|secondary|tertiary|unclassified)$"), hw): continue
        m_ = ix_.match(gcoords)
        if not m_: continue
        if not _GL.names_agree(osm_name, m_["names"]): GL_NAMEMISS[(osm_name, tuple(m_["names"]), m_["mph"])] = GL_NAMEMISS.get((osm_name, tuple(m_["names"]), m_["mph"]), 0) + 1; continue
        if m_["mph"] <= 35 and cur_mph is not None and cur_mph > 35:
            if cur_code != "i" or m_["n"] < 2:
                if cur_code in ("m", "o", "t", "s"): GL_CONFLICT.append((m_["names"], m_["mph"], cur_mph, cur_code))
                continue
        if m_["mph"] <= 35 and cur_mph is not None and cur_mph <= 35 and cur_mph != m_["mph"] and cur_code in ("m", "o", "t", "s"):
            GL_SMALLDIFF.append((m_["names"][0], m_["mph"], cur_mph, cur_code)); continue   # 25/30 layer values can be defaults: never lower or raise a sign-backed limit under 35
        nm_ = "/".join(m_["names"])[:60]
        # one source per road and speed (not per segment, to keep index.json small); the URL re-runs the layer query for that road
        qf_, sf_ = gl.get("name_field"), gl.get("speed_field")   # optional: link to the layer query for this road and speed
        qu_ = gl["url"] + "/query?" + urllib.parse.urlencode({"where": "%s='%s' AND %s=%d" % (qf_, m_["names"][0].replace("'", "''"), sf_, m_["mph"]), "outFields": "*", "f": "html"}) if qf_ and sf_ else gl["url"]
        return m_["mph"], qu_, f'{gl["name"]}: {nm_} posted {m_["mph"]} mph'
    return None
CONF = []
CHG = {"dot": 0, "dot_block": 0, "dot_open": 0, "desig_only_block": 0}
names, out, sources, sidx, nidx, nids = [], [], [], {}, {}, {}
stats = {"tagged": 0, "inferred": 0, "inferred_high": 0, "verified": 0, "mapillary": 0, "cartpath": 0, "designated": 0}
# Golf-cart-only bans (research/regions/<id>.json "cart_only_bans"): flag s[9] = 4, s[10] = source index of the ordinance.
# Each entry: url, label, and any of names (regex on name/ref), bbox [S, W, N, E], poly (research/city_limits/<file>.json),
# not_poly (list of city_limits files whose insides are excluded), min_mph (only pieces posted at or above it).
# scripts/apply_cart_only_bans.py applies the same entries to committed tiles when a rebuild would drift.
CBAN = CFG.get("cart_only_bans", [])
for b in CBAN:
    if "poly" in b:
        gj = json.load(open(os.path.join(ROOT, "research/city_limits", b["poly"])))["geojson"]
        b["_ring"] = gj["coordinates"][0] if gj["type"] == "Polygon" else max((p[0] for p in gj["coordinates"]), key=len)
    b["_not"] = []   # not_poly: carve-outs (e.g. a town inside a county blob that has its own cart rules)
    for f in b.get("not_poly", []):
        gj = json.load(open(os.path.join(ROOT, "research/city_limits", f)))["geojson"]
        b["_not"] += [gj["coordinates"][0]] if gj["type"] == "Polygon" else [p[0] for p in gj["coordinates"]]
def _in_poly(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i - 1][:2], ring[i][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c
WS, WOUT = {}, {}   # wi -> final (mph, src); wi -> indices into out
def src_i(url, label):
    if (url, label) not in sidx: sidx[(url, label)] = len(sources); sources.append([url, label])
    return sidx[(url, label)]
for wi, w in enumerate(wl):
    t = w["tags"]; hw = t["highway"]; si = -1
    s, src = classify(t)
    lban = None
    if hw in ROADS:
        mla, mlo = w["geometry"][len(w["geometry"])//2]["lat"], w["geometry"][len(w["geometry"])//2]["lon"]
        for b in CFG.get("bans", []):   # local ordinance / state-highway bans -> blocked for everyone (single rule)
            if b.get("per_segment"): continue   # decided per segment below (a way that is only partly banned)
            if not any(re.search(b["names"], t.get(k, "")) for k in ("name", "ref")): continue
            if "ways" in b and w["id"] not in b["ways"]: continue   # optional exact OSM way ids (e.g. a bridge OSM names after the road it carries)
            if "south_of" in b and mla >= b["south_of"]: continue
            if "north_of" in b and mla <= b["north_of"]: continue
            if "west_of" in b and mlo >= b["west_of"]: continue
            if "bbox" in b and not (b["bbox"][0] <= mla <= b["bbox"][2] and b["bbox"][1] <= mlo <= b["bbox"][3]): continue
            lban = b; break
    spn = speed_name(t, w["geometry"][len(w["geometry"])//2]) if hw in ROADS else None
    if w["id"] in OV:
        o = OV[w["id"]]; s, src = o["mph"], "verified"; si = src_i(o["url"], o["label"])
    elif lban:
        s, src = 99, "verified"; si = src_i(lban["url"], lban["label"])
    elif w["id"] in SVS:   # Street View posted sign (batches 2 and 4, RG): beats OSM/Mapillary/DOT/speed_names; never lifts a ban
        e = SVS[w["id"]]; s, src = e["mph"], "verified"; si = src_i(e["url"], e["label"]); SV_APPLIED.append(w["id"])
    elif spn:
        s, src = spn["mph"], "verified"; si = src_i(spn["url"], spn["label"]); CHG["speed_names"] = CHG.get("speed_names", 0) + 1
    elif wi in DOT and src == "tagged" and DOT[wi]["src"] == "FHWA" and (s > 35) != (DOT[wi]["mph"] > 35):
        g_ = w["geometry"][len(w["geometry"])//2]; CONF.append({"name": t.get("name") or t.get("ref"), "osm_mph": s, "fhwa_mph": DOT[wi]["mph"], "lat": round(g_["lat"], 5), "lon": round(g_["lon"], 5), "way": w["id"]})
    elif wi in GP and not (wi in DOT and not (wi in mly and mly[wi][2] >= 2)) and (GP[wi][0] > 35 or GP[wi][3] >= 2 or (s or 99) <= 35):   # opening a closed way needs 2+ agreeing signs   # county sign inventory; an FDOT/FHWA line on the same way still wins
        s, src = GP[wi][0], "verified"; si = src_i(GP[wi][1], GP[wi][2]); CHG["gis_signs"] = CHG.get("gis_signs", 0) + 1
    elif wi in DOT and not (wi in mly and mly[wi][2] >= 2):
        o = DOT[wi]; s0 = s; s, src = o["mph"], "verified"; si = src_i(o["url"], o["label"]); CHG["dot"] += 1
        if s0 <= 35 < s: CHG["dot_block"] += 1
        if s0 > 35 >= s: CHG["dot_open"] += 1
    elif hw not in ROADS:
        s, src = mph(t.get("maxspeed")) or 20, "cartpath"
    elif wi in mly and not ((s >= 40) != (mly[wi][0] >= 40) and mly[wi][2] < 2):
        s, src = mly[wi][0], "mapillary"; si = src_i(mly[wi][1], f"Mapillary: {mly[wi][2]} posted {s} mph sign(s) detected")
    if src not in ("verified", "cartpath") and t.get("golf_cart") in ("yes", "designated") and s <= 35: src = "designated"
    if wi in DES and src not in ("cartpath",) and s <= CFG.get("designate_max", 35) and not lban: src = "designated"; si = src_i(*DES[wi])
    if hw in ROADS and not lban and src not in ("designated", "cartpath") and w["id"] not in OV:
        mq = w["geometry"][len(w["geometry"])//2]
        for z in CFG.get("designated_only_zones", []):
            bb = z["bbox"]
            if bb[0] <= mq["lat"] <= bb[2] and bb[1] <= mq["lon"] <= bb[3]: s, src = 99, "verified"; si = src_i(z["url"], z["label"]); CHG["desig_only_block"] += 1; break
    stats[src] += 1
    nm = t.get("name") or t.get("ref") or ("Cart path" if src == "cartpath" else "")
    if src == "cartpath" and t.get("tunnel") in ("yes", "culvert"): nm += " (cart tunnel)"
    if src == "cartpath" and t.get("bridge") == "yes": nm += " (cart bridge)"
    if nm not in nidx: nidx[nm] = len(names); names.append(nm)
    g, nodes = w["geometry"], w["nodes"]; segs, cur = [], [0]
    for k in range(1, len(nodes)):
        cur.append(k)
        if cnt[nodes[k]] > 1 and k < len(nodes) - 1: segs.append(cur); cur = [k]
    segs.append(cur)
    nm2 = t.get("name", "") + "|" + t.get("ref", "")
    cflag = 0   # golf-cart flag: 1 banned, 2 designated by ordinance (<=35), 3 designated crossing stretch
    if src != "cartpath":
        if BAN and any(BAN.search(t.get(k, "")) for k in ("name", "ref")) and t.get("golf_cart") not in ("yes", "designated"): cflag = 1
        mlat = g[len(g)//2]["lat"]; mlon = g[len(g)//2]["lon"]
        for bn in CFG.get("cart_ban_north_of", []):
            if any(re.search(bn["names"], t.get(k, "")) for k in ("name", "ref")): cflag = 1 if mlat > bn["lat"] else 2
        ca = CFG.get("cart_allow_names")
        if ca and re.search(ca["names"], t.get("name", "")) and ca["bbox"][0] <= mlat <= ca["bbox"][2] and ca["bbox"][1] <= mlon <= ca["bbox"][3]: cflag = 2
        if wi in WW: cflag = WW[wi]
        if src == "verified" and t.get("golf_cart") in ("yes", "designated") and s <= 30 and cflag != 1: cflag = 2   # verified-speed cart-lane road
        if t.get("golf_cart") == "no": cflag = 1
        if lban: cflag = 1
    code = {"cartpath": "c", "designated": "d"}.get(src, src[0])
    WS[wi] = (s, src); WOUT[wi] = []
    GSEG = {}   # segment index -> (mph, url, label) from the official signs nearest that segment (ways whose signs straddle 35 mph)
    if wi in GP_ST and hw in ROADS and not lban and w["id"] not in OV and w["id"] not in SVS and not spn and not (wi in DOT and not (wi in mly and mly[wi][2] >= 2)):
        ps_, gs_ = GP_ST[wi]; kxs, kys = 111320 * math.cos(math.radians(g[0]["lat"])), 110540; byseg = {}
        def _ds(p, a, b):
            ax, ay, bx, by, px, py = a["lon"]*kxs, a["lat"]*kys, b["lon"]*kxs, b["lat"]*kys, p["lon"]*kxs, p["lat"]*kys
            vx, vy = bx-ax, by-ay; L = vx*vx + vy*vy; u = max(0, min(1, ((px-ax)*vx + (py-ay)*vy) / L)) if L else 0
            return math.hypot(px-ax-u*vx, py-ay-u*vy)
        for q in ps_:
            bi = min(range(len(segs)), key=lambda si_: min(_ds(q, g[segs[si_][k]], g[segs[si_][k+1]]) for k in range(len(segs[si_]) - 1)) if len(segs[si_]) > 1 else 1e9)
            byseg.setdefault(bi, []).append(q)
        for bi, qs in byseg.items():
            ms = sorted({q["mph"] for q in qs})
            if len(ms) > 1 and ms[0] <= 35 < ms[-1]: continue
            m_ = ms[0] if ms[0] > 35 else ms[-1]
            ids = ", ".join(q["id"] for q in qs[:6]) + (" and %d more" % (len(qs) - 6) if len(qs) > 6 else "")
            rng = "" if len(ms) == 1 else " (signs read %s mph)" % "/".join(map(str, ms))
            if m_ <= 35 and len(qs) < 2 and (s or 99) > 35: continue   # opening a closed stretch needs 2+ agreeing signs
            GSEG[bi] = (m_, gs_["url"], f'{gs_["name"]}: {len(qs)} sign(s) on this segment read {m_} mph{rng}. Sign ids: {ids}. Extract: {gs_["file"]}.')
    for sgi, sg in enumerate(segs):
        sflag = cflag
        if XING and src != "cartpath" and any(near(g[k]["lat"], g[k]["lon"]) for k in sg) and (cflag == 1 or (s or 99) > 35 or classify(t)[1] == "inferred_high"):
            sflag = 3; stats["crossing_segs"] = stats.get("crossing_segs", 0) + 1
            for k in sg:
                if near(g[k]["lat"], g[k]["lon"]): XN.add(nodes[k])
        stats["cart_banned"] = stats.get("cart_banned", 0) + (sflag == 1); stats["cart_ordinance"] = stats.get("cart_ordinance", 0) + (sflag == 2)
        pts = simplify([[round(g[k]["lon"], 5), round(g[k]["lat"], 5)] for k in sg])
        ow = 1 if t.get("oneway") in ("yes", "1") else (-1 if t.get("oneway") == "-1" else 0)
        if t.get("junction") == "roundabout" and ow == 0: ow = 1
        ss, ssi, scode = s, si, code
        if GLI and hw in ROADS and not lban and w["id"] not in OV and w["id"] not in SVS and not (spn and speed_name(t, g[sg[len(sg)//2]])) and not (wi in DOT and not (wi in mly and mly[wi][2] >= 2)) and src != "cartpath":
            gl_ = gis_line_for([(g[k]["lon"], g[k]["lat"]) for k in sg], hw, ss, scode, t.get("name", ""))
            if gl_: ss, ssi, scode = gl_[0], src_i(gl_[1], gl_[2]), "v"; CHG["gis_lines"] = CHG.get("gis_lines", 0) + 1
        if hw in ROADS and not lban and w["id"] not in OV:   # per-segment bans: only the stretch of the way inside the banned range
            q_ = g[sg[len(sg)//2]]
            for b in CFG.get("bans", []):
                if not b.get("per_segment") or not any(re.search(b["names"], t.get(k, "")) for k in ("name", "ref")): continue
                if ("south_of" in b and q_["lat"] >= b["south_of"]) or ("north_of" in b and q_["lat"] <= b["north_of"]): continue
                if "bbox" in b and not (b["bbox"][0] <= q_["lat"] <= b["bbox"][2] and b["bbox"][1] <= q_["lon"] <= b["bbox"][3]): continue
                if "poly" in b and not _inr(q_["lon"], q_["lat"], b["_ring"]): continue
                if "not_names" in b and any(re.search(b["not_names"], t.get(k, "")) for k in ("name", "ref")): continue
                if "only_codes" in b and scode not in b["only_codes"]: continue   # e.g. ["i"]: only stretches with no posted limit of their own
                if "max_mph" in b and ss > b["max_mph"]: continue   # e.g. 25: only the pieces that would otherwise read as cart-legal
                ss, ssi, sflag, scode = 99, src_i(b["url"], b["label"]), 1, "v"; stats["seg_banned"] = stats.get("seg_banned", 0) + 1; break
        if hw in ROADS and src != "cartpath" and sflag not in (1, 3) and CBAN:   # golf-cart-only local bans (flag 4): LSVs unaffected; a posted sign never lifts it
            q_ = g[sg[len(sg)//2]]
            for b in CBAN:
                if "names" in b and not any(re.search(b["names"], t.get(k, "")) for k in ("name", "ref")): continue
                if "ways" in b and w["id"] not in b["ways"]: continue   # optional exact OSM way ids
                if "bbox" in b and not (b["bbox"][0] <= q_["lat"] <= b["bbox"][2] and b["bbox"][1] <= q_["lon"] <= b["bbox"][3]): continue
                if "poly" in b and not _in_poly(q_["lon"], q_["lat"], b["_ring"]): continue
                if any(_in_poly(q_["lon"], q_["lat"], r_) for r_ in b["_not"]): continue
                if "min_mph" in b and not (ss is not None and ss != 99 and ss >= b["min_mph"]): continue   # town caps carts lower than the state (e.g. 26: only roads posted over 25)
                sflag, cbi = 4, src_i(b["url"], b["label"]); stats["cart_only_banned"] = stats.get("cart_only_banned", 0) + 1; break
        if spn and src == "verified" and w["id"] not in OV and not lban:   # a long way can span two posted zones: decide per segment
            o2 = speed_name(t, g[sg[len(sg)//2]])
            if o2: ss, ssi = o2["mph"], src_i(o2["url"], o2["label"])
        if hw in ROADS and src != "cartpath" and sflag != 1 and w["id"] not in OV:   # segment_speeds: a hand-entered limit for just the stretch inside bbox (a way can span two limits); never overrides a ban
            q_ = g[sg[len(sg)//2]]
            for b in CFG.get("segment_speeds", []):
                if not any(re.search(b["names"], t.get(k, "")) for k in ("name", "ref")): continue
                if not (b["bbox"][0] <= q_["lat"] <= b["bbox"][2] and b["bbox"][1] <= q_["lon"] <= b["bbox"][3]): continue
                ss, ssi, scode = b["mph"], src_i(b["url"], b["label"]), "v"; stats["segment_speeds"] = stats.get("segment_speeds", 0) + 1; break
        if sgi in GSEG: ss, ssi, scode = GSEG[sgi][0], src_i(GSEG[sgi][1], GSEG[sgi][2]), "v"; CHG["gis_signs_seg"] = CHG.get("gis_signs_seg", 0) + 1
        WOUT[wi].append(len(out))
        if scode == "t" and _TO.explicit(t): EXPL.append(len(out))
        out.append([nidx[nm], hw, ss, scode, ow, nids.setdefault(nodes[sg[0]], len(nids)), nids.setdefault(nodes[sg[-1]], len(nids)), pts] + ([ssi, 4, cbi] if sflag == 4 else [ssi, sflag] if sflag else [ssi] if ssi >= 0 else []))
# ---- Roundabouts: OSM rarely tags maxspeed on the ring itself, so an untagged major-class ring (secondary etc.)
# fell to 99 "inferred_high" and showed red even when every approach is posted <=35. A ring with no limit of its own
# takes the HIGHEST known limit among its connecting roads (conservative: a ring touching a 40+ road stays red). ----
# Same-road islands first (scripts/islands.py), so roundabouts/turn lanes next to a healed piece see its limit; again at the end.
import islands as _ISL
_HEAL0 = _ISL.heal(out, names, sources); _ISL.sync_ws(out, WOUT, WS)
from build_data_lib import roundabout_inherit
RBX = roundabout_inherit(wl, WS, lambda w: w["tags"]["highway"] in ROADS)
for wi, (nmph, rcode) in RBX["set"].items():
    for i in WOUT[wi]: out[i][2] = nmph; out[i][3] = rcode
stats["roundabout_inherited"] = len(RBX["set"]); CHG["roundabout_rings"] = RBX["rings"]; CHG["roundabout_rings_opened"] = RBX["opened"]
print("roundabouts", {k: v for k, v in RBX.items() if k not in ("set", "log")})
# ---- Short turn/slip lanes (*_link) with no limit: same safe rule (highest connecting limit; stays red near 40+/banned/unknown roads) ----
from build_data_lib import link_inherit
for wi, (nmph, rcode) in RBX["set"].items(): WS[wi] = (nmph, "roundabout")
LKX = link_inherit(wl, WS, lambda w: w["tags"]["highway"] in ROADS)
for wi, (nmph, lcode) in LKX["set"].items():
    WS[wi] = (nmph, "link")
    for i in WOUT[wi]: out[i][2] = nmph; out[i][3] = lcode
stats["link_inherited"] = len(LKX["set"])
print("turn lanes", {k: v for k, v in LKX.items() if k not in ("set", "log")})
if os.environ.get("RB_DEBUG"): json.dump(LKX["log"], open("/tmp/lk_%s.json" % RID, "w"), indent=0)
from build_data_lib import validate_rings
_re, _rw = validate_rings(wl, WS, RBX)
for x in _rw: print("  warn: roundabout left without a limit", x["lat"], x["lon"], x.get("name"), "-", x["result"])
if _re:
    for x in _re: print("  ERROR: roundabout still unknown but all approaches <=35:", x["lat"], x["lon"], x.get("name"))
    if os.environ.get("VALIDATE") != "warn": sys.exit("roundabout validation failed (VALIDATE=warn to override)")
if os.environ.get("RB_DEBUG"): json.dump(RBX["log"], open("/tmp/rb_%s.json" % RID, "w"), indent=0)
# ---- Same-road red islands (scripts/islands.py): a short piece of a road with no limit of its own, or with one source that
# disagrees with the same road posted <=35 on both sides, can't turn that road red on its own. Runs last, on the final segments. ----
import islands as _ISL
_HEAL = _HEAL0 + _ISL.heal(out, names, sources)
stats["same_road_gap"] = sum(c["code"] == "n" for c in _HEAL); stats["same_road_disagree"] = sum(c["code"] == "q" for c in _HEAL)
for c in _HEAL: print("  same-road island healed:", c)
print("street view signs applied", len(SV_APPLIED), "of", len(SVS), "conflicts kept official", SV_CONFLICT)
# ---- Trusted OSM (scripts/trusted_osm.py): relabel 't' -> 'o' where the tag matches an adjacent real source. Speed unchanged. ----
stats["trusted_osm"] = _TO.mark(out, EXPL); print("trusted OSM ('o') segments", stats["trusted_osm"])
POLY = CFG.get("poly") or [[W, N], [E, N], [E, S], [W, S]]
meta = {"bbox": [S, W, N, E], "generated": time.strftime("%Y-%m-%d"), "ways": len(wl), "segments": len(out), "stats": stats, "poly": POLY, "region": RID, "unverified": CFG.get("unverified", []), "changes": CHG, "dot_conflicts": CONF, "xnodes": sorted(nids[n] for n in XN if n in nids), "crossings": XING}
TS = 0.1; tiles = {}
for sg in out:
    p = sg[7][0]; tiles.setdefault(f"{math.floor(p[0]/TS)}_{math.floor(p[1]/TS)}", []).append(sg)
td = os.path.join(OUT, "tiles"); os.makedirs(td, exist_ok=True)
for f in os.listdir(td): os.remove(os.path.join(td, f))
raw = gz = 0
for k, sg in tiles.items():
    x = json.dumps(sg, separators=(",", ":")); raw += len(x); gz += len(gzip.compress(x.encode())); open(os.path.join(td, k + ".json"), "w").write(x)
meta["tileSize"] = TS; meta["tiles"] = sorted(tiles)
idx = json.dumps({"meta": meta, "names": names, "sources": sources}, separators=(",", ":")); open(os.path.join(OUT, "index.json"), "w").write(idx)
pp = os.path.join(ROOT, "cache", RID + "_osm_pois.json")
pois = json.load(open(pp)) if os.path.exists(pp) else []
pj = json.dumps(pois, separators=(",", ":")); open(os.path.join(OUT, "pois.json"), "w").write(pj)
if GLI: print("gis_lines: name mismatches skipped:", sorted(GL_NAMEMISS.items(), key=lambda kv: -kv[1])[:30])
if GLI: print("gis_lines: layer differs from a sign/tag-backed limit but both are <=35 (kept as is):", len(GL_SMALLDIFF), sorted({(n, m, c, k) for n, m, c, k in GL_SMALLDIFF})[:20])
if GLI: print("gis_lines: %d segments set from the county layer; %d segments where the layer (<=35) disagrees with independent evidence over 35 (kept closed): %s" % (CHG.get("gis_lines", 0), len(GL_CONFLICT), sorted({(n[0], m, c, k) for n, m, c, k in GL_CONFLICT})[:40]))
print(json.dumps(stats), "tiles", len(tiles), "raw MB %.2f gz MB %.2f index KB %.1f (gz %.1f) pois KB %.1f (gz %.1f)" % (raw/1e6, gz/1e6, len(idx)/1e3, len(gzip.compress(idx.encode()))/1e3, len(pj)/1e3, len(gzip.compress(pj.encode()))/1e3))
def gis_paths_missing(data_dir, extract_path):
    """Pieces of a gis_paths extract that data_dir does not hold with the extract's credited source (empty list: all present).
    Same keys as scripts/add_gis_paths.py: source [source, label + ", retrieved " + retrieved] at segment field 8, name = path_id."""
    import glob as _glob
    ext = json.load(open(extract_path))
    ix = json.load(open(os.path.join(data_dir, "index.json")))
    src = [ext["source"], ext["label"] + ", retrieved " + ext["retrieved"]]
    if src not in ix["sources"]: return ["source not in index.json: " + src[1]]
    si = ix["sources"].index(src)
    want = [pc["path_id"] if pc.get("path_id") and pc["path_id"] != "0000" else "Cart path" for pc in ext["pieces"]]
    have = []
    for f in _glob.glob(os.path.join(data_dir, "tiles", "*.json")):
        have += [ix["names"][s[0]] for s in json.load(open(f)) if len(s) > 8 and s[8] == si and s[3] == "c"]
    missing = []
    for nm in sorted(set(want)):
        if have.count(nm) < want.count(nm): missing.append("%s (%d of %d)" % (nm, have.count(nm), want.count(nm)))
    return missing


# ---- official cart path pieces (research/regions/<id>.json "gis_paths"): a rebuild from OSM drops them, so add them back here ----
if CFG.get("gis_paths"):
    import subprocess
    _gp = CFG["gis_paths"]
    print("gis_paths: running %s %s %s on %s" % (_gp["tool"], RID, _gp["extract"], OUT))
    _rc = subprocess.call([sys.executable, os.path.join(ROOT, _gp["tool"]), RID, os.path.join(ROOT, _gp["extract"])],
                          env=dict(os.environ, GCM_OUT_DIR=OUT))
    if _rc: sys.exit("gis_paths: %s failed (exit %d) for %s" % (_gp["tool"], _rc, RID))
if CFG.get("gis_paths"):
    # Runs whether or not the step above did: a build that lost the city pieces stops here instead of writing them away.
    _gis_missing = gis_paths_missing(OUT, os.path.join(ROOT, CFG["gis_paths"]["extract"]))
    if _gis_missing: sys.exit("gis_paths: %s is missing city GIS cart path pieces (%s): %s" % (RID, CFG["gis_paths"]["tool"], "; ".join(_gis_missing)))
# ---- post-build data validation (red islands vs baseline, ring codes); VALIDATE=warn to report only ----
import validate_data as _VD
if _VD.main([RID]) and os.environ.get("VALIDATE") != "warn": sys.exit("data validation failed for " + RID)
