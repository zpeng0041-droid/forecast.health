/* Globe is a display adapter over the existing boundary/result objects.
 * No boundary coordinates, IDs, population weights or concentrations change.
 * The Leaflet Equal Earth view remains available and is the WebGL fallback.
 */
'use strict';
(()=>{
  const wrap=document.querySelector('.map-wrap'),tag=document.querySelector('.projection-tag');
  const container=document.createElement('div');container.id='globe-map';container.setAttribute('aria-label','Rotatable globe: drag to rotate, scroll to zoom');wrap.prepend(container);
  const toggle=document.createElement('div');toggle.className='projection-picker';toggle.setAttribute('role','group');toggle.setAttribute('aria-label','Map view');
  const globeButton=textNode('Globe','button'),flatButton=textNode('Equal Earth','button');
  globeButton.type=flatButton.type='button';toggle.append(globeButton,flatButton);tag.replaceChildren(toggle);tag.style.pointerEvents='auto';
  const projectionStatus=textNode('Starting globe…','span');projectionStatus.className='projection-status';projectionStatus.setAttribute('role','status');tag.append(projectionStatus);globeButton.disabled=true;
  let globe=null,popup=null,ready=false,enabled=false,requestedGlobe=true,layers=[],lastCountry=null,hover=null;
  function switchView(value){
    requestedGlobe=!!value;enabled=requestedGlobe&&ready&&!!globe;wrap.classList.toggle('globe-view',enabled);
    globeButton.setAttribute('aria-pressed',String(enabled));flatButton.setAttribute('aria-pressed',String(!enabled));
    if(enabled){globe.resize();syncBoundary();if(!state.country)reset();}else{
      // A hidden globe must not retain a second tiled copy of global ADM2.
      layers=[];if(ready)globe.getSource('regions').setData({type:'FeatureCollection',features:[]});
      map.invalidateSize();
    }
    window.dispatchEvent(new Event('atlasprojectionchange'));
    if(!window.AtlasGrid?.active()&&!$('map-hint').hidden)$('map-hint').replaceChildren(textNode(enabled?'Drag to rotate · Scroll to zoom · Select a country':'Select a country to explore its boundaries'));
  }
  function reset(){if(globe){const size=Math.max(200,Math.min(wrap.clientWidth,wrap.clientHeight));globe.flyTo({center:[100,20],zoom:Math.max(0,1.2+Math.log2(size/512)),bearing:0,pitch:0,duration:650});}}
  function fitLayer(layer,maxZoom=7){
    const b=layer?.getBounds();if(!b?.isValid())return;
    globe.fitBounds([[b.getWest(),Math.max(-85,b.getSouth())],[b.getEast(),Math.min(85,b.getNorth())]],{padding:70,maxZoom,duration:650});
  }
  function updateColours(){
    if(!ready||!globe.getSource('regions'))return;
    popup?.remove();
    layers.forEach((l,id)=>{
      const r=adminResults.get(l.feature.properties.shapeID),v=r?.value;
      const colour=typeof regionConcentrationStyle==='function'?regionConcentrationStyle(l.feature).fillColor:Number.isFinite(v)?`rgb(${ozoneColour(v).join(',')})`:'#e4efea';
      globe.setFeatureState({source:'regions',id},{colour,selected:l===state.selected});
    });
  }
  function syncBoundary(){
    if(!ready||!enabled)return;
    layers=[];const active=window.AtlasScope?.activeLayer()||(state.country?detailLayer:worldLayer);
    active?.eachLayer(l=>layers.push(l));
    globe.getSource('regions').setData({type:'FeatureCollection',features:layers.map((l,id)=>({type:'Feature',id,properties:{},geometry:l.feature.geometry}))});
    updateColours();
    const viewKey=`${state.scope||'global'}/${state.country}/${state.level}`;if(viewKey!==lastCountry){if(state.country||state.scope&&state.scope!=='global')fitLayer(active);else reset();lastCountry=viewKey;}
  }
  globeButton.onclick=()=>switchView(true);flatButton.onclick=()=>switchView(false);
  try{
    // MapLibre 5.6.2 has no exported supported() function. Constructing Map
    // performs the real WebGL check; a constructor failure uses the flat view.
    if(!window.maplibregl||typeof maplibregl.Map!=='function')throw Error('MapLibre could not be loaded');
    maplibregl.setWorkerCount(1);
    globe=new maplibregl.Map({container:'globe-map',center:[100,20],zoom:0.25,minZoom:0,maxZoom:13,
      attributionControl:false,renderWorldCopies:false,
      style:{version:8,projection:{type:'globe'},sources:{},layers:[{id:'ocean',type:'background',paint:{'background-color':'#d3e8ef'}}],
        sky:{'sky-color':'#f4f8fa','horizon-color':'#b9dbe7','fog-color':'#e2eef1'}}});
    globe.addControl(new maplibregl.NavigationControl({showCompass:true}),'bottom-right');
    globe.addControl(new maplibregl.AttributionControl({compact:true,customAttribution:'<a href="https://maplibre.org/">MapLibre</a> · <a href="https://www.geoboundaries.org/">geoBoundaries</a> · WorldPop · CAMS · SILAM · NASA GEOS-CF'}));
    popup=new maplibregl.Popup({closeButton:false,closeOnClick:false,offset:12});
    globe.on('load',()=>{
      globe.setProjection({type:'globe'});
      globe.addSource('regions',{type:'geojson',data:{type:'FeatureCollection',features:[]},tolerance:0});
      globe.addLayer({id:'region-fills',type:'fill',source:'regions',paint:{'fill-color':['coalesce',['feature-state','colour'],'#e4efea'],'fill-opacity':0.9}});
      globe.addLayer({id:'region-lines',type:'line',source:'regions',paint:{'line-color':['case',['boolean',['feature-state','selected'],false],'#084a48','#708c90'],'line-width':['case',['boolean',['feature-state','selected'],false],2,0.65]}});
      ready=true;globeButton.disabled=false;projectionStatus.hidden=true;switchView(requestedGlobe);window.dispatchEvent(new Event('atlasglobeready'));
    });
    globe.on('error',event=>{
      console.warn('Globe rendering error:',event.error);
      if(!ready)unavailable(event.error||Error('Globe initialization failed'));
    });
    globe.getCanvas().addEventListener('webglcontextlost',()=>unavailable(Error('WebGL context was lost')));
    globe.on('mousemove','region-fills',event=>{
      if(window.AtlasStations?.active())return;
      const feature=event.features?.[0],l=feature&&layers[feature.id];if(!l)return;
      globe.getCanvas().style.cursor='pointer';hover=feature.id;
      const content=document.createElement('div');content.append(textNode(regionTooltipLabel(l.feature),'strong'),textNode(regionResultText(adminResults.get(l.feature.properties.shapeID),l.feature.properties.shapeID),'div'));
      popup.setLngLat(event.lngLat).setDOMContent(content).addTo(globe);
    });
    globe.on('mouseleave','region-fills',()=>{globe.getCanvas().style.cursor='';hover=null;popup.remove();});
    globe.on('dragstart',()=>popup.remove());
    globe.on('click','region-fills',event=>{if(window.AtlasStations?.active())return;const id=event.features?.[0]?.id;const l=layers[id];if(l){popup.remove();l.fire('click');updateColours();}});
    window.addEventListener('boundarychange',syncBoundary);
    window.addEventListener('adminresultschange',updateColours);
    window.addEventListener('regionselected',updateColours);
    window.addEventListener('atlasfitselection',()=>{if(ready&&enabled)fitLayer(state.selected,10);});
    window.addEventListener('atlasclearselection',updateColours);
    window.addEventListener('atlaslayerloading',()=>{layers=[];popup.remove();if(ready)globe.getSource('regions').setData({type:'FeatureCollection',features:[]});});
    $('reset').addEventListener('click',reset);
    new ResizeObserver(()=>{if(enabled)globe.resize();}).observe(wrap);
    window.AtlasGlobe=Object.freeze({getMap:()=>globe,getState:()=>({enabled,ready,projection:enabled?globe.getProjection().type:'equal-earth',center:globe.getCenter().toArray(),zoom:globe.getZoom(),features:layers.length}),setView:switchView});
    switchView(true);
  }catch(error){unavailable(error);}
  function unavailable(error){
    console.warn('Globe unavailable; retaining Equal Earth:',error.message);
    ready=false;globeButton.disabled=true;globeButton.title=error.message;
    projectionStatus.textContent='Globe unavailable · Equal Earth active';
    projectionStatus.title=error.message;projectionStatus.hidden=false;switchView(false);
  }
})();
