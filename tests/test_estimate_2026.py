"""The 2026 estimate layer: shape, ranges and that it never overwrites a sourced figure."""
import json
import os
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
EST = os.path.join(ROOT, 'data', 'hna', 'estimate-2026.json')
EST_TRACTS = os.path.join(ROOT, 'data', 'hna', 'estimate-2026-tracts.json')
PLACE_CHAS = os.path.join(ROOT, 'data', 'hna', 'place-chas.json')


def load(p):
    with open(p, encoding='utf-8') as fh:
        return json.load(fh)


def records():
    d = load(EST)
    yield from d['counties'].items()
    yield from d['places'].items()


def test_meta_labels_it_an_estimate_with_inputs_and_limits():
    m = load(EST)['meta']
    assert m['label'] == '2026 estimate'
    assert m['target_year'] == 2026
    for key in ('households_towns', 'households_counties', 'renter_share', 'income_tiers_and_burden'):
        assert m['inputs'][key]
    assert len(m['not_covered']) >= 3
    assert m['county_count'] == 64
    assert m['place_count'] > 400


def test_burdened_range_never_tops_its_households_range():
    # A burdened count is drawn from the tenure's households, so its 90% top can't
    # exceed theirs (paul, 3 Dec 2026). The old symmetric cap put Alma's burdened
    # renters at 0-75 against renters 54-67.
    over = []
    for geoid, r in records():
        for tenure in ('renter', 'owner'):
            t = r.get(tenure) or {}
            hh = t.get('households')
            for key in ('cost_burdened_30pct', 'cost_burdened_50pct'):
                b = t.get(key)
                if hh and b and b['high'] > hh['high']:
                    over.append((geoid, tenure, key, b['high'], hh['high']))
    assert not over, over[:5]


def test_every_range_holds_its_estimate():
    for geoid, r in records():
        blocks = [r['households']]
        for tenure in ('renter', 'owner'):
            t = r.get(tenure) or {}
            blocks.append(t.get('households'))
            blocks += [t.get('cost_burdened_30pct'), t.get('cost_burdened_50pct')]
        for b in filter(None, blocks):
            assert 0 <= b['low'] <= b['est'] <= b['high'], (geoid, b)


def test_tenures_add_to_households_and_burden_never_exceeds_tenure():
    for geoid, r in records():
        hh = r['households']['est']
        rent = r['renter']['households']['est']
        own = r['owner']['households']['est']
        assert abs(rent + own - hh) <= 2, geoid
        for tenure in ('renter', 'owner'):
            t = r[tenure]
            if 'cost_burdened_30pct' in t:
                assert t['cost_burdened_50pct']['est'] <= t['cost_burdened_30pct']['est'] <= t['households']['est'] + 1, geoid


def test_sourced_chas_figures_are_carried_unchanged():
    chas = load(PLACE_CHAS)['places']
    for geoid, r in load(EST)['places'].items():
        src = chas[geoid]['summary']
        if 'chas_2019_2023' not in r['renter']:
            assert not src['total_renter_hh'], geoid
            continue
        assert r['renter']['chas_2019_2023']['households'] == round(src['total_renter_hh']), geoid
        assert r['renter']['chas_2019_2023']['cost_burdened_30pct'] == round(src['renter_cb30_count']), geoid


def test_file_is_fresh(tmp_path):
    """The committed file matches a rebuild from the committed inputs."""
    out = tmp_path / 'estimate-2026.json'
    out_t = tmp_path / 'estimate-2026-tracts.json'
    subprocess.run([sys.executable, os.path.join(ROOT, 'scripts', 'hna', 'build_estimate_2026.py'), '--out', str(out),
                    '--out-tracts', str(out_t)], check=True, capture_output=True)
    assert json.loads(out.read_text()) == load(EST), 'rerun python3 scripts/hna/build_estimate_2026.py'
    assert json.loads(out_t.read_text()) == load(EST_TRACTS), 'rerun python3 scripts/hna/build_estimate_2026.py'


def test_tract_factors_hold_their_range_and_stay_plausible():
    d = load(EST_TRACTS)
    assert d['meta']['tract_count'] > 1400
    for g, (f, lo, hi) in d['tracts'].items():
        assert len(g) == 11 and g.startswith('08')
        assert 0 < lo <= f <= hi, g
        # Four years of household growth: a tract outside 0.8-1.5 means a broken input, not a fast town.
        assert 0.8 < f < 1.5, (g, f)


ZERO_SURVEY_PLACES = ('0816715', '0828830', '0834630', '0844695', '0847015',
                      '0847345', '0853945', '0880755', '0885760')


def test_zero_survey_count_keeps_its_margin():
    # Nine places carried on the ACS fallback with a survey count of 0 read "0 (likely
    # 0-0)" because a relative error times zero is zero (Lynn: ACS 0 +/-20, 2020 Census 5).
    # The survey's absolute margin now gives the range a top (audit CP-P009, 17 Dec 2026).
    places = load(EST)['places']
    for geoid in ZERO_SURVEY_PLACES:
        h = places[geoid]['households']
        assert h['est'] == 0 and h['high'] > 0, (geoid, h)
    # No place's household range collapses to a point.
    assert not [g for g, r in places.items() if r['households']['low'] == r['households']['high']]
    # Control: a place with a measured count keeps its relative range (Salida).
    salida = places['0867280']['households']
    assert salida['low'] < salida['est'] < salida['high']
