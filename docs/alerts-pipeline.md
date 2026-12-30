# Alerts & Policy Briefs Pipeline

**Status:** Implemented · Seeded · Manual activation required  
**Last reviewed:** 2026-03

---

## Overview

The alerts pipeline collects housing news from RSS feeds and generates
AI-assisted policy brief summaries. The pipeline is fully implemented and
seeded with valid empty-state JSON files. It is not yet automated via GitHub
Actions in the current repository configuration — activation requires
configuring feed URLs and running the scripts manually or scheduling them.

---

## Components

| Component | File | Status |
|-----------|------|--------|
| Feed fetcher | `scripts/fetch_google_alerts.py` | ✅ Production-ready |
| Feed URL list | `scripts/alert_feeds.txt` | ✅ Template created (no live feeds yet) |
| Alert archive | `data/alerts/archive/YYYY-MM.json` (one file per month; read with `scripts/news/alerts_archive.py`) | ✅ Live (daily news run) |
| Brief generator | `scripts/generate_policy_briefs.py` | ✅ Production-ready |
| Brief output | `data/policy_briefs.json` | ✅ Seeded (empty, valid schema) |
| Brief display | `policy-briefs.html` | ✅ Graceful empty-state message |

---

## Step 1 — Configure RSS Feed URLs

Open `scripts/alert_feeds.txt` and add one RSS feed URL per line.
Lines starting with `#` are comments and are ignored.

**How to create a Google Alerts RSS feed:**
1. Go to [google.com/alerts](https://www.google.com/alerts)
2. Create an alert (e.g. `"Colorado affordable housing"`)
3. Set **Deliver to:** → **RSS feed**
4. Copy the feed URL and paste it into `scripts/alert_feeds.txt`

**Example `alert_feeds.txt` entry:**
```
https://www.google.com/alerts/feeds/1234567890/abcdefghij
```

Alternatively, set the `ALERT_FEEDS` environment variable to a comma-separated
list of RSS URLs — this overrides the file.

---

## Step 2 — Run the Alert Fetcher

```bash
python3 scripts/fetch_google_alerts.py
```

The script reads `scripts/alert_feeds.txt`, fetches each feed, deduplicates
items against the existing archive, and writes the result as one file per month
of the alert's date: `data/alerts/archive/2026-12.json` and so on
(`undated.json` for an alert with no date). A month whose alerts are all past
`ALERTS_MAX_AGE_DAYS` is removed.

Why monthly files: on 27 Dec 2026 the single file,
`data/alerts/alerts_archive.json`, reached 5.03 MiB at 90 days and failed the
5 MiB data size guard (`scripts/check-data-file-sizes.mjs`). Dropping repeated
feed summaries (PR #3505) bought about two weeks. November 2026 held 3,279
alerts in 1.55 MiB, so each month file has room for about three times today's
news. The first run after the split moves the single file's alerts into month
files and removes it; readers take both while it exists. Nothing is dropped
for size: past `ALERTS_WARN_BYTES` (4.5 MiB) a month file prints a warning.

A broken archive file stops the run with an error and nothing is written, so
the next run cannot overwrite a month's stories with an empty file.

**Environment variables (all optional):**

| Variable | Default | Description |
|----------|---------|-------------|
| `ALERT_FEEDS` | — | Comma-separated feed URLs (overrides alert_feeds.txt) |
| `ALERT_FEEDS_FILE` | `scripts/alert_feeds.txt` | Path to the feed URL file |
| `ALERTS_MAX_AGE_DAYS` | `90` | Prune alerts older than this many days |
| `ALERTS_WARN_BYTES` | 4.5 MiB | Month file size that prints a workflow warning |

---

## Step 3 — Generate Policy Briefs

After alerts are collected, run:

```bash
python3 scripts/generate_policy_briefs.py
```

The script reads the archive's month files (`data/alerts/archive/`), groups alerts by policy
topic, and writes structured summaries to `data/policy_briefs.json`.

**LLM-assisted summaries (optional):** Set `OPENAI_API_KEY` in the environment
to enable GPT-4o-mini summaries. Without the key, rule-based summaries are
generated automatically.

**Environment variables:**

| Variable | Default | Description |
|----------|---------|-------------|
| `OPENAI_API_KEY` | — | Enables LLM-assisted brief generation |
| `BRIEFS_MAX` | `20` | Maximum number of briefs to generate |

---

## What "Empty but Healthy" Looks Like

With no archive files and an empty `briefs` array in `data/policy_briefs.json`,
the pipeline is in its initial state — not an error. The first fetch writes
the month files.

**A month file (`data/alerts/archive/2026-12.json`), one alert per line:**
```json
{"meta":{"generated":"2026-12-30T08:00:00Z","month":"2026-12","alert_count":2964,"archive_alert_count":8000,"feed_count":33,"max_age_days":90},"alerts":[
{"title":"... - Reuters","date":"2026-12-29T10:51:30Z","source":"Reuters","source_domain":"reuters.com","url":"...","topic":"...","region":"..."},
...
]}
```

**`policy-briefs.html` empty-state message:**  
When no briefs exist, the page displays:
> "No policy briefs available yet. Briefs are generated automatically from
> housing news alerts. Configure RSS feeds in `scripts/alert_feeds.txt` to
> activate."

This is expected behavior before feeds are configured.

---

## Policy Brief Schema

Each brief in `data/policy_briefs.json` follows this schema:

```json
{
  "title": "Affordable Housing Policy Brief — March 2026",
  "policy_topic": "Affordable Housing",
  "summary": "Brief narrative summary…",
  "implications": "Actionable policy implications…",
  "related_data": "data/market/hud_lihtc_co.geojson",
  "sources": ["Source A", "Source B"],
  "alert_count": 12,
  "regions": ["Denver", "Statewide"],
  "generated": "2026-03-15T12:00:00Z"
}
```

---

## GitHub Actions Automation (Future)

No alert or policy brief workflow is currently active in this repository.
To automate the pipeline:

1. Create a workflow file (e.g. `.github/workflows/alerts-and-briefs.yml`)
2. Schedule it (e.g. weekly via `on: schedule`)
3. Add `ALERT_FEEDS` and optionally `OPENAI_API_KEY` as GitHub Secrets
4. Run both scripts in sequence and commit the output JSON files

---

## Related Pages & Docs

- **Display page:** [`policy-briefs.html`](../policy-briefs.html)
- **Architecture:** [`docs/data-architecture.md`](data-architecture.md)
- **Nontechnical guide:** [`docs/nontechnical-implementation-guide.md`](nontechnical-implementation-guide.md)
