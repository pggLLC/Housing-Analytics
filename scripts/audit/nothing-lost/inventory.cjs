// inventory.cjs (nothing-lost gate): strict "nothing lost" inventory. Crawls every same-site page and hub route reachable from the sitemap and the
// hub landings, at 390 and 1280, with every fold opened and every "show all" / collapsed control expanded, plus named
// extra states (full calculator opened, for-sale mode, Home with and without a town). Records, per view, every link
// (with destination), download, button (text or screen-reader name, with context for unnamed ones), field, drop-down
// choice, group label, caption, column heading, heading h1-h6, fold, table (with its column headings), chart, map, image.
// Usage: node inventory.cjs <base-url> <out.json> [--routes routes.txt] [--max N] [--par 6]
const { chromium } = require('playwright'); const fs = require('fs');
const args = process.argv.slice(2); const BASE = args[0].replace(/\/$/, '') + '/'; const OUT = args[1];
const opt = (k, d) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : d; };
const MAX = +opt('--max', 4000), PAR = +opt('--par', 6), ROUTES = opt('--routes', null), WIDTHS = (opt('--widths', '390,1280')).split(',').map(Number);
const SAMPLE = opt('--sample', '0867280');
// Extra states: [regex on the route, state name, steps]. A step clicks the first visible control whose text matches.
// The step bar's Rentals | Homes for sale switch ([data-sp-tenure], lab #694) opens the other kind's page, so a step
// never presses it: the for-sale states mean the page's own switch, as they did before the step bar had one.
const STATES = [
  [/^deal-calculator\.html/, 'full-open', [/open the full calculator|full pro forma|show every input/i]],
  [/^deal-hub\.html#\/deal-calculator/, 'for-sale', [/^homes for sale$/i]],
  [/^deal-hub\.html#\/market/, 'pick-map', [/pick on the map/i]],
  // added for the audit thread's states (20 Dec 21:06Z)
  [/^deal-calculator\.html/, 'full-open-for-sale', [/open the full calculator|full pro forma|show every input/i, /homes for sale|^for sale$/i]],
  [/^deal-calculator\.html/, 'full-open-recalc', [/open the full calculator|full pro forma|show every input/i, { fill: /units|number of homes|homes/i, value: '40' }]],
  [/^deal-hub\.html#\/deal-calculator/, 'recalc', [{ fill: /units|number of homes|homes/i, value: '40' }]],
  [/^deal-hub\.html#\/market/, 'unknown-address', [{ fill: /address/i, value: '1 Nowhere Road, Nowhere CO', enter: true }]],
  [/^(|#\/\?town=\d+|[a-z-]+-hub\.html)$/, 'search-no-match', [{ fill: /search/i, value: 'zzqxv', enter: true }], 1280],
  [/^(|#\/\?town=\d+|[a-z-]+-hub\.html)$/, 'search-no-match', [/^menu$/i, { fill: /search/i, value: 'zzqxv', enter: true }], 390],
  [/^places-hub\.html$|^$/, 'town-no-match', [{ fill: /town|county|place/i, value: 'Zzqxville' }]],
  [/^(|#\/\?town=\d+|[a-z-]+-hub\.html|deal-calculator\.html.*|places\/\d+\.html)$/, 'menu-open', [/^(menu|open menu|☰)$/i], 390],
];
function norm(u, keepGeo) {
  // one sample town for every place-specific route found by crawling; a route given in --routes keeps its town
  // (routes.txt lists Lake City and Chaffee County views beside Salida); drop tracking-free query noise
  try {
    const x = new URL(u, BASE); if (x.origin + '/' !== new URL(BASE).origin + '/' && !u.startsWith(BASE)) return null;
    let p = x.pathname.replace(/^\//, '') + x.search; let h = x.hash || '';
    if (!keepGeo) p = p.replace(/geoid=\d{5,7}/, 'geoid=' + SAMPLE);
    p = p.replace(/\?$/, '');
    if (!keepGeo) h = h.replace(/([?&](g|town|geoid)=)\d{5,7}/g, '$1' + SAMPLE).replace(/\/place\/\d{5,7}/, '/place/' + SAMPLE).replace(/\/plan\/\d{5,7}/, '/plan/' + SAMPLE);
    if (/\.(csv|pdf|xlsx|json|md|zip|geojson|png|jpg|svg|xml|txt)$/i.test(x.pathname)) return null;
    if (h === '#' || /^#(main|content|top)/.test(h)) h = '';
    if (h && !h.startsWith('#/')) h = '';
    h = h.replace(/([?&])at=[^&]*&?/, '$1').replace(/[?&]$/, '');  // ?at= only scrolls to a section of the same view
    return p + h;
  } catch (e) { return null; }
}
const collect = () => {
  const T = s => (s || '').replace(/\s+/g, ' ').trim();
  const chrome = el => !!el.closest('header,footer,.site-header,.site-footer,[role=banner],[role=contentinfo]');
  const ctxOf = el => { const th = el.closest('th'); if (th) { const t = th.closest('table'); return 'col:' + T(th.textContent).slice(0, 40) + '@' + T((t && t.caption && t.caption.textContent) || '').slice(0, 40); }
    let p = el; for (let i = 0; i < 400 && p; i++) { p = p.previousElementSibling || p.parentElement; if (p && /^H[1-6]$/.test(p.tagName)) return 'h:' + T(p.textContent).slice(0, 50); } return ''; };
  const inFold = el => { let p = el.parentElement, d = 0; while (p) { if (p.tagName === 'DETAILS' && p.getAttribute('data-was-open') !== '1') d++; p = p.parentElement; } return d; };
  // shown = laid out AND not hidden by visibility, opacity or content-visibility on it or an ancestor
  const seen = el => el.getClientRects().length > 0 && (typeof el.checkVisibility !== 'function' || el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true, contentVisibilityAuto: true }));
  // a canvas chart's marks: data points of a Chart.js chart, otherwise painted cells on a 32x32 sample of the canvas
  const canvasMarks = cv => { try { const C = window.Chart; const ch = C && C.getChart && C.getChart(cv);
      if (ch && ch.data) return (ch.data.datasets || []).reduce((n, d) => n + ((d && d.data) || []).filter(v => v !== null && v !== undefined).length, 0);
      if (!cv.width || !cv.height) return 0; const g = document.createElement('canvas'); g.width = g.height = 32; const x = g.getContext('2d');
      x.drawImage(cv, 0, 0, 32, 32); const px = x.getImageData(0, 0, 32, 32).data; let n = 0; for (let i = 3; i < px.length; i += 4) if (px[i] > 0) n++; return n;
    } catch (e) { return 0; } };
  // The site glossary (js/glossary.js) puts a definition after the first visible use of a term in each section, in a
  // .gl-tooltip-popup kept display:none until hover. Which use gets it depends on what was showing when the glossary
  // swept, and a hidden element's text falls back to textContent, which includes the popup. So one message was
  // recorded as "CHFA's rent" on one load and "CHFAColorado Housing and Finance Authority..." on the next (HA #3493,
  // #dq-need-county). Names are read with the popups set aside, and the popups are put back once the page is read.
  const tips = [...document.querySelectorAll('.gl-tooltip-popup')].map(el => { const mark = document.createComment('gl-tip'); el.replaceWith(mark); return [mark, el]; });
  try { return collectAll(); } finally { for (const [mark, el] of tips) mark.replaceWith(el); }
  function collectAll() {
  const out = []; const push = (kind, el, name, extra) => { out.push(Object.assign({ kind, name: T(name).slice(0, 140), chrome: chrome(el), fold: inFold(el), shown: seen(el) }, extra || {})); };
  const isDl = (a, href) => a.hasAttribute('download') || /^data:|^blob:/.test(href) || /\.(csv|pdf|xlsx|json|md|zip|geojson)(\?|#|$)/i.test(href);
  for (const a of document.querySelectorAll('a[href]')) { const href = a.getAttribute('href') || ''; const nm = T(a.innerText || a.textContent) || a.getAttribute('aria-label') || a.title || '';
    push(isDl(a, href) ? 'download' : 'link', a, nm, { dest: href.startsWith('data:') ? '(data)' : href.slice(0, 220), aria: a.getAttribute('aria-label') || '', ctx: nm ? '' : ctxOf(a) }); }
  for (const b of document.querySelectorAll('button,[role=button]:not(a),input[type=button],input[type=submit],input[type=reset],[role=tab]:not(a):not(button)')) {
    const nm = T(b.innerText || b.value || b.textContent) || b.getAttribute('aria-label') || b.title || '';
    push(/^(download|export|print|copy link|share|save as pdf)|\b(csv|pdf|excel|json|deal file)\b/i.test(nm) ? 'download' : 'button', b, nm, { aria: b.getAttribute('aria-label') || '', ctx: ctxOf(b) }); }
  for (const e of document.querySelectorAll('input:not([type=button]):not([type=submit]):not([type=reset]):not([type=hidden]),select,textarea')) {
    const lab = T((e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute('aria-label') || e.getAttribute('placeholder') || e.name || e.id || '');
    push('field', e, lab, { type: e.type || e.tagName.toLowerCase(), ctx: lab ? '' : ctxOf(e) });
    if (e.tagName === 'SELECT') for (const o of e.options) push('option', o, o.textContent, { of: lab.slice(0, 50) });
    if (e.list && e.list.options) for (const o of e.list.options) if (e.list.options.length <= 60) push('option', o, o.value || o.textContent, { of: lab.slice(0, 50) }); }
  for (const h of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role=heading]')) push('heading', h, h.textContent, { tag: h.tagName });
  // A fold records the text blocks inside it (as short hashes), and each view records the text blocks that sit outside
  // any fold. When a fold is taken away but its words now stand on the page as plain text (lab #666 shows a one-line
  // source without its "Source" fold), the score can see the words were kept and pass it as a change of form.
  const BLOCKS = 'p,li,dd,blockquote,figcaption,div.source-line,div.source-note';
  const H = t => { t = T(t).toLowerCase().replace(/\d[\d,.]*%?/g, '#').replace(/[^a-z#]+/g, ' ').trim().slice(0, 200); if (t.length < 4) return null;
    let h = 0x811c9dc5; for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return ('0000000' + h.toString(16)).slice(-8); };
  const leaf = (root) => [...root.querySelectorAll(BLOCKS)].filter(b => !b.closest('summary') && !b.querySelector(BLOCKS));
  for (const s of document.querySelectorAll('summary')) { const d = s.parentElement; let body = [];
    if (d && d.tagName === 'DETAILS') { body = leaf(d).filter(b => b.closest('details') === d).map(b => H(b.textContent)).filter(Boolean);
      if (!body.length) { const c = d.cloneNode(true); const cs = c.querySelector('summary'); if (cs) cs.remove(); const h = H(c.textContent); if (h) body = [h]; } }
    push('fold', s, s.textContent, { body: body.slice(0, 40) }); }
  for (const m of document.querySelectorAll('[role=status],[role=alert],[aria-live]:not([aria-live=off]),.error,.empty-state,.notice,.warning')) { const t = (m.innerText || '').replace(/\s+/g, ' ').trim(); if (t) push('message', m, t.slice(0, 200)); }
  for (const g of document.querySelectorAll('legend,[role=group][aria-label],[role=radiogroup][aria-label]')) push('group', g, g.textContent || g.getAttribute('aria-label'));
  for (const c of document.querySelectorAll('caption')) push('caption', c, c.textContent);
  for (const t of document.querySelectorAll('table')) { const cols = [...(t.tHead ? t.tHead.querySelectorAll('th') : (t.rows[0] ? t.rows[0].querySelectorAll('th') : []))].map(x => T(x.textContent).slice(0, 40));
    push('table', t, (t.caption && t.caption.textContent) || t.getAttribute('aria-label') || cols.join(' | ') || 'table', { cols: cols.join(' | '), rows: [...t.rows].filter(r => r.getClientRects().length).length }  /* rows a visitor can see */);
    for (const c of cols) push('colhead', t, c, { of: T((t.caption && t.caption.textContent) || '').slice(0, 50) }); }
  for (const s of document.querySelectorAll('svg,canvas,.leaflet-container,iframe,img,[role=img]')) { if (s.tagName === 'svg' && s.parentElement && s.parentElement.closest('svg')) continue; if (s.closest('.leaflet-container,.leaflet-pane,.leaflet-tile-container,.maplibregl-map,.mapboxgl-map') && !(s.classList && s.classList.contains('leaflet-container'))) continue; if (s.classList && (s.classList.contains('leaflet-tile') || s.classList.contains('leaflet-zoom-animated'))) continue; if (s.closest('button,a') && s.tagName === 'svg') continue;
    const r = s.getBoundingClientRect(); if (r.width < 120 || r.height < 80) continue;
    push(s.classList && s.classList.contains('leaflet-container') ? 'map' : s.tagName === 'IMG' ? 'image' : s.tagName === 'IFRAME' ? 'frame' : 'chart', s,
      s.getAttribute('aria-label') || (s.querySelector && s.querySelector('title') && s.querySelector('title').textContent) || s.getAttribute('alt') || s.title || (s.tagName === 'IMG' ? 'img:' + (s.getAttribute('src') || '').split('?')[0].split('/').pop().slice(0, 60) : ''), { w: Math.round(r.width), h: Math.round(r.height), marks: s.tagName === 'svg' ? s.querySelectorAll('path,rect,circle,line,polyline,polygon,text').length : s.classList.contains('leaflet-container') ? s.querySelectorAll('.leaflet-interactive,.leaflet-marker-icon').length : s.tagName === 'CANVAS' ? canvasMarks(s) : 0 }); }
  out.push({ kind: '_text', name: '', chrome: false, fold: 0, shown: true, h: leaf(document.body).filter(b => !b.closest('details')).map(b => H(b.textContent)).filter(Boolean).slice(0, 5000) });
  return out;
  }
};
async function openAll(p) {
  await p.evaluate(() => document.querySelectorAll('details').forEach(d => { if (d.open) d.setAttribute('data-was-open', '1'); d.open = true; })).catch(() => {});
  // stop only after two quiet rounds 900 ms apart: a fold can draw its table (and its Show all) a moment after it opens
  for (let round = 0, quiet = 0; round < 6; round++) {
    const n = await p.evaluate(() => {
      let k = 0; const T = s => (s || '').replace(/\s+/g, ' ').trim();
      // open folds first, so a "Show all" inside a fold that was just opened is found in this same round
      document.querySelectorAll('details').forEach(d => { if (!d.open) { d.open = true; k++; } });
      for (const b of document.querySelectorAll('button,[role=button]')) {
        if (b.closest('header,footer,nav,[role=dialog],[role=menu]')) continue; if (!b.getClientRects().length || b.disabled) continue;
        const t = T(b.innerText || b.getAttribute('aria-label'));
        const exp = b.getAttribute('aria-expanded') === 'false';
        if ((exp && !/menu|search|sign|filter/i.test(t)) || /^(show all|show every|see all|show more|more rows|show the rest)/i.test(t)) { if (b.dataset.inv5) continue; b.dataset.inv5 = '1'; b.click(); k++; }
      }
      return k; }).catch(() => 0);
    if (n) quiet = 0; else if (++quiet >= 2) break;
    await p.waitForTimeout(900);
  }
}
async function fillText(p, st) {
  const h = await p.evaluateHandle(src => { const re = new RegExp(src.s, src.f); const T = s => (s || '').replace(/\s+/g, ' ').trim();
    for (const e of document.querySelectorAll('input:not([type=hidden]):not([type=checkbox]):not([type=radio]),textarea')) { if (!e.getClientRects().length) continue;
      const lab = T((e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute('aria-label') || e.placeholder || e.name || e.id); if (re.test(lab)) return e; } return null; }, { s: st.fill.source, f: st.fill.flags });
  const el = h.asElement(); if (!el) return false;
  await el.fill(st.value).catch(() => {}); await el.press(st.enter ? 'Enter' : 'Tab').catch(() => {}); return true;
}
async function clickText(p, re) {
  return p.evaluate(src => { const re = new RegExp(src.s, src.f); const T = s => (s || '').replace(/\s+/g, ' ').trim();
    for (const el of document.querySelectorAll('button,a,[role=button],label,[role=tab],[role=radio]')) { if (!el.getClientRects().length || el.closest('[data-sp-tenure]')) continue; if (re.test(T(el.innerText || el.getAttribute('aria-label')))) { el.click(); return true; } }
    for (const e of document.querySelectorAll('input[type=radio],input[type=checkbox]')) { const lab = T((e.labels && e.labels[0] && e.labels[0].textContent) || e.getAttribute('aria-label') || e.value); if (re.test(lab)) { e.click(); e.dispatchEvent(new Event('change', { bubbles: true })); return true; } } return false; },
    { s: re.source, f: re.flags }).catch(() => false);
}
(async () => {
  const b = await chromium.launch();
  const res = fs.existsSync(OUT) ? JSON.parse(fs.readFileSync(OUT)) : {};
  let queue = [];
  if (ROUTES) queue = fs.readFileSync(ROUTES, 'utf8').split('\n').map(s => s.trim()).filter(Boolean);
  else {
    const sm = fs.readFileSync(require('path').join(__dirname, '..', '..', '..', 'sitemap.xml'), 'utf8'); const locs = [...sm.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1].replace('https://cohoanalytics.com/', ''));
    queue = ['', '#/?town=' + SAMPLE, 'deal-hub.html#/sale-deal?g=' + SAMPLE, 'places-hub.html#/place/' + SAMPLE, ...locs, 'places-hub.html', 'deal-hub.html', 'data-hub.html', 'policy-hub.html', 'opportunities-hub.html'];
  }
  const seen = new Set(); const perPat = new Map();
  // one view per record type is enough to see its template: keep up to 3 of each pattern (record ids and parameter values blanked);
  // static town profiles (places/N.html) are all kept, as in the snapshot
  const capOk = n => { if (/^places\/\d+\.html$/.test(n) || !/\d{2,}|=/.test(n)) return true; const pt = n.replace(/\d+/g, 'N').replace(/=[^&#]*/g, '=X'); const c = perPat.get(pt) || 0; if (c >= 3) return false; perPat.set(pt, c + 1); return true; }; const todo = []; const given = []; for (const q of queue) { const n = norm(BASE + q, !!ROUTES); if (n != null && !seen.has(n)) { seen.add(n); todo.push(n); given.push(n); } }
  let done = 0;
  async function one(route) {
    const disc = new Set();
    for (const w of WIDTHS) {
      const plan = [[null, []]]; for (const [re, nm, steps, onlyW] of STATES) if (re.test(route) && (!onlyW || onlyW === w)) plan.push([nm, steps]);
      for (const [state, steps] of plan) {
        const key = route + '|' + w + (state ? '|' + state : ''); if (res[key] && !ROUTES) { for (const it of res[key].items) if (it.kind === 'link') disc.add(it.dest); continue; }
        const c = await b.newContext({ viewport: { width: w, height: w === 390 ? 844 : 800 } }); const p = await c.newPage();
        try { await p.goto(BASE + route, { waitUntil: 'networkidle', timeout: 45000 }); } catch (e) {}
        await p.waitForTimeout(2500);
        const did = []; for (const s of steps) { const ok = s instanceof RegExp ? await clickText(p, s) : await fillText(p, s); did.push((s instanceof RegExp ? 'press ' + s.source : 'type "' + s.value + '" in ' + s.fill.source + (s.enter ? ' + Enter' : ' + Tab')) + (ok ? '' : ' (NOT FOUND)')); await p.waitForTimeout(1500); }
        // the expander buttons themselves ("Show all", "Show more", aria-expanded) are recorded before they are pressed
        const pre = await p.evaluate(() => { const T = s => (s || '').replace(/\s+/g, ' ').trim(); return [...document.querySelectorAll('button,[role=button]')].filter(b => b.getClientRects().length && !b.closest('header,footer,nav,[role=dialog],[role=menu]') && (b.getAttribute('aria-expanded') === 'false' || /^(show all|show every|see all|show more|more rows|show the rest)/i.test(T(b.innerText || b.getAttribute('aria-label'))))).map(b => ({ kind: 'expander', name: T(b.innerText || b.getAttribute('aria-label') || b.title).slice(0, 140), chrome: false, fold: 0, shown: true })); }).catch(() => []);
        if (state !== 'menu-open') { await openAll(p); await p.waitForTimeout(1200); }
        // let late parts finish drawing: wait until the page stops changing for 1.5 s (at most 10 s)
        await p.evaluate(() => new Promise(res => { let t = setTimeout(done, 1500); const mo = new MutationObserver(() => { clearTimeout(t); t = setTimeout(done, 1500); }); const stop = setTimeout(done, 10000);
          function done() { mo.disconnect(); clearTimeout(stop); res(); } mo.observe(document.body, { childList: true, subtree: true }); })).catch(() => {});
        // a part drawn late can bring its own "Show all" (the deep dive's county table): open again once the page is still
        if (state !== 'menu-open') { await openAll(p); await p.waitForTimeout(1200); }
        const items = await p.evaluate(collect).catch(e => []); items.push(...pre);
        if (items.some(it => it.kind === 'map')) {  // map pop-ups: open the first marker or shape on each map, record what it shows
          const pops = await p.evaluate(async () => { const T = s => (s || '').replace(/\s+/g, ' ').trim(); const out = [];
            for (const m of document.querySelectorAll('.leaflet-container')) { const t = m.querySelector('.leaflet-marker-icon,.leaflet-interactive'); if (!t) continue;
              try { t.dispatchEvent(new MouseEvent('click', { bubbles: true })); } catch (e) {} await new Promise(r => setTimeout(r, 700));
              for (const c of m.querySelectorAll('.leaflet-popup-content,.leaflet-tooltip')) { out.push({ kind: 'popup', name: T(c.innerText).slice(0, 200), chrome: false, fold: 0, shown: true });
                for (const a of c.querySelectorAll('a[href]')) out.push({ kind: 'link', name: T(a.textContent), dest: a.getAttribute('href').slice(0, 220), aria: '', ctx: '', chrome: false, fold: 0, shown: true, popup: 1 }); } }
            return out; }).catch(() => []);
          items.push(...pops);
        }
        const tx = items.findIndex(it => it.kind === '_text'); const ph = tx >= 0 ? items.splice(tx, 1)[0].h : [];
        res[key] = { url: p.url(), title: await p.title().catch(() => ''), state: state || 'on load, folds opened', steps: did, items, ph };
        for (const it of items) if (it.kind === 'link') disc.add(it.dest);
        await c.close();
      }
    }
    for (const d of disc) { if (!d || /^(mailto|tel|javascript|data|vbscript|blob):/i.test(d)) continue;
      const abs = d.startsWith('#') ? BASE + route.split('#')[0] + d : d.startsWith('http') ? d : BASE + d;
      const n = norm(abs); if (n != null && !seen.has(n) && seen.size < MAX && capOk(n)) { seen.add(n); todo.push(n); } }
    done++; if (done % 20 === 0) { fs.writeFileSync(OUT, JSON.stringify(res)); console.log('done', done, 'queued', todo.length, 'seen', seen.size); }
  }
  let active = 0; const workers = Array.from({ length: PAR }, async () => { while (todo.length || active) { if (!todo.length) { await new Promise(r => setTimeout(r, 500)); continue; } const r = todo.shift(); active++; await one(r).catch(e => console.log('ERR', r, e.message)); active--; } });
  await Promise.all(workers);
  fs.writeFileSync(OUT, JSON.stringify(res)); fs.writeFileSync(OUT.replace(/\.json$/, '-routes.txt'), [...seen].join('\n') + '\n');
  console.log('views', Object.keys(res).length, 'routes', seen.size); await b.close();
  // a route asked for by name that produced no view (or a view with nothing in it) fails the crawl, so a broken
  // baseline cannot pass by leaving that route out of the comparison
  if (ROUTES) {
    const got = new Map(); for (const [k, v] of Object.entries(res)) { const r = k.split('|')[0]; got.set(r, (got.get(r) || 0) + ((v.items || []).length ? 1 : 0)); }
    const bad = given.filter(n => !got.get(n));
    if (bad.length) { console.log('NOT INVENTORIED (' + bad.length + '):\n' + bad.slice(0, 50).join('\n')); process.exitCode = 1; }
  }
})();
