# Scripts map

Workflows in `.github/workflows/` call these scripts by path, so files stay where they are. Use this page to find one.

## Loose scripts, by first word
| Name starts with | What it does |
|---|---|
| `fetch*` | Downloads one source (Census, HUD, FRED, CHFA, Zillow and others) into `data/` |
| `build*` | Turns fetched data into the files pages read. `build-public-site.mjs` makes the public `dist/` |
| `backfill*`, `augment*`, `enrich*`, `normalize*` | Adds fields to files that already exist |
| `validate*`, `check*`, `health*`, `qa*` | Checks data shape, size, freshness and links. CI runs several |
| `generate*`, `sync*`, `stamp*`, `rebuild*`, `commit*` | Writes generated docs, manifests and stamps after a merge |
| `fetch_*.py`, `build_*.py` | Python versions of the above. Each workflow installs what its script needs |

## Folders
| Folder | What it holds |
|---|---|
| `audit/` | Site guards and audits, including `public-artifact-guard.mjs` (keeps private files out of the public build) |
| `lib/` | Shared helpers, including the member short pages and the search index |
| `hna/`, `market/`, `market-analysis/`, `deals/`, `funding/`, `policy/`, `cra/`, `hud/`, `boundaries/`, `amenities/` | Builders for one topic each |
| `news/`, `kalshi/`, `polymarket/`, `monitoring/` | News, odds cards and site monitoring |
| `paper/` | Working-paper figures |
| `coho/`, `contrast-audit/` | Site tooling and the contrast check |

To see which workflow runs a script: `git grep -n "<script name>" .github/workflows`.
