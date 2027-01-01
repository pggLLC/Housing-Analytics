# `js/hna/hna-export.js`

## Symbols

### `_triggerDownload(blob, filename)`

Trigger a file download for a Blob in browsers that support it.

### `_pageMatchesSelection()`

True when the page shows one finished load for the selected place.

### `_exportStillCurrent()`

Called at every file sink: false means the page moved on, so do not save.

### `_showExportToast(message, type)`

Show a brief toast and announce to the #hnaLiveRegion (Recommendation 5.1).
Auto-dismisses after 4 seconds.

@param {string} message - Human-readable confirmation, e.g. "PDF downloaded ✓"
@param {'success'|'info'|'warn'} [type='success'] - Toast colour variant

### `_elText(id)`

Safely read visible text from a DOM element, returning '' on miss.

### `_viewInfo()`

The generated assessment views each hold a slice of the report and publish
window.HNA_VIEW (scripts/hna/build_hna_views.py). Without this every one of
them exported `housing-needs-assessment.pdf` with a cover reading
"Housing Needs Assessment" — five downloads with the same name, and
nothing inside to say which fifth of the report you were holding. The
canonical page publishes no view and keeps the original names verbatim.

### `_viewTitle(base)`

'Housing Needs Assessment' -> 'Housing Needs Assessment — Who lives here'

### `_pageFieldReason(id)`

Why a page figure is blank in a download (evening practitioner QA,
 3 Nov 2026: the CSV left baseline units and target vacancy empty on
 views that do not carry the projection chapter).

### `_placeFilename(reportData, ext)`

housing-needs-assessment[-view]-<place>-<geoid>.<ext>: every download
 names the place it is for (evening practitioner QA, 3 Nov 2026).

### `_csvField(v)`

Escape a CSV field: wrap in quotes and double any internal quotes.

### `_toCsv(rows)`

Convert an array-of-arrays to a CSV string.

### `_numOrNull(v)`

A number, or null when the value is absent. A real 0 stays 0.

### `_isBlankText(v)`

Page text that means "nothing shown" rather than a value.

### `_cleanHeadingText(el)`

Strip methodology popovers, tooltips and info glyphs from a heading, as
 the section rail does (js/hna/section-rail.js cleanLabel).

### `_cardLabel(id, fallback)`

The label on the page's own stat card, so an export row is named what
 the reader saw. Falls back to the card label in housing-needs-assessment.html.

### `_cardSub(id)`

The sub-note under a stat card (e.g. "in Fruita · 7 in Mesa County").

### `_overlayReason(toggleId)`

The reason a map overlay did not load, as the page states it on the
 overlay toggle (hna-renderers.js _markOverlayToggle).

### `_lehdWacYear(geoid, containingCounty)`

The LEHD LODES workplace-area (WAC) year of the data the page loaded.
County files carry `wacYear`; place blobs (data/hna/place-lehd.json) carry
`year`, as hub/hna.js reads them. The latest annualEmployment year is the
last resort: a town with no jobs located in it has none (Haswell, whose
free summary said "year unavailable: no LEHD data loaded" beside its 2024
job counts, 8 Dec 2026).
Read from the data, never a literal: the literal said 2021 while the data
and the page said 2023.

### `_homeValueReadings(d)`

The other home value readings the place page sets beside the headline
 (hub/hna.js homeValueNote): the Census median with its 90% margin when
 the headline is not it, and the county Assessor's recorded sales where
 data/hna/assessor-sales.json has them. Rows: { label, display, sub }.

### `_homeValueReadingsNote(rows)`

Why the readings differ, saying only what the file shows.

### `CENSUS_GAP_NOTE`

AMI-gap rows: numbers kept as numbers, a real 0 kept as 0.

 HUD's count comes first: homes short for renters, from CHAS "affordable
 and available", quoted from the page's own cards. It is the figure the
 HNA tells a reader to cite. The Census rows follow, labelled for what
 they are: renter households minus rentals priced for them, which counts
 every cheap rental as available. A bare "80% AMI gap: 37" would be read
 as 37 homes short.

### `_hudShortFromPage()`

HUD's count as the page's cards show it (renderChasAvailableShortfall);
 a hidden card or a dash is null, never 0.

### `_hudShortMoeFromPage()`

The 90% margin COHO works out for each band's shown count from HUD's CHAS cell margins (the card's data-moe); null where the card has none. HUD publishes no margin for the shortfall itself.

### `_hudLikelyRange(v, moe)`

The likely range the place page shows beside HUD's count: the count plus or minus COHO's margin from HUD's CHAS cell margins, each end
 rounded to the nearest 10, the low end never below 0. Null without a margin or a shortfall.

### `_hudLikelyText(range)`

paul 30 Dec 2026 (card, "Margin line where range hits 0"): a low end of 0 comes from cutting the margin at zero, not from
 evidence, so where the range reaches 0 the download gives the margin, as the place page does.

### `_hudShortSmallFromPage()`

Bands the card leaves blank because HUD's sample has fewer than 50 renter households (the card's data-small).

### `_hudShortRawFromPage()`

HUD's own homes_short at each band, before the never-falls rule (the
 card's data-raw); null where the card shows none.

### `_lihtcRows(d)`

LIHTC / QCT / DDA rows, as the page's cards show them, with the reason
 the page gives when one is unavailable.

### `_rankingEntry(geoid)`

Pull a ranking-index entry for the currently-selected geography by
matching geoid against window.HNARanking._get().allEntries. Returns
null if the ranking module isn't loaded yet — HNA single-jurisdiction
page doesn't load it; Compare does.

### `_exportDataReady()`

Resolves once the ranking index, both gap files and the sales file have loaded or failed.

### `_gapRecordFor(geoid, files)`

The gap record and its sign for a 7-digit place or 5-digit county, or null.

### `_neverFallsCensusShort(metrics, gr)`

Pure. The shown (never-falls) Census shortfall at 30/50/60/80% AMI from
 the metrics record, with the gap file's record when it has one.

### `_acsPeriodLabel(series, year)`

The ACS period of the profile on the page for `geoid`, read from the
profile itself (_acsSeries / _acsYear, set by the controller from the
summary file). A combined area says its members' periods.

### `buildReportData()`

Collects the currently rendered housing-needs assessment values from
the DOM AND from the loaded ranking-index entry for the selected
geography. The DOM values give exact visual fidelity (formatted
strings); the ranking-index values give analytics-grade numerics
with explicit data-provenance flags.

@returns {object} reportData

### `exportPdf(filename)`

Exports the current HNA report view as a multi-page PDF.
Falls back to window.print() if the required libraries are unavailable.

@param {string} [filename] - Output filename (default: housing-needs-assessment.pdf)
@returns {Promise<void>}

### `exportJson(reportData, filename)`

Exports the full structured report snapshot as a JSON file.

@param {object} [reportData] - Pre-built report object (from buildReportData).
  If omitted the function calls buildReportData() automatically.
@param {string} [filename]   - Output filename (default: housing-needs-assessment.json)

### `_picPainted(canvas)`

True when a canvas has at least one painted (non-transparent) pixel.

### `_chartPicture(canvasId, cssW, cssH)`

A chart on the page, drawn again at cssW x cssH (CSS pixels) at 3x on a canvas of its own, from the
 chart's own data and options. The page's chart is not touched: resizing it in place is capped at its
 box's width, so a narrow chart came out stretched with its labels cut off.

### `_locatorPicture(geo)`

Where the place is. geo: { geoid, type, containingCounty }. Null when it cannot be drawn.

### `_gapPicture(geoid)`

Renter households and the homes priced for them, by income band, with the finding as its title.
