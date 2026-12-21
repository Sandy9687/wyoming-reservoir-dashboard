"""
Build daily storage normals for Wyoming reservoirs from the Bureau of Reclamation RISE API.

For every Lake/Reservoir location in Wyoming that has a daily storage series, this script
downloads the full record, then computes for each day of the year the 10th, 25th, 50th, 75th
and 90th percentiles of storage over the 1991 to 2020 normal period. The dashboard compares
today's live storage (fetched in the browser) with these normals.

Run:  python build_normals.py      -> writes data/reservoir_normals.json
"""
from pathlib import Path
import json
import time

import numpy as np
import pandas as pd
import requests

HERE = Path(__file__).resolve().parent
OUT = HERE / 'data'
OUT.mkdir(exist_ok=True)
RISE = 'https://data.usbr.gov'
HEAD = {'Accept': 'application/vnd.api+json'}
NORMAL_START, NORMAL_END = 1991, 2020
MIN_YEARS = 20                       # a day needs at least this many years of data in the normal period
PCTS = [10, 25, 50, 75, 90]


def river_basin(a):
    """RISE's unified region is an administrative area, not a river basin (it files Jackson Lake,
    on the Snake River, under 'Upper Colorado Basin'). The older Reclamation region tells the
    river systems apart: Great Plains = Missouri, Upper Colorado = Green/Colorado,
    Pacific Northwest = Snake/Columbia."""
    old = (a.get('locationRegionNames') or [''])[0]
    return {'Great Plains': 'Missouri River basin',
            'Missouri Basin': 'Missouri River basin',
            'Upper Colorado': 'Green River (Colorado River basin)',
            'Pacific Northwest': 'Snake River (Columbia River basin)'}.get(old, old or None)


def get(path, params=None, tries=5):
    for i in range(tries):
        try:
            r = requests.get(RISE + path, params=params, headers=HEAD, timeout=300)
            r.raise_for_status()
            return r.json()
        except requests.RequestException as e:
            if i == tries - 1:
                raise
            print('   retrying after error:', e)
            time.sleep(5 * (i + 1))


def wyoming_reservoirs():
    js = get('/rise/api/location', {'stateId': 'WY', 'itemsPerPage': 500})
    return [d for d in js['data'] if d['attributes']['locationTypeName'] == 'Lake/Reservoir']


def storage_item(loc):
    """Find the catalog item for daily storage in acre-feet at this location, if there is one."""
    for rec in loc.get('relationships', {}).get('catalogRecords', {}).get('data', []):
        r = get(rec['id'])['data']
        for it in r.get('relationships', {}).get('catalogItems', {}).get('data', []):
            a = get(it['id'])['data']['attributes']
            if a.get('parameterTimestep') == 'daily' and 'Storage' in (a.get('itemTitle') or '') and a.get('parameterUnit') == 'af':
                return int(it['id'].rsplit('/', 1)[1]), a
    return None, None


def full_series(item_id):
    rows, page = [], 1
    while True:
        js = get('/rise/api/result', {'itemId': item_id, 'itemsPerPage': 10000, 'page': page, 'order[dateTime]': 'ASC'})
        rows += [(d['attributes']['dateTime'], d['attributes']['result']) for d in js['data']]
        total = js['meta']['totalItems']
        if len(rows) >= total or not js['data']:
            break
        page += 1
    s = pd.Series({pd.Timestamp(t).tz_convert('America/Denver').date(): v for t, v in rows}, dtype=float)
    s.index = pd.to_datetime(s.index)
    return s.sort_index()


def normals(s):
    p = s[(s.index.year >= NORMAL_START) & (s.index.year <= NORMAL_END)].dropna()
    p = p[p >= 0]
    md = p.index.strftime('%m-%d').str.replace('02-29', '02-28')
    out = {}
    for day, vals in p.groupby(md):
        if len(vals) >= MIN_YEARS:
            out[day] = [round(float(v)) for v in np.percentile(vals.values, PCTS)]
    return out


def main():
    locs = wyoming_reservoirs()
    print(f'{len(locs)} Lake/Reservoir locations in Wyoming on RISE')
    result = []
    for loc in sorted(locs, key=lambda l: l['attributes']['locationName']):
        a = loc['attributes']
        name = a['locationName'].strip()
        if 'Dike' in name:          # dikes are parts of a larger reservoir (South Fork Dike is Buffalo Bill); avoid double counting
            print(f'  -  {name}: skipped, part of another reservoir')
            continue
        item_id, item = storage_item(loc)
        if not item_id:
            print(f'  -  {name}: no daily storage series')
            continue
        s = full_series(item_id)
        n = normals(s)
        lon, lat = a['locationCoordinates']['coordinates'][:2]
        rec = {
            'name': name, 'location_id': a['_id'], 'storage_item_id': item_id,
            'lat': lat, 'lon': lon, 'basin': river_basin(a),
            'tags': [t['tag'] for t in a.get('locationTags') or []],
            'record_start': s.index.min().strftime('%Y-%m-%d'), 'record_end': s.index.max().strftime('%Y-%m-%d'),
            'record_max_af': round(float(s.max())), 'record_max_date': s.idxmax().strftime('%Y-%m-%d'),
            'record_min_af': round(float(s.min())), 'record_min_date': s.idxmin().strftime('%Y-%m-%d'),
            'normal_days': len(n), 'normals': n,
        }
        result.append(rec)
        print(f'  ok {name}: item {item_id}, {len(s):,} days {rec["record_start"]} to {rec["record_end"]}, '
              f'{len(n)} days with normals')
    meta = {'source': 'U.S. Bureau of Reclamation RISE API, daily Lake/Reservoir Storage (acre-feet)',
            'normal_period': f'{NORMAL_START}-{NORMAL_END}', 'percentiles': PCTS, 'min_years_per_day': MIN_YEARS,
            'built_utc': time.strftime('%Y-%m-%dT%H:%MZ', time.gmtime()), 'reservoirs': result}
    (OUT / 'reservoir_normals.json').write_text(json.dumps(meta, separators=(',', ':')))
    print(f'wrote {len(result)} reservoirs to data/reservoir_normals.json')


if __name__ == '__main__':
    main()
