/* Full coordinates in independently gzip-compressed UTF-8 pieces.
 * Batching changes transport only: no polygon/ring/vertex is removed or moved.
 * A feature is kept whole, including holes and MultiPolygon components.
 */
(function(root){
  async function load(url,{signal,getJSON,decodeText,onProgress=()=>{}}){
    const index=await getJSON(url,signal);
    if(index.type==='FeatureCollection')return index;
    // GitHub package: frozen unmodified sources can be read from their public
    // source host, with the original byte hash checked before displaying them.
    // Project-modified geometry remains packaged locally at full resolution.
    if(index.type==='AtlasRemoteBoundary'){
      if(!/^https:\/\/media\.githubusercontent\.com\/media\/wmgeolab\/geoBoundaries\/[0-9a-f]+\//.test(index.url))throw Error('Unexpected boundary source host');
      const response=await fetch(index.url,{signal,cache:'force-cache'});
      if(!response.ok)throw Error('Full boundary source HTTP '+response.status);
      const bytes=await response.arrayBuffer();
      const hash=[...new Uint8Array(await crypto.subtle.digest('SHA-256',bytes))].map(v=>v.toString(16).padStart(2,'0')).join('');
      if(hash!==index.source_sha256)throw Error('Full boundary source version does not match');
      const collection=JSON.parse(new TextDecoder().decode(bytes));
      if(collection.type!=='FeatureCollection'||collection.features.length!==index.feature_count)throw Error('Incomplete boundary source');
      for(const f of collection.features){f.properties.iso=index.iso;f.properties.sourceAdminLevel=index.admin_level;}
      return collection;
    }
    if(index.type!=='AtlasBoundaryParts'||index.geometry_policy!=='full_resolution_no_simplification'||!Array.isArray(index.parts))throw Error('Invalid full-resolution boundary manifest');
    const result={type:'FeatureCollection',features:[]},ids=new Set();
    const total=index.parts.reduce((n,p)=>n+p.chunks.length,0);let completed=0;
    for(const part of index.parts){
      const texts=[];
      for(const chunk of part.chunks){
        if(signal?.aborted)throw new DOMException('Boundary load cancelled','AbortError');
        if(!/^\/gb-analysis\/full-resolution-\d{8}\/blobs\/[0-9a-f]{64}\.gz$/.test(chunk.url))throw Error('Invalid full-resolution piece URL');
        const response=await fetch(root.AtlasPaths?.url(chunk.url)||chunk.url,{signal,cache:'force-cache'});
        if(!response.ok)throw Error(`Boundary piece HTTP ${response.status}`);
        texts.push(await decodeText(response));onProgress(++completed,total);
      }
      const collection=JSON.parse(texts.join(''));
      if(collection.type!=='FeatureCollection'||collection.features.length!==part.feature_count)throw Error('Incomplete full-resolution batch');
      for(const feature of collection.features){
        const id=feature.properties?.shapeID;
        if(!id||ids.has(id))throw Error('Missing or duplicated original region ID');
        ids.add(id);result.features.push(feature);
      }
    }
    if(result.features.length!==index.feature_count)throw Error('Incomplete full-resolution administrative layer');
    return result;
  }
  root.AtlasBoundary=Object.freeze({load});
})(globalThis);
