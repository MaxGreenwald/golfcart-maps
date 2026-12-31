"""Shared bits for the static SEO pages (region, town, compare, landing). Plain HTML, no map JS.
Product name on these pages: "Golf Cart Maps" (Max, Oct 19). Never "beta" (Max Oct 22: say "Free to use"), never "verified".
The word android was blocked on every page except /for-manufacturers (Max, Dec 15 2026) until Max asked for
Google Play and Android Auto on the website (Dec 19 2026); pages may now name Android and Android Auto."""
import html, json, os, re, subprocess, datetime
import positioning as POS
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
PUB = os.path.join(ROOT, "public")
SITE = "https://golfcartmap.com"
BRAND = "Golf Cart Maps"
ALT_NAMES = ["Golf Cart Map", "GolfCartMap"]   # Max Oct 23: people search both "golf cart map" and "golf cart maps"; brand stays Golf Cart Maps
LEGAL = "Golf Cart Maps LLC"
CONTACT = "max@golfcartmap.com"
SALES = "mailto:max@golfcartmap.com?subject=Golf%20Cart%20Maps%20sales%20inquiry"
APPSTORE = "https://apps.apple.com/us/app/golf-cart-maps/id6823958385"  # live listing (Nov 4 2026). Badge href and schema installUrl. Never say testflight on the page.
APP_ID = "6823958385"  # Apple Smart App Banner + App Store id
PLAYSTORE = "https://play.google.com/store/apps/details?id=com.matchimus.golfcartmaps"  # Google Play listing (404 until Google approves it; Max, Dec 19 2026: link it now)
LINKEDIN = "https://www.linkedin.com/company/golf-cart-maps"  # company page (Max, Nov 6 2026)
GOLF_CAR_OPTIONS = "https://www.golfcaroptions.com"  # magazine linkback (Jodi at Golf Car Options, Dec 4 2026)
STATES = {"CA":"California","FL":"Florida","GA":"Georgia","SC":"South Carolina","TX":"Texas","AL":"Alabama","AZ":"Arizona","OH":"Ohio","NC":"North Carolina","HI":"Hawaii","ME":"Maine","NJ":"New Jersey","DE":"Delaware","VA":"Virginia","CT":"Connecticut","MI":"Michigan","WI":"Wisconsin","RI":"Rhode Island","CO":"Colorado","ID":"Idaho","IL":"Illinois","IN":"Indiana","KS":"Kansas","KY":"Kentucky","LA":"Louisiana","MN":"Minnesota","MO":"Missouri","ND":"North Dakota","NE":"Nebraska","NH":"New Hampshire","NM":"New Mexico","NV":"Nevada","NY":"New York","OK":"Oklahoma","OR":"Oregon","PA":"Pennsylvania","SD":"South Dakota","UT":"Utah","WA":"Washington","MS":"Mississippi","TN":"Tennessee","AR":"Arkansas","MT":"Montana","WY":"Wyoming"}
BANNED = re.compile(r"(?i)\bbeta\b|verified")  # guard-change: android allowed on the site (Max, Dec 19 2026: Google Play + Android Auto)  # guard-change: free allowed (Max Oct 22), beta banned
e = lambda s: html.escape(str(s), quote=True)

def today():
    return os.environ.get("SEO_DATE") or datetime.date.today().isoformat()

def month(d=None):
    d = datetime.date.fromisoformat(d or today()); return d.strftime("%b %Y")

def regions():
    return [r for r in json.load(open(os.path.join(PUB, "data", "regions.json"))) if not r.get("hidden")]

def rules():
    return json.load(open(os.path.join(PUB, "data", "rules.json")))

def effective_rules():
    """{region_id: {lsv: rule, golf_cart: rule}} computed by public/roadrule.js itself, so page text matches the map."""
    js = ("const R=require(%s);const rules=require(%s),regs=require(%s);const o={};"
          "for(const g of regs)o[g.id]={lsv:R.ruleFor(rules,g,'lsv'),golf_cart:R.ruleFor(rules,g,'golf_cart')};"
          "process.stdout.write(JSON.stringify(o))") % tuple(json.dumps(os.path.join(PUB, p)) for p in ("roadrule.js", "data/rules.json", "data/regions.json"))
    return json.loads(subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout)

def org():
    return {"@context":"https://schema.org","@type":"Organization","@id":SITE+"/#org","name":BRAND,"alternateName":ALT_NAMES,"legalName":LEGAL,"url":SITE+"/","logo":SITE+"/icon-512.png","email":CONTACT,"sameAs":[LINKEDIN],"contactPoint":{"@type":"ContactPoint","contactType":"sales","email":CONTACT,"areaServed":"US","availableLanguage":"en"}}

def website():
    return {"@context":"https://schema.org","@type":"WebSite","@id":SITE+"/#website","name":BRAND,"alternateName":ALT_NAMES,"url":SITE+"/","publisher":{"@id":SITE+"/#org"}}

def _names(gs):
    return "; ".join(g["name"] for g in sorted(gs, key=lambda g: g["name"]))

def lsv_limits(R=None):
    """LSV road limit per region, from public/roadrule.js (the map's own rule). Most regions are 35 mph; a few (NJ, Catalina,
    Gulf Shores) are 25. Pages say "35 mph or less in most regions" and name those towns, from this, never a blanket 35,
    and never a region count (Max, Dec 16 2026: drop the counts).
    Closed roads, a no-cap state, and a road-class rule are named on their own so a closed town is not described as 35 mph."""
    R = R or effective_rules(); regs = regions(); other = {}; closed = []; nocap = []; bands = {}
    for g in regs:
        rule = R[g["id"]]["lsv"]
        if rule.get("not_street_legal") or not rule.get("max_posted"):
            closed.append(g); continue
        if rule.get("no_posted_cap"):
            nocap.append(g); continue
        if rule.get("public_band"):
            bands.setdefault(rule["public_band"], []).append(g); continue
        mp = rule.get("max_posted")
        if mp != 35: other.setdefault(mp, []).append(g)
    extra = len(closed) + len(nocap) + sum(len(v) for v in bands.values())
    return {"n": len(regs), "n35": len(regs) - sum(len(v) for v in other.values()) - extra,
            "other": other, "closed": closed, "nocap": nocap, "bands": bands}

def lsv_line(L):
    """'posted 35 mph or less in most regions (25 mph in Ocean City, NJ, ...)', with no region count.
    Towns whose LSV roads are closed, uncapped, or limited to a road class are named too."""
    parts = []
    if L["other"]:
        parts.append("; ".join("%s mph in %s" % (mp, _names(gs)) for mp, gs in sorted(L["other"].items(), key=lambda kv: kv[0] or 0)))
    for label, gs in sorted(L.get("bands", {}).items()):
        parts.append("%s in %s" % (label, _names(gs)))
    if L.get("nocap"):
        parts.append("public roads except interstates in " + _names(L["nocap"]))
    if L.get("closed"):
        parts.append("roads closed on this map in " + _names(L["closed"]))
    s = "posted 35 mph or less in most regions" if parts else "posted 35 mph or less"
    if parts: s += " (" + "; ".join(parts) + ")"
    return s

SOFTWARE_DESC = ("Golf cart map and LSV map app: shows which roads golf carts and street-legal low speed vehicles (LSVs) may use in each town, "
                 "with the law behind each rule, and plans routes that stay on them. Works in any web browser.")

def software():  # no offers block
    return {"@context":"https://schema.org","@type":"SoftwareApplication","name":BRAND,"alternateName":ALT_NAMES,"description":SOFTWARE_DESC,
            "keywords":"golf cart map, golf cart maps, LSV map, LSV map app, low speed vehicle map, street legal golf cart map",
            "applicationCategory":"NavigationApplication","operatingSystem":"iOS, Web","url":SITE+"/","publisher":{"@id":SITE+"/#org"}}

def mobile_app():  # the iPhone app (CarPlay built in); no ratings until real App Store ratings exist.
    # installUrl stays the App Store string (tests/test_app_store_badge.py); the Android app is its own node, android_app().
    return {"@context":"https://schema.org","@type":"MobileApplication","name":BRAND,"alternateName":ALT_NAMES,"operatingSystem":"iOS","applicationCategory":"NavigationApplication",
            "description":"Golf cart map of legal golf cart and LSV roads, with routes, for iPhone, with Apple CarPlay on your car's dashboard screen.",
            "installUrl":APPSTORE,"url":SITE+"/#iphone","offers":{"@type":"Offer","price":"0","priceCurrency":"USD"},"publisher":{"@id":SITE+"/#org"}}

def android_app():  # the Android app (Android Auto built in); no ratings until real Google Play ratings exist
    return {"@context":"https://schema.org","@type":"MobileApplication","name":BRAND,"alternateName":ALT_NAMES,"operatingSystem":"Android","applicationCategory":"NavigationApplication",
            "description":"Golf cart map of legal golf cart and LSV roads, with routes, for Android, with Android Auto on your car's dashboard screen.",
            "installUrl":PLAYSTORE,"url":SITE+"/#iphone","offers":{"@type":"Offer","price":"0","priceCurrency":"USD"},"publisher":{"@id":SITE+"/#org"}}

DQ, SQ = chr(34), chr(39)  # quote characters for the data-ev and data-p attributes

# First path segments that are site pages, not town guides. /guides/* is always a guide.
GUIDE_RESERVED = {
    "map", "golf-cart-maps", "lsv", "compare", "golf-cart-statistics", "app", "privacy", "partner",
    "for-rental-shops", "for-manufacturers", "road-coverage", "evolution",
    "mfg", "video", "p", "s", "q", "cart", "data", "api", "_preview",
}
GUIDE_SLUG = re.compile(r"^[a-z0-9][a-z0-9-]{0,47}$")


def is_guide_path(path):
    """True for town guides (/<town>, /<town>/<area>) and /guides/* pages."""
    if not path or path == "/":
        return False
    path = path.split("?", 1)[0].split("#", 1)[0].rstrip("/") or "/"
    parts = [p for p in path.split("/") if p]
    if not parts or not all(GUIDE_SLUG.match(p) for p in parts):
        return False
    if parts[0] == "guides":
        return len(parts) <= 3
    if parts[0] in GUIDE_RESERVED:
        return False
    return len(parts) in (1, 2)


def guide_track_html(path):
    """Body attribute and script tags for guide-page view/click tracking. Empty on other pages."""
    if not is_guide_path(path):
        return "", ""
    clean = path.split("?", 1)[0].split("#", 1)[0].rstrip("/") or path
    return ' data-gcm-guide="%s"' % e(clean), '<script defer src="/guide_track.js"></script>'

def store_badges(position, w=143, h=48, play_w=None):
    """App Store and Google Play badges side by side (.stores row). play_w defaults to the same height at the Play badge ratio."""
    pw = play_w or round(h * 180 / 53.333)
    ev = lambda store: (' data-ev=%s%s%s data-p=%s%s%s' % (DQ, store, DQ, SQ, json.dumps({'position': position}, separators=(',', ':')), SQ)) if position else ''
    return (f'<span class="stores"><a class="appstore" href="{APPSTORE}"{ev("app_store_click")}><img src="/download-on-the-app-store.svg" width="{w}" height="{h}" alt="Download on the App Store"></a>'
            f'<a class="appstore playstore" href="{PLAYSTORE}"{ev("play_store_click")}><img src="/get-it-on-google-play.svg" width="{pw}" height="{h}" alt="Get it on Google Play"></a></span>')

def faq_schema(faq):
    return {"@context":"https://schema.org","@type":"FAQPage","mainEntity":[{"@type":"Question","name":q,"acceptedAnswer":{"@type":"Answer","text":a}} for q, a in faq]}

def crumbs(items):
    return {"@context":"https://schema.org","@type":"BreadcrumbList","itemListElement":[{"@type":"ListItem","position":i+1,"name":n,"item":SITE+u} for i,(n,u) in enumerate(items)]}

CSS = ("body{margin:0;font:17px/1.55 -apple-system,system-ui,Segoe UI,Roboto,sans-serif;color:#17384a;background:#fbfdfd}"
       "header,main,footer{max-width:980px;margin:0 auto;padding:16px 20px}header{display:flex;gap:12px 18px;align-items:center;flex-wrap:wrap}"
       "header a.home{font-weight:800;color:#0b6e86;text-decoration:none;font-size:19px}"
       "nav{display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;flex:1}"
       "nav a{color:#0b6e86;text-decoration:none;font-weight:600}"
       "nav a.nav-app{background:#0b7d91;color:#fff;font-weight:800;padding:8px 14px;border-radius:20px;margin-left:auto}"
       ".nav-app-bar,.nav-toggle{display:none}"
       ".nav-toggle{align-items:center;justify-content:center;width:40px;height:40px;padding:0;border:1px solid #c5dde3;border-radius:10px;background:#fff;cursor:pointer;box-sizing:border-box;-webkit-appearance:none;appearance:none}"
       ".nav-toggle:focus-visible{outline:2px solid #0b6e86;outline-offset:2px}"
       ".nav-burger{display:block;width:16px;height:2px;background:#0b6e86;border-radius:1px;position:relative}"
       ".nav-burger:before,.nav-burger:after{content:\"\";position:absolute;left:0;width:16px;height:2px;background:#0b6e86;border-radius:1px}"
       ".nav-burger:before{top:-5px}.nav-burger:after{top:5px}"
       "h1{font-size:30px;line-height:1.2;margin:.4em 0}h2{margin-top:1.6em}a{color:#0b6e86}"
       ".cta{display:inline-block;background:#0b7d91;color:#fff;font-weight:800;padding:13px 22px;border-radius:28px;text-decoration:none;margin:8px 0}"
       "table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid #dde9ec;padding:8px;text-align:left;vertical-align:top}"
       ".table-wrap{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;margin:12px 0}"
       ".table-wrap table{min-width:640px}"
       ".stores{display:inline-flex;flex-wrap:wrap;gap:10px;align-items:center;vertical-align:middle;max-width:100%}"
       ".appstore{display:inline-block;vertical-align:middle;line-height:0}.appstore img{display:block;max-width:100%;height:auto}"
       "@media(max-width:600px){.stores{gap:8px}.stores .appstore img{height:40px;width:auto}}"
       "@media(max-width:350px){.stores{gap:6px}.stores .appstore img{height:32px;width:auto}}"
       ".muted{color:#5a7684;font-size:14px}footer{border-top:1px solid #dde9ec;margin-top:40px}ul.cols{columns:2}"
       ".guide-list{list-style:none;padding:0;margin:18px 0;display:grid;gap:12px}"
       ".guide-list a.card{display:block;padding:16px 18px;border:1px solid #cfe5ea;border-radius:16px;text-decoration:none;background:#fff;color:inherit}"
       ".guide-list a.card strong{display:block;font-size:19px;color:#0b6e86;margin-bottom:4px}"
       ".guide-list .meta{color:#5a7684;font-size:14px;margin:0 0 6px}"
       ".guide-empty{padding:18px;border:1px solid #cfe5ea;border-radius:16px;background:#fff}"
       ".faq details{border:1px solid #cfe5ea;border-radius:12px;padding:10px 14px;margin:8px 0;background:#fff}"
       ".faq summary{font-weight:800;cursor:pointer;color:#0b3d4d}"
       ".links-block{padding:16px 18px;border:1px solid #cfe5ea;border-radius:16px;background:#fff;margin:22px 0}"
       "@media(max-width:640px){nav a.nav-app{margin-left:0}}"
       "@media(max-width:768px){"
       "header{flex-wrap:nowrap;gap:8px;padding:8px 12px;position:relative;z-index:20;background:#fff;border-bottom:1px solid #e3eef1}"
       "header a.home{flex:1 1 auto;min-width:0;font-size:16px;line-height:1.2;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}"
       "a.nav-app-bar{display:inline-block;flex:none;background:#0b7d91;color:#fff;font-weight:800;font-size:13px;line-height:1.2;padding:8px 10px;border-radius:20px;text-decoration:none;white-space:nowrap;box-sizing:border-box}"
       ".nav-toggle{display:inline-flex;flex:none}"
       "#site-nav{display:none;position:absolute;top:calc(100% + 6px);left:12px;right:12px;z-index:30;flex:none;flex-direction:column;align-items:stretch;gap:2px;margin:0;padding:6px;background:#fff;border:1px solid #d5e6eb;border-radius:12px;box-shadow:0 10px 28px rgba(23,56,74,.14)}"
       "#site-nav.is-open{display:flex}"
       "#site-nav a{display:block;padding:11px 12px;border-radius:8px}"
       "#site-nav a:hover,#site-nav a:focus-visible{background:#e6fbfc}"
       "#site-nav a.nav-app{display:none}"
       "}")

# Phones keep the brand and Get the App on one row. The other links sit in the menu.
NAV_JS = ("<script>(function(){var b=document.querySelector('.nav-toggle'),n=document.getElementById('site-nav');"
          "if(!b||!n)return;function set(open){b.setAttribute('aria-expanded',open?'true':'false');n.classList.toggle('is-open',!!open)}"
          "b.addEventListener('click',function(ev){ev.stopPropagation();set(b.getAttribute('aria-expanded')!=='true')});"
          "n.addEventListener('click',function(ev){var a=ev.target.closest&&ev.target.closest('a');if(a)set(false)});"
          "document.addEventListener('click',function(ev){if(!b.contains(ev.target)&&!n.contains(ev.target))set(false)});"
          "document.addEventListener('keydown',function(ev){if(ev.key==='Escape'||ev.key==='Esc')set(false)})})();</script>")

def page(title, desc, path, body, ld, extra_head="", footer_status=None, og_type="website", og_title=None):
    # Max, Dec 15 2026: /for-manufacturers may promise Android Auto. Other pages still block it.
    banned = re.compile(r"(?i)\bbeta\b|verified") if path == "/for-manufacturers" else BANNED
    for t in (title, desc, body, json.dumps(ld)):
        m = banned.search(re.sub(r"<[^>]+>", " ", t))
        if m: raise SystemExit(f"banned word {m.group(0)!r} in page {path}")
    twitter = ""
    if og_type == "article":
        twitter = (f'<meta name="twitter:title" content="{e(title)}">'
                   f'<meta name="twitter:description" content="{e(desc)}">'
                   f'<meta name="twitter:image" content="{SITE}/og-v4.png">')
    guide_attr, guide_js = guide_track_html(path)
    return f"""<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>{e(title)}</title><meta name="description" content="{e(desc)}">
<link rel="canonical" href="{SITE}{path}">
<meta property="og:type" content="{e(og_type)}"><meta property="og:site_name" content="{BRAND}"><meta property="og:url" content="{SITE}{path}"><meta property="og:title" content="{e(og_title or title)}"><meta property="og:description" content="{e(desc)}"><meta property="og:image" content="{SITE}/og-v4.png">
<meta name="twitter:card" content="summary_large_image">{twitter}
<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" href="/favicon.svg" type="image/svg+xml"><link rel="apple-touch-icon" href="/apple-touch-icon.png">
<meta name="theme-color" content="#e8f7f8"><meta name="apple-itunes-app" content="app-id={APP_ID}">{extra_head}
<style>{CSS}</style>
<script type="application/ld+json">{json.dumps(ld, ensure_ascii=False)}</script>
</head><body{guide_attr}>
<header><a class="home" href="/">🏖️ {BRAND}</a><a class="nav-app nav-app-bar" href="{APPSTORE}" data-ev="app_store_click" data-p='{{"position":"nav"}}'>Get the App</a><button type="button" class="nav-toggle" aria-expanded="false" aria-controls="site-nav" aria-label="Menu"><span class="nav-burger" aria-hidden="true"></span></button><nav id="site-nav" aria-label="Site"><a href="/map">Map</a><a href="/golf-cart-maps">Towns</a><a href="/guides/">Guides</a><a href="/for-rental-shops">For Rental Shops</a><a href="/for-manufacturers">For Manufacturers</a><a class="nav-app" href="{APPSTORE}" data-ev="app_store_click" data-p='{{"position":"nav"}}'>Get the App</a></nav></header>
<main>
{body}
</main>
<footer><p class="muted">{BRAND} (golfcartmap.com){POS.FOOTER_STATUS if footer_status is None else footer_status}. Not legal advice; posted signs and local law win. Updated {e(today())}. &copy; {LEGAL}. <a href="/guides/">Guides</a> · <a href="/compare">Compare apps</a> · <a href="/golf-cart-statistics">Golf cart statistics</a> · <a href="/privacy">Privacy</a> · <a href="{LINKEDIN}" target="_blank" rel="noopener">LinkedIn</a> · <a href="{GOLF_CAR_OPTIONS}" target="_blank" rel="noopener">Golf Car Options</a> · Contact: <a href="mailto:{CONTACT}">{CONTACT}</a></p></footer>
<script defer src="/track.js"></script>{guide_js}<script>addEventListener('load',function(){{var T=window.GCMTrack;if(!T)return;document.addEventListener('click',function(ev){{var a=ev.target.closest&&ev.target.closest('a[data-ev]');if(a)T.track(a.dataset.ev,JSON.parse(a.dataset.p||'{{}}'))}})}})</script>
<script defer src="/hubspot.js"></script>
{NAV_JS}
</body></html>
"""
