/* Three real sources. Scientific computations remain in R. */
'use strict';
let ozoneMeta=null,ozoneValues=null,ozoneRequest=0,latestForecast=null;
const shiftUTC=(date,n)=>new Date(Date.parse(date+'T00:00:00Z')+n*86400000).toISOString().slice(0,10);
const colourStops=[[40,80,122],[55,151,164],[137,201,178],[242,214,126],[222,103,65]];
function ozoneColour(value){const t=Math.max(0,Math.min(3.999999,value/50)),i=Math.floor(t),f=t-i;return colourStops[i].map((v,k)=>Math.round(v+(colourStops[i+1][k]-v)*f));}
async function fetchRelease(){
 const response=await fetch(atlasURL('/forecasts/latest.json'),{cache:'no-store'});
 if(!response.ok)throw Error('The verified three-source forecast is being prepared.');
 const release=await response.json();
 if(release.status!=='ready'||release.schema_version!==2||!['cams','silam','nasa'].every(m=>release.sources?.[m]))throw Error('No complete three-source release is available.');
 return release;
}
async function loadOzone(){
 const token=++ozoneRequest;ozoneMeta=null;window.dispatchEvent(new Event('ozoneloaded'));
 $('data-status').textContent='Loading verified forecast…';
 try{
  if(!latestForecast)latestForecast=await fetchRelease();if(token!==ozoneRequest)return;
  const lead=Number($('forecast-lead').value),model=$('forecast-source').value;
  if(![1,2,3].includes(lead))throw Error('Only leads +1, +2 and +3 are available.');
  const source=latestForecast.sources[model];
  ozoneMeta={...latestForecast,source:model,source_name:source.name,source_signature:source.source_signature,base_url:source.base_url,date:shiftUTC(latestForecast.batch_date,lead),lead,initialization_utc:source.initialization_utc,resolution:source.resolution};
  $('initialization-date').value=latestForecast.batch_date;$('forecast-date').value=ozoneMeta.date;
  $('context-date').textContent=ozoneMeta.date;$('context-lead').textContent='+'+lead;$('context-source').textContent=source.name;
  $('data-status').textContent=source.name+' · Batch '+latestForecast.batch_date+' (UTC)';
  $('coverage-status').textContent='Complete local day · 24 hours · 17 eight-hour windows';$('date-help').hidden=true;
  window.dispatchEvent(new Event('ozoneloaded'));
 }catch(error){if(token!==ozoneRequest)return;$('data-status').textContent=error.message;$('context-metric').textContent='Forecast unavailable';}
}
window.addEventListener('forecastchange',()=>{void loadOzone();});
$('forecast-source').addEventListener('change',()=>{void loadOzone();});
$('latest-run').hidden=false;$('latest-run').textContent='Refresh forecast';
$('latest-run').onclick=async()=>{latestForecast=null;await loadOzone();};
void loadOzone();
