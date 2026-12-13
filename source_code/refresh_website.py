"""就地刷新06_boundary_web，不再创建上传包或版本文件夹。

科学运行库、下载凭证、完整分析边界留在04_forecast；网站只保留可公开的代码、
文档和区域结果。已有网页直接在06目录修改；本脚本不清空网站或Git仓库。
"""
from pathlib import Path
import hashlib
import json
import shutil

CODE = Path(__file__).resolve().parent
ROOT = CODE.parents[2]
WEB = ROOT / '06_boundary_web'
DATA = ROOT / '04_forecast/02_data'

def main():
    if not (WEB / 'index.html').is_file():
        raise RuntimeError('The existing website root is missing; no folder will be generated')
    for file in CODE.iterdir():
        if file.is_file() and file.suffix in ('.py', '.R', '.ps1', '.mjs') and 'openaq' not in file.name:
            shutil.copy2(file, WEB / 'source_code' / file.name)
    shutil.copytree(CODE / 'templates', WEB / 'source_code/templates', dirs_exist_ok=True)
    shutil.copytree(CODE / 'docs', WEB / 'documentation', dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns('cleanup_*.json'))
    # Remote descriptors are generated from the frozen full-resolution cache.
    # Special project geometries retain full gzip chunks in the website.
    catalog = json.loads((WEB / 'gb-analysis/catalog.json').read_text())
    remote = local = 0
    for iso, levels in catalog.items():
        for level, meta in levels.items():
            relative = meta['localPath'].lstrip('/')
            source = DATA / relative
            index = json.loads(source.read_text())
            destination = WEB / relative
            if index.get('source_description') == 'Pinned original gbOpen full-resolution geometry':
                url = index['source_url'].replace('https://github.com/', 'https://media.githubusercontent.com/media/').replace('/raw/', '/')
                descriptor = {'type': 'AtlasRemoteBoundary', 'url': url,
                              'source_sha256': index['source_sha256'], 'feature_count': index['feature_count'],
                              'iso': iso, 'admin_level': int(level)}
                destination.write_text(json.dumps(descriptor), encoding='utf-8')
                remote += 1
            else:
                shutil.copy2(source, destination)
                for part in index.get('parts', []):
                    for chunk in part['chunks']:
                        relative_chunk = chunk['url'].lstrip('/')
                        shutil.copy2(DATA / relative_chunk, WEB / relative_chunk)
                local += 1
    secrets = []
    private = CODE / '.dev.vars'
    if private.exists():
        for line in private.read_text(encoding='utf-8-sig').splitlines():
            if '=' in line and not line.lstrip().startswith('#'):
                name, value = line.split('=', 1)
                value = value.strip().strip('\"\'')
                if any(word in name.upper() for word in ('KEY', 'TOKEN', 'SECRET', 'PASSWORD')) and len(value) >= 12:
                    secrets.append(value.encode())
    files = [p for p in WEB.rglob('*') if p.is_file() and '.git' not in p.relative_to(WEB).parts
             and p.name not in ('file_sha256.json', 'package_manifest.json')]
    hashes = {}
    for file in files:
        if file.name in ('.dev.vars', '.env') or file.suffix in ('.pem', '.key', '.grib', '.nc', '.nc4', '.dll', '.rds', '.RData'):
            raise RuntimeError('A private, raw or runtime file is inside the upload root')
        if file.suffix in ('.html', '.js', '.css', '.json', '.md', '.py', '.R', '.ps1', '.yml', '.txt'):
            content = file.read_bytes()
            if any(secret in content for secret in secrets):
                raise RuntimeError('Credential detected in website; do not upload')
        with file.open('rb') as stream:
            hashes[file.relative_to(WEB).as_posix()] = hashlib.file_digest(stream, 'sha256').hexdigest()
    release = json.loads((WEB / 'forecasts/latest.json').read_text())
    size = sum(file.stat().st_size for file in files)
    largest = max(file.stat().st_size for file in files)
    if largest >= 95_000_000 or size >= 950_000_000:
        raise RuntimeError('Website exceeds conservative static hosting limits')
    (WEB / 'file_sha256.json').write_text(json.dumps(hashes, indent=2), encoding='utf-8')
    report = {'batch_date': release['batch_date'], 'bytes': size, 'files': len(files),
              'largest_file_bytes': largest, 'upload_root': '06_boundary_web',
              'remote_pinned_full_layers': remote, 'local_full_layers': local,
              'credential_scan_passed': True, 'contains_credentials': False,
              'global_levels': [0], 'country_levels': [0, 1, 2], 'online_updated': False,
              'station_view_status': release.get('station_view', {}).get('status'),
              'station_count': release.get('station_view', {}).get('n_stations'),
              'historical_source_options': ['nasa', 'station'],
              'health_risk_status': release.get('health_risk_status'),
              'AF_references': release.get('health_risk', {}).get('reference_options', []),
              'AF_simulations': release.get('health_risk', {}).get('n_simulations'),
              'historical_days_include_forecast': release.get('health_risk', {}).get('historical_days_include_forecast', False)}
    (WEB / 'package_manifest.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps(report))

if __name__ == '__main__':
    main()
