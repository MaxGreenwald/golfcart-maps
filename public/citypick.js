// Searchable town picker for the city chip. The hidden #city select stays the source of
// truth so existing switch, URL, and analytics behavior is unchanged.
(function(root){
const REQUEST_HREF='mailto:max@golfcartmap.com?subject=Golf%20Cart%20Maps%20area%20request';
let open=false,hi=0,nearBusy=false,nearFix=null;

function $(id){return document.getElementById(id)}
function regions(){return typeof REGIONS!=='undefined'&&REGIONS?REGIONS:[]}
function keepId(){try{return new URLSearchParams(location.search).get('r')}catch(_){return null}}
function ios(){return !!root.GCM_IOS}
function currentId(){const s=$('city');return s?s.value:(root.REG&&REG.id)||''}
function regionOf(id){return regions().find(r=>r.id===id)||null}
function stateLine(r){
  if(!r)return'';
  const code=r.state||'';
  const name=root.GCMRegions&&GCMRegions.stateName?GCMRegions.stateName(code):'';
  return name?name+' ('+code+')':code;
}
function myFix(){
  if(nearFix)return nearFix;
  try{return root.gcmMyFix&&gcmMyFix()}catch(_){return null}
}
function nearestTown(){
  const fix=myFix();
  if(!fix||typeof regionAt!=='function')return null;
  try{return regionAt(fix.lat,fix.lon!=null?fix.lon:fix.lng)}catch(_){return null}
}
function optionRows(){
  const s=$('city');
  if(!s)return[];
  return [...s.options].map(o=>({id:o.value,text:o.text}));
}
function filteredRows(query){
  const rows=optionRows();
  const q=String(query||'').trim();
  if(!q)return rows;
  const G=root.GCMRegions;
  return rows.filter(o=>{
    if(o.id==='other')return /other|us area|united states/.test(q.toLowerCase())||'other us area'.indexOf(q.toLowerCase())>=0;
    const r=regionOf(o.id)||{id:o.id,short:o.text,name:o.text};
    return G&&G.matchesQuery?G.matchesQuery(r,q):String(o.text).toLowerCase().indexOf(q.toLowerCase())>=0;
  });
}
function el(html){const d=document.createElement('div');d.innerHTML=html;return d.firstElementChild}

function ensure(){
  let box=$('cityPick');
  if(box)return box;
  box=el('<div id="cityPick" hidden role="dialog" aria-modal="true" aria-labelledby="cityPickTitle">'+
    '<div class="cpbk" data-cp-close="1"></div>'+
    '<div class="cpcard">'+
      '<div class="cph"><div id="cityPickTitle">Choose a town</div><button type="button" class="cpx" data-cp-close="1" aria-label="Close town picker">✕</button></div>'+
      '<div class="cps"><input id="cityPickQ" type="text" inputmode="search" enterkeyhint="search" autocomplete="off" autocorrect="off" spellcheck="false" placeholder="Search town or state" aria-label="Search towns">'+
      '<button type="button" class="cpclear" id="cityPickClear" hidden aria-label="Clear search">Clear</button></div>'+
      '<div class="cpnear" id="cityPickNear"></div>'+
      '<div class="cplist" id="cityPickList" role="listbox" aria-label="Towns"></div>'+
    '</div></div>');
  document.body.appendChild(box);
  box.addEventListener('click',e=>{
    if(e.target&&e.target.getAttribute('data-cp-close'))close();
    const row=e.target.closest&&e.target.closest('[data-city-id]');
    if(row)pick(row.getAttribute('data-city-id'));
    if(e.target&&e.target.id==='cityPickNearMe')requestNear();
  });
  const q=$('cityPickQ');
  q.addEventListener('input',()=>{hi=0;render()});
  q.addEventListener('keydown',onKey);
  $('cityPickClear').onclick=()=>{q.value='';hi=0;render();q.focus()};
  return box;
}

function rowHtml(o,opts){
  const r=regionOf(o.id);
  const cur=o.id===currentId();
  const near=opts&&opts.near;
  const sub=o.id==='other'?'Unmapped US area':stateLine(r);
  const marks=[];
  if(near)marks.push('<span class="cpmark">Near you</span>');
  if(cur)marks.push('<span class="cpmark cur">Current town</span>');
  return '<button type="button" class="cprow'+(cur?' on':'')+(near?' near':'')+(opts&&opts.active?' hi':'')+'" role="option" data-city-id="'+o.id+'" aria-selected="'+(cur?'true':'false')+'">'+
    '<span class="cpname">'+esc(o.text)+'</span>'+
    (sub?'<span class="cpsub">'+esc(sub)+'</span>':'')+
    (marks.length?'<span class="cpmarks">'+marks.join('')+'</span>':'')+
    '</button>';
}
function esc(s){return String(s||'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]))}

function render(){
  const q=$('cityPickQ');
  const query=q?q.value:'';
  const clear=$('cityPickClear');
  if(clear)clear.hidden=!String(query).trim();
  const rows=filteredRows(query);
  const near=nearestTown();
  const nearBox=$('cityPickNear');
  const list=$('cityPickList');
  if(!nearBox||!list)return;
  const current=optionRows().find(o=>o.id===currentId());
  if(!String(query).trim()){
    if(near){
      const nrow=optionRows().find(o=>o.id===near.id)||{id:near.id,text:(root.GCMRegions&&GCMRegions.label(near))||near.short||near.name};
      nearBox.innerHTML='<div class="cplab">Near you</div>'+rowHtml(nrow,{near:true,active:hi===-1});
    }else{
      nearBox.innerHTML='<div class="cplab">Current town</div>'+
        (current?rowHtml(current,{active:false}):'')+
        '<button type="button" class="cpnbtn" id="cityPickNearMe">Near me</button>';
    }
  }else if(near&&rows.some(o=>o.id===near.id)){
    const nrow=rows.find(o=>o.id===near.id);
    nearBox.innerHTML='<div class="cplab">Near you</div>'+rowHtml(nrow,{near:true});
  }else nearBox.innerHTML='';
  if(!rows.length){
    list.innerHTML='<div class="cpempty" id="cityPickEmpty"><b>No matching towns</b><p>Try a town name, state, or two-letter state code.</p><a href="'+REQUEST_HREF+'">Request a new area</a></div>';
    return;
  }
  if(hi>=rows.length)hi=rows.length-1;
  if(hi<0)hi=0;
  list.innerHTML='<div class="cplab">All towns, A to Z</div>'+rows.map((o,i)=>rowHtml(o,{active:i===hi,near:near&&near.id===o.id})).join('');
}

function visibleIds(){
  return filteredRows($('cityPickQ')&&$('cityPickQ').value).map(o=>o.id);
}

function pick(id){
  const s=$('city');
  if(!s||s.disabled||!id)return;
  close();
  if(s.value===id)return;
  s.value=id;
  s.dispatchEvent(new Event('change'));
}

function onKey(e){
  if(!open)return;
  if(e.key==='Escape'){e.preventDefault();close();return}
  const ids=visibleIds();
  if(e.key==='ArrowDown'){e.preventDefault();if(ids.length){hi=Math.min(ids.length-1,hi+1);render();scrollHi()}return}
  if(e.key==='ArrowUp'){e.preventDefault();if(ids.length){hi=Math.max(0,hi-1);render();scrollHi()}return}
  if(e.key==='Enter'){e.preventDefault();if(ids.length)pick(ids[Math.max(0,hi)]);return}
}
function scrollHi(){
  const row=$('cityPickList')&&$('cityPickList').querySelector('.cprow.hi');
  if(row&&row.scrollIntoView)row.scrollIntoView({block:'nearest'});
}

function requestNear(){
  if(nearBusy||!navigator.geolocation)return;
  nearBusy=true;
  const btn=$('cityPickNearMe');
  if(btn)btn.textContent='Finding you...';
  navigator.geolocation.getCurrentPosition(pos=>{
    nearBusy=false;
    nearFix={lat:pos.coords.latitude,lon:pos.coords.longitude};
    if(open)render();
  },()=>{
    nearBusy=false;
    const b=$('cityPickNearMe');
    if(b)b.textContent='Near me';
    const near=$('cityPickNear');
    if(near&&open)near.insertAdjacentHTML('beforeend','<div class="cpnote">Location is off. Search by town or state.</div>');
  },{timeout:8000,maximumAge:600000});
}

function openPick(){
  const s=$('city');
  if(!s||s.disabled)return;
  const box=ensure();
  open=true;hi=0;
  box.hidden=false;
  document.body.classList.add('city-pick-open');
  const chip=document.querySelector('.chip.city');
  if(chip)chip.setAttribute('aria-expanded','true');
  const q=$('cityPickQ');
  q.value='';
  render();
  setTimeout(()=>{try{q.focus({preventScroll:true})}catch(_){q.focus()}},0);
}
function close(){
  const box=$('cityPick');
  open=false;
  if(box)box.hidden=true;
  document.body.classList.remove('city-pick-open');
  const chip=document.querySelector('.chip.city');
  if(chip)chip.setAttribute('aria-expanded','false');
}

function bindChip(){
  const chip=document.querySelector('.chip.city');
  const s=$('city');
  if(!chip||chip._cityPickBound)return;
  chip._cityPickBound=1;
  chip.setAttribute('role','button');
  chip.setAttribute('tabindex','0');
  chip.setAttribute('aria-haspopup','dialog');
  chip.setAttribute('aria-expanded','false');
  chip.setAttribute('aria-controls','cityPick');
  if(s)s.tabIndex=-1;
  chip.addEventListener('click',e=>{
    e.preventDefault();
    e.stopPropagation();
    if(open)close();else openPick();
  });
  chip.addEventListener('keydown',e=>{
    if(e.key==='Enter'||e.key===' '){e.preventDefault();if(open)close();else openPick()}
  });
  document.addEventListener('keydown',e=>{
    if(open&&e.key==='Escape'){e.preventDefault();close()}
  });
}

if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bindChip);
else bindChip();

const api={open:openPick,close,render,filteredRows,pick,isOpen:()=>open};
root.GCMCityPick=api;
if(typeof module==='object'&&module.exports)module.exports=api;
})(typeof window!=='undefined'?window:globalThis);
