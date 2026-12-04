#!/usr/bin/env python3
"""Housing bills at the Colorado Capitol: data/policy/capitol-housing-bills.json.

Reads the General Assembly's own bill search (subject "Housing") and each bill's
page on leg.colorado.gov. Nothing is written in COHO's words except the
``money`` flag, which marks a bill whose official summary names a state housing
fund or Proposition 123, a General Fund transfer or a dollar amount in millions, so a reader can find the bills
that move housing money. Every other field is copied from the bill page:
number, short title, the "Concerning ..." line, the first sentence of the
legislature's summary, status, the latest history line, prime sponsors and
the latest fiscal note.

Usage:
  python3 scripts/policy/fetch_capitol_bills.py --session "2026 Regular Session"
  python3 scripts/policy/fetch_capitol_bills.py --session "2027 Regular Session" --session "2026 Regular Session"

A session the site does not list yet (for example 2027 before bills are
filed) is kept with an empty list and ``listed: false``; the file never
invents a bill. The previous file's ``first_seen`` and ``changes`` are kept, so
a status change is recorded with the date it was first read (member alerts
read ``changes``).
"""
import argparse
import datetime as dt
import html as htmllib
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from html.parser import HTMLParser

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
OUT = os.path.join(ROOT, 'data', 'policy', 'capitol-housing-bills.json')
# Bills the legislature files under another subject that COHO follows anyway, each with its reason.
EXTRA = os.path.join(ROOT, 'data', 'policy', 'capitol-bills-extra.json')
BASE = 'https://leg.colorado.gov'
HOUSING_SUBJECT = '17'  # the bill search's "Housing" subject id (bill_subjects[]=17)
UA = 'Mozilla/5.0 (compatible; COHO-Analytics-bill-reader)'
MONEY_RE = re.compile(
    r'affordable housing (financing |support )?(cash )?fund|proposition 123|housing development grant fund|'
    r'transfers? [^.]{0,80}?(from|to) the (state )?general fund|general fund (to|into)|'
    r'\$[0-9][0-9,.]* (million|billion)', re.I)
BILL_HREF = re.compile(r'href="/bills/([a-zA-Z]{2}\d{2}[a-zA-Z]?-\d+)"')


def get(url, tries=3):
    last = None
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            with urllib.request.urlopen(req, timeout=45) as r:
                return r.read().decode('utf-8', 'replace')
        except Exception as e:  # network errors retry with backoff
            last = e
            time.sleep(2 * (i + 1))
    raise RuntimeError('could not read %s: %s' % (url, last))


class _Text(HTMLParser):
    """Plain text of an HTML fragment, skipping script and style (any case)."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.parts, self.skip = [], 0

    def handle_starttag(self, tag, attrs):
        if tag in ('script', 'style'):
            self.skip += 1
        self.parts.append(' ')

    def handle_endtag(self, tag):
        if tag in ('script', 'style') and self.skip:
            self.skip -= 1
        self.parts.append(' ')

    def handle_data(self, data):
        if not self.skip:
            self.parts.append(data)


def text(fragment):
    p = _Text()
    p.feed(fragment)
    p.close()
    return re.sub(r'\s+', ' ', ''.join(p.parts)).strip()


def session_listed(session):
    page = get(BASE + '/bills/bill-search')
    return ('value="%s"' % session) in page


def list_bills(session, max_pages=20):
    found = []
    for page in range(1, max_pages + 1):
        q = urllib.parse.urlencode([('bill_subjects[]', HOUSING_SUBJECT), ('sessions[]', session), ('page', page)])
        html = get(BASE + '/bills/bill-search?' + q)
        ids = [m.lower() for m in BILL_HREF.findall(html)]
        new = [i for i in dict.fromkeys(ids) if i not in found]
        if not new:
            break
        found.extend(new)
        time.sleep(1)
    return found


def first_sentence(s):
    m = re.match(r'(.+?[.;])(\s|$)', s)
    return (m.group(1) if m else s)[:600]


def parse_bill(bill_id, html):
    title_m = re.search(r'<meta property="og:title" content="([^"]+)"', html)
    og = htmllib.unescape(title_m.group(1)) if title_m else ''
    number = bill_id.upper()
    short = re.sub(r'\s*\|\s*Colorado General Assembly\s*$', '', og)
    short = short[len(number):].strip() if short.upper().startswith(number) else short
    concerning = None
    cm = re.search(r"<p class='bill-long-title[^']*'>(.*?)</p>", html, flags=re.S)
    if cm:
        concerning = text(cm.group(1)) or None
    summary = None
    sm = re.search(r"<div class='bill-summary-content'>(.*?)</div>", html, flags=re.S)
    if sm:
        summary = first_sentence(text(sm.group(1)))
    status = None
    st = re.search(r"<h2 class='mb-0'>Status</h2>\s*<div class='[^']*'>\s*<p>([^<]+)</p>", html)
    if st:
        status = st.group(1).strip()
    sponsors = [text(s) for s in re.findall(r"<p class='prime-sponsor-name'>(.*?)</p>", html, flags=re.S)]
    fiscal = None
    fm = re.search(r'data-url="(/bill_files/\d+/download)"[^>]*>\s*<i[^>]*></i>\s*<div[^>]*>\s*Recent Fiscal Note', html)
    if fm:
        fiscal = BASE + fm.group(1)
    bill_pdf = None
    bm = re.search(r'data-url="(/bill_files/\d+/download)"[^>]*>\s*<i[^>]*></i>\s*<div[^>]*>\s*Recent Bill', html)
    if bm:
        bill_pdf = BASE + bm.group(1)
    last = None
    hist = re.search(r'id=bill-histories.*?<tbody[^>]*>(.*?)</tbody>', html, flags=re.S)
    if hist:
        row = re.search(r'<tr[^>]*>(.*?)</tr>', hist.group(1), flags=re.S)
        if row:
            cells = [text(c) for c in re.findall(r'<td[^>]*>(.*?)</td>', row.group(1), flags=re.S)]
            if len(cells) >= 3:
                mdy = re.match(r'(\d\d)/(\d\d)/(\d{4})', cells[0])
                last = {
                    'date': '%s-%s-%s' % (mdy.group(3), mdy.group(1), mdy.group(2)) if mdy else cells[0],
                    'where': cells[1], 'action': cells[2]}
    money_text = ' '.join(x for x in (concerning, text(sm.group(1)) if sm else '') if x)
    return {
        'id': number,
        'url': BASE + '/bills/' + bill_id,
        'short_title': short or None,
        'concerning': concerning,
        'summary_first_sentence': summary,
        'status': status,
        'last_action': last,
        'prime_sponsors': sponsors,
        'fiscal_note_url': fiscal,
        'bill_pdf_url': bill_pdf,
        'money': bool(MONEY_RE.search(money_text)),
    }


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument('--session', action='append', required=True)
    ap.add_argument('--out', default=OUT)
    ap.add_argument('--today', default=dt.date.today().isoformat())
    a = ap.parse_args(argv)
    prev = {}
    if os.path.exists(a.out):
        with open(a.out) as f:
            prev = json.load(f)
    prev_sessions = {s['session']: s for s in prev.get('sessions', [])}
    sessions = []
    for name in a.session:
        old = {b['id']: b for b in prev_sessions.get(name, {}).get('bills', [])}
        listed = session_listed(name)
        bills = []
        extra = {}
        if os.path.exists(EXTRA):
            with open(EXTRA) as f:
                extra = {e['id'].lower(): e['reason'] for e in json.load(f).get(name, [])}
        if listed:
            ids = list_bills(name)
            ids += [i for i in extra if i not in ids]
            for bid in ids:
                b = parse_bill(bid, get(BASE + '/bills/' + bid))
                o = old.get(b['id'])
                b['added_by_coho'] = extra.get(bid)
                b['first_seen'] = (o or {}).get('first_seen', a.today)
                changes = list((o or {}).get('changes', []))
                if o and (o.get('status'), (o.get('last_action') or {}).get('action')) != (b['status'], (b['last_action'] or {}).get('action')):
                    changes.append({'read': a.today, 'status': b['status'], 'last_action': b['last_action']})
                b['changes'] = changes[-20:]
                bills.append(b)
                time.sleep(1)
        bills.sort(key=lambda b: (b['id'][:2], int(re.sub(r'\D', '', b['id'].split('-')[1]) or 0)))
        sessions.append({
            'session': name,
            'listed': listed,
            'read': a.today,
            'search_url': BASE + '/bills/bill-search?' + urllib.parse.urlencode([('bill_subjects[]', HOUSING_SUBJECT), ('sessions[]', name)]),
            'bills': bills,
        })
    for name, s in prev_sessions.items():
        if name not in a.session:
            sessions.append(s)
    out = {
        'meta': {
            'title': 'Housing bills at the Colorado Capitol',
            'source': 'Colorado General Assembly bill search, subject "Housing", and each bill page on leg.colorado.gov',
            'generator': 'scripts/policy/fetch_capitol_bills.py',
            'read': a.today,
            'method': 'Every field except money is copied from the bill page. money marks a bill whose own "Concerning" line or summary names a state housing fund or Proposition 123, a transfer to or from the General Fund, or a dollar amount in millions. The legislature tags subjects itself; a housing bill it files under another subject is not listed.',
        },
        'sessions': sessions,
    }
    with open(a.out, 'w') as f:
        json.dump(out, f, indent=1, ensure_ascii=False)
        f.write('\n')
    for s in sessions:
        print('%s: listed=%s bills=%d money=%d' % (s['session'], s['listed'], len(s['bills']), sum(1 for b in s['bills'] if b['money'])))
    return 0


if __name__ == '__main__':
    sys.exit(main())
