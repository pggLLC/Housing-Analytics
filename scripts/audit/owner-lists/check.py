#!/usr/bin/env python3
"""Check every agency-owned list on the site against the owner's own copy.

Reads data/audit/owner-lists.json. For each list, it reads the owner's copy
(HUD and OEDIT map layers, the CDFI Fund spreadsheet, DOLA's sheets through
the site's own builders, or a saved browser read for pages that block the
cloud) and compares it with the site file. Each list comes out as one of:

  match        the owner's copy and the site agree, read today
  mismatch     they differ; the report names each difference
  unconfirmed  the owner's copy could not be read (blocked, dead link, no
               snapshot, stale snapshot). Never counted as a match.
  manual       no machine-readable owner copy; reported every week

It also lists the open "confirm this" rows in data/audit/open-confirms.json
that are older than 7 days.

Usage (from the repository root):
  python3 scripts/audit/owner-lists/check.py [--snapshots DIR] [--only id,id]
      [--offline] [--today YYYY-MM-DD] [--json OUT] [--md OUT] [--issue]

--snapshots  folder of saved browser reads, one <id>.json per list. A snapshot
             also stands in for a cloud read (used by the tests).
--offline    read nothing from the network; rebuild lists are unconfirmed.
--issue      on any mismatch, open (or comment on) one GitHub issue labelled
             owner-list-mismatch, through `gh api`.
Exit code is 0 whatever the result; the report says what to do. The one
exception: when a rebuild list would run and data/ or scripts/ has
uncommitted changes, it stops first with the freshness guard's exit 3
(the builders overwrite files and the check then restores them).

Added 30 Dec 2026 (paul: "build the owner-list check"). Runs in the weekly
stale-content sweep, step 5.
"""
import argparse
import csv
import datetime as dt
import io
import json
import os
import re
import subprocess
import sys
import urllib.parse
import urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', '..'))
sys.path.insert(0, os.path.join(ROOT, 'scripts', 'lib'))
from freshness_guard import refuse_if_dirty  # noqa: E402
REGISTRY = os.path.join(ROOT, 'data', 'audit', 'owner-lists.json')
CONFIRMS = os.path.join(ROOT, 'data', 'audit', 'open-confirms.json')
SNAPSHOT_MAX_DAYS = 8
CONFIRM_DAYS = 7
UA = 'coho-owner-list-check'
LABEL = 'owner-list-mismatch'
REPO = 'pggLLC/Housing-Analytics'


class Unreadable(Exception):
    """The owner's copy could not be read."""


def load(path):
    with open(path, encoding='utf-8') as f:
        return json.load(f)


def norm_county(name):
    """A county name the way DOLA and CHFA both write it: "Lake County" and "Lake" are one county."""
    s = re.sub(r'\s+', ' ', str(name).strip().lower())
    return re.sub(r' county$', '', s)


JURIS = (('city and county of ', 'city and county'), ('town of ', 'town'), ('city of ', 'city'),
         ('county of ', 'county'))


def norm_jurisdiction(name):
    """A jurisdiction with its type kept: "City of Ouray" and "Ouray County" stay two places
    (Codex on HA #3592). Only spelling differences fold together."""
    s = re.sub(r'\s+', ' ', str(name).strip().lower())
    tail = ''
    m = re.search(r' (\([^)]*\))$', s)
    if m:
        tail, s = ' ' + m.group(1), s[:m.start()]
    for prefix, kind in JURIS:
        if s.startswith(prefix):
            return '%s [%s]%s' % (s[len(prefix):], kind, tail)
    if s.endswith(' county'):
        return '%s [county]%s' % (s[:-len(' county')], tail)
    return s + tail


# ---- site side -------------------------------------------------------------

def site_path(spec):
    """The site file. When the file name comes from a builder setting ({VAR} in the
    name, with "from_builder"), read that setting from the builder itself, so the
    check compares the very copy the builder reads, not just the newest one."""
    name = spec['file']
    if spec.get('from_builder'):
        with open(os.path.join(ROOT, spec['from_builder']), encoding='utf-8') as f:
            src = f.read()
        for var in re.findall(r'\{([A-Z_]+)\}', name):
            m = re.search(r'^%s\s*=\s*[\'"]([^\'"]+)[\'"]' % var, src, re.M)
            if not m:
                raise ValueError('%s no longer sets %s' % (spec['from_builder'], var))
            name = name.replace('{%s}' % var, m.group(1))
    path = os.path.join(ROOT, name)
    return path if os.path.exists(path) else None


def csv_members(text, copy):
    """Rows below the header row whose first cell is copy['header'], as 'a | b' over copy['fields']."""
    lines = list(csv.reader(io.StringIO(text)))
    try:
        at = next(i for i, r in enumerate(lines) if r and r[0].strip() == copy['header'])
    except StopIteration:
        raise Unreadable('no header row starting %r' % copy['header'])
    head = [h.strip() for h in lines[at]]
    try:
        cols = [head.index(f) for f in copy['fields']]
    except ValueError as e:
        raise Unreadable('column missing (%s); headers now %s' % (e, head))
    return {' | '.join(re.sub(r'\s+', ' ', r[c]).strip() for c in cols)
            for r in lines[at + 1:] if r and r[0].strip()}


def site_values(spec, row=None):
    """The site's set (members/count) or mapping (statuses) for one site file."""
    path = site_path(spec)
    ex = spec.get('extract', '')
    if ex == 'csv_rows':
        with open(path, encoding='utf-8') as f:
            try:
                return csv_members(f.read(), row['owner_copy'])
            except Unreadable as e:
                raise ValueError('%s: %s' % (spec['file'], e))
    data = load(path)
    if ex == 'chfa_rural_resort_counties':
        return {norm_county(c.get('county_name') or c.get('name')) for c in data['counties'] if c.get('rural_resort')}
    if ex == 'classification_counties':
        return {norm_county(c['name']) for c in data['counties']}
    if ex == 'prop123_petition_statuses':
        return {norm_jurisdiction(p['jurisdiction']): str(p.get('status', '')).lower().replace(' ', '_')
                for p in data['rural_resort_petitions']['petitions']}
    if ex == 'oz_tracts':
        return {str(t['geoid']) for t in data['tracts']}
    if ex.startswith('feature_field:'):
        # One field, or several joined with commas: "DDA_CODE,ZCTA5" compares the pair.
        fields = ex.split(':', 1)[1].split(',')
        return {' | '.join(str(f['properties'][k]) for k in fields) for f in data['features']}
    if ex.startswith('len:'):
        return len(data[ex.split(':', 1)[1]])
    raise ValueError('unknown extract ' + ex)


# ---- owner side ------------------------------------------------------------

def fetch(url, timeout=60):
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except Exception as e:  # noqa: BLE001 - every failure means "could not read"
        raise Unreadable('%s: %s' % (url, e))


def arcgis_query(layer, params):
    q = dict(params, f='json')
    url = layer.rstrip('/') + '/query?' + urllib.parse.urlencode(q)
    try:
        out = json.loads(fetch(url))
    except ValueError as e:
        raise Unreadable('%s did not answer with JSON (%s)' % (layer, e))
    if not isinstance(out, dict):
        raise Unreadable('%s answered with %s, not an object' % (layer, type(out).__name__))
    if 'error' in out:
        raise Unreadable('%s: %s' % (layer, out['error'].get('message', out['error'])))
    return out


def arcgis_members(copy):
    fields = copy['field'].split(',')
    seen, offset = set(), 0
    while True:
        out = arcgis_query(copy['arcgis'], {'where': copy['where'], 'outFields': ','.join(fields),
                                            'returnGeometry': 'false', 'resultOffset': offset,
                                            'resultRecordCount': 1000, 'orderByFields': 'OBJECTID'})
        feats = out.get('features', [])
        try:
            seen.update(' | '.join(str(f['attributes'][k]) for k in fields) for f in feats)
        except (KeyError, TypeError) as e:
            raise Unreadable('%s: field missing from the answer (%s)' % (copy['arcgis'], e))
        if not out.get('exceededTransferLimit') or not feats:
            return seen
        offset += len(feats)


def arcgis_count(copy):
    out = arcgis_query(copy['arcgis'], {'where': copy.get('where', '1=1'), 'returnCountOnly': 'true'})
    if 'count' not in out:
        raise Unreadable('%s gave no count' % copy['arcgis'])
    return int(out['count'])


def xlsx_members(copy):
    try:
        import openpyxl  # noqa: PLC0415 - only this kind needs it
    except ImportError:
        raise Unreadable('openpyxl is not installed (pip install openpyxl)')
    try:
        wb = openpyxl.load_workbook(io.BytesIO(fetch(copy['xlsx'], timeout=120)), read_only=True)
        rows = wb.worksheets[0].iter_rows(values_only=True)
        head = [str(h).strip() if h is not None else '' for h in next(rows)]
    except Unreadable:
        raise
    except Exception as e:  # noqa: BLE001 - a bad workbook means "could not read"
        raise Unreadable('%s is not a readable workbook (%s)' % (copy['xlsx'], e))
    try:
        fcol = head.index(copy['filter']['column'])
        vcol = head.index(copy['field'])
    except ValueError as e:
        raise Unreadable('%s: column missing (%s); headers now %s' % (copy['xlsx'], e, head))
    want = copy['filter']['equals'].strip().lower()
    return {str(r[vcol]).strip() for r in rows
            if r and r[fcol] is not None and str(r[fcol]).strip().lower() == want}


def snapshot(row, snapdir, today):
    if not snapdir:
        return None
    path = os.path.join(snapdir, row['id'] + '.json')
    if not os.path.exists(path):
        return None
    try:
        snap = load(path)
        read_at = dt.date.fromisoformat(snap['read_at'][:10])
    except (ValueError, KeyError, TypeError) as e:
        raise Unreadable('snapshot %s is unreadable (%s)' % (os.path.basename(path), e))
    age = (today - read_at).days
    if age > SNAPSHOT_MAX_DAYS:
        raise Unreadable('snapshot read %s is %d days old (more than %d)' % (snap['read_at'], age, SNAPSHOT_MAX_DAYS))
    return snap


def owner_values(row, snapdir, today, offline):
    """(values, read_at, quote) from the owner's copy, or raise Unreadable."""
    snap = snapshot(row, snapdir, today)
    kind = row['compare']
    if snap is not None:
        if kind == 'statuses':
            vals = {norm_jurisdiction(k): str(v).lower().replace(' ', '_') for k, v in snap['statuses'].items()}
        elif kind == 'count':
            vals = int(snap['count'])
        else:
            vals = {NAME_LISTS[row['id']](m) if row['id'] in NAME_LISTS else str(m) for m in snap['members']}
        return vals, snap['read_at'][:10], snap.get('quote', '')
    copy = row.get('owner_copy', {})
    if copy.get('read_via') == 'browser':
        raise Unreadable('needs a browser read saved as %s.json (the owner blocks the cloud)' % row['id'])
    if offline:
        raise Unreadable('offline run')
    if kind == 'count':
        return arcgis_count(copy), today.isoformat(), ''
    if 'arcgis' in copy:
        return arcgis_members(copy), today.isoformat(), ''
    if 'xlsx' in copy:
        return xlsx_members(copy), today.isoformat(), ''
    if 'csv' in copy:
        try:
            text = fetch(copy['csv']).decode('utf-8-sig')
        except UnicodeDecodeError as e:
            raise Unreadable('%s is not text (%s)' % (copy['csv'], e))
        return csv_members(text, copy), today.isoformat(), ''
    raise Unreadable('no reader for this owner copy')


NAME_LISTS = {'rural-resort-counties': norm_county}


# ---- rebuild ---------------------------------------------------------------

def strip_keys(obj, ignore):
    if isinstance(obj, dict):
        return {k: strip_keys(v, ignore) for k, v in obj.items() if k not in ignore}
    if isinstance(obj, list):
        return [strip_keys(v, ignore) for v in obj]
    return obj


def diff_paths(a, b, path='', out=None, limit=25):
    out = [] if out is None else out
    if len(out) >= limit:
        return out
    if isinstance(a, dict) and isinstance(b, dict):
        for k in sorted(set(a) | set(b)):
            if k not in a:
                out.append('%s/%s added' % (path, k))
            elif k not in b:
                out.append('%s/%s removed' % (path, k))
            else:
                diff_paths(a[k], b[k], '%s/%s' % (path, k), out, limit)
    elif isinstance(a, list) and isinstance(b, list):
        if len(a) != len(b):
            out.append('%s: %d items on the site, %d from the owner' % (path or '/', len(a), len(b)))
        for i, (x, y) in enumerate(zip(a, b)):
            label = x.get('name') or x.get('jurisdiction') or x.get('id') if isinstance(x, dict) else None
            diff_paths(x, y, '%s[%s]' % (path, label or i), out, limit)
    elif a != b:
        out.append('%s: site %r, owner %r' % (path, a, b))
    return out


def git_dirty():
    r = subprocess.run(['git', 'status', '--porcelain', '--untracked-files=all'], cwd=ROOT,
                       capture_output=True, text=True)
    return {line[3:] for line in r.stdout.splitlines() if line.strip()}


def put_back(dirty_before):
    """Undo everything the builder wrote: tracked files back to HEAD, new files removed.
    Only files that were clean before the run are touched."""
    for f in sorted(git_dirty() - dirty_before):
        tracked = subprocess.run(['git', 'ls-files', '--error-unmatch', f], cwd=ROOT,
                                 capture_output=True).returncode == 0
        if tracked:
            subprocess.run(['git', 'checkout', '--', f], cwd=ROOT, check=True)
        elif os.path.isfile(os.path.join(ROOT, f)):
            os.remove(os.path.join(ROOT, f))


def rebuild(row, offline):
    spec = row['rebuild']
    if offline:
        raise Unreadable('offline run')
    dirty_before = git_dirty()
    dirty_data = sorted(f for f in dirty_before if f.startswith(('data/', 'scripts/')) and not f.startswith('data/audit/'))
    if dirty_data:
        # A builder writes side files too, and would overwrite uncommitted edits in them.
        raise Unreadable('not run: uncommitted changes in %s; run on a clean checkout of main'
                         % ', '.join(dirty_data[:5]) + (' and %d more' % (len(dirty_data) - 5) if len(dirty_data) > 5 else ''))
    path = os.path.join(ROOT, spec['file'])
    with open(path, 'rb') as f:
        before = f.read()
    try:
        r = subprocess.run(spec['cmd'], cwd=ROOT, capture_output=True, text=True, timeout=600)
        if r.returncode != 0:
            tail = (r.stderr or r.stdout).strip().splitlines()
            raise Unreadable('builder failed: ' + (tail[-1] if tail else 'exit %d' % r.returncode))
        with open(path, 'rb') as f:
            after = f.read()
    finally:
        with open(path, 'wb') as f:
            f.write(before)
        put_back(dirty_before | {os.path.relpath(path, ROOT)})  # dirty_before has nothing under data/ or scripts/
    ignore = set(spec.get('ignore_keys', []))
    a = strip_keys(json.loads(before), ignore)
    b = strip_keys(json.loads(after), ignore)
    return diff_paths(a, b, limit=10**6)


# ---- one list --------------------------------------------------------------

def check_row(row, snapdir, today, offline):
    try:
        return _check_row(row, snapdir, today, offline)
    except Exception as e:  # noqa: BLE001 - one broken list must not stop the others
        return {'id': row['id'], 'title': row['title'], 'owner': row['owner'],
                'owner_page': row.get('owner_page', ''), 'differences': [],
                'status': 'unconfirmed', 'detail': 'check failed: %s: %s' % (type(e).__name__, e)}


def _check_row(row, snapdir, today, offline):
    res = {'id': row['id'], 'title': row['title'], 'owner': row['owner'],
           'owner_page': row.get('owner_page', ''), 'differences': []}
    kind = row['compare']
    if kind == 'manual':
        res.update(status='manual', detail=row.get('manual_reason', ''))
        return res
    try:
        if kind == 'rebuild':
            diffs = rebuild(row, offline)
            res['read_at'] = today.isoformat()
            res['differences'] = diffs[:25] + (['... and %d more' % (len(diffs) - 25)] if len(diffs) > 25 else [])
            res['status'] = 'mismatch' if diffs else 'match'
            res['detail'] = ("The builder changed %d place(s) in %s." % (len(diffs), row['rebuild']['file'])
                             if diffs else 'The builder made no change.')
            return res
        owner, read_at, quote = owner_values(row, snapdir, today, offline)
        res['read_at'], res['quote'] = read_at, quote
    except Unreadable as e:
        res.update(status='unconfirmed', detail=str(e))
        return res
    for spec in row.get('site', []):
        if not site_path(spec):
            if spec.get('optional'):
                continue
            res['differences'].append('%s is missing' % spec['file'])
            continue
        site = site_values(spec, row)
        f = os.path.relpath(site_path(spec), ROOT)
        if kind == 'count':
            if site != owner:
                res['differences'].append('%s: site %d, owner %d' % (f, site, owner))
        elif kind == 'statuses':
            for k in sorted(set(owner) | set(site)):
                if k not in site:
                    res['differences'].append('%s: %s is %s on the owner\'s list, missing on the site' % (f, k, owner[k]))
                elif k not in owner:
                    res['differences'].append('%s: %s is on the site (%s), not on the owner\'s list' % (f, k, site[k]))
                elif site[k] != owner[k]:
                    res['differences'].append('%s: %s is %s on the site, %s on the owner\'s list' % (f, k, site[k], owner[k]))
        else:
            miss, extra = sorted(owner - site), sorted(site - owner)
            if miss:
                res['differences'].append('%s: missing %d on the owner\'s list: %s' % (f, len(miss), ', '.join(miss[:20])))
            if extra:
                res['differences'].append('%s: %d not on the owner\'s list: %s' % (f, len(extra), ', '.join(extra[:20])))
    res['status'] = 'mismatch' if res['differences'] else 'match'
    if kind == 'count':
        res['detail'] = 'Owner count %d.' % owner
    elif kind == 'members':
        res['detail'] = '%d on the owner\'s list.' % len(owner)
    else:
        res['detail'] = '%d on the owner\'s list.' % len(owner)
    return res


def open_confirms(today):
    if not os.path.exists(CONFIRMS):
        return []
    out = []
    for r in load(CONFIRMS).get('rows', []):
        if r.get('status') != 'open':
            continue
        age = (today - dt.date.fromisoformat(r['opened'])).days
        if age > CONFIRM_DAYS:
            out.append(dict(r, age_days=age))
    return out


# ---- report ----------------------------------------------------------------

def markdown(results, confirms, today):
    n = {s: sum(1 for r in results if r['status'] == s) for s in ('match', 'mismatch', 'unconfirmed', 'manual')}
    lines = ['# Owner-list check, %s' % today.isoformat(), '',
             '%d match, %d mismatch, %d unconfirmed, %d manual. Unconfirmed is never a match.' % (
                 n['match'], n['mismatch'], n['unconfirmed'], n['manual']), '']
    for status, head in (('mismatch', 'Mismatches'), ('unconfirmed', 'Could not confirm'),
                         ('manual', 'No machine-readable owner copy'), ('match', 'Matches')):
        rows = [r for r in results if r['status'] == status]
        if not rows:
            continue
        lines += ['## ' + head, '']
        for r in rows:
            where = (' ([owner](%s))' % r['owner_page']) if r.get('owner_page') else ''
            when = (', read %s' % r['read_at']) if r.get('read_at') else ''
            lines.append('- **%s** (%s%s)%s: %s' % (r['title'], r['owner'], when, where, r.get('detail', '')))
            if r.get('quote'):
                lines.append('  - Owner: "%s"' % r['quote'])
            for d in r['differences']:
                lines.append('  - ' + d)
        lines.append('')
    if confirms:
        lines += ['## Open "confirm this" notes older than %d days' % CONFIRM_DAYS, '']
        for c in confirms:
            lines.append('- %s (%d days, %s): %s' % (c['id'], c['age_days'], c.get('thread', ''), c['what']))
        lines.append('')
    return '\n'.join(lines)


def gh(*args, body=None):
    cmd = ['gh', 'api'] + list(args)
    r = subprocess.run(cmd, input=body, capture_output=True, text=True)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.strip())
    return json.loads(r.stdout) if r.stdout.strip() else None


def file_issue(md):
    footer = '\n\n---\n_Generated by [Claude Code](https://claude.ai/code)_'
    found = gh('-X', 'GET', 'repos/%s/issues' % REPO, '-f', 'labels=' + LABEL, '-f', 'state=open', '-f', 'per_page=5')
    if found:
        gh('repos/%s/issues/%d/comments' % (REPO, found[0]['number']), '--input', '-',
           body=json.dumps({'body': md + footer}))
        return found[0]['number']
    out = gh('repos/%s/issues' % REPO, '--input', '-',
             body=json.dumps({'title': 'Owner-list check: the site differs from an agency\'s own list',
                              'body': md + footer, 'labels': [LABEL]}))
    return out['number']


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__.split('\n')[0])
    ap.add_argument('--snapshots')
    ap.add_argument('--only')
    ap.add_argument('--offline', action='store_true')
    ap.add_argument('--today')
    ap.add_argument('--json')
    ap.add_argument('--md')
    ap.add_argument('--issue', action='store_true')
    a = ap.parse_args(argv)
    today = dt.date.fromisoformat(a.today) if a.today else dt.date.today()
    reg = load(REGISTRY)
    only = set(a.only.split(',')) if a.only else None
    rows = [r for r in reg['lists'] if not only or r['id'] in only]
    if not a.offline and any(r['compare'] == 'rebuild' for r in rows):
        # Same guard as the other restore-after-rebuild checks (scripts/lib/freshness_guard.py).
        refuse_if_dirty(['data', 'scripts'], checker='scripts/audit/owner-lists/check.py')
    results = [check_row(r, a.snapshots, today, a.offline) for r in rows]
    confirms = open_confirms(today)
    md = markdown(results, confirms, today)
    if a.json:
        with open(a.json, 'w', encoding='utf-8') as f:
            json.dump({'date': today.isoformat(), 'results': results, 'open_confirms': confirms}, f, indent=1)
    if a.md:
        with open(a.md, 'w', encoding='utf-8') as f:
            f.write(md + '\n')
    print(md)
    if a.issue and any(r['status'] == 'mismatch' for r in results):
        print('Filed in issue #%d' % file_issue(md))
    return 0


if __name__ == '__main__':
    sys.exit(main())
