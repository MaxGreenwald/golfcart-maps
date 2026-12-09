// Before/after of the Texas same-rule change, per Texas region, using the real tiles and the real rule module.
// usage: node scripts/texas_same_rule_impact.js [--before path/to/old/roadrule.js] [--json out.json]
// "before" is the old module (default: git show origin/master:public/roadrule.js into a temp file). Counts unique road segments that change color
// in the main map's two views (Off = LSV view, On = golf cart view). Also prints, for information only, how many roads posted 36 to 45 mph
// a 45 mph threshold would open (it is NOT the shipped rule; see AGENTS.md rule 47).
const fs=require('fs'),path=require('path'),cp=require('child_process'),os=require('os');
const arg=n=>{const i=process.argv.indexOf(n);return i>0?process.argv[i+1]:null};
let beforePath=arg('--before');
if(!beforePath){beforePath=path.join(os.tmpdir(),'roadrule_before.js');fs.writeFileSync(beforePath,cp.execSync('git show origin/master:public/roadrule.js',{cwd:path.join(__dirname,'..')}))}
const New=require('../public/roadrule.js'),Old=require(path.resolve(beforePath));
const PUB=path.join(__dirname,'..','public'),rules=JSON.parse(fs.readFileSync(PUB+'/data/rules.json')),regs=JSON.parse(fs.readFileSync(PUB+'/data/regions.json'));
const hav=(a,b)=>{const r=Math.PI/180,dl=(b[1]-a[1])*r,dn=(b[0]-a[0])*r,x=Math.sin(dl/2)**2+Math.cos(a[1]*r)*Math.cos(b[1]*r)*Math.sin(dn/2)**2;return 12742000*Math.asin(Math.sqrt(x))};
const len=p=>{let d=0;for(let i=1;i<p.length;i++)d+=hav(p[i-1],p[i]);return d};
const MI=1609.344,r2=x=>Math.round(x*100)/100;
const out=[];
for(const reg of regs.filter(r=>r.state==='TX')){
  const dir=path.join(PUB,'data',reg.id,'tiles');if(!fs.existsSync(dir))continue;
  const v={};for(const mode of ['lsv','golf_cart']){v[mode]={old:Old.modeRule(rules,reg,mode),nw:New.modeRule(rules,reg,mode)}}
  const o={id:reg.id,name:reg.name,beta:!!reg.beta,segments:0,road_mi:0,views:{},opens_at_45:{segments:0,mi:0}},seen=new Set();
  for(const m of ['lsv','golf_cart'])o.views[m]={red_to_green:{segments:0,mi:0},green_to_red:{segments:0,mi:0},old_green_mi:0,new_green_mi:0};
  const R45={...New.modeRule(rules,reg,'lsv'),max_posted:45};
  for(const f of fs.readdirSync(dir)){for(const s of JSON.parse(fs.readFileSync(path.join(dir,f)))){
    const k=s[5]+'_'+s[6]+'_'+s[7][0];if(seen.has(k))continue;seen.add(k);
    const m=len(s[7])/MI;o.segments++;o.road_mi+=m;
    for(const mode of ['lsv','golf_cart']){const a=Old.cls(s,v[mode].old)!==3,b=New.cls(s,v[mode].nw)!==3,x=o.views[mode];
      if(a)x.old_green_mi+=m;if(b)x.new_green_mi+=m;
      if(!a&&b){x.red_to_green.segments++;x.red_to_green.mi+=m}if(a&&!b){x.green_to_red.segments++;x.green_to_red.mi+=m}}
    if(New.cls(s,v.lsv.nw)===3&&New.cls(s,R45)!==3){o.opens_at_45.segments++;o.opens_at_45.mi+=m}}}
  o.road_mi=r2(o.road_mi);o.opens_at_45.mi=r2(o.opens_at_45.mi);
  for(const m in o.views){const x=o.views[m];for(const k of ['old_green_mi','new_green_mi'])x[k]=r2(x[k]);for(const k of ['red_to_green','green_to_red'])x[k].mi=r2(x[k].mi)}
  out.push(o)}
const j=arg('--json');if(j)fs.writeFileSync(j,JSON.stringify(out,null,1));
const row=(o,m)=>{const x=o.views[m];return `${o.id.padEnd(13)}${m.padEnd(10)} segs ${String(o.segments).padStart(6)}  red->green ${String(x.red_to_green.segments).padStart(5)} (${x.red_to_green.mi} mi)  green->red ${String(x.green_to_red.segments).padStart(5)} (${x.green_to_red.mi} mi)  green mi ${x.old_green_mi} -> ${x.new_green_mi}`};
for(const m of ['lsv','golf_cart']){console.log('--- view:',m==='lsv'?'default (LSV) view':'golf cart mode view');for(const o of out)console.log(row(o,m))}
console.log('--- information only: roads posted 36-45 mph that a 45 mph cap would open (NOT shipped)');for(const o of out)console.log(o.id.padEnd(13),o.opens_at_45.segments,'segments',o.opens_at_45.mi,'mi');
