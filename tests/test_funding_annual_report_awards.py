"""
An annual report can print an award before the agency's award report lists it
(CHFA's 2026 MIHTC annual report names two awards; its award report names
one). scripts/funding/build_funding_awards.py adds such an award from
data/policy/funding-awards/annual-report-awards.json only while the report
still has the sha256 a person read, only while no parsed award report carries
the same project, and only if the parsed and added awards add up to the total
the report states. These tests pin those three rules without network access.
"""
import hashlib
import importlib.util
import json
import pathlib

ROOT = pathlib.Path(__file__).resolve().parents[1]
SRC = ROOT / 'scripts' / 'funding' / 'build_funding_awards.py'

spec = importlib.util.spec_from_file_location('build_funding_awards', SRC)
awards = importlib.util.module_from_spec(spec)
spec.loader.exec_module(awards)

PDF = b'%PDF-1.7 annual report stand-in'


def report(**over):
    rep = {
        'file': 'annual.pdf', 'url': 'https://example.org/annual.pdf', 'title': 'Annual report',
        'sha256': hashlib.sha256(PDF).hexdigest(), 'reviewed_at': '2026-12-20',
        'agency': 'CHFA', 'program': 'MIHTC', 'year': 2026,
        'stated_total': {'mihtc_credit': 4_540_000, 'awards': 2},
        'stated_quote': '"$4,540,000 in MIHTC to two developments"',
        'awards': [{'name': 'Ingraham Wright', 'sponsor': 'Archway', 'location': 'Pueblo',
                    'county_fips': '08101', 'total_units': 53, 'restricted_units': 53,
                    'mihtc_credit': 1_650_000, 'quote': 'Ingraham Wright ...'}],
    }
    rep.update(over)
    return rep


def parsed(name='Lumberyard Apartments', credit=2_890_000):
    return {'agency': 'CHFA', 'program': 'MIHTC', 'year': 2026, 'name': name, 'mihtc_credit': credit}


def run(tmp_path, monkeypatch, rep, ledger):
    path = tmp_path / 'annual-report-awards.json'
    path.write_text(json.dumps({'meta': {'reviewed_by': 'test'}, 'reports': [rep]}))
    monkeypatch.setattr(awards, 'ANNUAL_REPORTS', str(path))
    (tmp_path / rep['file']).write_bytes(PDF)
    return awards.annual_report_awards(ledger, str(tmp_path))


def test_adds_the_award_when_totals_match(tmp_path, monkeypatch):
    added, statuses = run(tmp_path, monkeypatch, report(), [parsed()])
    assert [a['name'] for a in added] == ['Ingraham Wright']
    assert added[0]['mihtc_credit'] == 1_650_000 and added[0]['county_fips'] == '08101'
    assert added[0]['source_file'] == 'annual.pdf'
    assert statuses[0]['status'] == 'ok'


def test_skips_the_award_once_the_award_report_lists_it(tmp_path, monkeypatch):
    ledger = [parsed(), parsed('Ingraham Wright Apartments', 1_650_000)]
    added, statuses = run(tmp_path, monkeypatch, report(), ledger)
    assert added == []
    assert statuses[0]['status'] == 'ok'


def test_withholds_the_award_when_totals_disagree(tmp_path, monkeypatch):
    added, statuses = run(tmp_path, monkeypatch, report(), [parsed(credit=2_000_000)])
    assert added == []
    assert statuses[0]['status'] == 'mismatch'


def test_withholds_the_award_when_the_report_changed(tmp_path, monkeypatch):
    added, statuses = run(tmp_path, monkeypatch, report(sha256='0' * 64), [parsed()])
    assert added == []
    assert statuses[0]['status'] == 'changed_since_review'
    assert statuses[0]['status'] not in awards.USABLE


def test_annual_reports_do_not_count_as_missing_list_documents(tmp_path):
    prior = tmp_path / 'documents.json'
    prior.write_text(json.dumps({'documents': [{'file': 'annual.pdf', 'program_family': 'annual-report'},
                                               {'file': 'listed.pdf', 'program_family': 'housing-tax-credit'}]}))
    assert awards.missing_documents(str(prior), [{'file': 'listed.pdf'}]) == []


def test_the_checked_in_entry_matches_the_ledger():
    ledger = json.loads((ROOT / 'data/policy/funding-awards/ledger.json').read_text())['awards']
    rows = [r for r in ledger if r['program'] == 'MIHTC' and r['year'] == 2026]
    assert sum(r['mihtc_credit'] for r in rows) == 4_540_000
    assert sorted(r['name'] for r in rows) == ['Ingraham Wright', 'Lumberyard Apartments']
