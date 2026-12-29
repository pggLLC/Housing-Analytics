#!/usr/bin/env python3
"""test:count-reality-check — the town count reality check runs on the site's data and its rules
behave. Non-vacuity sits on the scan (towns tested, 64 counties), never on a particular town
staying off. Flag behaviour is tested on synthetic inputs, both ways: a town whose signals match
its share is not flagged, and the same town with two signals well above it is. Also: a missing
permit year is left out rather than read as 0, unfunded applications and MIHTC never count as
rentals at or below 60% AMI, and --compare marks new flags."""
import importlib.util, json, os, sys, copy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('rc', os.path.join(ROOT, 'scripts/audit/count-reality-check.py'))
rc = importlib.util.module_from_spec(spec); spec.loader.exec_module(rc)

YEARS_P = list(range(2016, 2026))
fails = []
def check(ok, msg):
    if not ok: fails.append(msg)

# --- the real scan
with open(os.path.join(ROOT, 'data/hna/lehd/place-resident-workers.json'), encoding='utf-8') as fh:
    W = json.load(fh)
check(len(W['counties']) == 64, f"resident workers: {len(W['counties'])} counties, want 64")
check(all(len(k) == 5 and k.startswith('08') for k in W['counties']), 'county keys must be 5-digit FIPS strings')
check(len(W['places']) >= 400, f"resident workers: only {len(W['places'])} places")
last = str(max(W['meta']['years']))
check(all(v['workers'].get(last) is not None for v in W['counties'].values()), f'every county needs {last} workers')
for y in W['meta'].get('years_missing') or []:
    check(all(v['workers'].get(str(y), 0) is None for v in W['places'].values()), f'missing year {y} must be null for every place')

res = rc.run(); s = res['summary']
check(s['towns_tested'] >= 100, f"only {s['towns_tested']} towns tested")
check(s['count_low'] + s['count_high'] == s['towns_flagged'], 'low + high must equal flagged')
check(len(res['counties']) == 64, f"county pace rows {len(res['counties'])}, want 64")
check(all(abs(t['gap_homes']) >= rc.MIN_GAP_HOMES for t in res['towns'] if t['flag']), 'a flag under the minimum gap')
check(len(res['funded']) > 0, 'funded-homes scan found no projects')
check(s['permit_months_missing'] >= s['permit_months_missing_tested_towns'], 'permit gaps must cover untested places too')
gp = rc.permit_gaps({'permits': {'years': YEARS_P, 'places': {'0800002': {'name': 'Small', 'months_reported': [12] * 3 + [None] + [12] * 3 + [6, 12, 12]}}}})
check(gp == [{'geoid': '0800002', 'name': 'Small', 'county': None, 'years_missing': [2019, 2023]}], f'permit gaps scan: {gp}')

# --- synthetic town: county grows 1,000 homes 2026-36, town share 10%
YEARS = list(range(2016, 2026))
def synth(hh_town, permits_town, workers_town, months=None):
    return {
        'places': {'0800001': {'name': 'Testtown', 'containing_county': '08999', 'cross_county': False, 'too_small': False,
                               'years': [2026, 2036], 'incremental_tenure_adjusted': [0, 100], 'shares': {'household': 0.10}}},
        'sdo_towns': {'0800001': {'occupiedhousingunits': {'2020': 1000, '2025': 1000 + hh_town}}},
        'sdo_counties': {'08999': {'name': 'Test', 'households': {'years': [2020, 2025], 'values': [10000, 11000]}}},
        'permits': {'years': YEARS, 'places': {'0800001': {'units_total': permits_town, 'months_reported': months or [12] * 10}},
                    'counties': {'08999': {'units_total': [100] * 10}}},
        'workers': {'meta': {'years': [2010, 2024]}, 'places': {'0800001': {'workers': {'2010': 500, '2024': 500 + workers_town}}},
                    'counties': {'08999': {'workers': {'2010': 5000, '2024': 7000}}}},
    }
ok_town, _ = rc.towns(synth(100, [10] * 10, 200))          # every signal 10% = the count's share
check(len(ok_town) == 1 and not ok_town[0]['flag'], f'matching signals must not flag: {ok_town}')
hot, _ = rc.towns(synth(300, [30] * 10, 600))              # every signal 30%: gap +200 homes
check(len(hot) == 1 and hot[0]['flag'] and hot[0]['gap_homes'] == 200 and hot[0]['direction'] == 'count_low', f'30% signals must flag +200: {hot}')
one, _ = rc.towns(synth(300, [10] * 10, 200))              # only one signal high: no agreement
check(len(one) == 1 and not one[0]['flag'], f'one high signal alone must not flag: {one}')

# the count's share is shares.blended when the projections carry it (HA #3517): a town whose growth part is 20% of
# the county by the blend, with every signal at 20%, matches; read by its 10% household share it would look 2x low
bl = synth(200, [20] * 10, 400)
bl['places']['0800001']['shares'] = {'household': 0.10, 'blended': 0.20}
bl['places']['0800001']['incremental_tenure_adjusted'] = [0, 200]
b, _ = rc.towns(bl)
check(b and b[0]['count_share'] == 0.20 and not b[0]['flag'] and abs(b[0]['gap_homes']) <= 1, f'blended share must be the count share: {b}')

# missing permit years are left out, not read as 0
gap_permits = [10] * 6 + [None] * 4
m, _ = rc.towns(synth(100, gap_permits, 200, months=[12] * 6 + [0] * 4))
check(m and m[0]['signals']['permits_16_25'] == 0.10, f'missing years must drop from both sides: {m and m[0]["signals"]}')
check(m and m[0]['permit_years_used'] == YEARS[:6], 'permit_years_used should name the six full years')
few, _ = rc.towns(synth(100, [10] * 3 + [None] * 7, 200, months=[12] * 3 + [0] * 7))
check(few and few[0]['signals']['permits_16_25'] is None, 'under five full years gives no permit signal')

# income bands: awarded events only; MIHTC is not <=60%
ev = lambda *pairs: {'events': [{'program': p, 'stage': st} for p, st in pairs]}
check(rc.band(ev(('Prop 123 Land Banking', 'land_funded'), ('Housing tax credit 9% application', 'not_funded'))) == 'land_only', 'unfunded application must not set the band')
check(rc.band(ev(('Housing tax credit property list (MIHTC)', 'funded'))) == 'rent_mihtc', 'MIHTC is middle income')
check(rc.band(ev(('Prop 123 Equity', 'funded'), ('Housing tax credit MIHTC application', 'not_funded'))) == 'rent_avg90', 'equity award stands')
check(rc.band(ev(('LIHTC 9% + state', 'funded'))) == 'rent_le60', 'LIHTC is <=60%')
check(rc.band(ev(('Housing tax credit property list (4% Tax Exempt)', 'funded'))) == 'rent_le60', 'tax credit list is <=60%')

# --compare: an empty previous run makes every flag new
r3 = copy.deepcopy(res); rc.compare(r3, {'towns': []})
check(r3['summary']['new'] == r3['summary']['towns_flagged'], 'every flag is new against an empty run')

if fails:
    print('FAIL count-reality-check:'); [print('  -', f) for f in fails]; sys.exit(1)
print(f"PASS count-reality-check: {s['towns_flagged']} of {s['towns_tested']} towns flagged on the live data; synthetic flag rules hold both ways")
