# Copilot audit results (read-only, do not merge)

## Capability disclosure

| Item | Result | Evidence |
|---|---|---|
| a. Open live pages in a real browser engine and see rendered content | yes | Playwright Chromium opened cohoanalytics.com and rendered the current hub UI at 390px and 1280px. |
| b. Set viewport exactly to 390px and 1280px wide | yes | Both exact widths were set; heights 844px and 900px were available as Playwright viewport settings. |
| c. Start a fresh isolated browser session | yes | Named isolated Playwright contexts were created for batch 2; their storage could not be inspected before the first site load. |
| d. Click, type and follow links as a visitor | yes, with limits | Live clicks and a live form type succeeded. |
| e. Receive and open downloaded files | no | The PDF button responded, but this session did not receive an accessible file to open. |
| f. Check out and serve the three baseline commits | not yet checked | The brief explicitly permits local worktrees and servers for baseline comparisons; this has not been attempted. |
| g. Take screenshots and attach or describe them | yes | Browser rendering and snapshots were available; screenshots are described in the results rather than attached by a Markdown image. |
| h. Type into form fields, use clipboard, create results file and draft PR | not fully checked | Typing and results-file/PR creation succeeded. Copy link responded and a URL was visible in the address bar; clipboard contents were not read independently. |

## Run log

- Time: 2026-12-12 16:07 UTC start; batch 1 initialization at 16:12 UTC.
- Main/working commit: `2a5ff903258c56870aad47f18d2e62a82cfb9a97` on `copilot-audit-2026-12-12`.
- Latest successful GitHub Pages deployment: `05f8d4c41a69cce9e424367a621a9d4019444a46` (deployment `8486689375` succeeded).
- Subsequent deployments `39d591cff48e110466540e5841a93fa2708f6cbc` and `2a5ff903258c56870aad47f18d2e62a82cfb9a97` reported failure. Live `index.html` SHA-256 was `1888355d…cf49ad`; the repository file at current main and at the latest successful deployment was `313cb306…c86beb`. The opening HTML and title match, but the file hashes do not, so the exact live commit cannot be confirmed.
- Batch status: batches 1 and 2 partial; batches 3-11 not done. Carry-forward findings still need the required live reconfirmation; J5 needs a fresh-session round trip.
- Commit `7a6c33b` contains batch 1. Draft PR #3374 is open, still draft, and must not be merged.
- Batch 2 results are appended below; commit at the end of this batch.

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
| CSV, deal file, PDF and Excel downloads (J6) | PDF click: not checked / file not received | Live `Download PDF` button responded. No PDF file was received or available to open. CSV/Excel/deal-file outcomes remain for batch 3. |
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
- Capability actions: typing, visible share link and PDF button tried; downloadable file, clipboard and baseline worktree capabilities remain unverified.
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
