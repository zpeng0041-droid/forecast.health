"""下载固定批次AF所需NASA分析历史，仅取O3所在AQC小时产品；不改变网站发布指针。"""
import argparse
import concurrent.futures
import datetime as dt
import importlib.util
import json
import os
from pathlib import Path
import re
from urllib.parse import unquote
import requests

CODE=Path(__file__).resolve().parent
ROOT=CODE.parents[2]
spec=importlib.util.spec_from_file_location('atlas_sources',CODE/'01_download_sources.py')
source=importlib.util.module_from_spec(spec);spec.loader.exec_module(source)
p=argparse.ArgumentParser();p.add_argument('--batch-date',required=True)
a=p.parse_args();batch=dt.date.fromisoformat(a.batch_date)
# 三个目标日的lag0—6，需要批次日前5天至批次日的六个历史当地日。
first=batch-dt.timedelta(days=5);last=batch
utc_from=dt.datetime.combine(first,dt.time())-dt.timedelta(hours=14)
utc_to=dt.datetime.combine(last+dt.timedelta(days=1),dt.time())+dt.timedelta(hours=12)
# 固定在该NASA批次的09 UTC切点，避免后来的分析更新混进本次预报评估。
cutoff=dt.datetime.combine(batch,dt.time(9))
os.environ['HTTP_PROXY']='http://127.0.0.1:7897'
os.environ['HTTPS_PROXY']='http://127.0.0.1:7897'
entries=[];directory_status=[]
for n in range((cutoff.date()-utc_from.date()).days+1):
 day=utc_from.date()+dt.timedelta(days=n)
 url=f'https://portal.nccs.nasa.gov/datashare/gmao/geos-cf/v2/ana/Y{day.year}/M{day.month:02}/D{day.day:02}/'
 r=requests.get(url,timeout=(15,60));r.raise_for_status()
 names=sorted(set(re.findall(r'href="([^"/]*aqc_tavg_1hr[^"/]*\.nc4)"',r.text)))
 directory_status.append({'date':str(day),'aqc_files':len(names)})
 for encoded in names:
  name=unquote(encoded);match=re.findall(r'(\d{8})_(\d{4})z',name)
  if not match:raise RuntimeError('Unrecognized NASA analysis filename')
  mid=dt.datetime.strptime(''.join(match[-1]),'%Y%m%d%H%M')
  start=mid-dt.timedelta(minutes=30);end=mid+dt.timedelta(minutes=30)
  if start<utc_from or end>cutoff:continue
  entries.append({'url':url+encoded,'name':name,'midpoint_utc':mid.isoformat()+'Z',
                  'utc_from':start.isoformat()+'Z','utc_to':end.isoformat()+'Z',
                  'path':str(Path('04_forecast/02_data/geos_cf_analysis')/str(day)/name).replace('\\','/')})
entries.sort(key=lambda e:e['utc_from'])
assert len({e['utc_from'] for e in entries})==len(entries)
expected=int((cutoff-utc_from).total_seconds()/3600)
if len(entries)!=expected:raise RuntimeError(f'Analysis hourly coverage incomplete: {len(entries)} vs {expected}')
print('NASA_ANALYSIS_FILES',len(entries),'from',entries[0]['utc_from'],'to',entries[-1]['utc_to'],flush=True)
def one(e):
 path=source.download(e['url'],ROOT/e['path'])
 return {**e,'bytes':path.stat().st_size,'sha256':source.sha(path)}
files=[]
with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
 for n,e in enumerate(pool.map(one,entries),1):
  files.append(e)
  if n%12==0 or n==len(entries):print('NASA_ANALYSIS_DOWNLOADED',n,'/',len(entries),flush=True)
manifest={'status':'downloaded','batch_date':a.batch_date,'history_local_dates':[str(first+dt.timedelta(days=i)) for i in range(6)],
          'analysis_cutoff_utc':cutoff.isoformat()+'Z','global_required_utc_from':utc_from.isoformat()+'Z',
          'global_required_utc_to':utc_to.isoformat()+'Z','analysis_hours':len(files),
          'forecast_backfill_hours':int((utc_to-cutoff).total_seconds()/3600),
          'forecast_backfill_batch_date':a.batch_date,'forecast_backfill_source':'NASA GEOS-CF v2 09 UTC',
          'directories':directory_status,'files':files}
output=ROOT/'04_forecast/02_data/multi_source_manifests'/a.batch_date/'nasa_analysis.json'
source.write_json(output,manifest)
print('NASA_ANALYSIS_READY',a.batch_date,flush=True)