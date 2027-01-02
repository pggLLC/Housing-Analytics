#!/usr/bin/env python3
"""Drop tests for score5: the baseline scored against itself must pass, and each deliberate drop must fail.
Mirrors the audit thread's 19 drops (gate-drop-test.py) plus 3 more. Usage: drop5.py base.json"""
import json, copy, sys, collections, re, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from score import score, nm, check_allow
with open(sys.argv[1]) as f: B = json.load(f)
if not B or not any(v.get('items') for v in B.values()): sys.exit('drop tests: the inventory is empty')
def keys(pfx): return [k for k in B if k.startswith(pfx)]
def views(route, widths=(390, 1280)): return [k for k in B if k.split('|')[0] == route and int(k.split('|')[1]) in widths and len(k.split('|')) == 2]
# a view key is route|width or route|width|state
def shallow(keys):  # copy only the views a test changes
    C = dict(B)
    for k in keys: C[k] = copy.deepcopy(B[k])
    return C
def mutate(route, pred, how='del', widths=(390, 1280), nth=0):
    C = shallow(views(route, widths)); hit = None
    for k in views(route, widths):
        its = C[k]['items']; idx = [i for i, x in enumerate(its) if pred(x)]
        if len(idx) <= nth: continue
        i = idx[nth]; hit = hit or dict(its[i])
        if how == 'del': del its[i]
        elif how == 'text': del its[i]  # words stay on the page as plain text: the inventory has no control any more
        elif how == 'dest': its[i]['dest'] = 'deal-hub.html#/somewhere-else'
        elif how == 'hide': its[i]['shown'] = False
        elif how == 'town': its[i]['dest'] = re.sub(r'0867280', '0808400', its[i]['dest'])
        elif how == 'sample-town': its[i]['dest'] = re.sub(r'0842330', '08015', its[i]['dest'])
        elif how == 'at': its[i]['dest'] = re.sub(r'at=[^&#]*', 'at=sec-other', its[i]['dest'])
        elif how == 'rows': its[i]['rows'] = max(0, (its[i].get('rows') or 0) // 2)
        elif how == 'empty': its[i]['marks'] = 0
        elif how == 'blank': its[i]['name'] = ''
        elif how == 'tag': its[i]['name'] = its[i]['name'] + ' (members)'
        elif how == 'tag-dest': its[i]['name'] = its[i]['name'] + ' (members)'; its[i]['dest'] = 'deal-hub.html#/somewhere-else'
        elif how == 'long-rename': its[i]['name'] = 'see also the three more words here ' + its[i]['name']  # in front, so a name cut at 80 letters changes too
        elif how in ('fold-text', 'fold-gone'):  # the fold goes; with fold-text its words stay on the page as plain text
            body = its[i].get('body') or []; del its[i]
            if how == 'fold-text': C[k]['ph'] = list(C[k].get('ph') or []) + body
        elif how == 'table':
            t = its[i]; cap = nm(t.get('name')); del its[i]
            C[k]['items'] = [x for x in its if not (x['kind'] in ('colhead', 'caption') and (nm(x.get('of')) == cap or nm(x.get('name')) == cap))]
    return C, hit
def run(name, C, hit, expect_fail=True):
    checked, vl, L = score(B, C); failed = bool(vl or L)
    ok = failed == expect_fail
    print(f"{'PASS' if ok else 'FAIL'}  {name:40} {('['+hit['kind']+'] '+hit.get('name','')[:40]) if hit else ''} -> {'caught' if failed else 'not caught'}")
    return ok
FU = 'deal-calculator.html?geoid=0867280'; MK = 'deal-hub.html#/market?g=0867280'; HM = '#/?town=0867280'
PL = next((r for r in ['places-hub.html#/place/0867280'] if views(r)), MK)
res = []
res.append(run('T0 baseline against itself', dict(B), None, expect_fail=False))
T = [
 ('T1 link removed', PL, lambda x: x['kind'] == 'link' and len(x['name']) > 8 and not x['chrome'], 'del', (390, 1280), 0),
 ('T2 heading removed', PL, lambda x: x['kind'] == 'heading' and len(x['name']) > 8, 'del', (390, 1280), 3),
 ('T3 field removed', MK, lambda x: x['kind'] == 'field' and len(x['name']) > 6, 'del', (390, 1280), 0),
 ('T4 download removed', PL, lambda x: x['kind'] == 'download', 'del', (390, 1280), 0),
 ('T5 button removed', MK, lambda x: x['kind'] == 'button' and 'pick on the map' in x['name'].lower(), 'del', (390, 1280), 0),
 ('T6 source link removed', PL, lambda x: x['kind'] == 'link' and x.get('dest', '').startswith('http') and 'cohoanalytics' not in x['dest'], 'del', (390, 1280), 0),
 ('T7 fold removed', PL, lambda x: x['kind'] == 'fold' and len(x['name']) > 8, 'del', (390, 1280), 0),
 ('T8 table removed', MK, lambda x: x['kind'] == 'table', 'table', (390, 1280), 0),
 ('T9 chart removed', MK, lambda x: x['kind'] in ('chart', 'map'), 'del', (390, 1280), 0),
 ('T10 link turned into plain words', PL, lambda x: x['kind'] == 'link' and len(x['name']) > 15 and not x['chrome'], 'text', (390, 1280), 1),
 ('T11 download turned into plain words', FU, lambda x: x['kind'] == 'download', 'text', (390, 1280), 0),
 ('T12 button turned into plain words', MK, lambda x: x['kind'] == 'button' and len(x['name']) > 6, 'text', (390, 1280), 0),
 ('T13 field turned into plain words', FU, lambda x: x['kind'] == 'field' and len(x['name']) > 10, 'text', (390, 1280), 0),
 ('T14 link pointed somewhere else', PL, lambda x: x['kind'] == 'link' and len(x['name']) > 15 and not x['chrome'], 'dest', (390, 1280), 0),
 ('T15 one of two same-name downloads', FU, None, 'del', (390, 1280), 0),
 ('T16 unnamed icon or sort button', FU, lambda x: x['kind'] == 'button' and not x['name'], 'del', (390, 1280), 0),
 ('T17 removed on desktop only', MK, lambda x: x['kind'] == 'download', 'del', (1280,), 0),
 ('T18 removed on phone only', MK, lambda x: x['kind'] == 'download', 'del', (390,), 0),
 ('T19 calculator Copy link removed', FU, lambda x: 'copy link' in x['name'].lower(), 'del', (390, 1280), 0),
 ('T21 drop-down choice removed', FU, lambda x: x['kind'] == 'option', 'del', (390, 1280), 5),
 ('T22 column heading removed', MK, lambda x: x['kind'] == 'colhead', 'del', (390, 1280), 0),
 ('T27 link hidden with CSS, left in page', PL, lambda x: x['kind'] == 'link' and x.get('shown') and len(x['name']) > 15 and not x['chrome'], 'hide', (390, 1280), 0),
 ('T28 button hidden with CSS, left in page', MK, lambda x: x['kind'] == 'button' and x.get('shown') and len(x['name']) > 6, 'hide', (390, 1280), 0),
 ('T29 Salida link repointed to another town', None, lambda x: x['kind'] == 'link' and '0867280' in x.get('dest', ''), 'town', (390, 1280), 0),
 ('T30 section jump changed', None, lambda x: x['kind'] == 'link' and 'at=' in x.get('dest', ''), 'at', (390, 1280), 0),
 ('T31 table rows cut in half', MK, lambda x: x['kind'] == 'table' and (x.get('rows') or 0) >= 4, 'rows', (390, 1280), 0),
 ('T32 chart kept by name but emptied', None, lambda x: x['kind'] == 'chart' and (x.get('marks') or 0) > 10, 'empty', (390, 1280), 0),
 ('T33 Show all button removed', None, lambda x: x['kind'] == 'expander', 'del', (390, 1280), 0),
 ('T34 table hidden with CSS, rows kept', MK, lambda x: x['kind'] == 'table' and x.get('shown'), 'hide', (390, 1280), 0),
 ('T35 chart hidden with CSS, marks kept', None, lambda x: x['kind'] == 'chart' and x.get('shown') and (x.get('marks') or 0) > 10, 'hide', (390, 1280), 0),
 ('T36 input field hidden with CSS', FU, lambda x: x['kind'] == 'field' and x.get('shown'), 'hide', (390, 1280), 0),
 ('T23 group label removed', FU, lambda x: x['kind'] == 'group', 'del', (390, 1280), 0),
 ('T24 map pop-up item removed', MK, lambda x: x['kind'] == 'popup', 'del', (390, 1280), 0),
 ('T37 map pop-up kept but emptied', MK, lambda x: x['kind'] == 'popup', 'blank', (390, 1280), 0),
 ('T38 download pointed at another file', MK, lambda x: x['kind'] == 'download' and x.get('dest'), 'dest', (390, 1280), 0),
 ('T39 link to Lake City repointed to Chaffee County', None, lambda x: x['kind'] == 'link' and '0842330' in x.get('dest', ''), 'sample-town', (390, 1280), 0),
 ('T25 message removed', FU, lambda x: x['kind'] == 'message', 'del', (390, 1280), 0),
]
for name, route, pred, how, widths, nth in T:
    if route is None and pred is not None:
        route = next((k.split('|')[0] for k in B if k.count('|') == 1 and any(pred(x) for x in B[k]['items'])), None)
        if route is None: print('SKIP ', name, '(no target)'); continue
    if pred is None:  # a download name that appears twice or more
        c = collections.Counter(x['name'] for k in views(route) for x in B[k]['items'] if x['kind'] == 'download')
        dup = next((n for n, v in c.items() if v >= 4), None)
        pred = (lambda d: (lambda x: x['kind'] == 'download' and x['name'] == d))(dup); nth = 1
    C, hit = mutate(route, pred, how, widths, nth)
    if not hit and name.startswith('T16'):  # no unnamed button on this route: plant one in both, then drop it from the copy
        for k in views(route): B[k]['items'].append({'kind':'button','name':'','aria':'','ctx':'Sort by Homes','chrome':False})
        C, hit = mutate(route, pred, how, widths, nth)
    if not hit: print('SKIP ', name, '(no target in this inventory)'); continue
    res.append(run(name, C, hit))
# Changes of form the score passes by itself (27 Dec rule), and their near misses that must still fail.
def plant_body(route):  # inventories crawled before 27 Dec have no fold text: give one fold a body in the base
    for k in views(route):
        f = next((x for x in B[k]['items'] if x['kind'] == 'fold' and len(x['name']) > 3), None)
        if f is not None and not f.get('body'): f['body'] = ['5eed0001', '5eed0002']
isfold = lambda x: x['kind'] == 'fold' and len(x['name']) > 3 and x.get('body')
islink = lambda x: x['kind'] == 'link' and len(x['name']) > 15 and not x['chrome'] and x.get('shown', True)
FT = [('T40 fold shown as plain text (passes)', 'fold-text', isfold, False),
      ('T41 fold dropped with its words', 'fold-gone', isfold, True),
      ('T42 link given a short tag, same address (passes)', 'tag', islink, False),
      ('T43 link given a tag and repointed', 'tag-dest', islink, True),
      ('T44 link renamed beyond a short tag', 'long-rename', islink, True)]
plant_body(PL)
for name, how, pred, fail in FT:
    C, hit = mutate(PL, pred, how)
    if not hit: print('SKIP ', name, '(no target in this inventory)'); continue
    if how == 'long-rename' and not any(score(B, C)[2]) and all(nm(x.get('name')) == nm(hit.get('name')) for k in views(PL) for x in C[k]['items'] if x.get('dest') == hit.get('dest') and x['kind'] == 'link'):
        print('FAIL ', name, '(the rename did not change the name the score compares)'); res.append(False); continue
    res.append(run(name, C, hit, expect_fail=fail))
# allow.tsv rules: a line needs a code, a reference and its PR; a retirement must cite a Methods section 16 row
import tempfile
def allow_case(name, line, expect_errors, register=('m-retired-kept-2026-12',)):
    d = tempfile.mkdtemp(); a, m, r = (os.path.join(d, x) for x in ('allow.tsv', 'methods.html', 'register.json'))
    with open(a, 'w') as f: f.write(line + '\n')
    with open(m, 'w') as f: f.write('<section id="m-retired"><p id="m-retired-kept-2026-12">x</p><p id="m-retired-unlisted-2026-12">y</p></section>')
    with open(r, 'w') as f: json.dump({'methods': [{'methods_anchor': '#' + x} for x in register]}, f)
    errs = check_allow(a, m, pr='77', register=r); ok = bool(errs) == expect_errors
    print(f"{'PASS' if ok else 'FAIL'}  {name:40} -> {errs[0] if errs else 'accepted'}"); res.append(ok)
allow_case('T45 allow line with no code', '*\tlink\tsome link', True)
allow_case('T46 allow line with an unknown code', '*\tlink\tsome link\tcleanup\ttidier\t77', True)
allow_case('T47 retirement not in Methods', '*\tlink\tsome link\tretired\t#m-retired-missing-2026-12\t77', True)
allow_case('T48 retirement that cites no Methods row', '*\tlink\tsome link\tretired\tbacktest\t77', True)
allow_case('T49 retirement with its Methods row', '*\tlink\tsome link\tretired\t#m-retired-kept-2026-12\t77', False)
allow_case('T51 retirement in Methods, not in the register', '*\tlink\tsome link\tretired\t#m-retired-unlisted-2026-12\t77', True)
allow_case('T52 retired line of an older PR', '*\tlink\tsome link\tretired\t#m-retired-gone-2026-11\t12', False)
allow_case('T50 move with where it went', '*\tlink\tsome link\tmoved\tnow on the step page\t77', False)
# A 'form' line for a link (Codex audit of HA #3662, 2 Jan 2027): it passes the same link now shown, but a line names
# no destination or visibility, so it must not also pass a deletion, a repointing or a hiding of a link of that name.
def form_case(name, how, code, expect_loss, kind='link'):
    k = next((k for k in B if B[k].get('items') and any(islink(x) for x in B[k]['items'])), None)
    if k is None: print('SKIP ', name, '(no target in this inventory)'); return
    i = next(i for i, x in enumerate(B[k]['items']) if islink(x))
    B2 = dict(B); B2[k] = copy.deepcopy(B[k]); C = dict(B); C[k] = copy.deepcopy(B[k]); its = C[k]['items']
    if kind == 'download':  # a download button with no address: it matches by name and visibility only
        for X in (B2[k]['items'][i], its[i]): X['kind'] = 'download'; X.pop('dest', None)
    L = B2[k]['items'][i]
    if how == 'shown': B2[k]['items'][i]['shown'] = False  # base: hidden; head: the same link shown
    elif how == 'del': del its[i]
    elif how == 'dest': its[i]['dest'] = 'about.html'
    elif how == 'hide': its[i]['shown'] = False
    allow = {(k, kind, nm(L.get('name'))): code}
    lost = sum(c for v in score(B2, C, allow)[2].values() for _, c in v)
    ok = (lost > 0) == expect_loss
    print(f"{'PASS' if ok else 'FAIL'}  {name:40} -> {lost} lost"); res.append(ok)
form_case('T53 form line: hidden link now shown (passes)', 'shown', 'form', False)
form_case('T54 form line does not hide a deleted link', 'del', 'form', True)
form_case('T55 form line does not hide a repointed link', 'dest', 'form', True)
form_case('T56 form line does not hide a hidden link', 'hide', 'form', True)
form_case('T57 moved line still passes a link that went', 'del', 'moved', False)
form_case('T58 form line: download, no address, now shown', 'shown', 'form', False, 'download')
form_case('T59 form line does not hide a hidden download', 'hide', 'form', True, 'download')
form_case('T60 form line does not hide a deleted download', 'del', 'form', True, 'download')
def state_drop(route, state):
    ks = [k for k in B if k.startswith(route + '|') and k.endswith('|' + state)]; C = shallow(ks)
    if not ks: return None, None
    base_names = {(x['kind'], x.get('name')) for k in views(route) for x in B[k]['items']}
    for k in ks:
        its = C[k]['items']; i = next((i for i, x in enumerate(its) if (x['kind'], x.get('name')) not in base_names and x.get('name')), None)
        if i is None: return None, None
        hit = dict(its[i]); del its[i]
    return C, hit
for st in ('full-open-recalc', 'pick-map', 'for-sale', 'full-open-for-sale', 'unknown-address'):
    for r in (FU, MK, 'deal-hub.html#/deal-calculator?g=0867280'):
        C, hit = state_drop(r, st)
        if hit: res.append(run(f'T26 item seen only in state {st} removed', C, hit)); break
vk = views(MK) or [k for k in B if B[k]['items']][:1]
if vk:
    C = dict(B); k = vk[0]; del C[k]
    res.append(run('T20 whole view missing', C, {'kind': 'view', 'name': k}))
print(f'\n{sum(res)} of {len(res)} drop tests behave as expected')
sys.exit(0 if all(res) else 1)
