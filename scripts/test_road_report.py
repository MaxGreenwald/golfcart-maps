"""Road reports in the browser (the "Report this road" form, the dead-end prompt, and the failed-search event).
Nothing leaves the machine: /api/road-report is answered by a Playwright route and analytics goes to a local sink.
Checks: the road popup opens a form with four issue choices; Send posts to /api/road-report with segment id, region, lat/lng,
issue, note and contact (and no email draft); success, rate-limit and failure messages; the email draft only on failure and only
to max@golfcartmap.com; the honeypot is empty and hidden; a search with no legal route shows "Is there a road we have wrong?",
which opens the same form prefilled with start, end and region; the checkbox can leave the exact points out; the
route_failed event carries the region and start/end rounded to 0.01 degree and nothing finer."""
from playwright.sync_api import sync_playwright
import json, os, re, sys
from _check import ck, fail, finish
URL = os.environ.get("URL", "http://localhost:8765/map/")
SHOTS = os.environ.get("SHOTS") or ""
SINK = "window.GCM_TRACK_SINK=()=>{};window.NO_MAILTO=true;try{Object.defineProperty(navigator,'webdriver',{configurable:true,get:()=>false})}catch(e){}"
A, B = (32.9595, -117.2655), (32.7157, -117.1611)           # Del Mar Plaza -> downtown San Diego: no legal LSV route
shot = lambda pg, n: SHOTS and pg.screenshot(path=os.path.join(SHOTS, f"road-report-{n}.png"))
with sync_playwright() as p:
    launch = {}
    if os.environ.get("CHROME"):
        launch["executable_path"] = os.environ["CHROME"]; launch["args"] = ["--no-sandbox", "--disable-dev-shm-usage"]
    b = p.chromium.launch(**launch)
    c = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block")
    posts = []; mode = {"status": 202}
    def handler(route):
        req = route.request
        if req.method == "POST":
            posts.append(json.loads(req.post_data)); route.fulfill(status=mode["status"], content_type="application/json", body=json.dumps({"ok": mode["status"] == 202}))
        else: route.fulfill(status=405, body="POST only")
    c.route("**/api/road-report", handler)
    pg = c.new_page(); pg.add_init_script(SINK); pg.on("pageerror", lambda e: fail("js " + str(e)))
    pg.goto(URL); pg.wait_for_function("window.ready===true", timeout=120000); pg.wait_for_timeout(500)
    # ---- 1. report a road from a road popup
    pg.evaluate("window._rseg={road:'Camino del Mar',hw:'primary',seg:'sd:41-97',sp:'30 mph',src:'OSM tag',status:'OK for LSV',ll:L.latLng(32.97,-117.27)};reportRoad();0")
    ck("form is open", pg.is_visible("#rpt"))
    opts = pg.eval_on_selector_all("#rpIssue option", "o=>o.map(x=>x.value)")
    ck("four issue choices: closed, open, wrong speed, other", opts == ["block", "allow", "wrong_speed", "other"], opts)
    ck("honeypot field is empty and not on screen", pg.evaluate("(()=>{const e=document.getElementById('rpHp'),r=e.getBoundingClientRect();return e.value===''&&(r.right<0||r.width<=1)})()"))
    ck("dead-end points row hidden for a normal road", not pg.is_visible("#rpPtsRow"))
    shot(pg, "form")
    pg.select_option("#rpIssue", "allow"); pg.fill("#rpNotes", "Signed 25 mph, golf carts allowed by the city"); pg.fill("#rpContact", "driver@example.com")
    pg.click("#rpSend"); pg.wait_for_function("document.getElementById('rpMsg').textContent.includes('Thanks')", timeout=15000)
    ck("one post to /api/road-report", len(posts) == 1, posts)
    r = posts[0] if posts else {}
    ck("post has issue, region, lat/lng, segment id and the road", r.get("issue") == "allow" and r.get("region") == "sd" and r.get("seg") == "sd:41-97" and r.get("lat") == 32.97 and r.get("lon") == -117.27 and r.get("road") == "Camino del Mar" and r.get("kind") == "road", r)
    ck("post has note and contact", r.get("notes", "").startswith("Signed 25 mph") and r.get("contact") == "driver@example.com", r)
    ck("post has no start/end and an empty honeypot", "from" not in r and "to" not in r and r.get("hp") == "", r)
    ck("form was open at least 1.5 s before sending (bot guard)", r.get("ft", 0) >= 1500, r.get("ft"))
    ck("thank-you shown, no email draft", pg.is_visible("#rpMsg") and not pg.is_visible("#rpSend") and pg.evaluate("document.getElementById('rpCancel').textContent")== "Close")
    shot(pg, "sent")
    pg.click("#rpCancel")
    # ---- 2. rate limited and failed posts
    mode["status"] = 429
    pg.evaluate("reportRoad({road:'X',ll:L.latLng(32.97,-117.27)});0"); pg.click("#rpSend"); pg.wait_for_function("document.getElementById('rpMsg').textContent.includes('few reports')", timeout=15000)
    ck("rate limit: friendly message, can try again later", pg.is_enabled("#rpSend"))
    mode["status"] = 502
    pg.click("#rpSend"); pg.wait_for_function("document.getElementById('rpMsg').textContent.includes('email app')", timeout=15000)
    lr = pg.evaluate("window.lastReport&&window.lastReport.url")
    ck("failed post falls back to an email draft to max@golfcartmap.com only", bool(lr) and lr.startswith("mailto:max@golfcartmap.com?") and "assistant" not in lr, lr)
    pg.click("#rpCancel")
    # ---- 3. dead end: no legal route
    mode["status"] = 202; n0 = len(posts)
    pg.evaluate("window.__gcmSent=[];0")
    pg.evaluate(f"testRoute([{A[0]},{A[1]}],[{B[0]},{B[1]}]).then(r=>r&&r.mi)"); pg.wait_for_timeout(800)
    ck("no legal route is shown", "No legal route" in pg.inner_text("#title"))
    ck("dead-end prompt is one tap: 'Is there a road we have wrong?'", pg.locator("#deadRpt").count() == 1 and "Is there a road we have wrong?" in pg.inner_text("#deadRpt"))
    shot(pg, "dead-end")
    fe = [x for x in pg.evaluate("window.__gcmSent") if x["e"] == "route_failed"]
    ck("route_failed event: town, rounded start/end, reason", len(fe) == 1 and fe[0]["t"] == "sd" and fe[0]["p"].get("from") == "32.96,-117.27" and fe[0]["p"].get("to") == "32.72,-117.16" and fe[0]["p"].get("reason") == "no_legal_route" and fe[0]["p"].get("mode") == "lsv" and fe[0]["p"].get("risky") is False, fe)
    ck("route_failed has nothing finer than 0.01 degree", not re.search(r"32\.9595|117\.2655|32\.7157|117\.1611", json.dumps(fe)))
    pg.locator("#deadRpt").click()
    ck("prompt opens the report form", pg.is_visible("#rpt") and pg.is_visible("#rpPtsRow"))
    ck("search points checkbox is on", pg.is_checked("#rpPts"))
    shot(pg, "dead-end-form")
    pg.fill("#rpNotes", "Coast Hwy should connect these"); pg.click("#rpSend"); pg.wait_for_function("document.getElementById('rpMsg').textContent.includes('Thanks')", timeout=15000)
    d = posts[-1] if len(posts) > n0 else {}
    ck("dead-end post: kind, region, issue open, start and end (4 decimals)", d.get("kind") == "dead_end" and d.get("region") == "sd" and d.get("issue") == "allow" and d.get("from") == {"lat": A[0], "lon": A[1]} and d.get("to") == {"lat": B[0], "lon": B[1]}, d)
    pg.click("#rpCancel")
    pg.locator("#deadRpt").click(); pg.uncheck("#rpPts"); pg.click("#rpSend"); pg.wait_for_function("document.getElementById('rpMsg').textContent.includes('Thanks')", timeout=15000)
    d2 = posts[-1]
    ck("unchecked: no exact start/end, position coarse (2 decimals)", d2.get("kind") == "dead_end" and "from" not in d2 and "to" not in d2 and d2["lat"] == round(d2["lat"], 2) and d2["lon"] == round(d2["lon"], 2), d2)
    pg.click("#rpCancel")
    # ---- 4. opted-out visitors send no analytics event, but can still report
    c2 = b.new_context(viewport={"width": 390, "height": 844}, service_workers="block"); c2.route("**/api/road-report", handler)
    pg2 = c2.new_page(); pg2.add_init_script(SINK + "Object.defineProperty(navigator,'globalPrivacyControl',{get:()=>true});")
    pg2.goto(URL); pg2.wait_for_function("window.ready===true", timeout=120000)
    pg2.evaluate(f"testRoute([{A[0]},{A[1]}],[{B[0]},{B[1]}]).then(r=>r&&r.mi)"); pg2.wait_for_timeout(800)
    ck("Global Privacy Control: no route_failed event", not any(x["e"] == "route_failed" for x in pg2.evaluate("window.__gcmSent||[]")))
    ck("Global Privacy Control: dead-end prompt still shown", pg2.locator("#deadRpt").count() == 1)
    c2.close(); c.close(); b.close()
finish()
