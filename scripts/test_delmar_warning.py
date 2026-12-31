"""Del Mar speed ordinance (in force Nov 19 2026). The time-boxed "posted 40-45 mph until Nov 19" warning expired with it and must
never come back. #123 built the 3 stretches it covered at the old posted 40/45/40 (not LSV-legal). Max switched that back on Dec 9 2026
(t687u, "switch it back"): they are shown at the ordinance limit again (30 / 30 / 35, LSV-legal, exactly as before #123), with a dashed
orange caution line and a popup / route-step note: "Del Mar lowered this stretch to N mph on Nov 19, 2026. The new signs are pending, so
the old M mph signs may still be up. Check posted signs." Checked on several device dates."""
from playwright.sync_api import sync_playwright
import os
from _check import ck, fail, finish
URL = os.environ.get("URL", "http://localhost:8765/")
A, B = [32.9595, -117.2655], [32.9918, -117.2717]   # Del Mar Plaza -> Fletcher Cove, uses Camino del Mar over the bridge
C = [32.9620, -117.2668]                              # Plaza -> Camino del Mar to the south: legal control route, no caution
POP = """(async(name,lat)=>{await ensure(32.95,-117.28,32.99,-117.25);const s=D.segs.find(x=>x&&D.names[x[0]]===name&&Math.abs(x[7][0][1]-lat)<0.004&&x[3]==='v');if(!s)return 'NO SEG';const q=s[7][0];
 map.setView([q[1],q[0]],17);await new Promise(r=>setTimeout(r,1200));let pl=null;layer.eachLayer(g=>{(g.eachLayer?g:{eachLayer:f=>f(g)}).eachLayer(l=>{const A=l.getLatLngs&&l.getLatLngs(),ll=A&&A[0],lz=A&&A[A.length-1],z=s[7][s[7].length-1];if(ll&&Math.abs(ll.lat-q[1])<1e-6&&Math.abs(ll.lng-q[0])<1e-6&&Math.abs(lz.lat-z[1])<1e-6&&Math.abs(lz.lng-z[0])<1e-6)pl=l})});
 if(!pl)return 'NO LINE';pl.fire('click',{latlng:L.latLng(q[1],q[0])});await new Promise(r=>setTimeout(r,200));return {txt:(document.querySelector('.leaflet-popup-content')||{}).innerText||'',dash:pl.options.dashArray||'',color:pl.options.color,mph:s[2],cls:cls(s)}})"""
# label fragment -> (popup road name, start lat, ordinance mph shown, old posted mph)
STRETCHES = {"Camino del Mar (Via de la Valle - San Dieguito Bridge": ("Camino del Mar", 32.978, 30, 40),
             "Jimmy Durante Blvd (Fairgrounds Gate 2 - San Dieguito Dr": ("Jimmy Durante Boulevard", 32.972, 30, 45),
             "Via de la Valle (Camino del Mar - Jimmy Durante Blvd": ("Via de la Valle", 32.98, 35, 40)}
NOTE = "Del Mar lowered this stretch to {o} mph on Nov 19, 2026. The new signs are pending, so the old {p} mph signs may still be up. Check posted signs."
COV = """(async(frags)=>{await ensure(32.94,-117.29,33.0,-117.24);const out={};for(const f of frags)out[f]={n:0,adv:0,mph:{},cls:{}};let advOther=0;
 for(const s of D.segs){if(!s)continue;const lab=JSON.stringify(D.sources[s[8]]||''),a=advOf(s),f=frags.find(f=>lab.includes(f));
  if(f){const o=out[f];o.n++;if(a&&a.text)o.adv++,o.txt=a.text;o.mph[s[2]]=(o.mph[s[2]]||0)+1;o.cls[cls(s)]=(o.cls[cls(s)]||0)+1}
  else if(a&&/Del Mar lowered this stretch/.test(a.text||''))advOther++}
 return {out,advOther}})"""
OLD = ("drops to", "posted 40\u201345 mph until", "Posted 40 mph today", "Posted 45 mph today", "until Nov 19, 2026",
       "too fast for LSVs", "posted 40 until new signs", "posted 45 until new signs")
def run(today):
    with sync_playwright() as p:
        b = p.chromium.launch(); pg = b.new_page(viewport={"width": 1200, "height": 900})
        pg.add_init_script("window.NO_TRACK=1;" + (f"window.GCM_TODAY='{today}'" if today else ""))
        pg.on("pageerror", lambda e: fail("js " + str(e)))
        pg.goto(URL); pg.wait_for_function("window.ready===true", timeout=120000); pg.wait_for_timeout(800)
        cov = pg.evaluate(COV, list(STRETCHES))
        pops = {f: pg.evaluate(POP + f"('{n}',{lat})") for f, (n, lat, _, _) in STRETCHES.items()}
        other = pg.evaluate(POP + "('Camino del Mar',32.962)")   # Coast Blvd - Plaza stretch: 30, LSV-legal, no note
        pg.evaluate("map.closePopup();0"); c = pg.evaluate(f"testRoute({A},{C}).then(r=>r&&r.mi)"); pg.wait_for_timeout(300)
        ctrl = (c, pg.inner_text("#steps"), pg.inner_text("#sub"))
        pg.evaluate("map.closePopup();0"); r = pg.evaluate(f"testRoute({A},{B}).then(r=>r&&r.mi)"); pg.wait_for_timeout(500)
        route = (r, pg.inner_text("#steps"), pg.inner_text("#sub"))
        b.close()
        return cov, pops, other, ctrl, route
for today in ("2026-10-18", "2026-11-19", "2027-06-01", None):
    tag = today or "device date"
    cov, pops, other, ctrl, route = run(today)
    for f, (n, lat, ordm, posted) in STRETCHES.items():
        o, note = cov["out"][f], NOTE.format(o=ordm, p=posted)
        ck(f"{tag}: {n} every segment at the ordinance {ordm} mph (pre-#123)", o["n"] > 0 and o["mph"] == {str(ordm): o["n"]}, repr(o)[:240])
        ck(f"{tag}: {n} LSV-legal on every segment (class 0)", o["cls"] == {"0": o["n"]}, repr(o["cls"]))
        ck(f"{tag}: {n} every segment carries the caution note", o["adv"] == o["n"] and o.get("txt") == note, repr(o)[:300])
        v = pops[f]; ok = isinstance(v, dict)
        ck(f"{tag}: {n} popup shows the caution note and OK for LSVs", ok and note in v["txt"] and "OK for" in v["txt"] and "Avoid" not in v["txt"] and f"{ordm} mph" in v["txt"], repr(v)[:300])
        ck(f"{tag}: {n} popup has no expired warning or #123 block note", ok and not any(x in v["txt"] for x in OLD), repr(v)[:200])
        ck(f"{tag}: {n} dashed orange caution line", ok and v["dash"] == "8 6" and v["color"] == "#f08c00" and v["cls"] == 0, repr(v)[-120:])
    ck(f"{tag}: Del Mar caution note only on the 3 stretches", cov["advOther"] == 0, repr(cov["advOther"]))
    ck(f"{tag}: Coast Blvd - Plaza stretch legal, no note", isinstance(other, dict) and other["cls"] == 0 and "Del Mar lowered" not in other["txt"], repr(other)[:160])
    r, steps, sub = route
    ck(f"{tag}: legal route Plaza -> Fletcher Cove exists across the stretch", bool(r), repr(r))
    ck(f"{tag}: route step shows the caution note", "Del Mar lowered this stretch" in steps and "new signs are pending" in steps, steps[:400])
    ck(f"{tag}: route summary flags the caution", "posted signs may not match our data" in sub, sub)
    ck(f"{tag}: route has no expired warning or #123 block note", not any(x in steps or x in sub for x in OLD), (steps + sub)[:300])
    c, steps, sub = ctrl
    ck(f"{tag}: control route in the Village still works, no Del Mar caution", bool(c) and "Del Mar lowered" not in steps, repr((c, steps[:120])))
finish()
