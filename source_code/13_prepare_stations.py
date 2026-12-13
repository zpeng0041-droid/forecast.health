"""Select fixed OpenAQ O3 stations: each local day >=20 clean hours, gaps <=1h.
Only isolated missing hours bracketed by real observations are interpolated.
Raw responses remain unchanged outside the public website.
"""
from pathlib import Path
import csv,gzip,hashlib,json,math,sqlite3,datetime as dt,collections,argparse
ROOT=Path(__file__).resolve().parents[3]
DATA=ROOT/'04_forecast/02_data/openaq'
p=argparse.ArgumentParser();p.add_argument('--batch-date',default='2026-12-12');batch=dt.date.fromisoformat(p.parse_args().batch_date)
OUT=ROOT/'04_forecast/03_results/station_AF'/str(batch);OUT.mkdir(parents=True,exist_ok=True)
with (DATA/'o3_sensors.csv').open(encoding='utf-8-sig') as f:meta={int(r['sensor_id']):r for r in csv.DictReader(f)}
locations={r['id']:r for r in json.loads(gzip.decompress((DATA/'locations_o3.json.gz').read_bytes()))}
con=sqlite3.connect((DATA/'o3_history.sqlite').as_uri()+'?mode=ro',uri=True)
valid={r[0] for r in con.execute("select sensor_id from sensor_status where status='downloaded'")}
days=[str(batch-dt.timedelta(days=d)) for d in range(5,-1,-1)]
series=collections.defaultdict(dict)
for key,body in con.execute("select key,body from pages where key like 'hours:%'"):
 sid=int(key.split(':')[1]);m=meta.get(sid,{})
 if sid not in valid or m.get('is_mobile')!='False' or m.get('is_monitor')!='True':continue
 if m.get('unit') not in ['ppm','ppb','µg/m³','ug/m3']:continue
 if not all(math.isfinite(float(m[k])) for k in ['latitude','longitude']):continue
 for r in json.loads(gzip.decompress(body)).get('results',[]):
  v=r.get('value');period=r.get('period') or {};a=period.get('datetimeFrom') or {};b=period.get('datetimeTo') or {}
  if not isinstance(v,(int,float)) or not math.isfinite(v) or v<0 or (r.get('flagInfo') or {}).get('hasFlags'):continue
  start=dt.datetime.fromisoformat(a['utc']);end=dt.datetime.fromisoformat(b['utc']);local=dt.datetime.fromisoformat(a['local'])
  if (end-start).total_seconds()!=3600 or local.minute or local.second:continue
  series[sid][start]={'value':v,'utc_from':a['utc'],'utc_to':b['utc'],'local_from':a['local'],'local_to':b['local'],'has_flags':False,'imputed':False}
def maxgap(mask):
 run=best=0
 for x in mask:run=run+1 if x else 0;best=max(best,run)
 return best
iso={'TH':'THA','HK':'CHN','TW':'CHN','VN':'VNM','IS':'ISL','ZA':'ZAF','KR':'KOR','AU':'AUS','CY':'CYP','HU':'HUN','US':'USA','CA':'CAN'}
stations=[];unsupported=[];total_filled=0
for sid,records in sorted(series.items()):
 byday={d:{int(r['local_from'][11:13]):r for r in records.values() if r['local_from'][:10]==d} for d in days}
 if not all(len(byday[d])>=20 and maxgap([h not in byday[d] for h in range(24)])<=1 for d in days):continue
 offsets={dt.datetime.fromisoformat(r['local_from']).utcoffset() for d in days for r in byday[d].values()}
 if len(offsets)!=1:unsupported.append({'sensor':sid,'reason':'changing UTC offset'});continue
 offset=offsets.pop();tz=dt.timezone(offset);rows=[];observed=[];filled=[];failed=False
 for d in days:
  observed.append(len(byday[d]));filled.append(24-len(byday[d]))
  for h in range(24):
   if h in byday[d]:rows.append(byday[d][h]);continue
   local=dt.datetime.fromisoformat(d).replace(hour=h,tzinfo=tz);start=local.astimezone(dt.timezone.utc)
   before=records.get(start-dt.timedelta(hours=1));after=records.get(start+dt.timedelta(hours=1))
   if before is None or after is None:failed=True;break
   rows.append({'value':(before['value']+after['value'])/2,'utc_from':start.isoformat(),'utc_to':(start+dt.timedelta(hours=1)).isoformat(),'local_from':local.isoformat(),'local_to':(local+dt.timedelta(hours=1)).isoformat(),'has_flags':False,'imputed':True,'interpolation':'mean of immediate observed neighbours'})
  if failed:break
 if failed:unsupported.append({'sensor':sid,'reason':'no bracketing observations at boundary'});continue
 m=meta[sid];total_filled+=sum(filled)
 stations.append({'id':'openaq-'+str(sid),'sensor_id':sid,'location_id':int(m['location_id']),'name':m['name'],'iso3':iso[m['country']],'source_country_code':m['country'],'timezone':m['timezone'],'offset_hours':offset.total_seconds()/3600,'latitude':float(m['latitude']),'longitude':float(m['longitude']),'provider':m['provider'],'original_unit':m['unit'],'url':f"https://explore.openaq.org/locations/{m['location_id']}",'licenses':locations[int(m['location_id'])].get('licenses'),'hourly':rows,'observed_hours_per_day':observed,'imputed_hours_per_day':filled})
if str(batch)=='2026-12-12':assert len(stations)==201,(len(stations),unsupported)
report={'batch_date':str(batch),'history_local_dates':days,'n_stations':len(stations),'timezone_policy':'OpenAQ local interval; UTC bounds preserved','selection':'each day >=20 unflagged observed hours; longest contiguous gap <=1 hour, including across midnight','imputation':'isolated missing hour = mean of immediate valid observed neighbours; no extrapolation or model filling','imputed_hours':total_filled,'unsupported':unsupported,'sqlite_sha256':hashlib.file_digest((DATA/'o3_history.sqlite').open('rb'),'sha256').hexdigest(),'stations':stations}
(OUT/'station_inputs.json').write_text(json.dumps(report,ensure_ascii=False),encoding='utf-8')
print(json.dumps({'stations':len(stations),'imputed_hours':total_filled,'countries':dict(collections.Counter(s['iso3'] for s in stations)),'unsupported':unsupported}))
