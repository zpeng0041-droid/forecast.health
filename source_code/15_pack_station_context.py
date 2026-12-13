"""将132站点所在六国的完整ADM0/ADM1打包供静态网页使用，不简化坐标。"""
from pathlib import Path
import gzip,json,hashlib
ROOT=Path(__file__).resolve().parents[3];WEB=ROOT/'06_boundary_web';DATA=ROOT/'04_forecast/02_data'
cat=json.loads((WEB/'gb-analysis/catalog.json').read_text(encoding='utf-8'))
import argparse
p=argparse.ArgumentParser();p.add_argument('--batch-date',default='2026-12-12');batch=p.parse_args().batch_date
stations=json.loads((WEB/'stations'/f'{batch}.json').read_text(encoding='utf-8'))
selected=sorted({s['iso3'] for s in stations['stations']});out=WEB/'stations/backgrounds';out.mkdir(parents=True,exist_ok=True)
def load(iso,level):
 meta=cat[iso][str(level)];p=DATA/meta['localPath'].lstrip('/')
 index=json.loads(p.read_text(encoding='utf-8'))
 if index['type']=='FeatureCollection':f=index['features']
 else:
  f=[]
  for part in index['parts']:
   text=''.join(gzip.decompress((DATA/chunk['url'].lstrip('/')).read_bytes()).decode('utf-8') for chunk in part['chunks'])
   f.extend(json.loads(text)['features'])
 for feature in f:
  feature['properties']['iso']=iso;feature['properties']['stationBackgroundLevel']=level
 return {'type':'FeatureCollection','features':f}
report={}
for iso in selected:
 data={'iso3':iso,'geometry_policy':'full_resolution_no_simplification','ADM0':load(iso,0),'ADM1':load(iso,1)}
 raw=gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0)
 p=out/(iso+'.json.gz');p.write_bytes(raw)
 report[iso]={'url':'/stations/backgrounds/'+p.name,'bytes':len(raw),'sha256':hashlib.sha256(raw).hexdigest(),'ADM0':len(data['ADM0']['features']),'ADM1':len(data['ADM1']['features'])}
 print(iso,len(raw),'bytes',report[iso]['ADM1'],'ADM1',flush=True)
(out/'index.json').write_text(json.dumps(report,indent=2),encoding='utf-8')