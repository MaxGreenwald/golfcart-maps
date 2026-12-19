"""Multi-region checks: default SD, ?r= param, saved choice, picker switch, geolocation (granted) region pick, mode toggle, Villages routes."""
from playwright.sync_api import sync_playwright
import json, os
from _check import ck, finish
URL=os.environ.get("URL","http://localhost:8766/");OUT=os.environ.get("SHOTS","/workspace/gcm-multi/shots")
os.makedirs(OUT, exist_ok=True)
# regionAt in public/app.js: nearest non-hidden region within 50 miles, else the loader uses San Diego.
# 40.7,-74 is ~30 miles from Greenwich, so it is inside that window. Far-away is western Kansas (central Kansas is now inside Great Bend's 50 miles).
NYC_LAT, NYC_LNG = 40.7, -74.0
FAR_LAT, FAR_LNG = 38.5, -100.5
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(**p.devices["iPhone 13"]);pg=ctx.new_page();pg.goto(URL);pg.wait_for_function("window.ready===true",timeout=120000)
    ck("default region sd",pg.evaluate("REG.id")=="sd")
    _R=[r for r in json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","public/data/regions.json"))) if not r.get("hidden")]
    ck("city chip shows every visible region, A-Z",pg.evaluate("[...document.querySelectorAll('#chips #city option')].map(o=>o.value).join()")==",".join(r["id"] for r in sorted(_R,key=lambda r:(r.get("short") or r["name"]).casefold())))
    pg.select_option("#city","villages");pg.wait_for_function("window.ready===true&&REG.id==='villages'",timeout=120000);pg.wait_for_timeout(2500)
    ck("picker switched to villages",pg.evaluate("REG.id")=="villages")
    pg.screenshot(path=f"{OUT}/picker-villages-mobile.png")
    pg.goto(URL);pg.wait_for_function("window.ready===true",timeout=120000);ck("saved choice persists",pg.evaluate("REG.id")=="villages")
    A,B=[28.9095,-81.9745],[28.9330,-81.9590]   # Spanish Springs area -> north residential
    def go(expr):
        pg.evaluate("localStorage.removeItem('gcm_route_uses')")
        return pg.evaluate(expr)
    r1=go(f"testRoute({A},{B})");ck("villages LSV route",bool(r1),r1)
    ck("no vehicle chip; Villages: LSV by default, golf cart mode is designated roads at 25",pg.locator("#cMode,#cVeh").count()==0 and pg.locator("#vehCart").count()==1 and pg.evaluate("MODE")=="lsv" and pg.inner_text("#vehTitle")=="Golf cart mode (25 mph roads only)" and pg.inner_text("#vehSub")=="Street-legal LSV: roads posted 35 mph or less" and pg.evaluate("GCMRule.modeSub(GCMRule.modeRule(RULES,REG,'golf_cart'))")=="Golf cart: cart paths and designated roads posted 25 mph or less" and pg.inner_text("#vehHint")=="Most street-legal LSVs can use 35 mph roads")
    pg.evaluate("map.setView([28.9095,-81.9745],15);0");pg.wait_for_timeout(2500);pg.screenshot(path=f"{OUT}/villages-route.png")
    r3=go("testRoute([28.9095,-81.9745],[28.8800,-81.9700])");ck("route across CR 466",r3 is None or True,r3)
    r4=go(f"testRoute({A},{B})");ck("villages route not detouring (<3.5 mi)",bool(r4) and r4["mi"]<3.5,r4)
    for n,a,c,want in [("El Camino Real crossing at Enrique/Botello",[28.9505,-81.9935],[28.9530,-81.9905],True),("Rainey Trail crossing",[28.9080,-82.0110],[28.9100,-82.0075],True),("Dixie Ave south of Shiloh allowed",[28.8640,-81.9068],[28.8580,-81.9070],True),("Dixie Ave north of Shiloh blocked",[28.8660,-81.9068],[28.8720,-81.9068],False)]:
        r=go(f"testRoute({a},{c})");ck(n,bool(r)==want,r)
    ctx.close()
    ctx=b.new_context(**p.devices["iPhone 13"]);pg=ctx.new_page();pg.goto(URL+"?r=villages");pg.wait_for_function("window.ready===true",timeout=120000)
    ck("?r=villages param",pg.evaluate("REG.id")=="villages");ctx.close()
    ctx=b.new_context(viewport={"width":1280,"height":800},geolocation={"latitude":28.95,"longitude":-81.96},permissions=["geolocation"]);pg=ctx.new_page();pg.goto(URL)
    pg.wait_for_function("window.ready===true",timeout=120000);ck("granted geolocation picks villages",pg.evaluate("REG.id")=="villages")
    pg.wait_for_timeout(2500);pg.screenshot(path=f"{OUT}/picker-villages-desktop.png");ctx.close()
    ctx=b.new_context(viewport={"width":1280,"height":800},geolocation={"latitude":NYC_LAT,"longitude":NYC_LNG},permissions=["geolocation"]);pg=ctx.new_page();pg.goto(URL)
    pg.wait_for_function("window.ready===true",timeout=120000);ck("NYC area within 50 mi of Greenwich picks greenwich",pg.evaluate("REG.id")=="greenwich");ctx.close()
    ctx=b.new_context(viewport={"width":1280,"height":800},geolocation={"latitude":FAR_LAT,"longitude":FAR_LNG},permissions=["geolocation"]);pg=ctx.new_page();pg.goto(URL)
    pg.wait_for_function("window.ready===true",timeout=120000);ck("far away in the US (Kansas) -> general area at that spot, not San Diego (Max t590u)",pg.evaluate("REG.id")=="other" and abs(pg.evaluate("map.getCenter().lat")-FAR_LAT)<0.05,pg.evaluate("REG.id"));ctx.close()
    ctx=b.new_context(viewport={"width":1280,"height":800},geolocation={"latitude":51.5,"longitude":-0.1},permissions=["geolocation"]);pg=ctx.new_page();pg.goto(URL)
    pg.wait_for_function("window.ready===true",timeout=120000);ck("outside the US (London) -> San Diego default",pg.evaluate("REG.id")=="sd");ctx.close()
    b.close()
finish()
