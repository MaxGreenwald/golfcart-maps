import json, os
from playwright.sync_api import sync_playwright
from _check import ck, finish
U=os.environ.get('URL','http://localhost:8765/').rstrip('/');S=os.environ.get('SHOTS','/workspace/gcm-cityurls/shots/')
# Desktop side panel: every visible chip is fully inside #chips. A chip that crosses
# the row's right edge is the cut-off chip under the search card.
CLIP="""()=>{const C=document.querySelector('#chips');const box=C.getBoundingClientRect();
const ch=[...C.children].filter(e=>e.offsetParent);const R=ch.map(e=>e.getBoundingClientRect());const bad=[];
for(let i=0;i<ch.length;i++){const e=ch[i],r=R[i];
 const name=(e.querySelector('#cityLbl')?e.querySelector('#cityLbl').textContent:(e.innerText||'').split('\\n')[0]).trim().slice(0,42);
 if(r.right>box.right+1)bad.push(name+' past right '+Math.round(r.right-box.right));
 if(r.left<box.left-1)bad.push(name+' past left');
 if(r.top<box.top-1||r.bottom>box.bottom+1)bad.push(name+' outside the row vertically');
 if(e.scrollWidth>e.clientWidth+1)bad.push(name+' text '+e.scrollWidth+'>'+e.clientWidth);
 for(let j=i+1;j<ch.length;j++){const b=R[j];if(r.left<b.right-1&&b.left<r.right-1&&r.top<b.bottom-1&&b.top<r.bottom-1)bad.push('overlap '+name)}}
const lbl=document.querySelector('#cityLbl');if(lbl&&lbl.scrollWidth>lbl.clientWidth+1)bad.push('city label clipped '+lbl.textContent);
if(!document.querySelector('#useme')||!document.querySelector('#useme').offsetParent)bad.push('Start from me hidden');
return {bad,n:ch.length,rows:new Set(R.map(x=>Math.round(x.top))).size,box:Math.round(box.width)}}"""
PLACES={"home":{"name":"Crystal Pier","lat":32.7963,"lon":-117.2571},"beach":{"name":"Tourmaline Surf Park","lat":32.8052,"lon":-117.262},"fav1":{"name":"A very long favorite place name that should not be sliced","lat":32.8,"lon":-117.25}}
def show_start(pg):
    pg.click('#q');pg.wait_for_timeout(250)
def load(pg, slug, rid):
    pg.goto(U+('/?r='+rid if 'localhost' in U or '127.0.0.1' in U else '/map/'+slug))
    pg.wait_for_function('window.ready===true&&window.REG',timeout=90000)
    pg.evaluate('document.fonts.ready');pg.wait_for_timeout(200)
with sync_playwright() as p:
  b=p.chromium.launch()
  for w,h in [(390,844),(375,667)]:
    c=b.new_context(viewport={'width':w,'height':h},device_scale_factor=2,has_touch=True,is_mobile=True)
    for slug,id in [('sandiego','sd'),('coachella','coachella'),('charleston','chs')]:
      pg=c.new_page();pg.goto(U+('/?r='+id if 'localhost' in U else '/map/'+slug));pg.wait_for_function('window.ready===true&&window.REG',timeout=60000);pg.wait_for_timeout(1500)
      r=pg.evaluate("""()=>{const ch=[...document.querySelectorAll('#chips>*')].filter(e=>e.offsetParent);const R=ch.map(e=>e.getBoundingClientRect());return {right:Math.max(...R.map(x=>x.right)),rows:new Set(R.map(x=>Math.round(x.top))).size,vw:innerWidth,city:document.querySelector('#city').getBoundingClientRect().width,txt:document.querySelector('#city').selectedOptions[0].text,ids:ch.map(e=>e.id||e.className)}}""")
      good=r['right']<=r['vw']-8 and r['rows']==1
      ck(f"{w}x{h} {slug}", good, r)
      if id!='charleston':pg.screenshot(path=S+f'chips_{w}_{slug}.png')
      pg.close()
    c.close()
  for w,h in [(1280,800),(1440,900)]:
    c=b.new_context(viewport={'width':w,'height':h})
    for slug,rid in [('sandiego','sd'),('frankford','frankford')]:
      pg=c.new_page();load(pg,slug,rid);show_start(pg)
      r=pg.evaluate(CLIP)
      ck(f"{w}x{h} {slug} chips inside", not r['bad'] and r['n']>=4, r)
      pg.close()
    pg=c.new_page()
    pg.add_init_script("localStorage.setItem('gcm-places', %s)"%json.dumps(json.dumps(PLACES)))
    load(pg,'sandiego','sd');show_start(pg)
    r=pg.evaluate(CLIP)
    ck(f"{w}x{h} saved chips inside", not r['bad'] and r['n']>=6, r)
    pg.close();c.close()
  b.close()
finish()
