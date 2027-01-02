// The four page templates' shared parts: breadcrumbs, the page head with its one-line answer and
// key facts, the "on this page" list, and the Next box. Views build their pages from these.
(function (global) {
  'use strict';

  var esc = function (s) { return global.LabShell.esc(s); };
  var KINDS = { guide: 'Guide', brief: 'Research brief', data: 'Data', tool: 'Tool', place: 'Place', hub: 'Section' };
  // The three page templates (reorg step 2b, paul 23 Nov 2026), named once. Each page head carries its template as
  // data-template, so the lab's audit can hold each page to its template's rules.
  //   prose: the answer first, at most two plain sentences, sections each with one "How this works" fold, no step bar
  //          (Home, hubs, a place's Summary, guides and briefs).
  //   tool:  a one-line step marker; inputs and result together, prose before the tool or in folds, never between.
  //   list:  search and filters first, then the list, newest first, each item dated and sourced.
  var TEMPLATES = { hub: 'prose', guide: 'prose', brief: 'prose', place: 'prose', tool: 'tool', data: 'list' };

  // crumbs: [{ label, href }], last one is the current page and is not linked.
  function crumbs(list) {
    return '<nav class="crumbs" aria-label="Breadcrumb"><ol>' + list.map(function (c, i) {
      return '<li>' + (i < list.length - 1 && c.href ? '<a href="' + esc(c.href) + '">' + esc(c.label) + '</a>' : '<span aria-current="page">' + esc(c.label) + '</span>') + '</li>';
    }).join('') + '</ol></nav>';
  }

  // A trail for a page under one of the four menus.
  // Opportunities sits inside Money and deals (reorg step 2b), so its pages read Home › Money and deals › Opportunities.
  // Data and methods sits inside Learn (one menu, 4 Dec 2026), so its pages read Home › Learn › Data and methods.
  var SUB = { opportunities: ['deal', { label: 'Find a site', href: '#/opportunities' }], data: ['policy', { label: 'Data and methods', href: '#/data' }] };
  function trail(menuId, page, extra) {
    var sub = SUB[menuId];
    var m = global.LabNav.MENUS.filter(function (x) { return x.id === (sub ? sub[0] : menuId); })[0];
    return [{ label: 'Home', href: '#/' }, { label: m.title, href: m.hub }].concat(sub ? [sub[1]] : [], extra || [], page ? [{ label: page }] : []);
  }

  // facts: [{ value, label, source, href, jump }]. Each fact names its source; a fact without one is not shown. jump: the
  // id of the section on this page that is the source, linked the way "On this page" links are (route kept, ?at=).
  function factStrip(facts) {
    var shown = (facts || []).filter(function (f) { return f.value != null && f.source; });
    if (!shown.length) return '';
    return '<ul class="fact-strip">' + shown.map(function (f) {
      return '<li><span class="fact-value">' + tel(esc(f.value)) + '</span><span class="fact-label">' + esc(f.label) + '</span>' +
        '<span class="fact-source">' + (f.jump ? '<a href="#/' + esc(location.hash.slice(2).split('?')[0]) + '?at=' + esc(f.jump) + '" data-jump="' + esc(f.jump) + '">' + esc(f.source) + '</a>'
          : f.href ? '<a href="' + esc(f.href) + '">' + esc(f.source) + '</a>' : esc(f.source)) + '</span></li>';
    }).join('') + '</ul>';
  }

  // o: { kind, crumbs, title, answer, meta, facts, aside }
  // Currency stamp (paul 11-09: every generated page is dated). o.dated: the files a page drew from, as loaded;
  // the stamp is the newest build or check date any of them states. o.datedWord overrides "Data updated".
  var DATE_KEY = /^(generated|generated_at|generatedAt|updated|lastUpdated|last_updated|as_of|asOf|pulled_at_utc|fetched|fetched_at|fetchedAt|built|built_at|last_verified|verified)$/;
  var MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  function newest(files) {
    var best = '';
    function look(o, depth) {
      if (!o || typeof o !== 'object' || Array.isArray(o) || depth > 1) return;
      Object.keys(o).forEach(function (k) {
        var v = o[k];
        if (DATE_KEY.test(k) && typeof v === 'string' && /^\d{4}-\d{2}-\d{2}/.test(v) && v.slice(0, 10) > best && v.slice(0, 10) <= new Date().toISOString().slice(0, 10)) best = v.slice(0, 10);
        else if (/^(meta|metadata|_meta|stories_meta)$/.test(k)) look(v, depth + 1);
      });
    }
    Object.keys(files || {}).forEach(function (k) { look(files[k], 0); });
    return best;
  }
  function stamp(word, iso) {
    if (!iso) return '';
    var p = iso.split('-');
    return '<span class="currency-stamp">' + esc(word) + ' <time datetime="' + esc(iso) + '">' + MON[+p[1] - 1] + ' ' + (+p[2]) + ', ' + p[0] + '</time></span>';
  }

  // The one page top (paul, 6 Dec 2026: "isn't this just one style?"). Every page draws its top here, in one order:
  // the step bar (a step page) or the breadcrumb (any other page), never both; then kicker, title and first line.
  // o.step: { at: the route this page is in the five steps, geoid: the place it is for, if the address names one }.
  // A step page's head carries page-step, so every step page's title sits at the same place and size
  // (qa/page-top.test.js measures them against one reference page).
  function stepBar(step, title) {
    var S = global.LabStep;
    return step && S && S.path ? S.path(step.away !== false, step.at, step.geoid, title) : '';
  }
  // Who it's for and how to use it, on the shared page top (paul, 22 Dec 2026: "shouldn't there be a description of
  // what the page is about or a how to? Like Jason said, who is this for?"). One table, keyed by route, so every page
  // says it the same way; o.who ({ who, how }) overrides it for a page the table cannot name.
  var WHO = [
    [/^#\/guide\/(renter-help|homebuyer-help)/, 'Renters and people looking for a home', 'Find the kind of help that fits you, then follow its link.'],
    [/^#\/assistance/, 'Residents who need help with rent, a deposit or buying a home', 'Pick what you need; each option links to who can help.'],
    [/^#\/places\/?$/, 'Anyone starting with a town or county: residents, staff, builders', 'Type a town or county, or pick a county on the map, then open its page.'],
    [/^#\/report/, 'Anyone who needs a short, sourced summary to share', 'Read it here, or save it as a PDF for a meeting or an application.'],
    [/^#\/places\/scenario/, 'Town staff and planners testing what-ifs', 'Change growth or how many homes get built; the need updates below.'],
    [/^#\/place\/\d{5,7}/, 'Town and county staff, councils, housing groups', 'Read the need, then open Market check.'],
    [/^#\/market/, 'Developers and town staff weighing a rental project', 'Keep the town center or place your site, then compare each rate with CHFA\u2019s line.'],
    [/^#\/deal-calculator/, 'Developers, lenders and towns testing a project', 'Change the cost, homes and credit; the funding gap updates as you go.'],
    [/^#\/recommendation/, 'Anyone deciding what kind of housing to build', 'It sums up the earlier steps; each answer says how much weight it can bear.'],
    [/^#\/for-sale/, 'Builders and towns weighing homes for sale', 'Compare what buyers at each income can pay with home prices here.'],
    [/^#\/sale-deal/, 'Builders testing a for-sale project', 'Change the price and cost; the gap for each home updates.'],
    [/^#\/projects\/?$/, 'Developers and towns starting a project', 'Pick the step you are on, or open a saved project.'],
    [/^#\/finder/, 'Developers, funders and the state comparing places', 'Sort or filter the list, or pick a place on the map.'],
    [/^#\/opportunity\/preservation/, 'Housing authorities, nonprofits and towns keeping homes affordable', 'See whose rent limits end soon and where, then open a place for detail.'],
    [/^#\/data\/sources/, 'Anyone checking where a figure comes from', 'Find a source to see who publishes it and when it was last brought in.']
  ];
  function whoFor(o) {
    var h = (global.location && global.location.hash) || '', w = o.who;
    if (!w) { var r = WHO.filter(function (x) { return x[0].test(h.split('?')[0]); })[0]; w = r ? { who: r[1], how: r[2] } : null; }
    return w ? '<p class="page-who"><span class="pw-who"><b>Who it\u2019s for</b> ' + esc(w.who) + '</span><span class="pw-how"><b>How to use it</b> ' + esc(w.how) + '</span></p>' : '';
  }
  // The answer as the page's first big line (redesign, paul 22 Dec 2026, reviewed against Our World in Data and
  // USAFacts): o.lead = { html, src }. html is the page's own figure in a short sentence, already escaped; src names
  // where it comes from. The page's name stays above it, smaller.
  function lead(o) {
    return o.lead && o.lead.html ? '<div class="page-lead"><p class="lead-answer" role="heading" aria-level="2">' + o.lead.html + '</p>' +
      (o.lead.src ? '<p class="lead-src">' + o.lead.src + '</p>' : '') + '</div>' : '';
  }
  // A page that works out its answer after drawing its top (Growth scenarios, Quick for-sale estimate) adds it here, to
  // the top already drawn, so the step bar and everything else stay exactly as first drawn (nothing-lost on HA #3475:
  // drawing the top a second time redrew the step bar after the page had set its working place).
  function withLead(html, l) {
    var add = lead({ lead: l });
    if (!add || html.indexOf('</h1>') < 0) return html;
    return html.replace('<header class="page-head ', '<header class="page-head has-lead ').replace('</h1>', '</h1>' + add);
  }
  function head(o) {
    var bar = stepBar(o.step, o.title);
    // o.visual: a small picture beside the title (a locator map on place pages; big visual pass, paul 11-06).
    // o.besideVisual: the aside sits under the picture, in the page top's right column on desktop; on a phone the picture
    // stays beside the title, as before (place pages, redesign 22 Dec 2026).
    var side = o.visual && o.besideVisual;
    // o.panel: a tool that opens the page (the place search on Town or county) in the page top's right column on a wide
    // screen, with the aside (Terms used on this page) under it; on a phone it follows the title (redesign, 22 Dec 2026).
    var panel = !side && o.panel;
    return bar + '<header class="page-head page-' + esc(o.kind) + (bar ? ' page-step' : '') + (o.visual ? ' has-visual' : '') + (o.lead && o.lead.html ? ' has-lead' : '') + (side ? ' has-side' : '') + (panel ? ' has-panel' : '') + '" data-template="' + esc(TEMPLATES[o.kind] || 'prose') + '">' + (bar ? '' : crumbs(o.crumbs)) +
      (o.visual ? '<div class="ph-visual">' + o.visual + '</div>' : '') + (side || panel ? '<div class="ph-main">' : '') +
      // o.kindLabel: the menu a hub sits in, named over its title, so the menu word and the page agree (launch audit,
      // 25 Nov: the menu said "Money and deals", the page only "Build a deal").
      '<p class="page-kind">' + esc(o.kindLabel || KINDS[o.kind]) + '</p>' +
      '<h1>' + esc(o.title) + '</h1>' + lead(o) +
      // o.other: one plain link to the same check for the other kind of home, right under the answer, so a visitor who
      // wants the other check sees it without the Building choice (paul, 29 Dec 2026: he could not find the buyer check).
      (o.other ? '<p class="page-other"><a href="' + esc(o.other.href) + '" data-page-other="' + esc(o.other.kind || '1') + '">' + esc(o.other.label) + ' →</a></p>' : '') +
      (o.answer ? '<p class="page-answer">' + o.answer + '</p>' : '') + firstTerms(o.title + ' ' + (o.answer || '')) + whoFor(o) +
      // Gemini round 10, pick A (paul 11-05): a graphic strip under 200 px, after the sentence that says what the page is for.
      (o.strip ? '<div class="first-strip">' + o.strip + '</div>' : '') +
      (o.meta || o.dated ? '<p class="page-meta">' + (o.meta || '') + (o.dated && newest(o.dated) ? (o.meta ? ' ' : '') + stamp(o.datedWord || 'Data updated', newest(o.dated)) : '') + '</p>' : '') +
      (side || panel ? '' : o.aside || '') + factStrip(o.facts) + (side ? '</div><div class="ph-side">' + (o.aside || '') + '</div>' : '') +
      // Who it's for / How to use it sits in the page top's right column on a wide screen. Where that column already
      // holds the place map or the search, it is one short block under the answer instead (whole-site review 23 Dec 2026).
      (panel ? '</div><div class="ph-panel">' + o.panel + (o.aside || '') + '</div>' : '') + '</header>';
  }

  // The one segmented switch (paul, 6 Dec 2026: the finder's two-line switch was "kinda big"). One line, 44px tall,
  // the same on every page that offers two views or two kinds. items: [{ label, href, current, members, attrs }]:
  // a link when it has href, else a button that carries attrs and aria-pressed. note: one plain line under it.
  function seg(label, items, note, cls) {
    return '<div class="seg-switch' + (cls ? ' ' + esc(cls) : '') + '" role="group" aria-label="' + esc(label) + '">' + items.map(function (it) {
      var inner = esc(it.label) + (it.members ? ' <span class="access-tag">Members</span>' : '');
      if (it.href != null) return '<a href="' + esc(it.href) + '"' + (it.current ? ' aria-current="page"' : '') + '>' + inner + '</a>';
      return '<button type="button"' + (it.attrs || '') + ' aria-pressed="' + (it.current ? 'true' : 'false') + '">' + inner + '</button>';
    }).join('') + '</div>' + (note ? '<p class="note seg-note">' + note + '</p>' : '');
  }

  // sections: [{ id, title }]
  // inline: a row of links under the page head, for pages without the guide's side column.
  // A section may carry say: one sentence of what it found (paul, 31 Dec 2026: "The page overviews need to clearly
  // indicate/summarize important findings/what's on the page"). The list then reads as the page's findings, one
  // line a section, each still the same link. say is plain text; the list keeps every link it had.
  // opts.tabs 'headings': the page's tab row stays built from its section headings, as it was before the list (a
  // findings list added to a page that had no "On this page" list covers only some parts; its tabs and their
  // addresses must not change; nothing-lost on the combined port, 1 Jan 2027).
  function onThisPage(sections, inline, opts) {
    var says = sections.some(function (s) { return s.say; });
    // A findings list keeps the page's other choices (a picked region or county) in each link.
    var keep = new URLSearchParams(location.hash.split('?')[1] || ''); keep.delete('at');
    var area = keep.toString() ? '&' + keep.toString() : '';
    return '<nav class="on-this-page' + (inline ? ' otp-inline' : '') + (says ? ' otp-says' : '') + '"' + (opts && opts.tabs === 'headings' ? ' data-tabs="headings"' : '') + ' aria-label="On this page"><p class="otp-title">' + (says ? 'On this page: what each part found' : 'On this page') + '</p><ol>' + sections.map(function (s) {
      return '<li' + (s.lang ? ' lang="' + esc(s.lang) + '"' : '') + '><a href="#/' + esc(location.hash.slice(2).split('?')[0]) + '?at=' + esc(s.id) + (says ? esc(area) : '') + '" data-jump="' + esc(s.id) + '">' + esc(s.title) + '</a>' +
        (s.say ? ' <span class="otp-say">' + esc(s.say) + '</span>' : '') + '</li>';
    }).join('') + '</ol></nav>';
  }

  // links: [{ href, label, secondary }]
  function next(title, links) {
    links = links.filter(Boolean);
    return '<aside class="next-box" aria-label="Next"><p class="next-title">' + esc(title || 'Next') + '</p><div class="actions">' + links.map(function (l) {
      return '<a class="button-link' + (l.secondary ? ' secondary' : '') + '" href="' + esc(l.href) + '">' + esc(l.label) + '</a>';
    }).join('') + '</div></aside>';
  }

  // The page story (thread "Make analysis pages tell a story", paul 11-06): after the finding and its graphic,
  // a line or two on why it matters. No advice to the reader (paul 11-06: "just explain why it's important").
  // lines: [{ text, who? }]; text is markup.
  function means(lines, title) {
    var shown = (lines || []).filter(function (l) { return l && l.text; });
    if (!shown.length) return '';
    return '<aside class="means-box" data-no-source aria-label="' + esc(title || 'Why it matters') + '"><p class="means-title">' + esc(title || 'Why it matters') + '</p><ul>' + shown.map(function (l) {
      return '<li>' + (l.who ? '<strong>' + esc(l.who) + ':</strong> ' : '') + l.text + '</li>';
    }).join('') + '</ul></aside>';
  }
  // Abbreviations a page defines, folded under the head so the finding comes first. html is markup.
  // Acronyms a first-time visitor meets in a page's title or opening line, spelled out once on the first screen
  // (first-screen sweep, paul 26 Nov: "the message on every page"). Each: the acronym, what it stands for, and the
  // words that already spell it out, so a page that does is left alone. A bill number reads as the bill in full.
  var FIRST_TERMS = [
    ['LIHTC', 'the federal low-income housing tax credit', /low[- ]income housing tax credit/i],
    ['CHFA', 'the Colorado Housing and Finance Authority, the state agency that awards housing tax credits', /Colorado Housing and Finance Authority/i],
    ['QAP', 'the qualified allocation plan, the state\u2019s rules for awarding housing tax credits', /qualified allocation plan/i],
    ['HUD', 'the U.S. Department of Housing and Urban Development', /Department of Housing and Urban Development/i],
    ['CHAS', 'HUD\u2019s count of households by income and housing cost', /Comprehensive Housing Affordability Strategy/i],
    // AMI (audit CP-11): written in full where a page says "area median income" or "area's median income".
    ['AMI', 'area median income, the middle income for the area, which HUD publishes each year; housing programs set who qualifies as a share of it', /area(\u2019s|'s)? median income/i],
    ['CRA', 'the Community Reinvestment Act, the rules that credit banks for lending and investing locally', /Community Reinvestment Act/i],
    ['OEDIT', 'the Colorado Office of Economic Development and International Trade', /Office of Economic Development/i],
    ['DOLA', 'the Colorado Department of Local Affairs, home of the Division of Housing', /Department of Local Affairs/i]
  ];
  function firstTerms(text) {
    var t = String(text || '').replace(/<[^>]*>/g, ' ');
    var out = FIRST_TERMS.filter(function (x) { return new RegExp('\\b' + x[0] + '\\b').test(t) && !x[2].test(t); })
      .map(function (x) { return '<abbr>' + x[0] + '</abbr> is ' + esc(x[1]) + '.'; });
    t.replace(/\b(HB|SB)\s?(\d{2})-(\d{3,4})\b/g, function (m, kind, yy, n) {
      var full = (kind === 'HB' ? 'House' : 'Senate') + ' Bill ' + yy + '-' + n;
      if (t.indexOf(full) < 0 && out.join(' ').indexOf(full) < 0) out.push(esc(m) + ' is Colorado ' + esc(full) + ', from 20' + yy + '.');
      return m;
    });
    return out.length ? '<p class="page-terms">' + out.join(' ') + '</p>' : '';
  }

  function terms(html) {
    return html ? '<details class="terms-fold"><summary>Terms used on this page</summary>' + html + '</details>' : '';
  }

  function source(text, href, date) {
    return '<p class="source-line"><span>Source</span> ' + (href ? '<a href="' + esc(href) + '">' + esc(text) + '</a>' : esc(text)) + (date ? ', ' + esc(date) : '') + '</p>';
  }


  // Summary card (duplicates batch 2, paul 15 Nov): an analysis drawn in full on one home page shows up elsewhere as
  // this card. It names its home ("From: …"), carries two or three of the home's own figures with who they count,
  // the source and year, and opens the home at that section. The caller passes figures it read from the same file
  // the home draws, so the card cannot disagree with it. o: { from, href, title, figures: [{ value, label, tenure }],
  // source, sourceHref (links the source line), more, also: [{ label, href }] }. A card with no figure to show still links on.
  function summary(o) {
    var figs = (o.figures || []).filter(function (f) { return f && f.value != null && f.value !== ''; });
    return '<aside class="sum-card" aria-label="' + esc('Summary from ' + o.from) + '">' +
      '<p class="sum-from">From: <a href="' + esc(o.href) + '">' + esc(o.from) + '</a></p>' +
      (o.title ? '<h3 class="sum-title">' + esc(o.title) + '</h3>' : '') +
      (figs.length ? '<ul class="sum-figs">' + figs.map(function (f) {
        return '<li><span class="sum-v">' + esc(f.value) + '</span><span class="sum-l">' + esc(f.label) +
          (f.tenure ? ' <span class="cn-ten">' + esc(f.tenure) + '</span>' : '') + '</span></li>';
      }).join('') + '</ul>' : '') +
      (o.more ? '<p class="sum-more">' + esc(o.more) + '</p>' : '') +
      (o.source ? '<p class="sum-src">Source: ' + (o.sourceHref ? '<a href="' + esc(o.sourceHref) + '">' + esc(o.source) + '</a>' : esc(o.source)) + '</p>' : '') +
      '<p class="sum-go"><a href="' + esc(o.href) + '">Open ' + esc(o.from) + ' →</a>' +
      (o.also || []).map(function (a) { return ' <a href="' + esc(a.href) + '">' + esc(a.label) + ' →</a>'; }).join('') + '</p></aside>';
  }

  // A section folded shut on a long page: the title and a one-line answer show, and the full section opens below.
  // Nothing is removed: the folded part is on the page, opens on tap, on a jump link to anything inside it, on
  // find-in-page, and for printing. o: { id, level (2 by default, 3 for a part), open }.
  function fold(title, take, body, o) {
    o = o || {};
    var h = o.level === 3 ? 'h3' : 'h2';
    var key = o.id || stripTags(title).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60);
    return '<details class="fold fold-sec' + (o.level === 3 ? ' fold-part' : '') + '" data-fold="' + esc(key) + '"' + (o.open ? ' open' : '') + '><summary>' +
      '<' + h + ' class="fold-title"' + (o.id ? ' id="' + esc(o.id) + '" tabindex="-1"' : '') + '>' + title + '</' + h + '>' +
      (take ? '<span class="fold-take">' + take + '</span>' : '') + '<span class="fold-cue" aria-hidden="true"></span></summary><div class="fold-body">' + body + '</div></details>';
  }
  // How renting and buying affect each other (paul 27 Dec 2026, "build steps 1 and 2 with the fixes"; plan
  // https://claude.ai/artifact/P7avJ9M7aNWHhcWTRjhzHL). One shared part, drawn the same on every page that counts
  // renters or buyers: the plain point, the page's own line (o.here, markup already escaped), "Who moves and who
  // stays" in a fold, and the other market's check. The two Colorado shares are households earning over area median
  // income who rent and who own, from every household in the Census microdata (not recent movers, who lean to
  // renting), read from data/hna/recent-mover-tenure.json colorado.groups.all["100plus"]. Missing stays missing:
  // the lines that need them are left out until the file arrives. Renters and owners are never added together.
  // o: { counts: 'renters' | 'buyers', other: { href, label }, here, id }.
  var RO_FILE = 'data/hna/recent-mover-tenure.json';
  // The shares from the file itself (mv): a page that already loaded it passes it in, so it is not fetched twice.
  function rentOwnSharesFrom(mv) {
    var a = mv && mv.colorado && mv.colorado.groups && mv.colorado.groups.all;
    var hi = a && a['100plus'], own = hi && typeof hi.owner_share === 'number' && hi.owner_share > 0 && hi.owner_share < 1 ? hi.owner_share : null;
    var mfi = mv && mv.colorado && +mv.colorado.median_family_income_2024;
    return own == null || !(mfi > 0) ? null : { own: own, rent: 1 - own, households: hi.households, mfi: mfi, source: mv.meta && mv.meta.source };
  }
  function rentOwnShares() {
    var UI = global.LabUI, x = UI && UI.load ? UI.load({ mv: RO_FILE }) : null;
    return rentOwnSharesFrom(x && x.data && x.data.mv);
  }
  function otherLine(other) {
    var list = [].concat(other || []).filter(function (x) { return x && x.href; });
    var a = function (x) { return 'the <a href="' + esc(x.href) + '">' + esc(x.label) + '</a>'; };
    if (!list.length) return '';
    return list.length === 1 ? ' The <a href="' + esc(list[0].href) + '">' + esc(list[0].label) + '</a> shows the other side.'
      : ' ' + a(list[0]).replace(/^t/, 'T') + ' and ' + a(list[1]) + ' show each side in detail.';
  }
  function rentOwn(o) {
    o = o || {};
    var sh = 'movers' in o ? rentOwnSharesFrom(o.movers) : rentOwnShares(), p = function (v) { return Math.round(v * 100) + '%'; };
    var PUMS = 'https://www.census.gov/programs-surveys/acs/microdata.html';
    var li = function (t, b) { return '<li><strong>' + t + '</strong> ' + b + '</li>'; };
    var who = '<ul class="ro-who">' +
      li('Some renters stay renters whatever prices do.', 'These include people who could buy but don’t want the upkeep, repairs or ties of owning, students, workers early in a job, people who expect to move within a few years, older adults who sold a home, seasonal and contract workers, and people whose housing comes with their job.') +
      li('Some want to buy, but income isn’t what stops them.', 'Down payment savings, credit history, other debts or a job too new for a loan can each block a purchase. COHO’s buyer counts look at income only and assume a 10% down payment from savings, so they count more households as ready than really are.') +
      (sh ? li('Not every household that earns enough rents by need.', esc(p(sh.rent)) + ' of Colorado households earning over the statewide median family income ($' + esc(String(Math.round(sh.mfi)).replace(/\B(?=(\d{3})+(?!\d))/g, ',')) + ', sized to the household) rent. Some choose to; some can’t afford local prices; the Census can’t say which.') +
        li(esc(p(sh.own)) + ' of Colorado households earning over that statewide median own their home.', '') : '') +
      li('A sale frees a rental only sometimes.', 'It does when the buyer rented nearby. A buyer moving in from elsewhere, or one leaving a shared home or a parent’s home, frees none.') +
      '</ul>' +
      (sh ? '<p class="metric-source">Source: <a href="' + PUMS + '">Census ACS 2020–2024 microdata (PUMS)</a>, every Colorado household, income against one statewide median family income (2024 dollars), sized to the household.</p>' : '');
    var counts = o.counts === 'buyers' ? 'counts households who could buy' : o.counts === 'both' ? 'weighs renters and owners side by side, never added together' : 'counts renters';
    return '<section class="ro-link" aria-labelledby="' + esc(o.id || 'rent-own') + '"><h2 id="' + esc(o.id || 'rent-own') + '" data-tab="Renting and buying">Renting and buying affect each other, but not one for one</h2>' +
      '<p>When buying costs far more than renting, households who would buy keep renting, and fewer rentals come open. But many renters will not buy even when they can, and many who want to buy can’t for reasons other than income. So COHO never assumes that a renter who could pay a price will buy, or that each home sold frees a rental.</p>' +
      (o.here ? '<p class="ro-here">' + o.here + '</p>' : '') +
      fold('Who moves and who stays', '', who, { level: 3, id: (o.id || 'rent-own') + '-who' }) +
      '<p class="note">This page ' + counts + '.' + otherLine(o.other) +
      ' <a href="' + esc((global.LabPlaces && global.LabPlaces.LIVE) || '') + 'methods.html#m-rent-own" rel="noopener">How COHO handles this ↗</a></p></section>';
  }
  // The same, for a section a page already drew as '<h2>Title</h2>…': its first heading becomes the fold's title.
  // Title and take are markup here, already escaped by the page that drew them.
  function foldHtml(html, take, o) {
    var m = /^\s*<(h[23])([^>]*)>([\s\S]*?)<\/\1>/.exec(html || '');
    if (!m) return html || '';
    o = o || {};
    var id = /\bid="([^"]+)"/.exec(m[2]);
    return fold(m[3], take, html.slice(m[0].length), { id: o.id || (id && id[1]), level: o.level || (m[1] === 'h3' ? 3 : 2), open: o.open });
  }
  // Open every fold around an element, so a link to something inside a fold lands on it open.
  function openAround(el) {
    for (var d = el && el.closest && el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true;
  }

  // "On this page" links keep the route in the hash and scroll to the section, so the router never
  // mistakes a section id for a page.
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest('a[data-jump]');
    if (!a) return;
    var el = document.getElementById(a.dataset.jump);
    if (!el) return;
    ev.preventDefault();
    // A guide part folded behind "Read more" opens when the contents list jumps to it.
    Array.prototype.forEach.call(el.querySelectorAll('details.g-more'), function (d) { d.open = true; });
    if (el.tagName === 'DETAILS') el.open = true;
    // A target marked data-jump-open opens its own fold too (the eight stages, from their line of stations).
    if (el.hasAttribute('data-jump-open')) { var own = el.querySelector('details'); if (own) own.open = true; }
    openAround(el);
    var clipped = el.closest('.list-clipped');
    if (clipped) unclipList(clipped);
    el.scrollIntoView({ block: 'start' });
    el.focus({ preventScroll: true });
    // The address follows the jump (audit CP-14, 17 Dec 2026: after "English" on the renter guide the address still
    // named the Spanish part, so a reload or a shared link opened Spanish). replaceState fires no hashchange, so the
    // router does not draw the page again, and Back still leaves the page, as before. Only "at" changes: the place and
    // anything else the address carries stay.
    var split = function (h) { var q = h.indexOf('?'); return [q < 0 ? h : h.slice(0, q), new URLSearchParams(q < 0 ? '' : h.slice(q + 1))]; };
    var link = split(a.getAttribute('href') || ''), now = split(location.hash || '');
    if (link[0] === now[0] && /^#\//.test(now[0]) && link[1].get('at') && global.history && global.history.replaceState) {
      now[1].set('at', link[1].get('at'));
      var next = now[0] + '?' + now[1].toString();
      if (next !== location.hash) try { global.history.replaceState(global.history.state, '', next); } catch (e) { /* a sandboxed frame may refuse; the jump still worked */ }
    }
  });

  // Long lists on the reading pages show their first few items and a "Show all" button; the rest are on the page,
  // only hidden, so search-in-page after "Show all", print and the words are unchanged. Some of these lists are
  // drawn by the live site's own modules after the page opens, so this runs whenever the page's content changes.
  // view: [[selector, items kept, noun, button label if not "Show all N noun"]]
  var LONG_LISTS = {
    legislation: [['ul.pw-list', 3, 'items']],
    guide: [['#g-ha-steps ol', 3, 'steps'], ['#g-ha-joint ol', 3, 'steps']],
    research: [['.research-cards', 4, 'briefs']],
    elections: [['#candidate-records', 1, 'races'], ['.candidate-race', 4, 'entries'], ['#on-ballot-records > section', 4, 'entries'], ['ol.milestones', 5, 'milestones']],
    'equity-pricing': [['ul.eq-law', 3, 'bills and rules'], ['ul.eq-credits', 2, 'credit types'], ['ul.eq-gaps', 3, 'items'], ['#eq-drivers', 5, '', 'Read more']],
    data: [['ul.ds-apis', 6, 'services'], ['ul.ds-groups', 4, 'groups'], ['.ds-col > ul', 6, 'entries'], ['.ds-col > ol', 6, 'entries']]
  };
  function unclipList(list) {
    list.classList.remove('list-clipped');
    var b = list.nextElementSibling;
    if (b && b.hasAttribute('data-unclip-list')) b.remove();
  }
  function clipLists() {
    var view = (location.hash.slice(2).split('?')[0].split('/')[0]) || 'home';
    var rules = LONG_LISTS[view];
    var main = document.getElementById('main');
    if (!rules || !main) return;
    rules.forEach(function (r) {
      Array.prototype.forEach.call(main.querySelectorAll(r[0]), function (list) {
        if (list.hasAttribute('data-clip-done')) return;
        list.setAttribute('data-clip-done', '');
        var items = Array.prototype.slice.call(list.children);
        if (items.length < r[1] + 2) return;
        items.forEach(function (it, i) { if (i >= r[1]) it.setAttribute('data-extra', '1'); });
        list.classList.add('list-clipped');
        var b = document.createElement('button');
        b.type = 'button';
        b.className = 'quiet show-all';
        b.setAttribute('data-unclip-list', '');
        b.textContent = r[3] || 'Show all ' + items.length + ' ' + r[2];
        b.addEventListener('click', function () { unclipList(list); });
        list.parentNode.insertBefore(b, list.nextSibling);
      });
    });
  }
  // Pages redraw when their data arrives or a box is ticked; a fold the reader opened or shut stays that way.
  var foldState = {};
  function foldKey(d) { return location.hash.slice(2).split('?')[0] + '|' + d.getAttribute('data-fold'); }
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d && d.classList && d.classList.contains('fold-sec')) foldState[foldKey(d)] = d.open;
  }, true);
  function keepFolds() {
    Array.prototype.forEach.call(document.querySelectorAll('details.fold-sec[data-fold]'), function (d) {
      var k = foldKey(d);
      if (k in foldState && d.open !== foldState[k]) d.open = foldState[k];
    });
  }
  // Sources fold (paul, 10 Nov): a run of source lines, and a section headed "Sources", sits under one "Sources"
  // line that opens on tap, but only past FOLD_OVER lines (paul, 11-10: one line doesn't need to fold, just over three). Nothing is removed: the lines stay on the page, open for printing and for a
  // link into them, and a fold the reader opened stays open when the page redraws.
  // Every source sits one tap away, shut by default (paul, 23 Nov 2026: "sources are still taking up a lot of room on
  // pages, shouldn't they be collapsed?"). Until then only runs of more than three lines folded (paul, 10 and 11 Nov),
  // and the one-line source under each card or chart (p.metric-source) never folded at all.
  var srcState = {}, FOLD_OVER = 0;
  function srcKey(i) { return location.hash.slice(2).split('?')[0] + '|' + i; }
  function srcFold(nodes, label) {
    var first = nodes[0], d = document.createElement('details');
    // "source-fold" names it as a source line for the public site's source-lines audit
    // (scripts/audit/source-lines-ratchet.mjs reads the line after a figure by its class).
    d.className = 'fold-src source-fold' + (nodes.length === 1 ? ' fold-src-1' : '');
    d.innerHTML = '<summary>' + esc(label) + '</summary>';
    first.parentNode.insertBefore(d, first);
    nodes.forEach(function (n) { d.appendChild(n); });
    return d;
  }
  // Header sorting for ordinary tables, as the public site's shared sorter gives them (js/components/table-sort.js).
  // The lab's own .data-table lists already sort and are left alone. Skipped on purpose: tables with merged cells,
  // tables inside a form (inputs), statements and schedules whose order is the meaning (data-nosort or a class
  // below), and tables under three rows. A third press puts the rows back as written. Rows with no value sort
  // last; a Total row stays at the foot.
  var NO_SORT = '.data-table, form, [data-nosort], .proj-table, .quick-pf, .statement, .waterfall, .dq-table';
  function cellText(td) { return td ? (td.getAttribute('data-v') != null ? td.getAttribute('data-v') : td.textContent).replace(/\s+/g, ' ').trim() : ''; }
  function asNumber(t) {
    if (!/\d/.test(t) || /^\d{4}-\d{2}/.test(t)) return null;
    var m = /^[^\d\-−+]*([\-−+]?[\d,]*\.?\d+)\s*(million|billion|[kKmMbB])?/.exec(t.replace(/^\(([^)]*)\)$/, '-$1'));
    if (!m) return null;
    var n = Number(m[1].replace(/,/g, '').replace('−', '-'));
    if (!isFinite(n)) return null;
    var u = (m[2] || '').toLowerCase();
    return n * (u === 'billion' || u === 'b' ? 1e9 : u === 'million' || u === 'm' ? 1e6 : u === 'k' ? 1e3 : 1);
  }
  function isBlank(t) { return t === '' || /^(—|–|-|n\/a|no value|not published|not available|unavailable)$/i.test(t); }
  // Tags out, repeated until nothing changes, so a tag split by another tag cannot survive.
  function stripTags(s) { var prev; s = String(s); do { prev = s; s = s.replace(/<[^>]*>/g, ''); } while (s !== prev); return s; }
  function sortable() {
    var main = document.getElementById('main');
    if (!main || global.LAB_SITE_SORT) return;
    Array.prototype.forEach.call(main.querySelectorAll('table:not([data-sort-seen])'), function (t) {
      // A table still filling (fewer than three rows, as when a live script adds them later) is looked at again.
      if (t.tBodies.length === 1 && t.tBodies[0].rows.length < 3 && !t.closest(NO_SORT)) return;
      t.setAttribute('data-sort-seen', '1');
      if (t.closest(NO_SORT) || !t.tHead || t.tHead.rows.length !== 1 || t.tBodies.length !== 1 || t.tBodies[0].rows.length < 3) return;
      if (t.querySelector('[colspan], [rowspan], input, select, button')) return;
      var heads = t.tHead.rows[0].cells, n = heads.length;
      // A one-column list sorts too, A to Z (the map "Show the numbers" lists of marks).
      if (n < 1 || Array.prototype.some.call(t.tBodies[0].rows, function (r) { return r.cells.length !== n; })) return;
      Array.prototype.forEach.call(t.tBodies[0].rows, function (r, i) { r.setAttribute('data-row', i); });
      Array.prototype.forEach.call(heads, function (th, i) {
        if (!th.textContent.trim()) return;
        var b = document.createElement('button');
        b.type = 'button'; b.className = 'th-sort'; b.setAttribute('data-th-sort', i);
        while (th.firstChild) b.appendChild(th.firstChild);
        th.appendChild(b); th.setAttribute('aria-sort', 'none');
      });
      t.classList.add('can-sort');
    });
  }
  if (typeof document !== 'undefined' && document.addEventListener) document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('button.th-sort');
    if (!b || global.LAB_SITE_SORT) return;
    var th = b.parentNode, t = th.closest('table'), body = t.tBodies[0], i = Number(b.getAttribute('data-th-sort'));
    var rows = Array.prototype.slice.call(body.rows);
    var vals = rows.map(function (r) { return cellText(r.cells[i]); });
    var filled = vals.filter(function (x) { return !isBlank(x); });
    var numeric = filled.length > 0 && filled.filter(function (x) { return asNumber(x) != null; }).length >= filled.length * 0.8;
    var was = th.getAttribute('aria-sort'), first = numeric ? 'descending' : 'ascending', second = numeric ? 'ascending' : 'descending';
    var dir = was === 'none' ? first : was === first ? second : 'none';
    Array.prototype.forEach.call(th.parentNode.cells, function (x) { if (x.hasAttribute('aria-sort')) x.setAttribute('aria-sort', 'none'); });
    th.setAttribute('aria-sort', dir);
    var total = function (r) { return /^(total|all|statewide|colorado)\b/i.test(cellText(r.cells[0])); };
    rows.sort(function (a, c) {
      var o = Number(a.getAttribute('data-row')) - Number(c.getAttribute('data-row'));
      if (dir === 'none') return o;
      if (total(a) !== total(c)) return total(a) ? 1 : -1;
      var x = cellText(a.cells[i]), y = cellText(c.cells[i]);
      if (isBlank(x) !== isBlank(y)) return isBlank(x) ? 1 : -1;
      if (isBlank(x)) return o;
      var d = numeric ? (asNumber(x) == null ? 1 : asNumber(y) == null ? -1 : asNumber(x) - asNumber(y)) : x.localeCompare(y, 'en', { numeric: true, sensitivity: 'base' });
      return (dir === 'ascending' ? d : -d) || o;
    });
    rows.forEach(function (r) { body.appendChild(r); });
    var say = document.getElementById('sort-status');
    if (!say) { say = document.createElement('p'); say.id = 'sort-status'; say.className = 'visually-hidden'; say.setAttribute('role', 'status'); document.body.appendChild(say); }
    say.textContent = dir === 'none' ? 'Rows back in their original order.' : 'Sorted by ' + b.textContent.trim() + ', ' + dir + '.';
  });


  // Section tabs for long pages (format review F2, paul 11-12): the same sticky tab row as the HNA chapters,
  // under the step bar, one swipeable row on a phone. A page's "On this page" list becomes the row; a long
  // page without one gets a row from its h2 headings. A page with its own tab row is left alone.
  var TAB_MIN = 3, TAB_SCREENS = 8;
  function slugId(t, used) {
    var b = 'sec-' + (t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'part'), id = b, i = 2;
    while (used[id] || document.getElementById(id)) id = b + '-' + i++;
    used[id] = 1; return id;
  }
  function tabLabel(t) { t = t.replace(/\s+/g, ' ').trim(); return t.length > 42 ? t.slice(0, 41).replace(/\s+\S*$/, '') + '…' : t; }
  // A tab row cut off at the right edge says so (fresh-eyes review, 23 Nov 2026: "Wh…" with no hint it scrolls):
  // a fade and an arrow on the edge while more tabs sit past it.
  function tabCue() {
    Array.prototype.forEach.call(document.querySelectorAll('#main nav.tabs'), function (nav) {
      var ul = nav.querySelector('ul');
      if (!ul) return;
      var set = function () { nav.classList.toggle('tabs-more', ul.scrollWidth - ul.clientWidth - ul.scrollLeft > 2); };
      if (!ul.hasAttribute('data-cue')) { ul.setAttribute('data-cue', ''); ul.addEventListener('scroll', set, { passive: true }); }
      set();
    });
  }
  if (typeof global.addEventListener === 'function') global.addEventListener('resize', function () { tabCue(); });
  function pageTabs() {
    var main = document.getElementById('main');
    if (!main || !main.querySelector('h1')) return;
    // Guides keep their side contents list until they are served from the live pages (format review F3).
    if (/^#\/guide\//.test(location.hash)) { var g = main.querySelector('.page-tabs'); if (g) g.remove(); return; }
    // The Deal calculator's sticky result strip owns that spot; a page with its own tab row keeps it, and so does the
    // deal workspace, whose chapter menu and progress row are its contents (site/fin-chapters.js).
    var own = main.querySelector('.tabs:not(.page-tabs), .quick-live, .fc-work');
    var old = main.querySelector('.page-tabs');
    if (own) { if (old) old.remove(); return; }
    var otp = main.querySelector('nav.on-this-page:not([data-tabs="headings"])'), items = [];
    // A findings list (otp-says) stays on the page as its overview; the tab row is still built from its links,
    // one tab a section, and sits under the page top.
    var says = !!(otp && otp.classList.contains('otp-says'));
    if (otp) {
      Array.prototype.forEach.call(otp.querySelectorAll('a[data-jump]'), function (a) {
        var el = document.getElementById(a.getAttribute('data-jump'));
        if (el && !items.some(function (x) { return x.id === el.id; })) items.push({ id: el.id, el: el, label: tabLabel(a.textContent) });
      });
    } else {
      if (document.documentElement.scrollHeight < TAB_SCREENS * (global.innerHeight || 800)) { if (old) old.remove(); return; }
      var used = {};
      Array.prototype.forEach.call(main.querySelectorAll('h2'), function (h) {
        if (h.closest('details, aside, figure, nav, .page-tabs, .next-box, [hidden]') || !h.textContent.trim() || h.classList.contains('visually-hidden')) return;
        var sec = h.parentNode && h.parentNode.tagName === 'SECTION' && h.parentNode.firstElementChild === h ? h.parentNode : h;
        // A line break in a heading is a space in its tab (the Free report's cover read "needsand market").
        var c = h.cloneNode(true); Array.prototype.forEach.call(c.querySelectorAll('br'), function (b) { b.replaceWith(' '); });
        var words = c.textContent.replace(/\s+/g, ' ').trim();
        if (!sec.id) sec.id = slugId(words, used);
        // A heading may name a shorter tab (data-tab), so a long heading doesn't fill the row.
        items.push({ id: sec.id, el: sec, label: tabLabel(h.getAttribute('data-tab') || words) });
      });
    }
    if (items.length < TAB_MIN) { if (old) old.remove(); return; }
    // The key holds each tab's words as well as its address: a heading renamed after the row was drawn (Elections'
    // "On the ballot" gains the election date once its data loads) redraws the row, or its tab kept the old words
    // (nothing-lost on HA #3611, 1 run in 3).
    var key = items.map(function (x) { return x.id + '=' + x.label; }).join('|');
    if (old && old.getAttribute('data-key') === key) return;
    if (old) old.remove();
    var route = location.hash.slice(2).split('?')[0];
    var nav = document.createElement('nav');
    nav.className = 'tabs page-tabs';
    nav.setAttribute('aria-label', 'Sections of this page');
    nav.setAttribute('data-key', key);
    nav.innerHTML = '<ul>' + items.map(function (x, i) {
      return '<li><a href="#/' + esc(route) + '?at=' + esc(x.id) + '" data-jump="' + esc(x.id) + '"' + (i ? '' : ' aria-current="location"') + '>' + esc(x.label) + '</a></li>';
    }).join('') + '</ul>';
    // Placed in the container that holds the page head, so the row sticks for the whole page, not one wrapper.
    var h1 = main.querySelector('h1'), at = otp && !says ? otp : items[0].el;
    while (at.parentNode && at.parentNode !== main && !at.parentNode.contains(h1)) at = at.parentNode;
    // A search that shares its row with the first section (Places) stays first; the row of tabs goes under that row.
    if (at.classList && at.classList.contains('start-row')) { at.parentNode.insertBefore(nav, at.nextSibling); } else
    at.parentNode.insertBefore(nav, at);
    if (otp && !says) otp.hidden = true;
    fitTabs(nav);
    spyTabs();
  }
  // On a laptop or wider the row keeps to one line: the tabs that do not fit go under "More sections", in page order,
  // so a page with many sections (Financials has over 30) never stacks rows of tabs over the page. A phone keeps
  // the one swipeable row. Every section stays one tap or click away.
  var MORE_FROM = 768;
  function fitTabs(nav) {
    nav = nav || document.querySelector('#main .page-tabs');
    if (!nav) return;
    var ul = nav.querySelector('ul'), more = ul && ul.querySelector(':scope > li.pt-more');
    if (!ul) return;
    if (more) {
      Array.prototype.slice.call(more.querySelectorAll('.pt-more-list > li')).forEach(function (li) { ul.insertBefore(li, more); });
      more.remove();
    }
    if ((global.innerWidth || 0) < MORE_FROM) return;
    var lis = ul.children;
    if (lis.length < 2 || lis[lis.length - 1].offsetTop === lis[0].offsetTop) return;
    more = document.createElement('li');
    more.className = 'pt-more';
    more.innerHTML = '<details><summary>More sections</summary><ul class="pt-more-list"></ul></details>';
    ul.appendChild(more);
    var list = more.querySelector('.pt-more-list'), sum = more.querySelector('summary'), top = lis[0].offsetTop;
    var fit = function () { while (more.offsetTop !== top && more.previousElementSibling) list.insertBefore(more.previousElementSibling, list.firstChild); };
    fit(); sum.textContent = 'More sections (' + list.children.length + ')'; fit();
    sum.textContent = 'More sections (' + list.children.length + ')';
    var cur = nav.querySelector('a[aria-current="location"]');
    more.classList.toggle('has-current', !!(cur && more.contains(cur)));
  }
  var fitQueued = null;
  if (typeof global.addEventListener === 'function') global.addEventListener('resize', function () {
    global.clearTimeout(fitQueued);
    fitQueued = global.setTimeout(function () { fitTabs(); spyTabs(); }, 120);
  });
  // A section picked from "More sections" closes the list; so does a click elsewhere or Escape.
  function closeMore(except) {
    Array.prototype.forEach.call(document.querySelectorAll('.page-tabs .pt-more details[open]'), function (d) { if (d !== except) d.open = false; });
  }
  document.addEventListener('click', function (ev) {
    var t = ev.target, d = t.closest && t.closest('.pt-more details');
    if (d && t.closest('.pt-more-list a')) { d.open = false; return; }
    closeMore(d);
  });
  document.addEventListener('keydown', function (ev) {
    if (ev.key !== 'Escape') return;
    var d = document.querySelector('.page-tabs .pt-more details[open]');
    if (d) { d.open = false; d.querySelector('summary').focus(); }
  });
  // The tab for the section being read is marked, and on a phone scrolled into view in the row.
  // A tab the reader picks stays marked until they scroll on, even when its section sits too low to reach the top.
  var spyQueued = false, picked = null;
  document.addEventListener('click', function (ev) {
    var a = ev.target.closest && ev.target.closest('.page-tabs a[data-jump]');
    if (!a) return;
    // The slim step bar can appear as the page scrolls, after the browser placed the section: clear it again.
    global.setTimeout(function () {
      var el = document.getElementById(a.getAttribute('data-jump')), nav = a.closest('.page-tabs');
      if (el && nav) { var gap = el.getBoundingClientRect().top - nav.getBoundingClientRect().bottom - 8; if (gap < 0) global.scrollBy({ top: gap, behavior: 'instant' }); }
      picked = { a: a, y: global.scrollY }; markTab(a);
    }, 150);
  });
  function markTab(cur) {
    var nav = cur && cur.closest('.page-tabs');
    if (!nav) return;
    Array.prototype.forEach.call(nav.querySelectorAll('a[aria-current]'), function (a) { if (a !== cur) a.removeAttribute('aria-current'); });
    if (cur.getAttribute('aria-current') !== 'location') {
      cur.setAttribute('aria-current', 'location');
      var ul = nav.querySelector('ul');
      if (ul && ul.scrollWidth > ul.clientWidth) ul.scrollLeft = Math.max(0, cur.parentNode.offsetLeft - 16);
    }
    var more = nav.querySelector('.pt-more');
    if (more) more.classList.toggle('has-current', more.contains(cur));
  }
  function spyTabs() {
    spyQueued = false;
    var nav = document.querySelector('#main .page-tabs');
    if (!nav) return;
    if (picked && picked.a.isConnected && Math.abs(global.scrollY - picked.y) < 60) return;
    picked = null;
    var cs = global.getComputedStyle(document.documentElement), px = function (n) { return parseFloat(cs.getPropertyValue(n)) || 0; };
    var line = px('--hdr-h') + px('--sp-top') + nav.getBoundingClientRect().height + 24, cur = null;
    Array.prototype.forEach.call(nav.querySelectorAll('a[data-jump]'), function (a) {
      var el = document.getElementById(a.getAttribute('data-jump'));
      if (el && el.getClientRects().length && el.getBoundingClientRect().top <= line) cur = a;
    });
    markTab(cur || nav.querySelector('a[data-jump]'));
  }
  if (typeof global.addEventListener === 'function') global.addEventListener('scroll', function () { if (!spyQueued) { spyQueued = true; (global.requestAnimationFrame || setTimeout)(spyTabs); } }, { passive: true });

  // A source that fits on one line stays as it is: a "Source" toggle would take the same room and hide it behind a
  // click (paul, 23 Nov: "some drop down menus are just one line? ... not great"). Longer ones fold. Measured as laid
  // out, so a line that wraps on a phone folds there and not on a laptop; a line not laid out yet (0 tall) is left.
  function oneLine(p) {
    var h = p.getBoundingClientRect().height;
    if (!h) return false;   // not laid out (inside a shut fold): fold it; unfoldShort looks again when it shows
    var cs = global.getComputedStyle(p), lh = parseFloat(cs.lineHeight);
    if (!(lh > 0)) lh = parseFloat(cs.fontSize) * 1.4;
    return h - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0) < lh * 1.6;
  }
  // A fold that opens shows the sources inside it for the first time: a single one that fits on one line comes out of
  // its "Source" toggle there and then.
  function unfoldShort(root) {
    Array.prototype.forEach.call(root.querySelectorAll('details.fold-src-1'), function (d) {
      if (!d.getClientRects().length || d.open) return;
      var p = d.querySelector('p.source-line, p.metric-source, div.source-line');
      if (!p || d.querySelector('.source-note')) return;
      d.open = true;
      var short = oneLine(p);
      d.open = false;
      if (short) { d.parentNode.insertBefore(p, d); d.parentNode.removeChild(d); }
    });
  }
  document.addEventListener('toggle', function (e) {
    var d = e.target;
    if (d && d.open && d.tagName === 'DETAILS' && !d.classList.contains('fold-src')) unfoldShort(d);
  }, true);
  function foldSources() {
    var main = document.getElementById('main');
    if (!main) return;
    var made = [];
    Array.prototype.forEach.call(main.querySelectorAll('p.source-line'), function (p) {
      if (p.closest('details.fold-src, .print-only, summary')) return;
      var prev = p.previousElementSibling;
      if (prev && prev.classList.contains('source-line')) return; // handled with the first line of its run
      var run = [p];
      for (var n = p.nextElementSibling; n && n.classList.contains('source-line'); n = n.nextElementSibling) run.push(n);
      // Inside a tool's form the source stays beside its input, as before (runs of more than three still fold).
      // A note that explains the source (class "source-note", right after it) folds in with it, so a long method note
      // does not sit open under a shut "Source" (paul, 23 Nov: "source drop downs aren't working").
      var notes = [];
      for (var m = run[run.length - 1].nextElementSibling; m && m.classList.contains('source-note'); m = m.nextElementSibling) notes.push(m);
      if (run.length === 1 && !notes.length && oneLine(p)) return;
      if (run.length + notes.length > (p.closest('form') ? 3 : FOLD_OVER)) made.push(srcFold(run.concat(notes), run.length === 1 ? 'Source' : 'Sources (' + run.length + ')'));
    });
    // The source under a card, chart or figure: a small "Source" that opens to the same line, link and date.
    Array.prototype.forEach.call(main.querySelectorAll('p.metric-source, div.source-line'), function (p) {
      if (p.closest('details.fold-src, .print-only, summary, form') || !p.textContent.trim() || oneLine(p)) return;
      made.push(srcFold([p], 'Source'));
    });
    Array.prototype.forEach.call(main.querySelectorAll('h2, h3'), function (h) {
      if (!/^(sources?|data sources|methodology and data sources)\b/i.test(h.textContent.trim()) || h.closest('details, summary')) return;
      var rest = [];
      for (var n = h.nextElementSibling; n && !/^H[12]$/.test(n.tagName) && !(n.tagName === h.tagName); n = n.nextElementSibling) rest.push(n);
      // Count the lines a reader sees: list items, else paragraphs.
      var lines = rest.reduce(function (t, n) { var li = n.querySelectorAll ? n.querySelectorAll('li').length : 0; return t + (li || (n.tagName === 'P' ? 1 : 0)); }, 0);
      if (lines <= (h.closest('form') ? 3 : FOLD_OVER)) return;
      var d = srcFold(rest, h.textContent.trim());
      d.classList.add('fold-src-sec');
      d.insertBefore(h, d.firstChild.nextSibling);
      h.classList.add('fold-src-head');
      made.push(d);
    });
    Array.prototype.forEach.call(main.querySelectorAll('details.fold-src'), function (d, i) {
      var k = srcKey(i);
      if (k in srcState) d.open = srcState[k];
      if (!d.hasAttribute('data-src-i')) { d.setAttribute('data-src-i', i); d.addEventListener('toggle', function () { srcState[srcKey(+d.getAttribute('data-src-i'))] = d.open; }); }
    });
    return made.length;
  }
  // A page opened at ?at=<id> scrolls to that target, opening the fold it sits in, once per address.
  var atDone = '', atTime = 0, atMoved = false;
  function openAt() {
    var h = location.hash, i = h.indexOf('?');
    if (i < 0) return;
    var id = new URLSearchParams(h.slice(i + 1)).get('at'), el = id && document.getElementById(id);
    if (!el) return;
    // Charts above the target draw after it is found and push it down, so for a few seconds each redraw brings it
    // back into view, until the reader scrolls on their own.
    if (atDone === h) {
      if (atMoved || Date.now() - atTime > 4000 || Math.abs(el.getBoundingClientRect().top) < 80) return;
    } else { atDone = h; atTime = Date.now(); atMoved = false; }
    if (el.closest('details:not([open])')) openAround(el);
    // A summary card links to its home's section (duplicates batch 2), so the target is brought into view whether or
    // not it sat in a fold.
    el.scrollIntoView({ block: 'start' });
  }
  if (typeof global.addEventListener === 'function') ['wheel', 'touchstart', 'keydown'].forEach(function (t) { global.addEventListener(t, function () { atMoved = true; }, { passive: true }); });
  // Printing opens every section fold, and closes again afterwards the ones the reader had shut.
  var printOpened = [];
  if (typeof global.addEventListener === 'function') {
    global.addEventListener('beforeprint', function () {
      // A print is the whole page: section and source folds, a guide's folded parts, and each chart's table of numbers, whether or not
      // the reader had opened them. (Long lists print every row through CSS; see shell.css.)
      printOpened = Array.prototype.filter.call(document.querySelectorAll('details.fold-sec:not([open]), details.fold-src:not([open]), details.kit-fold:not([open]), details.lw-howf:not([open]), details.hf-whyd:not([open]), details.viz-data:not([open]), .guide-body details:not([open])'), function (d) { d.open = true; return true; });
    });
    global.addEventListener('afterprint', function () { printOpened.forEach(function (d) { d.open = false; }); printOpened = []; });
  }
  if (typeof MutationObserver !== 'undefined') {
    var clipQueued = false;
    new MutationObserver(function () {
      // Sources fold before the browser lays the page out, so a redraw never shifts the reader's place.
      foldSources();
      sortable();
      pageTabs();
      keepFolds();
      tabCue();
      if (clipQueued) return;
      clipQueued = true;
      (global.requestAnimationFrame || setTimeout)(function () { clipQueued = false; clipLists(); openAt(); relookShort(); });
    }).observe(document.getElementById('main') || document.body, { childList: true, subtree: true });
  }
  // A one-line source measured before its view was laid out (no height yet) was folded to "Source" by foldSources, and
  // only a fold opened around it ever looked again, so a source outside any fold stayed folded on some loads and not on
  // others (the nothing-lost gate saw 61 then 62 "Source" folds on the same deep-dive view, HA #3493). Once the page is
  // laid out, look again at every shut one-line fold that now shows; unfoldShort skips any still hidden, and they are
  // looked at on the next redraw or when a fold around them opens.
  function relookShort() { var main = document.getElementById('main'); if (main) unfoldShort(main); }
  if (typeof global.addEventListener === 'function') global.addEventListener('load', function () { (global.requestAnimationFrame || setTimeout)(relookShort); });
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) document.fonts.ready.then(function () { (global.requestAnimationFrame || setTimeout)(relookShort); });

  // Print or save as PDF (the browser's print dialog, with the print rules in templates.css), and Word, the way the
  // live working paper offers it (js/components/working-paper-download.js): the page's own HTML handed to Word as .doc.
  // o.pdf: the kind named on the PDF's cover ("Guide"). Download PDF (paul, 4 Dec 2026: "allow each research page to
  // have a download, all downloads should have a cohoanalytics logo") is the public site's own text PDF with the
  // COHO Analytics logo (js/components/page-pdf.js and coho-brand.js from the pinned copy, loaded on first use).
  function printBar(o) {
    o = o || {};
    return '<div class="actions print-bar" role="group" aria-label="Save this page">' +
      (o.pdf ? '<button type="button" class="button-link" data-lab-pdf="' + esc(o.pdf) + '">Download PDF</button>' : '') +
      '<button type="button" class="button-link secondary" data-lab-print>' + (o.pdf ? 'Print' : 'Print or save as PDF') + '</button>' +
      (o.word ? '<button type="button" class="button-link secondary" data-lab-word="' + esc(o.word) + '">Download Word (.doc)</button>' : '') +
      (o.pdf ? '<span class="page-pdf-status" role="status" aria-live="polite"></span>' : '') + '</div>';
  }
  var PDF_SCRIPTS = ['js/components/coho-brand.js', 'js/components/page-pdf.js'];
  // Vendored scripts loaded on first use, in order; a script whose global is already there is skipped.
  var LOADED = { 'js/components/coho-brand.js': 'CohoBrand', 'js/components/page-pdf.js': 'CohoPagePdf' };
  function loadScripts(files) {
    return files.reduce(function (p, f) {
      return p.then(function () {
        if (LOADED[f] && global[LOADED[f]]) return;
        return new Promise(function (resolve, reject) {
          var el = global.document.createElement('script');
          el.src = (global.LAB_VENDOR || '') + f; el.onload = resolve;
          el.onerror = function () { reject(new Error('could not load ' + f)); };
          global.document.head.appendChild(el);
        });
      });
    }, Promise.resolve());
  }
  function loadPdfTools() {
    if (global.CohoPagePdf) return Promise.resolve(global.CohoPagePdf);
    return loadScripts(PDF_SCRIPTS).then(function () { if (!global.CohoPagePdf) throw new Error('PDF tools missing'); return global.CohoPagePdf; });
  }
  // The brand helper alone (logo strip on images). Resolves with null when it cannot load, so a download still happens.
  function loadBrand() {
    var B;
    return loadScripts(PDF_SCRIPTS.slice(0, 1)).then(function () {
      B = global.CohoBrand;
      return B && B.ready ? B.ready() : null;
    }).then(function (im) {
      // CohoBrand decodes its logo after ready() resolves; decode the same image here, queued behind its own, so the strip has it.
      if (!B) return null;
      return new Promise(function (resolve) {
        if (!im || !im.logo || !global.Image) { resolve(B); return; }
        var img = new global.Image(), done = function () { setTimeout(function () { resolve(B); }, 0); };
        img.onload = done; img.onerror = done; img.src = im.logo;
      });
    }, function () { return null; });
  }
  // Every CSV a visitor downloads ends with the same two COHO lines the public site's files carry (CohoBrand.csvTail).
  //   Synchronous, so it needs no script: it uses CohoBrand when loaded and the same words when not. Adds them once.
  var CSV_MARK = 'Source: COHO Analytics (cohoanalytics.com)';
  function pageTitle() {
    var h = global.document && global.document.querySelector('main h1');
    return h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
  }
  function isoToday() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }
  function brandCsv(text, o) {
    o = o || {};
    var t = String(text == null ? '' : text);
    if (t.indexOf(CSV_MARK) !== -1) return t;
    var title = o.title != null ? o.title : pageTitle();
    if (global.CohoBrand && global.CohoBrand.csvAppend) return global.CohoBrand.csvAppend(t, { title: title, original: o.original });
    var eol = /\r\n/.test(t) ? '\r\n' : '\n';
    if (t && !/\n$/.test(t)) t += eol;
    var cell = function (v) { return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
    return t + eol + cell(CSV_MARK + (title ? ', \u201C' + title + '\u201D' : '')) + eol +
      cell('Downloaded ' + isoToday() + '.' + (o.original ? ' Original data: ' + o.original + '.' : '')) + eol;
  }
  // CSV links built as data: URLs (charts, place lists, comparisons, awards) gain the lines as they are tapped.
  if (global.document) global.document.addEventListener('click', function (ev) {
    var a = ev.target && ev.target.closest && ev.target.closest('a[download][href^="data:text/csv"]');
    if (!a) return;
    var href = a.getAttribute('href'), i = href.indexOf(',');
    try { a.setAttribute('href', href.slice(0, i + 1) + encodeURIComponent(brandCsv(decodeURIComponent(href.slice(i + 1))))); } catch (e) { /* keep the plain file */ }
  }, true);
  function downloadPdf(b) {
    var status = b.parentElement && b.parentElement.querySelector('.page-pdf-status');
    var say = function (t) { if (status) status.textContent = t; };
    var root = global.document.querySelector('main') || global.document.body, h1 = root.querySelector('h1');
    b.disabled = true; say('Making the PDF\u2026');
    return loadPdfTools().then(function (P) {
      return P.download({ root: root, title: h1 ? h1.textContent.trim() : global.document.title, kind: b.getAttribute('data-lab-pdf') || 'Guide',
        url: String(global.location.href).split('#')[0].replace(/^https?:\/\//, '') + (global.location.hash || '') });
    }).then(function () { say('PDF downloaded.'); }, function (e) {
      say('The PDF could not be made here (' + ((e && e.message) || 'error') + '). Use Print, then Save as PDF.');
    }).then(function () { b.disabled = false; setTimeout(function () { say(''); }, 6000); });
  }
  if (global.document) global.document.addEventListener('click', function (ev) {
    var b = ev.target.closest && ev.target.closest('[data-lab-print],[data-lab-word],[data-lab-pdf]');
    if (!b) return;
    if (b.hasAttribute('data-lab-pdf')) { downloadPdf(b); return; }
    if (b.hasAttribute('data-lab-print')) { global.print(); return; }
    var main = global.document.querySelector('main') || global.document.body, clone = main.cloneNode(true);
    clone.querySelectorAll('.print-bar, button, script, nav, .viz-data, svg.viz-p').forEach(function (n) { n.remove(); });
    var title = (global.document.querySelector('main h1') || {}).textContent || global.document.title;
    var html = '<html><head><meta charset="utf-8"><title>' + esc(title) + '</title></head><body>' + clone.innerHTML + '</body></html>';
    var url = URL.createObjectURL(new Blob(['﻿', html], { type: 'application/msword' })), a = global.document.createElement('a');
    a.href = url; a.download = b.getAttribute('data-lab-word') + '.doc'; global.document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  });

  // Gemini round 15, pick 1 (paul 11-05): a deal result's colour matches its news, with an icon and words so colour
  // is never the only signal. A gap under 5% of total development cost is "small"; the line is ours to change here.
  var SMALL_GAP = 0.05;
  function gapTone(gap, tdc) {
    if (gap == null || !isFinite(gap)) return '';
    if (gap <= 0) return 'ok';
    return isFinite(tdc) && tdc > 0 && gap / tdc < SMALL_GAP ? 'small' : 'large';
  }
  var TONES = { ok: ['\u2713', 'Fully funded'], small: ['!', 'Small gap, under 5% of cost'], large: ['\u2715', 'Large gap, 5% of cost or more'] };
  function toneBadge(tone) {
    var t = TONES[tone]; if (!t) return '';
    return '<p class="tone-badge tone-' + tone + '" data-tone="' + tone + '"><span class="tone-i" aria-hidden="true">' + t[0] + '</span>' + esc(t[1]) + '</p>';
  }

  // Gemini round 16, pick 2 (paul 11-05; tightened 11-06): alt text for a main graphic is its finding plus its
  // source, under 125 characters. The source is dropped before the finding is ever cut.
  var ALT_MAX = 125;
  function alt(finding, src) {
    var tidy = function (t) { return String(t || '').replace(/[.\s;,]+$/, ''); };
    var f0 = tidy(finding);
    // Shorter readings of a long finding: its first clause, then without the bracketed detail.
    var tries = [f0, tidy(f0.split('; ')[0]), tidy(f0.split('; ')[0].replace(/ \([^)]*\)/g, ''))];
    for (var i = 0; i < tries.length; i++) {
      var f = tries[i], full = f + '. Source: ' + src + '.', mid = f + '. ' + src + '.';
      if (full.length <= ALT_MAX) return full;
      if (mid.length <= ALT_MAX) return mid;
    }
    for (i = 0; i < tries.length; i++) if (tries[i].length < ALT_MAX) return tries[i] + '.';
    var cut = f0.slice(0, ALT_MAX - 1); return cut.slice(0, cut.lastIndexOf(' ')) + '\u2026';
  }

  // The owner gap (paul, 16 Nov: "go owner gap with B25119"). The income it takes to buy a home of a given value,
  // from the public site's own engine (js/hna/hna-ownership-need.js incomeNeededForHomeValue, which uses
  // js/hna/ownership-finance.js: Freddie Mac PMMS 30-year rate, 30 years, 10% down, 30% of income, tax,
  // insurance and PMI), and the income a rent takes at 30% of income. Owner and renter incomes are ACS B25119.
  // There is no "homes short for buyers" count: occupied homes are not for sale, so that screen reads 0 almost
  // everywhere (proposal: cutover/owner-gap-2026-11-16).
  function ownerGap(value, rent) {
    var O = global.HNAOwnershipNeed, F = global.OwnershipFinance;
    var need = O && value > 0 ? O.incomeNeededForHomeValue(value) : null;
    var a = O && O.CONSTANTS ? O.CONSTANTS.affordabilityAssumptions || {} : {}, r = F && F.MORTGAGE_RATE;
    return { buy: need > 0 ? Math.round(need / 100) * 100 : null, rent: rent > 0 ? Math.round(rent * 12 / 0.3 / 100) * 100 : null,
      rate: r ? r.rateAnnual : a.pmms30YearRate, week: weekOf(r ? r.week : a.pmmsDate),
      rateSource: r ? r.source : a.pmmsSource, down: a.downPaymentRate != null ? a.downPaymentRate : a.downPaymentPct };
  }
  // The gap between an income it takes (rounded to $100) and a median income, to the same $100.
  function short(need, have) { return need > 0 && have > 0 && need > have ? Math.round((need - have) / 100) * 100 : 0; }
  function weekOf(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso || '');
    return m ? ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'][+m[2] - 1] + ' ' + (+m[3]) + ', ' + m[1] : (iso || '');
  }
  var B25119_URL = 'https://data.census.gov/table/ACSDT5Y2024.B25119';


  // ---- Picture kit (visual redesign, paul 4 Dec 2026: "more graphic flow charts", "go with your picks") ----------
  // Shared parts that draw what a page already says in a "first, then, finally" paragraph or a list of look-alike links.
  // Display only: each takes the page's own words, figures and sources, so a drawing never states a new fact.
  // flow: stations on a line (a column on phones). steps: [{ title, text, html, src: [label, href], href, jump }]; html is trusted
  // markup the caller builds (a dot count, a link). The figure keeps every source under it, small and linked.
  function flow(o) {
    var steps = o.steps || [];
    return '<figure class="kit-flow"' + (o.id ? ' id="' + esc(o.id) + '"' : '') + ' aria-labelledby="' + esc(o.id || 'kf') + '-t">' +
      '<p class="kit-flow-t" id="' + esc(o.id || 'kf') + '-t">' + esc(o.title) + '</p><ol class="kit-flow-steps" style="--n:' + steps.length + '">' +
      steps.map(function (s, i) {
        return '<li><span class="kit-flow-n" aria-hidden="true">' + (i + 1) + '</span><div class="kit-flow-b"><b>' + (s.href ? '<a href="' + esc(s.href) + '"' + (s.jump ? ' data-jump="' + esc(s.jump) + '"' : '') + '>' + esc(s.title) + '</a>' : esc(s.title)) + '</b>' +
          (s.text ? '<span>' + esc(s.text) + '</span>' : '') + (s.html || '') +
          (s.src ? '<a class="kit-flow-src" href="' + esc(s.src[1]) + '" target="_blank" rel="noopener">' + esc(s.src[0]) + '</a>' : '') + '</div></li>';
      }).join('') + '</ol>' + (o.source ? '<figcaption class="metric-source">' + o.source + '</figcaption>' : '') + '</figure>';
  }
  // Phone numbers a phone can call (audit CL-J09, 11 Dec 2026: none on Housing help or the renter guide could be tapped).
  // tel(text): escaped text with each US number, or 2-1-1, made a tel: link; telLinks(root): the same over a drawn page's
  // words, outside any link, button or form field. The words shown stay exactly as written.
  var TEL = /(?:\b1[-. ])?(?:\(\d{3}\) ?|\b\d{3}[-. ])\d{3}[-. ]\d{4}\b|\b2-1-1\b/g;
  function telHref(n) {
    var d = n.replace(/\D/g, '');
    return 'tel:' + (d === '211' ? '211' : '+1' + d.slice(-10));
  }
  function tel(text) {
    return String(text || '').replace(TEL, function (n) { return '<a class="tel" href="' + telHref(n) + '">' + n + '</a>'; });
  }
  function telLinks(root) {
    if (!root || !root.ownerDocument) return;
    var doc = root.ownerDocument, w = doc.createTreeWalker(root, 4), nodes = [], n;
    while ((n = w.nextNode())) { TEL.lastIndex = 0; if (TEL.test(n.nodeValue)) nodes.push(n); }
    nodes.forEach(function (node) {
      var par = node.parentNode;
      if (!par || (par.closest && par.closest('a, button, code, pre, textarea, select, option, script, style'))) return;
      var text = node.nodeValue, last = 0, frag = doc.createDocumentFragment(), m;
      TEL.lastIndex = 0;
      while ((m = TEL.exec(text))) {
        if (m.index > last) frag.appendChild(doc.createTextNode(text.slice(last, m.index)));
        var a = doc.createElement('a'); a.className = 'tel'; a.href = telHref(m[0]); a.textContent = m[0];
        frag.appendChild(a); last = m.index + m[0].length;
      }
      if (last < text.length) frag.appendChild(doc.createTextNode(text.slice(last)));
      par.replaceChild(frag, node);
    });
  }
  // A drawn count: one dot per item, the first `on` filled, with the count in words beside it for screen readers.
  function dots(n, on, label) {
    var out = '<span class="kit-dots" role="img" aria-label="' + esc(label || (on + ' of ' + n)) + '">';
    for (var i = 0; i < n; i++) out += '<i' + (i < on ? ' class="on"' : '') + '></i>';
    return out + '</span>';
  }
  // A fork of big choices, each with a drawn icon: [{ icon, title, text, href, jump }].
  function choices(items, label) {
    var I = global.LabIcon;
    return '<ul class="kit-choices" aria-label="' + esc(label || 'Choose one') + '">' + items.map(function (c) {
      return '<li><a href="' + esc(c.href) + '"' + (c.jump ? ' data-jump="' + esc(c.jump) + '"' : '') + '>' + (I ? I.svg(c.icon, 'kit-ic') : '') +
        '<span class="kit-choice-t">' + esc(c.title) + '</span><span class="kit-choice-d">' + esc(c.text) + '</span></a></li>';
    }).join('') + '</ul>';
  }

  // "An 85-home project", "an 11-home project", "a 60-home project": the article as the number is said aloud
  // (how-to walk, 28 Dec 2026: the capture answer read "A 85-home project").
  function aAn(n) {
    var d = String(Math.round(Math.abs(+n) || 0));
    var an = d.charAt(0) === '8' || ((d.length === 2 || d.length === 5) && /^1[18]/.test(d));
    return an ? 'An' : 'A';
  }
  global.LabTpl = { TEMPLATES: TEMPLATES, summary: summary, ownerGap: ownerGap, short: short, B25119_URL: B25119_URL, newest: newest, stamp: stamp, means: means, terms: terms, firstTerms: firstTerms, whoFor: whoFor, alt: alt, ALT_MAX: ALT_MAX, gapTone: gapTone, toneBadge: toneBadge, crumbs: crumbs, trail: trail, head: head, withLead: withLead, factStrip: factStrip, onThisPage: onThisPage, pageTabs: pageTabs, next: next, seg: seg, source: source, fold: fold, foldHtml: foldHtml, openAround: openAround, printBar: printBar, loadPdfTools: loadPdfTools, loadBrand: loadBrand, brandCsv: brandCsv, foldSources: foldSources, sortable: sortable, flow: flow, dots: dots, choices: choices, tel: tel, telLinks: telLinks, aAn: aAn, rentOwn: rentOwn };
})(window);
