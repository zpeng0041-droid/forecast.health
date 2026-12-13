/* Seven-day exposure series for Health risk cards only. */
'use strict';
window.AtlasSeries=Object.freeze({render(values,batch,lead,caption){
 const box=$('station-chart');box.replaceChildren();
 if(state.metric!=='af'||!batch||values.length!==9||!values.some(Number.isFinite)){box.hidden=true;return;}
 const firstIndex=Number(lead)-1;values=values.slice(firstIndex,firstIndex+7);
 box.hidden=false;const W=340,H=145,left=32,top=14,bottom=118;
 const ymax=Math.max(100,Math.ceil(Math.max(...values.filter(Number.isFinite))*1.1/20)*20),X=i=>left+i*(W-left-9)/6,Y=v=>bottom-v/ymax*(bottom-top);
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg');svg.setAttribute('viewBox',`0 0 ${W} ${H}`);svg.setAttribute('role','img');svg.setAttribute('aria-label','Local daily ozone MDA8, seven exposure days used for the selected target');
 const dates=Array.from({length:7},(_,i)=>new Date(Date.parse(batch+'T00:00:00Z')+(i+firstIndex-5)*86400000).toISOString().slice(0,10));
 function add(tag,attrs,text){const e=document.createElementNS(ns,tag);for(const[k,v]of Object.entries(attrs))e.setAttribute(k,String(v));if(text)e.textContent=text;svg.append(e);return e;}
 for(const v of [0,ymax/2,ymax]){add('line',{x1:left,y1:Y(v),x2:W-4,y2:Y(v),stroke:'#dfe7e6'});add('text',{x:left-4,y:Y(v)+3,'text-anchor':'end','font-size':9,fill:'#627578'},String(v));}
 function line(from,to,colour,dash){let points=[];const flush=()=>{if(points.length)add('polyline',{points:points.join(' '),fill:'none',stroke:colour,'stroke-width':2,'stroke-dasharray':dash});points=[];};for(let i=from;i<=to;i++){if(Number.isFinite(values[i]))points.push(`${X(i)},${Y(values[i])}`);else flush();}flush();}
 const observedDays=7-Number(lead);line(0,observedDays-1,'#147b78','');line(observedDays-1,6,'#d38736','5 3');
 values.forEach((v,i)=>{if(Number.isFinite(v)){const e=add('circle',{cx:X(i),cy:Y(v),r:2.8,fill:i<observedDays?'#147b78':'#d38736'});const title=document.createElementNS(ns,'title');title.textContent=`${dates[i]}: ${v.toFixed(1)} µg/m³`;e.append(title);}add('text',{x:X(i),y:H-8,'text-anchor':'middle','font-size':10,fill:'#627578'},dates[i].slice(8));});
 box.append(textNode('Seven-day MDA8 · µg/m³','strong'),svg,textNode(caption,'small'));
}});

window.addEventListener('metricchange',()=>{if(state.metric!=='af'){const box=$('station-chart');box.hidden=true;box.replaceChildren();}});
