# Copilot audit results (read-only, do not merge)

## Capability disclosure

| Item | Result | Evidence |
|---|---|---|
| a. Open live pages in a real browser engine and see rendered content | yes | Playwright Chromium opened cohoanalytics.com and rendered the current hub UI at 390px and 1280px. |
| b. Set viewport exactly to 390px and 1280px wide | yes | Both exact widths were set; heights 844px and 900px were available as Playwright viewport settings. |
| c. Start a fresh isolated browser session | yes | Named isolated Playwright contexts were created for batch 2; their storage could not be inspected before the first site load. |
| d. Click, type and follow links as a visitor | yes, with limits | Live clicks and a live form type succeeded. |
| e. Receive and open downloaded files | yes, with limits | CSV and deal JSON arrived and were read. PDFs arrived and opened in the browser viewer. Excel arrived, but an installed spreadsheet reader was not found. |
| f. Check out and serve the three baseline commits | not yet checked | The brief explicitly permits local worktrees and servers for baseline comparisons; this has not been attempted. |
| g. Take screenshots and attach or describe them | yes | Browser rendering and snapshots were available; screenshots are described in the results rather than attached by a Markdown image. |
| h. Type into form fields, use clipboard, create results file and draft PR | not fully checked | Typing and results-file/PR creation succeeded. Copy link responded and a URL was visible in the address bar; clipboard contents were not read independently. |

## Run log

- Time: 2026-12-12 16:07 UTC start; batch 1 initialization at 16:12 UTC.
- Main/working commit: `2a5ff903258c56870aad47f18d2e62a82cfb9a97` on `copilot-audit-2026-12-12`.
- Latest successful GitHub Pages deployment: `05f8d4c41a69cce9e424367a621a9d4019444a46` (deployment `8486689375` succeeded).
- Subsequent deployments `39d591cff48e110466540e5841a93fa2708f6cbc` and `2a5ff903258c56870aad47f18d2e62a82cfb9a97` reported failure. Live `index.html` SHA-256 was `1888355d…cf49ad`; the repository file at current main and at the latest successful deployment was `313cb306…c86beb`. The opening HTML and title match, but the file hashes do not, so the exact live commit cannot be confirmed.
- Batch status: batches 1-5 partial; batches 6-11 not done. Most carry-forward findings still need live reconfirmation; J5 needs a fresh-session round trip; J6, J7, J10 and J11 have unchecked steps.
- Commit `7a6c33b` contains batch 1. Draft PR #3374 is open, still draft, and must not be merged.
- Batch 2 was saved in commit `f98f5b4`; batch 3 was saved locally in `a40de75`, batch 4 in `021880f`, and the first Home check in `bd69c64`. Pushing batch 3 was denied by the runtime, so the draft PR does not yet include batches 3–5.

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
| Copy share link (J5) | allowed with visible-link fallback | The live Copy link button responded and the address bar showed a whole deal URL with Salida and `tdc=18000000`. Clipboard contents were not read independently. |
| CSV, deal file, PDF and Excel downloads (J6) | allowed, with limits | CSV, deal JSON, PDFs and Excel arrived when clicked. CSV and JSON were read; PDFs opened in the browser; the Excel workbook could not be opened in an installed spreadsheet reader. |
| Bulk sitemap request | not attempted | The brief forbids it. |
| Saving snapshot/evaluation files | not performed as audit artifact | Snapshot tools rendered in memory and temporary tool output; the only repository write is this results file. |
| Baseline worktrees | not checked | The brief permits git worktrees for baseline comparison; none was attempted. Archive unpacking is not needed. |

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
| J6 | Place page: summary workbook | 390 | Isolated context, direct entry | not checked | Salida on screen | Excel file arrived; no spreadsheet reader was available to open it. | Workbook contents not checked. | none |
| J6 | Place page: summary workbook | 1280 | Isolated context, direct entry | not checked | Salida on screen | Excel file arrived; no spreadsheet reader was available to open it. | Workbook contents not checked. | none |
| J7 | Return Home after J1 in the same session | 390 | Returning session required | not checked | not checked | A qualifying J1 session was not retained from run 1. | Returning-state behavior not checked. | none |
| J7 | Different-place links using `g=`, `geoid=`, and `town=` | 390 | Returning session required | not checked | not checked | Required J1 returning session not available. | Explicit-link priority not checked. | none |
| J7 | Return Home after J1 in the same session | 1280 | Returning session required | not checked | not checked | A qualifying J1 session was not retained from run 1. | Returning-state behavior not checked. | none |
| J7 | Different-place links using `g=`, `geoid=`, and `town=` | 1280 | Returning session required | not checked | not checked | Required J1 returning session not available. | Explicit-link priority not checked. | none |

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

### Confirmed carry-forward findings

| ID | Finding | Area / page | Evidence | Label | Severity | Confidence | Recommendation |
|---|---|---|---|---|---|---|---|
| CP-03 | Home's owner-home-value card compares different household bases. | Home, `https://cohoanalytics.com/#/` | 12 Dec 2026 16:57 UTC, 1280 × 900, isolated context, direct entry. First screen labels the card “Owners” and says “the typical owner’s home is valued at $539,400, and the typical household earns $95,470 a year.” Exact live commit unconfirmed. | implemented / repair | High | medium: reproduced once in this run | Use a matching owner-household income or remove the ratio in the existing Home figure. |
| CP-09 | Phone menu visual order differs from keyboard order. | Home shared header, `https://cohoanalytics.com/#/` | 12 Dec 2026 16:56 UTC, 390 × 844, isolated context, direct entry. Opened Menu: visually “Get help” came first. After focusing Close, successive Tab presses focused “Town or county”, “Build a deal”, “Learn”, then “Get help”. Exact live commit unconfirmed. | implemented / repair | Medium | medium: reproduced once in this run | Align the shared menu's DOM and keyboard order with its visual order, keeping Get help first on phones. |

The inspected heading computed to Fraunces at 28px on phone and 36px on desktop; neither initial viewport had horizontal document overflow. These checks do not establish full standard compliance. The four phone menu groups were opened; destination behavior remains unchecked.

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
