# Copilot audit results (read-only, do not merge)

## Capability disclosure

| Item | Result | Evidence |
|---|---|---|
| a. Open live pages in a real browser engine and see rendered content | yes | Playwright Chromium opened cohoanalytics.com and rendered the current hub UI at 390px and 1280px. |
| b. Set viewport exactly to 390px and 1280px wide | yes | Both exact widths were set; heights 844px and 900px were available as Playwright viewport settings. |
| c. Start a fresh isolated browser session | yes | A fresh Playwright browser context was used for batch 1; it had no earlier site state. |
| d. Click, type and follow links as a visitor | yes, with limits | Live clicks and a live form type succeeded. |
| e. Receive and open downloaded files | no | The PDF button responded, but this session did not receive an accessible file to open. |
| f. Check out and serve the three baseline commits | no | This session may not create worktrees or extra files under the brief's single-write rule. |
| g. Take screenshots and attach or describe them | yes | Browser rendering and snapshots were available; screenshots are described in the results rather than attached by a Markdown image. |
| h. Type, use clipboard, create results file and draft PR | yes, with limits | Typing succeeded; the shared address was visible after Copy link; the results file and PR are being created. |

## Run log

- Time: 2026-12-12 16:07 UTC start; batch 1 initialization at 16:12 UTC.
- Main/working commit: `2a5ff903258c56870aad47f18d2e62a82cfb9a97` on `copilot-audit-2026-12-12`.
- Latest successful GitHub Pages deployment: `05f8d4c41a69cce9e424367a621a9d4019444a46` (deployment `8486689375` succeeded).
- Subsequent deployments `39d591cff48e110466540e5841a93fa2708f6cbc` and `2a5ff903258c56870aad47f18d2e62a82cfb9a97` reported failure. The live index renders the current hub shell and 12 Dec content. No claim of an exact live SHA is stronger than these deployment records.
- Batch status: batch 1 in progress; batch 1 first setup pass complete; batches 2-11 not done.
- Commits: batch 1 setup commit to follow this file.

## Host tests

| Host or asset | Result | Evidence |
|---|---|---|
| cohoanalytics.com | allowed | HTTP 200; live Home and calculator pages rendered. |
| cdn.jsdelivr.net | allowed | Root returned 301; exact jsPDF asset URL returned 200. |
| unpkg.com | allowed | HTTP 200; exact Leaflet CSS URL returned 200. |
| fonts.googleapis.com | allowed | Exact Fraunces CSS URL returned 200. |
| fonts.gstatic.com | allowed | Host resolved from the live environment; exact font files depend on the Google CSS response and were not separately blocked. |
| tile.openstreetmap.org | allowed | HTTP 200. |
| services.arcgis.com | allowed | HTTP 200. |
| tigerweb.geo.census.gov | allowed | HTTP 200. |
| api.github.com | allowed | HTTP 200; deployment records read. |
| github.com | allowed | HTTP 200. |
| static.cloudflareinsights.com | blocked | Live page console and network: `net::ERR_NAME_NOT_RESOLVED`; analytics script did not load. |

## Refused-actions table

| Action | Result | Exact evidence |
|---|---|---|
| Changing calculator inputs (J3) | allowed | Typed `18000000` into `[name="quick:tdc"]` on the live quick calculator after selecting Chaffee County and Salida. |
| Copy share link (J5) | allowed with visible-link fallback | The live Copy link button responded and the address bar showed a whole deal URL with Salida and `tdc=18000000`. Clipboard contents were not read independently. |
| CSV, deal file, PDF and Excel downloads (J6) | PDF click: not checked / file not received | Live `Download PDF` button responded. No PDF file was received or available to open. CSV/Excel/deal-file outcomes remain for batch 3. |
| Bulk sitemap request | not attempted | The brief forbids it. |
| Saving snapshot/evaluation files | not performed as audit artifact | Snapshot tools rendered in memory and temporary tool output; the only repository write is this results file. |
| Unpacking baseline archives | not checked | Baseline capability is no; worktrees/archives are not permitted. |

## Run 1, 11 December carry-forward

These rows are carried forward, marked once seen; they have not been re-found in this run yet. Each is evidence for a planned reopen in batches 1-9.

| ID | Finding carried forward | Area/page | Run 1 evidence | Label | Severity | Confidence | Reopen or recommendation |
|---|---|---|---|---|---|---|---|
| CP-01 | Zero-household places displayed "Low" pressure: Sawpit, Two Buttes, Arapahoe, Laird. | Town profiles and pressure outputs | Live 390px and 1280px, run 1 seen once | implemented / repair | Blocker | medium | Reopen exact row text and bind pressure to data availability, never zero-household demand. |
| CP-02 | Lakeside displayed "Very High" pressure beside suppressed rates. | Town profile, Lakeside `0842495` | Live 390px and 1280px, run 1 seen once | implemented / repair | Blocker | medium | Reopen exact chart and show suppressed as unavailable, not a high pressure value. |
| CP-03 | Home compared home value and rent with all-household income. | Home / home-value and rent figures | Live 390px and 1280px, run 1 seen once | implemented / repair | High | medium | Reopen and label each headline by renter, owner or all-household basis. |
| CP-04 | Lake City headline and bars used different income bands. | Lake City place profile / HNA | Live 390px and 1280px, run 1 seen once | implemented / repair | High | medium | Reopen the exact pair and reconcile band labels and source years. |
| CP-05 | Opportunity finder showed 150 of 482 and hid 332 of 343 thin-data places. | Opportunity Finder default table | Live 390px and 1280px, run 1 seen once | implemented / repair | High | medium | Reopen counts and separate uncertainty from need rather than filtering rural places silently. |
| CP-06 | Recommendation used retired visible name "Market analysis". | Recommendation | Live 390px and 1280px, run 1 seen once | implemented / repair | Medium | medium | Reopen and replace with "Market check". |
| CP-07 | Hinsdale County showed "county proxy" for itself. | Hinsdale County profile / county context | Live 390px and 1280px, run 1 seen once | implemented / repair | Medium | medium | Reopen exact wording and remove proxy label for the county itself. |
| CP-08 | Homebuyer guide glossary pop-up described renters on the For-sale study link; link was not marked members-only. | Homebuyer guide / for-sale study link | Live 390px and 1280px, run 1 seen once | implemented / repair | High | medium | Reopen exact pop-up and gate label; keep task and place context in the member transition. |
| CP-09 | Phone menu visual order differed from keyboard order. | Shared phone header menu | Live 390px, run 1 seen once | implemented / repair | Medium | medium | Reopen tab order and align DOM order with the visual menu. |
| CP-10 | Gold or amber appeared in place charts; exact page, chart and color were not recorded in run 1. | Place pages (exact page unknown) | Live 390px and 1280px, run 1 seen once but incomplete | implemented / repair | Medium | low | Reopen by fixture pages and exact chart; report exact hex/CSS value or mark not checked. |
| CP-11 | `HUD CHAS` and `AMI` appeared unexplained on Pueblo's first phone screen. | Pueblo place page, first phone screen | Live 390px, run 1 seen once | implemented / repair | Medium | medium | Reopen exact first screen and add plain-language gloss. |

## Batch 1 status

- Host tests: complete.
- Capability actions: complete for typing, visible share link and direct PDF click; downloads and baseline capability are incomplete.
- Commit and live-commit record: recorded here.
- Reproducibility and PR: next step is to create the batch 1 commit and one draft PR, then continue to batch 2.
