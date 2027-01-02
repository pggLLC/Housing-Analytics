#!/usr/bin/env python3
"""score5: strict "nothing lost" gate. Compares a baseline inventory (inv5.js) with a candidate inventory of the
redesigned site, view by view (route | width | state). Every item in the baseline must still be in the candidate,
as the same kind, with the same name, the same destination for links, the same count, at both widths.
A view missing from the candidate fails whole. Words that stay but lose their control (a link or button turned into
text) fail, because the kind is part of the match. Allowed renames or moves go in an allow file that paul approves.
Usage: score5.py base.json cand.json [--allow allow.tsv] [--pr N] [--report out.md] ; exit 1 on any loss.
       score5.py --check-allow allow.tsv [--methods methods.html] [--register retired-methods.json] [--pr N]"""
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
CODES = ('form', 'moved', 'retired')
COLS = ('view', 'kind', 'name', 'code', 'ref', 'pr')
def allow_rows(path):
    """allow.tsv rows as dicts. A comment starts with '#' and has no tab; Home's views ('#/?town=...') start with '#' too,
    so a line with tabs is an entry."""
    rows = []
    if not path: return rows
    with open(path) as f: lines = f.read().splitlines()
    for i, line in enumerate(lines, 1):
        if not line.strip() or (line.startswith('#') and '\t' not in line): continue
        parts = line.split('\t'); rows.append(dict(zip(COLS, parts), _line=i, _n=len(parts)))
    return rows
def pr_set(pr):
    """The PR numbers a run honours: one number, or a comma list (a merge-queue build holds the queued PR
    and the PRs queued ahead of it, each with its own approved lines). None stays None (local runs: every line)."""
    if pr is None: return None
    return {p.strip().lstrip('#') for p in str(pr).split(',') if p.strip().lstrip('#')}
def load_allow(path, pr=None):
    """The (view, kind, name) losses a PR may have, each with its code. A line is honoured only in the PR it names: once
    that PR merges, main itself has the change, so an old line would only hide a later, unapproved loss of the same item.
    pr=None honours every line (local runs)."""
    return {(r['view'], r['kind'], r['name']): r.get('code', '') for r in allow_rows(path)
            if pr is None or str(r.get('pr', '')).strip().lstrip('#') in pr_set(pr)}
# A 'form' line for a link or download excuses a lost item only against a shown one on the head view with the same
# name and destination: the same link in a new form (hidden before, shown now). A form line names no destination or
# visibility, so without this pairing it would also hide a deletion, a repointing or a hiding of a link of that name
# (Codex audit of HA #3662, 2 Jan 2027). 'moved' and 'retired' lines say the item went, and excuse it as before.
PAIRED = ('link', 'download')
def allowed(allow, key, s):
    for k in ((key, s[0], s[1]), ('*', s[0], s[1])):
        if k in allow: return (allow[k] or 'moved') if isinstance(allow, dict) else 'moved'
    return None
def check_allow(path, methods=None, pr=None, register=None):
    """Problems with allow.tsv that fail the gate: every line needs a code (form, moved or retired), a reference and the
    PR it belongs to. A retirement (only for a method replaced by a better one an analysis proved) must cite a row of
    Methods section 16, "Retired and replaced" (an id starting m-retired- in methods.html), and its method must be in
    the retired-methods register; both are checked for the lines of this PR."""
    errs = []; html_ids = None; reg_ids = None
    if methods:
        with open(methods) as f: html_ids = set(re.findall(r'id="(m-retired[^"]*)"', f.read()))
    if register:
        with open(register) as f: reg_ids = {m.get('methods_anchor', '').lstrip('#') for m in json.load(f).get('methods', [])}
    for r in allow_rows(path):
        where = f"allow.tsv line {r['_line']}"
        if r['_n'] != len(COLS): errs.append(f"{where}: needs {len(COLS)} tab-separated columns ({', '.join(COLS)}), has {r['_n']}"); continue
        if r['code'] not in CODES: errs.append(f"{where}: code must be one of {', '.join(CODES)}, not '{r['code']}'"); continue
        if not r['ref'].strip(): errs.append(f"{where}: says nothing about where the item went or why (column ref)")
        if not re.fullmatch(r'#?\d+|legacy', r['pr'].strip()): errs.append(f"{where}: column pr must be the PR number")
        if r['code'] == 'retired':
            a = r['ref'].strip().lstrip('#')
            if not a.startswith('m-retired-'): errs.append(f"{where}: a retirement must cite its Methods row, e.g. #m-retired-presets-2026-12"); continue
            mine = pr is not None and r['pr'].strip().lstrip('#') in pr_set(pr)
            if mine and html_ids is not None and a not in html_ids: errs.append(f"{where}: Methods has no row id=\"{a}\" (section 16, Retired and replaced)")
            if mine and reg_ids is not None and a not in reg_ids: errs.append(f"{where}: {a} is not in the retired-methods register")
    return errs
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
def text_blocks(v):
    """Every text block of a view, as hashes: those outside any fold (ph) and those inside each fold (its body)."""
    c = collections.Counter(v.get('ph') or [])
    for it in v['items']:
        if it['kind'] == 'fold': c.update(it.get('body') or [])
    return c
def lost_fold_kept_as_text(bv, cv, s, short):
    """How many of `short` lost folds (signature s) left their words on the view: each text block the fold held is still
    on the head view (as plain text, or inside another fold when the fold sat inside one) at least as often as on the
    base view. Moving the words keeps the count; dropping them lowers it, so a fold dropped with its words still fails."""
    extra = text_blocks(cv); extra.subtract(text_blocks(bv))
    # Pair the folds that are still there first (same signature, same body), so a fold that stayed cannot excuse a
    # different one that went: only the base folds left unpaired are judged.
    kept = collections.Counter(tuple(it.get('body') or []) for it in cv['items'] if it['kind'] == 'fold' and sig('', it) == s)
    k = 0
    for it in bv['items']:
        if k >= short: break
        if it['kind'] != 'fold' or sig('', it) != s: continue
        body = tuple(it.get('body') or [])
        if kept[body] > 0: kept[body] -= 1; continue
        if body and all(extra[h] >= 0 for h in body): k += 1
    return k
def tagged(base, head):
    """The head's link name is the base's with a short tag (at most two words, 14 letters) before or after it, such as
    "members". Names are cut at 80 letters, so a tag in front pushes the end of a long name off: compare what both keep."""
    short = lambda t: 0 < len(t.strip()) <= 14 and len(t.split()) <= 2
    if head.startswith(base + ' ') and short(head[len(base):]): return True
    if head.endswith(' ' + base) and short(head[:-len(base)]): return True
    # Only when both names were cut at 80 letters: then what follows the tag is exactly the start of the base name.
    if len(base) == 80 and len(head) >= 79:
        for w in (1, 2):
            parts = head.split(' ', w)
            if len(parts) > w and short(' '.join(parts[:w])) and len(parts[w]) >= 60 and base.startswith(parts[w]): return True
    return False
def score(B, C, allow=set(), forms=None):
    """forms, if a list, receives the items that passed as a change of form: a fold whose words now stand as plain text,
    or a link that kept its destination and gained a short tag in its name."""
    losses = collections.OrderedDict(); views_lost = []; checked = 0
    for key, v in B.items():
        route = key.split('|')[0]
        if key not in C or not C[key].get('items'):
            if v.get('items'): views_lost.append(key)
            continue
        checked += 1
        if C[key] is v: continue  # the same view object: nothing to compare
        bb, cc = bag(route, v), bag(route, C[key])
        surplus = collections.Counter({s: n - bb.get(s, 0) for s, n in cc.items() if n > bb.get(s, 0)})
        for s, n in size_losses(v, C[key]):
            bb[s] = bb.get(s, 0)
            # A table, chart or map that shrank can be approved like any other loss (allow.tsv kind 'table shrunk' etc.).
            if allowed(allow, key, s): continue
            losses.setdefault(key, []).append((s, n))
        for s, n in bb.items():
            short = n - cc.get(s, 0)
            if short <= 0: continue
            code = allowed(allow, key, s)
            if code == 'form' and s[0] in PAIRED:
                for t in list(surplus):
                    if short <= 0: break
                    if t[:-1] == s[:-1] and t[-1] == 'shown' and surplus[t] > 0:  # same kind, name (and address, where it has one)
                        k = min(short, surplus[t]); surplus[t] -= k; short -= k
                        if forms is not None: forms.append((key, s, k, 'approved form: same link, now shown'))
                if short <= 0: continue
            elif code: continue
            if s[0] == 'fold':
                k = lost_fold_kept_as_text(v, C[key], s, short)
                if k:
                    short -= k
                    if forms is not None: forms.append((key, s, k, 'fold shown as plain text'))
            if s[0] == 'link' and short > 0:
                for t in list(surplus):
                    if short <= 0: break
                    if t[0] == 'link' and t[2] == s[2] and t[3] == s[3] and surplus[t] > 0 and tagged(s[1], t[1]):
                        k = min(short, surplus[t]); surplus[t] -= k; short -= k
                        if forms is not None: forms.append((key, s, k, 'link tagged: ' + t[1]))
            if short > 0: losses.setdefault(key, []).append((s, short))
    return checked, views_lost, losses
def report(B, checked, vl, L, forms):
    n = sum(c for v in L.values() for _, c in v)
    lines = [f'# score5: {len(B)} baseline views, {checked} compared, {len(vl)} views missing, {n} items lost on {len(L)} views', '']
    for k in vl[:200]: lines.append(f'- VIEW MISSING: {k}')
    by = collections.Counter(s[0] for v in L.values() for s, c in v for _ in range(c))
    if by: lines.append('Lost by kind: ' + ', '.join(f'{k} {c}' for k, c in by.most_common()))
    for k, v in list(L.items())[:300]:
        lines.append(f'## {k}')
        for s, c in v[:60]: lines.append(f'- {c} x {s}')
        # the line to paste once the item is sorted (code form, moved or retired; ref = where it went, or its Methods row; pr = this PR)
        for s, c in v[:60]: lines.append(f'    allow: {k}\t{s[0]}\t{s[1]}\t<form|moved|retired>\t<where it went, or #m-retired-...>\t<PR>')
    if forms:
        lines += ['', f'# Passed as a change of form ({sum(f[2] for f in forms)} items, nothing to approve)']
        for k, s, c, why in forms[:300]: lines.append(f'- {k}: {c} x {s[0]} "{s[1]}" ({why})')
    return '\n'.join(lines) + '\n'
if __name__ == '__main__':
    a = sys.argv[1:]; opt = lambda k: a[a.index(k) + 1] if k in a else None
    if '--check-allow' in a:  # score.py --check-allow allow.tsv [--methods methods.html] [--register f.json] [--pr N]
        errs = check_allow(opt('--check-allow'), opt('--methods'), opt('--pr'), opt('--register'))
        for e in errs: print('::error::' + e)
        print(f'allow.tsv: {len(errs)} problems'); sys.exit(1 if errs else 0)
    B, C = load_json(a[0]), load_json(a[1]); allow = load_allow(opt('--allow'), opt('--pr')); forms = []
    checked, vl, L = score(B, C, allow, forms)
    out = report(B, checked, vl, L, forms)
    if opt('--report'):
        with open(opt('--report'), 'w') as f: f.write(out)
    print(out[:4000])
    sys.exit(1 if (vl or L) else 0)
