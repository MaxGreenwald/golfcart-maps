// Road Coverage dashboard numbers (scripts/road_coverage.py): computed from public/data with the map's own rule module.
// Same dedupe and haversine as scripts/site_stats.js. Road classes match the main map (public/app.js): cart path,
// legal (posted), likely legal (assumed, or an untagged secondary/tertiary/unclassified road: app.js unk), not allowed.
const fs=require('fs'),path=require('path'),P=path.join(__dirname,'..','public','data')+'/';
const R=require(path.join(__dirname,'..','public','roadrule.js'));
const rules=JSON.parse(fs.readFileSync(P+'rules.json')),regs=JSON.parse(fs.readFileSync(P+'regions.json')).filter(r=>!r.hidden);
const hav=(a,b)=>{const r=Math.PI/180,dl=(b[1]-a[1])*r,dn=(b[0]-a[0])*r,x=Math.sin(dl/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dn/2)**2;return 7917.5*Math.asin(Math.sqrt(x))};
const GOV=/gov|\.us$|\.mil$|cityof|townof|countyof|codebook|ecode360|municode|amlegal|elaws|legislature/i;
const GOVLABEL=/\b[A-Z]{0,4}DOT\b|FHWA|County|City of|Town of|Municipal Code|Ordinance|\bOrd\.|Statute|Sheriff|Police/;
function kind(src){const u=src[0]||'',l=src[1]||'';if(!/^https?:\/\//.test(u))return null;
  let host='';try{host=new URL(u).hostname}catch(_){return null}
  if(/^Mapillary|Street View|posted sign/i.test(l)||/mapillary\.com$/.test(host))return 'sign';
  return GOV.test(host)||GOVLABEL.test(l)?'gov':'other'}
function cat(s,R0,reg){if(s[3]==='c')return 'cartpath';const c=R.cls(s,R0);if(c===3)return 'no';
  const unk=reg.id!=='sd'&&reg.id!=='villages'&&s[3]==='i'&&/^(secondary|tertiary|unclassified)/.test(s[1]);
  return c===1||unk?'likely':'legal'}
const short=t=>t.length<=90?t:t.slice(0,88).replace(/\s+\S*$/,'').replace(/[,;(]+$/,'')+'...';
// Small residential classes only. Untagged secondary/tertiary/unclassified/primary/trunk roads and links stay out (genuinely uncertain).
const MODEL_HW=/^(residential|living_street|service)$/;
const z=()=>({legal:0,likely:0,cartpath:0,no:0});
const out=[];
for(const reg of regs){const d=P+reg.id+'/';if(!fs.existsSync(d+'tiles'))continue;
 const ix=JSON.parse(fs.readFileSync(d+'index.json')),src=ix.sources||[],meta=ix.meta||{};
 const RL=R.modeRule(rules,reg,'lsv'),RC=R.modeRule(rules,reg,'golf_cart'),law=R.ruleFor(rules,reg,'golf_cart');
 const o={id:reg.id,segments:0,road_mi:0,lsv:z(),cart:z(),lsv_n:z(),posted_mi:0,src:{gov:{n:0,mi:0},sign:{n:0,mi:0},other:{n:0,mi:0}},groups:{},codes:{},model_mi:0};
 const seen=new Set();
 for(const f of fs.readdirSync(d+'tiles').sort())for(const s of JSON.parse(fs.readFileSync(d+'tiles/'+f))){
  const g=s[7],k=s[5]+'|'+s[6]+'|'+g[0]+'|'+g[g.length-1]+'|'+g.length;if(seen.has(k))continue;seen.add(k);
  let m=0;for(let i=1;i<g.length;i++)m+=hav(g[i-1],g[i]);
  o.segments++;o.road_mi+=m;o.codes[s[3]]=(o.codes[s[3]]||0)+m;
  // Automated Road-Class Model: small neighborhood streets with no recorded speed, drawn at the 25 mph road-type default.
  if(s[3]==='i'&&MODEL_HW.test(s[1]))o.model_mi+=m;
  const cl=cat(s,RL,reg);o.lsv[cl]+=m;o.lsv_n[cl]++;o.cart[cat(s,RC,reg)]+=m;
  if(s[2]!=null&&s[2]!==99)o.posted_mi+=m;
  const si=s.length>8?s[8]:-1;if(si!=null&&si>=0&&si<src.length){const kd=kind(src[si]);if(kd){o.src[kd].n++;o.src[kd].mi+=m;
   const lab=short(String(src[si][1]||'').split(':')[0].trim()),gk=kd+'|'+lab;const G=o.groups[gk]||(o.groups[gk]={kind:kd,label:lab,url:src[si][0],n:0,mi:0,urls:new Set()});G.n++;G.mi+=m;G.urls.add(src[si][0])}}
 }
 o.groups=Object.values(o.groups).map(G=>({kind:G.kind,label:G.label,url:G.url,n:G.n,mi:G.mi,links:G.urls.size})).sort((a,b)=>b.mi-a.mi);
 o.rule={lsv:{max_posted:RL.max_posted,cite:RL.cite||'',sub:R.modeSub(RL,law)},cart:{max_posted:RC.max_posted,cite:law.cite||'',sub:R.modeSub(RC,law),not_street_legal:!!RC.not_street_legal,designated_only:!!RC.designated_only}};
 o.tiles=meta.tiles||[];o.tileSize=meta.tileSize||null;o.generated=meta.generated||null;
 out.push(o)}
process.stdout.write(JSON.stringify(out));
