// roadrule.js: the ONE road-rule module. The web app, CarPlay (via app.js), the Node tests and scripts/cart_impact.js all use it.
// Vehicle types: 'golf_cart' (plain golf cart / PTV / motorized cart) and 'lsv' (street-legal low-speed vehicle / NEV with VIN, plate, insurance).
// Thresholds live in data/rules.json (per state, per vehicle, each with a cite) and data/regions.json rule (region overrides;
// flat keys apply to both vehicles, rule.golf_cart / rule.lsv apply to one).
(function(root){
const VEHICLES=['golf_cart','lsv'];
// Default for a first visit. 'lsv' keeps today's map unchanged (LSV rule); 'golf_cart' is stricter but makes Florida mostly red until
// we have city/county designation lists (F.S. 316.212). PRODUCT DECISION for Max; see research/cart_vs_lsv.md.
const DEFAULT_VEH='lsv';
const VNAME={golf_cart:'golf carts',lsv:'LSVs'};
function ruleFor(rules,reg,veh){
  if(!VEHICLES.includes(veh))veh='golf_cart';
  const st=(rules&&rules[reg&&reg.state])||(rules&&rules.CA)||{},rr=(reg&&reg.rule)||{},flat={};
  for(const k in rr)if(k!=='golf_cart'&&k!=='lsv')flat[k]=rr[k];
  const base=st[veh]||{not_street_legal:true,unconfirmed:true,max_posted:0,cite:'No rule on file for this vehicle in '+(st.name||'this state')};
  const r={cross:true,...base,...flat,...(rr[veh]||{}),veh};
  if(r.not_street_legal)r.max_posted=0;
  return r}
const vname=r=>r.who||VNAME[r.veh]||'carts & LSVs';
const desig=(s,R)=>s[3]==='c'||s[3]==='d'||!!(R.assume&&R.assume.includes(s[1])&&s[2]!=null&&s[2]<=R.max_posted);
// cls: 0 posted ok, 1 assumed ok, 3 forbidden. Cart paths ('c') always ok; designated ('d') ok in designated-only mode.
// 'n'/'q' (scripts/islands.py): short same-road piece that takes the limit posted on both sides ('q' = sources disagree; app warns).
// s[9]===4: plain golf carts banned on this road by a local ordinance (source D.sources[s[10]]); LSVs unaffected; a posted sign never lifts it.
// 's': a person read a speed-limit sign in Street View. Same posted class as Mapillary ('m'). It does not lift a ban.
function cls(s,R,lenient){if(s[3]==='c')return 0;if(R.not_street_legal)return 3;if(s[9]===1&&/^(motorway|trunk|primary)/.test(s[1]))return 3;if(s[9]===4&&R.veh==='golf_cart')return 3;
  if(s[2]==null||(s[2]>R.max_posted&&!(lenient&&s[2]===99)))return 3;if(R.designated_only&&!desig(s,R))return 3;
  return s[3]==='t'||s[3]==='o'||s[3]==='v'||s[3]==='m'||s[3]==='s'||s[3]==='d'||s[3]==='r'||s[3]==='k'||s[3]==='n'||s[3]==='q'?0:1}
const nextBand=m=>m%5?m+1:m+(m===25?1:5);
// The main map's Settings switch. Off (default): street-legal LSV rule, roads posted 35 mph or less in most states.
// On: golf cart mode, the golf cart rule with roads capped at 25 mph, even where state law lets golf carts use 35 mph roads
// (TX, SC, AZ, OH, many towns), so On always differs from Off. Legal limits stay: cart paths only, designated roads, local bans.
// Only the main map and CarPlay use modeRule; partner pages keep ruleFor for the shop's vehicle (AGENTS.md rule 29).
const GOLF_CART_MODE_MAX=25;
// A town whose own law has no separate LSV rule (region.rule.carts_same_as_lsv; Galveston Sec. 34-202 counts NEVs as golf carts) gets the
// LSV rule for both switch positions, so the switch changes no road colour there and golf cart mode has no 25 mph cap.
// Texas has it for the whole state (rules.json TX.carts_same_as_lsv: Tex. Transp. Code 551.303 NEV, 551.403 and 551.404 golf carts, one 35 mph map),
// so every Texas region gets it, including ones added later. A region's own rule.carts_same_as_lsv does the same for one town.
// rule.carts_same_as_lsv === false opts one region out of the state flag: a Texas town whose own golf cart ordinance and city limits
// are not drawn yet keeps its golf cart rule (red), so golf cart mode never borrows the LSV map there (Max t562u; Evolution dealer towns).
const sameRule=(reg,rules)=>!!(reg&&!(reg.rule&&reg.rule.carts_same_as_lsv===false)&&((reg.rule&&reg.rule.carts_same_as_lsv)||(rules&&rules[reg.state]&&rules[reg.state].carts_same_as_lsv)));
function modeRule(rules,reg,mode){
  if(sameRule(reg,rules)){const r=ruleFor(rules,reg,'lsv');r.veh=mode==='golf_cart'?'golf_cart':'lsv';return r}
  const r=ruleFor(rules,reg,mode);
  if(r.veh==='golf_cart'&&!r.not_street_legal&&!(r.max_posted<=GOLF_CART_MODE_MAX))r.max_posted=GOLF_CART_MODE_MAX;
  return r}
// Stored switch value ('gcm-veh'). Only an explicit 'golf_cart' (the user turned the switch on; it was always off by default)
// stays on. Anything else, including a missing or unknown value, is the default: Off.
const MODE_VERSION='2';
function storedMode(v){return v==='golf_cart'?'golf_cart':DEFAULT_VEH}
// Switch copy. The title names the mode; the line under it describes whichever side is active.
const MODE_TITLE='Golf cart mode (25 mph roads only)';
const SAME_TITLE='Golf cart mode (same roads as LSVs here)';
const modeTitle=(reg,rules)=>sameRule(reg,rules)?SAME_TITLE:MODE_TITLE;
// cartLaw: the town's golf cart rule before the 25 cap (ruleFor). Where it already allows the LSV limit
// (Texas: both 35), Off says so plainly, so a rental customer leaves the switch off.
const cartsShareLsv=(R,cartLaw)=>!!(R&&cartLaw&&!cartLaw.not_street_legal&&!cartLaw.designated_only&&cartLaw.max_posted>=R.max_posted);
function modeSub(R,cartLaw){if(!R)return '';
 if(R.veh==='lsv')return (cartsShareLsv(R,cartLaw)?'Golf carts and LSVs':'Street-legal LSV')+': roads posted '+R.max_posted+' mph or less';
 if(R.not_street_legal)return "Golf cart: plain golf carts aren't street-legal here, cart paths only";
 if(R.designated_only)return 'Golf cart: cart paths and designated roads posted '+R.max_posted+' mph or less';
 return 'Golf cart: roads posted '+R.max_posted+' mph or less'}
// why a segment is forbidden for this vehicle (popup text); '' when allowed
// src: the segment's source entry [url,label] (D.sources[s[8]]); a ban taken from a sheriff's LSV map names that map instead of the generic speed text.
function why(s,R,Rother,src){if(cls(s,R)!==3)return '';if(R.not_street_legal)return `Avoid: plain golf carts aren't street-legal here${R.unconfirmed?' (no rule on file)':''}${Rother&&cls(s,Rother)!==3?` (OK for ${vname(Rother)})`:''}`;
  if(s[9]===1&&/^(motorway|trunk|primary)/.test(s[1]))return 'Avoid: carts not allowed (posted)';
  if(s[9]===4&&R.veh==='golf_cart')return `Avoid: golf carts not allowed on this road (local ordinance)${Rother&&cls(s,Rother)!==3?` (OK for ${vname(Rother)})`:''}`;
  // Community ban from the HOA's or association's own published rule (label starts 'Community rule'), and the unconfirmed shop-map tier.
  if(s[2]===99&&s[3]==='v'&&src&&/^Community rule, rentals only/.test(src[1]||''))return 'Avoid: outside rental LSVs not allowed here (community rule)';
  if(s[2]===99&&s[3]==='v'&&src&&/^Community rule/.test(src[1]||''))return 'Avoid: LSVs not allowed here (community rule)';
  if(s[2]===99&&s[3]==='v'&&src&&/^Shop map only/.test(src[1]||''))return "Avoid: a rental shop's map says LSVs aren't allowed here (shop map only, not confirmed)";
  if(s[2]===99&&s[3]==='v'&&src&&/Sheriff LSV map/.test(src[1]||''))return `Avoid: LSVs not allowed here (${(src[1].match(/^[^:(]*Sheriff LSV map/)||['Sheriff LSV map'])[0].trim()})`;
  if(s[2]!=null&&s[2]<=R.max_posted&&R.designated_only)return `Avoid: ${vname(R)} only on cart paths and designated roads`;
  return `Avoid: ${nextBand(R.max_posted)}+ mph or major road${Rother&&cls(s,Rother)!==3?` (OK for ${vname(Rother)})`:''}`}
// text when no legal route exists
const noRoute=R=>R.not_street_legal?"Plain golf carts aren't street-legal here, so only cart paths count. Switch to 🚙 LSV if yours is street-legal.":R.designated_only?'Every way there leaves the cart paths/designated roads.':`Every way there uses a ${nextBand(R.max_posted)}+ mph road.`;
// Short name for the settings switch and the no-route line. Stored values stay
// 'golf_cart' and 'lsv'. The 25 mph name is only used when that is the cart cap.
function switchName(R){if(!R||R.veh==='lsv')return 'Street-legal LSV';
 if(R.not_street_legal)return 'Cart paths only';
 if(R.designated_only)return 'Designated cart roads only';
 const n=+R.max_posted;
 if(n===25)return 'Under 25 mph roads only';
 if(n>0)return 'Under '+n+' mph roads only';
 return 'Plain golf cart rules'}
// One line under the switch. The 35 mph sentence is only for a town whose LSV cap is 35 or higher.
function lsvHint(R,cartLaw,reg,rules){const n=R&&+R.max_posted;if(n>0&&sameRule(reg,rules))return 'Here golf carts and LSVs follow the same rule: roads posted '+n+' mph or less. This switch changes nothing here.';if(n>0&&cartsShareLsv(R,cartLaw))return 'Here golf carts and LSVs may both use roads posted '+n+' mph or less. Leave this off unless you want 25 mph roads only.';if(n>=35)return 'Most street-legal LSVs can use 35 mph roads';
 if(n>0)return 'Street-legal LSVs here use roads posted '+n+' mph or under';
 return ''}
// Shown when a search finds nothing or stops. Names the setting that is on, so a
// correct red road does not look like stale data. reason: 'none' | 'timeout' | 'budget'.
function routeStop(R,o){o=o||{};const mode=switchName(R);
 const limit=R.not_street_legal?'only cart paths count':R.designated_only?'only cart paths and designated roads':'only roads posted '+R.max_posted+' mph or under';
 const head=mode+': '+limit+'.';const lsv=R.veh==='golf_cart'?' Turn this off for a street-legal LSV.':'';
 if(o.reason==='timeout'||o.reason==='budget')return head+' The search stopped before it finished.'+lsv;
 if(o.risky)return head+' Even short stretches of faster roads (up to 500 ft) don’t connect these points.'+lsv;
 if(R.veh==='golf_cart')return head+lsv;
 return head+' Try ⚠️ Risky to see short stretches of faster roads.'}
const api={DEFAULT_VEH,GOLF_CART_MODE_MAX,MODE_VERSION,MODE_TITLE,modeTitle,sameRule,modeRule,storedMode,modeSub,noRoute,routeStop,switchName,lsvHint,VEHICLES,VNAME,ruleFor,cls,desig,why,vname,nextBand};
if(typeof module==='object'&&module.exports)module.exports=api;else root.GCMRule=api;
})(typeof window!=='undefined'?window:globalThis);
