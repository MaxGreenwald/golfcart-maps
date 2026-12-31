#!/usr/bin/env python3
"""Permanent /golf-cart-statistics data page, generated from content/golf-cart-statistics.md.

Refresh monthly: edit the content file and run python scripts/seo_guides.py, which also updates
public/sitemap.xml. scripts/build_web.py writes dist/golf-cart-statistics.html.
"""
import datetime, json, os, re, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seo_common import *

SOURCE = os.path.join(ROOT, "content", "golf-cart-statistics.md")
PATH = "/golf-cart-statistics"
URL = SITE + PATH
LAWS_SLUG = "golf-cart-laws-by-state-2026"

STATS_CSS = """<style>
.stats-page{overflow-wrap:break-word}
.stats-page h2,.stats-page h3{scroll-margin-top:16px;line-height:1.3}
.stats-page h3{margin-top:1.5em}
.stats-updated{margin:12px 0 20px}
.stats-updated time{display:inline-block;background:#e8f7f8;color:#0b596b;border:1px solid #cfe5ea;border-radius:20px;padding:4px 12px;font-size:14px;font-weight:700}
.stats-page li{margin:.45em 0}
.stats-page .stats-toc{display:flex;flex-wrap:wrap;gap:6px 18px;margin:18px 0;padding:14px 18px;background:#fff;border:1px solid #cfe5ea;border-radius:12px;font-size:15px}
.stats-page .stats-toc a{font-weight:600}
.stats-page .stats-table{overflow-x:auto;-webkit-overflow-scrolling:touch;max-width:100%;margin:16px 0 22px;background:#fff;border:1px solid #dde9ec;border-radius:12px}
.stats-page .stats-table:focus-visible{outline:2px solid #0b6e86;outline-offset:2px}
.stats-page table{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums;font-size:16px}
.stats-page caption{text-align:left;padding:12px 12px 8px;font-weight:700;color:#17384a}
.stats-page th,.stats-page td{padding:10px 12px;border-bottom:1px solid #dde9ec;vertical-align:top}
.stats-page thead th{background:#eef7f8;font-size:14px;line-height:1.35}
.stats-page tbody th{font-weight:500}
.stats-page tbody tr:nth-child(even){background:#f8fbfb}
.stats-page tbody tr:last-child>*{border-bottom:0}
.stats-page .num{text-align:right}
.stats-page td.num{white-space:nowrap}
.stats-page code{font-size:.9em;overflow-wrap:anywhere;background:#eef7f8;padding:1px 4px;border-radius:4px}
.stats-page .stats-citation{border-left:4px solid #0b7d91;background:#f0f8f9;padding:12px 16px;border-radius:0 10px 10px 0}
@media(min-width:601px){.stats-page table:has(>thead>tr>th:nth-child(2):last-child) th.num{min-width:380px}}
@media(max-width:600px){
.stats-page h1{font-size:28px}
.stats-page h2{font-size:23px}
.stats-page table{font-size:14px}
.stats-page th,.stats-page td{padding:8px}
.stats-page .stats-table.wide table{min-width:490px}
}
</style>"""


def load():
    with open(SOURCE, encoding="utf-8") as f:
        text = f.read()
    if not text.startswith("---\n"):
        raise SystemExit("content/golf-cart-statistics.md needs frontmatter")
    _, head, body = text.split("---\n", 2)
    meta = json.loads(head)
    return meta, body.strip()


def inline(s):
    tokens = []

    def hold(value):
        tokens.append(value)
        return "\x00%d\x00" % (len(tokens) - 1)

    s = re.sub(r"\x60([^\x60]+)\x60", lambda m: hold("<code>%s</code>" % e(m.group(1))), s)

    def link(m):
        label, href = m.group(1), m.group(2)
        if href == SITE or href.startswith(SITE + "/") or href.startswith(SITE + "#"):
            href = href[len(SITE):] or "/"
        if not href.startswith(("https://", "http://", "/", "#", "mailto:")):
            raise SystemExit("unsupported statistics link: " + href)
        return hold('<a href="%s">%s</a>' % (e(href), inline_text(label)))

    s = re.sub(r"\[([^\]]+)\]\(([^)]+)\)", link, s)
    return restore(inline_text(s), tokens)


def inline_text(s):
    return re.sub(r"\*\*(.+?)\*\*", r"<strong>\1</strong>", e(s))


def restore(s, tokens):
    return re.sub(r"\x00(\d+)\x00", lambda m: restore(tokens[int(m.group(1))], tokens), s)


def cells(line):
    return [c.strip() for c in line.strip().strip("|").split("|")]


def headings(body):
    out = []
    for line in body.splitlines():
        m = re.fullmatch(r"(#{1,3}) (.+?)(?: \{#([a-z0-9-]+)\})?", line)
        if m:
            out.append((len(m.group(1)), m.group(2), m.group(3)))
    return out


def table_html(lines, caption):
    rows = [cells(l) for l in lines]
    if len(rows) < 3 or any(len(r) != len(rows[0]) for r in rows):
        raise SystemExit("invalid statistics table: " + caption)
    head, data = rows[0], rows[2:]
    numeric = [j > 0 and all(re.fullmatch(r"[\d.,]+%", r[j]) for r in data) for j in range(len(head))]

    def cls(j):
        return ' class="num"' if numeric[j] else ""

    th = "".join('<th scope="col"%s>%s</th>' % (cls(j), inline(c)) for j, c in enumerate(head))
    trs = []
    for row in data:
        values = ['<th scope="row">%s</th>' % inline(row[0])]
        values += ["<td%s>%s</td>" % (cls(j), inline(c)) for j, c in enumerate(row) if j > 0]
        trs.append("<tr>%s</tr>" % "".join(values))
    wide = " wide" if len(head) > 2 else ""
    return ('<div class="stats-table%s" role="region" aria-label="%s" tabindex="0"><table><caption>%s</caption>'
            '<thead><tr>%s</tr></thead><tbody>%s</tbody></table></div>') % (wide, e(caption), e(caption), th, "".join(trs))


def market_data():
    meta, body = load()
    rows, active = {}, False
    for line in body.splitlines():
        if line.startswith("| Market |"):
            active = True
            continue
        if active:
            if not line.startswith("|"):
                break
            row = cells(line)
            if all(re.fullmatch(r":?-+:?", c) for c in row):
                continue
            rows[row[0]] = row[1:]
    if not rows:
        raise SystemExit("statistics content has no market table")
    return meta, rows


def check_laws_markets(g):
    """Both published market tables must use the same dated statistics snapshot."""
    if g.get("slug") != LAWS_SLUG:
        return
    meta, expected = market_data()
    body = g.get("body_md") or ""
    found = {}
    active = False
    for line in body.splitlines():
        if line.startswith("| Market |"):
            active = True
            continue
        if active:
            if not line.startswith("|"):
                break
            row = cells(line)
            if all(re.fullmatch(r":?-+:?", c) for c in row):
                continue
            name = re.sub(r"^\[([^\]]+)\]\([^)]+\)$", r"\1", row[0])
            found[name] = row[1:]
    if found != expected:
        raise SystemExit("laws-by-state market table differs from content/golf-cart-statistics.md; sync both pages")
    day = datetime.date.fromisoformat(meta["updated"])
    label = "%s %d, %d" % (day.strftime("%B"), day.day, day.year)
    if label not in body:
        raise SystemExit("laws-by-state market table needs the statistics date " + label)


def render():
    meta, body = load()
    blob = json.dumps(meta, ensure_ascii=False) + body
    banned = re.search(r"(?i)\u2014|\bbeta\b|verified|Book with Max", blob)
    if banned:
        raise SystemExit("banned statistics copy: %r" % banned.group(0))
    title, h1 = meta["seo_title"], meta["title"]
    if "LSV" in title.upper() or "LSV" in h1.upper():
        raise SystemExit("statistics title and H1 must not use LSV")
    day = datetime.date.fromisoformat(meta["updated"])
    month_label = day.strftime("%B %Y")
    output, current = [], ""
    citations = []

    for block in re.split(r"\n\s*\n", body):
        lines = block.strip().splitlines()
        if not lines:
            continue
        first = lines[0]
        if first.startswith("#"):
            if len(lines) != 1:
                raise SystemExit("statistics heading needs a blank line after it")
            level, text, anchor = headings(first)[0]
            current = text
            ident = ' id="%s"' % e(anchor) if anchor else ""
            output.append("<h%d%s>%s</h%d>" % (level, ident, inline(text), level))
        elif first.startswith("|"):
            caption = "Market examples of road legality" if first.startswith("| Market |") else current
            output.append(table_html(lines, caption))
        elif first.startswith("- "):
            if not all(l.startswith("- ") for l in lines):
                raise SystemExit("unsupported statistics list")
            output.append("<ul>%s</ul>" % "".join("<li>%s</li>" % inline(l[2:]) for l in lines))
        elif re.fullmatch(r"\*\*Last updated: .+\*\*", first):
            output.append('<p class="stats-updated"><time datetime="%s">Last updated: %s</time></p>' % (e(meta["updated"]), e(month_label)))
        else:
            output.append("<p>%s</p>" % inline(" ".join(l.strip() for l in lines)))

    for m in re.finditer(r"\[([^\]]+)\]\((https?://[^)]+)\)", body):
        href = m.group(2)
        if not href.startswith(SITE) and href not in citations:
            citations.append(href)

    toc = [("key-findings", "Key findings"), ("proprietary-findings", "Our road data"),
           ("speed-limits", "Speed limits"), ("federal-rules", "Federal and state rules"),
           ("safety", "Safety"), ("methodology", "Methodology"), ("how-to-cite", "How to cite")]
    toc_html = '<nav class="stats-toc" aria-label="On this page">%s</nav>' % "".join(
        '<a href="#%s">%s</a>' % (a, e(label)) for a, label in toc)
    key = next((i for i, x in enumerate(output) if '<h2 id="key-findings">' in x), len(output))
    output.insert(key, toc_html)

    rendered = "\n".join(output)
    rendered = re.sub(r'(<h2 id="how-to-cite">.*?</h2>)\n(<p>.*?</p>)', 
                      lambda m: m.group(1) + '\n<div class="stats-citation">' + m.group(2) + '</div>', rendered, count=1, flags=re.S)
    related = ('<section class="links-block" aria-labelledby="related-resources"><h2 id="related-resources" style="margin-top:0">Related resources</h2>'
               '<ul><li><a href="/guides/golf-cart-laws-by-state-2026/">Golf cart laws by state</a></li>'
               '<li><a href="/lsv">Street-legal low-speed vehicle (LSV) map</a></li>'
               '<li><a href="/compare">Compare golf cart navigation apps</a></li>'
               '<li><a href="/golf-cart-maps">Browse golf cart maps</a></li>'
               '<li><a href="/map">Open the live map</a></li></ul></section>')
    html_body = ('<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › <a href="/guides/">Guides</a> › Golf Cart Statistics</nav>\n'
                 '<article class="stats-page">\n' + rendered + "\n" + related + "\n</article>")

    dataset = {
        "@type": "Dataset", "@id": URL + "#dataset",
        "name": h1.replace("&", "and"),
        "description": meta["dataset_description"],
        "url": URL,
        "creator": {"@type": "Organization", "name": BRAND, "url": SITE + "/"},
        "dateModified": meta["updated"],
        "temporalCoverage": meta["temporal_coverage"],
        "spatialCoverage": {"@type": "Place", "name": "United States"},
        "isAccessibleForFree": True,
        "license": URL + "#how-to-cite",
        "variableMeasured": [
            "Share of state profiles with a 35 mph street-legal cart road limit",
            "Share of state profiles requiring local approval for plain golf carts",
            "Share of mapped road miles closed to plain golf carts by rule type",
            "Share of mapped road miles open to street-legal carts",
            "Share of recorded-limit road miles posted 35 mph or less by road class",
        ],
        "citation": citations,
    }
    article = {
        "@type": "Article", "@id": URL + "#article", "headline": h1,
        "description": meta["description"], "url": URL,
        "datePublished": meta["published"], "dateModified": meta["updated"],
        "author": {"@type": "Organization", "name": BRAND},
        "publisher": {"@type": "Organization", "name": BRAND, "url": SITE + "/"},
        "mainEntity": {"@id": URL + "#dataset"},
        "image": SITE + "/og-v4.png",
    }
    ld = [{"@context": "https://schema.org", "@graph": [dataset, article]},
          crumbs([("Home", "/"), ("Guides", "/guides/"), ("Golf Cart Statistics", PATH)])]
    extra = ('<meta property="article:published_time" content="%s"><meta property="article:modified_time" content="%s">'
             % (e(meta["published"]), e(meta["updated"]))) + STATS_CSS
    return page(title, meta["description"], PATH, html_body, ld, extra, og_type="article", og_title=h1)


def patch_sitemap(text):
    meta, _ = load()
    if "</urlset>" not in text:
        raise SystemExit("sitemap.xml has no </urlset>")
    text = re.sub(r"<url><loc>" + re.escape(URL) + r"</loc>.*?</url>", "", text)
    entry = ('<url><loc>%s</loc><lastmod>%s</lastmod><changefreq>monthly</changefreq></url>'
             % (URL, meta["updated"]))
    m = re.search(r"<url><loc>" + re.escape(SITE) + r"/compare</loc>.*?</url>", text)
    if m:
        return text[:m.end()] + entry + text[m.end():]
    return text.replace("</urlset>", entry + "</urlset>")


def write_sitemap(out):
    sm = os.path.join(out, "sitemap.xml")
    if os.path.exists(sm):
        with open(sm, encoding="utf-8") as f:
            text = f.read()
        with open(sm, "w", encoding="utf-8") as f:
            f.write(patch_sitemap(text))


def build(out):
    with open(os.path.join(out, "golf-cart-statistics.html"), "w", encoding="utf-8") as f:
        f.write(render())
    write_sitemap(out)


if __name__ == "__main__":
    print(len(render()), "bytes")
