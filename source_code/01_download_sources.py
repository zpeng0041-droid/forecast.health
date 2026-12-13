"""下载同一日期批次；已有文件复用，ADS任务ID持久化，密钥不写入日志。

原始大文件保存在04_forecast/02_data，网页只读取处理后的区域结果。
用法：python scripts/01_download_sources.py --date 2026-12-11
"""
import argparse
import concurrent.futures
import datetime as dt
import hashlib
import ctypes
import json
import os
import re
import time
from pathlib import Path
from urllib.parse import unquote, urlparse
import requests

CODE = Path(__file__).resolve().parent
ROOT = Path(__file__).resolve().parents[3]
WEB = ROOT / '06_boundary_web'
RAW = ROOT / '04_forecast/02_data'
API = 'https://ads.atmosphere.copernicus.eu/api/retrieve/v1'

def write_json(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(path.suffix + '.part')
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding='utf-8')
    tmp.replace(path)

def sha(path):
    with path.open('rb') as f:
        return hashlib.file_digest(f, 'sha256').hexdigest()

def check_cams_headers(path, date):
    """独立核查真实GRIB头，不只凭文件名推断日期、层和时效顺序。"""
    if os.name != 'nt':
        raise RuntimeError('Configure an ecCodes header reader for this platform; current runtime is Windows')
    native = CODE / 'lib/native'
    dll_folder = os.add_dll_directory(str(native))
    loaded = [ctypes.CDLL(str(native / (name + '.dll'))) for name in
              ['z', 'aec', 'openjp2', 'eccodes_memfs', 'libpng16', 'eccodes']]
    lib = loaded[-1]
    lib.codes_handle_new_from_message_copy.argtypes = [ctypes.c_void_p, ctypes.c_void_p, ctypes.c_size_t]
    lib.codes_handle_new_from_message_copy.restype = ctypes.c_void_p
    lib.codes_get_long.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.POINTER(ctypes.c_long)]
    lib.codes_handle_delete.argtypes = [ctypes.c_void_p]
    rows = []
    with path.open('rb') as f:
        while True:
            head = f.read(16)
            if not head:
                break
            if len(head) != 16 or head[:4] != b'GRIB' or head[7] != 2:
                raise RuntimeError('Unexpected GRIB format')
            length = int.from_bytes(head[8:16], 'big')
            message = head + f.read(length - 16)
            if len(message) != length or message[-4:] != b'7777':
                raise RuntimeError('Incomplete GRIB message')
            buffer = ctypes.create_string_buffer(message)
            handle = lib.codes_handle_new_from_message_copy(None, buffer, len(message))
            if not handle:
                raise RuntimeError('Invalid GRIB message')
            try:
                row = {}
                for key in ['dataDate', 'dataTime', 'forecastTime', 'level', 'Ni', 'Nj', 'paramId']:
                    value = ctypes.c_long()
                    if lib.codes_get_long(handle, key.encode(), ctypes.byref(value)) != 0:
                        raise RuntimeError('Missing GRIB header: ' + key)
                    row[key] = value.value
                rows.append(row)
            finally:
                lib.codes_handle_delete(handle)
    expected = int(date.replace('-', ''))
    if len(rows) != 41 or [r['forecastTime'] for r in rows] != list(range(0, 121, 3)):
        raise RuntimeError('CAMS forecast times do not match 0:120 by 3')
    if not all(r['dataDate'] == expected and r['dataTime'] == 0 and r['level'] == 137 and
               r['Ni'] == 900 and r['Nj'] == 361 and r['paramId'] == 210203 for r in rows):
        raise RuntimeError('CAMS date, initialization, level, parameter or grid does not match')
    dll_folder.close()
    return {'passed': True, 'messages': len(rows), 'first': rows[0], 'last': rows[-1]}

def download(url, dest, magic=b'\x89HDF', expected=None):
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.exists() and dest.stat().st_size > 1000:
        with dest.open('rb') as f:
            if f.read(len(magic)) == magic:
                return dest
    tmp = dest.with_suffix(dest.suffix + '.part')
    for attempt in range(4):
        try:
            with requests.get(url, stream=True, timeout=(30, 180)) as r:
                r.raise_for_status()
                size = int(r.headers.get('Content-Length', 0))
                with tmp.open('wb') as f:
                    for block in r.iter_content(1024 * 1024):
                        f.write(block)
            if (size and tmp.stat().st_size != size) or (expected and tmp.stat().st_size != expected):
                raise ValueError('download length mismatch')
            with tmp.open('rb') as f:
                if f.read(len(magic)) != magic:
                    raise ValueError('unexpected file format')
            tmp.replace(dest)
            return dest
        except Exception:
            if attempt == 3:
                raise RuntimeError('Download failed: ' + dest.name) from None
            time.sleep(3 * (attempt + 1))

def cams(date):
    folder = RAW / 'cams_live'
    dest = folder / f'CAMS_O3_{date}_ML137_000-120.grib'
    if dest.exists() and dest.stat().st_size > 1_000_000:
        return [dest]
    state_path = folder / f'{date}.state.json'
    state = json.loads(state_path.read_text()) if state_path.exists() else {'date': date}
    key = os.environ.get('ADS_API_KEY')
    if not key:
        match = re.search(r'^ADS_API_KEY\s*=\s*(.+?)\s*$', (CODE / '.dev.vars').read_text(encoding='utf-8-sig'), re.M)
        if not match:
            raise RuntimeError('ADS_API_KEY missing')
        key = match.group(1).strip().strip('\"\'')
    session = requests.Session()
    session.headers['PRIVATE-TOKEN'] = key
    def ads(path, body=None):
        r = session.post(API + path, json=body, timeout=90) if body else session.get(API + path, timeout=90)
        if not r.ok:
            raise RuntimeError('ADS HTTP ' + str(r.status_code))
        return r.json()
    if state.get('status') == 'submitting' and not state.get('job_id'):
        raise RuntimeError('ADS submission uncertain; inspect existing job before retrying')
    if not state.get('job_id'):
        state['status'] = 'submitting'
        write_json(state_path, state)
        request = {'model_level': ['137'], 'date': [f'{date}/{date}'], 'time': ['00:00'],
                   'leadtime_hour': [str(i) for i in range(0, 121, 3)], 'type': ['forecast'],
                   'data_format': 'grib', 'variable': ['ozone'], 'area': [84, -180, -60, 180]}
        j = ads('/processes/cams-global-atmospheric-composition-forecasts/execution', {'inputs': request})
        state.update(job_id=j['jobID'], status='queued')
        write_json(state_path, state)
    for _ in range(240):
        j = ads('/jobs/' + state['job_id'])
        state['status'] = j['status']
        write_json(state_path, state)
        print('CAMS', date, state['status'], flush=True)
        if state['status'] == 'successful':
            break
        if state['status'] in ('failed', 'rejected', 'dismissed', 'deleted'):
            raise RuntimeError('ADS job ' + state['status'])
        time.sleep(20)
    else:
        raise RuntimeError('ADS pending; job ID retained for next invocation')
    asset = ads('/jobs/' + state['job_id'] + '/results')['asset']['value']
    url = asset['href']
    host = urlparse(url).hostname or ''
    if not url.startswith('https://') or not any(host == d or host.endswith('.' + d) for d in ('ecmwf.int', 'copernicus.eu')):
        raise RuntimeError('Unexpected ADS download host')
    download(url, dest, b'GRIB', asset.get('file:size'))
    state['status'] = 'downloaded'
    write_json(state_path, state)
    return [dest]

def silam(date):
    stamp = date.replace('-', '')
    folder = RAW / 'silam_live' / date
    files = []
    for day in range(5):
        name = f'silam_glob_v6_1_{stamp}_O3_d{day}.nc'
        url = 'https://fmi-opendata-silam-surface-netcdf.s3.eu-west-1.amazonaws.com/global/' + stamp + '/' + name
        files.append(download(url, folder / name))
        print('SILAM', date, f'd{day}', 'ready', flush=True)
    return files

def nasa(date):
    d = dt.date.fromisoformat(date)
    url = f'https://portal.nccs.nasa.gov/datashare/gmao/geos-cf/v2/fcst/Y{d.year}/M{d.month:02}/D{d.day:02}/'
    r = requests.get(url, timeout=60)
    r.raise_for_status()
    names = sorted(set(re.findall(r'href="([^"/]*aqc_tavg_1hr[^"/]*)"', r.text)))
    if len(names) != 120:
        raise RuntimeError(f'NASA {date}: expected 120 hourly files, found {len(names)}')
    folder = RAW / 'geos_cf_live' / date
    def one(name):
        return download(url + name, folder / unquote(name))
    with concurrent.futures.ThreadPoolExecutor(max_workers=3) as pool:
        files = list(pool.map(one, names))
    print('NASA', date, '120 hourly files ready', flush=True)
    return files

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--date', required=True)
    parser.add_argument('--source', choices=['all', 'cams', 'silam', 'nasa'], default='all')
    args = parser.parse_args()
    dt.date.fromisoformat(args.date)
    jobs = {'cams': cams, 'silam': silam, 'nasa': nasa}
    if args.source != 'all':
        jobs = {args.source: jobs[args.source]}
    results = {}
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(jobs)) as pool:
        pending = {pool.submit(fn, args.date): name for name, fn in jobs.items()}
        for future in concurrent.futures.as_completed(pending):
            name = pending[future]
            files = future.result()
            result = {'source': name, 'batch_date': args.date, 'status': 'downloaded',
                      'files': [{'path': str(p.relative_to(ROOT)).replace('\\', '/'), 'bytes': p.stat().st_size, 'sha256': sha(p)} for p in files]}
            if name == 'cams':
                result['grib_headers'] = check_cams_headers(files[0], args.date)
            write_json(RAW / 'multi_source_manifests' / args.date / (name + '.json'), result)
            results[name] = result
    print('DOWNLOADS_COMPLETE', args.date, ','.join(results), flush=True)
