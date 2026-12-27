#!/usr/bin/env python3
"""score5: strict "nothing lost" gate. Compares a baseline inventory (inv5.js) with a candidate inventory of the
redesigned site, view by view (route | width | state). Every item in the baseline must still be in the candidate,
as the same kind, with the same name, the same destination for links, the same count, at both widths.
A view missing from the candidate fails whole. Words that stay but lose their control (a link or button turned into
text) fail, because the kind is part of the match. Allowed renames or moves go in an allow file that paul approves.
Usage: score5.py base.json cand.json [--allow allow.tsv] [--report out.md] ; exit 1 on any loss."""
import json, re, sys, collections, html
from urllib.parse import urljoin, urlunsplit
SITE = urlunsplit(('https', 'site.invalid', '/', '', ''))  # placeholder origin for comparing links; never fetched

SAMPLE = '0867280'
def nm(s):
    s = html.unescape(s or '').lower()
    s = re.sub(r'\d{1,3}(,\d{3})+', '#', s)  # figures may change between data refreshes; words may not
    s = re.sub(r'\$?\d+(\.\d+)?%?', '#', s)
    return re.sub(r'[^a-z#]+', ' ', s).strip()[:80]
# the address the site is served from, raw or percent-encoded inside another link (the Spanish link passes the page's own
# address to the translator): base and head are served on different ports, so it is not part of a destination
LOCAL = re.compile(r'https?(?::|%3a)(?://|%2f%2f)(?:127\.0\.0\.1|localhost|cohoanalytics\.com)(?:(?::|%3a)\d+)?', re.I)
def dest(route, d):
    if not d: return ''
    d = LOCAL.sub(lambda m: SITE.rstrip('/') if '//' in m.group(0) else 'SITE', d)
    if d.startswith(('mailto:', 'tel:', 'javascript:', '(data)')): return d.split('?')[0]
    base = SITE + route.split('#')[0]
    u = urljoin(base, d) if not d.startswith('#') else base + d
    if '#' in u and not u.split('#', 1)[1].startswith('/'): u = u.split('#')[0]  # #v=... saved inputs or an in-page anchor: state, not a destination
    if u.startswith('https://members.cohoanalytics.com/'): u = u.split('?')[0].split('#')[0]  # member links carry the current inputs, which change as the page loads
    own = re.findall(r'(?<!\d)\d{7}(?!\d)|(?<!\d)\d{5}(?!\d)', route)
    for g in own: u = re.sub(r'(?<!\d)' + g + r'(?!\d)', 'GEO', u)  # only the view's own place is blanked; a link to another town keeps its id
    u = u.replace('https://cohoanalytics.com/', SITE).replace('index.html', '').rstrip('/')
    return u
def load_json(p):
    with open(p) as f: return json.load(f)
def sig(route, it):
    k = it['kind']; n = nm(it.get('name'))
    if k == 'image' and re.fullmatch(r'img # (png|jpg|jpeg|webp)', n): return None  # map tiles named only by number load as the map pans
    vis = 'shown' if it.get('shown', True) else 'hidden'  # a control hidden with CSS but left in the page is not kept
    if k == 'link': return (k, n or nm(it.get('aria')) or 'ctx:' + nm(it.get('ctx')), dest(route, it.get('dest')), vis)
    # a download link keeps its file: a repointed PDF or CSV fails; download buttons have no address and match by name
    if k == 'download' and it.get('dest'): return (k, n or nm(it.get('aria')) or 'ctx:' + nm(it.get('ctx')), dest(route, it.get('dest')), vis)
    if k in ('button', 'download', 'expander'): return (k, n or nm(it.get('aria')) or 'ctx:' + nm(it.get('ctx')), vis)
    if k == 'field': return (k, n or 'ctx:' + nm(it.get('ctx')), it.get('type', ''), vis)
    # a map's pop-up is opened on its first marker or shape, and which layer draws first changes between loads,
    # so a pop-up counts by its presence, not by the feature it happened to show
    # (an emptied pop-up still fails: it must keep some words)
    if k == 'popup': return (k, 'filled' if re.search(r'[a-z]{2}', n) else 'empty', vis)
    if k in ('heading', 'fold', 'message'): return (k, n, vis)
    if k in ('option', 'colhead'): return (k, nm(it.get('of')), n, vis)
    if k == 'table': return (k, n, nm(it.get('cols')), vis)
    return (k, n, vis)
def bag(route, view):
    return collections.Counter(x for x in (sig(route, it) for it in view['items']) if x)
def load_allow(path):
    A = set()
    if not path: return A
    with open(path) as f: lines = f.read().splitlines()
    for line in lines:
        # A comment starts with '#' and has no tab; Home's views ('#/?town=...') start with '#' too, so a line with tabs is an entry.
        if not line or (line.startswith('#') and '\t' not in line): continue
        A.add(tuple(line.split('\t')))  # view-key \t kind \t name  (any destination)
    return A
def size_losses(bv, cv):
    """A table that keeps its name but loses rows, or a chart or map that keeps its name but loses most of its marks."""
    out = []
    def group(v, kind, f):
        g = collections.defaultdict(list)
        for it in v['items']:
            if it['kind'] in kind: g[(it['kind'], nm(it.get('name')), nm(it.get('cols')))].append(f(it))
        return {k: sorted(x, reverse=True) for k, x in g.items()}
    for kind, f, cut in ((('table',), lambda i: i.get('rows') or 0, 1.0), (('chart', 'map'), lambda i: i.get('marks') or 0, 0.5)):
        gb, gc = group(bv, kind, f), group(cv, kind, f)
        for k, xs in gb.items():
            ys = gc.get(k, [])
            for i, x in enumerate(xs):
                if i < len(ys) and x > 0 and ys[i] < x * cut: out.append(((k[0] + ' shrunk', k[1], f'{x} -> {ys[i]}'), 1))
    return out
def score(B, C, allow=set()):
    losses = collections.OrderedDict(); views_lost = []; checked = 0
    for key, v in B.items():
        route = key.split('|')[0]
        if key not in C or not C[key].get('items'):
            if v.get('items'): views_lost.append(key)
            continue
        checked += 1
        if C[key] is v: continue  # the same view object: nothing to compare
        bb, cc = bag(route, v), bag(route, C[key])
        for s, n in size_losses(v, C[key]): bb[s] = bb.get(s, 0); losses.setdefault(key, []).append((s, n))
        for s, n in bb.items():
            if cc.get(s, 0) < n:
                if (key, s[0], s[1]) in allow or ('*', s[0], s[1]) in allow: continue
                losses.setdefault(key, []).append((s, n - cc.get(s, 0)))
    return checked, views_lost, losses
if __name__ == '__main__':
    a = sys.argv[1:]; opt = lambda k: a[a.index(k) + 1] if k in a else None
    B, C = load_json(a[0]), load_json(a[1]); allow = load_allow(opt('--allow'))
    checked, vl, L = score(B, C, allow)
    n = sum(c for v in L.values() for _, c in v)
    lines = [f'# score5: {len(B)} baseline views, {checked} compared, {len(vl)} views missing, {n} items lost on {len(L)} views', '']
    for k in vl[:200]: lines.append(f'- VIEW MISSING: {k}')
    by = collections.Counter(s[0] for v in L.values() for s, c in v for _ in range(c))
    if by: lines.append('Lost by kind: ' + ', '.join(f'{k} {c}' for k, c in by.most_common()))
    for k, v in list(L.items())[:300]:
        lines.append(f'## {k}')
        for s, c in v[:60]: lines.append(f'- {c} x {s}')
    out = '\n'.join(lines) + '\n'
    if opt('--report'):
        with open(opt('--report'), 'w') as f: f.write(out)
    print(out[:4000])
    sys.exit(1 if (vl or L) else 0)
