/* Global/continent ADM0 overview only; selected countries retain full coordinates.
 * No administrative parent relationships or higher-level outlines are inferred. */
'use strict';
(()=>{
  state.scope='global';state.afReference='histnat';
  let groups={groups:[],country_group:{},country_paths:{}},scopeKeys=['world'],featureKeys=new Map();
  const children=id=>groups.groups.filter(g=>g.parent_id===id);
  function populate(id,options,value,allLabel){
    const select=$(id);select.replaceChildren(new Option(allLabel,''));
    for(const g of options)select.add(new Option(g.name,g.id));
    select.value=value||'';
  }
  function syncScopeControls(){
    const chain=[];let node=groups.groups.find(g=>g.id===state.scope);
    while(node){chain.unshift(node);node=groups.groups.find(g=>g.id===node.parent_id);}
    const root=chain[0]?.id||'global',sub=chain[1]?.id||'';
    $('geographic-scope').value=root;
    const subs=root==='global'?[]:children(root),intermediate=sub?children(sub):[];
    $('subregion-field').hidden=!subs.length;
    populate('geographic-subregion',subs,sub,'All subregions');
    $('intermediate-field').hidden=!intermediate.length;
    populate('geographic-intermediate',intermediate,chain[2]?.id,'All intermediate regions');
  }
  const groupReady=getJSON('data/region-groups.json').then(data=>{
    groups=data;const select=$('geographic-scope');
    for(const g of children('global'))select.add(new Option(g.name,g.id));
    select.disabled=false;syncScopeControls();
  }).catch(error=>{$('scope-help').textContent='Geographic directory unavailable. Global and country views remain available.';});
  const groupName=()=>state.scope==='global'?'Global':groups.groups.find(g=>g.id===state.scope)?.name||state.scope;
  const inScope=iso=>state.scope==='global'||(groups.country_paths[iso]||[groups.country_group[iso]]).includes(state.scope);
  const originalFill=fillCountries;
  fillCountries=function(){
    const all=countries;
    try{countries=all.filter(c=>inScope(c.iso));originalFill();}
    finally{countries=all;}
    if(!$('country-search').value.trim())$('country').options[0].text=state.scope==='global'?'All countries':`All countries in ${groupName()}`;
  };
  availableLevels=iso=>[0,1,2].filter(level=>catalog[iso]?.[level]);
  regionTooltipLabel=function(feature){
    const iso=feature.properties.iso;
    const name=regionDisplayName(feature);return !state.country&&iso&&friendlyName(iso)!==name?`${friendlyName(iso)} · ${name}`:name;
  };
  const oldRender=renderDetail;
  renderDetail=function(data){
    featureKeys=new Map(data.features.map(f=>[f.properties.shapeID,f.properties.atlasLayerKey||(state.country?`${state.country}/ADM${state.level}`:'world')]));
    oldRender(data);
  };
  setRegionOptions=function(data){
    regionFeatures=data?[...data.features].sort((a,b)=>regionTooltipLabel(a).localeCompare(regionTooltipLabel(b),'en')):[];
    $('region-search').value='';$('region-search').disabled=!data;
    $('region-search').placeholder=data?`Search ${state.country?friendlyName(state.country):groupName()} ADM${state.level}`:'Loading areas…';
    fillRegionOptions();
  };
  fillRegionOptions=function(){
    const query=$('region-search').value.trim();
    const matches=AtlasSearch.regions(regionFeatures,query),shown=matches.slice(0,200);
    $('region').replaceChildren(new Option(regionFeatures.length?'Choose an administrative area…':'No areas loaded',''));
    $('region').disabled=!regionFeatures.length;
    for(const f of shown)$('region').add(new Option(regionTooltipLabel(f),f.properties.shapeID));
    const selected=state.selected?.feature.properties.shapeID;
    if(selected&&!shown.some(f=>f.properties.shapeID===selected)){
      const f=regionFeatures.find(f=>f.properties.shapeID===selected);if(f)$('region').add(new Option(regionTooltipLabel(f),selected));
    }
    $('region').value=selected||'';
    $('region-search-status').textContent=matches.length>200?`${matches.length.toLocaleString()} areas · First 200 listed; type to narrow results`:query?`${matches.length} matching areas`:'';
  };
  chooseCountry=function(iso){
    if(!iso)return void loadScope();
    $('country-search').value='';fillCountries();$('country').value=iso;
    const levels=availableLevels(iso);return loadCountry(iso,levels.includes(state.level)?state.level:(levels[0]??0),true);
  };
  updateUI=function(){
    const country=state.country,level=state.level,name=country?friendlyName(country):groupName();
    $('map-title').textContent=`${name} · ADM${level}`;
    $('breadcrumb').textContent=`${country?country.toUpperCase():name.toUpperCase()} / ADM${level}`;
    $('layer-label').textContent=`ADM${level} · ${country?'Full country detail':'Display overview'}`;
    $('context-area').textContent=name;$('context-level').textContent=`ADM${level}`;
    for(const b of document.querySelectorAll('[data-level]')){
      const l=Number(b.dataset.level);b.setAttribute('aria-pressed',String(l===level));
      b.hidden=!country&&l!==0;
      b.disabled=!country?l!==0:!catalog[country]?.[l]&&!(l===0&&world?.features.some(f=>f.properties.iso===country));
      b.title=b.disabled?'This source level is unavailable':`Show ${country?friendlyName(country):groupName()} ADM${l}`;
    }
    $('level-help').hidden=!state.meta?.coverageNote;
    $('level-help').textContent=state.meta?.coverageNote||'';
    $('source-short').textContent=state.meta?`geoBoundaries · ${state.meta.boundaryID} · Reference year ${state.meta.boundaryYearRepresented}`:'geoBoundaries gbOpen · Independent ADM layers · WorldPop 2026';
    $('scope-help').textContent=country?'Country detail uses complete source coordinates.':'Global and continental views show ADM0. Select a country to view full ADM1 or ADM2 boundaries.';
    syncScopeControls();
  };
  async function loadScope(){
    if(window.AtlasStations?.active())return window.AtlasStations.loadCountry('',true);
    await groupReady;if(!world||!catalog||!worldLayer)return;
    ++state.request;controller?.abort();controller=new AbortController();
    state.country='';state.level=0;state.meta=null;scopeKeys=['world'];featureKeys=new Map();
    layerCache.clear();clearSelection();
    if(detailLayer){map.removeLayer(detailLayer);detailLayer=null;}
    if(map.hasLayer(worldLayer))map.removeLayer(worldLayer);
    $('country-search').value='';fillCountries();$('country').value='';setRegionOptions(null);updateUI();
    $('map-hint').hidden=true;window.dispatchEvent(new Event('atlaslayerloading'));
    const features=world.features.filter(f=>inScope(f.properties.iso));
    for(const f of features)featureKeys.set(f.properties.shapeID,'world');
    if(state.scope==='global'){
      worldLayer.addTo(map);setRegionOptions({features});$('context-count').textContent=features.length.toLocaleString();
      AtlasProjection.fitWorld(map);window.dispatchEvent(new Event('boundarychange'));
    }else{
      renderDetail({type:'FeatureCollection',features});
      AtlasProjection.fitFeature(map,{type:'FeatureCollection',features},{padding:[45,45],maxZoom:4});
    }
    message('');
  }
  globalView=function(){state.scope='global';return loadScope(state.level);};
  $('geographic-scope').addEventListener('change',()=>{state.scope=$('geographic-scope').value;void loadScope(state.level);});
  $('geographic-subregion').addEventListener('change',()=>{state.scope=$('geographic-subregion').value||$('geographic-scope').value;void loadScope(state.level);});
  $('geographic-intermediate').addEventListener('change',()=>{state.scope=$('geographic-intermediate').value||$('geographic-subregion').value||$('geographic-scope').value;void loadScope(state.level);});
  for(const b of document.querySelectorAll('[data-level]'))b.onclick=()=>state.country?loadCountry(state.country,Number(b.dataset.level)):loadScope(Number(b.dataset.level));
  $('open-country-detail').onclick=()=>{const iso=state.selected?.feature.properties.iso;if(iso)chooseCountry(iso);};
  window.addEventListener('regionselected',()=>{$('open-country-detail').hidden=!!state.country||!state.selected?.feature.properties.iso;});
  $('af-reference')?.addEventListener('change',()=>{state.afReference=$('af-reference').value;window.dispatchEvent(new Event('afreferencechange'));});
  window.AtlasScope=Object.freeze({
    layers:()=>state.country?[`${state.country}/ADM${state.level}`]:scopeKeys,
    layerKey:id=>state.country?`${state.country}/ADM${state.level}`:featureKeys.get(id)||null,
    activeLayer:()=>window.AtlasStations?.active()?window.AtlasStations.backgroundLayer():state.country||state.scope!=='global'?detailLayer:worldLayer,
    getState:()=>({scope:state.scope,level:state.level,country:state.country,overview:!state.country,layers:[...scopeKeys]}),
    reference:()=>state.afReference,load:loadScope
  });
})();
