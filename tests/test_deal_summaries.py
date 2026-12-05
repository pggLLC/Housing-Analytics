"""Deal summaries (data/deals/) stay well-formed, cited and free of contact details."""
import importlib.util
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
DEALS = ROOT / 'data' / 'deals'
spec = importlib.util.spec_from_file_location('build_deal_summaries', ROOT / 'scripts' / 'deals' / 'build_deal_summaries.py')
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)


def test_index_lists_every_record_and_nothing_else():
    index = json.loads((DEALS / 'index.json').read_text(encoding='utf-8'))
    slugs = {d['slug'] for d in index['deals']}
    files = {p.stem for p in DEALS.glob('*.json') if p.name != 'index.json'}
    assert slugs == files
    assert index['meta']['count'] == len(slugs)


def test_every_record_passes_the_build_checks():
    for path in DEALS.glob('*.json'):
        if path.name == 'index.json':
            continue
        rec = json.loads(path.read_text(encoding='utf-8'))
        assert rec['slug'] == path.stem
        assert mod.problems(rec) == [], path.name


def test_checks_catch_contacts_and_uncited_figures():
    rec = json.loads(next(p for p in DEALS.glob('*.json') if p.name != 'index.json').read_text(encoding='utf-8'))
    rec['facts'] = (rec.get('facts') or []) + [{'item': 'Contact', 'value': 'someone@example.org', 'src': []}]
    found = ' '.join(mod.problems(rec))
    assert 'email' in found and 'uncited' in found


def test_no_record_names_the_developer():
    rec = json.loads((DEALS / 'fruita-mews-fruita.json').read_text(encoding='utf-8'))
    assert mod.problems(rec) == []
    assert 'connected to this project' in rec['status']['detail']
    loose = dict(rec, headline=rec['headline'] + ' Indibuild LLC')
    assert 'contains a developer brand that stays off the public site' in mod.problems(loose)
    for chfa_row in ({'role': "Owner (as CHFA's award report prints it)", 'name': 'Indibuild llc', 'src': ['chfa-2022-r1-award']},
                     {'role': 'Investor', 'name': 'Indibuild LLC', 'src': ['chfa-2022-r1-award']}):
        named = dict(rec, parties=(rec.get('parties') or []) + [chfa_row])
        assert 'contains a developer brand that stays off the public site' in mod.problems(named)
    other = json.loads((DEALS / 'ives-wheat-ridge.json').read_text(encoding='utf-8'))
    other['parties'] = other['parties'] + [{'role': 'Owner', 'name': 'Indibuild LLC', 'src': ['chfa-2022-r1-award']}]
    assert 'contains a developer brand that stays off the public site' in mod.problems(other)


def test_public_guard_lets_no_developer_name_through(tmp_path):
    import shutil
    import subprocess
    raw = (DEALS / 'fruita-mews-fruita.json').read_text(encoding='utf-8')
    rec = json.loads(raw)
    guard = ROOT / 'scripts' / 'audit' / 'public-artifact-guard.mjs'

    def guard_passes(text):
        dist = tmp_path / 'dist'
        shutil.rmtree(dist, ignore_errors=True)
        (dist / 'data' / 'deals').mkdir(parents=True)
        (dist / 'data' / 'deals' / 'fruita-mews-fruita.json').write_text(text, encoding='utf-8')
        return subprocess.run(['node', str(guard), str(dist)], capture_output=True).returncode == 0

    assert guard_passes(raw)
    chfa_row = dict(rec, parties=(rec.get('parties') or []) + [{'role': "Owner (as CHFA's award report prints it)", 'name': 'Indibuild llc'}])
    assert not guard_passes(json.dumps(chfa_row, indent=1) + '\n')
    shadowed = raw.replace('{\n "slug"', '{\n "headline": "Indibuild LLC",\n "slug"', 1)
    assert shadowed != raw and not guard_passes(shadowed)
    escaped = (json.dumps(dict(rec, headline=rec['headline'] + ' Indibuild LLC'), indent=1, ensure_ascii=False) + '\n').replace('Indibuild LLC', 'Indi\\u0062uild LLC')
    assert '\\u0062' in escaped and not guard_passes(escaped)
    # canonical file, but a zero-width space hides a mention in the headline
    hidden = dict(rec, headline=rec['headline'] + ' Indi\u200bbuild LLC')
    assert not guard_passes(json.dumps(hidden, indent=1, ensure_ascii=False) + '\n')
