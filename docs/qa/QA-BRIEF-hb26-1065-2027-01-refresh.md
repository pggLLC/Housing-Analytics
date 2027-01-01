# QA Brief — monthly policy-watchlist refresh, HB26-1065 entry (2027-01-01)

**For:** Codex (independent QA reviewer)
**Author:** Claude Code, running as the monthly "Policy watchlist freshness + HB26-1065 monitor" scheduled task. **Role-inverted**: Claude authored this edit, Codex QAs. Do not trust this brief or the entry's own `source_note` — verify against primary sources yourself.
**Surface under review:** `data/policy/tax-credit-legislation.json` — one entry (`id: hb26-1065-transit-housing-investment-zones`) plus `meta.last_updated`. Nothing else was touched.
**Verdict required:** end with exactly one of **PASS**, **PASS WITH FIXES REQUIRED** (list them), or **FAIL** (with evidence).

## Why this PR exists

This entry was already fairly fresh (`last_verified: 2026-12-28`, QAP adoption and map publication already recorded from a prior refresh). This run re-verified all three of the user's original watch questions against primary sources and found two things worth recording, both sourced:

1. **A rural provision that actually exists — but not where the entry's old wording implied it might not.** The entry has always correctly said the *enacted text* and the *LLS 26-0227 fiscal note* contain no rural credit set-aside/bonus/enhanced-credit. That is still true (re-confirmed by `pdftotext` full-text search of both documents: zero hits for "rural" in the fiscal note; the only "rural" hits in the act are an unrelated 1998 legislative-finding citation). **But** CHFA's **adopted** 2027 TZ Credit Allocation Plan (Board-adopted 2026-11-19, PDF fetched and `pdftotext`-extracted this run) defines a **"Rural Resort"** county category (DOLA Division of Housing classification) and sets a **higher occupant income-eligibility ceiling** for a "TZ Affordable Housing Unit" in those counties — **up to 140% AMI, vs. up to 120% AMI elsewhere**. This is a real, sourced, rural-specific provision. It is an income-eligibility ceiling in CHFA's administrative plan, not a credit-amount bonus, and it sits outside the "enacted text / fiscal note" scope the entry's rural claim was always limited to — so I did not change the entry's bottom-line rural claim, only narrowed its wording to be explicit about that scope and added the new fact. **Please independently re-pull the PDF and re-check this characterization** — it is the most load-bearing change in this PR.
   - PDF: `https://www.chfainfo.com/getContentAsset/6081f7e6-306f-4a76-bf5d-a11602227d52/141d77fc-2e06-49eb-b14c-2ff58f5ce730/2027-TZ-Credit-Allocation-Plan.pdf?language=en-US`
   - Cover page: "This plan was adopted by the Colorado Housing and Finance Authority Board of Directors on November 19, 2026."
   - Definitions section: "Rural Resort — Any county classified as a rural resort county by the Department of Local Affairs, Division of Housing as specified in the final report of the Colorado Strategic Working Group, dated July 6, 2021…" and "TZ Affordable Housing Unit — A residential unit that is restricted and reserved for occupancy only for individuals and families with incomes up to 120 percent of the Area Median Income (AMI), and up to 140 percent AMI in rural resort counties."

2. **OEDIT's program page is now reachable and posts real guidelines — the old "program guidelines are not yet posted / unconfirmed" language is stale.** A plain (non-browser) fetch of `https://oedit.colorado.gov/programs-and-funding/transit-and-housing-investment-zone-program` still 403s (this matches the entry's prior note and is why the earlier refresh reported it unconfirmed). But a fetch with an ordinary browser `User-Agent` string succeeds (HTTP 200) and the page describes a live, two-phase **Transit Investment Area (TIF)** application process: a $7,500 pre-application fee through OEDIT's Salesforce portal, then a full proposal; timeline **pre-applications accepted 2027-01-01 to 2027-03-25**, Baseline Growth Rate assessments in spring 2027, full proposals in summer 2027. It also clarifies the division of labor: OEDIT issues a PDF "certification of site eligibility" (a screenshot of the zone map showing the site is inside a zone); the TZ Credit application itself goes to CHFA. **Please re-fetch this URL yourself** (with a standard browser UA if your tool also gets 403 from a bare fetch) and confirm the page content before treating this as settled — a 403-vs-200 difference driven by User-Agent is the kind of thing that's easy to get wrong.
   - I did **not** find a rural-specific term on the OEDIT TIF page itself; the one "rural" hit on that page is an unrelated "Rural Opportunity Office" link in OEDIT's site-wide navigation, not a program term. Please confirm this reading.

3. **Added two supporting dates** from CHFA's own dates-and-deadlines page (`https://www.chfainfo.com/rental-housing/housing-credit/dates-and-deadlines-7a0d2c0727864a506470f2f4352cf192`, re-read 2027-01-01): 2027 Round One (federal 9%/state credit — the round TZ credit can pair with under QAP §3.L) Application Deadline **2027-02-01**; 2027 Round Two Application Deadline **2027-08-02**. These aren't new facts about HB26-1065 itself, just useful upcoming-milestone context now in `related_source_urls` and the note. Not load-bearing; low risk.

## What did NOT change (re-verified, found still accurate, left alone)

- Bill status: "Became Law," Chapter 157, Governor signed 2026-05-27, effective that date under the safety clause (Section 13) — re-confirmed on the live bill page and in the extracted act text (repeal at "THIS PART 57 IS REPEALED, EFFECTIVE DECEMBER 31, 2063").
- LLS 26-0227 is indeed the Final Fiscal Note (dated September 3, 2026, per its own header) — re-confirmed by direct `pdftotext` extraction. Note the bill page does not itself label any fiscal note with an "LLS 26-0227" tag in its link text; I matched it by opening the Final Fiscal Note PDF and reading its own "Drafting Number: LLS 26-0227" line.
- $8.33M/yr, 2027–2033 allocation years, $350M total through 2038 — all in the fiscal note's own table, unchanged.
- QAP §3.L / §3.L.1 dollar amounts ($650k/$675k 9%, up to $675k/$600k Round Two, and the 3.L.1 fallback figures) — re-extracted from the adopted QAP PDF and match the entry exactly, character for character.
- The 2027-2028 QAP **is adopted, not draft**: its own cover page states Board adoption 2026-09-25 and Governor approval 2026-10-23. (CHFA's QAP listing webpage, read without a browser UA, is confusing here — it lists the final `2027-2028-QAP.pdf` alongside four numbered "Draft" PDFs with no adoption date shown in the page text itself, which could mislead a reviewer who doesn't open the actual final PDF. I recommend any future QA on this entry open the PDF directly rather than trusting the webpage's surrounding text.)
- Map: OEDIT published 2026-11-03, 10,980 facilities, per the repo's own `data/policy/thiz-zones.geojson` (fetched directly from OEDIT's ArcGIS feature services, not the blocked HTML page) and `data/policy/thiz-map-status.json`. I added one nuance: CHFA's own 2026-10-27 eNews had called an earlier cut of the same map a "draft mapping tool," and I noted that OEDIT's live page no longer uses "draft" language for it as of this check.

## Schema & test conformance

```
node -e "require('./data/policy/tax-credit-legislation.json')"   # valid JSON — ran, passed
node test/tax-credit-insights-data.test.js                        # ran, passed (all assertions green)
node scripts/validate-schemas.js                                  # ran, passed (96/96)
node test/test_legislative_tracker.js                              # COULD NOT RUN — this sandbox has no
                                                                     node_modules (jsdom missing); this is a
                                                                     local-environment gap, not something this
                                                                     diff caused. Please run it yourself.
```
- `pricing_impact` length unchanged (still 279 chars, under the 280 cap — I did not touch this field).
- `source_url` unchanged (`leg.colorado.gov`, already allowlisted by `assertOfficialHttps`).
- New `related_source_urls` entries (`oedit.colorado.gov`, two `chfainfo.com` URLs) are not regex-checked by `tax-credit-insights-data.test.js` (only `source_url` is) — confirm that's still true on your read of the test.
- `review_by` moved from `2027-01-28` → `2027-02-05` (still ISO, still passes `assertIsoReviewDate`). I picked a date just after the 2027-02-01 Round One deadline noted above, rather than holding to a flat 30-day cadence, since that's the next concrete external event this entry should be checked against.
- No other entry, no scoring code, no workflow/robots/sitemap/CNAME file touched. `git diff --stat` shows exactly one file, 9 insertions / 4 deletions.

## Out of scope / not done

- I did not touch `data/market/tax-credit-transfer-pricing.json` — the monthly review-date scan found nothing overdue or factually stale there this cycle (see the full REVIEW-DATES table in this run's chat transcript / report).
- I did not open a PR for the map's "draft" vs. published wording nuance alone — OEDIT's own current page no longer calls it draft, so I folded it into this PR as one clause rather than a separate change.
- Per the task's hard rule, I did not merge this PR and will not.

## Report format

Findings ranked by severity, each with the field/line and the primary source that confirms or contradicts it. Then the single verdict line. If **PASS WITH FIXES REQUIRED**, list exact corrections; I'll apply them and you re-verify only the affected fields.
