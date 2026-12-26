// Native-app (Capacitor) layer. Loaded before pay.js/app.js so they can read window.GCM_IOS and window.GCM_ANDROID.
// App Store rules for the iOS build (the website is unchanged):
//  - 3.1.1: no Stripe paywall / restore and no Venmo tip link inside the iOS app (digital unlocks must use IAP).
//  - 2.2: no pre-release labels inside the iOS app (Apple rejects apps presented as unfinished).
// Google Play rules for the Android build:
//  - Stripe Checkout never runs inside the WebView. Map subscribe opens https://golfcartmap.com/?upgrade=map
//    in the external browser (GCMExternalLinks, with a Browser plugin fallback). Restore stays in-app by email.
//  - v1.3 is free on Google Play (no route limit, no locks, no upgrade or restore UI); billing comes in v1.4.
//    The charger layer is shown unlocked. The Venmo tip link stays hidden.
// Native features: share sheet (@capacitor/share) and haptics (@capacitor/haptics).
(function(){
const C=window.Capacitor,NATIVE=!!(C&&C.isNativePlatform&&C.isNativePlatform()),IOS=NATIVE&&C.getPlatform&&C.getPlatform()==='ios',ANDROID=NATIVE&&C.getPlatform&&C.getPlatform()==='android';
window.GCM_NATIVE=NATIVE;window.GCM_IOS=IOS;window.GCM_ANDROID=ANDROID;
if(IOS)document.documentElement.classList.add('ios-app');
if(ANDROID)document.documentElement.classList.add('android-app');
function plug(n,m,o){try{const p=C&&C.Plugins&&C.Plugins[n];if(p&&typeof p[m]==='function')return Promise.resolve(p[m](o));if(C&&C.nativePromise)return C.nativePromise(n,m,o)}catch(e){return Promise.reject(e)}return Promise.reject(new Error('no '+n))}
window.gcmPlug=plug;
// kind: 'warn' (route uses a risky stretch) or 'ok'
window.gcmHaptic=kind=>{if(!NATIVE)return;(kind==='warn'?plug('Haptics','notification',{type:'WARNING'}):plug('Haptics','impact',{style:'LIGHT'})).catch(()=>{})};
window.gcmCanShare=()=>NATIVE||!!navigator.share;
// Returns 'shared' | 'copied' | false
window.gcmShare=async o=>{
 if(NATIVE){try{await plug('Share','share',{title:o.title,text:o.text,url:o.url,dialogTitle:o.title});return 'shared'}catch(e){if(e&&/cancel/i.test(e.message||''))return false}}
 if(navigator.share){try{await navigator.share({title:o.title,text:o.text,url:o.url});return 'shared'}catch(e){return false}}
 try{await navigator.clipboard.writeText(o.url);return 'copied'}catch(e){return false}};
// Screen wake lock: MainActivity adds window.GCMNativeWakeHost (an object with set(on)).
// public/navfollow.js calls window.GCMNativeWake(on) as a function, so wrap the host here.
if(ANDROID){try{const host=window.GCMNativeWakeHost;if(host&&typeof host.set==='function'&&typeof window.GCMNativeWake!=='function'){window.GCMNativeWake=on=>{try{host.set(!!on)}catch(e){}}}}catch(e){}}
// Hardware back: close a pay sheet first, then let the WebView go back. Native calls this from MainActivity.
window.gcmAndroidBack=()=>{
 const sheet=document.getElementById('paySheet');if(sheet){sheet.remove();return true}
 const thanks=document.getElementById('payThanks');if(thanks){thanks.remove();return true}
 return false};
})();
