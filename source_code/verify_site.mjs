// Verify the real concentration and AF payloads through the website's readers.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const runtime=import.meta.dirname,pub=path.resolve(runtime,'../../../06_boundary_web');
const json=p=>JSON.parse(fs.readFileSync(p,'utf8'));
const html=fs.readFileSync(path.join(pub,'index.html'),'utf8');
assert(html.includes('<title>Ozone Forecast Atlas</title>'));
assert(html.includes('>Forecast batch date</label>')&&!html.includes('Forecast batch date (UTC)'));
assert(!html.includes('Data view')&&!html.includes('id="concentration-layer"'));
const options=id=>[...html.match(new RegExp('id="'+id+'"[^>]*>([\\s\\S]*?)<\\/select>'))[1].matchAll(/value="([^"]+)"/g)].map(m=>m[1]);
assert.deepEqual(options('forecast-lead'),['1','2','3']);
assert.deepEqual(options('forecast-source'),['cams','silam','nasa']);
assert.deepEqual(options('af-reference'),['histnat','fixed70','fixed100']);
assert(html.includes('globe.js')&&html.includes('equal-earth.js'));
const release=json(path.join(pub,'forecasts/latest.json'));
assert.equal(release.health_risk_status,'ready');assert.equal(release.health_risk.n_simulations,500);
assert.equal(release.health_risk.background_members.length,14);assert(release.health_risk.background_members.every(n=>n.includes('hist-nat')));
function element(){return {value:'',hidden:false,disabled:false,textContent:'',style:{},children:[],listeners:{},
 append(...items){this.children.push(...items);},replaceChildren(...items){this.children=items;},
 addEventListener(t,f){this.listeners[t]=f;},setAttribute(k,v){this[k]=v;},classList:{toggle(){}}};}
const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,element());return elements.get(id);};
el('forecast-lead').value='1';el('forecast-source').value='cams';el('af-reference').value='histnat';
const events=new Map(),fixtureKey='CHN/ADM2';
const ctx={console,URL,Date,Map,Number,Math,Error,Promise,Event,AbortController,
 document:{body:{dataset:{}},baseURI:'https://example.test/repository/',querySelector:s=>el(s),querySelectorAll:()=>[]},
 $:el,state:{country:'CHN',level:2,metric:'concentration',afReference:'histnat',selected:null},worldLayer:{eachLayer(){}},detailLayer:null,
 textNode:text=>({...element(),textContent:text}),regionTooltipLabel:()=>'',AtlasScope:{layers:()=>[fixtureKey]},
 fetch:async url=>{const u=new URL(url),relative=u.pathname.replace(/^\/repository\//,'');const p=path.resolve(pub,relative);assert(p.startsWith(pub+path.sep));
 return fs.existsSync(p)?{ok:true,json:async()=>json(p)}:{ok:false,status:404};},setTimeout,clearTimeout,
 addEventListener(t,f){if(!events.has(t))events.set(t,[]);events.get(t).push(f);},dispatchEvent(e){for(const f of events.get(e.type)||[])void f(e);}
};ctx.window=ctx;vm.createContext(ctx);
for(const file of ['paths.js','ozone.js','admin-ozone.js'])vm.runInContext(fs.readFileSync(path.join(pub,file),'utf8'),ctx,{filename:file});
const checks=[];
for(const source of ['cams','silam','nasa'])for(const lead of [1,2,3]){
 el('forecast-source').value=source;el('forecast-lead').value=String(lead);
 await vm.runInContext('loadOzone()',ctx);
 const fixture=json(path.join(pub,release.sources[source].base_url.slice(1),fixtureKey+'.json'));
 for(const reference of ['concentration','histnat','fixed70','fixed100']){
  ctx.state.metric=reference==='concentration'?'concentration':'af';ctx.state.afReference=reference==='concentration'?'histnat':reference;
  await vm.runInContext('refreshAdministrativeOzone()',ctx);
  assert.equal(ctx.document.body.dataset.resultStatus,'ready');
  const r=fixture.regions.find(r=>Number.isFinite(reference==='concentration'?r.values[lead-1]:r.af?.[reference]?.mean?.[lead-1]));assert(r);
  ctx.testId=r.id;const result=vm.runInContext('adminResults.get(testId)',ctx);
  const expected=reference==='concentration'?r.values[lead-1]:r.af[reference].mean[lead-1];assert.equal(result.value,expected);
  assert.equal(el('initialization-date').value,release.batch_date);assert.equal(el('forecast-date').value,release.target_dates[lead-1]);
  assert.equal(el('context-source').textContent,release.sources[source].name);assert.equal(el('af-reference-field').hidden,reference==='concentration');
  if(reference!=='concentration'){
   assert.equal(result.lower,r.af[reference].lower[lead-1]);assert.equal(result.upper,r.af[reference].upper[lead-1]);assert(result.lower<=result.upper);
   assert(vm.runInContext('regionResultText(adminResults.get(testId))',ctx).includes('simulation interval'));
   assert.equal(el('ozone-legend').hidden,false);assert.equal(el('legend-units').textContent,'%');
  }
  checks.push({source,lead,reference,date:el('forecast-date').value,region:r.id,value:expected});
 }
}
ctx.state.metric='af';assert.equal(vm.runInContext('regionResultText({value:null})',ctx),'No data');
assert(vm.runInContext('regionResultText({value:-1,lower:-2,upper:0})',ctx).startsWith('-1.00%'));
assert.equal(vm.runInContext('afColour(0)',ctx),vm.runInContext('afColour(-1)',ctx));
assert.notEqual(vm.runInContext('afColour(1.99)',ctx),vm.runInContext('afColour(2)',ctx));
assert.notEqual(vm.runInContext('afColour(7.99)',ctx),vm.runInContext('afColour(8)',ctx));
assert(events.has('afreferencechange'));
ctx.state.metric='concentration';assert(vm.runInContext('regionResultText({value:0})',ctx).startsWith('0.0'));
assert.equal(vm.runInContext('JSON.stringify(ozoneColour(200))',ctx),vm.runInContext('JSON.stringify(ozoneColour(500))',ctx));
ctx.AtlasScope.layers=()=>['world'];ctx.state.country='';ctx.state.level=0;
ctx.state.metric='af';ctx.state.afReference='histnat';await vm.runInContext('refreshAdministrativeOzone()',ctx);
assert.equal(ctx.document.body.dataset.resultStatus,'ready');assert(vm.runInContext('adminResults.size',ctx)>200);
const scope=fs.readFileSync(path.join(pub,'scope.js'),'utf8');assert(scope.includes("state.country='';state.level=0"));
assert(scope.includes("state.afReference='histnat'"));assert(html.includes('>ADM0</button>'));
const report={passed:true,batch_date:release.batch_date,checks,concentration_combinations:9,AF_combinations:27,
 fixed_reference_ugm3:[70,100],only_hist_nat:true,n_simulations:500,negative_AF_retained:true,
 reference_selector:true,global_and_country_results:true,github_subdirectory_paths:true,global_levels:[0],country_levels:[0,1,2]};
fs.mkdirSync(path.join(runtime,'outputs'),{recursive:true});fs.writeFileSync(path.join(runtime,'outputs/frontend_validation.json'),JSON.stringify(report,null,2));
console.log(JSON.stringify(report));