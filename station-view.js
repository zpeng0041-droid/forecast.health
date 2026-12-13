/* Point validation view: station observations and matched native-grid forecasts. */
'use strict';
(()=>{
 state.historySource='nasa';
 let data=null,groupData=null,background=null,outlines=null,points=null,selected=null,request=0,loadRequest=0;
 const contexts=new Map(),active=()=>state.metric==='af'&&state.historySource==='station';
 const empty=()=>({type:'FeatureCollection',features:[]});
 const originalUI=updateUI,originalCountry=chooseCountry;
 updateUI=function(){originalUI();if(active())labels();};
 chooseCountry=function(iso){return active()?loadCountryBackground(iso||'',true):originalCountry(iso);};
 function filtered(){return (data?.stations||[]).filter(s=>state.country?s.iso3===state.country:state.scope==='global'||(groupData?.country_paths[s.iso3]||[]).includes(state.scope));}
 async function prepare(){
  if(!data){const batch=ozoneMeta?.batch_date||latestForecast?.batch_date;if(!batch)return;
   data=await getJSON(`/stations/${batch}.json`);if(data.status!=='ready'||data.n_stations!==data.stations.length||data.batch_date!==batch)throw Error('Station data do not match this batch');
   groupData=await getJSON('/data/region-groups.json');
  }
 }
 function labels(){
  const on=active();
  for(const id of ['admin-level-label','admin-level-picker','admin-region-label','region-search','region','region-search-status'])$(id).hidden=on;
  if(on)$('level-help').hidden=true;
  $('context-level').previousElementSibling.textContent=on?'Display':'Region level';
  $('context-count').previousElementSibling.textContent=on?'Stations':'Areas';
  $('selection-card').querySelector('.eyebrow').textContent=on?'SELECTED STATION':'SELECTED REGION';
  $('station-select-field').hidden=!on;
  if(!on){$('station-chart').hidden=true;return;}
  const name=state.country?friendlyName(state.country):$('geographic-scope').selectedOptions[0]?.textContent||'Global';
  $('map-title').textContent=`${name} · Station AF`;$('breadcrumb').textContent=`${name.toUpperCase()} / STATIONS`;
  $('layer-label').textContent=state.country?'Station points · ADM1 background · ADM0 outline':'Station points · ADM0 overview';$('context-level').textContent='Stations';
  $('context-area').textContent=name;$('context-count').textContent=String(filtered().length);
  $('scope-help').textContent='Station view uses fixed ADM1 context and bold ADM0 outlines. Country, source, lead and reference remain selectable.';
  $('source-short').textContent='OpenAQ station observations · Native-grid forecasts · geoBoundaries gbOpen';
  $('health-risk-note').textContent=`Station observations: 7–12 Dec · ${selectedReference()==='histnat'?'14 hist-nat members + ERF':'Fixed 60 µg/m³ + ERF'} · 500 simulations. Forecasts are matched native-grid values, without bias correction.`;
 }
 function result(s){const f=s.forecasts[ozoneMeta?.source],k=(ozoneMeta?.lead||1)-1,r=f?.af[selectedReference()];return {value:r?.mean[k],lower:r?.lower[k],upper:r?.upper[k]};}
 function tooltip(s){const d=document.createElement('div');d.append(textNode(s.name,'strong'),textNode(regionResultText(result(s)),'div'));return d;}
 function select(s,fit=false){
  clearSelection();selected=s;$('selection-card').hidden=false;updateSelection();$('station-select').value=s.id;
  if(fit){if(window.AtlasGlobe?.getState().enabled)AtlasGlobe.getMap().flyTo({center:[s.longitude,s.latitude],zoom:7,duration:500});else map.setView([s.latitude,s.longitude],7);}
 }
 function updateSelection(){
  if(!active()||!selected)return;
  const s=selected,r=result(s),f=s.forecasts[ozoneMeta.source];$('selection-card').hidden=false;
  $('selected-name').textContent=s.name;$('selected-id').textContent=`${friendlyName(s.iso3)} · OpenAQ ${s.location_id} · ${s.latitude.toFixed(3)}°, ${s.longitude.toFixed(3)}°`;
  $('selected-concentration').textContent=Number.isFinite(r.value)?`${r.value.toFixed(2)}% AF`:'No data';
  $('selected-interval').hidden=!Number.isFinite(r.value);$('selected-interval').textContent=Number.isFinite(r.value)?`95% simulation interval: ${r.lower.toFixed(2)}% to ${r.upper.toFixed(2)}%`:'';
  $('selected-method').textContent=`${s.timezone} · ${ozoneMeta.source_name} · ${ozoneMeta.date} · +${ozoneMeta.lead}`;
  $('selected-population').replaceChildren(textNode(`Provider: ${s.provider} · 6 observed days with isolated-hour interpolation · Forecast grid ${f.grid.resolution_degrees}° (${f.grid.longitude.toFixed(2)}°, ${f.grid.latitude.toFixed(2)}°). `));
  const link=textNode('OpenAQ station ↗','a');link.href=s.url;link.target='_blank';link.rel='noopener';$('selected-population').append(link);
  $('open-country-detail').hidden=true;chart(s);
 }
 function chart(s){window.AtlasSeries.render([...s.history_mda8,...s.forecasts[ozoneMeta.source].mda8],ozoneMeta.batch_date,ozoneMeta.lead,'OpenAQ history · Selected-source forecast');}
 function getGlobe(){const g=window.AtlasGlobe?.getMap();return window.AtlasGlobe?.getState().ready?g:null;}
 function globeLayers(){
  const g=getGlobe();if(!g)return;
  if(!g.getSource('station-outline')){g.addSource('station-outline',{type:'geojson',data:empty(),tolerance:0});g.addLayer({id:'station-outline-line',type:'line',source:'station-outline',paint:{'line-color':'#465e65','line-width':1.8}});}
  if(!g.getSource('station-points')){
   g.addSource('station-points',{type:'geojson',data:empty()});g.addLayer({id:'station-point-circles',type:'circle',source:'station-points',paint:{'circle-radius':['interpolate',['linear'],['zoom'],1,4,7,7],'circle-color':['get','colour'],'circle-stroke-color':'#fff','circle-stroke-width':1.1,'circle-opacity':.95}});
   g.on('click','station-point-circles',e=>{const s=data?.stations.find(s=>s.id===e.features?.[0]?.properties.id);if(s)select(s);});
   g.on('mouseenter','station-point-circles',()=>g.getCanvas().style.cursor='pointer');g.on('mouseleave','station-point-circles',()=>g.getCanvas().style.cursor='');
  }
  if(lastOutlineRevision!==outlineRevision||lastOutlineActive!==active()){g.getSource('station-outline').setData(active()?outlineData():empty());lastOutlineRevision=outlineRevision;lastOutlineActive=active();}
  g.getSource('station-points').setData(active()?pointData():empty());
 }
 let outlineFeatures=[],outlineRevision=0,lastOutlineRevision=-1,lastOutlineActive=false;
 function outlineData(){return {type:'FeatureCollection',features:outlineFeatures};}
 function pointData(){return {type:'FeatureCollection',features:filtered().map(s=>({type:'Feature',geometry:{type:'Point',coordinates:[s.longitude,s.latitude]},properties:{id:s.id,colour:Number.isFinite(result(s).value)?afColour(result(s).value):'#e5e8e5'}}))};}
 async function refresh(){
  if(!active())return;const token=++request;
  if(!ozoneMeta)return;
  try{
   await prepare();if(token!==request||!active())return;
   if(points)map.removeLayer(points);points=L.layerGroup();
   const shown=filtered();for(const s of shown){const r=result(s),marker=L.circleMarker([s.latitude,s.longitude],{radius:6,color:'#fff',weight:1.1,fillColor:Number.isFinite(r.value)?afColour(r.value):'#e5e8e5',fillOpacity:.95});marker.bindTooltip(()=>tooltip(s));marker.on('click',()=>select(s));points.addLayer(marker);}
   points.addTo(map);const picker=$('station-select'),keep=selected?.id;picker.replaceChildren(new Option('Choose a station…',''));
   for(const s of [...shown].sort((a,b)=>a.name.localeCompare(b.name)))picker.add(new Option(`${s.name} · ${friendlyName(s.iso3)}`,s.id));picker.value=keep||'';
   updateMetricLegend();labels();updateSelection();globeLayers();document.body.dataset.stationStatus='ready';document.body.dataset.stationCount=String(shown.length);
  }catch(e){message(e.message,true);document.body.dataset.stationStatus='error';document.body.dataset.stationError=e.message;}
 }
 async function context(iso){
  if(contexts.has(iso))return contexts.get(iso);
  const known=['CHN','KOR','ZAF','THA','VNM','ISL','AUS','CYP','HUN'].includes(iso);
  let c;
  if(known){const response=await fetch(atlasURL(`/stations/backgrounds/${iso}.json.gz`));if(!response.ok)throw Error('Station boundary unavailable');c=JSON.parse(await readAtlasJSONText(response));}
  else{
   c={ADM0:{type:'FeatureCollection',features:world.features.filter(f=>f.properties.iso===iso)},ADM1:empty()};
   for(const level of [0,1])if(catalog[iso]?.[level])c['ADM'+level]=await AtlasBoundary.load(catalog[iso][level].localPath,{getJSON,decodeText:readAtlasJSONText});
  }
  contexts.set(iso,c);return c;
 }
 async function loadCountryBackground(iso,fit=true){
  if(!active())return;const token=++loadRequest;++state.request;controller?.abort();
  clearSelection();state.country=iso;state.level=1;state.meta=null;
  $('country-search').value='';fillCountries();$('country').value=iso;updateUI();
  if(detailLayer){map.removeLayer(detailLayer);detailLayer=null;}if(map.hasLayer(worldLayer))map.removeLayer(worldLayer);
  if(background)map.removeLayer(background);if(outlines)map.removeLayer(outlines);
  window.dispatchEvent(new Event('atlaslayerloading'));message('Loading full ADM1 station context…');
  try{
   await prepare();const shown=filtered(),isos=iso?[iso]:[];
   const cs=await Promise.all(isos.map(context));if(token!==loadRequest||!active())return;
   const countries0=cs.flatMap(c=>c.ADM0.features),provinces=cs.flatMap(c=>c.ADM1.features);
   const base=iso?countries0:world.features.filter(f=>!isos.includes(f.properties.iso)).concat(countries0);
   const features=base.concat(provinces);
   background=L.geoJSON({type:'FeatureCollection',features},{interactive:false,smoothFactor:0,style:{color:'#99aaa9',weight:.5,fillColor:'#f6f5ef',fillOpacity:.95}}).addTo(map);
   outlineFeatures=base;outlineRevision++;outlines=L.geoJSON(outlineData(),{interactive:false,smoothFactor:0,style:{color:'#465e65',weight:1.8,fillOpacity:0}}).addTo(map);
   if(fit){if(iso)AtlasProjection.fitFeature(map,{type:'FeatureCollection',features:countries0},{padding:[45,45],maxZoom:7});else AtlasProjection.fitWorld(map);}
   updateUI();window.dispatchEvent(new Event('boundarychange'));await refresh();message('');
  }catch(e){if(token===loadRequest)message(e.message,true);}
 }
 async function modeChange(){
  $('history-source-field').hidden=state.metric!=='af';
  if(active()){
   if(state.previousAdminLevel===undefined)state.previousAdminLevel=state.level;
   await loadCountryBackground(state.country,false);
  }else{
   ++loadRequest;++request;if(background)map.removeLayer(background);background=null;if(points)map.removeLayer(points);if(outlines)map.removeLayer(outlines);selected=null;$('station-chart').hidden=true;globeLayers();labels();
   if(state.previousAdminLevel!==undefined){const level=state.previousAdminLevel;delete state.previousAdminLevel;if(state.country)await loadCountry(state.country,level,false);else await AtlasScope.load();}
  }
 }
 $('history-source').addEventListener('change',()=>{state.historySource=$('history-source').value;void modeChange();});
 $('station-select').addEventListener('change',()=>{const s=data?.stations.find(s=>s.id===$('station-select').value);if(s)select(s,true);});
 window.addEventListener('metricchange',()=>{void modeChange();});
 window.addEventListener('atlasclearselection',()=>{selected=null;$('station-chart').hidden=true;});
 window.addEventListener('atlasglobeready',globeLayers);window.addEventListener('atlasprojectionchange',globeLayers);
 window.AtlasStations=Object.freeze({active,refresh,loadCountry:loadCountryBackground,backgroundLayer:()=>background,updateSelection,updateLabels:labels,getSelected:()=>selected,getResult:()=>selected?result(selected):null,getState:()=>({active:active(),count:filtered().length,selected:selected?.id||null,country:state.country})});
})();