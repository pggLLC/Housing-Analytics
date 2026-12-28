#!/usr/bin/env python3
"""scripts/hna/build_place_chas.py

Compute place-level CHAS (cost-burden by AMI tier) for Colorado places by
apportioning tract-level CHAS through the place→tract spatial membership
lookup.

WEIGHT RULE (F28 — read this before citing the method anywhere):

    pop_share = place_pop * share_of_place_area / tract_pop
    weight    = min(1.0, max(share_of_tract_area, pop_share))   # pop known
              = share_of_tract_area                             # pop missing,
                                                                # place flagged

Area share ALONE is no longer the rule and has not been since F28. It
collapsed small towns embedded in large rural tracts — one town holding a
sliver of its tract's area but most of its population was undercounted ~70x.
This header and the emitted "method" string both said "area-weighted" for
months after the code stopped doing that; test/place-chas-method-honesty.test.js
now fails if they drift again.

NOTE that max() is not a partition: summed over the places overlapping one
tract it can exceed 1, so a household can be attributed to more than one place.
The min(1.0, ...) clamp bounds a single tract's contribution to one place; it
does NOT bound the cross-place sum. The ACS occupied-household anchor is what
keeps published place LEVELS defensible, which makes the anchor load-bearing
rather than cosmetic — and it means summing place counts statewide is not a
valid operation. Final step of the TIGER spatial-join arc:

  PR-C1 (#788, MERGED) — tract-level CHAS aggregations
                          → data/market/chas_tract_co.json
  PR-C2 (#789, OPEN)   — place→tract spatial membership
                          → data/hna/place-tract-membership.json
  PR-C3 (this script)  — place-level CHAS aggregation
                          → data/hna/place-chas.json

Why
---
HUD CHAS Table 7 publishes data at TRACT level. LIHTC analysts need it
at PLACE level (e.g. Erie, Aurora, Longmont). For places that span
multiple counties — 26 cases per PR #787 — the existing approach of
inheriting the place's PRIMARY county CHAS gives the wrong rates: a
parcel in Erie sees Weld county CHAS rates even though half of Erie
sits in Boulder county. This script fixes that by summing the underlying
tracts' CHAS counts weighted by what fraction of each tract sits inside
the place.

Method
------
Places in HUD's own CHAS place file (summary level 160) use that file
directly. For a place HUD does not publish:
  For each tract T that overlaps P (from membership doc):
    weight = the WEIGHT RULE above (max of area share and population share,
             clamped to 1.0; area share alone only where population is missing)
    For each metric M (renter total, ≤30% AMI HHs, cost-burdened, etc.):
      P.M += T.M × weight

Limitations
-----------
Same as PR-C2's spatial join: assumes uniform population density within
a tract. For most CO places this is acceptable; for very small slivers
(<10% of tract area) the assumption breaks down. The output flags
places where the membership tracts cumulatively cover <80% of the
place — those have lower-confidence place-CHAS estimates.

Output schema
-------------
    data/hna/place-chas.json::

    {
      "meta": {
        "generated_at": "...",
        "source_tract_chas": "data/market/chas_tract_co.json",
        "source_membership": "data/hna/place-tract-membership.json",
        "method": "min(1.0, max(share_of_tract_area, population_share)) apportionment, falling back to share_of_tract_area where population is unavailable",
        "vintage_chas": "2019-2023",
        "vintage_tiger": 2024,
        "count_places": 464
      },
      "places": {
        "0824950": {
          "name": "Erie town",
          "tract_count": 11,
          "place_area_sqm": 25437126.0,
          "coverage_share": 1.0,
          "summary": {
            "total_renter_hh":        2156.0,
            "total_owner_hh":        14893.4,
            "renter_cb30_count":      1107.6,
            "renter_cb30_share":      0.5135,
            "renter_cb50_count":       454.7,
            "renter_cb50_share":      0.2110,
            "owner_cb30_count":       4106.5,
            "owner_cb30_share":       0.2757,
            "owner_cb50_count":       1521.7,
            "owner_cb50_share":       0.1022
          },
          "renter_hh_by_ami": { "lte30": {...}, "31to50": {...}, ... },
          "owner_hh_by_ami":  { ... }
        }
      }
    }

Usage
-----
    python3 scripts/hna/build_place_chas.py
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from datetime import datetime, timezone

REPO_ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
TRACT_CHAS = os.path.join(REPO_ROOT, 'data', 'market', 'chas_tract_co.json')
MEMBERSHIP = os.path.join(REPO_ROOT, 'data', 'hna', 'place-tract-membership.json')
# F28: population inputs for population-share apportionment (replaces the
# area-share weighting that collapsed small towns embedded in large rural
# tracts — e.g. New Castle was 0.94% of its tract BY AREA but ~67% BY
# POPULATION, so area-weighting under-counted its households ~70×).
PLACE_POP_SRC = os.path.join(REPO_ROOT, 'data', 'hna', 'place-lehd.json')         # has place_pop per geoid
TRACT_POP_SRC = os.path.join(REPO_ROOT, 'data', 'market', 'acs_tract_metrics_co.json')  # has pop per tract
OUT_FILE = os.path.join(REPO_ROOT, 'data', 'hna', 'place-chas.json')
# Per-place ACS profiles — source of the direct occupied tenure counts used to
# anchor apportioned CHAS renter/owner levels while preserving CHAS rates.
ACS_SUMMARY_DIR = os.path.join(REPO_ROOT, 'data', 'hna', 'summary')

AMI_TIERS = ['lte30', '31to50', '51to80', '81to100', '100plus']
COVERAGE_WARN_THRESHOLD = 0.80  # flag places whose tracts cover <80%


def utc_now() -> str:
    return datetime.now(timezone.utc).strftime('%Y-%m-%dT%H:%M:%SZ')


def load_inputs() -> tuple[dict, dict]:
    if not os.path.exists(TRACT_CHAS):
        raise FileNotFoundError(
            f'{TRACT_CHAS} not found. Run scripts/fetch_chas.py first '
            f'(PR-C1 must be merged or the tract file regenerated).'
        )
    if not os.path.exists(MEMBERSHIP):
        raise FileNotFoundError(
            f'{MEMBERSHIP} not found. Run '
            f'scripts/hna/build_place_tract_membership.py first '
            f'(PR-C2 must be merged or the membership file regenerated).'
        )
    with open(TRACT_CHAS) as f:
        tract_doc = json.load(f)
    with open(MEMBERSHIP) as f:
        membership_doc = json.load(f)
    return tract_doc, membership_doc


def index_tracts_by_geoid(tract_doc: dict) -> dict:
    return {rec['tract_geoid']: rec for rec in tract_doc.get('records', [])}


def load_pop_maps() -> tuple[dict, dict]:
    """F28: load place population (place-lehd) + tract population
    (acs_tract_metrics) for population-share apportionment. Both are
    soft dependencies — if missing, aggregate_place falls back to the
    legacy area-share weight and flags the place."""
    place_pop: dict = {}
    tract_pop: dict = {}
    try:
        with open(PLACE_POP_SRC) as f:
            for geoid, rec in (json.load(f).get('places') or {}).items():
                p = rec.get('place_pop')
                if p:
                    place_pop[geoid] = p
    except (OSError, ValueError):
        pass
    try:
        with open(TRACT_POP_SRC) as f:
            tracts = json.load(f).get('tracts') or []
            # tracts is a list of {geoid, pop, ...}
            for rec in tracts:
                g, p = rec.get('geoid'), rec.get('pop')
                if g and p:
                    tract_pop[g] = p
    except (OSError, ValueError):
        pass
    return place_pop, tract_pop


def _num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return None


def load_acs_anchor_map() -> dict:
    """Per-place ACS occupied tenure counts for CHAS level anchoring.

    The population-share apportionment weights each tract by
    max(area-share, pop-share); that MAX is generous and, where a place's
    tracts spill past its boundary, OVER-allocates households — 31% of CO
    places came out above their ACS occupied count and 22% above even their
    total housing units (physically impossible; e.g. Fruita 5,949 HH vs 5,455
    units). CHAS *rates* apportion fine; the absolute *level* does not, so we
    anchor the level to ACS.

    DP04_0046E and DP04_0047E are the cached direct owner-occupied and
    renter-occupied household counts. When both are usable, the final CHAS
    step scales renter bands to DP04_0047E and owner bands to DP04_0046E
    separately. That corrects the tenure mix while preserving within-tenure
    AMI distributions and cost-burden rates. A weaker occupied-HH cap is kept
    only as fallback for profiles missing one of the direct tenure counts.
    """
    anchor_map: dict = {}
    if not os.path.isdir(ACS_SUMMARY_DIR):
        return anchor_map
    for fn in os.listdir(ACS_SUMMARY_DIR):
        if not fn.endswith('.json'):
            continue
        geoid = fn[:-5]
        try:
            with open(os.path.join(ACS_SUMMARY_DIR, fn)) as f:
                prof = (json.load(f) or {}).get('acsProfile') or {}
        except (OSError, ValueError):
            continue
        total_units = _num(prof.get('DP04_0001E'))
        owner_occ = _num(prof.get('DP04_0046E'))
        renter_occ = _num(prof.get('DP04_0047E'))
        renter_pct = _num(prof.get('DP04_0047PE'))
        occ = None
        if renter_occ and renter_pct and renter_pct > 0:
            occ = renter_occ / (renter_pct / 100.0)
            if total_units:
                occ = min(occ, total_units)   # occupied can't exceed total units
        elif total_units:
            occ = total_units                 # weaker fallback cap
        if (owner_occ and owner_occ > 0) or (renter_occ and renter_occ > 0) or (occ and occ > 0):
            anchor_map[geoid] = {
                'owner_occ': owner_occ,
                'renter_occ': renter_occ,
                'renter_pct': renter_pct,
                'occupied': occ,
            }
    return anchor_map


def recompute_summary(agg: dict) -> None:
    tr  = sum(agg['renter_hh_by_ami'][t]['total'] for t in AMI_TIERS)
    to  = sum(agg['owner_hh_by_ami'][t]['total']  for t in AMI_TIERS)
    cr30 = sum(agg['renter_hh_by_ami'][t]['cost_burdened_30pct'] for t in AMI_TIERS)
    cr50 = sum(agg['renter_hh_by_ami'][t]['cost_burdened_50pct'] for t in AMI_TIERS)
    co30 = sum(agg['owner_hh_by_ami'][t]['cost_burdened_30pct']  for t in AMI_TIERS)
    co50 = sum(agg['owner_hh_by_ami'][t]['cost_burdened_50pct']  for t in AMI_TIERS)
    s = agg.setdefault('summary', {})
    s['total_renter_hh']   = round(tr, 1)
    s['total_owner_hh']    = round(to, 1)
    s['renter_cb30_count'] = round(cr30, 1)
    s['renter_cb50_count'] = round(cr50, 1)
    s['owner_cb30_count']  = round(co30, 1)
    s['owner_cb50_count']  = round(co50, 1)
    # Derive every share from the PUBLISHED counts, not from the raw
    # accumulators. Two reasons, and the second is the one that kept turning
    # main red:
    #
    # 1. Self-consistency. A reader who divides the published count by the
    #    published total should get the published share. Dividing the raw
    #    accumulators broke that: 0802905 shipped 6.9 and 16 alongside a share
    #    of 0.4312, and 6.9 / 16 is 0.4313.
    #
    # 2. Reproducibility. `tr` is a sum of floats and lands on values like
    #    16.000000000000004 rather than 16. Several of these shares sit on an
    #    EXACT .00005 rounding tie -- 9.3/48, 104.7/240, 177.5/400, 6.9/16 and
    #    11.4/32 all do -- and there a one-ulp wobble in the denominator flips
    #    the fourth decimal. check-place-chas-fresh.py then reported the file
    #    STALE on five places whose inputs had not changed in months, and every
    #    open PR failed on data it never touched. Rounding the denominator
    #    first makes the division consume identical IEEE doubles on every run
    #    and every machine, so the result is stable by construction rather than
    #    by luck.
    tr_pub = s['total_renter_hh']
    to_pub = s['total_owner_hh']
    # HUD's place file counts no renters (or no owners) in some small places (Maysville). Their counts stay 0, as
    # HUD publishes them; the share has no denominator, so it is null with the reason, never 0%.
    s['renter_cb30_share'] = round(s['renter_cb30_count'] / tr_pub, 4) if tr_pub else None
    s['renter_cb50_share'] = round(s['renter_cb50_count'] / tr_pub, 4) if tr_pub else None
    s['owner_cb30_share']  = round(s['owner_cb30_count']  / to_pub, 4) if to_pub else None
    s['owner_cb50_share']  = round(s['owner_cb50_count']  / to_pub, 4) if to_pub else None
    unavailable = [k for k, d in (('renter', tr_pub), ('owner', to_pub)) if not d]
    if unavailable:
        s['shares_unavailable_reason'] = {k: 'no_households' for k in unavailable}
    else:
        s.pop('shares_unavailable_reason', None)


def scale_tenure_group(group: dict, factor: float) -> None:
    for tier in group.values():
        for k in ('total', 'cost_burdened_30pct', 'cost_burdened_50pct'):
            if k in tier:
                tier[k] = round(tier[k] * factor, 1)
        # pct_cost_burdened_* are scale-invariant — left unchanged.


def anchor_to_acs(agg: dict, acs_anchor: dict | None) -> dict:
    """Anchor apportioned CHAS household LEVEL to cached ACS tenure counts.

    Preferred path: scale renter and owner counts independently to direct
    DP04_0047E / DP04_0046E occupied-household counts. Fallback path: keep the
    legacy cap-only total occupied anchor for profiles missing usable tenure
    counts. Both paths preserve within-tenure AMI and cost-burden rates.
    """
    s = agg.get('summary', {})
    base = (s.get('total_renter_hh') or 0) + (s.get('total_owner_hh') or 0)
    base_renter = s.get('total_renter_hh') or 0
    base_owner = s.get('total_owner_hh') or 0
    if not acs_anchor:
        agg['acs_anchor'] = {
            'applied': False,
            'acs_occupied_hh': None,
            'base_hh': round(base, 1),
        }
        agg['tenure_anchor'] = {
            'applied': False,
            'status': 'unavailable',
            'reason': 'missing_summary_cache',
            'source': 'data/hna/summary DP04_0046E/DP04_0047E place-level tenure',
        }
        return agg

    owner_occ = acs_anchor.get('owner_occ')
    renter_occ = acs_anchor.get('renter_occ')
    acs_occupied = acs_anchor.get('occupied')
    if owner_occ and renter_occ and owner_occ > 0 and renter_occ > 0 and base_owner > 0 and base_renter > 0:
        renter_scale = renter_occ / base_renter
        owner_scale = owner_occ / base_owner
        before_renter_share = base_renter / base if base else None
        scale_tenure_group(agg['renter_hh_by_ami'], renter_scale)
        scale_tenure_group(agg['owner_hh_by_ami'], owner_scale)
        recompute_summary(agg)
        total_after = agg['summary']['total_renter_hh'] + agg['summary']['total_owner_hh']
        agg['acs_anchor'] = {
            'applied': False,
            'acs_occupied_hh': round(owner_occ + renter_occ),
            'base_hh': round(base, 1),
            'superseded_by': 'tenure_anchor',
        }
        agg['tenure_anchor'] = {
            'applied': True,
            'source': 'data/hna/summary DP04_0046E/DP04_0047E place-level tenure',
            'renter_scale': round(renter_scale, 4),
            'owner_scale': round(owner_scale, 4),
            'acs_renter_hh': round(renter_occ, 1),
            'acs_owner_hh': round(owner_occ, 1),
            'base_renter_hh_before': round(base_renter, 1),
            'base_owner_hh_before': round(base_owner, 1),
            'renter_share_before': round(before_renter_share, 4) if before_renter_share is not None else None,
            'renter_share_after': round(agg['summary']['total_renter_hh'] / total_after, 4) if total_after else None,
            'rates_preserved': True,
        }
        return agg

    reason = 'missing_dp04_tenure'
    if base_renter <= 0 or base_owner <= 0:
        reason = 'zero_apportioned_tenure'
    agg['tenure_anchor'] = {
        'applied': False,
        'status': 'unavailable',
        'reason': reason,
        'source': 'data/hna/summary DP04_0046E/DP04_0047E place-level tenure',
        'acs_renter_hh': round(renter_occ, 1) if renter_occ else None,
        'acs_owner_hh': round(owner_occ, 1) if owner_occ else None,
        'base_renter_hh': round(base_renter, 1),
        'base_owner_hh': round(base_owner, 1),
    }

    if not acs_occupied or base <= 0 or base <= acs_occupied:
        agg['acs_anchor'] = {
            'applied': False,
            'acs_occupied_hh': round(acs_occupied) if acs_occupied else None,
            'base_hh': round(base, 1),
        }
        return agg
    factor = acs_occupied / base
    for grp in ('renter_hh_by_ami', 'owner_hh_by_ami'):
        scale_tenure_group(agg.get(grp, {}), factor)
    recompute_summary(agg)
    agg['acs_anchor'] = {
        'applied': True,
        'factor': round(factor, 4),
        'acs_occupied_hh': round(acs_occupied),
        'base_hh_before': round(base, 1),
    }
    return agg


def empty_burden_tier() -> dict:
    return {
        'total': 0.0,
        'cost_burdened_30pct': 0.0,
        'cost_burdened_50pct': 0.0,
    }


def _accumulate_tier(target: dict, source: dict, weight: float) -> None:
    """Add weight × source[*] into target[*] for the 3 burden cells."""
    target['total']               += source.get('total', 0) * weight
    target['cost_burdened_30pct'] += source.get('cost_burdened_30pct', 0) * weight
    target['cost_burdened_50pct'] += source.get('cost_burdened_50pct', 0) * weight


def _finalize_burden_tier(td: dict) -> dict:
    total = td['total']
    cb30 = td['cost_burdened_30pct']
    cb50 = td['cost_burdened_50pct']
    return {
        'total':                round(total, 1),
        'cost_burdened_30pct':  round(cb30, 1),
        'cost_burdened_50pct':  round(cb50, 1),
        # No households in the tier: the rate is unknown, not zero (AGENTS.md: an unmeasurable quantity is null).
        'pct_cost_burdened_30': round(cb30 / total, 4) if total else None,
        'pct_cost_burdened_50': round(cb50 / total, 4) if total else None,
    }



# HUD publishes CHAS for each place directly (summary level 160). Where a place is in HUD's own place file, that
# file is the figure: no tract splitting, no ACS anchoring. The 1 Dec 2026 error-rate sample found the tract-split
# figures more than 10 points off HUD's on renter cost burden for 45% of place pages. Tract apportionment stays
# only for places HUD's file does not carry.
HUD_PLACE_T7 = os.path.join(REPO_ROOT, 'data', 'hna', 'source', 'chas', '2019thru2023', 'place-160-Table7.csv')


def load_hud_place_records() -> dict:
    """geoid (7-digit) -> place record in the same shape aggregate_place() returns, from HUD's place Table 7."""
    import csv
    sys.path.insert(0, os.path.join(REPO_ROOT, 'scripts'))
    import fetch_chas as fc  # noqa: E402  (the tract parser: same Table 7 layout at every summary level)
    out: dict = {}
    if not os.path.exists(HUD_PLACE_T7):
        return out
    with open(HUD_PLACE_T7, newline='', encoding='latin-1') as f:
        for row in csv.DictReader(f):
            if str(row.get('st', '')).zfill(2) != '08':
                continue
            geoid = '08' + str(row.get('place', '')).zfill(5)
            def tiers(blocks):
                res = {}
                for tier, start in blocks.items():
                    b = fc._extract_tier_from_block(row, start)
                    # HUD rounds every cell on its own, so in a small place the household-type cells can add up
                    # to more than the tier total (Poncha Springs: 30 severely burdened of 25). Hold the burdened
                    # counts to HUD's own tier total so no share passes 100%.
                    total = float(b['total'])
                    cb30 = min(float(b['mod_burdened'] + b['severely_burdened']), total)
                    cb50 = min(float(b['severely_burdened']), cb30)
                    res[tier] = _finalize_burden_tier({'total': total,
                        'cost_burdened_30pct': cb30, 'cost_burdened_50pct': cb50})
                return res
            rec = {'name': row.get('name'), 'source': 'hud-place-file', 'coverage_share': 1.0, 'low_confidence': False,
                   'renter_hh_by_ami': tiers(fc.RENTER_HAMFI_BLOCKS), 'owner_hh_by_ami': tiers(fc.OWNER_HAMFI_BLOCKS)}
            recompute_summary(rec)
            out[geoid] = rec
    return out

def aggregate_place(
    place_geoid: str,
    place_record: dict,
    tract_index: dict,
    place_pop_map: dict | None = None,
    tract_pop_map: dict | None = None,
) -> dict | None:
    """Compute place-level CHAS by tract apportionment (the larger of area and population share).

    F28: the prior method weighted each tract by ``share_of_tract_area`` —
    the fraction of the tract's AREA inside the place. For a small town in a
    large rural tract that fraction is tiny (New Castle = 0.94% of its tract),
    even though the town holds most of the tract's PEOPLE (~67%). That
    under-counted small-town households ~70×. We now weight by the place's
    share of each tract's POPULATION:

        pop_in_overlap ≈ place_pop × share_of_place_area
        weight         = min(1.0, max(share_of_tract_area, pop_in_overlap / tract_pop))

    and fall back to the legacy area-share only when population data is
    missing for the place or tract.
    """
    place_pop_map = place_pop_map or {}
    tract_pop_map = tract_pop_map or {}
    place_pop = place_pop_map.get(place_geoid)

    renter = {tier: empty_burden_tier() for tier in AMI_TIERS}
    owner  = {tier: empty_burden_tier() for tier in AMI_TIERS}
    n_tracts_used = 0
    coverage = 0.0
    used_area_fallback = False

    for tract_overlap in place_record.get('tracts', []):
        tract_geoid = tract_overlap['tract_geoid']
        share_place = tract_overlap.get('share_of_place_area', 0)
        share_tract = tract_overlap['share_of_tract_area']
        tract_pop = tract_pop_map.get(tract_geoid)
        if place_pop and tract_pop and tract_pop > 0:
            # Take the MAX of the two density assumptions, capped at 1.0:
            #   - area-share  (share_of_tract_area): correct when the tract is
            #     mostly/fully INSIDE the place (big-city core, →1.0).
            #   - pop-share   (place_pop × share_of_place_area / tract_pop):
            #     correct when the PLACE is a dense pocket of a big rural
            #     tract (small town, area-share collapses to ~0).
            # max() keeps fully-contained tracts at 1.0 (no big-city
            # regression) while rescuing small towns from the area-share
            # collapse.
            pop_share = (place_pop * share_place) / tract_pop
            weight = min(1.0, max(share_tract, pop_share))
        else:
            weight = share_tract
            used_area_fallback = True
        coverage += share_place
        tract_chas = tract_index.get(tract_geoid)
        if not tract_chas:
            # Tract present in TIGER but not in CHAS data — skip silently.
            # Rare; happens for new tracts in TIGER 2024 not yet in
            # CHAS 2019-2023. Reduces coverage but not silently broken.
            continue
        n_tracts_used += 1
        for tier in AMI_TIERS:
            _accumulate_tier(
                renter[tier],
                tract_chas['renter_hh_by_ami'].get(tier, {}),
                weight,
            )
            _accumulate_tier(
                owner[tier],
                tract_chas['owner_hh_by_ami'].get(tier, {}),
                weight,
            )

    if n_tracts_used == 0:
        return None

    renter_final = {tier: _finalize_burden_tier(renter[tier]) for tier in AMI_TIERS}
    owner_final  = {tier: _finalize_burden_tier(owner[tier])  for tier in AMI_TIERS}

    total_renter = sum(renter_final[t]['total'] for t in AMI_TIERS)
    total_owner  = sum(owner_final[t]['total']  for t in AMI_TIERS)
    cb30_renter  = sum(renter_final[t]['cost_burdened_30pct'] for t in AMI_TIERS)
    cb50_renter  = sum(renter_final[t]['cost_burdened_50pct'] for t in AMI_TIERS)
    cb30_owner   = sum(owner_final[t]['cost_burdened_30pct']  for t in AMI_TIERS)
    cb50_owner   = sum(owner_final[t]['cost_burdened_50pct']  for t in AMI_TIERS)

    source = 'area-apportionment' if used_area_fallback else 'population-apportionment'

    # Phase 4 / D3: rate-only fallback for tiny rural places.
    # When area-weighted apportionment rounds to zero (place is <1% of
    # a large tract by area), use the dominant tract's RATES with a
    # synthetic population-based HH count. The rates are accurate;
    # the absolute counts are estimated.
    if (total_renter + total_owner) < 1 and place_record.get('tracts'):
        # Find the tract with the largest share_of_place_area
        dominant = max(
            place_record['tracts'],
            key=lambda t: t.get('share_of_place_area', 0),
        )
        dom_tract = tract_index.get(dominant['tract_geoid'])
        if dom_tract:
            # CO statewide average: ~2.5 persons/HH, so HH-per-sqm ≈
            # tract_population / tract_area / 2.5. We don't have tract
            # population on hand, so use CHAS HH counts × scale factor.
            # Scale = place_area / tract_area (the fraction of the
            # tract's HHs that "belong" to the place by area).
            tract_renter_sum = sum(
                dom_tract['renter_hh_by_ami'].get(t, {}).get('total', 0)
                for t in AMI_TIERS
            )
            tract_owner_sum = sum(
                dom_tract['owner_hh_by_ami'].get(t, {}).get('total', 0)
                for t in AMI_TIERS
            )
            # Use share_of_tract_area as the scale (place / tract).
            # FLOOR at 1% for tiny rural places — without this floor,
            # places like Eads (0.03% of a large rural tract) would still
            # round to zero. The rates remain accurate (tract-level);
            # the absolute counts become "small-but-nonzero" estimates.
            raw_scale = dominant.get('share_of_tract_area', 0)
            scale = max(raw_scale, 0.01)
            if scale > 0 and (tract_renter_sum + tract_owner_sum) > 0:
                # Rebuild each tier from rates × scaled total
                renter_final = {}
                owner_final  = {}
                for tier in AMI_TIERS:
                    tr = dom_tract['renter_hh_by_ami'].get(tier, {})
                    to = dom_tract['owner_hh_by_ami'].get(tier, {})
                    tr_total = max(scale * (tr.get('total') or 0), 0)
                    to_total = max(scale * (to.get('total') or 0), 0)
                    # Preserve tract-level rates by scaling cb30/cb50 proportionally
                    tr_rate30 = (tr.get('cost_burdened_30pct', 0) / tr.get('total', 1)) if tr.get('total') else 0
                    tr_rate50 = (tr.get('cost_burdened_50pct', 0) / tr.get('total', 1)) if tr.get('total') else 0
                    to_rate30 = (to.get('cost_burdened_30pct', 0) / to.get('total', 1)) if to.get('total') else 0
                    to_rate50 = (to.get('cost_burdened_50pct', 0) / to.get('total', 1)) if to.get('total') else 0
                    renter_final[tier] = {
                        'total': round(tr_total, 1),
                        'cost_burdened_30pct': round(tr_total * tr_rate30, 1),
                        'cost_burdened_50pct': round(tr_total * tr_rate50, 1),
                        'pct_cost_burdened_30': round(tr_rate30, 4),
                        'pct_cost_burdened_50': round(tr_rate50, 4),
                    }
                    owner_final[tier] = {
                        'total': round(to_total, 1),
                        'cost_burdened_30pct': round(to_total * to_rate30, 1),
                        'cost_burdened_50pct': round(to_total * to_rate50, 1),
                        'pct_cost_burdened_30': round(to_rate30, 4),
                        'pct_cost_burdened_50': round(to_rate50, 4),
                    }
                total_renter = sum(renter_final[t]['total'] for t in AMI_TIERS)
                total_owner  = sum(owner_final[t]['total']  for t in AMI_TIERS)
                cb30_renter  = sum(renter_final[t]['cost_burdened_30pct'] for t in AMI_TIERS)
                cb50_renter  = sum(renter_final[t]['cost_burdened_50pct'] for t in AMI_TIERS)
                cb30_owner   = sum(owner_final[t]['cost_burdened_30pct']  for t in AMI_TIERS)
                cb50_owner   = sum(owner_final[t]['cost_burdened_50pct']  for t in AMI_TIERS)
                source = 'rate-only-fallback'

    # Shares come from the PUBLISHED (rounded) counts, for the reasons given
    # in recompute_summary(): dividing the raw accumulators made 0839250 ship
    # 4.2 / 32.0 with a share of 0.1312, and flip with the Python version.
    tr_pub = round(total_renter, 1)
    to_pub = round(total_owner, 1)
    cr30_pub = round(cb30_renter, 1)
    cr50_pub = round(cb50_renter, 1)
    co30_pub = round(cb30_owner, 1)
    co50_pub = round(cb50_owner, 1)
    return {
        'name': place_record.get('name'),
        'tract_count': n_tracts_used,
        'place_area_sqm': place_record.get('place_area_sqm', 0),
        'coverage_share': round(min(coverage, 1.0), 4),
        'low_confidence': coverage < COVERAGE_WARN_THRESHOLD,
        'source': source,
        'summary': {
            'total_renter_hh':    tr_pub,
            'total_owner_hh':     to_pub,
            'renter_cb30_count':  cr30_pub,
            'renter_cb30_share':  round(cr30_pub / tr_pub, 4) if tr_pub else 0.0,
            'renter_cb50_count':  cr50_pub,
            'renter_cb50_share':  round(cr50_pub / tr_pub, 4) if tr_pub else 0.0,
            'owner_cb30_count':   co30_pub,
            'owner_cb30_share':   round(co30_pub / to_pub, 4) if to_pub else 0.0,
            'owner_cb50_count':   co50_pub,
            'owner_cb50_share':   round(co50_pub / to_pub, 4) if to_pub else 0.0,
        },
        'renter_hh_by_ami': renter_final,
        'owner_hh_by_ami':  owner_final,
    }


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument('--limit', type=int, default=None,
                   help='Process at most N places (debug)')
    args = p.parse_args()

    print('── Loading inputs ──')
    tract_doc, membership_doc = load_inputs()
    tract_index = index_tracts_by_geoid(tract_doc)
    place_pop_map, tract_pop_map = load_pop_maps()
    print(f'  tract CHAS: {len(tract_index)} tracts')
    print(f'  membership: {len(membership_doc.get("places", {}))} places')
    print(f'  place pop:  {len(place_pop_map)} places | tract pop: {len(tract_pop_map)} tracts')
    acs_anchor_map = load_acs_anchor_map()
    print(f'  ACS tenure anchors: {len(acs_anchor_map)} place profiles (DP04 owner/renter occupied)')

    places_in = membership_doc.get('places', {})
    if args.limit:
        places_in = dict(list(places_in.items())[: args.limit])

    hud_place = load_hud_place_records()
    print(f'  HUD place file: {len(hud_place)} Colorado places')
    hud_used = 0

    print('\n── Aggregating place CHAS ──')
    out_places: dict = {}
    skipped = 0
    low_conf = 0
    anchored = 0
    tenure_anchored = 0
    tenure_unavailable = 0
    for i, (geoid, place_record) in enumerate(places_in.items(), 1):
        agg = aggregate_place(geoid, place_record, tract_index, place_pop_map, tract_pop_map)
        if not agg:
            skipped += 1
            continue
        hud = hud_place.get(geoid)
        if hud:
            # HUD's own place figures replace the tract split; keep the membership facts for the page's notes.
            out_places[geoid] = dict(hud, name=agg.get('name') or hud['name'], tract_count=agg.get('tract_count'),
                                     place_area_sqm=agg.get('place_area_sqm', 0))
            hud_used += 1
            continue
        agg = anchor_to_acs(agg, acs_anchor_map.get(geoid))
        if agg.get('tenure_anchor', {}).get('applied'):
            tenure_anchored += 1
        elif agg.get('tenure_anchor', {}).get('status') == 'unavailable':
            tenure_unavailable += 1
        if agg.get('acs_anchor', {}).get('applied'):
            anchored += 1
        if agg['low_confidence']:
            low_conf += 1
        out_places[geoid] = agg
        if i % 100 == 0:
            print(f'  [{i:>3}/{len(places_in)}] processed; {len(out_places)} aggregated, '
                  f'{skipped} skipped, {low_conf} low-confidence')

    print(f'  Total: {len(out_places)} places, {skipped} skipped (no overlapping CHAS data), '
          f'{low_conf} low-confidence (coverage <{int(COVERAGE_WARN_THRESHOLD*100)}%), '
          f'{tenure_anchored} tenure-anchored to ACS DP04 owner/renter counts, '
          f'{tenure_unavailable} missing tenure anchor, '
          f'{anchored} fallback-capped down to ACS occupied')

    payload = {
        'meta': {
            'generated_at': utc_now(),
            'source_tract_chas': 'data/market/chas_tract_co.json',
            'source_membership': 'data/hna/place-tract-membership.json',
            'source_place_pop': 'data/hna/place-lehd.json (place_pop)',
            'source_tract_pop': 'data/market/acs_tract_metrics_co.json (pop)',
            'source_acs_tenure': 'data/hna/summary/*.json DP04_0046E owner-occupied and DP04_0047E renter-occupied',
            'method': 'Places in HUD\'s own CHAS place file (summary level 160) use that file directly: no tract '
                      'apportionment and no ACS anchoring (source "hud-place-file"). Places HUD does not publish use '
                      'tract apportionment: apportionment weight = min(1.0, max(share_of_tract_area, population_share)), '
                      'where population_share = place_pop × share_of_place_area / tract_pop. '
                      'The MAX matters: for a tract lying mostly inside a place, area-share wins, so this '
                      'is not population-share apportionment despite an earlier version of this string '
                      'saying so. Falls back to share_of_tract_area alone when population data is missing '
                      '(those places carry used_area_fallback). '
                      'NOTE max() is not a partition — summed over the places overlapping one tract it can '
                      'exceed 1, so place counts must not be summed statewide. '
                      'F28 fix — area-share alone under-counted small towns in large rural tracts ~70×. '
                      'Post-step: renter and owner household LEVELS are independently anchored to each place\'s '
                      'cached ACS DP04_0047E/DP04_0046E occupied-tenure counts when available, preserving '
                      'within-tenure CHAS AMI distributions and cost-burden rates (see tenure_anchor per place). '
                      'Profiles missing usable tenure fields keep the legacy ACS occupied cap as fallback.',
            'vintage_chas': tract_doc['meta'].get('vintage', 'unknown'),
            'vintage_tiger': membership_doc['meta'].get('vintage', 0),
            'count_places': len(out_places),
            'count_hud_place_file': hud_used,
            'source_hud_place': 'data/hna/source/chas/2019thru2023/place-160-Table7.csv (HUD CHAS 2019-2023, summary level 160)',
            'count_low_confidence': low_conf,
            'count_acs_anchored': anchored,
            'count_tenure_anchored': tenure_anchored,
            'count_tenure_anchor_unavailable': tenure_unavailable,
            'coverage_warn_threshold': COVERAGE_WARN_THRESHOLD,
        },
        'places': out_places,
    }
    os.makedirs(os.path.dirname(OUT_FILE), exist_ok=True)
    with open(OUT_FILE, 'w', encoding='utf-8') as f:
        json.dump(payload, f, indent=2, sort_keys=False)
    print(f'\n✓ Wrote {OUT_FILE}')
    print(f'  ({os.path.getsize(OUT_FILE):,} bytes)')

    # Spot-check: small towns that the area-weighting collapsed (New Castle,
    # Silt, Eagle, Gypsum) + big cities that should stay stable (Aurora,
    # Denver, Erie) to confirm no regression.
    print('\n── Spot checks (total HH = renter + owner) ──')
    for sample_geoid in ['0853395', '0870195', '0822200', '0833695',
                         '0824950', '0804000', '0820000', '0864255']:
        if sample_geoid in out_places:
            p = out_places[sample_geoid]
            s = p['summary']
            total_hh = s['total_renter_hh'] + s['total_owner_hh']
            print(f'  {sample_geoid} {p["name"][:22]:<22} '
                  f'total_HH={total_hh:>9,.0f}  '
                  f'renter_cb30={s["renter_cb30_share"]*100:>5.1f}%  '
                  f'src={p["source"]}')

    return 0


if __name__ == '__main__':
    sys.exit(main())
