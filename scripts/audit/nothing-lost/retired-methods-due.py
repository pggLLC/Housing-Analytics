#!/usr/bin/env python3
"""Check the retired-methods register and list entries due for a recheck.
Every entry needs the fields below; a recheck is due on its next_recheck date (at most 12 months after the last one).
The weekly stale sweep runs this and reports what is due; rechecking means rerunning the same test on the retired and
the current method, recording the result in `rechecks`, and bringing paul a proposal only if the retired one wins clearly.
Usage: retired-methods-due.py [register.json] [--today YYYY-MM-DD] ; exit 1 if the register is malformed."""
import json, sys, datetime, os
NEED = ('id', 'what', 'status', 'retired', 'why', 'analysis', 'replaced_by', 'might_return_if', 'rerun',
        'recheck_on', 'next_recheck', 'methods_anchor', 'methods_text_approved', 'rechecks')
a = sys.argv[1:]
path = next((x for x in a if x.endswith('.json')), os.path.join(os.path.dirname(os.path.abspath(__file__)), 'retired-methods.json'))
today = datetime.date.fromisoformat(a[a.index('--today') + 1]) if '--today' in a else datetime.date.today()
with open(path) as f: reg = json.load(f)
errs, due = [], []
for m in reg.get('methods', []):
    miss = [k for k in NEED if k not in m]
    if miss: errs.append(f"{m.get('id', '?')}: missing {', '.join(miss)}"); continue
    if not str(m['methods_anchor']).lstrip('#').startswith('m-retired-'): errs.append(f"{m['id']}: methods_anchor must start with #m-retired-")
    try:
        last = max([datetime.date.fromisoformat(m['retired'])] + [datetime.date.fromisoformat(r['date']) for r in m['rechecks']])
        nxt = datetime.date.fromisoformat(m['next_recheck'])
    except (ValueError, KeyError) as e: errs.append(f"{m['id']}: bad date ({e})"); continue
    if (nxt - last).days > 366: errs.append(f"{m['id']}: next_recheck is more than 12 months after the last check")
    if nxt <= today: due.append(f"{m['id']}: recheck due {nxt} (or sooner on: {', '.join(m['recheck_on'])})")
for e in errs: print('::error::retired-methods.json ' + e)
print(f"{len(reg.get('methods', []))} retired methods, {len(due)} due for a recheck")
for d in due: print('- ' + d)
sys.exit(1 if errs else 0)
