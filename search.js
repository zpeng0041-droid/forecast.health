/* Shared deterministic search; UI remains English, queries may use source names,
 * common aliases, Chinese country names or ISO codes. No remote geocoder. */
(function(root){
  const normalize=value=>String(value??'').normalize('NFKD').replace(/\p{M}/gu,'').toLowerCase().replace(/[^\p{L}\p{N}]+/gu,' ').trim();
  const extra={CHN:['China','中国','中华人民共和国','CN'],USA:['United States','United States of America','USA','US','美国'],GBR:['UK','United Kingdom','Britain','英国','GB'],KOR:['South Korea','韩国'],PRK:['North Korea','朝鲜'],RUS:['Russia','俄罗斯'],CZE:['Czech Republic','Czechia','捷克']};
  function countries(items,query){
    const q=normalize(query),tokens=q.split(/\s+/).filter(Boolean);
    return items.map(c=>{
      const fields=[c.iso,c.name,c.english,...(c.aliases||[]),...(extra[c.iso]||[])].map(normalize).filter(Boolean);
      const match=!q||fields.some(f=>tokens.every(t=>f.includes(t)));
      const rank=!q?3:fields.includes(q)?0:fields.some(f=>f.startsWith(q))?1:2;
      return {c,match,rank};
    }).filter(x=>x.match).sort((a,b)=>a.rank-b.rank||a.c.name.localeCompare(b.c.name,'en')).map(x=>x.c);
  }
  function regions(items,query){const tokens=normalize(query).split(/\s+/).filter(Boolean);return items.filter(f=>{const p=f.properties;const text=normalize([p.shapeName,p.shapeID,p.shapeGroup,p.name,p.iso,typeof friendlyName==='function'?friendlyName(p.iso):''].join(' '));return tokens.every(t=>text.includes(t));});}
  function regionName(feature){
    const p=feature.properties||{},name=p.shapeName||p.name||p.shapeID||'';
    // Source county layer uses geographic labels for these two administrative
    // units. Correct only the displayed county name; source names/IDs persist.
    if((p.sourceBoundaryID||'').startsWith('TWN-ADM1-')){
      if(name==='Matsu Islands')return 'Lienchiang County';
      if(name==='Kinmen')return 'Kinmen County';
    }
    // Preserve the source name, including pinyin suffixes such as shi/xian.
    // shapeName is a source label, not a verified official English translation.
    return name;
  }
  root.AtlasSearch=Object.freeze({normalize,countries,regions,regionName});
})(globalThis);
