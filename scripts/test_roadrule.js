// Unit tests for public/roadrule.js (the single road-rule module) + rules.json/regions.json vehicle profiles.
// run: node scripts/test_roadrule.js
const R=require('../public/roadrule.js'),a=require('assert'),fs=require('fs'),path=require('path');
const PUB=path.join(__dirname,'..','public'),rules=JSON.parse(fs.readFileSync(PUB+'/data/rules.json')),regs=JSON.parse(fs.readFileSync(PUB+'/data/regions.json'));
const reg=id=>regs.find(r=>r.id===id),seg=(mph,src='t',hw='residential',flag)=>{const s=[0,hw,mph,src,0,1,2,[[0,0],[0,0.001]],0];if(flag!=null)s[9]=flag;return s};
let n=0;const t=(name,f)=>{f();n++;console.log('PASS',name)};
const CA=reg('sd'),cart=R.ruleFor(rules,CA,'golf_cart'),lsv=R.ruleFor(rules,CA,'lsv');
t('CA golf cart cap is 25 (CVC 21716)',()=>{a.equal(cart.max_posted,25);a.match(cart.cite,/21716/)});
t('CA: 25 mph road OK for golf carts',()=>{a.notEqual(R.cls(seg(25),cart),3);a.notEqual(R.cls(seg(20),cart),3)});
t('CA: 30 and 35 mph roads are Avoid for golf carts',()=>{a.equal(R.cls(seg(30),cart),3);a.equal(R.cls(seg(35),cart),3);a.equal(R.cls(seg(30,'v'),cart),3);a.equal(R.cls(seg(35,'m','secondary'),cart),3)});
t('CA: 30 and 35 mph roads OK for LSVs (CVC 21260)',()=>{a.equal(R.cls(seg(30),lsv),0);a.equal(R.cls(seg(35),lsv),0)});
t("Street View code 's' is a posted limit, same class as Mapillary, and flag 4 still bans golf carts",()=>{a.equal(R.cls(seg(35,'s','secondary'),lsv),0);a.equal(R.cls(seg(40,'s'),lsv),3);a.equal(R.cls(seg(25,'s','residential',4),cart),3);a.equal(R.cls(seg(25,'s','residential',4),lsv),0)});
t('CA: 40 mph Avoid for both',()=>{a.equal(R.cls(seg(40),cart),3);a.equal(R.cls(seg(40),lsv),3)});
t('unknown speed (99) Avoid unless lenient',()=>{a.equal(R.cls(seg(99),lsv),3);a.notEqual(R.cls(seg(99),lsv,true),3);a.equal(R.cls(seg(null),cart),3)});
t("same-road codes 'n'/'q' (scripts/islands.py) count as posted; golf carts still follow the limit",()=>{for(const c of ['n','q']){a.equal(R.cls(seg(35,c,'secondary'),lsv),0);a.equal(R.cls(seg(35,c,'secondary'),cart),3);a.equal(R.cls(seg(25,c),cart),0)}});
t('cart paths OK for every vehicle in every region',()=>{for(const r of regs)for(const v of R.VEHICLES)a.equal(R.cls(seg(null,'c','path'),R.ruleFor(rules,r,v)),0,r.id+' '+v)});
t('every CA region: golf cart cap <= 25',()=>{for(const r of regs.filter(r=>r.state==='CA')){const g=R.ruleFor(rules,r,'golf_cart');a.ok(g.max_posted<=25,r.id);a.equal(R.cls(seg(30),g),3,r.id)}});
t('every state has a golf_cart and an lsv profile with a cite',()=>{for(const st of new Set(regs.map(r=>r.state))){for(const v of R.VEHICLES){a.ok(rules[st][v],st+' '+v);a.ok(rules[st][v].cite,st+' '+v+' cite')}}});
t('HI/ME: plain golf carts not street-legal, LSVs <=35',()=>{for(const id of ['wailea','kailua','waikoloa','oob']){const g=R.ruleFor(rules,reg(id),'golf_cart'),l=R.ruleFor(rules,reg(id),'lsv');a.ok(g.not_street_legal);a.equal(R.cls(seg(25),g),3);a.equal(R.cls(seg(35),l),0);a.match(R.why(seg(25),g,l),/aren't street-legal.*OK for/)}});
t('Sheriff-map bans name the map, not the speed',()=>{const l=R.ruleFor(rules,reg('30a'),'lsv');const s=[0,'secondary',99,'v',0,0,1,[],0];
  a.equal(R.why(s,l,null,['https://waltonso.org/lsv/','Walton County Sheriff LSV map (red = prohibited): CR 283 (US 98 to the bay and south to 30A)']),'Avoid: LSVs not allowed here (Walton County Sheriff LSV map)');
  a.equal(R.why(s,l,null,['https://waltonso.org/lsv/','Walton County Sheriff: LSVs may not drive on US 98']),'Avoid: 40+ mph or major road');a.equal(R.why(s,l),'Avoid: 40+ mph or major road')});
t('30A community and shop-map bans say who made the rule, not the speed',()=>{const l=R.ruleFor(rules,reg('30a'),'lsv');const s=[0,'residential',99,'v',0,0,1,[],0];
  a.equal(R.why(s,l,null,['https://rosemarybeach.com/faq/','Community rule: Rosemary Beach POA bans golf carts and LSVs (rosemarybeach.com FAQ)']),'Avoid: LSVs not allowed here (community rule)');
  a.equal(R.why(s,l,null,['https://example.org/','Community rule, rentals only: Sandestin Owners Association bans rental carts (SOA golf cart policy rev 22)']),'Avoid: outside rental LSVs not allowed here (community rule)');
  a.equal(R.why(s,l,null,['https://example.org/','Shop map only (South Walton Golf Cart Rentals, Dec 4 2026): Gulf Trace, not confirmed']),"Avoid: a rental shop's map says LSVs aren't allowed here (shop map only, not confirmed)");
  a.equal(R.why([0,'residential',25,'i',0,0,1,[],0],l,null,['https://example.org/','Shop map only (x)']),'');
  a.equal(R.cls(s,l),3)});
t('FL golf carts: designated roads only (state default, St. Augustine has no local override)',()=>{const g=R.ruleFor(rules,reg('staug'),'golf_cart');a.ok(g.designated_only);a.equal(g.max_posted,35);a.equal(R.cls(seg(25,'t'),g),3);a.equal(R.cls(seg(25,'d'),g),0);a.equal(R.cls(seg(35,'d'),g),0);a.equal(R.cls(seg(40,'d'),g),3);a.match(R.why(seg(25,'t'),g),/designated/);
  a.equal(R.cls(seg(35,'t'),R.ruleFor(rules,reg('staug'),'lsv')),0)});
t('The Villages golf carts: local streets <=30, not the Florida designated-only default',()=>{const g=R.ruleFor(rules,reg('villages'),'golf_cart'),l=R.ruleFor(rules,reg('villages'),'lsv');
  a.ok(g.designated_only);a.equal(g.max_posted,30);a.equal(g.daylight_only,false);a.equal(g.cross,false);a.ok(g.assume.includes('residential'));
  a.notEqual(R.cls(seg(25,'t','residential'),g),3);a.notEqual(R.cls(seg(30,'i','residential'),g),3);
  a.equal(R.cls(seg(35,'t','residential'),g),3);a.equal(R.cls(seg(25,'t','tertiary'),g),3);
  a.equal(R.cls(seg(25,'d','tertiary'),g),0);a.equal(R.cls(seg(35,'d','tertiary'),g),3);
  a.equal(l.max_posted,35);a.equal(R.cls(seg(35,'t'),l),0)});
t('region flat rule applies to both vehicles (Gulf Shores <=25)',()=>{for(const v of R.VEHICLES){const x=R.ruleFor(rules,reg('gulfshores'),v);a.equal(x.max_posted,25);a.equal(R.cls(seg(30),x),3)}});
t('region per-vehicle rule applies to one vehicle (Coachella golf cart note)',()=>{a.match(R.ruleFor(rules,reg('coachella'),'golf_cart').note,/golf cart plans/);a.equal(R.ruleFor(rules,reg('coachella'),'lsv').note,undefined)});
t('posted no-carts major road Avoid for both',()=>{a.equal(R.cls(seg(25,'t','primary',1),lsv),3);a.equal(R.cls(seg(25,'t','primary',1),cart),3)});
t('vehicle names and popup reasons',()=>{a.equal(R.vname(cart),'golf carts');a.equal(R.vname(lsv),'LSVs');a.equal(R.vname(R.ruleFor(rules,reg('wailea'),'lsv')),'street-legal electric LSVs');
  a.equal(R.why(seg(30),cart,lsv),'Avoid: 26+ mph or major road (OK for LSVs)');a.equal(R.why(seg(40),lsv,cart),'Avoid: 40+ mph or major road');a.equal(R.why(seg(25),cart),'');
  a.match(R.noRoute(cart),/26\+ mph/);a.match(R.noRoute(R.ruleFor(rules,reg('oob'),'golf_cart')),/street-legal/)});
t('unknown vehicle falls back to golf cart; default is a known vehicle',()=>{a.equal(R.ruleFor(rules,CA,'bogus').veh,'golf_cart');a.ok(R.VEHICLES.includes(R.DEFAULT_VEH))});
t('LSV cap is the region rule, else the state cap, else 35; closed towns are 0',()=>{
  // NJ: N.J.S.A. 39:4-31.1. CT: Conn. Gen. Stat. Sec. 14-289m (P.A. 24-20). PA: 75 Pa.C.S. 3593. IL: 625 ILCS 5/11-1426.2.
  // MT: MCA 61-8-378 (25). TN: Tenn. Code Ann. 55-8-185 (45, numbered routes only). WY: W.S. 31-5-124 (no posted cap; map ceiling 75).
  const CAP={NJ:25,CT:25,PA:25,IL:30,MT:25,TN:45,WY:75};
  for(const r of regs){const l=R.ruleFor(rules,r,'lsv');
    const veh=r.rule&&r.rule.lsv&&r.rule.lsv.max_posted,flat=r.rule&&r.rule.max_posted;
    const expect=l.not_street_legal?0:(veh!=null?veh:(flat!=null?flat:(CAP[r.state]||35)));
    a.equal(l.max_posted,expect,r.id);a.ok(!l.designated_only||r.state==='TN',r.id)}});
t('LSV mode classifies every real segment exactly like master app.js did',()=>{
  const old=(s,RULE,LEN)=>{const desig=s=>s[3]==='c'||s[3]==='d'||(RULE.assume&&RULE.assume.includes(s[1])&&s[2]!=null&&s[2]<=RULE.max_posted);if(s[3]==='c')return 0;if(RULE.not_street_legal)return 3;if(s[9]===1&&/^(motorway|trunk|primary)/.test(s[1]))return 3;if(s[2]==null||(s[2]>RULE.max_posted&&!(LEN&&s[2]===99)))return 3;if(RULE.designated_only&&!desig(s))return 3;return s[3]==='t'||s[3]==='v'||s[3]==='m'||s[3]==='s'||s[3]==='d'||s[3]==='r'||s[3]==='k'||s[3]==='n'||s[3]==='q'?0:1};  // + same-road codes n/q (Oct 18 2026); 's' Street View posted sign, same class as 'm'
  let k=0;for(const r of regs){const dir=path.join(PUB,'data',r.id,'tiles');if(!fs.existsSync(dir))continue;const st=rules[r.state]||rules.CA,rr=r.rule||{},flat={};for(const k2 in rr)if(k2!=='golf_cart'&&k2!=='lsv')flat[k2]=rr[k2];
    const M={cross:true,...(st.lsv||{}),...flat,...(rr.lsv||{})};if(M.not_street_legal)M.max_posted=0;const N=R.ruleFor(rules,r,'lsv');
    for(const f of fs.readdirSync(dir))for(const s of JSON.parse(fs.readFileSync(path.join(dir,f)))){const s0=s[3]==='o'?[...s.slice(0,3),'t',...s.slice(4)]:s;  // trusted OSM 'o' must classify exactly like the OSM tag 't' it relabels
    for(const L of [false,true])a.equal(R.cls(s,N,L),old(s0,M,L),r.id+' '+JSON.stringify(s.slice(0,4)));k++}}
  a.ok(k>100000,'segments checked '+k)});
t('flag 4 (local golf-cart-only ban): Avoid for golf carts, LSVs unaffected, a posted sign never lifts it',()=>{for(const id of ['annamaria','rockport','chs','staug']){const g=R.ruleFor(rules,reg(id),'golf_cart'),l=R.ruleFor(rules,reg(id),'lsv');
  for(const c of ['t','v','m','o','d']){const s=[0,'residential',25,c,0,0,1,[],-1,4,0];a.equal(R.cls(s,g),3,id+' '+c);a.equal(R.cls(s,l),0,id+' '+c);a.match(R.why(s,g,l),/golf carts not allowed on this road \(local ordinance\).*OK for/)}}});
t('South Padre: local cap 35 cites Sec. 18-30',()=>{for(const v of R.VEHICLES){const x=R.ruleFor(rules,reg('southpadre'),v);a.equal(x.max_posted,35);a.match(x.cite,/18-30/);a.equal(R.cls(seg(40),x),3)}});
t('a failed search names the setting that is on',()=>{
  a.equal(R.switchName(cart),'Under 25 mph roads only');
  a.equal(R.switchName(lsv),'Street-legal LSV');
  a.equal(R.lsvHint(lsv),'Most street-legal LSVs can use 35 mph roads');
  a.equal(R.lsvHint(R.ruleFor(rules,reg('capemay'),'lsv')),'Street-legal LSVs here use roads posted 25 mph or under');
  a.equal(R.switchName(R.ruleFor(rules,reg('villages'),'golf_cart')),'Designated cart roads only');
  a.equal(R.switchName(R.ruleFor(rules,reg('oob'),'golf_cart')),'Cart paths only');
  a.equal(R.switchName(R.ruleFor(rules,reg('myrtle'),'golf_cart')),'Under 35 mph roads only');
  a.equal(R.routeStop(cart,{risky:true}),'Under 25 mph roads only: only roads posted 25 mph or under. Even short stretches of faster roads (up to 500 ft) don’t connect these points. Turn this off for a street-legal LSV.');
  a.equal(R.routeStop(cart,{}),'Under 25 mph roads only: only roads posted 25 mph or under. Turn this off for a street-legal LSV.');
  a.match(R.routeStop(lsv,{reason:'timeout'}),/Street-legal LSV: only roads posted 35 mph or under/);
  a.equal(R.routeStop(cart,{reason:'timeout'}).includes('—'),false);
  a.equal(R.routeStop(cart,{}).includes('—'),false);
  for(const r of regs)for(const v of R.VEHICLES){const rule=R.ruleFor(rules,r,v);for(const s of [R.switchName(rule),R.lsvHint(rule),R.routeStop(rule,{}),R.routeStop(rule,{risky:true})])a.equal(s.includes('—'),false,r.id+' '+v)}
});
t('settings switch is Golf cart mode (25 mph roads only), off by default; stored vehicle ids stay',()=>{
  const html=fs.readFileSync(PUB+'/index.html','utf8'),priv=fs.readFileSync(PUB+'/privacy.html','utf8');
  a.ok(html.includes('id="vehTitle">Golf cart mode (25 mph roads only)<'));
  a.ok(html.includes('id="vehSub">Street-legal LSV: roads posted 35 mph or less<'));
  a.ok(html.includes('Most street-legal LSVs can use 35 mph roads'));
  a.ok(html.includes('turn on Golf cart mode in'));
  a.equal(R.MODE_TITLE,'Golf cart mode (25 mph roads only)');
  a.ok(!priv.includes('Golf cart mode'));
  a.ok(html.includes('Free to use.'));
  a.deepEqual(R.VEHICLES,['golf_cart','lsv']);
  a.equal(R.DEFAULT_VEH,'lsv');
});
// Main-map switch: Off = street-legal LSV (35 mph roads), On = golf cart mode capped at 25 mph in every region.
t('modeRule: Off is the LSV rule (35); On caps golf carts at 25 even where state law allows 35 (TX, SC, AZ, OH)',()=>{
  for(const id of ['sd','myrtle','scottsdale','carolinabeach']){const r=reg(id);if(!r)continue;
    const off=R.modeRule(rules,r,'lsv'),on=R.modeRule(rules,r,'golf_cart');
    a.equal(off.max_posted,R.ruleFor(rules,r,'lsv').max_posted,id+' off keeps the LSV rule');
    a.ok(on.not_street_legal||on.max_posted<=25,id+' on is capped at 25');
    if(!on.not_street_legal&&!on.designated_only){a.equal(R.cls(seg(30,'v'),on),3,id+' on: verified 30 closed');a.equal(R.cls(seg(35,'v'),on),3,id+' on: verified 35 closed');a.notEqual(R.cls(seg(25,'v'),on),3,id+' on: 25 open');a.notEqual(R.cls(seg(25,'i'),on),3,id+' on: assumed 25 open')}
    if(off.max_posted>=35){a.notEqual(R.cls(seg(30,'v'),off),3,id+' off: 30 open');a.notEqual(R.cls(seg(35,'v'),off),3,id+' off: 35 open')}
  }
  const gal=reg('galveston');a.equal(R.ruleFor(rules,gal,'golf_cart').max_posted,35);
  // Galveston has no separate LSV rule (Sec. 34-202 counts NEVs as golf carts): On is the same rule as Off, no 25 mph cap (Mark Searcy via Max, Dec 8 2026).
  a.ok(R.sameRule(gal,rules));a.equal(R.modeRule(rules,gal,'golf_cart').max_posted,35);a.equal(R.modeRule(rules,gal,'lsv').max_posted,35);
  for(const r of regs)if(r.state!=='TX'&&r.state!=='WY'&&r.id!=='galveston')a.ok(!R.sameRule(r,rules),r.id+' keeps the separate cart rule');
  const wy=reg('casper');a.ok(R.sameRule(wy,rules));a.equal(R.modeRule(rules,wy,'golf_cart').max_posted,75);a.equal(R.modeRule(rules,wy,'lsv').max_posted,75);
  for(const sp of [20,25,30,35,40,45,99,null])for(const c of ['v','m','i','t','s','n']){const s=seg(sp,c);a.equal(R.cls(s,R.modeRule(rules,gal,'golf_cart')),R.cls(s,R.modeRule(rules,gal,'lsv')),'galveston '+sp+c)}
});
t('modeRule keeps stricter legal limits: cart paths only, designated roads, local bans, lower caps',()=>{
  a.ok(R.modeRule(rules,reg('oob'),'golf_cart').not_street_legal);
  a.equal(R.cls(seg(25,'c'),R.modeRule(rules,reg('oob'),'golf_cart')),0);
  a.equal(R.cls(seg(25,'s','residential',4),R.modeRule(rules,CA,'golf_cart')),3);
  const vil=R.modeRule(rules,reg('villages'),'golf_cart');a.equal(vil.max_posted,25);
  const nj=R.modeRule(rules,reg('capemay'),'lsv');a.equal(nj.max_posted,R.ruleFor(rules,reg('capemay'),'lsv').max_posted);
  for(const r of regs){const on=R.modeRule(rules,r,'golf_cart'),base=R.ruleFor(rules,r,'golf_cart');a.ok(on.max_posted<=base.max_posted,r.id);a.equal(!!on.not_street_legal,!!base.not_street_legal,r.id);a.equal(!!on.designated_only,!!base.designated_only,r.id)}
});
t('stored switch value: only an explicit golf_cart stays on; missing, lsv or junk is Off',()=>{
  a.equal(R.storedMode('golf_cart'),'golf_cart');for(const v of [null,undefined,'','lsv','cart','1','true'])a.equal(R.storedMode(v),'lsv',String(v));
});
t('switch sublabels name the active side without em dashes',()=>{
  a.equal(R.modeSub(R.modeRule(rules,CA,'lsv')),'Street-legal LSV: roads posted 35 mph or less');
  a.equal(R.modeSub(R.modeRule(rules,CA,'golf_cart')),'Golf cart: roads posted 25 mph or less');
  a.equal(R.modeSub(R.modeRule(rules,reg('galveston'),'golf_cart')),'Golf cart: roads posted 35 mph or less');
  const g=reg('galveston'),gl=R.ruleFor(rules,g,'golf_cart');
  a.equal(R.modeTitle(g,rules),'Golf cart mode (same roads as LSVs here)');a.equal(R.modeTitle(CA,rules),R.MODE_TITLE);
  a.equal(R.modeSub(R.modeRule(rules,g,'lsv'),gl),'Golf carts and LSVs: roads posted 35 mph or less');
  a.match(R.lsvHint(R.modeRule(rules,g,'lsv'),gl,g,rules),/golf carts and LSVs follow the same rule: roads posted 35 mph or less\. This switch changes nothing here/);
  a.match(R.lsvHint(R.modeRule(rules,reg('myrtle'),'lsv'),R.ruleFor(rules,reg('myrtle'),'golf_cart'),reg('myrtle'),rules),/golf carts and LSVs may both use roads posted 35 mph or less\. Leave this off/);
  a.equal(R.modeSub(R.modeRule(rules,CA,'lsv'),R.ruleFor(rules,CA,'golf_cart')),'Street-legal LSV: roads posted 35 mph or less');
  a.equal(R.lsvHint(R.modeRule(rules,CA,'lsv'),R.ruleFor(rules,CA,'golf_cart')),'Most street-legal LSVs can use 35 mph roads');
  for(const r of regs)for(const v of R.VEHICLES){const law=R.ruleFor(rules,r,'golf_cart'),m=R.modeRule(rules,r,v);a.equal((R.modeSub(m,law)+R.lsvHint(m,law)).includes('—'),false,r.id+' '+v)}
});
// Texas, every region (Max t674u and t675u, "golf carts and lsvs are all allowed"; source Mark Searcy, Mark's Karts: "Galveston doesn't have an LSV law.
// It's the same as golf carts."). Tex. Transp. Code 551.303 (NEV, posted 45 mph or less, never faster than 35) and 551.403/551.404 (golf carts, posted 35 or less):
// both fit the map's 35 mph cap, so Texas golf cart mode is the LSV rule, not the 25 mph cap.
// Max t743u (Dec 16 2026, "texas yes"): every Texas region, including the Evolution dealer towns, follows the statewide rule,
// so plain golf carts use the same roads as LSVs. No Texas region may opt out.
const TX=regs.filter(r=>r.state==='TX'),nonTX=regs.filter(r=>r.state!=='TX');
// The opt-out mechanism itself still works for a synthetic region (rule.carts_same_as_lsv false).
t('opt-out mechanism: rule.carts_same_as_lsv false keeps plain golf carts red and LSVs on the 35 mph map',()=>{
  const town={id:'optout',state:'TX',rule:{carts_same_as_lsv:false,golf_cart:{not_street_legal:true,max_posted:0,cross:false}}};
  a.ok(!R.sameRule(town,rules));a.equal(R.modeTitle(town,rules),R.MODE_TITLE);
  for(const r of [town]){const G=R.modeRule(rules,r,'golf_cart'),L=R.modeRule(rules,r,'lsv');a.ok(!R.sameRule(r,rules),r.id);
    a.ok(G.not_street_legal,r.id);a.equal(L.max_posted,35,r.id);
    for(const mph of [20,25,30,35])a.equal(R.cls(seg(mph,'v'),G),3,r.id+' golf cart '+mph+' stays red');
    for(const mph of [20,25,30,35])a.equal(R.cls(seg(mph,'v'),L),0,r.id+' LSV '+mph+' legal');
    a.equal(R.cls(seg(40,'v'),L),3,r.id+' LSV 40 red');a.equal(R.cls(seg(25,'c','path'),G),0,r.id+' cart path ok')}});
t('Texas: no region opts out, and the golf cart rule itself (ruleFor, partner pages and region pages) is not red',()=>{
  a.deepEqual(TX.filter(r=>r.rule&&r.rule.carts_same_as_lsv===false).map(r=>r.id),[]);
  a.deepEqual(TX.filter(r=>r.rule&&r.rule.golf_cart&&(r.rule.golf_cart.not_street_legal||r.rule.golf_cart.designated_only)).map(r=>r.id),[]);
  for(const id of ['weatherford','lakeway','katy','bridgecity','tomball','tyler','austinnw','ponder'])a.ok(TX.some(r=>r.id===id),id);
  for(const r of TX){const g=R.ruleFor(rules,r,'golf_cart'),l=R.ruleFor(rules,r,'lsv');
    a.ok(!g.not_street_legal&&!g.designated_only,r.id+' golf cart rule red');a.equal(g.max_posted,l.max_posted,r.id);
    a.ok(R.sameRule(r,rules),r.id);
    for(const mph of [20,25,30,35])a.notEqual(R.cls(seg(mph,'v'),R.modeRule(rules,r,'golf_cart')),3,r.id+' golf cart '+mph);
    a.equal(R.cls(seg(40,'v'),R.modeRule(rules,r,'golf_cart')),3,r.id+' golf cart 40 red')}});
t('Texas: the state flag makes every Texas region same-rule, including ones added later',()=>{
  a.equal(rules.TX.carts_same_as_lsv,true);a.ok(TX.length>=8);for(const id of ['galveston','portaransas','southpadre','rockport','crystalbeach','padre','horseshoebay','surfside'])a.ok(reg(id),id);
  for(const r of TX)a.ok(R.sameRule(r,rules),r.id);
  a.ok(R.sameRule({id:'newtown',state:'TX'},rules));a.ok(!R.sameRule({id:'newtown',state:'FL'},rules))});
t('Texas golf cart: a road posted 35 is legal, 40, 45 and 50 are not (35 mph cap, same as LSVs); no 25 mph cap',()=>{
  for(const r of TX)for(const mode of R.VEHICLES){const m=R.modeRule(rules,r,mode);
    a.equal(m.max_posted,35,r.id+' '+mode);a.equal(m.max_posted,R.ruleFor(rules,r,'lsv').max_posted,r.id);a.notEqual(m.max_posted,R.GOLF_CART_MODE_MAX);
    for(const mph of [20,25,30,35])a.notEqual(R.cls(seg(mph,'v'),m),3,r.id+' '+mode+' '+mph);
    for(const mph of [36,40,45,50,55])a.equal(R.cls(seg(mph,'v'),m),3,r.id+' '+mode+' '+mph+' stays red')}});
t('Texas: golf cart mode and LSV mode colour every road the same, except a town ban on golf carts only (flag 4)',()=>{
  for(const r of TX){const L=R.modeRule(rules,r,'lsv'),G=R.modeRule(rules,r,'golf_cart');
    for(const mph of [null,20,25,30,35,40,45,99])for(const src of ['t','v','i','c','m','s','n'])for(const hw of ['residential','secondary','primary'])for(const flag of [undefined,1,2,3])
      a.equal(R.cls(seg(mph,src,hw,flag),G),R.cls(seg(mph,src,hw,flag),L),[r.id,mph,src,hw,flag].join());
    const ban=seg(25,'v','tertiary',4);a.equal(R.cls(ban,G),3,r.id+' golf cart ban stays');a.notEqual(R.cls(ban,L),3,r.id+' LSV unaffected')}});
t('Texas labels: golf cart mode says the roads are the same, no 25 mph wording, no em dash',()=>{
  for(const r of TX){const L=R.modeRule(rules,r,'lsv'),G=R.modeRule(rules,r,'golf_cart'),gl=R.ruleFor(rules,r,'golf_cart');
    a.equal(R.modeTitle(r,rules),'Golf cart mode (same roads as LSVs here)');a.equal(R.modeSub(G,gl),'Golf cart: roads posted 35 mph or less');a.equal(R.modeSub(L,gl),'Golf carts and LSVs: roads posted 35 mph or less');
    a.match(R.lsvHint(L,gl,r,rules),/golf carts and LSVs follow the same rule: roads posted 35 mph or less/);
    for(const x of [R.modeTitle(r,rules),R.modeSub(G,gl),R.modeSub(L,gl),R.lsvHint(L,gl,r,rules)])a.equal(x.includes('\u2014')||/25 mph/.test(x),false,r.id+' '+x)}});
t('non-Texas states keep a separate golf cart rule, except Wyoming where the statute has no separate LSV rule',()=>{
  for(const st of Object.keys(rules).filter(k=>k!=='_note'&&k!=='TX'&&k!=='WY'))a.ok(!rules[st].carts_same_as_lsv,st);
  a.equal(rules.WY.carts_same_as_lsv,true);
  for(const r of nonTX){if(r.state==='WY'){a.ok(R.sameRule(r,rules),r.id);a.equal(R.modeTitle(r,rules),'Golf cart mode (same roads as LSVs here)');a.equal(R.modeRule(rules,r,'golf_cart').max_posted,R.ruleFor(rules,r,'lsv').max_posted,r.id);continue}
    a.ok(!R.sameRule(r,rules),r.id);const on=R.modeRule(rules,r,'golf_cart'),off=R.modeRule(rules,r,'lsv'),base=R.ruleFor(rules,r,'golf_cart');
    a.deepEqual(off,R.ruleFor(rules,r,'lsv'),r.id+' off');
    if(!base.not_street_legal&&base.max_posted>25)a.equal(on.max_posted,25,r.id+' on capped at 25');else a.equal(on.max_posted,base.max_posted,r.id+' on keeps its lower cap');
    a.equal(R.modeTitle(r,rules),R.MODE_TITLE,r.id)}});
console.log(`RESULT ALL PASS (${n})`);
