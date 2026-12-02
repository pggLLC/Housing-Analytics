"""tests/test_place_chas_coverage.py

Plausibility tests for the place-CHAS coverage stats produced by
scripts/hna/build_place_chas_coverage_stats.py.

Verifies:
  - Schema-ish structural integrity (totals + by_county + uncovered_places)
  - Sums add up: covered_direct + covered_via_alias + zero + uncovered = total
  - Coverage % matches arithmetic
  - Per-county sum reconciles to total
  - Coverage stays above a sane floor (≥85%)
  - No phantom (duplicate) GEOID falls back to county data (regression-
    protects PR #791; the registry has since dropped the phantoms)
"""
from __future__ import annotations

import json
import pathlib

import pytest

REPO_ROOT = pathlib.Path(__file__).parent.parent
STATS_FILE = REPO_ROOT / 'data' / 'hna' / 'place-chas-coverage-stats.json'


@pytest.fixture(scope='module')
def stats():
    if not STATS_FILE.exists():
        pytest.skip('Coverage stats not present')
    with open(STATS_FILE) as f:
        return json.load(f)


class TestStructure:

    def test_has_required_top_level_keys(self, stats):
        assert 'meta' in stats
        assert 'totals' in stats
        assert 'by_county' in stats
        assert 'uncovered_places' in stats

    def test_totals_has_required_buckets(self, stats):
        t = stats['totals']
        for k in ('registry_places', 'covered_direct', 'covered_via_alias',
                  'covered_with_zero_apportion', 'uncovered_county_fallback',
                  'coverage_pct'):
            assert k in t, f'totals missing key {k}'


class TestArithmetic:

    def test_buckets_sum_to_total(self, stats):
        t = stats['totals']
        s = (
            t['covered_direct']
            + t['covered_via_alias']
            + t['covered_with_zero_apportion']
            + t['uncovered_county_fallback']
        )
        assert s == t['registry_places'], (
            f'Buckets sum ({s}) != registry_places ({t["registry_places"]})'
        )

    def test_coverage_pct_matches_arithmetic(self, stats):
        t = stats['totals']
        covered = (
            t['covered_direct']
            + t['covered_via_alias']
            + t['covered_with_zero_apportion']
        )
        expected = round(covered / t['registry_places'] * 100, 1)
        assert abs(t['coverage_pct'] - expected) < 0.05

    def test_per_county_sum_reconciles(self, stats):
        county_total = sum(c['total_places'] for c in stats['by_county'].values())
        # Allow off-by-some — geography-registry has a few stragglers tagged
        # with non-county-FIPS containingCounty values that bucket as 'unknown'.
        # If reconciliation is off by >5%, something is wrong.
        registry_total = stats['totals']['registry_places']
        diff = abs(county_total - registry_total) / registry_total
        assert diff < 0.05, (
            f'Per-county sum ({county_total}) and total ({registry_total}) '
            f'differ by {diff*100:.1f}% — expected <5%'
        )


class TestThresholds:

    def test_coverage_above_85pct_floor(self, stats):
        pct = stats['totals']['coverage_pct']
        assert pct >= 85, (
            f'Coverage {pct}% below 85% floor — likely a regression in '
            f'TIGER spatial join or phantom alias wiring.'
        )

    def test_no_phantom_geoid_falls_back_to_county(self, stats):
        """PR #791 guard. The registry once listed ~31 duplicate (phantom)
        GEOIDs for cities like Pueblo, Englewood and Parker, resolved through
        place-phantom-aliases.json. The registry has since dropped them, so
        the alias bucket is empty by design. The regression to guard is a
        phantom GEOID falling back to county data, so check that none is
        uncovered and that the alias list is still there."""
        aliases = json.loads(
            (REPO_ROOT / 'data' / 'hna' / 'place-phantom-aliases.json').read_text()
        ).get('aliases', {})
        assert len(aliases) >= 25, f'phantom alias list has only {len(aliases)} entries'
        uncovered = {p['geoid'] for p in stats['uncovered_places']}
        hit = sorted(uncovered & set(aliases))
        assert not hit, f'phantom GEOIDs fall back to county data: {hit}'

    def test_hud_place_file_and_tract_split_cover_direct(self, stats):
        """Places with their own CHAS record are either HUD's own place
        figures or split from tracts where HUD publishes no place row."""
        t = stats['totals']
        assert t['hud_place_file'] + t['tract_split'] == t['covered_direct']

    def test_uncovered_count_under_30(self, stats):
        """A reasonable upper bound on county-fallback places. If this
        creeps higher, time to investigate."""
        n = stats['totals']['uncovered_county_fallback']
        assert n <= 30, (
            f'Uncovered places: {n}. Floor was ~20 as of 2026-05-10; '
            f'>30 suggests new gaps need investigation.'
        )


class TestUncoveredList:

    def test_uncovered_list_matches_count(self, stats):
        assert len(stats['uncovered_places']) == stats['totals']['uncovered_county_fallback']

    def test_each_uncovered_has_required_fields(self, stats):
        for p in stats['uncovered_places']:
            assert 'geoid' in p
            assert 'name' in p
            assert 'county_fips' in p
            assert 'reason' in p
            assert p['reason'] in ('no_tiger_coverage', 'zero_apportionment')
