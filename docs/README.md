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
