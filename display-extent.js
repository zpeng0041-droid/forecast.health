/* Display-only latitude clipping. Source geometries and grid values stay intact. */
'use strict';
(()=>{
 const north=84,south=-60,outline=[];
 for(let lat=south;lat<=north;lat+=1)outline.push([lat,-180]);
 for(let lon=-179;lon<=180;lon+=1)outline.push([north,lon]);
 for(let lat=north-1;lat>=south;lat-=1)outline.push([lat,180]);
 for(let lon=179;lon>=-180;lon-=1)outline.push([south,lon]);
 function clip(){
  const pane=map.getPane('mapPane');if(!pane)return;
  const points=outline.map(ll=>map.latLngToLayerPoint(ll));
  pane.style.clipPath='polygon('+points.map(p=>p.x.toFixed(2)+'px '+p.y.toFixed(2)+'px').join(',')+')';
 }
 map.on('moveend zoomend resize',clip);
 window.addEventListener('atlasprojectionchange',clip);clip();
})();
