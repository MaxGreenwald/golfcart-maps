#!/usr/bin/env python3
"""Data validation on the built tiles (public/data/<region>/tiles), no OSM cache needed. Run in CI and after builds.

Check "red island": a connected group of segments with NO known limit (speed 99, code 'i' = untagged major road)
whose every neighbouring road (cart paths ignored) is <=35 mph, at least one of them posted/verified. That pattern is how the
Villages roundabouts bug looked (a red ring between green 35 mph approaches). Such islands are usually a
data gap, not a real 40+ road, so they must be justified by the baseline file.

Check "ring code": segments with code 'r' (roundabout inherited) must carry a real speed (not 99/None).

Check "same-road island" (scripts/islands.py, added Oct 18 2026 after the Soledad Mountain Rd red stretch): a short (<0.5 mi)
red run of one road with the SAME road at <=35 on both ends, whatever its source (untagged, OSM tag, Mapillary, DOT, official).
Every one must be listed BY LOCATION in research/red_island_allowlist.json ("real" with a cite, or "unreviewed"); a count
baseline can't do this job because a new island hides behind a fixed one (that is how Soledad got past the count of 77).
The builders heal the clear cases themselves (islands.heal), so anything left needs a person: check the cite, then list it.

Exit 1 if any region has more red islands or ring-code errors than research/validation_baseline.json allows
(i.e. a new regression), or any same-road island that is not in the allowlist. Known, reviewed cases live in the baseline; lower it when data gets fixed. `--update-baseline` rewrites the baseline with today's counts (review the diff!).
Also runs scripts/check_enforcement.py (every live region needs a local enforcement record) on full runs.
Also checks public/data/<id>/golf.json and research/golf_policies.json: policy enum, lat/lon,
and source_url plus checked_date whenever a policy is not unknown or a policy detail is set.

Guessed-roads rules (scripts/guessed_roads.py, Dec 1 2026): roads that look legal on weak evidence. (a) tertiary/unclassified roads legal only
on the assumed 25 mph, (d) the assumed share of road length: both ratchet per region vs research/guessed_roads_baseline.json. (b) a named road
with a known 35+ mph stretch and an assumed-25 stretch, and (c) a banned or enforcement-record "missing" road that still renders legal: each
must be listed with a reason in research/guessed_roads_allowlist.json. A drop prints NOTE (lower the baseline); a rise fails.
Flags: --update-guess-baseline, --allowlist-guessed (list today's unlisted (b)/(c) hits as "unreviewed"), --guessed-report
(writes research/guessed_roads_report.md), --strict-ratchet (a drop fails too).

Unknown region keys (including a misspelled rule key such as "rules") fail the run.
The app reads region.rule; a typo falls back to the state default and can hide a town's own cap."""
import datetime, json, os, sys, glob, math, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); import islands as ISL
import check_enforcement as CE
import guessed_roads as GR
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
BASE = os.path.join(ROOT, "research", "validation_baseline.json")
ALLOW = os.path.join(ROOT, "research", "red_island_allowlist.json")
POSTED = set("tvmdrknqs")   # tagged, verified, mapillary, street view, designated, roundabout-/turn-lane-/same-road-inherited, sources-disagree
MAJOR_OK = ("motorway", "trunk")   # untagged freeways are legitimately red; ignore them

# Keys a region may have in public/data/regions.json. The app reads "rule"
# (optional per-town override). "rules" is a typo and is not read.
REGION_KEYS = {
    "id", "name", "short", "state", "center", "zoom", "bbox",
    "cover", "slug", "beta", "rule", "hidden", "load_zoom",
}

def unknown_region_keys(regions):
    """Return [(id, [unknown keys...]), ...] for region objects with keys the app does not read."""
    out = []
    for r in regions:
        extra = sorted(set(r) - REGION_KEYS)
        if extra:
            out.append((r.get("id", "?"), extra))
    return out

def load(region):
    segs = []
    for f in sorted(glob.glob(os.path.join(ROOT, "public", "data", region, "tiles", "*.json"))):
        segs += json.load(open(f))
    return segs

def red_islands(segs):
    """Return list of islands: {"n": segs, "names": [...], "at": [lat, lon], "neighbours": k}."""
    unk = [i for i, s in enumerate(segs) if s[2] == 99 and s[3] == "i" and not s[1].startswith(MAJOR_OK)]
    us = set(unk); bynode = {}
    for i, s in enumerate(segs):
        for n in (s[5], s[6]): bynode.setdefault(n, []).append(i)
    seen, out = set(), []
    for i in unk:
        if i in seen: continue
        comp, stack = [], [i]; seen.add(i)
        while stack:
            k = stack.pop(); comp.append(k)
            for n in (segs[k][5], segs[k][6]):
                for j in bynode[n]:
                    if j in us and j not in seen: seen.add(j); stack.append(j)
        cs = set(comp)
        nb = {j for k in comp for n in (segs[k][5], segs[k][6]) for j in bynode[n] if j not in cs and segs[j][3] != "c"}
        if len(nb) >= 2 and all(segs[j][2] is not None and segs[j][2] <= 35 for j in nb) and any(segs[j][3] in POSTED for j in nb):
            p = segs[comp[0]][7][0]
            out.append({"n": len(comp), "at": [p[1], p[0]], "neighbours": len(nb), "hw": segs[comp[0]][1]})
    return out

def ring_errors(segs):
    """'r' segments must carry a usable inherited speed (99 = inherited from a banned/unknown road: also an error)."""
    return [s[7][0] for s in segs if s[3] in ("r", "k") and (s[2] is None or s[2] > 35 and s[3] == "k" or s[2] == 99)]

def load_index(region):
    p = os.path.join(ROOT, "public", "data", region, "index.json")
    return json.load(open(p)) if os.path.exists(p) else {"names": [""], "sources": []}

def ix_names(region): return load_index(region)["names"]

def allowed(region, isl, allow, R=150):
    for a in allow:
        if a["region"] == region and a["road"] == isl["name"] and math.hypot((a["at"][0] - isl["at"][0]) * 110540, (a["at"][1] - isl["at"][1]) * 111320 * math.cos(math.radians(a["at"][0]))) <= R: return a
    return None

def same_road(region, segs, allow):
    ix = load_index(region); out = []
    for x in ISL.find(segs, ix["names"]):
        x["kind"] = ISL.kind(x, segs, ix["sources"]); x["allow"] = allowed(region, x, allow)
        x["src"] = sorted({ix["sources"][segs[k][8]][1][:120] for k in x["idx"] if len(segs[k]) > 8 and 0 <= segs[k][8] < len(ix["sources"])})
        out.append(x)
    return out

GOLF_POLICIES = {"allowed", "fleet_only", "private_members_only", "unknown"}
GOLF_DETAILS = ("tire_rules", "trail_fee", "cart_parking_available")
GOLF_COURSE_KEYS = {
    "id", "name", "lat", "lon", "website", "phone",
    "personal_cart_policy", "tire_rules", "trail_fee", "cart_parking_available",
    "notes", "source_url", "checked_date",
}
GOLF_POLICY_KEYS = {
    "personal_cart_policy", "tire_rules", "trail_fee", "cart_parking_available",
    "notes", "source_url", "checked_date",
}
GOLF_ID = re.compile(r"^osm:[wrn][0-9]+$")


def _num(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool) and math.isfinite(value)


def _filled(value):
    return value is not None and value != ""


def golf_fact_errors(label, obj, course):
    """Problems for one course or one research/golf_policies.json entry."""
    out = []
    allowed_keys = GOLF_COURSE_KEYS if course else GOLF_POLICY_KEYS
    extra = sorted(set(obj) - allowed_keys)
    if extra:
        out.append("%s: unknown key(s): %s" % (label, ", ".join(extra)))
    policy = obj.get("personal_cart_policy")
    if policy not in GOLF_POLICIES:
        out.append("%s: personal_cart_policy must be one of %s" % (label, ", ".join(sorted(GOLF_POLICIES))))
    for key in ("tire_rules", "trail_fee", "notes", "source_url", "checked_date"):
        value = obj.get(key)
        if value is not None and not isinstance(value, str):
            out.append("%s: %s must be a string or null" % (label, key))
    parking = obj.get("cart_parking_available", None)
    if parking is not None and not isinstance(parking, bool):
        out.append("%s: cart_parking_available must be true, false, or null" % label)
    if course:
        if not isinstance(obj.get("id"), str) or not GOLF_ID.match(obj.get("id") or ""):
            out.append("%s: id must look like osm:w123" % label)
        if not isinstance(obj.get("name"), str) or not obj.get("name", "").strip():
            out.append("%s: name is required" % label)
        lat, lon = obj.get("lat"), obj.get("lon")
        if not _num(lat) or not _num(lon) or not (-90 <= lat <= 90 and -180 <= lon <= 180):
            out.append("%s: lat/lon must be finite and on Earth" % label)
        for key in ("website", "phone"):
            value = obj.get(key)
            if value is not None and not isinstance(value, str):
                out.append("%s: %s must be a string or null" % (label, key))
    needs_source = (policy != "unknown") or any(_filled(obj.get(key)) for key in GOLF_DETAILS)
    source, checked = obj.get("source_url"), obj.get("checked_date")
    pair = _filled(source) or _filled(checked)
    if needs_source or pair:
        if not (isinstance(source, str) and source.startswith(("http://", "https://"))):
            out.append("%s: source_url must be an http(s) link" % label)
        try:
            datetime.date.fromisoformat(checked or "")
        except (TypeError, ValueError):
            out.append("%s: checked_date must be YYYY-MM-DD" % label)
        else:
            if datetime.date.fromisoformat(checked) > datetime.date.today():
                out.append("%s: checked_date %s is in the future" % (label, checked))
    return out


def golf_problems(data_dir, policies_path, region_ids):
    """Every region needs golf.json. A non-unknown policy, or any policy detail, needs a source and date."""
    out = []
    if not os.path.exists(policies_path):
        out.append("missing %s" % policies_path)
        policies = {}
    else:
        try:
            with open(policies_path, encoding="utf-8") as fh:
                policies = json.load(fh)
        except (OSError, json.JSONDecodeError) as exc:
            return ["%s: %s" % (policies_path, exc)]
        if not isinstance(policies, dict):
            return ["%s: must be an object keyed by course id" % policies_path]
        for key, value in policies.items():
            if not isinstance(key, str) or key.startswith("_"):
                continue
            label = "%s[%s]" % (os.path.basename(policies_path), key)
            if not GOLF_ID.match(key):
                out.append("%s: key must look like osm:w123" % label)
            if not isinstance(value, dict):
                out.append("%s: must be an object" % label)
                continue
            out.extend(golf_fact_errors(label, value, course=False))
    for rid in region_ids:
        path = os.path.join(data_dir, rid, "golf.json")
        if not os.path.exists(path):
            out.append("%s: missing public/data/%s/golf.json" % (rid, rid))
            continue
        try:
            with open(path, encoding="utf-8") as fh:
                doc = json.load(fh)
        except (OSError, json.JSONDecodeError) as exc:
            out.append("%s: %s" % (path, exc))
            continue
        if not isinstance(doc, dict):
            out.append("%s: golf.json must be an object" % rid)
            continue
        if not isinstance(doc.get("source"), str) or not doc.get("source").strip():
            out.append("%s: source is required" % rid)
        try:
            datetime.date.fromisoformat(doc.get("generated") or "")
        except (TypeError, ValueError):
            out.append("%s: generated must be YYYY-MM-DD" % rid)
        courses = doc.get("courses")
        if not isinstance(courses, list):
            out.append("%s: courses must be a list" % rid)
            continue
        ids = []
        for i, course in enumerate(courses):
            label = "%s courses[%d]" % (rid, i)
            if not isinstance(course, dict):
                out.append("%s: must be an object" % label)
                continue
            out.extend(golf_fact_errors(label, course, course=True))
            if isinstance(course.get("id"), str):
                ids.append(course["id"])
        dup = sorted({i for i in ids if ids.count(i) > 1})
        if dup:
            out.append("%s: duplicate course id(s): %s" % (rid, ", ".join(dup)))
        maps_path = os.path.join(data_dir, rid, "golf_maps.json")
        if os.path.exists(maps_path):
            out.extend(golf_maps_problems(rid, maps_path, set(ids)))
    return out


def golf_maps_problems(rid, path, course_ids):
    """Optional golf_maps.json: mapped course ids must exist, and geometry lists must be arrays."""
    out = []
    try:
        with open(path, encoding="utf-8") as fh:
            doc = json.load(fh)
    except (OSError, json.JSONDecodeError) as exc:
        return ["%s: %s" % (path, exc)]
    if not isinstance(doc, dict):
        return ["%s: golf_maps.json must be an object" % rid]
    courses = doc.get("courses")
    if not isinstance(courses, dict):
        return ["%s: golf_maps.json courses must be an object" % rid]
    mapped = doc.get("mapped")
    if mapped is not None and not isinstance(mapped, list):
        out.append("%s: golf_maps.json mapped must be a list" % rid)
    for cid, feat in courses.items():
        label = "%s golf_maps[%s]" % (rid, cid)
        if cid not in course_ids:
            out.append("%s: course id is not in golf.json" % label)
        if not isinstance(feat, dict):
            out.append("%s: must be an object" % label)
            continue
        holes = feat.get("holes") if "holes" in feat else feat.get("h")
        if holes is not None and not isinstance(holes, list):
            out.append("%s: holes must be a list" % label)
            continue
        for key in ("greens", "fairways", "paths", "g", "f", "p"):
            if key in feat and not isinstance(feat.get(key), list):
                out.append("%s: %s must be a list" % (label, key))
        for hole in holes or []:
            if isinstance(hole, dict):
                if not isinstance(hole.get("n"), int) or not isinstance(hole.get("pts"), list):
                    out.append("%s: hole needs n and pts" % label)
                    break
            elif not (isinstance(hole, list) and hole and isinstance(hole[0], int) and isinstance(hole[-1], list)):
                out.append("%s: hole needs n and pts" % label)
                break
    return out


def main(argv):
    raw_regions = json.load(open(os.path.join(ROOT, "public", "data", "regions.json")))
    regions = [r["id"] for r in raw_regions]
    only = [a for a in argv if not a.startswith("--")]
    if only: regions = [r for r in regions if r in only]
    key_bad = unknown_region_keys(raw_regions)
    if key_bad:
        for rid, keys in key_bad:
            hint = " (the app reads 'rule', not 'rules')" if "rules" in keys else ""
            print(f"FAIL {rid:12} unknown region key(s): {', '.join(keys)}{hint}")
    base = json.load(open(BASE)) if os.path.exists(BASE) else {}
    bi, br = base.get("red_islands", {}), base.get("ring_code_errors", {})
    allow = json.load(open(ALLOW))["islands"] if os.path.exists(ALLOW) else []
    sr_all = {}
    gbase = GR.load_json(GR.BASE, {}).get("regions", {}); gallow = GR.load_json(GR.ALLOW, {}); gdata = {}; gnotes = []
    updating_g = "--update-guess-baseline" in argv
    counts, rcounts, bad = {}, {}, []
    for r in regions:
        segs = load(r)
        if not segs: continue
        isl, rer = red_islands(segs), ring_errors(segs)
        counts[r] = len(isl); rcounts[r] = len(rer); allowed = bi.get(r, 0); rallowed = br.get(r, 0)
        st = "FAIL" if len(isl) > allowed or len(rer) > rallowed else "ok"
        print(f"{st:4} {r:12} segments={len(segs):6} red_islands={len(isl)} (baseline {allowed}) ring_code_errors={len(rer)} (baseline {rallowed})")
        if len(isl) > allowed:
            for x in sorted(isl, key=lambda x: -x["neighbours"])[:10]: print("      island", x)
            bad.append(r)
        if len(rer) > rallowed: print("      ring segments with no usable speed at", rer[:5]); bad.append(r)
        sr = same_road(r, segs, allow); sr_all[r] = sr; new = [x for x in sr if not x["allow"]]
        print(f"     {'FAIL' if new else 'ok':4} same-road islands={len(sr)} (allowlisted {len(sr) - len(new)}, source-confirmed {sum(1 for x in sr if x['allow'] and x['allow'].get('status') in ('real', 'source-confirmed'))}, new {len(new)})")
        for x in new[:10]: print("      NEW same-road island:", {k: x[k] for k in ("name", "m", "hw", "codes", "mph_in", "mph_out", "kind", "at", "src")})
        if new: bad.append(r)
        gdata[r] = GR.compute(r, segs, ix_names(r), CE.record(r), gallow)
        if not updating_g and "--allowlist-guessed" not in argv:
            gf, gn = GR.check(r, gdata[r], gbase.get(r), gallow, "--strict-ratchet" in argv)
            if only and r not in gbase: gf, gn = [], gn + [f"{r}: no guessed-roads baseline yet (CI will fail until: python scripts/validate_data.py --update-guess-baseline)"]
            for x in gf: print("FAIL guessed", x)
            gnotes += gn
            if gf: bad.append("guessed_roads")
    if gdata and not updating_g and "--allowlist-guessed" not in argv:
        for x in gnotes: print("NOTE guessed", x)
        print(GR.summary_line(gdata))
    if "--allowlist-guessed" in argv: GR.seed_allowlist(gdata, gallow); print("allowlist written", GR.ALLOW)
    if updating_g: GR.write_baseline(gdata, GR.load_json(GR.BASE, {})); print("baseline written", GR.BASE)
    if "--guessed-report" in argv: GR.write_report(gdata, gallow, lambda r: (load(r), ix_names(r))); print("report written", GR.REPORT)
    if "--allowlist-unreviewed" in argv:   # list today's unlisted islands ("source-confirmed" keeps its data cite; review the diff!)
        for r, sr in sr_all.items():
            for x in sr:
                if not x["allow"]: allow.append({"region": r, "road": x["name"], "at": x["at"], "m": x["m"], "mph": x["mph_in"], "sides": x["mph_out"], "kind": x["kind"],
                                  "status": "source-confirmed" if x["kind"] == "confirmed" else "unreviewed", "cite": x["src"]})
        old = json.load(open(ALLOW)) if os.path.exists(ALLOW) else {}
        json.dump({"_note": old.get("_note", ""), "islands": allow}, open(ALLOW, "w"), indent=1); print("allowlist written", ALLOW)
    if "--report" in argv:
        rows = [(r, x) for r, sr in sr_all.items() for x in sr]
        print(json.dumps({r: len(sr) for r, sr in sr_all.items()}))
        json.dump([{"region": r, **{k: x[k] for k in ("name", "m", "hw", "codes", "mph_in", "mph_out", "kind", "at", "src")}, "status": (x["allow"] or {}).get("status", "NEW")} for r, x in rows],
                  open(os.path.join(ROOT, "research", "red_islands_report.json"), "w"), indent=1)
    golf_ids = only if only else [r["id"] for r in raw_regions]
    gerr = golf_problems(os.path.join(ROOT, "public", "data"), os.path.join(ROOT, "research", "golf_policies.json"), golf_ids)
    for e in gerr:
        print("FAIL golf", e)
    if gerr:
        bad.append("golf")
    else:
        print("ok   golf regions=%d" % len(golf_ids))
    if "--update-baseline" in argv:
        json.dump({**{k: v for k, v in base.items() if k not in ("red_islands", "ring_code_errors")}, "_note": base.get("_note", "Reviewed known cases. Fail = more than this. Lower when fixed; raise only after checking the listed islands."),
                   "red_islands": dict(sorted({**bi, **counts}.items())), "ring_code_errors": dict(sorted({**br, **{k: v for k, v in rcounts.items() if v}}.items()))},
                  open(BASE, "w"), indent=1); print("baseline written", BASE)
        if not key_bad and not gerr:
            return 0
    if not only:   # local-enforcement gate: every live region must record its sheriff/police/city source check
        if CE.main([a for a in argv if a == "--strict"]): bad.append("enforcement")
    if key_bad:
        bad.append("region_keys")
    print("RESULT", "ALL OK" if not bad else "FAIL " + ",".join(sorted(set(bad))))
    return 1 if bad else 0

if __name__ == "__main__": sys.exit(main(sys.argv[1:]))
