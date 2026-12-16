#!/usr/bin/env python3
"""Partner invite pages: /for-rental-shops and /for-manufacturers (Max via Gary, Nov 6 2026).

Rental shops: no booking link and no dollar prices.
Manufacturers: Max's booking link is on the page (Dec 15, 2026), beside the email CTA.
No dollar prices and no manufacturer names.
"""
import glob, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from seo_common import *
from site_videos import video_tag, video_ld

SHOP_MAIL = "mailto:max@golfcartmap.com?subject=Rental%20shop%3A%20get%20on%20the%20map"
MFG_MAIL = "mailto:max@golfcartmap.com?subject=Manufacturer%20%2F%20dealer%20pilot"
PCSS = (".steps{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:18px 0;padding:0;list-style:none}"
        ".steps li{background:#fff;border:1px solid #cfe5ea;border-radius:14px;padding:16px}"
        ".steps b{display:block;color:#0b6e86;font-size:13px;letter-spacing:.04em;text-transform:uppercase;margin-bottom:6px}"
        ".proof{display:grid;grid-template-columns:repeat(3,1fr);gap:10px;margin:18px 0}"
        ".proof div{background:#0b6e86;color:#fff;border-radius:14px;padding:14px;text-align:center}"
        ".proof b{display:block;font-size:26px;line-height:1.1}"
        ".cta-row{margin:22px 0}"
        ".qrvid video{display:block;width:100%;height:auto;aspect-ratio:16/9;border-radius:14px;background:#04202c}"
        "@media(max-width:700px){.steps,.proof{grid-template-columns:1fr}}")


_STATS = None

def _stats():
    global _STATS
    if _STATS is None:
        import subprocess, json
        _STATS = json.loads(subprocess.run(
            ["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "site_stats.js")],
            capture_output=True, text=True, check=True).stdout)
    return _STATS


def shops_page():
    regs = regions()
    n, ns = len(regs), len({r["state"] for r in regs})
    st = _stats()
    title = "For rental shops | Golf Cart Maps"
    desc = "Get your renters on the legal roads without a counter lecture."
    body = f"""<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › For Rental Shops</nav>
<h1>Get your renters on the legal roads, without a counter lecture</h1>
<p>Golf Cart Maps shows which streets golf carts and LSVs may use in your town.</p>
<div class="cta-row"><a class="cta" href="{SHOP_MAIL}" data-ev="sales_click" data-p='{{"section":"rental_shops"}}'>Get your shop on the map</a></div>
<h2>Why shops care</h2>
<ul>
<li>Fewer "where can I drive?" questions at the counter.</li>
<li>Fewer guests ending up on 40+ mph roads.</li>
<li>A town map you can hand every renter.</li>
</ul>
<h2>What you get</h2>
<ul>
<li>Your town's live map on Golf Cart Maps.</li>
<li>A shop listing on the site.</li>
<li>QR stickers for each cart (we can supply).</li>
<li>Feedback calls on a handshake, nothing signed.</li>
</ul>
<h2>How it works</h2>
<ol class="steps">
<li><b>1. Join</b>Say you want in as a design partner. We get your town and shop details.</li>
<li><b>2. Stick a QR</b>Put a QR on each dash. Renters scan and open your town map.</li>
<li><b>3. Ride</b>Renters use the free map for your town. You get fewer wrong-road calls.</li>
</ol>
<section class="qrvid" id="qr-video" aria-labelledby="qrVideoH">
<h2 id="qrVideoH">See the QR sticker in action</h2>
{video_tag("shops_qr")}
</section>
<h2>Coverage</h2>
<div class="proof" role="list">
<div role="listitem"><b>{st["road_mi"]:,}</b><span>road miles mapped</span></div>
<div role="listitem"><b>{n}</b><span>regions live</span></div>
<div role="listitem"><b>{ns}</b><span>states</span></div>
</div>
<div class="cta-row"><a class="cta" href="{SHOP_MAIL}" data-ev="sales_click" data-p='{{"section":"rental_shops_footer"}}'>Get your shop on the map</a>
<p class="muted">Or email <a href="mailto:{CONTACT}">{CONTACT}</a>. No prices on this page. Drivers keep using the map free.</p></div>"""
    webpage = {"@context": "https://schema.org", "@type": "WebPage", "name": title,
               "url": SITE + "/for-rental-shops", "isPartOf": {"@id": SITE + "/#website"}}
    ld = [org(), website(), webpage, crumbs([("Home", "/"), ("For Rental Shops", "/for-rental-shops")]), video_ld("shops_qr")]
    return page(title, desc, "/for-rental-shops", body, ld, "<style>" + PCSS + "</style>")


MFG_BOOK = "https://calendar.app.google/hvY38eXj8zG1LsnKA"
# Square cartogram. Columns run west to east, rows north to south.
_US_TILES = {
    "AK": (0, 0), "ME": (11, 0),
    "VT": (9, 1), "NH": (10, 1),
    "WA": (0, 2), "ID": (1, 2), "MT": (2, 2), "ND": (3, 2), "MN": (4, 2), "WI": (5, 2), "MI": (6, 2),
    "NY": (8, 2), "MA": (9, 2), "RI": (10, 2),
    "OR": (0, 3), "NV": (1, 3), "WY": (2, 3), "SD": (3, 3), "IA": (4, 3), "IL": (5, 3), "IN": (6, 3),
    "OH": (7, 3), "PA": (8, 3), "NJ": (9, 3), "CT": (10, 3),
    "CA": (0, 4), "UT": (1, 4), "CO": (2, 4), "NE": (3, 4), "MO": (4, 4), "KY": (5, 4), "WV": (6, 4),
    "VA": (7, 4), "MD": (8, 4), "DE": (9, 4),
    "AZ": (1, 5), "NM": (2, 5), "KS": (3, 5), "AR": (4, 5), "TN": (5, 5), "NC": (6, 5),
    "OK": (3, 6), "LA": (4, 6), "MS": (5, 6), "AL": (6, 6), "GA": (7, 6), "SC": (8, 6),
    "HI": (0, 7), "TX": (3, 7), "FL": (7, 7),
}
MFG_CSS = """
header,main,footer{max-width:1080px}
.hero h1{font-size:42px;line-height:1.12;color:#0b3d4d;margin:.15em 0 .35em}
.kicker{display:inline-block;background:#ffe9a8;color:#5a4500;font-weight:800;font-size:13px;letter-spacing:.02em;padding:5px 12px;border-radius:999px}
.lede{font-size:19px;line-height:1.45;color:#355968;max-width:44em;margin:.2em 0 0}
.cta-row{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:18px 0}
.cta.ghost{background:#fff;color:#0b6e86;border:2px solid #0b7d91;padding:11px 20px}
.jump{display:flex;flex-wrap:wrap;gap:8px;margin:4px 0 8px;padding:0;list-style:none}
.jump a{display:inline-block;background:#e6fbfc;color:#0b6e86;text-decoration:none;font-weight:700;font-size:14px;padding:6px 12px;border-radius:999px}
.sec{margin:36px 0 8px;scroll-margin-top:12px}
.sec h2{margin:0 0 .4em;color:#0b3d4d;font-size:26px;line-height:1.2}
.num{display:block;font-size:12px;letter-spacing:.12em;color:#0b7d91;font-weight:800;margin-bottom:4px}
.shots{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin:16px 0 8px}
.shots figure{margin:0;background:#071c28;border-radius:18px;padding:12px 12px 10px}
.shots img{width:100%;height:auto;border-radius:12px;display:block;background:#04202c}
.shots figcaption{font-size:13px;line-height:1.35;margin-top:8px;color:#d5e8ee}
.offer,.sources,.steps,.m-stats{display:grid;gap:10px;padding:0;margin:14px 0;list-style:none}
.offer,.sources,.steps{grid-template-columns:repeat(3,1fr)}
.m-stats{grid-template-columns:repeat(4,1fr)}
.offer li,.sources li,.steps li{background:#fff;border:1px solid #cfe5ea;border-radius:16px;padding:14px 16px}
.offer b,.sources strong,.steps b{display:block;margin-bottom:4px}
.steps b{color:#0b7d91;font-size:13px;letter-spacing:.04em;text-transform:uppercase}
.m-stats div{background:#0b6e86;color:#fff;border-radius:16px;padding:16px 10px;text-align:center}
.m-stats b{display:block;font-size:28px;line-height:1.05}
.m-stats span{font-size:13px;opacity:.92}
.brands{display:grid;grid-template-columns:1fr 1fr;gap:14px;margin:14px 0}
.bcard{background:#fff;border:1px solid #cfe5ea;border-top:6px solid var(--accent,#14b8c4);border-radius:18px;padding:16px;box-shadow:0 8px 24px rgba(23,56,74,.06)}
.bwho{display:flex;gap:12px;align-items:center}
.bwho strong{font-size:16px;line-height:1.3}
.blogo{width:64px;height:64px;border-radius:12px;display:flex;align-items:center;justify-content:center;text-align:center;font-weight:800;font-size:12px;line-height:1.15;flex:none;border:1px solid #cfe7ea;background:#fff;color:#0b6e86;padding:4px}
.blogo.ph{border-style:dashed;background:#f4fbfc;color:#17384a}
.bcard p{margin:12px 0}
.brows{display:flex;gap:8px}
.brows span{flex:1;text-align:center;border-radius:12px;padding:10px 8px;font-weight:800;font-size:14px;white-space:nowrap}
.brows .yes{background:var(--accent,#14b8c4);color:#fff}
.brows .no{background:#e3f6f8;color:#0b6e86}
.brands figcaption{font-size:14px;color:#5a7684;margin-top:8px}
.dealer{background:#fff;border:1px solid #cfe5ea;border-radius:18px;padding:14px;margin:14px 0}
.dealer svg{width:100%;height:auto;display:block;border-radius:12px}
.ribbon{display:inline-block;background:#ffe9a8;color:#5a4500;font-weight:800;font-size:12px;letter-spacing:.06em;text-transform:uppercase;padding:4px 8px;border-radius:999px;margin-bottom:8px}
.pins{display:flex;flex-wrap:wrap;gap:14px;margin:8px 0 0;padding:0;list-style:none;font-size:14px;font-weight:700}
.pins i{display:inline-block;width:12px;height:12px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);margin-right:6px;vertical-align:-1px}
.pins .d{background:#0b7d91}.pins .s{background:#e39b2b}
.pins .g,.pins .r{width:18px;height:4px;border-radius:2px;transform:none;vertical-align:2px}
.pins .g{background:#12a150}.pins .r{background:#e5484d}
.cover{display:grid;grid-template-columns:minmax(0,1.15fr) minmax(0,.85fr);gap:18px;align-items:center;margin-top:8px}
.cover svg{width:100%;height:auto;display:block}
.mapkey{display:flex;gap:14px;font-size:13px;color:#5a7684;margin:8px 0 0}
.mapkey i{display:inline-block;width:12px;height:12px;border-radius:3px;margin-right:5px;vertical-align:-1px}
.states{display:flex;flex-wrap:wrap;gap:6px;padding:0;margin:8px 0 0;list-style:none}
.states li{background:#fff;border:1px solid #cfe5ea;border-radius:999px;padding:5px 10px;font-size:13px}
.states b{color:#0b3d4d}
.split{display:grid;grid-template-columns:1fr 1fr;gap:12px;margin:14px 0}
.panel{border-radius:16px;padding:16px 18px}
.panel h3{margin:0 0 8px;font-size:18px}
.panel ul{margin:0;padding-left:18px}
.panel.you{background:#17384a;color:#fff}
.panel.us{background:#e6fbfc;color:#17384a}
.panel a{color:inherit}
@media(max-width:800px){
.hero h1{font-size:32px}
.shots,.offer,.sources,.steps,.brands,.split,.cover{grid-template-columns:1fr 1fr}
.m-stats{grid-template-columns:1fr 1fr}
}
@media(max-width:560px){
.hero h1{font-size:28px}
.lede{font-size:17px}
.shots,.offer,.sources,.steps,.brands,.split,.cover,.m-stats{grid-template-columns:1fr}
.cta-row .cta{display:block;text-align:center}
.m-stats b{font-size:26px}
}
"""


def _town_guides():
    return glob.glob(os.path.join(ROOT, "content", "towns", "*", "*.json"))


def _us_map(covered):
    cell, gap = 34, 4
    step = cell + gap
    w, h = 12 * step - gap, 8 * step - gap
    parts = [f'<svg viewBox="0 0 {w} {h}" role="img" aria-label="States with a live Golf Cart Maps region, shown in teal.">']
    for code, (col, row) in _US_TILES.items():
        on = code in covered
        fill = "#0b7d91" if on else "#e3eef1"
        ink = "#ffffff" if on else "#7e97a2"
        x, y = col * step, row * step
        label = e(STATES.get(code, code))
        parts.append(
            f'<rect x="{x}" y="{y}" width="{cell}" height="{cell}" rx="6" fill="{fill}">'
            f'<title>{label}</title></rect>'
            f'<text x="{x + cell / 2:.1f}" y="{y + cell / 2 + 4:.1f}" text-anchor="middle" '
            f'font-size="12" font-family="ui-sans-serif,system-ui,sans-serif" font-weight="700" fill="{ink}">{code}</text>'
        )
    parts.append("</svg>")
    return "".join(parts)


def _pin(x, y, fill):
    return (
        f'<path d="M{x} {y - 28}c-11 0-18 9-18 18 0 14 18 30 18 30s18-16 18-30c0-9-7-18-18-18z" fill="{fill}"/>'
        f'<circle cx="{x}" cy="{y - 10}" r="5.5" fill="#fff"/>'
    )


def _dealer_map():
    """Illustration only. Labels say Example so they cannot be read as real dealers."""
    return f"""<svg viewBox="0 0 720 300" role="img" aria-label="Example map with sample dealer and service pins. Not real locations.">
<rect width="720" height="300" rx="12" fill="#e5f6ee"/>
<path d="M0 0 H150 C190 40 180 110 140 170 C110 220 130 270 100 300 H0 Z" fill="#b9e3f2"/>
<g stroke="#12a150" stroke-width="6" fill="none" stroke-linecap="round">
<path d="M150 70 H660"/><path d="M150 150 H660"/><path d="M150 230 H660"/>
<path d="M230 30 V270"/><path d="M390 30 V270"/><path d="M540 30 V270"/>
</g>
<path d="M120 36 H680" stroke="#e5484d" stroke-width="8" fill="none" stroke-linecap="round"/>
{_pin(230, 78, "#0b7d91")}
{_pin(540, 158, "#0b7d91")}
{_pin(390, 238, "#e39b2b")}
</svg>"""


def manufacturers_page():
    regs = regions()
    n = len(regs)
    by = {}
    for r in regs:
        by.setdefault(r["state"], []).append(r)
    ns = len(by)
    st = _stats()
    miles = f"{st['road_mi']:,}"
    guides = len(_town_guides())
    ranked = sorted(by.items(), key=lambda kv: (-len(kv[1]), STATES.get(kv[0], kv[0])))
    chips = "".join(
        f"<li><b>{e(STATES.get(code, code))}</b> {len(names)}</li>" for code, names in ranked
    )
    title = "For manufacturers and dealers | Golf Cart Maps"
    desc = ("Put legal-road maps on every cart. Apple CarPlay is live. Touchscreen and Android Auto "
            "ship with your brand. Talk with Max about a dealer pilot.")
    def ctas(pos):
        return (
            f'<a class="cta" href="{MFG_BOOK}" target="_blank" rel="noopener" '
            f'data-ev="partner_click" data-p=\'{{"section":"{pos}"}}\'>Book a call with Max</a>'
            f'<a class="cta ghost" href="{MFG_MAIL}" data-ev="partner_click" '
            f'data-p=\'{{"section":"{pos}_email"}}\'>Talk with Max about a pilot</a>'
        )
    body = f"""<nav aria-label="Breadcrumb" class="muted"><a href="/">Home</a> › For Manufacturers</nav>
<section class="hero">
<p class="kicker">For manufacturers and dealers</p>
<h1>Put legal-road maps on every cart that leaves the lot</h1>
<p class="lede">Buyers ask where a golf cart or an LSV can drive. The answer changes by town, by vehicle, and by the posted sign. Golf Cart Maps shows the legal roads and the route, on the dashboard, under your brand.</p>
<div class="cta-row">{ctas("manufacturers")}</div>
<ul class="jump">
<li><a href="#displays">Displays</a></li>
<li><a href="#brand">Your brand</a></li>
<li><a href="#dealers">Dealers</a></li>
<li><a href="#coverage">Coverage</a></li>
<li><a href="#rules">Road rules</a></li>
<li><a href="#partnership">Partnership</a></li>
<li><a href="#pilot">Dealer pilot</a></li>
</ul>
</section>
<section class="sec" id="displays">
<p class="num">01</p>
<h2>Touchscreen, Apple CarPlay, and Android Auto</h2>
<p>Apple CarPlay is live in the iPhone app. A buyer sees Golf Cart Maps on the home screen, previews the trip, and follows turn-by-turn guidance that stays on legal cart roads.</p>
<div class="shots">
<figure>
<img src="/mfg/carplay-home.webp" width="396" height="235" alt="Apple CarPlay home screen with the Golf Cart Maps icon">
<figcaption>Home screen. Golf Cart Maps on Apple CarPlay.</figcaption>
</figure>
<figure>
<img src="/mfg/carplay-preview.webp" width="396" height="235" alt="Apple CarPlay trip preview for a 1.3 mile ride in Carlsbad, with arrival time and charge">
<figcaption>Trip preview. Distance, time, and charge before the ride starts.</figcaption>
</figure>
<figure>
<img src="/mfg/carplay-guidance.webp" width="396" height="235" alt="Apple CarPlay turn-by-turn guidance showing a right turn in 300 feet">
<figcaption>Turn by turn. The next maneuver on the dashboard.</figcaption>
</figure>
</div>
<p>Touchscreen integration and Android Auto are part of what we deliver with you. We build them for the displays on your carts. That work happens with the manufacturer. The CarPlay screens above are the live app.</p>
<ul class="offer">
<li><b>Apple CarPlay</b>Live in the iPhone app today. Home screen, trip preview, and turn-by-turn on the dashboard.</li>
<li><b>Touchscreen</b>The same legal-road map and routes, integrated with your in-vehicle display.</li>
<li><b>Android Auto</b>Delivered with you, for the carts and phones you choose, alongside CarPlay and the touchscreen.</li>
</ul>
</section>
<section class="sec" id="brand">
<p class="num">02</p>
<h2>Navigation under your brand</h2>
<p>Riders already see a branded card when they open a shop's map. The words are always the same: Golf Cart Maps, brought to you by, and then the shop name. A manufacturer build uses that pattern with your name and your logo.</p>
<div class="brands">
<figure>
<div class="bcard" style="--accent:#14b8c4">
<div class="bwho"><span class="blogo">Shop</span><strong>Golf Cart Maps, brought to you by &lt;shop&gt;</strong></div>
<p>Use your location to zoom in to where you are?</p>
<div class="brows"><span class="yes">Yes, zoom to me</span><span class="no">Not now</span></div>
</div>
<figcaption>The card a rider sees today. The line always starts "Golf Cart Maps, brought to you by" and then the shop name.</figcaption>
</figure>
<figure>
<div class="bcard" style="--accent:#17384a">
<div class="bwho"><span class="blogo ph">Your brand</span><strong>Golf Cart Maps, brought to you by Your brand</strong></div>
<p>Use your location to zoom in to where you are?</p>
<div class="brows"><span class="yes">Yes, zoom to me</span><span class="no">Not now</span></div>
</div>
<figcaption>The same card with your name in the logo slot. Your brand is a placeholder for the name and logo you choose.</figcaption>
</figure>
</div>
<p>White-label or co-branded. The navigation buyers open can carry your name on the phone, on CarPlay, and on the touchscreen we integrate with you.</p>
</section>
<section class="sec" id="dealers">
<p class="num">03</p>
<h2>Your dealers and service shops, on the map</h2>
<p>Buyers who are looking at legal roads can also see where to buy a cart and where to get service. You send the authorized network. We place those pins in the towns you pick for the pilot, and in more towns as you expand.</p>
<figure class="dealer">
<span class="ribbon">Example only</span>
{_dealer_map()}
<ul class="pins"><li><i class="d"></i>Example dealer</li><li><i class="s"></i>Example service</li><li><i class="g"></i>Legal roads</li><li><i class="r"></i>Faster roads</li></ul>
<figcaption class="muted">Example only. These pins are not real dealers or service shops. A live partnership uses your list.</figcaption>
</figure>
</section>
<section class="sec" id="coverage">
<p class="num">04</p>
<h2>Where the map is live</h2>
<div class="m-stats" role="list">
<div role="listitem"><b>{miles}</b><span>road miles mapped</span></div>
<div role="listitem"><b>{n}</b><span>regions live</span></div>
<div role="listitem"><b>{ns}</b><span>states</span></div>
<div role="listitem"><b>{guides}</b><span>town guides</span></div>
</div>
<p>The live map covers {n} beach and golf towns. That is {n} regions live in {ns} states, with {guides} town guides and {miles} road miles mapped.</p>
<p>Coverage started with a handful of towns in October 2026. San Diego and The Villages were the first two maps on the site. The figures above are today's, from the same region list the homepage uses.</p>
<div class="cover">
<div>
{_us_map(set(by))}
<p class="mapkey"><span><i style="background:#0b7d91"></i>Live map</span><span><i style="background:#e3eef1"></i>Not on the map yet</span></p>
</div>
<div>
<p>States with at least one live region, and how many regions each has.</p>
<ul class="states">{chips}</ul>
</div>
</div>
</section>
<section class="sec" id="rules">
<p class="num">05</p>
<h2>How road rules are checked and updated</h2>
<p>Golf carts and street-legal LSVs follow different laws, so the map has a view for each. A road's color comes from the rule for that town and that vehicle.</p>
<ul class="sources">
<li><strong>State law</strong>The state vehicle code for golf carts and for LSVs.</li>
<li><strong>Local ordinances</strong>City and county rules, including roads a town opens or closes to carts.</li>
<li><strong>Local access sources</strong>Sheriff maps and ordinance road lists, where a town publishes them.</li>
<li><strong>City speed lists</strong>Posted limits taken from a city's speed schedule.</li>
<li><strong>State DOT data</strong>Speed data from the state transportation department.</li>
<li><strong>Sign imagery</strong>Speed-limit signs read from street-level imagery, where we have it.</li>
</ul>
<p>Every town guide shows a Rules last checked date, so you can see when that town's rules were last reviewed.</p>
<p>On the map, Report a road sends a note to a review queue. The report does not change the map by itself. Someone reads it, checks the sources, and updates the map when the sources support a change.</p>
<p>Posted signs win. The map is a guide, not legal advice, and a sign on the street outranks it.</p>
</section>
<section class="sec" id="partnership">
<p class="num">06</p>
<h2>How an OEM partnership works</h2>
<p>You bring the carts, the displays, the brand, and the dealer network. We bring the legal-road map, the routes, and navigation on those screens.</p>
<div class="split">
<div class="panel you"><h3>From you</h3>
<ul>
<li>The carts and the displays they use.</li>
<li>The brand buyers should see.</li>
<li>The authorized dealer and service list.</li>
<li>The dealers you want in a first pilot.</li>
</ul></div>
<div class="panel us"><h3>From Golf Cart Maps</h3>
<ul>
<li>Legal-road maps and routes for golf carts and LSVs, with the law behind each town.</li>
<li>Your name on the map, the route, and the screen.</li>
<li>Apple CarPlay, live today, plus touchscreen and Android Auto delivered with you.</li>
<li>Pins for your dealers and service shops.</li>
</ul></div>
</div>
<p>A dealer pilot comes first, with dealers you select. After the pilot, you and Max choose the next step together.</p>
</section>
<section class="sec" id="pilot">
<p class="num">07</p>
<h2>A dealer pilot with selected dealers</h2>
<p>Start with dealers you choose. We set up navigation under your brand in their towns, with their pins on the map, on CarPlay, and on the touchscreen and Android Auto work we do with you.</p>
<ol class="steps">
<li><b>1. Intro call</b>Book a call with Max. Bring the displays and the dealers you want to start with.</li>
<li><b>2. Pick the towns</b>We prepare your brand, the maps those dealers need, and the pins from your list.</li>
<li><b>3. Run the pilot</b>Selected dealers try it with buyers. You and Max review what you learned and decide what comes next.</li>
</ol>
<div class="cta-row">{ctas("manufacturers_footer")}</div>
<p class="muted">Or email <a href="mailto:{CONTACT}">{CONTACT}</a>.</p>
</section>"""
    webpage = {"@context": "https://schema.org", "@type": "WebPage", "name": title,
               "description": desc,
               "url": SITE + "/for-manufacturers", "isPartOf": {"@id": SITE + "/#website"}}
    ld = [org(), website(), webpage, crumbs([("Home", "/"), ("For Manufacturers", "/for-manufacturers")])]
    return page(title, desc, "/for-manufacturers", body, ld, "<style>" + MFG_CSS + "</style>", footer_status="")


def build(out):
    open(os.path.join(out, "for-rental-shops.html"), "w", encoding="utf-8").write(shops_page())
    open(os.path.join(out, "for-manufacturers.html"), "w", encoding="utf-8").write(manufacturers_page())


if __name__ == "__main__":
    print("shops", len(shops_page()), "mfg", len(manufacturers_page()))
