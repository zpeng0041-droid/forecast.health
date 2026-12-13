"""Vectorized counterpart of 17_update_references_and_series.R.
Uses its full-precision R export, same ERF draws and type-7 quantiles.
Compares against completed independent R payloads before publishing.
"""
from pathlib import Path
import os
os.environ['OPENBLAS_NUM_THREADS']='1'
os.environ['OMP_NUM_THREADS']='1'
import numpy as np
import json,hashlib,datetime as dt,argparse,shutil
ROOT=Path(__file__).resolve().parents[3];WEB=ROOT/'06_boundary_web'
p=argparse.ArgumentParser();p.add_argument('--batch-date',default='2026-12-12');batch=p.parse_args().batch_date
BASE=ROOT/'04_forecast/03_results/multi_source_mda8'/batch/'health_risk'
read=lambda p:json.loads(p.read_text(encoding='utf-8'))
inputs=read(BASE/'reference_inputs.json');release=read(WEB/'forecasts/latest.json');assert release['batch_date']==batch
D=np.array(inputs['draws']);C=np.array(inputs['C']);grid=np.array(inputs['x_grid']);GG=np.array(inputs['G_grid']);assert D.shape==(500,9) and C.shape==(7,3)
refs={'fixed70':70.,'fixed100':100.}
def G(x):
 x=np.clip(np.asarray(x,dtype=float),0,300)
 return np.stack([np.interp(x,grid,GG[:,v]) for v in range(3)],axis=-1)
def refZ(x):return np.outer(G(x),C.sum(axis=0)).reshape(9)
refeta={k:D@refZ(v) for k,v in refs.items()}
def clean(x):
 if isinstance(x,np.ndarray):return clean(x.tolist())
 if isinstance(x,list):return [clean(v) for v in x]
 if isinstance(x,float) and not np.isfinite(x):return None
 return x
def dump(obj,path):
 path.parent.mkdir(parents=True,exist_ok=True);path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8')
signature=hashlib.sha256((release['health_risk']['af_signature']+'|histnat,fixed70,fixed100|full_precision_same500_v3').encode()).hexdigest()
paths=[];r_comparisons=0;max_r_error=0.;direct_checks=0;max_direct_error=0.
for layer,item in inputs['layers'].items():
 ids=item['ids'] if isinstance(item['ids'],list) else [item['ids']];hist=np.array(item['history'],dtype=float);lookup={v:i for i,v in enumerate(ids)}
 for source in ['cams','silam','nasa']:
  dest=WEB/release['sources'][source]['base_url'].lstrip('/')/(layer+'.json');d=read(dest)
  ix=[lookup[r['id']] for r in d['regions']];h=hist[ix,:]
  future=np.array([[v if isinstance(v,(int,float)) else np.nan for v in r['values']] for r in d['regions']],dtype=float)
  x=np.column_stack([h,future]);n=len(x)
  out={k:{field:np.full((n,3),np.nan) for field in ['mean','lower','upper']} for k in refs}
  for lead in [1,2,3]:
   Z=sum(np.einsum('nv,u->nvu',G(x[:,5+lead-l]),C[l]).reshape(n,9) for l in range(7))
   eta=Z@D.T
   for ref,value in refs.items():
    diff=eta-refeta[ref];af=-100*np.expm1(-diff)
    out[ref]['mean'][:,lead-1]=np.mean(af,axis=1)
    q=np.quantile(af,[.025,.975],axis=1,method='linear');out[ref]['lower'][:,lead-1]=q[0];out[ref]['upper'][:,lead-1]=q[1]
    good=np.flatnonzero(np.isfinite(af).all(axis=1))
    if len(good):
     i=int(good[0])
     for si in [0,249,499]:
      W=D[si].reshape(3,3)@C.T
      exact=sum(np.sum((G(x[i,5+lead-l])-G(value))*W[:,l]) for l in range(7))
      error=abs(exact-diff[i,si]);assert error<1e-10
      direct_checks+=1;max_direct_error=max(max_direct_error,float(error))
  independent=BASE/'reference_payloads'/source/(layer+'.json')
  if independent.exists():
   old=read(independent)
   if len(old['regions'])==len(d['regions']):
    for ref in refs:
     for field in ['mean','lower','upper']:
      expected=np.array([[v if isinstance(v,(int,float)) else np.nan for v in r['af'][ref][field]] for r in old['regions']],dtype=float)
      actual=out[ref][field];assert np.array_equal(np.isfinite(expected),np.isfinite(actual))
      valid=np.isfinite(expected)
      if valid.any():
       error=float(np.max(np.abs(actual[valid]-expected[valid])));assert error<1e-6,(layer,source,ref,field,error)
       max_r_error=max(max_r_error,error);r_comparisons+=int(valid.sum())
  for i,r in enumerate(d['regions']):
   natural=r['af']['histnat'];r['af']={'histnat':natural,**{ref:{field:clean(a[i]) for field,a in fields.items()} for ref,fields in out.items()}}
   r['history_mda8']=clean(h[i])
  first=dt.date.fromisoformat(batch)-dt.timedelta(days=5)
  d['history_dates']=[str(first+dt.timedelta(days=i)) for i in range(6)];d['series_dates']=[str(first+dt.timedelta(days=i)) for i in range(9)];d['af_signature']=signature
  q=BASE/'reference_v3_payloads'/source/(layer+'.json');dump(d,q);paths.append((q,dest))
 if len(paths)%60==0 or layer=='world':print('REFERENCE_SERIES',len(paths),'payloads',layer,flush=True)
assert len(paths)==len(inputs['layers'])*3 and r_comparisons>0
for p,dest in paths:shutil.copyfile(p,dest)
release['health_risk'].update(reference_options=['histnat','fixed70','fixed100'],fixed_reference_ugm3=[70,100],af_signature=signature,series_available=True)
station=read(WEB/'stations'/f'{batch}.json')
release['station_view'].update(n_stations=201,station_signature=station['station_signature'],reference_options=['histnat','fixed70','fixed100'],history_source='OpenAQ observations with isolated-hour linear interpolation',imputed_hours=station['imputed_hours'],selection=station['selection'])
report={'passed':True,'batch_date':batch,'references':['histnat','fixed70','fixed100'],'n_simulations':500,'payloads':len(paths),'R_value_comparisons':r_comparisons,'maximum_AF_difference_from_R_percent':max_r_error,'independent_logRR_checks':direct_checks,'maximum_logRR_error':max_direct_error,'historical_series':True,'natural_results_unchanged':True}
folder=WEB/str(Path(release['sources']['cams']['base_url']).parent).lstrip('/')
dump(report,BASE/'reference_validation.json');dump(report,folder/'reference_validation.json');dump(release,folder/'release.json');dump(release,WEB/'forecasts/latest.json')
print(json.dumps(report),flush=True)
