# Design system: where the rules live

Replaced 20 Dec 2026 (audit CP-15). The June 2026 version of this file described an older site: teal and gold, a
different heading font, a different page width and stylesheets the pages no longer load. It is in this file's git
history; do not follow it.

## What wins

1. **The COHO site standard** (6 Dec 2026, kept by the owner, applies to the public and member sites). It is the one
   written standard. A change to a shared part changes the standard first.
2. **The shared parts themselves**, which every page uses and none copies:
   - colours: `hub/palette.css` (one name per job; no page types a colour, and there is no gold)
   - headings: `hub/type-scale.css`
   - page top, step bar, breadcrumb, folds, buttons: `hub/templates.css`, `hub/templates.js`, `hub/step-bar.js`
   - header and menus: `hub/nav.js`, `hub/shell.css`

   Everything under `hub/` is built in coho-pathfinder-visual-lab (`site/`) and ported here by
   `scripts/build-port.js`. Change it there, never by hand here. The lab's `docs/palette.md` explains the colour names.
3. **The checks** below. When this file and a check disagree, the check is right and this file is out of date.

## The rules in short

- **Five steps, these words everywhere:** Pick a place, Housing needs, Market check, Deal calculator, Recommendation.
  Tools: Rental market check, Buyer market check, Full market study (members), Deal calculator for rentals, For-sale
  deal calculator. Retired as names: Market Analysis, Market analysis, Market Study, For-Sale Market Study; PMA only
  where the page writes "primary market area (PMA)".
- **One navigation strip:** step pages show the step bar only; every other page shows a breadcrumb only, in the menu's
  words (Home / Town or county, Build a deal, Learn, Get help).
- **One header:** logo, Town or county, Build a deal, Learn, Get help, then Members or Member sign in, Search, dark
  mode. On phones Get help comes first, in what is seen and in keyboard order, and every link is at least 44px.
- **One heading scale** (Fraunces for headings): h1 36px desktop / 28px phone on answer, guide, hub and place pages;
  30px / 26px on tool pages and on the five step pages, so the title sits at one height across the steps.
- **One column:** content in the shared 1200px column, no sideways scroll at 390px.
- **Plain words first:** an acronym on a first screen (HUD, CHAS, AMI, CHFA, LIHTC, QAP and the rest) is spelled out
  where it first appears.
- **Every check shows phone (390px) and desktop (1280px).**

## The checks

| Check | What it holds |
| --- | --- |
| `npm run test:shared-parts` | every page uses the shared page top, menus, fonts and buttons |
| `npm run test:page-consistency` | page tops and strips match across pages |
| `npm run test:retired-names` | no page, and no label a script writes, uses a retired name |
| `npm run test:calc-page-names` | the same on the two calculator pages, rendered |
| `npm run test:sentence-case` | headings and labels in sentence case |
| `npm run test:inline-contrast`, `test:pill-contrast` | text on fills keeps its contrast |
| `npm run test:inline-heading-typography` | no page sets its own heading type |
| `npm run test:phantom-css-vars` | no page uses a colour name the palette does not define |
| `.github/workflows/a11y-audit.yml`, `ux-pass.yml` | browser checks (axe, phone usability), run on `hub/` changes too |
