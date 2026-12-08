#!/usr/bin/env python3
"""Apply a region's golf-cart-only bans (research/regions/<id>.json "cart_only_bans") to its committed tiles.
usage: apply_cart_only_bans.py <region_id> [--dry-run]

For regions whose OSM cache is gone or no longer reproduces the committed tiles, so a full build_region.py run would
drift unrelated roads. Same matching as build_region.py: names (regex on the road name; tiles keep no ref), bbox and
poly/not_poly on the segment's middle point, plus min_mph (only pieces posted at or above it, e.g. 26 for a town that caps carts at 25).
A matched segment gets flag 4 (s[9] = 4, s[10] = source index): plain golf carts banned, LSVs unaffected.
Cart paths, segments already banned for everyone (flag 1/3) and already flagged segments are left alone, so a rerun
changes nothing (idempotent). Prints per-entry segment counts and miles."""
import glob, json, math, os, re, sys
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))


def ring_of(f):
    gj = json.load(open(os.path.join(ROOT, "research/city_limits", f)))["geojson"]
    return gj["coordinates"][0] if gj["type"] == "Polygon" else max((p[0] for p in gj["coordinates"]), key=len)


def in_poly(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i - 1][:2], ring[i][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c


def miles(pts):
    t = 0.0
    for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
        p1, p2 = math.radians(y1), math.radians(y2)
        a = math.sin((p2 - p1) / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(math.radians(x2 - x1) / 2) ** 2
        t += 3958.8 * 2 * math.asin(math.sqrt(a))
    return t


def matches(b, name, s):
    mid = s[7][len(s[7]) // 2]; lo, la = mid[0], mid[1]
    if "names" in b and not re.search(b["names"], name): return False
    if "bbox" in b and not (b["bbox"][0] <= la <= b["bbox"][2] and b["bbox"][1] <= lo <= b["bbox"][3]): return False
    if "_ring" in b and not in_poly(lo, la, b["_ring"]): return False
    if any(in_poly(lo, la, r) for r in b["_not"]): return False
    if "min_mph" in b and not (s[2] is not None and s[2] != 99 and s[2] >= b["min_mph"]): return False
    return True


def apply(rid, data_dir=None, dry=False):
    cfg = json.load(open(os.path.join(ROOT, "research/regions", rid + ".json")))
    bans = cfg.get("cart_only_bans", [])
    for b in bans:
        if "poly" in b: b["_ring"] = ring_of(b["poly"])
        b["_not"] = [ring_of(f) for f in b.get("not_poly", [])]
    d = data_dir or os.path.join(ROOT, "public/data", rid)
    ixp = os.path.join(d, "index.json"); ix = json.load(open(ixp))
    srcs = ix.setdefault("sources", []); sidx = {tuple(x): i for i, x in enumerate(srcs)}
    report = [{"label": b["label"], "segs": 0, "mi": 0.0, "open_mi": 0.0} for b in bans]
    for f in sorted(glob.glob(os.path.join(d, "tiles", "*.json"))):
        tile = json.load(open(f)); changed = False
        for s in tile:
            fl = s[9] if len(s) > 9 else None
            # skip: cart paths, marked crossings (3), already golf-cart-only (4), and flag 1 on primary-class roads
            # (banned for everyone already). Flag 1 on a secondary or smaller road does not ban anyone in
            # roadrule.cls, and 2 is a cart-allowed badge, so a golf cart ordinance overrides both with 4.
            if s[3] == "c" or fl in (3, 4) or (fl == 1 and s[1].startswith(("motorway", "trunk", "primary"))): continue
            name = ix["names"][s[0]] or ""
            for i, b in enumerate(bans):
                if not matches(b, name, s): continue
                key = (b["url"], b["label"])
                if key not in sidx: sidx[key] = len(srcs); srcs.append([b["url"], b["label"]])
                if len(s) == 8: s.append(-1)
                del s[9:]
                s += [4, sidx[key]]
                report[i]["segs"] += 1; report[i]["mi"] += miles(s[7]); changed = True
                if s[2] is not None and s[2] <= 35: report[i]["open_mi"] += miles(s[7])   # was green for carts under the 35 mph cap
                break
        if changed and not dry:
            with open(f, "w") as fh: json.dump(tile, fh, separators=(",", ":"))
    n = sum(r["segs"] for r in report)
    if n and not dry:
        st = ix["meta"]["stats"]; st["cart_only_banned"] = st.get("cart_only_banned", 0) + n
        with open(ixp, "w") as fh: json.dump(ix, fh, separators=(",", ":"))
    return report


if __name__ == "__main__":
    rid = sys.argv[1]; dry = "--dry-run" in sys.argv
    for r in apply(rid, dry=dry): print(f'{r["segs"]:5d} segs {r["mi"]:6.2f} mi (posted <=35: {r["open_mi"]:5.2f} mi)  {r["label"]}')
