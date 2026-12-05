/**
 * jurisdiction-selector.js
 * Handles all interaction logic for select-jurisdiction.html (Step 1 of the
 * COHO Analytics LIHTC workflow).
 *
 * ES5 IIFE — no build step required.
 * Depends on: workflow-state.js (optional), site-state.js (optional).
 */
(function (global) {
  'use strict';

  /* ─────────────────────────────────────────────────────────────────────────
   * 1. Inject page styles
   * ───────────────────────────────────────────────────────────────────────── */
  (function injectStyles() {
    var css = [
      /* Workflow progress bar */
      '.workflow-progress{max-width:640px;margin:0 auto;padding:24px 16px 8px;}',
      '.workflow-progress__steps{display:flex;align-items:flex-start;gap:0;counter-reset:step;}',
      '.wf-step{flex:1;display:flex;flex-direction:column;align-items:center;text-align:center;position:relative;}',
      '.wf-step:not(:last-child)::after{content:"";position:absolute;top:16px;left:calc(50% + 16px);right:calc(-50% + 16px);height:2px;background:var(--border);z-index:0;}',
      '.wf-step__num{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.8125rem;font-weight:700;background:var(--bg2);color:var(--muted);border:2px solid var(--border);z-index:1;position:relative;}',
      '.wf-step__label{font-size:.8125rem;color:var(--muted);margin-top:5px;line-height:1.2;}',
      '.wf-step--active .wf-step__num{background:var(--accent);color: var(--on-accent, #fff);border-color:var(--accent);}',
      '.wf-step--active .wf-step__label{color:var(--accent);font-weight:600;}',
      '.wf-step--done .wf-step__num{background:var(--good);color:#fff;border-color:var(--good);}',
      '.wf-step--done .wf-step__num::after{content:"✓";}',
      '.wf-step--done .wf-step__num span{display:none;}',

      /* Page header */
      '.sj-header{max-width:640px;margin:0 auto;padding:40px 16px 24px;text-align:center;}',
      '.sj-header h1{font-size:var(--h1);color:var(--text-strong);margin:0 0 12px;}',
      '.sj-lead{font-size:1.05rem;color:var(--muted);line-height:1.65;margin:0;}',

      /* Two-path layout */
      '.sj-paths{display:grid;grid-template-columns:1fr auto 1fr;gap:24px;max-width:960px;margin:0 auto;padding:0 16px 40px;align-items:start;}',

      /* Individual path cards */
      '.sj-path{padding:28px;border:1.5px solid var(--border);border-radius:var(--radius);background:var(--card);}',
      '.sj-path--primary{border-color:rgba(9,110,101,.25);}',
      '.sj-path__header{margin-bottom:20px;}',
      '.sj-path__header h2{font-size:var(--h2);color:var(--text-strong);margin:0 0 6px;}',
      '.sj-path__header p{font-size:var(--small);color:var(--muted);margin:0;line-height:1.5;}',

      /* Divider */
      '.sj-divider{display:flex;align-items:center;justify-content:center;padding-top:60px;}',
      '.sj-divider span{width:32px;height:32px;border-radius:50%;display:flex;align-items:center;justify-content:center;font-size:.8125rem;font-weight:600;color:var(--muted);background:var(--bg2);border:1px solid var(--border);}',

      /* Form fields */
      '.sj-field-group{margin-bottom:20px;position:relative;}',
      '.sj-label{display:block;font-weight:600;font-size:var(--small);color:var(--text);margin-bottom:6px;}',
      '.sj-optional{font-weight:400;color:var(--muted);}',
      '.sj-search-wrap{position:relative;}',
      '.sj-input{width:100%;box-sizing:border-box;padding:10px 14px;border:1.5px solid var(--border);border-radius:var(--radius-sm);font-size:.95rem;font-family:var(--font-sans);color:var(--text);background:var(--card);outline:none;transition:border-color .15s;}',
      '.sj-input:focus{border-color:var(--accent);box-shadow:var(--focus-ring);}',
      '.sj-hint{font-size:var(--tiny);color:var(--muted);margin:5px 0 0;}',

      /* Results dropdown — z-index 9100 clears the sticky header (z-index 9000) */
      '.sj-results{position:absolute;top:calc(100% + 4px);left:0;right:0;margin:0;padding:0;list-style:none;max-height:240px;overflow-y:auto;border:1.5px solid var(--border);border-radius:var(--radius-sm);background:var(--card);box-shadow:var(--shadow);z-index:9100;}',
      '.sj-results li{padding:10px 14px;cursor:pointer;font-size:.95rem;color:var(--text);border-bottom:1px solid var(--border);}',
      '.sj-results li:last-child{border-bottom:none;}',
      '.sj-results li:hover,.sj-results li[aria-selected="true"]{background:var(--accent-dim);color:var(--accent);}',
      '.sj-results li .sj-result-fips{font-size:var(--tiny);color:var(--muted);margin-left:8px;}',

      /* Selection badge */
      '.sj-selection{display:flex;align-items:center;gap:12px;padding:14px 18px;border-radius:var(--radius-sm);background:var(--bg2);border:1.5px solid var(--border);margin-bottom:0;}',
      // The summary card is `hidden` until a county is chosen, but the rule
      // above sets display:flex and an author rule beats the attribute's UA
      // display:none — so every first-time visitor saw the placeholder card
      // ("Adams County / Change") with Continue disabled (2026-09-23). The
      // attribute must win.
      '.sj-selection[hidden]{display:none !important;}',
      '.sj-selection__badge{flex:1;}',
      '.sj-selection__badge strong{display:block;font-size:.95rem;color:var(--text-strong);}',
      '.sj-selection__sub{font-size:var(--small);color:var(--muted);}',
      '.sj-selection__clear{background:none;border:1px solid var(--border);border-radius:var(--radius-sm);padding:6px 14px;font-size:var(--small);color:var(--muted);cursor:pointer;font-family:var(--font-sans);transition:border-color .15s,color .15s;}',
      '.sj-selection__clear:hover{border-color:var(--accent);color:var(--accent);}',

      /* Actions */
      '.sj-actions{margin-top:24px;}',
      '.sj-actions__note{font-size:var(--tiny);color:var(--muted);margin:8px 0 0;}',

      /* Continue button */
      '.btn-primary.sj-continue{width:100%;padding:12px 20px;font-size:.95rem;font-weight:600;background:var(--accent);color: var(--on-accent, #fff);border:none;border-radius:var(--radius-sm);cursor:pointer;font-family:var(--font-sans);transition:opacity .15s,background .15s;}',
      '.btn-primary.sj-continue:hover:not(:disabled){background:#07584f;}',
      /* F133 — `.btn.btn-primary` has `background: var(--accent) !important`,
         so the previous disabled rule (no !important) lost the cascade and
         left the disabled button with accent bg + muted text = 1.68:1
         contrast. Use !important on both bg and color so the disabled state
         actually wins. */
      '.btn-primary.sj-continue:disabled{background:var(--bg3) !important;color:var(--muted) !important;cursor:not-allowed;}',

      /* Explore links */
      '.sj-explore-links{display:flex;flex-direction:column;gap:0;}',
      '.sj-explore-link{display:flex;flex-direction:column;padding:14px 18px;border:1.5px solid var(--border);border-radius:var(--radius-sm);margin-bottom:10px;text-decoration:none;color:var(--text);transition:border-color .15s,background .15s;}',
      '.sj-explore-link:last-child{margin-bottom:0;}',
      '.sj-explore-link:hover{border-color:var(--accent);background:var(--accent-dim);}',
      '.sj-explore-link__title{font-size:.9rem;font-weight:600;color:var(--text-strong);margin-bottom:3px;}',
      '.sj-explore-link:hover .sj-explore-link__title{color:var(--accent);}',
      '.sj-explore-link__desc{font-size:var(--small);color:var(--muted);line-height:1.4;}',

      /* Recent projects */
      '.sj-recent{max-width:960px;margin:0 auto;padding:32px 16px 48px;border-top:1px solid var(--border);}',
      '.sj-recent h3{font-size:var(--h2);color:var(--text-strong);margin:0 0 16px;}',
      '.sj-recent__list{display:grid;grid-template-columns:repeat(3,1fr);gap:16px;}',
      '.sj-recent-card{padding:18px 20px;border:1.5px solid var(--border);border-radius:var(--radius);background:var(--card);}',
      '.sj-recent-card__name{font-size:.9rem;font-weight:700;color:var(--text-strong);margin:0 0 4px;}',
      '.sj-recent-card__meta{font-size:var(--tiny);color:var(--muted);margin:0 0 12px;line-height:1.4;}',
      '.sj-recent-card__resume{display:inline-block;font-size:var(--small);font-weight:600;color:var(--accent);text-decoration:none;}',
      '.sj-recent-card__resume:hover{text-decoration:underline;}',

      /* Responsive */
      '@media(max-width:768px){',
      '.sj-paths{box-sizing:border-box;width:100%;max-width:100%;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto auto;overflow-x:clip;}',
      '.sj-path,.sj-divider{box-sizing:border-box;max-width:100%;min-width:0;}',
      '.sj-divider{padding-top:0;}',
      '.sj-recent__list{grid-template-columns:1fr;}',
      '.workflow-progress{box-sizing:border-box;width:100%;max-width:100%;min-width:0;overflow:hidden;}',
      '.workflow-progress__steps{box-sizing:border-box;width:100%;max-width:100%;min-width:0;overflow-x:auto;overflow-y:hidden;overscroll-behavior-x:contain;scrollbar-width:none;}',
      '.workflow-progress__steps::-webkit-scrollbar{display:none;}',
      '.workflow-progress__steps .wf-step{flex:0 0 58px !important;min-width:58px !important;}',
      '.workflow-progress__steps .wf-step-connector{flex:0 0 12px !important;min-width:12px !important;}',
      '}'
    ].join('');

    var style = document.createElement('style');
    style.id = 'sj-injected-styles';
    style.textContent = css;
    document.head.appendChild(style);
  }());

  /* ─────────────────────────────────────────────────────────────────────────
   * 2. Colorado counties data — all 64 counties with FIPS codes
   * ───────────────────────────────────────────────────────────────────────── */
  var CO_COUNTIES = [
    { name: 'Adams',       fips: '08001' },
    { name: 'Alamosa',     fips: '08003' },
    { name: 'Arapahoe',    fips: '08005' },
    { name: 'Archuleta',   fips: '08007' },
    { name: 'Baca',        fips: '08009' },
    { name: 'Bent',        fips: '08011' },
    { name: 'Boulder',     fips: '08013' },
    { name: 'Broomfield',  fips: '08014' },
    { name: 'Chaffee',     fips: '08015' },
    { name: 'Cheyenne',    fips: '08017' },
    { name: 'Clear Creek', fips: '08019' },
    { name: 'Conejos',     fips: '08021' },
    { name: 'Costilla',    fips: '08023' },
    { name: 'Crowley',     fips: '08025' },
    { name: 'Custer',      fips: '08027' },
    { name: 'Delta',       fips: '08029' },
    { name: 'Denver',      fips: '08031' },
    { name: 'Dolores',     fips: '08033' },
    { name: 'Douglas',     fips: '08035' },
    { name: 'Eagle',       fips: '08037' },
    { name: 'Elbert',      fips: '08039' },
    { name: 'El Paso',     fips: '08041' },
    { name: 'Fremont',     fips: '08043' },
    { name: 'Garfield',    fips: '08045' },
    { name: 'Gilpin',      fips: '08047' },
    { name: 'Grand',       fips: '08049' },
    { name: 'Gunnison',    fips: '08051' },
    { name: 'Hinsdale',    fips: '08053' },
    { name: 'Huerfano',    fips: '08055' },
    { name: 'Jackson',     fips: '08057' },
    { name: 'Jefferson',   fips: '08059' },
    { name: 'Kiowa',       fips: '08061' },
    { name: 'Kit Carson',  fips: '08063' },
    { name: 'Lake',        fips: '08065' },
    { name: 'La Plata',    fips: '08067' },
    { name: 'Larimer',     fips: '08069' },
    { name: 'Las Animas',  fips: '08071' },
    { name: 'Lincoln',     fips: '08073' },
    { name: 'Logan',       fips: '08075' },
    { name: 'Mesa',        fips: '08077' },
    { name: 'Mineral',     fips: '08079' },
    { name: 'Moffat',      fips: '08081' },
    { name: 'Montezuma',   fips: '08083' },
    { name: 'Montrose',    fips: '08085' },
    { name: 'Morgan',      fips: '08087' },
    { name: 'Otero',       fips: '08089' },
    { name: 'Ouray',       fips: '08091' },
    { name: 'Park',        fips: '08093' },
    { name: 'Phillips',    fips: '08095' },
    { name: 'Pitkin',      fips: '08097' },
    { name: 'Prowers',     fips: '08099' },
    { name: 'Pueblo',      fips: '08101' },
    { name: 'Rio Blanco',  fips: '08103' },
    { name: 'Rio Grande',  fips: '08105' },
    { name: 'Routt',       fips: '08107' },
    { name: 'Saguache',    fips: '08109' },
    { name: 'San Juan',    fips: '08111' },
    { name: 'San Miguel',  fips: '08113' },
    { name: 'Sedgwick',    fips: '08115' },
    { name: 'Summit',      fips: '08117' },
    { name: 'Teller',      fips: '08119' },
    { name: 'Washington',  fips: '08121' },
    { name: 'Weld',        fips: '08123' },
    { name: 'Yuma',        fips: '08125' }
  ];

  /* ─────────────────────────────────────────────────────────────────────────
   * 3. State
   * ───────────────────────────────────────────────────────────────────────── */
  var state = {
    selectedCounty:  null,   // { name, fips }
    selectedCity:    null,   // string or null
    countyFocusIdx:  -1,
    cityFocusIdx:    -1,
    geoConfig:       null,   // loaded from data/hna/geo-config.json
    citiesForCounty: [],     // incorporated places for the selected county
    allCdps:         [],     // all CDPs (no county filter — containingCounty missing for most)
    restoring:       false   // true while a saved choice is being shown, so it is not re-saved
  };

  /* ─────────────────────────────────────────────────────────────────────────
   * 2b. Geo-config loader — populates city/CDP list per county
   * ───────────────────────────────────────────────────────────────────────── */

  function loadGeoConfig(callback) {
    if (state.geoConfig) {
      if (callback) callback(state.geoConfig);
      return;
    }
    var url = (typeof window.resolveAssetUrl === 'function')
      ? window.resolveAssetUrl('data/hna/geo-config.json')
      : 'data/hna/geo-config.json';
    fetch(url)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (cfg) {
        if (cfg) {
          state.geoConfig = cfg;
          // Pre-cache all CDPs for text search (most CDPs lack containingCounty)
          state.allCdps = Array.isArray(cfg.cdps)
            ? cfg.cdps.map(function (c) { return { name: c.label, type: 'cdp' }; })
            : [];
        }
        if (callback) callback(cfg);
      })
      .catch(function () { if (callback) callback(null); });
  }

  function _buildCitiesForCounty(countyFips) {
    var cfg = state.geoConfig;
    if (!cfg) { state.citiesForCounty = []; return; }
    var list = [];
    // Incorporated places — filter by containingCounty (all places have this field)
    if (Array.isArray(cfg.places)) {
      cfg.places.forEach(function (p) {
        if (p.containingCounty === countyFips || p.county_fips === countyFips) {
          list.push({ name: p.label, type: 'place' });
        }
      });
    }
    // Note: CDPs mostly lack containingCounty in the data source.
    // They are searched globally via state.allCdps when the user types.
    list.sort(function (a, b) { return a.name.localeCompare(b.name); });
    state.citiesForCounty = list;
  }

  function filterCities(query) {
    var q = (query || '').toLowerCase().trim();
    if (!q) {
      // No query — show up to 15 incorporated places for this county
      return state.citiesForCounty.slice(0, 15);
    }
    // With query — match places first, then CDPs from the full statewide list
    var results = [];
    var seen = {};
    state.citiesForCounty.forEach(function (c) {
      if (c.name.toLowerCase().indexOf(q) !== -1) {
        results.push(c);
        seen[c.name] = true;
      }
    });
    // Append matching CDPs (statewide search — most lack county info)
    if (results.length < 15) {
      state.allCdps.forEach(function (c) {
        if (!seen[c.name] && c.name.toLowerCase().indexOf(q) !== -1) {
          results.push(c);
          if (results.length >= 15) { return; }
        }
      });
    }
    return results.slice(0, 15);
  }

  /* F99 — Global city/CDP/place search across all 482 CO places, no county
   * pre-selection required. Returns { name, type, geoid, containingCounty }
   * tuples so the caller can auto-derive the county on selection. */
  function filterCitiesGlobal(query) {
    var cfg = state.geoConfig;
    if (!cfg) return [];
    var q = (query || '').toLowerCase().trim();
    if (!q) return [];   // wait for the user to type
    var results = [];
    var seen = {};
    // Incorporated places (all have containingCounty)
    if (Array.isArray(cfg.places)) {
      for (var i = 0; i < cfg.places.length && results.length < 12; i++) {
        var p = cfg.places[i];
        if (!p || !p.label) continue;
        var nameLower = p.label.toLowerCase();
        if (nameLower.indexOf(q) === -1) continue;
        if (seen[p.label]) continue;
        seen[p.label] = true;
        results.push({
          name: p.label,
          type: 'place',
          geoid: p.geoid,
          containingCounty: p.containingCounty || p.county_fips || null
        });
      }
    }
    // CDPs (containingCounty may be missing)
    if (Array.isArray(cfg.cdps) && results.length < 12) {
      for (var j = 0; j < cfg.cdps.length && results.length < 12; j++) {
        var c = cfg.cdps[j];
        if (!c || !c.label) continue;
        if (c.label.toLowerCase().indexOf(q) === -1) continue;
        if (seen[c.label]) continue;
        seen[c.label] = true;
        results.push({
          name: c.label,
          type: 'cdp',
          geoid: c.geoid,
          containingCounty: c.containingCounty || c.county_fips || null
        });
      }
    }
    // Prefer matches where the name STARTS with the query
    results.sort(function (a, b) {
      var aStart = a.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      var bStart = b.name.toLowerCase().indexOf(q) === 0 ? 0 : 1;
      if (aStart !== bStart) return aStart - bStart;
      return a.name.localeCompare(b.name);
    });
    return results;
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 4. DOM references (populated in init)
   * ───────────────────────────────────────────────────────────────────────── */
  var el = {};

  /* ─────────────────────────────────────────────────────────────────────────
   * 5. Helpers
   * ───────────────────────────────────────────────────────────────────────── */

  function formatCountyName(name) {
    var value = String(name == null ? '' : name).trim();
    if (!value) return '';
    return /\s+County$/i.test(value) ? value : value + ' County';
  }

  function countyLabelFromFips(fips) {
    if (!fips) return null;
    if (state.geoConfig && Array.isArray(state.geoConfig.counties)) {
      for (var i = 0; i < state.geoConfig.counties.length; i++) {
        var c = state.geoConfig.counties[i];
        if (c && (c.fips === fips || c.geoid === fips)) {
          return c.label || (c.name ? formatCountyName(c.name) : null);
        }
      }
    }
    for (var j = 0; j < CO_COUNTIES.length; j++) {
      if (CO_COUNTIES[j].fips === fips) return formatCountyName(CO_COUNTIES[j].name);
    }
    return null;
  }

  function findPlaceByGeoid(geoid) {
    if (!state.geoConfig || !geoid) return null;
    var rows = (state.geoConfig.places || []).concat(state.geoConfig.cdps || []);
    for (var i = 0; i < rows.length; i++) {
      if (rows[i] && rows[i].geoid === geoid) return rows[i];
    }
    return null;
  }

  function findSelectedPlaceRecord(cityName) {
    if (!cityName) return null;
    if (state.selectedCity && typeof state.selectedCity === 'object' && state.selectedCity.geoid) {
      return findPlaceByGeoid(state.selectedCity.geoid) || state.selectedCity;
    }
    if (state.selectedCity && typeof state.selectedCity === 'string' && state.geoConfig) {
      var stripped = function (s) { return String(s || '').replace(/\s*\((?:city|town|CDP)\)/i, '').toLowerCase(); };
      var target = stripped(cityName);
      var rows = (state.geoConfig.places || []).concat(state.geoConfig.cdps || []);
      for (var i = 0; i < rows.length; i++) {
        if (rows[i] && rows[i].geoid && stripped(rows[i].label) === target) return rows[i];
      }
    }
    return null;
  }

  function filterCounties(query) {
    var q = (query || '').toLowerCase().trim();
    if (!q) { return CO_COUNTIES.slice(); }  // all 64 when empty
    var results = [];
    for (var i = 0; i < CO_COUNTIES.length; i++) {
      if (CO_COUNTIES[i].name.toLowerCase().indexOf(q) !== -1) {
        results.push(CO_COUNTIES[i]);
      }
    }
    return results;
  }

  function formatRelativeDate(isoString) {
    if (!isoString) { return ''; }
    var then;
    try { then = new Date(isoString).getTime(); } catch (e) { return ''; }
    var diffMs = Date.now() - then;
    if (diffMs < 0) { diffMs = 0; }
    var diffDays = Math.floor(diffMs / 86400000);
    if (diffDays === 0) { return 'Saved today'; }
    if (diffDays === 1) { return 'Saved yesterday'; }
    if (diffDays < 30)  { return 'Saved ' + diffDays + ' days ago'; }
    var diffMonths = Math.floor(diffDays / 30);
    if (diffMonths === 1) { return 'Saved 1 month ago'; }
    if (diffMonths < 12)  { return 'Saved ' + diffMonths + ' months ago'; }
    return 'Saved over a year ago';
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 6. County dropdown rendering & keyboard nav
   * ───────────────────────────────────────────────────────────────────────── */

  function renderCountyResults(matches) {
    if (!matches || matches.length === 0) {
      el.countyResults.innerHTML = '';
      el.countyResults.hidden = true;
      el.countySearch.setAttribute('aria-expanded', 'false');
      return;
    }
    var frag = document.createDocumentFragment();
    for (var i = 0; i < matches.length; i++) {
      (function (county, idx) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        li.setAttribute('data-idx', String(idx));
        var nameText = document.createTextNode(formatCountyName(county.name));
        var fipsSpan = document.createElement('span');
        fipsSpan.className = 'sj-result-fips';
        fipsSpan.textContent = county.fips;
        li.appendChild(nameText);
        li.appendChild(fipsSpan);
        li.addEventListener('mousedown', function (e) {
          e.preventDefault(); // prevent input blur before click registers
          selectCounty(county);
        });
        frag.appendChild(li);
      }(matches[i], i));
    }
    el.countyResults.innerHTML = '';
    el.countyResults.appendChild(frag);
    state.countyFocusIdx = -1;
    el.countyResults.hidden = false;
    el.countySearch.setAttribute('aria-expanded', 'true');
  }

  function updateCountyFocus(idx) {
    var items = el.countyResults.querySelectorAll('li');
    for (var i = 0; i < items.length; i++) {
      items[i].setAttribute('aria-selected', String(i === idx));
    }
    state.countyFocusIdx = idx;
  }

  function hideCountyResults() {
    el.countyResults.hidden = true;
    el.countySearch.setAttribute('aria-expanded', 'false');
    state.countyFocusIdx = -1;
  }

  function selectCounty(county, deferSave) {
    state.selectedCounty = county;
    state.selectedCity = null;

    // Update search input
    el.countySearch.value = formatCountyName(county.name);
    hideCountyResults();

    // Update hint
    el.countyHint.textContent = 'FIPS: ' + county.fips;

    // Show selection badge
    el.sjSelectionName.textContent = formatCountyName(county.name);
    el.sjSelectionSub.textContent = '';
    el.sjSelection.hidden = false;

    // Show city field
    el.cityFieldGroup.hidden = false;
    el.citySearch.value = '';
    el.citySearch.placeholder = 'Search cities in ' + formatCountyName(county.name) + '…';

    // Load geo-config and build city list for this county
    loadGeoConfig(function () {
      _buildCitiesForCounty(county.fips);
      // Show full list immediately so users see available options
      if (state.citiesForCounty.length > 0) {
        renderCityResults(filterCities('').map(function (c) { return c.name; }));
      }
    });

    // Enable continue button
    el.sjContinueBtn.disabled = false;
    el.sjActionNote.textContent = 'Ready to begin. You can optionally select a city above.';

    if (!deferSave) persistSelection();
  }

  function handleCountyKeydown(e) {
    var items = el.countyResults.querySelectorAll('li');
    var count = items.length;
    if (el.countyResults.hidden || count === 0) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        var matches = filterCounties(el.countySearch.value);
        renderCountyResults(matches);
      }
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      updateCountyFocus(Math.min(state.countyFocusIdx + 1, count - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      updateCountyFocus(Math.max(state.countyFocusIdx - 1, 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (state.countyFocusIdx >= 0 && items[state.countyFocusIdx]) {
        items[state.countyFocusIdx].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      }
    } else if (e.key === 'Escape') {
      hideCountyResults();
    }
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 7. City dropdown (basic free-text with simple list stub)
   * ───────────────────────────────────────────────────────────────────────── */

  function hideCityResults() {
    el.cityResults.hidden = true;
    el.citySearch.setAttribute('aria-expanded', 'false');
    state.cityFocusIdx = -1;
  }

  function selectCity(cityName, deferSave) {
    state.selectedCity = cityName || null;
    el.citySearch.value = cityName || '';
    hideCityResults();

    // Update selection badge subtitle
    if (state.selectedCounty) {
      el.sjSelectionName.textContent = formatCountyName(state.selectedCounty.name);
      el.sjSelectionSub.textContent = cityName ? cityName + ', CO' : '';
    }

    if (!deferSave) persistSelection();
  }

  function renderCityResults(items, isGlobalSearch) {
    if (!items || items.length === 0) {
      el.cityResults.innerHTML = '';
      el.cityResults.hidden = true;
      el.citySearch.setAttribute('aria-expanded', 'false');
      return;
    }
    var frag = document.createDocumentFragment();
    for (var i = 0; i < items.length; i++) {
      (function (cityName, idx) {
        var li = document.createElement('li');
        li.setAttribute('role', 'option');
        li.setAttribute('aria-selected', 'false');
        // F99 — global-search rows show the containing county in a subtle hint
        // so the user knows where they're picking from.
        if (isGlobalSearch && state._lastGlobalMatches) {
          var match = state._lastGlobalMatches[idx];
          var countyLabel = '';
          if (match && match.containingCounty && state.geoConfig && Array.isArray(state.geoConfig.counties)) {
            for (var ci = 0; ci < state.geoConfig.counties.length; ci++) {
              if (state.geoConfig.counties[ci].fips === match.containingCounty ||
                  state.geoConfig.counties[ci].geoid === match.containingCounty) {
                countyLabel = state.geoConfig.counties[ci].label || state.geoConfig.counties[ci].name || '';
                break;
              }
            }
          }
          var hintHtml = countyLabel
            ? ' <span class="sj-result-fips">· ' + _esc(formatCountyName(countyLabel)) + '</span>'
            : (match && match.type === 'cdp' ? ' <span class="sj-result-fips">· CDP</span>' : '');
          li.innerHTML = _esc(cityName) + hintHtml;
        } else {
          li.textContent = cityName;
        }
        li.addEventListener('mousedown', function (e) {
          e.preventDefault();
          if (isGlobalSearch && state._lastGlobalMatches && state._lastGlobalMatches[idx]) {
            selectCityGlobal(state._lastGlobalMatches[idx]);
          } else {
            selectCity(cityName);
          }
        });
        frag.appendChild(li);
      }(items[i], i));
    }
    el.cityResults.innerHTML = '';
    el.cityResults.appendChild(frag);
    state.cityFocusIdx = -1;
    el.cityResults.hidden = false;
    el.citySearch.setAttribute('aria-expanded', 'true');
  }

  /* F99 — Pick a place/CDP from the global search results. Auto-derives the
   * county from the place's containingCounty so the user doesn't have to
   * make a second selection. */
  function selectCityGlobal(match) {
    if (!match) return;
    // First, find + select the containing county if known.
    var countyFips = match.containingCounty;
    if (countyFips) {
      var countyObj = null;
      for (var i = 0; i < CO_COUNTIES.length; i++) {
        if (CO_COUNTIES[i].fips === countyFips) {
          countyObj = CO_COUNTIES[i];
          break;
        }
      }
      if (countyObj) {
        // Use the existing selectCounty path — it loads cities, badges, etc.
        selectCounty(countyObj, true);
      }
    }
    // Then set the city name in the field + state.
    el.citySearch.value = match.name;
    selectCity(match.name, true);
    state.selectedCity = match;
    // Commit the final place once. An intermediate county save would clear
    // location state even when the user re-selects the same place.
    persistSelection();
    el.sjActionNote.textContent = 'Ready: ' + match.name +
      (countyFips ? ' (auto-set ' + (state.selectedCounty ? formatCountyName(state.selectedCounty.name) + ')' : 'county)') : ')') +
      '. Click Continue.';
  }

  function handleCityKeydown(e) {
    var items = el.cityResults.querySelectorAll('li');
    var count = items.length;
    if (el.cityResults.hidden || count === 0) { return; }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      var newIdx = Math.min(state.cityFocusIdx + 1, count - 1);
      for (var i = 0; i < items.length; i++) {
        items[i].setAttribute('aria-selected', String(i === newIdx));
      }
      state.cityFocusIdx = newIdx;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      var newIdxUp = Math.max(state.cityFocusIdx - 1, 0);
      for (var j = 0; j < items.length; j++) {
        items[j].setAttribute('aria-selected', String(j === newIdxUp));
      }
      state.cityFocusIdx = newIdxUp;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (state.cityFocusIdx >= 0 && items[state.cityFocusIdx]) {
        items[state.cityFocusIdx].dispatchEvent(new MouseEvent('mousedown', { bubbles: true }));
      } else {
        selectCity(el.citySearch.value.trim() || null);
      }
    } else if (e.key === 'Escape') {
      hideCityResults();
    }
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 8. Reset / clear
   * ───────────────────────────────────────────────────────────────────────── */

  function resetSelection() {
    state.selectedCounty = null;
    state.selectedCity   = null;
    state._lastGlobalMatches = null;

    el.countySearch.value = '';
    el.citySearch.value = '';
    hideCountyResults();
    hideCityResults();

    if (el.cityFieldGroup) el.cityFieldGroup.hidden = true;
    el.sjSelection.hidden = true;
    el.sjContinueBtn.disabled = true;
    el.sjActionNote.textContent = 'Type a city, town, CDP, or county above.';
    el.countyHint.textContent = 'All 64 Colorado counties.';

    el.citySearch.focus();
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 9. Recent projects
   * ───────────────────────────────────────────────────────────────────────── */

  function loadRecentProjects() {
    if (!global.WorkflowState || typeof global.WorkflowState.listProjects !== 'function') {
      return;
    }
    var projects;
    try {
      projects = global.WorkflowState.listProjects();
    } catch (e) {
      return;
    }
    if (!projects || projects.length === 0) { return; }

    // Show up to 3 most-recently saved projects
    var sorted = projects.slice().sort(function (a, b) {
      var aTime = a.savedAt ? new Date(a.savedAt).getTime() : 0;
      var bTime = b.savedAt ? new Date(b.savedAt).getTime() : 0;
      return bTime - aTime;
    });
    var recent = sorted.slice(0, 3);

    el.sjRecentList.innerHTML = '';
    for (var i = 0; i < recent.length; i++) {
      (function (proj) {
        var card = document.createElement('div');
        card.className = 'sj-recent-card';

        var jurisdictionText = proj.jurisdictionName || 'Unknown jurisdiction';
        var savedText = formatRelativeDate(proj.savedAt);
        var stepsText = proj.completedSteps
          ? proj.completedSteps + ' step' + (proj.completedSteps === 1 ? '' : 's') + ' completed'
          : 'Not yet started';

        card.innerHTML =
          '<p class="sj-recent-card__name">' + _esc(jurisdictionText) + '</p>' +
          '<p class="sj-recent-card__meta">' + _esc(savedText) + ' &middot; ' + _esc(stepsText) + '</p>' +
          '<a class="sj-recent-card__resume" href="housing-needs-assessment.html" data-proj-id="' + _esc(proj.id) + '">Resume →</a>';

        // Clicking Resume activates this project first
        var resumeLink = card.querySelector('.sj-recent-card__resume');
        resumeLink.addEventListener('click', function (e) {
          var projId = this.getAttribute('data-proj-id');
          try {
            if (global.WorkflowState && typeof global.WorkflowState.loadProject === 'function') {
              global.WorkflowState.loadProject(projId);
            }
          } catch (err) {
            // non-fatal — navigation will still proceed
          }
        });

        el.sjRecentList.appendChild(card);
      }(recent[i]));
    }

    el.sjRecent.hidden = false;
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 10. Restore pre-selected county from WorkflowState
   * ───────────────────────────────────────────────────────────────────────── */

  function restoreFromWorkflowState() {
    // #12: if arriving via ?new=1, start a fresh project instead of restoring.
    // F231 — Don't create the project here with a placeholder name. Just
    // clear the active project so setJurisdiction() (called when the user
    // picks a county/place) creates one named "Project — {jurisdiction}".
    // The old code created "New Project" up front, and because setJurisdiction
    // skips newProject() when an active one exists, the project stayed
    // forever named "New Project" — confusing in the switcher dropdown.
    try {
      var sp = new URLSearchParams(global.location.search);
      if (sp.get('new') === '1') {
        try {
          global.localStorage.removeItem('coho_wf_active');
        } catch (_) {}
        // Also clear any in-memory cached active (set in this tab from
        // a prior visit). The WorkflowState API exposes _setActive via
        // its internals object on some builds; fall through silently if not.
        try {
          if (global.WorkflowState && global.WorkflowState._internals && global.WorkflowState._internals.setActiveProject) {
            global.WorkflowState._internals.setActiveProject(null);
          }
        } catch (_) {}
        return;   // blank slate — don't pre-fill anything
      }
    } catch (_) {}

    if (!global.WorkflowState || typeof global.WorkflowState.getStep !== 'function') { return; }
    var step;
    try { step = global.WorkflowState.getStep('jurisdiction'); } catch (e) { return; }
    if (!step || !step.fips || !step.name) { return; }

    // Find matching county object
    var county = null;
    for (var i = 0; i < CO_COUNTIES.length; i++) {
      if (CO_COUNTIES[i].fips === step.fips) {
        county = CO_COUNTIES[i];
        break;
      }
    }
    if (!county) { return; }

    // Showing a saved choice is not making one. selectCounty() saves on pick,
    // and here it would save the county alone before the city is restored —
    // or for good, if geo-config has not loaded and the place cannot be
    // looked up — overwriting the place the reader chose last time.
    state.restoring = true;
    try {
      selectCounty(county);

      // Restore city if saved
      if (step.type === 'city' && step.displayName) {
        var cityName = step.displayName;
        el.citySearch.value = cityName;
        selectCity(cityName);
      }
    } finally {
      state.restoring = false;
    }
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 11. Continue button handler
   * ───────────────────────────────────────────────────────────────────────── */

  function handleContinue() {
    if (!state.selectedCounty) { return; }
    persistSelection();

    // The moment a novice actually meets the assessment. This used to land
    // them in the 53-section full report; it now opens part 1 of 5, which
    // links onward to the rest and to the full report.
    //
    // Unless the reader was sent here from somewhere else. The homepage links
    // into every guided-path page except this one, so someone who clicked
    // "Deal Calculator" and was asked for a jurisdiction first is returned to
    // the deal calculator, not deposited at step 3 having lost what they came
    // for.
    global.location.href = returnTarget() || 'hna-what-housing-exists.html';
  }

  /**
   * Save the current pick as the project's jurisdiction.
   *
   * Runs on every pick, not only on Continue. Step 1 has other ways out — the
   * "Go on to Opportunity Finder" box (then "Step 1 of 7"; five steps since 4 Dec 2026), the step rail, the site
   * nav — and until 2026-09-25 each of them left with nothing saved: the
   * header still read "+ Choose jurisdiction" after a pick, and steps 3-7
   * showed the State of Colorado. Following the numbered steps, 1 then 2,
   * was the likeliest way to lose the choice (G3 dry run).
   */
  function persistSelection() {
    if (!state.selectedCounty || state.restoring) { return; }

    var fips       = state.selectedCounty.fips;
    var countyName = formatCountyName(state.selectedCounty.name);
    var cityName   = (el.citySearch.value.trim()) || null;

    // Persist into WorkflowState (create project if none active)
    if (global.WorkflowState && typeof global.WorkflowState.setJurisdiction === 'function') {
      try {
        if (!global.WorkflowState.getActiveProject() && typeof global.WorkflowState.newProject === 'function') {
          global.WorkflowState.newProject(countyName + ' Analysis');
        }
        var payload = {
          geoType: 'county',
          geoid: fips,
          name: countyName,
          countyFips: fips,
          countyName: countyName,
          fips: fips,
          type: 'county',
          displayName: null,
          placeGeoid: null
        };
        if (cityName) {
          var place = findSelectedPlaceRecord(cityName);
          if (place && place.geoid) {
            var placeCountyFips = place.containingCounty || place.county_fips || fips;
            var placeCountyName = countyLabelFromFips(placeCountyFips) || countyName;
            payload = {
              geoType: place.type === 'cdp' ? 'cdp' : 'place',
              geoid: place.geoid,
              name: place.label || place.name || cityName,
              countyFips: placeCountyFips,
              countyName: placeCountyName,
              fips: placeCountyFips,
              type: 'city',
              displayName: place.label || place.name || cityName,
              placeGeoid: place.geoid
            };
          }
        }
        global.WorkflowState.setJurisdiction(payload);
      } catch (e) {
        console.warn('[jurisdiction-selector] WorkflowState.setJurisdiction failed:', e);
      }
    }
  }

  /**
   * Where to go after a jurisdiction is chosen, from ?next=.
   *
   * ALLOWLISTED, because this is a redirect target a stranger can put in a
   * link. Only the guided path's own pages are accepted, matched by exact
   * filename against workflow-progress.js STEPS — the canonical sequence, so
   * this cannot drift from the rail the way a second hard-coded list would.
   * Anything else, including any absolute URL, is ignored rather than
   * sanitised: a value this function does not recognise is not a destination.
   */
  /**
   * Relabel the continue button when the reader is being sent back somewhere.
   *
   * The button reads "Begin Housing Needs Assessment", which is true for the
   * normal route and false for a reader returned to the deal calculator. A
   * control that names a destination it does not go to is the same defect as
   * a number that means something other than it says.
   */
  function syncContinueLabel() {
    var target = returnTarget();
    if (!target) return;
    var btn = global.document && global.document.getElementById('sjContinueBtn');
    if (!btn) return;
    var label = null;
    try {
      var NA = global.WorkflowNextAction;
      var steps = (global.WorkflowProgress || {}).STEPS || [];
      for (var i = 0; i < steps.length; i++) {
        if (steps[i].href === target) {
          label = (NA && NA.steps && NA.steps().labels[steps[i].key]) || steps[i].label;
          break;
        }
      }
      // A routed page (the for-sale study) is named by the current route.
      var WP = global.WorkflowProgress;
      if (!label && WP && typeof WP.routeSteps === 'function') {
        var route = WP.routeSteps();
        for (var r = 0; r < route.length; r++) {
          if (route[r].href === target) { label = route[r].label; break; }
        }
      }
    } catch (e) { /* fall through to the generic wording */ }
    btn.textContent = label ? ('Continue to ' + label + ' \u2192') : 'Continue \u2192';
  }

  function returnTarget() {
    var raw;
    try {
      raw = new global.URLSearchParams(global.location.search).get('next');
    } catch (e) { return null; }
    if (!raw) return null;
    var WP = global.WorkflowProgress;
    // A step page's Next link also sends step=N. The reader may change the
    // product on this page, so step N is read from the route as it is now
    // (the rail's own href) rather than the page named when they left.
    try {
      var stepNum = Number(new global.URLSearchParams(global.location.search).get('step'));
      if (stepNum && WP && typeof WP.routeSteps === 'function') {
        var now = WP.routeSteps();
        for (var n = 0; n < now.length; n++) {
          if (now[n].num === stepNum && now[n].href !== 'select-jurisdiction.html') return now[n].href;
        }
      }
    } catch (e) { /* fall back to next= */ }
    var steps = (WP && Object.prototype.toString.call(WP.STEPS) === '[object Array]')
      ? WP.STEPS.slice() : [];
    // A product route sends readers to pages STEPS does not list (the
    // for-sale route's deal-calculator.html?mode=ownership). Those are the
    // rail's own hrefs too, so they join the allowlist; nothing else does.
    if (WP && typeof WP.stepsFor === 'function' && WP.PRODUCTS) {
      for (var p = 0; p < WP.PRODUCTS.length; p++) {
        var route = WP.stepsFor(WP.PRODUCTS[p].id);
        for (var r = 0; r < route.length; r++) {
          if (route[r].routed) steps.push(route[r]);
          if (route[r].companion) steps.push(route[r].companion);
        }
      }
    }
    for (var i = 0; i < steps.length; i++) {
      // Return the RAIL's own href, not the string from the URL. They are
      // equal here, so this changes no behaviour — but the value that reaches
      // location.href now provably originates from workflow-progress.js
      // rather than from a query parameter. The `next` param only selects
      // which known destination to use; it never becomes one.
      if (steps[i].href === raw && steps[i].href !== 'select-jurisdiction.html') {
        return steps[i].href;
      }
    }
    return null;
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 12. HTML escape helper
   * ───────────────────────────────────────────────────────────────────────── */

  function _esc(str) {
    if (str === null || str === undefined) { return ''; }
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 13. init — wire up everything
   * ───────────────────────────────────────────────────────────────────────── */

  function init() {
    // Gather DOM refs
    el.countySearch    = document.getElementById('countySearch');
    el.countyResults   = document.getElementById('countyResults');
    el.countyHint      = document.getElementById('countyHint');
    el.cityFieldGroup  = document.getElementById('cityFieldGroup');
    el.citySearch      = document.getElementById('citySearch');
    el.cityResults     = document.getElementById('cityResults');
    el.sjSelection     = document.getElementById('sjSelection');
    el.sjSelectionName = document.getElementById('sjSelectionName');
    el.sjSelectionSub  = document.getElementById('sjSelectionSub');
    el.sjClearBtn      = document.getElementById('sjClearBtn');
    el.sjContinueBtn   = document.getElementById('sjContinueBtn');
    el.sjActionNote    = document.getElementById('sjActionNote');
    // Say where the button actually goes when ?next= is steering it. Run
    // again on load: this file is included before workflow-next-action.js on
    // select-jurisdiction.html, so the fuller step names ("Deal Calculator"
    // rather than the rail's "Deal") are not available on the first pass.
    syncContinueLabel();
    if (global.addEventListener) global.addEventListener('load', syncContinueLabel);
    // The product picked on this page changes where step=N leads.
    if (global.document && global.document.addEventListener) global.document.addEventListener('workflow:product-changed', syncContinueLabel);
    el.sjRecent        = document.getElementById('sjRecent');
    el.sjRecentList    = document.getElementById('sjRecentList');

    if (!el.countySearch) { return; } // not on the right page

    // F99 — Preload geo-config so direct city search works before any
    // county pick. Previously the geo blob only loaded after a county was
    // selected, so typing a city first hit an empty cache.
    loadGeoConfig(function () { /* warmed */ });

    // County search — input handler
    el.countySearch.addEventListener('input', function () {
      var matches = filterCounties(this.value);
      renderCountyResults(matches);
      // If user clears the field after a county was selected, reset
      if (!this.value.trim() && state.selectedCounty) {
        resetSelection();
      }
    });

    el.countySearch.addEventListener('focus', function () {
      if (!state.selectedCounty) {
        var matches = filterCounties(this.value);
        renderCountyResults(matches);
      }
    });

    el.countySearch.addEventListener('blur', function () {
      // Delay so mousedown on result fires first
      setTimeout(hideCountyResults, 180);
    });

    el.countySearch.addEventListener('keydown', handleCountyKeydown);

    // F99 — City/CDP search now works WITHOUT a county pre-selected.
    // If user has already picked a county, search is scoped to that county
    // (existing behavior). If no county is selected, search globally across
    // all 482 CO places + CDPs; on selection, auto-derive + set the county
    // from the place's containingCounty.
    el.citySearch.addEventListener('input', function () {
      var val = this.value.trim();
      state.selectedCity = val || null;
      if (state.selectedCounty) {
        el.sjSelectionSub.textContent = val ? val + ', CO' : '';
      }
      if (state.selectedCounty && state.citiesForCounty.length > 0) {
        // Scoped search within selected county.
        var matches = filterCities(val);
        renderCityResults(matches.map(function (c) { return c.name; }));
      } else if (val.length >= 2) {
        // Global search — only after the user has typed 2+ chars so we
        // don't show every CO place on first keystroke. Stash the match
        // metadata on state so selectCityGlobal can find it on click.
        var globalMatches = filterCitiesGlobal(val);
        state._lastGlobalMatches = globalMatches;
        renderCityResults(globalMatches.map(function (c) { return c.name; }), true);
      } else {
        hideCityResults();
      }
    });

    el.citySearch.addEventListener('focus', function () {
      if (state.selectedCounty && state.citiesForCounty.length > 0 && !state.selectedCity) {
        renderCityResults(filterCities('').map(function (c) { return c.name; }));
      }
    });

    el.citySearch.addEventListener('keydown', handleCityKeydown);

    el.citySearch.addEventListener('blur', function () {
      setTimeout(hideCityResults, 180);
    });

    // Clear / change button
    el.sjClearBtn.addEventListener('click', resetSelection);

    // Continue button
    el.sjContinueBtn.addEventListener('click', handleContinue);

    // Close dropdowns on outside click
    document.addEventListener('click', function (e) {
      if (!el.countySearch.contains(e.target) && !el.countyResults.contains(e.target)) {
        hideCountyResults();
      }
      if (!el.citySearch.contains(e.target) && !el.cityResults.contains(e.target)) {
        hideCityResults();
      }
    });

    // Restore any existing state
    restoreFromWorkflowState();

    // Load recent projects panel
    loadRecentProjects();
  }

  /* ─────────────────────────────────────────────────────────────────────────
   * 14. Bootstrap
   * ───────────────────────────────────────────────────────────────────────── */

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  // Expose for testing. returnTarget is the allowlist that decides where a
  // reader is sent after choosing a jurisdiction; a guard has to exercise the
  // real one rather than restate its rules.
  global.JurisdictionSelector = { returnTarget: returnTarget };

}(window));
