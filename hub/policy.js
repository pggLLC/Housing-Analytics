// Policy and research: Housing news (#/news), Who holds housing posts (#/housing-posts) and Legislation
// (#/legislation) from the live site's data files, and the menu's hub (#/guides). The live news page also
// carries events and the policy watch; here (paul 31 Oct) news keeps only the articles, events and law dates
// go to Deadlines and events (#/calendar), laws and the allocation plan to Legislation, and the housing posts
// to their own page. The LLM-written briefs on the live page are not carried over. Every row keeps its own
// source and date.
(function (global) {
  'use strict';

  var Shell = global.LabShell, T = global.LabTpl, UI = global.LabUI;
  var esc = Shell.esc, num = UI.num;
  var LIVE = 'https://cohoanalytics.com/';
  var NEWS = { briefs: 'data/policy_briefs.json' };
  var POSTS = { watch: 'data/policy/policy-watch.json' };
  var LAW = { law: 'data/policy/tax-credit-legislation.json', watch: 'data/policy/policy-watch.json', bills: 'data/policy/capitol-housing-bills.json', ledger: 'data/policy/prop123-money-ledger.json', awardsOedit: 'data/policy/funding-awards/ledger.json', awardsDola: 'data/policy/funding-awards/dola-awards.json' };
  var SCOPE = { lihtc: 'Housing tax credits', nmtc: 'New Markets', oz: 'Opportunity Zones', homebuyer: 'Homes and energy', 'itc-ptc': 'Clean-energy credits', cra: 'Bank CRA rules' };
  var STATUS = { enacted: 'Enacted', proposed: 'Proposed', 'phased-out': 'Phased out', 'rule-pending': 'Rule pending' };

  function safe(u) { return /^https?:\/\//i.test(String(u || '')) ? String(u) : ''; }
  function wait(title, s, menu) {
    return T.head({ kind: 'data', crumbs: T.trail(menu || 'policy', title), title: title }) + (s.error ? '<p class="callout">' + esc(s.error) + '</p>' : '<p role="status" class="note">Loading…</p>');
  }

  // Policy watch entries under one heading per section; labels names the sections to show, in order.
  function watchList(w, labels) {
    return Object.keys(labels).map(function (k) {
      var items = w.entries.filter(function (e) { return e.section === k; });
      if (!items.length) return '';
      return '<h3>' + esc(labels[k]) + '</h3><ul class="pw-list">' + items.map(function (e) {
        var u = e.source && safe(e.source.url);
        return '<li><p><strong>' + esc(e.title) + '</strong></p><p>' + esc(e.detail) + '</p><p class="note">' + esc(e.date || '') + (u ? ' · <a href="' + esc(u) + '">' + esc(e.source.label) + '</a>' : '') +
          (e.verification ? ' · ' + esc(e.verification.level === 'primary' ? 'Checked against the primary source' : 'From a named outlet') + ' ' + esc(e.verification.checked || '') : '') + '</p></li>';
      }).join('') + '</ul>';
    }).join('');
  }

  // The ROAD to Housing Act's path to law, as the live Legislation page lists it (checked 11 October 2026).
  var ROAD_TIMELINE = [
    ['February 9, 2026', 'House passed the original measure.'],
    ['March 12, 2026', 'Senate passed an amended version under the 21st Century ROAD to Housing Act short title.'],
    ['May 20, 2026', 'House agreed to the Senate amendment with a further amendment.'],
    ['June 22, 2026', 'Senate concurred in the House amendment with an amendment, 85–5.'],
    ['June 23, 2026', 'House agreed to the Senate’s version, 358–32: final passage.'],
    ['July 11, 2026', 'H.R. 6644 became law without the President’s signature (Public Law 119-101).']
  ];

  // The live Legislation page's ROAD Act write-up: its enacted provisions, the tax credit read-through and what it
  // means in Colorado (QA 11-09). In the lab, read from site/guides/legislation-road.json, which
  // scripts/build-guide-pages.js copies from the pinned page word for word; inside the public site, from the page.
  var ROAD_KEEP = ['verified-enacted-housing-provisions', 'tax-credit-market-read-through', 'what-it-means-in-colorado'];
  var road = null;
  function roadSections() {
    if (!road) {
      road = {};
      var X = global.LabGuideExtract, done = function (g) { road.g = g; Shell.render(); }, fail = function () { road.error = true; Shell.render(); };
      // Inside the public site the page reads the Legislation page itself, cut the same way the lab's copy is
      // (site/guide-extract.js), so it never shows a frozen copy (format review F3).
      if (global.LAB_PORT && X && global.DOMParser) {
        fetch((global.LAB_VENDOR || '') + 'housing-legislation-2026.html').then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (html) {
          var doc = new global.DOMParser().parseFromString(html, 'text/html'), main = doc.querySelector('main');
          if (!main || !main.querySelector('h2')) throw new Error('no article');
          done({ sections: X.byH2(main, doc, { routes: X.ROUTES, live: LIVE, keepPaths: false }).sections });
        }).catch(fail);
      } else {
        fetch('guides/legislation-road.json').then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }).then(done, fail);
      }
    }
    if (road.error) return '<p class="note">The ROAD Act write-up did not load; it is on <a href="' + LIVE + 'housing-legislation-2026.html?classic=1#road-act">the full Legislation page</a>.</p>';
    if (!road.g) return '';
    return '<section id="lg-road" class="guide-body">' + road.g.sections.filter(function (x) { return ROAD_KEEP.indexOf(x.id) > -1; }).map(function (x) {
      return '<h2 id="lg-' + esc(x.id) + '">' + esc(x.id === 'verified-enacted-housing-provisions' ? 'ROAD to Housing Act: what it enacted' : x.title) + '</h2>' + x.html;
    }).join('') + '<p class="note">From <a href="' + LIVE + 'housing-legislation-2026.html?classic=1#road-act">the full Legislation page</a>.</p></section>';
  }

  // What a story says: its AI line (labelled) or, failing that, the outlet's own words in quotes.
  // paul, 17 Nov: "AI-written, labelled"; 18 Nov: every story, "so people would know what is in the link".
  function storySaid(it) {
    var sm = it.summary || {};
    var via = sm.basis === 'same story' && sm.via ? ' <span class="news-via">(from ' + (safe(sm.via_link) ? '<a href="' + esc(safe(sm.via_link)) + '">' + esc(sm.via) + '</a>' : esc(sm.via)) + ', same story)</span>' : '';
    if (it.ai) return '<p class="news-quote"><span class="news-ai" title="Written by AI from this story\u2019s own summary">AI</span> ' + esc(it.ai) + via + '</p>';
    if (sm.text) return '<p class="news-quote">\u201c' + esc(sm.text) + '\u201d' + via + '</p>';
    // paul, 18 Nov: a blank row reads as broken; say why there is no line
    if (sm.basis === 'unavailable') return '<p class="news-quote news-none">No summary yet: the outlet\u2019s site did not answer this time. The next update tries again.</p>';
    return sm.basis === 'not found' ? '<p class="news-quote news-none">No summary: the news script could not read this story on the outlet\u2019s site.</p>' : '';
  }
  function storyLink(it) { return (it.summary && safe(it.summary.link)) || safe(it.link); }
  var SAID_NOTE = 'Lines marked AI are written by AI (gpt-4o-mini) from only the story\u2019s headline and its own description; check the source before relying on them. Lines in quotes are the outlet\u2019s own words. When a story\u2019s own site cannot be read, the line may come from another outlet that ran the same story, and names it.';
  function natRow(x) {
    var u = storyLink(x);
    return '<li><p>' + (u ? '<a href="' + esc(u) + '">' + esc(x.title) + '</a>' : esc(x.title)) + '</p>' + storySaid(x) + '<p class="note">' + esc(x.source || 'Unknown publisher') + (x.date ? ' · ' + esc(x.date) : '') +
      (Array.isArray(x.also) && x.also.length ? ' · Also ' + esc(x.also.map(function (y) { return y.source; }).join(', ')) : '') + '</p></li>';
  }
  // The live page's "This week" sourcing line: the last seven days' stories by outlet check.
  function weekLine(st) {
    var newest = st.reduce(function (m, x) { return x.date > m ? x.date : m; }, ''), n = { checked: 0, unverified: 0, weak: 0 };
    if (!newest) return '';
    var since = new Date(Date.parse(newest) - 6 * 864e5).toISOString().slice(0, 10);
    st.forEach(function (x) { if (x.date >= since) n[x.sourcing === 'weak' || x.sourcing === 'unverified' ? x.sourcing : 'checked'] += 1; });
    return '<p class="note" id="nw-week">Week to ' + esc(newest) + ': ' + num(n.checked) + ' from checked outlets · ' + num(n.unverified) + ' unverified · ' + num(n.weak) + ' weak sourcing.</p>';
  }
  // One-tap buttons above the headlines (the full Housing News page's own two rows): the programs a story is
  // tagged with in the news file, and its outlet check. Each is a link, so a pick rides in the address (np, nc).
  var NEWS_PROGRAMS = [['LIHTC', 'Tax credits (LIHTC)'], ['CHFA', 'CHFA'], ['Prop 123', 'Prop 123'], ['Division of Housing', 'Division of Housing (DOLA)'], ['HUD', 'HUD'], ['Section 8', 'Section 8']];
  var NEWS_CHECKS = [['checked', 'Checked'], ['unverified', 'Unverified outlet'], ['weak', 'Weak sourcing']];
  // Stories from before the outlet check carry no `sourcing` and count as checked, as on the live page.
  // A story that names a Colorado place carries one line of that place's own numbers (the live page's local
  // line): read from the place's Housing Needs Assessment digest, each figure graded by
  // RecommendationContract.evidence() as the live page grades it. A figure the contract calls insufficient, or one
  // borrowed from another geography level, is left out; a rent-burden rate held back for too few renters says so.
  var NEWS_LEVEL = { place: 'place', cdp: 'cdp', county: 'county' };
  var newsDigests = {};
  function newsDigest(geoid) {
    if (!newsDigests[geoid]) {
      var e = newsDigests[geoid] = { doc: undefined };
      // The hosted preview packs the per-place HNA files into bundles (LAB_HNA_LOAD), as hna.js reads them.
      e.wait = (global.LAB_HNA_LOAD ? global.LAB_HNA_LOAD(geoid).then(function (r) { return r[0] || null; })
        : fetch((global.LAB_VENDOR || '') + 'data/hna/jurisdiction-metrics-digest/' + encodeURIComponent(geoid) + '.json').then(function (r) { return r.ok ? r.json() : null; }))
        .catch(function () { return null; })
        .then(function (doc) { e.doc = doc; return doc; });
    }
    return newsDigests[geoid];
  }
  function newsGraded(doc, key, label, type) {
    var contract = global.RecommendationContract;
    if (!contract || typeof contract.evidence !== 'function') return { usable: false };
    var item = contract.evidence(doc && doc.metrics, key, label, { requestedLevel: NEWS_LEVEL[type] || null });
    var usable = item.state !== 'insufficient' && !item.borrowedFrom && typeof item.value === 'number' && isFinite(item.value);
    return { usable: usable, value: item.value, asOf: item.asOf, withheld: item.value !== null && !usable };
  }
  function newsLocalLine(doc, place) {
    var parts = [], vintages = [], notes = [];
    var burden = newsGraded(doc, 'pct_cost_burdened', 'Rent-burdened renter share', place.type);
    if (burden.usable && burden.value > 0) { parts.push(burden.value.toFixed(0) + '% of renter households rent-burdened'); vintages.push(burden.asOf); }
    else if (burden.withheld) notes.push('rent-burden rate withheld: too few renter households for a reliable rate');
    var rent = newsGraded(doc, 'gross_rent_median', 'Median gross rent', place.type);
    if (rent.usable && rent.value > 0) { parts.push('median gross rent $' + Math.round(rent.value).toLocaleString('en-US')); vintages.push(rent.asOf); }
    var gap = newsGraded(doc, 'housing_gap_units', 'Units short at 30% AMI', place.type);
    if (gap.usable && gap.value > 0) { parts.push(Math.round(gap.value).toLocaleString('en-US') + ' units short for households at or below 30% AMI'); vintages.push(gap.asOf); }
    var name = (doc && doc.geography && doc.geography.name) || place.name;
    var link = '<a href="#/place/' + esc(encodeURIComponent(place.geoid)) + '">' + esc(name) + ' housing needs</a>';
    if (!parts.length && !notes.length) return link;
    var vintage = vintages.filter(function (v, i) { return v && vintages.indexOf(v) === i; }).join('; ');
    return '<span class="news-local-name">' + esc(name) + ':</span> ' + esc(parts.concat(notes).join(' · ')) +
      (vintage ? ' <span class="news-local-src">(' + esc(vintage) + ')</span>' : '') + ' · ' + link;
  }
  // The line's spot: filled at once when the digest is in hand, otherwise when its row comes into view.
  // brief: a later story about a place already described above gets only its link (paul, 29 Nov: no repeats on a page).
  function newsLocal(x, brief) {
    var p = x.places && x.places[0];
    if (!p || !p.geoid) return '';
    if (brief) return '<p class="news-local"><a href="#/place/' + esc(encodeURIComponent(p.geoid)) + '">' + esc(p.name || 'This place') + ' housing needs</a></p>';
    var e = newsDigests[p.geoid], done = e && e.doc !== undefined;
    return '<p class="news-local" data-geoid="' + esc(p.geoid) + '" data-name="' + esc(p.name || '') + '" data-type="' + esc(p.type || '') + '"' +
      (done ? ' data-filled="' + (e.doc ? 'yes' : 'no-data') + '">' + newsLocalLine(e.doc, p) : '>') + '</p>';
  }
  // Only the lines a reader can see load, as the live page loads only the cards it shows: the top stories and
  // the table's first rows, then more as "Show all", a sort or a filter brings rows into view.
  function fillNewsLocal() {
    document.querySelectorAll('.news-local[data-geoid]:not([data-filled])').forEach(function (el) {
      if (!el.parentNode.getClientRects().length) return; // the empty line itself is hidden, so ask of its row
      el.setAttribute('data-filled', 'pending');
      var place = { geoid: el.getAttribute('data-geoid'), name: el.getAttribute('data-name'), type: el.getAttribute('data-type') };
      newsDigest(place.geoid).wait.then(function (doc) {
        el.innerHTML = newsLocalLine(doc, place);
        el.setAttribute('data-filled', doc ? 'yes' : 'no-data');
      });
    });
  }
  var newsFillSoon = function () { setTimeout(fillNewsLocal, 0); };
  document.addEventListener('click', function (ev) { if (ev.target.closest && ev.target.closest('#nw-latest [data-unclip], #nw-latest th button')) newsFillSoon(); }, true); // capture: "Show all" removes its button first
  document.addEventListener('input', function (ev) { if (ev.target.closest && ev.target.closest('#nw-latest')) newsFillSoon(); });

  // "Today in Colorado housing" (paul, 2026-11-17): the news script writes it
  // from the stories and the agencies' own pages, with no AI writing
  // (scripts/news/agency_releases.py in Housing-Analytics). Agency releases
  // come first, since no outlet may have covered them yet.
  function newsToday(t) {
    if (!t || !t.date) return '';
    var day = new Date(t.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    var hm = /T(\d{2}):(\d{2})/.exec(t.as_of || '');
    var clock = hm ? ((+hm[1] % 12) || 12) + ':' + hm[2] + (+hm[1] < 12 ? ' am' : ' pm') : '';
    var link = function (title, href) { var h = safe(href); return h ? '<a href="' + esc(h) + '">' + esc(title) + '</a>' : esc(title); };
    // paul, 2026-11-17: say what each story says, not just link it. The quote is the story's own summary
    // (the outlet's description of its article, or the release's own words), found by the news script.
    var said = storySaid, href = storyLink;
    var rows = (t.agency || []).map(function (a) {
      return '<li><span class="news-today-tag">' + esc(a.agency) + '</span> ' + link(a.title, href(a)) + ' <span class="news-date">' + (a.date_basis === 'first_seen' ? 'first seen ' : 'posted ') + esc(a.date) + '</span>' + said(a) + '</li>';
    }).concat((t.top || []).map(function (x) {
      return '<li>' + link(x.title, href(x)) + ' <span class="news-date">' + esc(x.source) + (x.outlets > 1 ? ' and ' + num(x.outlets - 1) + ' more outlet' + (x.outlets > 2 ? 's' : '') : '') + '</span>' + said(x) + '</li>';
    }));
    var n = (t.counts && t.counts.stories) || 0;
    var lead = n ? num(n) + ' new Colorado housing ' + (n === 1 ? 'story' : 'stories') + ' since yesterday' + ((t.agency || []).length ? ', and ' + num(t.agency.length) + ' agency release' + (t.agency.length > 1 ? 's' : '') : '') + '.'
      : (t.agency || []).length ? 'No new outlet stories since yesterday; ' + num(t.agency.length) + ' agency release' + (t.agency.length > 1 ? 's' : '') + '.' : esc((t.lines || [])[0] || 'No new Colorado housing stories since yesterday.');
    var places = (t.places || []).length ? '<p class="note">In the news: ' + t.places.map(function (p) { return esc(p.name) + ' (' + num(p.stories) + ')'; }).join(', ') + '.</p>' : '';
    return '<section id="nw-today" class="news-today" aria-labelledby="nw-today-h"><h2 id="nw-today-h">Today in Colorado housing</h2>' +
      '<p class="news-date">As of ' + esc(day) + (clock ? ', ' + esc(clock) + ' Mountain Time' : '') + '</p><p>' + lead + '</p>' + (rows.length ? '<ul>' + rows.join('') + '</ul>' : '') + places +
      '<p class="note">' + esc(t.method || 'Written by the news script, with no AI.') + '</p></section>';
  }
  // A story the news script tied to no Colorado place or region is not called statewide: some are about another state
  // (audit CP-P001, 17 Dec 2026: a Bellingham, Washington story read as Statewide).
  function newsWhere(x) { return x.scope === 'federal' ? 'Federal' : 'No place named'; }
  function newsCheck(x) { return x.sourcing === 'unverified' || x.sourcing === 'weak' ? x.sourcing : 'checked'; }
  function news(params) {
    params = params || new URLSearchParams();
    var s = UI.load(NEWS);
    if (!s.data) return wait('Housing news', s);
    // The live page keeps stories scoped 'national' out of the Colorado list and shows them under National trends.
    var all = s.data.briefs.stories, sm = s.data.briefs.stories_meta;
    var st = all.filter(function (x) { return x.scope !== 'national'; });
    var nat = all.filter(function (x) { return x.scope === 'national' && x.title; }).sort(function (a, b) { return a.date < b.date ? 1 : a.date > b.date ? -1 : 0; });
    // Outlet check, as the live page tags it: stories before the check have no `sourcing` and count as checked.
    function check(x) { return x.sourcing === 'unverified' ? 'Unverified outlet' : x.sourcing === 'weak' ? 'Weak sourcing' + (x.sourcing_label ? ': ' + x.sourcing_label : '') : 'Checked'; }
    // The picks: any of the chosen programs (as the live page matches them), and one outlet check.
    var wantP = String(params.get('np') || '').split(',').filter(function (k, i, a) { return a.indexOf(k) === i && NEWS_PROGRAMS.some(function (p) { return p[0] === k; }); });
    var wantC = NEWS_CHECKS.some(function (c) { return c[0] === params.get('nc'); }) ? params.get('nc') : '';
    var inProgram = function (x, list) { var ps = x.programs || []; return !list.length || list.some(function (k) { return ps.indexOf(k) > -1; }); };
    var picked = st.filter(function (x) { return inProgram(x, wantP) && (!wantC || newsCheck(x) === wantC); });
    var narrowed = wantP.length > 0 || !!wantC;
    var to = function (set) {
      var q = new URLSearchParams(params.toString());
      Object.keys(set).forEach(function (k) { if (set[k]) q.set(k, set[k]); else q.delete(k); });
      var t = q.toString();
      return '#/news' + (t ? '?' + t : '');
    };
    // Each button shows how many headlines it would leave, given the other row's pick.
    var chip = function (id, on, href, label, n) {
      return '<li><a id="' + id + '"' + (on ? ' class="is-on" aria-current="true"' : '') + ' href="' + esc(href) + '">' + esc(label) + ' <span class="news-n">' + num(n) + '<span class="visually-hidden"> headlines</span></span></a></li>';
    };
    var programChips = NEWS_PROGRAMS.map(function (p, i) {
      if (!st.some(function (x) { return (x.programs || []).indexOf(p[0]) > -1; })) return '';
      var on = wantP.indexOf(p[0]) > -1;
      return chip('nw-p' + i, on, to({ np: (on ? wantP.filter(function (k) { return k !== p[0]; }) : wantP.concat([p[0]])).join(',') }), p[1],
        st.filter(function (x) { return (!wantC || newsCheck(x) === wantC) && (x.programs || []).indexOf(p[0]) > -1; }).length);
    }).join('');
    var checkChips = NEWS_CHECKS.map(function (c, i) {
      if (c[0] !== 'checked' && !st.some(function (x) { return newsCheck(x) === c[0]; })) return '';
      return chip('nw-c' + i, wantC === c[0], to({ nc: wantC === c[0] ? '' : c[0] }), c[1], st.filter(function (x) { return inProgram(x, wantP) && newsCheck(x) === c[0]; }).length);
    });
    var pickedNames = NEWS_PROGRAMS.filter(function (p) { return wantP.indexOf(p[0]) > -1; }).map(function (p) { return p[1]; }).concat(NEWS_CHECKS.filter(function (c) { return c[0] === wantC; }).map(function (c) { return c[1]; }));
    var pickRows = (programChips ? '<nav class="dm-chips" aria-label="Program"><p class="news-pick-label">Program</p><ul>' + programChips + '</ul></nav>' : '') +
      (checkChips.filter(Boolean).length > 1 ? '<nav class="dm-chips" aria-label="Outlet check"><p class="news-pick-label">Outlet check</p><ul>' + checkChips.join('') + '</ul></nav>' : '');
    var pick = pickRows ? '<section id="nw-pick" class="news-pick" aria-label="Narrow the headlines">' + pickRows +
      (narrowed ? '<p class="chapter-finding" role="status">' + (picked.length ? 'Showing ' + num(picked.length) + ' of ' + num(st.length) + ' headlines' : 'No headlines match') + ': ' + esc(pickedNames.join(', ')) + '. <a id="nw-all" href="' + esc(to({ np: '', nc: '' })) + '">Show all headlines</a></p>' : '') + '</section>' : '';
    var stories = picked.map(function (x) { return { date: x.date, title: x.title, link: storyLink(x), said: storySaid(x), source: x.source, check: check(x), where: (x.places || []).map(function (p) { return p.name; }).concat(x.places && x.places.length ? [] : x.regions || []).join(', ') || newsWhere(x), local: newsLocal(x), brief: newsLocal(x, true), geoid: x.places && x.places[0] && x.places[0].geoid }; });
    var byMonth = UI.tally(st, function (x) { return x.date && x.date.slice(0, 7); }).sort(function (a, b) { return a[0] < b[0] ? -1 : 1; });
    var outlets = UI.tally(st, function (x) { return x.source; }).length;
    // In the top stories, a place's figures show once; a later story about it gets only the link. The table keeps
    // every row's line, since a sort or filter can show any row alone.
    var seenPlace = {};
    var top = stories.slice(0, 8).map(function (r) { var again = !!(r.geoid && seenPlace[r.geoid]); if (r.geoid) seenPlace[r.geoid] = true; return again ? Object.assign({}, r, { local: r.brief }) : r; });
    newsFillSoon();
    return T.head({
      kind: 'data', crumbs: T.trail('policy', 'Housing news'), title: 'Housing news',
      // The first line says what the page answers (first-screen sweep, paul 26 Nov: "the message on every page").
      answer: 'Colorado housing news that affects deals and local plans, with the source linked on every item.',
      meta: '<span class="scope-tag">Colorado</span> Updated ' + esc(sm.generated.slice(0, 10)) + '.'
    }) +
      (narrowed ? '' : newsToday(s.data.briefs.today)) +
      pick +
      (!top.length ? '' : '<section id="nw-top" aria-labelledby="nw-top-h"><h2 id="nw-top-h" class="visually-hidden">Latest stories</h2><ol class="news-top">' + top.map(function (r) {
        return '<li><p class="news-date">' + esc(r.date) + ' · ' + esc(r.source) + (r.check !== 'Checked' ? ' · <span class="news-check">' + esc(r.check) + '</span>' : '') + '</p><p class="news-head">' + (r.link ? '<a href="' + esc(r.link) + '">' + esc(r.title) + '</a>' : esc(r.title)) + '</p>' + r.said +
          '<p class="news-where">' + esc(r.where) + '</p>' + r.local + '</li>';
      }).join('') + '</ol>' + (top.some(function (r) { return r.said; }) ? '<p class="note">' + esc(SAID_NOTE) + '</p>' : '') + '</section>') +
      weekLine(st) +
      '<section id="nw-latest" tabindex="-1"><h2>' + (narrowed ? 'Headlines picked' : 'All headlines') + '</h2>' +
      UI.table('news', 'Colorado housing headlines, newest first' + (narrowed ? ': ' + pickedNames.join(', ') : ''), [
        { key: 'date', label: 'Date' },
        { key: 'title', label: 'Headline', href: function (r) { return r.link; }, more: function (r) { return r.said + r.local; } },
        { key: 'source', label: 'Outlet' },
        { key: 'check', label: 'Outlet check', tip: 'Checked: COHO has reviewed the outlet. Unverified: not checked yet. Weak sourcing: reviewed, with the reason. The same tags are on the older Housing News page.' },
        { key: 'where', label: 'Where', tip: 'Places named in the story, matched to the 546 Colorado geographies; otherwise its region' }
      ], stories, { noun: 'headlines', placeholder: 'Headline, outlet or place' }) + T.source('Each outlet named in its row, as COHO’s news list gathers them', LIVE + 'data/policy_briefs.json', 'updated ' + sm.generated.slice(0, 10)) +
      UI.bars('Colorado headlines by month', (narrowed ? 'Every headline, not only the ones picked above. ' : '') + 'Stories kept after duplicates and other-state news are removed. The first month starts ' + st[st.length - 1].date + ', so it is partial.', byMonth, num) +
      T.source('COHO news list, counted by month', LIVE + 'data/policy_briefs.json', 'updated ' + sm.generated.slice(0, 10)) +
      '<details class="counted"><summary>How this list is made</summary><p class="note">' + num(st.length) + ' Colorado headlines from ' + num(outlets) + ' outlets, newest ' + esc(st[0].date) + ', each dated and linked to the outlet that ran it. ' +
      esc(sm.method.split('. ').filter(function (x) { return !/(data|scripts)\//.test(x); }).join('. ').replace(/\.?$/, '.')) + ' Places are matched to Colorado\u2019s counties, towns and CDPs (Census Gazetteer). Other states are left out. The same list is on <a href="' + LIVE + 'policy-briefs.html?classic=1">the older Housing News page</a>.</p></details></section>' +
      (nat.length ? '<section id="nw-national" aria-labelledby="nw-national-h"><h2 id="nw-national-h">National trends</h2><p class="note">Housing market and homebuilding trends reported by national newspapers and housing research centers. Opinion pieces are left out. They are kept out of the Colorado list above.</p>' +
        '<ul class="pw-list">' + nat.slice(0, 5).map(natRow).join('') + '</ul>' +
        (nat.length > 5 ? '<details class="counted"><summary>' + num(nat.length - 5) + ' more national stories</summary><ul class="pw-list">' + nat.slice(5).map(natRow).join('') + '</ul></details>' : '') + '</section>' : '') +
      '<p class="note">For the week in one read, see the <a href="#/digest">Sunday digest</a>, a short summary of Colorado housing news each Sunday.</p>' +
      '<p class="note">Event dates and law deadlines are on <a href="#/calendar">Deadlines and events</a>. The laws themselves are on <a href="#/legislation">Legislation</a>, and the state\u2019s housing appointments on <a href="#/housing-posts">Who holds housing posts</a>.</p>' +
      T.next('Next', [{ href: '#/calendar', label: 'Deadlines and events \u2192' }, { href: '#/legislation', label: 'Laws COHO tracks', secondary: true }]);
  }

  // The state's housing appointments, grouped by agency, each linked to the official page it was read from.
  var AGENCIES = [
    ['DOLA and its Division of Housing', /Department of Local Affairs/],
    ['Colorado Housing and Finance Authority (CHFA)', /^CHFA/],
    ['OEDIT', /Economic Development/],
    ['State Housing Board', /State Housing Board/]
  ];
  function posts() {
    var s = UI.load(POSTS);
    if (!s.data) return wait('Who holds housing posts', s);
    var w = s.data.watch, people = w.entries.filter(function (e) { return e.section === 'people'; });
    var group = function (e) {
      var label = (e.source && e.source.label) || '';
      for (var i = 0; i < AGENCIES.length; i++) if (AGENCIES[i][1].test(label)) return AGENCIES[i][0];
      return label.split(',')[0] || 'Other';
    };
    var names = [];
    people.forEach(function (e) { var g = group(e); if (names.indexOf(g) < 0) names.push(g); });
    names.sort(function (a, b) {
      var ia = AGENCIES.map(function (x) { return x[0]; }).indexOf(a), ib = AGENCIES.map(function (x) { return x[0]; }).indexOf(b);
      return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
    });
    var gaps = (w.meta.known_gaps || []).filter(function (g) { return /appointments/i.test(g); });
    return T.head({
      kind: 'data', crumbs: T.trail('policy', 'Who holds housing posts'), title: 'Who holds housing posts',
      answer: 'Colorado\u2019s state housing appointments, by agency, each read from the agency\u2019s own page.',
      meta: '<span class="scope-tag">Scope: Colorado state agencies</span> ' + (function () { var c = people.map(function (e) { return e.verification && e.verification.checked; }).filter(Boolean).sort(); return c.length ? 'Checked ' + esc(c[0]) + (c[0] !== c[c.length - 1] ? ' to ' + esc(c[c.length - 1]) : '') + '.' : 'As of ' + esc(w.meta.as_of) + '.'; })(),
      facts: [{ value: num(people.length), label: 'Posts listed across ' + names.length + ' agencies and boards', source: 'Agency leadership and board pages', href: LIVE + 'policy-briefs.html' }]
    }) +
      names.map(function (g) {
        return '<h2>' + esc(g) + '</h2><ul class="post-list">' + people.filter(function (e) { return group(e) === g; }).map(function (e) {
          var cut = e.title.lastIndexOf(': '), role = cut > 0 ? e.title.slice(0, cut) : e.title, who = cut > 0 ? e.title.slice(cut + 2) : '';
          var u = e.source && safe(e.source.url);
          return '<li class="post-card"><p class="post-name">' + esc(who || role) + '</p>' + (who ? '<p class="post-role">' + esc(role) + '</p>' : '') +
            (e.detail ? '<p class="note">' + esc(e.detail) + '</p>' : '') +
            '<p class="source-line"><span>Source</span> ' + (u ? '<a href="' + esc(u) + '">' + esc(e.source.label) + '</a>' : esc((e.source && e.source.label) || '')) +
            (e.verification && e.verification.checked ? ', checked ' + esc(e.verification.checked) : '') + '</p></li>';
        }).join('') + '</ul>';
      }).join('') +
      (gaps.length ? '<h2>Not listed</h2><p>' + gaps.map(esc).join(' ') + '</p>' : '') +
      '<p class="note">Names and titles only, as each agency publishes them. Contact details are on the agency pages linked above.</p>' +
      T.next('Next', [{ href: '#/legislation', label: 'Laws COHO tracks \u2192' }, { href: '#/calendar', label: 'Deadlines and events', secondary: true }]);
  }


  // When each tracked change takes effect and, where it has one, when it ends (lab addition), on one 2023-2030 scale.
  // Bars run from the effective date to the end date; an open end runs to the edge. Undated items are listed after.
  var LT_FROM = 2023, LT_TO = 2030;
  var LT_COLORS = { enacted: 'var(--pine)', 'phased-out': 'var(--warn)', proposed: 'var(--c-blue)', 'rule-pending': 'var(--c-amber)' };
  function yearPos(d) {
    var t = Date.parse(d + 'T00:00:00Z'); if (!isFinite(t)) return null;
    var y = new Date(t).getUTCFullYear(), start = Date.UTC(y, 0, 1), next = Date.UTC(y + 1, 0, 1);
    var v = y + (t - start) / (next - start);
    return Math.max(0, Math.min(100, (v - LT_FROM) / (LT_TO - LT_FROM) * 100));
  }
  function lawTimeline(e) {
    var dated = e.filter(function (x) { return x.effective_date; }).sort(function (a, b) { return a.effective_date < b.effective_date ? -1 : 1; });
    var undated = e.filter(function (x) { return !x.effective_date; });
    var ticks = []; for (var y = LT_FROM; y <= LT_TO; y++) ticks.push(y);
    var todayPos = yearPos(new Date().toISOString().slice(0, 10));
    var ltTitle = 'When each change takes effect', ltTake = dated.length + ' dated federal and Colorado changes on one timeline, from ' + LT_FROM + ' to ' + LT_TO + '.';
    var ltFold = global.LabTpl && global.LabTpl.fold;
    var html = '<section class="lt-wrap" aria-labelledby="lt-h">' + (ltFold ? '' : '<h2 id="lt-h">' + ltTitle + '</h2>') + (ltFold ? '\u0000' : '') +
      '<ul class="mi-rows lt-rows">' + dated.map(function (x) {
        var a = yearPos(x.effective_date), b = x.sunset_date ? yearPos(x.sunset_date) : 100, open = !x.sunset_date || Date.parse(x.sunset_date) > Date.UTC(LT_TO, 0, 1);
        if (b < a) b = a;
        var label = x.status === 'phased-out' ? 'Ended ' + (x.sunset_date || x.effective_date) :
          x.status === 'enacted' ? 'In effect from ' + x.effective_date + (x.sunset_date ? ' to ' + x.sunset_date : ', no end date') :
          (STATUS[x.status] || x.status) + ', dated ' + x.effective_date + '; not final';
        if (x.status === 'phased-out') { a = yearPos(x.sunset_date || x.effective_date); b = a; }
        return '<li><span class="mi-name">' + esc(x.title) + '</span><span class="mi-track" role="img" aria-label="' + esc(x.title + ': ' + label) + '">' +
          '<span class="mi-bar' + (open ? ' lt-open' : '') + '" style="left:' + a.toFixed(2) + '%;width:' + Math.max(1.2, b - a).toFixed(2) + '%;background:' + (LT_COLORS[x.status] || 'var(--muted)') + '"></span>' +
          (todayPos != null ? '<span class="lt-today" style="left:' + todayPos.toFixed(2) + '%"></span>' : '') +
          '</span><span class="mi-label">' + esc(label) + '</span></li>';
      }).join('') + '</ul>' +
      '<div class="mi-axis lt-axis" aria-hidden="true">' + ticks.map(function (t) { return '<span style="left:' + ((t - LT_FROM) / (LT_TO - LT_FROM) * 100).toFixed(2) + '%">' + t + '</span>'; }).join('') + '</div>' +
      '<ul class="lt-key">' + Object.keys(LT_COLORS).filter(function (k) { return dated.some(function (x) { return x.status === k; }); }).map(function (k) { return '<li><span class="el-dot" style="background:' + LT_COLORS[k] + '"></span>' + esc(STATUS[k]) + '</li>'; }).join('') +
      '<li><span class="el-dot lt-today-key"></span>Today</li></ul>' +
      (undated.length ? '<p class="note">Not dated yet, because they are not law or the rule is pending: ' + undated.map(function (x) { return esc(x.title); }).join('; ') + '.</p>' : '') +
      '<p class="metric-source">Source: each item’s official federal or Colorado source, linked on its card below.</p>';
    // Folds shut behind its title and a one-line answer (paul, 10 Nov: phone length).
    var i0 = html.indexOf('\u0000');
    if (i0 > -1) html = html.slice(0, i0) + global.LabTpl.fold(esc(ltTitle), esc(ltTake), html.slice(i0 + 1), { id: 'lt-h' });
    return html + '</section>';
  }

  // ---------- Housing bills at the Capitol (paul 4 Dec 2026) ----------
  // data/policy/capitol-housing-bills.json, read from the General Assembly's own bill pages by
  // scripts/policy/fetch_capitol_bills.py. Every line here is the legislature's wording; COHO adds
  // only the "Names money" tag (the bill's own summary names a housing fund, Prop 123, the General
  // Fund, a transfer or an appropriation).
  var BILL_ORDER = ['Introduced', 'Passed', 'Became Law', 'Lost', 'Vetoed'];
  function longDay(iso) {
    var d = new Date(String(iso) + 'T12:00:00Z');
    return isNaN(d) ? String(iso || '') : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  }
  function billItem(b) {
    var la = b.last_action || {};
    return '<li><p><a href="' + esc(safe(b.url)) + '"><strong>' + esc(b.id) + '</strong></a> ' + esc(b.short_title || '') +
      (b.money ? ' <span class="scope-tag">Names money</span>' : '') + '</p>' +
      (b.summary_first_sentence ? '<p>' + esc(b.summary_first_sentence) + '</p>' : '') +
      '<p class="note">' + esc(b.status || '') + (la.date ? ' · ' + esc(longDay(la.date)) + ': ' + esc(la.action || '') : '') +
      (b.prime_sponsors && b.prime_sponsors.length ? ' · Sponsors: ' + esc(b.prime_sponsors.join(', ')) : '') +
      (safe(b.fiscal_note_url) ? ' · <a href="' + esc(safe(b.fiscal_note_url)) + '">Fiscal note (PDF)</a>' : '') + '</p>' +
      (b.added_by_coho ? '<p class="note">Not tagged Housing by the legislature; COHO follows it: ' + esc(b.added_by_coho) + '</p>' : '') + '</li>';
  }
  function billSession(sess) {
    var bills = sess.bills || [];
    var money = bills.filter(function (b) { return b.money; });
    var statuses = BILL_ORDER.filter(function (k) { return bills.some(function (b) { return b.status === k; }); })
      .concat(bills.map(function (b) { return b.status; }).filter(function (k, i, a) { return k && BILL_ORDER.indexOf(k) < 0 && a.indexOf(k) === i; }));
    var tally = statuses.map(function (k) { return bills.filter(function (b) { return b.status === k; }).length + ' ' + k.toLowerCase(); }).join(', ');
    return '<p>' + esc(String(bills.length)) + ' housing bills: ' + esc(tally) + '. ' + esc(String(money.length)) + ' name money in their own summary.</p>' +
      (money.length ? '<h3>Bills that name money</h3><p class="note">The bill’s own summary names a state housing fund or Proposition 123, a transfer to or from the General Fund, or a sum in millions.</p><ul class="pw-list">' + money.map(billItem).join('') + '</ul>' : '') +
      statuses.map(function (k) {
        var items = bills.filter(function (b) { return b.status === k && !b.money; });
        return items.length ? '<h3>' + esc(k) + ' (' + items.length + ')</h3><ul class="pw-list">' + items.map(billItem).join('') + '</ul>' : '';
      }).join('') +
      '<p class="note">Read from <a href="' + esc(safe(sess.search_url)) + '">the legislature’s bill search, subject Housing</a> on ' + esc(longDay(sess.read)) + '.</p>';
  }
  function capitolSection(B) {
    var sessions = (B && B.sessions) || [];
    var open = sessions.filter(function (x) { return x.listed && x.bills && x.bills.length; });
    var waiting = sessions.filter(function (x) { return !x.listed; });
    var head = waiting.map(function (x) {
      return '<p class="callout">' + esc(x.session) + ': the legislature has not listed its bills yet (checked ' + esc(longDay(x.read)) + '). They show here, read from the bill pages, once it does.</p>';
    }).join('');
    return '<section id="capitol-bills"><h2>Colorado housing bills</h2>' + head +
      open.map(function (x, i) {
        return T.fold(esc(x.session), esc(x.bills.length + ' housing bills, each with its status, latest action and fiscal note, in the legislature’s own words.'), billSession(x), { id: 'bills-' + x.session.slice(0, 4), level: 3, open: i === 0 && !waiting.length });
      }).join('') + '</section>';
  }

  // ---------- Proposition 123 money (paul 4 Dec 2026) ----------
  // data/policy/prop123-money-ledger.json: revenue from Legislative Council forecasts, money moved out
  // only by an enacted bill's final fiscal note, proposals kept apart and never added in, and the awards
  // COHO has read (scripts/policy/build_prop123_money_ledger.py). Millions of dollars.
  function m1(x) { return x == null ? '—' : '$' + Number(x).toFixed(1) + 'M'; }
  function srcLink(src) { return src && safe(src.url) ? '<a href="' + esc(safe(src.url)) + '">' + esc(src.title) + '</a>' : ''; }
  // The Prop 123 awards COHO has read, summed by state fiscal year from the award files themselves (never stored,
  // so it cannot go stale; Codex on HA #3188). OEDIT's programs (with CHFA) come from the award ledger with the
  // fiscal year the list prints; DOLA's from its awards, by announcement date. An award that prints only the
  // amount requested is "picked", and one whose printed program also names another source (SB22-159, HOME, HDG,
  // CDBG, Housing Trust Fund) publishes no Prop 123 share, so neither is added to "awarded".
  var OTHER_SOURCE = /SB\s?22-?159|\bHOME\b|\bHDG\b|Housing Development Grant|\bCDBG\b|Housing Trust Fund|\bHTF\b/;
  function fyOfDate(iso) {
    var y = +String(iso).slice(0, 4), m = +String(iso).slice(5, 7);
    if (!y || !m) return null;
    var end = m >= 7 ? y + 1 : y;
    return 'FY ' + (end - 1) + '-' + String(end % 100).padStart(2, '0');
  }
  function prop123Awards(oedit, dola) {
    var by = {};
    // An award whose list prints no date or fiscal year goes on its own row (Codex P2, HA #3197): never guessed, never dropped.
    var NOYEAR = 'Year not printed';
    var add = function (fy, kind, amt) { fy = fy || NOYEAR; by[fy] = by[fy] || { awarded: 0, picked: 0, mixed: 0 }; by[fy][kind] += amt; };
    ((oedit && oedit.awards) || []).forEach(function (r) {
      if (!/Prop 123/.test(r.program || '')) return;
      var fy = r.fiscal_year ? 'FY 20' + r.fiscal_year.slice(2) : null;
      if (r.amount_awarded) add(fy, 'awarded', r.amount_awarded);
      else if (r.amount_requested) add(fy, 'picked', r.amount_requested);
    });
    ((dola && dola.awards) || []).forEach(function (r) {
      if (!/Prop 123/.test(r.program || '') || !r.amount) return;
      var fy = r.announced ? fyOfDate(r.announced) : null;
      if (OTHER_SOURCE.test(r.program_as_printed || '')) add(fy, 'mixed', r.amount);
      else add(fy, r.amount_basis === 'awarded' ? 'awarded' : 'picked', r.amount);
    });
    return by;
  }
  function moneyLedger(L, oedit, dola) {
    if (!L || !L.revenue) return '';
    var outBy = {}, awBy = {}, reqBy = {};
    (L.moved_out || []).forEach(function (o) { outBy[o.fy] = (outBy[o.fy] || 0) + o.amount; });
    var A = prop123Awards(oedit, dola);
    Object.keys(A).forEach(function (fy) { awBy[fy] = A[fy].awarded / 1e6; reqBy[fy] = A[fy].picked / 1e6; });
    var max = Math.max.apply(null, L.revenue.map(function (r) { return r.amount; }));
    var bar = function (v, cls) { return v ? '<span class="ledger-bar ' + cls + '" style="width:' + Math.max(2, Math.round(100 * v / max)) + '%"></span>' : ''; };
    var rows = L.revenue.map(function (r) {
      var basis = r.basis === 'actual' ? '' : '<br><span class="note">' + esc(r.basis) + '</span>';
      return '<tr><th scope="row">' + esc(r.fy.replace('FY 20', 'FY ')) + basis + '</th>' +
        '<td class="num">' + esc(m1(r.amount)) + bar(r.amount, 'is-in') + '</td>' +
        '<td class="num">' + esc(outBy[r.fy] ? m1(outBy[r.fy]) : '—') + bar(outBy[r.fy], 'is-out') + '</td></tr>';
    }).join('');
    var awYears = Object.keys(awBy).concat(Object.keys(reqBy)).filter(function (k, i, a) { return (/^FY /.test(k) || k === 'Year not printed') && a.indexOf(k) === i; }).sort(function (x, y) { return (x === 'Year not printed') - (y === 'Year not printed') || (x < y ? -1 : x > y ? 1 : 0); });
    var awRows = awYears.map(function (fy) {
      return '<tr><th scope="row">' + esc(fy.replace('FY 20', 'FY ')) + '</th><td class="num">' + esc(awBy[fy] ? m1(awBy[fy]) : '—') + '</td><td class="num">' + esc(reqBy[fy] ? m1(reqBy[fy]) : '—') + '</td></tr>';
    }).join('');
    var quoteLi = function (o, extra) {
      return '<li><p><strong>' + esc(o.vehicle || o.by || o.id) + '</strong>' + (extra ? ': ' + esc(extra) : '') + '</p><p>“' + esc(o.quote) + '”</p>' +
        (o.quote2 ? '<p>“' + esc(o.quote2) + '”</p>' : '') + (o.outcome ? '<p class="note">' + esc(o.outcome) + '</p>' : '') +
        '<p class="note">' + srcLink(o.source) + (safe(o.bill_url) ? ' · <a href="' + esc(safe(o.bill_url)) + '">Bill page</a>' : '') + '</p>' +
        (o.plan_quote ? '<p>“' + esc(o.plan_quote) + '”</p><p class="note">' + srcLink(o.plan_source) + '</p>' : '') + '</li>';
    };
    var body =
      '<p>Proposition 123 sets aside part of state income tax for housing: 40 percent goes to the Department of Local Affairs (DOLA), mostly for homeownership and homelessness, and 60 percent to the Office of Economic Development and International Trade (OEDIT) for loans, equity and land banking.</p>' +
      '<details class="counted"><summary>What the source says</summary><p>“' + esc(L.meta.split.text) + '”</p><p class="note">' + srcLink(L.meta.split.source) + '</p></details>' +
      '<div class="table-scroll" role="region" aria-label="Proposition 123 money in and moved out" tabindex="0"><table class="snap-table ledger-table" data-nosort><caption>Came in and moved out, millions of dollars, by state fiscal year (July to June)</caption>' +
      '<thead><tr><th scope="col">Year</th><th scope="col" class="num">Came in</th><th scope="col" class="num">Moved out by law</th></tr></thead><tbody>' + rows + '</tbody></table></div>' +
      '<p class="source-line"><span>Source</span> ' + (L.revenue || []).map(function (r) { return srcLink(r.source); }).concat((L.moved_out || []).map(function (o) { return srcLink(o.source); })).join('; ') + '</p>' +
      '<p class="note">Came in: the Legislative Council forecast line for income tax set aside under Proposition 123, from each year’s latest forecast; “preliminary” and “estimate” years will change. Moved out: by an enacted law only.</p>' +
      (awRows ? '<div class="table-scroll" role="region" aria-label="Proposition 123 awards COHO has read" tabindex="0"><table class="snap-table ledger-table" data-nosort><caption>Awards COHO has read, millions of dollars</caption>' +
        '<thead><tr><th scope="col">Year</th><th scope="col" class="num">Awarded</th><th scope="col" class="num">Picked (amount asked)</th></tr></thead><tbody>' + awRows + '</tbody></table></div>' +
        '<p class="source-line"><span>Source</span> OEDIT award lists as read by COHO (built ' + esc(longDay(String((oedit && oedit.meta && oedit.meta.generated_at) || '').slice(0, 10))) + ') and DOLA Division of Housing awards as read by COHO (captured ' + esc(longDay((dola && dola.meta && dola.meta.captured) || '')) + '); each award links its own document on <a href="#/money">Where the money goes</a>.</p>' +
      '<p class="note">Not all spending: DOLA homelessness and local planning awards are not in COHO’s files yet. “Picked” is projects selected where the list prints only the amount asked for, so it is not added in. An award that also names another source, such as SB22-159, publishes no Proposition 123 share and is left out. “Year not printed” is awards whose list gives no date or fiscal year; they are kept on their own row, not placed in a year. Each award is on <a href="#/money">Where the money goes</a>.</p>' : '') +
      '<h3>Money moved out of Proposition 123 by law</h3><ul class="pw-list">' + (L.moved_out || []).map(function (o) { return quoteLi(o, m1(o.amount) + ' to the ' + o.to + ', ' + longDay(o.date)); }).join('') + '</ul>' +
      '<h3>Money moved between the two funds</h3><ul class="pw-list">' + (L.shifted || []).map(function (o) { return quoteLi({ vehicle: o.vehicle, quote: o.fiscal_years.map(function (y) { return y.fy + ': ' + y.quote; }).join(' '), quote2: o.quote_net, source: o.source, bill_url: o.bill_url, plan_quote: o.plan_quote, plan_source: o.plan_source }, o.what); }).join('') + '</ul>' +
      '<h3>Proposed but not enacted</h3><p class="note">Listed so they are not mistaken for cuts that happened. None is counted above.</p><ul class="pw-list">' + (L.proposed_not_enacted || []).map(function (o) { return quoteLi(o, m1(o.amount) + ' proposed ' + longDay(o.date)); }).join('') + '</ul>' +
      ((L.watch_2027 || []).length ? '<h3>On the table for 2027</h3><ul class="pw-list">' + L.watch_2027.map(function (o) { return quoteLi({ vehicle: o.status === 'requested' ? 'Requested' : o.status, quote: o.quote, source: o.source }, o.what); }).join('') + '</ul>' : '') +
      '<p class="note">Checked ' + esc(longDay(L.meta.last_verified)) + '. Next review by ' + esc(longDay(L.meta.review_by)) + '.</p>';
    var last = L.revenue.filter(function (r) { return r.basis !== 'estimate'; }).slice(-1)[0];
    var take = 'Voters set aside ' + m1(last.amount) + ' in ' + last.fy + '. Lawmakers moved ' + m1(outBy[last.fy] || 0) + ' of it to the General Fund. Every figure is quoted from its source.';
    return T.fold('Proposition 123 money: in, moved out, awarded', esc(take), body, { id: 'prop123-money' });
  }

  function legislation() {
    var s = UI.load(LAW);
    if (!s.data) return wait('Laws and who decides', s);
    var m = s.data.law.meta, e = s.data.law.entries, w = s.data.watch;
    var ledger = moneyLedger(s.data.ledger, s.data.awardsOedit, s.data.awardsDola);
    var count = function (k) { return e.filter(function (x) { return x.status === k; }).length; };
    var byStatus = Object.keys(STATUS).map(function (k) { return [STATUS[k], count(k)]; }).filter(function (r) { return r[1]; });
    var cards = Object.keys(STATUS).map(function (k) {
      var items = e.filter(function (x) { return x.status === k; });
      if (!items.length) return '';
      return '<h3>' + esc(STATUS[k]) + ' (' + items.length + ')</h3><ul class="pw-list">' + items.map(function (x) {
        var u = safe(x.source_url);
        return '<li><p><strong>' + esc(x.title) + '</strong> <span class="scope-tag">' + esc(SCOPE[x.scope] || x.scope) + '</span></p><p>' + esc(x.pricing_impact || '') + '</p>' +
          '<p class="note">' + (x.effective_date ? 'Effective ' + esc(x.effective_date) + ' · ' : '') + (x.sunset_date ? 'Ends ' + esc(x.sunset_date) + ' · ' : '') +
          (u ? '<a href="' + esc(u) + '">Official source</a> · ' : '') + 'checked ' + esc(x.last_verified || m.last_verified) + '</p>' +
          (x.source_note ? '<details class="counted"><summary>What the source says</summary><p>' + esc(x.source_note) + '</p></details>' : '') + '</li>';
      }).join('') + '</ul>';
    }).join('');
    return T.head({
      kind: 'data', crumbs: T.trail('policy', 'Laws and who decides'), title: 'Laws and who decides',
      answer: 'Colorado housing bills at the Capitol, where Proposition 123 money went, and the federal and Colorado tax credit laws COHO tracks: ' + count('enacted') + ' enacted, ' + count('proposed') + ' proposed.',
      meta: '<span class="scope-tag">Checked ' + esc(m.last_verified) + '</span> Next review by ' + esc(m.review_by) + '. Status links go to official federal or Colorado sources.',
      facts: byStatus.map(function (r) { return { value: num(r[1]), label: r[0], source: 'Official legislative sources', href: LIVE + 'housing-legislation-2026.html' }; })
    }) + (function () {
      // What each part found, from what the parts themselves print (31 Dec 2026, page overviews).
      var sess = ((s.data.bills && s.data.bills.sessions) || []).filter(function (x) { return x.listed && x.bills && x.bills.length; })[0];
      var take = (ledger.match(/class="fold-take">([^<]*)</) || [])[1];
      return T.onThisPage([
        { id: 'capitol-bills', title: 'Colorado housing bills', say: sess ? sess.session + ': ' + (billSession(sess).match(/^<p>([^<]*)<\/p>/) || [0, ''])[1].replace(/&amp;/g, '&') : 'The legislature has not listed this session’s bills yet.' },
        ledger ? { id: 'prop123-money', title: 'Proposition 123 money', say: take ? take.replace(/&amp;/g, '&') : 'Money in, moved out and awarded.' } : null,
        { id: 'sec-tax-credit-laws-coho-tracks', title: 'Tax credit laws COHO tracks', say: count('enacted') + ' enacted and ' + count('proposed') + ' proposed, each with what it does to credit prices and its official source.' },
        { id: 'policy-watch', title: 'Colorado policy watch', say: 'Colorado housing laws and CHFA allocation plan changes, as of ' + w.meta.as_of + '.' }
      ].filter(Boolean), true, { tabs: 'headings' });
    })() +
      capitolSection(s.data.bills) +
      ledger +
      '<h2 id="sec-tax-credit-laws-coho-tracks" tabindex="-1">Tax credit laws COHO tracks</h2>' +
      lawTimeline(e) +
      cards +
      roadSections() +
      '<h2>ROAD to Housing Act: enactment timeline</h2><ol class="timeline-list">' + ROAD_TIMELINE.map(function (r) { return '<li><strong>' + esc(r[0]) + ':</strong> ' + esc(r[1]) + '</li>'; }).join('') + '</ol>' +
      '<p class="note">Sources: <a href="https://www.govtrack.us/congress/bills/119/hr6644">GovTrack, H.R. 6644 status</a>; <a href="https://www.govinfo.gov/content/pkg/PLAW-119publ101/html/PLAW-119publ101.htm">Public Law 119-101 (GovInfo)</a>.' +
        // Content check gap 16 (14 Nov): the program pages the old legislation page linked; each resolved on 14 Nov 2026.
        ' Programs the law touches: <a href="https://www.hud.gov/hud-partners/community-affordable-housing-programs">HUD HOME Program</a>; <a href="https://www.huduser.gov/portal/datasets/lihtc.html">HUD LIHTC dataset</a> (<a href="https://www.huduser.gov/lihtc/">query tool</a>); <a href="https://www.chfainfo.com/arh/lihtc">CHFA Housing Tax Credits</a>.</p>' +
      // Folds shut behind its title and a one-line answer (paul, 10 Nov: phone length).
      T.fold('Colorado policy watch', 'Colorado housing laws and CHFA allocation plan changes COHO has checked, each with its source. As of ' + esc(w.meta.as_of) + '.',
        watchList(w, { law: 'Colorado housing laws, 2026 session', qap: 'CHFA allocation plan' }) +
        (w.meta.known_gaps && w.meta.known_gaps.length ? '<h3>Not yet covered</h3><p class="note">Topics not checked yet, listed so their absence is not read as “nothing happened”.</p><ul>' + w.meta.known_gaps.filter(function (g) { return !/appointments/i.test(g); }).map(function (g) { return '<li>' + esc(g) + '</li>'; }).join('') + '</ul>' : ''), { id: 'policy-watch' }) +
      '<p class="note">How each change may move credit prices is the site’s reading, to be reviewed quarterly; the status links go to official sources.</p>' +
      T.next('Next', [{ href: '#/equity-pricing', label: 'What credits sell for now →' }, { href: '#/guide/ahcia', label: 'AHCIA status', secondary: true }]);
  }

  // The hub: one card per page in the menu, each with what it answers. No figure shows twice.
  var LIVE_HUB = Shell.views.guides;
  function hub() {
    // Learn's columns, each card an entry or a page it folds in (one menu, 4 Dec 2026), so no card is lost.
    var lm = global.LabNav.MENUS.filter(function (x) { return x.id === 'policy'; })[0];
    var m = { title: lm.title, question: lm.question, groups: lm.groups.map(function (g) { return { title: g.title, items: global.LabNav.pages().filter(function (p) { return p.menu === 'policy' && p.group === g.title; }).map(function (p) { return p.item; }) }; }) };
    var card = function (it) {
      var lab = !!it.lab;
      return '<a class="hub-card' + (lab ? '' : ' is-live') + '" href="' + esc(global.LabNav.href(it)) + '"><span class="hub-card-title">' + esc(it.label) + (lab ? '' : ' <span class="live-tag">live site ↗</span>') + '</span><span class="hub-card-desc">' + esc(it.desc) + '</span></a>';
    };
    var rest = LIVE_HUB ? LIVE_HUB().replace(/^[\s\S]*?<\/header>/, '') : '';
    // What the menu holds, group by group (31 Dec 2026, page overviews: a hub said only its question).
    var gid = function (g) { return 'hub-' + g.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); };
    var nPages = m.groups.reduce(function (t, g) { return t + g.items.length; }, 0);
    return T.head({ kind: 'hub', crumbs: [{ label: 'Home', href: '#/' }, { label: m.title }], title: m.title, answer: esc(m.question + ' ' + nPages + ' pages in ' + m.groups.length + ' groups.') }) +
      T.onThisPage(m.groups.map(function (g) { return { id: gid(g), title: g.title, say: g.items.length === 1 ? g.items[0].desc : g.items.map(function (it) { return it.label; }).join(', ') + '.' }; }), true) +
      m.groups.map(function (g) { return '<h2 id="' + esc(gid(g)) + '" tabindex="-1">' + esc(g.title) + '</h2><div class="hub-cards">' + g.items.map(card).join('') + '</div>'; }).join('') +
      // The research list, which was its own Research overview page (duplicates batch 3).
      (global.LabPolicyMore && global.LabPolicyMore.researchSection ? global.LabPolicyMore.researchSection() : '') +
      (function () { var n = {}; rest.replace(/href="([^"#][^"]*)"/g, function (_, u) { n[u] = 1; }); var k = Object.keys(n).length;
        return '<details class="counted"><summary>' + (k > 1 ? 'Show all ' + k + ' pages under this menu' : 'Every page under this menu') + '</summary>' + rest + '</details>'; })();
  }

  Shell.views.news = news;
  Shell.views['housing-posts'] = posts;
  Shell.views.legislation = legislation;
  Shell.views.guides = hub;
  global.LabPolicy = { news: news, posts: posts, legislation: legislation, capitolSection: capitolSection, moneyLedger: moneyLedger, prop123Awards: prop123Awards, hub: hub, NEWS: NEWS, POSTS: POSTS, LAW: LAW };
})(window);
