#!/usr/bin/env python3
"""test:count-reality-check — the town count reality check runs on the site's data and finds
what it should. Asserts the scan, not one defect: towns were tested, the resident-worker file
covers all 64 counties, and a known-off town (Bayfield, whose count share 4.5% sits under
SDO households 2020-25 7.5% and LODES resident workers 12%) is flagged. Sabotage: setting
Bayfield's signals to its count share must clear the flag, and --compare must mark new flags."""
import importlib.util, json, os, sys, tempfile, copy

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
spec = importlib.util.spec_from_file_location('rc', os.path.join(ROOT, 'scripts/audit/count-reality-check.py'))
rc = importlib.util.module_from_spec(spec); spec.loader.exec_module(rc)

fails = []
def check(ok, msg):
    if not ok: fails.append(msg)

W = json.load(open(os.path.join(ROOT, 'data/hna/lehd/place-resident-workers.json')))
check(len(W['counties']) == 64, f"resident workers: {len(W['counties'])} counties, want 64")
check(all(len(k) == 5 and k.startswith('08') for k in W['counties']), 'county keys must be 5-digit FIPS strings')
check(len(W['places']) >= 400, f"resident workers: only {len(W['places'])} places")
last = str(max(W['meta']['years']))
check(all(v['workers'].get(last) is not None for v in W['counties'].values()), f'every county needs {last} workers')

res = rc.run()
s = res['summary']
check(s['towns_tested'] >= 100, f"only {s['towns_tested']} towns tested")
check(0 < s['towns_flagged'] < s['towns_tested'], f"flagged {s['towns_flagged']} of {s['towns_tested']}")
check(s['count_low'] + s['count_high'] == s['towns_flagged'], 'low + high must equal flagged')
check(len(res['counties']) == 64, f"county pace rows {len(res['counties'])}, want 64")
bay = next((t for t in res['towns'] if t['geoid'] == '0805265'), None)
check(bay is not None and bay['flag'] and bay['direction'] == 'count_low', f'Bayfield should be flagged low: {bay}')
for t in res['towns']:
    if t['flag']:
        check(abs(t['gap_homes']) >= rc.MIN_GAP_HOMES, f"{t['name']} flagged under the minimum gap")
md = rc.markdown(res)
check('Bayfield' in md or s['towns_flagged'] > 25, 'markdown should list flagged towns')

# sabotage: Bayfield's signals equal to its count share -> no flag
orig = rc.towns
def patched(inputs):
    inp = copy.deepcopy(inputs)
    own = inp['places']['0805265']['shares']['household']
    t = inp['sdo_towns']['0805265']['occupiedhousingunits']; c = inp['sdo_counties']['08067']['households']
    cy = dict(zip(c['years'], c['values']))
    t['2025'] = t['2020'] + own * (cy[2025] - cy[2020])
    lw = inp['workers']; ys = sorted(lw['meta']['years']); a, b = str(ys[0]), str(ys[-1])
    cw = lw['counties']['08067']['workers']
    lw['places']['0805265']['workers'][b] = lw['places']['0805265']['workers'][a] + own * (cw[b] - cw[a])
    return orig(inp)
rc.towns = patched
r2 = rc.run(); rc.towns = orig
b2 = next(t for t in r2['towns'] if t['geoid'] == '0805265')
check(b2['signals'] != bay['signals'], 'sabotage did not change Bayfield signals')
check(not b2['flag'], f'Bayfield should clear when signals match its share: {b2}')

# --compare: an empty previous run makes every flag new
r3 = rc.run(); rc.compare(r3, {'towns': []})
check(r3['summary']['new'] == r3['summary']['towns_flagged'], 'every flag is new against an empty run')

if fails:
    print('FAIL count-reality-check:'); [print('  -', f) for f in fails]; sys.exit(1)
print(f"PASS count-reality-check: {s['towns_flagged']} of {s['towns_tested']} towns flagged; Bayfield flagged, clears under sabotage")
