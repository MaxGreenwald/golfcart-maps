"""/road-coverage: unlisted Road Coverage dashboard (Max t727u, Dec 16 2026), plus one drill-down page per region at
/road-coverage/<region slug>/. Every number, date and change comes from repo data or git history at build time:

  road miles and classes   scripts/road_coverage_stats.js (public/data tiles, public/roadrule.js, the map's own rule)
  validation checks        scripts/validate_data.py functions + research/validation_baseline.json + red_island_allowlist.json
  local rule sources       research/regions/<id>.json enforcement records, research/access_sources.json
  change history           git log of road data files (public/data/<id>/, research/regions/<id>.json, rules.json, regions.json)
  dealers                  public/evolution/dealers.json against region bounding boxes

Unlisted: noindex (meta + public/_headers), never in the sitemap, never linked from another page or the nav
(tests/test_road_coverage.py). No prices, terms or "free" here; never the word the verified-wording check bans."""
import datetime, html, json, math, os, re, subprocess, sys
from zoneinfo import ZoneInfo

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import seo_common as C
import validate_data as V
import check_enforcement as CE

ROOT, PUB = C.ROOT, C.PUB
PATH = "/road-coverage"
PT = ZoneInfo("America/Los_Angeles")
NEAR_MI = 25          # "near" a mapped region: dealer within this many miles of the region's box
FEED_N = 24           # recent improvements on the overview
REGION_FEED_N = 15
WEEKS = 12
e = lambda s: html.escape(str(s), quote=True)
# Copy rules for every rendered page (tests/test_road_coverage.py checks the output too).
BANNED = re.compile(r"(?i)verified|\bbeta\b|\bfree\b|exclusiv|\$\d|\u2014")

ROADFILE = re.compile(r"^public/data/([a-z0-9]+)/(?:index\.json|tiles/)|^research/regions/([a-z0-9]+)\.json$|^public/data/(rules|regions)\.json$")
# Commit subjects become feed lines. Skip process noise and anything naming a person or an internal chat id.
SKIP = re.compile(r"(?i)\bmerge\b|\bwip\b|checkpoint|revert|typo|allowlist|\btests?\b|\bbeta\b|verified|#\d|\bMax\b|\bMark\b|\bt\d+[a-z]\d*\b|"
                  r"by mistake|preview|\bbot\b|agent|Reginald|Dobby|Magnolio|guard-change|conflict|\bflag \d|\bQR\b|'i'")
PAREN_INTERNAL = re.compile(r"\s*\((?:[^()]*\b(?:Max|Mark|Kevin|call|email|OK|t\d+[a-z]\d*)\b[^()]*)\)")


def read(p):
    with open(p, encoding="utf-8", errors="replace") as f:
        return f.read()


def nice(d):
    return datetime.date.fromisoformat(d).strftime("%b %-d, %Y")


def js_data(o):
    return json.dumps(o, ensure_ascii=False, separators=(",", ":")).replace("</", "<\\/")


def fmt_mi(x):
    return f"{x:,.0f}" if x >= 10 else f"{x:,.1f}"


def pct(a, b):
    return round(100 * a / b) if b else 0


def stats():
    out = subprocess.run(["node", os.path.join(HERE, "road_coverage_stats.js")], capture_output=True, text=True, check=True).stdout
    return {s["id"]: s for s in json.loads(out)}


def clean_subject(s, short=None):
    """Commit subject -> feed line, or None to skip. short: {region id: short name} turns an 'hhi:' prefix into 'Hilton Head:'."""
    m = re.match(r"^([A-Za-z0-9]+):\s*", s)
    if short and m and m.group(1).lower() in short:
        s = short[m.group(1).lower()] + ": " + s[m.end():]
    s = re.sub(r"\s*\(#\d+\)\s*$", "", s.strip())
    s = PAREN_INTERNAL.sub("", s)
    s = re.sub(r",?\s*\bper (?:Max|Mark)\b[^,;]*", "", s)
    if SKIP.search(s) or len(s) < 12:
        return None
    s = s.replace("\u2014", ", ").replace(" -- ", ", ").strip().rstrip(".;,")
    if len(s) > 170:
        s = s[:167].rsplit(" ", 1)[0].rstrip(",;:") + "..."
    return s[0].upper() + s[1:]


def git(*args):
    try:
        return subprocess.run(["git", "-C", ROOT, *args], capture_output=True, text=True, check=True).stdout
    except (OSError, subprocess.CalledProcessError):
        return ""


def history(short=None):
    """Road-data commits, newest first: [{sha, date (PT, YYYY-MM-DD), subject (cleaned or None), regions: set, all: bool}]."""
    raw = git("log", "--no-merges", "--format=%x1e%H%x1f%cI%x1f%s", "--name-only", "--", "public/data", "research/regions")
    out = []
    for block in raw.split("\x1e")[1:]:
        head, _, files = block.partition("\n")
        sha, when, subj = head.split("\x1f", 2)
        regs, shared = set(), False
        for f in files.split("\n"):
            m = ROADFILE.match(f.strip())
            if not m: continue
            if m.group(3): shared = True
            else: regs.add(m.group(1) or m.group(2))
        if not regs and not shared: continue
        d = datetime.datetime.fromisoformat(when).astimezone(PT).date()
        out.append({"sha": sha, "date": d.isoformat(), "subject": clean_subject(subj, short), "regions": regs, "shared": shared})
    return out


def first_added():
    """{region id: PT date its road data first landed} from git (index.json added)."""
    raw = git("log", "--diff-filter=A", "--format=%x1e%cI", "--name-only", "--", "public/data/*/index.json")
    out = {}
    for block in raw.split("\x1e")[1:]:
        head, _, files = block.partition("\n")
        d = datetime.datetime.fromisoformat(head.strip()).astimezone(PT).date().isoformat()
        for f in files.split("\n"):
            m = re.match(r"^public/data/([a-z0-9]+)/index\.json$", f.strip())
            if m and (m.group(1) not in out or d < out[m.group(1)]): out[m.group(1)] = d
    return out


def checks(rid, raw_region, base, allow, sources):
    """Pass/watch/fail rows for one region, from the same functions and files scripts/validate_data.py uses."""
    segs = V.load(rid)
    isl, rer = V.red_islands(segs), V.ring_errors(segs)
    bi, br = base.get("red_islands", {}).get(rid, 0), base.get("ring_code_errors", {}).get(rid, 0)
    sr = V.same_road(rid, segs, allow); new = [x for x in sr if not x["allow"]]
    rec = CE.record(rid); probs = CE.problems(rid, rec)
    keys = V.unknown_region_keys([raw_region])
    rows = [
        ("Short red gaps between legal roads", "pass" if len(isl) <= bi else "fail",
         f"{len(isl)} found, within the {bi} already reviewed" if len(isl) <= bi else f"{len(isl)} found, {bi} reviewed"),
        ("Roundabout speeds carried through", "pass" if len(rer) <= br else "fail", f"{len(rer)} ring segments without a usable speed (reviewed: {br})"),
        ("Speed changes along one road reviewed", "pass" if not new else "fail",
         f"{len(sr)} found, {len(sr) - len(new)} reviewed" + (f", {len(new)} new" if new else "")),
    ]
    if probs:
        rows.append(("Local enforcement source checked", "fail", "record incomplete"))
    else:
        res = rec["result"]
        txt = {"bans_applied": "local bans and designations are in the map", "none_found": "searched, no local list beyond state law",
               "bans_pending": f"{len(rec.get('missing') or [])} listed local ban(s) not drawn yet, tracked"}[res]
        rows.append(("Local enforcement source checked", "watch" if res == "bans_pending" else "pass", f"checked {rec['checked']}: {txt}"))
    acc = sources.get("regions", {}).get(rid) or sources.get("state_law", {}).get(rid)
    rows.append(("Local access rules searched and recorded", "pass" if acc else "watch",
                 ("local source on file" if rid in sources.get("regions", {}) else "state law applies, no local ordinance found") if acc else "not recorded yet"))
    rows.append(("Region settings valid", "fail" if keys else "pass", "all keys read by the app" if not keys else "unknown keys"))
    status = "fail" if any(r[1] == "fail" for r in rows) else "watch" if any(r[1] == "watch" for r in rows) else "pass"
    return {"rows": rows, "status": status, "segments": len(segs), "enforcement": None if probs else rec}


def box_dist_mi(lat, lng, b):
    cl = min(max(lat, b[0]), b[2]); cg = min(max(lng, b[1]), b[3])
    return math.hypot((lat - cl) * 69.0, (lng - cg) * 69.0 * math.cos(math.radians(lat)))


def dealers(regs):
    p = os.path.join(PUB, "evolution", "dealers.json")
    if not os.path.exists(p): return None
    ds = json.loads(read(p))["dealers"]
    out = []
    for d in ds:
        best = min(((box_dist_mi(d["lat"], d["lng"], r["bbox"]), r["id"]) for r in regs), default=(1e9, None))
        out.append({"name": d["name"], "city": d.get("city", ""), "state": d.get("state", ""), "lat": d["lat"], "lng": d["lng"],
                    "dist": round(best[0], 1), "region": best[1] if best[0] <= NEAR_MI else None})
    return out


def collect():
    raw = json.loads(read(os.path.join(PUB, "data", "regions.json")))
    regs = [r for r in raw if not r.get("hidden")]
    S = stats()
    base = json.loads(read(V.BASE)) if os.path.exists(V.BASE) else {}
    allow = json.loads(read(V.ALLOW))["islands"] if os.path.exists(V.ALLOW) else []
    sources = json.loads(read(os.path.join(ROOT, "research", "access_sources.json")))
    hist = history({r["id"]: r["short"] for r in regs}); added = first_added()
    towns = {}
    tdir = os.path.join(ROOT, "content", "towns")
    for d in (os.listdir(tdir) if os.path.isdir(tdir) else []):
        if os.path.isdir(os.path.join(tdir, d)):
            towns[d] = len([f for f in os.listdir(os.path.join(tdir, d)) if f.endswith(".json") and not f.startswith("_")])
    ds = dealers(regs)
    rows = []
    for r in regs:
        s = S.get(r["id"])
        if not s: continue
        ck = checks(r["id"], r, base, allow, sources)
        rh = [h for h in hist if r["id"] in h["regions"]]
        acc = sources.get("regions", {}).get(r["id"])
        sl = sources.get("state_law", {}).get(r["id"])
        rows.append({"r": r, "s": s, "ck": ck, "hist": rh, "added": added.get(r["id"]), "towns": towns.get(r["slug"], 0), "access": acc, "state_law": sl,
                     "dealers": [d for d in (ds or []) if d["region"] == r["id"]]})
    return {"rows": rows, "hist": hist, "dealers": ds, "today": C.today()}


# ---------- rendering ----------

def head(title, extra=""):
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow">
<title>{e(title)}</title>
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon.svg" type="image/svg+xml">
<meta name="theme-color" content="#0b2733">
<link rel="stylesheet" href="/vendor/leaflet/leaflet.css">
<link rel="stylesheet" href="{PATH}/coverage.css">{extra}
</head><body>"""


def topbar(today, crumb=""):
    return f"""<header class="top"><div class="wrap topin">
<a class="brand" href="{PATH}/"><span class="logo" aria-hidden="true">🏖️</span><span><b>Golf Cart Maps</b><small>Road coverage</small></span></a>
<div class="live"><span class="dot" aria-hidden="true"></span>Built {e(nice(today))}</div></div>{crumb}</header>"""


def foot(today):
    return f"""<footer class="wrap foot"><p>Golf Cart Maps road coverage, built {e(nice(today))} from the same road data and rule engine as the live map at golfcartmap.com.
Every figure on this page is computed from that data at build time. Not legal advice; posted signs and local law win.</p></footer>"""


def bar(parts, total):
    """Stacked bar: parts = [(css class, miles, label)]."""
    segs = "".join(f'<i class="{c}" style="width:{100 * v / total:.2f}%" title="{e(l)}: {fmt_mi(v)} mi"></i>' for c, v, l in parts if total and v > 0)
    return f'<div class="sbar" role="img" aria-label="{e("; ".join(f"{l} {fmt_mi(v)} mi" for c, v, l in parts))}">{segs}</div>'


CLS = [("legal", "g", "Legal, posted limit"), ("likely", "lg", "Likely legal, check signs"), ("cartpath", "cp", "Cart paths"), ("no", "no", "Not allowed")]


def mix(m):
    return [(c, m[k], l) for k, c, l in CLS]


def legend():
    return '<div class="lgd">' + "".join(f'<span><i class="{c}"></i>{l}</span>' for k, c, l in CLS) + "</div>"


def status_pill(st):
    return {"pass": '<span class="pill ok">All checks passing</span>', "watch": '<span class="pill watch">Passing, items tracked</span>',
            "fail": '<span class="pill bad">Needs attention</span>'}[st]


def kpi(label, value, sub=""):
    return f'<div class="kpi"><div class="kl">{e(label)}</div><div class="kv">{value}</div>{f"<div class=ks>{sub}</div>" if sub else ""}</div>'


def legal(m):
    return m["legal"] + m["likely"] + m["cartpath"]


def posted_mi(s):
    return sum(v for k, v in s["codes"].items() if k in "tvmsdorknq")


def model_mi(s):
    """Automated Road-Class Model (Max t731u, t731s4190): small residential streets with no recorded speed, at the road-type default."""
    return s.get("model_mi", 0)


def cartpath_mi(s):
    return s["codes"].get("c", 0)


def pct1(a, b):
    return f"{100 * a / b:.1f}" if b else "0.0"


def source_links(row):
    """Unique http(s) links cited for a region: road-level sources, enforcement record, access source."""
    ix = json.loads(read(os.path.join(PUB, "data", row["r"]["id"], "index.json")))
    urls = {u for u, _ in ix.get("sources", []) if re.match(r"https?://", u or "")}
    rec = row["ck"]["enforcement"] or {}
    urls |= {x.get("url") for x in rec.get("sources", []) if re.match(r"https?://", x.get("url", ""))}
    if row["access"] and row["access"].get("url"): urls.add(row["access"]["url"])
    if row["state_law"] and row["state_law"].get("law_url"): urls.add(row["state_law"]["law_url"])
    return urls


def weekly(hist, today):
    end = datetime.date.fromisoformat(today)
    start = end - datetime.timedelta(days=end.weekday()) - datetime.timedelta(weeks=WEEKS - 1)
    wk = [0] * WEEKS
    for h in hist:
        d = datetime.date.fromisoformat(h["date"])
        i = (d - start).days // 7
        if 0 <= i < WEEKS: wk[i] += 1
    return start, wk


def svg_bars(vals, labels, title):
    w, hgt, n = 600, 150, len(vals); mx = max(vals) or 1; bw = w / n
    out = ['<div class="chartwrap">' + f'<svg viewBox="0 0 {w} {hgt + 34}" class="chart" role="img" aria-label="{e(title)}">']
    for i, v in enumerate(vals):
        bh = (hgt - 18) * v / mx; x = i * bw + bw * 0.18
        out.append(f'<rect x="{x:.1f}" y="{hgt - bh:.1f}" width="{bw * 0.64:.1f}" height="{bh:.1f}" rx="4" class="b"><title>{e(labels[i])}: {v}</title></rect>')
        if v: out.append(f'<text x="{x + bw * 0.32:.1f}" y="{hgt - bh - 5:.1f}" class="bv">{v}</text>')
        out.append(f'<text x="{x + bw * 0.32:.1f}" y="{hgt + 18}" class="bl">{e(labels[i])}</text>')
    out.append(f'<line x1="0" x2="{w}" y1="{hgt}" y2="{hgt}" class="ax"/></svg></div>')
    return "".join(out)


def feed(items, names, n):
    lis = []
    for h in items:
        if not h["subject"]: continue
        tags = "".join(f'<a class="tag" href="{PATH}/{e(names[x][1])}/">{e(names[x][0])}</a>' for x in sorted(h["regions"]) if x in names)[:2000]
        lis.append(f'<li><time datetime="{h["date"]}">{datetime.date.fromisoformat(h["date"]).strftime("%b %-d, %Y")}</time><div><p>{e(h["subject"])}</p>{f"<div class=tags>{tags}</div>" if tags and len(h["regions"]) <= 6 else ""}</div></li>')
        if len(lis) >= n: break
    return '<ol class="feed">' + "".join(lis) + "</ol>" if lis else '<p class="muted">No road data changes recorded in git history for this region yet.</p>'


def overview(M):
    rows, today = M["rows"], M["today"]
    names = {x["r"]["id"]: (x["r"]["short"], x["r"]["slug"]) for x in rows}
    tot = lambda f: sum(f(x) for x in rows)
    road = tot(lambda x: x["s"]["road_mi"]); segs = tot(lambda x: x["s"]["segments"])
    lsv = {k: tot(lambda x, k=k: x["s"]["lsv"][k]) for k, _, _ in CLS}
    cart = {k: tot(lambda x, k=k: x["s"]["cart"][k]) for k, _, _ in CLS}
    posted = tot(lambda x: posted_mi(x["s"]))
    model = tot(lambda x: model_mi(x["s"]))
    cpath = tot(lambda x: cartpath_mi(x["s"]))
    rest = road - posted - model - cpath
    src_mi = tot(lambda x: x["s"]["src"]["gov"]["mi"] + x["s"]["src"]["sign"]["mi"] + x["s"]["src"]["other"]["mi"])
    gov_mi = tot(lambda x: x["s"]["src"]["gov"]["mi"]); sign_mi = tot(lambda x: x["s"]["src"]["sign"]["mi"])
    links = set().union(*(source_links(x) for x in rows)) if rows else set()
    states = sorted({x["r"]["state"] for x in rows})
    st = {k: sum(1 for x in rows if x["ck"]["status"] == k) for k in ("pass", "watch", "fail")}
    enf = sum(1 for x in rows if x["ck"]["enforcement"])
    towns = tot(lambda x: x["towns"])
    t = datetime.date.fromisoformat(today)
    last30 = [h for h in M["hist"] if (t - datetime.date.fromisoformat(h["date"])).days < 30]
    reg30 = len(set().union(*(h["regions"] for h in last30))) if last30 else 0
    k = [kpi("Regions mapped", f"{len(rows)}", f"across {len(states)} states"),
         kpi("Road miles mapped", fmt_mi(road), f"{segs:,} road segments classified"),
         kpi("LSV-legal miles", fmt_mi(legal(lsv)), f"{pct(legal(lsv), road)}% of mapped roads"),
         kpi("Golf cart legal miles", fmt_mi(legal(cart)), f"{fmt_mi(cart['cartpath'])} mi of cart paths"),
         kpi("Total speed coverage", f"{pct1(posted + model, road)}%", f"{fmt_mi(posted + model)} mi covered"),
         kpi("Source links cited", f"{len(links):,}", f"{fmt_mi(src_mi)} mi tied to a cited source"),
         kpi("Local enforcement sources checked", f"{enf} of {len(rows)}", "sheriff, police, city or county rules"),
         kpi("Road data updates, last 30 days", f"{len(last30)}", f"touching {reg30} regions")]
    start, wk = weekly(M["hist"], today)
    wl = [(start + datetime.timedelta(weeks=i)).strftime("%b %-d") for i in range(WEEKS)]
    added = sorted(x["added"] for x in rows if x["added"])
    growth = ""
    if added and len(added) == len(rows):
        a0 = datetime.date.fromisoformat(added[0]); w0 = a0 - datetime.timedelta(days=a0.weekday())
        weeks = [w0 + datetime.timedelta(weeks=i) for i in range((t - w0).days // 7 + 1)]
        cum = [sum(1 for a in added if a < (w + datetime.timedelta(days=7)).isoformat()) for w in weeks]
        growth = f'<section class="card"><h2>Regions on the map over time</h2><p class="muted">Running total by week, from the date each region\'s road data first landed (git history).</p>{svg_bars(cum, [w.strftime("%b %-d") for w in weeks], "Regions on the map by week")}</section>'
    D = M["dealers"]
    dealer_card = ""
    if D:
        inside = sum(1 for d in D if d["dist"] == 0); near = sum(1 for d in D if 0 < d["dist"] <= NEAR_MI)
        by = {}
        for d in D:
            if d["region"]: by[d["region"]] = by.get(d["region"], 0) + 1
        top = sorted(by.items(), key=lambda kv: -kv[1])[:8]
        dealer_card = (f'<section class="card evo"><h2>Evolution dealers near mapped roads</h2><div class="kpis k3">'
                       + kpi("Dealers listed", f"{len(D)}") + kpi("Inside a mapped region", f"{inside}") + kpi(f"Another within {NEAR_MI} mi", f"{near}")
                       + '</div><ul class="toplist">' + "".join(f'<li><a href="{PATH}/{e(names[rid][1])}/">{e(names[rid][0])}</a><b>{n}</b></li>' for rid, n in top) + "</ul>"
                       + '<p class="muted">Distance is from the dealer to the edge of the region\'s mapped area. Purple dots on the map above.</p></section>')
    trs = []
    for x in sorted(rows, key=lambda x: -x["s"]["road_mi"]):
        s, r = x["s"], x["r"]; last = x["hist"][0]["date"] if x["hist"] else (s["generated"] or "")
        trs.append(f'<tr data-st="{e(r["state"])}" data-status="{x["ck"]["status"]}"><td data-v="{e(r["name"])}"><a href="{PATH}/{e(r["slug"])}/">{e(r["name"])}</a></td>'
                   f'<td data-v="{e(r["state"])}">{e(r["state"])}</td><td data-v="{s["road_mi"]:.1f}" class="n">{fmt_mi(s["road_mi"])}</td>'
                   f'<td data-v="{legal(s["lsv"]):.1f}" class="n">{fmt_mi(legal(s["lsv"]))}</td><td data-v="{legal(s["cart"]):.1f}" class="n">{fmt_mi(legal(s["cart"]))}</td>'
                   f'<td data-v="{pct1(posted_mi(s) + model_mi(s), s["road_mi"])}" class="n">{pct1(posted_mi(s) + model_mi(s), s["road_mi"])}%</td>'
                   f'<td data-v="{ {"pass": 0, "watch": 1, "fail": 2}[x["ck"]["status"]]}"><span class="sd {x["ck"]["status"]}"></span>{ {"pass": "Passing", "watch": "Tracked", "fail": "Attention"}[x["ck"]["status"]]}</td>'
                   f'<td data-v="{e(last)}">{e(last)}</td></tr>')
    mapdata = [{"n": x["r"]["name"], "u": f'{PATH}/{x["r"]["slug"]}/', "c": x["r"]["center"], "mi": round(x["s"]["road_mi"]), "ok": round(legal(x["s"]["lsv"])), "st": x["ck"]["status"]} for x in rows]
    dd = [[d["lat"], d["lng"], d["name"], d["city"], d["state"]] for d in (D or [])]
    body = f"""{topbar(today)}
<main class="wrap">
<section class="hero"><h1>Road coverage</h1><p>Where golf carts and street-legal LSVs can drive, region by region. Each region's roads are classified by the same rule engine as the live map, checked against local sources, and re-validated on every change.</p>
<div class="pills"><span class="pill ok">{st['pass']} regions passing every check</span>{f'<span class="pill watch">{st["watch"]} with tracked items</span>' if st['watch'] else ''}{f'<span class="pill bad">{st["fail"]} need attention</span>' if st['fail'] else ''}<span class="pill">{towns} town guides</span></div></section>
<div class="kpis">{''.join(k)}</div>
<section class="card"><h2>Coverage map</h2><div id="usmap" class="map big" aria-label="Map of covered regions"></div>
<div class="maplgd"><span><i class="sd pass"></i>Region, all checks passing</span><span><i class="sd watch"></i>Region with tracked items</span>{'<label><input type="checkbox" id="showDealers" checked> <i class="sd evo"></i>Evolution dealers</label>' if D else ''}</div></section>
<div class="grid2">
<section class="card"><h2>Road miles by class</h2><p class="muted">All {fmt_mi(road)} mapped miles, classified the way the live map colors them.</p>
<h3>Street-legal LSV</h3>{bar(mix(lsv), road)}<h3>Golf cart mode</h3>{bar(mix(cart), road)}{legend()}
<table class="mini"><tr><th></th><th class="n">LSV mi</th><th class="n">Golf cart mi</th></tr>{''.join(f'<tr><td><i class="sw {c}"></i>{l}</td><td class="n">{fmt_mi(lsv[kk])}</td><td class="n">{fmt_mi(cart[kk])}</td></tr>' for kk, c, l in CLS)}</table></section>
<section class="card"><h2>What backs the data</h2><p class="muted">Miles of road tied to a cited source, by source type.</p>
{bar([("gov", gov_mi, "Government records and codes"), ("sign", sign_mi, "Street-level sign images"), ("oth", src_mi - gov_mi - sign_mi, "Other published sources")], src_mi)}
<div class="lgd"><span><i class="gov"></i>Government records and codes, {fmt_mi(gov_mi)} mi</span><span><i class="sign"></i>Street-level sign images, {fmt_mi(sign_mi)} mi</span><span><i class="oth"></i>Other published sources, {fmt_mi(src_mi - gov_mi - sign_mi)} mi</span></div>
<h3>Speed coverage: {pct1(posted + model, road)}% of mapped miles</h3>
{bar([("sign", posted, "Posted or official speed"), ("mdl", model, "Automated Road-Class Model"), ("cp", cpath, "Cart paths"), ("rest", rest, "Untagged through-roads")], road)}
<div class="lgd"><span><i class="sign"></i>Posted or official speed, {pct1(posted, road)}%</span><span><i class="mdl"></i>Automated Road-Class Model, {pct1(model, road)}%</span><span><i class="cp"></i>Cart paths, {pct1(cpath, road)}%</span><span><i class="rest"></i>Untagged through-roads, {pct1(rest, road)}%</span></div>
<p>{pct1(posted, road)}% of mapped miles carry a posted or official speed limit (sign image, government record, or OpenStreetMap speed tag). Another {pct1(model, road)}% are small residential neighborhood streets (residential, living street and service roads) with no recorded speed; the Automated Road-Class Model assigns them the 25 mph road-type default. Together that is {pct1(posted + model, road)}% speed coverage. Cart paths ({pct1(cpath, road)}%) have no speed limit of their own. The remaining {pct1(rest, road)}% are larger through-roads (secondary, tertiary, unclassified and similar) with no recorded speed; they show as likely legal, so riders know to check the posted signs.</p></section>
</div>
<div class="grid2">
<section class="card"><h2>Road data updates per week</h2><p class="muted">Commits that changed road data, last {WEEKS} weeks (git history).</p>{svg_bars(wk, wl, "Road data updates per week")}</section>
{growth}
</div>
<div class="grid2 feedgrid">
<section class="card"><h2>Recent improvements</h2>{feed(M['hist'], names, FEED_N)}</section>
{dealer_card}
</div>
<section class="card"><h2>All regions</h2>
<div class="filters"><input id="q" type="search" placeholder="Filter regions" aria-label="Filter regions"><select id="stf" aria-label="State"><option value="">All states</option>{''.join(f'<option>{e(s)}</option>' for s in states)}</select><span class="muted" id="cnt"></span></div>
<div class="tblwrap"><table id="regions" class="sortable"><thead><tr><th data-t="s">Region</th><th data-t="s">State</th><th data-t="n" class="n">Road mi</th><th data-t="n" class="n">LSV-legal mi</th><th data-t="n" class="n">Golf cart mi</th><th data-t="n" class="n">Speed coverage</th><th data-t="n">Checks</th><th data-t="s">Last change</th></tr></thead>
<tbody>{''.join(trs)}</tbody></table></div></section>
</main>{foot(today)}
<script>window.RC={js_data({"regions": mapdata, "dealers": dd})};</script>
<script src="/vendor/leaflet/leaflet.js"></script><script src="{PATH}/coverage.js"></script>
<script defer src="/hubspot.js"></script>
</body></html>"""
    return head("Road coverage | Golf Cart Maps") + body


def links_note(g):
    return f' <span class="muted">({g["links"]:,} links)</span>' if g["links"] > 1 else ""


def where(d):
    return "inside the mapped area" if d["dist"] == 0 else f'{d["dist"]:g} mi outside'


def rule_block(title, sub, cite):
    return f'<div class="rule"><h3>{e(title)}</h3><p class="rs">{e(sub)}</p>{f"<p class=cite>Law: {e(cite)}</p>" if cite else ""}</div>'


def region_page(M, x):
    r, s, ck, today = x["r"], x["s"], x["ck"], M["today"]
    names = {y["r"]["id"]: (y["r"]["short"], y["r"]["slug"]) for y in M["rows"]}
    road = s["road_mi"]; posted = posted_mi(s); model = model_mi(s)
    src_mi = sum(s["src"][k]["mi"] for k in ("gov", "sign", "other"))
    links = source_links(x)
    rec = ck["enforcement"]
    last = x["hist"][0]["date"] if x["hist"] else None
    dates = [("Road data built", s["generated"]), ("Local rules checked", rec and rec["checked"]), ("Last road data change", last), ("First on the map", x["added"])]
    k = [kpi("Road miles mapped", fmt_mi(road), f"{s['segments']:,} segments"),
         kpi("LSV-legal miles", fmt_mi(legal(s["lsv"])), f"{pct(legal(s['lsv']), road)}% of mapped roads"),
         kpi("Golf cart legal miles", fmt_mi(legal(s["cart"])), f"{fmt_mi(s['cart']['cartpath'])} mi of cart paths"),
         kpi("Total speed coverage", f"{pct1(posted + model, road)}%", f"{fmt_mi(posted + model)} mi covered"),
         kpi("Source links cited", f"{len(links):,}", f"{fmt_mi(src_mi)} mi tied to a source"),
         kpi("Road data changes", f"{len(x['hist'])}", "commits in git history")]
    srcs = []
    if rec:
        srcs += [(z["label"], z["url"], "Local enforcement") for z in rec.get("sources", []) if z.get("url")]
    if x["access"] and x["access"].get("url"):
        srcs.append((x["access"].get("label") or x["access"].get("kind", "Local access source"), x["access"]["url"], "Local access rules"))
    if x["state_law"] and x["state_law"].get("law_url"):
        srcs.append(("State law: " + (x["state_law"].get("law") or "")[:140].rsplit(" ", 1)[0], x["state_law"]["law_url"], "State law"))
    seen, src_li = set(), []
    for lab, url, kind in srcs:
        if url in seen: continue
        seen.add(url); src_li.append(f'<li><span class="sk">{e(kind)}</span><a href="{e(url)}" target="_blank" rel="noopener">{e(lab)}</a></li>')
    PRIV = re.compile(r"(?i)\bMax\b|call with|email|\bt\d+[a-z]\d*\b")
    grp = [g for g in s["groups"] if not PRIV.search(g["label"])][:10]
    KN = {"gov": "Government record", "sign": "Sign images", "other": "Published source"}
    grp_tr = "".join(f'<tr><td><span class="sk {g["kind"]}">{KN[g["kind"]]}</span> <a href="{e(g["url"])}" target="_blank" rel="noopener">{e(g["label"] or "Source")}</a>'
                     f'{links_note(g)}</td><td class="n">{g["n"]:,}</td><td class="n">{fmt_mi(g["mi"])}</td></tr>' for g in grp)
    chk = "".join(f'<li class="{st}"><span class="ci" aria-hidden="true">{ {"pass": "✓", "watch": "!", "fail": "✕"}[st]}</span><div><b>{e(n)}</b><span>{e(d)}</span></div><em>{ {"pass": "Pass", "watch": "Tracked", "fail": "Fail"}[st]}</em></li>' for n, st, d in ck["rows"])
    near = sorted(x["dealers"], key=lambda d: (d["dist"], d["name"]))
    dealer_card = ""
    if M["dealers"] is not None:
        dealer_card = (f'<section class="card evo"><h2>Evolution dealers in or near {e(r["short"])}</h2>' + (
            '<ul class="dealers">' + "".join(f'<li><b>{e(d["name"])}</b><span>{e(d["city"])}, {e(d["state"])}</span><em>{where(d)}</em></li>' for d in near) + "</ul>"
            if near else f'<p class="muted">No listed Evolution dealer within {NEAR_MI} mi of this region\'s mapped area.</p>') + "</section>")
    cmd = {"id": r["id"], "region": {k: r[k] for k in ("id", "state", "rule", "bbox", "center") if k in r}, "tiles": s["tiles"], "tileSize": s["tileSize"], "dealers": [[d["lat"], d["lng"], d["name"]] for d in near]}
    crumb = f'<nav class="wrap crumb" aria-label="Breadcrumb"><a href="{PATH}/">Road coverage</a><span>/</span><b>{e(r["name"])}</b></nav>'
    body = f"""{topbar(today, crumb)}
<main class="wrap">
<section class="hero"><h1>{e(r["name"])}</h1><p>{e(C.STATES.get(r["state"], r["state"]))}. {status_pill(ck["status"])}</p></section>
<div class="kpis k6">{''.join(k)}</div>
<div class="grid2 wide">
<section class="card"><div class="cardh"><h2>Road map</h2><div class="seg" role="group" aria-label="Vehicle"><button data-veh="lsv" class="on">Street-legal LSV</button><button data-veh="golf_cart">Golf cart</button></div></div>
<div id="rmap" class="map" aria-label="Map of {e(r["name"])} roads"></div>{legend()}<p class="muted" id="mapnote">Zoom in to see every street. Major roads show at this zoom.</p></section>
<section class="card"><h2>Rules</h2>{rule_block("Street-legal LSVs", s["rule"]["lsv"]["sub"], s["rule"]["lsv"]["cite"])}{rule_block("Golf carts", s["rule"]["cart"]["sub"], s["rule"]["cart"]["cite"])}
<h3>Local sources on file</h3>{'<ul class="srcs">' + ''.join(src_li) + '</ul>' if src_li else '<p class="muted">State law applies; no local source recorded.</p>'}</section>
</div>
<div class="grid2">
<section class="card"><h2>Miles by class</h2><h3>Street-legal LSV</h3>{bar(mix(s["lsv"]), road)}<h3>Golf cart mode</h3>{bar(mix(s["cart"]), road)}{legend()}
<table class="mini"><tr><th></th><th class="n">LSV mi</th><th class="n hs">LSV segments</th><th class="n">Golf cart mi</th></tr>{''.join(f'<tr><td><i class="sw {c}"></i>{l}</td><td class="n">{fmt_mi(s["lsv"][kk])}</td><td class="n hs">{s["lsv_n"][kk]:,}</td><td class="n">{fmt_mi(s["cart"][kk])}</td></tr>' for kk, c, l in CLS)}</table></section>
<section class="card"><h2>Validation checks</h2><ul class="checks">{chk}</ul><p class="muted">Run on every change by the build's data validation (scripts/validate_data.py) against reviewed baselines.</p></section>
</div>
<div class="grid2">
<section class="card"><h2>Key dates</h2><dl class="dates">{''.join(f'<div><dt>{e(a)}</dt><dd>{e(datetime.date.fromisoformat(b).strftime("%b %-d, %Y"))}</dd></div>' for a, b in dates if b)}</dl></section>
<section class="card"><h2>Road-level sources</h2><p class="muted">{pct1(posted, road)}% of this region's mapped miles carry a posted or official speed limit (sign image, government record, or OpenStreetMap speed tag), and {pct1(model, road)}% are small residential neighborhood streets with no recorded speed, covered by the Automated Road-Class Model at the 25 mph road-type default. Together that is {pct1(posted + model, road)}% speed coverage.</p>{f'<table class="mini src"><tr><th>Source</th><th class="n">Segments</th><th class="n">Miles</th></tr>{grp_tr}</table>' if grp_tr else '<p class="muted">Speeds here come from OpenStreetMap speed tags and road-type defaults.</p>'}</section>
</div>
<div class="grid2 feedgrid">
<section class="card"><h2>Change history</h2>{feed(x["hist"], names, REGION_FEED_N)}</section>
{dealer_card}
</div>
</main>{foot(today)}
<script>window.RC={js_data(cmd)};</script>
<script src="/vendor/leaflet/leaflet.js"></script><script src="/roadrule.js"></script><script src="{PATH}/coverage.js"></script>
<script defer src="/hubspot.js"></script>
</body></html>"""
    return head(f"{r['name']} road coverage | Golf Cart Maps") + body


def check_copy(path, txt):
    vis = re.sub(r"<script>window\.RC=.*?</script>", " ", txt, flags=re.S)
    m = BANNED.search(re.sub(r"<[^>]+>", " ", vis))
    if m: raise SystemExit(f"road coverage: banned text {m.group(0)!r} in {path}")


def build(out):
    M = collect()
    d = os.path.join(out, "road-coverage"); os.makedirs(d, exist_ok=True)
    pages = {os.path.join(d, "index.html"): overview(M)}
    for x in M["rows"]:
        pages[os.path.join(d, x["r"]["slug"], "index.html")] = region_page(M, x)
    for p, txt in pages.items():
        check_copy(p, txt)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8") as f:
            f.write(txt)
    return len(pages)


if __name__ == "__main__":
    import tempfile
    o = sys.argv[1] if len(sys.argv) > 1 else tempfile.mkdtemp()
    print("road coverage pages:", build(o), "in", o)
