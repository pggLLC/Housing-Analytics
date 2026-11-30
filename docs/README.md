# Docs map

Where things are. Only the method notes in `PUBLIC_DOCS` (`scripts/build-public-site.mjs`) and `docs/methodology/` are served on cohoanalytics.com. Everything else here is for people working on the repo.

| Folder or file | What it holds |
|---|---|
| `methodology/` | Method notes served on the site (ownership, combined jurisdictions, housing authorities, local contributions, the LIHTC locator, CDOH rural/urban) |
| Top-level `*METHOD*.md`, `*METHODOLOGY*.md`, `PMA_*.md`, `SITE_SELECTION_SCORING.md`, `PROJECTION-METHODOLOGY.md` | How each tool computes its figures |
| `DATA-SOURCES.md`, `DATA_QUALITY.md`, `CHAS-FIELD-MAP.md`, `HNA_DATA_COVERAGE.md`, `GIS_DATA_MODEL.md`, `SITE_AUDIT_GIS.md` | Data sources, fields and coverage |
| `DESIGN-SYSTEM.md`, `TONE-AND-VOCABULARY.md`, `ACCESSIBILITY.md`, `accessibility.md`, `dark-mode.md`, `mobile-optimization.md`, `performance.md`, `components.html` | Look, voice and front-end rules |
| `CONTRIBUTING.md`, `DEPLOYMENT_GUIDE.md`, `CHANGE-IMPACT.md`, `SECURITY-HEADERS-RUNBOOK.md` | Working on and shipping the repo |
| `runbooks/` | Manual data refresh steps (CHAS, home rent limits, Prop 123 rules) |
| `walkthroughs/` | Walkthrough guide and record template (the deploy workflow reads it) |
| `qa/`, `audit/`, `reports/`, `benchmarks/` | QA records, Codex audits, generated reports. Scripts and tests read some of these, so they stay in place |
| `api/` | Generated API reference (written by `scripts/generate-api-docs.mjs`) |
| `GENERATED-INVENTORY.md`, `implementation-status.md`, `repo-audit-summary.md`, `DATA_SOURCES_TABLE.md`, `data-architecture.md`, `data-sources-audit.md`, `SITE-DESIGN-AUDIT.md` | Written or stamped by `scripts/sync-docs.mjs`; don't edit by hand |
| `archive/` | Finished plans, old audits and handoffs. History, not instructions |
| `security/DOMAIN-CUTOVER-WIX-TO-PAGES.md` | Outdated. The cutover is done; don't apply it |

## Repo root, beyond docs/

| Folder or file | What it holds |
|---|---|
| `test/` | JavaScript tests (`npm run test:ci` and the single-file `node test/...` checks) |
| `tests/` | Python tests (pytest). Two folders because the two runners grew up separately; moving them would touch CI, so they stay |
| `scripts/` | Build, data and audit scripts; map in `scripts/README.md` |
| `tools/` | Three stand-alone checkers (contrast, links, preflight). The accessibility workflow calls `tools/contrast-checker.js` by path, so they stay here |
| `hub/` | The lab's hub files, written by the lab's port script. Don't edit by hand; `hub/PORT.json` records what was built from what |
| `sitemap.xml` (root) | Not what Google gets. The public build writes the served site map from the pages themselves (`generateSitemap()` in `scripts/build-public-site.mjs`). Several tests read this copy, so it stays |
| Root `*.html` | Three generations of pages: the five `*-hub.html` pages, old addresses that forward to a hub view (`MOVED_PAGES` and `GUIDE_PAGES` in `js/path-resolver.js`), and a few standalone pages. Names stay as they are so saved links keep working |
