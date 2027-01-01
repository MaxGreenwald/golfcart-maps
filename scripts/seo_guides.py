#!/usr/bin/env python3
"""Evergreen golf cart guides: content/guides -> /guides/ and /guides/<slug>/.

Source files are JSON or Markdown with frontmatter. Files whose name starts
with '_' are skipped (examples and drafts). Adding a guide is one source file
plus a rebuild:

  python scripts/seo_guides.py          write public/guides/ and public/sitemap.xml
  python scripts/seo_guides.py --check  exit 1 if those committed files are stale
  scripts/build_web.py                  also writes dist/guides/ at site build

Do not invent road rules in a guide. Town and map links must name live pages.
Not legal advice; posted signs win.
"""
import glob, html, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seo_common import *

SRC = os.path.join(ROOT, "content", "guides")
PUB_GUIDES = os.path.join(PUB, "guides")
HUB_PATH = "/guides/"
HUB_LASTMOD = "2026-12-20"
SLUG_RE = re.compile(r"^[a-z][a-z0-9-]{1,62}$")
DATE_RE = re.compile(r"^\d{4}-\d{2}-\d{2}$")
REQ = ("slug", "title", "description", "summary", "category", "published", "updated")
EM = "\u2014"
BANNED_COPY = re.compile(r"(?i)\bbeta\b|verified|Book with Max")
GUIDE_CSS = ""  # card and FAQ styles live in seo_common.CSS


def _die(path, msg):
    raise SystemExit("%s: %s" % (path, msg))


def _plain(s):
    return re.sub(r"\s+", " ", str(s or "")).strip()


def _words(text):
    return re.findall(r"[A-Za-z0-9']+", text or "")


def reading_minutes(g):
    if g.get("reading_minutes"):
        return int(g["reading_minutes"])
    n = len(_words(_body_text(g)))
    return max(1, (n + 199) // 200)


def _body_text(g):
    parts = [g.get("summary", ""), g.get("description", "")]
    for sec in g.get("sections") or []:
        parts.append(sec.get("heading") or "")
        parts.extend(sec.get("paragraphs") or [])
        parts.extend(sec.get("bullets") or [])
    parts.append(g.get("body_md") or "")
    for item in g.get("faq") or []:
        parts.append(item.get("q") or "")
        parts.append(item.get("a") or "")
    return " ".join(parts)


def _parse_scalar(raw):
    raw = raw.strip()
    if not raw:
        return ""
    if raw[0] in "[{":
        return json.loads(raw)
    if (raw[0] == raw[-1]) and raw[0] in "\"'":
        return raw[1:-1]
    if re.fullmatch(r"-?\d+", raw):
        return int(raw)
    return raw


def parse_markdown(text, path):
    if not text.startswith("---"):
        _die(path, "Markdown guides need --- frontmatter")
    end = text.find("\n---", 3)
    if end < 0:
        _die(path, "frontmatter is not closed")
    meta, body = {}, text[end + 4:].lstrip("\n")
    lines = text[3:end].splitlines()
    i = 0
    while i < len(lines):
        raw = lines[i]
        line = raw.strip()
        i += 1
        if not line or line.startswith("#"):
            continue
        if line == "faq:" or line.startswith("faq:"):
            rest = line[4:].strip()
            if rest:
                meta["faq"] = _parse_scalar(rest)
                continue
            faq = []
            while i < len(lines) and (lines[i].startswith(" ") or lines[i].startswith("\t") or lines[i].lstrip().startswith("- ")):
                item = lines[i].strip()
                i += 1
                if not item:
                    continue
                if item.startswith("- q:"):
                    q = _parse_scalar(item[4:].strip())
                    if i >= len(lines) or not lines[i].strip().startswith("a:"):
                        _die(path, "FAQ item needs an a: line")
                    a = _parse_scalar(lines[i].strip()[2:].strip())
                    i += 1
                    faq.append({"q": q, "a": a})
                else:
                    _die(path, "FAQ list items must start with '- q:'")
            meta["faq"] = faq
            continue
        if ":" not in line:
            _die(path, "frontmatter line needs key: value (%s)" % line)
        k, v = line.split(":", 1)
        meta[k.strip()] = _parse_scalar(v)
    meta["body_md"] = body
    return meta


def _brand(obj):
    if isinstance(obj, str):
        return re.sub(r"Golf Cart Map(?!s)", "Golf Cart Maps", obj)
    if isinstance(obj, list):
        return [_brand(x) for x in obj]
    if isinstance(obj, dict):
        return {k: _brand(v) for k, v in obj.items()}
    return obj


def load_file(path):
    raw = open(path, encoding="utf-8").read()
    if path.endswith(".json"):
        g = json.loads(raw)
    elif path.endswith(".md"):
        g = parse_markdown(raw, path)
    else:
        _die(path, "guide source must be .json or .md")
    if not isinstance(g, dict):
        _die(path, "guide must be an object")
    g = _brand(g)
    if not g.get("description") and g.get("meta_description"):
        g["description"] = g["meta_description"]
    if not g.get("published") and g.get("publish_date"):
        g["published"] = g["publish_date"]
    if not g.get("summary"):
        g["summary"] = g.get("description") or ""
    if not g.get("category"):
        g["category"] = "Laws"
    if not g.get("author"):
        g["author"] = BRAND
    return g


def _town_index():
    towns = {}
    for f in glob.glob(os.path.join(ROOT, "content", "towns", "*", "*.json")):
        t = json.load(open(f, encoding="utf-8"))
        towns[(t["region"], t["slug"])] = t
    return towns


def check(g, path, regs, towns):
    miss = [k for k in REQ if not g.get(k)]
    if miss:
        _die(path, "missing %s" % miss)
    if not SLUG_RE.match(g["slug"]):
        _die(path, "slug must be lowercase letters, digits, hyphens")
    base = os.path.splitext(os.path.basename(path))[0]
    if base != g["slug"]:
        _die(path, "file name must match slug")
    for k in ("published", "updated"):
        if not DATE_RE.match(str(g[k])):
            _die(path, "%s must be YYYY-MM-DD" % k)
    if not (g.get("sections") or g.get("body_md")):
        _die(path, "needs sections or a Markdown body")
    blob = json.dumps(g, ensure_ascii=False)
    if EM in blob:
        _die(path, "em dash is not allowed in guide copy")
    m = BANNED_COPY.search(blob)
    if m:
        _die(path, "banned wording %r" % m.group(0))
    for item in g.get("faq") or []:
        if not item.get("q") or not item.get("a"):
            _die(path, "each FAQ item needs q and a")
        if EM in item["q"] or EM in item["a"]:
            _die(path, "em dash is not allowed in FAQ copy")
    for link in g.get("towns") or []:
        if isinstance(link, str) and "/" in link:
            region, slug = link.split("/", 1)
        elif isinstance(link, dict):
            region, slug = link.get("region"), link.get("slug")
        else:
            _die(path, "towns entries are region/town or {region, slug}")
        if (region, slug) not in towns:
            _die(path, "unknown town guide /%s/%s" % (region, slug))
    ids = {r["id"] for r in regs}
    slugs = {r["slug"] for r in regs}
    for mid in g.get("maps") or []:
        if mid not in ids and mid not in slugs:
            _die(path, "unknown map region %s" % mid)
    for rslug in g.get("regions") or []:
        if rslug not in slugs:
            _die(path, "unknown region page /%s" % rslug)
    _check_body_links(g, path, slugs, towns)


def sources(root=SRC):
    files = []
    if not os.path.isdir(root):
        return files
    for f in sorted(glob.glob(os.path.join(root, "*.json")) + glob.glob(os.path.join(root, "*.md"))):
        name = os.path.basename(f)
        if name.startswith("_") or name.lower() == "readme.md":
            continue
        files.append(f)
    return files


def load_all(root=SRC):
    regs = regions()
    towns = _town_index()
    out, seen = [], set()
    for f in sources(root):
        g = load_file(f)
        check(g, f, regs, towns)
        if g["slug"] in seen:
            _die(f, "duplicate slug %s" % g["slug"])
        if root == SRC:
            import seo_stats
            seo_stats.check_laws_markets(g)
        seen.add(g["slug"])
        out.append(g)
    out.sort(key=lambda g: (g["updated"], g["title"]), reverse=True)
    return out


STATIC_PATHS = {
    "/", "/map", "/lsv", "/golf-cart-maps", "/app", "/guides/", "/guides",
    "/privacy", "/compare", "/golf-cart-statistics", "/for-rental-shops", "/for-manufacturers",
}
LINK_RE = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")


def heading_id(text):
    s = re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
    return s


def _check_body_links(g, path, slugs, towns):
    body = g.get("body_md") or ""
    ids = {heading_id(m.group(1)) for m in re.finditer(r"^#{1,3} (.+)$", body, re.M)}
    for _label, href in LINK_RE.findall(body):
        if href.startswith("https://") or href.startswith("http://"):
            continue
        if href.startswith("#"):
            if href[1:] not in ids:
                _die(path, "unknown in-page link %s" % href)
            continue
        clean = href.split("#", 1)[0]
        if clean in STATIC_PATHS or clean.rstrip("/") in STATIC_PATHS:
            continue
        parts = [p for p in clean.strip("/").split("/") if p]
        if len(parts) == 1 and parts[0] in slugs:
            continue
        if len(parts) == 2 and (parts[0], parts[1]) in towns:
            continue
        _die(path, "unknown internal link %s" % href)


def _md_inline(s):
    s = e(s)
    s = re.sub(r"\[([^\]]+)\]\((https?://[^)]+|/[^\)]+|#[^)]+)\)", r'<a href="\2">\1</a>', s)
    s = re.sub(r"\*\*([^*]+)\*\*", r"<strong>\1</strong>", s)
    if s.startswith("*") and s.endswith("*") and s.count("*") == 2:
        s = "<em>%s</em>" % s[1:-1]
    return s


def _table_html(rows):
    if len(rows) < 2:
        return ""
    def cells(line):
        parts = [c.strip() for c in line.strip().strip("|").split("|")]
        return parts
    head = cells(rows[0])
    body = [cells(r) for r in rows[2:]]
    th = "".join("<th>%s</th>" % _md_inline(c) for c in head)
    trs = "".join("<tr>%s</tr>" % "".join("<td>%s</td>" % _md_inline(c) for c in row) for row in body)
    return '<div class="table-wrap"><table><thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>' % (th, trs)


def _strip_body(md, title):
    lines = (md or "").splitlines()
    if lines and lines[0].startswith("# "):
        lines = lines[1:]
        while lines and not lines[0].strip():
            lines = lines[1:]
    out, skip = [], False
    for line in lines:
        if line.startswith("## Frequently asked questions"):
            skip = True
            continue
        if skip:
            if line.strip() == "---":
                skip = False
                out.append(line)
            continue
        out.append(line)
    return "\n".join(out)


def md_to_html(md):
    blocks, buf, list_items, table = [], [], [], []

    def flush_p():
        if buf:
            blocks.append("<p>%s</p>" % _md_inline(" ".join(buf)))
            buf.clear()

    def flush_l():
        if list_items:
            blocks.append("<ul>%s</ul>" % "".join("<li>%s</li>" % _md_inline(x) for x in list_items))
            list_items.clear()

    def flush_t():
        if table:
            blocks.append(_table_html(table))
            table.clear()

    for line in (md or "").splitlines():
        if line.strip().startswith("|"):
            flush_p(); flush_l(); table.append(line); continue
        flush_t()
        if not line.strip():
            flush_p(); flush_l(); continue
        if line.strip() == "---":
            flush_p(); flush_l(); continue
        if line.startswith("### "):
            flush_p(); flush_l()
            text = line[4:]
            blocks.append('<h3 id="%s">%s</h3>' % (e(heading_id(text)), _md_inline(text))); continue
        if line.startswith("## "):
            flush_p(); flush_l()
            text = line[3:]
            blocks.append('<h2 id="%s">%s</h2>' % (e(heading_id(text)), _md_inline(text))); continue
        if line.startswith("# "):
            flush_p(); flush_l()
            text = line[2:]
            blocks.append('<h2 id="%s">%s</h2>' % (e(heading_id(text)), _md_inline(text))); continue
        if re.match(r"^[-*] ", line):
            flush_p(); list_items.append(line[2:]); continue
        flush_l(); buf.append(line.strip())
    flush_t(); flush_p(); flush_l()
    return "".join(blocks)


def sections_html(g):
    if g.get("sections"):
        parts = []
        for sec in g["sections"]:
            if sec.get("heading"):
                parts.append("<h2>%s</h2>" % e(sec["heading"]))
            for p in sec.get("paragraphs") or []:
                parts.append("<p>%s</p>" % e(p))
            if sec.get("bullets"):
                parts.append("<ul>%s</ul>" % "".join("<li>%s</li>" % e(b) for b in sec["bullets"]))
        return "".join(parts)
    return md_to_html(_strip_body(g.get("body_md") or "", g.get("title") or ""))


def faq_pairs(g):
    return [(item["q"], item["a"]) for item in (g.get("faq") or [])]


def faq_html(faq):
    if not faq:
        return ""
    items = "".join(
        "<details><summary>%s</summary><p>%s</p></details>" % (e(q), e(a))
        for q, a in faq)
    return '<h2>FAQ</h2><div class="faq">%s</div>' % items


def _region_by_key(regs):
    by = {}
    for r in regs:
        by[r["id"]] = r
        by[r["slug"]] = r
    return by


def links_html(g, regs, towns):
    by = _region_by_key(regs)
    bits = []
    town_lis = []
    for link in g.get("towns") or []:
        if isinstance(link, str):
            region, slug = link.split("/", 1)
        else:
            region, slug = link["region"], link["slug"]
        t = towns[(region, slug)]
        town_lis.append('<li><a href="/%s/%s">%s golf cart guide</a></li>' % (e(region), e(slug), e(t["name"])))
    for rslug in g.get("regions") or []:
        r = by[rslug]
        town_lis.append('<li><a href="/%s">%s golf cart map</a></li>' % (e(r["slug"]), e(r["name"])))
    map_lis = []
    for mid in g.get("maps") or []:
        r = by[mid]
        map_lis.append('<li><a href="/map?r=%s">Open the %s map</a></li>' % (e(r["id"]), e(r["short"] or r["name"])))
    if town_lis:
        bits.append("<h2>Town guides</h2><ul>%s</ul>" % "".join(town_lis))
    bits.append("<h2>Live maps</h2>")
    if map_lis:
        bits.append("<ul>%s</ul>" % "".join(map_lis))
    bits.append('<p><a class="cta" href="/map" data-ev="cta_try_map_click" data-p=\'{"position":"guide"}\'>Open the interactive map</a> '
                '<a href="/golf-cart-maps">Browse town guides</a></p>')
    bits.append("<p>%s</p>" % store_badges("guide"))
    return '<div class="links-block">%s</div>' % "".join(bits)


def article_schema(g, path):
    return {
        "@context": "https://schema.org",
        "@type": "Article",
        "headline": g["title"],
        "description": g["description"],
        "datePublished": g["published"],
        "dateModified": g["updated"],
        "author": {"@type": "Organization", "name": g.get("author") or BRAND, "url": SITE + "/"},
        "publisher": {"@type": "Organization", "name": BRAND, "url": SITE + "/",
                      "logo": {"@type": "ImageObject", "url": SITE + "/icon-512.png"}},
        "mainEntityOfPage": SITE + path,
        "image": SITE + "/og-v4.png",
    }


def article_page(g, regs=None, towns=None):
    regs = regs or regions()
    towns = towns or _town_index()
    path = "/guides/%s/" % g["slug"]
    title = g.get("seo_title") or ("%s | %s" % (g["title"], BRAND))
    desc = g["description"]
    faq = faq_pairs(g)
    mins = reading_minutes(g)
    body = f"""<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › <a href="/guides/">Guides</a> › {e(g["title"])}</nav>
<article>
<p class="muted">{e(g["category"])} · {mins} min read · Updated {e(g["updated"])}</p>
<h1>{e(g["title"])}</h1>
<p>{e(g["summary"])}</p>
{sections_html(g)}
{faq_html(faq)}
{links_html(g, regs, towns)}
<p class="muted">Not legal advice; posted signs and local law win.</p>
</article>"""
    ld = [org(), website(), article_schema(g, path),
          crumbs([("Home", "/"), ("Guides", "/guides/"), (g["title"], path)])]
    if faq:
        ld.append(faq_schema(faq))
    extra = ('<meta property="article:published_time" content="%s">'
             '<meta property="article:modified_time" content="%s">' % (e(g["published"]), e(g["updated"])))
    return page(title, desc, path, body, ld, extra, og_type="article")


def hub_page(guides):
    title = "Golf cart guides | %s" % BRAND
    desc = "Evergreen golf cart and LSV guides from Golf Cart Maps, with links to the live map and town pages. Not legal advice."
    if guides:
        cards = []
        for g in guides:
            cards.append(
                '<li><a class="card" href="/guides/%s/"><strong>%s</strong>'
                '<p class="meta">%s · %s min read</p><p>%s</p></a></li>'
                % (e(g["slug"]), e(g["title"]), e(g["category"]), reading_minutes(g), e(g["summary"])))
        listing = '<ul class="guide-list">%s</ul>' % "".join(cards)
    else:
        listing = ('<div class="guide-empty"><p>Guides appear on this page when they are published. '
                   'Open the map or a town guide for the roads and rules that apply where you ride.</p></div>')
    body = f"""<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › Guides</nav>
<h1>Golf cart guides</h1>
<p>Practical golf cart and LSV guides from {BRAND}. Each guide points to the live map and the town pages. Not legal advice; posted signs win.</p>
<p><a class="cta" href="/map" data-ev="cta_try_map_click" data-p='{{"position":"guides_hub"}}'>Open the interactive map</a>
<a class="cta" href="/golf-cart-maps" style="background:#fff;color:#0b6e86;border:2px solid #0b7d91">Browse town guides</a></p>
{listing}
<p>{store_badges("guides_hub")}</p>"""
    items = [{"@type": "ListItem", "position": i + 1, "name": g["title"],
              "url": SITE + "/guides/%s/" % g["slug"]} for i, g in enumerate(guides)]
    collection = {"@context": "https://schema.org", "@type": "CollectionPage", "name": title,
                  "url": SITE + HUB_PATH, "isPartOf": {"@id": SITE + "/#website"},
                  "about": {"@id": SITE + "/#org"}}
    ld = [org(), website(), collection, crumbs([("Home", "/"), ("Guides", HUB_PATH)])]
    if items:
        ld.append({"@context": "https://schema.org", "@type": "ItemList", "name": "Golf cart guides",
                   "itemListElement": items})
    return page(title, desc, HUB_PATH, body, ld)


def sitemap_entries(guides):
    last = max([g["updated"] for g in guides], default=HUB_LASTMOD)
    rows = ['<url><loc>%s%s</loc><lastmod>%s</lastmod><changefreq>weekly</changefreq></url>'
            % (SITE, HUB_PATH, last)]
    for g in guides:
        rows.append('<url><loc>%s/guides/%s/</loc><lastmod>%s</lastmod><changefreq>monthly</changefreq></url>'
                    % (SITE, g["slug"], g["updated"]))
    return "".join(rows)


def patch_sitemap(sm_text, guides):
    cleaned = re.sub(r"<url><loc>" + re.escape(SITE) + r"/guides/(?:[a-z0-9-]+/)?</loc>.*?</url>", "", sm_text)
    if "</urlset>" not in cleaned:
        raise SystemExit("sitemap.xml has no </urlset>")
    entries = sitemap_entries(guides)
    # Keep guide URLs with the other static hubs, before city pages. region_urls.py
    # rebuilds city entries and keeps these hub URLs in place.
    m = re.search(r"<url><loc>" + re.escape(SITE) + r"/privacy</loc>.*?</url>", cleaned)
    if m:
        return cleaned[:m.end()] + entries + cleaned[m.end():]
    return cleaned.replace("</urlset>", entries + "</urlset>")


def _write(path, text):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        f.write(text)


def render_tree(out, root=SRC):
    guides = load_all(root)
    gdir = os.path.join(out, "guides")
    os.makedirs(gdir, exist_ok=True)
    wanted = {"index.html"}
    _write(os.path.join(gdir, "index.html"), hub_page(guides))
    regs, towns = regions(), _town_index()
    for g in guides:
        d = os.path.join(gdir, g["slug"])
        os.makedirs(d, exist_ok=True)
        _write(os.path.join(d, "index.html"), article_page(g, regs, towns))
        wanted.add(g["slug"])
    if os.path.isdir(gdir):
        for name in os.listdir(gdir):
            p = os.path.join(gdir, name)
            if name == "index.html":
                continue
            if name not in wanted:
                if os.path.isdir(p):
                    for fn in os.listdir(p):
                        os.remove(os.path.join(p, fn))
                    os.rmdir(p)
                elif os.path.isfile(p):
                    os.remove(p)
    return guides


def build(out, root=SRC):
    """Write guides into a site tree (dist/ or public/) and add them to that tree's sitemap."""
    guides = render_tree(out, root)
    sm = os.path.join(out, "sitemap.xml")
    if os.path.exists(sm):
        text = open(sm, encoding="utf-8").read()
        open(sm, "w", encoding="utf-8").write(patch_sitemap(text, guides))
    return guides


def public_outputs(guides):
    files = {os.path.join(PUB_GUIDES, "index.html"): hub_page(guides)}
    regs, towns = regions(), _town_index()
    for g in guides:
        files[os.path.join(PUB_GUIDES, g["slug"], "index.html")] = article_page(g, regs, towns)
    return files


def _stable(html):
    """Footer 'Updated' uses the build day. Ignore that stamp when checking committed HTML."""
    return re.sub(r"Updated \d{4}-\d{2}-\d{2}", "Updated DATE", html or "")


def check_public():
    guides = load_all()
    stale = []
    want = public_outputs(guides)
    for path, text in want.items():
        cur = open(path, encoding="utf-8").read() if os.path.isfile(path) else None
        if _stable(cur) != _stable(text):
            stale.append(os.path.relpath(path, ROOT))
    if os.path.isdir(PUB_GUIDES):
        for dirpath, dirnames, filenames in os.walk(PUB_GUIDES):
            for fn in filenames:
                p = os.path.join(dirpath, fn)
                if p not in want:
                    stale.append(os.path.relpath(p, ROOT) + " (extra)")
    sm = open(os.path.join(PUB, "sitemap.xml"), encoding="utf-8").read()
    if patch_sitemap(sm, guides) != sm:
        stale.append("public/sitemap.xml")
    import seo_stats
    if seo_stats.patch_sitemap(sm) != sm and "public/sitemap.xml" not in stale:
        stale.append("public/sitemap.xml")
    return stale


def main(a):
    if "--check" in a:
        stale = check_public()
        for p in stale:
            print("STALE", p, "- run python scripts/seo_guides.py")
        print("RESULT", "ALL PASS (guides match content/guides)" if not stale else "%d STALE" % len(stale))
        return 1 if stale else 0
    guides = build(PUB)
    import seo_stats
    seo_stats.write_sitemap(PUB)
    print("wrote public/guides/ (%d published)" % len(guides))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
