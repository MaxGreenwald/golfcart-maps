try{localStorage.removeItem('gcm-mode')}catch(_){}
// ---- usage analytics (public/track.js): town level only, never coordinates or free text ----
const track=(e,p,o)=>{try{window.GCMTrack&&window.GCMTrack.track(e,p,o)}catch(_){}};
let _rtKey=null,_rtAt=0,_doneKey=null,_wasFar=null; // route_completed = live location reaches the destination after being 150+ m away
let _startedFor=null,_engArmed=false,_engFired=false,_engOrigin=null; // one Start, one 25 ft engage, per guided trip
function gcmBeginNav(lat,lng,opts){const k=_rtKey||'*';const fresh=_startedFor!==k;if(fresh){_doneKey=null;_engFired=false;_engOrigin=Number.isFinite(lat)&&Number.isFinite(lng)?[lat,lng]:null;_startedFor=k;_engArmed=true;track('route_started',{},opts||window._trackOpts);return true}if(Number.isFinite(lat)&&Number.isFinite(lng)&&!_engOrigin)_engOrigin=[lat,lng];_engArmed=true;return false}
function gcmEndNav(){_startedFor=null;_engArmed=false;_engFired=false;_engOrigin=null}
function gcmEngageArmed(){return _engArmed&&!_engFired}
function gcmNoteEngage(lat,lng,opts){if(!_engArmed||_engFired||!Number.isFinite(lat)||!Number.isFinite(lng))return false;if(!_engOrigin){_engOrigin=[lat,lng];return false}if(!window.GCMNav||!GCMNav.pastEngage(_engOrigin,[lat,lng]))return false;_engFired=true;const cp=window.GCMCarPlay&&GCMCarPlay.guiding&&GCMCarPlay.guiding();track('route_engaged',{},cp?{platform:'carplay'}: (opts||window._trackOpts));return true}
function gcmRouteCounted(){return !!(_rtKey&&_doneKey===_rtKey)}
function gcmRouteCount(){if(_rtKey)_doneKey=_rtKey}
function gcmNoteArrival(){if(_rtKey&&_doneKey===_rtKey)return false;if(_rtKey)_doneKey=_rtKey;const mi=window.lastRoute&&window.lastRoute.mi;track('route_completed',mi!=null&&isFinite(+mi)?{mi:Math.round(+mi*2)/2}:{},window._trackOpts);return true}
window.gcmBeginNav=gcmBeginNav;window.gcmEndNav=gcmEndNav;window.gcmEngageArmed=gcmEngageArmed;window.gcmNoteEngage=gcmNoteEngage;window.gcmRouteCounted=gcmRouteCounted;window.gcmRouteCount=gcmRouteCount;window.gcmNoteArrival=gcmNoteArrival;
function trackMode(){return MODE==='golf_cart'?'cart':'lsv'}
function trackRoute(ok,mi,reason){const k=(to&&to.ll?to.ll.lat.toFixed(4)+','+to.ll.lng.toFixed(4):'')+'|'+risky+'|'+MODE;const now=Date.now();if(k===_rtKey&&now-_rtAt<600000)return;_rtKey=k;_rtAt=now;try{window.GCMQrAttrib&&window.GCMQrAttrib.routedHere&&window.GCMQrAttrib.routedHere()}catch(_){}
 const mode=trackMode();
 track('route_searched',ok?{ok:true,risky:!!risky,mode,mi:mi!=null&&isFinite(mi)?Math.round(mi*2)/2:undefined}:{ok:false,risky:!!risky,mode,reason:reason||'no_legal_route'},window._trackOpts);
 if(!ok){const cell=p=>p&&isFinite(p.lat)&&isFinite(p.lng)?(Math.round(p.lat*100)/100).toFixed(2)+','+(Math.round(p.lng*100)/100).toFixed(2):undefined; // failed search: town + start/end rounded to 0.01 degree (about 0.7 mi), never exact points
  track('route_failed',{from:cell(start),to:cell(end),reason:reason||'no_legal_route',mode,risky:!!risky},window._trackOpts)}}
const map=L.map('map',{preferCanvas:true,zoomControl:false,attributionControl:true,maxZoom:20}).setView([32.8565,-117.2555],15);
const streetL=L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png',{maxZoom:19,attribution:'© OpenStreetMap contributors'});
const satL=L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',{maxNativeZoom:19,maxZoom:20,attribution:'Tiles © Esri'});
streetL.addTo(map);
let basemap='street';
function setBasemap(kind){const sat=kind==='sat';if(sat){if(map.hasLayer(streetL))map.removeLayer(streetL);if(!map.hasLayer(satL))satL.addTo(map)}else{if(map.hasLayer(satL))map.removeLayer(satL);if(!map.hasLayer(streetL))streetL.addTo(map)}basemap=sat?'sat':'street';document.body.classList.toggle('gcm-sat',sat);const b=$('sat');if(b){b.checked=sat;b.setAttribute('aria-checked',sat?'true':'false')}if(layer){shown={};layer.clearLayers();refresh()}}
function toggleBasemap(){setBasemap(basemap==='sat'?'street':'sat')}
window.setBasemap=setBasemap;window.toggleBasemap=toggleBasemap;
const renderer=L.canvas({tolerance:8});
// Active route is NOT on the road canvas. refresh() appends road tiles after the
// route on pan/zoom (including focusStart's flyTo), and that canvas paints in
// insert order, so green legal strokes were covering the blue line. This pane
// sits above the overlay (400) and below markers (600). pointer-events none lets
// road taps through; a risky stretch's interactive stroke opts back in for its tooltip.
map.createPane('route');
const routePane=map.getPane('route');
routePane.style.zIndex=450;
routePane.style.pointerEvents='none';
const routeR=L.svg({pane:'route'});
const $=id=>document.getElementById(id);
const RISKY_MAX=152.4; // 500 ft risky-mode cap. Stretches of SHORT_LEGAL_FT (router.js) are legal.
let REGIONS=[],RULES={},REG=null,MODE=(()=>{const q=new URLSearchParams(location.search).get('veh');if(GCMRule.VEHICLES.includes(q))return q;try{let v=localStorage.getItem('gcm-veh');if(localStorage.getItem('gcm-veh-v')!==GCMRule.MODE_VERSION){v=GCMRule.storedMode(v);localStorage.setItem('gcm-veh',v);localStorage.setItem('gcm-veh-v',GCMRule.MODE_VERSION)}if(GCMRule.VEHICLES.includes(v))return v}catch(_){}return GCMRule.DEFAULT_VEH})(),RULE={max_posted:35,cross:true},BASE='data/sd/';
let D,risky=false,layer,start=null,end=null,routeG=null,mk=[],routeLines=[],routeFull=null,navFlag=null;
// cls: 0 posted ok, 1 assumed ok, 3 forbidden (posted >=40 or untagged major)
// cls: 0 posted ok, 1 assumed ok, 3 forbidden. Cart paths ('c') always ok; designated ('d') ok in designated-only cart mode.
// the rule itself lives in roadrule.js (one module, per vehicle type: MODE 'golf_cart' or 'lsv')
const desig=s=>GCMRule.desig(s,RULE);
const cls=s=>GCMRule.cls(s,RULE,window.LENIENT);
const STY=[{color:'#12a150',weight:3.2},{color:'#4cc38a',weight:2.6,dashArray:'5 4'},{color:'#0b9fb3',weight:3.4},{color:'#e5484d',weight:3,opacity:.75}];
// untagged collector/arterial with no speed source: allowed, low confidence, drawn dotted green like other assumed roads; routing penalty
const unk=s=>REG&&REG.id!=='sd'&&REG.id!=='villages'&&s[3]==='i'&&/^(secondary|tertiary|unclassified)/.test(s[1])&&cls(s)!==3;window.unk=unk;
const MAJOR=new Set(['path','cycleway','track','footway','motorway','motorway_link','trunk','trunk_link','primary','primary_link','secondary','secondary_link','tertiary','tertiary_link']);
let buckets={},shown={};const G=GCMRouter.G;
function bucketize(from){D.segs.slice(from).forEach((s,j)=>{const i=from+j;const p=s[7][0],k=Math.floor(p[0]/G)+','+Math.floor(p[1]/G);(buckets[k]||(buckets[k]=[])).push(i)})}
function draw(){layer=L.layerGroup().addTo(map);refresh()}
function refresh(){const b=map.getBounds().pad(0.2),z=map.getZoom(),minor=z>=14;
 const x0=Math.floor(b.getWest()/G),x1=Math.floor(b.getEast()/G),y0=Math.floor(b.getSouth()/G),y1=Math.floor(b.getNorth()/G),want={};
 for(let x=x0;x<=x1;x++)for(let y=y0;y<=y1;y++){const k=x+','+y;if(buckets[k])want[k+(minor?'m':'')]=k}
 for(const k in shown)if(!(k in want)){layer.removeLayer(shown[k]);delete shown[k]}
 for(const k in want)if(!shown[k]){const g=L.layerGroup();for(const i of buckets[want[k]]){const s=D.segs[i];if(!minor&&!MAJOR.has(s[1]))continue;g.addLayer(mkLine(s))}shown[k]=g;layer.addLayer(g)}}
const loaded=new Set(),loading={};
const TILE_TIMEOUT_MS=()=>Math.max(250,+(window.GCM_TILE_TIMEOUT_MS||8000));
const IDLE_SUB='See where you can legally drive. Tap the map to set a start, or hit 📍.';
const loadingSub=t=>typeof t==='string'&&t.indexOf('Loading roads')>=0;
let roadLoadGen=0;
function keepSub(prev){if(!prev||loadingSub(prev)||prev.indexOf('tileRetry')>=0)return IDLE_SUB;return prev}
function settleSub(gen,prev){if(gen!==roadLoadGen||tileFailed)return;const next=window.ready?keepSub(prev):IDLE_SUB;$('sub').innerHTML=next}
async function loadTile(k){if(loaded.has(k))return;if(!loading[k])loading[k]=(async()=>{const data=D,base=BASE;for(let a=0;a<4;a++){const ac=typeof AbortController==='function'?new AbortController():null;const timer=setTimeout(()=>{try{ac&&ac.abort()}catch(_){}},TILE_TIMEOUT_MS());try{const r=await fetch(base+'tiles/'+k+'.json',{cache:a?'reload':'default',signal:ac&&ac.signal});if(!r.ok)throw new Error('HTTP '+r.status);const segs=await r.json();if(D!==data)return;if(loaded.has(k))return;if(!Array.isArray(segs))throw new Error('tile shape');loaded.add(k);const from=D.segs.length;D.segs.push(...segs);bucketize(from);buildGraph(from);return}catch(e){console.warn('tile',k,e);await new Promise(r=>setTimeout(r,600*(a+1)))}finally{clearTimeout(timer)}}delete loading[k];throw new Error('tile '+k)})();return loading[k]}
function tilesIn(s,w,n,e){const T=D.meta.tileSize,out=[];for(let x=Math.floor(w/T);x<=Math.floor(e/T);x++)for(let y=Math.floor(s/T);y<=Math.floor(n/T);y++){const k=x+'_'+y;if(D.tileSet.has(k))out.push(k)}return out}
let tileFailed=false;
function showTileError(){if(window._navRerouting)return;tileFailed=true;$('title').innerHTML='⚠️ Roads didn’t load';$('sub').innerHTML='Couldn’t load road data for this area. Check your connection. <button type="button" class="chip" id="tileRetry">Retry</button>';const b=$('tileRetry');if(b)b.onclick=()=>{tileFailed=false;if(start&&end)route();else onMove()}}
async function ensure(s,w,n,e){await READY;const ks=tilesIn(s,w,n,e).filter(k=>!loaded.has(k));if(!ks.length){if(loadingSub($('sub').textContent))settleSub(roadLoadGen,IDLE_SUB);return true}const gen=++roadLoadGen;let done=0;let prev=$('sub').innerHTML;if(loadingSub(prev)||(prev&&prev.indexOf('tileRetry')>=0))prev=IDLE_SUB;const paint=()=>{if(!tileFailed&&gen===roadLoadGen)$('sub').textContent=`Loading roads… ${done}/${ks.length} areas`};paint();try{await Promise.allSettled(ks.map(k=>loadTile(k).then(()=>{done++;paint()},()=>{})))}catch(_){}finally{if(gen===roadLoadGen){const failed=ks.filter(k=>!loaded.has(k));if(failed.length)showTileError();else{tileFailed=false;settleSub(gen,prev)}}}return ks.every(k=>loaded.has(k))}
async function onMove(){if(!D)return;if(REG&&!REG.general&&!(from||to)&&map.getZoom()>=12){const c=map.getCenter();if(!inBoxR(REG,c)&&!townFor([c])&&GCMAnywhere.inUS(c.lat,c.lng))$('sub').textContent=GCMAnywhere.BANNER}const b=map.getBounds().pad(0.1);const n0=loaded.size;if(map.getZoom()>=(REG&&REG.load_zoom||11))await ensure(b.getSouth(),b.getWest(),b.getNorth(),b.getEast());if(loaded.size!==n0){shown={};layer.clearLayers()}refresh()}
map.on('moveend',onMove);
// ---- Del Mar speed ordinance (Clerk's File 904-4; Oct 20 2026 agenda Item 6: https://www.delmar.ca.us/AgendaCenter/ViewFile/Agenda/_10202026-3943).
// In force Nov 19 2026. The time-boxed "posted 40-45 mph until Nov 19" warning expired with it and is gone. #123 built the 3 stretches it covered at the old posted
// 40/45/40 (not LSV-legal); Max switched that back on Dec 9 2026 (t687u): the data shows them at the ordinance limit again (LSV-legal, as before #123), with a
// dashed orange caution and a popup note that Del Mar lowered the limit Nov 19 and new signs are pending (CAU entries below,
// research/posted_limits.json permissive_decision). Remove the caution once the new signs are confirmed.
// Safety cautions (Oct 18 2026): a dated sign photo or OpenStreetMap shows a different limit than the city's newer number. Matched by the
// override labels in scripts/overrides.py (Safety caution block); evidence in research/sd_safety_caution.md. No expiry: remove once signs are confirmed.
const CAU=[{src:'La Jolla Blvd (Loring St - Colima St: posted 35',text:'Signs photographed Jan 8, 2025 show 35 mph. San Diego voted to lower this stretch to 25 mph in March 2026, and new signs may not be up yet. Check posted signs.'},
 {src:'Mission Blvd (Santa Clara Pl - Loring St: posted 30',text:'Signs photographed Jan 8, 2025 show 30 mph. San Diego is lowering this stretch to 25 mph, and new signs may not be up yet. Check posted signs.'},
 {src:'Mission Bl (San Fernando Pl - Santa Clara Pl)',text:'San Diego lowered this stretch to 25 mph in March 2026, but signs seen in Dec 2024 showed 30 mph. Check posted signs.'},
 {src:'Lomas Santa Fe Dr (at Hwy 101:',text:'Sources disagree here: Solana Beach lists 35 mph, OpenStreetMap says 50 mph. Check posted signs.'},
 {src:'Camino del Mar (Via de la Valle - San Dieguito Bridge',text:'Del Mar lowered this stretch to 30 mph on Nov 19, 2026. The new signs are pending, so the old 40 mph signs may still be up. Check posted signs.'},
 {src:'Jimmy Durante Blvd (Fairgrounds Gate 2 - San Dieguito Dr',text:'Del Mar lowered this stretch to 30 mph on Nov 19, 2026. The new signs are pending, so the old 45 mph signs may still be up. Check posted signs.'},
 {src:'Via de la Valle (Camino del Mar - Jimmy Durante Blvd',text:'Del Mar lowered this stretch to 35 mph on Nov 19, 2026. The new signs are pending, so the old 40 mph signs may still be up. Check posted signs.'}];
// 'q' = sources disagree (scripts/islands.py): one OSM tag or Mapillary sign says 40+ on a short stretch of a road posted <=35 on both sides.
// Drawn and warned like a safety caution; the text is the segment's source label. One object per label so route steps group.
const QADV={};
function advOf(s){if(s[3]==='q'&&REG){const k=REG.id+':'+s[8],src=D.sources&&D.sources[s[8]];return QADV[k]||(QADV[k]={text:src&&src[1]||'Sources disagree on the limit here. Check posted signs.'})}
 if(!REG||REG.id!=='sd'||s[3]!=='v'||!(s[2]<=35))return null;const src=D.sources&&D.sources[s[8]];const lab=JSON.stringify(src||'');
 return CAU.find(c=>lab.includes(c.src))||null}
const advText=a=>a.text;
window.advOf=advOf;
// sd-verified-badge:start  (the only place the app may say "verified"; gated to REG.id==='sd' + data/sd/verified.json)
// ---- Source wording + confidence. "Verified" is reserved for coastal San Diego segments where two independent
// sources agree (data/sd/verified.json, built from research/sd_ground_truth); every other region shows no verified badge.
const OFFICIAL_RE=/docs\.sandiego\.gov|sandiego\.gov|ecode360\.com|gocodebook\.com|municipal\.codes|cityofsolanabeach|delmar\.ca\.us|imperialbeach|escribemeetings|carlsbadca\.gov|ci\.oceanside|coronado\.ca\.us|dot\.ca\.gov|\.gov\/|\.us\//i;
function srcKind(s){const e=(D&&D.sources&&D.sources[s[8]])||[],u=e[0]||'',t=e[1]||'';return /DOT\b|Department of Transportation|Caltrans/i.test(t)||/dot\.|fdot|maine\.gov/i.test(u)?'📄 state DOT data':OFFICIAL_RE.test(u)||/municipal code|\bMC \d|resolution|ordinance|E&TS|speed survey|county code/i.test(t)?'📄 city/county source':/mapillary\.com/.test(u)?'📷 posted sign (Mapillary)':/google\.com\/maps/.test(u)||/Street View check|\b[A-Z0-9]+-B\d+-\d+\.jpg/i.test(t)?'📷 Street View check':u?'📰 local report':'📄 local source'}
let VER=null;const vkey=s=>{const a=s[7][0],b=s[7][s[7].length-1];return a[0].toFixed(5)+','+a[1].toFixed(5)+'|'+b[0].toFixed(5)+','+b[1].toFixed(5)};
const fmtDate=d=>{try{return new Date(d+'T12:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'})}catch(_){return d}};
function verOf(s){return VER&&REG&&REG.id==='sd'&&VER.segs[vkey(s)]||null}
window.verOf=verOf;
function confLine(s){const v=verOf(s);if(v){const src=VER.src[v[1]]||[];return `<br><span class="conf hi">✅ Verified: 2 sources agree (${src[1]||'official + independent'}) · last verified ${fmtDate(src[0]||VER.date)}</span>`}
 const lvl=s[3]==='v'||s[3]==='m'||s[3]==='s'||s[3]==='t'||s[3]==='o'||s[3]==='c'||s[3]==='d'?['med','Medium: one source']:['lo',s[2]!=null&&s[2]!==99?`Low. No posted limit found, so we assume ${s[2]} mph. Check signs.`:'Low. No posted limit found. Check signs.'];return `<br><span class="conf ${lvl[0]}">Confidence: ${lvl[1]}</span>`}
// sd-verified-badge:end
function roadStyle(c){const s=STY[c];if(!document.body.classList.contains('gcm-sat'))return s;return{color:s.color,weight:(s.weight||3)+1.3,opacity:1,dashArray:s.dashArray}}
function mkLine(s){const c0=cls(s),c=s[3]==='c'?2:unk(s)?1:c0;const adv=advOf(s);const pl=L.polyline(s[7].map(p=>[p[1],p[0]]),adv?{color:'#f08c00',weight:5.2,dashArray:'8 6',renderer}:{...roadStyle(c),renderer});
 pl.on('click',e=>{L.DomEvent.stopPropagation(e);if(active){setPt(e.latlng);return}const sp=s[2];window._pll=e.latlng;
  L.popup(popOpts()).setLatLng(e.latlng).setContent(`<b>${D.names[s[0]]||'(unnamed road)'}</b><br>${s[1].replace('_',' ')} · ${sp==null||sp==99?'no limit recorded':sp+' mph'}${s[9]===3?' 🚦 marked cart crossing':s[9]===2?' ✅ cart-allowed (local ordinance)':''}${s[9]===4&&D.sources&&D.sources[s[10]]?`<br>🚫 No golf carts (LSVs OK): <a href="${D.sources[s[10]][0]}" target="_blank" rel="noopener">${D.sources[s[10]][1]}</a>`:''}${s[3]==='c'?' 🛺 cart path':s[3]==='d'?' ✅ designated cart road':s[3]==='t'?' (OSM)':s[3]==='o'?' 🗺️ OpenStreetMap, matches nearby sign':s[3]==='v'?' '+srcKind(s):s[3]==='m'?' 📷 posted sign (Mapillary)':s[3]==='s'?' 📷 posted sign (Street View)':s[3]==='r'?' ⭕ roundabout (no limit of its own; uses its connecting roads)':s[3]==='k'?' ↪️ turn lane (no limit of its own; uses its connecting roads)':s[3]==='n'?' ↔️ same road posted on both sides':s[3]==='q'?' ⚠️ sources disagree':' (assumed)'}${(s[3]==='v'||s[3]==='m'||s[3]==='s')&&D.sources&&D.sources[s[8]]?`<br><a href="${D.sources[s[8]][0]}" target="_blank" rel="noopener">Source: ${D.sources[s[8]][1]}</a>`:''}${s[3]==='c'&&D.sources&&D.sources[s[8]]?`<br><a href="${D.sources[s[8]][0]}" target="_blank" rel="noopener">Source: ${D.sources[s[8]][1]}</a>`:''}${s[3]==='n'&&D.sources&&D.sources[s[8]]?`<br>${D.sources[s[8]][1]}`:''}${confLine(s)}${adv?`<br><span class="advw">⚠️ ${advText(adv)}</span>`:''}${REG.rule&&REG.rule.url?`<br><a href="${REG.rule.url}" target="_blank" rel="noopener">Local cap ≤${REG.rule.max_posted} mph: ${REG.rule.cite}</a>`:''}${localRulePopup()}<br><b style="color:${c===3?'#e5484d':'#12a150'}">${unk(s)?'OK for '+modeName()+' (no posted limit found, check signs)':c===3?GCMRule.why(s,RULE,OTHER,D.sources&&D.sources[s[8]]):'OK for '+modeName()+(OTHER&&GCMRule.cls(s,OTHER)===3?` <span class="vnote">(not for ${GCMRule.vname(OTHER)}: ${OTHER.not_street_legal?'not street-legal here':OTHER.designated_only&&s[2]<=OTHER.max_posted?'designated roads only':'only roads ≤'+OTHER.max_posted+' mph'})</span>`:'')}</b><br>Segment length: ${(s._len??len(s[7]))<160?ft(s._len??len(s[7])):mi(s._len??len(s[7]))}<div style="display:flex;gap:6px;margin-top:6px"><button class="pbtn" onclick="popSet('from')">Start here</button><button class="pbtn" onclick="popSet('to')">Go here</button></div><button class="pbtn rpt" onclick="reportRoad()">🚩 Report this road</button>`).openOn(map);window._rseg={road:D.names[s[0]]||'(unnamed road)',hw:s[1],seg:s[5]!=null&&s[6]!=null&&REG?REG.id+':'+s[5]+'-'+s[6]:null,sp:sp==null||sp==99?'none recorded':sp+' mph',src:{t:'OSM tag',v:srcKind(s).replace(/^\S+ /,''),m:'Mapillary sign',s:'Street View sign',c:'cart path',d:'designated cart road',r:'roundabout, limit from connecting roads',k:'turn lane, limit from connecting roads',n:'same road posted on both sides',q:'sources disagree'}[s[3]]||'assumed',status:c===3?'Avoid':unk(s)?'No posted limit found, check signs':'OK for '+modeName(),ll:e.latlng}});return pl}
// Snap + A* live in router.js (one graph search for the map and for /p experience lines).
let roadNet=GCMRouter.create();
function hav(a,b){return GCMRouter.hav(a,b)}
function len(p){return GCMRouter.len(p)}
function buildGraph(from){if(from===0)roadNet.reset();roadNet.build(D,from,GCMRouter.graphOpts(RULE,REG&&REG.id,window.LENIENT));syncRouteWorker(from)}
function nearest(ll){return roadNet.nearest(D,buckets,ll,{cls:cls,G:G})}
function astar(s,t,back){const stat={};return roadNet.astar(s,t,{risky:risky,rule:RULE,riskyMax:RISKY_MAX,backSeg:back,deadline:Date.now()+GCMRouter.ROUTE_BUDGET_MS,stateBudget:GCMRouter.ROUTE_STATE_BUDGET,stat})}
// Search runs in a worker so the map thread keeps drawing. If the worker cannot
// start (old web view), astarAsync yields every few thousand states instead.
let routeWorker=null,routeWorkerDead=false,workerChain=Promise.resolve(),workerWait={},workerSeq=0;
function killRouteWorker(){routeWorkerDead=true;try{routeWorker&&routeWorker.terminate()}catch(e){}routeWorker=null;for(const id in workerWait){workerWait[id].reject(new Error('worker'));delete workerWait[id]}}
function ensureRouteWorker(){if(routeWorker||routeWorkerDead)return routeWorker;if(typeof Worker!=='function'){routeWorkerDead=true;return null}try{routeWorker=new Worker(new URL('route-worker.js',document.baseURI))}catch(e){routeWorkerDead=true;return null}
 routeWorker.onmessage=e=>{const msg=e.data||{},w=workerWait[msg.id];if(!w)return;delete workerWait[msg.id];w.resolve(msg)};
 routeWorker.onerror=()=>killRouteWorker();return routeWorker}
function postWorker(msg){const w=ensureRouteWorker();if(!w)return Promise.reject(new Error('no worker'));const id=++workerSeq;msg.id=id;return new Promise((resolve,reject)=>{workerWait[id]={resolve,reject};try{w.postMessage(msg)}catch(e){delete workerWait[id];killRouteWorker();reject(e)}})}
function syncRouteWorker(from){if(routeWorkerDead||typeof Worker!=='function'||!D)return;ensureRouteWorker();if(!routeWorker)return;const segs=D.segs.slice(from);const msg={type:'add',from,segs,reset:from===0,rule:RULE,regionId:REG&&REG.id,lenient:!!window.LENIENT};workerChain=workerChain.then(()=>postWorker(msg)).catch(()=>killRouteWorker())}
function resetRouteWorker(){if(!routeWorker)return;workerChain=workerChain.then(()=>postWorker({type:'reset'})).catch(()=>killRouteWorker())}
async function astarOff(s,t,back,deadline,stateBudget){const stat={};if(s==null||t==null)return {parts:null,stat:{reason:'none',expanded:0}};
 if(!routeWorkerDead&&typeof Worker==='function'){try{await workerChain;const msg=await postWorker({type:'search',s,t,backSeg:back,risky:!!risky,rule:RULE,riskyMax:RISKY_MAX,deadline,stateBudget});if(msg&&msg.error)throw new Error(msg.error);window._routeEngine='worker';if(msg&&msg.cancelled)return {parts:null,stat:msg.stat||{reason:'cancel',expanded:0}};return {parts:msg?msg.parts:null,stat:(msg&&msg.stat)||stat}}catch(e){killRouteWorker()}}
 window._routeEngine='main';const parts=await roadNet.astarAsync(s,t,{risky:!!risky,rule:RULE,riskyMax:RISKY_MAX,backSeg:back,deadline,stateBudget,stat});return {parts,stat}}
// Max t433u: set by a reroute while driving (GPS course, degrees); the next route() starts at the corner ahead.
let routeHeading=null;
function summarize(parts,H){let dist=0,stretches=[],cur=null,line=[];const legs=[];
 // Heading-aware reroute: the stretch from you to the corner ahead comes first ("Continue on X").
 if(H){const s=D.segs[H.si];dist+=H.stubLen;legs.push({p:H.stub,f:false,s,len:H.stubLen,u:unk(s),a:advOf(s)})}
 // Short faster-road runs are legal (blue line, no warning). The cutoff is SHORT_LEGAL_FT in router.js.
 const segs=roadNet.routeSegs(D);const mask=GCMRouter.riskyMask(segs,parts,RULE,cls);
 for(let i=0;i<parts.length;i++){const [si,rev]=parts[i];const s=segs[si];let p=s[7];if(rev)p=p.slice().reverse();dist+=s._len;const f=!!mask[i];
  legs.push({p,f,s,u:!f&&unk(s),a:f?null:advOf(s)});
  if(f){if(!cur){cur={len:0,name:D.names[s[0]]||'unnamed road',sp:s[2],p:[]};stretches.push(cur)}cur.len+=s._len;cur.p.push(...p)}else cur=null}
 // turn-by-turn by street name
 const steps=[];for(const l of legs){const n=D.names[l.s[0]]||'unnamed road',ln=l.len!=null?l.len:l.s._len;const last=steps[steps.length-1];if(last&&last.n===n&&last.f===l.f&&last.u===l.u&&last.a===l.a)last.d+=ln;else steps.push({n,d:ln,f:l.f,u:l.u,sp:l.s[2],a:l.a,ll:[l.p[0][1],l.p[0][0]]})}
 return {dist,stretches,legs,steps}}
window.popSet=f=>{if(!covers(window._pll)&&!GCMAnywhere.inUS(window._pll.lat,window._pll.lng))return;map.closePopup();setField(f,{ll:window._pll,label:lbl(window._pll)})};
const ft=m=>GCMRouter.shownFeet(m)+' ft',mi=m=>(m/1609.34).toFixed(1)+' mi';
let routing=false,routeGen=0;
async function route(){const isReroute=!!window._navRerouting;if(!isReroute&&window.PAY&&PAY.blockRoute(start,end))return null;const gen=++routeGen;if(!isReroute){window._routeFail='';$('title').innerHTML='<span class="spin">🛺</span> Finding a cart-friendly route…';$('sub').textContent=''}
 // Max t590u/t591u: the route's two ends pick the area first (one mapped town, else general US roads, else not covered).
 const area=await fitArea([start,end]);if(gen!==routeGen)return null;if(area==='out'){if(!isReroute)routeOut(outMsg(GCMAnywhere.inUS(start.lat,start.lng)?end:start));return null}
 if(REG&&REG.general)return routeGeneral(gen);const P=0.06;const roadsOk=await ensure(Math.min(start.lat,end.lat)-P,Math.min(start.lng,end.lng)-P,Math.max(start.lat,end.lat)+P,Math.max(start.lng,end.lng)+P);if(gen!==routeGen)return null;if(!roadsOk){showTileError();return null}if(!isReroute){if(routeG)map.removeLayer(routeG);routeG=null}const [a,da,a2]=nearest(start),[b,db,b2]=nearest(end);
 await new Promise(r=>setTimeout(r,0));if(gen!==routeGen)return null;const deadline=Date.now()+GCMRouter.ROUTE_BUDGET_MS;const stateLeft={n:GCMRouter.ROUTE_STATE_BUDGET};let parts=null,H=null,stat={};
 const take=async(s,t,back)=>{if(s==null||t==null)return false;const r=await astarOff(s,t,back,deadline,stateLeft.n);if(gen!==routeGen)return 'stale';stat=r.stat||{};stateLeft.n=Math.max(0,stateLeft.n-((stat.expanded)||0));parts=r.parts;return !!parts};
 const step=async(s,t,back)=>{const got=await take(s,t,back);if(got==='stale')return 'stale';if(got)return 'hit';if(stat.reason==='timeout'||stat.reason==='budget')return 'stop';return 'next'};
 if(routeHeading!=null&&b!=null){H=GCMRouter.aheadStart(D,buckets,start,routeHeading,{cls:cls,G:G});if(H){for(const y of [b,b2]){const got=await step(H.node,y,H.backSeg);if(got==='stale')return null;if(got!=='next')break}if(!parts)H=null}}routeHeading=null;
 if(!parts&&a!=null&&b!=null&&stat.reason!=='timeout'&&stat.reason!=='budget'){for(const [x,y] of [[a,b],[a2,b],[a,b2],[a2,b2]]){const got=await step(x,y,null);if(got==='stale')return null;if(got!=='next')break}}
 if(gen!==routeGen)return null;$('acts').style.display='flex';
 if(!parts){if(isReroute&&liveSteps)return null;liveNavSet(null);const stopped=stat.reason==='timeout'||stat.reason==='budget';let why=a==null||b==null?'no_road_nearby':stopped?'other':'no_legal_route';
 // Golf Cart / designated-only mode skips every road a plain cart may not use, so a pin beside a normal street can snap to nothing.
 // If each missed end still has an LSV-legal street nearby, this is a no-legal-route dead end (offer LSV mode), not "no road nearby".
 if(why==='no_road_nearby'&&designatedDeadEnd(a,b))why='no_legal_route';
 trackRoute(false,null,why);const copy=why==='no_road_nearby'?'No road near one of those points. Try a pin closer to a street.':GCMRule.routeStop(RULE,{risky:!!risky,reason:stopped?'timeout':'none'});window._routeFail=copy;$('title').innerHTML=stopped?'⏱ Search stopped':'🚫 No legal route';$('sub').innerHTML=copy;if(why==='no_legal_route'){$('sub').insertAdjacentHTML('beforeend','<br><button type="button" class="chip" id="deadRpt">🚩 Is there a road we have wrong?</button>');$('deadRpt').onclick=deadEndReport;offerRouteRecovery(gen)}$('steps').innerHTML='';$('range').style.display='none';setSnap('half');return null}
 const r=summarize(parts,H);r.ahead=!!H;return showRoute(r,gen,{a,b,a2,b2,da,db,deadline,stateLeft})}
// True when the current mode only allows cart paths / designated roads (or no streets at all) and every end that
// found no allowed road still has a street the LSV rule allows within snapping range.
function designatedDeadEnd(a,b){if(!REG||REG.general||!D||!RULES)return false;if(!(MODE==='golf_cart'||RULE.designated_only||RULE.not_street_legal))return false;
 try{const rule=GCMRule.modeRule(RULES,REG,'lsv');if(rule.not_street_legal)return false;const opts=GCMRouter.graphOpts(rule,REG.id,window.LENIENT);
  const same=rule.veh===RULE.veh&&+rule.max_posted===+RULE.max_posted&&!!rule.designated_only===!!RULE.designated_only&&!!rule.not_street_legal===!!RULE.not_street_legal;
  let net=roadNet;if(!same){net=GCMRouter.create();net.build(D,0,opts)}const near={cls:opts.cls,G:G};
  for(const [n,p] of [[a,start],[b,end]]){if(n!=null)continue;if(!p||net.nearest(D,buckets,p,near)[0]==null)return false}
  return true}catch(_){return false}}
// Probe a vehicle rule and risky flag on the loaded roads. A different vehicle
// rebuilds a temporary graph so the live map graph stays on the current mode.
async function pathExists(rule,rk){if(!D||!start||!end||!rule)return false;const opts=GCMRouter.graphOpts(rule,REG&&REG.id,window.LENIENT);const same=rule.veh===RULE.veh&&+rule.max_posted===+RULE.max_posted&&!!rule.designated_only===!!RULE.designated_only&&!!rule.not_street_legal===!!RULE.not_street_legal;let net=roadNet;if(!same){net=GCMRouter.create();net.build(D,0,opts)}
 const near={cls:opts.cls,G:G};const A=net.nearest(D,buckets,start,near),B=net.nearest(D,buckets,end,near);if(A[0]==null||B[0]==null)return false;
 const deadline=Date.now()+GCMRouter.ROUTE_BUDGET_MS;let left=GCMRouter.ROUTE_STATE_BUDGET;
 for(const [x,y] of [[A[0],B[0]],[A[2],B[0]],[A[0],B[2]],[A[2],B[2]]]){if(x==null||y==null)continue;const stat={};const parts=await net.astarAsync(x,y,{risky:!!rk,rule,riskyMax:RISKY_MAX,deadline,stateBudget:left,stat});left=Math.max(0,left-(stat.expanded||0));if(parts&&parts.length)return true;if(stat.reason==='timeout'||stat.reason==='budget')return false}
 return false}
function paintRisky(on){risky=!!on;$('cRisk').classList.toggle('on',risky);$('cNorm').classList.toggle('on',!risky);const lr=$('lgRisk');if(lr)lr.style.display=risky?'':'none';if(window.GCM_IOS){try{localStorage.setItem('gcm-risky',risky?'1':'0')}catch(_){}}}
function applyRiskyRecover(){const needLsv=!!window._recoverNeedLsv;const go=()=>{try{localStorage.setItem('gcm-risky-ack','1')}catch(_){}
  if(needLsv&&MODE!=='lsv'){paintRisky(true);setVeh('lsv');return}setRisky(true)};
 let ack=null;try{ack=localStorage.getItem('gcm-risky-ack')}catch(_){}if(ack||risky)go();else riskyWarn(go)}
async function offerRouteRecovery(gen){if(gen!==routeGen||!REG||REG.general||!start||!end)return;window._recoverNeedLsv=false;
 const wantLsv=MODE==='golf_cart',wantRisky=!risky;let lsvOk=false,riskyOk=false,combo=false;
 try{
  if(wantLsv)lsvOk=await pathExists(GCMRule.modeRule(RULES,REG,'lsv'),risky);if(gen!==routeGen)return;
  if(wantRisky)riskyOk=await pathExists(RULE,true);if(gen!==routeGen)return;
  if(wantLsv&&wantRisky&&!lsvOk&&!riskyOk){combo=await pathExists(GCMRule.modeRule(RULES,REG,'lsv'),true);if(gen!==routeGen)return}
 }catch(_){return}
 if(gen!==routeGen||!$('deadRpt'))return;
 const bits=[];
 if(lsvOk)bits.push('<button type="button" class="chip" id="tryLsv">Try LSV mode</button>');
 if(riskyOk||combo)bits.push('<button type="button" class="chip" id="allowRisky">Allow risky roads</button>');
 if(!bits.length)return;
 window._recoverNeedLsv=!!combo&&!riskyOk;
 const note=lsvOk&&(riskyOk||combo)?'A route is available in LSV mode, or with risky roads.':lsvOk?'A route is available in LSV mode.':combo?'A route is available in LSV mode with risky roads.':'A route is available with risky roads.';
 $('deadRpt').insertAdjacentHTML('beforebegin','<div id="recover"><p id="recoverNote">'+note+'</p>'+bits.join('')+'</div>');
 if($('tryLsv'))$('tryLsv').onclick=()=>{track('route_recovery_click',{action:'try_lsv'},window._trackOpts);setVeh('lsv')};
 if($('allowRisky'))$('allowRisky').onclick=()=>{track('route_recovery_click',{action:'allow_risky'},window._trackOpts);applyRiskyRecover()}}
// Draw a found route: line, title, summary, range, steps, live nav. x.general: a route from general road data (anywhere.js).
async function showRoute(r,gen,x){const {a,b,a2,b2,da,db,deadline,stateLeft}=x;trackRoute(true,r.dist/1609.34);if(routeG)map.removeLayer(routeG);routeG=L.layerGroup().addTo(map);
 const all=[];r.legs.forEach(l=>all.push(...l.p));const ll=all.map(p=>[p[1],p[0]]);
 // Opaque casing wider than legal roads (weight ~3.2) so the path stays obvious
 // on a phone, especially over bright green. Blue matches the legend swatch.
 // Outer dark edge, then white, then the solid stroke. Risky keeps that casing
 // and repaints the stroke yellow at the same width.
 const rs={renderer:routeR,opacity:1,lineCap:'round',lineJoin:'round'};
 // Kept so navigation can trim the line behind the rider (Max t446u, navTrim).
 routeLines=[['#0b3a78',22],['#fff',18],['#1d6fe0',12]].map(([color,weight])=>L.polyline(ll,{...rs,color,weight,interactive:false}).addTo(routeG));routeFull=ll;
 r.stretches.forEach(s=>L.polyline(s.p.map(p=>[p[1],p[0]]),{...rs,color:'#ffc400',weight:12}).addTo(routeG).bindTooltip(`Risky: ${ft(s.len)} on ${s.name}`));
 const min=window.GCMFollow&&GCMFollow.etaMinutes?GCMFollow.etaMinutes(r.dist):Math.max(1,Math.round(r.dist/6.7/60));
 $('title').innerHTML=r.stretches.length?`⚠️ ${min} min · ${mi(r.dist)}`:`🛺 ${min} min · ${mi(r.dist)}`;
 $('sub').innerHTML=x.general?`<span class="anyw" id="anyWarn">⚠️ ${esc(GCMAnywhere.WARNING)}</span>`:r.stretches.length?`Includes <b>${r.stretches.length}</b> risky stretch${r.stretches.length>1?'es':''} (${r.stretches.map(s=>ft(s.len)).join(', ')}) on faster roads.`:(RULE.designated_only?'All on cart paths & designated roads 🌴':(r.legs.some(l=>l.u)?`Mostly ≤${RULE.max_posted} mph roads; <b>❓ ${mi(r.legs.filter(l=>l.u).reduce((a,l)=>a+l.s._len,0))} with no posted limit, check signs</b>`:`All on roads ≤${RULE.max_posted} mph 🌴`))+ruleNotes()+(da>150||db>150?' · snapped to nearest legal road':'');
 r.back=x.general?r.dist:await backDist(a,b,a2,b2,r.dist,deadline,stateLeft);if(gen!==routeGen)return null;renderRange(r);if(r.legs.some(l=>l.a&&!l.a.text))$('sub').innerHTML+=' · <span class="advw">⚠️ Uses a Del Mar road still posted 40–45 mph until Nov 19, 2026</span>';if(r.legs.some(l=>l.a&&l.a.text))$('sub').innerHTML+=' · <span class="advw">⚠️ Uses a road where posted signs may not match our data. Check signs</span>';$('steps').innerHTML=r.steps.filter(s=>s.d>15).map(s=>`<div class="st" role="button" tabindex="0" data-ll="${s.ll.join(',')}"><span class="badge ${s.f?'y':''}">${s.f?ft(s.d):mi(s.d)}</span><span>${s.f?'⚠️ Risky: ':s.u?'❓ Speed unknown — check signs: ':''}${s.n}${s.f&&s.sp&&s.sp!=99?` (${s.sp} mph)`:''}${s.a?`<br><span class="advw">⚠️ ${advText(s.a)}</span>`:''}</span></div>`).join('');
 liveNavSet(r);if(!navOn())focusStart();if(!navOn())setSnap('half');window.gcmHaptic&&gcmHaptic(r.stretches.length?'warn':'ok');shareBtn();window.lastRoute={mi:+(r.dist/1609.34).toFixed(2),rt:+((r.dist+r.back)/1609.34).toFixed(2),range:window._rangeRes,min,risky:r.stretches.map(s=>({road:s.name,ft:GCMRouter.shownFeet(s.len)}))};window._lastDetail=r;if(window.PAY)PAY.noteRoute(start,end);return r}
// ---- Outside our mapped towns (Max t590u/t591u): anywhere in the US still gets a route from general road data, with one warning ----
const inBoxR=(r,ll)=>!!(r&&r.bbox&&ll.lat>=r.bbox[0]&&ll.lat<=r.bbox[2]&&ll.lng>=r.bbox[1]&&ll.lng<=r.bbox[3]);
// covers: the loaded area can route this point (a mapped town inside its box and outline, or any US point in general mode)
const covers=ll=>!!(ll&&REG&&(REG.general?GCMAnywhere.inUS(ll.lat,ll.lng):inBoxR(REG,ll)&&!inMX(ll)));
window.coversPt=covers;
// One town holding every point: the loaded town first, then the list (hidden towns only when already open).
function townFor(pts){const c=[];if(REG&&!REG.general)c.push(REG);for(const r of REGIONS)if(!r.hidden)c.push(r);return c.find(r=>pts.every(p=>inBoxR(r,p)))||null}
// Old copy at a town's edge (the San Diego Mexico line, unchanged); farther away, the US-only line.
const nearBox=(r,ll,d)=>!!(r&&r.bbox&&ll.lat>=r.bbox[0]-d&&ll.lat<=r.bbox[2]+d&&ll.lng>=r.bbox[1]-d&&ll.lng<=r.bbox[3]+d);
const outMsg=ll=>REG&&!REG.general&&ll&&nearBox(REG,ll,0.5)?'That spot is outside the map — '+(REG.cover||'pick another area in the city menu above.'):GCMAnywhere.US_ONLY;
let areaQ=Promise.resolve();
// Make the loaded area fit these points: 'ok' or 'out' (not in the US). Serialized, so GPS and taps can't load two areas at once.
function fitArea(pts){const run=()=>fitArea0(pts.filter(Boolean));const p=areaQ.then(run,run);areaQ=p.catch(()=>{});return p}
async function fitArea0(pts){if(!pts.length||!REG)return 'ok';
 if(!REG.general&&pts.every(covers))return 'ok';
 const t=townFor(pts);
 if(t){if(REG.id!==t.id){setURL(t.id,false);window._regHow='auto';await loadRegion(t.id,true)}if(pts.every(covers))return 'ok'}
 if(pts.every(p=>GCMAnywhere.inUS(p.lat,p.lng))){if(!REG.general){window._regHow='auto';await loadGeneral(pts[0],true)}return 'ok'}
 return 'out'}
window.fitArea=fitArea;
function routeOut(msg,title){window._routeFail=msg;$('title').innerHTML=title||'📍 Not covered here';$('sub').textContent=msg;$('steps').innerHTML='';$('range').style.display='none';$('acts').style.display='flex';liveNavSet(null);setSnap('half')}
async function routeGeneral(gen){routeHeading=null;$('title').innerHTML='<span class="spin">🛺</span> Finding a route…';
 const res=await GCMAnywhere.route(start,end,{veh:MODE});if(gen!==routeGen)return null;if(routeG)map.removeLayer(routeG);routeG=null;
 if(!res.ok){trackRoute(false,null,res.reason==='no_route'?'no_road_nearby':'other');
  if(res.reason==='network'){routeOut('Couldn’t get a route here. Check your connection and try again.','⚠️ No route yet');$('sub').insertAdjacentHTML('beforeend',' <button type="button" class="chip" id="anyRetry">Retry</button>');const bt=$('anyRetry');if(bt)bt.onclick=()=>{if(start&&end)route()};return null}
  routeOut(res.reason==='too_far'?GCMAnywhere.TOO_FAR:'No road near one of those points. Try a pin closer to a street.','🚫 No route');return null}
 D.names=res.names;D.segs=res.segs;for(const s of D.segs)s._len=GCMRouter.len(s[7]);
 const r=summarize(D.segs.map((s,i)=>[i,false]),null);r.ahead=false;r.general=true;return showRoute(r,gen,{general:true})}
async function loadGeneral(ll,keepView){if(REG&&REG.general&&D)return;if(!keepView)clearR();resetData();const r=GCMAnywhere.region(ll.lat,ll.lng);REG=r;BASE='';window.REG=r;
 cityOther(true);legalChips(false);setRule();if(/^\/map\/./.test(location.pathname))try{history.replaceState(null,'','/map/'+location.search+location.hash)}catch(_){}  // no town slug for a general area
 $('sub').textContent=GCMAnywhere.BANNER;if(!keepView)map.setView(ll,r.zoom);
 const lc=$('lgCart');if(lc)lc.style.display='none';$('dmeta').textContent='Data: OpenStreetMap roads (no speed data for this area yet).';VER=null;
 D={meta:{general:true,tiles:[],tileSize:0.1,generated:''},names:[''],sources:[],segs:[],tileSet:new Set()};readyRes();CHG=null;if(chgOn)showChg(true);GOLF=null;GOLFMAPS=null;golfFocus=null;if(golfOn)showGolf(true);
 sync();window.ready=true;track('town_viewed',{how:window._regHow||'auto'},window._trackOpts);window._regHow=null}
window.loadGeneral=loadGeneral;
// Legal only / Risky mean nothing without speed data, so a general area hides them.
function legalChips(on){for(const k of ['cNorm','cRisk']){const e=$(k);if(e)e.style.display=on?'':'none'}}
// The city chip lists "Other US area" only while it is the loaded area.
function cityOther(on){const s=$('city');if(!s)return;let o=s.querySelector('option[value="'+GCMAnywhere.ID+'"]');if(on&&!o){o=document.createElement('option');o.value=GCMAnywhere.ID;o.textContent='Other US area';s.insertBefore(o,s.firstChild)}if(!on&&o)o.remove();if(on)s.value=GCMAnywhere.ID;fitCity()}
// return trip: one-way rules can differ, so route B->A; fall back to same distance
async function backDist(a,b,a2,b2,d,deadline,stateLeft){if(a==null||b==null)return d;const left=stateLeft||{n:GCMRouter.ROUTE_STATE_BUDGET};for(const [x,y] of [[b,a],[b2,a],[b,a2],[b2,a2]]){if(deadline&&Date.now()>deadline)return d;const r=await astarOff(x,y,null,deadline||Date.now()+GCMRouter.ROUTE_BUDGET_MS,left.n);left.n=Math.max(0,left.n-(((r.stat&&r.stat.expanded)||0)));if(r.parts)return summarize(r.parts).dist;if(r.stat&&(r.stat.reason==='timeout'||r.stat.reason==='budget'))return d}return d}
let lastR=null;function renderRange(r){if(r)lastR=r;r=lastR;if(!r)return;const R=GCMRange,s=R.load(),rng=R.rangeFor(s),bat=s.battery==null?100:s.battery;
 const one=r.dist/1609.34,rt=(r.dist+r.back)/1609.34,c=R.check(rt,rng,bat);window._rangeRes=c;
 const txt={ok:'✅ Plenty of charge',tight:'⚠️ Tight, charge up first',no:'🔋 Not enough range'}[c.status];
 const el=$('range');el.style.display='block';
 el.innerHTML=`<div><span class="rd">${one.toFixed(1)} mi</span> one way · <span class="rd">${rt.toFixed(1)} mi</span> round trip</div><div class="rs ${c.status}">${txt}: round trip ${rt.toFixed(1)} mi, about ${c.pct}% of your ${c.eff} mi range</div><details${el.querySelector('details[open]')?' open':''}><summary>🔋 Range settings <span class="car">▸</span></summary><label>Cart range <input id="rgMi" type="number" inputmode="decimal" min="1" max="150" value="${rng}"> mi</label><label>Battery <input id="rgBat" type="number" inputmode="numeric" min="0" max="100" value="${bat}"> %</label><div class="rh">Estimate. We flag trips over ${Math.round(R.MARGIN*100)}% of your range; hills, heat and passengers cut range.</div></details>`;
 const upd=()=>{const s=R.load();const m=+$('rgMi').value,b=+$('rgBat').value;if(m>0)s.range=m;if(b>=0&&b<=100)s.battery=b;s.profile=null;R.save(s);renderRange();if(window.lastRoute)window.lastRoute.range=window._rangeRes};
 if(c.status!=='ok'&&(!window.PAY||PAY.unlocked())){const rt0=r;chargers().then(()=>{if(lastR!==rt0)return;const n=nearestChg(end);if(n&&n.mi<5&&!el.querySelector('.rc'))el.querySelector('.rs').insertAdjacentHTML('afterend',`<div class="rc">🔌 Nearest public charger to your destination: <b>${esc(n.c.name)}</b>, ${n.mi.toFixed(1)} mi away. <a href="#" onclick="showChg(true);map.setView([${n.c.lat},${n.c.lon}],16);return false">Show</a></div>`)})}
 $('rgMi').onchange=upd;$('rgBat').onchange=upd}
window.renderRange=renderRange;
// center the START point (z16) inside the map area left visible by the top card and the sheet/desktop card
function focusStart(){if(!start)return;const sz=map.getSize(),Z=16,top=$('top').getBoundingClientRect(),sh=$('sheet').getBoundingClientRect();
 let x0=0,x1=sz.x,y0=top.bottom,y1=sz.y;
 if(DESK())x0=Math.max(top.right,sh.right);else y1=Math.min(sz.y,sh.top);
 if(y1-y0<80){y0=0;y1=sz.y}
 const want=L.point((x0+x1)/2,(y0+y1)/2),off=want.subtract(sz.divideBy(2));
 const c=map.unproject(map.project(start,Z).subtract(off),Z);window._focus={x:want.x,y:want.y};map.flyTo(c,Z,{duration:0.8})}
window.focusStart=focusStart;
const pinIcon=(c,e)=>L.divIcon({className:c==='#ff7a59'?'gcm-to-pin':'',html:`<div class="pin" style="background:${c}"><span>${e}</span></div>`,iconSize:[30,30],iconAnchor:[15,30]});
// ---- route state: From/To fields (Google-Maps style). A point is {ll,label,me}; me=true means live GPS ("Your location").
let from=null,to=null,active=null; // active: field that the next map tap fills ('from'|'to'|null)
const P=x=>x?(x.me?myLL:x.ll):null;
const lbl=ll=>'Dropped pin · '+ll.lat.toFixed(4)+', '+ll.lng.toFixed(4);
// Write a search box from state, but never wipe what the user is typing: sync() runs on every GPS tick
// (watchPosition while start = Your location), so only overwrite the focused box when its state actually changed.
function setBox(id,x){const el=$(id),v=x?(x.me?'Your location':x.label):'';if(document.activeElement===el&&el.dataset.v===v)return;el.value=v;el.dataset.v=v}
function sync(){start=P(from);end=P(to);mk.forEach(m=>map.removeLayer(m));mk=[];
 // GPS point uses the live blue dot as its marker; a ring marks which end it is
 for(const [x,c,e] of [[from,'#14b8c4','🏠'],[to,'#ff7a59','🏖️']]){if(!x||!P(x))continue;
  mk.push(x.me?L.circleMarker(P(x),{radius:14,color:c,weight:3,fill:false,interactive:false,renderer}).addTo(map):L.marker(x.ll,{icon:pinIcon(c,e)}).addTo(map))}
 setBox('qf',from);setBox('q',to);
 $('xf').style.visibility=from?'visible':'hidden';$('xt').style.visibility=to?'visible':'hidden';
 $('fF').classList.toggle('act',active==='from');$('useme').style.display=(active||((from||to)&&!(from&&to)&&!(from&&from.me)&&!(to&&to.me)))?'':'none';$('fT').classList.toggle('act',active==='to');
 $('reset').style.display=$('acts').style.display=(from||to)?'':'none';
 $('help').textContent=active==='from'?'Tip: tap the map to drop your start pin':active==='to'||(from&&!to)?'Tip: tap the map to drop a pin for your destination':REG&&REG.general?(from&&to?'Tip: tap a step to zoom to it':'Tip: tap the map twice (start, then destination)'):(from&&to)?'Tip: tap any road for its speed & length':'Tip: tap the map twice (start, then destination), or tap a road for its speed & length';
 if(routeG&&!(start&&end)){map.removeLayer(routeG);routeG=null;liveNavSet(null);$('steps').innerHTML='';$('range').style.display='none'}
 if(!(from||to)){$('title').innerHTML='🏖️ Golf Cart Maps';$('sub').innerHTML=REG&&REG.general?esc(GCMAnywhere.BANNER):'Tap a road to see its speed limit and length, or plan a route above.'}
 else if(!(start&&end)){$('title').innerHTML=from?'📍 Start set':'🏖️ Destination set';$('sub').textContent=from?'Now pick where you’re headed.':'Now pick a start, or hit 📍 to start from you.'}}
function setField(f,pt){if(f==='from')from=pt;else to=pt;active=null;sync();if(to&&window.gcmJoyride)window.gcmJoyride.end();if(start&&end)route();else if(P(pt)&&!covers(P(pt)))fitArea([P(pt)]);window.state=st()}
const st=()=>({from:from&&{label:$('qf').value,me:!!from.me,lat:P(from)&&P(from).lat},to:to&&{label:$('q').value,me:!!to.me,lat:P(to)&&P(to).lat},routed:!!routeG});
window.getState=st;
// a tap places a point: focused field first, else the first empty field. Returns false if nothing to fill.
const inPoly=(x,y,P)=>{let c=false;for(let i=0,j=P.length-1;i<P.length;j=i++){const [x1,y1]=P[i],[x2,y2]=P[j];if((y1>y)!==(y2>y)&&x<(x2-x1)*(y-y1)/(y2-y1)+x1)c=!c}return c};
const inMX=ll=>(REG&&REG.id==='sd'&&ll.lat<32.5343+(ll.lng+117.1235)*0.0367-0.0002)||!!(D&&D.meta.poly&&!inPoly(ll.lng,ll.lat,D.meta.poly));window.inMX=inMX;
function setPt(ll,label){if(saveSlot&&!label){finishSave({name:lbl(ll),lat:ll.lat,lon:ll.lng});return true}if(!covers(ll)&&!GCMAnywhere.inUS(ll.lat,ll.lng)){$('help').textContent='⚠️ '+outMsg(ll);return true}const f=active||(!from?'from':!to?'to':null);if(!f)return false;setField(f,{ll,label:label||lbl(ll)});return true}
function clearField(f){if(f==='from')from=null;else to=null;active=f;sync();window.state=st()}
function clearR(){from=to=null;active=null;if(routeG)map.removeLayer(routeG);routeG=null;liveNavSet(null);$('steps').innerHTML='';$('range').style.display='none';map.closePopup();sync();window.state=st();if(window.gcmJoyride)window.gcmJoyride.refresh()}
window.resetRoute=clearR;
map.on('click',e=>{if(!setPt(e.latlng))map.closePopup()});
// long-press (mobile) / right-click: report here
map.on('contextmenu',e=>{window._rseg={road:'(not a specific road)',ll:e.latlng};L.popup(popOpts()).setLatLng(e.latlng).setContent('<button class="pbtn rpt" onclick="reportRoad()">🚩 Report a problem here</button>').openOn(map)});$('clr').onclick=clearR;$('reset').onclick=clearR;
function swap(){[from,to]=[to,from];active=null;sync();if(start&&end)route();else if(routeG){map.removeLayer(routeG);routeG=null}window.state=st()}
$('swap').onclick=swap;function shareBtn(){const b=$('share');if(b)b.style.display=window.gcmCanShare&&gcmCanShare()?'':'none'}window.shareBtn=shareBtn;$('share').onclick=async()=>{const lr=window.lastRoute,dest=($('q').value||'').trim(),url='https://golfcartmap.com/map/'+(SLUG[REG.id]||'');const text=lr&&REG.general?`Route${dest?' to '+dest:''}: ${lr.min} min, ${lr.mi} mi`:lr?`Cart-legal route${dest?' to '+dest:''} in ${REG.short}: ${lr.min} min, ${lr.mi} mi`+(lr.risky.length?` (${lr.risky.length} risky stretch${lr.risky.length>1?'es':''})`:''):`Golf cart and LSV legal streets in ${REG.short}`;const r=await gcmShare({title:'Golf Cart Maps',text,url});if(r==='copied'){const b=$('share'),t=b.textContent;b.textContent='✓ Link copied';setTimeout(()=>b.textContent=t,1500)}};$('swap2').onclick=swap;window.swapRoute=swap;
for(const [f,id,x] of [['from','qf','xf'],['to','q','xt']]){
 $(id).addEventListener('focus',()=>{active=f;$(id).select();sync();curField=f});
 $(id).addEventListener('keydown',e=>{if(e.key==='Escape'){e.preventDefault();clearField(f);$(id).value='';$('sugg').style.display='none'}});
 $(x).onclick=e=>{e.preventDefault();clearField(f);$('sugg').style.display='none'}}
let curField='to';
function setRisky(v){risky=!!v;$('cRisk').classList.toggle('on',risky);$('cNorm').classList.toggle('on',!risky);const lr=$('lgRisk');if(lr)lr.style.display=risky?'':'none';
 if(window.GCM_IOS){try{localStorage.setItem('gcm-risky',risky?'1':'0')}catch(_){}}
 if(start&&end)route()}
window.setRisky=setRisky;
// iPhone app: Risky starts on. It was hidden only for App Store review. A saved Legal only choice ('0') stays off. The website stays Legal only.
if(window.GCM_IOS){let s=null;try{s=localStorage.getItem('gcm-risky')}catch(_){}setRisky(s!=='0')}
$('cNorm').onclick=()=>setRisky(false);function riskyHelpText(){return 'Risky mode lets a route use short stretches (up to 500 ft) on roads that likely do not allow carts. Use at your own risk, and always follow posted signs.'}function riskyWarn(onOK){const old=document.getElementById('riskWarn');if(old)old.remove();const d=document.createElement('div');d.id='riskWarn';d.setAttribute('role','dialog');d.setAttribute('aria-modal','true');d.innerHTML='<div class="rbk"></div><div class="rcard"><h3>⚠️ Risky mode</h3><p>'+riskyHelpText()+' Driving a golf cart or LSV on those faster roads may be illegal and unsafe.</p><button class="rok">Turn on Risky</button><button class="rno">Cancel</button></div>';document.body.appendChild(d);const close=()=>d.remove();d.querySelector('.rbk').onclick=close;d.querySelector('.rno').onclick=close;d.querySelector('.rok').onclick=()=>{try{localStorage.setItem('gcm-risky-ack','1')}catch(_){}close();(typeof onOK==='function'?onOK:()=>setRisky(true))()};d.querySelector('.rok').focus()}window.riskyWarn=riskyWarn;window.riskyHelpText=riskyHelpText;
$('vehCart').onchange=e=>setVeh(e.target.checked?'golf_cart':'lsv');
$('cRisk').onclick=()=>{let ack=null;try{ack=localStorage.getItem('gcm-risky-ack')}catch(_){}if(ack||risky)setRisky(true);else riskyWarn()};

let me,meAcc,myLL=null,myCoords=null,watching=false,watchId=null,lastFixAt=0,geoRetry=0,geoWatchdog=0,geoOkFn=null,geoErrFn=null,geoVisWired=false;
const GEO_OPTS={enableHighAccuracy:true,maximumAge:0,timeout:15000};
function startGeoWatch(){if(!navigator.geolocation||!geoOkFn)return;clearTimeout(geoRetry);geoRetry=0;if(watchId!=null){try{navigator.geolocation.clearWatch(watchId)}catch(_){}watchId=null}watchId=navigator.geolocation.watchPosition(geoOkFn,geoErrFn,GEO_OPTS)}
function ensureGeoRecovery(){if(geoVisWired)return;geoVisWired=true;
 const onResume=()=>{if(watching)startGeoWatch()};
 document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')onResume()});
 addEventListener('pageshow',onResume);
 geoWatchdog=setInterval(()=>{if(watching&&navOn()&&lastFixAt&&Date.now()-lastFixAt>15000){lastFixAt=Date.now();startGeoWatch()}},5000)}
function locate(p0){p0=p0&&p0.coords?p0:null;if(!navigator.geolocation){$('sub').textContent='Location not supported on this device.';return}
 $('showloc').textContent='📍 Finding you…';let first=true;
 const ok=p=>{lastFixAt=Date.now();myCoords=p.coords;myLL=L.latLng(p.coords.latitude,p.coords.longitude);const acc=p.coords.accuracy;
  if(!meAcc)meAcc=L.circle(myLL,{radius:acc,color:'#1d6fe0',weight:1,fillColor:'#1d6fe0',fillOpacity:.12,interactive:false,renderer}).addTo(map);else meAcc.setLatLng(myLL).setRadius(acc);
  if(!me)me=meMarker(myLL);else me.setLatLng(myLL)
  liveNavFix(p.coords);if(window.gcmJoyride)window.gcmJoyride.fix(p.coords);if(navOn()){first=false;if(!(from&&from.me)&&!(to&&to.me))return;sync();return}
  try{const cpOn=window.GCMCarPlay&&GCMCarPlay.guiding&&GCMCarPlay.guiding();if(!cpOn&&routeG&&end&&_rtKey&&myLL.distanceTo(end)>150)_wasFar=_rtKey;if(!cpOn&&routeG&&end&&_rtKey&&_wasFar===_rtKey&&_doneKey!==_rtKey&&myLL.distanceTo(end)<40)gcmNoteArrival()}catch(_){}
  if(first){first=false;const here=myLL;fitArea([here,to&&!to.me?P(to):null]).then(a=>{if(a==='out')$('help').textContent='⚠️ '+outMsg(here)});map.setView(myLL,16);$('showloc').style.display='none';if(to&&to.me){sync();if(start&&end)route()}else setField('from',{me:true})}else if((from&&from.me)||(to&&to.me)){sync()}};
 const err=e=>{if(e&&e.code===1){$('showloc').textContent='📍 Show my location';$('sub').textContent='Location is blocked. Turn it on in Settings › Safari › Location.';return}if(!navOn()){$('showloc').textContent='📍 Show my location';$('sub').textContent='Couldn’t find you: '+(e&&e.message||'signal lost')}if(watching&&!geoRetry){geoRetry=setTimeout(()=>{geoRetry=0;if(watching)startGeoWatch()},3000)}};
 if(watching){if(p0){first=true;ok(p0);return}navigator.geolocation.getCurrentPosition(p=>{first=true;ok(p)},err,{enableHighAccuracy:true,timeout:15000});return}
 watching=true;geoOkFn=ok;geoErrFn=err;ensureGeoRecovery();startGeoWatch();if(p0)ok(p0)}  // maximumAge 0: never a cached fix, so turns are judged on where you are now (t451u)
$('loc').onclick=locate;if($('sat'))$('sat').onchange=e=>setBasemap(e.target.checked?'sat':'street');$('showloc').onclick=locate;$('useme').onmousedown=e=>e.preventDefault();$('useme').onclick=()=>{$('sugg').style.display='none';if(myLL)setField(active||'from',{me:true});else{active=null;locate()}};window.fakeLocate=(lat,lng)=>{myLL=L.latLng(lat,lng);if(!me){me=meMarker(myLL)}setField('from',{me:true});if(window.gcmJoyride)window.gcmJoyride.fix({latitude:lat,longitude:lng})};
// ---- fast search: local index (instant) + Photon autocomplete + Nominatim fallback ----
const qcache=new Map();let POIS=[],nameAt=null,qseq=0,tmr;

const norm=t=>t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9 ]/g,' ').replace(/\s+/g,' ').trim();
function streetIndex(){nameAt=new Map();for(const s of D.segs){if(!nameAt.has(s[0])){const p=s[7][0];nameAt.set(s[0],[p[0],p[1]])}}}
function localMatches(q){const n=norm(q);if(!n)return[];const out=[];
 for(const p of POIS){const pn=norm(p[0]);if(pn.includes(n))out.push({name:p[0],sub:(p[1]||'place').replace('_',' ')+(p[4]?' · '+p[4]:''),lat:p[3],lon:p[2],score:pn.startsWith(n)?0:1})}
 if(!nameAt||nameAt.size<D.segs.length/50)streetIndex();
 D.names.forEach((nm,i)=>{if(!nm)return;const pn=norm(nm);if(pn.startsWith(n)||pn.includes(' '+n)){const c=nameAt.get(i);if(c)out.push({name:nm,sub:'street',lat:c[1],lon:c[0],score:pn.startsWith(n)?0.5:1.5})}});
 return out.sort((a,b)=>a.score-b.score).slice(0,40)}
// Local first (t413u): bias = my location, else start point, else map center; rerank by distance.
const llo=ll=>ll?{lat:ll.lat,lon:ll.lng}:null;
function biasPt(){const c=map.getCenter();return GCMGeo.biasPoint(llo(myLL),llo(P(from)),{lat:c.lat,lon:c.lng})}
let qac=null;
async function remote(q,bp){const key=bp.lat.toFixed(2)+','+bp.lon.toFixed(2)+'|'+norm(q);if(qcache.has(key))return qcache.get(key);
 if(qac)qac.abort();const ac=qac=new AbortController();const to=setTimeout(()=>ac.abort(),3000);
 const fj=async(u,sig)=>{const r=await fetch(u,{signal:sig});if(!r.ok)throw new Error('HTTP '+r.status);return r.json()};
 let res=[];try{res=await GCMGeo.remote(q,bp,fj,ac.signal)}catch(_){clearTimeout(to);return null}clearTimeout(to);
 qcache.set(key,res);return res}
const reach=x=>{const ll=L.latLng(x.lat,x.lon);return covers(ll)||GCMAnywhere.inUS(ll.lat,ll.lng)};
function showSugg(list,far){list=list.filter(reach);far=(far||[]).filter(reach);const sg=$('sugg');sg.innerHTML='';sg.style.display=list.length||far.length?'block':'none';
 const miTxt=x=>x.mi==null?'':(x.mi<0.1?' · here':' · '+(x.mi<10?x.mi.toFixed(1):Math.round(x.mi))+' mi');
 const add=x=>{const d=document.createElement('div');d.innerHTML=`<b>${x.name}</b><br><small style="color:#6b8592">${(x.sub||'')+miTxt(x)}</small>`;d.onclick=()=>pick(x);sg.appendChild(d)};
 list.forEach(add);if(far.length){const h=document.createElement('div');h.className='sfar';h.textContent='Farther away (over '+GCMGeo.NEAR_MI+' mi)';h.style.cssText='font-size:12px;color:#6b8592;background:#f4f8f9;padding:6px 14px;cursor:default';sg.appendChild(h);far.forEach(add)}}
function pick(x){if(saveSlot){finishSave(x);return}$('sugg').style.display='none';document.activeElement&&document.activeElement.blur();const ll=L.latLng(x.lat,x.lon);map.setView(ll,16);active=curField;setPt(ll,x.name)}
const spin=v=>$('qspin').style.display=v?'inline-block':'none';
const onq=e=>{clearTimeout(tmr);const v=e.target.value.trim();if(v.length<2){spin(false);if(!v)showSaved();else $('sugg').style.display='none';return}
 const bp=biasPt();const lr=GCMGeo.rank(D?localMatches(v):[],bp);const loc=lr.near;showSugg(loc.slice(0,7));const my=++qseq;
 if(v.length<3){spin(false);return}spin(true);
 tmr=setTimeout(async()=>{const r=await remote(v,bp);if(my!==qseq)return;spin(false);if(!r)return;
  const all=GCMGeo.rank(GCMGeo.dedupe([...loc,...r],norm),bp);const near=all.near.slice(0,7);showSugg(near,near.length?[]:[...lr.far,...all.far].slice(0,5))},250)};
// ---- saved places (Max t414u): Home, Favorite beach, custom favorites; on this device only ----
const PL=GCMPlaces.make({getItem:k=>{try{return localStorage.getItem(k)}catch(_){return null}},setItem:(k,v)=>{try{localStorage.setItem(k,v)}catch(_){}}});
let saveSlot=null,listField='to';  // listField: the field (from/to) whose focus opened the saved list  // when set, the next search pick or map tap saves into this slot instead of routing
function sRow(html,fn,cls){const d=document.createElement('div');d.className=cls||'srow';d.innerHTML=html;d.onmousedown=e=>e.preventDefault();if(fn)d.onclick=fn;$('sugg').appendChild(d);return d}
function showSaved(){listField=curField==='from'?'from':'to';const sg=$('sugg');sg.innerHTML='';
 for(const p of PL.list()){if(p.saved){const d=sRow(`<b>${p.icon} ${esc(PL.label(p))}</b> <button class="pedit" aria-label="Edit ${esc(PL.label(p))}">Edit</button><br><small style="color:#6b8592">${esc(p.name)}</small>`,()=>goSaved(p,listField),'srow saved');d.querySelector('.pedit').onclick=e=>{e.stopPropagation();editSaved(p)}}
  else sRow(`<b>${p.icon} Set ${esc(p.title)}</b><br><small style="color:#6b8592">Search, tap the map, or use your location</small>`,()=>startSave(p.id))}
 if(PL.saved().filter(p=>p.id.startsWith('fav')).length<GCMPlaces.MAX_CUSTOM)sRow('<b>⭐ Add a favorite</b>',()=>startSave('new'));
 sg.style.display='block'}
function startSave(id){saveSlot=id;const sg=$('sugg');sg.innerHTML='';const t=id==='new'?'a favorite':(GCMPlaces.SLOTS.find(s=>s.id===id)||{}).title;
 sRow(`<small style="color:#6b8592">Saving ${esc(t)}: search for it above, tap the map, or</small>`,null,'srow hint');
 sRow('<b>📍 Use my current location</b>',()=>{if(myLL)finishSave({name:'My location',lat:myLL.lat,lon:myLL.lng});else{locate();$('help').textContent='Finding you… tap again once the blue dot shows.'}});
 if(to&&!to.me&&to.ll)sRow(`<b>📌 Use the destination pin</b><br><small style="color:#6b8592">${esc(to.label||'')}</small>`,()=>finishSave({name:to.label,lat:to.ll.lat,lon:to.ll.lng}));
 sRow('<span style="color:#6b8592">Cancel</span>',()=>{saveSlot=null;showSaved()});sg.style.display='block'}
function finishSave(x){const id=saveSlot;saveSlot=null;let name=x.name;if(id==='new'){const n=prompt('Name this favorite',x.name||'');if(n===null)return;name=n||x.name}
 const got=PL.save(id,{name,lat:x.lat,lon:x.lon});$('help').textContent=got?'✅ Saved '+PL.label(PL.get(got))+' on this device':'Couldn’t save that place';renderSaved();$('sugg').style.display='none'}
function editSaved(p){const sg=$('sugg');sg.innerHTML='';
 sRow(`<b>${p.icon} ${esc(PL.label(p))}</b><br><small style="color:#6b8592">${esc(p.name)}</small>`,null,'srow hint');
 sRow('<b>✏️ Rename</b>',()=>{const n=prompt('Name',p.id.startsWith('fav')?p.name:p.name);if(n!==null){PL.rename(p.id,n);renderSaved()}showSaved()});
 sRow('<b>📍 Change location</b>',()=>startSave(p.id));
 sRow('<b>🗑️ Clear</b>',()=>{if(confirm('Clear '+PL.label(p)+'?')){PL.remove(p.id);renderSaved()}showSaved()});
 sRow('<span style="color:#6b8592">Back</span>',showSaved);sg.style.display='block'}
// One tap: route from me (or the current start) to the saved place. To Home = the way back.
function goSaved(p,field){const f=field||'to';$('sugg').style.display='none';document.activeElement&&document.activeElement.blur();
 const ll=L.latLng(p.lat,p.lon);if(!covers(ll)&&!GCMAnywhere.inUS(ll.lat,ll.lng)){$('help').textContent='⚠️ '+PL.label(p)+' is outside this map area';return}
 const pt={ll,label:p.icon+' '+PL.label(p)};
 if(f==='from'){setField('from',pt);return}  // opened from Start: fill Start, leave the destination alone
 if(!from||(from.ll&&from.ll.distanceTo(ll)<20)){if(myLL)from={me:true};else{from=null;locate()}}
 setField('to',pt)}
function renderSaved(){const box=$('chips');if(!box)return;box.querySelectorAll('.chip.sp').forEach(c=>c.remove());const ref=$('useme');
 for(const p of PL.saved()){const b=document.createElement('button');b.className='chip sp';b.dataset.slot=p.id;b.textContent=p.icon+' '+(p.id==='beach'?'Beach':PL.label(p));b.onmousedown=e=>e.preventDefault();b.onclick=()=>goSaved(p,document.activeElement===$('qf')?'from':'to');box.insertBefore(b,ref)}
 const sv=document.createElement('button');sv.className='chip sp';sv.id='savePin';sv.textContent='☆ Save place';sv.style.display=to&&!to.me&&to.ll&&!String(to.label||'').match(/^(🏠|🏖️|⭐) /)?'':'none';
 sv.onclick=()=>{const sg=$('sugg');sg.innerHTML='';const x={name:to.label,lat:to.ll.lat,lon:to.ll.lng};
  sRow(`<small style="color:#6b8592">Save ${esc(to.label||'this pin')} as</small>`,null,'srow hint');
  for(const s of GCMPlaces.SLOTS)sRow(`<b>${s.icon} ${s.title}</b>`,()=>{saveSlot=s.id;finishSave(x)});
  sRow('<b>⭐ New favorite</b>',()=>{saveSlot='new';finishSave(x)});sRow('<span style="color:#6b8592">Cancel</span>',()=>{sg.style.display='none'});sg.style.display='block'};
 box.insertBefore(sv,ref)}
{const _s=sync;sync=function(){const r=_s.apply(this,arguments);try{renderSaved()}catch(_){}return r}}
for(const id of ['q','qf'])$(id).addEventListener('focus',()=>{if(!$(id).value.trim()||$(id).value===$(id).defaultValue)setTimeout(()=>{if(document.activeElement===$(id)&&!$(id).value.trim())showSaved()},0)});
$('q').oninput=onq;$('qf').oninput=onq;for(const id of ['q','qf'])$(id).addEventListener('keydown',e=>{if(e.key==='Enter'){const f=$('sugg').firstChild;if(f)f.click()}});
window.testRoute=async(a,b,rk=false,heading=null)=>{risky=rk;routeHeading=Number.isFinite(heading)?heading:null;from={ll:L.latLng(a),label:'A'};to={ll:L.latLng(b),label:'B'};active=null;sync();if([from.ll,to.ll].some(x=>!covers(x)&&!GCMAnywhere.inUS(x.lat,x.lng)))return null;const r=await route();return r?window.lastRoute:null};
window.gcmMyFix=()=>myLL?{lat:myLL.lat,lon:myLL.lng}:null;
let readyRes,READY=new Promise(r=>readyRes=r);
// ---- regions: ?r= / saved > geolocation (already-granted only) nearest within 50 mi > San Diego ----
const modeName=()=>GCMRule.vname(RULE);  // 'golf carts' or 'LSVs' (RULE.who overrides, e.g. HI 'street-legal electric LSVs')
let OTHER=null;  // rule for the other vehicle type, so popups can say 'OK for LSVs'
function localRulePopup(){const g=REG&&REG.rule&&REG.rule.golf_cart;if(!g||!g.local_details)return '';
 const l=REG.rule.lsv;
 return '<div class="local-rule"><br><b>Golf carts: designated city streets posted '+esc(g.max_posted)+' mph or less</b>'
 +(l?'<br><b>LSVs: '+esc(l.max_posted)+' mph or less.</b> '+esc(l.note||'')+'.':'')
 +'<details><summary>Official local rules</summary><ul>'+g.local_details.map(t=>'<li>'+esc(t)+'</li>').join('')+'</ul><div>'+esc(g.cite)+'</div><ul>'
 +(g.local_sources||[]).map(x=>'<li><a href="'+esc(x.url)+'" target="_blank" rel="noopener">'+esc(x.name)+'</a></li>').join('')+'</ul></details></div>'}
function ruleNotes(){const n=[];if(RULE.note)n.push(RULE.note);if(RULE.radius_mi)n.push(`stay within ${RULE.radius_mi} mi of where the cart is registered`);if(RULE.daylight_only)n.push('daylight only');return n.length?' · '+n.join(' · '):''}
function setRule(){if(REG&&REG.general)RULES[REG.state]=GCMAnywhere.RULES;RULE=GCMRule.modeRule(RULES,REG,MODE);OTHER=GCMRule.modeRule(RULES,REG,MODE==='lsv'?'golf_cart':'lsv');vehUI();
 const rh=$('riskyHelp');if(rh)rh.textContent=riskyHelpText();const lg=$('lgOk');if(lg)lg.textContent=RULE.not_street_legal?'No roads (carts not street-legal)':RULE.designated_only?'Designated ≤'+RULE.max_posted:'Posted ≤'+RULE.max_posted;const ln=$('lgNo');if(ln)ln.textContent=RULE.not_street_legal?'Roads: avoid':GCMRule.nextBand(RULE.max_posted)+'+ mph / major: avoid'}
function vehUI(){const b=$('vehCart');if(!b)return;b.checked=MODE==='golf_cart';
 const title=$('vehTitle');if(title)title.textContent=GCMRule.modeTitle(REG,RULES);
 const law=GCMRule.ruleFor(RULES,REG,'golf_cart');const t=$('vehSub');if(t)t.textContent=GCMRule.modeSub(RULE,law)}
function setVeh(v){if(!GCMRule.VEHICLES.includes(v)||v===MODE)return;MODE=v;try{localStorage.setItem('gcm-veh',v)}catch(_){}if(REG&&REG.general){setRule();if(start&&end)route();return}if(REG){const id=REG.id;REG=null;loadRegion(id,true).then(()=>{if(start&&end)route()}).catch(()=>{})}else vehUI()}
window.setVeh=setVeh;
// re-read the saved vehicle (CarPlay's web view and the phone share localStorage); resolves true if it changed and data reloaded
window.vehSync=async()=>{let v=null;try{v=localStorage.getItem('gcm-veh')}catch(_){}if(!GCMRule.VEHICLES.includes(v)||v===MODE)return false;setVeh(v);await READY;for(let i=0;i<200&&!window.ready;i++)await new Promise(r=>setTimeout(r,50));return true};
window.addEventListener('storage',e=>{if(e.key==='gcm-veh')window.vehSync()});
function regionAt(lat,lng){let best=null,bd=80467;for(const r of REGIONS){if(r.hidden)continue;const b=r.bbox;if(lat>=b[0]&&lat<=b[2]&&lng>=b[1]&&lng<=b[3])return r;const d=hav([lng,lat],[r.center[1],r.center[0]]);if(d<bd){bd=d;best=r}}return best}
function resetData(){roadLoadGen++;roadNet.reset();resetRouteWorker();tileFailed=false;if(layer){layer.clearLayers();map.removeLayer(layer)}shown={};buckets={};loaded.clear();for(const k in loading)delete loading[k];nameAt=null;POIS=[];D=null;window.ready=false;READY=new Promise(r=>readyRes=r)}
async function loadRegion(id,keepView){const r=REGIONS.find(x=>x.id===id)||REGIONS[0];if(REG&&REG.id===r.id&&D)return;if(!keepView)clearR();resetData();REG=r;BASE='data/'+r.id+'/';window.REG=r;
 try{localStorage.setItem('gcm-region',r.id)}catch(_){}cityOther(false);legalChips(true);$('city').value=r.id;fitCity();setRule();$('sub').textContent='Loading roads…';
 if(!keepView)map.setView(r.center,r.zoom);
 fetch(BASE+'pois.json').then(x=>x.ok?x.json():[]).then(j=>{if(REG===r){POIS=j;if(window.gcmJoyride)window.gcmJoyride.refresh()}}).catch(()=>{});
 const j=await (await fetch(BASE+'index.json')).json();if(REG!==r)return;$('lgCart').style.display=j.meta.stats&&j.meta.stats.cartpath?'':'none';D={...j,segs:[],tileSet:new Set(j.meta.tiles)};readyRes();
 CHG=null;if(chgOn)showChg(true);GOLF=null;GOLFMAPS=null;golfFocus=null;if(golfOn)showGolf(true);$('dmeta').textContent='';/* sd-verified-badge:start */VER=null;if(r.id==='sd')fetch(BASE+'verified.json').then(x=>x.ok?x.json():null).then(v=>{if(REG!==r||!v)return;VER=v;$('dmeta').textContent=`Verified by 2 sources: ${Math.round(v.accuracy.share_by_length*100)}% of top-route roads, last verified ${fmtDate(v.date)}.`}).catch(()=>{});/* sd-verified-badge:end */draw();if(!keepView)clearR();else sync();await onMove();if(!window._mapOpenSent){window._mapOpenSent=1;try{const q=new URLSearchParams(location.search),ck=(document.cookie.match(/(?:^|; )gcm_rd=([a-z]+)/)||[])[1];let src=q.get('src')==='qr'?'qr':sessionStorage.getItem('gcm_from_landing')?'landing':/^\/(map\/)?[a-z0-9]+\/?$/.test(location.pathname)&&location.pathname!=='/map'?'share':'direct';sessionStorage.removeItem('gcm_from_landing');if(ck){track('redirect_to_map',{reason:ck});document.cookie='gcm_rd=; Max-Age=0; path=/'}track('map_open',{src,shop:q.get('shop')||undefined})}catch(_){}}window.ready=true;track('town_viewed',{how:window._regHow||'default'},window._trackOpts);window._regHow=null}window.loadRegion=loadRegion;
// ---- Report a road: form -> POST /api/road-report (gcm-reports review queue). The email draft is only the fallback if the post fails ----
const APPV='mr-2026.10.13',RPT_TO='max@golfcartmap.com';
let _rpOpen=0,_rpBusy=false;
function reportRoad(seg){seg=seg||window._rseg||{road:'(general)',ll:map.getCenter()};window._rseg=seg;map.closePopup();const dead=!!seg.dead;
 $('rpRoad').textContent=dead?'We couldn’t find a legal route between your start and end. Tell us which road we have wrong.':seg.road+(seg.sp?` · ${seg.sp} · ${seg.status}`:'');
 $('rpIssue').value=dead?'allow':seg.sp?'wrong_speed':'other';$('rpSpeed').value='';$('rpNotes').value='';$('rpContact').value='';$('rpHp').value='';
 $('rpPtsRow').style.display=dead?'block':'none';$('rpPts').checked=true;const m=$('rpMsg');m.style.display='none';m.textContent='';
 $('rpSend').style.display='';$('rpSend').disabled=false;$('rpSend').textContent='Send report';$('rpCancel').textContent='Cancel';_rpBusy=false;_rpOpen=Date.now();$('rpt').style.display='flex'}
window.reportRoad=reportRoad;
const ISS={wrong_speed:'Wrong speed limit',allow:'Should be open to carts',block:'Should be closed to carts',closed:'Road closed or doesn\u2019t exist',other:'Something else'};
function buildReport(seg,issue,speed,notes){const ll=seg.ll,z=map.getZoom(),lat=ll.lat.toFixed(5),lon=ll.lng.toFixed(5);
 const link=`https://golfcartmap.com/?r=${REG.id}&lat=${lat}&lon=${lon}&z=${Math.max(16,z)}`;
 const subject=`Golf Cart Maps road report: ${seg.road}`;
 const head=[`Issue: ${ISS[issue]||issue}`,speed?`Suggested speed: ${speed} mph`:null,`Region: ${REG.name}`,`Road: ${seg.road}${seg.hw?` (${seg.hw.replace('_',' ')})`:''}`,seg.seg?`Segment: ${seg.seg}`:null,`Location: ${lat}, ${lon}`,seg.sp?`Map shows: ${seg.sp} (${seg.src}), ${seg.status}`:null,`Mode: ${modeName()}`,`App version: ${APPV}`,`Map link: ${link}`,`OSM: https://www.openstreetmap.org/?mlat=${lat}&mlon=${lon}#map=19/${lat}/${lon}`].filter(Boolean).join('\n');
 let n=(notes||'').trim();const mk=n2=>`mailto:${RPT_TO}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(head+'\n\nNotes:\n'+(n2||'(none)'))}`;
 let url=mk(n);while(url.length>1800&&n.length){n=n.slice(0,Math.max(0,n.length-Math.ceil((url.length-1800)/3)-5))+'…';url=mk(n);if(n.length<3){n='';url=mk(n)}}
 return {subject,body:decodeURIComponent(url.split('&body=')[1]),url}}
window.buildReport=buildReport;
function rpSay(t){const m=$('rpMsg');m.textContent=t;m.style.display='block'}
async function sendReport(){if(_rpBusy)return;const issue=$('rpIssue').value,seg=window._rseg||{road:'(general)',ll:map.getCenter()};track('road_report_filed',{issue});
 const r=buildReport(seg,issue,$('rpSpeed').value,$('rpNotes').value);window.lastReport=r;   // the email draft: used only if the post fails
 const p=GCMRoadReport.payload({seg,issue,speed:$('rpSpeed').value,notes:$('rpNotes').value,contact:$('rpContact').value,hp:$('rpHp').value,region:REG&&REG.id,mode:MODE,app:APPV,built:D&&D.meta&&D.meta.generated,openedAt:_rpOpen,withPoints:$('rpPts').checked});
 window.lastReportPost=p;_rpBusy=true;$('rpSend').disabled=true;$('rpSend').textContent='Sending…';
 const res=await GCMRoadReport.send(p);_rpBusy=false;
 if(res.ok){rpSay('✅ Thanks! Your report went to the map team. Nothing on the map changes until a person checks it.');$('rpSend').style.display='none';$('rpCancel').textContent='Close';return}
 $('rpSend').disabled=false;$('rpSend').textContent='Send report';
 if(res.limited){rpSay('You’ve sent a few reports already. Please try again later.');return}
 rpSay('We couldn’t send that just now. Opening your email app so you can send it that way.');if(!window.NO_MAILTO)setTimeout(()=>{location.href=r.url},900)}
$('rpCancel').onclick=()=>{$('rpt').style.display='none'};
$('rpSend').onclick=()=>sendReport();
// Dead end: the route search found no legal route. One tap opens the report form with the search's start, end and region filled in.
function deadEndReport(){const a=start,b=end;if(!a||!b)return;const f={lat:a.lat,lon:a.lng},t={lat:b.lat,lon:b.lng};
 reportRoad({road:'(no legal route found)',ll:L.latLng((f.lat+t.lat)/2,(f.lon+t.lon)/2),dead:{from:f,to:t}})}
window.deadEndReport=deadEndReport;
$('rpGen').onclick=e=>{e.preventDefault();reportRoad({road:'(general problem)',ll:map.getCenter()})};

// Tappable markers: 44px hit area, cursor/touch-action set, and an explicit pointerup handler that opens the popup
// (iOS Safari can drop Leaflet's delegated click on small divIcons over the canvas renderer).
function tapMarker(m){m.on('add',()=>{const el=m.getElement();if(!el||el._tap)return;el._tap=1;let t0=null;
 L.DomEvent.on(el,'pointerdown',e=>{t0=[e.clientX,e.clientY];L.DomEvent.stopPropagation(e)});
 L.DomEvent.on(el,'pointerup',e=>{L.DomEvent.stopPropagation(e);if(t0&&Math.hypot(e.clientX-t0[0],e.clientY-t0[1])<12){m._tapAt=Date.now();m.openPopup()}t0=null});
 L.DomEvent.on(el,'click',e=>{L.DomEvent.stop(e);if(Date.now()-(m._tapAt||0)>600)m.openPopup()})});
 m.off('click',m._openPopup,m);return m}
window.tapMarker=tapMarker;
// Max t430u: html is read when each marker is drawn, not once at load, so a photo picked in Settings
// (Your map icon) shows on the nav puck without reloading the app.
const MeIcon=L.DivIcon.extend({createIcon(o){this.options.html=GCMFollow.DOT;return L.DivIcon.prototype.createIcon.call(this,o)}});
const meIcon=new MeIcon({className:'tapm',iconSize:[44,44],iconAnchor:[22,22]});
function meMarker(ll){return addM(tapMarker(L.marker(ll,{icon:meIcon,zIndexOffset:1000,keyboard:false}).bindPopup(()=>'<div class="cpop"><b>📍 You are here</b><div style="display:flex;gap:6px;margin-top:6px"><button class="pbtn" onclick="map.closePopup();setField(\'from\',{me:true})">Start here</button><button class="pbtn" onclick="map.closePopup();setField(\'to\',{me:true})">Go here</button></div><button class="pbtn rpt" onclick="window._rseg={road:\'(near my location)\',ll:myLL};reportRoad()">🚩 Report a problem here</button></div>',{autoPanPaddingTopLeft:L.point(10,DESK()?20:240)})))}
const addM=m=>m.addTo(map);
// ---- public EV chargers (DOE AFDC, Level 1/2 only), loaded lazily per region ----
let CHG=null,CHGR=null,chgOn=false,chgL=null;const esc=t=>String(t??'').replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
async function chargers(){if(CHG&&CHGR===REG)return CHG;const r=REG;if(r&&r.general){CHG=[];CHGR=r;return CHG}try{const j=await (await fetch(BASE+'chargers.json')).json();if(REG===r){CHG=j.stations;CHGR=r}}catch(_){CHG=[];CHGR=r}return CHG}
const CON={J1772:'J1772 (Level 2)',NEMA515:'120V outlet (5-15)',NEMA520:'120V outlet (5-20)',NEMA1450:'240V outlet (14-50)',TESLA:'Tesla',CHADEMO:'CHAdeMO',J1772COMBO:'CCS'};
function chgPop(c){return `<div class="cpop"><b>${esc(c.name)}</b><br>${esc(c.addr)}<br>🔌 ${c.con.map(x=>esc(CON[x]||x)).join(', ')}${c.l2?` · ${c.l2} L2 port${c.l2>1?'s':''}`:''}${c.l1?` · ${c.l1} L1`:''}<br>🕒 ${esc(c.hours||'Hours not listed')}${c.network&&c.network!=='Non-Networked'?`<br>${esc(c.network)}`:''}${c.price?`<br>💲 ${esc(c.price)}`:''}<div class="cn">Most golf carts and LSVs need a J1772 adapter or a regular 120V outlet. Call ahead; listing from DOE AFDC${c.confirmed?`, confirmed ${esc(c.confirmed)}`:''}.</div></div>`}
async function showChg(on){if(on&&window.PAY&&!PAY.unlocked()){PAY.sheet();return}chgOn=on;$('cChg').classList.toggle('on',on);if(chgL){map.removeLayer(chgL);chgL=null}if(!on)return;const list=await chargers();if(!chgOn)return;
 chgL=L.layerGroup(list.map(c=>tapMarker(L.marker([c.lat,c.lon],{icon:L.divIcon({className:'tapm',html:'<div class="chg">🔌</div>',iconSize:[44,44],iconAnchor:[22,22]})}).bindPopup(chgPop(c),{autoPanPaddingTopLeft:L.point(10,DESK()?20:240)})))).addTo(map)}
window.showChg=showChg;
let GOLF=null,GOLFR=null,golfOn=true,golfL=null,GOLFMAPS=null,GOLFMAPSR=null,golfMapL=null,golfSample=null,golfFocus=null;
const GOLF_FLAG='<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#fff" d="M6 2h2v20H6zm2 1h11l-2.4 4.2L19 12H8z"/></svg>';
const GOLFMAP_ZOOM=14;
const GOLFMAP_VIEW_ZOOM=16;
const GOLFMAP_VIEW_MAX=17;
function golfTone(p){return p==='allowed'?'ok':p==='fleet_only'?'fleet':'unk'}
function golfBadge(p){return p==='allowed'?'Personal carts allowed':p==='fleet_only'?'Fleet carts only':p==='private_members_only'?'Private / members only':'Policy not confirmed, call the course'}
function golfPaid(){return !window.PAY||PAY.mapOpen()}
function golfOpen(c){return GCMGolf.courseOpen(c,golfSample,golfPaid())}
async function golfCourses(){if(GOLF&&GOLFR===REG)return GOLF;const r=REG;if(r&&r.general){GOLF=[];GOLFR=r;golfSample=null;return GOLF}try{const j=await (await fetch(BASE+'golf.json')).json();if(REG===r){GOLF=j.courses||[];GOLFR=r;golfSample=GCMGolf.sampleId(GOLF,GOLFMAPS&&GOLFMAPSR===r?GCMGolf.mappedIds(GOLFMAPS):[])}}catch(_){GOLF=[];GOLFR=r;golfSample=null}return GOLF}
async function golfMaps(){if(GOLFMAPS&&GOLFMAPSR===REG)return GOLFMAPS;const r=REG;if(!r||r.general){GOLFMAPS={mapped:[],courses:{}};GOLFMAPSR=r;return GOLFMAPS}try{const res=await fetch(BASE+'golf_maps.json');const j=res.ok?await res.json():{mapped:[],courses:{}};if(REG===r){GOLFMAPS=j&&j.courses?j:{mapped:[],courses:{}};GOLFMAPSR=r;if(GOLF)golfSample=GCMGolf.sampleId(GOLF,GCMGolf.mappedIds(GOLFMAPS))}}catch(_){if(REG===r){GOLFMAPS={mapped:[],courses:{}};GOLFMAPSR=r}}return GOLFMAPS}
function golfDist(c){if(!myLL||!Number.isFinite(+c.lat)||!Number.isFinite(+c.lon))return '';const mi=map.distance(myLL,[+c.lat,+c.lon])/1609.34;return mi<0.1?'Nearby':(mi<10?mi.toFixed(1):Math.round(mi))+' mi away'}
function golfLockedRows(){return '<div class="glock"><div class="glockr"><span>Personal-cart policy</span><b>Locked</b></div><div class="glockr"><span>Trail fee and tire rules</span><b>Locked</b></div><div class="glockr"><span>Hole and cart-path map</span><b>Preview locked</b></div></div>'}
function golfPop(c){const open=golfOpen(c),sample=!golfPaid()&&c.id===golfSample,tone=golfTone(c.personal_cart_policy);const bits=[`<div class="cpop gpop${open?'':' gtease'}"><b>${esc(c.name)}</b>`];
 const dist=golfDist(c);if(dist)bits.push(`<div class="gdist">${esc(dist)}</div>`);
 if(sample)bits.push('<div class="gsample">Free sample course</div>');
 if(!open){bits.push(golfLockedRows());bits.push('<button type="button" class="pbtn gunlock">Unlock all courses for $1/mo</button>');bits.push('<button type="button" class="pbtn gdir">Directions</button></div>');return bits.join('')}
 bits.push(`<br><span class="gbadge ${tone}">${esc(golfBadge(c.personal_cart_policy))}</span>`);
 if(c.tire_rules)bits.push(`<br>Tires: ${esc(c.tire_rules)}`);
 if(c.trail_fee)bits.push(`<br>Trail fee: ${esc(c.trail_fee)}`);
 if(c.cart_parking_available===true)bits.push('<br>Cart parking available');else if(c.cart_parking_available===false)bits.push('<br>Cart parking not available');
 const links=[];if(c.phone){const tel=String(c.phone).replace(/[^\d+]/g,'');links.push(tel?`<a href="tel:${esc(tel)}">${esc(c.phone)}</a>`:esc(c.phone))}
 if(c.website&&/^https?:\/\//i.test(c.website))links.push(`<a href="${esc(c.website)}" target="_blank" rel="noopener">Website</a>`);
 if(links.length)bits.push('<br>'+links.join(' · '));
 if(c.source_url&&/^https?:\/\//i.test(c.source_url))bits.push(`<div class="cn">Source: <a href="${esc(c.source_url)}" target="_blank" rel="noopener">course page</a>${c.checked_date?', checked '+esc(fmtDate(c.checked_date)):''}.</div>`);
 bits.push('<button type="button" class="pbtn gmap">View course map</button>');
 bits.push('<button type="button" class="pbtn gdir">Directions</button></div>');return bits.join('')}
function goGolf(c){map.closePopup();const ll=L.latLng(+c.lat,+c.lon);if(!from||(from.ll&&from.ll.distanceTo(ll)<20)){if(myLL)from={me:true};else{from=null;locate()}}setField('to',{ll,label:c.name})}
function golfUnlock(){if(window.PAY)PAY.mapSheet()}
function golfLatLngs(pts){return (pts||[]).map(p=>[p[1],p[0]])}
function golfHoleAt(h){const pts=h.pts||[];if(!pts.length)return null;const mid=pts[Math.floor(pts.length/2)];return [mid[1],mid[0]]}
function clearGolfMaps(){if(golfMapL){map.removeLayer(golfMapL);golfMapL=null}}
const golfDraw=L.svg({padding:0.4});
function golfFeatBox(feat,c){return GCMGolf.courseBox(feat,c)||[+c.lat-0.008,+c.lon-0.008,+c.lat+0.008,+c.lon+0.008]}
function golfInView(box){const b=map.getBounds();return !(box[2]<b.getSouth()||box[0]>b.getNorth()||box[3]<b.getWest()||box[1]>b.getEast())}
function golfMinZoom(){return golfFocus?13:GOLFMAP_ZOOM}
function golfPad(){const T=$('top'),S=$('sheet');const tb=T?Math.ceil(T.getBoundingClientRect().bottom)+8:28;let left=24,right=56,top=Math.max(24,tb),bot=28;if(S){const r=S.getBoundingClientRect();if(DESK())left=Math.max(24,Math.ceil(r.right)+12);else bot=Math.max(28,Math.ceil(innerHeight-r.top)+12)}
 const maxX=Math.max(16,Math.floor((innerWidth-80)/2)),maxY=Math.max(16,Math.floor((innerHeight-80)/2));return{tl:[Math.min(left,maxX),Math.min(top,maxY)],br:[Math.min(right,maxX),Math.min(bot,maxY)]}}
function golfPanToVisible(ll){const pad=golfPad(),size=map.getSize();const vis=L.point(pad.tl[0]+(size.x-pad.tl[0]-pad.br[0])/2,pad.tl[1]+(size.y-pad.tl[1]-pad.br[1])/2);const mid=size.divideBy(2);const dest=map.latLngToContainerPoint(ll).subtract(vis.subtract(mid));map.panTo(map.containerPointToLatLng(dest),{animate:false})}
async function paintGolfMaps(){if(!golfOn){clearGolfMaps();return}if(map.getZoom()<golfMinZoom()){clearGolfMaps();return}const list=await golfCourses();const maps=await golfMaps();if(!golfOn||map.getZoom()<golfMinZoom())return;clearGolfMaps();
 const layers=[];for(const c of list){if(!golfOpen(c))continue;const raw=maps.courses&&maps.courses[c.id];if(!GCMGolf.hasGeometry(raw))continue;const feat=GCMGolf.courseFeat(raw);if(!golfInView(golfFeatBox(feat,c)))continue;
  for(const line of feat.paths||[]){const ll=golfLatLngs(line);layers.push(L.polyline(ll,{renderer:golfDraw,className:'gpath-case',color:'#ffffff',weight:6.2,opacity:.95,interactive:false,lineCap:'round',lineJoin:'round'}));layers.push(L.polyline(ll,{renderer:golfDraw,className:'gpath',color:'#00d4ea',weight:3.2,opacity:1,interactive:false,lineCap:'round',lineJoin:'round'}))}
  for(const h of feat.holes||[]){const ll=golfHoleAt(h);if(!ll)continue;layers.push(L.marker(ll,{interactive:false,keyboard:false,icon:L.divIcon({className:'ghole',html:'<span>'+esc(String(h.n))+'</span>',iconSize:[26,26],iconAnchor:[13,13]})}))}}
 golfMapL=L.layerGroup(layers).addTo(map)}
async function viewGolfMap(c){map.closePopup();golfFocus=c&&c.id||null;setBasemap('sat');if(!DESK())try{setSnap('collapsed')}catch(_){}

 await golfMaps();const feat=GCMGolf.courseFeat(GOLFMAPS&&GOLFMAPS.courses&&GOLFMAPS.courses[c.id]);const box=golfFeatBox(feat,c);const pad=golfPad();
 map.fitBounds([[box[0],box[1]],[box[2],box[3]]],{maxZoom:GOLFMAP_VIEW_MAX,paddingTopLeft:pad.tl,paddingBottomRight:pad.br,animate:false});
 if(map.getZoom()<GOLFMAP_VIEW_ZOOM){const mid=GCMGolf.courseCenter(box)||[+c.lat,+c.lon];map.setView(mid,GOLFMAP_VIEW_ZOOM,{animate:false});golfPanToVisible(L.latLng(mid[0],mid[1]))}
 else if(map.getZoom()>GOLFMAP_VIEW_MAX)map.setZoom(GOLFMAP_VIEW_MAX,{animate:false});
 await paintGolfMaps()}
function golfPinClass(c){const paid=golfPaid();if(!paid)return 'gpin soft'+(c.id===golfSample?' sample':'');return 'gpin '+golfTone(c.personal_cart_policy)}
async function showGolf(on){golfOn=on;const b=$('cGolf');if(b){b.classList.toggle('on',on);b.setAttribute('aria-pressed',on?'true':'false')}if(golfL){map.removeLayer(golfL);golfL=null}if(!on){golfFocus=null;clearGolfMaps();return}const list=await golfCourses();if(!golfOn)return;
 golfL=L.layerGroup(list.filter(c=>Number.isFinite(+c.lat)&&Number.isFinite(+c.lon)).map(c=>{const m=L.marker([+c.lat,+c.lon],{icon:L.divIcon({className:'tapm',html:'<div class="'+golfPinClass(c)+'" data-id="'+esc(c.id)+'">'+GOLF_FLAG+'</div>',iconSize:[44,44],iconAnchor:[22,22]})});
  m.bindPopup(()=>golfPop(c),{autoPanPaddingTopLeft:L.point(10,DESK()?20:240),maxWidth:280});m.on('popupopen',e=>{const root=e.popup.getElement();if(!root)return;L.DomEvent.disableClickPropagation(root);const dir=root.querySelector('.gdir');if(dir)dir.onclick=ev=>{L.DomEvent.stop(ev);goGolf(c)};const un=root.querySelector('.gunlock');if(un)un.onclick=ev=>{L.DomEvent.stop(ev);map.closePopup();golfUnlock()};const vm=root.querySelector('.gmap');if(vm)vm.onclick=ev=>{L.DomEvent.stop(ev);viewGolfMap(c)};if(golfOpen(c))golfMaps().then(()=>paintGolfMaps())});return tapMarker(m)})).addTo(map);paintGolfMaps()}
window.showGolf=showGolf;window.goGolf=goGolf;window.viewGolfMap=viewGolfMap;window.paintGolfMaps=paintGolfMaps;
map.on('zoomend moveend',()=>{if(golfOn)paintGolfMaps()});
function popOpts(){const T=document.getElementById('top'),S=document.getElementById('sheet'),H=innerHeight,W=innerWidth;const tb=T?T.getBoundingClientRect().bottom:0;let left=10,bot=10;const WD=matchMedia(window.WIDE_MQ||'(min-width:900px)').matches;if(S){const r=S.getBoundingClientRect();if(WD)left=Math.max(10,r.right+10);else bot=Math.max(10,H-r.top+10)}return{autoPan:true,autoPanPaddingTopLeft:L.point(left,WD?10:tb+12),autoPanPaddingBottomRight:L.point(10,bot),maxWidth:Math.min(300,W-40)}}window.popOpts=popOpts;function fitCity(){const s=$('city');if(!s||s.selectedIndex<0)return;const r=(typeof REGIONS!=='undefined'&&REGIONS||[]).find(x=>x.id===s.value);$('cityLbl').textContent=r?r.short:s.options[s.selectedIndex].text}window.fitCity=fitCity;addEventListener('resize',fitCity);document.fonts&&document.fonts.ready.then(fitCity);function setMenu(o){if(!o)return;try{setSnap('full')}catch(_){}setTimeout(()=>$('setPanel').scrollIntoView({block:'nearest'}),50)}window.setMenu=setMenu;$('whatRisky').onclick=e=>{e.preventDefault();setMenu(false);riskyWarn()};$('cChg').onclick=()=>showChg(!chgOn);$('cGolf').onclick=()=>showGolf(!golfOn);
function nearestChg(ll){if(!CHG||!ll)return null;let b=null,bd=1e18;for(const c of CHG){const d=map.distance(ll,[c.lat,c.lon]);if(d<bd){bd=d;b=c}}return b&&{c:b,mi:bd/1609.34}}
// ---- clean per-city URLs: /naples etc. ----
const SLUG={'sd':'sandiego','villages':'villages','ptc':'peachtreecity','hhi':'hiltonhead','myrtle':'myrtlebeach','chs':'charleston','30a':'30a','gulfshores':'gulfshores','portaransas':'portaransas','suncity':'suncity','coachella':'coachella','naples':'naples','goldenisles':'stsimons','tybee':'tybee','galveston':'galveston','ocoast':'occoast','annamaria':'annamaria','putinbay':'putinbay','southpadre':'southpadre','siesta':'siestakey','destin':'destin','pcb':'panamacitybeach','staug':'staugustine','amelia':'ameliaisland','nocatee':'nocatee','keywest':'keywest','suncitycenter':'suncitycenter','lwr':'lakewoodranch','bhi':'southport','obx':'outerbanks','southbay':'southbay','avalon':'catalina','rockport':'rockport','wailea':'wailea','kaanapali':'kaanapali','poipu':'poipu','waikoloa':'waikoloa','kailua':'kailua','oob':'oldorchardbeach','ocnj':'oceancitynj','lbi':'lbi','fmb':'fortmyersbeach','fortmyers':'fortmyers','sanibel':'sanibel','capemay':'capemay','topsail':'topsail','carolinabeach':'carolinabeach','emeraldisle':'emeraldisle','clearwater':'clearwater','stpete':'stpetebeach','newport':'newportbeach','pensacola':'pensacolabeach','brunswick':'brunswickislands','crystalbeach':'crystalbeach','padre':'padreisland','bocagrande':'bocagrande','pawleys':'pawleysisland','dauphin':'dauphinisland','stgeorge':'stgeorgeisland','capesanblas':'capesanblas','delbeaches':'delawarebeaches','edisto':'edisto','nsb':'newsmyrnabeach','kelleys':'kelleysisland','chincoteague':'chincoteague','greenwich':'greenwich','tyrone':'tyrone','fayetteville':'fayetteville','senoia':'senoia','conyers':'conyers','augusta':'augusta','euharlee':'euharlee','stmarys':'stmarys','lowerkeys':'lowerkeys','cocoabeach':'cocoabeach','venice':'venice','fairhope':'fairhope','ocracoke':'ocracoke','dadecity':'dadecity','mountdora':'mountdora','pinehurst':'pinehurst','beaufort':'beaufort','portroyal':'portroyal','georgetown':'georgetown','horseshoebay':'horseshoebay','surfside':'surfside','colonialbeach':'colonialbeach','flaglerbeach':'flaglerbeach','oriental':'oriental','celina':'celina','capecharles':'capecharles','sunlakes':'sunlakes','morrobay':'morrobay','pismo':'pismo','howey':'howey','apalachicola':'apalachicola','cedarkey':'cedarkey','islamorada':'islamorada','keylargo':'keylargo','crystalriver':'crystalriver','traversecity':'traversecity','holland':'holland','mystic':'mystic','boothbay':'boothbay','jaxbeaches':'jaxbeaches','atlanticcity':'atlanticcity','scottsdale':'scottsdale','madison':'madison','newportri':'newportri','healdsburg':'healdsburg','grandstrand':'grandstrand','weatherford':'weatherford','midlothian':'midlothian','roanoke':'roanoke','fortworthnw':'fortworth','haltomcity':'haltomcity','celinatx':'celinatx','littleelm':'littleelm','plano':'plano','irving':'irving','collinsville':'collinsville','ponder':'ponder','krum':'krum','sanantonion':'sanantonio','sanantonios':'southsanantonio','sanantoniow':'westsanantonio','libertyhill':'libertyhill','austinnw':'austin','lakeway':'lakeway','georgetowntx':'georgetowntx','kyle':'kyle','newbraunfels':'newbraunfels','conroe':'conroe','montgomerytx':'montgomerytx','magnolia':'magnolia','tomball':'tomball','katy':'katy','chappellhill':'chappellhill','hempstead':'hempstead','boyntonbeach':'boyntonbeach','wellington':'wellington','ftlauderdale':'fortlauderdale','miami':'miami','portstlucie':'portstlucie','stuart':'stuart','jupiter':'jupiter','okeechobee':'okeechobee','charlotte':'charlotte','fortmill':'fortmill','denvernc':'denvernc','mooresville':'mooresville','lancastersc':'lancastersc','gastonia':'gastonia','yorksc':'yorksc','chinagrove':'chinagrove','chino':'chino','ranchocucamonga':'ranchocucamonga','sangabriel':'sangabriel','riverside':'riverside','corona':'corona','costamesa':'costamesa','longbeach':'longbeach','groverbeach':'groverbeach','tempe':'tempe','gilbert':'gilbert','queencreek':'queencreek','apachejunction':'apachejunction','casagrande':'casagrande','pinellaspark':'pinellaspark','bradenton':'bradenton','landolakes':'landolakes','brooksville':'brooksville','rockledge':'rockledge','palmbay':'palmbay','foley':'foley','frankford':'frankford','brunswickga':'brunswickga','beaufortnc':'beaufortnc','oibmainland':'oceanislemainland','beaumont':'beaumont','harlingen':'harlingen','saintjo':'saintjo','bridgecity':'bridgecity','leaguecity':'leaguecity','greenvilletx':'greenvilletx','canyontx':'canyontx','longview':'longview','lubbock':'lubbock','midlandtx':'midlandtx','bastrop':'bastrop','corpuschristi':'corpuschristi','victoriatx':'victoriatx','sanangelo':'sanangelo','tooltx':'tooltx','tyler':'tyler','thousandoaks':'thousandoaks','tracy':'tracy','auburnca':'auburnca','danvilleca':'danvilleca','ventura':'ventura','gilroy':'gilroy','redwoodcity':'redwoodcity','citrusheights':'citrusheights','middletownca':'middletownca','copperopolis':'copperopolis','modesto':'modesto','bakersfield':'bakersfield','murrieta':'murrieta','madera':'madera','santaclarita':'santaclarita','sebring':'sebring','dundee':'dundee','crawfordville':'crawfordville','jacksonvillew':'westjacksonville','ocala':'ocala','portcharlotte':'portcharlotte','jacksonvilles':'southjacksonville','poinciana':'poinciana','puntagorda':'puntagorda','auburndale':'auburndale','clermont':'clermont','greenwoodsc':'greenwoodsc','boilingsprings':'boilingsprings','mccormick':'mccormick','greenvillesc':'greenvillesc','goosecreek':'goosecreek','summerville':'summerville','ravenel':'ravenel','easley':'easley','greer':'greer','thomasvillega':'thomasvillega','athensga':'athensga','dallasga':'dallasga','savannah':'savannah','macon':'macon','waynesboroga':'waynesboroga','dawsonville':'dawsonville','alpharetta':'alpharetta','bloomingdalega':'bloomingdalega','lakehavasucity':'lakehavasucity','prescott':'prescott','tucson':'tucson','yuma':'yuma','showlow':'showlow','tucsonnw':'tucsonnw','youngsville':'youngsville','winstonsalem':'winstonsalem','norwoodnc':'norwoodnc','doverde':'doverde','commercecity':'commercecity','haydenid':'haydenid','starid':'starid','twinfalls':'twinfalls','amboyil':'amboyil','fairburyil':'fairburyil','forsythil':'forsythil','fultonil':'fultonil','glencarbon':'glencarbon','mahomet':'mahomet','charlestownin':'charlestownin','edinburghin':'edinburghin','fremontin':'fremontin','lintonin':'lintonin','greatbend':'greatbend','iolaks':'iolaks','wichitae':'eastwichita','wichitaw':'westwichita','smithsgrove':'smithsgrove','batonrouge':'batonrouge','hammondla':'hammondla','mandeville':'mandeville','mindenla':'mindenla','newiberia':'newiberia','pearlriverla':'pearlriverla','thibodaux':'thibodaux','woodworth':'woodworth','jacksonmi':'jacksonmi','metamorami':'metamorami','chisagocity':'chisagocity','cokato':'cokato','elginmn':'elginmn','lacrescent':'lacrescent','saukcentre':'saukcentre','branson':'branson','camdenton':'camdenton','grainvalley':'grainvalley','harrisonville':'harrisonville','nixa':'nixa','reedsspring':'reedsspring','stcharlesmo':'stcharlesmo','jamestownnd':'jamestownnd','gering':'gering','lincolnne':'lincolnne','plainviewne':'plainviewne','eppingnh':'eppingnh','bayvillenj':'bayvillenj','albuquerquew':'westalbuquerque','albuquerquen':'northalbuquerque','lasvegas':'lasvegas','pahrump':'pahrump','canandaigua':'canandaigua','commack':'commack','fortann':'fortann','allianceoh':'allianceoh','archbold':'archbold','youngstownoh':'youngstownoh','bixby':'bixby','edmond':'edmond','poteau':'poteau','sapulpa':'sapulpa','bendor':'bendor','portlande':'eastportland','hatfieldpa':'hatfieldpa','leola':'leola','longpond':'longpond','siouxfalls':'siouxfalls','summerset':'summerset','stgeorgeut':'stgeorgeut','bracey':'bracey','fredericksburgva':'fredericksburgva','gloucesterva':'gloucesterva','northdinwiddie':'northdinwiddie','kennewick':'kennewick','seattles':'southseattle','spokanevalley':'spokanevalley','sumas':'sumas','auburnal':'auburnal','decatural':'decatural','gadsden':'gadsden','huntsville':'huntsville','prattville':'prattville','remlap':'remlap','tuscaloosa':'tuscaloosa','baystlouis':'baystlouis','biloxi':'biloxi','byram':'byram','hattiesburg':'hattiesburg','passchristian':'passchristian','poplarville':'poplarville','tupelo':'tupelo','crossville':'crossville','dandridge':'dandridge','franklintn':'franklintn','gallatin':'gallatin','lebanontn':'lebanontn','murfreesboro':'murfreesboro','nashville':'nashville','fortsmith':'fortsmith','northlittlerock':'northlittlerock','springdale':'springdale','texarkana':'texarkana','belgrade':'belgrade','greatfalls':'greatfalls','kalispell':'kalispell','missoula':'missoula','casper':'casper','pleasantville':'pleasantville','leesburg':'leesburg','evans':'evans','hotsprings':'hotsprings','orangepark':'orangepark','sneadsferry':'sneadsferry','lakegeneva':'lakegeneva','fennville':'fennville','inverness':'inverness','webster':'webster','rocklin':'rocklin','chocowinity':'chocowinity','goldsboro':'goldsboro','hollysprings':'hollysprings','kenly':'kenly','westend':'westend','carrollton':'carrollton','covington':'covington','douglasville':'douglasville','kingsland':'kingsland','oakwood':'oakwood','stonemountain':'stonemountain','branchville':'branchville','waretown':'waretown','boynecity':'boynecity','kalkaska':'kalkaska','kimball':'kimball','muskegon':'muskegon','appleton':'appleton','deforest':'deforest','easttroy':'easttroy','fonddulac':'fonddulac','oxfordwi':'oxfordwi','congers':'congers','lakegeorge':'lakegeorge','newportnews':'newportnews','kentuckylake':'kentuckylake','saco':'saco','wareham':'wareham','branford':'branford','brookfield':'brookfield','newhartford':'newhartford','bownh':'bownh','ossipee':'ossipee','woonsocket':'woonsocket','attica':'attica'};const slugOf=id=>SLUG[id]||id;
function idFromPath(){const s=location.pathname.replace(/^\/+|\/+$/g,'').toLowerCase().replace(/^map(\/|$)/,'').replace(/\.html$/,'').replace(/^index$/,''); // the map lives at /map and /map/<slug> (old /<slug> links still work)
if(!s)return '';for(const k in SLUG)if(SLUG[k]===s)return k;return null}
function setURL(id,push){if(location.protocol!=='http:'&&location.protocol!=='https:'||/^(capacitor|ionic)/.test(location.protocol))return;const p='/map/'+slugOf(id);if(location.pathname===p)return;const u=p+location.search.replace(/([?&])r=[^&]*&?/,'$1').replace(/[?&]$/,'')+location.hash;try{history[push?'pushState':'replaceState']({r:id},'',u)}catch(_){}}
window.addEventListener('popstate',()=>{const id=idFromPath();window._regHow='link';loadRegion(id||'sd')});
$('city').onchange=e=>{setURL(e.target.value,true);window._regHow='picker';loadRegion(e.target.value)};
(async()=>{const q=new URLSearchParams(location.search).get('r');[REGIONS,RULES]=await Promise.all([fetch('data/regions.json').then(r=>r.json()),fetch('data/rules.json').then(r=>r.json())]);
 $('city').innerHTML=GCMRegions.pickerList(REGIONS,q,!!window.GCM_IOS).map(o=>`<option value="${o.id}">${o.text}</option>`).join('');  // A-Z (city chip in the top row)
 let saved=null;try{saved=localStorage.getItem('gcm-region')}catch(_){}
 const pid=idFromPath();let anyAt=null,id=(pid&&REGIONS.some(r=>r.id===pid))?pid:(pid===null)?'sd':(q&&REGIONS.some(r=>r.id===q))?q:(saved&&REGIONS.some(r=>r.id===saved&&!r.hidden))?saved:null;
 if(!id&&navigator.permissions&&navigator.geolocation){try{const p=await navigator.permissions.query({name:'geolocation'});if(p.state==='granted'){const pos=await new Promise((ok,no)=>navigator.geolocation.getCurrentPosition(ok,no,{timeout:4000,maximumAge:600000}));const r=regionAt(pos.coords.latitude,pos.coords.longitude);if(r)id=r.id;else if(GCMAnywhere.inUS(pos.coords.latitude,pos.coords.longitude))anyAt=L.latLng(pos.coords.latitude,pos.coords.longitude)}}catch(_){}}
 const how0=(pid&&id===pid)||(q&&id===q)?'link':(saved&&id===saved)?'restore':id?'auto':'default';
 if(!window._regHow)window._regHow=how0;const P=new URLSearchParams(location.search),la=+P.get('lat'),lo=+P.get('lon');
 if(anyAt&&!(la&&lo))await loadGeneral(anyAt);else{await loadRegion(id||'sd');if(!REG.hidden)setURL(REG.id,false)}
 if(la&&lo){const ll=L.latLng(la,lo);if(!covers(ll))await fitArea([ll]);map.setView(ll,+P.get('z')||17)}try{window.gcmPartnerOverlayDone=Promise.resolve(window.gcmPartnerOverlay?.(P)).catch(()=>false);await window.gcmPartnerOverlayDone}catch(_){}  // qrpopup.js waits for gcmPartnerOverlayDone before deciding the QR map lock
 try{if(window.GCMShopCard&&!P.get('partner'))GCMShopCard.run({params:P,fetchJSON:u=>fetch(u).then(r=>{if(!r.ok)throw new Error(r.status);return r.json()}),region:()=>REG,inRegion:(la,lo)=>covers(L.latLng(la,lo)),locate:pos=>locate(pos),note:t=>{$('sub').textContent=t},doc:document,ss:(()=>{try{return sessionStorage}catch(_){return null}})(),geo:navigator.geolocation})}catch(_){}})();  // shop QR card (shopcard.js)
// Partner overlay: when /map?partner=<slug>&code=… unlocks, lock the city chip and draw larger affiliate pins + experience stops.
window.gcmPartnerOverlay=async function(P){
  const slug=P.get('partner'),code=(P.get('code')||'').trim();
  if(slug&&window.GCMRouteLimit)try{GCMRouteLimit.grantPartner(localStorage,slug)}catch(e){}
  if(!slug||!code)return;
  const r=await fetch((window.GCM_NATIVE?'https://golfcartmap.com':'')+'/api/partner/public/'+encodeURIComponent(slug)+'/unlock?code='+encodeURIComponent(code));
  if(!r.ok)return false; const j=await r.json(); if(!j.unlocked||!j.shop)return false;  // false/true: qrpopup.js shows whether a typed code worked
  try{localStorage.setItem('gcm_partner_access',JSON.stringify({slug,code:j.code||code,at:Date.now(),shop:j.shop,experiences:j.experiences,affiliates:j.affiliates,booking:j.booking||null}))}catch(_){}  // CarPlay Experiences
  try{if(j.grant)localStorage.setItem('gcm_partner_grant:'+slug,j.grant)}catch(_){}

  if(j.shop.region_id&&j.shop.region_id!==REG.id){window._regHow='partner';await loadRegion(j.shop.region_id,true)}
  const city=$('city'); if(city){city.disabled=true;city.title="Locked to this rental shop's city"}
  const g=L.layerGroup().addTo(map),bounds=[];
  (j.affiliates||[]).forEach(a=>{const ic=L.divIcon({className:'',html:'<div style="width:36px;height:36px;border-radius:50%;background:#fff;border:3px solid #f59e0b;display:flex;align-items:center;justify-content:center;font-size:16px;box-shadow:0 3px 10px #0004;font-weight:800">★</div>',iconSize:[36,36],iconAnchor:[18,18]});
    L.marker([a.lat,a.lon],{icon:ic,zIndexOffset:800}).addTo(g).bindPopup('<b>'+String(a.name||'').replace(/[<>&]/g,s=>({ '<':'&lt;','>':'&gt;','&':'&amp;' }[s]))+'</b><br>'+String(a.offer||'')+(a.coupon?'<br>Coupon: <code>'+a.coupon+'</code>':'')); bounds.push([a.lat,a.lon])});
  ((j.experiences||[])[0]?.stops||[]).forEach((s,i)=>{const ic=L.divIcon({className:'',html:'<div style="width:28px;height:28px;border-radius:50% 50% 50% 0;transform:rotate(-45deg);background:#14b8c4;border:3px solid #fff;box-shadow:0 2px 8px #0004;display:flex;align-items:center;justify-content:center"><span style="transform:rotate(45deg);color:#fff;font:800 12px Nunito">'+(i+1)+'</span></div>',iconSize:[28,28],iconAnchor:[14,28]});
    L.marker([s.lat,s.lon],{icon:ic,zIndexOffset:900}).addTo(g).bindPopup('<b>'+(i+1)+'. '+String(s.label||'')+'</b>'); bounds.push([s.lat,s.lon])});
  if(bounds.length)try{map.fitBounds(bounds,{padding:[40,40],maxZoom:15})}catch(_){}
  const tip=document.createElement('div'); tip.id='partnerTip'; tip.style.cssText='position:absolute;left:50%;transform:translateX(-50%);top:10px;z-index:500;background:#0b3c50;color:#fff;padding:8px 12px;border-radius:12px;font:700 13px Nunito;box-shadow:0 4px 14px #0005';
  tip.textContent=(j.shop.name||'Partner')+' · partner offers (★) and experience stops'; document.body.appendChild(tip);
  window.gcmPartnerShop=true;
  return true;
};


// ---- bottom sheet: pointer-driven, translateY snapping ----
const sheet=$('sheet'),shead=$('shead');let snap='full';
function vh(){return window.innerHeight}
const WIDE_MQ='(min-width:900px),(min-width:600px) and (min-height:600px)';window.WIDE_MQ=WIDE_MQ;const DESK=()=>matchMedia(WIDE_MQ).matches;
function sizeSheet(){sheet.style.height=DESK()?'':Math.round(vh()*0.85)+'px'}
function snaps(){const H=sheet.offsetHeight,c=Math.max(0,H-shead.offsetHeight-6);if(DESK())return{full:0,half:0,collapsed:c};return{full:0,half:Math.max(0,H-vh()*0.35),collapsed:c}}
let curY=0;
function place(y){curY=y;sheet.style.transform=`translate3d(0,${y}px,0)`;const vis=sheet.offsetHeight-y;
 const locBot=DESK()?24:(vis+14);$('loc').style.bottom=locBot+'px';if(window.gcmJoyride)window.gcmJoyride.place();$('chev').textContent=snap==='collapsed'?'⌃':'⌄'}
function setSnap(n){snap=n;place(snaps()[n])}
window.setSnap=setSnap;window.getSnap=()=>snap;
const ORDER=['collapsed','half','full'];
let drag=null;
function ds(y,id){drag={y0:y,t0:Date.now(),start:curY,moved:false,id};sheet.classList.add('drag')}
function dm(y){if(!drag)return;const d=y-drag.y0;if(Math.abs(d)>6)drag.moved=true;const S=snaps();place(Math.min(S.collapsed,Math.max(0,drag.start+d)))}
function de(y){if(!drag)return;const d=y-drag.y0,v=d/Math.max(1,Date.now()-drag.t0),moved=drag.moved;drag=null;sheet.classList.remove('drag');
 if(!moved){setSnap(ORDER[(ORDER.indexOf(snap)+1)%3]);return}
 const S=snaps();let best=Object.keys(S).reduce((a,b)=>Math.abs(S[a]-curY)<Math.abs(S[b]-curY)?a:b);
 if(best===snap&&Math.abs(v)>0.3){const i=ORDER.indexOf(snap)+(v>0?-1:1);best=ORDER[Math.max(0,Math.min(2,i))]}setSnap(best)}
const isBtn=e=>e.target.closest&&e.target.closest('#chev,#joyPill,#tileRetry,#anyRetry,#deadRpt,#tryLsv,#allowRisky');  // header buttons must stay tappable without cycling the sheet
if(window.PointerEvent){
 shead.addEventListener('pointerdown',e=>{if(isBtn(e))return;e.preventDefault();try{shead.setPointerCapture(e.pointerId)}catch(_){}ds(e.clientY,e.pointerId)},{passive:false});
 shead.addEventListener('pointermove',e=>{if(drag){e.preventDefault();dm(e.clientY)}},{passive:false});
 shead.addEventListener('pointerup',e=>{if(drag){e.preventDefault();de(e.clientY)}},{passive:false});
 shead.addEventListener('pointercancel',e=>{if(drag)de(e.clientY)});
}
// touch fallback: just block native scroll/bounce on header
shead.addEventListener('touchstart',e=>{if(!isBtn(e))e.preventDefault()},{passive:false});
shead.addEventListener('touchmove',e=>e.preventDefault(),{passive:false});
$('chev').addEventListener('click',e=>{e.stopPropagation();setSnap(snap==='collapsed'?'half':'collapsed')});
L.DomEvent.disableClickPropagation(sheet);L.DomEvent.disableScrollPropagation(sheet);
map.on('click',()=>{if(!routeG&&!from&&snap!=='collapsed')setSnap('collapsed')});
// Fold/unfold (iPhone Duo), rotation, split view: keep the map sized to its box without moving the route or follow state.
function onFit(){sizeSheet();setSnap(snap);requestAnimationFrame(()=>{try{map.invalidateSize({pan:false})}catch(_){}})}window.onFit=onFit;
addEventListener('resize',onFit);addEventListener('orientationchange',onFit);window.visualViewport&&visualViewport.addEventListener('resize',onFit);try{matchMedia(WIDE_MQ).addEventListener('change',onFit)}catch(_){}
sizeSheet();sheet.style.transition='none';setSnap('half');requestAnimationFrame(()=>requestAnimationFrame(()=>sheet.style.transition=''));

// ---- Live navigation (public/navfollow.js + public/nav.js): preview a route, then Start follows you,
// shows the next turn, and reroutes from where you are after ~5 s off the route. End stops it.
let liveNav=null,liveSteps=null,liveSaid='';
const navOn=()=>!!(follow&&follow.state().navigating);
// One spoken sentence at a time, one per turn (Max t419u): GCMFollow.voice + promptPlan.
const navVoice=GCMFollow.voice(GCMFollow.bestEngine()),navPlan=GCMFollow.promptPlan();
function navSay(t){if(!t||t===liveSaid||!navOn())return;liveSaid=t;navVoice.say(t)}
function navBar(){let el=$('mapNav');if(el)return el;el=document.createElement('div');el.id='mapNav';el.setAttribute('aria-live','polite');el.innerHTML='<b id="mapNavT"></b><span id="mapNavS"></span>';document.body.appendChild(el);return el}
// The one way a route detail becomes turn-by-turn steps, for the phone and CarPlay (carplay.js) alike (t459u).
function navStepsFor(r,dest){const runs=r.legs.map(l=>({name:D.names[l.s[0]]||'',points:l.p.map(p=>[p[1],p[0]])}));return GCMNav.buildSteps(runs,dest,{continuing:!!r.ahead})}window.navStepsFor=navStepsFor;
function liveNavSet(r){liveSteps=null;navPlan.reset();window._liveNav=null;
 if(r){liveSteps=navStepsFor(r,($('q').value||'').trim()||'your destination');window._liveNav=liveSteps}
 if(follow)follow.preview(!!liveSteps);if(!liveSteps&&$('mapNav'))$('mapNav').classList.remove('show');
 if(r&&window.gcmJoyride)window.gcmJoyride.end();
 if(liveSteps&&navOn()&&myLL)liveNavFix({latitude:myLL.lat,longitude:myLL.lng})}
// Max t446u: only the road still ahead stays blue; the part you drove disappears.
function navTrim(along){const p=along>0&&liveSteps?GCMNavFx.trim(liveSteps.pts,along):routeFull;if(p&&p.length>1)routeLines.forEach(l=>l.setLatLngs(p))}
function liveNavFix(c){if(follow)follow.fix(c);if(!navOn()||!liveSteps)return;const st=(follow&&follow.status())||GCMNav.status(liveSteps,[c.latitude,c.longitude],null,{course:c.heading,speed:c.speed});if(!window._navRerouting&&st.off<GCMNav.OFF_ROUTE_M)navTrim(st.along);
 if(st.arrived&&!window._navRerouting)GCMNavFx.arrive(liveSteps,{place:($('q').value||'').trim(),say:navSay});const el=navBar();el.classList.add('show');
 if(window._navRerouting)return;
 $('mapNavT').textContent=st.arrived?liveSteps.steps[liveSteps.steps.length-1].text:st.text;$('mapNavS').textContent=st.arrived?'':GCMNav.fmtDist(st.remaining).replace('Now','under 50 ft')+' to go';if(follow)follow.eta(st.arrived?0:st.remaining,c.speed);
 if(st.arrived){/* arrival banner speaks the legend line */}else{const t=navPlan.update(st,c.speed);if(t)navSay(t)}}
async function liveReroute(ll,course){window._navRerouting=true;routeHeading=Number.isFinite(course)?course:null;window._navRerouteCourse=routeHeading;const el=navBar();el.classList.add('show');$('mapNavT').textContent='↻ Rerouting on legal roads…';$('mapNavS').textContent='';
 try{if(!(from&&from.me)){from={me:true}}sync();await route()}finally{window._navRerouting=false}if(myLL)liveNavFix(myCoords||{latitude:myLL.lat,longitude:myLL.lng})}
const follow=GCMFollow.controller({map,getRoute:()=>liveSteps,reroute:liveReroute,say:navSay,onResume:()=>{if(watching)startGeoWatch()},
 canStart:()=>!!liveSteps,
 onStart:()=>{if(window.gcmJoyride)window.gcmJoyride.end();if(GCMNavFx.unlockAudio)GCMNavFx.unlockAudio();liveSaid='';navPlan.reset();GCMNavFx.resetTrip();if(navFlag)navFlag.remove();const fl=end||(liveSteps&&liveSteps.pts[liveSteps.pts.length-1]);navFlag=fl?GCMNavFx.flag(L,map,fl):null;if(!watching)locate();setSnap('collapsed');navBar().classList.add('show');$('mapNavT').textContent=liveSteps.steps[0].text;$('mapNavS').textContent='';navSay(liveSteps.steps[0].text);if(myLL)liveNavFix({latitude:myLL.lat,longitude:myLL.lng})},
 onEnd:()=>{if(navFlag){navFlag.remove();navFlag=null}navTrim(0);if($('mapNav'))$('mapNav').classList.remove('show');navVoice.stop();if(GCMNavFx.stopAudio)GCMNavFx.stopAudio();if(GCMNavFx.dismiss)GCMNavFx.dismiss();setSnap('half')}});
window.gcmFollow=follow;
window.gcmJoyride=window.GCMJoyride&&GCMJoyride.attach({map,L,getPos:()=>myLL,getPois:()=>POIS,getGolf:()=>GOLF,hasDest:()=>!!(to||routeG||navOn()),locate:()=>{if(!watching)locate()},routeHere:(lat,lon,name)=>{map.closePopup();const ll=L.latLng(lat,lon);joyPrev=null;from=myLL?{me:true}:(from||null);if(!from)locate();setField('to',{ll,label:name})},followPaint:()=>follow&&follow.paintHeading(),tapMarker,
 // Joyride is clean live drive mode (Max t894u/t895u): remember the planner state on entry and,
 // when Joyride ends without a destination, put it back so no stray "Start set" card is left behind
 // (locate() sets start = me on its first fix while Joyride is on).
 onStart:()=>{joyPrev={from,to}},
 onEnd:()=>{const prev=joyPrev;joyPrev=null;if(prev&&!to&&!routeG&&!navOn()){from=prev.from||null;active=null;sync();window.state=st()}}});
let joyPrev=null;
if(window.gcmJoyride)window.gcmJoyride.place();
// Tap a step to zoom to where it starts; this pauses follow until Recenter.
$('steps').addEventListener('click',e=>{const d=e.target.closest('.st[data-ll]');if(!d)return;const [a,b]=d.dataset.ll.split(',').map(Number);follow.pause();map.setView([a,b],18)});
// ---- Download a city for offline (public/offline.js). Online the map still fetches live data first. ----
(function(){const O=window.GCMOffline,b=$('cOff'),n=$('offNote');if(!O||!b){if(b)b.style.display='none';return}let busy=false;
 async function paint(){if(busy||!window.REG)return;const r=window.REG;b.style.display=r.general?'none':'';if(r.general){n.textContent='';return}const m=O.list()[r.id];
  if(m){b.textContent='✅ '+r.name+' downloaded';n.textContent=`Saved ${O.fmtDate(m.at)} (${O.fmtBytes(m.bytes)}). Updates itself when you are online. Tap to remove.`}
  else{const sz=await O.sizeOf(r.id);b.textContent='⬇️ Download '+r.name+' for offline'+(sz?` (${O.fmtBytes(sz)})`:'');n.textContent=''}}
 b.onclick=async()=>{const r=window.REG;if(!r||busy)return;if(O.isDownloaded(r.id)){if(confirm(`Remove the offline copy of ${r.name}?`)){await O.remove(r.id);paint()}return}
  busy=true;b.disabled=true;try{await O.download(r.id,{onProgress:(d,t,by)=>{b.textContent=`⬇️ Downloading ${Math.round(100*d/t)}% (${O.fmtBytes(by)})`}});}catch(e){n.textContent='Download failed. Check your connection and try again.'}busy=false;b.disabled=false;paint()};
 window.addEventListener('gcm-offline-refreshed',paint);let last='';setInterval(()=>{const id=window.REG&&window.REG.id;if(id&&id!==last){last=id;paint()}},1000);window.paintOffline=paint})();

