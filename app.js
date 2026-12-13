/* Administrative map UI. Geometry is separate from dated forecast results.
 * geoBoundaries shapeID + boundaryID identify regions within a boundary release.
 * Regional values are supplied by the verified three-source forecast adapter.
 */
'use strict';
const $ = id => document.getElementById(id);
const state = { country: '', level: 0, metric: 'concentration', request: 0, selected: null, meta: null };
let world, catalog, countries = [], detailLayer, worldLayer, controller;
let countryMatches=[],countryActive=-1,regionFeatures=[];
const layerCache = new Map();
const map = L.map('map', { crs: AtlasProjection.createCRS(L), zoomControl: false, preferCanvas: true, minZoom: 0, maxZoom: 13, zoomSnap: .25, attributionControl: true });
L.control.zoom({ position: 'bottomright' }).addTo(map);
map.attributionControl.setPrefix('<a href="https://leafletjs.com" target="_blank" rel="noopener">Leaflet</a>');
map.attributionControl.addAttribution('<a href="https://www.geoboundaries.org" target="_blank" rel="noopener">geoBoundaries</a> · <a href="https://hub.worldpop.org/geodata/summary?id=80032" target="_blank" rel="noopener">WorldPop</a> · CAMS · SILAM · NASA GEOS-CF');
map.setView([0, 0], 1);
AtlasProjection.addReferenceLayers(L, map);
map.on('resize', () => { if (!state.country && worldLayer) AtlasProjection.fitWorld(map); });
const normalStyle = { color: '#526e70', weight: .55, fillColor: '#e4efea', fillOpacity: .02 };
const selectedStyle = { color: '#084a48', weight: 1.8, fillColor: '#a4d2c2', fillOpacity: .12 };

function textNode(text, tag = 'span') { const e = document.createElement(tag); e.textContent = text; return e; }
function friendlyName(iso) { return countries.find(c => c.iso === iso)?.name || iso; }
function regionDisplayName(feature){const p=feature.properties||{};return p.iso&&(p.sourceAdminLevel===0||p.shapeType==='ADM0')?friendlyName(p.iso):AtlasSearch.regionName(feature);}
// Each ADM layer is independent. No spatially inferred administrative parents.
function regionTooltipLabel(feature){return regionDisplayName(feature);}
function message(text, error = false, retry = false) {
  const el = $('loading'); el.replaceChildren(textNode(text)); el.hidden = !text;
  el.classList.toggle('error', error);
  if (retry) { const b = textNode('Retry', 'button'); b.onclick = () => loadCountry(state.country, state.level); el.append(b); }
}
// Also accept cached transport-compressed responses from earlier releases.
// Checking the actual bytes prevents both missing and duplicate gzip decoding.
async function readAtlasJSONText(response) {
  let bytes = new Uint8Array(await response.arrayBuffer());
  for (let layer = 0; layer < 2 && bytes[0] === 0x1f && bytes[1] === 0x8b; layer++) {
    if (typeof DecompressionStream === 'undefined') throw new Error('Compressed boundary data requires an up-to-date browser.');
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
    bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  }
  return new TextDecoder().decode(bytes);
}
async function readAtlasJSON(response) {
  return JSON.parse(await readAtlasJSONText(response));
}
async function getJSON(url, signal) {
  const response = await fetch(atlasURL(url), { signal, cache: 'no-cache' });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const body = await readAtlasJSONText(response);
  // Large geoBoundaries files use Git LFS. The raw host returns a pointer,
  // whereas the media host returns the actual GeoJSON. Both allow CORS.
  if (body.startsWith('version https://git-lfs.github.com/spec/v1')) {
    if (!url.startsWith('https://raw.githubusercontent.com/')) throw new Error('Unexpected LFS source');
    return getJSON(url.replace('https://raw.githubusercontent.com/', 'https://media.githubusercontent.com/media/'), signal);
  }
  return JSON.parse(body);
}
function rawURL(url) {
  // GitHub /raw/ redirects sometimes fail CORS. Use the equivalent raw host.
  return url.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/raw\//, 'https://raw.githubusercontent.com/$1/$2/');
}
function globalView() {
  if (!world || !worldLayer) return;
  state.request++; controller?.abort();
  state.country = ''; state.level = 0; state.meta = null;
  if (detailLayer) { map.removeLayer(detailLayer); detailLayer = null; }
  if(!map.hasLayer(worldLayer))worldLayer.addTo(map);
  clearSelection(); $('country-search').value = ''; fillCountries(); $('country').value = '';
  worldLayer?.setStyle(worldStyle); message(''); updateUI();
  AtlasProjection.fitWorld(map);
  setRegionOptions(null); $('context-count').textContent = world.features.length.toLocaleString();
  $('map-hint').hidden = false;
  window.dispatchEvent(new Event('boundarychange'));
}
function worldStyle(feature) {
  const active = feature.properties.iso === state.country;
  return { color: active ? '#24847c' : '#a5b9b7', weight: active ? 1.2 : .65,
    fillColor: active ? '#d1e6dc' : '#f4f6f1', fillOpacity: .04 };
}
function fillCountries() {
  const term=$('country-search').value.trim();
  countryMatches=AtlasSearch.countries(countries,term);countryActive=-1;
  $('country').replaceChildren(new Option(term?`${countryMatches.length} matching countries`:'Global view',''));
  for(const c of countryMatches)$('country').add(new Option(`${c.name} · ${c.iso}`,c.iso));
  $('country').value=countryMatches.some(c=>c.iso===state.country)?state.country:'';
  const list=$('country-suggestions');list.replaceChildren();
  for(const [i,c] of countryMatches.slice(0,12).entries()){
    const b=textNode(`${c.name} · ${c.iso}`,'button');b.type='button';b.id=`country-result-${i}`;b.setAttribute('role','option');b.setAttribute('aria-selected','false');b.dataset.iso=c.iso;
    b.onclick=()=>chooseCountry(c.iso);list.append(b);
  }
  list.hidden=!term||!countryMatches.length;
  $('country-search').setAttribute('aria-expanded',String(!list.hidden));$('country-search').removeAttribute('aria-activedescendant');
  $('country-search-status').textContent=!term?'':countryMatches.length?`${countryMatches.length} match${countryMatches.length===1?'':'es'} · Select a result or press Enter${countryMatches.length>12?' · First 12 shown':''}`:'No matching countries. Try a country name or ISO code.';
}
function hideCountrySuggestions(){ $('country-suggestions').hidden=true;$('country-search').setAttribute('aria-expanded','false');$('country-search').removeAttribute('aria-activedescendant'); }
function activateCountryMatch(index){
  const buttons=[...$('country-suggestions').children];if(!buttons.length)return;
  countryActive=(index+buttons.length)%buttons.length;
  buttons.forEach((b,i)=>b.setAttribute('aria-selected',String(i===countryActive)));
  $('country-search').setAttribute('aria-activedescendant',buttons[countryActive].id);buttons[countryActive].scrollIntoView({block:'nearest'});
}
function availableLevels(iso) { return [0, 1, 2].filter(level => catalog[iso]?.[level]); }
function chooseCountry(iso) {
  if (!catalog || !worldLayer) return;
  if (!iso) return globalView();
  const levels = availableLevels(iso);
  const level = levels.includes(0) ? 0 : levels[0] ?? 0;
  state.country = iso; $('country-search').value = ''; fillCountries();
  loadCountry(iso, level, true);
}
async function loadCountry(iso, level, fit = true) {
  const request = ++state.request;
  controller?.abort();
  const requestController = new AbortController();
  controller = requestController;
  state.country = iso; state.level = +level; state.meta = catalog[iso]?.[level] || null;
  window.dispatchEvent(new Event('atlaslayerloading'));
  clearSelection();
  if (detailLayer) { map.removeLayer(detailLayer); detailLayer = null; }
  if(map.hasLayer(worldLayer))map.removeLayer(worldLayer);
  worldLayer.setStyle(worldStyle); updateUI(); setRegionOptions(null);
  $('context-count').textContent = '—'; $('map-hint').hidden = true;
  const overview = world.features.find(f => f.properties.iso === iso);
  if (overview && fit) fitGeometry(overview);
  if (!state.meta) {
    // A source can have an overview polygon but no detailed country record.
    if (level === 0 && overview) {
      renderDetail({ type: 'FeatureCollection', features: [{ ...overview, properties: { ...overview.properties, shapeName: friendlyName(iso) } }] });
      message('Full ADM0 detail is unavailable. Showing the gbOpen display overview; no substitute region result is used.');
    } else message(`ADM${level} boundaries are not available for ${friendlyName(iso)}.`, true);
    return;
  }
  const key = `${iso}-${level}`;
  message(`Loading ${friendlyName(iso)} · ADM${level} boundaries…`);
  try {
    let data = layerCache.get(key);
    if (!data) {
      const meta = state.meta;
      const url = meta.localPath || rawURL(meta.gjDownloadURL);
      // Bind the timeout to this request, so a rapid country switch cannot
      // let an older timeout abort the newly selected country's download.
      const timer = setTimeout(() => requestController.abort(), 900000);
      try {
        data = await AtlasBoundary.load(url, {signal:requestController.signal,getJSON,decodeText:readAtlasJSONText,
          onProgress:(done,total)=>{if(request===state.request)message(`Loading ${friendlyName(iso)} · ADM${level} full boundaries · ${Math.round(100*done/total)}%`);}});
      } finally { clearTimeout(timer); }
      if (data.type !== 'FeatureCollection' || !Array.isArray(data.features) || !data.features.length) throw new Error('Empty or invalid boundary file');
      for (const f of data.features) if (!f.properties?.shapeID) throw new Error('Missing stable region ID');
      layerCache.set(key, data);
      // Bound cache size: large countries otherwise retain too much geometry.
      if (layerCache.size > 1) layerCache.delete(layerCache.keys().next().value);
    }
    if (request !== state.request) return;
    renderDetail(data);
    if (fit && !overview) AtlasProjection.fitFeature(map, data, { padding: [45, 45], maxZoom: 8 });
    message('');
  } catch (error) {
    if (request !== state.request) return;
    console.warn('Boundary loading failed', iso, level, error.message);
    message(`Unable to load boundaries${error.name === 'AbortError' ? ' (timed out)' : ''}. Check your connection and retry.`, true, true);
    $('context-count').textContent = 'Not loaded';
    $('region').replaceChildren(new Option('Boundary loading failed', ''));
  }
}
function fitGeometry(feature) {
  AtlasProjection.fitFeature(map, feature, { padding: [50, 50], maxZoom: 7.5 });
}
function renderDetail(data) {
  detailLayer = L.geoJSON(data, {
    smoothFactor: 0,
    style: normalStyle,
    onEachFeature(feature, layer) {
      const p = feature.properties;
      // Create tooltip content only while hovering, rather than retaining
      // tens of thousands of detached DOM trees in the global ADM2 view.
      layer.bindTooltip(() => {
        const content=document.createElement('div');content.append(textNode(regionTooltipLabel(feature),'strong'));
        if(typeof regionResultText==='function')content.append(textNode(regionResultText(adminResults.get(feature.properties.shapeID)),'div'));
        return content;
      }, { sticky: true, direction: 'top' });
      layer.on('mouseover', () => { if (state.selected !== layer) layer.setStyle({ color: '#238c81', weight: 1.3 }); });
      layer.on('mouseout', () => {layer.setStyle(typeof regionConcentrationStyle==='function'?regionConcentrationStyle(feature):normalStyle);if(state.selected===layer)layer.setStyle({color:'#084a48',weight:2});});
      layer.on('click', () => selectRegion(layer));
    }
  }).addTo(map);
  setRegionOptions(data);
  $('context-count').textContent = data.features.length.toLocaleString();
  window.dispatchEvent(new Event('boundarychange'));
}
function setRegionOptions(data) {
  regionFeatures=data?[...data.features].sort((a,b)=>regionDisplayName(a).localeCompare(regionDisplayName(b),'en')):[];
  $('region-search').value='';$('region-search').disabled=!data;
  $('region-search').placeholder=data?`Search current ADM${state.level} areas`:'Choose a country first';
  fillRegionOptions();
}
function fillRegionOptions(){
  const matches=AtlasSearch.regions(regionFeatures,$('region-search').value);
  $('region').replaceChildren(new Option(state.country ? 'Choose an administrative area…' : 'Choose a country first', ''));
  $('region').disabled = !regionFeatures.length;
  if (regionFeatures.length) {
    matches.forEach(f => {
      $('region').add(new Option(regionTooltipLabel(f), f.properties.shapeID));
    });
  }
  const selected=state.selected?.feature.properties.shapeID;
  $('region').value=matches.some(f=>f.properties.shapeID===selected)?selected:'';
  $('region-search-status').textContent=!$('region-search').value?'':matches.length?`${matches.length} matching areas · Choose below${matches.length===1?' or press Enter':''}`:'No matching areas at this level. Try another level or source-language name.';
}
function selectRegion(layer, zoom = false) {
  clearSelection(); state.selected = layer; layer.setStyle({color:'#084a48',weight:2}); layer.bringToFront();
  const p = layer.feature.properties;
  $('selected-name').textContent = regionDisplayName(layer.feature);
  $('selected-id').textContent = `ADM${state.level} · ${p.shapeID}`;
  $('selection-card').hidden = false; $('region').value = p.shapeID;
  // Publish the selected region before a costly global-map zoom starts.
  window.dispatchEvent(new Event('regionselected'));
  if (zoom) AtlasProjection.fitFeature(map, layer.feature, { padding: [80, 80], maxZoom: 10 });
  if (zoom) window.dispatchEvent(new Event('atlasfitselection'));
}
function clearSelection() {
  if(state.selected)state.selected.setStyle(typeof regionConcentrationStyle==='function'?regionConcentrationStyle(state.selected.feature):normalStyle); state.selected = null;
  $('selection-card').hidden = true; $('region').value = '';
  window.dispatchEvent(new Event('atlasclearselection'));
}
function updateUI() {
  const country = state.country, level = state.level;
  $('map-title').textContent = country ? `${friendlyName(country)} · ADM${level}` : 'Global ozone forecast';
  $('breadcrumb').textContent = country ? `WORLD / ${country} / ADM${level}` : 'WORLD / GLOBAL OVERVIEW';
  $('layer-label').textContent = `${level === 0 ? 'Country boundaries' : 'Administrative areas'} · ADM${level}`;
  $('context-area').textContent = country ? friendlyName(country) : 'Global';
  $('context-level').textContent = `ADM${level}`;
  for (const b of document.querySelectorAll('[data-level]')) {
    const l = +b.dataset.level;
    b.setAttribute('aria-pressed', String(l === level));
    b.disabled = country ? !catalog[country]?.[l] && l !== 0 : l !== 0;
    b.title = b.disabled ? (country ? 'This level is not available in the source' : 'Choose a country first') : `Show ADM${l}`;
  }
  $('level-help').hidden = true;
  $('level-help').textContent = '';
  if(state.meta?.coverageNote){$('level-help').hidden=false;$('level-help').textContent=state.meta.coverageNote;}
  $('source-short').textContent = state.meta ? `geoBoundaries · ${state.meta.boundaryID}${state.meta.supplements ? ' + supplementary source' : ''} · Reference year ${state.meta.boundaryYearRepresented}` : 'geoBoundaries gbOpen · WorldPop 2026';
}
function updateDate() {
  // Forecast date is the local outcome date, not a forecast initialization date.
  // Select one target local date from a single, verified common-date batch.
  const date = $('forecast-date').value;
  const valid = Boolean(date) && $('forecast-date').validity.valid;
  $('context-date').textContent = valid ? date : 'Not selected';
  $('context-lead').textContent = `+${$('forecast-lead').value}`;
  $('date-help').hidden = valid;
  $('date-help').textContent = valid ? '' : 'The target date appears after a verified batch is loaded.';
  $('forecast-date').setAttribute('aria-invalid', 'false');
  window.dispatchEvent(new Event('forecastchange'));
}
function showSources() {
  const container = $('source-detail'); container.replaceChildren();
  if (state.meta) {
    const dl = document.createElement('dl');
    for (const [title, value] of [['Boundary version', state.meta.displayVersion||state.meta.boundaryID], ['Reference year', state.meta.boundaryYearRepresented], ['Original source', state.meta.boundarySource], ['Licence', state.meta.boundaryLicense]]) { dl.append(textNode(title, 'dt'), textNode(value, 'dd')); }
    container.append(dl);
    if (state.meta.supplements) {
      for (const source of state.meta.supplements) container.append(textNode(`${source.purpose||"Supplementary boundary source"}: ${source.boundaryID}. Original source: ${source.boundarySource}. Licence: ${source.boundaryLicense}.`, 'p'));
    }
    const a = textNode('View original layer metadata ↗', 'a'); a.href = `https://www.geoboundaries.org/api/current/gbOpen/${state.country}/ADM${state.level}/`; a.target = '_blank'; a.rel = 'noopener'; container.append(a);
  } else container.append(textNode('World overview and country details use pinned geoBoundaries gbOpen files. WorldPop 2026 annual population estimates (R2025A v1, alpha) provide grid weights.', 'p'));
  const attribution=textNode('Download boundary source and licence manifest ↗','a');attribution.href=atlasURL('/gb-analysis/sources_and_licences.json');attribution.target='_blank';attribution.rel='noopener';container.append(attribution);
  container.append(textNode(' Regional results use population inside each full administrative boundary. Model-specific weights are generated from the original WorldPop pixels and cached locally. Source attribution and applicable ODbL conditions are retained.','p'));
  $('info-dialog').showModal();
}

// Stable administrative IDs plus one source and one same-date forecast batch.
// Null is missing data; native-grid MDA8 and regional weights are computed in R.
window.boundaryAtlas = Object.freeze({ getQuery: () => ({
  country_iso3: state.country || null, geographic_scope:state.scope||'global', admin_level: window.AtlasStations?.active()?null:state.level,
  display_crs: window.AtlasGlobe?.getState().enabled ? 'globe' : AtlasProjection.code,
  boundary_version: state.meta?.displayVersion || state.meta?.boundaryID || 'geoBoundaries-gbOpen',
  region_id: state.selected?.feature.properties.shapeID || null,
  source_boundary_version: state.selected?.feature.properties.sourceBoundaryID || state.meta?.boundaryID || null,
  forecast_date: $('forecast-date').validity.valid ? ($('forecast-date').value || null) : null,
  forecast_date_basis: 'local', lead_days: Number($('forecast-lead').value),
  forecast_strategy: 'same_run_local_day',
  batch_date: typeof ozoneMeta!=='undefined' ? ozoneMeta?.batch_date??null : null,
  forecast_source: $('forecast-source').value,
  pollutant: 'o3', metric: state.metric,
  historical_data_source:state.historySource||'nasa',
  station_id:window.AtlasStations?.active()?AtlasStations.getSelected()?.id??null:null,
  concentration: state.metric==='concentration'&&typeof adminResults!=='undefined' ? adminResults.get(state.selected?.feature.properties.shapeID)?.value??null : null,
  concentration_units:'ug/m3',population_year:2026,
  af: state.metric==='af'&&typeof adminResults!=='undefined' ? {reference:state.afReference,mean_percent:(window.AtlasStations?.active()?AtlasStations.getResult()?.value:adminResults.get(state.selected?.feature.properties.shapeID)?.value)??null,lower_percent:(window.AtlasStations?.active()?AtlasStations.getResult()?.lower:adminResults.get(state.selected?.feature.properties.shapeID)?.lower)??null,upper_percent:(window.AtlasStations?.active()?AtlasStations.getResult()?.upper:adminResults.get(state.selected?.feature.properties.shapeID)?.upper)??null,n_simulations:500} : null,
  health_risk_status:typeof ozoneMeta!=='undefined'?ozoneMeta?.health_risk_status??'unavailable':'unavailable'
}) });

$('country-search').addEventListener('input', () => fillCountries());
$('country-search').addEventListener('keydown', event => {
  if(event.isComposing)return;
  if(event.key==='Escape'){hideCountrySuggestions();return;}
  if(['ArrowDown','ArrowUp'].includes(event.key)){
    event.preventDefault();if($('country-suggestions').hidden)fillCountries();activateCountryMatch(countryActive+(event.key==='ArrowDown'?1:-1));
  }else if(event.key==='Enter'){
    event.preventDefault();if(!countryMatches.length||!$('country-search').value.trim())return;
    chooseCountry(countryMatches[Math.max(0,countryActive)].iso);
  }
});
$('country-search').addEventListener('focus',()=>{if($('country-search').value.trim())fillCountries();});
document.addEventListener('click',event=>{if(!event.target.closest('.country-search-wrap'))hideCountrySuggestions();});
$('region-search').addEventListener('input',()=>fillRegionOptions());
$('region-search').addEventListener('keydown',event=>{
  if(event.isComposing||event.key!=='Enter')return;
  const matches=AtlasSearch.regions(regionFeatures,$('region-search').value);
  if(matches.length===1){event.preventDefault();(window.AtlasScope?.activeLayer()||detailLayer)?.eachLayer(layer=>{if(layer.feature.properties.shapeID===matches[0].properties.shapeID)selectRegion(layer,true);});}
});
$('country').addEventListener('change', () => chooseCountry($('country').value));
document.querySelectorAll('[data-level]').forEach(b => b.onclick = () => { if (state.country) loadCountry(state.country, +b.dataset.level); });
document.querySelectorAll('[data-metric]').forEach(b => b.onclick = () => {
  state.metric = b.dataset.metric;
  document.querySelectorAll('[data-metric]').forEach(el => el.setAttribute('aria-pressed', String(el === b)));
  state.metricChosen=true;window.dispatchEvent(new Event('metricchange'));
});
$('region').addEventListener('change', () => {
  const id = $('region').value;
  if (!id) return clearSelection();
  (window.AtlasScope?.activeLayer()||detailLayer)?.eachLayer(layer => { if (layer.feature.properties.shapeID === id) selectRegion(layer, true); });
});
$('reset').onclick = () => globalView();
$('clear-region').onclick = clearSelection;
$('about').onclick = showSources;
$('source-details').onclick = showSources;
$('close-dialog').onclick = () => $('info-dialog').close();
$('info-dialog').addEventListener('click', event => { if (event.target === $('info-dialog')) { const r = event.target.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) event.target.close(); } });
const now = new Date(), today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
$('forecast-date').value = '';
$('forecast-lead').addEventListener('change', updateDate);

async function boot() {
  try {
    let aliases;
    [world,catalog,aliases]=await Promise.all([getJSON('gb-analysis/world.geojson'),getJSON('gb-analysis/catalog.json'),getJSON('data/search-aliases.json').catch(()=>({}))]);
    const names = new Map(world.features.map(f => [f.properties.iso, { iso: f.properties.iso, name: f.properties.name||f.properties.shapeName||f.properties.iso, english: f.properties.name||f.properties.shapeName||f.properties.iso }]));
    for (const [iso, levels] of Object.entries(catalog)) if (!['TWN','HKG','MAC'].includes(iso) && !names.has(iso)) names.set(iso, { iso, name: Object.values(levels)[0].boundaryName, english: Object.values(levels)[0].boundaryName });
    countries = [...names.values()].map(c=>({...c,aliases:aliases[c.iso]||[]})).sort((a, b) => a.name.localeCompare(b.name, 'en'));
    $('country-search').disabled=false;$('country-search').placeholder='Search country name or ISO code';$('country').disabled=false;
    fillCountries();
    worldLayer = L.geoJSON(world, { style: worldStyle, onEachFeature(feature, layer) {
      layer.bindTooltip(() => {
        const content=document.createElement('div');content.append(textNode(regionTooltipLabel(feature),'strong'));
        if(typeof regionResultText==='function')content.append(textNode(regionResultText(adminResults.get(feature.properties.shapeID)),'div'));
        return content;
      }, { sticky: true });
      layer.on('click', () => chooseCountry(feature.properties.iso));
      layer.on('mouseover', () => layer.setStyle({ color: '#397f79', weight: 1.3 }));
      layer.on('mouseout', () => layer.setStyle(typeof regionConcentrationStyle==='function'?regionConcentrationStyle(feature):worldStyle(feature)));
    }}).addTo(map);
    globalView();
  } catch (error) {
    console.error('World boundary initialization failed:', error);
    message(`Unable to load world boundaries: ${error.message}. Please reload the page.`, true);
  }
}
boot();
