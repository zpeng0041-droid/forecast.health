'use strict';
const $=id=>document.getElementById(id),cv=$('canvas'),ctx=cv.getContext('2d'),pi=Math.PI,rad=pi/180,
 cl=(x,a,b)=>Math.max(a,Math.min(b,x)),esc=s=>String(s??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;'),
 text=(id,v)=>$(id).textContent=v, air=['#f1fcf7','#ccece6','#99d8c9','#66c2a4','#238b70','#00543f'],risk=['#fff0d6','#fdcc8a','#fc8d59','#e34a33','#a91509'];
const ramp=Array.from({length:201},(_,n)=>{let i=Math.min(4,Math.floor(n/40)),f=n/40-i;return 'rgb('+[1,3,5].map(j=>Math.round(parseInt(air[i].slice(j,j+2),16)*(1-f)+parseInt(air[i+1].slice(j,j+2),16)*f)).join(',')+')'});
let M,tiles,R,stations,active,frame,W,H,dpr,globe=false,zoom=1,lon=0,lat=0,dx=0,dy=0,lead=0,health=false,level=0,selected=-1,hover=-1,token=0,details=new Map(),busy=new Set(),hits=[],focus=[],idx={},iso=[],eligible=[],colors=[],scheduled=false,rev=0,timer,drag,prev,failed=new Set();
const cache=new Map();
async function read(path,binary=false){
 const r=await fetch(path);if(!r.ok)throw Error(path+' '+r.status);
 let bytes=await r.arrayBuffer(),u=new Uint8Array(bytes);
 if(u[0]===31&&u[1]===139)bytes=await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
 return binary?new Float32Array(bytes):JSON.parse(new TextDecoder().decode(bytes))
}
function get(p,b=false){if(!cache.has(p))cache.set(p,read(p+'.gz',b).catch(e=>{cache.delete(p);throw e}));return cache.get(p)}
function warn(e){console.error(e);$('progress').hidden=false;text('progress','Could not load data · click to retry')}
$('progress').onclick=()=>location.reload();
function eq(x,y){
 let s=Math.sin(y*rad),e=.0818191908426215,q=s/(1-(e*s)**2)+Math.atanh(e*s)/e;
 let a=Math.asin(.86602540378*q/2.0089799627661735),b=a*a,c=b*b*b;
 return [x*rad*1.15470054*Math.cos(a)/(1.340264-.243318*b+c*(.006251+.034164*b)), -a*(1.340264-.081106*b+c*(.000893+.003796*b))]
}
let scale,cx,cy,cp,sp;
function setup(){
 scale=zoom*(globe?Math.min(W,H)*.458:Math.min(W/5.62,H/2.88));
 cx=W/2+(globe?0:dx);cy=H/2+(globe?0:dy-0.064*scale/zoom);cp=Math.cos(lat*rad);sp=Math.sin(lat*rad)
}
function proj(x,y){
 if(!globe){let [a,b]=eq(x,y);return [cx+scale*a,cy+scale*b,1]}
 let p=y*rad,l=(x-lon)*rad,t=Math.cos(p),a=t*Math.sin(l),b=Math.sin(p)*cp-t*Math.cos(l)*sp,z=sp*Math.sin(p)+cp*t*Math.cos(l),s=z>=0?scale:scale*(1-z)/Math.max(.000001,Math.hypot(a,b));return [cx+s*a,cy-s*b,z]
}
function visible(t){
 let [,x,y]=t,pts=[];
 for(let i of [0,7.5,15])for(let j of [0,7.5,15])pts.push(proj(x+i,Math.min(84,y+j)));
 return !pts.every(p=>p[2]<-.015)&&![p=>p[0]<-4,p=>p[0]>W+4,p=>p[1]<-4,p=>p[1]>H+4].some(f=>pts.every(f))
}
function fit(b){
 dx=dy=lon=lat=0;zoom=1;
 if(b){
 let [x,y,X,Y]=b; y=cl(y,-60,84);Y=cl(Y,-60,84);
 if(globe){lon=(x+X)/2;lat=(y+Y)/2;zoom=cl(90/Math.max((X-x)*Math.cos(lat*rad),Y-y,1),1,180)}
 else{let u=eq(x,y),v=eq(X,Y),p=eq(x,Y),q=eq(X,y);setup();let a=Math.min(u[0],p[0]),w=Math.max(v[0],q[0])-a;
 zoom=cl(Math.min(W*.78/Math.max(.001,w),H*.74/Math.max(.001,u[1]-v[1]))/scale,1,200);dx=-(a+w/2)*scale*zoom;dy=-(u[1]+v[1])/2*scale*zoom+.064*scale}
 }schedule()
}
function zoomBy(f,x=W/2,y=H/2){
 let z=cl(zoom*f,1,200);if(!globe){dx=(dx-(x-W/2))*z/zoom+x-W/2;dy=(dy-(y-H/2+.064*scale/zoom))*z/zoom+y-H/2+.064*scale/zoom;if(z===1)dx=dy=0}
 zoom=z;schedule()
}
function schedule(){if(!scheduled){scheduled=true;requestAnimationFrame(()=>{scheduled=false;draw()})}}
let wanted=[];
function pump(){
 while(busy.size<3&&wanted.length){
  const k=wanted.shift();if(details.has(k)||busy.has(k)||failed.has(k))continue;
  busy.add(k);read('tiles/'+k+'.gz').then(d=>{details.set(k,d);if(details.size>30){let stale=[...details.keys()].find(x=>!visible(tiles.find(t=>t[0]===x)));if(stale)details.delete(stale)};clearTimeout(timer);timer=setTimeout(schedule,75)}).catch(e=>{failed.add(k);console.warn(e);text('progress','Detail unavailable · using overview');$('progress').hidden=false}).finally(()=>{busy.delete(k);pump()})
 }
}
// Reuse an equirectangular colour texture during rotation. Restore the vector paths on release.
let surface=null,texKey='';
function surfacePreview(){
 const key=[active.l,active.station,active.source,active.ref,active.isAF,lead,$('scope').value,$('sub').value,$('country').value].join('/');
 if(texKey===key&&surface)return;
 const t=document.createElement('canvas');t.width=1800;t.height=900;const c=t.getContext('2d');
 c.fillStyle='#dcecef';c.fillRect(0,0,1800,900);
 for(let group of Object.values(active.base))for(let [id,...rings] of group){
  c.beginPath();
  for(let [,v] of rings){let x=900,y=450;for(let j=0;j<v.length;j+=2){x+=v[j]/20000;y-=v[j+1]/20000;if(!j)c.moveTo(x,y);else c.lineTo(x,y)}c.closePath()}
  c.fillStyle=c.strokeStyle=colors[id];c.fill('evenodd');c.lineWidth=.5;c.stroke()
 }
 for(let [k,l] of [[active.l?active.provinces||active.base:null,.55],[active.world,1]]){
  if(!k)continue;
  c.strokeStyle=l===1?'#425a59':'#708886';c.lineWidth=l;c.beginPath();
  for(let group of Object.values(k))for(let [, ...rings] of group)for(let [,v] of rings){let x=900,y=450;for(let j=0;j<v.length;j+=2){x+=v[j]/20000;y-=v[j+1]/20000;if(!j)c.moveTo(x,y);else c.lineTo(x,y)}c.closePath()}
  c.stroke()
 }
 surface=new Uint32Array(c.getImageData(0,0,1800,900).data.buffer);texKey=key
}
const preview=document.createElement('canvas');
function spin(){
 surfacePreview();
 let f=Math.min(1,520/Math.min(W,H)),w=Math.round(W*f),h=Math.round(H*f);
 preview.width=w;preview.height=h;
 let c=preview.getContext('2d'),pixels=c.createImageData(w,h),dest=new Uint32Array(pixels.data.buffer);
 for(let i=0;i<h;i++){
  let y=(cy-i/f)/scale,yy=1-y*y;if(yy<0)continue;
  for(let j=0;j<w;j++){
   let x=(j/f-cx)/scale,z=yy-x*x;if(z<0)continue;z=Math.sqrt(z);
   let col=Math.floor(900+5*(lon+Math.atan2(x,z*cp-y*sp)/rad)),row=cl(Math.floor(450-5*Math.asin(cl(y*cp+z*sp,-1,1))/rad),0,899);
   dest[i*w+j]=surface[row*1800+((col%1800)+1800)%1800]
  }
 }
 c.putImageData(pixels,0,0);ctx.drawImage(preview,0,0,W,H);
 if(active.station)stations.forEach((s,i)=>{let [x,y,z]=proj(s.longitude,s.latitude);if(z>0&&allowed(s.iso3)){ctx.beginPath();ctx.arc(x,y,5,0,pi*2);ctx.fillStyle=paint(value(i));ctx.fill()}})
}
function draw(){
 if(!active||!W||(drag&&!globe))return;
 setup();ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,W,H);
 if(globe&&drag&&zoom<5){spin();hoverDraw();return}
 const disk=new Path2D();
 if(globe)disk.arc(cx,cy,scale,0,2*pi);
 else{for(let i=-60;i<=84;i+=2)disk.lineTo(...proj(-180,i).slice(0,2));for(let i=84;i>=-60;i-=2)disk.lineTo(...proj(180,i).slice(0,2));disk.closePath()}
 ctx.fillStyle='#dcecef';ctx.fill(disk);ctx.save();ctx.clip(disk);
 let grid=new Path2D();
 function line(x,y,i,j,n){let start=true;for(let k=0;k<=n;k++){let [a,b,z]=proj(x+i*k,y+j*k);if(z<0){start=true;continue}if(start)grid.moveTo(a,b);else grid.lineTo(a,b);start=false}}
 for(let x=-180;x<180;x+=30)line(x,-60,0,2,72);
 for(let y=-60;y<=84;y+=30)line(-180,y,2,0,180);
 ctx.strokeStyle='#bad4d8';ctx.lineWidth=.55;ctx.stroke(grid);
 const {station,l,base}=active,lines=[new Path2D(),new Path2D()],vs=tiles.filter(visible),showDetails=zoom>=4.5&&vs.length<=28;
 hits=[];focus=[];wanted=showDetails?vs.map(t=>t[0]):[];
 let highlight=[],outline=[];
 for(let [key] of vs){
  let full=showDetails&&details.has(key),geo=full?details.get(key):base[key],unit=full?1e-7:1e-5;
  if(!geo)continue;
  for(let poly of geo){
   if(full&&poly.box===undefined){let a=Infinity,b=Infinity,c=-Infinity,d=-Infinity,x=0,y=0,v=poly[1][1];for(let j=0;j<v.length;j+=2){x+=v[j];y+=v[j+1];a=Math.min(a,x);b=Math.min(b,y);c=Math.max(c,x);d=Math.max(d,y)}poly.box=[(a+c)*.5e-7,(b+d)*.5e-7,(c-a+d-b)*1e-7]}
   if(full){let [x,y,w]=poly.box,[a,b,z]=proj(x,y),range=scale*w*rad*2+2;if(a< -range||b< -range||a>W+range||b>H+range||z< -w*rad)continue}
   const id=full?idx[l][poly[0]]:poly[0],path=new Path2D(),selectedNow=!station&&(id===selected);
   let minx=Infinity,miny=Infinity,maxx=-Infinity,maxy=-Infinity,front=false;
   let rings=[];
   for(let r=1;r<poly.length;r++){
    let [runs,v]=poly[r],x=0,y=0,pts=[];
    for(let j=0;j<v.length;j+=2){
     x+=v[j];y+=v[j+1];let [a,b,z]=proj(x*unit,y*unit);if(z>=0)front=true;
     minx=Math.min(a,minx);maxx=Math.max(a,maxx);miny=Math.min(b,miny);maxy=Math.max(b,maxy);pts.push(a,b)
    }rings.push([runs,pts])
   }
   if(!front||minx>W||maxx<0||miny>H||maxy<0)continue;
   for(let [runs,v] of rings){
    path.moveTo(v[0],v[1]);let e=0,prev=-1;
    for(let j=0;j<v.length;j+=2){
     if(runs[e+1]===j/2)e+=2;
     let k=runs[e],b=(j+2)%v.length;
     path.lineTo(v[b],v[b+1]);
     if(k<2&&(l>0||k===0)){
      let pen=lines[k];if(prev!==k)pen.moveTo(v[j],v[j+1]);pen.lineTo(v[b],v[b+1])
     }prev=k
    }path.closePath()
   }
   let color=colors[id];ctx.fillStyle=color;ctx.fill(path,'evenodd');ctx.lineJoin='round';ctx.strokeStyle=color;ctx.lineWidth=.65;ctx.stroke(path);
   if(selectedNow)highlight.push(path);
   if(!station&&eligible[id])hits.push([minx,miny,maxx,maxy,id,path])
  }
  if(l>0&&!full)for(let boundary=0;boundary<l;boundary++)for(let poly of (boundary?active.provinces:active.world)[key]||[]){
   for(let r=1;r<poly.length;r++){
    let [runs,v]=poly[r],x=0,y=0,e=0,points=[],front=false;
    for(let j=0;j<v.length;j+=2){x+=v[j];y+=v[j+1];let [a,b,z]=proj(x*unit,y*unit);points.push(a,b);if(z>=0)front=true}
    if(!front)continue;
    for(let j=0;j<v.length;j+=2){if(runs[e+1]===j/2)e+=2;if(runs[e]===boundary){let b=(j+2)%v.length;lines[boundary].moveTo(points[j],points[j+1]);lines[boundary].lineTo(points[b],points[b+1])}}
   }
  }
 }
 ctx.lineJoin='round';
 for(let k of [1,0]){ctx.strokeStyle=k?'#607875bb':'#435a59';ctx.lineWidth=k?.48:1.08;ctx.stroke(lines[k])}
 if(highlight.length)outlineArea(ctx,highlight,2)
 if(station)stations.forEach((s,i)=>{
  if(!allowed(s.iso3))return;
  let [x,y,z]=proj(s.longitude,s.latitude);if(z<0)return;let r=selected===i?8:5;
  ctx.beginPath();ctx.arc(x,y,r,0,2*pi);ctx.fillStyle=paint(value(i));ctx.fill();ctx.strokeStyle=r>5?'#16383b':'#fff';ctx.lineWidth=1.2;ctx.stroke();focus.push([x,y,i])
 });
 ctx.restore();ctx.lineWidth=1;ctx.strokeStyle='#b3ced1';ctx.stroke(disk);hoverDraw();pump()
}

function allowed(c){
 let scope=$('sub').value||$('scope').value;
 return $('country').value?c===$('country').value:!scope||(R.country_paths[c]||['unclassified']).includes(scope)
}
function value(i,k=0){
 if(active.station)return stations[i].forecasts[active.source].af[active.ref][['mean','lower','upper'][k]][lead];
 return active.isAF?active.af[i*9+lead*3+k]:active.future[i*3+lead]
}
function paint(v){return !Number.isFinite(v)?'#d4d9db':active.isAF?risk[cl(Math.floor(v/2),0,4)]:ramp[cl(Math.round(v),0,200)]}
function format(v){return Number.isFinite(v)?v.toFixed(active.isAF?2:1)+(active.isAF?'%':' µg/m³'):'No data'}
function caption(i){return active.station?stations[i].name:M[active.l][i][1]}
function refresh(){
 if(!active)return;
 eligible=iso[active.l].map(allowed);
 colors=eligible.map((ok,i)=>!ok?'#e3eae9':active.station?'#fbfaf4':paint(value(i)));
 if(active.station&&!stations.some(s=>allowed(s.iso3))){text('progress','No qualifying stations here');$('progress').hidden=false}else if($('progress').textContent==='No qualifying stations here')$('progress').hidden=true;
 text('date',(13+lead)+' Dec 2026');text('title',$('country').value?$('country').selectedOptions[0].text:($('sub').value?$('sub'):$('scope')).selectedOptions[0].text);
 text('eyebrow',(active.station?'OPENAQ · ':'')+(active.isAF?'Attributable fraction':'Ozone MDA8'));
 if(selected>=0)card(selected);schedule()
}
function press(id,n){[...$(id).children].forEach((b,i)=>b.setAttribute('aria-pressed',String(n===i)))}
function closeCard(){selected=hover=-1;$('card').hidden=$('tip').hidden=true;schedule()}
async function update(reset=true){
 hover=-1;$('tip').hidden=true;const id=++token;let station=health&&$('history').value==='station',l=station?1:level,source=$('model').value,ref=$('ref').value,isAF=health;
 if(reset||station!==active?.station)closeCard();
 $('search').value='';$('hits').hidden=true;
 $('levels').hidden=station;$('risk').hidden=!health;document.body.classList.toggle('health',health);
 text('searchLabel',station?'Find a station':'Find an area');$('search').placeholder=station?'Station name':'Search by name or ISO';
 $('progress').hidden=false;text('progress','Loading '+(station?'stations':'ADM'+l)+'…');
 try{
  const [base,world,provinces,future,hist,af]=await Promise.all([get('base'+l),get('base0'),l===2?get('base1'):null,station?null:get('forecasts/'+source+l,true),!station&&isAF?get('forecasts/history'+l,true):null,!station&&isAF?get('forecasts/'+source+l+ref,true):null]);
  if(token!==id)return;
  active={base,world,provinces,source,ref,l,future,hist,af,isAF,station};
  text('met',health?'Attributable fraction · %':'O₃ MDA8 · µg/m³');
  $('bar').style.background='linear-gradient(to right,'+(health?risk.map((x,i)=>x+' '+i*20+'% '+(i+1)*20+'%'):air).join(',')+')';
  $('ticks').innerHTML=(health?['<2','2–<4','4–<6','6–<8','≥8']:[0,40,80,120,160,200]).map(x=>'<span>'+x+'</span>').join('');
  $('progress').hidden=true;refresh()
 }catch(e){if(token===id)warn(e)}
}
function chart(i){
 let s=active.station?stations[i]:null,seq=s?[...s.history_mda8,...s.forecasts[active.source].mda8]:[...active.hist.slice(i*6,i*6+6),...active.future.slice(3*i,3*i+3)];
 let vals=seq.slice(lead,lead+7);if(!vals.every(Number.isFinite))return '';
 let max=Math.max(20,Math.ceil(Math.max(...vals)/20)*20),y=v=>87-70*v/max,x=j=>28+j*37;
 let svg='<svg viewBox="0 0 268 112" style="font:10px Segoe UI,Arial" aria-label="Seven daily MDA8 values">';
 for(let v of [0,max/2,max])svg+='<text x="0" y="'+(y(v)+3)+'" fill="#53706d">'+v+'</text><path stroke="#dae6e4" d="M24 '+y(v)+'H260"/>';
 vals.forEach((v,j)=>{
 let c=j+lead>=6?'#bf501c':'#08776d',day=7+lead+j;
 if(j)svg+='<path d="M'+x(j-1)+' '+y(vals[j-1])+' L'+x(j)+' '+y(v)+'" stroke="'+c+'" stroke-width="2" '+(j+lead>=6?'stroke-dasharray="4 3"':'')+'/>';
 svg+='<circle cx="'+x(j)+'" cy="'+y(v)+'" r="3.4" fill="'+c+'"><title>'+day+' Dec · '+v.toFixed(2)+' µg/m³</title></circle><text x="'+x(j)+'" y="105" text-anchor="middle" fill="#496662">'+day+'</text>'
 });
 return '<p><b>Seven-day MDA8</b> · µg/m³</p>'+svg+'</svg><small><b style="color:#08776d">●</b> '+(s?'OpenAQ':'NASA GEOS-CF')+' history &nbsp; <b style="color:#bf501c">●</b> Forecast</small>'
}
function card(i){
 selected=i;let s=active.station?stations[i]:null,l=active.l,c=s?s.iso3:iso[l][i],v=value(i),lo=value(i,1),hi=value(i,2),parent=s?s.provider:[l?M[0][countryIndex(c)][1]:'',l===2?M[1][M[2][i][2]][1]:''].filter(Boolean).join(' › ');
 $('card').innerHTML='<button class="close" aria-label="Close">×</button><small>'+esc(parent||c)+'</small><h2>'+esc(caption(i))+'</h2><strong>'+format(v)+(active.isAF&&Number.isFinite(v)?' AF':'')+'</strong>'+
 (active.isAF&&Number.isFinite(lo)?'<small>95% simulation interval · '+format(lo)+' – '+format(hi)+'</small>':'')+
 '<small>'+esc($('model').selectedOptions[0].text)+' · '+(13+lead)+' Dec 2026 · +'+(lead+1)+'</small>'+
 (active.isAF?chart(i):'')+(s?'<small><a target="_blank" rel="noopener" href="https://explore.openaq.org/locations/'+Number(s.location_id)+'">View on OpenAQ ↗</a></small>':l===0?'<button id="explore">Explore '+esc(caption(i))+' →</button>':'');
 $('card').hidden=false;$('card').scrollTop=0;$('card').querySelector('.close').onclick=closeCard;
 if($('explore'))$('explore').onclick=()=>{$('country').value=c;level=1;press('levels',1);fit(M[0][i][2]);update()};
 schedule()
}
function countryIndex(c){return M[0].findIndex(a=>a[0]===c)}
function regions(){
 let scope=$('scope').value;
 const groups=R.groups.filter(g=>g.parent_id===scope||R.groups.some(t=>t.parent_id===scope&&g.parent_id===t.id));
 $('sub').hidden=document.querySelector('[for=sub]').hidden=!groups.length;
 $('sub').replaceChildren(new Option('All subregions',''),...groups.map(t=>new Option(t.name,t.id)));countries()
}
function countries(){
 $('country').replaceChildren(new Option('All countries & regions',''));
 let rows=M[0].filter(x=>allowed(x[0])).sort((a,b)=>a[1].localeCompare(b[1]));
 for(let x of rows)$('country').add(new Option(x[1],x[0]))
}
function area(){
 closeCard();$('search').value='';$('hits').hidden=true;
 let c=$('country').value,code=$('sub').value||$('scope').value;
 let bounds={'002':[-18,-36,53,38],'019':[-170,-60,-34,80],'142':[25,-11,155,78],'150':[-18,33,50,72],'009':[108,-50,180,16]};
 let b=c?M[0][countryIndex(c)][2]:bounds[code];if(c==='RUS')b=[19,41,180,82];if(c==='USA')b=[-180,17,-64,72];
 if(!b&&code){let r=M[0].filter(x=>allowed(x[0])).map(x=>x[2]);if(r.length)b=[0,1,2,3].map(i=>Math[i<2?'min':'max'](...r.map(t=>t[i])))}
 fit(b);refresh()
}
function search(){
 let q=$('search').value.trim().toLowerCase(),list=$('hits');list.replaceChildren();list.hidden=!q;
 if(!active||!q)return;
 let l=active.l,st=active.station;
 for(let i=0;i<(st?stations.length:M[l].length)&&list.children.length<15;i++){
 let c=st?stations[i].iso3:iso[l][i],name=caption(i);
 if(!(st?allowed(c):eligible[i])||!([name,st?stations[i].id:M[l][i][0],!st&&l===2?M[l][i][4]:!st&&l===0?(R.aliases[c]||[]).join(' '):!st&&l===1?M[l][i][4]:''].join(' ').toLowerCase().includes(q)))continue;
 let b=document.createElement('button');b.innerHTML=esc(name)+'<small>'+esc(c+(l===2?' · '+M[1][M[2][i][2]][1]:''))+'</small>';
 b.onclick=()=>{list.hidden=true;$('search').value=name;if(st){let {longitude:x,latitude:y}=stations[i];fit([x-3,y-3,x+3,y+3])}else fit(M[l][i].at(l===2?-2:-1));if(!globe&&W>620&&zoom>1.8){let factor=.77;zoom*=factor;dx=dx*factor-143;dy=dy*factor-22}card(i)};list.append(b)
 }
 if(!list.children.length)list.innerHTML='<button disabled>No matching results</button>'
}
function pick(x,y){
 if(!active)return -1;
 if(globe&&Math.hypot(x-cx,y-cy)>scale)return -1;
 if(active.station){let best=100,id=-1;for(let [a,b,i] of focus){let d=(a-x)**2+(b-y)**2;if(d<best){best=d;id=i}}return id}
 for(let j=hits.length-1;j>=0;j--){let [a,b,c,d,i,p]=hits[j];if(x>=a&&x<=c&&y>=b&&y<=d&&ctx.isPointInPath(p,x*dpr,y*dpr,'evenodd'))return i}
 return -1
}
const overlay=document.createElement('canvas');overlay.style.pointerEvents='none';overlay.style.inset=0;cv.after(overlay);
function outlineArea(c,paths,size){
 if(paths.length===1){c.strokeStyle='#153c3b';c.lineWidth=size;c.stroke(paths[0]);return}
 const layer=document.createElement('canvas');layer.width=cv.width;layer.height=cv.height;
 const a=layer.getContext('2d');a.scale(dpr,dpr);a.strokeStyle='#153c3b';a.lineJoin='round';a.lineWidth=size*1.7;
 for(const p of paths)a.stroke(p);
 a.globalCompositeOperation='destination-out';a.lineWidth=1.2;
 for(const p of paths){a.fill(p,'evenodd');a.stroke(p)}
 c.drawImage(layer,0,0,W,H)
}
function hoverDraw(){
 const c=overlay.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.clearRect(0,0,W,H);
 if(hover<0||!active||drag)return;
 c.strokeStyle='#17373b';c.lineWidth=1.6;
 if(globe){c.save();c.beginPath();c.arc(cx,cy,scale,0,2*pi);c.clip()}
 if(active.station){for(let [x,y,i] of focus)if(i===hover){c.beginPath();c.arc(x,y,7,0,2*pi);c.stroke()}}
 else{let list=[];for(let h of hits)if(h[4]===hover)list.push(h[5]);if(list.length)outlineArea(c,list,1.65)}
 if(globe)c.restore()
}
function resize(){W=cv.clientWidth;H=cv.clientHeight;dpr=Math.min(devicePixelRatio,2);overlay.width=cv.width=W*dpr;overlay.height=cv.height=H*dpr;setup();schedule()}
new ResizeObserver(resize).observe(cv);
cv.onwheel=e=>{e.preventDefault();zoomBy(Math.exp(-cl(e.deltaY,-150,150)*.0024),e.offsetX,e.offsetY)};
cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY,dx,dy,lon,lat];$('tip').hidden=true};
cv.onpointermove=e=>{
 if(drag){
 let a=e.clientX-drag[0],b=e.clientY-drag[1];if(globe){lon=drag[4]-a/scale/rad;lat=cl(drag[5]+b/scale/rad,-89,89)}
 else{dx=drag[2]+a;dy=drag[3]+b}
 hover=-1;if(!globe){cv.style.transform='translate('+a+'px,'+b+'px)';hoverDraw()}else schedule();return}
 if(e.pointerType==='touch')return;
 let x=e.offsetX,y=e.offsetY,i=pick(x,y);
 if(i!==hover){hover=i;cv.style.cursor=i>=0?'pointer':'grab';hoverDraw()}
 let tip=$('tip');tip.hidden=i<0;if(i>=0){tip.textContent=caption(i)+' · '+format(value(i));tip.style.left=cl(x+14,4,W-tip.offsetWidth-5)+'px';tip.style.top=Math.max(5,y-tip.offsetHeight-8)+'px'}
};
cv.onpointerup=e=>{if(drag&&Math.hypot(e.clientX-drag[0],e.clientY-drag[1])<5){let i=pick(e.offsetX,e.offsetY);$('tip').hidden=true;if(i>=0)card(i);else closeCard()}drag=null;cv.style.transform='';schedule()};
cv.onpointercancel=()=>{drag=null;cv.style.transform='';schedule()};
cv.onpointerleave=()=>{$('tip').hidden=true;if(hover>=0){hover=-1;hoverDraw()}};
$('plus').onclick=()=>zoomBy(1.6);$('minus').onclick=()=>zoomBy(1/1.6);
$('about').onclick=$('lic').onclick=()=>$('methods').showModal();
$('methods').querySelector('button').onclick=()=>$('methods').close();
async function init(){
 [M,tiles,R,stations]=await Promise.all([get('names'),get('tiles'),read('regions.json'),get('stations'),get('base0')]);
 iso=[M[0].map(r=>r[0]),M[1].map(r=>M[0][r[2]][0]),M[2].map(r=>M[0][M[1][r[2]][2]][0])];
 idx=[M[2].map(r=>M[1][r[2]][2]),M[2].map(r=>r[2]),M[2].map((r,i)=>i)];
 for(let g of R.groups.filter(g=>g.level==='region'||g.id==='unclassified'))$('scope').add(new Option(g.name,g.id));
 regions();$('scope').onchange=()=>{regions();area()};$('sub').onchange=()=>{countries();area()};$('country').onchange=area;
 $('reset').onclick=()=>{$('scope').value='';regions();area()};
 $('search').oninput=search;$('search').onkeydown=e=>{if(e.key==='Enter')$('hits').querySelector('button')?.click()};
 document.addEventListener('pointerdown',e=>{if(!e.target.closest('.searchbox'))$('hits').hidden=true});
 document.addEventListener('keydown',e=>{if(e.key==='Escape'){closeCard();$('hits').hidden=true}});
 $('model').onchange=$('ref').onchange=()=>update(false);$('history').onchange=()=>update();
 $('air').onclick=()=>mode(false);$('health').onclick=()=>mode(true);
 function mode(h){health=h;$('health').setAttribute('aria-pressed',h);$('air').setAttribute('aria-pressed',!h);update(false)}
 for(let key of ['levels','days','projection'])[...$(key).children].forEach((b,i)=>b.onclick=()=>{
 press(key,i);if(key==='levels'){level=i;update()}else if(key==='days'){lead=i;refresh()}else{globe=!!i;area()}
 });
 resize();await update()
}
init().catch(warn);

