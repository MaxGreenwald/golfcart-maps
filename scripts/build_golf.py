#!/usr/bin/env python3
"""Build public/data/<id>/golf.json from OpenStreetMap golf courses.

usage: python3 scripts/build_golf.py [region_id ...]
No ids builds every region in public/data/regions.json.

New regions: run this after the roads exist. Then read each course's public
page for personal-cart rules (allowed or fleet carts only, tire-size limits,
trail fee, cart parking) and record a checked policy in
research/golf_policies.json with source_url and checked_date. Leave a course
unknown until that page is checked. Do not guess.

A course id is osm:w<way>, osm:r<relation>, or osm:n<node>. Same-name
polygons within about 4 km in one region collapse to one pin (relation, then
way, then node). Policies are matched on the id that remains.
"""
import datetime, json, math, os, re, time, urllib.parse, urllib.request

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "..")
POLICIES = os.path.join(ROOT, "research", "golf_policies.json")
CACHE = os.path.join(ROOT, "cache", "golf")
EP = [
    "https://overpass.openstreetmap.fr/api/interpreter",
    "https://overpass.osm.ch/api/interpreter",
    "https://overpass-api.de/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
UA = "GolfCartMaps/1.0 (golf course layer)"
PREFIX = {"way": "w", "relation": "r", "node": "n"}
TYPE_RANK = {"relation": 3, "way": 2, "node": 1}
SAME_NAME_M = 4000
SKIP_GOLF = {"miniature", "disc_golf", "driving_range", "indoor", "practice", "abandoned"}
GENERIC = {
    "golf", "course", "club", "golf course", "golf club", "country club",
    "municipal golf course", "public golf course", "the golf course",
}
SKIP_NAME = re.compile(
    r"mini(?:ature)?[\s-]*golf|mini[\s-]?golf|putt[\s-]?putt|disc[\s-]*golf|"
    r"driving[\s-]*range|top[\s-]?golf|golf[\s-]*practice|"
    r"pitch\s*(?:&|and)\s*putt|putting\s+course|chip\s*(?:&|and)\s*putt|"
    r"golf\s+range|learning\s+center|test\s+course",
    re.I,
)
POLICY_FIELDS = (
    "personal_cart_policy", "tire_rules", "trail_fee", "cart_parking_available",
    "notes", "source_url", "checked_date",
)


def norm_name(name):
    s = name.lower().replace("&", " and ")
    s = re.sub(r"[^a-z0-9]+", " ", s)
    s = re.sub(r"\s+", " ", s).strip()
    if s.startswith("the "):
        s = s[4:]
    return s


def name_parts(tags):
    raw = (tags.get("name") or tags.get("name:en") or "").strip()
    return [p.strip() for p in raw.split(";") if p.strip()]


def good_names(tags):
    golf = (tags.get("golf") or "").strip()
    if golf in SKIP_GOLF:
        return []
    if tags.get("abandoned") in ("yes", "golf_course") or tags.get("disused") == "yes":
        return []
    if tags.get("demolished") == "yes":
        return []
    out = []
    for part in name_parts(tags):
        if SKIP_NAME.search(part):
            continue
        key = norm_name(part)
        if len(key) < 3 or key in GENERIC:
            continue
        out.append(part)
    return out


def keep_element(el):
    return el.get("type") in PREFIX and bool(good_names(el.get("tags") or {}))


def _http(value):
    text = (value or "").strip().split()[0] if isinstance(value, str) else ""
    return text if text.startswith(("http://", "https://")) else None


def website_of(tags):
    for key in ("website", "contact:website", "url"):
        found = _http(tags.get(key))
        if found:
            return found
    return None


def phone_of(tags):
    for key in ("phone", "contact:phone", "contact:mobile"):
        raw = tags.get(key)
        if isinstance(raw, str) and raw.strip():
            return raw.split(";")[0].strip()[:40]
    return None


def center_of(el):
    if el.get("lat") is not None and el.get("lon") is not None:
        return float(el["lat"]), float(el["lon"])
    bounds = el.get("bounds") or {}
    if "minlat" in bounds and "minlon" in bounds:
        return (bounds["minlat"] + bounds["maxlat"]) / 2, (bounds["minlon"] + bounds["maxlon"]) / 2
    center = el.get("center") or {}
    if "lat" in center and "lon" in center:
        return float(center["lat"]), float(center["lon"])
    return None


def bounds_of(el):
    bounds = el.get("bounds") or {}
    if "minlat" in bounds and "minlon" in bounds:
        return (bounds["minlat"], bounds["minlon"], bounds["maxlat"], bounds["maxlon"])
    point = center_of(el)
    if not point:
        return None
    lat, lon = point
    return (lat, lon, lat, lon)


def intersects(course_box, region_box):
    """Both boxes are (south, west, north, east)."""
    return (course_box[0] <= region_box[2] and region_box[0] <= course_box[2]
            and course_box[1] <= region_box[3] and region_box[1] <= course_box[3])


def meters(a, b):
    lat1, lon1 = a
    lat2, lon2 = b
    x = math.radians(lon2 - lon1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return math.hypot(x, y) * 6371000


def element_id(el):
    return "osm:%s%d" % (PREFIX[el["type"]], int(el["id"]))


def _rank(el):
    tags = el.get("tags") or {}
    return (
        TYPE_RANK.get(el["type"], 0),
        1 if website_of(tags) else 0,
        1 if phone_of(tags) else 0,
        -int(el["id"]),
    )


def dedupe(candidates):
    """Collapse same-name polygons that sit on one course. Far same names stay separate."""
    parent = list(range(len(candidates)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for i in range(len(candidates)):
        for j in range(i + 1, len(candidates)):
            if not (candidates[i]["names"] & candidates[j]["names"]):
                continue
            if meters(candidates[i]["point"], candidates[j]["point"]) > SAME_NAME_M:
                continue
            a, b = find(i), find(j)
            if a != b:
                parent[b] = a
    groups = {}
    for i, cand in enumerate(candidates):
        groups.setdefault(find(i), []).append(cand)
    return [max(group, key=lambda cand: _rank(cand["el"])) for group in groups.values()]


def load_policies(path=None):
    path = path or POLICIES
    if not os.path.exists(path):
        return {}
    raw = json.load(open(path, encoding="utf-8"))
    out = {}
    if isinstance(raw, dict):
        for key, value in raw.items():
            if isinstance(key, str) and not key.startswith("_") and isinstance(value, dict):
                out[key] = value
    return out


def apply_policy(course, policy):
    if not policy:
        return course
    course["personal_cart_policy"] = policy.get("personal_cart_policy") or "unknown"
    for key in ("tire_rules", "trail_fee", "notes", "source_url", "checked_date"):
        value = policy.get(key)
        course[key] = value if value not in ("", None) else None
    parking = policy.get("cart_parking_available") if "cart_parking_available" in policy else None
    course["cart_parking_available"] = parking if isinstance(parking, bool) else None
    return course


def courses_for_region(elements, bbox, policies, generated):
    """Courses whose bounds touch bbox, with policies merged and same-name polygons collapsed."""
    candidates = []
    seen = set()
    for el in elements:
        if not keep_element(el):
            continue
        ident = (el.get("type"), el.get("id"))
        if ident in seen:
            continue
        box = bounds_of(el)
        point = center_of(el)
        if not box or not point or not intersects(box, tuple(bbox)):
            continue
        seen.add(ident)
        names = good_names(el.get("tags") or {})
        candidates.append({
            "el": el,
            "point": point,
            "names": {norm_name(part) for part in names},
            "display": max(names, key=len),
        })
    courses = []
    for cand in dedupe(candidates):
        tags = cand["el"].get("tags") or {}
        lat, lon = cand["point"]
        course = {
            "id": element_id(cand["el"]),
            "name": cand["display"],
            "lat": round(lat, 5),
            "lon": round(lon, 5),
            "website": website_of(tags),
            "phone": phone_of(tags),
            "personal_cart_policy": "unknown",
            "tire_rules": None,
            "trail_fee": None,
            "cart_parking_available": None,
            "notes": None,
            "source_url": None,
            "checked_date": None,
        }
        apply_policy(course, policies.get(course["id"]))
        courses.append(course)
    courses.sort(key=lambda c: (c["name"].lower(), c["id"]))
    return {"source": "OpenStreetMap", "generated": generated, "courses": courses}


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
    return (
        "[out:json][timeout:100];("
        'node["leisure"="golf_course"](%.5f,%.5f,%.5f,%.5f);'
        'way["leisure"="golf_course"](%.5f,%.5f,%.5f,%.5f);'
        'relation["leisure"="golf_course"](%.5f,%.5f,%.5f,%.5f);'
        ");out tags bb;"
    ) % (s, w, n, e, s, w, n, e, s, w, n, e)


def fetch_box(box, depth=0):
    """Elements whose geometry meets box. Splits a box that Overpass will not answer."""
    os.makedirs(CACHE, exist_ok=True)
    s, w, n, e = box
    path = os.path.join(CACHE, "box_%.3f_%.3f_%.3f_%.3f.json" % (s, w, n, e))
    if os.path.exists(path) and os.path.getsize(path) > 2:
        return json.load(open(path, encoding="utf-8"))
    try:
        elements = _overpass(_query(box))
    except SystemExit:
        if depth >= 3 or ((n - s) < 0.5 and (e - w) < 0.5):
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


def state_box(regions):
    s = min(r["bbox"][0] for r in regions)
    w = min(r["bbox"][1] for r in regions)
    n = max(r["bbox"][2] for r in regions)
    e = max(r["bbox"][3] for r in regions)
    pad = 0.02
    return (s - pad, w - pad, n + pad, e + pad)


def main(argv):
    regions = json.load(open(os.path.join(ROOT, "public", "data", "regions.json"), encoding="utf-8"))
    want = [a for a in argv if not a.startswith("--")]
    if want:
        regions = [r for r in regions if r["id"] in want]
        missing = sorted(set(want) - {r["id"] for r in regions})
        if missing:
            raise SystemExit("unknown region " + ", ".join(missing))
    generated = datetime.date.today().isoformat()
    policies = load_policies()
    by_state = {}
    for region in regions:
        by_state.setdefault(region["state"], []).append(region)
    elements = []
    seen = set()
    for state, group in sorted(by_state.items()):
        box = state_box(group)
        print("fetch", state, "box", "%.2f,%.2f,%.2f,%.2f" % box, flush=True)
        for el in fetch_box(box):
            ident = (el.get("type"), el.get("id"))
            if ident in seen:
                continue
            seen.add(ident)
            elements.append(el)
        print(state, "elements", len(elements), flush=True)
    for region in regions:
        doc = courses_for_region(elements, region["bbox"], policies, generated)
        out = os.path.join(ROOT, "public", "data", region["id"], "golf.json")
        json.dump(doc, open(out, "w"), separators=(",", ":"), ensure_ascii=False)
        open(out, "a").write("\n")
        print(region["id"], len(doc["courses"]), flush=True)
    return 0


if __name__ == "__main__":
    import sys
    sys.exit(main(sys.argv[1:]))
