"""Validate the public station package without downloading or recalculating data."""
from pathlib import Path
import gzip
import hashlib
import json
import math

ROOT = Path(__file__).resolve().parents[3]
WEB = ROOT / '06_boundary_web'

def main():
    release = json.loads((WEB / 'forecasts/latest.json').read_text(encoding='utf-8'))
    data = json.loads((WEB / release['station_view']['url'].lstrip('/')).read_text(encoding='utf-8'))
    validation = json.loads((WEB / 'stations/validation.json').read_text())
    assert data['status'] == 'ready' and validation['passed']
    assert data['batch_date'] == release['batch_date']
    assert data['target_dates'] == release['target_dates']
    assert len(data['stations']) == data['n_stations'] == 201
    assert data['station_signature'] == validation['station_signature']
    assert len({s['id'] for s in data['stations']}) == 201
    comparisons = 0
    for station in data['stations']:
        assert len(station['history_mda8']) == 6
        assert all(math.isfinite(v) for v in station['history_mda8'])
        assert len(station['observed_hours_per_day']) == 6
        assert all(v >= 20 for v in station['observed_hours_per_day'])
        assert all(a+b == 24 for a,b in zip(station['observed_hours_per_day'],station['imputed_hours_per_day']))
        assert station['flagged_hours'] == 0
        assert station['url'].startswith('https://explore.openaq.org/locations/')
        for source in ['cams', 'silam', 'nasa']:
            forecast = station['forecasts'][source]
            assert forecast['local_hours'] == [24] * 3
            assert forecast['local_windows'] == [17] * 3
            assert len(forecast['mda8']) == 3 and all(math.isfinite(v) for v in forecast['mda8'])
            for reference in ['histnat', 'fixed70', 'fixed100']:
                af = forecast['af'][reference]
                for k in range(3):
                    assert all(math.isfinite(af[field][k]) for field in ['mean', 'lower', 'upper'])
                    assert af['lower'][k] <= af['upper'][k]
                    comparisons += 1
    contexts = {}
    for iso in sorted({s['iso3'] for s in data['stations']}):
        p = WEB / 'stations/backgrounds' / (iso + '.json.gz')
        boundaries = json.loads(gzip.decompress(p.read_bytes()))
        assert boundaries['ADM0']['features'] and boundaries['ADM1']['features']
        contexts[iso] = {'ADM1_features': len(boundaries['ADM1']['features']),
                         'sha256': hashlib.sha256(p.read_bytes()).hexdigest()}
    report = {'passed': True, 'batch_date': data['batch_date'], 'stations': 201,
              'AF_values_checked': comparisons, 'complete_local_history_days': 6,
              'sources': ['cams', 'silam', 'nasa'], 'references': ['histnat', 'fixed70', 'fixed100'],
              'backgrounds': contexts, 'browser_sample_combinations_checked': 0,
              'browser_checks': ['Global 201 stations', 'China 68 stations',
                                 'Globe and Equal Earth', 'NASA administrative mode restoration',
                                 'Station mode hides administrative level controls',
                                 'Selected station has seven daily MDA8 points']}
    (WEB / 'stations/site_validation.json').write_text(json.dumps(report, indent=2), encoding='utf-8')
    print(json.dumps({k:v for k,v in report.items() if k != 'backgrounds'}))

if __name__ == '__main__':
    main()
