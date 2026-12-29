#!/usr/bin/env python3
"""City URLs come from one place: the "slug" of each region in public/data/regions.json.
This writes everything derived from it: public/_redirects (trailing-slash 301s to the region pages),
the city entries of public/sitemap.xml, and the SLUG map in public/app.js.
(Peachtree City and Hilton Head were in the picker without a URL, so their links 404'd on reload.)

  region_urls.py           rewrite the three files from regions.json
  region_urls.py --check   exit 1 if any of them is out of date (run by tests/test_region_urls.py in CI)"""
import json, os, re, sys, time
ROOT = os.path.normpath(os.path.join(os.path.dirname(os.path.abspath(__file__)), ".."))
P = lambda *a: os.path.join(ROOT, "public", *a)
SITE = "https://golfcartmap.com"
SLUG_RE = re.compile(r"^[a-z0-9]+$")
APP_SLUG = re.compile(r"const SLUG=\{[^}]*\};")


def regions():
    rs = json.load(open(P("data", "regions.json"), encoding="utf-8"))
    bad = [r["id"] for r in rs if not SLUG_RE.match(r.get("slug", ""))]
    if bad: raise SystemExit(f"regions without a valid slug (lowercase letters/digits): {bad}")
    seen = {}
    for r in rs:
        if r["slug"] in seen: raise SystemExit(f"duplicate slug {r['slug']}: {seen[r['slug']]} and {r['id']}")
        seen[r["slug"]] = r["id"]
    return rs


def want(rs, cur):
    # /<slug> is a prerendered region page (scripts/seo_pages.py); the map lives at /map and /map/<slug>
    red = "".join(f"/{r['slug']}/ /{r['slug']} 301\n" for r in rs) + "/map/ /map 301\n/map/:slug /map 200\n/map/:slug/ /map 200\n"
    # Static SEO hubs. Self-canonical pages (not 301 to home): /golf-cart-maps and /lsv.
    red += ("/golf-cart-maps/ /golf-cart-maps 301\n/lsv/ /lsv 301\n/for-rental-shops/ /for-rental-shops 301\n/for-manufacturers/ /for-manufacturers 301\n/golf-cart-statistics/ /golf-cart-statistics 301\n")
    # Evergreen guides live at /guides/ and /guides/<slug>/ (scripts/seo_guides.py). Fold the slashless forms.
    red += "/guides /guides/ 301\n/guides/:slug /guides/:slug/ 301\n"
    # /app is the iPhone app page (scripts/seo_hubs.py). /golf-cart-map (singular, a common misspelling) goes home,
    # which carries the singular "golf cart map" title (Max t151s713, Nov 16 2026).
    red += "/app/ /app 301\n/golf-cart-map / 301\n/golf-cart-map/ / 301\n"
    # Partner portal SPA routes (brand pages at /p/<slug> so they never collide with city SEO pages).
    red += (
        "/partner /partner/index.html 200\n"
        "/partner/ /partner/index.html 200\n"
        "/partner/* /partner/index.html 200\n"
        "/p /p 200\n"
        "/p/ /p 200\n"
        "/p/:slug /p 200\n"
        "/p/:slug/ /p 200\n"
        "/p/:slug/go /p 200\n"
        "/p/:slug/go/ /p 200\n"
        # Dealer sales pages (sales mode): /s/<slug>?at=lat,lon
        "/s/:slug /s 200\n"
        "/s/:slug/ /s 200\n"
    )
    sm = cur["sitemap"]
    old = dict(re.findall(r"<loc>" + re.escape(SITE) + r"/([a-z0-9]+)</loc><lastmod>([^<]*)</lastmod>", sm))
    today = time.strftime("%Y-%m-%d")
    head = sm[:sm.index("<urlset")]
    # Home, privacy, compare, and the static SEO hubs. City slugs are [a-z0-9]+ and are rebuilt below.
    keep = [u for u in re.findall(r"<url>.*?</url>", sm) if re.search(
        r"<loc>" + re.escape(SITE) + r"/(privacy|compare|golf-cart-statistics|golf-cart-maps|lsv|app|for-rental-shops|for-manufacturers|guides/|guides/[a-z0-9-]+/)?</loc>", u)]
    city = [f"<url><loc>{SITE}/{r['slug']}</loc><lastmod>{old.get(r['slug'], today)}</lastmod><changefreq>weekly</changefreq></url>" for r in rs]
    sm2 = head + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' + "".join(keep + city) + "</urlset>\n"
    app = cur["app"]
    slug = "const SLUG={" + ",".join(f"'{r['id']}':'{r['slug']}'" for r in rs) + "};"
    if not APP_SLUG.search(app): raise SystemExit("public/app.js has no 'const SLUG={...};' line")
    return {"redirects": red, "sitemap": sm2, "app": APP_SLUG.sub(lambda _: slug, app, count=1)}


FILES = {"redirects": P("_redirects"), "sitemap": P("sitemap.xml"), "app": P("app.js")}


def main(a):
    cur = {k: open(f, encoding="utf-8").read() for k, f in FILES.items()}
    new = want(regions(), cur)
    stale = [k for k in FILES if new[k] != cur[k]]
    if "--check" in a:
        for k in stale: print("STALE", os.path.relpath(FILES[k], ROOT), "- run scripts/region_urls.py")
        print("RESULT", "ALL PASS (city URLs match regions.json)" if not stale else f"{len(stale)} STALE")
        return 1 if stale else 0
    for k in stale: open(FILES[k], "w", encoding="utf-8").write(new[k]); print("wrote", os.path.relpath(FILES[k], ROOT))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
