#!/usr/bin/env python3
"""Pick the routes a pull request has to be checked on, and split them into shards.

A change to shared parts (hub/, css/, js/, the place-profile template, this gate, its workflow) can reach any page,
so it checks every route in routes.txt. A change to one page checks that page's routes. Data-only changes check
nothing here: figures are blanked in the match and go through the figure ledger instead.

Usage: select.py changed-files.txt routes.txt --shard I/N > shard-routes.txt
"""
import sys, re

SHARED = re.compile(r'^(hub/|css/|js/|scripts/hna/build_place_pages\.py$|scripts/audit/nothing-lost/|\.github/workflows/nothing-lost\.yml$|sitemap\.xml$)')

def pick(changed, routes):
    if any(SHARED.match(f) for f in changed):
        return routes
    pages = {f for f in changed if f.endswith('.html')}
    out = []
    for r in routes:
        page = r.split('#')[0].split('?')[0] or 'index.html'
        if page in pages:
            out.append(r)
    return out

if __name__ == '__main__':
    with open(sys.argv[1]) as f: changed = [l.strip() for l in f if l.strip()]
    with open(sys.argv[2]) as f: routes = [l.strip() for l in f if l.strip()]
    i, n = 0, 1
    if '--shard' in sys.argv:
        i, n = map(int, sys.argv[sys.argv.index('--shard') + 1].split('/'))
    chosen = pick(changed, routes)
    for k, r in enumerate(chosen):
        if k % n == i:
            print(r)
