// CarPlay bridge. The native CarPlay scene (ios/App/App/CarPlay*.swift) calls these through
// WKWebView.callAsyncJavaScript so CarPlay uses exactly the same rules, data and A* router as
// the phone app. In the native shell, livedata.js fills REGIONS from https://golfcartmap.com
// (bundled files if that fetch fails or the schema does not match), so a town added on the site
// shows up here without a new app build. Everything returns plain JSON. No effect on the website unless called.
(function(){
const R2D=180/Math.PI;
const brg=(a,b)=>{const r=Math.PI/180,y=Math.sin((b[0]-a[0])*r)*Math.cos(b[1]*r),x=Math.cos(a[1]*r)*Math.sin(b[1]*r)-Math.sin(a[1]*r)*Math.cos(b[1]*r)*Math.cos((b[0]-a[0])*r);return (Math.atan2(y,x)*R2D+360)%360};
const turnOf=d=>{d=((d+540)%360)-180;const a=Math.abs(d);if(a<25)return 'straight';if(a<60)return d>0?'slight_right':'slight_left';if(a<150)return d>0?'right':'left';return 'uturn'};
const inBox=(r,lat,lon)=>lat>=r.bbox[0]&&lat<=r.bbox[2]&&lon>=r.bbox[1]&&lon<=r.bbox[3];
async function ready(){await READY;for(let i=0;i<200&&!window.ready;i++)await new Promise(r=>setTimeout(r,50));if(window.vehSync)await window.vehSync()}  // pick up the phone's under-25 roads setting
// Analytics: everything CarPlay triggers is tagged platform 'carplay' (public/track.js; town level only).
const CP={platform:'carplay'};
async function asCarPlay(f){const prev=window._trackOpts;window._trackOpts=CP;try{return await f()}finally{window._trackOpts=prev}}
async function regionFor(lat,lon){if(REG&&REG.bbox&&inBox(REG,lat,lon))return;const r=REGIONS.find(x=>inBox(x,lat,lon));if(r){window._regHow='carplay';await asCarPlay(async()=>{await loadRegion(r.id,true);await ready()})}}
// Native hooks call these (CarPlaySceneDelegate.swift via GCMBridge): connect -> session, Go -> route_started.
// Arrival and the 25 ft engage also fire from navFix, once per trip. A second native track of the same step is ignored.
const CP_EVENTS={session:1,route_started:1,route_engaged:1,route_completed:1};
let cpStarted=false,cpEngaged=false,cpDone=false,cpOrigin=null,cpMiles=null,cpLive=false;
function cpSend(name,props){const p={};if(props&&props.mi!=null&&isFinite(+props.mi))p.mi=Math.round(+props.mi*2)/2;
 if(!window.GCMTrack)return {ok:false,reason:'no tracker'};window.GCMTrack.track(name,p,name==='session'?{platform:'carplay',force:true}:CP);return {ok:true,event:name,platform:'carplay',props:p}}
function cpTrack(name,props){if(!CP_EVENTS[name])return {ok:false,reason:'not allowed'};
 if(name==='route_started'){if(cpLive&&cpStarted)return {ok:true,event:name,platform:'carplay',deduped:true};cpStarted=true;cpEngaged=false;cpDone=false;cpOrigin=null;
  if(window.gcmBeginNav){const sent=window.gcmBeginNav(null,null,CP);return sent?{ok:true,event:name,platform:'carplay',props:{}}:{ok:true,event:name,platform:'carplay',deduped:true}}}
 if(name==='route_engaged'){if(cpEngaged)return {ok:true,event:name,platform:'carplay',deduped:true};cpEngaged=true}
 if(name==='route_completed'){if(cpDone)return {ok:true,event:name,platform:'carplay',deduped:true};cpDone=true;if(window.gcmRouteCount)window.gcmRouteCount()}
 return cpSend(name,props)}
function cpNoteMove(lat,lon){if(cpEngaged||!Number.isFinite(lat)||!Number.isFinite(lon))return;
 if(window.gcmNoteEngage){if(window.gcmNoteEngage(lat,lon,CP))cpEngaged=true;return}
 if(!cpOrigin){cpOrigin=[lat,lon];return}
 if(window.GCMNav&&GCMNav.pastEngage(cpOrigin,[lat,lon]))cpTrack('route_engaged')}
// Shop activity for the rental saved on this phone. Tokens only (slug, experience id, affiliate id).
function shopTrack(e,props){if(!window.GCMTrack)return {ok:false,reason:'no tracker'};let a=null;try{a=JSON.parse(localStorage.getItem(XP_KEY)||'null')}catch(_){}
 const shop=a&&a.slug?String(a.slug).toLowerCase():'';if(!shop)return {ok:false,reason:'no rental'};
 const p={shop};if(props&&props.ride)p.ride=String(props.ride).toLowerCase();if(props&&props.pin)p.pin=String(props.pin).toLowerCase();
 const town=a.shop&&a.shop.region_id;window.GCMTrack.track(e,p,{platform:'carplay',town:town||undefined});return {ok:true,event:e}}
// CarPlay maneuvers are the phone's steps (navStepsFor -> GCMNav.buildSteps), one for one, so the engine's step
// index (navFix idx) is the CarPlay card index (t459u). Only CarPlay display fields are added here.
// meters = length of the road AFTER it; toMeters = distance driven to reach it; turn = signed angle (+ right).
const cpType=s=>s.kind==='arrive'?'arrive':s.kind==='depart'?'depart':s.kind==='continue'?'straight':Math.abs(s.turn||0)>=160?'uturn':s.mod.startsWith('slight')?'slight_'+s.mod.split(' ')[1]:s.mod.split(' ').pop();
function maneuvers(r,route){
 const legAt=ll=>r.legs.find(l=>l.p.length&&Math.abs(l.p[0][1]-ll[0])<1e-6&&Math.abs(l.p[0][0]-ll[1])<1e-6);
 return route.steps.map((s,i)=>{const type=i===0&&r.ahead?'straight':cpType(s),road=s.name||(s.kind==='arrive'?'':'unnamed road'),l=legAt(s.ll);
  const short=type==='arrive'?'Arrive':type==='depart'?'Head out on '+road:type==='straight'?'Continue on '+road:type==='uturn'?'U-turn onto '+road:(type.startsWith('slight_')?'Slight '+type.slice(7):type[0].toUpperCase()+type.slice(1))+' onto '+road;
  return {type,road,meters:Math.round(s.len||0),toMeters:i>0?Math.round(route.steps[i-1].len||0):0,turn:s.turn||0,inBrg:s.inBrg!=null?Math.round(s.inBrg):null,outBrg:s.outBrg!=null?Math.round(s.outBrg):(i===0&&route.pts.length>1?Math.round(GCMNav.bearing(route.pts[0],route.pts[1])):null),
   risky:!!(l&&l.f),mph:l&&l.s[2]&&l.s[2]!==99?l.s[2]:null,lat:s.ll[0],lon:s.ll[1],text:s.text,short}})}
// Live guidance for CarPlay through the SAME engine the phone uses (GCMFollow.engine). Native sends every GPS fix
// and only renders what comes back (card index, distances, map heading, reroute, arrival).
let cpNav=null,cpLast=null,cpPlan=null,cpArrived=false,cpNotes=[],cpStory='',cpSpeak={phase:'idle'};
let cpNudge=[],cpNudgeAt=0,cpNudgeSaid=new Set(),cpHomeApi=null,cpHomeKey='';
function remindMuted(){
 try{if(window.GCMFollow&&GCMFollow.isMuted())return true}catch(_){}
 try{if(localStorage.getItem('gcm_voice_muted')==='1'||localStorage.getItem('gcm_nav_mute')==='1')return true}catch(_){}
 return false}
async function refreshCpNudge(lat,lon){
 if(!window.GCMRemind)return;
 let a=null;try{a=JSON.parse(localStorage.getItem('gcm_partner_access')||'null')}catch(_){}
 if(!a||!a.shop)return;
 const sh=a.shop,veh=sh.vehicle==='lsv'?'lsv':'golf_cart';
 let homeMi=null,travelMin=null;
 const pinned=Number.isFinite(+sh.return_lat)&&Number.isFinite(+sh.return_lon);
 if(pinned&&window.GCMRouter&&typeof REG!=='undefined'&&REG&&!REG.general&&typeof RULES!=='undefined'){
  const key=REG.id+':'+veh;
  if(!cpHomeApi||cpHomeKey!==key){cpHomeApi=await window.GCMRouter.openRegion(REG,RULES,veh,u=>fetch(u));cpHomeKey=key}
  const leg=await cpHomeApi.trip({lat:+lat,lon:+lon},{lat:+sh.return_lat,lon:+sh.return_lon},{risky:false});
  if(leg&&leg.points&&leg.points.length>1){homeMi=window.GCMRemind.pathMiles(leg.points,window.GCMRouter.hav);travelMin=window.GCMRemind.travelMinutes(homeMi,veh)}
 }
 const GS=window.GCMRemind,plan=GS.returnPlan?GS.returnPlan(sh,a.booking):{returnBy:sh.return_by||''};
 if(travelMin==null&&(plan.returnAt||plan.returnBy))travelMin=0;
 const battery=window.GCMRange?(GCMRange.load().battery??100):100;
 cpNudge=GS.nudges({now:new Date(),returnBy:plan.returnBy,returnAt:plan.returnAt,leadMin:plan.leadMin,travelMin,homeMi,rangeMi:sh.range_mi,batteryPct:battery})}
function voiceOff(){
 try{if(window.GCMFollow&&GCMFollow.isMuted())return true}catch(_){}
 try{if(localStorage.getItem('gcm_voice_muted')==='1'||localStorage.getItem('gcm_nav_mute')==='1')return true}catch(_){}
 return false}
const navOut=(st,reroute,say)=>({idx:st.idx,off:Math.round(st.off),along:Math.round(st.along),toNext:Math.round(st.toNext),remaining:Math.round(st.remaining),arrived:!!st.arrived,
 bearing:st.bearing==null?null:Math.round(st.bearing),course:st.course==null?null:Math.round(st.course),reroute:reroute||null,say:say||null});

// CarPlay Experiences: the renter access the phone saved (p.js / app.js partner overlay, key 'gcm_partner_access').
// Short fields only (CarPlay driver-distraction rules): no descriptions. Access older than 14 days is ignored.
const XP_KEY='gcm_partner_access',XP_DAYS=14;
// The saved unlock answer is used as is: calling unlock again would count another code use.
const xpDist=(a,b,c,d)=>{const r=Math.PI/180,x=(d-b)*r*Math.cos((a+c)/2*r),y=(c-a)*r;return Math.round(Math.sqrt(x*x+y*y)*6371000)};
async function xpLoad(){let a=null;try{a=JSON.parse(localStorage.getItem(XP_KEY)||'null')}catch(_){}
 if(!a||!a.slug||!Array.isArray(a.experiences)||!(Date.now()-(+a.at||0)<XP_DAYS*864e5))return {ok:false,reason:'No rental code yet. Tap the gear to enter one, or enter it in Settings in the phone app.'};
 return {ok:true,slug:a.slug,j:a}}
window.GCMCarPlay={
 // Rental code typed in CarPlay (Max t449u): one code use, saved like the phone's Settings row.
 async enterCode(code){if(!window.GCMRental)return {ok:false,reason:'Enter your code in the phone app.'};const r=await GCMRental.enter(code,{fetch:fetch.bind(window),storage:localStorage,win:window,platform:'carplay'});
  return r.ok?{ok:true,shop:(r.access.shop&&r.access.shop.name)||r.access.slug,experiences:r.access.experiences.length}:r},
 // Active rental shop for the CarPlay settings screen, or {ok:false}.
 rental(){const a=window.GCMRental&&GCMRental.load(localStorage);return a?{ok:true,shop:(a.shop&&a.shop.name)||a.slug,code:a.code}:{ok:false}},
 // Call or text the shop. The message is built here, including the renter's location. Native only opens the URL.
 help(lat,lon){let a=null;try{a=JSON.parse(localStorage.getItem(XP_KEY)||'null')}catch(_){}
  const phone=a&&a.shop&&a.shop.phone,H=window.GCMHelp;
  if(!H||!H.digits(phone))return {ok:false,reason:'This shop has no phone number yet.'};
  const body=H.message(lat,lon);
  return {ok:true,phone:H.digits(phone),tel:H.telHref(phone),sms:H.smsHref(phone,body),body}},
 removeRental(){if(window.GCMRental)GCMRental.remove(localStorage);return {ok:true}},
 version:2,
 track:cpTrack,
 // Ride start/finish and offer taps from the CarPlay scene. The phone page (p.js) records the same events.
 ride(id,phase){const e=phase==='finished'?'experience_finished':phase==='started'?'experience_started':'';
  if(!e||!id)return {ok:false,reason:'bad ride'};return shopTrack(e,{ride:id})},
 offerTap(id){if(!id)return {ok:false,reason:'bad offer'};return shopTrack('affiliate_tap',{pin:id})},
 // Experiences for the renter access on this phone, or {ok:false,reason}. vehicle: the shop's rules (golf_cart unless 'lsv').
 async experiences(){const x=await xpLoad();if(!x.ok)return x;const j=x.j,sh=j.shop||{};
  return {ok:true,shop:{slug:x.slug,name:sh.name||'',vehicle:sh.vehicle==='lsv'?'lsv':'golf_cart'},
   experiences:(j.experiences||[]).filter(e=>!window.GCMSeason||GCMSeason.inSeason(e)).map(e=>({id:String(e.id),title:e.title||'Experience',stops:(e.stops||[]).filter(s=>isFinite(+s.lat)&&isFinite(+s.lon)&&s.lat!==null&&s.lon!==null).length})).filter(e=>e.stops>0),
   offers:(j.affiliates||[]).map(a=>({name:a.name||'',offer:a.offer||'',coupon:a.coupon||''}))}},
 // Ordered stops of one experience with distance from lat/lon (meters, null without a fix). coupon: the matching partner offer's code, if any.
 async stops(id,lat,lon){const x=await xpLoad();if(!x.ok)return x;const e=(x.j.experiences||[]).find(e=>String(e.id)===String(id));if(!e)return {ok:false,reason:'Experience not found'};
  const af=x.j.affiliates||[];
  const stops=(e.stops||[]).filter(s=>s.lat!==null&&s.lon!==null&&isFinite(+s.lat)&&isFinite(+s.lon)).map(s=>{const a=af.find(a=>(s.affiliate_id&&a.id===s.affiliate_id)||(a.name&&a.name===s.name));
   const GS=window.GCMStories;
   const note=GS?GS.storyLine(s.note):String(s.note||'').replace(/\s+/g,' ').trim();
   const Park=window.GCMPark;
   const d=Park?Park.dest(s):{lat:+s.lat,lon:+s.lon,parked:false};
   return {name:s.name||s.label||'Stop',category:s.category||'',lat:+d.lat,lon:+d.lon,parked:!!d.parked,place_lat:+s.lat,place_lon:+s.lon,note,meters:lat==null?null:xpDist(+lat,+lon,+d.lat,+d.lon),coupon:a&&a.coupon||''}});
  cpNotes=stops.map(s=>({name:s.name,lat:s.lat,lon:s.lon,note:s.note}));
  return {ok:true,title:e.title||'',stops}},
 async status(){await ready();return {region:REG&&REG.id,regionName:REG&&REG.short,mode:MODE,center:REG&&REG.center,
  regions:REGIONS.map(r=>({id:r.id,name:r.short||r.name,center:r.center,hidden:!!r.hidden})),range:GCMRange.rangeFor(),battery:(GCMRange.load().battery??100)}},
 // vehicle = phone Settings switch (localStorage 'gcm-veh', values 'golf_cart' or 'lsv', default 'lsv'); setMode changes it for phone + CarPlay
 async setMode(m){await ready();if((m==='golf_cart'||m==='lsv')&&m!==MODE){window.setVeh(m);await READY;for(let i=0;i<200&&!window.ready;i++)await new Promise(r=>setTimeout(r,50))}return MODE},
 // `mode` arg is ignored on purpose (native still passes a fixed 'lsv'); the saved setting decides.
 // from/to: {lat,lon}. Returns null-route with reason when there's no legal way.
 // heading: GPS course while driving (native passes it on reroute, Max t433u). The plan then starts ahead on the
 // current road ("Continue on X") instead of behind you; null/omitted keeps any direction.
 async plan(from,to,mode,allowRisky,heading,dest){await ready();await regionFor(to.lat,to.lon);
  // One Risky choice for the phone and CarPlay (AGENTS.md rule 35). On iOS the chip
  // decides and starts on. Native still passes allowRisky; the website uses that argument.
  // document is only read on iOS: the node nav tests call plan() with no DOM.
  let useRisky=!!allowRisky;
  if(window.GCM_IOS){const chip=document.getElementById('cRisk');useRisky=!!(chip&&chip.classList.contains('on'))}
  if(window.GCM_ANDROID){const chip=document.getElementById('cRisk');useRisky=!!(chip&&chip.classList.contains('on'))}
  const lr=await asCarPlay(()=>window.testRoute([from.lat,from.lon],[to.lat,to.lon],useRisky,Number.isFinite(heading)?heading:null));const r=window._lastDetail;
  if(!lr||!r)return {ok:false,reason:window._routeFail||GCMRule.noRoute(RULE)};
  const route=window.navStepsFor(r,dest||'');cpLast=route;
  cpStory=window.GCMStories?window.GCMStories.matchNote(cpNotes,to,dest||''):'';
  const line=route.pts.map(p=>[+p[0].toFixed(6),+p[1].toFixed(6)]);
  cpMiles=lr.mi;
  return {ok:true,mode:MODE,region:REG.id,general:!!REG.general,note:REG.general&&window.GCMAnywhere?GCMAnywhere.WARNING:undefined,meters:Math.round(r.dist),miles:lr.mi,roundTripMiles:lr.rt,minutes:lr.min,range:lr.range,
   risky:lr.risky,line,maneuvers:maneuvers(r,route)}},
 // Start live guidance on the last plan() (Go, or after a reroute plan). Same engine as the phone.
 // Speech comes from the phone's promptPlan too (t459u): native only speaks `say` through GCMVoice, never its own timing.
 navStart(){if(!cpLast)return {ok:false,reason:'no plan'};const fresh=!cpNav;cpNav=GCMFollow.engine(cpLast);cpPlan=GCMFollow.promptPlan();cpArrived=false;cpSpeak={phase:'idle'};cpLive=true;
  if(fresh){cpEngaged=false;cpOrigin=null;if(window.gcmEngageArmed&&!window.gcmEngageArmed()&&window.gcmBeginNav)window.gcmBeginNav(null,null,CP)}
  return {ok:true,steps:cpLast.steps.length,say:cpLast.steps[0].text}},
 // One GPS fix {lat,lon,course,speed,accuracy,t (ms)}. reroute: {reason, course} once when the phone rules say so.
 navFix(f){if(!cpNav||!f)return null;const now=Number.isFinite(+f.t)&&f.t!==null?+f.t:Date.now();
  cpNoteMove(+f.lat,+f.lon);
  const st=cpNav.fix({latitude:+f.lat,longitude:+f.lon,heading:f.course>=0?+f.course:null,speed:f.speed>=0?+f.speed:null},now);
  // "wrong way" is the on-the-line reversal (Calle del Oro). The native nav log stores this reason.
  const rr=cpNav.offCheck(now)?{reason:(st.wrong?'wrong way, ':'')+'off route '+Math.round(st.off)+' m',course:st.course}:null;if(rr)cpNav.reset();
  let say=null;if(rr)say='Rerouting';else if(st.arrived){const last=cpLast.steps[cpLast.steps.length-1];
   // With a shop note, the callout is the same "You've arrived" line as the phone, then the note on the next fix.
   // Without a note, the callout stays the arrive step ("Arrive at X") so other trips are unchanged.
   const GS=window.GCMStories;
   const callout=cpStory&&GS?GS.arrivalLines(last.name||'',cpStory,'').callout:last.text;
   const step=GS?GS.onArrive(cpSpeak,{arrived:true,callout,story:cpStory}):{state:{phase:'done'},say:cpArrived?null:last.text};
   cpSpeak=step.state;if(!cpArrived){if(!(window.gcmRouteCounted&&window.gcmRouteCounted()))cpTrack('route_completed',{mi:cpMiles});else cpDone=true}cpArrived=true;say=voiceOff()?null:step.say}else say=cpPlan.update(st,f.speed>=0?+f.speed:null);
  if(window.GCMRemind&&now-cpNudgeAt>60000){cpNudgeAt=now;refreshCpNudge(+f.lat,+f.lon).catch(()=>{})}
  if(!say&&!remindMuted()){const n=cpNudge.find(x=>!cpNudgeSaid.has(x.id));if(n){cpNudgeSaid.add(n.id);say=n.text}}
  return navOut(st,rr,say)},
 navEnd(){cpNav=null;cpPlan=null;cpLive=false;cpStarted=false;if(window.GCMNavFx&&GCMNavFx.stopAudio)try{GCMNavFx.stopAudio()}catch(_){}
  if(window.gcmEndNav&&!(window.gcmFollow&&window.gcmFollow.state().navigating))window.gcmEndNav();return {ok:true}},
 guiding(){return !!cpNav},
 // legal-road overlay for the visible CarPlay map. Returns up to `max` polylines: ok (green) + avoid (red).
 async overlay(s,w,n,e,max){await ready();await regionFor((s+n)/2,(w+e)/2);await ensure(s,w,n,e);max=max||1500;const ok=[],bad=[];
  for(const x of D.segs){if(ok.length+bad.length>=max)break;const p=x[7];let hit=false;for(const q of p)if(q[1]>=s&&q[1]<=n&&q[0]>=w&&q[0]<=e){hit=true;break}
   if(!hit)continue;(cls(x)===3?bad:ok).push(p.map(q=>[+q[1].toFixed(6),+q[0].toFixed(6)]))}
  return {ok,bad}},
 // Saved places on this phone (Home, Favorite beach, favorites) for CarPlay's Places list and empty search (Max t451u).
 async places(){const G=window.GCMPlaces||globalThis.GCMPlaces;if(!G)return [];const P=G.make(localStorage);
  return P.saved().map(p=>({name:P.label(p),sub:p.id.startsWith('fav')?'Favorite':(p.name&&p.name!==P.label(p)?p.name:''),lat:+p.lat,lon:+p.lon}))},
 async search(q,lat,lon){await ready();if(lat!=null)await regionFor(lat,lon);return localMatches(q).map(x=>({name:x.name,sub:x.sub,lat:x.lat,lon:x.lon}))}
};
})();
