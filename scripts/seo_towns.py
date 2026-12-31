#!/usr/bin/env python3
"""Render town pages from content/towns/<region>/<town>.json to dist/<region>/<town>.html (served at /<region>/<town>),
and add them to dist/sitemap.xml with lastmod = last_checked. content/towns/_example.json renders to /_preview/ (noindex)."""
import glob, math, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seo_common import *
import town_videos
TOWNS = os.path.join(ROOT, "content", "towns")
REQ = ["slug","region","name","state","question_title","answer_short","golf_cart","lsv","rules","faq","map_center","zoom","published","last_checked"]

def check(t, path):
    miss = [k for k in REQ if k not in t]
    if miss: raise SystemExit(f"{path}: missing {miss}")
    if len(t["answer_short"].split()) > 60: raise SystemExit(f"{path}: answer_short is over 60 words")
    for k in ("published", "last_checked"):
        if not re.match(r"^\d{4}-\d{2}-\d{2}$", t[k]): raise SystemExit(f"{path}: {k} must be YYYY-MM-DD")

# Nearby links for town guides that do not list "nearby" themselves (Gary GTM internal-linking pass, Dec 28 2026).
# A guide in a region with other guides links its same-region siblings. A guide that is the only one in its region
# links the closest town guides in other regions within NEAR_MILES, and always links its parent region page.
NEAR_MILES = 75
NEAR_MAX = 6
_INDEX = {}

def town_index(root=TOWNS):
    if root not in _INDEX:
        out = []
        for f in sorted(glob.glob(os.path.join(root, "*", "*.json"))):
            t = json.load(open(f, encoding="utf-8"))
            if os.path.basename(os.path.dirname(f)) == t.get("region"): out.append(t)
        _INDEX[root] = out
    return _INDEX[root]

def miles(a, b):
    la1, lo1 = a; la2, lo2 = b
    h = math.sin(math.radians(la2 - la1) / 2) ** 2 + math.cos(math.radians(la1)) * math.cos(math.radians(la2)) * math.sin(math.radians(lo2 - lo1) / 2) ** 2
    return 3958.8 * 2 * math.asin(math.sqrt(h))

def nearby_block(t, reg, root=TOWNS):
    """HTML for the nearby links of a town guide. Authored "nearby" lists render exactly as before."""
    rslug = t["region"]
    if t.get("nearby"):
        near = "".join(f"<li><a href=\"/{rslug}/{e(s)}\">{e(s.replace('-', ' ').title())}</a></li>" for s in t["nearby"])
        return "<h2>Nearby towns</h2><ul>" + near + "</ul>"
    allt = town_index(root)
    sibs = sorted((o for o in allt if o["region"] == rslug and o["slug"] != t["slug"]), key=lambda o: (miles(t["map_center"], o["map_center"]), o["slug"]))
    if sibs:
        lis = "".join(f"<li><a href=\"/{rslug}/{e(o['slug'])}\">{e(o['name'])}</a></li>" for o in sibs)
        return "<h2>Nearby towns</h2><ul>" + lis + "</ul>"
    names = {}
    for o in allt: names[o["name"]] = names.get(o["name"], 0) + 1
    close = sorted(((miles(t["map_center"], o["map_center"]), o["region"], o["slug"], o) for o in allt if o["region"] != rslug), key=lambda x: x[:3])
    close = [o for d, _r, _s, o in close if d <= NEAR_MILES][:NEAR_MAX]
    label = lambda o: o["name"] + (f" ({o['state']})" if names[o["name"]] > 1 else "")
    lis = "".join(f"<li><a href=\"/{e(o['region'])}/{e(o['slug'])}\">{e(label(o))}</a></li>" for o in close)
    parent = f"<li><a href=\"/{e(rslug)}\">{e(reg['name'])} golf cart map</a></li>"
    return "<h2>Nearby town guides</h2><ul>" + lis + parent + "</ul>"

def town_page(t, reg, path, noindex=False):
    rslug, n = t["region"], t["name"]
    vid = town_videos.video_for(rslug)
    video = town_videos.embed_html(vid)
    url = f"/{rslug}/{t['slug']}"
    lat, lon = t["map_center"]
    mapurl = f"/map/{rslug}?lat={lat}&lon={lon}&z={t['zoom']}"
    faq = [(f["q"], f["a"]) for f in t["faq"]]
    veh = lambda lab, v: f"<tr><th scope=row>{lab}</th><td>{e(v.get('allowed',''))}</td><td>{e(v.get('roads',''))}</td><td>{e(v.get('speed_line',''))}</td><td>{e(v.get('notes',''))}</td></tr>"
    rules = "".join(f"<tr><td>{e(r['topic'])}</td><td>{e(r['rule'])}</td><td><a href=\"{e(r['source_url'])}\" rel=nofollow>{e(r['citation'])}</a></td></tr>" for r in t["rules"])
    banned = "".join(f"<li>{e(b['name'])}: {e(b['rule'])}{' (crossing at intersections OK)' if b.get('crossings_ok') else ''}</li>" for b in t.get("banned_roads", []))
    shops = "".join(f"<li><a href=\"{e(s['url'])}\" rel=nofollow>{e(s['name'])}</a></li>" for s in t.get("rental_shops", []))
    res = "".join(f"<li>{e(r['lead'])} See <a href=\"{e(r['url'])}\">{e(r['name'])}</a>.</li>" for r in t.get("local_resources", []))
    near = nearby_block(t, reg)
    body = f"""<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › <a href="/{rslug}">{e(reg['name'])}</a> › {e(n)}</nav>
<h1>{e(t['question_title'])}</h1>
<p>{e(t['answer_short'])}</p>
<p class="muted checked">Rules last checked {e(t['last_checked'])}{(' by ' + e(t['checked_by'])) if t.get('checked_by') else ''}. Published {e(t['published'])}.</p>
{video}<table><thead><tr><th>Vehicle</th><th>Allowed</th><th>Roads</th><th>Speed</th><th>Notes</th></tr></thead><tbody>{veh('Golf cart', t['golf_cart'])}{veh('Street-legal LSV', t['lsv'])}</tbody></table>
<h2>The rules</h2><table><thead><tr><th>Topic</th><th>Rule</th><th>Law</th></tr></thead><tbody>{rules}</tbody></table>
{('<h2>Roads to avoid</h2><ul>' + banned + '</ul>') if banned else ''}
<p><a class="cta" href="{e(mapurl)}" data-ev="cta_try_map_click" data-p='{{"position":"town","region":"{e(reg['id'])}"}}'>Open the live {e(n)} golf cart map in {BRAND} (golfcartmap.com)</a></p>
{('<h2>FAQ</h2>' + ''.join(f'<h3>{e(q)}</h3><p>{e(a)}</p>' for q, a in faq)) if faq else ''}
{('<h2>Golf cart rentals</h2><ul>' + shops + '</ul>') if shops else ''}
{('<h2>Local resources</h2><ul>' + res + '</ul>') if res else ''}
{near}
<p class="muted">Not legal advice; posted signs win.</p>"""
    webpage = {"@context":"https://schema.org","@type":"WebPage","name":t["question_title"],"url":SITE+url,"datePublished":t["published"],"dateModified":t["last_checked"],"isPartOf":{"@id":SITE+"/#website"}}
    ld = [webpage, crumbs([("Home", "/"), (reg["name"], "/" + rslug), (n, url)])] + ([faq_schema(faq)] if faq else [])
    if vid:
        ld.append(town_videos.video_ld(vid))
    # seo_title is optional and only for pages whose question already names the place and the vehicle.
    # It does not replace the H1 (question_title). Leave it off pages with no map/LSV hook.
    title = (f"{t['seo_title']} | {BRAND} ({month(t['last_checked'])})" if t.get("seo_title")
             else f"{t['question_title']} Rules and legal roads ({month(t['last_checked'])})")
    extra = '<meta name="robots" content="noindex">' if noindex else ""
    if vid:
        extra += town_videos.video_head()
    return page(title, t["answer_short"][:152].rsplit(" ", 1)[0] + ("..." if len(t["answer_short"]) > 152 else ""), url, body, ld, extra)

def build(out, root=TOWNS):
    regs = {r["slug"]: r for r in regions()}; made = []
    files = sorted(glob.glob(os.path.join(root, "*", "*.json")))
    for f in files + [os.path.join(root, "_example.json")]:
        if not os.path.exists(f): continue
        t = json.load(open(f)); check(t, f)
        if t["region"] not in regs: raise SystemExit(f"{f}: unknown region {t['region']}")
        ex = f.endswith("_example.json")
        if not ex and os.path.basename(os.path.dirname(f)) != t["region"]: raise SystemExit(f"{f}: folder must be the region slug")
        d = os.path.join(out, "_preview" if ex else t["region"]); os.makedirs(d, exist_ok=True)
        name = "town-example.html" if ex else t["slug"] + ".html"
        open(os.path.join(d, name), "w", encoding="utf-8").write(town_page(t, regs[t["region"]], f, noindex=ex))
        if not ex: made.append(t)
    sm = os.path.join(out, "sitemap.xml")
    if made and os.path.exists(sm):
        x = open(sm).read()
        add = "".join(f"<url><loc>{SITE}/{t['region']}/{t['slug']}</loc><lastmod>{t['last_checked']}</lastmod></url>" for t in made)
        open(sm, "w").write(x.replace("</urlset>", add + "</urlset>"))
    return made

if __name__ == "__main__":
    import tempfile
    with tempfile.TemporaryDirectory() as t: print("rendered", len(build(t)), "town pages (+ example preview)")
