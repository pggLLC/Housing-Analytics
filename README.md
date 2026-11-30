# COHO Analytics

**Colorado housing data, sourced and dated, for the people who plan and build affordable homes.**

Live at **[cohoanalytics.com](https://cohoanalytics.com)**. Free to use. MIT licensed.

COHO Analytics answers three questions for any Colorado county, town or census-designated place:

1. **What does this place need?** A housing needs assessment for each of 546 geographies: households by income, cost burden, homes short at each income level, and the state demography forecast.
2. **Would a project work here?** A deal calculator (sources and uses, tax credits, debt and the gap), a market check with rents and capture, and an opportunity finder for 4% and 9% tax credit deals.
3. **What is changing?** Tax credit awards, funding programs, legislation, deadlines and dated housing news.

Its readers are town and county staff, housing authorities, developers, lenders and advocates.

## How it is built

- **Static site.** Plain HTML, CSS and JavaScript served by GitHub Pages. There is no framework, bundler or server.
- **Data is committed, not fetched live.** Scheduled GitHub Actions pull from Census (ACS, CHAS, LEHD, building permits), HUD, DOLA, CHFA, FRED and others, validate the results, and commit JSON to `data/`. Pages read those files.
- **Every figure carries its source and date.** Missing data is shown as missing, never as zero. Methods are documented on the site's [Methods](https://cohoanalytics.com/methods.html) page.
- **Member tools are separate.** Gated tools are served from a private repository and are not part of this one.

## Run it locally

```bash
npm install
npx http-server . -p 8765 --silent   # then open http://127.0.0.1:8765
```

There is no build step. Node 22 is what CI uses.

## Test it

```bash
npm test                 # Node checks: data validation, calculations, page contracts, accessibility guards
pytest tests/ -v         # Python data-pipeline checks
```

## Where things live

| Path | What is there |
|---|---|
| `*.html`, `places/` | Pages. `places/` holds one static profile per Colorado place. |
| `hub/` | The shared site shell: navigation, place picker, page components. |
| `js/` | Page logic and calculation engines (deal engine, needs assessment, market analysis). |
| `css/` | Site theme and page styles. Design tokens live in `css/site-theme.css`. |
| `data/` | Committed data files, each with its source and vintage. |
| `scripts/` | Data pipelines (Node and Python) and audits. |
| `test/`, `tests/` | Node tests and Python tests. |
| `.github/workflows/` | Data refreshes, CI checks and deployment. |
| `docs/` | Methodology, data sources and runbooks. |

**New here?** Read [`GUIDE.md`](GUIDE.md) next: how a number travels from a federal API to the screen, and what will surprise you. [`AGENTS.md`](AGENTS.md) holds the contribution rules. Method write-ups: [deal predictor](docs/guides/deal-predictor.md), [operating pro forma](docs/guides/pro-forma.md), [market area analysis](docs/guides/pma-analysis.md), [data quality](docs/DATA_QUALITY.md).

---

## Reference

The sections below are the detailed catalogue.

## Repository inventory

Current tracked inventory: **82 top-level / 577 total HTML pages**, **84 workflows**, **352 JavaScript files under `js/`**, and **546 geographies** (**64 counties / 272 places / 210 CDPs**).

Run `node scripts/compute-inventory.mjs` to verify these counts locally. CI runs the same check and fails when this line drifts from the tracked files or geography registry.

## Live Pages (54 top-level)

| Page | Description |
|------|-------------|
| `index.html` | Home — overview and navigation hub |
| `economic-dashboard.html` | FRED-powered economic indicators dashboard with housing prediction markets |
| `colorado-deep-dive.html` | Colorado housing market deep dive — county-level maps and market overview (tab) |
| `housing-needs-assessment.html` | Housing Needs Assessment tool (Colorado-focused; Census + LEHD + DOLA/SDO) — 546 geographies (64 counties, 272 places, 210 CDPs) |
| `market-analysis.html` | Primary Market Analysis (PMA) tool — site scoring, supply/demand, LIHTC concept recommendation with housing needs alignment |
| `market-intelligence.html` | Market Intelligence dashboard — CAR data, FRED trends, rental metrics |
| `deal-calculator.html` | Deal Calculator — rental mode: LIHTC 4% vs 9% credit sizing, sources & uses, first mortgage; ownership mode: per-home subsidy gap for deed-restricted for-sale homes. Which tools serve which product: [docs/DEVELOPER-TRACKS.md](docs/DEVELOPER-TRACKS.md) |
| `for-sale-market-study.html` | For-sale project comparison — program, land, shared equity, resale, demand funnel, and capture screening |
| `select-jurisdiction.html` | Jurisdiction selector — routes to HNA, comparative analysis, or scenario builder |
| `hna-comparative-analysis.html` | HNA Comparative Ranking — statewide jurisdiction needs ranking with scorecard |
| `hna-scenario-builder.html` | HNA Scenario Builder — what-if modeling for housing policy outcomes |
| `chfa-portfolio.html` | CHFA Portfolio — Colorado LIHTC project map and list |
| `preservation.html` | Affordable housing preservation tracker (NHPD) |
| `cra-expansion-analysis.html` | CRA expansion analysis and forecast |
| `housing-legislation-2026.html` | 2026 housing legislation tracker |
| `colorado-elections.html` | Colorado elections and housing ballot measures |
| `policy-briefs.html` | Weekly housing policy briefs |
| `data-status.html` | Live data pipeline status and freshness report |
| `data-review-hub.html` | Data quality review and validation hub |
| `insights.html` | Market insights and research articles |
| `article-pricing.html` | Housing pricing analysis article |
| `article-co-housing-costs.html` | Colorado housing costs analysis |
| `colorado-market.html` | Colorado market overview |
| `lihtc-guide-for-stakeholders.html` | LIHTC Basics — stakeholder guide for developers, housing authorities, and investors |
| `lihtc-enhancement-ahcia.html` | LIHTC enhancement and AHCIA data |
| `privacy-policy.html` | Privacy policy |
| `sitemap.html` | Site directory |
| `about.html` | About the project and methodology |
| `og-card.html` | Open Graph card preview |

## Project Structure

```
Housing-Analytics/
├── index.html                     # Entry point
├── *.html                         # 54 top-level page files (see Live Pages above)
│
├── css/                           # 16 stylesheets (no build step)
│   ├── site-theme.css             # Design tokens, dark/light mode, typography
│   ├── layout.css                 # Containers, grids, print styles
│   ├── pages.css                  # Shared components (buttons, cards, hero, etc.)
│   ├── navigation.css             # Header, footer, breadcrumb styles
│   ├── mobile-nav.css             # Hamburger menu and responsive nav
│   ├── dark-mode.css              # Dark mode overrides
│   ├── accessibility.css          # Focus rings, ARIA live regions, skip links
│   ├── responsive.css             # Breakpoint-specific overrides
│   ├── print.css                  # Print-optimized styles
│   ├── spacing.css                # Utility spacing classes
│   ├── data-dashboard.css         # Data status/quality dashboards
│   ├── comparative-analysis.css   # HNA comparison layouts
│   ├── scenario-builder.css       # HNA scenario builder forms
│   ├── help-modal.css             # Glossary/help modal overlay
│   └── predictions-dashboard.css  # Economic dashboard prediction layout
│
├── js/                            # 257 JavaScript files (ES5 IIFEs, no build step)
│   ├── config/
│   │   └── financial-constants.js # Centralized COHO_DEFAULTS (credit rates, equity, AMI)
│   ├── data-connectors/           # External data source adapters
│   │   ├── hud-fmr.js            # HUD Fair Market Rent / income limits
│   │   └── hud-egis.js           # QCT/DDA point-in-polygon overlay
│   ├── hna/                       # Housing Needs Assessment modules
│   │   ├── hna-controller.js     # HNA page orchestrator
│   │   ├── hna-renderers.js      # Section renderers + scorecard panel
│   │   ├── hna-comparison.js     # Comparative ranking engine
│   │   ├── hna-ranking-index.js  # Statewide jurisdiction ranking
│   │   ├── hna-export.js         # CSV/PDF export
│   │   └── hna-market-bridge.js  # HNA ↔ PMA data bridge
│   ├── market-analysis/           # PMA engine modules
│   │   ├── market-analysis-controller.js  # Site analysis orchestrator
│   │   ├── site-selection-score.js        # Multi-dimensional site scoring
│   │   └── housing-needs-fit-analyzer.js  # HNA gap ↔ concept alignment
│   ├── data-service-portable.js   # Central data loader (FRED, Census, market data)
│   ├── market-analysis.js         # PMA scoring engine (5 dimensions, 15 weights)
│   ├── deal-calculator.js         # LIHTC feasibility calculator (4%/9%, S&U)
│   ├── lihtc-deal-predictor.js    # Concept recommendation engine
│   ├── co-lihtc-map.js           # Colorado LIHTC project map (Leaflet)
│   ├── fetch-helper.js           # Retry + timeout fetch wrapper
│   └── vendor/                    # Vendored libraries (no CDN dependency)
│       ├── chart.umd.min.js      # Chart.js v4
│       ├── d3.v7.min.js          # D3.js v7
│       ├── topojson.v3.min.js    # TopoJSON v3
│       └── leaflet.js + .css     # Leaflet.js maps
│
├── data/
│   ├── allocations.json           # LIHTC allocation data (all 50 states)
│   ├── chfa-lihtc.json            # Colorado LIHTC projects (CHFA ArcGIS)
│   ├── co_ami_gap_by_county.json  # Colorado AMI gap by county (64 counties)
│   ├── fred-data.json             # Cached FRED economic data
│   ├── qct-colorado.json          # HUD Qualified Census Tracts (224 features)
│   ├── dda-colorado.json          # HUD Difficult Development Areas
│   ├── hud-fmr-income-limits.json # HUD FMR and income limits
│   ├── manifest.json              # Data pipeline build manifest
│   ├── hna/                       # Housing Needs Assessment data
│   │   ├── geo-config.json        # 546 geographies (64 counties, 272 places, 210 CDPs)
│   │   ├── ranking-index.json     # Statewide needs ranking
│   │   ├── local-resources.json   # Housing authorities, nonprofits, plans
│   │   └── summary/              # Per-jurisdiction JSON profiles (546 files)
│   ├── market/                    # PMA market data (35 files)
│   │   ├── lodes_co.json         # LEHD LODES commuting data
│   │   ├── food_access_co.json   # USDA Food Access Atlas
│   │   ├── climate_hazards_co.json # NOAA/EPA climate + EJ data
│   │   ├── utility_capacity_co.geojson # Utility service areas (351 features)
│   │   ├── environmental_constraints_co.geojson # Protected lands
│   │   └── ...                    # 30 additional market data files
│   ├── policy/                    # Policy and compliance data
│   │   ├── prop123_jurisdictions.json     # Prop 123 commitment status
│   │   ├── housing-policy-scorecard.json  # 7-dimension policy scorecard
│   │   ├── soft-funding-status.json       # Local funding programs
│   │   └── lihtc-assumptions.json         # Deal predictor assumptions
│   └── states-10m.json           # US states TopoJSON
│
├── scripts/                       # Data pipeline scripts
│   ├── hna/                       # HNA data builders
│   ├── market/                    # Market data fetchers (LODES, NOAA, EPA, DWR, etc.)
│   ├── policy/                    # Policy data builders (scorecard, prop123)
│   ├── kalshi/                    # Prediction market data
│   ├── audit/                     # Playwright site audit
│   └── validate-schemas.js        # Schema validation (85 checks)
│
├── test/                          # Unit + integration tests
│   ├── unit/                      # Module-level tests
│   └── smoke-market-analysis.test.js  # market-analysis smoke checks (ci:part-4)
│
└── .github/workflows/             # 67 CI/CD workflows
    ├── deploy.yml                 # GitHub Pages deploy
    ├── ci-checks.yml              # Schema validation + artifact checks
    ├── build-hna-data.yml         # HNA data pipeline
    ├── market_data_build.yml      # Market data pipeline
    ├── site-audit.yml             # Playwright site audit
    ├── accessibility.yml          # WCAG contrast/a11y audit
    └── ...                        # Additional data + monitoring workflows
```

## Market Analysis Tool — Phase 2

The PMA (Primary Market Analysis) tool on `market-analysis.html` includes a full Phase 2 LIHTC concept recommendation engine:

### Features

| Feature | Description |
|---------|-------------|
| **ACS Cache Persistence** | `js/market-analysis-cache-fix.js` — persists ACS tract data globally so the second (and subsequent) map clicks work without "No ACS data" errors |
| **LIHTC Concept Recommendation** | `js/lihtc-deal-predictor.js` — recommends 4% vs 9% execution, concept type, unit mix, AMI mix, capital stack, risks, and caveats |
| **Full Concept Card** | `js/lihtc-concept-card-renderer.js` — renders the complete recommendation card for both buffer and enhanced (commuting/hybrid) analysis modes |
| **Housing Needs Fit** | `js/market-analysis/housing-needs-fit-analyzer.js` — bridges local HNA data with the concept recommendation, showing AMI tier coverage %, alignment rating, and un-addressed gaps |
| **HNA-PMA Bridge** | `js/hna/hna-market-bridge.js` — converts HNA affordability gap and demand signals into deal predictor inputs |

### Concept Card Sections

- 🟢/🟡/🔴 Confidence badge + recommended execution (4% or 9%)
- Concept type and total unit count
- Unit mix breakdown (studio, 1-BR, 2-BR, 3-BR+)
- AMI mix breakdown (30%, 50%, 60%)
- Why this fits — rationale bullets
- ⚠ Key risks — warning flags
- Alternative path
- Indicative capital stack (collapsible)
- Important caveats (yellow warning box)
- 🏘 Housing Needs Fit — AMI tier coverage bars, alignment rating, and gap analysis grounded in local HNA data

### Testing

```bash
node test/test_lihtc_deal_predictor.js          # 68 tests
node test/test_hna_market_bridge.js             # 68 tests
node test/test_housing_needs_fit_analyzer.js    # 55 tests
npm run test:smoke-market-analysis            # market-analysis smoke checks
```

## CSS Architecture

The site uses a **16-file CSS stack** — no build step required. Core files loaded on every page:

```html
<link rel="stylesheet" href="css/site-theme.css">   <!-- tokens, dark mode -->
<link rel="stylesheet" href="css/layout.css">        <!-- containers, grids -->
<link rel="stylesheet" href="css/pages.css">         <!-- all shared components -->
```

Additional CSS files are loaded per-page as needed (e.g., `comparative-analysis.css`, `scenario-builder.css`).

### Design Tokens (in `site-theme.css`)

```css
/* Colors */
--accent, --accent2, --good, --warn, --bad, --info
--bg, --bg2, --bg3, --card, --text, --text-strong, --muted, --faint, --border

/* Spacing */
--sp1 through --sp6

/* Typography */
--h1, --h2, --font-sans, --font-mono, --small, --tiny

/* Shadows & Radius */
--shadow, --shadow-lg, --radius, --radius-lg
```

Dark mode is handled automatically via `@media (prefers-color-scheme: dark)` and the `.dark-mode` class for manual override.

## API Configuration

`js/config.js` is committed to the repository with empty placeholder API keys. In CI, secrets are
injected via GitHub Actions. For local development, create `js/config.local.js` (gitignored) with
your API keys:

```js
// js/config.local.js — NOT committed to git
window.CONFIG = {
  FRED_API_KEY: 'your-fred-api-key-here',
  CENSUS_API_KEY: 'your-census-api-key-here'
};
```

Free API keys:
- **FRED**: https://fred.stlouisfed.org/docs/api/api_key.html
- **Census**: https://api.census.gov/data/key_signup.html

Without API keys, dashboards fall back to cached data in `/data/*.json`.

### HUD GIS Overlay Cache (`cache-hud-gis-data.yml`)

The Colorado Deep Dive map loads QCT and DDA overlay data using a three-tier fallback:

1. **Cached file** — `data/qct-colorado.json` and `data/dda-colorado.json` (fastest, offline-safe)
2. **Live HUD ArcGIS API** — queries `STATEFP='08'` directly from HUD FeatureServer
3. **Embedded JS fallback** — representative data bundled in `colorado-deep-dive.html`

The cached files are updated every Monday at 04:00 UTC by
`.github/workflows/cache-hud-gis-data.yml`. **Run this workflow manually** (GitHub Actions
→ "Cache HUD GIS Overlay Data" → "Run workflow") whenever:
- The cached files are missing after a fresh clone or branch reset
- A new featured geography (e.g. Clifton CDP) needs its QCT/DDA tracts pre-cached
- The HUD overlay vintage changes (e.g. 2026 → 2027 designations are released)

No API secrets are required — HUD ArcGIS FeatureServer endpoints are public.

### Kalshi Prediction Market Data

The Housing Prediction Market Dashboard (`economic-dashboard.html`) loads live probability
data from `data/kalshi/prediction-market.json`, fetched weekly by
`.github/workflows/fetch-kalshi.yml`.

> **Note:** The "Colorado Regional Housing Predictions (2025)" section was removed from
> `colorado-deep-dive.html` on 2026-11-04. Its figures were hard-coded and its stated ranges
> ("10th-90th percentile of published forecasters") had no source data in the repo.

**Required GitHub Actions secrets** (Settings → Secrets and variables → Actions):

| Secret                | Description |
|-----------------------|-------------|
| `KALSHI_API_KEY`      | Kalshi access-key ID |
| `KALSHI_API_SECRET`   | RSA private key in PEM format |
| `KALSHI_API_BASE_URL` | *(Optional)* Defaults to `https://trading-api.kalshi.com` |

If the secrets are not configured or the Kalshi API is unreachable, the workflow writes an
empty `data/kalshi/prediction-market.json` and the dashboard automatically falls back to its
built-in illustrative demo values — the dashboard never breaks.

**Running the fetch script locally:**

```bash
# Without credentials — writes empty fallback JSON (dashboard uses mock data)
node scripts/kalshi/fetch_kalshi_prediction_markets.js

# With credentials
KALSHI_API_KEY=<key_id> \
KALSHI_API_SECRET="$(cat /path/to/private_key.pem)" \
  node scripts/kalshi/fetch_kalshi_prediction_markets.js
```

**Configuring market tickers:** Open `scripts/kalshi/fetch_kalshi_prediction_markets.js` and
update the `seriesTicker` / `eventTicker` fields in the `MARKET_CONFIG` array with the
verified Kalshi series or event tickers for each housing metric.

## Deployment

### GitHub Pages (Recommended)

1. Fork / push this repo to GitHub
2. Go to **Settings → Pages**
3. Source: `Deploy from a branch` → `main` / `/ (root)`
4. The 67 GitHub Actions workflows in `.github/workflows/` handle deploy, data refresh, audits, and monitoring automatically

### Local Development

```bash
# Using npx serve (no install needed)
npx serve . -p 3000

# Or Python 3
python3 -m http.server 3000
```

Then open `http://localhost:3000`

### Netlify / Vercel

Drop the repo into Netlify or Vercel with these settings:
- **Build command**: *(none — static site)*
- **Publish directory**: `.` (root)

## Data Sources

All data is sourced from authoritative public sources (20+ APIs and datasets):

| Source | Data |
|--------|------|
| [IRS LIHTC Database](https://www.irs.gov/credits-deductions/businesses/low-income-housing-tax-credit) | Annual allocation caps and per-capita amounts |
| [U.S. Census ACS](https://www.census.gov/programs-surveys/acs) | AMI, income, housing cost burden, demographics |
| [Census LEHD/LODES](https://lehd.ces.census.gov/) | Workforce commuting patterns (origin-destination) |
| [Census TIGERweb](https://tigerweb.geo.census.gov/) | Incorporated place boundaries, CDPs |
| [Federal Reserve FRED](https://fred.stlouisfed.org/) | Construction costs, CPI, interest rates |
| [HUD / HUDUSER](https://www.huduser.gov/) | Fair market rents, income limits, QCT/DDA designations |
| [HUD eGIS ArcGIS](https://hudgis-hud.opendata.arcgis.com/) | QCT/DDA polygon overlays, PHA locations |
| [CHFA ArcGIS](https://services.arcgis.com/VTyQ9soqVukalItT/) | **Primary** Colorado LIHTC project locations |
| [FEMA NFHL](https://www.fema.gov/flood-maps) | Flood zone designations by tract |
| [EPA EJScreen / EJI](https://ejscreen.epa.gov/) | Environmental justice index, social vulnerability |
| [EPA Smart Location Database](https://www.epa.gov/smartgrowth/smart-location-mapping) | Transit access, walkability, job accessibility |
| [USDA Food Access Atlas](https://www.ers.usda.gov/data-products/food-access-research-atlas/) | Food desert designations |
| [Opportunity Insights](https://opportunityinsights.org/) | Upward mobility metrics by tract |
| [NOAA CDO](https://www.ncdc.noaa.gov/cdo-web/) | Climate normals, extreme weather stations |
| [Colorado DWR](https://dwr.state.co.us/) | Water district infrastructure (78 districts) |
| [Colorado DOLA](https://demography.dola.colorado.gov/) | Population projections, demographic estimates |
| [Colorado CDLE](https://www.colmigateway.com/) | Job vacancy rates by industry/region |
| [Colorado CDE](https://www.cde.state.co.us/) | School quality ratings |
| [CDOT](https://www.codot.gov/) | Traffic connectivity, AADT counts |
| [NHPD](https://preservationdatabase.org/) | National Housing Preservation Database |
| [BLS & BEA](https://www.bls.gov/) | Employment, wages, economic indicators |

> **Colorado LIHTC Data Provenance:** For Colorado, the CHFA ArcGIS FeatureServer is queried first for LIHTC project data. If it is unreachable or returns no data, the system automatically falls back to the HUD LIHTC ArcGIS service. The active data source is labeled (Source: CHFA / Source: HUD) on all Colorado LIHTC project listings and popups.

## Multi-Tier Fallback & Persistent Backup

All map overlay data (LIHTC, QCT, DDA) uses a four-tier fallback strategy so pages remain functional even when live APIs are unavailable:

| Tier | Source | Notes |
|------|--------|-------|
| 1 | **Live API** (CHFA ArcGIS → HUD ArcGIS) | Most current data; tried first |
| 2 | **Local `/data/` file** (e.g., `data/chfa-lihtc.json`) | Written by CI scripts on each successful deploy |
| 3 | **GitHub Pages backup** (`https://pggllc.github.io/Housing-Analytics/data/…`) | Same files served as static assets; always reflects the last good CI run |
| 4 | **Minimal embedded JSON** | Hard-coded representative records; used only if all above fail |

The persistent backup in tiers 2 and 3 is kept current by running `scripts/fetch-chfa-lihtc.js` (and equivalent scripts) as part of the GitHub Actions deploy workflow. No extra infrastructure is needed — the committed `/data/` files become the GitHub Pages backup automatically.

### Critical Data Files

The following files in `/data/` are **referenced by the UI but are not included as blank placeholders** because they require live data to be meaningful. Panels that depend on them show a warning/placeholder until the files are supplied:

| File | Referenced by | How to supply |
|------|--------------|--------------|
| `data/car-market.json` | `colorado-deep-dive.html` CAR market KPI panel | Run `node scripts/fetch-car-data.js` or configure the `FETCH_CAR_DATA` GitHub Actions workflow |
| `data/policy/prop123_jurisdictions.json` | `colorado-deep-dive.html` Prop 123 commitment table (`js/prop123-map.js`) | Populate from the [CDOLA commitment-filings portal](https://cdola.colorado.gov/commitment-filings) or run `node scripts/fetch-prop123.js` if available |

Without these files the affected panels display placeholder dashes or an explanatory message rather than crashing. All other panels continue to function normally.

## Browser Support

- Chrome 90+, Firefox 90+, Safari 14+, Edge 90+
- Requires CSS Custom Properties, Grid, and `color-mix()` (for hover effects)
- `color-mix()` gracefully degrades on older browsers — hover states just use the base color

## Automated Site Audit

The repository includes a Playwright-based audit workflow that loads key pages, records console errors and failed network requests, verifies that map/data requests fire, and produces JSON + HTML reports as GitHub Actions artifacts.

### Running locally

1. Start the static server (serves the repo root like GitHub Pages):
   ```bash
   node scripts/audit/serve-static.mjs
   ```
2. In a separate terminal, run the audit:
   ```bash
   AUDIT_BASE_URL=http://127.0.0.1:8080 npm run audit:site
   ```
3. Open `audit-report/<timestamp>/report.html` in your browser to view results.

### CI workflow

The `site-audit.yml` GitHub Actions workflow runs automatically on pull requests and can be triggered manually via `workflow_dispatch`. After a run, download the **audit-report** artifact from the Actions summary page and open `report.html` to inspect results.

The audit only fails CI on **hard failures**:
- JavaScript runtime errors
- Missing local data files (4xx on local requests)
- ArcGIS/Tigerweb service failures (5xx or network error)

### Audit diagnostics panel (`?audit=1`)

Four dashboards include `js/audit-hook.js`, which activates an overlay panel when the `?audit=1` query parameter is present. The panel shows the last 20 fetch/XHR URLs and any failures. It does nothing when the parameter is absent, so it has no effect on normal production use.

Example: `https://pggllc.github.io/Housing-Analytics/economic-dashboard.html?audit=1`

## License

MIT © COHO Analytics

This tool is provided for educational and research purposes. All economic data is sourced from public federal and state databases. This is not investment advice.

## Actionable Recommendations

- Docs and site-audit pipeline are automatically updated after every merge.

## 