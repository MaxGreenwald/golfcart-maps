"""Roads that look legal on weak evidence (added Dec 1 2026, map quality rec 1). Called by scripts/validate_data.py (web-ci).

The map shows a road legal when its speed is <= 35 (LSV) or <= 25 (golf cart). For most roads that speed is a GUESS: an
untagged residential/service/unclassified/tertiary road is assumed 25 mph (build_data_lib.classify, code 'i'). About 69% of
road miles have no real speed source. A guess is fine on a quiet cul-de-sac and risky on a collector road. Four rules:

 (a) assumed_tertiary: tertiary and unclassified roads that are legal ONLY because of the assumed 25 (code 'i', speed 25).
     Per region, the count of roads and their miles may not go up vs research/guessed_roads_baseline.json (ratchet).
 (b) mixed_speed: a named road with a known 35+ mph stretch (a real source: OSM tag, official, Mapillary, Street View, ...)
     and an assumed-25 stretch connected to it. One limit rarely drops from 35+ to 25 with no sign change, so the assumed stretch
     is probably wrong. Every such road must be listed in research/guessed_roads_allowlist.json ("mixed_speed") with a reason.
     An entry also caps the assumed miles on that road, so a new guessed stretch cannot hide behind a listed one.
 (c) enforcement: a road in a region's research/regions/<id>.json "bans" or "cart_only_bans" that still renders legal
     (builder bug, a name that no longer matches), and every line in an enforcement record's "missing" list needs a structured
     entry in the allowlist ("enforcement_gaps": the road, the vehicle, a mile cap, a reason). The record says the ban is known
     and not applied, so the road is legal today on purpose-by-neglect: list it, cap it, fix it.
 (d) assumed_share: the share of road length that is assumed (code 'i', cart paths excluded) may not go up per region.

Ratchet: a rise fails. A drop prints a NOTE to lower the baseline (python scripts/validate_data.py --update-guess-baseline) and
passes, so a data fix never turns web-ci red on its own; --strict-ratchet makes a drop fail too.
Reuses scripts/islands.py (segment length, NOT_ROAD) and the by-location allowlist match from validate_data.py.
"""
import collections, json, math, os, re

import islands as ISL

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BASE = os.path.join(ROOT, "research", "guessed_roads_baseline.json")
ALLOW = os.path.join(ROOT, "research", "guessed_roads_allowlist.json")
REPORT = os.path.join(ROOT, "research", "guessed_roads_report.md")
MI = 1609.344
ASSUMED_MPH = 25
KNOWN = set("tmosdkrnq")   # codes with a real source: tag, Mapillary, trusted OSM, Street View, designated, inherited from one (not 'i' guess, not 'v' ban/official handled below)
KNOWN_HIGH = 35            # rule (b): a known stretch at or above this
ASSUMED_CAP_SLACK = 0.05   # mi: an allowlisted road may grow its assumed stretch by this much before it fails
R_MATCH = 150              # m: allowlist entry matches a hit within this distance of its "at" point
CART_MAX = 25              # golf cart mode cap (roadrule.js GOLF_CART_MODE_MAX)


def is_road(s): return s[3] != "c" and s[1] not in ISL.NOT_ROAD
def miles(s): return ISL.seg_len(s) / MI
def flag(s): return s[9] if len(s) > 9 else 0
def cart_banned(s):
    """Mirrors roadrule.js cls(): flag 4 (local ordinance) bans carts; flag 1 only turns motorway/trunk/primary red. Flag 3 = crossing, legal."""
    f = flag(s)
    return f == 4 or (f == 1 and s[1].startswith(("motorway", "trunk", "primary")))
def cart_legal(s): return s[2] is not None and s[2] <= CART_MAX and not cart_banned(s)
def mid(s): p = s[7][len(s[7]) // 2]; return [round(p[1], 5), round(p[0], 5)]
def dist_m(a, b): return math.hypot((a[0] - b[0]) * 110540, (a[1] - b[1]) * 111320 * math.cos(math.radians(a[0])))
def is_known(s):
    """A real speed source. 'v' (official / verified) counts when it carries a limit; no-limit 'v' is a ban, not a speed."""
    if s[2] is None or s[2] >= 99: return False
    return s[3] in KNOWN or s[3] == "v"
def is_assumed25(s): return s[3] == "i" and s[2] == ASSUMED_MPH


# ---- stats: rules (a) and (d) -------------------------------------------------------------------------------------------
def assumed_stats(segs, names):
    """Per region: tertiary/unclassified roads legal only on the assumed 25 (rule a), and the assumed share of road length (rule d)."""
    tot = ass = 0.0; tmi = 0.0; tn = set(); tseg = 0
    for s in segs:
        if not is_road(s): continue
        m = miles(s); tot += m
        if s[3] == "i": ass += m
        if is_assumed25(s) and s[1].startswith(("tertiary", "unclassified")):
            tmi += m; tseg += 1
            if names[s[0]]: tn.add(s[0])
    return {"tertiary_unclassified_roads": len(tn), "tertiary_unclassified_miles": round(tmi, 2),
            "assumed_pct": round(100 * ass / tot, 2) if tot else 0.0, "assumed_miles": round(ass, 1), "road_miles": round(tot, 1)}


def assumed_tertiary_roads(segs, names):
    """Rule (a) detail for the report: [(name, miles, segments, at)] largest first."""
    d = collections.defaultdict(lambda: [0.0, 0, None, 0.0])
    for s in segs:
        if is_road(s) and is_assumed25(s) and s[1].startswith(("tertiary", "unclassified")):
            e = d[s[0]]; m = miles(s); e[0] += m; e[1] += 1
            if m > e[3]: e[2], e[3] = mid(s), m
    return sorted(([names[k] or "(unnamed)", round(v[0], 2), v[1], v[2]] for k, v in d.items()), key=lambda x: -x[1])


# ---- rule (b): known 35+ on one stretch, assumed 25 on another stretch of the same road ---------------------------------
def _components(segs, idx):
    bynode = collections.defaultdict(list)
    for i in idx:
        for n in (segs[i][5], segs[i][6]): bynode[n].append(i)
    seen = set()
    for i0 in idx:
        if i0 in seen: continue
        comp, st = [], [i0]; seen.add(i0)
        while st:
            k = st.pop(); comp.append(k)
            for n in (segs[k][5], segs[k][6]):
                for j in bynode[n]:
                    if j not in seen: seen.add(j); st.append(j)
        yield comp


def mixed_speed(segs, names):
    """[{name, assumed_mi, known_mph, known_mi, at, pts}] one per connected same-name road that has both a known >=35 stretch and an assumed 25 one.
    pts = midpoints of its assumed segments (the allowlist matches any of them)."""
    byname = collections.defaultdict(list)
    for i, s in enumerate(segs):
        if is_road(s) and names[s[0]]: byname[s[0]].append(i)
    out = []
    for nm, idx in byname.items():
        if not any(is_assumed25(segs[i]) for i in idx): continue
        if not any(is_known(segs[i]) and segs[i][2] >= KNOWN_HIGH for i in idx): continue
        for comp in _components(segs, idx):
            asm = [k for k in comp if is_assumed25(segs[k])]; kn = [k for k in comp if is_known(segs[k]) and segs[k][2] >= KNOWN_HIGH]
            if not asm or not kn: continue
            big = max(asm, key=lambda k: miles(segs[k]))
            out.append({"name": names[nm], "assumed_mi": round(sum(miles(segs[k]) for k in asm), 2), "known_mph": max(segs[k][2] for k in kn),
                        "known_mi": round(sum(miles(segs[k]) for k in kn), 2), "at": mid(segs[big]), "pts": [mid(segs[k]) for k in asm],
                        "hw": sorted({segs[k][1] for k in asm})[0]})
    return sorted(out, key=lambda x: -x["assumed_mi"])


def match_entry(region, name, hit_pts, entries, R=R_MATCH, used=None):
    """The nearest allowlist entry for this hit (same region and road name, within R m of one of its points). With `used` (a set of
    entry ids) each entry serves one hit, so two nearby pieces of one road need two entries."""
    best, bd = None, None
    for a in entries:
        if a["region"] != region or a["road"] != name or (used is not None and id(a) in used): continue
        d = min(dist_m(a["at"], p) for p in hit_pts)
        if d <= R and (bd is None or d < bd): best, bd = a, d
    if best is not None and used is not None: used.add(id(best))
    return best


# ---- rule (c): bans and gaps ---------------------------------------------------------------------------------------------
def region_config(rid):
    p = os.path.join(ROOT, "research", "regions", rid + ".json")
    return json.load(open(p)) if os.path.exists(p) else {}


def _ring(file):
    gj = json.load(open(os.path.join(ROOT, "research", "city_limits", file)))["geojson"]
    return gj["coordinates"][0] if gj["type"] == "Polygon" else max((p[0] for p in gj["coordinates"]), key=len)


def _not_rings(b):
    out = []
    for f in b.get("not_poly", []):
        gj = json.load(open(os.path.join(ROOT, "research", "city_limits", f)))["geojson"]
        out += [gj["coordinates"][0]] if gj["type"] == "Polygon" else [p[0] for p in gj["coordinates"]]
    return out


def in_poly(x, y, ring):
    c = False
    for i in range(len(ring)):
        (x1, y1), (x2, y2) = ring[i - 1][:2], ring[i][:2]
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1: c = not c
    return c


def _geo_ok(b, la, lo):
    if "south_of" in b and la >= b["south_of"]: return False
    if "north_of" in b and la <= b["north_of"]: return False
    if "west_of" in b and lo >= b["west_of"]: return False
    if "east_of" in b and lo <= b["east_of"]: return False
    if "bbox" in b and not (b["bbox"][0] <= la <= b["bbox"][2] and b["bbox"][1] <= lo <= b["bbox"][3]): return False
    return True


def _runs(segs, idx):
    """Group segment indices into connected runs (shared node), one per dict with miles and a midpoint."""
    out = []
    for comp in _components(segs, idx):
        big = max(comp, key=lambda k: miles(segs[k]))
        out.append({"mi": round(sum(miles(segs[k]) for k in comp), 2), "at": mid(segs[big]), "pts": [mid(segs[k]) for k in comp], "mph": sorted({segs[k][2] for k in comp if segs[k][2] is not None})})
    return out


def ban_hits(region, segs, names, cfg):
    """Segments a region config says are banned that still render legal. Returns [{road, kind, label, mi, at, pts, mph}].
    'bans' = blocked for everyone, so legal means speed <= 35. 'cart_only_bans' = golf carts banned: legal means speed <= 25 and no cart ban (cart_legal, as the app decides it).
    Entries pinned to OSM way ids ('ways') cannot be matched on tiles (no way ids) and are skipped; SKIPPED counts them."""
    hits = []; skipped = 0
    for bi, b in enumerate(cfg.get("bans", [])):
        if "ways" in b: skipped += 1; continue
        rx = re.compile(b["names"])
        by = collections.defaultdict(list)
        for i, s in enumerate(segs):
            if not is_road(s) or not names[s[0]] or not rx.search(names[s[0]]): continue
            if b.get("per_segment") and ("only_codes" in b and s[3] not in b["only_codes"] or "max_mph" in b and (s[2] or 99) > b["max_mph"]): continue
            p = mid(s)
            if not _geo_ok(b, p[0], p[1]): continue
            if s[2] is not None and s[2] <= 35: by[s[0]].append(i)
        for nm, idx in by.items():
            for r in _runs(segs, idx): hits.append({"road": names[nm], "kind": "bans", "label": b.get("label", "")[:90], **r})
    for bi, b in enumerate(cfg.get("cart_only_bans", [])):
        if "ways" in b: skipped += 1; continue
        rx = re.compile(b["names"]) if "names" in b else None
        ring = _ring(b["poly"]) if "poly" in b else None; nots = _not_rings(b)
        if ring: xs = [p[0] for p in ring]; ys = [p[1] for p in ring]; bb = (min(xs), min(ys), max(xs), max(ys))
        by = collections.defaultdict(list)
        for i, s in enumerate(segs):
            if not is_road(s) or not cart_legal(s): continue
            if rx and not rx.search(names[s[0]]): continue
            q = s[7][len(s[7]) // 2]; la, lo = q[1], q[0]
            if not _geo_ok(b, la, lo): continue
            if ring and not (bb[0] <= lo <= bb[2] and bb[1] <= la <= bb[3] and in_poly(lo, la, ring)): continue
            if any(in_poly(lo, la, r_) for r_ in nots): continue
            by[s[0]].append(i)
        for nm, idx in by.items():
            for r in _runs(segs, idx): hits.append({"road": names[nm] or "(unnamed)", "kind": "cart_only_bans", "label": b.get("label", "")[:90], **r})
    return hits, skipped


def gap_legal(gap, segs, names):
    """Miles of the road a 'missing' record line names that still render legal for the vehicle (lsv: <=35; golf_cart: <=25 and no ban flag).
    The road is a regex on the road name; optional bbox [S, W, N, E] or poly (a research/city_limits file) narrow it."""
    if gap.get("no_road"): return 0.0, []
    rx = re.compile(gap["road"]); tot = 0.0; roads = collections.Counter()
    ring = _ring(gap["poly"]) if "poly" in gap else None
    for s in segs:
        if not is_road(s) or not rx.search(names[s[0]]): continue
        p = mid(s)
        if "bbox" in gap and not (gap["bbox"][0] <= p[0] <= gap["bbox"][2] and gap["bbox"][1] <= p[1] <= gap["bbox"][3]): continue
        if ring and not in_poly(p[1], p[0], ring): continue
        if gap["vehicle"] == "lsv": ok = s[2] is not None and s[2] <= 35
        else: ok = cart_legal(s)
        if ok: m = miles(s); tot += m; roads[names[s[0]]] += m
    return round(tot, 2), sorted(roads)


# ---- the checks ----------------------------------------------------------------------------------------------------------
def load_json(p, default):
    return json.load(open(p)) if os.path.exists(p) else default


def compute(region, segs, names, record, allow):
    """Everything the rules need for one region (also what --update-guess-baseline and the report write)."""
    cfg = region_config(region)
    bh, skipped = ban_hits(region, segs, names, cfg)
    gaps = [(g, *gap_legal(g, segs, names)) for g in allow.get("enforcement_gaps", []) if g["region"] == region]
    return {"stats": assumed_stats(segs, names), "mixed": mixed_speed(segs, names), "ban_hits": bh, "ban_entries_skipped": skipped,
            "missing": list((record or {}).get("missing") or []), "gaps": gaps}


def check(region, data, base, allow, strict_ratchet=False):
    """Returns (fails, notes). base = baseline["regions"].get(region); allow = whole allowlist dict; data = compute()."""
    fails, notes = [], []
    st = data["stats"]
    if base is None:
        fails.append(f"{region}: no entry in research/guessed_roads_baseline.json (new region: run python scripts/validate_data.py --update-guess-baseline, review the diff)")
        base = {"tertiary_unclassified_roads": 10 ** 9, "tertiary_unclassified_miles": 1e9, "assumed_pct": 100.0}
    # (a)
    for key, label in (("tertiary_unclassified_roads", "roads"), ("tertiary_unclassified_miles", "miles")):
        if st[key] > base[key]: fails.append(f"{region}: (a) tertiary/unclassified roads legal only on the assumed 25 mph: {label} {st[key]} > baseline {base[key]}")
        elif st[key] < base[key]:
            (fails if strict_ratchet else notes).append(f"{region}: (a) {label} {st[key]} < baseline {base[key]}: lower the baseline (--update-guess-baseline)")
    # (d)
    if st["assumed_pct"] > base["assumed_pct"]: fails.append(f"{region}: (d) assumed share of road length {st['assumed_pct']}% > baseline {base['assumed_pct']}%")
    elif st["assumed_pct"] < base["assumed_pct"]:
        (fails if strict_ratchet else notes).append(f"{region}: (d) assumed share {st['assumed_pct']}% < baseline {base['assumed_pct']}%: lower the baseline (--update-guess-baseline)")
    # (b)
    ents = [a for a in allow.get("mixed_speed", []) if a["region"] == region]
    for a in ents:
        if a.get("status") != "unreviewed" and not (a.get("reason") or "").strip(): fails.append(f"{region}: (b) allowlist entry {a['road']!r} needs a reason (or status 'unreviewed')")
    used_b = set()
    for h in data["mixed"]:
        a = match_entry(region, h["name"], h["pts"], ents, used=used_b)
        if not a: fails.append(f"{region}: (b) NEW mixed-speed road {h['name']!r}: known {h['known_mph']} mph on {h['known_mi']} mi, assumed 25 on {h['assumed_mi']} mi (near {h['at']}). Fix the data, or list it in research/guessed_roads_allowlist.json with a reason")
        elif h["assumed_mi"] > a.get("assumed_mi", 0) + ASSUMED_CAP_SLACK:
            fails.append(f"{region}: (b) {h['name']!r} assumed stretch grew to {h['assumed_mi']} mi (allowlisted at {a.get('assumed_mi')} mi): a new guessed stretch needs its own review")
    # (c) bans that still render legal
    ents = [a for a in allow.get("enforcement_hits", []) if a["region"] == region]
    for a in ents:
        if a.get("status") != "unreviewed" and not (a.get("reason") or "").strip(): fails.append(f"{region}: (c) allowlist entry {a['road']!r} needs a reason (or status 'unreviewed')")
    used_c = set()
    for h in data["ban_hits"]:
        a = match_entry(region, h["road"], h["pts"], ents, used=used_c)
        if not a: fails.append(f"{region}: (c) {h['kind']} entry still renders {h['road']!r} legal ({h['mi']} mi near {h['at']}, mph {h['mph']}): {h['label']}. Fix the data or list it under enforcement_hits with a reason")
        elif h["mi"] > a.get("mi", 0) + ASSUMED_CAP_SLACK: fails.append(f"{region}: (c) {h['road']!r} legal stretch grew to {h['mi']} mi (allowlisted at {a.get('mi')} mi)")
    # (c) enforcement record "missing" lines
    gaps = data["gaps"]; used = set()
    for line in data["missing"]:
        gs = [x for x in gaps if line.startswith(x[0]["missing"])]
        if not gs: fails.append(f"{region}: (c) enforcement 'missing' line has no entry in research/guessed_roads_allowlist.json enforcement_gaps: {line[:90]!r}"); continue
        for g, mi, roads in gs:
            used.add(id(g))
            if not (g.get("reason") or "").strip(): fails.append(f"{region}: (c) enforcement_gaps entry {g['missing']!r} needs a reason")
            if g.get("no_road"): continue
            if mi > g["max_mi"]: fails.append(f"{region}: (c) {g['missing']!r}: {mi} mi of the named road renders legal for {g['vehicle']} > cap {g['max_mi']}")
            elif mi < g["max_mi"]: (fails if strict_ratchet else notes).append(f"{region}: (c) {g['missing']!r}: {mi} mi legal < cap {g['max_mi']}" + (" (ban looks applied: fix the record's missing list)" if mi == 0 else ": lower the cap"))
    for g, _, _ in gaps:
        if id(g) not in used: fails.append(f"{region}: (c) enforcement_gaps entry {g['missing']!r} matches no line of the record's missing list: remove it")
    return fails, notes


# ---- seeding, baseline, report ------------------------------------------------------------------------------------------
NOTE_ALLOW = ("Roads CI accepts under scripts/guessed_roads.py, matched by region + road name + within 150 m of 'at'. mixed_speed (rule b): a named road with a known "
              "35+ mph stretch and an assumed-25 stretch; assumed_mi caps how much guessed length may sit on it. enforcement_hits (rule c): a road a region's "
              "bans/cart_only_bans list names that still renders legal; mi caps the legal length. enforcement_gaps (rule c): one entry per line of an enforcement "
              "record's 'missing' list ('missing' = the start of that line), road = regex on the road name, vehicle lsv or golf_cart (optional bbox or poly), "
              "max_mi caps the legal length, no_road = the line is not a road (an image to digitize). status 'unreviewed' = seeded from today's data, nobody has "
              "checked it (the to-fix-next queue; see research/guessed_roads_report.md). Any other status needs a 'reason'. To clear an entry: fix the data "
              "(override, speed_names, a posted-sign check) and delete it. Never add one just to make CI pass without looking at the road.")
SEED_REASON = "unreviewed (seeded Dec 1 2026 from the data at that time)"


def _dump(path, doc):
    """One entry per line so a data fix shows up as a one-line diff."""
    out = ["{", ' "_note": ' + json.dumps(doc.get("_note", ""), ensure_ascii=False) + ","]
    keys = [k for k in doc if k != "_note"]
    for ki, k in enumerate(keys):
        out.append(f' "{k}": [')
        out += ["  " + json.dumps(e, ensure_ascii=False) + ("," if i < len(doc[k]) - 1 else "") for i, e in enumerate(doc[k])]
        out.append(" ]" + ("," if ki < len(keys) - 1 else ""))
    out.append("}")
    open(path, "w").write("\n".join(out) + "\n")


def seed_allowlist(gdata, allow):
    """List every hit that has no entry yet as 'unreviewed'. Existing entries (and reasons) are kept as they are."""
    doc = {"_note": NOTE_ALLOW, "mixed_speed": list(allow.get("mixed_speed", [])), "enforcement_hits": list(allow.get("enforcement_hits", [])),
           "enforcement_gaps": list(allow.get("enforcement_gaps", []))}
    used_b = collections.defaultdict(set); used_c = collections.defaultdict(set)
    for r, d in gdata.items():
        for h in d["mixed"]:
            if not match_entry(r, h["name"], h["pts"], [a for a in doc["mixed_speed"] if a["region"] == r], used=used_b[r]):
                e = {"region": r, "road": h["name"], "at": h["at"], "assumed_mi": h["assumed_mi"], "known_mph": h["known_mph"], "status": "unreviewed", "reason": SEED_REASON}
                doc["mixed_speed"].append(e); used_b[r].add(id(e))
        for h in d["ban_hits"]:
            if not match_entry(r, h["road"], h["pts"], [a for a in doc["enforcement_hits"] if a["region"] == r], used=used_c[r]):
                e = {"region": r, "road": h["road"], "at": h["at"], "mi": h["mi"], "kind": h["kind"], "status": "unreviewed", "reason": SEED_REASON}
                doc["enforcement_hits"].append(e); used_c[r].add(id(e))
    for k in ("mixed_speed", "enforcement_hits"): doc[k].sort(key=lambda a: (a["region"], a["road"], a["at"]))
    _dump(ALLOW, doc)


def write_baseline(gdata, old):
    regions = dict(old.get("regions", {}))
    for r, d in gdata.items(): regions[r] = d["stats"]
    json.dump({"_note": "Per-region ratchet for scripts/guessed_roads.py rules (a) and (d). Fail = more than this; a drop prints NOTE to lower it. "
                        "Regenerate with: python scripts/validate_data.py --update-guess-baseline (review the diff: a rise needs a reason in the PR). "
                        "tertiary_unclassified_*: tertiary/unclassified roads legal only on the assumed 25 mph. assumed_pct: share of road length with no real speed source (code 'i', cart paths excluded).",
               "regions": dict(sorted(regions.items()))}, open(BASE, "w"), indent=1)


def summary_line(gdata):
    t = collections.Counter()
    for d in gdata.values():
        t["roads"] += d["stats"]["tertiary_unclassified_roads"]; t["mi"] += d["stats"]["tertiary_unclassified_miles"]
        t["asm"] += d["stats"]["assumed_miles"]; t["tot"] += d["stats"]["road_miles"]; t["b"] += len(d["mixed"]); t["c"] += len(d["ban_hits"]); t["gap"] += len(d["gaps"])
    return (f"GUESSED-ROADS {len(gdata)} regions: (a) {t['roads']} tertiary/unclassified roads, {t['mi']:.0f} mi legal on assumed 25; (b) {t['b']} mixed-speed roads; "
            f"(c) {t['c']} ban entries still legal, {t['gap']} missing-list gaps; (d) assumed share {100 * t['asm'] / max(t['tot'], 1):.1f}% of {t['tot']:.0f} road mi")


def risk_rows(gdata):
    """(score, region, road, miles, why). score = miles x weight: ban entry still legal 3 (the ordinance names it), missing-list gap 1.5,
    mixed speed 1.0 (known >=45), 0.8 (40), 0.4 (35)."""
    rows = []
    for r, d in gdata.items():
        for h in d["ban_hits"]:
            rows.append((3 * h["mi"], r, h["road"], h["mi"], f"{h['kind']} list names it but {h['mi']} mi still render legal (mph {'/'.join(map(str, h['mph']))}): {h['label']}"))
        for g, mi, roads in d["gaps"]:
            if mi > 0: rows.append((1.5 * mi, r, "/".join(roads[:3]) or g["road"], mi, f"enforcement record lists it as a known ban we do not apply; {mi} mi still legal for {g['vehicle']}"))
        for h in d["mixed"]:
            w = 1.0 if h["known_mph"] >= 45 else 0.8 if h["known_mph"] >= 40 else 0.4
            rows.append((w * h["assumed_mi"], r, h["name"], h["assumed_mi"], f"{h['assumed_mi']} mi assumed 25 on the same road as {h['known_mi']} mi known at {h['known_mph']} mph"))
    return sorted(rows, key=lambda x: -x[0])


def write_report(gdata, allow, loader):
    import datetime, subprocess
    try: sha = subprocess.run(["git", "rev-parse", "--short", "HEAD"], cwd=ROOT, capture_output=True, text=True).stdout.strip()
    except Exception: sha = "?"
    L = ["# Guessed roads report", "",
         f"Generated by `python scripts/validate_data.py --guessed-report` on {datetime.date.today()} from the data at {sha}. Rules and ratchets live in `scripts/guessed_roads.py`; "
         "the allowlist (`research/guessed_roads_allowlist.json`) and baseline (`research/guessed_roads_baseline.json`) hold the same hits as CI accepts them today. "
         "Regenerate after data fixes. This file is a worklist, not a gate.", "", "## Summary", "", "```", summary_line(gdata), "```", ""]
    rows = risk_rows(gdata)
    L += ["## Riskiest roads to fix next", "",
          "Ranked by miles x weight: a ban list that names the road but it still renders legal x3, an enforcement-record gap x1.5, a mixed-speed road x1.0 (known 45+ mph), x0.8 (40), x0.4 (35).", "",
          "| # | Region | Road | Miles | Score | Why |", "|---|---|---|---|---|---|"]
    for i, x in enumerate(rows[:10], 1): L.append(f"| {i} | {x[1]} | {x[2]} | {x[3]} | {x[0]:.1f} | {x[4]} |")
    L += ["", "## (c) Banned roads that still render legal", ""]
    ch = [(r, h) for r, d in gdata.items() for h in d["ban_hits"]]
    if ch:
        L += ["Each is a road a region's `bans` or `cart_only_bans` entry names. Many sit on the edge of the banned area (the builder decides a whole way by one midpoint, this check by each piece), so look at the map before changing data.", "",
              "| Region | Road | Legal miles | List | Near |", "|---|---|---|---|---|"]
        for r, h in sorted(ch, key=lambda x: -x[1]["mi"]): L.append(f"| {r} | {h['road']} | {h['mi']} | {h['kind']}: {h['label']} | {h['at'][0]}, {h['at'][1]} |")
    else: L.append("None.")
    L += ["", "### Enforcement records' `missing` lists", "", "| Region | Missing line (start) | Vehicle | Legal miles today | Cap | Note |", "|---|---|---|---|---|---|"]
    for r, d in gdata.items():
        for g, mi, roads in d["gaps"]:
            note = "not a road" if g.get("no_road") else ("ban looks applied: fix the record" if mi == 0 else "")
            L.append(f"| {r} | {g['missing'][:70]} | {g.get('vehicle', '-')} | {'-' if g.get('no_road') else mi} | {g.get('max_mi', '-')} | {note} |")
    L += ["", "## (b) Known 35+ mph on one stretch, assumed 25 on another (same road)", "",
          "Largest assumed stretch first. `known` = the fastest real limit on the road. Every row is listed (status unreviewed) in the allowlist.", ""]
    mx = sorted(((r, h) for r, d in gdata.items() for h in d["mixed"]), key=lambda x: -x[1]["assumed_mi"])
    L += ["| Region | Road | Assumed 25 mi | Known mph | Known mi | Near |", "|---|---|---|---|---|---|"]
    for r, h in mx: L.append(f"| {r} | {h['name']} | {h['assumed_mi']} | {h['known_mph']} | {h['known_mi']} | {h['at'][0]}, {h['at'][1]} |")
    L += ["", "## (a) Tertiary and unclassified roads legal only on the assumed 25 mph", "", "Per region, then the 3 longest roads in each (full lists: rerun the rule).", "",
          "| Region | Roads | Miles | Assumed share of road length | Longest roads (mi) |", "|---|---|---|---|---|"]
    for r, d in sorted(gdata.items(), key=lambda x: -x[1]["stats"]["tertiary_unclassified_miles"]):
        s = d["stats"]
        if not s["tertiary_unclassified_roads"]: continue
        segs, names = loader(r); top = assumed_tertiary_roads(segs, names)[:3]
        L.append(f"| {r} | {s['tertiary_unclassified_roads']} | {s['tertiary_unclassified_miles']} | {s['assumed_pct']}% | " + "; ".join(f"{n} ({m})" for n, m, _, _ in top) + " |")
    open(REPORT, "w").write("\n".join(L) + "\n")
