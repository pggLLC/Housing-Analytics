/**
 * hna-controller.js
 * Responsibility: Init, state management, data fetching, event orchestration.
 * Dependencies: window.HNAUtils, window.HNARenderers
 * Exposes: window.HNAController, window.HNAState, window.__HNA_* globals
 */
(function () {
  'use strict';

  window.HNAState = {
    state: { current: null, lastProj: null, trendCache: {}, derived: null, prevProfile: {}, chasData: null, permitsDoc: null, combinedMembers: [], combinedRegions: null, combinedDatasets: null, prop123Jurisdictions: null },
    charts: {},
    map: null,
    boundaryLayer: null,
    lihtcLayer: null,
    qctLayer: null,
    ddaLayer: null,
    allLihtcFeatures: [],
    // F174 — populated by renderAffordableHousingLayer when properties.json
    // loads. Used by lihtcPopupHtml to surface preservation candidacy
    // inside the standard LIHTC tooltip so users don't need to toggle
    // a second layer to see if a deal is preservation-eligible.
    _preservationFeats: [],
    lihtcDataSource: 'HUD',
    _lihtcRequestSeq: 0,
    _censusApiWarnDone: false,
    els: null, // initialized in init() after DOM is ready
  };

  // Tells page components (js/components/place-deals-limits.js) which geography the report
  // now shows. The URL can open a geography other than the saved workflow jurisdiction, and
  // combined/regional views never write one, so components read this rather than WorkflowState.
  function _announceGeography() {
    try {
      document.dispatchEvent(new CustomEvent('hna:geography-changed', { detail: window.HNAState.state.current }));
    } catch (_) {}
  }

  window.HNAState.els = {
    geoType: document.getElementById('geoType'),
    geoSelect: document.getElementById('geoSelect'),
    combineGeosToggle: document.getElementById('combineGeosToggle'),
    combinedGeosPanel: document.getElementById('combinedGeosPanel'),
    combinedGeoChips: document.getElementById('combinedGeoChips'),
    btnAddCombinedGeo: document.getElementById('btnAddCombinedGeo'),
    btnClearCombinedGeos: document.getElementById('btnClearCombinedGeos'),
    btnRefresh: document.getElementById('btnRefresh'),
    btnPdf: document.getElementById('btnPdf'),
    btnCsv: document.getElementById('btnCsv'),
    btnJson: document.getElementById('btnJson'),
    banner: document.getElementById('hnaBanner'),
    geoContextPill: document.getElementById('geoContextPill'),
    execNarrative: document.getElementById('execNarrative'),

    statPop: document.getElementById('statPop'),
    statPopSrc: document.getElementById('statPopSrc'),
    statPopYoy: document.getElementById('statPopYoy'),
    statMhi: document.getElementById('statMhi'),
    statMhiSrc: document.getElementById('statMhiSrc'),
    statMhiYoy: document.getElementById('statMhiYoy'),
    statHomeValue: document.getElementById('statHomeValue'),
    statHomeValueSrc: document.getElementById('statHomeValueSrc'),
    statHomeValueYoy: document.getElementById('statHomeValueYoy'),
    statRent: document.getElementById('statRent'),
    statRentSrc: document.getElementById('statRentSrc'),
    statRentYoy: document.getElementById('statRentYoy'),
    statTenure: document.getElementById('statTenure'),
    statTenureSrc: document.getElementById('statTenureSrc'),
    statRentBurden: document.getElementById('statRentBurden'),
    statRentBurdenSrc: document.getElementById('statRentBurdenSrc'),
    statIncomeNeed: document.getElementById('statIncomeNeed'),
    statIncomeNeedNote: document.getElementById('statIncomeNeedNote'),
    statCommute: document.getElementById('statCommute'),
    statCommuteSrc: document.getElementById('statCommuteSrc'),

    localResources: document.getElementById('localResources'),
    affordAssumptions: document.getElementById('affordAssumptions'),

    methodology: document.getElementById('methodology'),
    lehdNote: document.getElementById('lehdNote'),
    lehdVintageBanner: document.getElementById('lehdVintageBanner'),
    lehdVintageYear: document.getElementById('lehdVintageYear'),
    seniorNote: document.getElementById('seniorNote'),

    statBaseUnits: document.getElementById('statBaseUnits'),
    statBaseUnitsSrc: document.getElementById('statBaseUnitsSrc'),
    statTargetVac: document.getElementById('statTargetVac'),
    statUnitsNeed: document.getElementById('statUnitsNeed'),
    statUnitsNeedBasis: document.getElementById('statUnitsNeedBasis'),
    statNetMig: document.getElementById('statNetMig'),
    needNote: document.getElementById('needNote'),

    assumpHorizon: document.getElementById('assumpHorizon'),
    assumpVacancy: document.getElementById('assumpVacancy'),
    assumpVacancyVal: document.getElementById('assumpVacancyVal'),

    // LIHTC / QCT / DDA
    statLihtcCount: document.getElementById('statLihtcCount'),
    statLihtcUnits: document.getElementById('statLihtcUnits'),
    statQctCount: document.getElementById('statQctCount'),
    statDdaStatus: document.getElementById('statDdaStatus'),
    statDdaNote: document.getElementById('statDdaNote'),
    lihtcInfoPanel: document.getElementById('lihtcInfoPanel'),
    lihtcMapStatus: document.getElementById('lihtcMapStatus'),
    layerLihtc: document.getElementById('layerLihtc'),
    layerQct: document.getElementById('layerQct'),
    layerDda: document.getElementById('layerDda'),
    // F173 — non-LIHTC affordable property toggles (AHL sub-layers)
    layerHudMf: document.getElementById('layerHudMf'),
    layerUsdaRd: document.getElementById('layerUsdaRd'),
    layerPbv: document.getElementById('layerPbv'),
    layerPreservation: document.getElementById('layerPreservation'),

  };

  // Charts

  var fetchWithTimeout = window.fetchWithTimeout || function (url, options, timeoutMs) {
    // Minimal inline fallback in case fetch-helper.js is not loaded first.
    // Uses the same 15s default as the shared implementation in fetch-helper.js.
    timeoutMs = timeoutMs || 15000;
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, timeoutMs);
    var merged = Object.assign({}, options || {}, { signal: ctrl.signal });
    return fetch(url, merged).then(function (res) {
      clearTimeout(timer);
      return res;
    }, function (err) {
      clearTimeout(timer);
      throw err;
    });
  };


  async function exportPdf(){
    // Delegate to the dedicated export module (js/hna-export.js).
    // Falls back to the print dialog if the module is not yet loaded.
    if (window.__HNA_exportPdf){
      return window.__HNA_exportPdf();
    }
    window.print();
  }

  // --- Geography helpers ---

  function _withCdpSuffix(label) {
    const base = String(label || '').trim().replace(/\s*\(CDP\)\s*$/i, '');
    return base + ' (CDP)';
  }

  function buildSelect(){
    const type = window.HNAState.els.geoType.value;
    window.HNAState.els.geoSelect.innerHTML='';
    const cfg = window.__HNA_GEO_CONFIG;

    // State of Colorado — single fixed option
    if (type === 'state') {
      const opt = document.createElement('option');
      opt.value = '08';
      opt.textContent = 'State of Colorado';
      opt.selected = true;
      window.HNAState.els.geoSelect.appendChild(opt);
      _announceGeoOptions(1, 'state');
      return;
    }

    // Prefer full list from config for each type; fall back to featured items
    if (type === 'county' && Array.isArray(cfg?.counties) && cfg.counties.length){
      for (const c of cfg.counties){
        const opt = document.createElement('option');
        opt.value = c.geoid;
        opt.textContent = c.label;
        if (c.geoid === window.HNAUtils.DEFAULTS.geoId) opt.selected = true;
        window.HNAState.els.geoSelect.appendChild(opt);
      }
      _announceGeoOptions(cfg.counties.length, 'county');
      return;
    }

    if (type === 'place'){
      // Combine incorporated places + CDPs into one sorted list so all
      // 263 Colorado municipalities are discoverable in a single dropdown.
      // Each option carries a data-subtype attribute ('place' or 'cdp') so
      // fetchBoundary() can select the correct TIGERweb layer.
      const combined = [];
      for (const p of (cfg?.places || [])) combined.push({ geoid: p.geoid, label: p.label, subtype: 'place' });
      for (const c of (cfg?.cdps  || [])) combined.push({ geoid: c.geoid, label: c.label, subtype: 'cdp'   });
      combined.sort((a, b) => a.label.localeCompare(b.label));
      for (const item of combined){
        const opt = document.createElement('option');
        opt.value = item.geoid;
        opt.textContent = item.subtype === 'cdp' ? _withCdpSuffix(item.label) : item.label;
        opt.setAttribute('data-subtype', item.subtype);
        window.HNAState.els.geoSelect.appendChild(opt);
      }
      const regions = window.HNAState.state.combinedRegions && window.HNAState.state.combinedRegions.regions;
      if (Array.isArray(regions) && regions.length) {
        const group = document.createElement('optgroup');
        group.label = 'Regions';
        for (const region of regions) {
          const opt = document.createElement('option');
          opt.value = 'region:' + region.id;
          opt.textContent = region.label;
          opt.setAttribute('data-region-id', region.id);
          opt.setAttribute('data-members', JSON.stringify(region.members || []));
          group.appendChild(opt);
        }
        window.HNAState.els.geoSelect.appendChild(group);
      }
      if (!window.HNAState.els.geoSelect.value && combined[0]) window.HNAState.els.geoSelect.value = combined[0].geoid;
      _announceGeoOptions(combined.length, 'municipality');
      return;
    }

    if (type === 'cdp' && Array.isArray(cfg?.cdps) && cfg.cdps.length){
      for (const c of cfg.cdps){
        const opt = document.createElement('option');
        opt.value = c.geoid;
        opt.textContent = _withCdpSuffix(c.label);
        opt.setAttribute('data-subtype', 'cdp');
        window.HNAState.els.geoSelect.appendChild(opt);
      }
      if (!window.HNAState.els.geoSelect.value && cfg.cdps[0]) window.HNAState.els.geoSelect.value = cfg.cdps[0].geoid;
      _announceGeoOptions(cfg.cdps.length, 'census-designated place');
      return;
    }

    // Fall back to featured items filtered by type
    const list = (cfg?.featured || window.HNAUtils.FEATURED).filter(x => x.type === type);
    for (const g of list){
      const opt = document.createElement('option');
      opt.value = g.geoid;
      opt.textContent = g.label;
      if (g.geoid === window.HNAUtils.DEFAULTS.geoId) opt.selected = true;
      window.HNAState.els.geoSelect.appendChild(opt);
    }

    // Ensure something selected
    if (!window.HNAState.els.geoSelect.value && list[0]) window.HNAState.els.geoSelect.value = list[0].geoid;
    _announceGeoOptions(list.length, type);
  }

  /**
   * Update the #geoSelectHint element so screen readers know how many options
   * are available after the geography type changes (Recommendation 5.5).
   */

  function _announceGeoOptions(count, typeName) {
    var hint = document.getElementById('geoSelectHint');
    if (hint) {
      // "municipality" + "s" read "municipalitys"; name the plural outright.
      var PLURAL = { county: 'counties', municipality: 'municipalities', place: 'places', cdp: 'CDPs', state: 'states' };
      var noun = count === 1 ? typeName : (PLURAL[typeName] || typeName + 's');
      hint.textContent = count + ' ' + noun + ' available';
    }
  }

  function _selectedOption() {
    const sel = window.HNAState.els.geoSelect;
    return sel && sel.options ? sel.options[sel.selectedIndex] : null;
  }

  function _labelForMember(member) {
    if (!member) return '';
    const conf = window.__HNA_GEO_CONFIG || {};
    const all = [
      ...(conf.counties || []),
      ...(conf.places || []),
      ...(conf.cdps || []),
      ...(conf.featured || window.HNAUtils.FEATURED || []),
    ];
    const found = all.find(x => String(x.geoid) === String(member.geoid));
    return found ? found.label : member.geoid;
  }

  function _registryHasGeoid(geoid) {
    const id = String(geoid || '');
    const registry = window.__HNA_GEOGRAPHY_REGISTRY;
    return !!(id && registry && Array.isArray(registry.geographies) &&
      registry.geographies.some(geo => String(geo && geo.geoid) === id));
  }

  function _resolveIncomingGeoid(geoType, geoid) {
    const id = String(geoid || '');
    if (!id || !/^(place|cdp)$/.test(String(geoType || ''))) return id;
    if (_registryHasGeoid(id)) return id;
    const aliases = window.__HNA_PLACE_PHANTOM_ALIASES || {};
    const canonical = aliases[id];
    if (canonical && _registryHasGeoid(canonical)) {
      if (window.HNAUtils.DEBUG_HNA) {
        console.info('[HNA] resolved retired phantom GEOID ' + id + ' -> ' + canonical);
      }
      return canonical;
    }
    return id;
  }

  function _syncUrlGeoidAlias(originalGeoid, canonicalGeoid) {
    if (!originalGeoid || !canonicalGeoid || String(originalGeoid) === String(canonicalGeoid)) return;
    try {
      const url = new URL(window.location.href);
      let changed = false;
      if (url.searchParams.get('geoid') === String(originalGeoid)) {
        url.searchParams.set('geoid', canonicalGeoid);
        changed = true;
      }
      if (url.searchParams.get('fips') === String(originalGeoid)) {
        url.searchParams.set('fips', canonicalGeoid);
        changed = true;
      }
      if (changed) window.history.replaceState(null, '', url.toString());
    } catch (_) {}
  }

  function _memberFromCurrentSelect() {
    const opt = _selectedOption();
    if (!opt || opt.getAttribute('data-region-id')) return null;
    const gt = window.HNAState.els.geoType.value;
    if (!/^(place|cdp|county)$/.test(gt)) return null;
    const subtype = opt.getAttribute('data-subtype');
    return { geoType: subtype || gt, geoid: window.HNAState.els.geoSelect.value };
  }

  function _syncJurisdictionToUrl() {
    if (window.HNAState.els.combineGeosToggle && window.HNAState.els.combineGeosToggle.checked) return;
    var selected = _selectedOption();
    if (!selected || selected.getAttribute('data-region-id')) return;
    var geoid = window.HNAState.els.geoSelect.value;
    var selectorType = window.HNAState.els.geoType.value;
    if (!geoid || !selectorType) return;
    var subtype = selected.getAttribute('data-subtype');
    var geoType = selectorType === 'place' ? (subtype || 'place') : selectorType;
    try {
      var url = new URL(window.location.href);
      url.searchParams.set('geoid', geoid);
      url.searchParams.set('geoType', geoType);
      // Reuse the controller's existing explicit-URL precedence path so a
      // shared link wins over the recipient's saved WorkflowState selection.
      url.searchParams.set('auto', '1');
      url.searchParams.delete('fips');
      url.searchParams.delete('region');
      url.searchParams.delete('geos');
      url.searchParams.delete('combinedMode');
      window.history.replaceState(null, '', url.toString());
    } catch (e) {
      if (typeof console !== 'undefined' && console.warn) {
        console.warn('[HNA] URL jurisdiction sync failed:', e && e.message);
      }
    }
  }

  function _combinedMemberFromUrlGeoid(geoid) {
    const rawId = String(geoid || '');
    const id = _resolveIncomingGeoid(rawId.length === 7 ? 'place' : 'county', rawId);
    const cfg = window.__HNA_GEO_CONFIG || {};
    const hasGeoid = (items) => Array.isArray(items) && items.some(item => String(item && item.geoid) === id);
    const featuredByType = (type) => (cfg.featured || window.HNAUtils.FEATURED || []).filter(item => item && item.type === type);
    if (hasGeoid(cfg.counties) || hasGeoid(featuredByType('county'))) {
      return { geoType: 'county', geoid: id };
    }
    if (hasGeoid(cfg.cdps) || hasGeoid(featuredByType('cdp'))) {
      return { geoType: 'cdp', geoid: id };
    }
    if (hasGeoid(cfg.places) || hasGeoid(featuredByType('place'))) {
      return { geoType: 'place', geoid: id };
    }
    return {
      geoType: id.length === 5 ? 'county' : 'place',
      geoid: id,
    };
  }

  function _regionFromCurrentSelect() {
    const opt = _selectedOption();
    if (!opt) return null;
    const id = opt.getAttribute('data-region-id');
    if (!id) return null;
    const regions = window.HNAState.state.combinedRegions && window.HNAState.state.combinedRegions.regions || [];
    return regions.find(r => r.id === id) || null;
  }

  function _renderCombinedChips() {
    const box = window.HNAState.els.combinedGeoChips;
    if (!box) return;
    box.innerHTML = '';
    (window.HNAState.state.combinedMembers || []).forEach((member, idx) => {
      const chip = document.createElement('span');
      chip.style.cssText = 'display:inline-flex;align-items:center;gap:.35rem;border:1px solid var(--border);border-radius:999px;padding:.18rem .45rem;font-size:1rem;background:var(--card);';
      const text = document.createElement('span');
      text.textContent = _labelForMember(member);
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.textContent = '×';
      btn.setAttribute('aria-label', 'Remove ' + text.textContent);
      btn.style.cssText = 'border:0;background:transparent;color:var(--muted);font-weight:800;cursor:pointer;';
      btn.addEventListener('click', () => {
        window.HNAState.state.combinedMembers.splice(idx, 1);
        _renderCombinedChips();
        if (typeof window.__announceUpdate === 'function') window.__announceUpdate('Combined member removed');
      });
      chip.appendChild(text);
      chip.appendChild(btn);
      box.appendChild(chip);
    });
  }

  function _syncCombinedPanel() {
    const on = !!(window.HNAState.els.combineGeosToggle && window.HNAState.els.combineGeosToggle.checked);
    if (window.HNAState.els.combinedGeosPanel) window.HNAState.els.combinedGeosPanel.hidden = !on;
    if (on) _ensurePairedCountyView();
    _renderCombinedChips();
  }

  function _combinedMode() {
    const checked = document.querySelector('input[name="combinedGeoMode"]:checked');
    return checked && checked.value === 'regional' ? 'regional' : 'blended';
  }

  function _isMultiJurisdictionSelection(selection) {
    return !!(selection && (selection.geoType === 'combined' || selection.geoType === 'regional-comparison'));
  }

  function _addCurrentCombinedMember() {
    const member = _memberFromCurrentSelect();
    if (!member) {
      window.HNARenderers.setBanner('Combined areas can include only places, CDPs, or counties. Select County or Incorporated Place (+ CDP) first.', 'warn');
      return false;
    }
    const key = member.geoType + ':' + member.geoid;
    const list = window.HNAState.state.combinedMembers || [];
    if (list.some(m => (m.geoType + ':' + m.geoid) === key)) return false;
    if (list.length >= 6) {
      window.HNARenderers.setBanner('Combined areas support up to 6 members.', 'warn');
      return false;
    }
    list.push(member);
    window.HNAState.state.combinedMembers = list;
    _renderCombinedChips();
    if (typeof window.__announceUpdate === 'function') window.__announceUpdate('Combined member added: ' + _labelForMember(member));
    return true;
  }


  function _ensurePairedCountyView() {
    var panel = window.HNAState.els.combinedGeosPanel;
    if (!panel || document.getElementById('pairedCountyPanel')) return;
    var wrap = document.createElement('div');
    wrap.id = 'pairedCountyPanel';
    wrap.style.cssText = 'margin-top:.55rem;border-top:1px solid var(--border);padding-top:.55rem;';
    wrap.innerHTML =
      '<button type="button" id="btnPairedCountyView" class="btn btn-secondary" style="font-size:1rem;padding:.35rem .55rem;">Compare with County</button>' +
      '<div id="pairedCountyResult" style="margin-top:.45rem;font-size:1rem;color:var(--muted);" aria-live="polite"></div>';
    panel.appendChild(wrap);
    var btn = document.getElementById('btnPairedCountyView');
    if (btn) btn.addEventListener('click', _renderPairedCountyView);
  }

  async function _renderPairedCountyView() {
    var out = document.getElementById('pairedCountyResult');
    if (!out) return;
    var cur = window.HNAState.state.current || {};
    if (!/^(place|cdp)$/.test(cur.geoType || '') || !cur.contextCounty) {
      out.textContent = 'Select a place or CDP to compare it with its containing county.';
      return;
    }
    try {
      var datasets = await _loadCombinedDatasets();
      var paired = window.HNACombinedGeo && window.HNACombinedGeo.buildPairedCountyView
        ? window.HNACombinedGeo.buildPairedCountyView(
            { geoType: cur.geoType, geoid: cur.geoid },
            { geoType: 'county', geoid: cur.contextCounty },
            datasets
          )
        : null;
      if (!paired || !paired.valid) {
        out.textContent = paired && paired.errors ? paired.errors.join(' ') : 'Paired county view unavailable.';
        return;
      }
      out.innerHTML = '<div style="font-weight:700;color:var(--text);margin-bottom:.25rem;">Non-aggregating paired view</div>' +
        '<table style="width:100%;border-collapse:collapse;"><thead><tr>' +
        '<th style="text-align:left;padding:.25rem;border-bottom:1px solid var(--border);">Scope</th>' +
        '<th style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">Renter HH</th>' +
        '<th style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">Renter CB30</th>' +
        '<th style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">Owner CB30</th>' +
        '</tr></thead><tbody>' + paired.rows.map(function (r) {
          return '<tr><td style="padding:.25rem;border-bottom:1px solid var(--border);">' + r.name + ' <span style="color:var(--muted)">(' + r.scope + ')</span></td>' +
            '<td style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">' + window.HNAUtils.fmtNum(r.total_renter_hh) + '</td>' +
            '<td style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">' + (r.renter_cb30_share == null ? '\u2014' : window.HNAUtils.fmtPct(r.renter_cb30_share * 100)) + '</td>' +
            '<td style="text-align:right;padding:.25rem;border-bottom:1px solid var(--border);">' + (r.owner_cb30_share == null ? '\u2014' : window.HNAUtils.fmtPct(r.owner_cb30_share * 100)) + '</td></tr>';
        }).join('') + '</tbody></table>' +
        '<div style="margin-top:.25rem;color:var(--muted);">' + paired.note + '</div>';
    } catch (e) {
      out.textContent = 'Paired county view unavailable.';
      console.warn('[HNA] paired county view failed', e);
    }
  }

  function _clearCombinedMapOverlays() {
    window.HNAState._lihtcRequestSeq += 1;
    ['lihtcLayer', 'qctLayer', 'ddaLayer'].forEach((key) => {
      const layer = window.HNAState[key];
      if (layer && typeof layer.remove === 'function') layer.remove();
      window.HNAState[key] = null;
    });
    window.HNAState.allLihtcFeatures = [];
    if (window.HNAState.els.statLihtcCount) window.HNAState.els.statLihtcCount.textContent = '—';
    if (window.HNAState.els.statLihtcUnits) window.HNAState.els.statLihtcUnits.textContent = '—';
    if (window.HNAState.els.statQctCount) window.HNAState.els.statQctCount.textContent = '—';
    if (window.HNAState.els.statDdaStatus) window.HNAState.els.statDdaStatus.textContent = 'Not available';
    if (window.HNAState.els.statDdaNote) window.HNAState.els.statDdaNote.textContent = 'Not available for combined areas — view members individually.';
  }

  async function _loadCombinedDatasets() {
    if (window.HNAState.state.combinedDatasets) return window.HNAState.state.combinedDatasets;
    const [
      placeChas,
      countyChas,
      amiGapPlace,
      amiGapCounty,
      placeCountyLookup,
      crossCountyPlaces,
      aliases,
      homeValueCascade,
    ] = await Promise.all([
      loadJson('data/hna/place-chas.json'),
      loadJson(window.HNAUtils.PATHS.chasCostBurden),
      loadJson('data/co_ami_gap_by_place.json'),
      loadJson(window.HNAUtils.PATHS.acsAmiGap),
      loadJson('data/hna/derived/place_county_lookup.json'),
      loadJson('data/hna/cross-county-places.json'),
      loadJson('data/hna/place-phantom-aliases.json'),
      loadJson('data/hna/home-value-cascade.json'),
    ]);
    const datasets = {
      placeChas,
      countyChas,
      amiGapPlace,
      amiGapCounty,
      placeCountyLookup,
      crossCountyPlaces,
      aliases,
      homeValues: homeValueCascade && homeValueCascade.places,
    };
    window.HNAState.state.combinedDatasets = datasets;
    return datasets;
  }

  async function updateCombined(region) {
    updateScenarioBuilderLink(null);
    window.HNARenderers.showAllChartsLoading();
    window.HNARenderers.clearStats();
    const members = region ? (region.members || []) : (window.HNAState.state.combinedMembers || []);
    const label = region ? region.label : members.map(_labelForMember).join(' + ');
    if (!window.HNACombinedGeo) {
      window.HNARenderers.setBanner('Combined geography engine unavailable — verify locally.', 'warn');
      window.HNARenderers.hideChartLoading();
      return;
    }
    const datasets = await _loadCombinedDatasets();
    const validation = window.HNACombinedGeo.validateCombo(members, datasets);
    if (!validation.valid) {
      window.HNARenderers.setBanner(validation.errors.join(' '), 'warn');
      window.HNARenderers.hideChartLoading();
      return;
    }
    const result = window.HNACombinedGeo.aggregate(members, datasets);
    result.label = label || 'Combined screening area';
    result.memberLabels = validation.members.map(_labelForMember);
    _clearCombinedMapOverlays();
    window.HNARenderers.renderBoundary({ type: 'FeatureCollection', features: [] }, 'combined');
    window.HNARenderers.renderCombinedAssessment(result);
    window.HNAState.state.current = { geoType: 'combined', geoid: region ? ('region:' + region.id) : 'combined', label: result.label, members: validation.members, combinedResult: result };
    _announceGeography();
    window.HNAState.state.lastGeoLabel = result.label;
    try {
      const url = new URL(window.location.href);
      if (region) {
        url.searchParams.set('region', region.id);
        url.searchParams.delete('geos');
      } else {
        url.searchParams.set('geos', validation.members.map(function (m) { return m.geoid; }).join('+'));
        url.searchParams.delete('region');
      }
      url.searchParams.delete('combinedMode');
      window.history.replaceState(null, '', url.toString());
    } catch (_) {}
    if (typeof window.__announceUpdate === 'function') window.__announceUpdate('Combined area loaded: ' + result.label);
    window.HNARenderers.hideChartLoading();
  }

  async function updateRegionalComparison(region) {
    updateScenarioBuilderLink(null);
    window.HNARenderers.showAllChartsLoading();
    window.HNARenderers.clearStats();
    const members = region ? (region.members || []) : (window.HNAState.state.combinedMembers || []);
    const label = region ? region.label : members.map(_labelForMember).join(' + ');
    if (!members.length) {
      window.HNARenderers.setBanner('Select 2 to 6 jurisdictions for side-by-side comparison.', 'warn');
      window.HNARenderers.hideChartLoading();
      return;
    }
    const digests = await Promise.all(members.map(async function (member) {
      const digest = await loadJson('data/hna/jurisdiction-metrics-digest/' + member.geoid + '.json');
      return {
        member,
        label: _labelForMember(member),
        digest,
      };
    }));
    _clearCombinedMapOverlays();
    window.HNARenderers.renderBoundary({ type: 'FeatureCollection', features: [] }, 'combined');
    window.HNARenderers.renderRegionalComparison({
      label: label || 'Regional comparison',
      members: digests,
      cap: 6,
    });
    window.HNAState.state.current = {
      geoType: 'regional-comparison',
      geoid: region ? ('region:' + region.id) : 'regional-comparison',
      label: label || 'Regional comparison',
      members: digests.map(function (row) { return row.member; }),
      regionalComparison: digests,
    };
    _announceGeography();
    window.HNAState.state.lastGeoLabel = label || 'Regional comparison';
    try {
      const url = new URL(window.location.href);
      if (region) {
        url.searchParams.set('region', region.id);
        url.searchParams.delete('geos');
      } else {
        url.searchParams.set('geos', members.map(function (m) { return m.geoid; }).join('+'));
        url.searchParams.delete('region');
      }
      url.searchParams.set('combinedMode', 'regional');
      window.history.replaceState(null, '', url.toString());
    } catch (_) {}
    if (typeof window.__announceUpdate === 'function') window.__announceUpdate('Regional comparison loaded: ' + (label || 'selected jurisdictions'));
    window.HNARenderers.hideChartLoading();
  }


  async function fetchCoCountiesList(){
    // TIGERweb county layer (State_County MapServer/1) exposes the FIPS
    // field as STATE, not STATEFP. Querying STATEFP returns HTTP 400 —
    // the code path was silently erroring and the UI fell back to
    // a static county list.
    const base = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer/1/query';
    const params = new URLSearchParams({
      where: `STATE='${window.HNAUtils.STATE_FIPS_CO}'`,
      outFields: 'NAME,GEOID',
      f: 'json',
      returnGeometry: 'false',
      orderByFields: 'NAME'
    });
    const url = `${base}?${params.toString()}`;
    const r = await fetch(url);
    if (!r.ok) throw new Error('Failed to fetch county list');
    const d = await r.json();
    const counties = (d.features || []).map(f => {
        const name = f.attributes.NAME || '';
        const label = name.toLowerCase().endsWith('county') ? name : `${name} County`;
        return { geoid: f.attributes.GEOID, label };
      });
    return counties;
  }


  async function loadJson(url){
    // Resolve local paths through APP_BASE_PATH so they work on GitHub Pages sub-paths
    // (e.g. /Housing-Analytics/data/...) and on custom domains (/).
    const resolvedUrl = (!/^https?:\/\//i.test(url) && typeof window.resolveAssetUrl === 'function')
      ? window.resolveAssetUrl(url)
      : url;
    // cache:'no-store' bypasses the browser HTTP cache entirely. The server
    // already sends Cache-Control: no-store, but a previously-cached entry can
    // still be served on default 'no-cache' mode (must-revalidate may return
    // 304 from an in-memory copy). no-store closes that gap so a freshly-built
    // JSON shows up on reload without a hard refresh.
    const r = await fetchWithTimeout(resolvedUrl, {cache:'no-store'}, 20000);
    if (!r.ok) {
      const err = new Error(`HTTP ${r.status} ${resolvedUrl}`);
      err.httpStatus = r.status;
      throw err;
    }
    const text = await r.text();
    if (!text.trim()) throw new Error(`Empty response: ${resolvedUrl}`);
    return JSON.parse(text);
  }

  // --- TIGERweb boundary ---

  async function fetchBoundary(geoType, geoid){
    // Use TIGERweb MapServer for geometry as GeoJSON
    // States:    TIGERweb/State_County MapServer/0
    // Counties:  TIGERweb/State_County MapServer/1
    // Places:    TIGERweb/Places_CouSub_ConCity_SubMCD MapServer/4 (2025 vintage; was layer 2 pre-2025)
    // ConCities: TIGERweb/Places_CouSub_ConCity_SubMCD MapServer/3 (consolidated cities fallback)
    // CDPs:      TIGERweb/Places_CouSub_ConCity_SubMCD MapServer/5 (2025 vintage; was layer 4 pre-2025)

    const service = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/Places_CouSub_ConCity_SubMCD/MapServer';
    const countyService = 'https://tigerweb.geo.census.gov/arcgis/rest/services/TIGERweb/State_County/MapServer';
    // When geoType is 'place', check the selected option's data-subtype to distinguish
    // incorporated places (layer 4) from CDPs (layer 5) in the combined dropdown.
    let _effectiveType = geoType;
    if (geoType === 'place') {
      const selEl = window.HNAState.els.geoSelect;
      const selOpt = selEl && selEl.options && selEl.options[selEl.selectedIndex];
      const subtype = selOpt && selOpt.getAttribute('data-subtype');
      if (subtype === 'cdp') _effectiveType = 'cdp';
    }
    const layer = _effectiveType === 'state' ? 0 : _effectiveType === 'county' ? 1 : _effectiveType === 'place' ? 4 : _effectiveType === 'cdp' ? 5 : 4;
    const svc   = (_effectiveType === 'county' || _effectiveType === 'state') ? countyService : service;
    const base  = `${svc}/${layer}`;

    const where = `GEOID='${geoid}'`;
    const params = new URLSearchParams({
      where,
      outFields: '*',
      f: 'geojson',
      outSR: '4326',
    });
    const url = `${base}/query?${params.toString()}`;
    const r = await fetchWithTimeout(url, {}, 15000);
    if (!r.ok) throw new Error(`Boundary fetch failed (${r.status})`);
    const gj = await r.json();
    if (!Array.isArray(gj?.features) || gj.features.length === 0) {
      // For places, fall back to Consolidated Cities layer (layer 3) before giving up.
      // Some Colorado municipalities (e.g. Broomfield) are classified as consolidated
      // cities in TIGERweb and are absent from the Incorporated Places layer (layer 4).
      if (geoType === 'place') {
        const fallbackUrl = `${service}/3/query?${params.toString()}`;
        const fallbackResp = await fetchWithTimeout(fallbackUrl, {}, 15000);
        if (fallbackResp.ok) {
          const fallbackGj = await fallbackResp.json();
          if (Array.isArray(fallbackGj?.features) && fallbackGj.features.length > 0) return fallbackGj;
        }
      }
      // For CDPs, fall back to Incorporated Places layer (layer 4) in case the
      // CDP GEOID also appears there (e.g. reclassification between Census vintages).
      if (geoType === 'cdp') {
        const fallbackUrl = `${service}/4/query?${params.toString()}`;
        const fallbackResp = await fetchWithTimeout(fallbackUrl, {}, 15000);
        if (fallbackResp.ok) {
          const fallbackGj = await fallbackResp.json();
          if (Array.isArray(fallbackGj?.features) && fallbackGj.features.length > 0) return fallbackGj;
        }
      }
      throw new Error(`No boundary found for ${geoType} ${geoid} in TIGERweb`);
    }
    return gj;
  }


  function ensureMap(){
    if (window.HNAState.map) return;

    // The map section is not on every page that loads this controller. Leaflet
    // throws "Map container not found." rather than returning null, and the
    // throw happens inside an async chain, so it surfaces as an unhandled
    // rejection with no indication of which section is missing. Check first.
    if (!document.getElementById('hnaMap')) return;

    // Fix vendored Leaflet marker icon paths
    if (window.L && L.Icon && L.Icon.Default) {
      L.Icon.Default.mergeOptions({
        iconUrl:       'js/vendor/images/marker-icon.png',
        iconRetinaUrl: 'js/vendor/images/marker-icon-2x.png',
        shadowUrl:     'js/vendor/images/marker-shadow.png',
      });
    }

    window.HNAState.map = L.map('hnaMap', { scrollWheelZoom: false });
    if (window.addMapHomeButton) { addMapHomeButton(window.HNAState.map, { center: [39.0, -105.5], zoom: 7 }); }

    // F100 — Decorative county + place + CDP boundary overlay so the
    // HNA map shows jurisdictional context (county at all zoom levels,
    // places at zoom ≥ 9, CDPs at zoom ≥ 10).
    if (window.JurisdictionBoundaries) {
      try {
        window.JurisdictionBoundaries.attach(window.HNAState.map, {
          showCounties: true, showPlaces: true, showCdps: true,
          placesMinZoom: 9, cdpsMinZoom: 10,
        });
      } catch (e) { console.warn('[hna] jurisdiction boundaries attach failed', e); }
    }

    // F119 — All affordable housing properties color-coded by program.
    if (window.AffordableHousingLayer) {
      try { window.AffordableHousingLayer.attach(window.HNAState.map, { showLegend: true }); }
      catch (e) { console.warn('[hna] affordable housing layer attach failed', e); }
    }

    // --- Basemap tile providers ---
    const HNA_BASE_SESSION_KEY = 'hna-basemap';
    const BASEMAPS = {
      // Basemaps come from js/config/basemaps.js so the provider is decided in
      // one place. CARTO's anonymous tiles now arrive watermarked "API KEY
      // REQUIRED" — HTTP 200, valid PNG, defaced image.
      // OpenStreetMap streets open the map (paul's map rule, 11 Nov 2026), shown dark in dark mode.
      osm:         window.COHOBasemaps.street({ dark: false }),
      osmDark:     window.COHOBasemaps.street({ dark: true }),
      light:       window.COHOBasemaps.light(),
      dark:        window.COHOBasemaps.dark(),
      satellite:   L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri &mdash; Source: Esri, i-cubed, USDA, USGS, AEX, GeoEye, Getmapping, Aerogrid, IGN, IGP, UPR-EGP, and the GIS User Community', maxZoom: 18 }),
      'esri-gray': L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Light_Gray_Base/MapServer/tile/{z}/{y}/{x}', { attribution: 'Tiles &copy; Esri &mdash; Esri, DeLorme, NAVTEQ', maxZoom: 16 }),
    };
    const BASEMAP_LABELS = {
      osm: 'Streets (OpenStreetMap)', osmDark: 'Streets, dark', light: 'Light', dark: 'Dark',
      satellite: 'Satellite (Esri)', 'esri-gray': 'Gray Canvas (Esri)',
    };

    // Determine initial basemap: session choice → auto (OS/site theme)
    function autoKey() {
      if (document.documentElement.classList.contains('dark-mode'))  return 'osmDark';
      if (document.documentElement.classList.contains('light-mode')) return 'osm';
      return (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) ? 'osmDark' : 'osm';
    }
    const storedBase = (function(){ try { return sessionStorage.getItem(HNA_BASE_SESSION_KEY); } catch(_){ return null; } })();
    let userOverride = !!(storedBase && BASEMAPS[storedBase]);
    let activeKey = userOverride ? storedBase : autoKey();
    let activeBase = BASEMAPS[activeKey].addTo(window.HNAState.map);

    function swapBase(key) {
      if (!BASEMAPS[key] || key === activeKey) return;
      try { window.HNAState.map.removeLayer(activeBase); } catch(e) {}
      activeBase = BASEMAPS[key].addTo(window.HNAState.map);
      activeKey = key;
      activeBase.bringToBack();
    }

    // Fall back to OSM Standard if the selected tile provider is unreachable
    activeBase.once('tileerror', function() {
      if (activeKey !== 'osm' && activeKey !== 'osmDark') swapBase('osm');
    });
    // A scale bar in miles.
    window.COHOBasemaps.scale(window.HNAState.map);

    // --- Basemap selector Leaflet control (top-right corner of map) ---
    const BasemapControl = L.Control.extend({
      onAdd: function() {
        const div = L.DomUtil.create('div', 'leaflet-bar');
        div.style.cssText = 'background:var(--card,#fff);padding:4px 7px;border-radius:8px;' +
          'box-shadow:0 1px 5px rgba(0,0,0,.3);font-size:12px;line-height:1.4;';
        const lbl = L.DomUtil.create('label', '', div);
        lbl.style.cssText = 'display:flex;align-items:center;gap:4px;cursor:default;' +
          'white-space:nowrap;color:var(--text,#222);';
        lbl.innerHTML = '<span style="opacity:.65">Base:</span>';
        const sel = L.DomUtil.create('select', '', lbl);
        sel.style.cssText = 'font-size:11px;border:1px solid var(--border,#ccc);border-radius:5px;' +
          'background:var(--card,#fff);color:var(--text,#222);padding:1px 4px;cursor:pointer;';
        Object.keys(BASEMAPS).forEach(function(k) {
          const opt = document.createElement('option');
          opt.value = k; opt.textContent = BASEMAP_LABELS[k];
          if (k === activeKey) opt.selected = true;
          sel.appendChild(opt);
        });
        L.DomEvent.disableClickPropagation(div);
        L.DomEvent.disableScrollPropagation(div);
        sel.addEventListener('change', function() {
          swapBase(sel.value);
          userOverride = true;
          try { sessionStorage.setItem(HNA_BASE_SESSION_KEY, sel.value); } catch(_) {}
        });
        // Expose select for theme-sync updates
        div._sel = sel;
        return div;
      }
    });
    const basemapCtrl = new BasemapControl({ position: 'topright' });
    basemapCtrl.addTo(window.HNAState.map);

    // Auto-follow site dark/light theme when user hasn't manually chosen a basemap
    function syncTheme() {
      if (userOverride) return;
      const k = autoKey();
      if (k !== activeKey) {
        swapBase(k);
        if (basemapCtrl._container && basemapCtrl._container._sel) {
          basemapCtrl._container._sel.value = k;
        }
      }
    }
    if (window.MutationObserver) {
      new MutationObserver(syncTheme)
        .observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    }
    document.addEventListener('theme:changed', syncTheme);

    window.HNAState.map.setView([39.0, -108.55], 9);

    // Ensure map renders correctly after container is visible
    setTimeout(function(){ window.HNAState.map.invalidateSize(); }, 300);
    window.addEventListener('resize', function(){ window.HNAState.map.invalidateSize(); });

    // Update "LIHTC projects in area" panel whenever the map view changes
    function updateLihtcInfoPanel() {
      var cur = window.HNAState.state.current || {};
      if (_isMultiJurisdictionSelection(cur)) return;
      window.HNARenderers.updateLihtcInfoPanel();
    }
    window.HNAState.map.on('moveend', updateLihtcInfoPanel);
    // Property links arrive in their own small file; redraw the list once they land.
    window.addEventListener('property-websites:ready', updateLihtcInfoPanel);
  }

  // Boundary style tokens keyed by geoType — counties use a thinner/lighter stroke
  // so that municipality outlines (smaller areas) are visually distinct from county ones.

  async function fetchLihtcProjects(countyFips5){
    // State-level request for Colorado: return all projects without county filtering.
    if (countyFips5 === '08') {
      try {
        const stateGj = await loadJson('data/chfa-lihtc.json');
        if (stateGj && Array.isArray(stateGj.features) && stateGj.features.length > 0) {
          return { ...stateGj, _source: 'local', _fetchedAt: stateGj.fetchedAt || null };
        }
      } catch(e) {
        if (e.httpStatus !== 404) {
          console.warn('[HNA] data/chfa-lihtc.json unreadable:', e.message);
          throw lihtcUnavailable('data/chfa-lihtc.json could not be read');
        }
        console.warn('[HNA] data/chfa-lihtc.json not found (404); trying CHFA ArcGIS.');
      }

      // Remote fallback: CHFA ArcGIS FeatureServer for all Colorado projects.
      const chfaParams = new URLSearchParams({
        where:   `Proj_St='CO'`,
        outFields: '*',
        f: 'geojson',
        outSR: '4326',
        resultRecordCount: 2000,
      });
      const chfaUrl = `${window.HNAUtils.SOURCES.chfaLihtcQuery}/query?${chfaParams}`;
      try {
        const r = await fetchWithTimeout(chfaUrl, {}, 15000);
        if (!r.ok) throw new Error(`CHFA LIHTC HTTP ${r.status}`);
        const gj = await r.json();
        if (gj && Array.isArray(gj.features) && gj.features.length > 0) {
          return { ...gj, _source: 'CHFA' };
        }
        console.warn('[HNA] CHFA LIHTC returned no features; falling back to HUD.');
      } catch(e) {
        console.warn('[HNA] CHFA LIHTC ArcGIS API unavailable; falling back to HUD.', e.message);
      }

      // Final fallback: HUD ArcGIS FeatureServer for this county.
      // CNTY_FIPS is a string field — must be quoted in ArcGIS SQL to avoid HTTP 400.
      const hudParams = new URLSearchParams({
        where:   `CNTY_FIPS='${countyFips5}'`,
        outFields: '*',
        f: 'geojson',
        outSR: '4326',
        resultRecordCount: 2000,
      });
      const hudUrl = `${window.HNAUtils.SOURCES.hudLihtcQuery}/query?${hudParams}`;
      try {
        const r = await fetchWithTimeout(hudUrl, {}, 15000);
        if (!r.ok) throw new Error(`LIHTC HTTP ${r.status}`);
        const gj = await r.json();
        if (gj && Array.isArray(gj.features) && gj.features.length > 0) return { ...gj, _source: 'HUD' };
      } catch(e) {
        console.warn('[HNA] LIHTC ArcGIS API unavailable.', e.message);
      }

      throw lihtcUnavailable('the CHFA file and both ArcGIS services failed');
    }

    if (countyFips5 && countyFips5.length === 5) {
      const stateFips  = countyFips5.slice(0, 2);
      const countyFips = countyFips5.slice(2);

      // Colorado: canonical statewide file is the source of truth. Try it first.
      // The per-county cache (data/hna/lihtc/<fips>.json) was historically an
      // HUD-ArcGIS snapshot that lagged CHFA by 2-3 years; reading those first
      // hid the most recent 2022-2025 awards on the HNA map. (F89.)
      if (stateFips === '08') {
        // CHFA's statewide file lists every tax-credit property it records,
        // so a county absent from a loaded, non-empty copy has none on record:
        // that is the answer, without waiting on the fallbacks below.
        let statewideList = null;
        try {
          const stateGj = await loadJson('data/chfa-lihtc.json');
          if (stateGj && Array.isArray(stateGj.features)) {
            if (stateGj.features.length > 0) statewideList = stateGj;
            const features = stateGj.features.filter(f =>
              (f.properties && f.properties.CNTY_FIPS === countyFips5) ||
              (f.properties && (f.properties.COUNTYFP || '') === countyFips)
            );
            if (statewideList) {
              return { type: 'FeatureCollection', features, _source: 'local', _fetchedAt: stateGj.fetchedAt || null };
            }
          }
        } catch(e) {
          if (e.httpStatus === 404) {
            console.warn('[HNA] data/chfa-lihtc.json not found (404); trying county-specific cache, then CHFA ArcGIS.');
          } else {
            console.warn('[HNA] data/chfa-lihtc.json unreadable:', e.message);
          }
        }

        // Secondary: per-county cache (may be stale; only used when statewide
        // file is unavailable or has no features for this county).
        try {
          const localCounty = await loadJson(window.HNAUtils.PATHS.lihtc(countyFips5));
          if (localCounty?.features?.length > 0) {
            console.info('[HNA] Using per-county LIHTC cache for', countyFips5, '— may lag statewide file.');
            return { ...localCounty, _source: 'local-county' };
          }
        } catch(_) { /* no county-specific cache */ }

        // Remote fallback (only reached when local file is absent or has no county features):
        // The LIHTC ArcGIS service uses PROJ_ST (e.g. 'CO') and CURCNTY (integer, no leading zeros).
        const countyInt = parseInt(countyFips, 10);  // '001' → 1, '014' → 14
        const chfaParams = new URLSearchParams({
          where:   `PROJ_ST='CO' AND CURCNTY='${countyInt}'`,
          outFields: '*',
          f: 'geojson',
          outSR: '4326',
          resultRecordCount: 1000,
        });
        const chfaUrl = `${window.HNAUtils.SOURCES.chfaLihtcQuery}/query?${chfaParams}`;
        try {
          const r = await fetchWithTimeout(chfaUrl, {}, 15000);
          if (!r.ok) throw new Error(`CHFA LIHTC HTTP ${r.status}`);
          const gj = await r.json();
          if (gj && Array.isArray(gj.features) && gj.features.length > 0) {
            return { ...gj, _source: 'CHFA' };
          }
          console.info('[HNA] CHFA LIHTC returned no features for county', countyFips5);
        } catch(e) {
          console.info('[HNA] CHFA LIHTC ArcGIS unavailable:', e.message);
        }
      }
    }
    // No stand-in records. This used to return an embedded list of 73
    // "representative" projects (hna-utils LIHTC_FALLBACK_CO) that matched no
    // CHFA project by name. A county with no CHFA projects and no remote
    // answer is unknown here, not zero and not a made-up list.
    throw lihtcUnavailable('no source returned projects for this county');
  }

  // Error marking a LIHTC load that produced no data. The render path shows
  // "unavailable" and dashes for the counts rather than a zero.
  function lihtcUnavailable(reason) {
    const err = new Error('LIHTC project data unavailable: ' + reason);
    err.lihtcUnavailable = true;
    return err;
  }

  // Fetch QCT census tracts from HUD ArcGIS service for the county

  async function fetchQctTracts(countyFips5){
    if (!countyFips5) return null;
    const isState = countyFips5 === '08';
    if (!isState && countyFips5.length !== 5) return null;
    const countyFips = isState ? null : countyFips5.slice(2);

    // Filter: for state-level, return all features; for county, filter by FIPS.
    const matchCounty = f => {
      if (isState) return true;
      return (f.properties?.COUNTYFP === countyFips) ||
             (f.properties?.COUNTY   === countyFips) ||
             (f.properties?.GEOID || '').startsWith(countyFips5);
    };

    // Tier 1: local cached statewide file (written by CI workflow)
    try {
      const localGj = await loadJson('data/qct-colorado.json');
      if (localGj && Array.isArray(localGj.features)) {
        const features = localGj.features.filter(matchCounty);
        if (features.length > 0) {
          console.info('[HNA] QCT loaded from local cache (data/qct-colorado.json).');
          return { ...localGj, features };
        }
      }
    } catch(_) {/* no local cache */}
    // Tier 2: live HUD ArcGIS API — use GEOID prefix filter for census tracts
    const params = new URLSearchParams({
      where:   isState ? `GEOID LIKE '08%'` : `GEOID LIKE '${countyFips5}%'`,
      outFields: 'GEOID,TRACTCE,NAME,STATEFP,COUNTYFP',
      f: 'geojson',
      outSR: '4326',
      resultRecordCount: isState ? 2000 : 500,
    });
    const url = `${window.HNAUtils.SOURCES.hudQctQuery}/query?${params}`;
    try {
      const r = await fetchWithTimeout(url, {}, 15000);
      if (!r.ok) throw new Error(`QCT HTTP ${r.status}`);
      const gj = await r.json();
      if (gj && Array.isArray(gj.features) && gj.features.length > 0) return gj;
    } catch(e) {
      console.warn('[HNA] QCT ArcGIS API unavailable; trying GitHub Pages backup.', e.message);
    }
    // Tier 3a: same-origin statewide QCT file, filtered to county.
    //
    // This used to fetch GITHUB_PAGES_BASE, which is cross-origin now that the
    // site serves from cohoanalytics.com. GitHub Pages sends no
    // Access-Control-Allow-Origin, so that request was blocked by CORS on every
    // production load and this tier could never succeed — the map silently fell
    // through to the ~42-feature embedded fallback while the full 224-feature
    // file sat same-origin at data/qct-colorado.json.
    // A county with no matching tract in a file that loaded WITH features has
    // zero QCTs — a real answer, so it is returned here rather than falling
    // through. A file that parsed but holds no features at all (features: [])
    // cannot prove anything about any county: that is unknown, not zero.
    let qctEmptySource = false;
    try {
      const backupGj = await loadJson('data/qct-colorado.json');
      if (backupGj && Array.isArray(backupGj.features)) {
        if (backupGj.features.length > 0) {
          const features = backupGj.features.filter(matchCounty);
          return { ...backupGj, features };
        }
        qctEmptySource = true;
      }
    } catch(_) {/* no local QCT backup */}
    // Nothing usable loaded. There is no embedded stand-in: QCT decides the 30%
    // basis boost, and a guessed tract would answer that wrongly. Membership is
    // unknown, which the renderer shows as such — never as "no QCTs".
    return {
      type: 'FeatureCollection',
      features: [],
      unavailableReason: qctEmptySource
        ? 'data/qct-colorado.json loaded but contains no QCT features, and the HUD QCT service returned none — an empty source cannot show this county has zero QCTs'
        : 'data/qct-colorado.json and the HUD QCT service both failed to load',
    };
  }

  // Fetch DDA polygons from HUD ArcGIS service for the county

  async function fetchDdaForCounty(countyFips5){
    if (!countyFips5) return null;
    const isState = countyFips5 === '08';
    if (!isState && countyFips5.length !== 5) return null;
    const countyFips = isState ? null : countyFips5.slice(2);
    // Use window.HNAUtils.CO_DDA lookup to get the expected HUD Metro FMR Area name for DDA_NAME matching.
    // The national HUD dataset (data/dda-colorado.json) uses ZCTA5-based features with a
    // DDA_NAME field and lacks COUNTYFP/COUNTIES. The COUNTYFP/COUNTIES checks are retained
    // for forward compatibility in case a future source (e.g. the live HUD API) returns those fields.
    const expectedArea = isState ? null : (window.HNAUtils.CO_DDA[countyFips5]?.area);
    const ddaFilter = f => {
      if (isState) return true; // State-level: return all Colorado DDAs
      return (expectedArea && f.properties?.DDA_NAME === expectedArea) ||
             (f.properties?.COUNTYFP === countyFips) ||
             (Array.isArray(f.properties?.COUNTIES) && f.properties.COUNTIES.includes(countyFips));
    };
    // Tier 1: local cached statewide file (written by CI workflow)
    try {
      const localGj = await loadJson('data/dda-colorado.json');
      if (localGj && Array.isArray(localGj.features)) {
        const features = localGj.features.filter(ddaFilter);
        if (features.length > 0) {
          console.info('[HNA] DDA loaded from local cache (data/dda-colorado.json).');
          return { ...localGj, features };
        }
      }
    } catch(_) {/* no local cache */}
    // Tier 2: live HUD ArcGIS API — DDA areas span multiple counties so fetch all, filter locally
    const params = new URLSearchParams({
      where:   '1=1',
      outFields: 'DDA_NAME,COUNTYFP,STATEFP,COUNTIES',
      f: 'geojson',
      outSR: '4326',
      resultRecordCount: 500,
    });
    const url = `${window.HNAUtils.SOURCES.hudDdaQuery}/query?${params}`;
    try {
      const r = await fetchWithTimeout(url, {}, 15000);
      if (!r.ok) throw new Error(`DDA HTTP ${r.status}`);
      const gj = await r.json();
      // Only a response that returned DDAs somewhere can show this county has
      // none. A globally empty response proves nothing — fall through.
      if (gj && Array.isArray(gj.features) && gj.features.length > 0) {
        const features = gj.features.filter(ddaFilter);
        return { ...gj, features };
      }
    } catch(e) {
      console.warn('[HNA] DDA ArcGIS API unavailable; trying GitHub Pages backup.', e.message);
    }
    // Tier 3a: same-origin statewide DDA file, filtered to county.
    // Was GITHUB_PAGES_BASE — cross-origin and CORS-blocked from
    // cohoanalytics.com, so this tier never succeeded. See the QCT note above.
    // As for QCT: a file with features: [] cannot show a county is Non-DDA.
    let ddaEmptySource = false;
    try {
      const backupGj = await loadJson('data/dda-colorado.json');
      if (backupGj && Array.isArray(backupGj.features)) {
        if (backupGj.features.length > 0) {
          const features = backupGj.features.filter(ddaFilter);
          return { ...backupGj, features };
        }
        ddaEmptySource = true;
      }
    } catch(_) {/* no local DDA backup */}
    // Nothing usable loaded. No embedded stand-in (see fetchQctTracts): DDA
    // status is unknown, and the renderer must not report it as "Non-DDA".
    return {
      type: 'FeatureCollection',
      features: [],
      unavailableReason: ddaEmptySource
        ? 'data/dda-colorado.json loaded but contains no DDA features, and the HUD DDA service returned none — an empty source cannot show this county is outside a DDA'
        : 'data/dda-colorado.json and the HUD DDA service both failed to load',
    };
  }

  // Returns a human-readable label and badge color for a LIHTC data source identifier.

  function wireLayerToggles(){
    if (window.HNAState.els.layerLihtc) {
      window.HNAState.els.layerLihtc.addEventListener('change', () => {
        const on = window.HNAState.els.layerLihtc.checked;
        // F173 — drive BOTH the dedicated CHFA divIcon lihtcLayer AND
        // the AffordableHousingLayer LIHTC sub-categories so they
        // toggle together.
        if (window.HNAState.lihtcLayer) {
          if (on) window.HNAState.lihtcLayer.addTo(window.HNAState.map);
          else window.HNAState.lihtcLayer.remove();
        }
        if (window.AffordableHousingLayer && window.AffordableHousingLayer.setLihtcVisible) {
          window.AffordableHousingLayer.setLihtcVisible(window.HNAState.map, on);
        }
      });
    }
    if (window.HNAState.els.layerQct) {
      window.HNAState.els.layerQct.addEventListener('change', () => {
        if (!window.HNAState.qctLayer) return;
        if (window.HNAState.els.layerQct.checked) window.HNAState.qctLayer.addTo(window.HNAState.map);
        else window.HNAState.qctLayer.remove();
      });
    }
    if (window.HNAState.els.layerDda) {
      window.HNAState.els.layerDda.addEventListener('change', () => {
        if (!window.HNAState.ddaLayer) return;
        if (window.HNAState.els.layerDda.checked) window.HNAState.ddaLayer.addTo(window.HNAState.map);
        else window.HNAState.ddaLayer.remove();
      });
    }
    // F173 — Wire non-LIHTC affordable property toggles. Each drives a
    // single AffordableHousingLayer sub-layer. The AHL category visibility
    // calls are no-ops until properties.json finishes loading, so the
    // initial state of each checkbox (checked) matches AHL's default.
    const AHL_TOGGLES = [
      { el: 'layerHudMf',        key: 'hud_mf' },
      { el: 'layerUsdaRd',       key: 'usda_rd' },
      { el: 'layerPbv',          key: 'pbv_local' },
      { el: 'layerPreservation', key: 'preservation' },
    ];
    AHL_TOGGLES.forEach(({ el, key }) => {
      const node = window.HNAState.els[el];
      if (!node) return;
      node.addEventListener('change', () => {
        if (window.AffordableHousingLayer && window.AffordableHousingLayer.setCategoryVisible) {
          window.AffordableHousingLayer.setCategoryVisible(window.HNAState.map, key, node.checked);
        }
      });
    });
  }

  // Load and render all LIHTC/QCT/DDA overlays for the selected geography

  const LIHTC_SOURCE_LABELS = {
    local: 'CHFA tax-credit properties (statewide file)',
    'local-county': 'CHFA tax-credit properties (county file)',
    CHFA: 'LIHTC properties map service (ArcGIS)',
    HUD: 'HUD LIHTC database (ArcGIS)',
  };

  // Tracts that meaningfully overlap a place, by the same rule the LIHTC
  // opportunity finder uses (over 5% of the place or 20% of the tract), so a
  // sliver of a neighbouring tract does not claim its QCT. Null when unknown.
  let _placeMembership = null;
  async function placeQctTracts(geoid){
    try {
      if (!_placeMembership) _placeMembership = loadJson('data/hna/place-tract-membership.json');
      const m = await _placeMembership;
      const entry = m && m.places && m.places[geoid];
      if (!entry || !Array.isArray(entry.tracts)) return null;
      return new Set(entry.tracts
        .filter(t => (+t.share_of_place_area || 0) > 0.05 || (+t.share_of_tract_area || 0) > 0.20)
        .map(t => t.tract_geoid));
    } catch (e) {
      _placeMembership = null;
      console.warn('[HNA] place tract membership unavailable', e);
      return null;
    }
  }

  async function updateLihtcOverlays(countyFips5, geoType, geoLabel, geoid){
    // Increment the sequence counter. Any in-flight request for an older county
    // will see that its requestSeq no longer matches and will discard its result.
    const requestSeq = ++window.HNAState._lihtcRequestSeq;

    // Clear the previous county's LIHTC layer immediately so stale data is not shown
    // while the new county's data loads.
    if (window.HNAState.lihtcLayer) { window.HNAState.lihtcLayer.remove(); window.HNAState.lihtcLayer = null; }
    window.HNAState.allLihtcFeatures = [];

    if (window.HNAState.els.lihtcMapStatus) window.HNAState.els.lihtcMapStatus.textContent = 'Loading LIHTC data…';

    // LIHTC
    try {
      const lihtcData = await fetchLihtcProjects(countyFips5);
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return; // county changed while fetching — discard
      if (lihtcData) lihtcData._sourceLabel = LIHTC_SOURCE_LABELS[lihtcData._source] || lihtcData._source || null;
      window.HNARenderers.renderLihtcLayer(lihtcData, { type: geoType, name: geoLabel });
      if (window.HNAState.els.lihtcMapStatus) {
        const src = lihtcData && lihtcData._source;
        const fetchedAt = lihtcData && lihtcData._fetchedAt;
        let dateStr = '';
        if (fetchedAt) {
          try { dateStr = ` · as of ${new Date(fetchedAt).toISOString().slice(0, 10)}`; } catch (_) { /* unparseable */ }
        }
        // For place/CDP, note that LIHTC counts are for the containing county
        const scopeNote = (geoType === 'place' || geoType === 'cdp')
          ? ' · Stat splits jurisdiction vs. containing county; map shows the county.' : '';
        window.HNAState.els.lihtcMapStatus.textContent = src ? `Source: ${LIHTC_SOURCE_LABELS[src] || src}${dateStr}${scopeNote}` : '';
      }
    } catch(e) {
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
      console.warn('[HNA] LIHTC render failed', e);
      if (window.HNAState.els.statLihtcCount) window.HNAState.els.statLihtcCount.textContent = '—';
      if (window.HNAState.els.statLihtcUnits) window.HNAState.els.statLihtcUnits.textContent = '—';
      if (window.HNAState.els.lihtcMapStatus) {
        window.HNAState.els.lihtcMapStatus.textContent = (e && e.lihtcUnavailable)
          ? 'LIHTC project data unavailable — no projects are shown, and the counts are unknown rather than zero.'
          : '';
      }
    }

    // QCT
    try {
      const qctData = await fetchQctTracts(countyFips5);
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
      if (qctData) {
        // A town is credited only with QCTs among its own tracts, not the
        // county's whole list (Fruita has none; Mesa County has 5).
        // A town can reach into a second county (Aurora: Arapahoe and Adams),
        // so its own count is taken from the statewide list, not the county's.
        let placeTracts = null, stateQct = null;
        if ((geoType === 'place' || geoType === 'cdp') && geoid) {
          placeTracts = await placeQctTracts(geoid);
          if (placeTracts) stateQct = await fetchQctTracts('08').catch(() => null);
          if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
          if (!stateQct || stateQct.unavailableReason) placeTracts = null;
        }
        window.HNARenderers.renderQctLayer(qctData, { type: geoType, name: geoLabel, tracts: placeTracts,
          allFeatures: stateQct && Array.isArray(stateQct.features) ? stateQct.features : null });
      } else {
        if (window.HNAState.els.statQctCount) window.HNAState.els.statQctCount.textContent = '—';
      }
    } catch(e) {
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
      console.warn('[HNA] QCT render failed', e);
      try {
        window.HNARenderers.renderQctLayer({ features: [], unavailableReason: 'QCT data could not be processed: ' + e.message });
      } catch(_) {
        if (window.HNAState.els.statQctCount) window.HNAState.els.statQctCount.textContent = 'Unavailable';
      }
    }

    // DDA
    try {
      const ddaData = await fetchDdaForCounty(countyFips5);
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
      window.HNARenderers.renderDdaLayer(countyFips5, ddaData, { type: geoType, name: geoLabel });
    } catch(e) {
      if (requestSeq !== window.HNAState._lihtcRequestSeq) return;
      console.warn('[HNA] DDA render failed', e);
      try {
        window.HNARenderers.renderDdaLayer(countyFips5,
          { features: [], unavailableReason: 'DDA data could not be processed: ' + e.message },
          { type: geoType, name: geoLabel });
      } catch(_) {
        if (window.HNAState.els.statDdaStatus) window.HNAState.els.statDdaStatus.textContent = 'Unavailable';
      }
    }

    // Market-area LIHTC competition (place/CDP only). Counts LIHTC projects
    // within a radius of the jurisdiction centroid — a self-contained PMA
    // proxy since the HNA doesn't carry a delineated PMA. Refinable.
    const _cur = (window.HNAState && window.HNAState.state && window.HNAState.state.current) || {};
    renderLihtcMarketArea(geoType, _cur.geoid).catch(e => console.warn('[HNA] LIHTC market-area error', e));
  }

  // ── LIHTC market-area count (radius around place centroid) ──
  let _lihtcStateFeats = null;
  let _placeCentroids  = null;
  async function _loadLihtcMarketAreaData() {
    if (!_lihtcStateFeats) {
      try { const gj = await loadJson('data/market/hud_lihtc_co.geojson'); _lihtcStateFeats = (gj && gj.features) || []; }
      catch (_) { _lihtcStateFeats = []; }
    }
    if (!_placeCentroids) {
      try { const pc = await loadJson('data/co-place-centroids.json'); _placeCentroids = (pc && pc.byGeoid) || {}; }
      catch (_) { _placeCentroids = {}; }
    }
    return { features: _lihtcStateFeats, centroids: _placeCentroids };
  }
  function _miles(lat1, lon1, lat2, lon2) {
    const R = 3958.8;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLon = (lon2 - lon1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2
      + Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLon / 2) ** 2;
    return 2 * R * Math.asin(Math.sqrt(a));
  }
  async function renderLihtcMarketArea(geoType, geoid, radiusOverride) {
    const panel  = document.getElementById('lihtcPmaPanel');
    const textEl = document.getElementById('lihtcPmaText');
    if (!panel || !textEl) return;
    if (geoType !== 'place' && geoType !== 'cdp') { panel.hidden = true; return; }
    const { features, centroids } = await _loadLihtcMarketAreaData();
    const c = centroids[geoid];
    if (!c || c.lat == null || c.lng == null || !features.length) { panel.hidden = true; return; }
    // Expose the active jurisdiction centroid so renderers (info panel
    // per-row in/near chips) can compute distances without re-loading
    // the centroid file.
    window.HNAState._lihtcActiveCentroid = { geoid: geoid, lat: c.lat, lng: c.lng, name: c.name || null };
    const R = radiusOverride || window.HNAState._lihtcPmaR || 15;
    // F189 — Also collect the per-project list within R so we can show a
    // collapsible roster (project name + units + year + distance) below
    // the summary headline. Sort ascending by distance so nearest deals
    // appear first.
    const matches = [];
    for (const f of features) {
      const coords = f.geometry && f.geometry.coordinates;
      if (!coords) continue;
      const d = _miles(c.lat, c.lng, coords[1], coords[0]);
      if (d <= R) {
        const p = f.properties || {};
        const units = parseInt(p.LI_UNITS || p.li_units || 0, 10) || 0;
        matches.push({
          name: p.PROJECT || p.project || 'Unnamed project',
          city: p.PROJ_CTY || p.proj_cty || p.CITY || '',
          units,
          // Award year: CHFA publishes no placed-in-service year, and the
          // feed's YR_PIS is AwardYear copied by scripts/fetch-chfa-lihtc.js.
          year: parseInt(p.AwardYear || p.YR_ALLOC || 0, 10) || null,
          credit: p.CREDIT || p.TypeOfCredits || p.type_of_credits || '',
          distance: d
        });
      }
    }
    matches.sort((a, b) => a.distance - b.distance);
    const n = matches.length;
    const u = matches.reduce((s, m) => s + m.units, 0);
    // Two-line headline: bold scope statement + subline with counts and
    // a "tax-credit deals only" qualifier so users don't conflate this
    // strip with the broader info-panel above. Tooltip explains the
    // underwriting use case + scope (LIHTC only, not HUD MF / USDA RD / PBV).
    const jurisLabel = c.name || 'this jurisdiction';
    const _escAttr = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const _escText = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
    const tooltipMsg = 'For underwriting a new 9% or 4% deal. Includes only LIHTC projects within driving distance; does not include HUD MF, USDA RD, or PBV properties.';
    const headline = '<strong title="' + _escAttr(tooltipMsg) + '" style="cursor:help">'
      + 'LIHTC comparables within ' + R + ' mi of ' + _escText(jurisLabel) + '</strong>';
    const subline = '<div style="font-size:1rem;color:var(--muted);margin-top:1px">'
      + n + ' project' + (n === 1 ? '' : 's') + ', '
      + u.toLocaleString() + ' low-income units, tax-credit deals only</div>';
    // F189 — Collapsible per-project list. Default-collapsed per F184
    // site-wide policy. Items: name · units · year · distance (nearest first).
    let listHtml = '';
    if (n > 0) {
      const rows = matches.map(m => {
        const meta = [
          m.units ? (m.units + ' LI units') : null,
          m.year ? ('awarded ' + m.year) : null,
          m.credit ? _escText(m.credit) : null,
          m.distance.toFixed(1) + ' mi'
        ].filter(Boolean).join(' · ');
        return '<li style="padding:.25rem 0;border-bottom:1px solid var(--border);font-size:1rem">' +
                 '<strong>' + _escText(m.name) + '</strong>' +
                 (m.city ? ' <span style="opacity:.7">· ' + _escText(m.city) + '</span>' : '') +
                 '<div style="font-size:1rem;color:var(--muted);margin-top:1px">' + meta + '</div>' +
               '</li>';
      }).join('');
      listHtml =
        '<details style="margin-top:.4rem">' +
          '<summary style="cursor:pointer;font-size:1rem;font-weight:600;color:var(--text);padding:.25rem 0">' +
            'View all ' + n + ' project' + (n === 1 ? '' : 's') + ' (nearest first)' +
          '</summary>' +
          '<ul style="list-style:none;padding-left:0;margin:.3rem 0 0;max-height:340px;overflow-y:auto">' +
            rows +
          '</ul>' +
        '</details>';
    }
    textEl.innerHTML = headline + subline + listHtml;
    // active-radius styling
    Array.from(panel.querySelectorAll('.lihtc-pma-r')).forEach(a => {
      const rv = parseInt(a.getAttribute('data-r'), 10);
      const isActive = rv === R;
      a.style.fontWeight = isActive ? '700' : '400';
      a.style.textDecoration = isActive ? 'none' : 'underline';
      a.style.color = isActive ? 'var(--text)' : '';
    });
    // wire click handlers once (read current geo from state at click time)
    if (!panel.__pmaWired) {
      panel.addEventListener('click', (ev) => {
        const a = ev.target.closest('.lihtc-pma-r');
        if (!a) return;
        ev.preventDefault();
        const rv = parseInt(a.getAttribute('data-r'), 10);
        if (!rv) return;
        window.HNAState._lihtcPmaR = rv;
        const cur = (window.HNAState && window.HNAState.state && window.HNAState.state.current) || {};
        if (cur.geoType && cur.geoid) renderLihtcMarketArea(cur.geoType, cur.geoid, rv);
      });
      panel.__pmaWired = true;
    }
    panel.hidden = false;
  }

  // --- Census API (live fallback) ---

  function _censusApiWarn() {
    if (!window.HNAState._censusApiWarnDone && !window.HNAUtils.censusKey()) {
      window.HNAState._censusApiWarnDone = true;
      console.warn('[HNA] CENSUS_API_KEY is not configured — Census profile and subject ' +
        'table requests may be rate-limited or rejected for some geographies. ' +
        'Set window.APP_CONFIG.CENSUS_API_KEY or add it to js/config.js. ' +
        'Free key signup: https://api.census.gov/data/key_signup.html');
    }
  }

  function _assertCensusGetVariableLimit(vars, contextLabel) {
    const count = Array.isArray(vars)
      ? vars.filter(Boolean).length
      : String(vars || '').split(',').filter(Boolean).length;
    if (count > 50) {
      throw new Error('[HNA] Census get= request exceeds 50 variables (' + count + ') for ' + (contextLabel || 'Census API'));
    }
  }

  function _censusGetVarsFromUrl(url) {
    try {
      const parsed = new URL(url);
      const get = parsed.searchParams.get('get');
      if (!get) return null;
      return get.split(',').filter(Boolean);
    } catch (_) {
      return null;
    }
  }

  function _buildCensusUrl(base, vars, forParam, inParam, key, contextLabel, encodeGeo) {
    _assertCensusGetVariableLimit(vars, contextLabel);
    let qs = 'get=' + encodeURIComponent(vars.join(','));
    qs += '&for=' + (encodeGeo ? encodeURIComponent(forParam) : forParam);
    if (inParam) qs += '&in=' + (encodeGeo ? encodeURIComponent(inParam) : inParam);
    if (key) qs += '&key=' + encodeURIComponent(key);
    return base + '?' + qs;
  }

  /**
   * Is a Census API key configured for this browser?
   *
   * The published site ships none on purpose — js/config.js says so: "API keys
   * are intentionally empty here; data is served from cached JSON files
   * generated by GitHub Actions." A developer can still supply one through the
   * Data Quality Dashboard, which stores it in localStorage.
   *
   * This matters because a keyless call is not a call that might fail. Census
   * answers it with a 302 to missing_key.html carrying no
   * Access-Control-Allow-Origin header, so the browser reports it as a CORS
   * block — an error class fetch() cannot distinguish from a flaky network, and
   * one that retrying can never clear.
   */
  function _censusKeyConfigured() {
    // window.HNAUtils.censusKey() is the one reader of APP_CONFIG.CENSUS_API_KEY
    // that the other eight call sites already use; reading the config directly
    // here would make two producers of one answer that could drift apart.
    const key = (window.HNAUtils && window.HNAUtils.censusKey && window.HNAUtils.censusKey()) || '';
    return typeof key === 'string' && key.trim() !== '';
  }

  // Fetch a Census API URL with timeout/retry (via fetchWithTimeout) and
  // detailed error logging.  Handles transient HTTP errors (408, 429, 5xx)
  // by waiting and retrying once.  Returns the Response object on any HTTP
  // reply (callers check resp.ok), or null on unrecoverable network failure.
  async function _fetchCensusUrl(url, contextLabel) {
    const getVars = _censusGetVarsFromUrl(url);
    if (getVars) _assertCensusGetVariableLimit(getVars, contextLabel);
    const safeUrl = window.HNAUtils.redactKey(url);
    const label = contextLabel || 'Census API';
    const TRANSIENT = new Set([408, 429, 500, 502, 503, 504]);

    // Without a key the request is not merely likely to fail, it is certain to
    // — so spending retries and vintage fallbacks on it buys nothing and costs
    // the visitor the whole wait. Measured on cohoanalytics.com 2026-09-19,
    // place 0828745: fetchWithTimeout retries 3x with 1s/2s backoff, the
    // vintage walk repeats that for 2024/2023/2022/2021, and the result was 30
    // doomed requests over 17.3 seconds and 207 console errors before the page
    // fell through to the cached JSON. Every number a visitor sees today
    // already comes from that fallback, because this function already returns
    // null on every published page load; returning null now is the same answer
    // sooner.
    if (!_censusKeyConfigured()) {
      if (window.HNAUtils.DEBUG_HNA) {
        console.info('[HNA] ' + label + ' skipped: no Census API key configured; using cached data.');
      }
      return null;
    }

    async function tryFetch(retries) {
      try {
        return await fetchWithTimeout(url, {}, 15000, retries);
      } catch (e) {
        console.warn('[HNA] ' + label + ' network error (' + safeUrl + '): ' + e.message);
        return null;
      }
    }

    let resp = await tryFetch(2);
    if (!resp) return null;

    // One additional retry on transient HTTP status codes
    if (!resp.ok && TRANSIENT.has(resp.status)) {
      const backoffMs = resp.status === 429 ? 3000 : 1000;
      if (window.HNAUtils.DEBUG_HNA) {
        console.warn('[HNA] ' + label + ' HTTP ' + resp.status + ' (transient); retrying in ' + backoffMs + 'ms (' + safeUrl + ')');
      }
      await new Promise(function (res) { setTimeout(res, backoffMs); });
      const retried = await tryFetch(1);
      if (retried) resp = retried;
    }

    if (!resp.ok) {
      let bodyExcerpt = '';
      try { bodyExcerpt = (await resp.text()).slice(0, 500); } catch (e) {
        console.warn('[HNA] ' + label + ' failed to read error response body: ' + e.message);
      }
      console.warn('[HNA] ' + label + ' HTTP ' + resp.status + ' for ' + safeUrl +
        (bodyExcerpt ? ': ' + bodyExcerpt : ''));
    }

    return resp;
  }


  async function fetchAcsProfile(geoType, geoid){
    // Use ACS 1-year profile tables for a fast report-like snapshot.
    // Falls back to ACS 5-year if the primary year is unavailable.

    _censusApiWarn();

    // Validate GEOID format before building Census API URLs.
    if (geoType === 'county' && !/^\d{5}$/.test(geoid)) {
      console.warn('[HNA] fetchAcsProfile: county GEOID "' + geoid + '" is not 5 digits; Census API call may fail.');
    }
    if ((geoType === 'place' || geoType === 'cdp') && !/^\d{7}$/.test(geoid)) {
      console.warn('[HNA] fetchAcsProfile: place GEOID "' + geoid + '" is not 7 digits; Census API call may fail.');
    }

    // Variables — ACS 2023 5-year DP04 codes (verified against
    // api.census.gov/data/2023/acs/acs5/profile/variables.json).
    // Pre-2026-05-10 build mislabeled DP04_0003E-0010E as structure
    // types; the actual structure-type codes are 0007E-0014E. Same
    // for tenure: 0046E/0047E are the COUNT codes (preferred for
    // chart rendering); the PE-suffixed versions are percentages.
    const profileVarBatches = [
      [
        // DP05 population
        'DP05_0001E',
        // DP02 households
        'DP02_0001E',
        // DP03 income
        'DP03_0062E',
      ],
      [
        // DP04 housing — occupancy + tenure + key metrics
        'DP04_0001E',  // Total housing units
        'DP04_0002E',  // Occupied housing units (count)
        'DP04_0003E',  // Vacant housing units (count)
        'DP04_0046E',  // Owner-occupied (count)  ← needed by chartTenure
        'DP04_0046PE', // Owner-occupied (%)
        'DP04_0047E',  // Renter-occupied (count) ← needed by chartTenure
        'DP04_0047PE', // Renter-occupied (%)
        'DP04_0089E',  // Median home value (owner-occupied)
        // F160 — Owner-occupied home value distribution (DP04_0080-0088).
        // Used by chartHomeValue to render the bracket breakdown
        // (<$50K / $50-100K / $100-150K / $150-200K / $200-300K /
        // $300-500K / $500K-1M / $1M+). Without these the HNA only
        // shows the median, which hides the underlying skew.
        'DP04_0080E',  // Owner-occupied units (total — denominator)
        'DP04_0081E',  // Less than $50,000
        'DP04_0082E',  // $50,000 to $99,999
        'DP04_0083E',  // $100,000 to $149,999
        'DP04_0084E',  // $150,000 to $199,999
        'DP04_0085E',  // $200,000 to $299,999
        'DP04_0086E',  // $300,000 to $499,999
        'DP04_0087E',  // $500,000 to $999,999
        'DP04_0088E',  // $1,000,000 or more
        'DP04_0134E',  // Median gross rent
        // DP04 housing — structure type (UNITS IN STRUCTURE), ACS 2023
        'DP04_0007E', // 1-unit detached
        'DP04_0008E', // 1-unit attached
        'DP04_0009E', // 2 units
        'DP04_0010E', // 3 or 4 units
        'DP04_0011E', // 5 to 9 units
        'DP04_0012E', // 10 to 19 units
        'DP04_0013E', // 20 or more units
        'DP04_0014E', // Mobile home
        // Rent burden bins (GRAPI), ACS 2023+ DP04 profile codes.
        // DP04_0141PE = 30-34.9%; DP04_0142PE = 35%+.
        'DP04_0137PE', // <15%
        'DP04_0138PE', // 15-19.9%
        'DP04_0139PE', // 20-24.9%
        'DP04_0140PE', // 25-29.9%
        'DP04_0141PE', // 30-34.9%
        'DP04_0142PE', // 35%+
      ],
    ];
    const vars = profileVarBatches.flat();

    const forParam = geoType === 'county'
      ? `county:${geoid.slice(2,5)}`
      : geoType === 'state'
        ? `state:${window.HNAUtils.STATE_FIPS_CO}`
        : geoType === 'place'
          ? `place:${geoid.slice(2)}`
          : `place:${geoid.slice(2)}`;

    const inParam = geoType === 'state' ? null : `state:${window.HNAUtils.STATE_FIPS_CO}`;
    const key = window.HNAUtils.censusKey();

    function buildUrl(year, dataset, batchVars){
      const base = `https://api.census.gov/data/${year}/${dataset}`;
      // Build query string manually to keep literal colons in the Census API
      // geography parameters (for= and in=). URLSearchParams encodes ':' as
      // '%3A', which the Census API does not decode, causing it to report
      // "ambiguous geography" errors for county-level queries.
      return _buildCensusUrl(base, batchVars.concat('NAME'), forParam, inParam, key, 'ACS profile ' + geoType + ':' + geoid + ' y=' + year, false);
    }

    async function fetchMergedProfile(year, dataset, seriesLabel) {
      const out = {};
      for (let i = 0; i < profileVarBatches.length; i++) {
        const batchVars = profileVarBatches[i];
        const url = buildUrl(year, dataset, batchVars);
        const resp = await _fetchCensusUrl(url, seriesLabel + ' profile ' + geoType + ':' + geoid + ' y=' + year + ' batch=' + (i + 1));
        if (!resp || !resp.ok) return null;
        let arr;
        try { arr = await resp.json(); } catch (_) { return null; }
        if (!Array.isArray(arr) || arr.length < 2 || !Array.isArray(arr[0]) || !Array.isArray(arr[1])) return null;
        const header = arr[0];
        const row = arr[1];
        header.forEach((h, idx) => { out[h] = row[idx]; });
      }
      return out;
    }

    // The 5-year for every geography (paul, 4 Nov 2026), matching the stored
    // summaries; the 1-year is asked for only when ACS_INCLUDE_1YEAR is set.
    const include1y = window.HNAUtils.ACS_INCLUDE_1YEAR === true;
    let out = include1y ? await fetchMergedProfile(window.HNAUtils.ACS_YEAR_PRIMARY, 'acs/acs1/profile', 'ACS1') : null;
    let usedYear = window.HNAUtils.ACS_YEAR_PRIMARY;
    let usedSeries = 'acs1';
    if (!out && include1y){
      // Probe vintages newest-first for ACS 1-year
      for (const v of window.HNAUtils.ACS_VINTAGES) {
        const merged = await fetchMergedProfile(v, 'acs/acs1/profile', 'ACS1');
        if (merged){ out = merged; usedYear = v; usedSeries = 'acs1'; break; }
      }
    }
    if (!out){
      if (window.HNAUtils.DEBUG_HNA) console.warn('[HNA] fetchAcsProfile: ACS1 exhausted for ' + geoType + ':' + geoid + '; trying ACS5 profile');
      // Try ACS 5-year vintage probe
      for (const v of window.HNAUtils.ACS_VINTAGES) {
        const merged = await fetchMergedProfile(v, 'acs/acs5/profile', 'ACS5');
        if (merged){ out = merged; usedYear = v; usedSeries = 'acs5'; break; }
      }
    }
    if (!out){
      if (window.HNAUtils.DEBUG_HNA) console.warn('[HNA] fetchAcsProfile: ACS5 profile exhausted for ' + geoType + ':' + geoid + '; falling back to B-series');
      // ACS profile/subject tables may not support this geography or these
      // variable codes for the requested year.  Fall back to ACS 5-year
      // B-series which covers all geography types (county, place, CDP) and
      // uses stable variable codes.
      const bSeries = await fetchAcs5BSeries(geoType, geoid);
      if (bSeries) bSeries._live = true;
      return bSeries;
    }
    out._acsYear = usedYear;
    out._acsSeries = usedSeries;
    // Fetched live, not the stored estimate the margins file describes.
    out._live = true;
    return out;
  }


  /**
   * F185 — Fetch ACS 5-year B01001 (Sex by Age) for places/counties and bin
   * the 23 ACS age bands into the 18 standard 5-year cohorts used by the
   * DOLA pyramid. Returns null on any fetch failure.
   *
   * Output shape mirrors the DOLA SYA shape consumed by renderDolaPyramid,
   * but binned at cohort level (not single year of age):
   *   { cohorts: [{label, male, female}, ...], year, source }
   */
  async function fetchAcsB01001(geoType, geoid) {
    if (geoType !== 'place' && geoType !== 'cdp' && geoType !== 'county') return null;
    _censusApiWarn();
    const vars = ['NAME'];
    for (let i = 1; i <= 49; i++) vars.push('B01001_' + String(i).padStart(3, '0') + 'E');
    const forParam = (geoType === 'place' || geoType === 'cdp')
      ? 'place:' + geoid.slice(2)
      : 'county:' + geoid.slice(2, 5);
    const inParam = 'state:' + window.HNAUtils.STATE_FIPS_CO;
    const key = window.HNAUtils.censusKey();
    function buildUrl(year) {
      const base = 'https://api.census.gov/data/' + year + '/acs/acs5';
      return _buildCensusUrl(base, vars, forParam, inParam, key, 'ACS5 B01001 ' + geoType + ':' + geoid + ' y=' + year, false);
    }
    // Try primary then fall back through known vintages
    let resp = null;
    let usedYear = null;
    const years = [window.HNAUtils.ACS_YEAR_PRIMARY].concat(window.HNAUtils.ACS_VINTAGES || []);
    for (const y of years) {
      const r = await _fetchCensusUrl(buildUrl(y), 'ACS5 B01001 ' + geoType + ':' + geoid + ' y=' + y);
      if (r && r.ok) { resp = r; usedYear = y; break; }
    }
    if (!resp) return null;
    let json;
    try { json = await resp.json(); } catch (_) { return null; }
    if (!Array.isArray(json) || json.length < 2) return null;
    const header = json[0];
    const row    = json[1];
    const v = (name) => {
      const i = header.indexOf(name);
      return i >= 0 ? (parseInt(row[i], 10) || 0) : 0;
    };
    // 5-year cohort bins aligned to DOLA pyramid labels.
    const BINS = [
      { label: '0–4',   m: ['003'],             f: ['027'] },
      { label: '5–9',   m: ['004'],             f: ['028'] },
      { label: '10–14', m: ['005'],             f: ['029'] },
      { label: '15–19', m: ['006','007'],       f: ['030','031'] },
      { label: '20–24', m: ['008','009','010'], f: ['032','033','034'] },
      { label: '25–29', m: ['011'],             f: ['035'] },
      { label: '30–34', m: ['012'],             f: ['036'] },
      { label: '35–39', m: ['013'],             f: ['037'] },
      { label: '40–44', m: ['014'],             f: ['038'] },
      { label: '45–49', m: ['015'],             f: ['039'] },
      { label: '50–54', m: ['016'],             f: ['040'] },
      { label: '55–59', m: ['017'],             f: ['041'] },
      { label: '60–64', m: ['018','019'],       f: ['042','043'] },
      { label: '65–69', m: ['020','021'],       f: ['044','045'] },
      { label: '70–74', m: ['022'],             f: ['046'] },
      { label: '75–79', m: ['023'],             f: ['047'] },
      { label: '80–84', m: ['024'],             f: ['048'] },
      { label: '85+',   m: ['025'],             f: ['049'] }
    ];
    const cohorts = BINS.map(b => ({
      label:  b.label,
      male:   b.m.reduce((s, k) => s + v('B01001_' + k + 'E'), 0),
      female: b.f.reduce((s, k) => s + v('B01001_' + k + 'E'), 0)
    }));
    return { cohorts: cohorts, year: usedYear, source: 'ACS 5-year B01001 ' + usedYear };
  }


  /**
   * F188 — Fetch ACS 5-year B25009 (Tenure by Household Size) for the
   * selected geography. Returns renter-household counts by household size
   * (1-person through 7+-person) which the renderer translates to bedroom
   * need via the HUD "max 2 people per bedroom" standard. Returns null
   * on any fetch failure — the panel will show a placeholder, nothing
   * downstream blocks.
   */
  // B25009 renter households by size, published from the ACS summary file by
  // scripts/market/build_acs_renter_household_size.py. The site ships no Census
  // key, so without this file the bedroom-need chart never drew for visitors.
  async function loadCachedB25009(geoType, geoid) {
    let data;
    try { data = await loadJson('data/market/acs_renter_household_size_co.json'); } catch (_) { return null; }
    const bucket = geoType === 'state' ? data.state : geoType === 'county' ? data.counties : data.places;
    const row = bucket && bucket[geoid];
    if (!row) return null;
    // A published "unavailable" row is the answer; keep its reason for the panel.
    if (row.unavailable_reason || !row.by_size) return { unavailableReason: row.unavailable_reason || 'renter_household_size_unavailable' };
    return { renterTotal: row.renter_households, renterBySize: row.by_size };
  }

  async function fetchAcsB25009(geoType, geoid) {
    if (geoType !== 'place' && geoType !== 'cdp' && geoType !== 'county' && geoType !== 'state') return null;
    const key = window.HNAUtils.censusKey();
    if (!key) return null;
    _censusApiWarn();
    // Renter universe: B25009_010 (total) + 011-017 (HH size 1–7+)
    const vars = ['NAME','B25009_001E','B25009_010E','B25009_011E','B25009_012E','B25009_013E','B25009_014E','B25009_015E','B25009_016E','B25009_017E'];
    const forParam = geoType === 'state'
      ? 'state:' + window.HNAUtils.STATE_FIPS_CO
      : (geoType === 'place' || geoType === 'cdp')
        ? 'place:' + geoid.slice(2)
        : 'county:' + geoid.slice(2,5);
    const inParam = geoType === 'state' ? null : ('state:' + window.HNAUtils.STATE_FIPS_CO);
    function buildUrl(year) {
      const base = 'https://api.census.gov/data/' + year + '/acs/acs5';
      return _buildCensusUrl(base, vars, forParam, inParam, key, 'ACS5 B25009 ' + geoType + ':' + geoid + ' y=' + year, false);
    }
    let resp = null;
    const years = [window.HNAUtils.ACS_YEAR_PRIMARY].concat(window.HNAUtils.ACS_VINTAGES || []);
    for (const y of years) {
      const r = await _fetchCensusUrl(buildUrl(y), 'ACS5 B25009 ' + geoType + ':' + geoid + ' y=' + y);
      if (r && r.ok) { resp = r; break; }
    }
    if (!resp) return null;
    let json;
    try { json = await resp.json(); } catch (_) { return null; }
    if (!Array.isArray(json) || json.length < 2) return null;
    const header = json[0];
    const row    = json[1];
    const v = (name) => {
      const i = header.indexOf(name);
      return i >= 0 ? (parseInt(row[i], 10) || 0) : 0;
    };
    return {
      renterTotal: v('B25009_010E'),
      renterBySize: {
        1: v('B25009_011E'),
        2: v('B25009_012E'),
        3: v('B25009_013E'),
        4: v('B25009_014E'),
        5: v('B25009_015E'),
        6: v('B25009_016E'),
        '7+': v('B25009_017E')
      }
    };
  }


  async function fetchAcs5BSeries(geoType, geoid){
    // ACS 5-year B-series fallback for all geography types (county, place, CDP, state).
    // Profile (DP) and subject (S) tables may fail due to geography constraints
    // or variable numbering changes across ACS releases.  The B-series detailed
    // tables cover all geography types and use stable variable codes.
    // Maps B-series codes to DP-series names for UI compatibility.
    const isState = geoType === 'state';
    const forParam = geoType === 'county'
      ? `county:${geoid.slice(-3)}`
      : isState
        ? `state:${window.HNAUtils.STATE_FIPS_CO}`
        : `place:${geoid.slice(2)}`;
    const key = window.HNAUtils.censusKey();
    const bVars = [
      'B01003_001E', // total population        → DP05_0001E
      'B11001_001E', // total households         → DP02_0001E
      'B19013_001E', // median household income  → DP03_0062E
      'B25001_001E', // total housing units      → DP04_0001E
      'B25003_001E', // occupied housing units
      'B25003_002E', // owner-occupied
      'B25003_003E', // renter-occupied
      'B25077_001E', // median home value        → DP04_0089E
      'B25064_001E', // median gross rent        → DP04_0134E
      'B25024_002E', 'B25024_003E', 'B25024_004E', 'B25024_005E',
      'B25024_006E', 'B25024_007E', 'B25024_008E', 'B25024_009E',
      'B25024_010E', // housing structure types  → DP04_0003E–0010E
      'B25070_001E', // renter-occupied paying rent (GRAPI denominator)
      'B25070_002E', // <10%
      'B25070_003E', // 10–14.9%
      'B25070_004E', // 15–19.9%
      'B25070_005E', // 20–24.9%
      'B25070_006E', // 25–29.9%
      'B25070_007E', // 30–34.9%
      'B25070_008E', // 35–39.9%
      'B25070_009E', // 40–49.9%
      'B25070_010E', // 50%+
      'B25070_011E', // not computed (outside the GRAPI denominator)
    ];

    // Probe vintages newest-first for ACS 5-year B-series
    let bResp = null;
    let bYear = window.HNAUtils.ACS_YEAR_FALLBACK;
    for (const v of window.HNAUtils.ACS_VINTAGES) {
      const base = `https://api.census.gov/data/${v}/acs/acs5`;
      // Build query string manually to keep literal colons in the Census API
      // geography parameters (for= and in=). URLSearchParams encodes ':' as
      // '%3A', which the Census API does not decode, causing it to report
      // "ambiguous geography" errors for county-level queries.
      // For state-level queries omit the &in= parameter (it is not needed).
      const u = _buildCensusUrl(base, bVars.concat('NAME'), forParam, isState ? null : `state:${window.HNAUtils.STATE_FIPS_CO}`, key, 'ACS5 B-series ' + geoType + ':' + geoid + ' y=' + v, false);
      const resp = await _fetchCensusUrl(u, 'ACS5 B-series ' + geoType + ':' + geoid + ' y=' + v);
      if (resp && resp.ok){ bResp = resp; bYear = v; break; }
    }
    if (!bResp){
      throw new Error(`ACS profile unavailable for this geography`);
    }
    const arr = await bResp.json();
    const header = arr[0];
    const row = arr[1] || [];
    const raw = {};
    header.forEach((h,i)=>{ raw[h]=row[i]; });

    const si = v => { const n=parseInt(v,10); return Number.isFinite(n) && n>=0 ? n : null; };
    const occ = si(raw.B25003_001E);
    const owner = si(raw.B25003_002E);
    const renter = si(raw.B25003_003E);
    // Census's GRAPI shares divide by renters with a computed ratio:
    // B25070_001E minus B25070_011E (not computed).
    const grapiAll = si(raw.B25070_001E);
    const grapiNc = si(raw.B25070_011E);
    const grapiTot = (grapiAll !== null && grapiNc !== null) ? grapiAll - grapiNc : null;
    const pct = (n) => (grapiTot && n!==null) ? String(Math.round(n/grapiTot*10000)/100) : null;
    const burdenLt15 = [raw.B25070_002E,raw.B25070_003E].map(si).filter(n=>n!==null);
    const grapiLt15 = burdenLt15.length ? burdenLt15.reduce((a,b)=>a+b,0) : null;
    const b35 = [raw.B25070_008E,raw.B25070_009E,raw.B25070_010E].map(si).filter(n=>n!==null);
    const burden35 = b35.length ? b35.reduce((a,b)=>a+b,0) : null;
    const s20_49 = si(raw.B25024_008E);
    const s50p = si(raw.B25024_009E);
    const units20p = (s20_49!==null||s50p!==null) ? (s20_49||0)+(s50p||0) : null;

    // Map B-series codes to canonical ACS 2023 DP04 codes.
    //
    // Pre-fix mapping wrote B25024_002E (1-unit detached) to DP04_0003E
    // ("Vacant" in real ACS 2023). That broke chartStock + any consumer
    // that read DP04_0003E expecting "vacant" or "1-unit detached"
    // depending on which spec they followed.
    //
    // Now we emit the canonical 2023 codes:
    //   DP04_0007E - 0014E: structure types
    //   DP04_0002E:         occupied housing units
    //   DP04_0046E/0047E:   owner/renter counts
    //   DP04_0046PE/0047PE: owner/renter percentages
    return {
      DP05_0001E: raw.B01003_001E,
      DP02_0001E: raw.B11001_001E,
      DP03_0062E: raw.B19013_001E,
      DP04_0001E: raw.B25001_001E,
      DP04_0002E: occ !== null ? String(occ) : null,                  // occupied (B25003_001E)
      DP04_0046E:  owner  !== null ? String(owner)  : null,            // owner count (B25003_002E)
      DP04_0047E:  renter !== null ? String(renter) : null,            // renter count (B25003_003E)
      DP04_0046PE: (occ && owner!==null)  ? String(Math.round(owner/occ*1000)/10)  : null,
      DP04_0047PE: (occ && renter!==null) ? String(Math.round(renter/occ*1000)/10) : null,
      DP04_0089E:  raw.B25077_001E,
      DP04_0134E:  raw.B25064_001E,
      // Structure types — canonical 2023 codes (DP04_0007E-0014E)
      DP04_0007E:  raw.B25024_002E, // 1-unit detached
      DP04_0008E:  raw.B25024_003E, // 1-unit attached
      DP04_0009E:  raw.B25024_004E, // 2 units
      DP04_0010E:  raw.B25024_005E, // 3-4 units
      DP04_0011E:  raw.B25024_006E, // 5-9 units
      DP04_0012E:  raw.B25024_007E, // 10-19 units
      DP04_0013E:  units20p !== null ? String(units20p) : null,        // 20+ (sum 20-49 + 50+)
      DP04_0014E:  raw.B25024_010E, // mobile home
      DP04_0137PE: pct(grapiLt15),
      DP04_0138PE: pct(si(raw.B25070_004E)),
      DP04_0139PE: pct(si(raw.B25070_005E)),
      DP04_0140PE: pct(si(raw.B25070_006E)),
      DP04_0141PE: pct(si(raw.B25070_007E)),
      DP04_0142PE: pct(burden35),
      // Raw B25070 counts: burdened household counts and the 50% severe line.
      B25070_001E: raw.B25070_001E, B25070_007E: raw.B25070_007E,
      B25070_008E: raw.B25070_008E, B25070_009E: raw.B25070_009E,
      B25070_010E: raw.B25070_010E, B25070_011E: raw.B25070_011E,
      _b25070Year: String(bYear),
      _b25070Series: 'acs5',
      NAME: raw.NAME,
      _acsYear: bYear,
      _acsSeries: 'acs5',
    };
  }


  async function fetchAcsS0801(geoType, geoid){
    // Subject table S0801: commuting characteristics

    _censusApiWarn();

    // Validate GEOID format before building Census API URLs.
    if (geoType === 'county' && !/^\d{5}$/.test(geoid)) {
      console.warn('[HNA] fetchAcsS0801: county GEOID "' + geoid + '" is not 5 digits; Census API call may fail.');
    }
    if ((geoType === 'place' || geoType === 'cdp') && !/^\d{7}$/.test(geoid)) {
      console.warn('[HNA] fetchAcsS0801: place GEOID "' + geoid + '" is not 7 digits; Census API call may fail.');
    }

    const vars = [
      'S0801_C01_001E', // total workers 16+ (count)
      'S0801_C01_002E', // car, truck, or van — total (parent; drove-alone + carpooled)
      'S0801_C01_003E', // drove alone (%)
      'S0801_C01_004E', // carpooled (%)
      // 005–008 are carpool sizes and workers per vehicle, not other modes.
      'S0801_C01_009E', // public transportation (%)
      'S0801_C01_010E', // walked (%)
      'S0801_C01_011E', // bicycle (%)
      'S0801_C01_012E', // taxi or ride-hailing, motorcycle, or other means (%)
      'S0801_C01_013E', // worked from home (%)
      'S0801_C01_046E', // mean travel time to work (minutes)
    ];

    const forParam = geoType === 'county'
      ? `county:${geoid.slice(2,5)}`
      : geoType === 'state'
        ? `state:${window.HNAUtils.STATE_FIPS_CO}`
        : geoType === 'place'
          ? `place:${geoid.slice(2)}`
          : `place:${geoid.slice(2)}`;

    const inParam = geoType === 'state' ? null : `state:${window.HNAUtils.STATE_FIPS_CO}`;
    const key = window.HNAUtils.censusKey();

    function buildUrl(year, dataset){
      const base = `https://api.census.gov/data/${year}/${dataset}`;
      // Build query string manually to keep literal colons in the Census API
      // geography parameters (for= and in=). URLSearchParams encodes ':' as
      // '%3A', which the Census API does not decode, causing it to report
      // "ambiguous geography" errors for county-level queries.
      return _buildCensusUrl(base, vars.concat('NAME'), forParam, inParam, key, 'ACS S0801 ' + geoType + ':' + geoid + ' y=' + year, false);
    }

    // ACS 1-year data is not published for geographic units with fewer than
    // 65,000 residents (CDPs are the main example in Colorado). For CDPs, skip
    // the ACS1 probe entirely and go directly to ACS 5-year subject tables,
    // avoiding up to 5 unnecessary failing requests.
    let r = null;
    let usedYear = window.HNAUtils.ACS_YEAR_PRIMARY;
    let usedSeries = 'acs1';

    // The 5-year for every geography (4 Nov 2026) unless ACS_INCLUDE_1YEAR is set.
    if (geoType !== 'cdp' && window.HNAUtils.ACS_INCLUDE_1YEAR === true) {
      const url1 = buildUrl(window.HNAUtils.ACS_YEAR_PRIMARY, 'acs/acs1/subject');
      r = await _fetchCensusUrl(url1, 'ACS1 S0801 ' + geoType + ':' + geoid + ' y=' + window.HNAUtils.ACS_YEAR_PRIMARY);
      if (!r || !r.ok){
        // Probe vintages newest-first for ACS 1-year
        r = null;
        for (const v of window.HNAUtils.ACS_VINTAGES) {
          const u = buildUrl(v, 'acs/acs1/subject');
          const resp = await _fetchCensusUrl(u, 'ACS1 S0801 ' + geoType + ':' + geoid + ' y=' + v);
          if (resp && resp.ok){ r = resp; usedYear = v; usedSeries = 'acs1'; break; }
        }
      }
    }
    if (!r || !r.ok){
      if (window.HNAUtils.DEBUG_HNA) console.warn('[HNA] fetchAcsS0801: ACS1 exhausted for ' + geoType + ':' + geoid + '; trying ACS5 subject');
      // Try ACS 5-year vintage probe
      for (const v of window.HNAUtils.ACS_VINTAGES) {
        const u = buildUrl(v, 'acs/acs5/subject');
        const resp = await _fetchCensusUrl(u, 'ACS5 S0801 ' + geoType + ':' + geoid + ' y=' + v);
        if (resp && resp.ok){ r = resp; usedYear = v; usedSeries = 'acs5'; break; }
      }
    }
    if (!r || !r.ok){
      const msg = 'ACS S0801 failed for ' + geoType + ':' + geoid + ' (tried ACS1 and ACS5 across all vintages)';
      throw new Error(msg);
    }
    const arr = await r.json();
    const header = arr[0];
    const row = arr[1];
    const out = {};
    header.forEach((h,i)=>{out[h]=row[i];});
    out._acsYear = usedYear;
    out._acsSeries = usedSeries;
    out._live = true;
    return out;
  }

  // --- Computations ---

  // ---------------------------------------------------------------
  // Labor Market helpers
  // ---------------------------------------------------------------

  // NAICS 2-digit sector labels (LEHD WAC CNS01-CNS20)

  /** Reset the production-vs-need cells so a slow selection change never
   *  shows the previous geography's permits next to the new one's need. */
  function clearProductionVsNeed(placeholder){
    const pairs = [
      ['statPermitsAvg', placeholder || '—'],
      ['statPermitsSrc', 'Census BPS'],
      ['statProdNeedRatio', placeholder || '—'],
      ['permitsVsNeedNote', '—'],
    ];
    for (const [id, txt] of pairs){
      const el = document.getElementById(id);
      if (el) el.textContent = txt;
    }
    window.HNAState.state.needReconciliation = null;
    renderNeedReconciliation(null);
  }


  async function renderProjections(countyFips5, selection){
    clearProductionVsNeed('…');
    try{
      const proj = await loadJson(window.HNAUtils.PATHS.projections(countyFips5));
      window.HNAState.state.lastProj = proj;

      // Initialize vacancy slider — prefer ACS active-market vacancy
      // (HUD-aligned 5-7% band) over the cached projection's target.
      // Pre-2026-05 projection caches were generated with a broken
      // methodology that pinned 40+ counties to the 12% slider cap by
      // using DOLA's total observed vacancy (which includes seasonal /
      // 2nd-home / "other vacant" categories) as the planning target.
      // Live override fixes that until the ETL re-runs.
      const lastProfile = window.HNAState.state.lastProfile;
      const vacInfo = window.HNAUtils.computeActiveMarketTargetVacancy
        ? window.HNAUtils.computeActiveMarketTargetVacancy(lastProfile)
        : null;
      // Sanity guard: these are decimal rates. Reject junk (e.g. counts
      // that slipped into rate fields) instead of rendering huge percents.
      const saneRate = (v, max) => (v != null && Number.isFinite(v) && v >= 0 && v <= max) ? v : null;
      let defaultVac = vacInfo ? vacInfo.target : null;
      const observedTotal = saneRate(window.HNAUtils.safeNum(proj?.housing_need?.observed_total_vacancy), 0.60);
      // Profile-derived active-market vacancy; if the profile lacked usable
      // rates (statewide summary), fall back to the cached projection's
      // housing-units-weighted county aggregate.
      const observedActive =
        saneRate(vacInfo && vacInfo.observedActive, 0.30) ??
        saneRate(window.HNAUtils.safeNum(proj?.housing_need?.active_market_vacancy), 0.30);
      if (defaultVac == null || (vacInfo && vacInfo.source === 'fallback-hud-5pct')) {
        defaultVac = window.HNAUtils.safeNum(proj?.housing_need?.target_vacancy) ?? defaultVac;
      }
      if (window.HNAState.els.assumpVacancy && defaultVac != null) {
        const cur = Number(window.HNAState.els.assumpVacancy.value);
        // Guarded like the block below it: the vacancy slider lives in the
        // projections section, which a page built from a subset of this one
        // may not carry. Unguarded, this threw "Cannot set properties of null"
        // and took the whole projections render down with it.
        if ((!Number.isFinite(cur) || cur === 5) && window.HNAState.els.assumpVacancy) {
          window.HNAState.els.assumpVacancy.value = String(Math.round(defaultVac * 1000) / 10);
          if (window.HNAState.els.assumpVacancyVal) {
            window.HNAState.els.assumpVacancyVal.textContent = `${Number(window.HNAState.els.assumpVacancy.value).toFixed(1)}%`;
          }
        }
      }
      if (window.HNAState.els.assumpVacancyVal){
        window.HNAState.els.assumpVacancyVal.textContent = `${Number(window.HNAState.els.assumpVacancy?.value || 5).toFixed(1)}%`;
      }

      // Render the "Observed vs Target" disclosure beneath the slider so
      // users can see WHY the target ended up where it did, especially
      // for resort/seasonal counties where the headline observed total
      // is much higher than the active-market subset.
      const sliderEl = window.HNAState.els.assumpVacancy;
      const sliderHost = sliderEl && sliderEl.closest('.span-4');
      if (sliderHost) {
        let note = document.getElementById('vacancyTargetMethodologyNote');
        if (observedActive != null || observedTotal != null) {
          if (!note) {
            note = document.createElement('div');
            note.id = 'vacancyTargetMethodologyNote';
            note.style.cssText = 'margin-top:6px;font-size:1rem;line-height:1.35;color:var(--muted);';
            sliderHost.appendChild(note);
          }
          const fmt = (v) => (v != null && Number.isFinite(v)) ? (v * 100).toFixed(1) + '%' : '—';
          const sourceLabel =
            vacInfo && vacInfo.source === 'acs-tenure-weighted' ? 'ACS active-market (for-sale + for-rent, tenure-weighted)' :
            vacInfo && vacInfo.source === 'acs-rental-only'     ? 'ACS rental vacancy (DP04_0005E)' :
            observedActive != null                              ? 'ACS active-market (housing-units-weighted county aggregate)' :
                                                                   'HUD healthy-market default';
          note.innerHTML =
            '<div><strong>Observed active-market:</strong> ' + fmt(observedActive) +
            (observedTotal != null ? ' · <strong>DOLA total (incl. seasonal):</strong> ' + fmt(observedTotal) : '') +
            '</div>' +
            '<div style="margin-top:2px">Planning target = HUD 5% floor → 7% cap. Source: ' + sourceLabel + '.</div>';
        } else if (note) {
          note.remove();
        }
      }

      await applyAssumptions(proj, selection);

      // Clear any prior data-unavailable notice in the scenario section
      const scenNote = document.getElementById('scenarioProjectionsNote');
      if (scenNote) { scenNote.textContent = ''; scenNote.hidden = true; }

      return { ok:true, proj };
    }catch(e){
      // Log real error so browser console shows the actual failure, not just the generic message.
      console.error('[HNA] renderProjections failed — actual error:', e);
      window.HNAState.state.lastProj = null;
      // Clear projection stat cards gracefully (null-guarded to prevent crash on partial DOM)
      if (window.HNAState.els.statBaseUnits) window.HNAState.els.statBaseUnits.textContent = '—';
      if (window.HNAState.els.statBaseUnitsSrc) window.HNAState.els.statBaseUnitsSrc.textContent = '—';
      if (window.HNAState.els.statTargetVac) window.HNAState.els.statTargetVac.textContent = '—';
      if (window.HNAState.els.statUnitsNeed) window.HNAState.els.statUnitsNeed.textContent = '—';
      if (window.HNAState.els.statUnitsNeedBasis) { window.HNAState.els.statUnitsNeedBasis.textContent = '—'; window.HNAState.els.statUnitsNeedBasis.dataset.basis = 'unavailable'; }
      if (window.HNAState.els.statNetMig) window.HNAState.els.statNetMig.textContent = '—';
      if (window.HNAState.els.needNote) window.HNAState.els.needNote.textContent = 'Projections module not available yet (run the Build HNA data workflow).';
      const projectionScopeBadge = document.getElementById('projectionScopeBadge');
      if (projectionScopeBadge) { projectionScopeBadge.textContent = ''; projectionScopeBadge.hidden = true; }
      clearProductionVsNeed();
      // Show a visible notice in the scenario section so users know charts are unavailable
      const scenNote = document.getElementById('scenarioProjectionsNote');
      if (scenNote) {
        scenNote.textContent = 'Scenario projections are not available for this geography yet. Run the Build HNA data workflow to populate.';
        scenNote.hidden = false;
      }
      return { ok:false, err:String(e) };
    }
  }


  /**
   * fetchAcsExtended — supplemental ACS fetch for extended analysis variables.
   *
   * The cached summary files (data/hna/summary/*.json) store only ~22 snapshot
   * fields (population, income, home value, rent, tenure, structure type counts).
   * The extended analysis charts — Income Distribution, Age of Housing Stock,
   * Bedroom Mix, Owner Cost Burden, Housing Gap, Special Needs — require ~36
   * additional DP03/DP04/DP05/DP02 variables that are NOT in the cache.
   *
   * This function fetches those missing variables from the ACS 5-year profile API
   * and returns them as a flat object so they can be merged into the cached profile.
   * Uses ACS 5-year (acs5) for reliability across all Colorado geography sizes.
   *
   * Called from update() when a cached profile exists but lacks DP03_0052E
   * (the income bracket field that gates all extended chart rendering).
   */
  async function fetchAcsExtended(geoType, geoid) {
    // Split into batches with headroom under the ACS profile API's 50-variable limit.
    // Batch A: Income + core housing detail — 34 variables
    // Batch B: Home-value, burden, tenure, and special-needs vars — 29 variables
    // Batch C: Household composition, occupation, labor, and education vars — 31 variables
    // Batch D: Race / ethnicity vars — 10 variables
    // Each batch is fetched independently; a failure in one does not prevent the others
    // from returning data, so charts that depend on only one batch still render.

    var batchA = [
      // Income distribution (DP03 income brackets — renderIncomeDistribution,
      // AMI-tier proxies in renderHousingGapSummary)
      'DP03_0052E','DP03_0053E','DP03_0054E','DP03_0055E',
      'DP03_0056E','DP03_0057E','DP03_0058E','DP03_0059E','DP03_0060E','DP03_0061E',
      // Age of housing stock (DP04 YEAR STRUCTURE BUILT — renderHousingAgeChart)
      // ACS 5-year 2023: DP04_0017E (2020+) … DP04_0026E (pre-1940)
      // DP04_0027E–DP04_0032E are ROOMS variables — do NOT request them here
      'DP04_0017E','DP04_0018E','DP04_0019E','DP04_0020E','DP04_0021E',
      'DP04_0022E','DP04_0023E','DP04_0024E','DP04_0025E','DP04_0026E',
      // Bedroom mix detail (DP04 BEDROOMS — renderBedroomMixChart)
      // ACS 5-year 2023: DP04_0039E (no BR) … DP04_0044E (5+ BR)
      'DP04_0039E','DP04_0040E','DP04_0041E','DP04_0042E','DP04_0043E','DP04_0044E',
      // Structure type (ACS 2023: DP04_0007E=1-unit detached … DP04_0014E=mobile home)
      'DP04_0007E','DP04_0008E','DP04_0009E','DP04_0010E',
      'DP04_0011E','DP04_0012E','DP04_0013E','DP04_0014E',
    ];

    var batchB = [
      // F160 — Owner-occupied home value distribution (chartHomeValue).
      // DP04_0080E = total; 0081E-0088E = bracket counts (<\$50K → \$1M+).
      // The median (DP04_0089E) is in primary fetch; brackets ride here so
      // cached summaries still populate the chart via the supplement.
      'DP04_0080E','DP04_0081E','DP04_0082E','DP04_0083E',
      'DP04_0084E','DP04_0085E','DP04_0086E','DP04_0087E','DP04_0088E',
      // Owner cost burden bins (DP04 SMOCAPI — renderOwnerCostBurdenChart) ✅ stable codes
      'DP04_0111PE','DP04_0112PE','DP04_0113PE','DP04_0114PE','DP04_0115PE',
      // Renter HH count + GRAPI rent burden bins (renderHousingGapSummary)
      // DP04_0047E = renter-occupied count (confirmed ✅)
      // DP04_0141PE = 30–34.9%, DP04_0142PE = 35%+ (ACS 2023 confirmed codes)
      'DP04_0047E','DP04_0141PE','DP04_0142PE',
      // ── Tenure + occupancy supplement (2026-05-12 fix) ────────────────
      // Cached summary files (data/hna/summary/*.json) were built before
      // PR #796 wired these into fetchAcsProfile and don't contain them.
      // chartTenure needs DP04_0046E for the owner-slice count; chartStock
      // (post-PR #796 structure-type bars) doesn't need them but kept here
      // so any place/county selection that hits the cache + extended-fetch
      // path gets the full tenure picture without waiting for the next
      // CHAS/ACS data-refresh cron to regenerate every summary file.
      'DP04_0002E','DP04_0003E','DP04_0046E',
      // Special needs population (renderSpecialNeedsPanel)
      'DP05_0016E', // 75–84 years (used to compute 75+ aggregate)
      'DP05_0017E', // 85 years and over
      'DP05_0019E', // Under 18 years
      'DP05_0024E', // 65 years and over (primary 65+ aggregate)
      'DP05_0029E', // 65 years and over (secondary/vintage fallback)
      'DP02_0003E', // married-couple households with children under 18 (ACS 2019+; not all family households)
      'DP02_0009E', // male single-parent HH
      'DP02_0013E', // female single-parent HH
      'DP02_0072E', // with a disability
    ];

    var batchC = [
      // F169 — Household composition + occupation + labor-force status.
      // Powers the "Household composition, occupation & labor force"
      // panel: household type (married / cohabiting / single parent /
      // living alone / other), averages, occupation mix, retiree proxy.
      // NOTE: DP02_0034-0040E in 2023 vintage are marital/fertility, NOT
      // 1-7+ person household-size bins as older docs suggest; that
      // distribution lives in detail table B11016 (different endpoint),
      // so this panel reframes around household *type* instead of *size*.
      'DP02_0001E', // Total households
      'DP02_0002E', // Married-couple
      'DP02_0004E', // Cohabiting couple
      'DP02_0006E', // Male householder, no spouse/partner
      'DP02_0007E', // Male HH no spouse, with kids under 18 (single dad)
      'DP02_0008E', // Male HH living alone
      'DP02_0010E', // Female householder, no spouse/partner
      'DP02_0011E', // Female HH no spouse, with kids under 18 (single mom)
      'DP02_0012E', // Female HH living alone
      'DP02_0014E', // Households with one or more people under 18
      'DP02_0015E', // Households with one or more people 65+
      'DP02_0016E', // Average household size
      'DP02_0017E', // Average family size
      // Occupation (DP03 — 5 top-level OCC buckets, civilian employed 16+):
      'DP03_0027E', // Management / business / science / arts
      'DP03_0028E', // Service
      'DP03_0029E', // Sales / office
      'DP03_0030E', // Natural resources, construction, maintenance
      'DP03_0031E', // Production, transportation, material moving
      // Labor force status (DP03):
      'DP03_0002E', // Population 16+ in labor force
      'DP03_0005E', // Unemployed (civilian labor force)
      'DP03_0007E', // Not in labor force
      // F170 — Educational attainment (Population 25+):
      'DP02_0059E', // Total pop 25+
      'DP02_0060E', // Less than 9th grade
      'DP02_0061E', // 9th-12th grade, no diploma
      'DP02_0062E', // High school grad
      'DP02_0063E', // Some college, no degree
      'DP02_0064E', // Associate's degree
      'DP02_0065E', // Bachelor's degree
      'DP02_0066E', // Graduate or professional degree
      'DP02_0067E', // HS grad or higher (count)
      'DP02_0068E', // Bachelor's or higher (count)
    ];

    var batchD = [
      // F170 — Race / ethnicity (DP05 — all "alone" categories):
      'DP05_0033E', // Total population (RACE denominator)
      'DP05_0035E', // Two or more races
      'DP05_0037E', // White alone
      'DP05_0045E', // Black or African American alone
      'DP05_0053E', // American Indian / Alaska Native alone
      'DP05_0061E', // Asian alone
      'DP05_0069E', // Native Hawaiian / Pacific Islander alone
      'DP05_0074E', // Some Other Race alone
      'DP05_0090E', // Hispanic or Latino (any race)
      'DP05_0096E', // Not Hispanic, White alone
    ];

    var forParam = geoType === 'county'
      ? 'county:' + geoid.slice(2, 5)
      : geoType === 'state'
        ? 'state:' + window.HNAUtils.STATE_FIPS_CO
        : 'place:' + geoid.slice(2);
    var inParam  = geoType === 'state' ? null : 'state:' + window.HNAUtils.STATE_FIPS_CO;
    var key      = window.HNAUtils.censusKey();
    if (!key) return {};
    var year     = window.HNAUtils.ACS_YEAR_PRIMARY || 2023;

    function buildUrl(yr, vars) {
      var base = 'https://api.census.gov/data/' + yr + '/acs/acs5/profile';
      return _buildCensusUrl(base, vars, forParam, inParam, key, 'ACS5 extended ' + geoType + ':' + geoid + ' y=' + yr, false);
    }

    // Fetch one batch; returns a flat {varCode: value} object or {} on failure.
    async function fetchBatch(vars, label) {
      try {
        var r = await fetch(buildUrl(year, vars));
        if (!r.ok && year !== 2022) r = await fetch(buildUrl(2022, vars));
        if (!r.ok) {
          console.warn('fetchAcsExtended batch ' + label + ' HTTP ' + r.status + ' — skipping');
          return {};
        }
        var j   = await r.json();
        var hdr = j[0];
        var row = j[1] || [];
        var out = {};
        hdr.forEach(function(k, i) { out[k] = row[i]; });
        return out;
      } catch (e) {
        console.warn('fetchAcsExtended batch ' + label + ' error:', e);
        return {};
      }
    }

    // Run batches concurrently; later batches win on any overlap — none expected.
    var results = await Promise.all([
      fetchBatch(batchA, 'A (housing+income)'),
      fetchBatch(batchB, 'B (home+burden+special-needs)'),
      fetchBatch(batchC, 'C (household+education)'),
      fetchBatch(batchD, 'D (race+ethnicity)'),
    ]);
    return Object.assign({}, results[0], results[1], results[2], results[3]);
  }

  /**
   * The cached profile with the extended fetch merged in. The live values win
   * on overlap, except a null that would erase a cached value (the fetch can
   * partly succeed). _liveFields names the fields now holding a live value:
   * they are not the stored estimates the margins file describes, so the
   * snapshot cards give them no margin even when the numbers agree.
   */
  function mergeExtended(profile, ext) {
    const merged = Object.assign({}, profile, ext);
    const live = [];
    for (const k of Object.keys(ext)) {
      if ((ext[k] === null || ext[k] === undefined) && profile[k] != null) {
        merged[k] = profile[k];
      } else if (ext[k] !== null && ext[k] !== undefined) {
        live.push(k);
      }
    }
    merged._liveFields = live.concat(Array.isArray(profile._liveFields) ? profile._liveFields : []);
    return merged;
  }


  async function fetchAcs5Trend(year, geoType, geoid){
    // Minimal ACS5 profile pull used for trend estimates (population + households).
    // This is only used for municipal scaling and headship trend when user selects "Trend".
    const vars = ['DP05_0001E','DP02_0001E'];
    const key = window.HNAUtils.censusKey();
    const stateF = geoid.slice(0,2);
    const code = geoid.slice(2);

    const dataset = `https://api.census.gov/data/${year}/acs/acs5/profile`;
    const forPart = (geoType==='county') ? `county:${code}` : `place:${code}`;
    const inPart = `state:${stateF}`;

    const url = _buildCensusUrl(dataset, vars, forPart, inPart, key, 'ACS5 trend ' + geoType + ':' + geoid + ' y=' + year, true);
    const r = await fetch(url);
    if (!r.ok){
      // For CDPs, ACS5 profile may not support CDP geography; fall back to B-series.
      if (geoType === 'cdp'){
        const bUrl = _buildCensusUrl(`https://api.census.gov/data/${year}/acs/acs5`, ['B01003_001E','B11001_001E','NAME'], 'place:' + code, inPart, key, 'ACS5 trend B-series ' + geoType + ':' + geoid + ' y=' + year, true);
        const rb = await fetch(bUrl);
        if (!rb.ok) throw new Error(`ACS5 trend HTTP ${rb.status}`);
        const jb = await rb.json();
        const hb = jb[0], rowb = jb[1] || [];
        const ob = {};
        hb.forEach((k,i)=> ob[k]=rowb[i]);
        return { pop: window.HNAUtils.safeNum(ob.B01003_001E), hh: window.HNAUtils.safeNum(ob.B11001_001E), year };
      }
      throw new Error(`ACS5 trend HTTP ${r.status}`);
    }
    const j = await r.json();
    const h = j[0], row = j[1] || [];
    const out = {};
    h.forEach((k,i)=> out[k]=row[i]);
    return { pop: window.HNAUtils.safeNum(out.DP05_0001E), hh: window.HNAUtils.safeNum(out.DP02_0001E), year };
  }


  // --- Production vs need (Census BPS permits vs DOLA incremental need) ---
  // data/hna/permits.json is small and static; fetch once per session.
  let _permitsDocPromise = null;
  function loadPermitsDoc(){
    if (!_permitsDocPromise){
      _permitsDocPromise = loadJson(window.HNAUtils.PATHS.permits).catch(err => {
        _permitsDocPromise = null; // allow retry on the next selection
        throw err;
      });
    }
    return _permitsDocPromise;
  }

  let _placeProjectionsDocPromise = null;
  function loadPlaceProjectionsDoc(){
    if (!_placeProjectionsDocPromise){
      _placeProjectionsDocPromise = loadJson(window.HNAUtils.PATHS.placeProjections).catch(err => {
        _placeProjectionsDocPromise = null;
        if (window.HNAUtils.DEBUG_HNA) console.warn('[HNA] place projections unavailable', err);
        return null;
      });
    }
    return _placeProjectionsDocPromise;
  }

  /**
   * renderProductionVsNeed — fill the "Recent production" / "Production ÷ need"
   * stats and the note under the housing-need summary. incUnits/endYear come
   * from applyAssumptions so the ratio always matches the displayed need at
   * the selected horizon. Place/CDP permits are the place's own BPS record —
   * NEVER the county's (CDPs are county-permitted; say so instead).
   */
  async function renderProductionVsNeed(selection, incUnits, baseYear, endYear, usedPlaceProjection, basis){
    const valEl   = document.getElementById('statPermitsAvg');
    const srcEl   = document.getElementById('statPermitsSrc');
    const ratioEl = document.getElementById('statProdNeedRatio');
    const noteEl  = document.getElementById('permitsVsNeedNote');
    if (!valEl && !noteEl) return;
    const setVal   = (v) => { if (valEl)   valEl.textContent   = v; };
    const setSrc   = (v) => { if (srcEl)   srcEl.textContent   = v; };
    const setRatio = (v) => { if (ratioEl) ratioEl.textContent = v; };
    const setNote  = (v) => { if (noteEl)  noteEl.textContent  = v || '—'; };
    const fmt = (v) => window.HNAUtils.fmtNum(Math.round(v));

    const geoType = selection?.geoType;
    // Returned so the need reconciliation quotes the same pace and ratio
    // this function just painted, rather than recomputing them.
    const shown = { perYear: null, window: null, neededPerYear: null, ratio: null, unavailable: null };
    if (!selection || geoType === 'state'){
      // No statewide entry in permits.json (yet) — clear rather than guess.
      setVal('—'); setSrc('Census BPS'); setRatio('—'); setNote('');
      shown.unavailable = 'No statewide permit series.';
      return shown;
    }

    let doc;
    try { doc = await loadPermitsDoc(); }
    catch (_){
      setVal('—'); setSrc('Census BPS unavailable'); setRatio('—'); setNote('');
      shown.unavailable = 'Census BPS permit data did not load.';
      return shown;
    }

    const rec = (geoType === 'county')
      ? (doc.counties || {})[selection.geoid]
      : (doc.places || {})[selection.geoid];

    if (!rec){
      setVal('—'); setSrc('Census BPS'); setRatio('—');
      // CDP selections usually arrive as geoType 'place' with the subtype
      // only in the label ("Clifton (CDP)"), so sniff both.
      const isCdp = geoType === 'cdp' || /\(CDP\)/i.test(selection?.label || '');
      setNote(isCdp
        ? 'Building permits: no BPS record — this is an unincorporated community (CDP); permits are issued by the county. Select the county to see county-wide production.'
        : 'Building permits: no Census BPS record for this jurisdiction — it may be unincorporated (county-permitted) or not report to BPS.');
      shown.unavailable = isCdp
        ? 'No permit record: this community is permitted by its county.'
        : 'No Census BPS permit record for this jurisdiction.';
      return shown;
    }

    const avg = rec.avg_annual_total_5yr || {};
    const sf  = rec.avg_annual_sf_5yr || {};
    const mf  = rec.avg_annual_mf_5yr || {};
    setVal(avg.value != null ? `${fmt(avg.value)}/yr` : '—');
    setSrc(`Census BPS ${avg.window || ''} avg`.trim());

    const span = (endYear && baseYear && endYear > baseYear) ? (endYear - baseYear) : null;
    const annualNeed = (incUnits != null && span) ? (incUnits / span) : null;
    shown.perYear = avg.value != null ? Number(avg.value) : null;
    shown.window = avg.window || null;
    if (shown.perYear === null) shown.unavailable = 'Census BPS has no recent permit average for this jurisdiction.';

    // Require at least 1 unit/yr of projected need before showing a ratio —
    // dividing by a near-zero need yields absurd figures (e.g. 719× against
    // "0 units/yr" for a flat small town) that read as broken data.
    if (avg.value != null && annualNeed != null && annualNeed >= 1){
      const ratio = avg.value / annualNeed;
      shown.neededPerYear = annualNeed;
      shown.ratio = ratio;
      setRatio(ratio > 99 ? '>99×' : `${ratio.toFixed(2)}×`);
      // Growth only, so "more than covers" read as "no shortage" (December head-to-head review): say keeps pace with.
      const coverage = ratio >= 1 ? 'keeps pace with' : `covers ~${Math.round(ratio * 100)}% of`;
      const pace = `Production vs need: recent permitting of ${fmt(avg.value)} units/yr `
        + `(Census BPS ${avg.window}; ${fmt(sf.value || 0)} single-family / ${fmt(mf.value || 0)} multifamily) `
        + `${coverage} the ${fmt(annualNeed)} units/yr needed to reach `;
      if (basis === 'resident_growth_plus_incommuters') {
        const scaledNote = (geoType === 'county') ? ''
          : usedPlaceProjection ? ' from this community’s own place projection'
          : ' scaled from the county DOLA projection';
        setNote(pace + `the ${endYear} figure: projected growth${scaledNote}, plus homes for a quarter of today’s in-commuter households at or below 120% AMI. `
          + `Existing shortfalls are additional.`);
      } else {
        // Label the need source honestly: covered places get their own
        // place projection (places.json, #1040), not county scaling.
        const scaledNote = (geoType === 'county') ? ''
          : usedPlaceProjection ? ' (need from this community’s own place projection)'
          : ' (need scaled from the county DOLA projection)';
        setNote(pace + `the projected ${endYear} requirement${scaledNote}. `
          + `This is growth-driven need only — existing shortfalls are additional.`);
      }
    } else if (avg.value != null){
      setRatio('n/a');
      setNote(`Recent permitting: ${fmt(avg.value)} units/yr (Census BPS ${avg.window}). `
        + `Projected household growth is flat, minimal, or unavailable at this horizon, so no coverage ratio is shown.`);
    } else {
      setRatio('—');
      setNote('');
    }
    return shown;
  }

  /**
   * How many homes does this jurisdiction need over the horizon?
   *
   * Two parts, added: homes for resident growth, plus homes for today's
   * in-commuters who would move closer. The ranking index builds the same sum
   * (build_ranking_index.py), so the two surfaces cannot disagree on it.
   *
   * ── Part 1: resident growth ──
   *
   * The rise in homes needed from the base year as projected households grow,
   * both ends housed at the same target vacancy: DOLA's own incremental form,
   * and the quantity the ranking index publishes as future_units_growth_20yr.
   *
   * It used to be homes needed at the horizon minus the homes standing today.
   * Subtracting the TOTAL stock told Pitkin County it had a surplus of 4,937
   * units (second homes counted as supply); subtracting the active-market
   * stock fixed Pitkin (-5) but not Summit, where the ACS counts 40% of the
   * rental stock as vacant for rent, short-term rentals included: occupied /
   * (1 - 0.419) = 23,184 homes "in the market" against 16,472 needed, a
   * surplus of 6,712 for a county 958 households of in-commuters short. The
   * max() with the jobs reading hid it. A stock count that the ACS cannot
   * split from short-term rentals is not a measure of today's shortfall; the
   * in-commuter part below measures that shortfall directly.
   *
   * ── Part 2: today's in-commuters ──
   *
   * A place that has already priced out the people who work there shows no
   * resident growth, because they are not residents. Pitkin: 9,682 people
   * commute in. Until 2026-10 this was answered with max(growth,
   * workforce_gap_units), the LODES jobs-against-homes reading, and it won for
   * most places. It counts one job as one home, includes jobs held by people
   * who already live here, and is a present shortfall in a 20-year slot
   * (Aspen 4,447 against 73 of growth). The in-commuter need counts
   * households instead (data/hna/workforce-need.json): in-commuters by pay
   * tier through the ACS PUMS crosswalk to households at or below 120% AMI,
   * at a quarter who would move closer. The half scenario is shown beside
   * it, never hidden.
   *
   * Returns the figure AND what it counts, because a number this size is not
   * actionable without knowing that.
   */
  /**
   * workforce_gap_units for one jurisdiction, from its metrics digest: the
   * renters-and-in-commuters-against-rentals reading the ranking's need score
   * uses. Shown as its own line in the need reconciliation; not part of the
   * figure used.
   *
   * The digest is per-jurisdiction and ~38KB, so this costs one small fetch
   * rather than the whole ranking index. Returns null on any failure.
   */
  // One fetch of the jurisdiction's metrics digest per geoid, shared by the
  // workforce-gap reading and the decision strip's evidence check below.
  const _digestCache = Object.create(null);
  async function _loadDigest(geoid) {
    if (!geoid) return null;
    // Digests exist for counties (5-digit) and places/CDPs (7-digit), one per
    // ranked jurisdiction. There is no statewide digest, and asking for one
    // costs a 404 that Chromium logs as a console error — which is a real
    // failure, not cosmetic: core-rendered-smoke.mjs counts console errors and
    // this fetch failed all 12 HNA flows on its first CI run. A request that
    // cannot succeed should not be made; see the same lesson in #1759.
    const id = String(geoid);
    if (id.length !== 5 && id.length !== 7) return null;
    if (Object.prototype.hasOwnProperty.call(_digestCache, id)) return _digestCache[id];
    let doc = null;
    try { doc = await loadJson('data/hna/jurisdiction-metrics-digest/' + id + '.json'); }
    catch (_) { doc = null; }
    _digestCache[id] = doc;
    return doc;
  }

  async function _loadWorkforceGapUnits(geoid) {
    const doc = await _loadDigest(geoid);
    const m = doc && doc.metrics && doc.metrics.workforce_gap_units;
    const v = m && typeof m === 'object' ? m.value : m;
    return window.HNAUtils.safeNum(v);
  }

  /**
   * Present in-commuter need from data/hna/workforce-need.json: the homes the
   * households of people who commute in, at or below 120% AMI, would take if
   * a stated share of them moved closer (25% and 50%; no statewide source
   * measures the share). Null with a reason when the file or the geography
   * has no figure.
   */
  let _workforceNeedDoc;
  async function _loadIncommuterNeed(geoid) {
    // loadJson: cache:'no-store', so a weekly rebuild is not hidden behind a
    // stale browser copy. The pending promise is memoized so slider moves
    // during the first load share one request.
    if (!_workforceNeedDoc) _workforceNeedDoc = loadJson('data/hna/workforce-need.json').catch(() => null);
    const doc = await _workforceNeedDoc;
    if (!doc) return { low: null, high: null, reason: 'The in-commuter need file could not be read.' };
    if (geoid === '08') {
      // Colorado: only the in-commuters who live in another state (the
      // builder's state record). A worker who moves closer across a Colorado
      // county line leaves a Colorado home behind, so the state needs no extra
      // home for them.
      const st = doc.state && doc.state.present_incommuter_need;
      if (!st) return { low: null, high: null, reason: 'No statewide out-of-state in-commuter figure in this build.' };
      return { low: window.HNAUtils.safeNum(st.move_closer_25), high: window.HNAUtils.safeNum(st.move_closer_50), moe: null, stateSum: true, reason: null };
    }
    const rec = (doc.counties && doc.counties[geoid]) || (doc.places && doc.places[geoid]) || null;
    const n = rec && rec.present_incommuter_need;
    if (!n) return { low: null, high: null, reason: (rec && rec.unavailableReason) || 'No in-commuter record for this geography.' };
    return {
      low: window.HNAUtils.safeNum(n.move_closer_25),
      high: window.HNAUtils.safeNum(n.move_closer_50),
      moe: window.HNAUtils.safeNum(rec.present_incommuter_need_moe90),
      reason: null,
    };
  }

  /**
   * Whether the digest's rent-burden rate is usable — the same reading the
   * Recommendation page makes (js/workflow/recommendation-contract.js): a
   * rate whose confidence is low or missing, or whose denominator sits under
   * the floor, is not evidence. Pure: exported for the test.
   */
  function _rentBurdenEvidence(metric) {
    if (!metric || typeof metric !== 'object') return null;
    const n = Number.isFinite(Number(metric.denominator)) ? Number(metric.denominator) : null;
    if (metric.confidence === 'missing' || metric.value == null) return { usable: false, why: 'not published for this geography' };
    if (metric.denominator_floor_applied === true) return { usable: false, why: 'too few renter households for a rate' };
    if (metric.confidence === 'low') return { usable: false, why: n !== null ? 'a low-confidence rate on ' + n + ' renter households' : 'a low-confidence estimate' };
    return { usable: true, why: null };
  }

  /**
   * The decision strip's "Affordability pressure" tile is painted from the
   * ACS profile by renderSnapshot(). For Cattle Creek (CDP, 396 people) that
   * read "100.0% — High" while the Recommendation page, reading the same
   * digest, called the measure unusable (2026-09-24). The strip now defers
   * to the digest's grade of pct_cost_burdened: an unusable rate keeps its
   * number but reads as low evidence. Runs at the end of update(), after
   * every renderer that writes the tile.
   */
  async function _applyDigestEvidenceToStrip(geoid) {
    const doc = await _loadDigest(geoid);
    const ev = _rentBurdenEvidence(doc && doc.metrics && doc.metrics.pct_cost_burdened);
    if (!ev || ev.usable) return;
    if (window.HNARenderers && typeof window.HNARenderers.updateDecisionStrip === 'function') {
      window.HNARenderers.updateDecisionStrip({ affordability: { read: 'Low evidence — ' + ev.why, tone: 'unavailable' } });
    }
    // The summary's lead sentence states its rate flatly ("100% of renters at
    // or below 30% AMI are cost-burdened"). Where the cards call the rate low
    // evidence, the sentence carries the same warning, right after the lead.
    const n = document.getElementById('execNarrative');
    const wrap = n && n.querySelector('.hna-narrative-html');
    if (wrap && !/^not published/.test(ev.why) && !wrap.querySelector('.hna-narrative-evidence')) {
      const p = document.createElement('p');
      p.className = 'hna-narrative-evidence';
      p.innerHTML = '<strong>Low evidence:</strong> the burden figures in this summary rest on ' + _escText(ev.why) + ', so read them as uncertain.';
      const lead = wrap.querySelector('p.hna-finding') || wrap.querySelector('p:not(.hna-narrative-disclosure)');
      if (lead && lead.nextSibling) wrap.insertBefore(p, lead.nextSibling); else wrap.appendChild(p);
    }
  }
  function _escText(v) {
    return String(v == null ? '' : v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function _productionNeed(input) {
    const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    const needUnits = num(input.needUnits);
    const baseNeedUnits = num(input.baseNeedUnits);
    const incommuter = num(input.incommuterUnits);
    const growth = (needUnits !== null && baseNeedUnits !== null) ? (needUnits - baseNeedUnits) : null;

    // A sum with an unknown part is unknown: no growth reading, no figure.
    // No in-commuter record leaves growth alone, and the basis says so.
    if (growth === null) return null;
    return {
      units: incommuter !== null ? growth + incommuter : growth,
      basis: incommuter !== null ? 'resident_growth_plus_incommuters' : 'resident_growth',
      growthUnits: growth,
      incommuterUnits: incommuter,
    };
  }

  // The 20-year tile's one-line reading. Where households fall but today's
  // in-commuters still need homes, the figure is small because its two parts
  // pull apart, so the reading names both (Rangely: 23 for in-commuters, less
  // 21 as households fall, reads 2). The parts are the rounded figure and the
  // rounded growth, so they add up to what the tile shows.
  // Kept self-contained: a test evaluates this function on its own.
  function productionRead(incUnits, growthUnits, basis) {
    const num = (v) => (v == null || !Number.isFinite(Number(v)) ? null : Number(v));
    if (basis === 'too_small') return 'Under 250 households: see the county';
    const total = num(incUnits);
    if (total === null) return 'Unavailable';
    if (total === 0) return 'At target';
    if (total < 0) return 'No growth need';
    const growth = num(growthUnits);
    if (basis !== 'resident_growth_plus_incommuters' || growth === null || Math.round(growth) >= 0) return 'Gap remains';
    const g = Math.round(growth);
    const fmt = (v) => Math.abs(v).toLocaleString('en-US');
    return 'Gap remains: ' + fmt(Math.round(total) - g) + ' for in-commuters, less ' + fmt(g) + ' as households fall';
  }

  function unitsNeedBasisLabel(basis, usedPlaceProjection) {
    // Kept self-contained: a test evaluates this function on its own.
    const growth = usedPlaceProjection ? 'Resident growth (place estimate, nearest ten)' : 'Resident growth (DOLA household projection)';
    if (basis === 'resident_growth_plus_incommuters') return growth + ' + in-commuters moving closer';
    if (basis === 'resident_growth') return growth;
    if (basis === 'too_small') return 'Fewer than 250 households: see the county';
    return 'Basis unavailable';
  }


  /**
   * Homes lost from today's stock by the horizon year, from the same
   * projection the growth reading came from: the place ledger's
   * replacement_cumulative when the page used it, else the county file's
   * housing_need.replacement. A place without its own ledger gets null with a
   * reason rather than a county figure it did not earn. Colorado reads
   * stateSeries, the sum of the county series. Pure.
   */
  function _replacementAtHorizon(proj, placeRec, usedPlaceProjection, selection, year, stateSeries) {
    const pick = (years, series) => {
      if (!Array.isArray(years) || !Array.isArray(series)) return null;
      const i = years.indexOf(year);
      return i >= 0 ? window.HNAUtils.safeNum(series[i]) : null;
    };
    const geoType = selection && selection.geoType;
    if (usedPlaceProjection && placeRec) {
      const v = pick(placeRec.years, placeRec.replacement_cumulative);
      return { units: v, reason: v === null ? 'This community\u2019s projection carries no replacement estimate for ' + year + '.' : null };
    }
    if (geoType === 'state') {
      // 08.json carries no replacement block; the statewide series is the sum
      // of the 64 county series, passed in by _loadStatewideReplacement.
      const v = stateSeries ? pick(stateSeries.years, stateSeries.cumulative_units) : null;
      return { units: v, reason: v === null ? ((stateSeries && stateSeries.reason) || 'No statewide replacement estimate for ' + year + '.') : null };
    }
    if (geoType === 'county' || !geoType) {
      const rep = proj.housing_need && proj.housing_need.replacement;
      const v = pick(proj.years, rep && rep.cumulative_units);
      return { units: v, reason: v === null ? 'No replacement estimate for ' + year + ' in the county projection.' : null };
    }
    return { units: null, reason: 'No place-level replacement estimate; the county figure is not scaled here.' };
  }

  /**
   * The statewide replacement series: the sum of all 64 county projections'
   * housing_need.replacement.cumulative_units, year by year. Null with a
   * reason when any county is missing or its years do not line up, so a
   * partial sum never reads as the state.
   */
  // The pending promise is memoized, not just the result: the vacancy slider
  // re-runs applyAssumptions on every input, and each run must not start
  // another 64 fetches.
  let _statewideReplacement;
  function _loadStatewideReplacement() {
    if (!_statewideReplacement) _statewideReplacement = _sumStatewideReplacement();
    return _statewideReplacement;
  }
  async function _sumStatewideReplacement() {
    const fips = ['014'];
    for (let n = 1; n <= 125; n += 2) fips.push(String(n).padStart(3, '0'));
    const docs = await Promise.all(fips.map((f) =>
      loadJson(window.HNAUtils.PATHS.projections('08' + f)).catch(() => null)));
    let years = null;
    let sum = null;
    let missing = 0;
    for (const d of docs) {
      const series = d && d.housing_need && d.housing_need.replacement && d.housing_need.replacement.cumulative_units;
      if (!d || !Array.isArray(d.years) || !Array.isArray(series) || series.length !== d.years.length) { missing += 1; continue; }
      if (years === null) { years = d.years.slice(); sum = years.map(() => 0); }
      if (d.years.join() !== years.join()) { missing += 1; continue; }
      for (let i = 0; i < series.length; i += 1) {
        const v = window.HNAUtils.safeNum(series[i]);
        if (v === null) { sum[i] = null; } else if (sum[i] !== null) { sum[i] += v; }
      }
    }
    return missing
      ? { years: null, cumulative_units: null, reason: missing + ' of 64 county projections have no replacement estimate, so no statewide total is shown.' }
      : { years, cumulative_units: sum, reason: null };
  }

  /**
   * How the need figures on this page fit together (audit F4).
   *
   * Fruita showed 103, ~722, +635, 819 and 2,302 on one page and nothing said
   * how they related: 2,302 was then the jobs reading, used because it was the
   * larger of two readings; 819 was the resident-growth reading it beat; 103
   * is today's rental shortfall at <=30% AMI, a different question; +635 is
   * the households chart, which counts households, not homes. The figure is
   * now growth plus today's in-commuters, and each part has its own row.
   *
   * Every value is one some other part of the page already shows, passed in
   * rather than recomputed, so this block cannot drift from what it explains.
   * An absent value stays null and carries its reason; it never becomes 0.
   * Pure: exported for the test.
   */
  function buildNeedReconciliation(input) {
    const num = (v) => (v == null || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
    // A total below zero means fewer homes than today, said in words, never a
    // bare minus sign. It is not a counted surplus: no stock is subtracted.
    const signedHomes = (v) => {
      const n = Math.round(v);
      const f = (x) => (window.HNAUtils && window.HNAUtils.fmtNum ? window.HNAUtils.fmtNum(x) : x.toLocaleString('en-US'));
      return n < 0 ? f(Math.abs(n)) + ' fewer homes than today' : f(n) + ' homes';
    };
    const endYear = input.endYear || null;
    const basis = (input.basis === 'resident_growth_plus_incommuters' || input.basis === 'resident_growth') ? input.basis : null;
    const used = num(input.usedUnits);
    const growth = num(input.growthUnits);
    // The ranking and the Recommendation read DOLA's household forecast. Under
    // Hold or Trend this page reads population x a headship rate instead, a
    // different number, so it carries the option in its name (one name, one
    // number). A place reads its own projection under every option.
    const growthName = 'Resident growth' + (input.usedPlaceProjection ? ''
      : (input.householdsBasis === 'hold' || input.householdsBasis === 'trend-unavailable') ? ' (headship held)'
        : input.householdsBasis === 'trend' ? ' (headship trended)' : '');
    const workforce = num(input.workforceUnits);
    const existing = num(input.existingGapUnits);
    const replacement = num(input.replacementUnits);
    const inc = input.incommuter || {};
    const incLow = num(inc.low);
    const incHigh = num(inc.high);
    const rows = [
      {
        key: 'existing',
        label: 'Existing rental shortfall, today',
        units: existing,
        counts: 'Renter households at \u226430% AMI without a home they can afford (ACS/CHAS gap). A deficit now, not a projection, so it is reported separately and is not part of the figure used.',
        inFigure: false,
        unavailable: existing === null ? 'No AMI-gap estimate for this geography.' : null,
      },
      {
        key: 'growth',
        label: growthName + (endYear ? ' by ' + endYear : ''),
        units: growth,
        counts: 'Homes needed for the growth in projected households, at the target vacancy ('
          + (input.usedPlaceProjection ? 'this community\u2019s place projection' : 'DOLA household projection') + ').',
        inFigure: basis !== null,
        unavailable: growth === null ? 'No household projection for this geography.' : null,
      },
      {
        // Households, not jobs: only people who commute in, as households at
        // or below 120% AMI (ACS PUMS crosswalk), at a stated share who would
        // move closer. The quarter is in the figure; the half is shown here.
        key: 'incommuter',
        label: 'In-commuters who would move closer, today',
        units: incLow,
        unitsHigh: incHigh,
        counts: 'Households of people who commute in (LEHD LODES 2024, primary jobs) with incomes at or below 120% AMI, if a quarter of them moved closer'
          + (incHigh !== null ? '; ' + Math.round(incHigh).toLocaleString('en-US') + ' homes if half did' : '')
          + '. Census microdata (ACS PUMS 2020\u20132024) gives the households per job at each LODES pay level, and each household\u2019s income against CHFA\u2019s limits for its size, so two workers in one household are one home. '
          + 'No statewide source measures the share who would move, so both are shown, and the quarter is in the figure used'
          + (inc.moe !== null && inc.moe !== undefined ? '; the quarter is \u00b1' + Math.round(inc.moe).toLocaleString('en-US') + ' homes from the survey\u2019s sampling error (90%)' : '')
          + (inc.stateSum ? '. For Colorado only people who live in another state are counted, because a move between Colorado counties needs no extra Colorado home.' : '.'),
        inFigure: basis === 'resident_growth_plus_incommuters',
        unavailable: incLow === null ? (inc.reason || 'No in-commuter record for this geography.') : null,
      },
      {
        // Kept so the number still has a home on the page: the ranking's need
        // score uses it. It counts every in-commuter, not a share who would
        // move, and is a shortfall today, so it is not added to the figure.
        key: 'workforce',
        label: 'Lower-income renters and in-commuters less affordable rentals',
        units: workforce,
        counts: 'Renter households here and the households of everyone who commutes in, at or below 60% AMI, against rentals here affordable at \u226460% AMI. '
          + 'It counts every in-commuter, not a share who would move, and is a shortfall today, so it is not part of the figure used; the ranking\u2019s need score uses it.',
        inFigure: false,
        unavailable: workforce === null ? 'No renters-and-in-commuters reading for this geography.' : null,
      },
      {
        // Homes lost from today's stock over the same years. The figure used
        // does not count them: it sets demand against the homes standing now,
        // as though none will be demolished, burn or be converted. Shown on
        // its own line and added to the figure used only in withReplacement,
        // so the headline (and the ranking, which reads the same figure) is
        // unchanged until the owner decides otherwise.
        key: 'replacement',
        label: 'Homes lost to age and demolition' + (endYear ? ' by ' + endYear : ''),
        units: replacement,
        counts: 'Existing homes expected to be permanently lost, by age of the building: annual loss rates from 0.02% for homes built since 2010 to 0.6% for homes built before 1940, '
          + 'applied to the ACS year-built count (DP04). Not counted in the figure used, which assumes today\u2019s homes all remain'
          + (input.usedPlaceProjection ? '; scaled to this place by the same share as its projection.' : '.'),
        inFigure: false,
        unavailable: replacement === null ? (input.replacementUnavailable || 'No replacement estimate for this geography.') : null,
      },
    ];
    let why = 'No need figure could be computed for this geography.';
    if (basis === 'resident_growth_plus_incommuters') {
      why = growthName + ' plus homes for a quarter of today\u2019s in-commuter households at or below 120% AMI, if they moved closer.'
        + (growth !== null && incHigh !== null
          ? ' If half moved closer, the figure would be ' + signedHomes(growth + incHigh) + '.'
          : '');
    } else if (basis === 'resident_growth') {
      why = growthName + ' alone, because there is no in-commuter figure for this geography.';
    }
    const hh = num(input.chartHouseholdsDelta);
    const p = input.permits || {};
    const perYear = num(p.perYear);
    const neededPerYear = num(p.neededPerYear);
    const ratio = num(p.ratio);
    const fmt = (v) => (window.HNAUtils && window.HNAUtils.fmtNum
      ? window.HNAUtils.fmtNum(Math.round(v)) : Math.round(v).toLocaleString('en-US'));
    const by = endYear ? ' by ' + endYear : '';
    let permitsText;
    if (perYear === null) {
      permitsText = 'Permit pace: not available. ' + (p.unavailable || 'No permit record for this geography.');
    } else {
      permitsText = 'Permit pace: ' + fmt(perYear) + ' homes a year (Census BPS ' + (p.window || 'recent') + ' average, all prices).';
      if (neededPerYear !== null && ratio !== null) {
        permitsText += ' Reaching the figure used' + by + ' takes about ' + fmt(neededPerYear)
          + ' a year, so the current pace is ' + (ratio > 99 ? 'more than 99' : ratio.toFixed(2)) + '\u00d7 that.';
      }
    }
    const withReplacement = (used !== null && replacement !== null) ? {
      units: used + replacement,
      text: 'Figure used plus homes lost to age' + by + ': ' + signedHomes(used + replacement) + '. '
        + 'The figure used assumes every home standing today will still be standing; this adds the homes that must be replaced to stand still. '
        + 'Homes that stay standing but rise out of reach, and income-restricted homes whose restrictions end, are not yet counted.',
    } : null;
    return {
      endYear,
      used: {
        units: used, basis, why,
        // A town estimate's headline is rounded to tens (Bundle C); say so
        // here, where the working shows the unrounded figure.
        headlineUnits: (input.usedPlaceProjection && used !== null && basis !== 'too_small')
          ? Math.round(used / 10) * 10 : (used === null ? null : Math.round(used)),
      },
      withReplacement,
      rows,
      households: hh === null ? null : {
        delta: hh,
        basis: ['hold', 'trend', 'trend-unavailable', 'forecast-filled'].includes(input.householdsBasis) ? input.householdsBasis : 'stored',
        text: 'Households chart: ' + (hh >= 0 ? '+' : '\u2212') + fmt(Math.abs(hh)) + ' households' + by
          + '. That chart counts households, not homes, from '
          + (input.householdsBasis === 'hold'
            ? 'projected population \u00d7 the base-year headship rate, held as selected'
            : input.householdsBasis === 'trend'
              ? 'projected population \u00d7 a headship rate moved by the ACS trend, as selected'
              : input.householdsBasis === 'trend-unavailable'
                ? 'projected population \u00d7 the base-year headship rate, held because no ACS headship trend is available for this geography'
              : input.householdsBasis === 'forecast-filled'
                ? 'DOLA\u2019s household series, with projected population \u00d7 the base-year headship rate for the '
                  + (num(input.householdsFilledYears) === 1 ? 'year' : (num(input.householdsFilledYears) || 0) + ' years')
                  + ' that series does not value'
                : 'DOLA\u2019s household series'
                  // Say what the chart did, not what the selection is: a
                  // place with no usable population share is drawn at county
                  // level, and the chart's own note says so.
                  + (input.householdsScaled
                    ? ', scaled to this place by its share of county population'
                    : (input.subCounty ? ', at county level because the series could not be scaled to this place' : '')))
          + '. The resident growth figure counts homes: the growth in projected households, at the target vacancy'
          + (input.usedPlaceProjection
            ? ', from this community\u2019s own projection, so it is not expected to match this chart.'
            : ', so it is close to this change divided by one minus the vacancy.'),
      },
      permits: {
        perYear,
        window: p.window || null,
        neededPerYear,
        ratio,
        unavailable: perYear === null ? (p.unavailable || 'No permit record for this geography.') : null,
        text: permitsText,
      },
    };
  }

  /** Paint the reconciliation into #hnaNeedReconciliation. Built with DOM
   *  nodes and textContent only; nothing here is parsed as HTML. */
  function renderNeedReconciliation(rec) {
    const host = document.getElementById('hnaNeedReconciliation');
    if (!host) return;
    host.textContent = '';
    if (!rec) { host.hidden = true; return; }
    const fmt = (v) => window.HNAUtils.fmtNum(Math.round(v));
    const homes = (v) => (v === null ? 'Not available'
      : v < 0 ? fmt(Math.abs(v)) + ' fewer homes than today' : fmt(v) + ' homes');
    const el = (tag, text, cls) => { const n = document.createElement(tag); if (text != null) n.textContent = text; if (cls) n.className = cls; return n; };

    host.appendChild(el('h3', 'How the need figures fit together', 'hna-recon-title'));
    // A list, not a table: the block sits in a narrow column, and a table
    // there crushed the explanations and broke "103 homes" one letter a line
    // on a phone.
    const list = el('ul', null, 'hna-recon-list');
    rec.rows.forEach((r) => {
      const li = el('li', null, 'hna-recon-item');
      li.dataset.reconKey = r.key;
      li.dataset.units = r.units === null ? '' : String(Math.round(r.units));
      if (r.inFigure) li.dataset.inFigure = 'true';
      const line = el('div', null, 'hna-recon-line');
      line.appendChild(el('span', r.label, 'hna-recon-label'));
      line.appendChild(el('span', homes(r.units), 'hna-recon-value'));
      li.appendChild(line);
      if (r.inFigure) li.appendChild(el('span', 'Figure used', 'hna-recon-badge'));
      li.appendChild(el('p', r.unavailable || r.counts, 'hna-recon-counts'));
      list.appendChild(li);
    });
    host.appendChild(list);

    const used = el('p', null, 'hna-recon-used');
    used.dataset.units = rec.used.units === null ? '' : String(Math.round(rec.used.units));
    used.dataset.basis = rec.used.basis || 'unavailable';
    used.appendChild(el('strong', 'Figure used' + (rec.endYear ? ' for ' + rec.endYear : '') + ': ' + homes(rec.used.units) + '. '));
    used.appendChild(document.createTextNode(rec.used.why));
    if (rec.used.headlineUnits != null) {
      used.dataset.headlineUnits = String(rec.used.headlineUnits);
      if (rec.used.headlineUnits !== Math.round(rec.used.units)) {
        used.appendChild(document.createTextNode(' The headline rounds it to ' + homes(rec.used.headlineUnits)
          + ', because a town estimate is not precise to the single home.'));
      }
    }
    host.appendChild(used);

    if (rec.withReplacement) {
      const wr = el('p', rec.withReplacement.text, 'hna-recon-with-replacement');
      wr.dataset.units = String(Math.round(rec.withReplacement.units));
      host.appendChild(wr);
    }

    const pace = el('p', rec.permits.text, 'hna-recon-permits');
    pace.dataset.perYear = rec.permits.perYear === null ? '' : String(Math.round(rec.permits.perYear));
    host.appendChild(pace);

    if (rec.households) {
      const hh = el('p', rec.households.text, 'hna-recon-households');
      hh.dataset.delta = String(Math.round(rec.households.delta));
      host.appendChild(hh);
    }
    host.hidden = false;
  }

  // contextCounty is a FIPS code; name the county the reader should open.
  function _smallPlaceCountyName(selection) {
    const fips = selection && selection.contextCounty ? String(selection.contextCounty) : '';
    if (!fips) return 'the county';
    const cfg = window.__HNA_GEO_CONFIG || {};
    const county = (cfg.counties || []).find((c) => c && (c.geoid === fips || c.fips === fips));
    const name = county ? (county.label || county.name || '') : '';
    return name || 'the county';
  }

  function formatIncrementalUnitsDisplay(incUnits, basis) {
    if (basis === 'too_small') return 'Too small to forecast';
    if (incUnits === null || incUnits === undefined || !Number.isFinite(Number(incUnits))) return '—';
    // || 0 turns a rounded -0 into 0, which fmtNum would print as "-0".
    // A town's share of a county forecast is an estimate: shown to the nearest ten.
    const rounded = (basis === 'place_estimate' ? Math.round(Number(incUnits) / 10) * 10 : Math.round(Number(incUnits))) || 0;
    if (rounded < 0) {
      // Falling households mean fewer homes needed than today, not a counted
      // surplus: no housing stock is subtracted (see _productionNeed).
      return `No growth need: ${window.HNAUtils.fmtNum(Math.abs(rounded))} fewer homes than today (households projected to fall)`;
    }
    return window.HNAUtils.fmtNum(rounded);
  }

  function formatIncrementalUnitsNote(incUnits, endYear, targetVac, projectionMethodNote, basis, growthUnits, incommuterUnits, placeEstimate) {
    if (basis === 'too_small') return String(projectionMethodNote || '').trim();
    if (incUnits === null || incUnits === undefined || !Number.isFinite(Number(incUnits))) {
      return 'Projections loaded, but could not compute housing need (missing households/headship).';
    }
    // A figure this size is not actionable without knowing what it counts.
    // With in-commuters added, the vacancy summary describes the growth part
    // and the last sentence names the part it does not cover.
    // Number(null) is 0, so absence is checked before the number is read.
    const known = (v) => v !== null && v !== undefined && v !== '' && Number.isFinite(Number(v));
    const plus = basis === 'resident_growth_plus_incommuters' && known(growthUnits) && known(incommuterUnits);
    const part = plus ? Number(growthUnits) : Number(incUnits);
    const added = plus
      ? ` Plus ${window.HNAUtils.fmtNum(Math.round(Number(incommuterUnits)))} homes for a quarter of today\u2019s in-commuter households at or below 120% AMI, if they moved closer: `
        + (Number(incUnits) < 0 ? `${window.HNAUtils.fmtNum(Math.abs(Math.round(Number(incUnits))))} fewer than today` : window.HNAUtils.fmtNum(Math.round(Number(incUnits)))) + ' in all.'
      : '';
    const display = formatIncrementalUnitsDisplay(part, placeEstimate && !plus ? 'place_estimate' : null);
    const vacancy = window.HNAUtils.fmtPct(targetVac * 100);
    // The rise in homes needed from the base year; no stock is subtracted
    // (see _productionNeed).
    const what = part < 0
      ? `: projected households fall, so this many fewer homes are needed than today at a ${vacancy} target vacancy.`
      : `: the rise in homes needed from today as projected households grow, at a ${vacancy} target vacancy.`;
    if (part < 0) {
      return `Vacancy-based summary: ${display} by ${endYear}${what}${added}${projectionMethodNote} This is separate from the income-targeted affordable rental deficit above.`;
    }
    return `Vacancy-based summary: ${display} net new total units by ${endYear}${what}${added}${projectionMethodNote} This is separate from the income-targeted affordable rental deficit above.`;
  }


  let _reconSeq = 0;
  // The on-page label of a headship option, read from the control the page
  // ships so a chart note names the option the way the user sees it. The
  // option's own name is the fallback where a page renders no label text.
  function _headshipOptionLabel(value){
    const fallback = { forecast: 'Forecast', hold: 'Hold', trend: 'Trend' };
    try {
      const input = document.querySelector(`input[name="assumpHeadship"][value="${value}"], input[name="headship"][value="${value}"]`);
      const label = input ? input.closest('label') : null;
      const span = label ? label.querySelector('span') : null;
      const text = String((span || label) ? (span || label).textContent : '').replace(/\s+/g, ' ').trim();
      if (text) return text;
    } catch (_) { /* fall through to the option's name */ }
    return fallback[value] || String(value);
  }

  // Trend is offered only where an ACS headship trend exists for the selected
  // geography. Elsewhere the option is disabled, with the reason on its label,
  // so a user is not handed a held-rate result under a name that promises a
  // trend; if it is already checked the calculation holds the rate and every
  // figure says why.
  function _setTrendOptionAvailability(available){
    try {
      document.querySelectorAll('input[name="assumpHeadship"][value="trend"], input[name="headship"][value="trend"]').forEach((input, k) => {
        input.disabled = !available;
        input.setAttribute('aria-disabled', available ? 'false' : 'true');
        const label = input.closest('label');
        if (label) {
          if (available) {
            label.removeAttribute('title');
            delete label.dataset.unavailable;
          } else {
            label.title = 'No ACS headship trend is available for this geography; the base-year rate is held.';
            label.dataset.unavailable = 'true';
          }
        }
        // The reason also stands as visible text under the assumptions row,
        // tied to the control by aria-describedby: a disabled radio takes no
        // focus and a phone has no hover, so a title alone reaches neither.
        const group = input.closest('.headship-buttons') || (label && label.parentElement) || null;
        if (!group) return;
        const noteId = 'headshipTrendNote' + (k ? String(k + 1) : '');
        const cell = group.closest('.span-4');
        const host = (cell && cell.parentElement) || group; // after the assumptions row, full width
        let note = document.getElementById(noteId);
        const ids = (group.getAttribute('aria-describedby') || '').split(/\s+/).filter((id) => id && id !== noteId);
        if (available) {
          if (note) note.remove();
          if (ids.length) group.setAttribute('aria-describedby', ids.join(' ')); else group.removeAttribute('aria-describedby');
          return;
        }
        if (!note) {
          note = document.createElement('p');
          note.id = noteId;
          note.className = 'headship-unavailable-note';
          host.insertAdjacentElement('afterend', note);
        }
        note.textContent = _headshipOptionLabel('trend') + ' is not offered for this geography: no ACS headship trend is on file, so the base-year rate would be held.';
        group.setAttribute('aria-describedby', ids.concat(noteId).join(' '));
      });
    } catch (_) { /* a page without the control */ }
  }

  async function applyAssumptions(proj, selection, opts){
    // The need reconciliation awaits data (the digest, the 64 county
    // projections); a later call for another geography may finish first.
    // Taken at entry so every call, early returns included, invalidates
    // pending work.
    const reconSeq = ++_reconSeq;
    if (!proj) return;
    if (_isMultiJurisdictionSelection(selection)) {
      var unavailable = 'Not available for combined areas — view members individually.';
      if (window.HNAState.els.statBaseUnits) window.HNAState.els.statBaseUnits.textContent = 'Not available';
      if (window.HNAState.els.statBaseUnitsSrc) window.HNAState.els.statBaseUnitsSrc.textContent = unavailable;
      if (window.HNAState.els.statUnitsNeed) window.HNAState.els.statUnitsNeed.textContent = 'Not available';
      if (window.HNAState.els.statUnitsNeedBasis) { window.HNAState.els.statUnitsNeedBasis.textContent = 'Not available'; window.HNAState.els.statUnitsNeedBasis.dataset.basis = 'unavailable'; }
      if (window.HNAState.els.statNetMig) window.HNAState.els.statNetMig.textContent = 'Not available';
      if (window.HNARenderers.renderProjectionCalculationTrace) {
        window.HNARenderers.renderProjectionCalculationTrace({ available: false, message: unavailable });
      }
      window.HNAState.state.needReconciliation = null;
      renderNeedReconciliation(null);
      return;
    }

    const countyFips5 = proj?.countyFips || selection?.contextCounty || (selection?.geoType==='county' ? selection?.geoid : null);

    const years = proj?.years || [];
    const popCounty = (proj?.population_dola || []).map(window.HNAUtils.safeNum);
    const popCountyTrend = (proj?.population_trend || []).map(window.HNAUtils.safeNum);
    const baseYear = proj?.baseYear;
    const baseCountyPop = window.HNAUtils.safeNum(proj?.base?.population);

    const { horizon, targetVac, headshipMode } = window.HNARenderers.getAssumptions();

    // Determine selected-geo population series
    let popSel = popCounty;
    let popSelTrend = popCountyTrend;
    let baseUnits = window.HNAUtils.safeNum(proj?.base?.housing_units);
    let baseHouseholds = window.HNAUtils.safeNum(proj?.base?.households);
    let basePop = baseCountyPop;

    let headship0 = (baseHouseholds && basePop) ? (baseHouseholds/basePop) : null;
    let headshipSlope = null; // annual delta used under Trend; null = no ACS headship trend for this geography

    // If selection is a place/CDP, scale projections from containing county.
    // State-level: projections are loaded directly for '08', no scaling needed.
    if (selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection)){
      const placePopNow = window.HNAUtils.safeNum(selection.profile?.DP05_0001E);
      const placeHhNow = window.HNAUtils.safeNum(selection.profile?.DP02_0001E);
      const placeUnitsNow = window.HNAUtils.safeNum(selection.profile?.DP04_0001E);

      if (baseCountyPop && placePopNow){
        // Prefer ETL-derived inputs (transparent and repeatable). Fall back to simple share if missing.
        const d = window.HNAState.state.derived?.geos?.[selection.geoid]?.derived || null;
        const dAcs = window.HNAState.state.derived?.geos?.[selection.geoid]?.acs5 || null;

        const share0Raw = (d && typeof d.share0 === 'number') ? d.share0 : (placePopNow / baseCountyPop);
        const share0 = Math.min(0.98, Math.max(0.02, share0Raw));

        // relative_pop_cagr is an annual *rate*. Convert to log-diff so we can exponentiate over time.
        const relRate = (d && typeof d.relative_pop_cagr === 'number') ? d.relative_pop_cagr : 0;
        const diffLog = (relRate && Number.isFinite(relRate)) ? Math.log(1 + relRate) : 0;

        // Headship (households/pop) base + slope (optional) from ETL
        if (d && typeof d.headship_base === 'number' && Number.isFinite(d.headship_base)){
          headship0 = d.headship_base;
        } else {
          headship0 = (placeHhNow && placePopNow) ? (placeHhNow/placePopNow) : headship0;
        }
        headshipSlope = (d && typeof d.headship_slope_per_year === 'number' && Number.isFinite(d.headship_slope_per_year))
          ? d.headship_slope_per_year
          : null;

        popSel = popCounty.map((p,i)=>{
          if (p===null) return null;
          const shareT = Math.min(0.98, Math.max(0.02, share0 * Math.exp(diffLog * i)));
          const v = p * shareT;
          return Math.min(v, p); // never exceed county
        });
        popSelTrend = popCountyTrend.map((p,i)=>{
          if (p===null) return null;
          const shareT = Math.min(0.98, Math.max(0.02, share0 * Math.exp(diffLog * i)));
          const v = p * shareT;
          return Math.min(v, p);
        });

        baseUnits = placeUnitsNow;
        baseHouseholds = placeHhNow;
        basePop = placePopNow;
        // headship0 was already set from derived data (lines above) — do not overwrite
        // with the simple ACS ratio here; that would discard the ETL-computed headship_base.
      }
    } else {
      // County headship slope (optional)
      try{
        const geoId = selection?.geoid || countyFips5;
        const d = geoId ? window.HNAState.state.derived?.geos?.[geoId]?.derived : null;
        if (d && typeof d.headship_slope_per_year === 'number' && Number.isFinite(d.headship_slope_per_year)){
          headshipSlope = d.headship_slope_per_year;
        } else {
          headshipSlope = null;
        }
      }catch(_){ headshipSlope = null; }
    }
    // A missing slope is unavailable, never 0: the Trend option is disabled
    // for this geography and, if already checked, the rate is held and the
    // trace, the charts and the reconciliation say so.
    const trendUnavailable = headshipSlope === null;
    _setTrendOptionAvailability(!trendUnavailable);

    // Compute need at horizon
    const idx = years.findIndex(y => y === baseYear + horizon);
    const i = (idx>=0) ? idx : (years.length ? years.length-1 : -1);

    function headshipAt(step){
      if (headship0 === null) return null;
      if (headshipMode === 'trend' && headshipSlope !== null){
        const hs = headship0 + headshipSlope * step;
        return Math.max(0.05, Math.min(0.95, hs));
      }
      return headship0;
    }

    let placeProjectionRec = null;
    if (selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection) && selection.geoid){
      try {
        const placeDoc = await loadPlaceProjectionsDoc();
        placeProjectionRec = placeDoc?.places?.[selection.geoid] || null;
      } catch (_) {
        placeProjectionRec = null;
      }
    }

    // Counties and the state carry the household series their stored need
    // figure was computed from (housing_need.households_dola), labelled per
    // year by housing_need.household_method. Where that series is the SDO
    // county household forecast, recomputing population x the base-year
    // headship rate here understated growth (La Plata: 2,149 beside the
    // note's 4,982; #2260). Under the page's default "Forecast" headship
    // option the calculator therefore reads the stored series; "Hold" keeps
    // the base-year rate and "Trend" moves it by the ACS trend, both as
    // population x rate, so each control does what its name says. A missing
    // or non-positive stored value falls back to the population x headship
    // arithmetic, never to 0.
    const isPlaceSelection = !!(selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection));
    // A place or CDP whose stored place projection carries the selected
    // horizon takes its headline from that projection below, so the control
    // does not move it. One without (Carbonate and nine CDPs in the committed
    // places.json) is calculated here like a county, so the control must move
    // it too: under Forecast it reads the county's stored household series
    // scaled by the place's share of county population, the series the
    // households chart draws (_placeScaledHouseholds), so the headline and
    // the chart agree instead of the headline quietly showing Hold's
    // population x base-rate under the Forecast option.
    const placeProjectionApplies = !!(placeProjectionRec && Array.isArray(placeProjectionRec.years) && Array.isArray(placeProjectionRec.incremental_units_needed)
      && placeProjectionRec.years.indexOf(baseYear + horizon) >= 0
      && window.HNAUtils.safeNum(placeProjectionRec.incremental_units_needed[placeProjectionRec.years.indexOf(baseYear + horizon)]) !== null);
    const followsControl = !isPlaceSelection || !placeProjectionApplies;
    let forecastSeries = null;        // the stored household series as read for this geography
    let forecastSeriesScaled = false; // true when it is the county series scaled to the place
    if (followsControl && Array.isArray(proj?.housing_need?.households_dola)) {
      const countySeries = proj.housing_need.households_dola;
      if (!isPlaceSelection) {
        forecastSeries = countySeries;
      } else {
        const R = window.HNARenderers;
        const scaled = (R && typeof R._placeScaledHouseholds === 'function') ? R._placeScaledHouseholds(countySeries, popSel, proj.population_dola) : null;
        // scaled === false means the series is still county-level, which is
        // not this place's households: the calculator then keeps population
        // x rate and the trace says why.
        if (scaled && scaled.scaled === true && Array.isArray(scaled.series)) {
          forecastSeries = scaled.series;
          forecastSeriesScaled = true;
        }
      }
    }
    let storedHouseholds = null;
    let storedHouseholdMethod = null;
    if (i >= 0 && headshipMode === 'forecast' && forecastSeries) {
      const storedAt = window.HNAUtils.safeNum(forecastSeries[i]);
      if (storedAt !== null && storedAt > 0) {
        storedHouseholds = storedAt;
        const methodSeries = proj?.housing_need?.household_method;
        storedHouseholdMethod = (Array.isArray(methodSeries) && typeof methodSeries[i] === 'string') ? methodSeries[i] : null;
      }
    }
    const popH = (i>=0) ? popSel[i] : null;
    const hsH = storedHouseholds !== null
      ? ((popH !== null && popH > 0) ? (storedHouseholds / popH) : null)
      : ((i>=0) ? headshipAt(i) : null);
    const hhH = storedHouseholds !== null ? storedHouseholds : ((popH!==null && hsH!==null) ? (popH * hsH) : null);
    const needUnits = (hhH!==null) ? (hhH / (1.0 - targetVac)) : null;
    // The same households at the base year, read the same way (the stored
    // series when the horizon read it, else population x the base-year rate),
    // so resident growth is the rise in homes needed and no stock count enters
    // it (see _productionNeed).
    const b0 = years.indexOf(baseYear) >= 0 ? years.indexOf(baseYear) : 0;
    const stored0 = (storedHouseholds !== null && forecastSeries) ? window.HNAUtils.safeNum(forecastSeries[b0]) : null;
    const pop0 = (popSel && popSel.length) ? window.HNAUtils.safeNum(popSel[b0]) : null;
    const hs0 = headshipAt(b0);
    const hh0 = (stored0 !== null && stored0 > 0) ? stored0
      : ((pop0 !== null && pop0 > 0 && hs0 !== null) ? pop0 * hs0 : null);
    const baseNeedUnits = (hh0 !== null) ? (hh0 / (1.0 - targetVac)) : null;
    // The household charts and the reconciliation's households line quote the
    // series the calculator reads, so the headship option moves every
    // household figure on the page together. Under Forecast that is the
    // stored series, and those consumers keep reading it (scaled to a place by
    // its population share, as before). Under Hold and Trend it is projected
    // population × the selected rate, for the county and statewide selections
    // whose calculator reads the control; a place's headline comes from its own
    // stored projection, so its charts keep the county-scaled series under
    // every option. A year with no population or rate stays null, never 0.
    // Under Forecast, a year whose stored value is missing or non-positive is
    // the calculator's fallback year (population × the base-year rate, as the
    // horizon arithmetic above does), so the charts and the reconciliation get
    // the same filled series rather than a gap beside a headline that has a
    // value; a complete stored series is handed over untouched, as before.
    let householdSeriesForMode = null;
    if (followsControl && Array.isArray(popSel)) {
      const rateSeries = popSel.map((p, step) => {
        const pop = window.HNAUtils.safeNum(p);
        const rate = headshipAt(step);
        return (pop !== null && pop > 0 && rate !== null) ? pop * rate : null;
      });
      const storedSeries = forecastSeries;
      if (headshipMode === 'forecast' && storedSeries) {
        let filledYears = 0;
        const series = popSel.map((_, step) => {
          const stored = window.HNAUtils.safeNum(storedSeries[step]);
          if (stored !== null && stored > 0) return stored;
          if (rateSeries[step] !== null) filledYears += 1;
          return rateSeries[step];
        });
        if (filledYears > 0) {
          householdSeriesForMode = {
            mode: 'forecast-filled',
            scope: 'forecast-filled',
            filledYears,
            series,
            label: 'Households (DOLA forecast, gaps filled)',
            note: 'The stored SDO household series has no value for ' + filledYears + ' of ' + popSel.length
              + (filledYears === 1 ? ' years; that year shows' : ' years; those years show')
              + ' projected population \u00d7 the base-year headship rate, the value the calculator above uses for it.',
          };
        }
      } else if (headshipMode !== 'forecast') {
        const held = headshipMode !== 'trend';
        const optionValue = held ? 'hold' : 'trend';
        const trendMissing = !held && trendUnavailable;
        householdSeriesForMode = {
          mode: held ? 'hold' : (trendMissing ? 'trend-unavailable' : 'trend'),
          scope: 'selected-headship',
          series: rateSeries,
          // Short enough for the legend at phone width; the note below the
          // chart carries the arithmetic.
          label: held
            ? 'Households (held headship)'
            : (trendMissing ? 'Households (rate held; no trend data)' : 'Households (trended headship)'),
          note: 'Shown under the ' + _headshipOptionLabel(optionValue) + ' headship option: '
            + (trendMissing
              ? 'no ACS headship trend is available for this geography, so projected population \u00d7 the base-year headship rate, held constant, is shown'
              : 'projected population \u00d7 ' + (held ? 'the base-year headship rate, held constant' : 'a headship rate moved by the ACS trend'))
            + ', the series the calculator above uses.'
            + (forecastSeries
              ? ' Choose ' + _headshipOptionLabel('forecast') + ' to see the stored SDO household series'
                + (forecastSeriesScaled ? ', scaled to this place by its share of county population.' : '.')
              : ''),
        };
      }
    }
    // Resident growth plus today's in-commuters who would move closer; see
    // _productionNeed. Colorado reads '08': only the in-commuters who live in
    // another state.
    const _workforceGapUnits = await _loadWorkforceGapUnits(
      (selection && selection.geoid) || countyFips5 || null);
    const _incommuter = await _loadIncommuterNeed(!selection ? (countyFips5 || null)
      : selection.geoType === 'state' ? '08' : (selection.geoid || countyFips5));
    const _need = _productionNeed({
      needUnits,
      baseNeedUnits,
      incommuterUnits: _incommuter.low,
    });
    let incUnits = _need ? _need.units : null;
    let incUnitsBasis = _need ? _need.basis : null;
    let growthUnits = _need ? _need.growthUnits : null;
    let projectionMethodNote = '';
    let usedPlaceProjection = false;
    if (placeProjectionRec && Array.isArray(placeProjectionRec.years) && Array.isArray(placeProjectionRec.incremental_units_needed)){
      const placeIdx = placeProjectionRec.years.indexOf(baseYear + horizon);
      const placeInc = placeIdx >= 0 ? window.HNAUtils.safeNum(placeProjectionRec.incremental_units_needed[placeIdx]) : null;
      if (placeInc !== null && placeProjectionRec.too_small === true){
        // Integrity review, 4 Nov 2026: below 250 households a county forecast
        // split by share is noise, so no town figure is shown; the county's is.
        incUnits = null;
        incUnitsBasis = 'too_small';
        growthUnits = null;
        usedPlaceProjection = true;
        const _hh = window.HNAUtils.safeNum((placeProjectionRec.household_inputs || {}).place_households);
        projectionMethodNote = ' Too small for a reliable town forecast'
          + (_hh !== null ? ` (${window.HNAUtils.fmtNum(Math.round(_hh))} households; the cut-off is 250)` : '')
          + `. See ${_smallPlaceCountyName(selection)} for the county forecast.`;
      } else if (placeInc !== null){
        // The place series is a better RESIDENT-GROWTH reading than the
        // county-scaled one, so it replaces that part — but it is still the
        // resident part, and taking it raw here would drop the in-commuters
        // the county path had just added. A place that exports its workforce
        // must not read as needing nothing simply because a place-level
        // projection exists for it.
        const _placeNeed = _productionNeed({
          needUnits: placeInc,
          baseNeedUnits: 0,
          incommuterUnits: _incommuter.low,
        });
        incUnits = _placeNeed ? _placeNeed.units : placeInc;
        incUnitsBasis = _placeNeed ? _placeNeed.basis : null;
        growthUnits = _placeNeed ? _placeNeed.growthUnits : placeInc;
        usedPlaceProjection = true;
        const sh = placeProjectionRec.shares || {};
        if (sh.permit == null) {
          projectionMethodNote = (sh.basis === 'growth_built_out' && sh.growth_2010_2024 != null)
            ? ` Place-level projection uses its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%) alone: since 2020 it has added almost none of the county's households; Census BPS permit data unavailable for this place.`
            : (sh.basis === 'household_growth_recent' && sh.growth_2010_2024 != null && sh.household != null && sh.recent != null)
            ? ` Place-level projection uses four fifths half its ACS household share (${(sh.household * 100).toFixed(1)}%) and half its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%), and one fifth the middle of its recent shares of county change (${(sh.recent * 100).toFixed(1)}%); Census BPS permit data unavailable for this place.`
            : (sh.basis === 'household_growth_blend' && sh.growth_2010_2024 != null && sh.household != null)
            ? ` Place-level projection uses half its ACS household share (${(sh.household * 100).toFixed(1)}%) and half its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%); Census BPS permit data unavailable for this place.`
            : ` Place-level projection uses ACS household share only (${((sh.household || 0) * 100).toFixed(1)}%); Census BPS permit data unavailable for this place.`;
        } else {
          // Household share only since 24 Dec 2026 (paul, Fruita, "Household share + what-if"): the permit share is
          // shown, not used. The note follows the stored shares, so a record that still carries the old 50/50 blend says so.
          // The split is read from the record's basis (Codex on HA #3517): a county scale-down changes the stored
          // number, so matching it against the shares mislabels towns in counties whose towns pass 100%.
          const hhOnly = sh.basis ? sh.basis === 'household'
            : (sh.blended != null && sh.household != null && Math.abs(sh.blended - sh.household) < 1e-6);
          // paul 28 Dec 2026 ("Build with 190", then "go"): half household share, half the town's 2010-2024 share of
          // county household growth, where the record carries one.
          const growthBlend = sh.basis === 'household_growth_blend' && sh.growth_2010_2024 != null && sh.household != null;
          // paul 29 Dec 2026 (card "Both fixes"): four fifths that split, one fifth the middle of the town's recent
          // shares; a built-out town takes its 2010-2024 growth share alone.
          const recentBlend = sh.basis === 'household_growth_recent' && sh.growth_2010_2024 != null && sh.household != null && sh.recent != null;
          const builtOut = sh.basis === 'growth_built_out' && sh.growth_2010_2024 != null;
          const range = window.HNAUtils.placeShareRange ? window.HNAUtils.placeShareRange(growthUnits, sh) : null;
          const fmtN = (v) => window.HNAUtils.fmtNum(Math.round(v));
          if (recentBlend) {
            projectionMethodNote = ` Place-level projection uses four fifths of a split, half its ACS household share (${(sh.household * 100).toFixed(1)}%) and half its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%, Census 2010 and State Demography Office 2024), and one fifth the middle of its recent shares of county change (${(sh.recent * 100).toFixed(1)}%: State Demography Office households 2020\u20132025, Census BPS permits in full-report years, Census LODES workers living there). Its share of county permits, ${(sh.permit * 100).toFixed(1)}% from Census BPS ${sh.permit_window || '2020-2024'}, is shown for comparison.`;
          } else if (builtOut) {
            projectionMethodNote = ` Place-level projection uses its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%, Census 2010 and State Demography Office 2024) alone: since 2020 it has added almost none of the county's households or permits, so its household share (${((sh.household || 0) * 100).toFixed(1)}%) would give it growth it is not getting. Its share of county permits, ${(sh.permit * 100).toFixed(1)}% from Census BPS ${sh.permit_window || '2020-2024'}, is shown for comparison and not used.`;
          }
          if ((recentBlend || builtOut) && range && range.householdOnly != null) {
            const half = range.blended / sh.blended * (0.5 * sh.household + 0.5 * sh.growth_2010_2024) * (sh.scale != null ? sh.scale : 1);
            projectionMethodNote += ` Resident growth: about ${fmtN(range.blended)} homes with this share, ${fmtN(range.householdOnly)} on household share alone${range.permitOnly != null ? `, ${fmtN(range.permitOnly)} on permit share alone` : ''}, ${fmtN(half)} on the half-and-half split used until 29 Dec 2026.`;
          }
          if (recentBlend || builtOut) {
            // the note above already names the split and its comparisons
          } else if (growthBlend) {
            projectionMethodNote = ` Place-level projection uses half its ACS household share (${(sh.household * 100).toFixed(1)}%) and half its share of county household growth 2010\u20132024 (${(sh.growth_2010_2024 * 100).toFixed(1)}%, Census 2010 and State Demography Office 2024). Its share of county permits, ${(sh.permit * 100).toFixed(1)}% from Census BPS ${sh.permit_window || '2020-2024'}, is shown for comparison and not used.`;
            if (range && range.householdOnly != null) {
              projectionMethodNote += ` Resident growth: about ${fmtN(range.blended)} homes with the split, ${fmtN(range.householdOnly)} on household share alone${range.permitOnly != null ? `, ${fmtN(range.permitOnly)} on permit share alone` : ''}.`;
            }
          } else if (hhOnly) {
            projectionMethodNote = ` Place-level projection uses ACS household share (${((sh.household || 0) * 100).toFixed(1)}%). Its share of county permits, ${(sh.permit * 100).toFixed(1)}% from Census BPS ${sh.permit_window || '2020-2024'}, is shown for comparison and not used.`;
            if (range && range.permitOnly != null) {
              projectionMethodNote += ` Resident growth: about ${fmtN(range.blended)} homes on household share, ${fmtN(range.permitOnly)} on permit share alone.`;
            }
          } else {
            projectionMethodNote = ` Place-level projection uses a 50/50 blend of ACS household share (${((sh.household || 0) * 100).toFixed(1)}%) and permit share ${(sh.permit * 100).toFixed(1)}% from Census BPS ${sh.permit_window || '2020-2024'}.`;
            if (range && range.householdOnly != null && range.permitOnly != null) {
              projectionMethodNote += ` Resident growth: about ${fmtN(range.blended)} homes with the blend, ${fmtN(range.householdOnly)} on household share alone, ${fmtN(range.permitOnly)} on permit share alone.`;
            }
          }
        }
        if (sh.scale != null && sh.scale < 0.99995) {
          projectionMethodNote += ` The share is then scaled by ${sh.scale.toFixed(4)} so the county's towns together do not pass 100% of county growth.`;
        }
      }
    } else if (selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection)) {
      projectionMethodNote = ' Need is scaled from the containing county DOLA projection.';
    }
    const projectionScopeBadge = document.getElementById('projectionScopeBadge');
    if (projectionScopeBadge) {
      if (selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection)) {
        const countyName = selection.contextCounty || countyFips5;
        const scope = usedPlaceProjection ? 'scaled' : 'county';
        projectionScopeBadge.innerHTML = (usedPlaceProjection
          ? 'Place-level projection inputs: '
          : 'Projection source: ') +
          (window.DataScope && window.DataScope.scopeBadge
            ? window.DataScope.scopeBadge(scope, { countyName: countyName, inline: true })
            : '') +
          (usedPlaceProjection
            ? ' DOLA county forecast scaled by this place’s ACS household share.'
            : ' DOLA county forecast scaled to selected place/CDP.');
        projectionScopeBadge.hidden = false;
      } else {
        projectionScopeBadge.textContent = '';
        projectionScopeBadge.hidden = true;
      }
    }

    // Net migration scaled for places/CDPs (share of county base).
    // State-level projections are loaded directly for '08' — no scaling needed.
    let net20 = window.HNAUtils.safeNum(proj?.net_migration_20y);
    if (selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection) && baseCountyPop && basePop){
      const d = window.HNAState.state.derived?.geos?.[selection.geoid]?.derived || null;
      const placeShare = placeProjectionRec?.shares?.blended;
      const share0 = placeShare != null
        ? Math.min(1.0, Math.max(0, placeShare))
        : Math.min(0.98, Math.max(0.02, (d && typeof d.share0 === 'number') ? d.share0 : (basePop / baseCountyPop)));
      net20 = (net20!==null) ? (net20 * share0) : null;
    }

    const endYear = (i>=0 && years[i]) ? years[i] : (years.length ? years[years.length-1] : '');

    // Update cards. Guarded per element, the same way this file's own
    // projections error path already guards them: these four live in the
    // housing-need summary, and a page assembled from a subset of this one may
    // not carry that section. Unguarded they threw "Cannot set properties of
    // null", which aborted applyAssumptions and took the whole projections
    // render with it -- the failure surfaced two frames up as an opaque
    // "[HNA] renderProjections failed" with no clue which element was missing.
    //
    // Guarded individually rather than with one early return, so the rest of
    // applyAssumptions (the calculation trace, the chart) still runs.
    const els = window.HNAState.els;
    if (els.statBaseUnits) els.statBaseUnits.textContent = baseUnits !== null ? window.HNAUtils.fmtNum(baseUnits) : '—';
    if (els.statBaseUnitsSrc) els.statBaseUnitsSrc.textContent = baseYear ? 'Current total housing units (DP04)' : 'Current housing stock';
    if (els.statTargetVac) els.statTargetVac.textContent = window.HNAUtils.fmtPct(targetVac * 100);
    const incUnitsDisplay = formatIncrementalUnitsDisplay(incUnits,
      incUnitsBasis === 'too_small' ? 'too_small' : (usedPlaceProjection ? 'place_estimate' : null));
    if (els.statUnitsNeed) els.statUnitsNeed.textContent = incUnitsDisplay;
    // Name what the figure counts. The subtitle used to read "DOLA forecast"
    // whatever produced it; the figure also counts today's in-commuters,
    // which no DOLA projection does.
    if (els.statUnitsNeedBasis) {
      els.statUnitsNeedBasis.textContent = unitsNeedBasisLabel(incUnitsBasis, usedPlaceProjection);
      els.statUnitsNeedBasis.dataset.basis = incUnitsBasis || 'unavailable';
    }
    if (window.HNARenderers.renderProjectionCalculationTrace) {
      if (usedPlaceProjection) {
        const placeShares = placeProjectionRec.shares || {};
        window.HNARenderers.renderProjectionCalculationTrace({
          available: incUnits !== null,
          message: incUnitsBasis === 'too_small' ? projectionMethodNote.trim() : undefined,
          mode: 'place',
          endYear,
          incrementalUnits: incUnits,
          growthUnits,
          incommuterUnits: _need ? _need.incommuterUnits : null,
          householdShare: placeShares.household,
          permitShare: placeShares.permit,
          blendedShare: placeShares.blended,
          growthShare: placeShares.growth_2010_2024 != null ? placeShares.growth_2010_2024 : null,
          shareBasis: placeShares.basis || null,
          shareScale: placeShares.scale != null ? placeShares.scale : null,
          recentShare: placeShares.recent != null ? placeShares.recent : null,
          permitWindow: placeShares.permit_window || '2020-2024',
          crossCounty: placeProjectionRec.cross_county === true,
        });
      } else {
        // Name the series the households came from, read from the file's own
        // label, so the trace cannot outlive the method that produced the number.
        const geoWord = selection && selection.geoType === 'state' ? 'statewide' : 'county';
        const storedIsForecast = storedHouseholds !== null && storedHouseholdMethod === 'sdo_household_forecast';
        // A 'mixed' statewide year sums forecast counties with headship-fallback
        // counties, so its households also come from household-county.csv.
        const storedCarriesForecast = storedIsForecast || (storedHouseholds !== null && storedHouseholdMethod === 'mixed');
        // An uncovered place reads the county series scaled by its share of
        // county population, so the trace names the scaling with the series.
        const scaledWords = forecastSeriesScaled ? ', scaled to this place by its share of county population' : '';
        const headshipModeLabel = headshipMode === 'trend'
          ? (trendUnavailable
            ? 'Trend headship option selected, but no ACS headship trend is available for this geography, so the base-year rate is held; the stored household series is not used in this mode.'
            : 'Trend headship assumption used by the calculation; the stored household series is not used in this mode.')
          : headshipMode !== 'forecast'
            ? 'Constant base-year headship rate held, as selected; the stored household series is not used in this mode.'
            : storedHouseholds === null
              ? (isPlaceSelection && !forecastSeries
                ? 'Constant base-year headship rate used by the calculation; the county household series could not be scaled to this place.'
                : 'Constant base-year headship rate used by the calculation; the stored household series has no value for this year.')
              : storedIsForecast
              ? `Implied by the SDO ${geoWord} household forecast${scaledWords}: stored households ÷ projected population.`
              : storedHouseholdMethod === 'mixed'
                ? `Implied by the stored ${geoWord} household series${scaledWords}: the SDO household forecast where published, a constant headship rate elsewhere.`
                : `Constant base-year headship rate, as carried by the stored ${geoWord} household series${scaledWords}.`;
        window.HNARenderers.renderProjectionCalculationTrace({
          available: incUnits !== null,
          mode: 'direct',
          endYear,
          provenance: selection && selection.geoType !== 'county' && selection.geoType !== 'state'
            ? 'Containing-county DOLA/SDO forecast scaled to the selected place/CDP'
            : (selection && selection.geoType === 'state'
              ? 'Direct statewide DOLA/SDO projection'
              : (storedIsForecast
                ? 'Direct county SDO household forecast on the DOLA/SDO components-of-change population projection'
                : 'Direct county DOLA/SDO components-of-change projection')),
          provenanceNote: selection && selection.geoType !== 'county' && selection.geoType !== 'state'
            ? 'Fallback path uses current population share and recent relative growth; covered places use the stored place-projection path shown separately.'
            : (storedCarriesForecast
              ? (geoWord === 'statewide'
                ? 'Statewide sources: SDO household-county.csv (households, where published) and components-change-county.csv (population), summed over the 64 counties.'
                : 'County sources: SDO household-county.csv (households) and components-change-county.csv (population).')
              : 'County source: SDO components-change-county.csv.'),
          projectedPopulation: popH,
          headshipRate: hsH,
          headshipModeLabel,
          householdsNote: storedHouseholds !== null
            ? `Read from the stored ${geoWord} household series for ${endYear} (housing_need.households_dola), the series the stored DOLA need figure is computed from`
              + (forecastSeriesScaled ? ', scaled to this place by its share of county population because no stored place projection covers this geography and horizon.' : '.')
            : 'Projected population × headship rate.',
          headshipMode,
          projectedHouseholds: hhH,
          targetVacancy: targetVac,
          totalUnitsRequired: needUnits,
          baseHouseholds: hh0,
          baseUnitsRequired: baseNeedUnits,
          growthUnits,
          incommuterUnits: _need ? _need.incommuterUnits : null,
          incrementalUnits: incUnits,
        });
      }
    }
    if (window.HNARenderers.updateDecisionStrip) {
      window.HNARenderers.updateDecisionStrip({
        production: {
          value: incUnitsDisplay,
          read: productionRead(incUnits, growthUnits, incUnitsBasis),
          href: '#statUnitsNeed',
        },
      });
    }
    if (window.HNAState.els.statNetMig) window.HNAState.els.statNetMig.textContent = net20 !== null ? window.HNAUtils.fmtNum(Math.round(net20)) : '—';

    let countyDolaReconciliationNote = '';
    if (selection && selection.geoType !== 'place' && selection.geoType !== 'cdp' && !_isMultiJurisdictionSelection(selection)) {
      const dolaSeries = proj?.housing_need?.incremental_units_needed_dola;
      if (Array.isArray(dolaSeries) && dolaSeries.length) {
        const dolaIdx = idx >= 0 ? idx : dolaSeries.length - 1;
        const dolaInc = window.HNAUtils.safeNum(dolaSeries[dolaIdx]);
        if (dolaInc !== null) {
          // Name the series the stored figure comes from, read from the file's
          // own per-year label (housing_need.household_method) so the sentence
          // cannot outlive the method that produced the number (#2260).
          const methodSeries = proj?.housing_need?.household_method;
          const methodAt = Array.isArray(methodSeries) ? methodSeries[dolaIdx] : null;
          // DOLA publishes households, not homes. The conversion to homes at
          // the target vacancy is this site's (scripts/hna/build_hna_data.py),
          // so the sentence credits DOLA with the input and this site with
          // the number. A state reviewer reading "DOLA projects N units" would
          // find their name on a figure they never produced.
          const basis = methodAt === 'sdo_household_forecast'
            ? "the State Demography Office's county household forecast"
            : methodAt === 'constant_headship'
              ? "DOLA's components-of-change population forecast at a constant base-year headship rate"
              : methodAt === 'mixed'
                ? "DOLA's household forecast where published and a constant headship rate elsewhere"
                : "DOLA's published county series";
          const dolaAmount = Math.round(dolaInc) < 0
            ? `${window.HNAUtils.fmtNum(Math.abs(Math.round(dolaInc)))} fewer homes needed`
            : `${window.HNAUtils.fmtNum(Math.round(dolaInc))} additional homes`;
          countyDolaReconciliationNote = ` Built on ${basis}, this site estimates about ${dolaAmount} by ${endYear}; the conversion to homes is this site's, not a figure DOLA publishes. The figure above uses your selected horizon and target vacancy and may differ.`;
        }
      }
    }
    if (window.HNAState.els.needNote) window.HNAState.els.needNote.textContent = formatIncrementalUnitsNote(
      incUnits, endYear,
      // The place ledger was built at its county file's target vacancy, not the
      // vacancy assumption chosen on this page.
      usedPlaceProjection && window.HNAUtils.safeNum(proj?.housing_need?.target_vacancy) !== null
        ? window.HNAUtils.safeNum(proj.housing_need.target_vacancy) : targetVac,
      projectionMethodNote + countyDolaReconciliationNote, incUnitsBasis,
      growthUnits, _need ? _need.incommuterUnits : null, usedPlaceProjection);

    // Update projection chart for selected geography
    const t = window.HNARenderers.chartTheme();
    // Label prefix differs by jurisdiction type:
    //   county → "Population (DOLA forecast)"
    //   state  → "Population (statewide DOLA forecast)"
    //   place/CDP → "Population (scaled from county DOLA forecast)"
    let labelPrefix;
    if (!selection || selection.geoType === 'county') {
      labelPrefix = 'Population (';
    } else if (selection.geoType === 'state') {
      labelPrefix = 'Population (statewide ';
    } else {
      labelPrefix = 'Population (scaled from county ';
    }
    // Null-guard: canvas must exist before calling getContext. If the element is
    // missing for any reason, skip the chart rather than throwing and killing the
    // entire projection flow (which would trigger the catch block and show the
    // misleading "run the workflow" message).
    var projCanvas = document.getElementById('chartPopProj');
    if (projCanvas) {
      // Explicit dataset colors (2026-06-01) — F19 set Chart.defaults.color
      // and .borderColor to theme tokens for axis labels + gridlines, but
      // datasets without an explicit borderColor were falling back to the
      // same low-contrast --border token, making both lines unreadable in
      // dark mode. Use the chart-theme accent + warn colors so the
      // sensitivity-trend stays visually distinct from the DOLA baseline.
      var popBaselineColor = t.c1 || t.accent || '#0ea5e9';
      var popTrendColor    = t.c3 || '#d97706';
      window.HNARenderers.makeChart(projCanvas.getContext('2d'), {
        type: 'line',
        data: {
          labels: years,
          datasets: [
            {
              label: `${labelPrefix}DOLA forecast)`,
              data: popSel,
              borderColor: popBaselineColor,
              backgroundColor: popBaselineColor + '22',
              borderWidth: 2.5, pointRadius: 0, tension: 0.25,
            },
            {
              label: `${labelPrefix}historic-trend sensitivity)`,
              data: popSelTrend,
              borderColor: popTrendColor,
              backgroundColor: 'transparent',
              borderWidth: 2.5, pointRadius: 0, borderDash:[6,4], tension: 0.25,
            },
          ]
        },
        options: {
          responsive:true,
          maintainAspectRatio:false,
          plugins:{
            legend:{ labels:{ color:t.text } },
            tooltip:{ callbacks:{ label:(ctx)=> `${ctx.dataset.label}: ${window.HNAUtils.fmtNum(ctx.parsed.y)}` } }
          },
          scales:{
            x:{ ticks:{ color:t.muted }, grid:{ color:t.border } },
            y:{ ticks:{ color:t.muted }, grid:{ color:t.border } },
          }
        }
      });
    }

    // ---- Production vs need (Census BPS permits) ----
    let permitsShown = null;
    try {
      permitsShown = await renderProductionVsNeed(selection, incUnits, baseYear, endYear, usedPlaceProjection, incUnitsBasis);
    } catch (permErr) {
      console.error('[HNA] renderProductionVsNeed failed:', permErr);
    }

    // ---- How the need figures fit together (audit F4) ----
    // Built from the values painted above and from the households chart's own
    // series (_placeScaledHouseholds, the function the chart calls), so it
    // quotes the page rather than re-deriving it. Stored for the PDF and Excel.
    // reconSeq (taken at entry): only the latest call renders.
    try {
      let chartHouseholdsDelta = null;
      const hhDola = proj?.housing_need?.households_dola;
      const R = window.HNARenderers;
      // The series the households chart draws: the selected headship option's
      // where the control moved it off the stored forecast, otherwise the
      // stored series with the chart's own place scaling.
      let chartHouseholdSeries = null;
      let chartHouseholdsScaled = false;
      if (householdSeriesForMode) {
        chartHouseholdSeries = householdSeriesForMode.series;
      } else if (Array.isArray(hhDola) && R && typeof R._placeScaledHouseholds === 'function') {
        const scaledInfo = R._placeScaledHouseholds(hhDola, popSel, proj.population_dola);
        chartHouseholdSeries = scaledInfo.series;
        chartHouseholdsScaled = scaledInfo.scaled === true;
      }
      if (Array.isArray(chartHouseholdSeries) && i >= 0) {
        const baseIdx = years.indexOf(baseYear);
        const h0 = window.HNAUtils.safeNum(chartHouseholdSeries[baseIdx >= 0 ? baseIdx : 0]);
        const h1 = window.HNAUtils.safeNum(chartHouseholdSeries[i]);
        if (h0 !== null && h1 !== null) chartHouseholdsDelta = h1 - h0;
      }
      let existingGapUnits = null;
      if (selection && selection.geoid && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection)) {
        const digest = await _loadDigest(selection.geoid);
        const g = digest && digest.metrics && digest.metrics.housing_gap_units;
        existingGapUnits = window.HNAUtils.safeNum(g && typeof g === 'object' ? g.value : g);
      }
      const _stateReplacement = selection && selection.geoType === 'state' ? await _loadStatewideReplacement() : null;
      const _replacement = _replacementAtHorizon(proj, placeProjectionRec, usedPlaceProjection, selection, Number(endYear) || null, _stateReplacement);
      const rec = buildNeedReconciliation({
        endYear,
        usedUnits: incUnits,
        basis: incUnitsBasis,
        growthUnits,
        workforceUnits: _workforceGapUnits,
        existingGapUnits,
        replacementUnits: _replacement.units,
        replacementUnavailable: _replacement.reason,
        incommuter: _incommuter,
        usedPlaceProjection,
        subCounty: !!(selection && selection.geoType !== 'county' && selection.geoType !== 'state'),
        chartHouseholdsDelta,
        householdsBasis: householdSeriesForMode ? householdSeriesForMode.mode : 'stored',
        householdsScaled: chartHouseholdsScaled,
        householdsFilledYears: householdSeriesForMode ? (householdSeriesForMode.filledYears || 0) : 0,
        permits: permitsShown,
      });
      if (reconSeq === _reconSeq) {
        window.HNAState.state.needReconciliation = rec;
        renderNeedReconciliation(rec);
      }
    } catch (recErr) {
      if (reconSeq === _reconSeq) {
        window.HNAState.state.needReconciliation = null;
        renderNeedReconciliation(null);
      }
      console.error('[HNA] need reconciliation failed:', recErr);
    }

    // ---- Scenario comparison charts (5–10 year horizon section) ----
    // A later render started while this one waited on the data above: that
    // render draws this section and its saved-scenario disclosure.
    if (reconSeq !== _reconSeq) return;
    try {
      const selectedScenario = getSelectedScenario();
      const customScenario = await buildScenarioBuilderOverlay(
        selectedScenario,
        proj,
        popSel,
        years,
        baseYear,
        countyFips5,
        selection,
        window.HNAUtils.safeNum(placeProjectionRec?.shares?.blended),
        function () { return reconSeq !== _reconSeq; }
      );
      // A later render (another scenario or place) has started: it draws the
      // chart, the disclosure and the export series, and announces itself.
      if (reconSeq !== _reconSeq) return;
      window.HNARenderers._renderScenarioSection(proj, popSel, years, baseYear, countyFips5, t, {
        customScenario: customScenario,
        households: householdSeriesForMode,
      });
      const builtInSeries = {};
      const scenarios = window.HNAUtils.PROJECTION_SCENARIOS || {};
      Object.keys(scenarios).forEach(function (key) {
        let series = [];
        if (proj.scenarios && proj.scenarios[key]) {
          series = proj.scenarios[key].map(function (d, idx) {
            return { year: years[idx], population: d.population || d.pop || 0 };
          });
        } else if (key === 'low_growth') {
          series = _scenarioGrowthSensitivitySeriesForExport(popSel, 0.85, years);
        } else if (key === 'high_growth') {
          series = _scenarioGrowthSensitivitySeriesForExport(popSel, 1.15, years);
        } else {
          series = (popSel || []).map(function (p, idx) { return { year: years[idx], population: p }; });
        }
        builtInSeries[key] = series;
      });
      if (customScenario && customScenario.series) builtInSeries[customScenario.key] = customScenario.series;
      window.HNAState.state.lastScenarioSeries = builtInSeries;
    } catch(scErr) {
      console.error('[HNA] _renderScenarioSection failed:', scErr);
    }

    // A control change caused this render: tell screen-reader users what
    // moved and under which assumptions, naming the option as the page
    // labels it (Rule 11). A programmatic render stays silent because the
    // page load announces itself.
    if (opts && opts.announce && typeof window.__announceUpdate === 'function') {
      const optionLabel = _headshipOptionLabel(headshipMode === 'trend' ? 'trend' : (headshipMode === 'forecast' ? 'forecast' : 'hold'));
      window.__announceUpdate('Need figures, calculation trace and household charts updated: '
        + horizon + '-year horizon, ' + (Number(targetVac) * 100).toFixed(1) + '% target vacancy, '
        + optionLabel + ' headship'
        + (headshipMode === 'trend' && trendUnavailable ? ' (no ACS headship trend on file, so the base-year rate is held)' : '')
        + '.');
    }
  }

  function _scenarioGrowthSensitivitySeriesForExport(baseline, growthFactor, years){
    const series = Array.isArray(baseline) ? baseline : [];
    const p0 = series.find(v => v != null && Number.isFinite(Number(v)));
    if (p0 == null || !Number.isFinite(Number(growthFactor))) {
      return series.map(function (_, idx) { return { year: years[idx], population: null }; });
    }
    const base = Number(p0);
    return series.map(function (p, idx) {
      const value = Number(p);
      return {
        year: years[idx],
        population: Number.isFinite(value) ? base + (growthFactor * (value - base)) : null,
      };
    });
  }

  /**
   * _renderScenarioSection — populate the three scenario-based projection charts
   * (population comparison, single-scenario detail, household projection, and
   * housing-demand-by-AMI-tier).  Called from applyAssumptions so all four
   * canvases update whenever the geography or assumptions change.
   */

  const scenarioState = {
    current: 'baseline',
  };
  const SCENARIO_BUILDER_PREFIX = 'builder:';
  const SCENARIO_BUILDER_LABEL = 'Custom (Scenario Builder) · 20-yr cohort model';

  function scenarioBuilderKey(id){
    return SCENARIO_BUILDER_PREFIX + String(id || '');
  }

  function scenarioBuilderIdFromKey(key){
    const raw = String(key || '');
    return raw.indexOf(SCENARIO_BUILDER_PREFIX) === 0 ? raw.slice(SCENARIO_BUILDER_PREFIX.length) : null;
  }

  function listScenarioBuilderRecords(){
    if (!window.ScenarioStorage || typeof window.ScenarioStorage.list !== 'function') return [];
    try {
      return window.ScenarioStorage.list().filter(function (rec) {
        return rec && rec.id && rec.name && rec.parameters;
      });
    } catch (_) {
      return [];
    }
  }

  function getScenarioBuilderRecord(key){
    const id = scenarioBuilderIdFromKey(key);
    if (!id) return null;
    if (window.ScenarioStorage && typeof window.ScenarioStorage.get === 'function') {
      try {
        const rec = window.ScenarioStorage.get(id);
        if (rec) return rec;
      } catch (_) { /* fall through to list lookup */ }
    }
    return listScenarioBuilderRecords().find(function (rec) { return rec.id === id; }) || null;
  }

  function syncScenarioBuilderOptions(){
    const scenarioSel = document.getElementById('projScenario');
    if (!scenarioSel) return;
    scenarioSel.querySelectorAll('option[data-scenario-builder-option="true"]').forEach(function (opt) {
      opt.remove();
    });
    listScenarioBuilderRecords().forEach(function (rec) {
      const opt = document.createElement('option');
      opt.value = scenarioBuilderKey(rec.id);
      opt.textContent = String(rec.name) + ' (Scenario Builder)';
      opt.dataset.scenarioBuilderOption = 'true';
      scenarioSel.appendChild(opt);
    });
  }


  function getSelectedScenario(){
    const el = document.getElementById('projScenario');
    return el ? el.value : 'baseline';
  }


  function updateScenarioDescription(){
    const sc   = getSelectedScenario();
    const custom = getScenarioBuilderRecord(sc);
    const meta = custom ? null : window.HNAUtils.PROJECTION_SCENARIOS[sc];
    const el   = document.getElementById('scenarioDescription');
    if (el && custom) {
      el.textContent = String(custom.name) + ' from the Scenario Builder: the State Demography Office’s forecast with your own births, deaths and migration settings.';
    } else if (el && meta) {
      el.textContent = meta.description;
    }
  }

  function setCustomScenarioDisclosure(customMeta){
    const el = document.getElementById('customScenarioDisclosure');
    if (!el) return;
    if (customMeta && customMeta.unavailableReason) {
      el.textContent = customMeta.unavailableReason;
      el.hidden = false;
      return;
    }
    if (!customMeta || !customMeta.active) {
      el.textContent = '';
      el.hidden = true;
      return;
    }
    el.textContent = (customMeta.byAge
      ? 'The custom line is the Scenario Builder\u2019s projection for this place with your saved settings, from this page\u2019s population in its first year, over the chart\u2019s years only. It gives the place a share of each age group of its county (Hamilton-Perry, from the 2010 and 2020 Census) in place of this page\u2019s one share, so it differs from this page\u2019s line even where nothing else changes.'
      : 'The custom line is this page\u2019s population line plus the change your saved Scenario Builder settings make to the State Demography Office\u2019s forecast, over the chart\u2019s years only.') +
      (customMeta.migrationNote ? ' ' + customMeta.migrationNote : '') +
      (customMeta.headshipNote ? ' ' + customMeta.headshipNote : '') +
      (customMeta.townShareNote ? ' ' + customMeta.townShareNote : '');
    el.hidden = false;
  }

  // A saved Scenario Builder scenario, drawn on this page's own population
  // line: the line plus the change the scenario's births, deaths and migration
  // percentages make to the State Demography Office's forecast
  // (CohortComponentModel.changeFromSdo). At 100% on all three the custom line
  // is this page's line exactly. A town or CDP takes the change at the share of
  // county growth this page gives it (the place ledger's blended share, else
  // its share of the county's people), summed over the same counties the
  // Scenario Builder uses (CohortComponentModel.countiesFor). A scenario saved
  // with a town's share of each age group (town_share 'hamilton_perry') draws
  // the builder's projection for the town instead, from this page's first
  // year (CohortComponentModel.townProjection). isStale, when
  // given, says a later render has started: the files load before the line is
  // worked out, so a load that finishes after the reader changed scenario or
  // place writes nothing.
  async function buildScenarioBuilderOverlay(selectedKey, proj, popSel, years, baseYear, countyFips5, selection, placeShare, isStale){
    const rec = getScenarioBuilderRecord(selectedKey);
    const M = window.CohortComponentModel;
    if (!rec || !M || typeof M.changeFromSdo !== 'function' || !countyFips5 || !Array.isArray(popSel) || !popSel.length) {
      setCustomScenarioDisclosure(null);
      return null;
    }
    if (!selection || selection.geoType === 'state' || _isMultiJurisdictionSelection(selection)) {
      setCustomScenarioDisclosure({ unavailableReason: 'A saved Scenario Builder scenario runs on one county, town or CDP, as the Scenario Builder does. Choose one to see its line here.' });
      return null;
    }
    let crossRec = null;
    if (selection.geoType !== 'county' && Number.isFinite(placeShare)) {
      if (window.HNAState.state.crossCountyPlaces === undefined) {
        window.HNAState.state.crossCountyPlaces = await loadJson('data/hna/cross-county-places.json').catch(function () { return null; });
      }
      const cross = window.HNAState.state.crossCountyPlaces;
      crossRec = cross && cross.places ? cross.places[selection.geoid] || null : null;
    }
    const fipsList = M.countiesFor(
      { type: selection.geoType, geoid: selection.geoid, containingCounty: countyFips5 },
      Number.isFinite(placeShare) ? { shares: { blended: placeShare } } : null,
      crossRec
    );
    const cache = window.HNAState.state.scenarioBaselines || (window.HNAState.state.scenarioBaselines = {});
    const baselines = await Promise.all(fipsList.map(function (fips) {
      if (cache[fips]) return cache[fips];
      return loadJson(window.HNAUtils.PATHS.scenarioBaseline(fips))
        .then(function (b) { cache[fips] = b; return b; })
        .catch(function () { return null; });
    }));
    if (isStale && isStale()) return null;
    if (!baselines.length || baselines.some(function (b) { return !b; })) {
      setCustomScenarioDisclosure({ unavailableReason: 'The State Demography Office forecast files the saved scenario runs on did not load, so its line is not drawn.' });
      return null;
    }

    const countyBase = window.HNAUtils.safeNum((proj && proj.population_dola && proj.population_dola[0]) || null);
    const selectedBase = window.HNAUtils.safeNum(popSel[0]);
    const isSubCounty = selection && selection.geoType !== 'county' && selection.geoType !== 'state' && !_isMultiJurisdictionSelection(selection);
    const share = !isSubCounty ? 1
      : (Number.isFinite(placeShare) ? Math.min(1, Math.max(0, placeShare))
        : (countyBase && selectedBase ? Math.min(1, Math.max(0.0001, selectedBase / countyBase)) : null));
    if (share == null) {
      setCustomScenarioDisclosure(null);
      return null;
    }
    const migrations = baselines.map(function (b) { return M.averageAnnualMigration(b, 20); });
    const sdoMigration = migrations.some(function (m) { return m == null; }) ? null
      : migrations.reduce(function (a, m) { return a + m; }, 0);
    const params = M.paramsFromSaved(rec.parameters || {}, sdoMigration == null ? null : sdoMigration * share);
    // Saved with a town's share of each age group: the builder's people for
    // the town by year, where the town has Hamilton-Perry shares.
    let byAge = null;
    let townShareNote = null;
    if (params.town_share === 'hamilton_perry' && isSubCounty) {
      if (window.HNAState.state.hamiltonPerry === undefined) {
        window.HNAState.state.hamiltonPerry = await loadJson('data/hna/place-hamilton-perry.json').catch(function () { return null; });
      }
      if (isStale && isStale()) return null;
      const hp = window.HNAState.state.hamiltonPerry;
      const shareAt = hp ? M.townShares(hp, selection.geoid, fipsList) : null;
      if (shareAt) {
        byAge = {};
        M.townProjection(baselines, params, shareAt).forEach(function (row) { byAge[row.year] = row.population; });
      } else {
        townShareNote = hp
          ? 'It was saved with a town\u2019s share of each age group (Hamilton-Perry), which this place does not have, so the line uses this page\u2019s share.'
          : 'It was saved with a town\u2019s share of each age group (Hamilton-Perry), but the Census counts by age did not load, so the line uses this page\u2019s share.';
      }
    }
    const changeByYear = {};
    baselines.forEach(function (b) {
      M.changeFromSdo(b, params).forEach(function (row) {
        const sum = changeByYear[row.year] || (changeByYear[row.year] = { year: row.year, population: 0 });
        sum.population += row.population;
      });
    });
    // Only the chart's own years: no padded or extrapolated tail.
    const first = byAge && years && years.length ? byAge[Number(years[0])] : null;
    const series = (years || [])
      .map(function (year, idx) {
        if (byAge) {
          const start = window.HNAUtils.safeNum(popSel[0]);
          const now = byAge[Number(year)];
          if (start == null || first == null || now == null) return null;
          const population = start + now - first;
          return { year: Number(year), population: population, pop: population };
        }
        const base = window.HNAUtils.safeNum(popSel[idx]);
        const change = changeByYear[Number(year)];
        if (base == null || !change) return null;
        const population = base + share * change.population;
        return { year: Number(year), population: population, pop: population };
      })
      .filter(function (row) { return row !== null; });
    const meta = {
      active: true,
      key: selectedKey,
      id: rec.id,
      name: rec.name,
      label: SCENARIO_BUILDER_LABEL,
      color: '#a855f7',
      series: series,
      migrationNote: params.migrationNote || null,
      // Households per person change homes, not people, so they cannot move
      // this population line; the reader is told rather than left to wonder.
      headshipNote: params.headship === 'held'
        ? 'It also holds households per person at 2024\u2019s, which changes the Scenario Builder\u2019s homes but not the number of people, so it does not move this line.'
        : null,
      byAge: !!byAge,
      townShareNote: townShareNote,
    };
    setCustomScenarioDisclosure(meta);
    return meta;
  }

  function updateScenarioBuilderLink(selection){
    const link = document.getElementById('scenarioBuilderLink');
    if (!link) return;
    const geoType = selection && selection.geoType;
    const geoid = selection && selection.geoid;
    if (!geoType || !geoid || geoType === 'combined' || geoType === 'regional-comparison') {
      link.setAttribute('href', 'hna-scenario-builder.html');
      return;
    }
    const params = new URLSearchParams();
    params.set('geoType', geoType);
    params.set('geoid', geoid);
    params.set('auto', '1');
    link.setAttribute('href', 'hna-scenario-builder.html?' + params.toString());
  }


  function wireScenarioControls(){
    const scenarioSel = document.getElementById('projScenario');
    if (scenarioSel){
      syncScenarioBuilderOptions();
      scenarioSel.addEventListener('change', () => {
        const sc   = scenarioSel.value;
        const meta = window.HNAUtils.PROJECTION_SCENARIOS[sc] || getScenarioBuilderRecord(sc);
        if (!meta) return;
        updateScenarioDescription();
        // Re-render the projection charts if data is loaded
        if (window.HNAState.state.lastProj && window.HNAState.state.current){ applyAssumptions(window.HNAState.state.lastProj, window.HNAState.state.current); }
      });
      scenarioSel.addEventListener('focus', syncScenarioBuilderOptions);
    }

    // View toggle (population / household / housing demand)
    const viewToggle = document.querySelectorAll('input[name="projViewToggle"]');
    viewToggle.forEach(r => r.addEventListener('change', () => {
      const val = r.value;
      // Destroy Chart.js instances in all containers before hiding to prevent
      // double-initialization when the container is shown again (charts created
      // while hidden have 0x0 dimensions and may not resize correctly).
      ['projViewPop', 'projViewHH', 'projViewDemand'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        if (typeof Chart !== 'undefined') {
          el.querySelectorAll('canvas').forEach(canvas => {
            const ch = Chart.getChart(canvas);
            if (ch) ch.destroy();
          });
        }
        el.hidden = true;
      });
      const showId = val === 'population' ? 'projViewPop'
                   : val === 'household'  ? 'projViewHH'
                   : 'projViewDemand';
      const showEl = document.getElementById(showId);
      if (showEl) {
        showEl.hidden = false;
        // Re-render charts for the newly visible view. Using applyAssumptions
        // ensures charts are created while the container is visible, so they
        // get correct dimensions on first render.
        if (window.HNAState.state.lastProj && window.HNAState.state.current) {
          applyAssumptions(window.HNAState.state.lastProj, window.HNAState.state.current).catch(e => {
            console.warn('[HNA] applyAssumptions error on view toggle', e);
          });
        }
        // Announce view change to screen readers (WCAG 4.1.3)
        const viewLabel = val === 'population' ? 'Population projection'
                        : val === 'household'  ? 'Household projection'
                        : 'Housing demand by AMI tier';
        if (typeof window.__announceUpdate === 'function') {
          window.__announceUpdate(`Scenario view changed to: ${viewLabel}`);
        }
      }
    }));

    // Export scenario CSV button
    const exportBtn = document.getElementById('btnExportScenario');
    if (exportBtn){
      exportBtn.addEventListener('click', () => {
        exportScenarioCSV();
      });
    }
  }

  /**
   * exportScenarioCSV — build a CSV of all scenario projection series and
   * trigger a browser download.  Falls back silently if no data is loaded.
   */
  function exportScenarioCSV(){
    const state = window.HNAState && window.HNAState.state;
    if (!state || !state.lastScenarioSeries) {
      if (typeof window.__announceUpdate === 'function') {
        window.__announceUpdate('No scenario data available to export. Select a geography first.');
      }
      return;
    }
    const series    = state.lastScenarioSeries;     // {scenarioKey: [{year, population}, ...]}
    const geoLabel  = state.lastGeoLabel || 'geography';
    const scenarios = Object.keys(series);
    if (!scenarios.length) return;

    // Build header row
    const header = ['Year', ...scenarios.map(sc => {
      const meta = (window.HNAUtils && window.HNAUtils.PROJECTION_SCENARIOS[sc]) || {};
      const custom = getScenarioBuilderRecord(sc);
      if (custom) return SCENARIO_BUILDER_LABEL;
      return meta.label || sc;
    })];

    // Collect all years across scenarios (sorted ascending)
    const allYears = [...new Set(scenarios.flatMap(sc => (series[sc] || []).map(p => p.year)))].sort((a,b) => a - b);

    const rows = [header];
    allYears.forEach(yr => {
      const row = [yr];
      scenarios.forEach(sc => {
        const pt = (series[sc] || []).find(p => p.year === yr);
        row.push(pt ? pt.population : '');
      });
      rows.push(row);
    });

    const csv = rows.map(r => r.join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url  = URL.createObjectURL(blob);
    const a    = document.createElement('a');
    a.href     = url;
    a.download = `hna-scenario-projections-${geoLabel.replace(/[^a-z0-9]/gi, '_').toLowerCase().slice(0, 50)}.csv`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    if (typeof window.__announceUpdate === 'function') {
      window.__announceUpdate('Scenario comparison exported to CSV.');
    }
  }

  // ---------------------------------------------------------------------------
  // End demographic projection helpers
  // ---------------------------------------------------------------------------


  // update() is called from several triggers during init (the initial load,
  // the URL/WorkflowState apply, select change events, the theme hook), and on
  // 2026-09-23 two of them raced: a load for the select's DEFAULT county (Adams,
  // see the fallback in init) and the load for the URL's county (Mesa) ran
  // concurrently, and whichever finished last painted — Mesa's stats under
  // Adams County's local-resources panel and an "Data loaded for Adams County"
  // announcement, seen on production after a homepage map click. Loads are now
  // serialized: a call waits for the one in flight, so the LAST geography
  // requested is always the one on screen.
  // Serialized inside update() itself (not a wrapper) because other guards
  // read update()'s body from source to check what it calls.
  let _updateGate = Promise.resolve();
  let _updateSeq = 0;
  let _updating = 0;
  // Resolves once no load is running or queued, with the number of the load
  // that finished last. A download waits on this, so it never reads half of a
  // county switch (one county's name and narrative with another's figures).
  async function whenSettled() {
    let gate;
    do { gate = _updateGate; await gate; } while (gate !== _updateGate || _updating > 0);
    return _updateSeq;
  }

  // The place init loaded, until the first select change after it. The
  // page's deep-link helper re-announces that place (so the project, the
  // county and the projection pill sync); the geoSelect listener in init
  // skips that one echo instead of running the whole load again, which on a
  // phone blanked and redrew every figure (Codex audit F9, 31 Oct 2026).
  // Any later change loads as before.
  let _initialLoadKey = null;
  function _currentSelectKey() {
    const els = window.HNAState && window.HNAState.els;
    if (!els || !els.geoType || !els.geoSelect) return null;
    const combined = !!(els.combineGeosToggle && els.combineGeosToggle.checked);
    return els.geoType.value + ':' + els.geoSelect.value + (combined ? ':combined' : '');
  }
  async function update(){
    // Every load gets a number, so an export can tell whether the page it read
    // is still the page on screen (whenSettled / updateSeq below).
    _updateSeq++;
    _updating++;
    const previous = _updateGate;
    let release;
    _updateGate = new Promise(function (r) { release = r; });
    // However this load ends, the decision tiles stop holding space for
    // tiles that never reported (they were armed when the load began).
    _updateGate.then(function () {
      if (window.HNARenderers && window.HNARenderers.settleDecisionStrip) window.HNARenderers.settleDecisionStrip();
    });
    await previous;
    try {
    var ws = document.getElementById('hnaWaitingState');
    if (ws) ws.style.display = 'none';
    window.HNARenderers.showAllChartsLoading();
    const geoType = window.HNAState.els.geoType.value;
    const geoid = window.HNAState.els.geoSelect.value;
    updateScenarioBuilderLink({ geoType, geoid });
    const selectedRegion = _regionFromCurrentSelect();
    const combineOn = !!(window.HNAState.els.combineGeosToggle && window.HNAState.els.combineGeosToggle.checked);
    if (selectedRegion) {
      if (_combinedMode() === 'regional') await updateRegionalComparison(selectedRegion);
      else await updateCombined(selectedRegion);
      return;
    }
    if (combineOn) {
      if ((window.HNAState.state.combinedMembers || []).length < 2) {
        window.HNARenderers.clearStats();
        window.HNARenderers.setBanner('Select 2 to 6 jurisdictions, then refresh the combined screening area.', 'warn');
        window.HNARenderers.hideChartLoading();
        return;
      }
      if (_combinedMode() === 'regional') await updateRegionalComparison(null);
      else await updateCombined(null);
      return;
    }
    // No place picked yet: keep the "pick a place" state and compute nothing.
    // Until 2026-10-26 an empty pick loaded Colorado statewide with no label,
    // so a first visit read statewide figures as if they were the user's.
    if (!geoid) {
      if (ws) ws.style.display = '';
      window.HNARenderers.hideChartLoading();
      return;
    }
    if (window.HNARenderers.clearCombinedUnavailable) window.HNARenderers.clearCombinedUnavailable();
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.has('region') || url.searchParams.has('geos')) {
        url.searchParams.delete('region');
        url.searchParams.delete('geos');
        url.searchParams.delete('combinedMode');
        window.history.replaceState(null, '', url.toString());
      }
    } catch (_) {}

    // Sync CHFA PMA checklist state: saves old geography's state and restores
    // saved state for the new geography (or defaults to all-unchecked).
    if (window.ChfaPmaChecklist) {
      window.ChfaPmaChecklist.initChfaChecklist(geoType, geoid);
    }

    const label = (()=>{
      if (geoType === 'state') return 'State of Colorado';
      const conf = window.__HNA_GEO_CONFIG;
      if (geoType==='county' && Array.isArray(conf?.counties)){
        const m = conf.counties.find(c=>c.geoid===geoid);
        return m?.label || geoid;
      }
      // Search all config arrays for the geography label
      const allEntries = [
        ...(conf?.featured || window.HNAUtils.FEATURED),
        ...(conf?.places   || []),
        ...(conf?.cdps     || []),
      ];
      const m = allEntries.find(x=>x.geoid===geoid);
      return m?.label || geoid;
    })();

    window.HNARenderers.setBanner('');

    // Clear stat cards immediately so users never see stale data from a previous geography.
    // Cards will be repopulated once the new profile data arrives.
    window.HNARenderers.clearStats();
    // Hold the decision tiles' place while this place loads (settled below).
    if (window.HNARenderers.armDecisionStrip) window.HNARenderers.armDecisionStrip();

    // Store geo label in state so CSV export can use it.
    window.HNAState.state.lastGeoLabel = label;

    // Announce geography change to screen readers (WCAG 4.1.3 / Rule 11)
    if (typeof window.__announceUpdate === 'function') {
      window.__announceUpdate(`Loading data for ${label}`);
    }

    // Load boundary
    let boundaryFailed = false;
    try{
      const gj = await fetchBoundary(geoType, geoid);
      window.HNARenderers.renderBoundary(gj, geoType);
    }catch(e){
      console.warn(e);
      boundaryFailed = true;
      // Clear any stale boundary from a previous geography selection
      window.HNARenderers.renderBoundary({ type: 'FeatureCollection', features: [] }, geoType);
      window.HNARenderers.setBanner('Boundary failed to load (TIGERweb). The rest of the page may still populate.', 'warn');
    }

    // Load cached summary (if present) else live ACS
    let profile=null, s0801=null, modeCounts=null;
    const cacheFlags = { summary:false, lehd:false, dola:false, projections:false, derived:false };

    try{
        const sum = await loadJson(window.HNAUtils.PATHS.summary(geoid));
        if (sum && sum.acsProfile) {
          profile = sum.acsProfile;
          s0801 = sum.acsS0801;
          modeCounts = sum.acsB08301 || null;
          cacheFlags.summary = true;
          // Extract year and series from cached source endpoint URL if available
          const endpointMeta = (url) => {
            if (!url) return {};
            const m = url.match(/\/data\/(\d{4})\//);
            return { year: m ? parseInt(m[1], 10) : null, series: url.includes('/acs1/') ? 'acs1' : 'acs5' };
          };
          if (!profile._acsYear && sum.source?.acs_profile_endpoint) {
            const { year, series } = endpointMeta(sum.source.acs_profile_endpoint);
            if (year) profile._acsYear = year;
            profile._acsSeries = series;
          }
          if (s0801 && !s0801._acsYear && sum.source?.acs_s0801_endpoint) {
            const { year, series } = endpointMeta(sum.source.acs_s0801_endpoint);
            if (year) s0801._acsYear = year;
            s0801._acsSeries = series;
          }
        }
      }catch(_){/* ignore */}

    // Cached summary files only store ~22 snapshot fields. If the profile exists
    // but is missing extended analysis variables (income brackets, housing age bins,
    // bedroom mix detail, owner cost burden, rent burden bins, special needs population),
    // fetch them from the ACS 5-year profile API and merge into the cached profile.
    // This is non-fatal: if the supplemental fetch fails, basic snapshot cards still
    // display correctly and extended charts show a blank state.
    //
    // Trigger on EITHER the income-bracket batch (DP03_0052E) OR the SMOCAPI
    // owner-cost-burden bins (DP04_0111PE) being missing. Pre-existing caches
    // built before the ETL added owner cost burden (PR #884) have income
    // brackets but no SMOCAPI — without the second condition the live fetch
    // never fires for those caches and the Owner Housing Cost Burden chart
    // stays empty until every cache file is regenerated.
    const missingExtended = profile && (
      typeof profile.DP03_0052E === 'undefined' ||
      profile.DP04_0111PE == null ||
      // F160 — also trigger when the home-value bracket batch is missing.
      // Without this, caches that already have income brackets + SMOCAPI
      // still won't supply DP04_0080-0088 to chartHomeValue.
      typeof profile.DP04_0083E === 'undefined' ||
      // F169/F170 — trigger when the household-composition / occupation /
      // race / education panel vars are missing. Summary caches predate these
      // panels and never stored DP02_0002E+, DP03_0027E+, or DP05_0037E+, and
      // the older conditions above don't catch that gap — so without this the
      // extended fetch never fires and those three panels render empty.
      typeof profile.DP02_0002E === 'undefined' ||
      typeof profile.DP05_0037E === 'undefined'
    );
    if (missingExtended) {
      try {
        const ext = await fetchAcsExtended(geoType, geoid);
        if (ext) {
          // Merge: cached fields take priority on any overlap (cache has authoritative
          // snapshot values like median income; extended fetch adds the missing variables)
          // Merge strategy: ext (fresh ACS 5-year fetch) takes priority over cached
          // profile for any overlapping keys. Rationale:
          //   1. Old cached files may store stale ACS codes (structure type in DP04 shifted
          //      in ACS 2023; old builds wrote DP04_0007E as "5–9 units", ACS 2023 is
          //      "1-unit detached") — ext always reflects current ACS 2023 codes.
          //   2. Old cached files may store Python None → JSON null for variables that
          //      were unavailable at build time; null should not overwrite a valid live value.
          // Non-extended cached fields (median income, tenure %, total population) are not
          // in extVars so they are preserved from the cache unchanged.
          profile = mergeExtended(profile, ext);
        }
      } catch(e) {
        console.warn('[HNA] Extended ACS supplement failed — extended charts may show blank:', e.message);
      }
    }

    if (!profile){
      // This used to read "Census API key not configured … Set CENSUS_API_KEY in
      // js/config.js", which was wrong twice over. js/config.js is served to
      // every visitor, so following that instruction publishes the key — and it
      // is what did, from 2026-02-26 to 2026-09-14. It also misnamed the cause:
      // the banner fires on a cached-summary MISS, and Census answers every
      // endpoint this page calls without a key, so a key would not have fixed it.
      //
      // Say what is actually true — this geography has no cached summary, so the
      // page is falling back to a live request.
      window.HNARenderers.setBanner(
        'No cached summary for this geography yet — loading live from the Census API, ' +
        'which is slower and may be rate-limited. Cached summaries are rebuilt nightly.',
        'warn');
      try{
        profile = await fetchAcsProfile(geoType, geoid);
      }catch(e){
        console.warn(e);
      }
    }
    // Attach geography metadata to profile and s0801 for source link generation
    if (profile) { profile._geoType = geoType; profile._geoid = geoid; }

    if (!s0801){
      try{
        s0801 = await fetchAcsS0801(geoType, geoid);
      }catch(e){
        console.warn(e);
        // keep going
      }
    }

    if (!profile){
      // Build the ACS failure banner using DOM elements to avoid innerHTML/XSS risks
      const msgSpan = document.createElement('span');
      msgSpan.textContent = 'No ACS Census data could be found for this area. Diagnostics have been run and saved for support review. Please contact your manager or support and reference this log file. ';
      const dlLink = document.createElement('a');
      dlLink.href = window.HNAUtils.PATHS.acsDebugLog;
      dlLink.download = 'acs_debug_log.txt';
      dlLink.style.cssText = 'color:inherit;text-decoration:underline';
      dlLink.textContent = 'Download Debug Log';
      window.HNAState.els.banner.textContent = '';
      const fetchErrorTarget = document.createElement('div');
      fetchErrorTarget.id = 'hnaProfileFetchError';
      window.HNAState.els.banner.appendChild(msgSpan);
      window.HNAState.els.banner.appendChild(dlLink);
      window.HNAState.els.banner.appendChild(fetchErrorTarget);
      window.HNAState.els.banner.classList.add('show');
      if (window.FetchErrorSurface && typeof window.FetchErrorSurface.render === 'function') {
        window.FetchErrorSurface.render(fetchErrorTarget, {
          source: 'Census ACS profile',
          url: 'https://api.census.gov/data.html',
          error: new Error('No ACS Census profile data returned for ' + geoType + ':' + geoid),
          severity: 'error'
        });
      }
    }

    // F192 + F195 — Resolve contextCounty BEFORE the `if (profile)` block
    // so it's visible to every downstream renderer (LEHD, DOLA, scenario
    // projections, age pyramid, senior growth, etc). F192 originally
    // hoisted it INSIDE the if block, which fixed the F199/F200 TDZ bug
    // but accidentally narrowed the scope and broke every renderer below
    // — Cost-burden-by-AMI, Age pyramid, Senior growth, DOLA forecast,
    // Population projections — they all live OUTSIDE the if(profile){}
    // block and used to read contextCounty from the now-removed line
    // 2482 declaration. F195 fixes by moving the declaration above the
    // if(profile){} entirely so all downstream renderers see it.
    const contextCounty = window.HNAUtils.countyFromGeoid(geoType, geoid);

    if (profile){
      const prevProfile = window.HNAState.state.prevProfile[geoid] || null;
      window.HNARenderers.renderSnapshot(profile, s0801, label, prevProfile);
      window.HNARenderers.renderHousingCharts(profile);
      window.HNARenderers.renderAffordChart(profile);
      window.HNARenderers.renderRentBurdenBins(profile);
      // F169 — household composition + occupation + labor-force section
      if (window.HNARenderers.renderHouseholdCompositionPanel) {
        window.HNARenderers.renderHouseholdCompositionPanel(profile);
      }
      // F170 — Race / ethnicity panel (DP05 RACE + HISPANIC OR LATINO)
      if (window.HNARenderers.renderRaceEthnicityPanel) {
        window.HNARenderers.renderRaceEthnicityPanel(profile);
      }
      // F170 — Educational attainment panel (DP02 EDUCATIONAL ATTAINMENT, Pop 25+)
      if (window.HNARenderers.renderEducationPanel) {
        window.HNARenderers.renderEducationPanel(profile);
      }
      if (window.HNARenderers.renderExtendedAnalysis) {
        window.HNARenderers.renderExtendedAnalysis(profile, geoType);
      }
      if (window.HNARenderers.renderHousingTypeFeasibility) {
        window.HNARenderers.renderHousingTypeFeasibility(profile, geoType);
      }
      // F199 + F200 — Decade affordability trend + housing-type pace.
      // F226 — the affordability trend now tries real place-level ACS
      // cohorts first (data/hna/place-decade-trends.json) and only falls
      // back to the containing county's data, with an explicit banner, for
      // a place not yet covered there. Housing-type pace (permits) is still
      // always county-level — Census BPS place records aren't cached here.
      try {
        if (window.HNARenderers.renderDecadeAffordTrend) {
          window.HNARenderers.renderDecadeAffordTrend(geoType, geoid, contextCounty);
        }
        if (window.HNARenderers.renderHousingTypePace) {
          window.HNARenderers.renderHousingTypePace(geoType, geoid, contextCounty);
        }
      } catch (e) { console.warn('[HNA] F199/F200 trend renderers failed', e); }
    }

    if (s0801){
      // B08301 counts, from the cached summary, carry every mode; S0801 is the fallback.
      window.HNARenderers.renderModeShare(s0801, modeCounts);
    }

    // LEHD (cached) — contextCounty declared above the if(profile) block.
    let lehd=null;
    if (geoType === 'state'){
      // Load state-level aggregate LEHD file
      try{
        lehd = await loadJson(window.HNAUtils.PATHS.lehd('08'));
        cacheFlags.lehd = true;
      }catch(e){
        console.warn(e);
      }
      if (lehd){
        window.HNARenderers.renderLehd(lehd, geoType, geoid);
      } else {
        window.HNAState.els.lehdNote.textContent = 'LEHD state aggregate not yet available. Run the HNA data build workflow to populate.';
      }
    } else {
      try{
        // Prefer county cache for county selections; for places/CDPs use containing county
        const lehdGeoid = geoType === 'county' ? geoid : contextCounty;
        lehd = await loadJson(window.HNAUtils.PATHS.lehd(lehdGeoid));
        cacheFlags.lehd = true;
      }catch(e){
        console.warn(e);
      }
    }

    // Place-level LEHD WAC (population-weighted apportionment of the
    // county blob through the TIGER place→tract spatial join). When the
    // user picked a place/cdp and a place blob exists, swap it in for
    // the entire labor-market / economic-indicators pipeline so every
    // card reflects the place rather than the parent county.
    // Init is idempotent; lookups are synchronous after the first await.
    let placeLehdUsed = false;
    let placeLehdConfidence = null;
    if ((geoType === 'place' || geoType === 'cdp')
        && window.PlaceLehd && typeof window.PlaceLehd.init === 'function') {
      try { await window.PlaceLehd.init(); }
      catch (_) { /* soft-fail — falls through to county data */ }
      const placeBlob = window.PlaceLehd.lookup(geoid);
      if (placeBlob) {
        lehd = placeBlob;
        placeLehdUsed = true;
        placeLehdConfidence = window.PlaceLehd.confidence(geoid);
      }
    }

    // Commute flow chart (uses LEHD object's within/inflow/outflow).
    // Rendered AFTER the place-LEHD swap so it picks up the apportioned
    // numbers when applicable.
    if (geoType !== 'state') {
      if (lehd) {
        window.HNARenderers.renderLehd(lehd, geoType, geoid);
      } else {
        window.HNAState.els.lehdNote.textContent = 'LEHD flow cache not yet available. Run the HNA data build workflow to populate.';
      }
    }

    // Labor Market section (uses LEHD + ACS profile)
    window.HNARenderers.renderLaborMarketSection(lehd, profile, geoType);

    // F198 — Wages vs Housing Affordability. Combines ACS median rent + home
    // value + median HHI + HUD AMI + LEHD wage tiers into a single panel that
    // answers: "what income does a worker need to afford median rent? to buy
    // the median home? to qualify for AMI-60% LIHTC? how many local workers
    // earn enough?" Renders inside the Labor Market section.
    try {
      var laCountyFips = (geoType === 'state') ? null
        : (geoType === 'county' ? geoid : contextCounty);
      window.HNARenderers.renderWageAffordability(profile, lehd, laCountyFips);
    } catch (e) { console.warn('[HNA] renderWageAffordability failed', e); }

    // Economic indicators — trend charts and affordability gap table.
    // Cache key: when place-LEHD is in play, use the place geoid so
    // renderers read the apportioned blob; otherwise use the county
    // fips so they read the raw county data.
    const econGeoid = placeLehdUsed
      ? geoid
      : (geoType === 'state' ? '08' : (geoType === 'county' ? geoid : contextCounty));
    if (!window.__HNA_LEHD_CACHE) window.__HNA_LEHD_CACHE = {};
    if (lehd && econGeoid) window.__HNA_LEHD_CACHE[econGeoid] = lehd;
    window.HNARenderers.renderEconomicIndicators(econGeoid);
    window.HNARenderers.renderEmploymentTrend(econGeoid);
    window.HNARenderers.renderWageTrend(econGeoid);

    // ── County-scope disclosures ────────────────────────────────────
    // LEHD, DOLA SYA, and BLS QCEW are county-only datasets. When the
    // user picked a place/cdp, the charts above and below show their
    // containing-county's numbers — without a disclosure that reads as
    // misattribution. Inject a "County-level data" note on each affected
    // section so the chart's geographic scope is glance-able. Hides
    // itself on county / state selections.
    if (window.HNARenderers.renderCountyScopeNote) {
      // When place-LEHD apportioned the county blob into a place-level
      // estimate, surface the green "Place-apportioned" note instead of
      // the amber "County-level data" warning. Coverage confidence
      // (high/medium/low) flows through so users can spot low-confidence
      // apportionments (sliver places that don't cleanly map to tracts).
      var disclosureOpts = placeLehdUsed
        ? { mode: 'place-apportioned', confidence: placeLehdConfidence }
        : { mode: 'county' };
      window.HNARenderers.renderCountyScopeNote(
        'lehdCommuteCard', geoType, contextCounty,
        'LEHD LODES commute flows',
        disclosureOpts,
      );
      window.HNARenderers.renderCountyScopeNote(
        'labor-market-section', geoType, contextCounty,
        'LEHD WAC employment data',
        disclosureOpts,
      );
      window.HNARenderers.renderCountyScopeNote(
        'economicIndicatorsContainer', geoType, contextCounty,
        'LEHD trend + industry data',
        disclosureOpts,
      );
    }

    // CHAS affordability gap (county context; loaded once and cached on state object)
    if (!window.HNAState.state.chasData) {
      try {
        window.HNAState.state.chasData = await loadJson(window.HNAUtils.PATHS.chasCostBurden);
      } catch (_) {
        window.HNAState.state.chasData = null;
      }
    }
    // PR-C3: lazy-init the TIGER place-CHAS lookup so renderer can prefer
    // place-level data over the county fallback when applicable. init()
    // is idempotent — caches after first call.
    if (window.PlaceChas && typeof window.PlaceChas.init === 'function') {
      try { await window.PlaceChas.init(); } catch (_) { /* soft-fail */ }
    }
    // Phase 1 (PR #799): lazy-init the CHAS tier-share helper used by
    // chartHouseholdDemand to apportion HH growth across real per-county
    // AMI tier shares (replacing the statewide heuristic from PR #798).
    if (window.ChasTierShares && typeof window.ChasTierShares.init === 'function') {
      try { await window.ChasTierShares.init(); } catch (_) { /* soft-fail */ }
    }
    // The housing gap summary and the housing-type ranking were drawn above,
    // before county and place CHAS were loaded, so they scored without them:
    // the "flags N renter households" line never printed, and Fruita's deeply
    // affordable rental read 69 with 2 of 5 indicators instead of 76 with 4.
    // Draw both again now that CHAS is in.
    if (window.HNARenderers.renderHousingGapSummary) {
      try { window.HNARenderers.renderHousingGapSummary(profile, geoType); } catch (_) { /* soft-fail */ }
    }
    if (window.HNARenderers.tryRenderHousingTypeNeedFromState) {
      try { window.HNARenderers.tryRenderHousingTypeNeedFromState(profile); } catch (_) { /* soft-fail */ }
    }
    // Affordable Ownership Need uses the home-value cascade for place/CDP and
    // county selections. Start it early but do not block the core CHAS and
    // AMI-gap panels on this optional ownership-only input.
    let ownershipHomeValueCascadePromise = null;
    if ((geoType === 'place' || geoType === 'cdp' || geoType === 'county') && !window.HNAState.state.homeValueCascade) {
      ownershipHomeValueCascadePromise = loadJson('data/hna/home-value-cascade.json')
        .then((data) => { window.HNAState.state.homeValueCascade = data; return data; })
        .catch(() => { window.HNAState.state.homeValueCascade = null; return null; });
    }
    // Place-level CHAS for the need scorecard (#1739). It must be loaded on a
    // NORMAL render, not only when the combined-geography feature runs.
    //
    // #1739 read it from state.combinedDatasets.placeChas, and
    // _loadCombinedDatasets() is called from exactly two places, both inside
    // the combined-geography path. So on an ordinary single-jurisdiction view
    // the dataset was never present, usePlace was always false, and the
    // scorecard silently fell back to the containing county's score — the
    // precise defect #1739 shipped to fix. Fruita showed Mesa County's 54
    // again on hna-what-to-do.html, with scorecardSource 'county'.
    //
    // Loaded here on the same terms as the ownership cascade above: started
    // early, awaited before the scorecard renders, never blocking the core
    // CHAS and AMI-gap panels.
    let placeChasPromise = null;
    if ((geoType === 'place' || geoType === 'cdp') && !window.HNAState.state.placeChas) {
      placeChasPromise = loadJson('data/hna/place-chas.json')
        .then((data) => { window.HNAState.state.placeChas = data; return data; })
        .catch(() => { window.HNAState.state.placeChas = null; return null; });
    }
    let ownershipPermitsPromise = null;
    if ((geoType === 'place' || geoType === 'cdp' || geoType === 'county') && !window.HNAState.state.permitsDoc) {
      ownershipPermitsPromise = loadPermitsDoc()
        .then((data) => { window.HNAState.state.permitsDoc = data; return data; })
        .catch(() => { window.HNAState.state.permitsDoc = null; return null; });
    }
    // ACS-derived AMI gap (households-at-AMI minus units-priced-affordable
    // at each band). Used by renderGapCoverageStats as a fallback when the
    // cached CHAS file's ≤30% AMI row is suspect for the selected county
    // (known ETL issue affecting ~25 rural CO counties — see fetch_chas.py
    // repair task). Loaded once and cached on state.
    if (!window.HNAState.state.acsAmiGapData) {
      try {
        window.HNAState.state.acsAmiGapData = await loadJson(window.HNAUtils.PATHS.acsAmiGap);
      } catch (_) {
        window.HNAState.state.acsAmiGapData = null;
      }
    }
    // F30: place-level AMI-gap so a selected place shows ITS shortfall, not
    // its county's (New Castle was showing Garfield County's 7,831).
    if (!window.HNAState.state.acsAmiGapPlaceData) {
      try {
        window.HNAState.state.acsAmiGapPlaceData = await loadJson('data/co_ami_gap_by_place.json');
      } catch (_) {
        window.HNAState.state.acsAmiGapPlaceData = null;
      }
    }
    // HUD CHAS affordable-and-available: HUD's own count of homes short, the
    // figure the chapter summary quotes. Missing file hides the card.
    if (window.HNAState.state.chasAvailableData === undefined) {
      try {
        window.HNAState.state.chasAvailableData = await loadJson('data/hna/chas_affordable_available.json');
      } catch (_) {
        window.HNAState.state.chasAvailableData = null;
      }
    }
    if (window.HNARenderers.renderChasAvailableShortfall) {
      window.HNARenderers.renderChasAvailableShortfall(
        window.HNAState.state.chasAvailableData,
        { type: geoType, geoid: geoid }
      );
    }
    // Pass the user's actual selection so the renderer can surface a
    // "scaled from county" disclosure when the user picked a place/CDP.
    // CHAS is published at county granularity; without this disclosure,
    // a place/CDP user sees county data labeled with the county name.
    window.HNARenderers.renderChasAffordabilityGap(
      contextCounty,
      window.HNAState.state.chasData,
      { type: geoType, geoid: geoid, name: label }
    );
    window.HNARenderers.renderGapCoverageStats(
      contextCounty,
      window.HNAState.state.chasData,
      window.HNAState.state.acsAmiGapData,
      { type: geoType, geoid: geoid, name: label },
      window.HNAState.state.acsAmiGapPlaceData,
      profile
    );

    // Re-render the Owner Housing Cost Burden chart now that CHAS data
    // is loaded. The first call in renderExtendedAnalysis (before CHAS
    // load) silently no-ops if ACS SMOCAPI bins aren't in the cached
    // profile AND CHAS isn't available yet. This second call activates
    // the CHAS 3-bin fallback path (always 100% county-covered).
    if (window.HNARenderers.renderOwnerCostBurdenChart) {
      window.HNARenderers.renderOwnerCostBurdenChart(profile);
    }
    if (window.HNARenderers.tryRenderAffordableOwnershipNeedFromState) {
      if (ownershipHomeValueCascadePromise) await ownershipHomeValueCascadePromise;
      if (placeChasPromise) await placeChasPromise;
      if (ownershipPermitsPromise) await ownershipPermitsPromise;
      window.HNARenderers.tryRenderAffordableOwnershipNeedFromState(profile, geoType, geoid, label, contextCounty);
    }

    /* F215 — Re-build the executive-summary narrative now that CHAS +
       place-CHAS + ranking-index have all resolved. The initial
       renderSnapshot fires before CHAS lands, so only the income/rent/
       home-value + projection paragraphs assemble cleanly; the headline
       (renter cost burden vs CO/US) and the deep-need (≤30% AMI burden
       concentration) require CHAS. Re-running here promotes those two
       missing paragraphs into the live DOM. Idempotent. */
    // The rent finding sets rent against renter income (B25119), which loads on its own (audit CP-J02).
    try {
      var _nInt = window.HNANarratives && window.HNANarratives._internals;
      if (_nInt && _nInt.loadTenure) await _nInt.loadTenure();
    } catch (_) { /* the finding says no comparison is made */ }
    try {
      var n = document.getElementById('execNarrative');
      var built = window.HNANarratives && window.HNANarratives.buildExecutiveSummary
        ? window.HNANarratives.buildExecutiveSummary(profile, label)
        : null;
      if (n && built) {
        n.innerHTML = built;
        n.classList.add('hna-narrative-mount');
      }
    } catch (_) { /* non-fatal — narrative is a progressive enhancement */ }

    /* F216 — Re-inject the per-section takeaways now that CHAS +
       place-CHAS are loaded. The first init-time call earlier in the
       page lifecycle runs before the user picks a geo + before CHAS
       lands, so most takeaways no-op. Running here ensures every
       jurisdiction gets the data-bound 1-2 sentence under its h2s. */
    try {
      if (window.HnaSectionTakeaways && window.HnaSectionTakeaways.inject) {
        window.HnaSectionTakeaways.inject();
      }
    } catch (_) { /* progressive enhancement */ }

    // BLS Labour Market indicators (loaded once; keyed by county name)
    if (!window.HNAState.state.blsEconData) {
      try {
        window.HNAState.state.blsEconData = await loadJson(window.HNAUtils.PATHS.blsEconIndicators);
      } catch (_) {
        window.HNAState.state.blsEconData = null;
      }
    }
    window.HNARenderers.renderBlsLabourMarket(contextCounty, geoType, window.HNAState.state.blsEconData);


    // Prop 123 filing relationship is a direct lookup. A geography absent
    // from DOLA's filing list is intentionally rendered as "Not committed".
    if (window.HNARenderers.renderProp123Relationship) {
      // A CDP is covered by its county's commitment, so pass the county's
      // name, or each county's for a CDP that spans a county line.
      var prop123CountyLabel = null;
      // CDPs are selected as geoType 'place'; the label marks them.
      var prop123IsCdp = window.Prop123Jurisdictions && window.Prop123Jurisdictions.isUnincorporated
        ? window.Prop123Jurisdictions.isUnincorporated(geoType, label)
        : (geoType === 'cdp' || /\(cdp\)/i.test(label || ''));
      if (prop123IsCdp && contextCounty) {
        if (window.HNAState.state.crossCountyPlaces === undefined) {
          window.HNAState.state.crossCountyPlaces = await loadJson('data/hna/cross-county-places.json').catch(function () { return null; });
        }
        var prop123Cross = window.HNAState.state.crossCountyPlaces && window.HNAState.state.crossCountyPlaces.places
          ? window.HNAState.state.crossCountyPlaces.places[geoid]
          : null;
        var prop123Fips = prop123Cross && Array.isArray(prop123Cross.all_counties) && prop123Cross.all_counties.length > 1
          ? prop123Cross.all_counties.map(function (c) { return c.fips; })
          : [contextCounty];
        var prop123Counties = (window.__HNA_GEO_CONFIG && window.__HNA_GEO_CONFIG.counties) || [];
        var prop123Labels = prop123Fips.map(function (fips) {
          var row = prop123Counties.find(function (c) { return c.geoid === fips; });
          return row ? row.label : null;
        }).filter(Boolean);
        prop123CountyLabel = prop123Labels.length > 1 ? prop123Labels : (prop123Labels[0] || null);
      }
      var prop123Relationship = window.Prop123Jurisdictions && window.HNAState.state.prop123Jurisdictions
        ? window.Prop123Jurisdictions.relationship(window.HNAState.state.prop123Jurisdictions, geoType, label, prop123CountyLabel)
        : { status: 'Not committed', fastTrack: 'Not committed', record: null };
      window.HNARenderers.renderProp123Relationship(
        prop123Relationship,
        label,
        window.HNAState.state.prop123Jurisdictions !== null
      );
    }

    // Prop 123 baseline + fast-track eligibility cards. These containers
    // shipped with "Select a geography…" placeholders and no renderer —
    // even after the user picked one they sat on the placeholder text.
    // Prop 123 goal charts: DOLA's own figure for this jurisdiction, never a COHO estimate (drift review 27 Dec 2026).
    // Whether DOLA's list loaded, and which county filing covers a CDP, so the
    // goal cards neither call a failed load "no filing" nor give a county's
    // goal as the CDP's own (Codex on #3550: Clifton, Mesa County).
    var prop123GoalContext = {
      geoLabel: label,
      sourceLoaded: !!(window.HNAState.state && window.HNAState.state.prop123Jurisdictions),
      coveredBy: typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.coveredBy || null : null,
      coveredCounty: typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.coveredCounty || null : null,
      countyCount: typeof prop123Relationship !== 'undefined' && prop123Relationship && prop123Relationship.countyRecords ? prop123Relationship.countyRecords.length : 0
    };
    window.HNARenderers.renderProp123Section(profile, geoType, contextCounty,
      typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.record : null,
      typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.nextCycle : null,
      prop123GoalContext);

    if (window.HNARenderers.renderProp123BaselineAndFastTrack) {
      window.HNARenderers.renderProp123BaselineAndFastTrack(profile, geoType, label,
        typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.record : null,
        typeof prop123Relationship !== 'undefined' && prop123Relationship ? prop123Relationship.nextCycle : null,
        prop123GoalContext);
    }

    // Stash profile + contextCounty for Phase 2 panels (scorecard,
    // historical-section delegation, etc.) that need them without
    // re-fetching. Idempotent — overwritten on every render cycle.
    window.HNAState.state.lastProfile = profile;
    window.HNAState.state.lastProfileGeoid = geoid;
    window.HNAState.state.contextCounty = contextCounty;

    // Housing Policy Commitment scorecard (loads scorecard JSON, non-blocking)
    window.HNARenderers.renderHnaScorecardPanel(geoid);

    // Potential location: HB26-1065 transit zone screen (#1937). Non-blocking.
    if (window.HNARenderers.renderTransitZonePanel) {
      window.HNARenderers.renderTransitZonePanel(geoid);
    }

    // F185 — DOLA SYA (county/state) + live ACS B01001 (place) for dual-bar age charts.
    // DOLA SYA is published only at county/state level, so for places we add a
    // live ACS 5-year B01001 fetch and bin its 23 single+grouped age bands into
    // the same 18 five-year cohorts used by DOLA. Both feed renderDolaPyramid
    // and the charts render place + county side-by-side.
    let dola=null;
    let acsCohorts = null;
    if (geoType === 'state'){
      try{
        dola = await loadJson(window.HNAUtils.PATHS.dolaSya('08'));
        cacheFlags.dola = true;
        window.HNAState.state.lastDolaSya = dola;
        window.HNAState.state.lastDolaFips = '08';
      }catch(e){
        console.warn(e);
      }
      if (dola){
        // F186 — pass explicit geo context so the renderer doesn't read a stale
        // window.HNAState.state.current (which is set AFTER this call). Without
        // this, switching from Acres Green to Fruita rendered Fruita's data
        // under the label "Acres Green".
        window.HNARenderers.renderDolaPyramid(dola, null, { geoType, geoid, geoLabel: label, contextCounty });
      } else {
        window.HNAState.els.seniorNote.textContent = 'DOLA/SDO state aggregate not yet available. Run the HNA data build workflow to populate.';
      }
    } else {
      try{
        dola = await loadJson(window.HNAUtils.PATHS.dolaSya(contextCounty));
        cacheFlags.dola = true;
        window.HNAState.state.lastDolaSya = dola;
        window.HNAState.state.lastDolaFips = contextCounty;
      }catch(e){
        console.warn(e);
      }
      // For places/CDPs, fetch ACS B01001 live so we can show place-level age cohorts
      if (geoType === 'place' || geoType === 'cdp') {
        try {
          acsCohorts = await fetchAcsB01001(geoType, geoid);
        } catch (e) {
          console.warn('[HNA] fetchAcsB01001 failed for ' + geoType + ':' + geoid, e);
        }
      }
      if (dola || acsCohorts){
        // F186 — explicit geo context (prevents stale-label bug from F183/F185).
        // placeAgeReason says why a place has no age table of its own: with no
        // Census key, fetchAcsB01001 returns null without asking.
        const placeAgeReason = (geoType === 'place' || geoType === 'cdp') && !acsCohorts
          ? (window.HNAUtils.censusKey() ? 'census_failed' : 'not_requested')
          : null;
        window.HNARenderers.renderDolaPyramid(dola, acsCohorts, { geoType, geoid, geoLabel: label, contextCounty, placeAgeReason });
      } else {
        window.HNAState.els.seniorNote.textContent = 'DOLA/SDO age data not yet available. Run the HNA data build workflow to populate.';
      }
    }

    // F188 — Renter need by bedroom count (ACS B25009 → bedroom bins).
    // Fire and forget: the panel updates when the data resolves; downstream
    // chart rendering doesn't wait. Cached file first, live API only when a
    // developer key is set. No data still renders, so the panel says so
    // instead of leaving an empty box.
    (async () => {
      let b25009 = null;
      try {
        b25009 = await loadCachedB25009(geoType, geoid) || await fetchAcsB25009(geoType, geoid);
      } catch (e) {
        console.warn('[HNA] B25009 load failed for ' + geoType + ':' + geoid, e);
      }
      // Compare with the selector, not state.current: a queued update leaves
      // state.current on the old geography until it runs.
      if (window.HNAState.els.geoSelect.value !== geoid) return;
      if (window.HNARenderers && window.HNARenderers.renderBedroomNeed) {
        window.HNARenderers.renderBedroomNeed(b25009);
      }
    })();

    // 20-year projections (cached; county context or state '08')
    window.HNAState.state.current = { geoType, geoid, label, contextCounty, profile };
    _announceGeography();

    // Place-vs-county comparison. Runs off the jurisdiction-metrics digests
    // rather than any panel's own pipeline, so both sides of every row come
    // from one source computed one way — comparing across pipelines would put
    // a methodology difference in the delta column and call it a finding.
    //
    // Deliberately placed here, before the projection and ACS work below: it
    // needs nothing from them, and hanging it off the end meant any upstream
    // throw took the comparison down with it for no reason.
    if (window.HNACountyComparisonView) {
      window.HNACountyComparisonView.renderFor(geoType, geoid).catch(() => {});
    }
    // Store profile for next refresh — enables YOY comparison on subsequent updates
    if (profile && geoid) window.HNAState.state.prevProfile[geoid] = profile;
    const projFips = geoType === 'state' ? '08' : contextCounty;
    const projRes = projFips
      ? await renderProjections(projFips, window.HNAState.state.current)
      : window.HNARenderers.clearProjectionsForStateLevel();
    if (projRes?.ok) cacheFlags.projections = true;

    window.HNARenderers.renderLocalResources(geoType, geoid);

    // Second homes, short-term rentals and lodging taxes (non-blocking).
    if (window.SecondHomesPanel) {
      window.SecondHomesPanel.attach(document.getElementById('hnaSecondHomesMount'), { geoid, geoType })
        .catch(e => console.warn('[HNA] second homes panel failed', e));
    }


    const derivedEntry = window.HNAState.state.derived?.geos?.[geoid] || null;
    if (derivedEntry) cacheFlags.derived = true;

    window.HNARenderers.renderMethodology({
      geoType,
      geoid,
      geoLabel: label,
      usedCountyForContext: contextCounty,
      cacheFlags,
      derivedEntry,
      derivedYears: window.HNAState.state.derived?.acs5_years || null,
    });

    // LIHTC / QCT / DDA overlays (non-blocking; state FIPS '08' for statewide, county FIPS otherwise)
    updateLihtcOverlays(geoType === 'state' ? '08' : contextCounty, geoType, label, geoid).catch(e => console.warn('[HNA] LIHTC overlay error', e));

    // HUD FMR & Income Limits panel (non-blocking)
    // For county, place, and CDP show county-level FMR; for state-level show a prompt.
    window.HNARenderers.renderFmrPanel(geoType !== 'state' ? contextCounty : null);

    // Update data freshness timestamp from manifest (populated by data-freshness.js)
    const tsEl = document.getElementById('hnaDataTimestamp');
    if (tsEl) {
      const generated = window.__dataFreshness && window.__dataFreshness.generated;
      if (generated && typeof window.__formatFreshnessDate === 'function') {
        tsEl.textContent = 'Data as of ' + window.__formatFreshnessDate(generated);
      } else {
        // No build stamp: say nothing rather than print today's date as the data date.
        tsEl.textContent = '';
      }
    }

    // The strip's affordability tile defers to the digest's evidence grade;
    // last, so no renderer above overwrites it (see _applyDigestEvidenceToStrip).
    try { await _applyDigestEvidenceToStrip(geoid); } catch (_) { /* the tile keeps the snapshot's read */ }

    // Announce completion to screen readers (WCAG 4.1.3 / Rule 11)
    if (typeof window.__announceUpdate === 'function') {
      window.__announceUpdate(`Data loaded for ${label}`);
    }

    // If boundary failed but data loaded successfully, downgrade the banner to a
    // non-alarming informational note (the data is ready; only the map outline is missing).
    if (boundaryFailed) {
      window.HNARenderers.setBanner(`Map boundary unavailable — data for ${label} is shown below.`, 'info');
    }

    // Hide all chart loading overlays now that rendering is complete (Recommendation 3.1)
    window.HNARenderers.hideChartLoading();
      } finally {
      _updating = Math.max(0, _updating - 1);
      release();
    }
  }


  // The projection assumption controls (horizon, target vacancy, headship).
  // A change re-runs the calculator and, because the need figures, the
  // calculation trace and both household charts move with it, announces the
  // completed update to screen readers (Rule 11). The page load has its own
  // announcement, so a programmatic render does not announce.
  function _wireAssumptionControls(){
    const els = window.HNAState.els || {};
    const horizonEl = els.assumpHorizon || document.getElementById('assumpHorizon');
    const vacancyEl = els.assumpVacancy || document.getElementById('assumpVacancy');
    const vacancyValEl = els.assumpVacancyVal || document.getElementById('assumpVacancyVal');
    const onAssumpChange = async ()=>{
      if (window.HNAState.state.lastProj && window.HNAState.state.current){
        await applyAssumptions(window.HNAState.state.lastProj, window.HNAState.state.current, { announce: true });
      }
    };
    horizonEl?.addEventListener('change', onAssumpChange);
    vacancyEl?.addEventListener('input', ()=>{ if (vacancyValEl) vacancyValEl.textContent = `${Number(vacancyEl.value).toFixed(1)}%`; onAssumpChange(); });
    document.querySelectorAll('input[name="assumpHeadship"]').forEach(r=>r.addEventListener('change', onAssumpChange));
  }

  async function init(){
    // Load geo config + resources if present
    try{ window.__HNA_GEO_CONFIG = await loadJson(window.HNAUtils.PATHS.geoConfig); }catch(_){ window.__HNA_GEO_CONFIG = { featured: window.HNAUtils.FEATURED }; }
    try{ window.__HNA_LOCAL_RESOURCES = await loadJson(window.HNAUtils.PATHS.localResources); }catch(_){ window.__HNA_LOCAL_RESOURCES = {}; }
    try{ window.HNAState.state.derived = await loadJson(window.HNAUtils.PATHS.derived); }catch(_){ window.HNAState.state.derived = null; }
    try{ window.HNAState.state.combinedRegions = await loadJson('data/hna/combined-regions.json'); }catch(_){ window.HNAState.state.combinedRegions = { regions: [] }; }
    try {
      window.HNAState.state.prop123Jurisdictions = window.Prop123Jurisdictions
        ? await window.Prop123Jurisdictions.load()
        : null;
    } catch (_) {
      window.HNAState.state.prop123Jurisdictions = null;
    }

    // Load the full geography registry (513 places + CDPs with their
    // containing-county FIPS) so countyFromGeoid resolves correctly for
    // any CO place — not just the small subset in __HNA_GEO_CONFIG.
    // Previously, missing entries silently fell back to Mesa County
    // (08077), causing the Fruita/Boulder anomaly.
    //
    // AWAIT the load: update() runs countyFromGeoid synchronously to
    // pick the LEHD/DOLA cache file for non-featured places like
    // Paonia (08029). Without await, the registry hadn't finished
    // loading by the time update() ran and countyFromGeoid returned
    // null, so the LEHD/DOLA charts rendered empty.
    if (typeof window.HNAUtils.ensureGeographyRegistry === 'function') {
      try { await window.HNAUtils.ensureGeographyRegistry(); }
      catch (_) { /* soft-fail: callers handle null county lookup */ }
    }

    try {
      const aliasDoc = await loadJson('data/hna/place-phantom-aliases.json');
      window.__HNA_PLACE_PHANTOM_ALIASES = (aliasDoc && aliasDoc.aliases) || {};
    } catch (_) {
      window.__HNA_PLACE_PHANTOM_ALIASES = {};
    }

    // Wire up aria-live announcement helper for screen reader updates (Rule 11)
    const liveRegion = document.getElementById('hnaLiveRegion');
    if (liveRegion && typeof window.__announceUpdate !== 'function') {
      window.__announceUpdate = function(msg) {
        liveRegion.textContent = '';
        // Force re-announcement by toggling content after a microtask
        requestAnimationFrame(function() { liveRegion.textContent = msg; });
      };
    }

    // Populate full county list (small) if not present in repo cache
    if (!Array.isArray(window.__HNA_GEO_CONFIG.counties) || !window.__HNA_GEO_CONFIG.counties.length){
      try{
        window.__HNA_GEO_CONFIG.counties = await fetchCoCountiesList();
      }catch(e){
        console.warn('County list fetch failed', e);
      }
    }

    // Restore jurisdiction from WorkflowState / SiteState, or fall back to defaults.
    let restoredGeoType = null;
    let restoredGeoId   = null;

    // Priority 0: An explicit geography in the address wins over the saved
    // project. This also covers retained statewide and ?classic=1 pages;
    // old links with auto=1 keep working, but that flag is not required.
    const urlParams = new URLSearchParams(window.location.search);
    let urlGeoType = urlParams.get('geoType');
    const urlGeoid   = urlParams.get('geoid') || urlParams.get('fips');
    const urlRegion  = urlParams.get('region');
    const urlGeos    = urlParams.get('geos');
    const urlCombinedMode = urlParams.get('combinedMode');
    /* F165 — Infer geoType from GEOID length when the param wasn't passed.
       Previously a bare `?geoid=0853395` was ignored because urlGeoType was
       null, and the page silently fell back to state-level Colorado data
       (the default initial state) — that's why chartHomeValue and the
       other DP04 charts rendered Colorado-statewide aggregates (627K units
       in the $500K-1M bin, etc.) for what users thought was a New Castle
       URL. Census place GEOIDs are 7 digits, counties 5, states 2 — those
       three lengths are unambiguous in this dataset. */
    if (!urlGeoType && urlGeoid) {
      const n = String(urlGeoid).length;
      if      (n === 7) urlGeoType = 'place';
      else if (n === 5) urlGeoType = 'county';
      else if (n === 2) urlGeoType = 'state';
    }
    if (urlRegion) {
      restoredGeoType = 'place';
      restoredGeoId = 'region:' + urlRegion;
    } else if (urlGeos) {
      restoredGeoType = 'place';
      const parts = urlGeos.split(/[\s+,]+/).filter(Boolean);
      window.HNAState.state.combinedMembers = parts.map(_combinedMemberFromUrlGeoid).slice(0, 6);
      if (window.HNAState.els.combineGeosToggle) window.HNAState.els.combineGeosToggle.checked = true;
    }
    if (!restoredGeoType && urlGeoType && urlGeoid) {
      restoredGeoType = urlGeoType === 'cdp' ? 'place' : urlGeoType;
      restoredGeoId   = urlGeoid;
    }

    function _selectValueForGeoType(geoType) {
      return geoType === 'cdp' ? 'place' : geoType;
    }

    function _workflowSelectionFromJurisdiction(jx) {
      if (!jx) return null;
      if (jx.geoType && jx.geoid) {
        return {
          geoType: _selectValueForGeoType(jx.geoType),
          geoid: jx.geoid,
          sourceGeoType: jx.geoType,
          countyFips: jx.countyFips || null,
          countyName: jx.countyName || null
        };
      }
      if (jx.placeGeoid && /^\d{7}$/.test(jx.placeGeoid)) {
        return { geoType: 'place', geoid: jx.placeGeoid, sourceGeoType: 'place', countyFips: jx.fips || jx.countyFips || null };
      }
      if (jx.fips || jx.countyFips) {
        return { geoType: 'county', geoid: jx.fips || jx.countyFips, sourceGeoType: 'county', countyFips: jx.fips || jx.countyFips };
      }
      return null;
    }

    // Priority 1: WorkflowState (set by select-jurisdiction.html)
    if (!restoredGeoType && window.WorkflowState && typeof window.WorkflowState.getJurisdiction === 'function') {
      const jx = window.WorkflowState.getJurisdiction();
      const wfSelection = _workflowSelectionFromJurisdiction(jx);
      if (wfSelection && wfSelection.geoType && wfSelection.geoid) {
        restoredGeoType = wfSelection.geoType;
        restoredGeoId   = wfSelection.geoid;
      }
    }

    // Priority 2: SiteState.getCounty (legacy fallback)
    if (!restoredGeoType && window.SiteState && typeof window.SiteState.getCounty === 'function') {
      const county = window.SiteState.getCounty();
      if (county && county.fips) {
        restoredGeoType = 'county';
        restoredGeoId   = county.fips;
      }
    }

    if (restoredGeoType && restoredGeoId) {
      const originalGeoId = restoredGeoId;
      restoredGeoId = _resolveIncomingGeoid(restoredGeoType, restoredGeoId);
      _syncUrlGeoidAlias(originalGeoId, restoredGeoId);
    }

    // Apply restored jurisdiction or defaults
    window.HNAState.els.geoType.value = restoredGeoType || window.HNAUtils.DEFAULTS.geoType;
    buildSelect();
    if (restoredGeoId) {
      window.HNAState.els.geoSelect.value = restoredGeoId;
    }
    // An address that names a geography which does not exist — a typo, a
    // retired GEOID with no alias, a stale link — must say so. Until
    // 2026-09-24 it loaded nothing: blank stats, four 404s, the generic
    // "select a geography" line, and a banner still naming the last saved
    // jurisdiction. The registry (awaited above) lists all 546 geographies,
    // so it is the check; regional/combined addresses and the state are not
    // registry entries and are left alone.
    let unknownGeoid = null;
    const _combined = window.HNAState.state.combinedMembers && window.HNAState.state.combinedMembers.length;
    if (restoredGeoId && restoredGeoType !== 'state' && !String(restoredGeoId).startsWith('region:') && !_combined && !_registryHasGeoid(restoredGeoId)) {
      unknownGeoid = String(restoredGeoId);
      window.HNAState.els.geoSelect.value = '';
      const wsText = document.querySelector('#hnaWaitingState .hna-waiting-text');
      if (wsText) wsText.textContent = 'No Colorado geography has the ID ' + unknownGeoid + '. Choose a county, city, town or CDP above to load housing data.';
      console.warn('[HNA] unknown geography in address: ' + unknownGeoid);
    }
    // A first visit with no address and no saved place starts on "pick a
    // place": a blank first option, no figures. Choosing State of Colorado
    // from the list loads the statewide figures, named as such.
    const nothingChosen = !restoredGeoType && !_combined && !unknownGeoid;
    if (nothingChosen) {
      const pick = document.createElement('option');
      pick.value = '';
      pick.textContent = 'Pick a place';
      window.HNAState.els.geoSelect.insertBefore(pick, window.HNAState.els.geoSelect.firstChild);
      window.HNAState.els.geoSelect.value = '';
      // Once a place is picked the blank option goes, so the page cannot go
      // back to "no place" while still showing the last place's figures.
      // Registered before the select's update listener, so it runs first.
      window.HNAState.els.geoSelect.addEventListener('change', function dropPick() {
        if (!window.HNAState.els.geoSelect.value) return;
        if (pick.parentNode) pick.parentNode.removeChild(pick);
        window.HNAState.els.geoSelect.removeEventListener('change', dropPick);
      });
      const wsText = document.querySelector('#hnaWaitingState .hna-waiting-text');
      if (wsText) wsText.textContent = 'Pick a county, city, town or CDP above to see its housing needs. State of Colorado is in the list too.';
      if (window.HNAState.els.geoContextPill) window.HNAState.els.geoContextPill.textContent = 'No place picked';
    }
    _syncCombinedPanel();
    if (urlCombinedMode === 'regional') {
      const regionalMode = document.querySelector('input[name="combinedGeoMode"][value="regional"]');
      if (regionalMode) regionalMode.checked = true;
    }

    // For county type, ensure a county is selected (first in list) — but only
    // when NOTHING was restored. When a URL or saved project named a county
    // that is not yet an option (list still populating), falling back to the
    // first option loaded Adams County's data for a Mesa County URL
    // (2026-09-23); the restored selection is re-applied once the list lands.
    if (window.HNAState.els.geoType.value === 'county' && !window.HNAState.els.geoSelect.value && !restoredGeoId){
      const firstOpt = window.HNAState.els.geoSelect.options[0];
      if (firstOpt) window.HNAState.els.geoSelect.value = firstOpt.value;
    }

    // ── HSA → WorkflowState sync ─────────────────────────────────────
    // Whenever the user changes the HNA dropdowns, write the new
    // selection back to WorkflowState so the Select Jurisdiction page
    // (and every other workflow step) stays in sync. Without this, HNA
    // is read-only — the user picks Adams on HNA, then revisits Select
    // Jurisdiction and the old/default selection is still showing.
    function _countyLabelFromFips(fips) {
      if (!fips) return null;
      const cfg = window.__HNA_GEO_CONFIG || {};
      const county = (cfg.counties || []).find(c => c && (c.geoid === fips || c.fips === fips));
      return county ? (county.label || county.name || null) : null;
    }

    function _syncJurisdictionToWorkflowState() {
      if (_regionFromCurrentSelect() || (window.HNAState.els.combineGeosToggle && window.HNAState.els.combineGeosToggle.checked)) return;
      var gt = window.HNAState.els.geoType.value;
      var gid = window.HNAState.els.geoSelect.value;
      if (!gid) return;
      var selOpt = window.HNAState.els.geoSelect.options[window.HNAState.els.geoSelect.selectedIndex];
      var label = selOpt ? selOpt.textContent : gid;
      var subtype = selOpt ? selOpt.getAttribute('data-subtype') : null;
      var realGeoType = gt === 'place' ? (subtype || 'place') : gt;
      try {
        if (window.WorkflowState && typeof window.WorkflowState.setJurisdiction === 'function') {
          var payload;
          if (realGeoType === 'county') {
            payload = {
              geoType: 'county',
              geoid: gid,
              name: label,
              countyFips: gid,
              countyName: label,
              fips: gid,
              type: 'county',
              displayName: null,
              placeGeoid: null
            };
          } else if (realGeoType === 'state') {
            payload = {
              geoType: 'state',
              geoid: '08',
              name: 'Colorado',
              countyFips: null,
              countyName: null,
              fips: '08',
              type: 'state',
              displayName: null,
              placeGeoid: null
            };
          } else {
            var contextCounty = window.HNAUtils.countyFromGeoid(realGeoType, gid);
            var contextCountyName = _countyLabelFromFips(contextCounty);
            payload = {
              geoType: realGeoType,
              geoid: gid,
              name: label,
              countyFips: contextCounty,
              countyName: contextCountyName,
              fips: contextCounty,
              type: 'city',
              displayName: label,
              placeGeoid: gid
            };
          }
          window.WorkflowState.setJurisdiction(payload);
        }
      } catch (e) {
        if (typeof console !== 'undefined' && console.warn) {
          console.warn('[HNA] WorkflowState sync failed:', e && e.message);
        }
      }
    }

    window.HNAState.els.geoType.addEventListener('change', ()=>{
      _initialLoadKey = null;
      buildSelect();
      _syncCombinedPanel();
      _syncJurisdictionToWorkflowState();
      _syncJurisdictionToUrl();
      update();
    });
    window.HNAState.els.geoSelect.addEventListener('change', () => {
      _syncJurisdictionToWorkflowState();
      _syncJurisdictionToUrl();
      // Skip only the deep-link helper's echo of the place init loaded (F9).
      const echo = _initialLoadKey !== null && _currentSelectKey() === _initialLoadKey;
      _initialLoadKey = null;
      if (echo) return;
      update();
    });
    window.HNAState.els.btnRefresh.addEventListener('click', update);
    window.HNAState.els.combineGeosToggle?.addEventListener('change', () => {
      _syncCombinedPanel();
      if (window.HNAState.els.combineGeosToggle.checked) _addCurrentCombinedMember();
      else _syncJurisdictionToWorkflowState();
      update();
    });
    window.HNAState.els.btnAddCombinedGeo?.addEventListener('click', () => {
      const added = _addCurrentCombinedMember();
      if (!added) return;
      if (window.HNAState.els.combineGeosToggle) window.HNAState.els.combineGeosToggle.checked = true;
      _syncCombinedPanel();
      update();
    });
    window.HNAState.els.btnClearCombinedGeos?.addEventListener('click', () => {
      window.HNAState.state.combinedMembers = [];
      _renderCombinedChips();
      update();
    });
    document.querySelectorAll('input[name="combinedGeoMode"]').forEach((radio) => {
      radio.addEventListener('change', () => {
        if (window.HNAState.els.combineGeosToggle && window.HNAState.els.combineGeosToggle.checked) update();
      });
    });
    window.HNAState.els.btnPdf?.addEventListener('click', exportPdf);
    window.HNAState.els.btnCsv?.addEventListener('click', ()=>{
      if (window.__HNA_exportCsv){ window.__HNA_exportCsv(); }
    });
    window.HNAState.els.btnJson?.addEventListener('click', ()=>{
      if (window.__HNA_exportJson){ window.__HNA_exportJson(); }
    });
    // F168 — Native Excel export with data tables + chart objects.
    document.getElementById('btnExcel')?.addEventListener('click', ()=>{
      if (window.__HNA_exportExcel){ window.__HNA_exportExcel(); }
    });

    _wireAssumptionControls();

    // Re-render charts on theme toggle
    document.addEventListener('theme:changed', ()=>{ update(); });
    document.addEventListener('nav:rendered', ()=>{ /* no-op */ });

    // Wire manual checkbox clicks in the compliance checklist to persistence module
    const checklistEl = document.getElementById('prop123Checklist');
    if (checklistEl && window.ComplianceChecklist) {
      checklistEl.addEventListener('change', (e) => {
        const chk = e.target;
        if (chk.type !== 'checkbox') return;
        const li = chk.closest('[data-storage-key]');
        if (!li) return;
        const itemId = li.getAttribute('data-storage-key');
        window.ComplianceChecklist.updateChecklistItem(itemId, chk.checked, {
          date: new Date().toISOString(),
        });
        // Update visible completion indicator
        const geoType = window.HNAState.els.geoType ? window.HNAState.els.geoType.value : 'county';
        const geoid   = window.HNAState.els.geoSelect ? window.HNAState.els.geoSelect.value : '';
        const completionEl = document.getElementById('checklistCompletionStatus');
        if (completionEl) {
          const allDone = window.ComplianceChecklist.isChecklistComplete(geoType, geoid);
          completionEl.textContent = allDone ? 'All items complete! ✅' : '';
          completionEl.style.display = allDone ? '' : 'none';
        }
        // Announce change to screen readers
        const announcer = document.getElementById('checklistAnnouncer');
        if (announcer) {
          announcer.textContent = window.ComplianceChecklist.getNextAction(geoType, geoid);
        }
      });
    }

    // Sync checklist state to compliance-dashboard.html on unload
    window.addEventListener('beforeunload', () => {
      if (window.ComplianceChecklist && window.HNAState.state.current && !_isMultiJurisdictionSelection(window.HNAState.state.current)) {
        window.ComplianceChecklist.broadcastChecklistChange({
          geoType: window.HNAState.state.current.geoType,
          geoid:   window.HNAState.state.current.geoid,
        });
      }
    });

    wireLayerToggles();
    wireScenarioControls();
    updateScenarioDescription();

    // Wire horizon toggle (10-year / 20-year)
    var horizonBtns = document.querySelectorAll('.horizon-btn');
    horizonBtns.forEach(function (btn) {
      btn.addEventListener('click', function () {
        horizonBtns.forEach(function (b) {
          b.classList.remove('horizon-btn--active');
          b.style.background = 'var(--bg2)';
          b.style.color = 'var(--muted)';
          b.style.fontWeight = '400';
        });
        btn.classList.add('horizon-btn--active');
        btn.style.background = 'var(--accent)';
        btn.style.color = '#fff';
        btn.style.fontWeight = '600';
        // Re-render projections with new horizon
        var countyFips = window.HNAUtils.countyFromGeoid(
          window.HNAState.els.geoType.value,
          window.HNAState.els.geoSelect.value
        );
        if (countyFips) {
          renderProjections(countyFips, {
            geoType: window.HNAState.els.geoType.value,
            geoid: window.HNAState.els.geoSelect.value
          });
        }
      });
    });

    // Record the place init is about to load, so its deep-link echo is skipped (F9).
    if (!unknownGeoid && !nothingChosen) _initialLoadKey = _currentSelectKey();
    ensureMap();
    // Nothing to load for an unknown geography, or when nothing was picked
    // (no address, no saved place); the waiting state says what to do.
    if (!unknownGeoid && !nothingChosen) update();
    else {
      if (window.HNARenderers.clearDecisionStrip) window.HNARenderers.clearDecisionStrip();
      if (window.HNARenderers.settleJurisdictionBanner) window.HNARenderers.settleJurisdictionBanner();
    }
  }


  window.HNAController = {
    init,
    update,
    whenSettled,
    updateSeq: function () { return _updateSeq; },
    isUpdating: function () { return _updating > 0; },
    renderProjections,
    applyAssumptions,
    buildNeedReconciliation,
    ensureMap,
    buildSelectForTest: buildSelect,
    syncJurisdictionToUrlForTest: _syncJurisdictionToUrl,
    wireAssumptionControlsForTest: _wireAssumptionControls,
  };

  window.__HNA_renderFastTrack = window.HNARenderers.renderFastTrackCalculatorSection;
  window.__HNA_generateComplianceReport  = window.HNAUtils.generateComplianceReport;
  window.__HNA_getJurisdictionCompliance = window.HNAUtils.getJurisdictionComplianceStatus;
  window.__HNA_calculateFastTrackTimeline = window.HNAUtils.calculateFastTrackTimeline;
  window.__HNA_renderProjectionChart    = window.HNARenderers.renderProjectionChart;
  window.__HNA_renderScenarioComparison = window.HNARenderers.renderScenarioComparison;
  window.__HNA_renderHouseholdDemand    = window.HNARenderers.renderHouseholdDemand;
  window.__HNA_PROJECTION_SCENARIOS     = window.HNAUtils.PROJECTION_SCENARIOS;
  window.__HNA_renderEmploymentTrend   = window.HNARenderers.renderEmploymentTrend;
  window.__HNA_renderWageTrend         = window.HNARenderers.renderWageTrend;
  window.__HNA_renderEconomicIndicators = window.HNARenderers.renderEconomicIndicators;
  window.__HNA_renderFmrPanel          = window.HNARenderers.renderFmrPanel;
  window.__HNA_renderChasAffordabilityGap = window.HNARenderers.renderChasAffordabilityGap;
  window.__HNA_fetchAcsProfileForTest = fetchAcsProfile;
  window.__HNA_fetchAcsS0801ForTest = fetchAcsS0801;
  window.__HNA_mergeExtendedForTest = mergeExtended;
  window.__HNA_buildCensusUrlForTest = _buildCensusUrl;
  window.__HNA_rentBurdenEvidenceForTest = _rentBurdenEvidence;
  window.__HNA_buildScenarioBuilderOverlayForTest = buildScenarioBuilderOverlay;

  if (document.readyState === 'loading'){
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
