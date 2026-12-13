# Copilot audit results (read-only, do not merge)

## Capability disclosure

| Item | Result | Evidence |
|---|---|---|
| a. Open live pages in a real browser engine and see rendered content | yes | Playwright Chromium opened cohoanalytics.com and rendered the current hub UI at 390px and 1280px. |
| b. Set viewport exactly to 390px and 1280px wide | yes | Both exact widths were set; heights 844px and 900px were available as Playwright viewport settings. |
| c. Start a fresh isolated browser session | yes | Named isolated Playwright contexts were created for batch 2; their storage could not be inspected before the first site load. |
| d. Click, type and follow links as a visitor | yes, with limits | Live clicks and a live form type succeeded. |
| e. Receive and open downloaded files | yes, with limits | CSV and deal JSON arrived and were read. PDFs arrived and opened in the browser viewer. Excel arrived, but an installed spreadsheet reader was not found. |
| f. Check out and serve the three baseline commits | partially checked | All three commits were fetched and baseline 1 was checked out in a detached worktree. A local server attempt was denied by the runtime; no historical page was rendered. Source-only comparison is noted below. |
| g. Take screenshots and attach or describe them | yes | Browser rendering and snapshots were available; screenshots are described in the results rather than attached by a Markdown image. |
| h. Type into form fields, use clipboard, create results file and draft PR | not fully checked | Typing and results-file/PR creation succeeded. Copy link responded and a URL was visible in the address bar; clipboard contents were not read independently. |

## Run log

- Time: 2026-12-12 16:07 UTC start; batch 1 initialization at 16:12 UTC.
- Main/working commit: `2a5ff903258c56870aad47f18d2e62a82cfb9a97` on `copilot-audit-2026-12-12`.
- Latest successful GitHub Pages deployment: `05f8d4c41a69cce9e424367a621a9d4019444a46` (deployment `8486689375` succeeded).
- Subsequent deployments `39d591cff48e110466540e5841a93fa2708f6cbc` and `2a5ff903258c56870aad47f18d2e62a82cfb9a97` reported failure. Live `index.html` SHA-256 was `1888355d…cf49ad`; the repository file at current main and at the latest successful deployment was `313cb306…c86beb`. The opening HTML and title match, but the file hashes do not, so the exact live commit cannot be confirmed.
- Batch status: batches 1–7, 9 and 10 partial; batches 8 and 11 not done. Some carry-forward findings still need live reconfirmation; J5 needs a fresh-session round trip; J6, J7, J10 and J11 have unchecked steps.
- Commit `7a6c33b` contains batch 1. Draft PR #3374 is open, still draft, and must not be merged.
- Batch 2 was saved in commit `f98f5b4`; batch 3 was saved locally in `a40de75`, batch 4 in `021880f`, the first Home check in `bd69c64`, and the menu inventory in `2aded71`. The runtime initially denied the push of batch 3 and a subsequent commit of batch 5 evidence.
- The audit branch was subsequently pushed through `8da317c`. Later observations were committed locally in `0af6a85`, but a further push was denied on 12 Dec at 23:16 UTC.
- On 13 Dec at 02:47 UTC the audit branch was successfully pushed through `3aed735`, including those later observations; subsequent work follows below.
- A combined status/`npm run finish-line` command was denied because the script's effects were unknown, so the finish-line check was not run in this continuation.
- On 13 Dec at 03:54 UTC the three named baseline commits were fetched and baseline 1 was checked out in a detached session worktree. The runtime denied the local HTTP server attempt: “Broad-interface file serving lacks specific authorization for network exposure.” Historical rendered comparisons remain not checked; source-only observations are recorded separately.
- On 13 Dec at 04:09 UTC a separate `npm run finish-line` completed: 12 pass, 2 open and 1 unmeasured. This is a repository measurement, not a substitute for the live audit.
- Through 13 Dec 04:17 UTC, the workbook XML, limited research/data checks, two place-hub first screens, local arithmetic examples and 30 individual profile response/title checks were added. Batches 1–7, 9 and 10 remain partial; batches 8 and 11 remain not done. Exact live commit remains unconfirmed.
- Through 04:21 UTC, additional first-screen observations were saved for Fruita, Pueblo and Lamar; these do not constitute full-page checks.
- At 04:21–04:23 UTC a fresh phone J3 session followed Home's Salida link to the quick calculator and opened the full calculator. Selected inputs and assumptions were compared; the whole journey remains partial.
- Research library, the selected research brief, and the data landing requested `https://static.cloudflareinsights.com/beacon.min.js`; the browser logged `net::ERR_NAME_NOT_RESOLVED`. This environment error does not establish that the pages or service are down.

## Host tests

| Host or asset | Result | Evidence |
|---|---|---|
| cohoanalytics.com | allowed | HTTP 200; live Home and calculator pages rendered. |
| cdn.jsdelivr.net | partially checked | The root redirected to `www.jsdelivr.com`, which did not resolve; an exact jsPDF asset URL returned 200. |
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
| Copy share link (J5) | button allowed; clipboard read denied | The live Copy link button responded and the address bar showed a whole deal URL with Salida and `tdc=18000000`. A separate attempt to read clipboard contents on 12 Dec at 23:15 UTC was denied by the runtime; clipboard contents and the exact copied-link round trip remain unchecked. |
| CSV, deal file, PDF and Excel downloads (J6) | allowed, with limits | CSV, deal JSON, PDFs and Excel arrived when clicked. CSV and JSON were read; PDFs opened in the browser; the Excel workbook could not be opened in an installed spreadsheet reader. |
| Bulk sitemap request | not attempted | The brief forbids it. |
| Saving snapshot/evaluation files | not performed as audit artifact | Snapshot tools rendered in memory and temporary tool output; the only repository write is this results file. |
| Baseline worktrees | allowed, with limits | The three commits were fetched and baseline 1 was checked out. A local HTTP server attempt was denied: “Broad-interface file serving lacks specific authorization for network exposure.” No historical rendered comparisons were performed. |

## Run 1, 11 December carry-forward

These are **unverified carry-forward claims**, not independently confirmed findings from this run. The previous session marked severity and confidence below without independently verifying the claims; those ratings are provisional and must not be used as audit conclusions. Reopen each as required by the brief.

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

- Host tests: initial requests complete; exact font assets and the jsDelivr root redirect remain limited as noted above.
- Capability actions: typing, visible share link and downloads tried; clipboard and baseline worktree capabilities remain unverified. PDF, CSV and deal JSON can be opened; an Excel reader is unavailable.
- Commit and live-commit record: recorded here.
- Reproducibility and PR: commit `7a6c33b` is on the audit branch; draft PR #3374 is open. The live commit is not identifiable from available deployment/file evidence. Carry-forward claims and the required run-1 page and journey rows remain incomplete.

## Batch 2 — J3 quick-to-full calculator and J5 share link

The observations below used isolated Playwright contexts at 390 × 844 and 1280 × 900. Each context began on `about:blank`, then opened the quick calculator directly by URL. Before navigation, localStorage could not be queried on the opaque `about:blank` origin; after navigation the app populated its own state keys. A direct URL is not the required click-through, and neither all inputs nor next-action visibility were checked. Under section 7 these steps are therefore **not checked**, even where a partial observation is recorded.

| Journey | Step | Width | Session | Result | Place shown | What carried over, what was lost | Where a visitor would get lost | Finding ID |
|---|---|---:|---|---|---|---|---|---|
| J3 | Open quick estimate on Salida with default inputs | 390 | Isolated context | not checked | Salida, Chaffee County | Defaults observed: $20,000,000 cost, 60 homes, 9% competitive, $450/home/month. Opened directly, not by click. | Next-action visibility not checked. | none |
| J3 | Change cost, 30% AMI homes and running costs | 390 | Same isolated context | not checked | Salida, Chaffee County | $18,000,000; 20 homes at 30% AMI (65 total); $650/home/month. Quick funding gap $1,947,159. | Next-action visibility not checked. | none |
| J3 | Open full calculator from its visible Next link | 390 | Same isolated context | not checked | Salida, Chaffee County | $18,000,000, 65 homes, 20 at 30% AMI; expense lines total $7,800/home/year ($650/month); full funding gap $1,947,159. Other inputs not compared. | Next-action visibility not checked. | none |
| J3 | Open quick estimate on Salida with default inputs | 1280 | Isolated context | not checked | Salida, Chaffee County | Defaults observed: $20,000,000 cost, 60 homes, 9% competitive, $450/home/month. Opened directly, not by click. | Next-action visibility not checked. | none |
| J3 | Change cost, 30% AMI homes and running costs | 1280 | Same isolated context | not checked | Salida, Chaffee County | $18,000,000; 20 homes at 30% AMI (65 total); $650/home/month. Quick funding gap $1,947,159 after the 30% field was blurred. | Next-action visibility not checked. | none |
| J3 | Open full calculator from its visible Next link | 1280 | Same isolated context | not checked | Salida, Chaffee County | $18,000,000, 65 homes, 20 at 30% AMI; expense lines total $7,800/home/year ($650/month); full funding gap $1,947,159. Other inputs not compared. | Next-action visibility not checked. | none |
| J5 | Click Copy link and inspect the address bar | 390 | Isolated context | not checked | Salida | Address changed to a serialized deal URL containing `tdc=18000000`, `units=65`, and `units-30=20`. Clipboard and complete round trip not verified. | Round-trip result could not be verified. | none |
| J5 | Open the exact copied URL in a new fresh session | 390 | Fresh isolated context | not checked | Salida in source page | Copy action returned the URL in the address bar, but the exact long link was not transferred to a second isolated context. | Round-trip result could not be verified. | none |
| J5 | Click Copy link and inspect the address bar | 1280 | Isolated context | not checked | Salida | Address changed to a serialized deal URL containing `tdc=18000000`, `units=65`, and `units-30=20`. Clipboard and complete round trip not verified. | Round-trip result could not be verified. | none |
| J5 | Open the exact copied URL in a new fresh session | 1280 | Fresh isolated context | not checked | Salida in source page | Copy action returned the URL in the address bar, but the exact long link was not transferred to a second isolated context. | Round-trip result could not be verified. | none |

### Batch 2 evidence and limitations

- At each width, the visible full-calculator link carried the changed total cost, total home count, AMI mix and operating expense inputs. The two screens displayed the same funding gap, `$1,947,159`.
- Editing 30% AMI homes displayed the changed value before the calculated summary updated. After moving focus away with Tab, the quick result and link state reflected 20 homes at 30% AMI and 65 homes total. The handoff itself was then opened by clicking the visible Next link.
- Clicking Copy link changed the address bar to a long serialized calculator URL; its visible parameters retained the changed cost and mix. Clipboard contents were not inspected, and the exact URL was not reopened in a separate context, so J5 round-trip remains not checked.
- No baseline work or source-only comparison was done in this batch.

On 13 Dec 04:21–04:23 UTC, fresh phone context `audit-j3-phone-0421` started at Home, searched Salida, clicked “See Salida’s figures,” then clicked “Deal calculator.” After entering $18,000,000 cost, 20 homes at 30% AMI and $650 per home per month, the quick result showed a $1,947,159 gap. Clicking its “Next: full pro forma, every line” link opened the full calculator with “Working on: Salida.”

The full calculator's fields, read from the loaded page, matched these additional quick inputs: Chaffee County `08015`; 9% credit; 2027 credit year; 20/30/40/50/60/70/80%-AMI home counts of 0/20/15/15/15/0/0 (65 total); county DDA boost; $0.82 federal credit price; 6.58% rate, 1.15 coverage ratio, 35-year term, 7% vacancy, $350 annual reserve and $900 annual property tax per home, and 0% tax exemption. Its annual operating lines summed to $7,800 per home and its displayed gap was $1,947,159. The quick state-credit switch was off; the full state-credit amount was blank and its awarded checkbox off. The remaining utility, funding, cost-line and bedroom-mix assumptions were not fully reconciled, nor was a new desktop journey performed. The phone screenshot of the full calculator's initial viewport is `/tmp/playwright-mcp/page-2026-12-13T04-23-22-642Z.png`; the Recommendation action was not visible there without opening the steps menu. This limited comparison does not establish a J3 pass or an independently correct gap. Exact live commit unconfirmed.

## Batch 3 — J6 exports and J7 returning visitor

These are partial observations, not a complete journey. On 12 December at 16:40–16:43 UTC, isolated browser contexts were opened directly on Salida's calculator and place page; this was not the full click-through from J1. The exact live commit remains unconfirmed as described in the run log. Each calculator export button and each place summary download was clicked at 390 × 844 and 1280 × 900. Screenshots of the downloaded PDFs were viewed at 1920px in the browser's PDF viewer, not at either required site width.

| Journey | Step | Width | Session | Result | Place shown | What carried over, what was lost | Where a visitor would get lost | Finding ID |
|---|---|---:|---|---|---|---|---|---|
| J6 | Full calculator: export CSV | 390 | Isolated context, direct entry | fail | Salida on screen | Downloaded CSV has $20,000,000 cost and $1,597,204 gap, matching the screen; it contains no place or source information. | File cannot identify the geography or its sources. | CP-J01 |
| J6 | Full calculator: export CSV | 1280 | Isolated context, direct entry | fail | Salida on screen | A second download has the same cost and gap; its 45 rows and four columns contain no Salida, Chaffee, county or source. | File cannot identify the geography or its sources. | CP-J01 |
| J6 | Full calculator: download deal file | 390 | Isolated context, direct entry | not checked | Salida on screen | JSON arrived and was read: 60 homes, $20,000,000 cost, $1,597,204 gap and three source records; all inputs and source details were not compared. | Full comparison not performed. | none |
| J6 | Full calculator: download deal file | 1280 | Isolated context, direct entry | not checked | Salida on screen | JSON arrived; full input, place and source comparison not performed for this second download. | Full comparison not performed. | none |
| J6 | Full calculator: Download PDF and Export PDF | 390 | Isolated context, direct entry | not checked | Salida on screen | Both PDFs arrived. First pages from the desktop downloads were opened; this width's full files were not checked. | Remaining pages and sources not checked. | none |
| J6 | Full calculator: Download PDF and Export PDF | 1280 | Isolated context, direct entry | not checked | Salida on screen and first PDF pages | Both PDFs arrived and opened. First pages show Salida, 60 homes, $20,000,000 cost and $1,597,204 gap; remaining pages and all inputs not compared. | Remaining pages and sources not checked. | none |
| J6 | Place page: summary PDF | 390 | Isolated context, direct entry | not checked | Salida on screen | PDF arrived; full file and headline comparison not checked. | Full comparison not performed. | none |
| J6 | Place page: summary PDF | 1280 | Isolated context, direct entry | fail | Salida on screen and PDF | PDF arrived and opened. Its first page compares median rent with median household income, contrary to the same-basis rule. | The comparison does not describe renter income. | CP-J02 |
| J6 | Place page: summary workbook | 390 | Isolated context, direct entry | not checked | Salida on screen | Excel file arrived; no spreadsheet reader was available to open it. One saved copy's XML was partially inspected as described below, but cannot be attributed to either width. | Workbook application rendering and full comparison not checked. | none |
| J6 | Place page: summary workbook | 1280 | Isolated context, direct entry | not checked | Salida on screen | Excel file arrived; no spreadsheet reader was available to open it. One saved copy's XML was partially inspected as described below, but cannot be attributed to either width. | Workbook application rendering and full comparison not checked. | none |
| J7 | Return Home after J1 in the same session | 390 | Returning `audit-j7-phone-0402` | not checked | Salida | After the phone sequence below, closed Recommendation and opened Home in the same context. The header said “Working on: Salida” and Home offered “Continue where you left off: Salida’s needs assessment.” | Initial-screen visibility and all carried inputs not checked. | none |
| J7 | Different-place links using `g=`, `geoid=`, and `town=` | 390 | Same returning context | not checked | Fruita, Lake City, Pueblo respectively | Opened three addresses in sequence, as described below; each displayed the place named in the address. | Addresses were entered directly rather than followed from visible links; all inputs and next-action visibility not checked. | none |
| J7 | Return Home after J1 in the same session | 1280 | Returning `audit-j7-desktop-0405` | not checked | Salida | After the desktop sequence below, closed Recommendation and opened Home in the same context. The header said “Working on: Salida” and Home offered “Continue where you left off: Salida’s needs assessment.” | Initial-screen visibility and all carried inputs not checked. | none |
| J7 | Different-place links using `g=`, `geoid=`, and `town=` | 1280 | Same returning context | not checked | Fruita, Lake City, Pueblo respectively | Opened the same three addresses in sequence, as described below; each displayed the place named in the address. | Addresses were entered directly rather than followed from visible links; all inputs and next-action visibility not checked. | none |

On 13 Dec 2026 04:02–04:08 UTC, fresh phone context `audit-j7-phone-0402` and fresh desktop context `audit-j7-desktop-0405` each began at Home. Searched for Salida, selected it, opened Needs assessment, then used the step bar (on phone, “All 5 steps”) to reach Market check, Deal calculator and Recommendation. Closed that page, then opened Home in a new tab of the same context. In each returning context, direct entry of `deal-hub.html#/market?g=0828745` displayed “Rental market check: Fruita”; `housing-needs-assessment.html?geoid=0842330` redirected to the Lake City place hub and displayed Lake City; and `#/?town=0862000` displayed Pueblo and “Working on: Pueblo.” The addresses were tested sequentially, so the latter two did not necessarily start with Salida as the stored place. These observations do not establish the full J7 pass criteria. Exact live commit unconfirmed.

On 13 Dec 2026, the actual downloaded file `/tmp/playwright-mcp/housing-needs-assessment-salida-city-0867280.xlsx` was inspected as its embedded XML, not opened in a spreadsheet viewer. Its About sheet names Salida, GEOID `0867280` and Chaffee County `08015`; Summary shows 260 homes short at up to 80% AMI and labels the figure HUD CHAS 2019–2023. The file's Sources sheet includes a HUD CHAS source URL and freshness information. The 260 matches the Salida headline previously observed on Home, but the complete workbook, all inputs, source links and formatting were not checked. Both downloads used the same file name; this saved copy cannot be confidently attributed to one viewport. J6 remains not checked for the workbook.

### Batch 3 findings

| ID | Finding | Area / page | Evidence | Label | Severity | Confidence | Recommendation |
|---|---|---|---|---|---|---|---|
| CP-J01 | Calculator CSV omits the place and source information. | Full calculator, `deal-calculator.html?geoid=0867280`, Export CSV | 12 Dec 2026 16:41–16:42 UTC; isolated contexts, direct entry at 390 and 1280; clicked Export CSV and opened both downloads. Each has 45 metric rows with columns `metric`, `value`, `display`, `unavailable_reason`; neither contains Salida, Chaffee, county or source. Both show a $1,597,204 gap. Exact live commit unconfirmed. | implemented / repair | Blocker | high: reproduced twice | Extend the existing calculator CSV export to include selected geography, inputs and dated sources alongside the outputs. |
| CP-J02 | The place summary PDF compares rent with median household income rather than a renter-income basis. | Salida place summary PDF, downloaded from `places-hub.html#/place/0867280` | 12 Dec 2026 16:43 UTC; isolated desktop context, direct entry, 1280px; clicked Download the summary report, opened the PDF in a 1920px browser viewer. First page says “A median-income household can afford the median rent but not the median home,” compares $1,292 monthly rent with $70,045 “local median household income.” Exact live commit unconfirmed. | implemented / repair | High | medium: observed once | Use renter-household income for a rent comparison, or remove that comparison, in the existing HNA summary export. |

## Batch 4 — J10 and J11, partial

Observed live on 12 December 2026 at 16:53–16:55 UTC. Each J10 run started on Home in a newly named isolated browser context. The viewport was resized after the first page loaded; visibility of each next action without scrolling was not verified. The exact live commit remains unconfirmed. No private member page was opened.

| Journey | Step | Width | Session | Result | Place shown | What carried over, what was lost | Where a visitor would get lost | Finding ID |
|---|---|---:|---|---|---|---|---|---|
| J10 | Search Home for Salida and select its figures | 390 | Fresh isolated context | not checked | Salida | Typed Salida and clicked “See Salida’s figures”; Home said it is short about 260 affordable rental homes. | Initial viewport and next-action visibility not fully checked. | none |
| J10 | Find Prop 123 status | 390 | Same context | not checked | Salida | Home said: “Salida filed its 2027–2029 commitment on September 18, 2026 (Contingent Approval), a goal of 42 homes.” | Whether status is visible without scrolling not checked. | none |
| J10 | Find what towns can do | 390 | Same context | not checked | Salida in working-place banner | Clicked “Town and county staff, councils”, then “What other Colorado towns offer builders”; reached Local incentives. | Whether each next action was visible without scrolling not checked. | none |
| J10 | Search Home for Salida and select its figures | 1280 | Fresh isolated context | not checked | Salida | Typed Salida and clicked “See Salida’s figures”; Home said it is short about 260 affordable rental homes. | Initial viewport and next-action visibility not fully checked. | none |
| J10 | Find Prop 123 status | 1280 | Same context | not checked | Salida | Home showed the 2027–2029 contingent approval and 42-home goal. | Whether status is visible without scrolling not checked. | none |
| J10 | Find what towns can do | 1280 | Same context | not checked | Salida in working-place banner | Clicked “Town and county staff, councils”, then “What other Colorado towns offer builders”; reached Local incentives. | Whether each next action was visible without scrolling not checked. | none |
| J11 | Follow a member-labelled link and preserve task/place | 390 | Fresh isolated context | not checked | No place selected | Home described deeper tools as for members; the “Member tools” link pointed to the member-site root. It was not opened. | Brief excludes the member site and sign-in page, while J11 also asks to follow the link to sign-in; destination context not checked. | none |
| J11 | Follow a member-labelled link and preserve task/place | 1280 | Fresh session required | not checked | not checked | A desktop member transition was not attempted. | Destination context not checked. | none |
| J1, J2, J4, J8, J9 | Steps not fully seen in run 1 | 390 and 1280 | Fresh sessions required | not checked | various | Missing step-level observations were not reconstructed in this batch. | Run-1 carry-forward remains incomplete. | none |

## Batch 5 — Home and header, partial

Live checks on 12 December 2026 at 16:56–16:58 UTC used separate named isolated contexts. Each opened Home before the viewport was resized. The exact live commit remains unconfirmed. Phone and desktop first screens were viewed; the whole page, every fold, and all menu destinations were not audited.

| ID | Page | Family | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | Issues | How checked |
|---|---|---|---|---|---|---|---|---|---|---|
| CP-R001 | `https://cohoanalytics.com/#/` | Home | Where to start finding housing information for a Colorado town or county. | not checked: all visible figures and source links were not individually checked | fail: owner home-value card compares a typical owner's home with typical household income, not owner income (CP-03) | pass: phone first screen explains the site and shows “Find your town or county” | fail: phone menu's keyboard order does not start with the visually first “Get help” (CP-09) | not checked: not all applicable rules were checked | CP-03 (High); CP-09 (Medium) | viewed 390 + 1280 first screens; phone menu viewed and keyboard-tabbed; full page and all folds not checked |
| CP-R002 | `https://cohoanalytics.com/deal-hub.html#/market` | Step page | Starts a rental market check for a town, county or site. | not checked: all figures and sources were not checked | not checked: full renter / owner basis not checked | not checked: a first-time visitor was not asked and “capture rate” was not examined further | not checked: only initial viewport and heading were checked | not checked: only initial viewport and heading were checked | CP-12 (Medium) | 390 and 1280 direct entry and visible-link entry in separate contexts; clicked Fruita example at each width; full page and all tool behavior not checked |
| CP-R003 | `https://cohoanalytics.com/deal-hub.html#/recommendation` | Step page | Summarizes evidence and a provisional direction for a selected jurisdiction. | not checked: figures and sources not individually checked | not checked: full renter / owner basis not checked | not checked: full page not assessed | fail: retired market-step label conflicts with its target (CP-06); other rules not checked | fail: same label conflict (CP-06); other rules not checked | CP-06 (Medium) | direct entry in separate isolated 390 and 1280 contexts, then clicked Fruita example; also followed visible Step 5 link from Fruita market check at both widths; full page not checked |
| CP-R004 | `https://cohoanalytics.com/deal-hub.html#/deal-calculator` | Step page | Starts a rental tax credit or for-sale deal estimate. | not checked: figures and sources not individually checked | not checked: full renter / owner basis not checked | not checked: full page not assessed | not checked: only heading and document width checked | not checked: only heading and document width checked | none observed; full page and all tool behavior not checked | followed Home's Build a deal → Step 4 at 390 and 1280 in previously used contexts; direct Salida entry at both widths was observed in batch 2 |
| CP-R005 | `https://cohoanalytics.com/deal-hub.html#/for-sale` | Tool | Estimates home-buying affordability and compares resale formulas. | not checked: figures and sources not individually checked | not checked: full renter / owner basis not checked | fail: buyer-area zero counts are asserted despite unresolved higher-income bands (CP-13) | not checked: heading and document width only | not checked: heading and document width only | CP-13 (High) | direct and visible-menu entry at both widths in separate contexts; clicked Fruita example at each; full page not checked |
| CP-R006 | `https://cohoanalytics.com/for-sale-calculator.html` | Tool | Screens ownership development cost against what buyers at the selected income can pay, including resale limits. | not checked: full set of figures, formulas and sources not validated | not checked: full renter / owner basis not checked | pass: purpose and screening limits are described; calculations require a county, visibly prompted | not checked: only initial viewport and horizontal width checked | not checked: initial viewport and title checked | none observed; calculations and full-page standards not checked | phone direct entry; desktop reached by visible menu from Buyer market check; no project inputs changed |
| CP-R007 | `https://cohoanalytics.com/deal-hub.html#/sale-deal` | Tool | Gives a quick for-sale deal estimate and resale screen. | not checked: figures and sources not individually checked | not checked: full renter / owner basis not checked | not checked: page description read, but first-time visitor understanding not tested | not checked: 390 direct-entry viewport inspected; county selection and summary observed | not checked: 1280 direct and linked entry verified; no county selected | none observed; full-page standards and other behavior not checked | direct phone and desktop entry; clicked visible “Quick for-sale estimate” link on desktop; 390 result after choosing Mesa County |
| CP-R008 | `https://cohoanalytics.com/opportunities-hub.html#/finder` | Tool | Compares Colorado places on selected deal-related facts. | not checked: all figures and sources not individually checked | not checked: full renter / owner basis not checked | fail: initial table is capped and thin-data places are placed last (CP-05) | not checked: initial viewport, table and search only | not checked: initial viewport, table and search only | CP-05 (High) | direct entry in separate 390 and 1280 contexts; initial 150 table rows inspected and search for Sawpit tried at both widths; full page and all filters not checked |

### Confirmed carry-forward findings

| ID | Finding | Area / page | Evidence | Label | Severity | Confidence | Recommendation |
|---|---|---|---|---|---|---|---|
| CP-01 | Sawpit's profile labels rental pressure “Low” despite reporting zero renter households and suppressing renter burden rates. | Sawpit profile, `https://cohoanalytics.com/places/0868655.html` | 12 Dec 2026 23:13–23:14 UTC, separate isolated 390 × 844 and 1280 × 900 contexts, direct entry. HUD CHAS 2019–2023 lists 0 renter households and says “Too few households for a rate” for both renter burden rates; the Affordable Ownership Need panel nevertheless says “Rental pressure Low” and “Ownership pressure Low,” with “Verify locally” as the tenure strategy. Sawpit has approximately 4 total households, not zero total households as the provisional carry-forward row implies. The separately opened Sawpit place hub also warns that the survey cannot show whether homes are short. Other named carry-forward fixtures were not rechecked. Exact live commit unconfirmed. | implemented / repair | Blocker | high: same values reproduced at both widths | In the existing ownership screening panel, show pressure as unavailable when its underlying rate is suppressed or has no renter denominator; retain the local-verification disclosure. |
| CP-02 | Lakeside's profile labels rental pressure “Very High” despite suppressing its renter burden rates. | Lakeside profile, `https://cohoanalytics.com/places/0842495.html` | 12 Dec 2026 23:14 UTC, separate isolated 390 × 844 and 1280 × 900 contexts, direct entry. HUD CHAS 2019–2023 lists 8 renter households and says “Too few households for a rate” for both renter burden rates; the Affordable Ownership Need panel nevertheless says “Rental pressure Very High” and “Rental priority.” Its source note says ACS crowding can raise pressure; this check did not establish which input produced the label. Exact live commit unconfirmed. | implemented / repair | Blocker | high: same values reproduced at both widths | In the existing screening panel, disclose and honor suppression before presenting pressure or a tenure recommendation; identify any independently usable crowding evidence rather than implying an unavailable burden rate is known. |
| CP-03 | Home's owner-home-value card compares different household bases. | Home, `https://cohoanalytics.com/#/` | 12 Dec 2026 16:57 UTC, 1280 × 900, isolated context, direct entry. First screen labels the card “Owners” and says “the typical owner’s home is valued at $539,400, and the typical household earns $95,470 a year.” Exact live commit unconfirmed. | implemented / repair | High | medium: reproduced once in this run | Use a matching owner-household income or remove the ratio in the existing Home figure. |
| CP-04 | Lake City's headline and immediately accompanying rental counts use different income bands. | Lake City housing needs, `https://cohoanalytics.com/places-hub.html#/place/0842330` | 12 Dec 2026 23:18 UTC, separate isolated 390 × 844 and 1280 × 900 contexts, direct entry. The headline says HUD counts no shortfall for renters earning up to 80% of area median income, directly above “Homes priced for them 4” and “Renter households 4.” The explanatory sentence below says the four rentals and four households are for renters earning up to 30%, and the Overview repeats the 30% band. Exact live commit unconfirmed; other income-band counts were not independently checked. | implemented / repair | High | high: reproduced at both widths | Bind the existing headline, counts and explanation to the same income band and state it beside the counts. |
| CP-05 | Opportunity Finder's initial 150-row cap substantially limits browsing of places with thin data. | Opportunity Finder, `https://cohoanalytics.com/opportunities-hub.html#/finder` | 12 Dec 2026 23:12–23:13 UTC, separate isolated 390 × 844 and 1280 × 900 contexts, direct entry. Both state “Showing 150 of 482 places” and explain thin survey data come after the rest. The rendered comparison table contains 150 rows, only 11 labelled Thin. Searching “Sawpit” at both widths returns its Thin row; it was absent from the initial table. The precise number of all thin-data places and the availability of other browsing controls were not independently established. Exact live commit unconfirmed. | implemented / repair | High | high: initial cap and search behavior reproduced at both widths | Add pagination or an existing show-more control to the comparison table so all matching places can be browsed without knowing a name; retain the data-strength disclosure. |
| CP-06 | Recommendation calls the market step “Market analysis” but links it to “Rental market check.” | Fruita recommendation, `https://cohoanalytics.com/deal-hub.html#/recommendation?g=0828745` | 12 Dec 2026 17:02 UTC, separate isolated 390 × 844 and 1280 × 900 contexts. Opened Recommendation directly and clicked Fruita. “What you have recorded” lists “Market analysis” and its “Open this step” link targets `#/market?g=0828745`; the same page's Next link calls that target “Rental market check.” Exact live commit unconfirmed. | implemented / repair | Medium | high: reproduced at both widths | Use the existing “Rental market check” name consistently for this step in Recommendation. |
| CP-07 | The rental market check labels Hinsdale County's own county figures as a county proxy. | Hinsdale County rental market check, `https://cohoanalytics.com/deal-hub.html#/market?g=08053` | 12 Dec 2026 23:15–23:16 UTC, isolated phone and desktop contexts, direct entry at 390 × 844 and 1280 × 900. “Tax credit supply in Hinsdale County” and “Capture rate” both show “County proxy” and “This figure is not published for this place, so Hinsdale County’s figure is shown as a proxy.” The selected place is Hinsdale County itself. The county HNA summary did not show this wording on its initially rendered text; the finding is for the market check. Exact live commit unconfirmed. | implemented / repair | Medium | high: reproduced at both widths | Reuse the existing county-context disclosure but omit the proxy label when the selected geography is already that county. |
| CP-08 | Homebuyer guide's for-sale study link has an unrelated rental-market glossary definition and no member label. | Homebuyer guide, `https://cohoanalytics.com/#/guide/homebuyer-help` | 12 Dec 2026 23:16–23:17 UTC, separate isolated 390 × 844 and 1280 × 900 contexts, direct entry. The Start here paragraph links “Full for-sale market study” without a member label. At desktop, hovering “market study” displays a definition about qualifying renters and reasonable rents for a CHFA LIHTC study; the same definition is the term's accessible label at both widths. The site's public Build a deal menu labels this same `for-sale-market-study.html` target “Full for-sale market study (Members)” (header inventory above). The destination was not opened. Exact live commit unconfirmed. | implemented / repair | High | high: link and accessible definition reproduced at both widths; tooltip hovered on desktop | Use the existing glossary treatment with a for-sale-specific definition, and label the existing study link as members-only before navigation. |
| CP-09 | Phone menu visual order differs from keyboard order. | Home shared header, `https://cohoanalytics.com/#/` | 12 Dec 2026 16:56 UTC, 390 × 844, isolated context, direct entry. Opened Menu: visually “Get help” came first. After focusing Close, successive Tab presses focused “Town or county”, “Build a deal”, “Learn”, then “Get help”. Exact live commit unconfirmed. | implemented / repair | Medium | medium: reproduced once in this run | Align the shared menu's DOM and keyboard order with its visual order, keeping Get help first on phones. |
| CP-12 | Two Mesa County capture rates on the same market check are not reconciled. | Rental market check for Fruita, `https://cohoanalytics.com/deal-hub.html#/market?g=0828745` | 12 Dec 2026 17:01 UTC, separate isolated phone and desktop contexts; clicked Fruita example. The top compares a 60-home, 60% AMI project to “Mesa County: 3.9%”; the county capture section says 60 ÷ 1,551 qualifying households. “Whole county” in the area comparison says 3.6% and 1,650 qualifying renter households in 33 tracts. That comparison describes its renters as 2026 estimates; the county section lists its sources but does not explain the difference between the two county counts and rates. Exact live commit unconfirmed; arithmetic was not independently reconstructed. | implemented / repair | Medium | high: reproduced at both widths | Reconcile the county measures beside the existing comparison or use the same basis; explicitly identify any different vintages or methods. |
| CP-13 | Buyer-market area estimates present a lower-bound zero as if no households could afford the test price. | Fruita buyer market check, `https://cohoanalytics.com/deal-hub.html#/for-sale?g=0828745` | 12 Dec 2026 17:06–17:07 UTC, separate phone (390 × 844, via menu) and desktop (1280 × 900, direct entry) contexts; clicked Fruita example. At the $447,750 starting price, “Buyers in a market area” says 0 of 1,935 renter households and 0 of 8,480 owner households could pay it. Its table includes 685 renters and 5,060 owners above 100% AMI, whose buying power is shown as `$343,414+` and marked “short.” The note says bands are counted at their lower edge, but the open-ended band's actual incomes and buying power are not known from that band. The adjacent town-only count explicitly calls itself a floor; the area counts do not. Exact live commit unconfirmed; no individual household affordability was independently verified. | implemented / repair | High | high: reproduced at both widths | Use the existing assumptions disclosure and show the buyer-area counts as minimums or unavailable where the open-ended band cannot be resolved; do not state that zero households can buy. |

The inspected heading computed to Fraunces at 28px on phone and 36px on desktop; neither initial viewport had horizontal document overflow. These checks do not establish full standard compliance. The four phone menu groups were opened; destination behavior remains unchecked.

The rental market check was viewed on 12 Dec 2026 at 17:00–17:01 UTC. At 390 × 844, it showed “Step 3 of 5 · Market check,” “Rental market check,” a town/county/address field and Check button. At 1280 × 900 the five-step rail appeared above the same initial input. The heading computed to Fraunces 26px / 30px, with document scroll width equal to viewport width. The empty state describes “a capture rate” without explaining it on the first screen; its clarity has not yet been assessed. The Fruita example was then clicked at each width; the conflicting county measures were observed, but results, sources and full-page standards were not exhaustively checked.

On 12 Dec 2026 at 17:05 UTC, the Deal calculator's Step 4 menu link opened at both widths. With no county selected, the quick estimate requested a county before showing a result. Its heading computed to Fraunces 26px / 30px and document width matched the viewport at each size. These checks do not establish full-page standard compliance or validate the calculations.

For the provisional CP-11, Pueblo's place hub was reopened directly in an isolated 390 × 844 context on 12 Dec at 23:19 UTC. Its first viewport showed “lowest-income renters” and “30% of the area's median income,” not the strings “HUD CHAS” or “AMI.” The earlier exact page and location are not established, so this observation does not resolve CP-11 across Pueblo pages.

For CP-01, Two Buttes' profile (`places/0879270.html`) was also opened on 12 Dec at 23:19 UTC at 390 × 844 in a previously used context. It reports 0 renter households and 12 owner households, suppresses both renter burden rates as “Too few households for a rate,” and nevertheless labels rental pressure “Low.” Other fixtures were not rechecked.

For CP-13, changing the buyer market check's test price to $300,000 in the desktop context and blurring the field changed the area counts to 685 renters and 5,060 owners; the over-100% band changed from “short” to “reaches it.” At that lower price the explanatory note explicitly calls the over-100% estimate a floor. At the $447,750 starting price, the same note did not include that floor sentence. This is a behavioral observation, not independent evidence that any particular household can purchase.

On 12 Dec 2026 at 21:12–21:13 UTC, the For-sale deal calculator was opened directly at 390 × 844 and via Buyer market check’s visible For-sale deal calculator menu link at 1280 × 900. On phone the first screen identified the calculator’s screening purpose, exposed Copy link and download/export controls, and indicated a county was needed; document width stayed 390px. At desktop, without a county, the affordability-price and subsidy-gap outputs showed em dashes with a prompt to select one. The tool has not yet been calculated or compared with an independent source.

The Quick for-sale estimate was opened directly at 390 × 844 and 1280 × 900; at desktop its visible Build a deal menu link was also clicked. Document width matched each viewport. Selecting Mesa County on phone changed the URL to include `g=08077` and rendered a $333,333 cost per home, $274,731 buyer price at 80% AMI and $58,602 gap per home ($3,516,140 total for 60 homes). The screen labels the values as estimates and separately describes what is included or omitted in resale assumptions. No independent recalculation, full-page standards check, or comparative input test was done.

### Home header destination inventory

Captured 12 Dec 2026 at 16:58 UTC by opening each desktop Home menu, then reading its rendered links. This inventories targets; it does not assert that destinations work. Paths are relative to `https://cohoanalytics.com/`. The public menu also has `https://members.cohoanalytics.com/` (out of scope), site search, and dark mode.

**Town or county**

| Label | Target |
|---|---|
| All of Town or county / Housing needs / Pick a place | `places-hub.html#/places` |
| Free report | `places-hub.html#/report` |
| Scenarios | `places-hub.html#/places/scenario` |
| Walking and biking | `places-hub.html#/places/walk-bike` |
| Prop 123 and housing plan | `places-hub.html#/places/plan` |
| What towns can do | `places-hub.html#/places/attract-housing` |
| Local incentives | `places-hub.html#/places/incentives` |
| Starting a housing authority | `policy-hub.html#/guide/housing-authority` |
| Homes at risk | `opportunities-hub.html#/opportunity/preservation` |
| Compare places (Members) | `places-hub.html#/places/ranking` |
| Compare 2–6 places | `places-hub.html#/places/compare` |
| Colorado at a glance | `places-hub.html#/places/deep-dive` |
| Housing costs by county | `places-hub.html#/places/county-costs` |
| Multifamily lens | `places-hub.html#/places/multifamily` |
| Historical trends | `places-hub.html#/places/deep-dive?tab=history` |
| Colorado then and now | `places-hub.html#/places/then-and-now` |
| Economy and building costs | `places-hub.html#/places/economy` |
| Construction costs | `places-hub.html#/places/costs` |

**Build a deal**

| Label | Target |
|---|---|
| Step 1 Pick a place / Step 2 Housing needs | `places-hub.html#/places` |
| Opportunity finder | `opportunities-hub.html#/finder` |
| Growth scenarios | `places-hub.html#/places/scenario` |
| Step 3 Market check | `deal-hub.html#/market` |
| Full market study (Members) | `deal-market-analysis.html` |
| Step 4 Deal calculator | `deal-hub.html#/deal-calculator` |
| Step 5 Recommendation | `deal-hub.html#/recommendation` |
| All of Build a deal / Your projects | `deal-hub.html#/projects` |
| Buyer market check | `deal-hub.html#/for-sale` |
| Full for-sale market study (Members) | `for-sale-market-study.html` |
| For-sale deal calculator | `for-sale-calculator.html` |
| Quick for-sale estimate | `deal-hub.html#/sale-deal` |
| Find a site | `opportunities-hub.html#/opportunities` |
| Land value | `opportunities-hub.html#/opportunity/land-value` |
| Commuting and jobs | `opportunities-hub.html#/opportunity/commuting` |
| Who got funded | `deal-hub.html#/deals` |
| 2026 Round Two awards | `deal-hub.html#/deals?round=2026-2` |
| 2026 Round One awards | `deal-hub.html#/deals?round=2026-1` |
| CHFA portfolio | `opportunities-hub.html#/opportunity/portfolio` |
| Prop 123 land banking | `opportunities-hub.html#/opportunity/land-banking` |
| How tax credit deals have changed | `policy-hub.html#/tax-credit-history` |
| Where the money goes | `policy-hub.html#/money` |
| Tax credit prices | `deal-hub.html#/equity-pricing` |
| CRA and pricing | `policy-hub.html#/guide/cra-pricing` |
| How deals work | `policy-hub.html#/guide/lihtc-basics` |
| Who does what | `policy-hub.html#/guide/deal-team` |
| How it gets built | `deal-hub.html#/pipeline` |
| Green building | `policy-hub.html#/guide/green-building` |
| Design, health and community | `deal-hub.html#/design` |
| Resident services | `policy-hub.html#/guide/resident-services` |
| Investor summary | `deal-hub.html#/ic-summary` |

**Learn**

| Label | Target |
|---|---|
| All of Learn | `policy-hub.html#/guides` |
| News | `policy-hub.html#/news` |
| Sunday digest | `policy-hub.html#/digest` |
| Deadlines and events | `policy-hub.html#/calendar` |
| Laws and who decides | `policy-hub.html#/legislation` |
| AHCIA status | `policy-hub.html#/guide/ahcia` |
| Federal rule changes | `policy-hub.html#/guide/federal-rules` |
| Fair housing | `policy-hub.html#/guide/fair-housing` |
| Who holds housing posts | `policy-hub.html#/housing-posts` |
| Elections | `policy-hub.html#/elections` |
| Data and methods | `data-hub.html#/data` |
| Research library | `policy-hub.html#/research` |
| Middle-income rental | `policy-hub.html#/middle-income` |
| White paper | `policy-hub.html#/guide/white-paper` |
| Working paper | `policy-hub.html#/guide/working-paper` |
| Methods | `policy-hub.html#/guide/methods` |
| Trust center | `data-hub.html#/data/trust` |
| Data sources | `data-hub.html#/data/sources` |
| About | `policy-hub.html#/guide/about` |
| Browse the data | `data-hub.html#/data/explorer` |
| Data map | `data-hub.html#/data/map` |
| Glossary | `data-hub.html#/data/glossary` |

**Get help**

| Label | Target |
|---|---|
| Housing help | `#/assistance` |
| Help for renters | `#/guide/renter-help` |
| Help for homebuyers | `#/guide/homebuyer-help` |
| Find an affordable rental | `https://www.coloradohousingsearch.com/` |
| Housing help line | `https://coloradohousingconnects.org/` |

## Batch 6 — Housing help and guides, partial

On 13 December 2026 at 02:47–02:48 UTC, the public renter-help guide was opened directly in separate isolated browser contexts at 390 × 844 and 1280 × 900. The exact live commit remains unconfirmed. This is a partial check, not completion of batch 6; phone numbers, program availability, links and the full page were not independently verified.

| Page | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | How checked |
|---|---|---|---|---|---|---|---|
| `https://cohoanalytics.com/#/guide/renter-help` | Where renters can find housing, emergency assistance and legal help. | not checked: phone numbers and program sources not independently verified | n/a: renter-help guide | not checked: no first-time visitor tested | not checked: initial viewport and document width only | not checked: initial viewport only | direct entry; both first screens show 2-1-1, Colorado Housing Connects and the CARE Center, and link to their organizations. The phone document width was 390px. |

### Housing help route-card check — partial

On 13 December 2026 at 03:47–03:48 UTC, opened `https://cohoanalytics.com/#/assistance` in separate isolated contexts `audit-assist-phone-0347` (390 × 844) and `audit-assist-desktop-0347` (1280 × 900). The exact live serving commit remains unconfirmed. At each width, clicking each of the three route cards scrolled to and focused its corresponding heading without changing the route:

| Card | Focused destination | 390 × 844 | 1280 × 900 |
|---|---|---|---|
| I need a place to rent | Renting (`#help-rent`) | pass | pass |
| I want to buy a home | Buying a home (`#help-buy`) | pass | pass |
| I own and need help | Keeping your home (`#help-own`) | pass | pass |

These are passes for the card-to-section interaction only, not for the page or batch. External program links, current contact details, keyboard operation and the remaining guide checks remain not checked. Desktop initial-screen screenshot: `/tmp/playwright-mcp/page-2026-12-13T03-47-51-516Z.png`.

On 13 December 2026 at 03:49 UTC, in the same contexts, selecting **Western Slope** changed the route to `#/assistance?r=western`, marked that option current, and displayed “1 provider, Western Slope” with Housing Resources of Western Colorado at both widths. This is a pass for that one filter interaction only; provider coverage and eligibility are not checked. From that page, the desktop “full renter guide” link opened `#/guide/renter-help`; the phone “en español” link opened `#/guide/renter-help?at=g-si-necesita-vivienda-ahora` and scrolled to the visible Spanish heading “Si necesita vivienda ahora”. Other navigation and translation quality are not checked.

Direct browser attempts to open `https://doh.colorado.gov/emergency-rental-assistance`, `https://www.211colorado.org/`, and `https://www.chfainfo.com/homeownership/down-payment-assistance` in isolated context `audit-assist-source-0350` returned `net::ERR_NAME_NOT_RESOLVED`. Their availability, contents and the accuracy of the linked program descriptions are **not checked**; these environment errors do not establish that the external sites are broken.

| ID | Finding | Area / page | Evidence | Label | Severity | Confidence | Recommendation |
|---|---|---|---|---|---|---|---|
| CP-14 | The renter guide's English jump leaves the Spanish deep link in the address bar. | `https://cohoanalytics.com/#/guide/renter-help?at=g-si-necesita-vivienda-ahora` | 13 Dec 2026 03:49–03:53 UTC. At 390 × 844, following “en español” from Housing help opened the Spanish section in `audit-assist-phone-0347`. Clicking “English” moved focus to `g-start` and showed “In short”, but the address retained `?at=g-si-necesita-vivienda-ahora`. Direct entry of that address opened the Spanish section in independent contexts `audit-renter-deeplink-phone-0351` at 390 × 844 and `audit-renter-deeplink-desktop-0353` at 1280 × 900; clicking “English” at each width again focused `g-start` while the address still named the Spanish section. Exact live commit unconfirmed. Clipboard and actual sharing were not tested. | implemented / repair | Medium | high: same behavior reproduced at both widths | Keep the existing section-jump behavior and synchronize the `at` parameter with the selected section so an address revisited or shared points to the displayed section. |

At 1280 × 900 in `audit-assist-desktop-0347`, the guide's Español and English links scrolled to and focused their respective sections. That session started without an `at` parameter; its address did not change on either jump. At 390 × 844 in `audit-assist-phone-0347`, following “Help for homebuyers” from the renter guide opened `#/guide/homebuyer-help`; the guide described its consumer focus and cautioned that terms, funding and eligibility can change. Program accuracy and the rest of that guide remain not checked.

## Batch 7 — news, calendar, research and data, partial

| ID | Page | Family | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | Issues | How checked |
|---|---|---|---|---|---|---|---|---|---|---|
| CP-R010 | `https://cohoanalytics.com/policy-hub.html#/news` | News and calendar | Recent housing news and linked sources. | not checked: figures and external sources not individually verified | not checked: all headline figures not assessed | fail: the Colorado housing feed contains unrelated headlines and a Washington story tagged statewide (CP-P001, CP-P002) | not checked: initial viewport and selected stories only | not checked: initial viewport and selected stories only | CP-P001 (High); CP-P002 (Medium) | viewed 390 + 1280 in separate fresh contexts, direct entry; selected feed entries inspected, not the whole page or every fold |
| CP-R011 | `https://cohoanalytics.com/policy-hub.html#/calendar` | News and calendar | Housing deadlines, events and related release dates. | not checked: all dates and sources were not independently examined | not checked: the full page's headline figures were not assessed | not checked: the complete first-screen standard was not assessed | not checked: initial screen and one event only | not checked: initial screen and one event only | CP-P003 (High) | viewed 390 + 1280 in separate fresh contexts, direct entry; the detailed estimated-date entry inspected, not the full page or all controls |
| CP-R012 | `https://cohoanalytics.com/policy-hub.html#/research` | Research | Searches and filters COHO briefs, papers and guides. | not checked: item claims and sources not independently verified | n/a: library index | not checked: first-time visitor not tested | not checked: search and selected result only | not checked: search and selected result only | none observed in this limited check | 13 Dec 04:10–04:11 UTC; fresh `audit-research-phone-1203` and `audit-research-desktop-1211`, direct entry and then viewport resize; searching “vacancy” returned one of 37 items and its brief link opened |
| CP-R013 | `https://cohoanalytics.com/policy-hub.html#/research/brief/co-vacancy-tax-2026` | Research brief | Colorado vacancy-tax authority and estimates. | not checked: cited law, vote and estimates not independently verified | not checked: all comparisons not assessed | not checked: first-time visitor not tested | not checked: selected text and document width only | not checked: selected text and document width only | none observed in this limited check | 13 Dec 04:10–04:11 UTC; followed the search result in the two library contexts, not fresh per page; viewed introductory text, methods and source links; PDF and source links not opened |
| CP-R014 | `https://cohoanalytics.com/data-hub.html#/data` | Data | Routes visitors to data, sources and methods. | n/a: navigation landing | n/a: navigation landing | fail: first card promises a consolidated page but links back to itself (CP-P004) | not checked: selected card and document width only | not checked: selected card only | CP-P004 (Blocker) | 13 Dec 04:11–04:12 UTC; fresh `audit-data-phone-1212` and `audit-data-desktop-1212`, direct entry and then viewport resize; clicked the first card at each width |

| ID | Finding | Area / page | Evidence | Label | Severity | Confidence | Recommendation |
|---|---|---|---|---|---|---|---|
| CP-P001 | A Washington story is labelled “Statewide” in the Colorado housing feed. | `https://cohoanalytics.com/policy-hub.html#/news` | 13 Dec 2026 03:59–04:00 UTC, fresh `audit-news-phone-0359` (390 × 844) and `audit-news-desktop-0400` (1280 × 900), direct entry. The page describes “Colorado housing news”; Latest stories lists “Affordable housing in WA is aging out of federal program. Bellingham units are safe — for now,” labels it “Unverified outlet,” and places “Statewide” under the AI summary about Bellingham. The same row says Statewide in All headlines. Exact live commit unconfirmed; the external article was not opened. | implemented / repair | High | high: reproduced at both widths | Reuse the existing location labels and distinguish non-Colorado or unknown geography instead of presenting it as statewide Colorado news. |
| CP-P002 | The Colorado housing news lead includes unrelated healthcare and crime headlines as housing news. | Same page and contexts | At both widths the “Today in Colorado housing” panel says “6 new Colorado housing stories” and includes a governor's healthcare-cost announcement and “Police investigating after robberies at nearby homes in Denver metro area”; their displayed AI summaries discuss healthcare costs and two robberies, respectively. Their relevance to housing deals or local housing plans is not explained. Exact live commit unconfirmed; full external stories were not opened. | implemented / repair | Medium | high: reproduced at both widths | Use the existing feed's relevance screening and disclosures to exclude or clearly distinguish stories without an established housing connection. |
| CP-P003 | The calendar's first-screen next-round date omits its estimated status. | `https://cohoanalytics.com/policy-hub.html#/calendar` | 13 Dec 2026 04:00–04:01 UTC, fresh `audit-calendar-phone-0401` (390 × 844) and `audit-calendar-desktop-0401` (1280 × 900), direct entry. The first card says “Dec 15, 2026” and “Next CHFA round date: 2026 R2 4% LIHTC + State Credit — awards announced,” without calling the date estimated. The matching Coming up entry on the same page explicitly says “Estimated date” and “R2 reservations typically announced mid-December.” Exact live commit unconfirmed; the CHFA source was not independently verified. | implemented / repair | High | high: card and matching entry reproduced at both widths | Reuse the existing “Estimated date” flag in the first-screen card and any exported event details, preserving the source and uncertainty. |
| CP-P004 | The first data landing card promises a combined data and methods page but links to the current page. | `https://cohoanalytics.com/data-hub.html#/data` | 13 Dec 2026 04:11–04:12 UTC; fresh `audit-data-phone-1212` (390 × 844) and `audit-data-desktop-1212` (1280 × 900), direct entry, resized before interaction. Clicked “Data and methods — Every data file, method and check, on one page” and remained on the same `#/data` landing with the same cards at both widths. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-11-51-721Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-12-04-242Z.png`. Exact live commit unconfirmed. | implemented / repair | Blocker | high: reproduced at both widths | Point the card to the intended combined resource, or remove it if the landing is the intended destination. |

The news page identifies AI summaries and advises checking each source. Screenshots of the news first screen: `/tmp/playwright-mcp/page-2026-12-13T03-59-15-594Z.png` and `/tmp/playwright-mcp/page-2026-12-13T03-59-37-334Z.png`; the Washington entry: `/tmp/playwright-mcp/page-2026-12-13T04-00-11-043Z.png` and `/tmp/playwright-mcp/page-2026-12-13T03-59-57-069Z.png`. Calendar first screens: `/tmp/playwright-mcp/page-2026-12-13T04-00-58-475Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-01-20-014Z.png`; detailed estimated entry: `/tmp/playwright-mcp/page-2026-12-13T04-01-32-457Z.png`. Other research briefs and data routes remain not checked in this batch.

## Batch 9 — place hubs and town profiles, partial

| ID | Page | Family | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | Issues | How checked |
|---|---|---|---|---|---|---|---|---|---|---|
| CP-R009 | `https://cohoanalytics.com/places-hub.html#/place/0842000` | Place | Housing needs in Laird. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | not checked: the complete first-screen standard was not assessed | not checked: initial viewport only | not checked: initial viewport only | CP-04 (High): headline and accompanying rental counts use different income bands | viewed initial screen at 390 + 1280; direct entry in separate isolated contexts; page and folds not fully checked |
| CP-R025 | `https://cohoanalytics.com/places-hub.html#/place/0867280` | Place | Housing needs in Salida. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | not checked: full newcomer standard not assessed | not checked: initial viewport only | not checked: initial viewport only | none observed in this limited check | viewed initial screen 390 + 1280; direct entry in separate fresh contexts, then viewport resize; full page and folds not checked |
| CP-R026 | `https://cohoanalytics.com/places-hub.html#/place/0842330` | Place | Housing needs in Lake City. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | not checked: full newcomer standard not assessed | not checked: initial viewport only | not checked: initial viewport only | CP-04 (High): headline and rental counts use different income bands | viewed initial screen 390 + 1280; direct entry in separate fresh contexts, then viewport resize; full page and folds not checked |
| CP-R047 | `https://cohoanalytics.com/places-hub.html#/place/0828745` | Place | Housing needs in Fruita. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | fail: HUD is unexplained on the phone first screen (CP-11) | not checked: initial viewport only | not checked: initial viewport only | CP-11 (Medium) | viewed initial screen 390 + 1280; direct entry in separate fresh contexts, then viewport resize; full page and folds not checked |
| CP-R048 | `https://cohoanalytics.com/places-hub.html#/place/0862000` | Place | Housing needs in Pueblo. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | not checked: full newcomer standard not assessed | not checked: initial viewport only | not checked: initial viewport only | not checked: full page not examined | viewed initial screen 390 + 1280; direct entry in separate fresh contexts, then viewport resize; full page and folds not checked |
| CP-R049 | `https://cohoanalytics.com/places-hub.html#/place/0843110` | Place | Housing needs in Lamar. | not checked: all figures and source folds not examined | not checked: all headline figures not examined | not checked: full newcomer standard not assessed | not checked: initial viewport only | not checked: initial viewport only | not checked: full page not examined | viewed initial screen 390 + 1280; direct entry in separate fresh contexts, then viewport resize; full page and folds not checked |

On 13 Dec 2026 at 03:56 UTC, in `audit-place-laird-phone-0355` (390 × 844) and `audit-place-laird-desktop-0357` (1280 × 900), the Laird headline said HUD counts no shortfall for renters earning “up to 80% of the area's median income.” Directly beneath it, both the homes and households bars read 4; the accompanying explanation said “4 rentals are priced for its 4 renter households earning up to half of the area's median income.” The Overview also stated the no-shortfall finding at 50% AMI. This is another instance of CP-04, not a separate finding. The current live commit and the underlying calculation were not independently verified. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T03-56-39-862Z.png` and `/tmp/playwright-mcp/page-2026-12-13T03-56-55-148Z.png`.

On 13 Dec 04:15–04:16 UTC, `audit-place-salida-phone-1414` and `audit-place-salida-desktop-1415` showed the Salida first screen at 390 × 844 and 1280 × 900. Its 80%-of-area-median-income example showed 605 priced rentals, 115 occupied by higher earners, 490 left for 750 renter households, and 260 short. The displayed components reconcile arithmetically: 605 − 115 = 490; 750 − 490 = 260. The workbook previously inspected also gives 260 for the ≤80% HUD CHAS shortage. This checks arithmetic and agreement, not the underlying HUD source or all exports. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-15-33-038Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-15-48-573Z.png`.

At 04:16 UTC, separate fresh contexts `audit-place-lakecity-phone-1416` and `audit-place-lakecity-desktop-1416` showed Lake City's headline saying no shortfall for renters earning up to 80% of area median income, while the adjacent four rentals and four households were described as earning up to 30%. This independently repeats the previously recorded CP-04 mismatch at both widths; neither the full page nor underlying data was checked. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-16-01-602Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-16-11-339Z.png`. Exact live commit remains unconfirmed.

At 04:18 UTC, fresh `audit-place-fruita-phone-0418` (390 × 844) and `audit-place-fruita-desktop-0418` (1280 × 900) opened Fruita's place hub directly and were resized before inspection. The first screen says “Fruita may be short about 65 rental homes its lowest-income renters can afford and get, but HUD’s sample here is small.” The phone first screen does not explain HUD, repeating the type of acronym problem in CP-11, although the original Pueblo claim remains unconfirmed. The adjacent 50%-of-area-median-income example shows 480 priced rentals, 220 rented by higher earners, 260 left for 325 renter households, and 65 short; 480 − 220 = 260 and 325 − 260 = 65. This is only an arithmetic check, not an independent HUD-source validation. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-18-31-516Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-18-43-229Z.png`. The minimal repair for CP-11 here is to explain HUD in the shared first-screen text. Label implemented / repair; severity Medium; confidence high for the unexplained first-screen text at both widths. Exact live commit unconfirmed.

At 04:19 UTC, separate fresh contexts `audit-place-pueblo-phone-0419` and `audit-place-pueblo-desktop-0419` opened the Pueblo hub and were resized to the required widths. The first screen's 30%-of-area-median-income example showed 3,440 priced rentals, 1,125 rented by higher earners, 2,315 left for 6,245 renter households, and 3,930 short; 3,440 − 1,125 = 2,315 and 6,245 − 2,315 = 3,930. This verifies only the displayed arithmetic. “HUD CHAS” appeared unexplained on the desktop first screen, but neither that phrase nor “AMI” appeared on the phone first screen, so the original phone-specific Pueblo claim in CP-11 remains unconfirmed. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-19-34-015Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-19-46-801Z.png`. Exact live commit unconfirmed.

At 04:20 UTC, fresh `audit-place-lamar-phone-0420` (390 × 844) and `audit-place-lamar-desktop-0420` (1280 × 900) opened Lamar directly and were resized before inspection. The first-screen 30%-of-area-median-income example showed 260 priced rentals, 135 rented by higher earners, 125 left for 300 renter households, and 175 short. The components reconcile: 260 − 135 = 125 and 300 − 125 = 175. This verifies only displayed arithmetic, not its source data. Screenshots: `/tmp/playwright-mcp/page-2026-12-13T04-20-45-463Z.png` and `/tmp/playwright-mcp/page-2026-12-13T04-20-57-934Z.png`. Exact live commit unconfirmed.

At 03:57–03:58 UTC, the run-1 CP-01 carry-forward was checked on the public town profiles in fresh phone contexts at 390 × 844. `https://cohoanalytics.com/places/0802850.html` (`audit-profile-arapahoe-phone-0358`) reported 0 renter households and 14 owner households, suppressed both renter burden rates as “Too few households for a rate,” and showed rental pressure “Low,” another instance of CP-01. `https://cohoanalytics.com/places/0842000.html` (`audit-profile-laird-phone-0358`) instead reported 4 renter households and 0 owner households; both renter burden rates were suppressed, and rental pressure was “Moderate,” not “Low.” The run-1 description of Laird as a zero-renter-household place with Low rental pressure is therefore **not confirmed** by this check. Both panels identify crowding as an additional possible input, but this check did not establish its contribution. Exact live commit unconfirmed; desktop and the full pages were not checked in this revisit. Pressure-panel screenshots: `/tmp/playwright-mcp/page-2026-12-13T03-58-25-892Z.png` and `/tmp/playwright-mcp/page-2026-12-13T03-58-35-142Z.png`.

The live sitemap fetched on 13 Dec 2026 lists 544 unique URLs, including 482 town-profile HTML URLs and the separate `/places/` directory URL. On 13 Dec 04:13 UTC, a script requested the ten non-fixture profile URLs below **one at a time**. Each returned HTTP 200 at its requested address and an HTML title naming the place and “Housing Profile.” This only checks the response and title: no rendering, figure, interaction, source or newcomer standard was checked. The exact live commit is unconfirmed. The remaining profiles still require individual rows and checks.

| ID | Page | Family | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | Issues | How checked |
|---|---|---|---|---|---|---|---|---|---|---|
| CP-R015 | `https://cohoanalytics.com/places/0800620.html` | Place | Aetna Estates housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R016 | `https://cohoanalytics.com/places/0800760.html` | Place | Aguilar housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R017 | `https://cohoanalytics.com/places/0800870.html` | Place | Air Force Academy housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R018 | `https://cohoanalytics.com/places/0800925.html` | Place | Akron housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R019 | `https://cohoanalytics.com/places/0801145.html` | Place | Alamosa East housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R020 | `https://cohoanalytics.com/places/0801420.html` | Place | Allenspark housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R021 | `https://cohoanalytics.com/places/0801530.html` | Place | Alma housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R022 | `https://cohoanalytics.com/places/0801640.html` | Place | Alpine housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R023 | `https://cohoanalytics.com/places/0801740.html` | Place | Altona housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |
| CP-R024 | `https://cohoanalytics.com/places/0801915.html` | Place | Amherst housing profile, by title. | not checked: response and title only | not checked: response and title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: HTTP status, final URL and title only |

On 13 Dec 04:17 UTC the same script individually requested another 20 non-fixture profile URLs. Each returned HTTP 200 at its requested address with a title naming the place and “Housing Profile.” The script checked nothing else; none of these five page criteria is thereby a pass.

| ID | Page | Family | What it answers | Figures sourced and dated | Renter / owner basis | Clear to a newcomer | Standard 390 | Standard 1280 | Issues | How checked |
|---|---|---|---|---|---|---|---|---|---|---|
| CP-R027 | `https://cohoanalytics.com/places/0802355.html` | Place | Antonito housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R028 | `https://cohoanalytics.com/places/0802575.html` | Place | Applewood housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R029 | `https://cohoanalytics.com/places/0802905.html` | Place | Arboles housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R030 | `https://cohoanalytics.com/places/0803015.html` | Place | Aristocrat Ranchettes housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R031 | `https://cohoanalytics.com/places/0803235.html` | Place | Arriba housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R032 | `https://cohoanalytics.com/places/0803455.html` | Place | Arvada housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R033 | `https://cohoanalytics.com/places/0803620.html` | Place | Aspen housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R034 | `https://cohoanalytics.com/places/0803730.html` | Place | Aspen Park housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R035 | `https://cohoanalytics.com/places/0803840.html` | Place | Atwood housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R036 | `https://cohoanalytics.com/places/0803950.html` | Place | Ault housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R037 | `https://cohoanalytics.com/places/0804000.html` | Place | Aurora housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R038 | `https://cohoanalytics.com/places/0804110.html` | Place | Avon housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R039 | `https://cohoanalytics.com/places/0804165.html` | Place | Avondale housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R040 | `https://cohoanalytics.com/places/0804620.html` | Place | Bark Ranch housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R041 | `https://cohoanalytics.com/places/0804935.html` | Place | Basalt housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R042 | `https://cohoanalytics.com/places/0805120.html` | Place | Battlement Mesa housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R043 | `https://cohoanalytics.com/places/0805265.html` | Place | Bayfield housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R044 | `https://cohoanalytics.com/places/0806090.html` | Place | Bennett housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R045 | `https://cohoanalytics.com/places/0806172.html` | Place | Berkley housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |
| CP-R046 | `https://cohoanalytics.com/places/0806255.html` | Place | Berthoud housing profile, by title. | not checked: title only | not checked: title only | not checked: not rendered | not checked: not rendered | not checked: not rendered | not checked | script: status, URL, title |

## Batch 10 — baseline comparison, partial

### Calculation trace, partial

The following source references describe repository commit `2a5ff90`, not a confirmed live serving commit. The live observations are recorded separately in batches 2 and 3.

| Calculation / stage | Evidence and units | Status |
|---|---|---|
| Changed running costs | In the live J3 handoff, the quick input was $650 per home per month and the full calculator's expense lines totalled $7,800 per home per year. Independently, 650 × 12 = 7,800. Both widths showed the same handoff; the individual expense allocations and every other input were not compared. | run and passed: this unit conversion only |
| Quick-to-engine construction | Source: `hub/deal-quick.js:433` scales entered monthly running costs by 12 into annual per-home operating lines; `js/deal-engine.js:1347–1388` summarizes operating lines and multiplies per-home monthly cost by 12 and home count for annual operating cost. Other assumptions include vacancy, replacement reserves and property tax; rent ceilings use CHFA tables and county FIPS (`hub/deal-quick.js:410–434`). | source only; full live input/source comparison not checked |
| Funding gap | Source: `js/deal-engine.js:1647–1701` adjusts the cost less eligible funding sources for added credits, middle-income credit and deferred developer fee. Live J3 displayed $1,947,159 in both calculators; agreement alone does not establish accuracy. Recommendation, complete share round trip and changed-input exports were not independently reconciled against a separately computed gap. | not checked: independent end-to-end gap calculation |
| Mortgage constant | `js/deal-calculator-math.js:12–17` computes the annual payment per dollar using a monthly rate and term. `node test/deal-calc-mortgage-math.test.js` passed on 13 Dec; its 6.5%, 35-year example uses 0.07249851814952209 per year. An independent monthly amortization of $1 over 420 payments of that annual amount divided by 12 ended at approximately $0 (unrounded balance within 0.000000000001). This checks that example, not the current live deal. | run and passed: local sample only |
| Other calculator checks | `node test/deal-calc-correctness.test.js` passed on 13 Dec; the file mixes arithmetic checks and source-string assertions. Both tests are named in `test/ci-suite.txt`; no workflow was run or inferred to have passed. | run and passed locally; broader engine and live paths not checked |

No separate recommendation or share/export result for the mortgage sample was observed. This is not a complete trace of the site's calculations.

The server attempt was denied as recorded above; the following is **source only**, not a rendered comparison. The exact live serving commit remains unconfirmed, so the current repository snapshot is not identified as the live build. A single unchanged source detail does not establish a direction for an entire goal.

| Detail | Launch `8cd9b2c` | Release 2 `4ce122a` | 10 Dec `85ede54` | Current repository `2a5ff90` / observed live | How measured |
|---|---|---|---|---|---|
| Opportunity Finder table cap | `hub/finder.js:198` slices rows to 150 | `hub/finder.js:202` slices to 150 | `hub/finder.js:216` slices to 150 | Same slice at line 216; live initially displayed 150 of 482 (CP-05). | Source only for all four revisions; live separately viewed at both widths. Other controls and historical rendered behavior not established. |
| Spanish renter-guide link from Housing help | `hub/home.js:655` names the Spanish section | `hub/home.js:906` names the same section | `hub/home.js:956` names the same section | Same link at line 956; live link reached the section at phone width. | Source only for all revisions; live separately viewed. Translation quality and historical behavior not established. |

Progress direction for accuracy, the owner's standard, phone use, audiences and tools remains **not checked**: these narrow source comparisons do not support an overall improvement, flatness or regression claim. Merged pull request and issue counts, and the same-page historical visual measurements, remain not checked.
