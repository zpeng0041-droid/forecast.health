/* Concentration and AF use the same complete administrative geometries. */
'use strict';
let adminResults=new Map(),adminRequest=0;
const regionalCache=new Map();
const afMode=()=>state.metric==='af';
const selectedReference=()=>['histnat','fixed70','fixed100'].includes(state.afReference)?state.afReference:'histnat';
const afColours=['#2c7bb6','#abd9e9','#ffffbf','#fdae61','#d7191c'];
function afColour(v){return afColours[v<2?0:v<4?1:v<6?2:v<8?3:4];}
function regionConcentrationStyle(feature){
 if(window.AtlasStations?.active())return {color:'#99aaa9',weight:.5,fillColor:'#f6f5ef',fillOpacity:.95};
 const value=adminResults.get(feature.properties.shapeID)?.value;
 const colour=Number.isFinite(value)?afMode()?afColour(value):`rgb(${ozoneColour(value).join(',')})`:'#e5e8e5';
 return {color:'#657875',weight:.55,fillColor:colour,fillOpacity:.87};
}
function regionResultText(result){
 if(!Number.isFinite(result?.value))return 'No data';
 if(!afMode())return `${result.value.toFixed(1)} µg/m³ · Population-weighted MDA8`;
 return `${result.value.toFixed(2)}% AF · 95% simulation interval ${result.lower.toFixed(2)}% to ${result.upper.toFixed(2)}%`;
}
function updateSelectedConcentration(){
 if(window.AtlasStations?.active())return window.AtlasStations.updateSelection();
 const id=state.selected?.feature.properties.shapeID,r=adminResults.get(id);
 $('selected-concentration').textContent=afMode()&&Number.isFinite(r?.value)?`${r.value.toFixed(2)}% AF`:regionResultText(r);
 $('selected-interval').hidden=!afMode()||!Number.isFinite(r?.value);
 $('selected-interval').textContent=afMode()&&Number.isFinite(r?.value)?`95% simulation interval: ${r.lower.toFixed(2)}% to ${r.upper.toFixed(2)}%`:'';
 const meta=ozoneMeta?`${ozoneMeta.source_name} · Batch ${ozoneMeta.batch_date} · ${ozoneMeta.date} local date · Lead +${ozoneMeta.lead}`:'';
 $('selected-method').textContent=meta;
 window.AtlasSeries?.render(r?.history_mda8?.concat(r.values)||[],ozoneMeta?.batch_date,ozoneMeta?.lead,'NASA GEOS-CF history · Selected-source forecast');
 $('selected-population').textContent=Number.isFinite(r?.population)&&r.population>0?`${r.population.toLocaleString('en',{maximumFractionDigits:0})} estimated residents · Population-pixel intersection weights`:'';
}
function updateMetricLegend(){
 const af=afMode(),ready=!!ozoneMeta?.health_risk?.af_signature;
 $('af-reference-field').hidden=!af;
 if($('history-source-field'))$('history-source-field').hidden=!af;
 $('ozone-legend').hidden=!ozoneMeta||(af&&!ready);
 $('legend-measure').textContent=af?'Attributable fraction':'Population-weighted MDA8';$('legend-units').textContent=af?'%':'µg/m³';
 const ticks=document.querySelector('.ramp-ticks');ticks.replaceChildren();
 for(const t of af?['<2','2–<4','4–<6','6–<8','≥8']:['0','50','100','150','200+'])ticks.append(textNode(t));
 const ramp=document.querySelector('.colour-ramp');
 ramp.style.background=af?'linear-gradient(to right,'+afColours.flatMap((c,i)=>[`${c} ${i*20}%`,`${c} ${(i+1)*20}%`]).join(',')+')':'';
 $('legend-note').textContent=af?'500 simulations · Grey: no data · Display categories':'Fixed scale · Grey: no data · Actual values retained above 200';
 $('context-metric').textContent=af?'Seven-day AF · %':ozoneMeta?'Local-day MDA8 · µg/m³':'MDA8 · Unavailable';
 $('health-risk-note').hidden=!af;
 $('health-risk-note').textContent=!ready?'Verified AF results are being prepared for this batch.':selectedReference()==='histnat'?
  'Natural reference · 14 equally likely hist-nat members and ERF uncertainty · 500 simulations. Historical days include NASA forecast backfill.':
  'Fixed reference: 60 µg/m³ on all seven days · ERF uncertainty · 500 simulations. Historical days include NASA forecast backfill.';
}
function repaintAdministrativeResults(){
 for(const layer of [worldLayer,detailLayer])layer?.eachLayer(l=>{
  if(l.getTooltip()?.isOpen())l.closeTooltip();l.setStyle(regionConcentrationStyle(l.feature));
 });
 if(state.selected)state.selected.setStyle({color:'#084a48',weight:2});
 updateSelectedConcentration();updateMetricLegend();window.dispatchEvent(new Event('adminresultschange'));
}
async function refreshAdministrativeOzone(){
 if(window.AtlasStations?.active()){++adminRequest;return window.AtlasStations.refresh();}
 const token=++adminRequest,forecast=ozoneMeta,af=afMode(),reference=selectedReference();
 adminResults=new Map();repaintAdministrativeResults();
 if(document.body){document.body.dataset.resultStatus='loading';document.body.dataset.resultCount='0';delete document.body.dataset.resultError;}
 if(!forecast)return;
 if(af&&!forecast.health_risk?.af_signature){if(document.body)document.body.dataset.resultStatus='unavailable';return;}
 const keys=window.AtlasScope?.layers()||['world'];let cursor=0;
 try{
  const worker=async()=>{while(cursor<keys.length&&token===adminRequest){
   const key=keys[cursor++],url=forecast.base_url+'/'+key+'.json',cacheKey=url+'|'+(forecast.health_risk?.af_signature||'concentration');let d=regionalCache.get(cacheKey);
   if(!d){const response=await fetch(atlasURL(url+'?v='+encodeURIComponent(forecast.health_risk?.af_signature||forecast.source_signature)));if(!response.ok)throw Error('Regional data unavailable');d=await response.json();regionalCache.set(cacheKey,d);if(regionalCache.size>300)regionalCache.delete(regionalCache.keys().next().value);}
   if(d.batch_date!==forecast.batch_date||d.source!==forecast.source||d.source_signature!==forecast.source_signature)throw Error('Regional data do not match the selected batch.');
   if(af&&d.af_signature!==forecast.health_risk.af_signature)throw Error('AF does not match this verified release.');
   if(token!==adminRequest)return;
   for(const r of d.regions){
    const selected=r.af?.[reference],k=forecast.lead-1;
    adminResults.set(r.id,{...r,value:af?selected?.mean?.[k]??null:r.values[k],lower:af?selected?.lower?.[k]??null:null,upper:af?selected?.upper?.[k]??null:null});
   }
  }};
  await Promise.all([worker(),worker(),worker(),worker()]);if(token!==adminRequest)return;
  if(document.body){document.body.dataset.resultStatus='ready';document.body.dataset.resultCount=String(adminResults.size);}
  repaintAdministrativeResults();
 }catch(error){if(token!==adminRequest)return;adminResults=new Map();repaintAdministrativeResults();$('context-metric').textContent=error.message;
  if(document.body){document.body.dataset.resultStatus='error';document.body.dataset.resultError=error.message;}console.warn('Regional result load:',error.message);}
}
window.addEventListener('ozoneloaded',refreshAdministrativeOzone);
window.addEventListener('boundarychange',refreshAdministrativeOzone);
window.addEventListener('regionselected',updateSelectedConcentration);
window.addEventListener('metricchange',refreshAdministrativeOzone);
window.addEventListener('afreferencechange',refreshAdministrativeOzone);
if(ozoneMeta)void refreshAdministrativeOzone();