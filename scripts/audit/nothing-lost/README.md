# Nothing lost: the redesign gate

Why it exists: on 20 Dec 2026 a check of the redesign mockups against the live site compared text lists from
35 journey pages with every fold closed. Planted test drops showed it caught 9 of 19 kinds of loss. This gate
replaces it. Workflow: `.github/workflows/nothing-lost.yml`.

## What it records (inventory.cjs)
For each route at 390x844 and 1280x800: every `<details>` opened, every `aria-expanded="false"` and "Show all /
Show more" button pressed until two quiet rounds (the buttons themselves recorded first as kind `expander`), a wait until
the page stops changing for 1.5 s, then the same opening once more for parts drawn late. Then, with counts:
link (and destination), download, button (text, screen-reader name, or nearby text when unnamed), field (and type),
option (drop-down and list choices), heading h1-h6, fold, group label, caption, table (columns and rows),
column heading, chart and map (size and number of marks: SVG shapes, map markers, Chart.js data points or painted
canvas cells), image, frame, map pop-up (first marker of each map),
message (status, alert and live regions, errors, empty states), and whether each is shown (laid out and not hidden
by visibility or opacity on it or an ancestor).
Names are read with the site glossary's definition pop-ups (`.gl-tooltip-popup`) set aside: which use of a term
gets one depends on load timing, and a hidden element's text would include it (HA #3493, `#dq-need-county`).
Extra states, each recording what it pressed or typed: full calculator open, open in for-sale mode, open after a
recalculation; quick deal in for-sale mode and after a recalculation; market check with pick on the map and with an
unknown address; site search and town search with no match; phone menu open. A step never presses the step bar's Rentals | Homes for
sale switch (`[data-sp-tenure]`): it opens the other kind's page, and the for-sale states mean the page's own switch
(HA #3514).

## What fails (score.py, confirm.py)
Per view (route, width, state), every item in the base must be in the head the same number of times, as the same
kind, with the same name (figures blanked, so data refreshes do not fail it), the same link destination (only the
view's own place id is blanked, so a link repointed to another town fails), and still shown. A view missing from the
head fails. A map pop-up counts by its presence and must keep some words, since which layer draws first changes between loads. The address
the site is served from is ignored inside links (base and head run on different ports). A table that loses rows or a chart or map that loses more than half its marks fails. Views that lost
something are crawled twice more and the most of each item seen is kept before the job fails, so a slow page
cannot fail a PR but a real removal does.

Two changes of form pass by themselves and are listed under "Passed as a change of form" in `losses.md`: a fold
taken away whose words are still on the same view (each fold records its text blocks as short hashes, and each view the
text blocks outside any fold; lab #666 shows a one-line source as plain text), and a link that keeps its destination and
gains a short tag of at most two words before or after its name (such as "members"). A link, button, field or download
turned into plain text still fails: that loses what it does, not only its form.

## Allowed losses and retirements (allow.tsv, retired-methods.json; rule of 27 Dec 2026)
Nothing lost does not freeze the site's methods. The only reason anything is retired is a superior method, proven by an
analysis (a backtest or statistical test against what happened), that replaces it; paul approves the change and the exact
words of its Methods row before it goes in. Everything else stays, labelled if outdated, or moves with a link.

`allow.tsv` has one line per approved item: `view, kind, name, code, ref, pr` (tab-separated, `*` for every view).
`code` is `moved` (same function at a new place or name; `ref` says where), `form` (same words in a new form the gate
cannot see itself) (for a link or download, a `form` line passes only a shown link on the same view with the same name and
destination, such as a hidden link now shown: it never passes a link deleted, repointed or hidden; Codex audit of #3662,
2 Jan 2027) or `retired` (`ref` = the method's row in Methods section 16, an id starting `m-retired-`). `pr` is
the PR the line belongs to: a line counts only in that PR, because once it merges main has the change and an old line
would only hide a later loss of the same item. `losses.md` prints the line to paste for each loss. `score.py
--check-allow` (run first in CI) fails a line with no code, reference or PR, and a retirement in this PR whose Methods
row is missing from methods.html or whose method is missing from `retired-methods.json`.

`retired-methods.json` is the register of retired methods: what each was, why it was retired, the analysis, what
replaced it, when it might be right again, how to rerun its test, and its rechecks. Each is rechecked when the data it
uses gets a new release, or after 12 months at most, by rerunning the same test on the retired and the current method.
One comes back only if it wins clearly (a smaller miss in most test windows), and only on paul's approval, like a
retirement. `retired-methods-due.py` checks the register and lists rechecks that are due (CI and the weekly stale sweep).

## Which routes (select.py, routes.txt)
`routes.txt` is one route per distinct view of the 20 Dec 2026 inventory (1,543): Home, every sitemap page, every
same-site page they link to, record and filter views sampled up to three per type, each hub route once under its
hub. Routes listed here keep their town (76 Lake City and Chaffee County views); links found while crawling are
folded onto Salida. A change to hub/, css/, js/, the place-page builder or this gate checks all of them; a change to one page
checks that page's routes; data-only changes check none (figures go through the figure ledger).

## Proofs
`drop-tests.py` plants each kind of loss in a copy of an inventory and checks the score catches it (44 kinds on the full
baseline of main, 21 Dec; 63 from 2 Jan 2027 (eight `form`-line cases: a hidden link or an address-less download now shown passes; the same line must not pass a deleted,
repointed or hidden link; a `moved` line still passes a link that went), 55 from 27 Dec, adding the two changes of form that must pass, three near misses that must
still fail, and six allow-list cases). CI runs it on each shard's base as a self-test; on a small shard most kinds have no target and are
skipped.
A change to this gate's own files runs every route with base and head showing the same site, so a green run there
is a repeat crawl of all 1,543 routes with 0 false alarms; each shard also keeps its `base.json` as an artifact,
a full baseline of main.

## Limits
One marker per map, sort buttons recorded but not pressed, not every input value. It checks that things exist and
are shown, not where they sit on the page (first-screen placement is a separate review). Member pages are not here:
they are checked signed in, outside this repository.
