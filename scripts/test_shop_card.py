"""Shop QR card and the Grand Strand area view (Max, card t775s4145, Dec 8 2026).
/map/grandstrand?shop=beach-golf-cart-rentals&src=qr on a phone: the whole Grand Strand with roads drawn (load_zoom 10),
"Grand Strand" on the city chip, then "Golf Cart Maps, brought to you by Beach Golf Cart Rentals & Sales".
Yes with a location inside the area zooms in; outside keeps the area and shows a note; Not now is remembered for the
session; an unknown or unsafe slug, or a partner link, shows no card. Golf cart mode: NMB Ocean Blvd is red, LSV mode green.
Run: URL=http://localhost:8765/ python3 scripts/test_shop_card.py   (exit 1 on failure). SHOTS=<dir> saves screenshots."""
import os
from playwright.sync_api import sync_playwright
from _check import ck, fail, finish
U = os.environ.get("URL", "http://localhost:8765/").rstrip("/"); OUT = os.environ.get("SHOTS", "")
BASE = U[:-4] if U.endswith("/map") else U
READY = "window.ready===true&&window.REG"
Q = "?shop=beach-golf-cart-rentals&src=qr"
TITLE = "Golf Cart Maps, brought to you by Beach Golf Cart Rentals & Sales"
MB, SD = {"latitude": 33.6891, "longitude": -78.8867}, {"latitude": 32.85, "longitude": -117.25}


def shot(pg, name):
    if OUT: os.makedirs(OUT, exist_ok=True); pg.screenshot(path=os.path.join(OUT, name))


def open_page(b, p, path, geo=None):
    kw = dict(p.devices["iPhone 13"])
    if geo: kw.update(geolocation=geo, permissions=["geolocation"])
    ctx = b.new_context(**kw); pg = ctx.new_page()
    pg.on("pageerror", lambda e: fail("js error " + str(e)))
    pg.goto(BASE + path); pg.wait_for_function(READY, timeout=120000); pg.wait_for_timeout(1500)
    return ctx, pg


def card(pg, wait=4000):
    try: pg.wait_for_selector("#shopCard", timeout=wait); return True
    except Exception: return False


with sync_playwright() as p:
    b = p.chromium.launch()
    ctx, pg = open_page(b, p, "/map/grandstrand" + Q, MB)
    ck("Grand Strand region loads", pg.evaluate("REG.id") == "grandstrand", pg.evaluate("REG.id"))
    ck("city chip says Grand Strand", pg.evaluate("document.getElementById('cityLbl').textContent") == "Grand Strand")
    ck("opens zoomed out (z10)", pg.evaluate("map.getZoom()") == 10, pg.evaluate("map.getZoom()"))
    bb = pg.evaluate("(()=>{const b=map.getBounds();return [b.getSouth(),b.getWest(),b.getNorth(),b.getEast()]})()")
    for nm, la, lo in (("North Myrtle Beach", 33.82, -78.68), ("Myrtle Beach", 33.69, -78.89), ("Surfside Beach", 33.606, -78.973), ("Murrells Inlet", 33.55, -79.04)):
        ck(f"phone view shows {nm}", bb[0] <= la <= bb[2] and bb[1] <= lo <= bb[3], bb)
    pg.wait_for_function("loaded.has('-787_338')&&loaded.has('-790_336')", timeout=60000)
    ck("roads drawn at z10, NMB tile loaded", pg.evaluate("layer.getLayers().length") > 0 and pg.evaluate("loaded.has('-787_338')"))
    ck("card shows", card(pg))
    ck("card title", pg.evaluate("document.getElementById('shopCardTitle').textContent") == TITLE)
    ck("card is a labelled dialog", pg.evaluate("document.getElementById('shopCard').getAttribute('role')") == "dialog")
    ck("no em dash in card", "\u2014" not in pg.evaluate("document.getElementById('shopCard').textContent"))
    shot(pg, "shopcard-grandstrand-phone.png")
    pg.click("#shopCardYes"); pg.wait_for_function("!document.getElementById('shopCard')&&map.getZoom()>=15", timeout=20000)
    c = pg.evaluate("map.getCenter()")
    ck("Yes inside the area zooms to the renter", abs(c["lat"] - MB["latitude"]) < 0.01 and abs(c["lng"] - MB["longitude"]) < 0.01, c)
    shot(pg, "shopcard-yes-zoomed.png")
    pg.reload(); pg.wait_for_function(READY, timeout=120000)
    ck("answered once per session", not card(pg, 2500))
    ctx.close()

    ctx, pg = open_page(b, p, "/map/grandstrand" + Q)
    ck("card shows (no permission yet)", card(pg))
    pg.click("#shopCardNo"); pg.wait_for_timeout(300)
    ck("Not now closes, stays zoomed out", pg.evaluate("!document.getElementById('shopCard')&&map.getZoom()===10"))
    ck("Not now remembered", pg.evaluate("sessionStorage.getItem('gcm-shopcard:beach-golf-cart-rentals')") == "1")
    ctx.close()

    ctx, pg = open_page(b, p, "/map/grandstrand" + Q, SD)
    card(pg); pg.click("#shopCardYes"); pg.wait_for_function("!document.getElementById('shopCard')", timeout=20000); pg.wait_for_timeout(500)
    ck("Yes outside keeps the area", pg.evaluate("REG.id==='grandstrand'&&map.getZoom()===10"), pg.evaluate("[REG.id,map.getZoom()]"))
    ck("Yes outside shows a note", "outside" in pg.evaluate("document.getElementById('sub').textContent"))
    ctx.close()

    for q, why in (("?shop=someone-else", "unknown slug"), ("?shop=%3Cimg%20src%3Dx%20onerror%3Dalert(1)%3E", "unsafe slug"), ("?shop=beach-golf-cart-rentals&partner=x&code=y", "partner link")):
        ctx, pg = open_page(b, p, "/map/grandstrand" + q)
        ck(f"no card for {why}", not card(pg, 2500))
        ctx.close()

    ctx, pg = open_page(b, p, "/map/grandstrand?veh=golf_cart")
    pg.evaluate("map.setView([33.815,-78.68],15)"); pg.wait_for_timeout(2500)
    r = pg.evaluate("""(()=>{const out={gc:[],lsv:[]};const Rg=GCMRule.modeRule(RULES,REG,'golf_cart'),Rl=GCMRule.ruleFor(RULES,REG,'lsv');
      for(const s of D.segs){const n=D.names[s[0]];const m=s[7][Math.floor(s[7].length/2)];if(!/Ocean Boulevard$/.test(n)||m[1]<33.805||m[1]>33.826)continue;
      out.gc.push(GCMRule.cls(s,Rg));out.lsv.push(GCMRule.cls(s,Rl))}return out})()""")
    ck("NMB Ocean Blvd red in golf cart mode", r["gc"] and all(x == 3 for x in r["gc"]), r["gc"][:5])
    ck("NMB Ocean Blvd stays OK for LSVs", r["lsv"] and any(x != 3 for x in r["lsv"]))
    shot(pg, "grandstrand-nmb-golfcart-mode.png")
    ctx.close()
    b.close()
finish()
