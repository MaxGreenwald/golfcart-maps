// Golf Cart Map Unlimited ($1/month) unlocks routes, golf course details, and chargers. Roads stay visible.
// On iOS native app, purchases and restores go through Apple StoreKit 2 (GCMStoreKit). On web, checkout uses Stripe.
(function(){
const K='gcm_chg_unlock',MK='gcm_map_unlock',IAP_ID='com.matchimus.golfcartmaps.unlimited.monthly';
const TERMS_URL='https://golfcartmap.com/terms',PRIVACY_URL='https://golfcartmap.com/privacy';
const $=id=>document.getElementById(id);
const IOS=!!(window.Capacitor&&window.Capacitor.isNativePlatform&&window.Capacitor.isNativePlatform()&&window.Capacitor.getPlatform()==='ios');
const RL=()=>window.GCMRouteLimit;
const load=()=>{try{return JSON.parse(localStorage.getItem(K))}catch(_){return null}};
const save=t=>{t.at=Date.now();localStorage.setItem(K,JSON.stringify(t))};
const mapLoad=()=>{try{return JSON.parse(localStorage.getItem(MK))}catch(_){return null}};
const mapSave=t=>{t.at=Date.now();if(!t.plan)t.plan='map';localStorage.setItem(MK,JSON.stringify(t));lockUI()};
const mapUnlocked=()=>{const t=mapLoad();return !!(t&&t.token&&t.plan==='map'&&t.exp*1000>Date.now())};
const unlocked=()=>{if(mapUnlocked())return true;const t=load();return !!(t&&t.token&&t.exp*1000>Date.now())};
const iosRoute=()=>!!window.GCM_IOS;
function iapPlug(m,o){if(!window.gcmPlug)return Promise.reject(new Error('no GCMStoreKit'));return window.gcmPlug('GCMStoreKit',m,o||{})}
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
function mapOpen(){return partnerOn()||mapUnlocked()}
function paintLeft(){const el=$('routeLeft'),L=RL();if(!el||!L)return;
  if(mapOpen()){el.hidden=true;el.textContent='';return}
  const t=L.copy(L.used(localStorage));el.hidden=!t;el.textContent=t}
function mapThanks(){close();const old=$('payThanks');if(old)old.remove();
  const d=document.createElement('div');d.id='payThanks';d.setAttribute('role','status');
  d.textContent="You're subscribed. Unlimited routing is on.";document.body.appendChild(d);
  setTimeout(()=>{if(d.parentNode)d.remove()},2600)}
function syncNativeEntitlement(r){
  if(!r)return false;
  if(r.paid){
    const exp=Number(r.exp)||Math.floor(Date.now()/1000)+31*86400;
    mapSave({token:'apple_iap',plan:'map',source:'apple_iap',product:r.product||IAP_ID,exp});
    paintLeft();
    return true;
  }
  if(r.paid===false){
    const cur=mapLoad();
    if(cur&&cur.source==='apple_iap'){localStorage.removeItem(MK);lockUI();paintLeft()}
  }
  return false}
function applyUnlock(j){
  if(j&&j.plan==='map'){mapSave(Object.assign({plan:'map'},j));paintLeft();return 'map'}
  if(j&&j.token){save(j);lockUI();return 'charger'}
  return ''}
function wireMap(){
  const iap=$('payMapIap');
  if(iap){
    iapPlug('getProduct',{id:IAP_ID}).then(r=>{
      const p=r&&r.product&&r.product.displayPrice;
      if(p&&iap.isConnected)iap.textContent='Subscribe for '+p+'/month';
    }).catch(()=>{});
    iap.onclick=async()=>{
      iap.disabled=true;mapMsg('Opening App Store…');
      try{
        const r=await iapPlug('purchase',{id:IAP_ID});
        if(r&&r.paid){syncNativeEntitlement(r);close();mapThanks();return}
        if(r&&r.cancelled){mapMsg('');return}
        if(r&&r.pending){mapMsg('Purchase is pending approval.');return}
        mapMsg('Purchase could not be completed right now. Try again later.');
      }catch(_){mapMsg('Purchase could not be completed right now. Try again later.')}
      finally{iap.disabled=false}
    };
  }
  const iapRest=$('payMapIapRest');
  if(iapRest){
    iapRest.onclick=async()=>{
      iapRest.disabled=true;mapMsg('Restoring purchases…');
      try{
        const r=await iapPlug('restore');
        if(r&&r.paid){syncNativeEntitlement(r);close();mapThanks();return}
        mapMsg('No active App Store subscription found.');
      }catch(_){mapMsg('Could not restore purchases right now. Try again later.')}
      finally{iapRest.disabled=false}
    };
  }
  const sub=$('payMapSub');if(sub)sub.onclick=async()=>{mapMsg('Opening checkout…');const r=await api('checkout',post({plan:'map'}));if(r.ok&&r.j.url)location.href=r.j.url;else mapMsg('Checkout is unavailable right now. Try again later.')};
  const b=$('payMapRestBtn');if(!b)return;
  b.onclick=async()=>{const e=$('payMapEmail').value.trim();if(!e)return mapMsg('Enter your email.');mapMsg('Checking…');
    const r=await api('restore',post({email:e,plan:'map'}));
    if(r.ok&&r.j.token&&r.j.plan==='map'){mapSave(r.j);paintLeft();close();mapThanks()}
    else mapMsg(r.status===404?'No active subscription found for that email.':'Could not check right now. Try again later.')}}
function mapSheet(){close();const ios=iosRoute();
  const d=document.createElement('div');d.id='paySheet';
  const title=ios?'Keep getting cart-legal routes':'Unlimited Golf Cart Routing';
  const lead='$1/month, cancel anytime. Unlimited routes, plus golf course pins and their cart policies, and public EV chargers.';
  const buy=ios
    ?'<button class="pbtn" id="payMapIap" type="button">Subscribe for $1/month</button>'
    :'<button class="pbtn" id="payMapSub" type="button">Upgrade for $1/month</button>';
  const restore=ios
    ?'<button class="pbtn2" id="payMapIapRest" type="button">Restore Purchases</button>'
    :'<details id="payMapRest"><summary>Restore subscription</summary><input id="payMapEmail" type="email" placeholder="Email used at checkout" autocomplete="email"><button class="pbtn2" id="payMapRestBtn" type="button">Restore</button></details>';
  const fine=ios
    ?'<div class="pfine">Subscription automatically renews monthly unless canceled at least 24 hours before the end of the current period. Manage or cancel anytime in your Apple ID Settings. <a href="'+TERMS_URL+'" target="_blank" rel="noopener noreferrer">Terms of Use</a> &middot; <a href="'+PRIVACY_URL+'" target="_blank" rel="noopener noreferrer">Privacy Policy</a></div>'
    :'<div class="pfine">Secure checkout by Stripe.</div>';
  d.innerHTML='<div class="pbk"></div><div class="pcard" role="dialog" aria-label="'+title+'"><button class="px" type="button" aria-label="Close">✕</button><h3>'+title+'</h3><p>'+lead+'</p>'+buy+restore+'<div id="payMapMsg" class="pmsg"></div>'+fine+'</div>';
  document.body.appendChild(d);d.querySelector('.pbk').onclick=close;d.querySelector('.px').onclick=close;wireMap()}
function blockRoute(){if(mapOpen()||window._navRerouting)return false;const L=RL();if(!L)return false;if(L.used(localStorage)>=L.FREE){mapSheet();return true}return false}
function noteRoute(a,b){try{const L=RL();if(!L)return;if(mapOpen()||window._navRerouting){paintLeft();return}L.note(localStorage,a,b);paintLeft()}catch(_){}}
function sheet(){close();if(IOS)return; // App Store 3.1.1: no external purchase or restore inside the iOS app (layer is hidden there)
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
 q.delete('upgrade');const s=q.toString();history.replaceState(null,'',location.pathname+(s?'?'+s:'')+location.hash);
 if(mapUnlocked()){mapThanks();return}mapSheet()}
async function refreshOne(loadFn,saveFn,drop,plan){const t=loadFn();if(!t||!t.token||t.source==='apple_iap')return;if(Date.now()-(t.at||0)<7*864e5&&t.exp*1000>Date.now())return;
 try{const r=await api('refresh',post({token:t.token}));if(r.ok&&r.j.token&&(r.j.plan||'charger')===plan)saveFn(r.j);else if(r.status===401||r.status===402||(r.ok&&(r.j.plan||'charger')!==plan))drop()}catch(_){}}
async function refresh(){if(iosRoute()){try{const r=await iapPlug('getEntitlement');syncNativeEntitlement(r)}catch(_){}}await refreshOne(load,save,()=>localStorage.removeItem(K),'charger');await refreshOne(mapLoad,mapSave,()=>localStorage.removeItem(MK),'map');lockUI();paintLeft()}
window.PAY={unlocked,sheet,ios:IOS,mapUnlocked,mapOpen,mapSheet,blockRoute,noteRoute,syncNativeEntitlement,iapProductId:IAP_ID,uses:()=>{const L=RL();return L?L.used(localStorage):0}};
document.addEventListener('DOMContentLoaded',()=>{lockUI();const q=new URLSearchParams(location.search);if(q.get('paid'))afterCheckout();else fromUpgrade();refresh()});
})();
