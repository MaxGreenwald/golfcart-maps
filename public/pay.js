// Golf Cart Map Unlimited ($1/month) unlocks routes, golf course details, and chargers. Roads stay visible.
// The iOS app never loads Stripe Checkout in the WebView. Map subscribe opens Safari.
// The Android app never loads Stripe Checkout in the WebView. Map subscribe opens the external browser.
// v1.3 on Google Play is free (Max, Dec 19 2026): the Android app has no paywall, route limit, locks or restore.
// Billing returns in v1.4. Web and iOS keep the 3-route gate.
(function(){
const K='gcm_chg_unlock',MK='gcm_map_unlock',EXT='https://golfcartmap.com/?upgrade=map';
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
const storeRoute=()=>!!(window.GCM_IOS||window.GCM_ANDROID||STORE);
function lockUI(){const b=$('cChg');if(b)b.classList.toggle('locked',!unlocked())}
async function api(p,o){try{const r=await fetch((window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()?'https://golfcartmap.com':'')+'/api/'+p,o);let j={};try{j=await r.json()}catch(_){}return{ok:r.ok,status:r.status,j}}catch(_){return{ok:false,status:0,j:{}}}}
const post=b=>({method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(b)});
function close(){const s=$('paySheet');if(s)s.remove()}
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
function openOutside(ev){if(ev)ev.preventDefault();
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
function wireMap(){
  const ext=$('payMapExt');if(ext)ext.onclick=openOutside;
  const sub=$('payMapSub');if(sub)sub.onclick=async()=>{mapMsg('Opening checkout…');const r=await api('checkout',post({plan:'map'}));if(r.ok&&r.j.url)location.href=r.j.url;else mapMsg('Checkout is unavailable right now. Try again later.')};
  const b=$('payMapRestBtn');if(!b)return;
  b.onclick=async()=>{const e=$('payMapEmail').value.trim();if(!e)return mapMsg('Enter your email.');mapMsg('Checking…');
    const r=await api('restore',post({email:e,plan:'map'}));
    if(r.ok&&r.j.token&&r.j.plan==='map'){mapSave(r.j);paintLeft();close();mapThanks()}
    else mapMsg(r.status===404?'No active subscription found for that email.':'Could not check right now. Try again later.')}}
function mapSheet(){close();if(FREE_APP)return;const store=storeRoute();
  const d=document.createElement('div');d.id='paySheet';
  const buy=store
    ?'<a class="pbtn" id="payMapExt" href="'+EXT+'" target="_blank" rel="noopener noreferrer">Subscribe on golfcartmap.com ($1/month)</a>'
    :'<button class="pbtn" id="payMapSub" type="button">Upgrade for $1/month</button>';
  const lead=store
    ?'Checkout happens on golfcartmap.com. $1/month, cancel anytime. After you subscribe, come back to the app and tap Restore subscription with that email. Unlimited routes unlock right away. Golf course pins and their cart policies are included. Public EV chargers are included too.'
    :'$1/month, cancel anytime. Unlimited routes, plus golf course pins and their cart policies, and public EV chargers.';
  d.innerHTML='<div class="pbk"></div><div class="pcard" role="dialog" aria-label="Unlimited Golf Cart Routing"><button class="px" type="button" aria-label="Close">✕</button><h3>Unlimited Golf Cart Routing</h3><p>'+lead+'</p>'+buy+'<details id="payMapRest"><summary>Restore subscription</summary><input id="payMapEmail" type="email" placeholder="Email used at checkout" autocomplete="email"><button class="pbtn2" id="payMapRestBtn" type="button">Restore</button></details><div id="payMapMsg" class="pmsg"></div>'+(store?'':'<div class="pfine">Secure checkout by Stripe.</div>')+'</div>';
  document.body.appendChild(d);d.querySelector('.pbk').onclick=close;d.querySelector('.px').onclick=close;wireMap()}
function blockRoute(){if(mapOpen()||window._navRerouting)return false;const L=RL();if(!L)return false;if(L.used(localStorage)>=L.FREE){mapSheet();return true}return false}
function noteRoute(a,b){try{const L=RL();if(!L)return;if(mapOpen()||window._navRerouting){paintLeft();return}L.note(localStorage,a,b);paintLeft()}catch(_){}}
function sheet(){close();if(IOS)return;if(ANDROID)return; // Native stores hide the old yearly charger layer (iOS 3.1.1, Play checkout policy)
const d=document.createElement('div');d.id='paySheet';d.innerHTML=`<div class="pbk"></div><div class="pcard" role="dialog" aria-label="Charging stations">
<button class="px" aria-label="Close">✕</button><h3>🔌 Charging stations</h3>
<p>See public EV chargers near your route, with plug types, hours and price. $1/month, cancel anytime. Unlimited routes and golf course pins and their cart policies are included.</p>
${IOS?'':'<button class="pbtn" id="paySub">Upgrade for $1/month</button>'}
<details id="payRest"><summary>Restore purchase</summary><input id="payEmail" type="email" placeholder="Email used at checkout" autocomplete="email"><button class="pbtn2" id="payRestBtn">Restore</button></details>
<div id="payMsg" class="pmsg"></div>${IOS?'':'<div class="pfine">Cancel anytime. Secure checkout by Stripe.</div>'}</div>`;
document.body.appendChild(d);d.querySelector('.pbk').onclick=close;d.querySelector('.px').onclick=close;
if(!IOS)$('paySub').onclick=async()=>{msg('Opening checkout…');const r=await api('checkout',post({plan:'map'}));if(r.ok&&r.j.url)location.href=r.j.url;else msg('Checkout is unavailable right now. Try again later.')};
$('payRestBtn').onclick=async()=>{const e=$('payEmail').value.trim();if(!e)return msg('Enter your email.');msg('Checking…');
 const r=await api('restore',post({email:e,plan:'map'}));
 if(r.ok&&r.j.token){const plan=applyUnlock(r.j);close();if(plan==='map')mapThanks();window.showChg&&window.showChg(true)}
 else msg(r.status===404?'No active subscription found for that email.':'Could not check right now. Try again later.')}}
async function afterCheckout(){const q=new URLSearchParams(location.search),id=q.get('paid');const hint=q.get('plan')==='map'?'map':'charger';if(!id)return;
 history.replaceState(null,'',location.pathname+location.hash);if(id==='cancel')return;
 const r=await api('verify?session_id='+encodeURIComponent(id));if(r.ok&&r.j.token){const plan=r.j.plan||hint;
  if(plan==='map'){mapSave(Object.assign({plan:'map'},r.j));paintLeft();mapThanks()}
  else{save(r.j);lockUI();setTimeout(()=>window.showChg&&window.showChg(true),400)}}
 else if(hint==='map'){mapSheet();mapMsg('We could not confirm that payment yet. Try Restore subscription in a minute.')}
 else{sheet();msg('We could not confirm that payment yet. Try Restore purchase in a minute.')}}
function fromUpgrade(){const q=new URLSearchParams(location.search);if(q.get('upgrade')!=='map')return;
 if(FREE_APP)return;
 q.delete('upgrade');const s=q.toString();history.replaceState(null,'',location.pathname+(s?'?'+s:'')+location.hash);
 if(mapUnlocked()){mapThanks();return}mapSheet()}
async function refreshOne(loadFn,saveFn,drop,plan){const t=loadFn();if(!t||!t.token)return;if(Date.now()-(t.at||0)<7*864e5&&t.exp*1000>Date.now())return;
 try{const r=await api('refresh',post({token:t.token}));if(r.ok&&r.j.token&&(r.j.plan||'charger')===plan)saveFn(r.j);else if(r.status===401||r.status===402||(r.ok&&(r.j.plan||'charger')!==plan))drop()}catch(_){}}
async function refresh(){await refreshOne(load,save,()=>localStorage.removeItem(K),'charger');await refreshOne(mapLoad,mapSave,()=>localStorage.removeItem(MK),'map');lockUI();paintLeft()}
window.PAY={unlocked,sheet,ios:IOS,android:ANDROID,mapUnlocked,mapOpen,mapSheet,blockRoute,noteRoute,uses:()=>{const L=RL();return L?L.used(localStorage):0}};
document.addEventListener('DOMContentLoaded',()=>{lockUI();const q=new URLSearchParams(location.search);if(q.get('paid'))afterCheckout();else fromUpgrade();refresh()});
})();
