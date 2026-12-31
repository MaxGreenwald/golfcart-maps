#!/usr/bin/env python3
"""Build public/data/<id>/golf_maps.json from OpenStreetMap golf geometry.

usage: python3 scripts/build_golf_maps.py [region_id ...]
No ids builds every region that already has public/data/<id>/golf.json.

Each file is lazy-loaded by the map (zoom 15 or a course tap). Coordinates
are rounded and simplified so a town stays small. A course is kept only
when OSM has at least one hole, green, fairway, or on-course cart path
near that course pin.

Hole ways use golf=hole. The hole number is the ref tag, then the first
number in name. par is copied when OSM tags it. Greens are golf=green,
fairways golf=fairway. Cart paths are golf=cartpath, plus highway=path
with golf_cart=yes or designated.

Refresh one town after golf.json exists:
  python3 scripts/build_golf.py sd
  python3 scripts/build_golf_maps.py sd

Overpass replies are cached in cache/golf_maps/. Delete a cache file to
refetch that box.
"""
import datetime, json, math, os, re, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
CACHE = os.path.join(ROOT, "cache", "golf_maps")
EP = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
UA = "GolfCartMaps/1.0 (golf course maps)"
NEAR_M = 2200
PAD = 0.02
ROUND = 5
LINE_TOL = 0.00006
RING_TOL = 0.00004
MAX_PTS = 48
HOLE_REF = re.compile(r"(\d{1,2})")
CART_OK = {"yes", "designated"}


def meters(a, b):
    lat1, lon1 = a
    lat2, lon2 = b
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return math.hypot(x, y) * 6371000


def rnd(lat, lon):
    return [round(float(lon), ROUND), round(float(lat), ROUND)]


def flat(pts):
    out = []
    for lon, lat in pts:
        out.append(lon)
        out.append(lat)
    return out


def simplify(pts, tol):
    if len(pts) < 3:
        return pts
    a, b = pts[0], pts[-1]
    dmax, idx = 0, 0
    dx, dy = b[0] - a[0], b[1] - a[1]
    span = dx * dx + dy * dy
    for i in range(1, len(pts) - 1):
        p = pts[i]
        d = abs(dy * (p[0] - a[0]) - dx * (p[1] - a[1])) / math.sqrt(span) if span else math.hypot(p[0] - a[0], p[1] - a[1])
        if d > dmax:
            dmax, idx = d, i
    if dmax > tol:
        return simplify(pts[: idx + 1], tol)[:-1] + simplify(pts[idx:], tol)
    return [a, b]


def cap_pts(pts):
    if len(pts) <= MAX_PTS:
        return pts
    step = (len(pts) - 1) / (MAX_PTS - 1)
    out = [pts[round(i * step)] for i in range(MAX_PTS - 1)]
    out.append(pts[-1])
    return out


def clean_line(coords, closed=False):
    pts = []
    for lat, lon in coords:
        pair = rnd(lat, lon)
        if not pts or pts[-1] != pair:
            pts.append(pair)
    if len(pts) < (4 if closed else 2):
        return None
    pts = cap_pts(simplify(pts, RING_TOL if closed else LINE_TOL))
    if closed and pts[0] != pts[-1]:
        pts.append(pts[0])
    if len(pts) < (4 if closed else 2):
        return None
    return pts


def geom_of_way(el):
    geom = el.get("geometry") or []
    return [(p["lat"], p["lon"]) for p in geom if "lat" in p and "lon" in p]


def geom_of_relation(el):
    rings = []
    for mem in el.get("members") or []:
        if mem.get("role") not in ("outer", "", None):
            continue
        geom = mem.get("geometry") or []
        coords = [(p["lat"], p["lon"]) for p in geom if "lat" in p and "lon" in p]
        if coords:
            rings.append(coords)
    return rings


def centroid(coords):
    if not coords:
        return None
    return (sum(p[0] for p in coords) / len(coords), sum(p[1] for p in coords) / len(coords))


def hole_number(tags):
    raw = (tags.get("ref") or "").strip()
    if raw.isdigit():
        n = int(raw)
        return n if 1 <= n <= 36 else None
    found = HOLE_REF.search(tags.get("name") or "")
    if found:
        n = int(found.group(1))
        return n if 1 <= n <= 36 else None
    return None


def hole_par(tags):
    raw = (tags.get("par") or "").strip()
    if raw.isdigit():
        n = int(raw)
        return n if 3 <= n <= 6 else None
    return None


def kind_of(tags):
    golf = (tags.get("golf") or "").strip()
    if golf == "hole":
        return "hole"
    if golf == "green":
        return "green"
    if golf == "fairway":
        return "fairway"
    if golf == "cartpath":
        return "path"
    if tags.get("highway") == "path" and (tags.get("golf_cart") or "") in CART_OK:
        return "path"
    return None


def feature_coords(el):
    if el.get("type") == "way":
        coords = geom_of_way(el)
        return [coords] if coords else []
    if el.get("type") == "relation":
        return geom_of_relation(el)
    return []


def nearest_course(point, courses):
    best, best_d = None, NEAR_M
    for course in courses:
        d = meters(point, (course["lat"], course["lon"]))
        if d < best_d:
            best, best_d = course, d
    return best


def empty_course():
    return {"bbox": None, "holes": [], "greens": [], "fairways": [], "paths": []}


def grow_bbox(box, pts):
    for lon, lat in pts:
        if box is None:
            box = [lat, lon, lat, lon]
        else:
            box[0] = min(box[0], lat)
            box[1] = min(box[1], lon)
            box[2] = max(box[2], lat)
            box[3] = max(box[3], lon)
    return box


def maps_for_region(elements, courses, generated):
    """Assign OSM golf geometry to the nearest course pin in this town."""
    by_id = {c["id"]: empty_course() for c in courses}
    seen_holes = {c["id"]: set() for c in courses}
    for el in elements:
        tags = el.get("tags") or {}
        kind = kind_of(tags)
        if not kind:
            continue
        rings = feature_coords(el)
        if not rings:
            continue
        point = centroid(rings[0])
        if not point:
            continue
        course = nearest_course(point, courses)
        if not course:
            continue
        slot = by_id[course["id"]]
        if kind == "hole":
            line = clean_line(rings[0], closed=False)
            if not line:
                continue
            n = hole_number(tags)
            if n is None or n in seen_holes[course["id"]]:
                continue
            seen_holes[course["id"]].add(n)
            par = hole_par(tags) or 0
            slot["holes"].append([n, par, flat(line)])
            slot["bbox"] = grow_bbox(slot["bbox"], line)
        elif kind in ("green", "fairway"):
            key = "greens" if kind == "green" else "fairways"
            for ring in rings:
                poly = clean_line(ring, closed=True)
                if not poly:
                    continue
                slot[key].append(flat(poly))
                slot["bbox"] = grow_bbox(slot["bbox"], poly)
        else:
            for ring in rings:
                line = clean_line(ring, closed=False)
                if not line:
                    continue
                slot["paths"].append(flat(line))
                slot["bbox"] = grow_bbox(slot["bbox"], line)
    kept = {}
    for cid, slot in by_id.items():
        if not (slot["holes"] or slot["greens"] or slot["fairways"] or slot["paths"]):
            continue
        slot["holes"].sort(key=lambda h: h[0])
        packed = {}
        if slot["bbox"]:
            packed["b"] = [round(v, ROUND) for v in slot["bbox"]]
        if slot["holes"]:
            packed["h"] = slot["holes"]
        if slot["greens"]:
            packed["g"] = slot["greens"]
        if slot["fairways"]:
            packed["f"] = slot["fairways"]
        if slot["paths"]:
            packed["p"] = slot["paths"]
        kept[cid] = packed
    return {
        "source": "OpenStreetMap",
        "generated": generated,
        "courses": kept,
    }


def _overpass(query):
    last = None
    body = urllib.parse.urlencode({"data": query}).encode()
    for attempt in range(len(EP) * 2):
        ep = EP[attempt % len(EP)]
        try:
            req = urllib.request.Request(ep, data=body, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=150) as resp:
                data = json.load(resp)
            if data.get("remark") and not data.get("elements"):
                raise RuntimeError(data.get("remark"))
            return data.get("elements") or []
        except Exception as exc:
            last = exc
            print("retry", ep, type(exc).__name__, exc, flush=True)
            time.sleep(min(20, 3 * (attempt + 1)))
    raise SystemExit("Overpass failed: %s" % last)


def _query(box):
    s, w, n, e = box
    bb = "%.5f,%.5f,%.5f,%.5f" % (s, w, n, e)
    return (
        "[out:json][timeout:120];("
        'way["golf"="hole"](%s);'
        'way["golf"="green"](%s);'
        'relation["golf"="green"](%s);'
        'way["golf"="fairway"](%s);'
        'relation["golf"="fairway"](%s);'
        'way["golf"="cartpath"](%s);'
        'way["highway"="path"]["golf_cart"~"^(yes|designated)$"](%s);'
        ");out geom;"
    ) % (bb, bb, bb, bb, bb, bb, bb)


def fetch_box(box, depth=0):
    os.makedirs(CACHE, exist_ok=True)
    s, w, n, e = box
    path = os.path.join(CACHE, "box_%.3f_%.3f_%.3f_%.3f.json" % (s, w, n, e))
    if os.path.exists(path) and os.path.getsize(path) > 2:
        return json.load(open(path, encoding="utf-8"))
    try:
        elements = _overpass(_query(box))
    except SystemExit:
        if depth >= 3 or ((n - s) < 0.25 and (e - w) < 0.25):
            raise
        mid_lat, mid_lon = (s + n) / 2, (w + e) / 2
        parts = [
            (s, w, mid_lat, mid_lon), (s, mid_lon, mid_lat, e),
            (mid_lat, w, n, mid_lon), (mid_lat, mid_lon, n, e),
        ]
        elements = []
        for part in parts:
            elements.extend(fetch_box(part, depth + 1))
        return elements
    json.dump(elements, open(path, "w"), separators=(",", ":"))
    print("fetched", path, len(elements), flush=True)
    return elements


def region_box(region):
    s, w, n, e = region["bbox"]
    return (s - PAD, w - PAD, n + PAD, e + PAD)


def load_courses(rid):
    path = os.path.join(ROOT, "public", "data", rid, "golf.json")
    if not os.path.exists(path):
        return []
    doc = json.load(open(path, encoding="utf-8"))
    return [c for c in (doc.get("courses") or []) if isinstance(c, dict) and c.get("id")]


def write_maps(rid, doc):
    out = os.path.join(ROOT, "public", "data", rid, "golf_maps.json")
    json.dump(doc, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
    open(out, "a").write("\n")
    return out


def main(argv):
    regions = json.load(open(os.path.join(ROOT, "public", "data", "regions.json"), encoding="utf-8"))
    want = [a for a in argv if not a.startswith("--")]
    if want:
        regions = [r for r in regions if r["id"] in want]
        missing = sorted(set(want) - {r["id"] for r in regions})
        if missing:
            raise SystemExit("unknown region " + ", ".join(missing))
    generated = datetime.date.today().isoformat()
    for region in regions:
        courses = load_courses(region["id"])
        if not courses:
            print(region["id"], "no courses", flush=True)
            continue
        print("fetch", region["id"], flush=True)
        elements = fetch_box(region_box(region))
        doc = maps_for_region(elements, courses, generated)
        write_maps(region["id"], doc)
        print(region["id"], "mapped", len(doc["courses"]), "of", len(courses), flush=True)
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main(sys.argv[1:]))
