#!/usr/bin/env python3
"""Confirm losses before failing: re-crawl each view that lost items (twice), keep the most of each item seen in any run,
and score again. A timing hiccup on the new site then cannot fail the gate; a real removal still does.
Usage: confirm5.py base.json head.json head_url [--allow f] [--report out.md]"""
import json, subprocess, sys, collections, tempfile, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from score import score, sig, load_allow
B, H = json.load(open(sys.argv[1])), json.load(open(sys.argv[2])); url = sys.argv[3]
a = sys.argv[4:]; opt = lambda k: a[a.index(k) + 1] if k in a else None
allow = load_allow(opt('--allow'))
checked, missing, lost = score(B, H, allow)
routes = sorted({k.split('|')[0] for k in list(lost) + list(missing)})
if routes:
    d = tempfile.mkdtemp(); rf = os.path.join(d, 'r.txt'); open(rf, 'w').write('\n'.join(routes) + '\n')
    for n in range(2):
        out = os.path.join(d, f'c{n}.json')
        subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'inventory.cjs'), url, out, '--routes', rf, '--max', str(len(routes)), '--par', '4'], check=False, stdout=subprocess.DEVNULL)
        R = json.load(open(out)) if os.path.exists(out) else {}
        for k, v in R.items():
            if k not in H: H[k] = v; continue
            r = k.split('|')[0]; have = collections.Counter(x for x in (sig(r, i) for i in H[k]['items']) if x)
            extra = collections.Counter(x for x in (sig(r, i) for i in v['items']) if x)
            for it in v['items']:  # add what this run saw beyond the most seen so far
                s = sig(r, it)
                if s and extra[s] > have[s]: H[k]['items'].append(it); have[s] += 1
    checked, missing, lost = score(B, H, allow)
n = sum(m for c in lost.values() for _, m in c)
print(f'confirmed after re-crawl of {len(routes)} routes: {len(missing)} views missing, {n} items lost on {len(lost)} views')
if opt('--report'):
    with open(opt('--report'), 'w') as f:
        for k in missing: f.write(f'MISSING VIEW {k}\n')
        for k, c in lost.items():
            f.write(f'## {k}\n'); [f.write(f'- {m} x {s}\n') for s, m in c]
sys.exit(1 if (missing or lost) else 0)
