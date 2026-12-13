/* Upgrade only visible ADM0 features at close zoom. Geometry and result IDs
 * come from the same pinned full-resolution sources; no snapping or filling.
 * Country ADM1/2 and all scientific values remain unchanged.
 */
'use strict';
(()=>{
 const cache=new Map(),pending=new Map(),failed=new Map(),originals=new Map(),projectedBoundsCache=new Map();
 let revision=0,timer=null,swapping=false,lastGlobe=null;
 function applicable(){return !state.country&&state.level===0&&!window.AtlasStations?.active();}
 function activeLayer(){return window.AtlasScope?.activeLayer();}
 function view(){const g=window.AtlasGlobe?.getState();return g?.enabled?{zoom:g.zoom,bounds:AtlasGlobe.getMap().getBounds(),flat:false}: {zoom:map.getZoom(),bounds:map.getBounds(),pixels:map.getPixelBounds(),flat:true};}
 function visible(layer,frame){
  if(frame.flat){
   // Equal Earth is curved: geographic viewport corners can lie beyond the
   // projected Earth, so Leaflet getBounds alone is not a visibility test.
   const id=layer.feature.properties.shapeID;
   if(!projectedBoundsCache.has(id))projectedBoundsCache.set(id,AtlasProjection.projectedBounds(originals.get(id)||layer.feature));
   const b=projectedBoundsCache.get(id),crs=map.options.crs,scale=crs.scale(frame.zoom);
   const a=crs.transformation.transform(L.point(b.minX,b.minY),scale),z=crs.transformation.transform(L.point(b.maxX,b.maxY),scale),p=frame.pixels;
   return Math.max(a.x,z.x)>=p.min.x&&Math.min(a.x,z.x)<=p.max.x&&Math.max(a.y,z.y)>=p.min.y&&Math.min(a.y,z.y)<=p.max.y;
  }
  const b=layer.getBounds(),bounds=frame.bounds;if(!b?.isValid())return false;
  return b.getNorth()>=bounds.getSouth()&&b.getSouth()<=bounds.getNorth()&&b.getEast()>=bounds.getWest()&&b.getWest()<=bounds.getEast();
 }
 async function full(iso){
  if(cache.has(iso))return cache.get(iso);
  if(pending.has(iso))return pending.get(iso);
  const task=(async()=>{
   const meta=catalog[iso]?.[0];if(!meta)throw Error('No full ADM0 source');
   const data=await AtlasBoundary.load(meta.localPath,{getJSON,decodeText:readAtlasJSONText});
   const byId=new Map(data.features.map(f=>[f.properties.shapeID,f.geometry]));cache.set(iso,byId);
   // Keep a bounded cache; currently displayed layers retain their own geometry.
   if(cache.size>24)cache.delete(cache.keys().next().value);
   return byId;
  })();pending.set(iso,task);
  try{return await task;}finally{pending.delete(iso);}
 }
 function queue(){clearTimeout(timer);timer=setTimeout(()=>void upgrade(),220);}
 function setTag(layer){
  if(!applicable())return;let count=0,all=0;
  layer?.eachLayer(l=>{all++;if(l.feature.properties.atlasFullADM0)count++;});
  $('layer-label').textContent=count?'ADM0 · Full detail in close view':'ADM0 · Display overview';
  document.body.dataset.adm0DetailCount=String(count);document.body.dataset.adm0DetailTotal=String(all);
 }
 async function upgrade(){
  if(!applicable()||!world)return;
  const layer=activeLayer();if(!layer?.eachLayer)return;
  for(const f of world.features)originals.set(f.properties.shapeID,f);
  const token=++revision,frame=view(),{zoom,bounds}=frame;
  document.body.dataset.adm0DetailZoom=String(zoom);
  document.body.dataset.adm0DetailBounds=JSON.stringify([bounds.getWest(),bounds.getSouth(),bounds.getEast(),bounds.getNorth()]);
  if(zoom<4){
   const swaps=[];layer.eachLayer(l=>{if(l.feature.properties.atlasFullADM0){const f=originals.get(l.feature.properties.shapeID);if(f)swaps.push([l,f]);}});
   replace(layer,swaps);setTag(layer);document.body.dataset.adm0DetailStatus='overview';return;
  }
  const wanted=new Map();
  layer.eachLayer(l=>{const p=l.feature.properties;if(!p.atlasFullADM0&&visible(l,frame)&&catalog[p.iso]?.[0]&&Date.now()-(failed.get(p.iso)||0)>60000){if(!wanted.has(p.iso))wanted.set(p.iso,[]);wanted.get(p.iso).push(l);}});
  const isos=[...wanted.keys()];if(!isos.length){setTag(layer);return;}
  document.body.dataset.adm0DetailStatus='loading';let cursor=0,errors=0;const swaps=[];
  const worker=async()=>{while(cursor<isos.length&&token===revision&&applicable()){
   const iso=isos[cursor++];try{
    const geometries=await full(iso);if(token!==revision||activeLayer()!==layer||!applicable())return;
    for(const l of wanted.get(iso)){
     const geometry=geometries.get(l.feature.properties.shapeID);
     if(!geometry)throw Error('Full ADM0 ID does not match displayed area');
     swaps.push([l,{type:'Feature',properties:{...l.feature.properties,atlasFullADM0:true},geometry}]);
    }
   }catch(e){failed.set(iso,Date.now());errors++;console.warn('Close-view ADM0 load failed',iso,e.message);}
  }};
  await Promise.all([worker(),worker()]);
  if(token!==revision||activeLayer()!==layer||!applicable())return;
  replace(layer,swaps);setTag(layer);
  document.body.dataset.adm0DetailStatus=errors?'partial':'ready';
  document.body.dataset.adm0DetailFailures=String(errors);
  if(errors)message('Some full ADM0 boundaries could not load. Overview retained; retry after checking the connection.',true,true);
 }
 function replace(layer,swaps){
  if(!swaps.length)return;const selectedId=state.selected?.feature.properties.shapeID;
  swapping=true;
  try{
   for(const [old,f]of swaps){layer.removeLayer(old);layer.addData(f);}
   if(selectedId)layer.eachLayer(l=>{if(l.feature.properties.shapeID===selectedId){state.selected=l;l.setStyle({color:'#084a48',weight:2});}});
   // The same active Leaflet collection feeds Globe. No fit/reset occurs here.
   window.dispatchEvent(new Event('boundarychange'));
  }finally{swapping=false;}
 }
 map.on('moveend zoomend',queue);
 function bindGlobe(){const g=window.AtlasGlobe?.getMap();if(g&&g!==lastGlobe){g.on('moveend',queue);lastGlobe=g;}}
 window.addEventListener('atlasglobeready',()=>{bindGlobe();queue();});
 window.addEventListener('atlasprojectionchange',()=>{bindGlobe();queue();});
 window.addEventListener('boundarychange',()=>{if(!swapping)queue();});
 window.addEventListener('atlaslayerloading',()=>{revision++;clearTimeout(timer);});
 bindGlobe();queue();
 window.AtlasZoomDetail=Object.freeze({refresh:queue,getState:()=>({status:document.body.dataset.adm0DetailStatus||'overview',fullFeatures:Number(document.body.dataset.adm0DetailCount||0)})});
})();
