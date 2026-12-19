"""WebKit (Safari engine) layout test for the region chip, with iOS-style <select> padding injected.
Why: on iPhone, WebKit adds its own inner padding to native <select> controls, which truncated the region
name with "..." (build 8, Oct 17). Desktop/Linux engines don't add it, so we simulate it here.
Asserts for every visible region at 375/390/430 px: no chip text overflows (scrollWidth > clientWidth,
or a <select> showing its text narrower than the text), chips don't overlap or run off-screen.
The chip label is regions.json "short" (fitCity). Each viewport loads the map once, then every region
label is applied in that page. Reloading the map and waiting for road tiles on every region made this
scale with the town list. Every region is still checked at every viewport; a missing option or a label
that does not match the region's short name fails.
Env: CHIP_WORKERS sets the number of parallel WebKit browsers (default: one per viewport, capped at 3).
Run: URL=http://localhost:8765/ python3 scripts/test_chip_overflow.py   (exit 1 on failure)"""
import json, os
import multiprocessing
from concurrent.futures import ProcessPoolExecutor
from playwright.sync_api import sync_playwright
from _check import ck, finish
U = os.environ.get("URL", "http://localhost:8765/").rstrip("/")
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
REGS = [(r["id"], r.get("short") or r["name"]) for r in json.load(open(os.path.join(ROOT, "public/data/regions.json"))) if not r.get("hidden")]
IOS_SELECT = "select{padding-left:10px!important;padding-right:24px!important}"   # ~ what iOS WebKit adds around menulist text
UA = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
VIEWPORTS = ((375, 667), (390, 844), (430, 932))
JS = """()=>{const C=document.querySelector('#chips');const els=[...C.querySelectorAll('*')].filter(e=>e.offsetParent&&e.tagName!=='OPTION');const bad=[];
for(const e of els){const cs=getComputedStyle(e);if(cs.opacity==='0')continue;
 if(e.tagName==='SELECT'){const cx=document.createElement('canvas').getContext('2d');cx.font=cs.font;const t=e.selectedOptions[0]?e.selectedOptions[0].text:'';
  const need=cx.measureText(t).width+parseFloat(cs.paddingLeft)+parseFloat(cs.paddingRight);if(need>e.clientWidth+0.5)bad.push('select text "'+t+'" needs '+Math.round(need)+'px, has '+e.clientWidth)}
 else if(e.children.length===0&&e.textContent.trim()&&e.scrollWidth>e.clientWidth+0.5&&cs.display!=='inline')bad.push('"'+e.textContent.trim()+'" scrollWidth '+e.scrollWidth+' > '+e.clientWidth);
 if(cs.textOverflow==='ellipsis'&&e.scrollWidth>e.clientWidth+0.5)bad.push('ellipsis on '+(e.id||e.className))}
const ch=[...C.children].filter(e=>e.offsetParent),R=ch.map(e=>e.getBoundingClientRect());
for(let i=0;i<R.length;i++){if(R[i].right>innerWidth-2)bad.push((ch[i].id||ch[i].className)+' off-screen');for(let j=i+1;j<R.length;j++){const a=R[i],b=R[j];if(a.left<b.right-1&&b.left<a.right-1&&a.top<b.bottom-1&&b.top<a.bottom-1)bad.push('overlap '+(ch[i].id||ch[i].className)+' / '+(ch[j].id||ch[j].className))}}
const lbl=document.querySelector('#cityLbl'),sel=document.querySelector('#city');const shown=lbl?lbl.textContent:(sel.selectedOptions[0]||{}).text;
return {bad,shown}}"""
SHOW = """([rid, short])=>{const s=document.querySelector('#city');if(!s||![...s.options].some(o=>o.value===rid))return {ok:false,why:'missing option '+rid};
s.value=rid;if(typeof fitCity==='function')fitCity();else{const lbl=document.querySelector('#cityLbl');if(lbl)lbl.textContent=short}
return {ok:true,shown:(document.querySelector('#cityLbl')||{}).textContent||''}}"""


def open_viewport(browser, w, h, first_rid):
    ctx = browser.new_context(viewport={"width": w, "height": h}, device_scale_factor=2, is_mobile=True, has_touch=True, user_agent=UA)
    pg = ctx.new_page()
    pg.goto(f"{U}/?r={first_rid}")
    pg.wait_for_function("window.ready===true&&window.REG", timeout=90000)
    pg.add_style_tag(content=IOS_SELECT)
    pg.evaluate("document.fonts.ready.then(()=>1)")
    pg.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    return ctx, pg


def check_label(pg, rid, short):
    shown = pg.evaluate(SHOW, [rid, short])
    if not shown.get("ok"):
        return False, shown.get("why") or "label not applied"
    pg.evaluate("()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))")
    r = pg.evaluate(JS)
    label_ok = r["shown"] == short
    detail = f"{r['shown']!r} {'; '.join(r['bad'])}".strip()
    if not label_ok:
        detail = f"label {r['shown']!r} != {short!r} {detail}".strip()
    return label_ok and not r["bad"], detail


def run_viewport(job):
    """One WebKit browser and one page for a single viewport. Returns {(w, rid): (ok, detail)}."""
    w, h = job
    out = {}
    first = REGS[0][0]
    with sync_playwright() as p:
        b = p.webkit.launch()
        ctx = pg = None
        try:
            ctx, pg = open_viewport(b, w, h, first)
            for rid, short in REGS:
                try:
                    out[(w, rid)] = check_label(pg, rid, short)
                except Exception as e:
                    out[(w, rid)] = (False, f"error {type(e).__name__}: {str(e).splitlines()[0] if str(e) else ''}")
                    try:
                        if ctx:
                            ctx.close()
                    except Exception:
                        pass
                    ctx, pg = open_viewport(b, w, h, first)
        finally:
            b.close()
    return out

# Module level on purpose: scripts/check_test_exit.py requires finish() to run unconditionally at module level.
# Workers are forked, so they inherit this module instead of re-running it.
workers = int(os.environ.get("CHIP_WORKERS") or min(3, os.cpu_count() or 1, len(VIEWPORTS)))
workers = max(1, min(workers, len(VIEWPORTS)))
results = {}
if workers == 1:
    for vp in VIEWPORTS:
        results.update(run_viewport(vp))
else:
    with ProcessPoolExecutor(max_workers=workers, mp_context=multiprocessing.get_context("fork")) as ex:
        for part in ex.map(run_viewport, VIEWPORTS):
            results.update(part)
for w, h in VIEWPORTS:
    for rid, short in REGS:
        ok, detail = results.get((w, rid), (False, "not checked"))
        ck(f"{w} {rid}", ok, detail)
finish()
