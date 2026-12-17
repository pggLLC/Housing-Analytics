# `js/hna/hna-renderers.js`

hna-renderers.js
Responsibility: DOM render functions for Housing Needs Assessment.
Dependencies: window.HNAState, window.HNAUtils
Exposes: window.HNARenderers

## Symbols

### `_setHomeValueCardLabel(text)`

Set the home value card's heading (the .k beside #statHomeValue).

### `escHtml(v)`

escHtml — escape a string for safe insertion into innerHTML.
@param {*} v - value to escape
@returns {string}

### `safeUrl(url)`

safeUrl — returns the URL if it uses an http(s) scheme; otherwise returns '#'.
Prevents javascript: and data: URL injection in href attributes.
@param {string} url
@returns {string}

### `_resolveAnchor(href)`

Same-page anchor -> the page that actually defines it.

The generated assessment views (scripts/hna/build_hna_views.py) each carry
a subset of the sections, and these hrefs come from JS constants, not from
the markup — so a tile pointing at a section that view dropped is a dead
click that editing the HTML cannot fix. Each view publishes
window.HNA_VIEW_ANCHORS; the canonical page publishes none and is
unaffected.

### `chartTheme()`

Returns a color palette object keyed to CSS custom properties.
Used by all Chart.js instances for consistent theming.

### `makeChart(ctx, config)`

makeChart — create or recreate a Chart.js chart on a canvas context.
Destroys any existing chart registered under the same canvas id so that
repeated calls do not leak Chart instances.

@param {CanvasRenderingContext2D} ctx - 2D context from canvas.getContext('2d')
@param {object} config - Chart.js configuration object
@returns {Chart} The new Chart instance

### `showChartLoading(canvasId)`

showChartLoading — show a loading overlay inside .chart-box for the given canvas ID.
@param {string} canvasId

### `hideChartLoading(canvasId)`

hideChartLoading — hide the loading overlay for the given canvas ID, or all overlays if omitted.
@param {string} [canvasId]

### `showAllChartsLoading()`

showAllChartsLoading — show loading overlays on all chart canvases in the DOM.

### `setBanner(message, level)`

setBanner — display (or clear) the top-of-page status banner.
@param {string} message - Text to display; pass '' to hide the banner.
@param {'info'|'warn'|'error'} [level='info']

### `clearStats()`

clearStats — reset all stat card text to '—' so stale data is not shown
while a new geography loads.

### `clearNeedReconciliation()`

The need reconciliation (hna-controller.js renderNeedReconciliation)
 explains the figures the resets blank; it goes with them, or it would
 explain the previous geography's figures under the new one's name.

### `renderBoundary(gj, geoType)`

renderBoundary — draw or replace the GeoJSON boundary layer on the HNA map.
@param {GeoJSON.FeatureCollection} gj
@param {string} geoType - 'county'|'place'|'cdp'|'state'

### `applySnapshotReliability(geoid, geoType, cards, token)`

applySnapshotReliability — put the Census margin of error and reliability
in each snapshot card's source line, with the year and series the figure
actually came from (data/hna/acs-reliability.json). A card is left as it
is when its number is not the estimate the file describes.
@param {Array<{id:string, field:string, value:?number, unit:string, table:string, caveat?:string}>} cards
@returns {Promise<number>} how many cards were annotated

### `renderSnapshot(profile, s0801, label, prevProfile)`

renderSnapshot — populate the executive summary stat cards.
@param {object} profile  - ACS DP-series profile object
@param {object|null} s0801 - ACS S0801 commute table (or null)
@param {string} label    - Human-readable geography label
@param {object|null} prevProfile - Prior period profile for YoY deltas

### `renderHousingCharts(profile)`

renderHousingCharts — render housing stock composition (chartStock) and
tenure mix (chartTenure) bar charts.
@param {object} profile - ACS DP04/DP05 profile

### `renderModeShare(s0801, counts)`

renderModeShare — render commute mode share chart (chartMode).
Prefers the B08301 worker counts (every mode, as shares of all workers);
falls back to the S0801 shares. A mode the source does not carry is left
off the chart, never drawn as 0%.
@param {object|null} s0801  - ACS S0801 commute table
@param {object|null} counts - ACS B08301 counts {total, drive, carpool, transit, walk, bike, other, work_from_home}

### `renderLehd(lehd, geoType, geoid)`

renderLehd — render LEHD employment flow chart (chartLehd).
@param {object|null} lehd    - LEHD JSON data
@param {string}      geoType
@param {string}      geoid

### `renderDolaPyramid(dola, placeCoh, ctx)`

renderDolaPyramid — render age pyramid (chartPyramid) and senior
housing need chart (chartSenior) from DOLA SYA + ACS B01001 data.

F185 — Accepts EITHER county DOLA data, EITHER place ACS cohorts, or
BOTH. When both are present (place geography selected), each chart
renders two side-by-side bar groups: the place from ACS B01001
5-year estimates + the containing county from DOLA SYA projections.

@param {object|null} dola      - DOLA SYA JSON (county/state) — null on place-only
@param {object|null} placeCoh  - ACS B01001 cohort response — null on county/state
@param {object|null} ctx       - F186: explicit { geoType, geoid, geoLabel, contextCounty }
                                 passed by the controller BEFORE state.current is updated.
                                 Without it, labels lagged one selection behind (e.g. user
                                 switched Acres Green → Fruita, chart still said Acres Green).
                                 Falls back to S().state.current for back-compat.

### `_rankRecencyCache`

/* F179 — LIHTC recency badge. Reads ranking-index.json (augmented
     with latest_lihtc_year / drought_years / recency_score / recency_
     basis by scripts/augment_ranking_index_recency.mjs) and renders a
     compact badge above the stat cards in the LIHTC panel. Cached so
     repeated render passes share one fetch. Safe to call before the
     ranking-index is loaded — the renderer just clears the slot until
     data arrives.

### `renderLihtcLayer(data, placeCtx)`

renderLihtcLayer — render LIHTC project markers on the HNA map.
Creates a Leaflet layer with divIcon markers and popup detail panels.
Also registers all features in HNAState.allLihtcFeatures for viewport filtering.

@param {GeoJSON.FeatureCollection|null} data - LIHTC project feature collection

### `updateLihtcInfoPanel()`

updateLihtcInfoPanel — refresh the affordable-housing info panel.

F126 — lists EVERY affordable property in the current map viewport,
not just the CHFA LIHTC records. Pulls from properties.json (shared
cache via AffordableHousingLayer) so HUD MF, USDA RD, PBV-local
(e.g. Silt Senior Housing), and CHFA preservation records all
appear in the same list with color-coded category badges + per-
category hover tooltips explaining what each program is.

Registered as a 'moveend' listener on the Leaflet map.

### `_markOverlayToggle(toggle, label, reason)`

_markOverlayToggle — say next to a layer toggle that its overlay did not
load, or clear that note once it has. Mirrors markOverlayUnavailable in
js/co-lihtc-map.js: an empty layer with no explanation reads as "no QCTs
here", when the truth is that nobody knows.
@param {HTMLInputElement|null} toggle
@param {string}                label   - e.g. 'QCT boundaries'
@param {string|null}           reason  - null clears the note

### `renderQctLayer(data, placeCtx)`

renderQctLayer — render Qualified Census Tract polygons as a GeoJSON layer.
@param {GeoJSON.FeatureCollection} data - with `unavailableReason` set (or
  null) when the tracts could not be loaded; membership is then unknown.

### `renderDdaLayer(countyFips5, data, placeCtx)`

renderDdaLayer — render Difficult Development Area indicator for the county.
@param {string}      countyFips5 - 5-digit FIPS
@param {object|null} data        - DDA features for the county (empty =
  not a DDA county). Null, or `unavailableReason` set, means the DDA data
  did not load: status is unknown and is never reported as "Non-DDA".

### `renderMethodology(opts)`

renderMethodology — populate the methodology accordion/section with
data-source citations, cache status, and overlay definitions.

@param {object} opts
@param {string} opts.geoType
@param {string} opts.geoid
@param {string} opts.geoLabel
@param {string} opts.usedCountyForContext
@param {object} opts.cacheFlags        - { summary, lehd, dola, projections, derived }
@param {object|null} opts.derivedEntry
@param {string[]|null} opts.derivedYears

### `renderLocalResources(geoType, geoid)`

renderLocalResources — render housing plans and key contacts panel
for the selected geography.
@param {string} geoType - 'county'|'place'|'cdp'|'state'
@param {string} geoid

### `_renderMajorEmployersSection(jurisName, r)`

F133 — "Major employers & workforce-housing partners" section.

For each curated place we keep an array of headline employers
(5-8 typical), each with optional notes about their workforce-
housing program if they run one (Vail Resorts dorms, Aspen
Skiing Co housing, Aspen Valley Hospital staff units, etc.).
Each entry links directly to the employer's careers / housing
page; an "All top employers" search link is always appended.

For uncurated places, falls back to a single Google search
"largest employers in [jurisdiction], Colorado" — same durable-
search pattern used everywhere else in this panel.

Why this section exists separately from Community Institutions:
  1. Top employers determine the AMI mix you should be designing
     for (resort towns concentrate around 60-100% AMI service
     jobs; tech corridors stretch to 120%+).
  2. Many large employers have published workforce-housing
     programs that a developer can plug into — sometimes via
     master-lease, sometimes via direct-build partnership.
  3. Several major Colorado employers own surplus / developable
     land near their facilities.

### `_renderCommunityInstitutionsSection(jurisName, r)`

F131 — "Community institutions & faith-based partners" section.
Renders durable Google Maps + Google searches for the four most
frequently-useful local institutions in any Colorado town:

  - Churches in town. Faith-based partners often own developable
    parcels (parking lots, surplus lots, old rectories) and are
    active in housing ministries. Google Maps "Churches near X"
    is the most reliable way to surface them — denominations are
    so varied that no curated list scales.

  - School district serving the town. Districts increasingly run
    workforce-housing programs for teachers (Eagle County, Aspen,
    Summit, Telluride have famous ones); also a major employer
    informing AMI mix decisions.

  - Public library + community / rec centers. The buildings
    themselves are where housing town-halls happen and where
    organizers post flyers; the institutions sometimes co-fund
    affordable-housing programs.

Curated school-district data for known places (Roaring Fork + a
few others) renders as a direct link; everywhere else falls back
to a "find your district" search. All other links are searches —
curated content here would rot fast.

### `_deriveGovDomain(r)`

F95 — Derive the jurisdiction's official .gov domain from any URL
present in the local-resources record. Used to build site-scoped
agenda searches. Returns null when no usable URL is found.

Returns hostname like "denvergov.org" or "www.bouldercolorado.gov".

### `_renderAgendaSearchSection(jurisName, govDomain, r)`

F95 — "Housing on the agenda" section. Renders durable searches
across the jurisdiction's own website (for council/planning-commission
agendas + minutes) and across CO housing news (Coloradan, Colorado Sun,
Westword) for related coverage. The searches are scoped to the last
year by default so users see CURRENT items, not legacy filings.

Always rendered, even for jurisdictions without curated entries.

### `_renderTargetedAgendaSearchSection(jurisName, geoType)`

F162 — "Search city or county agendas for housing topics" section.

Distinct from _renderAgendaSearchSection above (which is the F95
generic-Google panel): this calls window.AgendaSearchLinks.build
for laser-targeted queries with quoted phrases, OR groups,
after:YYYY-MM-DD time bounds, tbs=qdr:m12 / m6 recency filters,
filetype:pdf for actual agenda PDFs, and BoCC / County Planning
Commission language for county geographies.

Rendered as a 2-column grid of pill-style buttons (visually
distinct from the bullet-list pattern used by the other sections)
so users can spot it as a separate, actionable tool.

### `_renderBoardsAndAdvocatesSection(jurisName, govDomain, r)`

F95 — "Boards & advocates" section. The curated `r.advocacy` list
already covers known orgs; this section adds search fallbacks for
jurisdiction-specific boards (Housing Advisory, Housing Authority
board) + local advocate orgs that aren't on file yet.

### `getAssumptions()`

getAssumptions — read the current values of the projection assumption controls.
Where a control is absent, the value is ASSUMPTION_DEFAULTS, the same value
the panel ships checked.
@returns {{ horizon: number, targetVac: number, headshipMode: 'forecast'|'current'|'trend' }}

### `renderProjectionCalculationTrace(trace)`

renderProjectionCalculationTrace — display the exact inputs already used
by the projection result. Formatting only; no projection math lives here.

### `renderScenarioDataQuality(geoType, geoid)`

renderScenarioDataQuality — update the scenarioDataQuality element to
indicate whether projection data is a direct county source or synthetic
(scaled from county to represent a place or CDP).

@param {string} geoType - 'county'|'place'|'cdp'|'state'
@param {string} geoid

### `clearProjectionsForStateLevel()`

clearProjectionsForStateLevel — reset projection stat cards for geographies
where county-level projection data is not applicable (e.g. full state view).
@returns {{ ok: boolean }}

### `renderProjectionChart(canvas, labels, datasets, opts)`

renderProjectionChart — draw a population projection line chart.
Called by external modules via window.__HNA_renderProjectionChart.

### `_placeScaledHouseholds(households, popSel, popCounty)`

DOLA household projections are county-level. For a place or CDP they are
scaled, year by year, by the place's share of county population — the
same share that produced the place population series.

One function, because two charts need it. The household-formation chart
scaled and the AMI-tier demand chart did not, so for Fruita (~5.8k
households) the demand chart — and the Excel sheet built from it — showed
Mesa County's ~67k households under a "Fruita (city)" heading.

@param {number[]} households  county DOLA household series
@param {number[]} popSel      selected geography's population series
@param {number[]} popCounty   county DOLA population series
@returns {{series:number[], scaled:boolean}} scaled=false means the series
  is still county-level and must be labelled as such.

### `_renderScenarioSection(proj, popSel, years, baseYear, countyFips5, t, opts)`

_renderScenarioSection — render scenario comparison charts.
@param {object} proj        - Projection data object
@param {number[]} popSel    - Selected geography population series
@param {string[]} years     - Year labels
@param {number}  baseYear   - Base year
@param {string}  countyFips5
@param {object}  t          - Chart theme

### `renderScenarioComparison(geoid, scenario_names, opts)`

renderScenarioComparison — draw a multi-scenario population comparison chart.

### `renderHouseholdDemand(geoid, scenario, affordability_tiers, opts)`

renderHouseholdDemand — draw a stacked bar chart of projected housing demand
broken out by affordability tier.

### `_lehdFor(geoid)`

Get the LEHD blob for a given geoid out of the controller's cache.
Returns null if the cache hasn't been populated yet (e.g. state-level
selection that didn't fetch a county file).

### `_placeholderInBox(canvas, message)`

Render an inline "no data" placeholder inside a chart container so
an empty canvas doesn't pretend to be a working chart. Used by the
stubs-now-implemented Labor Market + Economic Indicators panels.

### `_countyLabel(fips)`

Look up a Colorado county's display label from a 5-digit FIPS,
consulting the in-memory geography config first then the canonical
registry. Returns the geoid if neither config has a hit so callers
never paste raw FIPS into user-facing copy.

### `_renderCountyScopeNote(sectionId, geoType, countyFips, dataKind, opts)`

Inject (or update) a "county-scope" disclosure note inside a section
when the user has picked a place/cdp but the section's data only
exists at county granularity (LEHD, DOLA SYA, BLS QCEW). Hides
itself for county / state selections.

Two modes:
  - 'county' (default) — amber "County-level data" warning. Shown
    when the renderer is consuming the raw county blob.
  - 'place-apportioned' — green confirmation. Shown when a TIGER
    spatial-join place blob (e.g. place-LEHD from
    scripts/hna/build_place_lehd.py) replaced the county data.
    Optional `confidence` field surfaces the coverage_share
    bucket so the user can spot low-confidence apportionments.

Matches the visual pattern of chartChasGap's proxy note: colored
left-border, muted background, role="note" for screen-reader
announcement.

@param {string} sectionId  ID of the parent <section>.
@param {string} geoType    'state' | 'county' | 'place' | 'cdp'.
@param {string} countyFips Containing-county 5-digit FIPS.
@param {string} dataKind   Short label for the data source, e.g.
                           "LEHD employment data", "DOLA age pyramid".
@param {object} [opts]
@param {string} [opts.mode]       'county' | 'place-apportioned'
@param {string} [opts.confidence] 'high' | 'medium' | 'low'

### `_placeDecadeSourceLine(meta, hasHpi)`

Source-badge text for the place path, built from the variable IDs the
place file says it fetched per vintage (they differ across vintages —
see build_place_decade_trends.py's VINTAGE_VARIABLES) so the citation
can't drift from the builder. Falls back to the static place wording.

### `_applyDecadeTrendCopy(panel, mode, sourceText)`

Point the panel's intro copy and source badge at whichever file served
the cohorts. `mode` is 'county', 'place' or 'place-no-hpi'; `sourceText` overrides the
mode's default badge text (the place path passes the file-derived line).

### `_paintDecadeTrend(panel, u, fmtMoney, cohorts, hpi, scopeBanner)`

F199 — Decade affordability trend. Three ACS cohorts (2009 / 2014 / 2024)
× {median rent, median HHI, rent burden 30+} plus FHFA HPI relative to
the 15-year baseline (= 2009). Renders:
  1. Summary cards: rent change, income change, HPI change, burden change
  2. Side-by-side bar chart (2009 vs 2014 vs 2024) for rent + income
  3. Affordability ratio table: annual rent / annual income at each cohort
     → tells you whether housing got more or less affordable.

F226 — For a place selection, tries data/hna/place-decade-trends.json
FIRST (real place-geography ACS cohorts, built by
scripts/hna/build_place_decade_trends.py) and only falls back to the
county-inherits behavior below when that place isn't covered there
(not every place has a reliable 2009 ACS 5-yr estimate — see that
script's docstring). A county selection always uses the county file.

### `renderHousingTypePace(geoType, geoid, contextCounty)`

F200 — Housing type pace (Census BPS annual permits).

Bar chart of annual permitted units for the active county over the
Census Building Permits Survey vintage range (2020-2024 in the current
parquet). Surfaces the relationship between permitting pace and the
jurisdiction's housing-gap need.

Caveat shown inline: this panel uses the county-by-year trend slice.
Census BPS also publishes place records for reporting jurisdictions;
unincorporated areas and CDPs are county-permitted and legitimately have
no place record.

### `renderChasAvailableShortfall(data, selectedGeo)`

renderChasAvailableShortfall — HUD's own count of homes short, from CHAS
"affordable and available" (data/hna/chas_affordable_available.json,
built by scripts/hna/build_chas_affordable_available.py).

A home counts only if its rent is affordable at the tier AND it is vacant
or rented by a household at or below the tier, so cheap homes held by
higher-income renters are not supply. That is the difference from the
ACS rows below it, which count every cheap rental, and it is why this is
the figure the chapter summary quotes. The card shows homes_short_nested
where the file has it: homes short never fall as the income band widens
(paul, 25 Nov 2026: one rule on every page, as the place pages show it).
HUD's own floored homes_short stays on the cell as data-raw, so the
exports can list it as a labelled raw row.

Missing stays missing: a geography without a record hides the card, and a
tier without a number reads "—", never 0.

@param {object|null} data - parsed chas_affordable_available.json
@param {{type:string, geoid:string}} selectedGeo

### `_scorecardUnavailable(container, value, read)`

The scorecard has several legitimate reasons to render nothing — most
commonly the statewide default view, where geoid is '08', there is no
contextCounty, and the peer-normalised composite has no meaning because
Colorado has no peer to rank against.

Every one of those paths used to hide the panel and return without
touching the decision strip, so the 'need' tile kept its initial
placeholder and read "— Loading" forever. On the statewide view — the one
every first-time visitor lands on — that permanent "Loading" was the very
first data on the page, and it says "this site is broken" rather than
"this measure does not apply here".

Absence is a real answer; render it as one, and say what to do next.

### `_transitZoneRenderSeq`

Potential location: transit zone (#1937 Phase 3).
How much of this geography passes the HB26-1065 2-mile screen, from
data/hna/transit-zone-by-geography.json (built weekly from the CDOT-first
statewide stop file). Every figure carries the provisional note from
TransitZone.designation(), so it never reads as an eligibility finding.
Missing, stale or unmatched data renders "Unavailable" with the reason.

### `_setProvenanceBadge(state, opts)`

Set the geography-provenance chip next to the CHAS chart title.

Delegates to GeographyProvenance so the wording, the tooltip and the
single-tract caveat stay identical everywhere a chip appears, and so the
colours come from the theme's semantic tokens. The previous version wrote
literal hex (#2563eb / #d97706 / #16a34a) into inline styles; measured
against the card those scored as low as 2.86:1, well under the 4.5:1 that
contrast-audit enforces. They passed CI only because the badge is hidden
in the states the scanner visits.

Legacy state names are kept so existing call sites read unchanged:
  'tiger'         → apportioned (place CHAS built from N tracts)
  'county'        → county (the user selected that county)
  'county-approx' → county-proxy (place selected, county figure shown)
  'none'          → hidden

@param {string} state
@param {{tractCount?:number, countyName?:string}} [opts]
