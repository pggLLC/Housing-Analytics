# `scripts/audit/url-health-rolling.mjs`

url-health-rolling.mjs — the running list of links that stay broken.

The weekly sweep (url-health-sweep.mjs) files an issue only for links that
worked last week and broke this week. A link that was broken from the day it
was added never shows up there, and by Dec 2026 105 links had never opened.

This script reads data/url-health.json and lists every link that has failed
two or more sweeps in a row (status broken or timeout), and that a file in
the repo still uses. For each link it names the file and, for JSON files,
the top-level key (for local-resources.json that is the place, such as
place:0873825). The weekly workflow puts the result in one standing issue
labelled url-health-rolling, so the Monday sweep can turn it into a fix PR.

Bot blocks (auth, ratelimit) are left out: they open in a real browser.

Usage:
  node scripts/audit/url-health-rolling.mjs            # markdown to stdout
  node scripts/audit/url-health-rolling.mjs --json     # JSON to stdout
  ... --health <file>   read another health cache (tests use a fixture)

_No documented symbols — module has a file-header comment only._
