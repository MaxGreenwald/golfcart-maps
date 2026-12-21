"""QR walkthrough captures (Max t831u). Local partner dev server only (in-memory DB, demo shop
'Tidepool Carts', fake code TIDE24). Nothing touches prod: golfcartmap.com requests are answered locally."""
import sys, time
from playwright.sync_api import sync_playwright
from common import *
WT = "/workspace/gcm-video/qr-videos"
sys.path.insert(0, WT + "/tests")
import partner_dev_server as pds
CODE = "TIDE24"
PB = (32.7965, -117.2540)
TACO = (32.8010, -117.2430)
SEED = {"slug": SLUG, "name": SHOP_NAME, "owner": OWNER, "region_id": "sd",
        "shop": {"color": "#14b8c4", "vehicle": "golf_cart", "return_by": "17:00",
                 "rental": {"return_spot": "Side lot on Garnet Ave", "rules": "Drivers 16 and up. Seat belts on.", "phone": "858-555-0100"}},
        "codes": [{"code": CODE, "multi_use": True, "days": 30}],
        "affiliates": [{"name": "Garnet Ave Tacos", "offer": "10% off with your rental key", "lat": TACO[0], "lon": TACO[1]}],
        "experiences": [{"title": "Pier to Garnet", "nearest_start": False, "stops": [
            {"label": "Crystal Pier side", "lat": PB[0], "lon": PB[1]}, {"label": "Garnet Ave tacos", "lat": TACO[0], "lon": TACO[1]}]}]}
HIDE = ".fine.free{display:none !important}"

def drag(p, x0, y0, dx, dy, steps=90, wait=30):
    p.mouse.move(x0, y0); p.mouse.down()
    for i in range(1, steps + 1):
        p.mouse.move(x0 + dx * i / steps, y0 + dy * i / steps); p.wait_for_timeout(wait)
    p.mouse.up()

def portal_page(c):
    p = c.page(record=False)
    sign_in_ctx(p, BASE)
    p.goto(BASE + "/partner", wait_until="domcontentloaded")
    p.wait_for_selector("#genCode", timeout=30000)
    p.wait_for_timeout(1200)
    c.adopt(p)
    return p

def pkit(b):
    c = Clip(b, "pkit", "desk")
    p = portal_page(c)
    p.evaluate("""() => { const h = [...document.querySelectorAll('.card h2')].find(x => x.textContent.trim() === 'Renter access codes');
      h.closest('.card').scrollIntoView({block: 'start'}); window.scrollBy(0, -12); }""")
    p.wait_for_timeout(700)
    c.mark(p, "s")
    p.wait_for_timeout(1800)
    glide_to(p, "#qrKit", "center"); p.wait_for_timeout(900)
    p.hover("#printQr"); p.wait_for_timeout(500)
    with p.context.expect_page() as pi:
        p.click("#printQr")
    p.wait_for_timeout(300)
    c.mark(p, "e")
    w = pi.value
    w.wait_for_load_state()
    c.adopt(w)
    w.wait_for_timeout(1200)
    c.mark(w, "s")
    w.wait_for_timeout(3500)
    c.mark(w, "e")
    c.close()

CAM = r"""<!doctype html><html><head><meta name=viewport content="width=device-width,initial-scale=1">
<style>
html,body{margin:0;height:100%;overflow:hidden;background:#1d2a2f;font-family:-apple-system,system-ui,sans-serif}
.scene{position:absolute;inset:-40px;background:radial-gradient(500px 420px at 50% 52%,#e9e4da 0%,#d6cfc2 45%,#8b8577 100%);animation:drift 4s ease-in-out forwards}
.dash{position:absolute;left:50%;top:50%;width:330px;transform:translate(-50%,-50%) rotate(-4deg);background:#2b2b2b;border-radius:26px;padding:22px 0;box-shadow:0 20px 40px rgba(0,0,0,.35)}
.st{width:250px;margin:0 auto;background:#fff;border-radius:16px;overflow:hidden;font:700 14px/1.3 Nunito,system-ui,sans-serif;color:#0b3c50}
.band{background:#14b8c4;color:#073044;padding:10px 12px;font-size:17px;font-weight:800}
.body{padding:10px 12px 14px;text-align:center}.k{margin:0 0 6px;font-size:11px;letter-spacing:.04em;text-transform:uppercase;color:#0b6e86}
.body svg{width:180px;height:180px;display:block;margin:0 auto}.code{margin:6px 0 0;font:800 20px ui-monospace,Menlo,monospace;letter-spacing:.08em}
.brk{position:absolute;left:50%;top:50%;width:230px;height:230px;transform:translate(-50%,-56%) scale(1.25);opacity:0;animation:lock .5s ease-out 1.1s forwards}
.brk i{position:absolute;width:42px;height:42px;border:5px solid #ffd60a}
.brk i:nth-child(1){left:0;top:0;border-right:0;border-bottom:0;border-radius:12px 0 0 0}.brk i:nth-child(2){right:0;top:0;border-left:0;border-bottom:0;border-radius:0 12px 0 0}
.brk i:nth-child(3){left:0;bottom:0;border-right:0;border-top:0;border-radius:0 0 0 12px}.brk i:nth-child(4){right:0;bottom:0;border-left:0;border-top:0;border-radius:0 0 12px 0}
.top{position:absolute;left:0;right:0;top:0;height:92px;background:linear-gradient(#000c,#0000)}
.bot{position:absolute;left:0;right:0;bottom:0;height:150px;background:linear-gradient(#0000,#000c)}
.shut{position:absolute;left:50%;bottom:44px;width:68px;height:68px;margin-left:-34px;border-radius:50%;border:5px solid #fff;box-sizing:border-box}
.shut:after{content:'';position:absolute;inset:4px;border-radius:50%;background:#fff}
.mode{position:absolute;left:0;right:0;bottom:126px;text-align:center;color:#ffd60a;font-size:13px;font-weight:600;letter-spacing:.08em}
.chip{position:absolute;left:50%;top:50%;margin-top:150px;transform:translate(-50%,24px);opacity:0;display:flex;align-items:center;gap:8px;background:#ffd60a;color:#111;
 border-radius:999px;padding:10px 16px;font-size:15px;font-weight:700;white-space:nowrap;animation:chip .35s ease-out 1.6s forwards;cursor:pointer}
.chip b{font-weight:800}
@keyframes drift{from{transform:scale(1.1) translate(10px,8px)}to{transform:scale(1.0) translate(0,0)}}
@keyframes lock{to{opacity:1;transform:translate(-50%,-56%) scale(1)}}
@keyframes chip{to{opacity:1;transform:translate(-50%,0)}}
</style></head><body>
<div class="scene"><div class="dash"><div class="st"><div class="band">Tidepool Carts</div><div class="body"><p class="k">Scan for your rides</p><div id="qr"></div><p class="code">TIDE24</p></div></div></div></div>
<div class="brk"><i></i><i></i><i></i><i></i></div>
<div class="top"></div><div class="bot"></div><div class="mode">PHOTO</div><div class="shut"></div>
<a class="chip" id="chip" href="__URL__">&#x1F310; <b>golfcartmap.com</b></a>
</body></html>"""

def camscan(b, name, then_type=False):
    url = f"{BASE}/p/{SLUG}/go?code={CODE}"
    c = Clip(b, name, "phone", geolocation={"latitude": PB[0], "longitude": PB[1]}, permissions=["geolocation"], timezone_id="America/Los_Angeles")
    p = c.page(record=False)
    # Load qrkit from the local build so the QR is the real kit's QR for the demo link.
    p.goto(BASE + "/qrkit.js", wait_until="domcontentloaded")
    js = p.evaluate("() => document.body.innerText")
    p.set_content(CAM.replace("__URL__", url).replace("</body>", "<script>" + js + "</script><script>document.getElementById('qr').innerHTML = GCMQrKit.svg(GCMQrKit.modules(%r));</script></body>" % url))
    # set_content resets animations; restart them once the screencast is running
    p.evaluate("() => document.getAnimations().forEach(a => { a.pause(); a.currentTime = 0; })")
    p.add_init_script("") if False else None
    c.adopt(p)
    p.wait_for_timeout(400)
    c.mark(p, "s")
    p.evaluate("() => document.getAnimations().forEach(a => a.play())")
    p.wait_for_timeout(2300)
    p.click("#chip")
    p.wait_for_selector(".xcard", timeout=60000)
    p.add_style_tag(content=HIDE)
    p.wait_for_function("window.ready === true || !!document.querySelector('.leaflet-tile-loaded')", timeout=60000)
    p.wait_for_timeout(2600)
    drag(p, 260, 300, -80, 40, 60, 30); p.wait_for_timeout(1200)
    c.mark(p, "e")
    c.close()

def typecode(b):
    c = Clip(b, "typecode", "phone", geolocation={"latitude": PB[0], "longitude": PB[1]}, permissions=["geolocation"], timezone_id="America/Los_Angeles")
    c.ctx.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=%r;document.head.appendChild(s)})" % HIDE)
    p = c.page()
    p.goto(f"{BASE}/p/{SLUG}", wait_until="domcontentloaded")
    p.wait_for_selector("#codeIn"); p.wait_for_timeout(1500)
    c.mark(p, "s")
    p.wait_for_timeout(900)
    slow_type(p, "#codeIn", CODE, delay=170)
    p.wait_for_timeout(600)
    p.click("#unlockBtn")
    p.wait_for_selector(".xcard", timeout=60000)
    p.wait_for_timeout(3200)
    c.mark(p, "e")
    c.close()

def puses(b):
    c = Clip(b, "puses", "desk")
    p = portal_page(c)
    p.evaluate("""() => { const h = [...document.querySelectorAll('.card h2')].find(x => x.textContent.trim() === 'Renter access codes');
      h.closest('.card').scrollIntoView({block: 'start'}); window.scrollBy(0, -12); }""")
    p.wait_for_timeout(700)
    c.mark(p, "s")
    p.wait_for_timeout(1200)
    p.evaluate("""() => { const t = [...document.querySelectorAll('td.muted')].find(x => /uses \\d/.test(x.textContent));
      t.style.transition = 'background .4s, box-shadow .4s'; t.style.background = '#fff3b0'; t.style.boxShadow = '0 0 0 3px #ffd60a'; }""")
    p.wait_for_timeout(3200)
    c.mark(p, "e")
    print("USES CELL:", p.evaluate("() => [...document.querySelectorAll('td.muted')].map(x=>x.innerText).filter(x=>/uses/.test(x))"))
    c.close()

def stops(b):
    c = Clip(b, "stops", "phone", geolocation={"latitude": 32.7935, "longitude": -117.2440}, permissions=["geolocation"], timezone_id="America/Los_Angeles")
    c.ctx.add_init_script("document.addEventListener('DOMContentLoaded',()=>{const s=document.createElement('style');s.textContent=%r;document.head.appendChild(s)})" % HIDE)
    p = c.page()
    p.goto(f"{BASE}/p/{SLUG}/go?code={CODE}", wait_until="domcontentloaded")
    p.wait_for_selector(".ocard"); p.wait_for_timeout(1500)
    p.evaluate("document.querySelector('.ocard').scrollIntoView({block:'center'})"); p.wait_for_timeout(500)
    c.mark(p, "s")
    p.wait_for_timeout(1000)
    p.click(".ocard")
    p.wait_for_selector(".leaflet-popup [data-go-pin]"); p.wait_for_timeout(1800)
    p.click(".leaflet-popup [data-go-pin]")
    p.wait_for_selector("#goPane:not([hidden])")
    p.wait_for_function("() => /mi on legal|risky|legal/.test((document.getElementById('goNote')||{}).textContent||'')", timeout=30000)
    p.wait_for_timeout(3000)
    c.mark(p, "e")
    c.close()

def deskmap(b):
    c = Clip(b, "map", "desk", geolocation={"latitude": 32.7980, "longitude": -117.2466}, permissions=["geolocation"])
    pg = c.page()
    pg.goto(BASE + "/map?r=sd&lat=32.7990&lon=-117.2500&z=15", wait_until="domcontentloaded")
    pg.wait_for_function("window.ready === true", timeout=60000)
    pg.add_style_tag(content="#top,#sheet,#chips,#help,.leaflet-control-zoom,#about,[id*=locate],button{display:none !important}")
    pg.wait_for_timeout(4000)
    c.mark(pg, "s")
    x, y = 500, 300
    pg.mouse.move(x, y); pg.mouse.down()
    for i in range(120):
        pg.mouse.move(x - i * 2.2, y + i * 0.6); pg.wait_for_timeout(40)
    pg.mouse.up(); pg.wait_for_timeout(1500)
    pg.mouse.move(520, 280); pg.mouse.wheel(0, -120); pg.wait_for_timeout(3000)
    c.mark(pg, "e")
    c.close()

if __name__ == "__main__":
    want = sys.argv[1:] or ["pkit", "camscan", "typecode", "puses", "stops", "map"]
    with pds.PartnerDev(SEED) as dev:
        use_local(dev.url)
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            for w in want:
                t = time.time()
                if w == "pkit": pkit(b)
                elif w == "camscan": camscan(b, "camscan")
                elif w == "typecode": typecode(b)
                elif w == "puses": puses(b)
                elif w == "stops": stops(b)
                elif w == "map": deskmap(b)
                print("captured", w, round(time.time() - t, 1), flush=True)
            b.close()
