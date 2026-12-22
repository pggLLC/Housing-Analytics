#!/usr/bin/env python3
"""scripts/hna/build_place_pages.py

Generate one static HTML page per Colorado place under places/{geoid}.html.

Each page surfaces a place-level dashboard:
  - Place name + containing county
  - CHAS rates (place-CHAS from TIGER spatial join, with fallback note)
  - Cross-county disclosure (if applicable)
  - HMDA county context (primary county's mortgage credit access)
  - HUD AMI tier rents (from HUD FMR for primary county)
  - Links back to the workflow tools (Deal Calculator, PMA)

Why
---
Per Phase 3 / C5 (comparison-review): give every CO place its own URL
with all the data we have. SEO + analyst-usability win. Pattern adapted
from striblab's per-city detail pages.

Implementation
--------------
String-substitution into a shared HTML template. Each generated page
embeds the place's data as JSON in a <script> tag so the page is
static + SEO-friendly, then a small client-side renderer fills in
the visual elements.

Output
------
    places/{geoid}.html        — 482 pages (one per place in place-chas.json)
    places/index.html          — alphabetical directory of all places

Usage
-----
    python3 scripts/hna/build_place_pages.py
    python3 scripts/hna/build_place_pages.py --limit 10     # debug subset
"""

from __future__ import annotations

import argparse
import html as html_lib
import json
import os
import sys
import re

REPO_ROOT = os.path.normpath(os.path.join(os.path.dirname(__file__), '..', '..'))
PLACE_CHAS    = os.path.join(REPO_ROOT, 'data', 'hna', 'place-chas.json')
CROSS_COUNTY  = os.path.join(REPO_ROOT, 'data', 'hna', 'cross-county-places.json')
REGISTRY      = os.path.join(REPO_ROOT, 'data', 'hna', 'geography-registry.json')
PHANTOM_ALIAS = os.path.join(REPO_ROOT, 'data', 'hna', 'place-phantom-aliases.json')
PERMITS       = os.path.join(REPO_ROOT, 'data', 'hna', 'permits.json')
OWNERSHIP_NEED = os.path.join(REPO_ROOT, 'data', 'hna', 'ownership-need.json')
LOCAL_PLAYERS = os.path.join(REPO_ROOT, 'data', 'market', 'local-players.json')
# 4% bond deals CHFA awarded outside its rounds (scripts/funding/build_funding_vs_need.mjs).
# The property list prints their homes but not who built them, so the card
# counts them apart from the groups that won awards.
FUNDING_VS_NEED = os.path.join(REPO_ROOT, 'data', 'derived', 'funding-vs-need.json')
COUNTY_NAMES_FILE = os.path.join(REPO_ROOT, 'data', 'co-county-boundaries.json')
PAGES_DIR     = os.path.join(REPO_ROOT, 'places')
TEMPLATE_FILE = os.path.join(PAGES_DIR, '_template.html')
INDEX_FILE    = os.path.join(PAGES_DIR, 'index.html')

def load_county_names() -> dict[str, str]:
    if not os.path.exists(COUNTY_NAMES_FILE):
        return {}
    with open(COUNTY_NAMES_FILE) as f:
        gj = json.load(f)
    out = {}
    for feat in gj.get('features', []):
        props = feat.get('properties', {})
        fips = props.get('GEOID') or props.get('FIPS')
        name = props.get('NAME')
        if fips and name:
            out[fips] = name
    return out


def load_template() -> str:
    if os.path.exists(TEMPLATE_FILE):
        with open(TEMPLATE_FILE) as f:
            return f.read()
    # Inline default template if file doesn't exist yet
    return DEFAULT_TEMPLATE


DEFAULT_TEMPLATE = '''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta name="theme-color" content="#096e65" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#0fd4cf" media="(prefers-color-scheme: dark)">
  <title>{{PLACE_NAME}} Housing Profile — COHO Analytics</title>
  <meta name="description" content="Housing data profile for {{PLACE_NAME}}, {{COUNTY_NAME}} County, Colorado: cost-burden by AMI tier, mortgage credit access, cross-county disclosure, and HUD AMI rent limits.">
  <meta property="og:title" content="{{PLACE_NAME}} Housing Profile — COHO Analytics">
  <meta property="og:description" content="LIHTC underwriting data for {{PLACE_NAME}}, {{COUNTY_NAME}} County, Colorado.">
  <link rel="stylesheet" href="../css/site-theme.css">
  <link rel="stylesheet" href="../css/layout.css">
  <link rel="stylesheet" href="../css/pages.css">
  <link rel="canonical" href="/places/{{PLACE_GEOID}}.html">

  <script src="../js/path-resolver.js"></script>
  <script src="../js/config.js"></script>
  <script src="../js/fetch-helper.js"></script>
  <script src="../js/data-service-portable.js"></script>
  <script defer src="../js/navigation.js"></script>
  <script defer src="../js/dark-mode-toggle.js"></script>

  <!-- Embedded place data (used by the renderer below) -->
  <script id="place-data" type="application/json">
{{PLACE_DATA_JSON}}
  </script>
{{PLACE_JSON_LD}}

  <style>
    .place-hero { padding: 2rem 1.5rem; background: linear-gradient(180deg, var(--bg2, #f5f6f8), var(--bg, #fff)); border-bottom: 1px solid var(--border); }
    .place-hero h1 { margin: 0; font-size: 1.8rem; }
    .place-hero .place-sub { color: var(--muted); margin-top: .25rem; }
    .place-grid { max-width: var(--page-max, 1920px); margin: 1.5rem auto; padding: 0 1.5rem; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(280px, 100%), 1fr)); gap: 1rem; }
    .place-card { background: var(--bg2); border: 1px solid var(--border); border-radius: 8px; padding: 1rem 1.25rem; }
    .place-card h2 { margin: 0 0 .5rem; font-size: 1.05rem; color: var(--accent, #096e65); }
    .place-stat { display: flex; justify-content: space-between; margin: .25rem 0; padding: .25rem 0; border-bottom: 1px dashed var(--border-soft, #e0e0e0); }
    .place-stat .label { color: var(--muted); font-size: .85rem; }
    .place-stat .value { font-weight: 600; font-variant-numeric: tabular-nums; }
    .place-stat .value.bad { color: var(--bad, #dc2626); }
    .place-stat .value.warn { color: var(--warn, #d97706); }
    .place-stat .value.good { color: var(--good, #16a34a); }
    .place-explain { margin-top: .75rem; font-size: .82rem; color: var(--muted); }
    .place-disclosure { margin: 1rem auto; max-width: var(--page-max, 1920px); padding: .75rem 1rem; background: rgba(59, 130, 246, .08); border: 1px solid rgba(59, 130, 246, .3); border-radius: 6px; font-size: .88rem; line-height: 1.5; }
    .place-tools { max-width: var(--page-max, 1920px); margin: 2rem auto; padding: 0 1.5rem; }
    .place-tools h2 { font-size: 1.1rem; margin-bottom: .5rem; }
    .place-tools a { display: inline-block; margin: .25rem .5rem .25rem 0; padding: .35rem .75rem; border: 1px solid var(--accent, #096e65); border-radius: 4px; color: var(--accent, #096e65); text-decoration: none; font-size: .88rem; }
    .place-tools a:hover { background: var(--accent, #096e65); color: #fff; }
    .place-source { max-width: var(--page-max, 1920px); margin: 2rem auto; padding: 0 1.5rem; font-size: .78rem; color: var(--muted); }
  </style>
</head>
<body>
  <header class="site-header"></header>

  <main id="main-content">
    <div class="place-hero">
      <div style="max-width: var(--page-max, 1920px); margin: 0 auto;">
        <div style="font-size:.78rem;color:var(--muted);text-transform:uppercase;letter-spacing:.05em;">
          Colorado · {{COUNTY_NAME}} County
        </div>
        <h1>{{PLACE_NAME}}</h1>
        <p class="place-sub">{{PLACE_SUBTITLE}}</p>
      </div>
    </div>

    <div id="placeDisclosure" class="place-disclosure" hidden></div>

    <div class="place-grid">
      <div class="place-card">
        <h2>Housing burden (CHAS)</h2>
        <div class="place-stat"><span class="label">Renter cost-burden (≥30%)</span><span class="value" id="psRenterCb30">—</span></div>
        <div class="place-stat"><span class="label">Renter severe (≥50%)</span><span class="value" id="psRenterCb50">—</span></div>
        <div class="place-stat"><span class="label">Owner cost-burden (≥30%)</span><span class="value" id="psOwnerCb30">—</span></div>
        <div class="place-stat"><span class="label">Renter households</span><span class="value" id="psRenterTotal">—</span></div>
        <div class="place-stat"><span class="label">Owner households</span><span class="value" id="psOwnerTotal">—</span></div>
      </div>
      <div class="place-card">
        <h2>Renters by income band (AMI, area median income)</h2>
        <div class="place-stat"><span class="label">≤30% AMI</span><span class="value" id="psTierLte30">—</span></div>
        <div class="place-stat"><span class="label">31-50% AMI</span><span class="value" id="psTier3150">—</span></div>
        <div class="place-stat"><span class="label">51-80% AMI</span><span class="value" id="psTier5180">—</span></div>
        <div class="place-stat"><span class="label">81-100% AMI</span><span class="value" id="psTier81100">—</span></div>
        <div class="place-stat"><span class="label">&gt;100% AMI</span><span class="value" id="psTier100p">—</span></div>
      </div>
      <div class="place-card">
        <h2>Housing production vs need (Census BPS)</h2>
        <div class="place-stat"><span class="label">Permitted units (5-yr avg)</span><span class="value" id="psPermitsAvg">—</span></div>
        <div class="place-stat"><span class="label">&nbsp;&nbsp;single-family</span><span class="value" id="psPermitsSf">—</span></div>
        <div class="place-stat"><span class="label">&nbsp;&nbsp;multifamily (2+ units)</span><span class="value" id="psPermitsMf">—</span></div>
        <div class="place-stat"><span class="label">Projected growth need (10-yr DOLA, growth only)</span><span class="value" id="psNeedAnnual">—</span></div>
        <div class="place-stat"><span class="label">Permits ÷ growth need</span><span class="value" id="psNeedRatio">—</span></div>
        <p id="psPermitsNote" style="display:none;margin:.6rem 0 0;font-size:.8rem;color:var(--muted);line-height:1.45"></p>
      </div>
      <div class="place-card" id="psOwnershipCard" hidden>
        <h2>Affordable Ownership Need</h2>
        <div class="place-stat"><span class="label">Tenure strategy</span><span class="value" id="psOwnRecommendation">—</span></div>
        <div class="place-stat"><span class="label">Rental pressure</span><span class="value" id="psOwnRentalPressure">—</span></div>
        <div class="place-stat"><span class="label">Ownership pressure</span><span class="value" id="psOwnOwnershipPressure">—</span></div>
        <div class="place-stat"><span class="label">Renters who might buy</span><span class="value" id="psOwnFitBase">—</span></div>
        <p class="place-explain">Screening estimate only. <a href="../housing-needs-assessment.html?type={{PLACE_TYPE}}&geoid={{PLACE_GEOID}}#hnaAffordableOwnershipNeed">Full HNA section</a> · <a href="../docs/methodology/AFFORDABLE-OWNERSHIP-METHODOLOGY.md">Methodology</a></p>
      </div>
      <div class="place-card">
        <h2>Methodology</h2>
        <div class="place-stat"><span class="label">CHAS vintage</span><span class="value" id="psChasVintage">—</span></div>
        <div class="place-stat"><span class="label">Spatial source</span><span class="value" id="psSource">—</span></div>
        <div class="place-stat"><span class="label">Apportionment</span><span class="value" id="psChasMethod">—</span></div>
        <div class="place-stat"><span class="label">Underlying tracts</span><span class="value" id="psTracts">—</span></div>
        <div class="place-stat"><span class="label">Coverage</span><span class="value" id="psCoverage">—</span></div>
        <p id="psChasWarning" class="place-explain" role="note" hidden></p>
      </div>
    </div>

    <div class="place-tools">
      <h2>Continue your analysis</h2>
      <a href="../deal-market-analysis.html?fips={{PLACE_GEOID}}&geoType=place&auto=1">Full market study (members) →</a>
      <a href="../deal-calculator.html?geoid={{PLACE_GEOID}}">Open the deal calculator →</a>
      <a href="../housing-needs-assessment.html?type={{PLACE_TYPE}}&geoid={{PLACE_GEOID}}">View the housing needs assessment →</a>
    </div>

    <div class="place-source">
      Source: HUD CHAS 2019-2023 + TIGER 2024 spatial join. Building permits: U.S. Census Building Permits Survey (annual place files). Housing-need projections: Colorado State Demography Office (DOLA). Data refreshed by automated workflows.
      <br>
      Data vintage: HUD CHAS 2019-2023 + TIGER 2024 + Census BPS 2016-2025.
    </div>
  </main>

  <script>
    (function () {
      var data = JSON.parse(document.getElementById('place-data').textContent);
      function fmt(v) { return v == null ? '—' : Math.round(v).toLocaleString(); }
      function pct(v) { return v == null ? '—' : (v * 100).toFixed(1) + '%'; }
      function setV(id, v) { var el = document.getElementById(id); if (el) el.textContent = v; }
      function setVc(id, v, severityClass) {
        var el = document.getElementById(id);
        if (!el) return;
        el.textContent = v;
        el.className = 'value' + (severityClass ? ' ' + severityClass : '');
      }
      // Under {{MIN_HH}} households a tract-apportioned rate is noise, so
      // none is printed (the same floor as the HNA scorecard).
      var MIN_HH = Number('{{MIN_HH}}');
      var FEW = 'Too few households for a rate';
      var fewRenters = !(data.summary.total_renter_hh >= MIN_HH);
      var fewOwners = !(data.summary.total_owner_hh >= MIN_HH);
      var sev30 = data.summary.renter_cb30_share >= 0.5 ? 'bad' : data.summary.renter_cb30_share >= 0.35 ? 'warn' : 'good';
      var sev50 = data.summary.renter_cb50_share >= 0.25 ? 'bad' : data.summary.renter_cb50_share >= 0.15 ? 'warn' : 'good';
      setVc('psRenterCb30', fewRenters ? FEW : pct(data.summary.renter_cb30_share), fewRenters ? '' : sev30);
      setVc('psRenterCb50', fewRenters ? FEW : pct(data.summary.renter_cb50_share), fewRenters ? '' : sev50);
      setV('psOwnerCb30',  fewOwners ? FEW : pct(data.summary.owner_cb30_share));
      setV('psRenterTotal', fmt(data.summary.total_renter_hh));
      setV('psOwnerTotal',  fmt(data.summary.total_owner_hh));
      var tiers = data.renter_hh_by_ami || {};
      setV('psTierLte30',  fmt(tiers.lte30  && tiers.lte30.total));
      setV('psTier3150',   fmt(tiers['31to50']  && tiers['31to50'].total));
      setV('psTier5180',   fmt(tiers['51to80']  && tiers['51to80'].total));
      setV('psTier81100',  fmt(tiers['81to100'] && tiers['81to100'].total));
      setV('psTier100p',   fmt(tiers['100plus'] && tiers['100plus'].total));
      (function () {
        var own = data.ownership_need;
        var card = document.getElementById('psOwnershipCard');
        if (!own || !card) return;
        function tierClass(tier) {
          return tier === 'High' ? 'bad' : tier === 'Moderate' ? 'warn' : tier === 'Low' ? 'good' : '';
        }
        card.hidden = false;
        setV('psOwnRecommendation', own.recommendation || 'Verify locally');
        // Overcrowding can lift the rental pressure tier, never lower it (3 Dec 2026); the card says when it did.
        setVc('psOwnRentalPressure', (own.rental_pressure_tier || 'Verify locally') +
          (own.rental_pressure_raised_by_crowding && own.overcrowding_rate != null ? ' (raised by crowding: ' + (own.overcrowding_rate * 100).toFixed(1) + '% of homes have more than one person per room)' : ''),
          tierClass(own.rental_pressure_tier));
        setVc('psOwnOwnershipPressure', own.ownership_pressure_tier || 'Verify locally', tierClass(own.ownership_pressure_tier));
        setV('psOwnFitBase', fmt(own.moderate_income_renter_households) + ' renter households earning 51–100% of area median income');
      })();
      var chasMeta = data.chas_meta || {};
      var chasMethods = {
        'hud-place-file': {
          label: 'HUD place data',
          detail: 'No splitting from census tracts.'
        },
        'population-apportionment': {
          label: 'Population-share',
          detail: 'This record uses population-share apportionment.'
        },
        'area-apportionment': {
          label: 'Area-share fallback',
          detail: 'Population data was unavailable, so this record uses the less-reliable area-share fallback.'
        },
        'rate-only-fallback': {
          label: 'Rate-only fallback',
          detail: 'Tract CHAS rates were applied without household-count apportionment; this fallback estimate is less reliable.'
        }
      };
      var chasMethod = chasMethods[data.source] || {
        label: 'Method not available',
        detail: 'Apportionment method is not available; verify this place estimate before use.'
      };
      var coverageThreshold = Number(chasMeta.coverage_warn_threshold);
      var coverageShare = Number(data.coverage_share);
      var lowCoverage = data.low_confidence === true ||
        (Number.isFinite(coverageShare) && Number.isFinite(coverageThreshold) && coverageShare < coverageThreshold);
      setV('psChasVintage', chasMeta.vintage_chas || 'Not available');
      var hudPlace = data.source === 'hud-place-file';
      setV('psSource', hudPlace ? 'HUD CHAS place file' : 'TIGER 2024 tract join');
      setV('psChasMethod', chasMethod.label);
      setV('psTracts', data.tract_count);
      setV('psCoverage', hudPlace ? 'Whole place' : (data.coverage_share * 100).toFixed(1) + '%');
      var chasWarning = document.getElementById('psChasWarning');
      if (chasWarning) {
        chasWarning.textContent = 'Place-level HUD CHAS ' + (chasMeta.vintage_chas || 'vintage not available') +
          (hudPlace ? ' figures, as HUD publishes them for this place. ' : ' figures are apportioned from tract data, not measured directly. ') +
          chasMethod.detail +
          (lowCoverage
            ? ' Low coverage: matched tracts cover ' + (coverageShare * 100).toFixed(1) +
              '% of the place, below the ' + (coverageThreshold * 100).toFixed(0) + '% warning threshold.'
            : '');
        chasWarning.hidden = false;
      }
      // Housing production vs need (Census BPS permits + DOLA projections).
      // Permits are place-level BPS only — a missing record (typical for
      // CDPs) must never be backfilled with county numbers.
      (function () {
        var note = document.getElementById('psPermitsNote');
        function say(msg) { if (note) { note.textContent = msg; note.style.display = 'block'; } }
        function one(v) { return v == null ? '—' : (Math.abs(v) < 10 ? Math.round(v * 10) / 10 : Math.round(v)).toLocaleString(); }
        var p = data.permits;
        if (!p) {
          var cn = data.county_name && data.county_name !== 'Unknown' ? data.county_name + ' County' : 'the county';
          if (data.geo_type === 'cdp') {
            say(data.name + ' is an unincorporated community (CDP): building permits are issued by ' + cn +
                ', so the Census Building Permits Survey has no separate record for it. See the county view of the HNA dashboard for county-wide production.');
          } else {
            say('No Census Building Permits Survey record for this jurisdiction — permits may be issued by ' + cn +
                ' or the community may not report to BPS.');
          }
          return;
        }
        var avg = p.avg_annual_total_5yr || {};
        setV('psPermitsAvg', avg.value == null ? '—' : one(avg.value) + ' units/yr');
        setV('psPermitsSf', one((p.avg_annual_sf_5yr || {}).value));
        setV('psPermitsMf', one((p.avg_annual_mf_5yr || {}).value));
        var pvn = p.production_vs_need;
        if (!pvn || pvn.annual_need_10yr_dola == null) {
          say('Permits: Census BPS annual survey (' + (avg.window || 'recent years') + '). No DOLA need projection is available for this community.');
          return;
        }
        setV('psNeedAnnual', one(pvn.annual_need_10yr_dola) + ' units/yr');
        var r = pvn.ratio_recent_production_to_10yr_need;
        if (r != null) {
          setVc('psNeedRatio', (r > 99 ? '>99' : r.toFixed(2)) + '×', r >= 1 ? 'good' : r >= 0.5 ? 'warn' : 'bad');
          // "more than covers" read as "no shortage" in towns with a backlog (1 Dec 2026 head-to-head, Pagosa at 0.5%
          // vacancy): this compares against growth only, so it says so.
          var closes = r >= 1 ? 'keeps pace with' : 'covers only ' + Math.round(r * 100) + '% of';
          var needExplain = pvn.need_method === 'place_permit_blend'
            ? 'Need is this community\\'s own projection — the county DOLA forecast downscaled by a 50/50 blend of its household share and its share of county building permits' +
              (pvn.blended_share_used != null ? ' (blended share ' + Math.round(pvn.blended_share_used * 100) + '%)' : '') +
              ''
            : 'Need is the county DOLA projection scaled to this community\\'s share of county households (' +
              Math.round((pvn.county_share_used || 0) * 100) + '%)';
          say('At the recent pace (' + one(avg.value) + ' permitted units/yr, ' + (avg.window || '') + '), production ' + closes +
              ' the projected growth need of ' + one(pvn.annual_need_10yr_dola) + ' units/yr over the 10 years from ' + pvn.need_base_year +
              '. ' + needExplain + '; it counts growth only, not today\'s shortage, so keeping pace does not mean there is no shortage. ' +
              // Need-vs-market audit F2 + F3 (paul card 20 Dec 2026): this growth figure is not the needs assessment's
              // 10-year count (2026 to 2036, which adds today's shortage, homes that wear out and rent limits that may
              // end), and permits count homes at every price.
              'It is not the needs assessment\'s 10-year count of homes needed, 2026 to 2036, which adds today\'s shortage, homes that wear out and rent limits that may end. ' +
              'Permits count homes at every price, mostly market rate, so this says nothing about homes for lower-income households.');
        } else {
          setV('psNeedRatio', 'n/a');
          say('DOLA projects little or no household growth for this area, so a production-to-need ratio is not meaningful. Recent permitting: ' +
              one(avg.value) + ' units/yr (' + (avg.window || '') + ').');
        }
      })();
      // Cross-county disclosure
      if (data.cross_county && data.cross_county.all_counties && data.cross_county.all_counties.length > 1) {
        var disc = document.getElementById('placeDisclosure');
        if (disc) {
          var others = data.cross_county.all_counties.slice(1).map(function (c) {
            return c.name + ' (~' + Number(c.population).toLocaleString() + ' pop)';
          }).join(', ');
          disc.innerHTML = '<strong>⚠ Cross-county jurisdiction.</strong> ' + data.name +
            ' spans ' + data.cross_county.all_counties.length + ' counties. Primary: ' +
            data.cross_county.all_counties[0].name + '. Also touches: ' + others +
            '. HUD AMI is per-county — verify the parcel\\'s actual county before relying on tier rents.';
          disc.hidden = false;
        }
      }
    })();
  </script>
</body>
</html>
'''


# Below this many renter (or owner) households a tract-apportioned rate is
# noise ("Carbonate ~2 households, 40.0%"), so no rate is printed. The HNA
# scorecard uses the same floor (SCORECARD_MIN_RENTER_HH in hna-renderers.js).
MIN_HH_FOR_RATE = 50


def acs_burden(geoid: str):
    """The Census survey's renter burden rate for a place (ACS 2020-2024, DP04 GRAPI), as every other page leads
    with it (Home, free report, Recommendation, Housing needs): the jurisdiction digest's pct_cost_burdened, or None
    where the digest has none or withholds it under its renter floor (figure check 21 Dec 2026, fix 7)."""
    p = os.path.join(REPO_ROOT, 'data', 'hna', 'jurisdiction-metrics-digest', f'{geoid}.json')
    try:
        with open(p) as f:
            m = (json.load(f).get('metrics') or {}).get('pct_cost_burdened') or {}
    except (OSError, ValueError):
        return None
    v = m.get('value')
    if not isinstance(v, (int, float)) or m.get('denominator_floor_applied'):
        return None
    d = m.get('denominator')
    if isinstance(d, (int, float)) and d < (m.get('min_denominator') or MIN_HH_FOR_RATE):
        return None
    return float(v)


def build_subtitle(place_chas: dict, cross_county: dict | None, place_name: str = '', acs_rate=None) -> str:
    """The page's opening line: one sentence on what the page answers (first-screen
    sweep, paul 26 Nov 2026: "the message on every page"). It names the place, the
    households, and the share of renters paying 30% or more of income for housing,
    with the source in words. Under MIN_HH_FOR_RATE renter households no rate is
    printed (tract-apportioned noise)."""
    rec = place_chas
    renters = rec['summary']['total_renter_hh'] or 0
    total = renters + (rec['summary']['total_owner_hh'] or 0)
    cb30 = rec['summary']['renter_cb30_share'] or 0
    name = place_name or 'this place'
    bits = []
    # Households living here, not households in need (1 Dec 2026 head-to-head: "Housing need in Fruita: about 5,273
    # households" read as 5,273 households in need on every place page).
    if total > 0:
        bits.append(f"about {int(round(total)):,} households live here")
    # Figure check 21 Dec 2026, fix 7 (paul 22 Dec, "go on the figure fixes"): the first sentence leads with the Census
    # survey's rate, as Home, the free report and the Recommendation do, and names HUD's rate second, as the card
    # below shows it. Where the Census rate is missing or withheld, HUD's rate leads, named, as before.
    hud_ok = cb30 > 0 and renters >= MIN_HH_FOR_RATE
    if acs_rate is not None:
        bits.append(f"{acs_rate:.1f}% of renters pay 30% or more of their income for housing (Census survey, 2020 to 2024"
                    + (f"; HUD\u2019s count for 2019 to 2023, in the card below, puts it at {cb30*100:.1f}%)" if hud_ok else ")"))
    elif hud_ok:
        bits.append(f"{cb30*100:.1f}% of renters pay 30% or more of their income for housing "
                    "(the U.S. Department of Housing and Urban Development\u2019s count of households by income and housing cost, 2019 to 2023)")
    line = f"{name}: " + ', and '.join(bits) + '.' if bits else f"Housing need in {name}, Colorado."
    if cross_county and len(cross_county.get('all_counties', [])) > 1:
        line += ' This place spans more than one county.'
    return line


def find_lat_lon(geoid: str, registry: dict) -> tuple[float, float]:
    """Try to derive a centroid lat/lon. Registry doesn't always have it;
    return None,None if unknown so the URL just omits the params."""
    for g in registry.get('geographies', []):
        if g.get('geoid') == geoid:
            if 'lat' in g and 'lon' in g:
                return g['lat'], g['lon']
    return None, None


def json_ld_script(value: dict) -> str:
    payload = json.dumps(value, separators=(',', ':')).replace('</', '<\\/')
    return f'  <script type="application/ld+json">{payload}</script>\n'


def build_place_json_ld(geoid: str, data_payload: dict, place_name: str, county_name: str) -> str:
    url = f'https://cohoanalytics.com/places/{geoid}.html'
    place_id = f'{url}#place'
    dataset_id = f'{url}#dataset'
    graph = [
        {
            '@type': 'Place',
            '@id': place_id,
            'name': f'{place_name}, Colorado',
            'identifier': geoid,
            'url': url,
            'containedInPlace': {
                '@type': 'AdministrativeArea',
                'name': f'{county_name} County, Colorado',
            } if county_name and county_name != 'Unknown' else {
                '@type': 'AdministrativeArea',
                'name': 'Colorado',
            },
        }
    ]
    if data_payload.get('summary') or data_payload.get('renter_hh_by_ami') or data_payload.get('owner_hh_by_ami'):
        graph.append({
            '@type': 'Dataset',
            '@id': dataset_id,
            'name': f'{place_name} Housing Profile',
            'description': (
                f'Housing needs and affordability profile for {place_name}, Colorado, '
                'including CHAS cost-burden estimates and AMI tier context.'
            ),
            'url': url,
            'creator': {'@id': 'https://cohoanalytics.com/#organization'},
            'spatialCoverage': {'@id': place_id},
            'temporalCoverage': '2019/2024',
            'isBasedOn': [
                'https://www.huduser.gov/portal/datasets/cp.html',
                'https://www.census.gov/geographies/mapping-files/time-series/geo/tiger-line-file.html',
            ],
        })
    return json_ld_script({'@context': 'https://schema.org', '@graph': graph})


def generate_page(
    geoid: str,
    place_chas: dict,
    cross_county_doc: dict,
    registry: dict,
    county_names: dict,
    template: str,
    place_chas_meta: dict | None = None,
    permits_doc: dict | None = None,
    ownership_doc: dict | None = None,
    players_doc: dict | None = None,
) -> str:
    place_name = place_chas.get('name') or geoid
    # Extract county FIPS from underlying tracts if present
    county_fips = None
    geo_type = None
    if place_chas.get('renter_hh_by_ami'):
        # Look at first tract in containment if available; otherwise we
        # don't have direct access from place-chas alone.
        pass
    # Fallback: registry's containingCounty
    for g in registry.get('geographies', []):
        if g.get('geoid') == geoid:
            county_fips = g.get('containingCounty')
            geo_type = g.get('type')
            break
    county_name = county_names.get(county_fips or '', 'Unknown') if county_fips else 'Unknown'

    cross_county = (cross_county_doc.get('places') or {}).get(geoid)
    lat, lon = find_lat_lon(geoid, registry)

    # Place data for the embedded JSON
    data_payload = dict(place_chas)
    chas_meta = place_chas_meta or {}
    data_payload['chas_meta'] = {
        'vintage_chas': chas_meta.get('vintage_chas'),
        'coverage_warn_threshold': chas_meta.get('coverage_warn_threshold'),
    }
    data_payload['geoid'] = geoid
    data_payload['county_fips'] = county_fips
    data_payload['county_name'] = county_name
    data_payload['geo_type'] = geo_type
    if cross_county:
        data_payload['cross_county'] = cross_county
    # BPS permits (production vs need). Only permit-issuing municipalities
    # appear in permits.json — a missing entry for a CDP is by design
    # (permits issued by the county), NOT a data gap to paper over with
    # county figures (see feedback_place_vs_county_masking).
    if permits_doc:
        permit_rec = (permits_doc.get('places') or {}).get(geoid)
        if permit_rec:
            data_payload['permits'] = permit_rec
            data_payload['permits_years'] = permits_doc.get('years')
    if players_doc:
        players = local_players_payload(geoid, county_fips, players_doc, BOND_DEALS)
        if players:
            data_payload['local_players'] = players
    if ownership_doc:
        ownership_rec = (ownership_doc.get('records') or {}).get(geoid)
        if ownership_rec:
            # Same engine as the live HNA section: js/hna/hna-ownership-need.js,
            # computed by build_jurisdiction_metrics_digest.mjs.
            data_payload['ownership_need'] = ownership_rec

    place_type = 'cdp' if (' (cdp)' in place_name.lower() or 'cdp' in (place_name or '').lower()) else 'place'

    subtitle = build_subtitle(place_chas, cross_county, place_name, acs_burden(geoid))

    replacements = {
        '{{MIN_HH}}':         str(MIN_HH_FOR_RATE),
        '{{PLACE_GEOID}}':    geoid,
        '{{PLACE_NAME}}':     html_lib.escape(place_name, quote=True),
        '{{COUNTY_NAME}}':    html_lib.escape(county_name, quote=True),
        '{{PLACE_SUBTITLE}}': html_lib.escape(subtitle, quote=True),
        '{{PLACE_TYPE}}':     place_type,
        '{{LAT}}':            str(lat) if lat is not None else '',
        '{{LON}}':            str(lon) if lon is not None else '',
        '{{PLACE_DATA_JSON}}': json.dumps(data_payload, indent=2),
        '{{PLACE_JSON_LD}}':  build_place_json_ld(geoid, data_payload, place_name, county_name),
    }
    html = template
    for k, v in replacements.items():
        html = html.replace(k, str(v))
    return html


# Owner types grouped for the public card (scripts/market/build_local_players.py OWNER_TYPES).
LAND_GROUPS = [
    ('public', 'Public bodies', {'federal', 'state', 'tribal', 'county', 'municipal', 'school', 'special_district', 'housing_authority'}),
    ('companies', 'Companies', {'business', 'utility'}),
    ('nonprofits', 'Nonprofits, churches and HOAs', {'nonprofit', 'religious', 'hoa'}),
    ('people', 'People and family trusts', {'individual', 'trust'}),
    # Records with no owner name, and owners past the largest ones the parcel query
    # returns: acreage with no owner type. Shown as its own group, never folded into people.
    ('unsorted', 'Owner not given or not sorted', {'unknown'}),
]


BOND_DEALS: list = []


def _town_key(s) -> str:
    return re.sub(r'[^a-z]', '', (s or '').lower())


def bond_deals_payload(scope: str, name: str | None, county_fips: str | None, deals: list) -> dict | None:
    """4% bond deals outside the rounds in the same area the developer counts cover."""
    if scope == 'town':
        mine = [d for d in deals if _town_key(d.get('city')) and _town_key(d.get('city')) == _town_key(name)]
    else:
        mine = [d for d in deals if d.get('county_fips') == county_fips]
    if not mine:
        return None
    homes = [d['homes'] for d in mine if d.get('homes') is not None]
    return {'deals': len(mine), 'homes': sum(homes) if homes else None,
            'first_year': min(d['award_year'] for d in mine), 'last_year': max(d['award_year'] for d in mine)}


def local_players_payload(geoid: str, county_fips: str | None, doc: dict, bond_deals: list | None = None) -> dict | None:
    """The basic who-works-here card: the town's own counts where it has them, else its county's."""
    areas = doc.get('areas') or {}
    town = areas.get(geoid)
    county = areas.get(county_fips or '')
    if not town and not county:
        return None
    base = town or county
    dev_src = town if town and (town.get('developers') or {}).get('organisations') else county or town
    land_src = town if town and town.get('land') else county
    land = None
    if land_src and land_src.get('land'):
        L = land_src['land']
        total = (L.get('acres') or 0)
        if total > 0:
            groups = []
            for key, label, types in LAND_GROUPS:
                acres = sum(t['acres'] for t in L.get('by_type', []) if t['type'] in types)
                if key == 'unsorted':
                    acres += L.get('smaller_owners_acres') or 0
                share = round(100 * acres / total, 1)
                if share >= 0.5:
                    groups.append({'key': key, 'label': label, 'share': share})
            land = {'scope': 'town' if land_src is town else 'county', 'received': L.get('county_record_received'), 'groups': groups}
    dev_scope = 'town' if dev_src is town else 'county'
    out = {
        'built': (doc.get('meta') or {}).get('built'),
        'county_name': (county or base).get('name'),
        'developers': (dev_src or {}).get('developers'),
        'developers_scope': dev_scope,
        'providers': {
            'housing_authorities': ((county or base).get('providers') or {}).get('housing_authorities') or [],
            'housing_nonprofits': ((town if town and (town.get('providers') or {}).get('housing_nonprofits') else county or base).get('providers') or {}).get('housing_nonprofits') or 0,
        },
        'providers_scope': 'town' if town and (town.get('providers') or {}).get('housing_nonprofits') else 'county',
        'land': land,
        'land_unavailable_reason': None if land else (county or base).get('land_unavailable_reason'),
    }
    bd = bond_deals_payload(dev_scope, (dev_src or {}).get('name'), county_fips, bond_deals or [])
    if bd:
        out['bond_deals'] = bd
    return out


def build_index(places: list[tuple[str, str, str]], template_dir: str) -> str:
    """places = [(geoid, name, county_name), ...] sorted alphabetically."""
    rows = '\n'.join(
        f'  <li><a href="{g}.html">{n}</a> <span class="muted">— {c} County</span></li>'
        for g, n, c in places
    )
    return f'''<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>Colorado Places — COHO Analytics</title>
  <meta name="description" content="Index of all Colorado places with housing data profiles.">
  <link rel="icon" href="../favicon.svg" type="image/svg+xml">
  <script>try {{ var s = localStorage.getItem('coho-analytics-scheme'); if (s === 'dark' || s === 'light') document.documentElement.classList.add(s + '-mode'); }} catch (e) {{}}</script>
  <link rel="stylesheet" href="../hub/palette.css">
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,600;9..144,700&display=swap">
  <link rel="stylesheet" href="../hub/shell.css">
  <link rel="stylesheet" href="../hub/visual-pass.css">
  <link rel="stylesheet" href="../hub/templates.css">
  <link rel="stylesheet" href="../hub/look.css">
  <link rel="stylesheet" href="../hub/profile.css">
  <link rel="stylesheet" href="../hub/type-scale.css">
  <script src="../js/path-resolver.js"></script>
  <script src="../js/config.js"></script>
  <script defer src="../js/glossary.js"></script>
</head>
<body data-menu="places">
  <a class="skip-link" href="#main-content">Skip to content</a>
  <header class="site-header">
    <a class="brand" href="../index.html">COHO Analytics</a>
    <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="site-nav">Menu</button>
    <nav id="site-nav" class="site-nav" aria-label="Main"></nav>
    <button class="theme-toggle" type="button" aria-pressed="false" aria-label="Switch to dark mode">Dark</button>
  </header>
  <main id="main-content" class="profile place-index">
    <header class="page-head">
      <nav class="crumbs" aria-label="Breadcrumb"><ol><li><a href="../index.html">Home</a></li><li><a href="../places-hub.html#/places">Town or county</a></li><li><span aria-current="page">Place profiles</span></li></ol></nav>
      <h1>Colorado places ({len(places)})</h1>
      <p class="place-sub">Per-place housing data profiles. Each page surfaces CHAS cost-burden,
      cross-county jurisdiction status, and links into the Deal calculator and the Market check.</p>
    </header>
    <ul>
{rows}
    </ul>
  </main>
  <footer class="site-footer">
    <p class="footer-terms">COHO Analytics is free to use and offered as-is, with no warranty. It isn’t legal, tax or financial advice, and pggLLC isn’t liable for what you do with it. Using the site means you accept the terms.</p>
    <p class="footer-links"><a class="footer-link" href="../terms-of-use.html">Terms of use</a> <a class="footer-link" href="../privacy-policy.html">Privacy</a> <a class="footer-link" href="../about.html">About this site</a> <a class="footer-link" href="../methods.html#how-we-check">How we check our figures</a> <a class="footer-link" href="../sitemap.html">Site map</a> <a class="footer-link" data-feedback href="https://docs.google.com/forms/d/e/1FAIpQLSfC1m7Y1_b3VL_U9rOg8f0nIE14RVg8qm4gvhQaG2Qw8vVOdw/viewform">Questions or feedback</a> <a class="footer-link" href="https://docs.google.com/forms/d/e/1FAIpQLSfC1m7Y1_b3VL_U9rOg8f0nIE14RVg8qm4gvhQaG2Qw8vVOdw/viewform" data-h="bW9jLnNjaXR5bGFuYW9ob2NAb2ZuaTpvdGxpYW0=" data-l="bW9jLnNjaXR5bGFuYW9ob2NAb2ZuaQ==">Email us</a> <a class="footer-link" href="https://translate.google.com/translate?sl=en&tl=es&hl=es&u=https%3A%2F%2Fcohoanalytics.com%2Fplaces%2Findex.html" lang="es" title="Español: traducción automática de Google">Español</a> <a class="footer-link" href="https://members.cohoanalytics.com/">Member sign in</a></p>
    <p>Developed and maintained by <a class="footer-link" href="https://pggllc.org">pggLLC</a>.</p>
  </footer>
  <!-- The hub's menu on this page: hub/page-chrome.js stands in for the hubs' router, hub/nav.js draws the menus. -->
  <script>window.LAB_ROOT = '../';</script>
  <script src="../hub/lab-config.js"></script>
  <script src="../hub/page-chrome.js"></script>
  <script src="../hub/nav.js"></script>
</body>
</html>
'''


def main() -> int:
    p = argparse.ArgumentParser()
    p.add_argument('--limit', type=int, default=None, help='Generate at most N pages (for testing)')
    args = p.parse_args()

    if not os.path.exists(PLACE_CHAS):
        print(f'ERROR: {PLACE_CHAS} not found. Run scripts/hna/build_place_chas.py first.',
              file=sys.stderr)
        return 1

    with open(PLACE_CHAS) as f:
        place_chas_doc = json.load(f)
    cross_county_doc = {}
    if os.path.exists(CROSS_COUNTY):
        with open(CROSS_COUNTY) as f:
            cross_county_doc = json.load(f)
    registry = {}
    if os.path.exists(REGISTRY):
        with open(REGISTRY) as f:
            registry = json.load(f)
    permits_doc = None
    if os.path.exists(PERMITS):
        with open(PERMITS) as f:
            permits_doc = json.load(f)
    else:
        print(f'WARN: {PERMITS} not found — pages will show no permit data. '
              f'Run scripts/hna/build_permits.py first.', file=sys.stderr)
    ownership_doc = None
    if os.path.exists(OWNERSHIP_NEED):
        with open(OWNERSHIP_NEED) as f:
            ownership_doc = json.load(f)
    else:
        print(f'WARN: {OWNERSHIP_NEED} not found — pages will show no ownership-need card data. '
              f'Run npm run build:jurisdiction-metrics-digest first.', file=sys.stderr)
    global BOND_DEALS
    if os.path.exists(FUNDING_VS_NEED):
        with open(FUNDING_VS_NEED) as f:
            BOND_DEALS = (json.load(f).get('meta') or {}).get('bond_deals_outside_rounds') or []
    players_doc = None
    if os.path.exists(LOCAL_PLAYERS):
        with open(LOCAL_PLAYERS) as f:
            players_doc = json.load(f)
    else:
        print(f'WARN: {LOCAL_PLAYERS} not found — pages will show no who-works-here card. '
              f'Run scripts/market/build_local_players.py first.', file=sys.stderr)
    county_names = load_county_names()
    template = load_template()
    os.makedirs(PAGES_DIR, exist_ok=True)
    # Write the template alongside generated pages so it's discoverable
    if not os.path.exists(TEMPLATE_FILE):
        with open(TEMPLATE_FILE, 'w') as f:
            f.write(DEFAULT_TEMPLATE)

    places_items = list(place_chas_doc.get('places', {}).items())
    if args.limit:
        places_items = places_items[: args.limit]

    print(f'Generating {len(places_items)} place pages...')
    written = 0
    index_rows = []
    for geoid, rec in places_items:
        html = generate_page(
            geoid, rec, cross_county_doc, registry, county_names, template,
            place_chas_meta=place_chas_doc.get('meta') or {},
            permits_doc=permits_doc,
            ownership_doc=ownership_doc,
            players_doc=players_doc,
        )
        out_path = os.path.join(PAGES_DIR, f'{geoid}.html')
        with open(out_path, 'w', encoding='utf-8') as f:
            f.write(html)
        written += 1
        # Build index data
        county_fips = None
        for g in registry.get('geographies', []):
            if g.get('geoid') == geoid:
                county_fips = g.get('containingCounty')
                break
        county_name = county_names.get(county_fips or '', '?') if county_fips else '?'
        index_rows.append((geoid, rec.get('name') or geoid, county_name))

    print(f'  ✓ {written} place pages written to {PAGES_DIR}/')

    # Generate the index
    index_rows.sort(key=lambda r: r[1].lower())
    index_html = build_index(index_rows, PAGES_DIR)
    with open(INDEX_FILE, 'w', encoding='utf-8') as f:
        f.write(index_html)
    print(f'  ✓ Index at {INDEX_FILE} ({len(index_rows)} entries)')
    return 0


if __name__ == '__main__':
    sys.exit(main())
