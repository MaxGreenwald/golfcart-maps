// regions.js: the city picker list. Sorted A-Z by display name at render time, so new regions in
// data/regions.json always land in order (regions.json itself keeps San Diego first: it's the default
// and REGIONS[0] fallback). Used by app.js (the city chip in the top row) and the Node test tests/test_city_order.py.
(function(root){
const label=r=>r.short||r.name||r.id;
const byName=(a,b)=>label(a).localeCompare(label(b),'en',{sensitivity:'base',numeric:true});  // ties keep regions.json order, as scripts/test_regions.py expects
// regions: the regions.json list; keepId: a hidden region opened by link (?r=) stays selectable; ios: same picker text on every platform
function pickerList(regions,keepId,ios){return (regions||[]).filter(r=>!r.hidden||r.id===keepId).slice().sort(byName).map(r=>({id:r.id,text:label(r)}))}
const STATE_NAMES={AL:'Alabama',AK:'Alaska',AZ:'Arizona',AR:'Arkansas',CA:'California',CO:'Colorado',CT:'Connecticut',DE:'Delaware',DC:'District of Columbia',FL:'Florida',GA:'Georgia',HI:'Hawaii',ID:'Idaho',IL:'Illinois',IN:'Indiana',IA:'Iowa',KS:'Kansas',KY:'Kentucky',LA:'Louisiana',ME:'Maine',MD:'Maryland',MA:'Massachusetts',MI:'Michigan',MN:'Minnesota',MS:'Mississippi',MO:'Missouri',MT:'Montana',NE:'Nebraska',NV:'Nevada',NH:'New Hampshire',NJ:'New Jersey',NM:'New Mexico',NY:'New York',NC:'North Carolina',ND:'North Dakota',OH:'Ohio',OK:'Oklahoma',OR:'Oregon',PA:'Pennsylvania',RI:'Rhode Island',SC:'South Carolina',SD:'South Dakota',TN:'Tennessee',TX:'Texas',UT:'Utah',VT:'Vermont',VA:'Virginia',WA:'Washington',WV:'West Virginia',WI:'Wisconsin',WY:'Wyoming'};
function stateName(code){return STATE_NAMES[String(code||'').toUpperCase()]||''}
function aliasList(r){const a=r&&(r.aliases||r.alias);if(!a)return[];return Array.isArray(a)?a:[a]}
function searchHay(r){
  if(!r)return'';
  const bits=[r.short,r.name,r.id,r.slug,r.label,r.state,stateName(r.state)].concat(aliasList(r));
  return bits.filter(Boolean).join(' ').toLowerCase();
}
function matchesQuery(r,query){
  const q=String(query||'').trim().toLowerCase();
  if(!q)return true;
  const hay=searchHay(r);
  return q.split(/\s+/).every(tok=>hay.indexOf(tok)>=0);
}
function regionById(regions,id){return (regions||[]).find(r=>r.id===id)||null}
// Filter pickerList rows. Order stays A-Z. keepId still keeps a hidden ?r= town.
function filterList(regions,keepId,ios,query){
  const list=pickerList(regions,keepId,ios);
  const q=String(query||'').trim();
  if(!q)return list;
  return list.filter(o=>{
    const r=regionById(regions,o.id)||{id:o.id,short:o.text,name:o.text};
    return matchesQuery(r,q);
  });
}
const api={pickerList,label,byName,STATE_NAMES,stateName,searchHay,matchesQuery,filterList};
if(typeof module==='object'&&module.exports)module.exports=api;else root.GCMRegions=api;
})(typeof window!=='undefined'?window:globalThis);
