#!/usr/bin/env node
/**
 * source-url-sweep.mjs
 *
 * Verify external source-citation URLs are still reachable.
 *
 * Scans:
 *   - DATA-MANIFEST.json
 *   - js/citations.js
 *   - root-level *.html href attributes
 *
 * Exit codes:
 *   0 => all URLs are OK (or allow-listed / timeout-only outcomes)
 *   1 => at least one hard failure (404/5xx/network)
 *   2 => script-level failure
 */

import fs from "node:fs/promises";
import path from "node:path";
import readline from "node:readline";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { BROWSER_USER_AGENT, BROWSER_ACCEPT } from "./url-health-policy.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

const TIMEOUT_MS = 10_000;
const CONCURRENT = 8;

const ALLOW_LIST = new Set([
  // St. Vrain Habitat for Humanity (data/hna/local-resources.json): CI's fetch fails on the host, but the page loads
  // with its own title to a client outside CI, read 2026-12-20 (HA #3427). Kept in sync with url-health-sweep.mjs.
  'https://stvrainhabitat.org/',
  // Preservation in Colorado (preservation-guide.html): colorado.gov answers scripted clients with 403; all three
  // read through a web reader 2026-12-10 (DOH Sell a Park; DOLA Prop 123 unit counting; CHFA Prop 123 slides on OEDIT).
  "https://doh.colorado.gov/sell-a-park",
  "https://cdola.colorado.gov/unit-counting",
  "https://oedit.colorado.gov/sites/coedit/files/documents/chfa_prop_123_stakeholder_engagement_meeting_slides_1_1.pdf",
  // laplatahousing.colorado.gov (CloudFront) answers CI with 404 and other
  // scripted clients with 403, but serves these documents to a reader fetch;
  // both read 2026-11-12 (RHA DIDF release; RHA Resolution 2025-05). Cited by
  // data/policy/local-housing-funds.json (La Plata catalyst fund records).
  'https://laplatahousing.colorado.gov/sites/laplatahousing/files/documents/DIDF%20Funds%20RHA%20Press%20Release%204.3.24.pdf',
  'https://laplatahousing.colorado.gov/sites/laplatahousing/files/documents/Resolution%2025-05_Catalyst%20Transfer_251211.pdf',
  // Colorado Springs Chamber & EDC — 403s every non-browser client, including
  // curl with a full browser UA, but loads normally in a real browser
  // (verified 2026-09-09: "Business in Colorado Springs | Colorado Springs
  // Chamber & EDC", redirects www -> apex). WAF bot-blocking, not rot (#1549).
  'https://www.coloradospringschamberedc.com/',
  'https://coloradospringschamberedc.com/',
  // Bot-blocked / transient hosts verified live in a real browser during the
  // 2026-07-20 weekly sweep triage (#1268). All returned 200 (or a Cloudflare
  // bot-gate for congress.gov) with a browser UA; none are genuinely dead.
  // Keep in sync with url-health-sweep.mjs.
  // Redfin WAF returns 405 to CI; verified live 2026-10-05; cited by
  // data/market/redfin-city-observations-co.json
  // (Colorado Springs supplement, #2089).
  "https://www.redfin.com/city/4147/CO/Colorado-Springs/housing-market",
  // CBS News returns 406 to CI probes; verified live 2026-10-20 (200 with a
  // browser UA); cited by data/deals/arapahoe-psh-aurora.json.
  "https://www.cbsnews.com/colorado/news/us-bank-grant-brothers-redevelopment-build-affordable-homes-aurora",
  // Same CBS 406 to CI; verified live 2026-10-21 (200 with a browser UA);
  // cited by data/deals/grove-at-cottonwood-broomfield.json.
  "https://www.cbsnews.com/colorado/news/new-neuro-diverse-affordable-housing-broomfield",
  // Same CBS 406 to CI; verified live 2026-10-30; cited by the neuro-inclusive housing brief
  // (data/policy_briefs_curated.json, Wellspring Community, Castle Rock).
  "https://www.cbsnews.com/colorado/news/nonprofit-castle-rock-hotel-housing-adults-intellectual-developmental-disabilities",
  // cited by data/deals/harvest-hill-broomfield.json; verified live 2026-10-21.
  "https://www.cbsnews.com/colorado/news/harvest-hill-broomfield-groundbreaking-affordable-housing/",
  // Kittle Property Group answers non-browser clients with a 307 loop; verified
  // live 2026-10-21 (200 with a browser UA); cited by data/deals/compass-pointe-pueblo.json.
  "https://kittleproperties.com/uncategorized/bringing-sought-after-rental-housing-to-pueblo-colorado/",
  // FinancialContent's Business Wire reprint loops redirects for non-browser clients; verified
  // live 2026-10-21 (200 with a browser UA); cited by data/deals/addie-at-metro-center-aurora.json.
  "https://markets.financialcontent.com/woonsocketcall/article/bizwire-2024-1-8-april-housing-and-dominium-bring-development-partnership-to-colorado-with-plans-for-222-new-affordable-housing-units",
  'https://cdphe.colorado.gov/air-pollution/building-performance-standard-rule',
  'https://dpt.colorado.gov/property-tax-exemption-for-senior-citizens-and-veterans-with-a-disability',
  'https://federalfunds.colorado.gov/solar-for-all',
  'https://www.aspendailynews.com/news/aspen-voters-approve-tax-on-strs/article_38fb65be-5fd1-11ed-a044-07397408fcc4.html',
  'https://www.colorado.gov/governor/news/polis-administration-announces-funding-support-large-building-energy-efficiency-and',
  'https://www.congress.gov/bill/119th-congress/house-bill/2854',
  'https://www.congress.gov/bill/119th-congress/senate-bill/1686',
  'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Transportation/MapServer/2/query',
  'https://pagosasprings.co.gov/AgendaCenter',
  "https://overpass-api.de/api/interpreter", // POST-only API
  // MCDC Geocorr: Node fetch from CI fails before any HTTP status on every try
  // since 2026-10-24, and curl fails certificate verification. Cited by
  // methods.html as an example block-weighted crosswalk; recheck in a browser.
  "https://mcdc.missouri.edu/applications/geocorr.html",
  // CFPB HMDA Data Browser API — returns 400 to bare GET (requires query
  // params like states/counties/years/actions_taken). The endpoint is
  // healthy; the URL sweep just doesn't pass query params.
  "https://ffiec.cfpb.gov/v2/data-browser-api/view/aggregations",
  // OSRM Table API base — returns 400 to a bare GET by design (requires
  // coordinate path segments + sources/destinations params). Recorded in
  // travel_time_matrix_co.json meta as the routing endpoint; healthy when
  // called with parameters (verified via live route re-queries 2026-07-19).
  "https://router.project-osrm.org/table/v1/driving",
  // Photon search API base (OpenStreetMap address search as you type, js/address-geocode.js and
  // hub/geocode.js) — returns 400 to a bare GET by design (requires q=). Healthy with a query
  // (verified 2026-12-04: q=1313 Sherman St, Colorado box, 200 with GeoJSON).
  "https://photon.komoot.io/api/",
  // Known sources that frequently block CI user-agents.
  // Polymarket sits behind Cloudflare and drops datacenter connections
  // outright (no HTTP status), so the sweep can't classify it as WAF —
  // it fetches 200 from residential IPs. Verified 2026-07-18.
  "https://polymarket.com",
  "https://polymarket.com/",
  // Yahoo Finance rate-limits datacenter IPs and drops the connection
  // rather than returning a status, so it lands in the hard-failure
  // bucket instead of the WAF bucket like the other bot-blocked hosts.
  // Verified 2026-08-18: plain curl gets HTTP 429, a browser user-agent
  // gets HTTP 200 — the host is healthy, the CI probe is throttled.
  "https://finance.yahoo.com",
  "https://finance.yahoo.com/",
  "https://www.novoco.com",
  "https://www.novoco.com/",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits/2026-federal-lihtc-information-by-state",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits/qct-dda-mapping-tool",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits/lihtc-basics",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits/rankings",
  "https://www.ncsha.org",
  "https://www.ncsha.org/",
  "https://www.ncsha.org/feed/",
  "https://www.ncsha.org/advocacy-issues/housing-credit/",
  "https://www.congress.gov/",
  "https://www.congress.gov/bill/118th-congress/house-bill/6644",
  "https://www.cbre.com/insights",
  "https://www.cbre.com/insights/books/us-real-estate-market-outlook-2025/multifamily",
  "https://www.ffiec.gov/craadweb/main.aspx",
  // DOL blocks CI user-agents across whole domain (returns 404 / Cloudflare
  // challenge to non-browser requests). Davis-Bacon page is accessible
  // to real browsers — verified manually.
  "https://www.dol.gov/agencies/whd/government-contracts/construction",
  "https://cdola.colorado.gov/commitment-filings",
  "https://cdola.colorado.gov/housing",
  "https://cdola.colorado.gov/prop123",
  // DOLA releases cited by southwest awards in dola-awards.json. cdola.colorado.gov
  // answers CI with 404; both read live through a web reader 2026-10-30.
  "https://cdola.colorado.gov/press-release/more-than-17-million-has-been-granted-by-the-department-of-local-affairs-to-support",
  "https://cdola.colorado.gov/press-release/the-department-of-local-affairs-awards-over-31m-in-second-round-of-the",
  // DOLA's Prop 123 law and fast-track guidance pages, cited by the HNA
  // compliance section. Same cdola.colorado.gov CI blocking as the entries
  // above; both returned 200 to the 2026-10-18 Prop 123 legal check.
  "https://cdola.colorado.gov/about-proposition-123",
  "https://cdola.colorado.gov/prop123fasttrack",
  // HNA renderer source links that are public agency/program landing pages
  // but block or reset CI fetches. Keep as visible citations in the app; the
  // weekly URL-health sweep still records them as allow-listed.
  "https://co.chfainfo.com/",
  "https://co.chfainfo.com/find-a-tax-credit-property",
  "https://www.rd.usda.gov/programs-services/multifamily-housing-programs/",
  // DOLA/SDO moved machine-readable population data from the old
  // demography.dola.colorado.gov pages to public GCS CSVs.
  "https://storage.googleapis.com/co-publicdata/profiles-county.csv",
  "https://storage.googleapis.com/co-publicdata/components-change-county.csv",
  "https://storage.googleapis.com/co-publicdata/sya-county.csv",
  // Kalshi prediction-markets API base — requires authenticated header
  // (KALSHI_API_KEY/KALSHI_API_SECRET). Returns 401 to unauthenticated
  // probes from the URL sweep; endpoint is healthy.
  "https://trading-api.kalshi.com/trade-api/v2",
  // BLS blocks CI user-agents across all subpaths (returns 403).
  "https://www.bls.gov/cew/",
  "https://www.bls.gov/ppi/",
  "https://www.bls.gov/ppi",
  "https://www.bls.gov/cps",
  "https://www.bls.gov/jlt",
  "https://www.bls.gov/lau/",
  "https://www.bls.gov/data/",
  // Colorado Division of Local Government — blocks CI agents on
  // every path (returns 403 to non-browser user-agents).
  "https://dlg.colorado.gov/",
  "https://dlg.colorado.gov/news-article/final-housing-needs-assessment-methodology-and-displacement-risk-assessment-guidance",
  // GitHub settings URLs require authentication and are not publicly reachable.
  "https://github.com/pggLLC/Housing-Analytics/settings/secrets/actions",
  // Project Pages site is served under /Housing-Analytics/; user root returns
  // 404 even while the site is healthy.
  "https://pggllc.github.io/",
  // USDA RD public data/catalog pages intermittently return 404 to CI
  // probes while the program landing/data-set pages remain browser-accessible.
  "https://www.rd.usda.gov/data-sets/multi-family-housing-rentals",
  // Polymarket event pages are ephemeral reference links; live data comes
  // from the Gamma API cache, not from these event landing pages.
  "https://polymarket.com/event/april-unemployment-rate-372",
  "https://polymarket.com/event/fed-decision-in-april",
  "https://polymarket.com/event/fed-decision-in-june-825",
  "https://polymarket.com/event/gdp-growth-in-2026",
  "https://polymarket.com/event/how-high-will-inflation-get-in-2026",
  "https://polymarket.com/event/how-many-fed-rate-cuts-in-2026",
  "https://polymarket.com/event/tech-layoffs-up-or-down-in-2026",
  "https://polymarket.com/event/us-recession-by-end-of-2026",
  "https://polymarket.com/event/what-will-the-median-home-value-in-chicago-be-on-april-30",
  "https://polymarket.com/event/what-will-the-median-home-value-in-the-los-angeles-metro-area-be-on-april-30",
  "https://polymarket.com/event/what-will-the-median-home-value-in-the-us-be-on-april-30",
  // FEMA flood-maps page returns 403 to CI user-agents but is accessible to
  // real browsers — verified manually 2026-05-09.
  "https://www.fema.gov/flood-maps",
  // LEHD (Longitudinal Employer-Household Dynamics) Census endpoints
  // started returning 403 to CI user-agents around 2026-05-10. Dataset
  // (LODES) and documentation are accessible to real browsers and
  // continue to power LEHD commute-flow analysis on the HNA page.
  "https://lehd.ces.census.gov/data/lodes/LODES8/",
  "https://lehd.ces.census.gov/doc/help/onthemap/LODESTechDoc.pdf",
  // Harvard JCHS (Joint Center for Housing Studies) returns 403 to CI
  // user-agents (Akamai bot protection). Real browsers reach the home
  // page fine — verified manually 2026-05-15.
  "https://www.jchs.harvard.edu/",
  // Town of Bayfield serves a Cloudflare challenge to every non-browser
  // client (403, cf-mitigated: challenge), from CI and from a home Mac alike.
  // Its documents are cited to the Town site; verified in a browser 2026-10-29.
  "https://www.bayfieldgov.org/",
  // SAGE (AERA Open) and the LODES 2023 and 2024 primary-jobs files answer 403 to non-browser clients;
  // both verified in a browser 2026-10-29 (cited on commuting.html and in commute-strength.json).
  "https://doi.org/10.1177/23328584241287792",
  "https://lehd.ces.census.gov/data/lodes/LODES8/co/od/co_od_main_JT01_2023.csv.gz",
  "https://lehd.ces.census.gov/data/lodes/LODES8/co/od/co_od_main_JT01_2024.csv.gz",
  "https://lehd.ces.census.gov/data/lodes/LODES8/co/co_xwalk.csv.gz",
  // Novoco LIHTC mapping tool subpath — same 403 bot-protection as
  // other novoco.com pages already in the list above.
  "https://www.novoco.com/resource-centers/low-income-housing-tax-credits/lihtc-mapping-tool",
  // Programmatic APIs that return 400/405 to bare GET (require query
  // params / POST body / API key). Endpoints are healthy when used as
  // documented; the sweep just can't probe them with an empty request.
  "https://api.stlouisfed.org/fred/series/observations",
  "https://api.stlouisfed.org/fred/series/observations?series_id=CPIAUCSL",
  "https://api.stlouisfed.org/fred/series/observations?series_id=CUUR0000SAH1",
  "https://api.stlouisfed.org/fred/series/observations?series_id=UNRATE",
  "https://api.stlouisfed.org/fred/series/observations?series_id=MORTGAGE30US",
  "https://api.stlouisfed.org/fred/series/observations?series_id=COBPPRIV",
  "https://api.bls.gov/publicAPI/v2/timeseries/data/",
  "https://enviro.epa.gov/enviro/ef_metadata_json.ef_get_facility_info",
  // Census QuickFacts + colmigateway + bls.gov/emp blocked by bot
  // protection — accessible to real browsers.
  "https://www.census.gov/quickfacts/CO",
  "https://www.colmigateway.com/",
  "https://www.bls.gov/emp/",
  // USGS / DOT / EPA portals that block CI user-agents.
  "https://www.usgs.gov/national-hydrography/national-hydrography-dataset",
  "https://www.transit.dot.gov/ntd",
  // Auth-required API endpoints (transit.land + regrid require an API key).
  "https://transit.land/api/v2/rest",
  "https://app.regrid.com/api/v2/parcels/point",
  // Kalshi rate-limits or blocks CI agents (429); homepage + API.
  "https://kalshi.com/",
  "https://api.kalshi.com/trade-api/v2/markets",
  // Colorado Association of Realtors — Akamai bot protection (403),
  // accessible to real browsers. Verified manually 2026-05-24.
  "https://www.coloradorealtors.com/market-trends/",
  // FHLBank Topeka HSP page — the WAF returns HTTP 500 (not 403) to
  // GitHub Actions IPs, so it lands in the hard 5XX bucket instead of the
  // soft WAF bucket. Accessible to real clients: verified 2026-08-04 with
  // four consecutive HTTP 200s from a residential IP (plain curl AND
  // browser UA), page states the $15,000 HSP grant figure cited by
  // data/policy/developer-ownership-funding.json. Same
  // WAF-masquerading-as-server-error pattern as the 415 cases above.
  "https://www.fhlbtopeka.com/services-and-programs/community/turnkey/hsp",
  // UCLA Lewis Center for Regional Policy Studies — returns HTTP 415
  // (Unsupported Media Type) to CI user-agents; accessible to real
  // browsers and was returning 200 on 2026-06-08 per url-health.json.
  // The redirect target (https://lewis.ucla.edu/) is also allow-listed
  // to avoid a second failure if fetch follows the redirect.
  "https://www.lewis.ucla.edu/",
  "https://lewis.ucla.edu/",
  // Up for Growth — returns HTTP 415 to CI user-agents, accessible to
  // real browsers. Same pattern as lewis.ucla.edu.
  "https://upforgrowth.org/",
  // Bell Policy Center — returns HTTP 415 to GitHub Actions user-agents,
  // accessible to real browsers. Verified via browser/manual sweep context
  // 2026-06-28.
  "https://www.bellpolicy.org/",
  // Public data/news/program sources that are live in browsers but regularly
  // hit Census session handling or publisher/agency WAFs from CI probes.
  "https://data.census.gov/",
  "https://data.census.gov/table/ACSDP5Y2023.DP03",
  "https://data.census.gov/table/ACSDP5Y2023.DP04",
  "https://data.census.gov/table/ACSDP5Y2023.S0801",
  "https://data.census.gov/table/ACSDP5Y2024.DP03",
  "https://data.census.gov/table/ACSDP5Y2024.DP04",
  "https://data.census.gov/table/ACSDP5Y2024.DP05",
  "https://data.census.gov/table/ACSDT1Y2023.B25014",
  "https://data.census.gov/table/ACSDT1Y2023.B25070",
  "https://data.census.gov/table/ACSDT5Y2023.B19001",
  "https://data.census.gov/table/ACSDT5Y2023.B25063",
  "https://www.aspendailynews.com/news/real-estate-transfer-taxes-generated-24m-for-aspen-in-2024/article_ddb7c460-d4b1-11ef-a44f-c73b4485ca71.html",
  "https://www.aspendailynews.com/election2024/worker-housing-1a-question-wins-in-pitco-snowmass/article_cc595d4c-9c02-11ef-ab38-ab00dd3f75ac.html",
  "https://www.aspendailynews.com/news/pitco-to-give-2-million-more-to-housing-coalition/article_fc9686ac-dc33-4227-a0ef-6fd7a3036cea.html",
  "https://kdvr.com/2018/08/28/new-marijuana-taxes-will-fund-affordable-housing-in-denver/",
  "https://kdvr.com/news/new-marijuana-taxes-will-fund-affordable-housing-in-denver/",
  "https://www.fcgov.com/socialsustainability/landbank",
  "https://www.fcgov.com/socialsustainability/developmentincentives",
  "https://www.colorado.gov/governor/news/11451-laying-groundwork-more-housing-affordable-polis-administration-announces-first",
  "https://homesfund.org/mortgage-assistance/",
  "https://www.themountainmail.com/news/article_d76b5c16-0d6a-11ef-8fd8-6794e7e5b324.html",
  // FEMA NFHL ArcGIS MapServer — intermittent fetch failures from CI
  // (ECONNRESET / DNS hiccups), but the canonical NFHL source used by
  // js/data-map.js at runtime via Esri Leaflet against the same
  // endpoint. Allow-listed so a transient FEMA outage doesn't block
  // PR merges.
  "https://hazards.fema.gov/arcgis/rest/services/public/NFHL/MapServer",
  // BLS CEW data API — use the CSV variant; the same .json URL is dead.
  "https://data.bls.gov/cew/data/api/2024/a/area/08001.csv",
  // RTD Denver open-data portal — the URL in fetch-parcel-zoning-data.yml
  // is a documentation comment noting the source of the GTFS feed used at
  // runtime.  The RTD open-data portal page has since moved; actual transit
  // data is fetched at runtime via transitfeeds.com.
  "https://www.rtd-denver.com/open-data",
  // Census TIGER/Web GENZ2024 cartographic boundary file — the 2024-vintage
  // GeoJSON boundary files had not yet been published at this path as of
  // mid-2026.  The market_data_build health-check probe falls through to
  // older-vintage data when this probe returns 404; it is not an active
  // download URL.
  "https://www2.census.gov/geo/tiger/GENZ2024/json/cb_2024_08_tract_500k.json",
  // Zillow Research static CSV (days_to_close) — Zillow reorganized their
  // public_csvs directory in early 2026; the days_to_close dataset was
  // removed or renamed.  The zillow-data-sync workflow handles the download
  // failure gracefully with `|| echo "Days to close download failed"` and
  // continues without the file.
  "https://files.zillowstatic.com/research/public_csvs/days_to_close/Metro_days_to_close_uc_sfrcondo_month.csv",
  // Dead RSS feeds (all return 404 as of 2026-06-10, F253).  Novogradac
  // removed their public RSS feed; HUD Exchange and the Colorado General
  // Assembly feeds also went dark.  These URLs appear in
  // configure-alerts-feeds.yml which is being updated to remove them.
  // The Google News queries already referenced in those workflows cover
  // the same topical surface area.
  "https://www.novoco.com/rss.xml",
  "https://www.hudexchange.info/feed/",
  "https://leg.colorado.gov/rss.xml",
  // Bot-blocked / transient hosts verified live in a real browser during the
  // 2026-07-30 weekly sweep triage (#1326). Keep in sync with url-health-sweep.mjs.
  "https://andthewest.stanford.edu/2019/astride-two-wests-colorado-county-faces-a-tricky-economic-balance/",
  "https://www.chaffeecountytimes.com/news/chaffee-county-rejects-lodging-tax/article_53e3089a-a079-48b4-a8c8-9c5c0e76db4b.html",
  "https://www.deltaschools.com/",
  "https://www.novoco.com/products/novogradac-qualified-census-tract-estimator",
  "https://www.novoco.com/resource-centers/affordable-housing-tax-credits/rent-income-limit-calculator",
  "https://www.purgatory.ski/",
  // Weekly sweep 2026-11-08 (#2744). These load for a normal client; the sweep
  // is blocked or times out. Keep in sync with url-health-sweep.mjs.
  // FRED series pages time out for automated clients (every fred.stlouisfed.org
  // /series page in data/url-health.json does). Both series are live: the FRED
  // API fetch writes them to data/fred-data.json daily. Cited by
  // economic-dashboard.html and js/census-geo.js.
  "https://fred.stlouisfed.org/series/COMPUTSA",
  "https://fred.stlouisfed.org/series/UNDCONTSA",
  // CBS News returns 406 to CI probes; 200 with a plain client 2026-11-08;
  // cited by data/deals/warren-village-iii-denver.json.
  "https://www.cbsnews.com/colorado/news/crews-break-ground-on-warren-village-iii-affordable-housing-services-expansion/",
  // 1310 KFKA returns 503 to CI on two sweeps; 200 with a plain client
  // 2026-11-08 ("Construction Underway On Housing Development In Greeley");
  // cited by data/deals/starrise-at-north-weld-village-greeley.json.
  "https://1310kfka.com/news/06/construction-underway-on-housing-development-in-greeley/",
]);

const SKIP_PATTERNS = [
  // Verified 2026-08-16: these agency pages return HTTP 403 even with a
  // browser UA. Skip the exact true-WAF citations while retaining checks for
  // all other DOL and USDA pages.
  /^https:\/\/www\.dol\.gov\/general\/topic\/benefits-other\/?$/,
  /^https:\/\/www\.rd\.usda\.gov\/programs-services\/single-family-housing-programs\/single-family-housing-direct-home-loans\/?$/,
  /^https:\/\/www\.rd\.usda\.gov\/programs-services\/single-family-housing-programs\/single-family-housing-guaranteed-loan-program\/?$/,
  /^mailto:/i,
  /^tel:/i,
  /^javascript:/i,
  /^#/,
  /localhost/i,
  // Loopback / link-local IPs only appear in example comments for
  // dev-server URLs (npx http-server, audit fixtures). They're not
  // "broken external citations".
  /^https?:\/\/127\.\d+\.\d+\.\d+/i,
  /^https?:\/\/0\.0\.0\.0/i,
  /^\/\//,
  /\$\{/,
  // Bare shell / GitHub Actions environment-variable references such as
  // $GITHUB_REPOSITORY, $GITHUB_RUN_ID, $GITHUB_REF, etc.  These appear in
  // workflow step scripts and Markdown body strings like:
  //   https://github.com/$GITHUB_REPOSITORY/actions/runs/$GITHUB_RUN_ID
  // They are not literal URLs and will always return 404 when probed, so we
  // skip any URL that contains a `$UPPERCASE` token.  The pattern matches
  // uppercase-only tokens (env-var convention) to avoid colliding with CSS/
  // Sass `$variable` patterns (which use lowercase).
  /\$[A-Z_][A-Z0-9_]*/,
  // Placeholder / test API key — URLs of the form `?api_key=test` are used
  // in audit-endpoints.yml to probe whether an endpoint is reachable without
  // burning a real credential.  The FRED API returns 400 for invalid keys
  // (the workflow treats both 200 and 400 as "up"); the sweep must not
  // hard-fail on this expected 400.
  /[?&]api_key=test\b/i,
  // Single-brace placeholders that will never resolve to a literal URL:
  //   - Leaflet/Mapbox/MapLibre tile templates: {s}, {z}, {x}, {y}, {r}
  //   - Python f-string formatters in source comments / docstrings:
  //     {acs5_year}, {qs}, {county}, etc.
  // The pattern matches both single chars and snake/kebab/word placeholders
  // so we don't have to chase each new f-string with a one-off allow-list.
  /\{[a-z_][a-z_0-9-]*\}/i,
  /^https?:\/\/fonts\.googleapis\.com/i,
  /^https?:\/\/fonts\.gstatic\.com/i,
  // Content-Security-Policy source expressions are not fetchable URLs. A CSP
  // value is a single string of space-separated hosts split by `;` into
  // directives, so extracting "URLs" from one yields two junk shapes:
  //   - wildcard hosts:      https://*.arcgis.com
  //   - directive fragments: https://server.arcgisonline.com;
  // Neither can be probed. Skip a wildcard in the host position, and skip any
  // URL carrying a `;` inside its authority (never legal in a hostname).
  /^https?:\/\/\*\./i,
  /^https?:\/\/[^/]*;/,
  // Example placeholders in documentation/comments are not real citations.
  /^https?:\/\/example\.(com|net|org)(\/|$)/i,
  /^https?:\/\/\.\.\.(\/|$)/i,
  /^https?:\/\/cdn\.jsdelivr\.net/i,
  /^https?:\/\/unpkg\.com/i,
  /^https?:\/\/cdnjs\.cloudflare\.com/i,
  // Patreon throttles GitHub Actions IPs with 403 on every request.
  // The only patreon.com URLs in this repo are transitive npm dependency
  // funding metadata inside package-lock.json — not citations we authored.
  /^https?:\/\/(www\.)?patreon\.com\//i,
  // HUD's API endpoints (huduser.gov/hudapi/public/...) require Bearer
  // tokens as of 2025-Q4 — the sweep would otherwise hard-fail every PR
  // that mentions an HUD API URL in a docstring or script. The /portal/
  // landing pages stay in scope (public docs).
  /^https?:\/\/(www\.)?huduser\.gov\/hudapi\//i,
  // The member site's new address (paul, 6 Dec 2026). It sits behind the
  // member sign-in, has no DNS record until the member release that turns it
  // on, and is never a source citation. Exact host only (then `/` or end),
  // so no look-alike or userinfo trick can hide another host. The one
  // look-alike URL in member-sign-in tests is listed exactly.
  /^https?:\/\/members\.cohoanalytics\.com(\/|$)/i,
  /^https:\/\/members\.cohoanalytics\.com\.other\.example\.org\/$/,
];

function parseArgs() {
  const args = process.argv.slice(2);
  const paths = [];
  let baseRef = "origin/main";
  let headRef = "HEAD";
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--paths" && args[i + 1]) {
      paths.push(
        ...args[i + 1]
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      );
      i++;
    } else if (args[i] === "--base-ref" && args[i + 1]) {
      baseRef = args[i + 1];
      i++;
    } else if (args[i] === "--head-ref" && args[i + 1]) {
      headRef = args[i + 1];
      i++;
    }
  }
  return {
    diffAdded: args.includes("--diff-added"),
    baseRef,
    headRef,
    quiet: args.includes("--quiet"),
    json: args.includes("--json"),
    paths,
  };
}

function isHttpUrl(v) {
  return typeof v === "string" && /^https?:\/\//i.test(v);
}

function shouldSkip(url) {
  return SKIP_PATTERNS.some((rx) => rx.test(url));
}

function normalizeUrl(url) {
  try {
    const u = new URL(url);
    u.hash = "";
    return u.toString();
  } catch (_) {
    return url;
  }
}

function collectUrlsFromObject(obj, out = []) {
  if (obj === null || obj === undefined) return out;
  if (typeof obj === "string") {
    if (isHttpUrl(obj)) out.push(obj);
    return out;
  }
  if (Array.isArray(obj)) {
    for (const item of obj) collectUrlsFromObject(item, out);
    return out;
  }
  if (typeof obj === "object") {
    for (const v of Object.values(obj)) collectUrlsFromObject(v, out);
  }
  return out;
}

async function readManifestUrls() {
  const p = path.join(ROOT, "DATA-MANIFEST.json");
  const raw = await fs.readFile(p, "utf8");
  const parsed = JSON.parse(raw);
  return collectUrlsFromObject(parsed);
}

async function readCitations() {
  const p = path.join(ROOT, "js", "citations.js");
  const src = await fs.readFile(p, "utf8");
  const urls = [];
  const rx = /https?:\/\/[^\s"'`<>)]*/g;
  let m;
  while ((m = rx.exec(src)) !== null) {
    urls.push(m[0]);
  }
  return urls;
}

async function readHtmlUrls() {
  return readHtmlUrlsFromFiles();
}

async function readHtmlUrlsFromFiles(files = null) {
  const entries = await fs.readdir(ROOT, { withFileTypes: true });
  const rootHtmlFiles = entries
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith(".html"))
    .map((e) => path.join(ROOT, e.name));
  const htmlFiles = files
    ? files
        .map((f) => path.join(ROOT, f))
        .filter((p) => p.toLowerCase().endsWith(".html"))
    : rootHtmlFiles;

  const hrefRx = /href\s*=\s*["']([^"']+)["']/gi;
  const urls = [];
  for (const file of htmlFiles) {
    const src = await fs.readFile(file, "utf8");
    let m;
    while ((m = hrefRx.exec(src)) !== null) {
      const href = (m[1] || "").trim();
      if (isHttpUrl(href)) urls.push(href);
    }
  }
  return urls;
}

async function readUrlsFromExplicitPaths(pathsArg) {
  const files = pathsArg
    .map((p) => p.replace(/^\.\//, ""))
    .filter((p) => !p.includes(".."));
  const urls = [];

  for (const rel of files) {
    const abs = path.join(ROOT, rel);
    try {
      const src = await fs.readFile(abs, "utf8");
      if (rel === "DATA-MANIFEST.json" || rel.toLowerCase().endsWith(".json")) {
        try {
          const parsed = JSON.parse(src);
          collectUrlsFromObject(parsed, urls);
        } catch (_) {
          const rx = /https?:\/\/[^\s"'`<>)]*/g;
          let m;
          while ((m = rx.exec(src)) !== null) urls.push(m[0]);
        }
      } else if (rel.toLowerCase().endsWith(".html")) {
        const hrefRx = /href\s*=\s*["']([^"']+)["']/gi;
        let m;
        while ((m = hrefRx.exec(src)) !== null) {
          const href = (m[1] || "").trim();
          if (isHttpUrl(href)) urls.push(href);
        }
      } else {
        const rx = /https?:\/\/[^\s"'`<>)]*/g;
        let m;
        while ((m = rx.exec(src)) !== null) urls.push(m[0]);
      }
    } catch (_) {
      // Ignore absent/renamed files in diff lists.
    }
  }
  return urls;
}

// Files that hold text copied out of someone else's PDF by a watcher, not
// links the site publishes. PDF extraction breaks URLs at line wraps
// (a link split by a newline in the middle of its path), so their
// added lines always carry truncated URLs that 404. The watcher records the
// source document URL separately; that one is in normal data files.
const CAPTURED_TEXT_FILES = new Set([
  "data/audit/chfa-qap-watch.json",
]);

async function readUrlsFromAddedDiff(baseRef, headRef) {
  const urls = [];
  const child = spawn(
    "git",
    ["diff", "--unified=0", "--no-ext-diff", `${baseRef}...${headRef}`],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
  );

  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (chunk) => {
    stderr += chunk;
  });

  const rl = readline.createInterface({
    input: child.stdout,
    crlfDelay: Infinity,
  });

  // Track which file each added line belongs to, so captured third-party
  // text (see CAPTURED_TEXT_FILES) is not swept as if it were our own links.
  let file = "";
  for await (const line of rl) {
    if (line.startsWith("+++ ")) {
      file = line.replace(/^\+\+\+ (?:b\/)?/, "");
      continue;
    }
    if (CAPTURED_TEXT_FILES.has(file)) continue;
    urls.push(...extractUrlsFromAddedDiffLine(line));
  }

  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  if (code !== 0) {
    throw new Error(
      `git diff exited ${code}` + (stderr.trim() ? `: ${stderr.trim()}` : ""),
    );
  }

  return urls;
}

/** Every http(s) URL already committed at `ref`, verbatim. */
async function readUrlsPresentAt(ref) {
  const known = new Set();
  const child = spawn(
    "git",
    ["grep", "-h", "-o", "-E", "https?://[^[:space:]\"'`<>)]+", ref, "--",
     "*.html", "*.md", "*.mjs", "*.js", "*.json", "*.py", "*.css", "*.yml", "*.csv",
     // No extension, and its CSP is one long line: one new host re-adds every other.
     "_headers"],
    { cwd: ROOT, stdio: ["ignore", "pipe", "pipe"] },
  );
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  for await (const line of rl) {
    // `-E` here is POSIX ERE, where `\s` is not a class — use [:space:].
    const at = line.indexOf("http");
    if (at !== -1) known.add(line.slice(at));
  }
  // Exit 1 just means no matches; anything higher is a real git failure, and
  // an empty set would silently restore the old behaviour, so fail loudly.
  const code = await new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  if (code > 1) throw new Error(`git grep exited ${code} reading URLs at ${ref}`);
  return known;
}

function extractUrlsFromAddedDiffLine(line) {
  if (!line.startsWith("+") || line.startsWith("+++")) return [];
  const urls = [];
  const rx = /https?:\/\/[^\s"'`<>)]*/g;
  let m;
  while ((m = rx.exec(line.slice(1))) !== null) urls.push(m[0]);
  return urls;
}

async function probeUrl(url) {
  if (ALLOW_LIST.has(url)) {
    return { url, status: "ALLOW", http: null, message: "allow-listed" };
  }

  // Self-domain URLs (production site) are healthy iff the corresponding
  // file exists in this repo — the deployed page IS the repo file. Probing
  // production for a page that ships in the same PR is a guaranteed 404
  // (chicken-and-egg: first hit adding for-sale-market-study.html, #1405).
  const selfPrefix = "https://cohoanalytics.com/";
  if (url.startsWith(selfPrefix)) {
    const rel = url.slice(selfPrefix.length).split(/[?#]/)[0] || "index.html";
    try {
      await fs.access(path.join(ROOT, rel));
      return { url, status: "SELF", http: null, message: "self-domain — repo file exists" };
    } catch {
      return { url, status: "FAIL", http: 404, message: "self-domain — no matching repo file" };
    }
  }

  const ac = new AbortController();
  const timeout = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    // Try HEAD first; fallback to GET if server disallows HEAD.
    let res;
    try {
      res = await fetch(url, {
        method: "HEAD",
        redirect: "follow",
        signal: ac.signal,
        headers: { "User-Agent": BROWSER_USER_AGENT, "Accept": BROWSER_ACCEPT },
      });
      if (!res.ok) {
        res = await fetch(url, {
          method: "GET",
          redirect: "follow",
          signal: ac.signal,
          headers: { Range: "bytes=0-0", "User-Agent": BROWSER_USER_AGENT, "Accept": BROWSER_ACCEPT },
        });
      }
    } catch (_) {
      res = await fetch(url, {
        method: "GET",
        redirect: "follow",
        signal: ac.signal,
        headers: { Range: "bytes=0-0", "User-Agent": BROWSER_USER_AGENT, "Accept": BROWSER_ACCEPT },
      });
    }

    clearTimeout(timeout);
    if (res.ok) return { url, status: "OK", http: res.status, message: "" };
    if (res.status === 404) {
      return { url, status: "404", http: 404, message: "not found" };
    }
    if (res.status >= 500) {
      return { url, status: "5XX", http: res.status, message: "server error" };
    }
    /* F162 — 403 (and the 401/407/429 cluster) means the server is alive
       and reachable but is rejecting CI's user-agent or IP — typically
       Akamai/Cloudflare/AWS WAF bot-detection. Real users with browsers
       reach the URL fine. Demoted from the hard FAIL bucket to a soft
       WAF bucket so the report still calls them out (so a citation
       that's genuinely gone can still be noticed when 403 jumps to
       404), but a single 403 doesn't block CI on every PR. The
       EXEMPT_HOSTS array near line 75-170 already lists the
       known-permanent 403 cases; the WAF bucket catches the long tail
       of intermittent or new bot-blocking. */
    if (res.status === 403 || res.status === 401 || res.status === 407 || res.status === 429) {
      return {
        url,
        status: "WAF",
        http: res.status,
        message: `bot-blocked (HTTP ${res.status})`,
      };
    }
    return {
      url,
      status: "FAIL",
      http: res.status,
      message: "unexpected status",
    };
  } catch (err) {
    clearTimeout(timeout);
    if (
      err &&
      (err.name === "AbortError" || /aborted|timeout/i.test(String(err)))
    ) {
      return {
        url,
        status: "TIMEOUT",
        http: null,
        message: "request timed out",
      };
    }
    return {
      url,
      status: "FAIL",
      http: null,
      message: (err && err.message) || String(err),
    };
  }
}

/**
 * A single transient outage must not fail an unrelated PR.
 *
 * The sweep probes ~180 live external URLs. Across that many hosts a
 * momentary 502 or a dropped connection is routine, and until now one of
 * them turned the whole run red on a PR that never touched the URL —
 * #1544 failed on two govinfo.gov 502s and one govtrack.us network error
 * for a bill its diff does not mention, while the same URLs returned 200
 * two hours earlier.
 *
 * So we retry the two outcomes that are genuinely ambiguous — a 5XX and a
 * network-level failure — once each. A URL that is actually gone fails
 * both attempts and still blocks CI; a URL that blinked passes on the
 * second. 404 is not retried (a missing page does not un-miss itself),
 * and WAF/TIMEOUT already have their own non-blocking buckets.
 *
 * Allow-listing the flapping hosts would be the wrong fix: they work most
 * of the time, so suppressing them would hide the day they break for real.
 */
const RETRY_DELAY_MS = Number(process.env.SWEEP_RETRY_DELAY_MS ?? 1_500);

function isTransient(result) {
  if (!result) return false;
  if (result.status === "5XX") return true;
  // Network-level failure (DNS, reset, "fetch failed") — no HTTP response.
  if (result.status === "FAIL" && result.http === null) return true;
  return false;
}

async function checkUrl(url) {
  const first = await probeUrl(url);
  if (!isTransient(first)) return first;

  await new Promise((r) => setTimeout(r, RETRY_DELAY_MS));
  const second = await probeUrl(url);
  if (isTransient(second)) {
    // Failed twice — report the second attempt, noting it was confirmed.
    return { ...second, message: `${second.message} (confirmed on retry)` };
  }
  return second;
}

async function mapLimit(items, limit, mapper) {
  const results = new Array(items.length);
  let idx = 0;
  async function worker() {
    while (idx < items.length) {
      const cur = idx++;
      results[cur] = await mapper(items[cur], cur);
    }
  }
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
  return results;
}

function printTable(results, quiet) {
  if (quiet) {
    results
      .filter((r) => !["OK", "ALLOW", "TIMEOUT"].includes(r.status))
      .forEach((r) => {
        console.log(`${r.status}\t${r.http || "-"}\t${r.url}\t${r.message}`);
      });
    return;
  }
  for (const r of results) {
    console.log(
      `${r.status.padEnd(7)} ${String(r.http || "-").padStart(3)}  ${r.url}`,
    );
  }
}

async function main() {
  const args = parseArgs();
  let rawUrls;
  if (args.diffAdded) {
    const added = await readUrlsFromAddedDiff(args.baseRef, args.headRef);
    // A URL on a `+` line is not necessarily a NEW URL. Generated pages copy
    // whole sections of a source page, so one generator run can present
    // hundreds of long-standing links as additions -- and this gate blocks the
    // PR on them, while the source page they came from sits unprobed on main.
    // Probe only what the base ref does not already carry somewhere.
    const known = await readUrlsPresentAt(args.baseRef);
    rawUrls = added.filter((u) => !known.has(u));
    const carried = added.length - rawUrls.length;
    if (carried > 0 && !args.quiet) {
      console.log(
        `Skipped ${carried} URL(s) already present at ${args.baseRef} ` +
        `(copied, not introduced). The full non-blocking sweep still covers them.`,
      );
    }
  } else if (args.paths.length > 0) {
    rawUrls = await readUrlsFromExplicitPaths(args.paths);
  } else {
    const [manifestUrls, citationUrls, htmlUrls] = await Promise.all([
      readManifestUrls().catch(() => []),
      readCitations().catch(() => []),
      readHtmlUrls().catch(() => []),
    ]);
    rawUrls = [...manifestUrls, ...citationUrls, ...htmlUrls];
  }

  // Filter on the *raw* URL before normalizing — `new URL().toString()`
  // percent-encodes `${...}` into `$%7B...%7D`, which breaks the `\${/`
  // skip pattern. Without this, GitHub Actions template-literal URLs
  // (e.g. `https://github.com/${context.repo.owner}/...`) leak through
  // and surface as bogus 404s.
  const urls = Array.from(
    new Set(
      rawUrls
        .filter((u) => isHttpUrl(u) && !shouldSkip(u))
        .map((u) => normalizeUrl(u))
        .filter((u) => isHttpUrl(u) && !shouldSkip(u)),
    ),
  );

  const results = await mapLimit(urls, CONCURRENT, checkUrl);
  const hardFailures = results.filter((r) =>
    ["404", "5XX", "FAIL"].includes(r.status),
  );
  const nonAllowTimeouts = results.filter((r) => r.status === "TIMEOUT");
  const wafBlocked = results.filter((r) => r.status === "WAF");

  if (args.json) {
    console.log(
      JSON.stringify(
        {
          scanned: urls.length,
          hardFailures: hardFailures.length,
          waf: wafBlocked.length,
          timeouts: nonAllowTimeouts.length,
          results,
        },
        null,
        2,
      ),
    );
  } else {
    printTable(results, args.quiet);
    console.log(
      `\nScanned ${urls.length} URLs · hard failures: ${hardFailures.length} · WAF/bot-blocked: ${wafBlocked.length} · timeouts: ${nonAllowTimeouts.length}`,
    );
  }

  process.exitCode = hardFailures.length > 0 ? 1 : 0;
}

/* Exported so the retry logic can be tested against a stubbed fetch without
   sweeping the live repo or the network. main() still runs on direct
   invocation — every workflow calls this as `node ...source-url-sweep.mjs`,
   which is a direct run. */
export { checkUrl, probeUrl, isTransient, RETRY_DELAY_MS };

const invokedDirectly =
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (invokedDirectly) {
  main().catch((err) => {
    console.error("[source-url-sweep] fatal:", err);
    process.exit(2);
  });
}
