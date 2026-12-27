#!/usr/bin/env python3
"""Confirm losses before failing: re-crawl each view that lost items (twice), keep the most of each item seen in any run,
and score again. A timing hiccup on the new site then cannot fail the gate; a real removal still does.
Usage: confirm.py base.json head.json head_url [--allow f] [--pr N] [--report out.md]"""
import subprocess, sys, collections, tempfile, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from score import score, sig, load_allow, load_json, nm, report
B, H = load_json(sys.argv[1]), load_json(sys.argv[2]); url = sys.argv[3]
a = sys.argv[4:]; opt = lambda k: a[a.index(k) + 1] if k in a else None
allow = load_allow(opt('--allow'), opt('--pr'))
def raise_sizes(hv, rv):
    """Rows and marks are not in the signature, so pair same-named tables, charts and maps (largest first) and keep the larger size."""
    for kinds, f in ((('table',), 'rows'), (('chart', 'map'), 'marks')):
        g = collections.defaultdict(lambda: ([], []))
        for side, v in ((0, hv), (1, rv)):
            for it in v['items']:
                if it['kind'] in kinds: g[(it['kind'], nm(it.get('name')), nm(it.get('cols')), it.get('shown', True))][side].append(it)
        for hs, rs in g.values():
            hs.sort(key=lambda i: i.get(f) or 0, reverse=True); rs = sorted((i.get(f) or 0 for i in rs), reverse=True)
            for it, x in zip(hs, rs):
                if x > (it.get(f) or 0): it[f] = x
forms = []
checked, missing, lost = score(B, H, allow, forms)
routes = sorted({k.split('|')[0] for k in list(lost) + list(missing)})
if routes:
    d = tempfile.mkdtemp(); rf = os.path.join(d, 'r.txt')
    with open(rf, 'w') as f: f.write('\n'.join(routes) + '\n')
    for n in range(2):
        out = os.path.join(d, f'c{n}.json')
        subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'inventory.cjs'), url, out, '--routes', rf, '--max', str(len(routes)), '--par', '4'], check=False, stdout=subprocess.DEVNULL)
        R = load_json(out) if os.path.exists(out) else {}
        for k, v in R.items():
            if k not in H: H[k] = v; continue
            r = k.split('|')[0]; have = collections.Counter(x for x in (sig(r, i) for i in H[k]['items']) if x)
            extra = collections.Counter(x for x in (sig(r, i) for i in v['items']) if x)
            for it in v['items']:  # add what this run saw beyond the most seen so far
                s = sig(r, it)
                if s and extra[s] > have[s]: H[k]['items'].append(dict(it)); have[s] += 1
            raise_sizes(H[k], v)  # a table or chart seen fuller on a re-crawl keeps its fuller size
            ph = collections.Counter(H[k].get('ph') or []); ph |= collections.Counter(v.get('ph') or []); H[k]['ph'] = list(ph.elements())  # the most of each text block seen
    forms = []
    checked, missing, lost = score(B, H, allow, forms)
n = sum(m for c in lost.values() for _, m in c)
print(f'confirmed after re-crawl of {len(routes)} routes: {len(missing)} views missing, {n} items lost on {len(lost)} views')
if forms: print(f'passed as a change of form: {sum(f[2] for f in forms)} items (listed in the report)')
if opt('--report'):
    with open(opt('--report'), 'w') as f: f.write(report(B, checked, missing, lost, forms))
sys.exit(1 if (missing or lost) else 0)
