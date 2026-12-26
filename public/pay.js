// Golf Cart Map Unlimited ($1/month) unlocks routes, golf course details, and chargers. Roads stay visible.
// The iOS app never loads Stripe Checkout in the WebView. Map subscribe opens Safari.
// The Android app never loads Stripe Checkout in the WebView. Map subscribe opens the external browser.
// v1.3 on Google Play is free (Max, Dec 19 2026): the Android app has no paywall, route limit, locks or restore.
// Billing returns in v1.4. Web and iOS keep the 3-route gate.
// Paywall funnel events (anonymous, same track.js path as every other event): paywall_shown, paywall_cta_tap,
// paywall_dismiss, paywall_checkout_start, paywall_purchase, paywall_restore, each with a trigger.
(function(){
const K='gcm_chg_unlock',MK='gcm_map_unlock',EXT='https://golfcartmap.com/?upgrade=map',TK='gcm_pay_trigger';
const $=id=>document.getElementById(id);
const IOS=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()&&window.Capacitor.getPlatform()==='ios');
const ANDROID=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()&&window.Capacitor.getPlatform()==='android');
const STORE=IOS||ANDROID;
const FREE_APP=ANDROID; // Android native v1.3: everything unlocked, no purchase UI
const RL=()=>window.GCMRouteLimit;
const load=()=>{try{return JSON.parse(localStorage.getItem(K))}catch(_){return null}};
const save=t=>{t.at=Date.now();localStorage.setItem(K,JSON.stringify(t))};
const mapLoad=()=>{try{return JSON.parse(localStorage.getItem(MK))}catch(_){return null}};
const mapSave=t=>{t.at=Date.now();if(!t.plan)t.plan='map';localStorage.setItem(MK,JSON.stringify(t));lockUI()};
const mapUnlocked=()=>{const t=mapLoad();return !!(t&&t.token&&t.plan==='map'&&t.exp*1000>Date.now())};
const unlocked=()=>{if(FREE_APP)return true;if(mapUnlocked())return true;const t=load();return !!(t&&t.token&&t.exp*1000>Date.now())};
const iosRoute=()=>!!window.GCM_IOS;
const storeRoute=()=>!!(window.GCM_IOS||window.GCM_ANDROID||STORE);
function lockUI(){const b=$('cChg');if(b)b.classList.toggle('locked',!unlocked())}
async function api(p,o){try{const r=await fetch((window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()?'https://golfcartmap.com':'')+'/api/'+p,o);let j={};try{j=await r.json()}catch(_){}return{ok:r.ok,status:r.status,j}}catch(_){return{ok:false,status:0,j:{}}}}
const post=b=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
// Funnel tracking. Only the trigger name (route_limit, golf, chargers, upgrade_link, other) is sent.
const TRIGGERS=['route_limit','golf','chargers','upgrade_link','other'];
let curTrigger='other';
function setTrigger(t){curTrigger=TRIGGERS.indexOf(t)>=0?t:'other';try{sessionStorage.setItem(TK,curTrigger)}catch(_){}}
function getTrigger(){try{const t=sessionStorage.getItem(TK);if(TRIGGERS.indexOf(t)>=0)return t}catch(_){}return curTrigger}
function track(e){try{const T=window.GCMTrack;if(T&&T.track)T.track(e,{trigger:getTrigger()})}catch(_){}}
function close(){const s=$('paySheet');if(s)s.remove()}
function dismiss(){if($('paySheet'))track('paywall_dismiss');close()}
function msg(t){const m=$('payMsg');if(m)m.textContent=t}
function mapMsg(t){const m=$('payMapMsg');if(m)m.textContent=t}
function partnerOn(){
  if(window.gcmPartnerShop)return true;
  try{const L=RL();if(!L)return false;if(L.partnerExempt(location))return true;if(L.partnerPass(localStorage))return true}catch(_){}
  return false}
function mapOpen(){return FREE_APP||partnerOn()||mapUnlocked()}
function paintLeft(){const el=$('routeLeft'),L=RL();if(!el||!L)return;
  if(mapOpen()){el.hidden=true;el.textContent='';return}
  const t=L.copy(L.used(localStorage));el.hidden=!t;el.textContent=t}
function mapThanks(){close();const old=$('payThanks');if(old)old.remove();
  const d=document.createElement('div');d.id='payThanks';d.setAttribute('role','status');
  d.textContent="You're subscribed. Unlimited routing is on.";document.body.appendChild(d);
  setTimeout(()=>{if(d.parentNode)d.remove()},2600)}
function openOutside(ev){if(ev)ev.preventDefault();track('paywall_cta_tap');
  const go=()=>{const w=window.open(EXT,'_blank','noopener,noreferrer');if(w)try{w.opener=null}catch(_){}};
  const browser=()=>{if(window.gcmPlug){window.gcmPlug('Browser','open',{url:EXT}).then(()=>{},go);return}go()};
  // Android: GCMExternalLinks is the Play External Content Links hook. Until Play Console enrollment
  // it opens the same https URL in the system browser. iOS keeps the Browser plugin / Safari path.
  if(ANDROID&&window.gcmPlug){window.gcmPlug('GCMExternalLinks','openUpgrade',{url:EXT}).then(()=>{},browser);return}
  browser()}
function applyUnlock(j){
  if(j&&j.plan==='map'){mapSave(Object.assign({plan:'map'},j));paintLeft();return 'map'}
  if(j&&j.token){save(j);lockUI();return 'charger'}
  return ''}
async function checkout(say){track('paywall_cta_tap');track('paywall_checkout_start');say('Opening checkout…');
  const r=await api('checkout',post({plan:'map'}));if(r.ok&&r.j.url)location.href=r.j.url;else say('Checkout is unavailable right now. Try again later.')}
const HEADS={route_limit:'Keep getting cart-legal routes',golf:'See every golf course cart policy',chargers:'Find chargers near your route',upgrade_link:'Get unlimited cart-legal routes',other:'Get unlimited cart-legal routes'};
const VALUES='<ul class="pvals"><li>Unlimited routes on cart-legal roads</li><li>Golf course cart policies and course maps</li><li>Public EV chargers near your route</li></ul>';
const RENEW='<div class="prenew">Renews monthly at $1. Cancel anytime.</div>';
function legalLinks(){const a=document.createElement('span');a.className='plinks';
  a.innerHTML='<a href="/terms" target="_blank" rel="noopener">Terms of Use</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>';return a}
// Footer row: the Restore subscription toggle, then Terms of Use and Privacy Policy.
function footer(det){const f=document.createElement('div');f.className='pfoot';
  det.parentNode.insertBefore(f,det);f.appendChild(det);
  const a=document.createElement('span');a.className='plinks';
  a.innerHTML='<a href="/terms" target="_blank" rel="noopener">Terms of Use</a> · <a href="/privacy" target="_blank" rel="noopener">Privacy Policy</a>';
  f.appendChild(a)}
function wireMap(){
  const ext=$('payMapExt');if(ext)ext.onclick=openOutside;
  const sub=$('payMapSub');if(sub)sub.onclick=()=>checkout(mapMsg);
  const b=$('payMapRestBtn');if(!b)return;
  b.onclick=async()=>{const e=$('payMapEmail').value.trim();if(!e)return mapMsg('Enter your email.');mapMsg('Checking…');
    const r=await api('restore',post({email:e,plan:'map'}));
    if(r.ok&&r.j.token&&r.j.plan==='map'){track('paywall_restore');mapSave(r.j);paintLeft();close();mapThanks()}
    else mapMsg(r.status===404?'No active subscription found for that email.':'Could not check right now. Try again later.')}}
function mapSheet(trigger){close();if(FREE_APP)return;const ios=storeRoute();setTrigger(typeof trigger==='string'?trigger:'golf');
  const d=document.createElement('div');d.id='paySheet';
  const head=HEADS[getTrigger()];
  const buy=ios
    ?'<a class="pbtn" id="payMapExt" href="'+EXT+'" target="_blank" rel="noopener noreferrer">Subscribe on golfcartmap.com ($1/month)</a>'
    :'<button class="pbtn" id="payMapSub" type="button">Subscribe for $1/month</button>';
  const lead=ios
    ?'<p>Checkout happens on golfcartmap.com. $1/month, cancel anytime. After you subscribe, come back to the app and tap Restore subscription with that email. Unlimited routes unlock right away. Golf course pins and their cart policies are included. Public EV chargers are included too.</p>'
    :(getTrigger()==='route_limit'?'<p>You have used your 3 free routes.</p>':'');
  d.innerHTML='<div class="pbk"></div><div class="pcard" role="dialog" aria-label="'+head+'"><button class="px" type="button" aria-label="Close">✕</button><h3>'+head+'</h3>'+lead+VALUES+buy+RENEW+'<details id="payMapRest"><summary>Restore subscription</summary><input id="payMapEmail" type="email" placeholder="Email used at checkout" autocomplete="email"><button class="pbtn2" id="payMapRestBtn" type="button">Restore</button></details><div id="payMapMsg" class="pmsg"></div>'+(ios?'':'<div class="pfine">Secure checkout by Stripe.</div>')+'</div>';
  document.body.appendChild(d);footer(d.querySelector('#payMapRest'));
  d.querySelector('.pbk').onclick=dismiss;d.querySelector('.px').onclick=dismiss;wireMap();track('paywall_shown')}
function blockRoute(){if(mapOpen()||window._navRerouting)return false;const L=RL();if(!L)return false;if(L.used(localStorage)>=L.FREE){mapSheet('route_limit');return true}return false}
function noteRoute(a,b){try{const L=RL();if(!L)return;if(mapOpen()||window._navRerouting){paintLeft();return}L.note(localStorage,a,b);paintLeft()}catch(_){}}
function sheet(){close();if(IOS)return;if(ANDROID)return; // App Store 3.1.1: no external purchase or restore inside the iOS app (layer is hidden there)
setTrigger('chargers');
const d=document.createElement('div');d.id='paySheet';d.innerHTML=`<div class="pbk"></div><div class="pcard" role="dialog" aria-label="${HEADS.chargers}">
<button class="px" aria-label="Close">✕</button><h3>${HEADS.chargers}</h3>
${VALUES}
${IOS?'':'<button class="pbtn" id="paySub">Subscribe for $1/month</button>'}${RENEW}
<details id="payRest"><summary>Restore subscription</summary><input id="payEmail" type="email" placeholder="Email used at checkout" autocomplete="email"><button class="pbtn2" id="payRestBtn">Restore</button></details>
<div id="payMsg" class="pmsg"></div>${IOS?'':'<div class="pfine">Secure checkout by Stripe.</div>'}</div>`;
document.body.appendChild(d);footer(d.querySelector('#payRest'));
d.querySelector('.pbk').onclick=dismiss;d.querySelector('.px').onclick=dismiss;track('paywall_shown');
if(!IOS)$('paySub').onclick=()=>checkout(msg);
$('payRestBtn').onclick=async()=>{const e=$('payEmail').value.trim();if(!e)return msg('Enter your email.');msg('Checking…');
 const r=await api('restore',post({email:e,plan:'map'}));
 if(r.ok&&r.j.token){track('paywall_restore');const plan=applyUnlock(r.j);close();if(plan==='map')mapThanks();window.showChg&&window.showChg(true)}
 else msg(r.status===404?'No active subscription found for that email.':'Could not check right now. Try again later.')}}
async function afterCheckout(){const q=new URLSearchParams(location.search),id=q.get('paid');const hint=q.get('plan')==='map'?'map':'charger';if(!id)return;
 history.replaceState(null,'',location.pathname+location.hash);if(id==='cancel')return;
 const r=await api('verify?session_id='+encodeURIComponent(id));if(r.ok&&r.j.token){track('paywall_purchase');const plan=r.j.plan||hint;
  if(plan==='map'){mapSave(Object.assign({plan:'map'},r.j));paintLeft();mapThanks()}
  else{save(r.j);lockUI();setTimeout(()=>window.showChg&&window.showChg(true),400)}}
 else if(hint==='map'){mapSheet(getTrigger());mapMsg('We could not confirm that payment yet. Try Restore subscription in a minute.')}
 else{sheet();msg('We could not confirm that payment yet. Try Restore subscription in a minute.')}}
function fromUpgrade(){const q=new URLSearchParams(location.search);if(q.get('upgrade')!=='map')return;
 if(FREE_APP)return;
 q.delete('upgrade');const s=q.toString();history.replaceState(null,'',location.pathname+(s?'?'+s:'')+location.hash);
 if(mapUnlocked()){mapThanks();return}mapSheet('upgrade_link')}
async function refreshOne(loadFn,saveFn,drop,plan){const t=loadFn();if(!t||!t.token)return;if(Date.now()-(t.at||0)<7*864e5&&t.exp*1000>Date.now())return;
 try{const r=await api('refresh',post({token:t.token}));if(r.ok&&r.j.token&&(r.j.plan||'charger')===plan)saveFn(r.j);else if(r.status===401||r.status===402||(r.ok&&(r.j.plan||'charger')!==plan))drop()}catch(_){}}
async function refresh(){await refreshOne(load,save,()=>localStorage.removeItem(K),'charger');await refreshOne(mapLoad,mapSave,()=>localStorage.removeItem(MK),'map');lockUI();paintLeft()}
window.PAY={unlocked,sheet,ios:IOS,android:ANDROID,mapUnlocked,mapOpen,mapSheet,blockRoute,noteRoute,uses:()=>{const L=RL();return L?L.used(localStorage):0}};
document.addEventListener('DOMContentLoaded',()=>{lockUI();const q=new URLSearchParams(location.search);if(q.get('paid'))afterCheckout();else fromUpgrade();refresh()});
})();
