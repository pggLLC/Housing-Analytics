/*!
 * js/deal-calculator-share.js  — F202
 *
 * Save / share / export utilities for the Deal Calculator.
 *
 * Three modes (mirrors the HNA pattern in js/hna-export.js):
 *   1. Copy share URL  — encode key inputs as URL params; user pastes to partner
 *                        who opens the page and sees the same scenario.
 *   2. Download PDF    — screenshot pages plus searchable report disclosures via jsPDF
 *                        (falls back to window.print() if libs unavailable).
 *   3. Deal file       — "Download deal file": structured snapshot of all inputs,
 *                        plus the computed outputs as displayed (null where
 *                        unavailable). "Open deal file" reloads one.
 *
 * Hydration: on DOMContentLoaded the script reads URL params and populates
 * matching <input>/<select> elements, then dispatches an `input` event so the
 * Deal Calc's existing listeners run their normal recalculate() chain. The
 * resolved utility allowance is restored separately as scenario state through
 * __DealCalc; it never writes to the recipient's Subject Project.
 *
 * The shareable inputs are read from the page (every form control whose id
 * starts with dc- or pf-), so a new input round-trips without an edit here.
 * auditInputs() accounts for every other control in <main>; see shareKeys().
 *
 * Tranches (multi-instance, dynamic) get a special compact encoding:
 *   ?tr=chfa_htf:500000:loan:3.0:30:100:current:5;prop123:250000:loan:0:30:0:accrued:8
 * Each ';' delimits a tranche; each ':' delimits one field:
 *   program : amount : mode : rate : term : cashflowPayPct : accrueMode : priority
 *   : loanType : maturity : ioYears : fundSource (federal | nonfederal | blank, #2160)
 *   : doh (DOH PR 3) : activity : status : state request (yes | no) (DOH PR 4)
 *   : Prop 123 route (pilot | open_round, Prop 123 rows only; #3534)
 *
 * Exposes window.__DealCalcShare with { copyLink, exportPdf, exportJson, openDealFile }.
 */
(function () {
  'use strict';

  // ── Inputs that round-trip via URL params ────────────────────────────
  // The shareable set is READ FROM THE PAGE, not hand-listed. A hand list
  // (SHARE_KEYS, F202-F221) silently dropped every input added after it was
  // written — the county selector, gross SF, the studio split column, the
  // ownership resale inputs, the methodology constants — so a recipient
  // opening an ownership share link saw every output as "—" while the sender
  // saw a max price and a gap. Now every <input>/<select>/<textarea> whose id
  // starts with one of SHARE_ID_PREFIXES is shared, and anything else inside
  // <main> must be accounted for in SHARE_EXCLUDED_CONTAINERS or
  // ATTR_SHARE_KEYS, or auditInputs() reports it (and
  // test/deal-calc-share-roundtrip.test.js fails).
  //
  // The URL param name is the DOM id with the "dc-" prefix stripped, so every
  // link produced by the old hand list still hydrates.
  var SHARE_ID_PREFIXES = /^(dc|pf)-/;

  // Radio groups are carried by ONE member (the first in DOM order, which is
  // the id the old hand list used: dc-mode-rental, dc-rate-9); _readVal /
  // _writeVal walk the group by name. The other members are not separate keys.

  // Controls inside <main> that are deliberately not shared, with the reason.
  var SHARE_EXCLUDED_CONTAINERS = [
    // Soft-funding tranche rows are id-less and multi-instance; they travel in
    // the compact `tr` param (see _readTranches / _applyTranches).
    { selector: '[data-tranche-id]', reason: 'soft-funding tranches travel in the `tr` param' },
    // Rent-vs-Buy is a separate market-context widget with its own defaults;
    // it feeds no Deal Calculator output.
    { selector: '#rvbCalculator', reason: 'Rent vs Buy widget is independent of the deal scenario' },
    // Residual land value tool (js/components/land-value-tool.js): its own
    // inputs and comps, reads nothing from and writes nothing to the calculator.
    { selector: '#landValueTool', reason: 'standalone land-value tool; feeds no Deal Calculator output' },
    // Quick estimate panel (js/deal-calculator-quick.js): each control mirrors a
    // dc- input that is shared, so the panel itself carries nothing.
    { selector: '#dcQuick', reason: 'quick estimate controls mirror shared dc- inputs' },
    // Development realism checklists: reading aids a user ticks, not modeled.

    { selector: '.devr-checkbox', reason: 'realism checklist ticks; not modeled by the calculator' }
  ];

  // Id-less controls that do drive an output, keyed by a data attribute. The
  // ownership resale picker is rebuilt on every recalculate, so it has no id.
  // Order matters on hydrate: the mechanism options depend on the subsidy type.
  var ATTR_SHARE_KEYS = [
    { param: 'resale-subsidy',   selector: '[data-resale-subsidy-type]' },
    { param: 'resale-mechanism', selector: '[data-resale-mechanism]' }
  ];

  function _isFormControl(el) {
    return el && /^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName) &&
      el.type !== 'button' && el.type !== 'submit' && el.type !== 'reset' && el.type !== 'file';
  }

  /** Every shareable id on the page, in DOM order, one per radio group. */
  function shareKeys() {
    var out = [];
    var seenGroups = {};
    Array.prototype.forEach.call(document.querySelectorAll('input[id], select[id], textarea[id]'), function (el) {
      if (!_isFormControl(el) || !SHARE_ID_PREFIXES.test(el.id)) return;
      if (_excludedBy(el)) return;
      if (el.type === 'radio') {
        if (!el.name || seenGroups[el.name]) return;
        seenGroups[el.name] = true;
      }
      out.push(el.id);
    });
    return out;
  }

  function _excludedBy(el) {
    for (var i = 0; i < SHARE_EXCLUDED_CONTAINERS.length; i++) {
      if (el.closest && el.closest(SHARE_EXCLUDED_CONTAINERS[i].selector)) return SHARE_EXCLUDED_CONTAINERS[i];
    }
    return null;
  }

  /**
   * Account for every form control in <main>: shared by id, shared by data
   * attribute, or excluded with a reason. `unaccounted` must be empty — a
   * control in it is one a share link would silently drop.
   */
  function auditInputs() {
    var scope = document.querySelector('main') || document.body;
    var keys = shareKeys();
    var keySet = {};
    keys.forEach(function (id) { keySet[id] = true; });
    var result = { shared: keys, sharedByAttr: [], excluded: [], unaccounted: [] };
    Array.prototype.forEach.call(scope.querySelectorAll('input, select, textarea'), function (el) {
      if (!_isFormControl(el)) return;
      var label = el.id || el.name || (el.outerHTML || '').slice(0, 80);
      if (el.id && keySet[el.id]) return;
      if (el.type === 'radio' && el.name) {
        var carrier = document.querySelector('input[type="radio"][name="' + el.name + '"]');
        if (carrier && keySet[carrier.id]) return;
      }
      for (var i = 0; i < ATTR_SHARE_KEYS.length; i++) {
        if (el.matches && el.matches(ATTR_SHARE_KEYS[i].selector)) { result.sharedByAttr.push(ATTR_SHARE_KEYS[i].param); return; }
      }
      var ex = _excludedBy(el);
      if (ex) { result.excluded.push({ control: label, reason: ex.reason }); return; }
      result.unaccounted.push(label);
    });
    return result;
  }

  // A share link carries the deal in the URL fragment, "#v=1&units=60&...".
  // The fragment never goes to the server: a full deal with its input sources
  // runs to about 30 KB, and in the query that drew HTTP 414 (URI Too Long)
  // from the live site on 2026-11-04, for Copy link and Open deal file alike.
  // Links made before then carry the deal in the query and still open.
  // window.DealCalcLinkParams (js/deal-calculator.js) reads both.
  var SHARE_HASH_PREFIX = 'v=1&';
  var LOCATION_ONLY_KEYS = ['geoid', 'fips', 'site-lat', 'site-lon'];
  function _linkParams() {
    if (window.DealCalcLinkParams) return window.DealCalcLinkParams(window.location);
    var h = String(window.location.hash || '').replace(/^#/, '');
    return new URLSearchParams(h.indexOf(SHARE_HASH_PREFIX) === 0 ? h.slice(SHARE_HASH_PREFIX.length) : window.location.search);
  }
  function _shareUrl(params) {
    return window.location.origin + window.location.pathname + '#' + SHARE_HASH_PREFIX + params.toString();
  }

  // The county a share link carries. deal-calculator.js reads this when the
  // county list finishes loading, so its own jurisdiction auto-select does not
  // overwrite the shared county (the list loads asynchronously, after hydrate).
  try {
    var _sharedCounty = _linkParams().get('county-select');
    if (_sharedCounty) window.__DealCalcSharedCounty = _sharedCounty;
  } catch (_) {}

  // ── DOM helpers ───────────────────────────────────────────────────────
  var _sharedProvenance = null;
  function _notifyInput(el, type) {
    var dispatch = function () { el.dispatchEvent(new Event(type, { bubbles: true })); };
    if (_sharedProvenance && window.InputProvenance) window.InputProvenance.withProgrammaticChange(dispatch);
    else dispatch(); // Older links retain their original edit-event behavior.
  }
  function _provenanceMap() {
    return window.InputProvenance ? window.InputProvenance.serialize(document.getElementById('dealCalcMount') || document) : null;
  }
  function _getEl(id) { return document.getElementById(id); }
  function _readVal(id) {
    var el = _getEl(id);
    if (!el) return null;
    if (el.type === 'checkbox') return el.checked ? '1' : '0';
    if (el.type === 'radio') {
      var checked = document.querySelector('input[name="' + el.name + '"]:checked');
      return checked ? checked.value : null;
    }
    return el.value;
  }
  // A value already in place is left alone: every write fires a full
  // recalculate, and a link now carries ~140 inputs, most at their defaults.
  // Writes run in page order, so "already in place" is judged after earlier
  // writes' side effects (e.g. the credit-rate radio resetting equity price).
  function _writeVal(id, raw) {
    var el = _getEl(id);
    if (!el || raw == null) return;
    if (el.type === 'checkbox') {
      var want = (raw === '1' || raw === 'true' || raw === true);
      if (el.checked === want) return;
      el.checked = want;
      _notifyInput(el, 'input');
      _notifyInput(el, 'change');
      return;
    }
    if (el.type === 'radio') {
      // F221 — Previously this set el.value = raw which mutated the value
      // attribute on a single radio, instead of selecting the radio whose
      // value matches. Find the matching member of the group and check it.
      // Escape backslashes before quotes so the value can't break out of the
      // CSS string literal (backslash-escaping order matters).
      var cssVal = String(raw).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      var match = document.querySelector('input[name="' + el.name + '"][value="' + cssVal + '"]');
      if (match && !match.checked) {
        match.checked = true;
        _notifyInput(match, 'input');
        _notifyInput(match, 'change');
      }
      return;
    }
    if (el.tagName === 'SELECT' && !_hasOption(el, raw)) {
      // Options loaded asynchronously (the county list waits for HUD FMR, the
      // unit-size standards for their JSON). Setting .value now would select
      // nothing, so wait for the option to appear.
      _whenOptionExists(function () { return _getEl(id); }, raw);
      return;
    }
    if (el.value === String(raw)) return;
    el.value = raw;
    // Fire the same events the user would have triggered by editing the
    // input. The Deal Calc listens for 'input' (and sometimes 'change');
    // dispatching both keeps the recalculate flow honest.
    _notifyInput(el, 'input');
    _notifyInput(el, 'change');
  }

  function _hasOption(sel, raw) {
    return Array.prototype.some.call(sel.options || [], function (o) { return o.value === String(raw); });
  }
  function _selectAndFire(sel, raw) {
    sel.value = raw;
    _notifyInput(sel, 'input');
    _notifyInput(sel, 'change');
    if (_sharedProvenance && window.InputProvenance) window.InputProvenance.restore(_sharedProvenance);
  }
  // Poll (100 ms, up to 15 s) for a select option that is populated later.
  function _whenOptionExists(getSel, raw, tries) {
    var sel = getSel();
    if (sel && _hasOption(sel, raw)) {
      if (sel.value !== String(raw)) _selectAndFire(sel, raw);
      return;
    }
    if ((tries || 0) >= 150) {
      console.warn('[DealCalc] shared value ' + raw + ' never became available; not applied');
      return;
    }
    setTimeout(function () { _whenOptionExists(getSel, raw, (tries || 0) + 1); }, 100);
  }

  // ── Tranche encode / decode ───────────────────────────────────────────
  // Tranches are rendered into rows with class .dc-tr-* — encode each row
  // as 8 colon-delimited fields, multiple rows joined by ';'.
  // Field order: program:amount:mode:rate:term:cfPay:accrue:priority
  function _readTranches() {
    var rows = document.querySelectorAll('[data-tranche-id]');
    if (!rows || !rows.length) return '';
    var out = [];
    rows.forEach(function (row) {
      var prog  = (row.querySelector('.dc-tr-prog') || {}).value || '';
      var amt   = (row.querySelector('.dc-tr-amount') || {}).value || '';
      var modeRadio = row.querySelector('.dc-tr-mode:checked');
      var mode  = modeRadio ? modeRadio.value : 'loan';
      var rate  = (row.querySelector('.dc-tr-rate') || {}).value || '';
      var term  = (row.querySelector('.dc-tr-term') || {}).value || '';
      var cfPay = (row.querySelector('.dc-tr-cfpay') || {}).value || '';
      var accrue = (row.querySelector('.dc-tr-accrue') || {}).value || '';
      var prio  = (row.querySelector('.dc-tr-priority') || {}).value || '';
      var type = (row.querySelector('.dc-tr-type') || {}).value;
      var maturity = (row.querySelector('.dc-tr-maturity') || {}).value;
      var io = (row.querySelector('.dc-tr-io') || {}).value;
      var fed = (row.querySelector('.dc-tr-fed') || {}).value || '';
      var doh = (row.querySelector('.dc-tr-doh') || {}).value || '';
      var activity = (row.querySelector('.dc-tr-activity') || {}).value || '';
      var status = (row.querySelector('.dc-tr-status') || {}).value || '';
      var state = (row.querySelector('.dc-tr-state') || {}).value || '';
      // Prop 123 route (Codex on #3534): only a Prop 123 row carries one.
      var fields = [prog, amt, mode, rate, term, cfPay, accrue, prio, type, maturity, io, fed, doh, activity, status, state];
      if (prog === 'prop123') fields.push((row.querySelector('.dc-tr-p123path') || {}).value || 'pilot');
      out.push(fields.join(':'));
    });
    return out.join(';');
  }
  function _applyTranches(encoded) {
    if (!encoded) return;
    var pairs = encoded.split(';');
    // Click "+ Add soft-funding tranche" until row count matches encoded
    // tranche count (starting from 1 pre-seeded row).
    var addBtn = _getEl('dc-add-tranche');
    if (addBtn) {
      var existingCount = document.querySelectorAll('[data-tranche-id]').length;
      for (var i = existingCount; i < pairs.length; i++) addBtn.click();
    }
    // Wait one tick so the freshly-added rows mount, then populate.
    setTimeout(function () {
      if (window.InputProvenance) {
        var host = document.getElementById('dc-soft-tranches');
        window.InputProvenance.apply(host);
      }
      var rows = document.querySelectorAll('[data-tranche-id]');
      pairs.forEach(function (s, idx) {
        var row = rows[idx];
        if (!row) return;
        var parts = s.split(':');
        var prog = parts[0], amt = parts[1], mode = parts[2], rate = parts[3];
        var term = parts[4], cfPay = parts[5], accrue = parts[6], prio = parts[7];
        function _setRowInput(sel, val) {
          var el = row.querySelector(sel);
          if (!el || val == null) return;
          el.value = val;
          _notifyInput(el, 'input');
          _notifyInput(el, 'change');
        }
        _setRowInput('.dc-tr-prog', prog);
        _setRowInput('.dc-tr-amount', amt);
        if (mode) {
          var modeEl = row.querySelector('.dc-tr-mode[value="' + mode + '"]');
          if (modeEl) { modeEl.checked = true; _notifyInput(modeEl, 'change'); }
        }
        _setRowInput('.dc-tr-rate', rate);
        _setRowInput('.dc-tr-term', term);
        _setRowInput('.dc-tr-cfpay', cfPay);
        if (accrue) {
          var accEl = row.querySelector('.dc-tr-accrue');
          if (accEl) { accEl.value = accrue; _notifyInput(accEl, 'change'); }
        }
        _setRowInput('.dc-tr-priority', prio);
        _setRowInput('.dc-tr-type', parts[8] === undefined ? (accrue === 'accrued' ? 'accrue_defer' : cfPay !== undefined && cfPay !== '' && Number(cfPay) < 100 ? 'cash_flow' : 'amortizing') : parts[8]);
        _setRowInput('.dc-tr-maturity', parts[9] === undefined ? term : parts[9]);
        _setRowInput('.dc-tr-io', parts[10] === undefined ? '2' : parts[10]);
        // #2160: links made before the federal-money field leave it at the program default.
        if (parts[11] !== undefined) _setRowInput('.dc-tr-fed', parts[11]);
        // DOH PR 3: links made before the DOH group keep the program's default group.
        if (parts[12] !== undefined) _setRowInput('.dc-tr-doh', parts[12]);
        // DOH PR 4: older links keep the whole-project default, pending, and the
        // program's state-request default.
        if (parts[13] !== undefined) _setRowInput('.dc-tr-activity', parts[13]);
        if (parts[14]) _setRowInput('.dc-tr-status', parts[14]);
        if (parts[15]) _setRowInput('.dc-tr-state', parts[15]);
        // Links made before the Prop 123 route keep the pilot award, the row's default.
        if (parts[16]) _setRowInput('.dc-tr-p123path', parts[16]);
      });
      if (_sharedProvenance && window.InputProvenance) window.InputProvenance.restore(_sharedProvenance);
    }, 80);
  }

  // ── Which inputs leave the page ───────────────────────────────────────
  // PC-2: an ownership export carries no tax-credit, basis, NOI or LIHTC-debt
  // input. What is rental-only is read from the page, not listed here: an
  // input inside a [data-dc-mode="rental"] container is one ownership mode
  // hides, so it is one an ownership export omits. A second list would drift
  // from the first; this cannot.
  function _dealMode() {
    var checked = document.querySelector('input[name="dc-deal-mode"]:checked');
    return checked && checked.value === 'ownership' ? 'ownership' : 'rental';
  }
  function _exportedKeys() {
    var keys = shareKeys();
    if (_dealMode() !== 'ownership') return keys;
    return keys.filter(function (id) {
      var el = _getEl(id);
      return !(el && el.closest && el.closest('[data-dc-mode="rental"]'));
    });
  }
  function _exportedTranches() {
    // The soft-funding stack is a LIHTC gap-filling stack (it sits in a
    // rental-only fieldset), so an ownership export carries none of it.
    return _dealMode() === 'ownership' ? '' : _readTranches();
  }

  // ── Serialize / hydrate ───────────────────────────────────────────────
  function _serialize() {
    var params = new URLSearchParams();
    _exportedKeys().forEach(function (id) {
      var v = _readVal(id);
      if (v == null) return;
      // An empty field is carried only when it differs from the page default
      // (the sender cleared a pre-filled value); otherwise the URL would carry
      // ~50 empty split-unit params for nothing.
      if (v === '') {
        var el = _getEl(id);
        if (!el || !('defaultValue' in el) || el.tagName === 'SELECT' || (el.defaultValue || '') === '') return;
      }
      params.set(id.replace(/^dc-/, ''), v);
    });
    ATTR_SHARE_KEYS.forEach(function (k) {
      var el = document.querySelector(k.selector);
      if (el && el.value) params.set(k.param, el.value);
    });
    var provenance = _provenanceMap();
    if (provenance) params.set('inputProvenance', JSON.stringify(provenance));
    var tr = _exportedTranches();
    if (tr) params.set('tr', tr);
    if (_dealMode() === 'rental' && window.__DealCalc && window.__DealCalc.getUtilityAllowanceMetadata) {
      params.set('utilityAllowance', JSON.stringify(window.__DealCalc.getUtilityAllowanceMetadata()));
      if (window.__DealCalc.getRentScheduleMetadata) params.set('rentSchedule', JSON.stringify(window.__DealCalc.getRentScheduleMetadata()));
    }
    // The place analysed, so the partner lands on the same basis-boost / county
    // context: the place named in this page's address first, else the saved
    // project's place, and that only when it lies in the county the inputs use.
    // A saved project elsewhere never rides along (Codex content QA C01,
    // 22 Nov 2026: a Hinsdale calculation's link named Mesa County).
    try {
      var picked = params.get('county-select');
      var U = window.JurisdictionUrlContext;
      var uctx = U && U.isUrlContextPresent && U.isUrlContextPresent() && U.resolveSync ? U.resolveSync() : null;
      // Where the page puts the kept place first (meta coho-place-order), it stands where the address would, but
      // only once its county is known, so a town is never sent with another county's inputs (Codex on HA #3023).
      var kctx = !uctx && U && U.leading ? U.leading() : null;
      var place = null;
      if (uctx && uctx.source === 'url') {
        place = { fips: uctx.fips, geoid: uctx.geoid, county: uctx.countyFips };
      } else if (kctx && kctx.source === 'kept') {
        if (kctx.countyFips) place = { fips: kctx.fips, geoid: kctx.geoid, county: kctx.countyFips };
      } else {
        var proj = window.WorkflowState && window.WorkflowState.getActiveProject &&
                   window.WorkflowState.getActiveProject();
        var jx = proj && (proj.jurisdiction || (proj.steps && proj.steps.jurisdiction));
        if (jx) place = { fips: jx.fips, geoid: jx.geoid,
          county: jx.countyFips || (jx.geoType === 'county' ? jx.geoid : null) || (String(jx.fips || '').length === 5 ? jx.fips : null) };
      }
      var five = function (v) { v = String(v || ''); return v ? ('08' + v.replace(/^08(?=\d{3}$)/, '').padStart(3, '0')).slice(-5) : null; };
      if (place && (!picked || !place.county || five(place.county) === five(picked))) {
        if (place.fips)  params.set('fips',  place.fips);
        if (place.geoid) params.set('geoid', place.geoid);
      }
    } catch (_) {}
    return params;
  }
  function _hydrate() {
    var params = _linkParams();
    if (!Array.from(params.keys()).length) return;  // no params, nothing to do
    // A link that only names a place or a site point (Market Analysis's "Open the Deal Calculator", Compare Sites)
    // is not a shared scenario: deal-calculator.js reads those itself, and treating them as one would switch the
    // rent schedule to a manual grid and drop the Subject Project's homes (Codex review of #2982).
    if (Array.from(params.keys()).every(function (k) { return LOCATION_ONLY_KEYS.indexOf(k) !== -1; })) return;
    if (window.__DealCalc && window.__DealCalc.beginSharedScenario) window.__DealCalc.beginSharedScenario();
    try { _sharedProvenance = JSON.parse(params.get('inputProvenance')); } catch (_) { _sharedProvenance = null; }
    // Cost lines saved before the DOH layout load into the DOH lines that hold them.
    var cbm = window.DealCostBasis;
    if (cbm && cbm.legacyCostFields) {
      var legacy = cbm.legacyCostFields(function (key) { return params.has(key) ? params.get(key) : null; });
      Object.keys(legacy).forEach(function (key) { params.set(key, legacy[key]); });
    }
    var obm = window.DealOperatingBudget;
    if (obm && obm.legacyOperatingFields) {
      var legacyOp = obm.legacyOperatingFields(function (key) { return params.has(key) ? params.get(key) : null; });
      Object.keys(legacyOp).forEach(function (key) { params.set(key, legacyOp[key]); });
      if (obm.legacyOperatingProvenance) _sharedProvenance = obm.legacyOperatingProvenance(_sharedProvenance, legacyOp);
    }
    shareKeys().forEach(function (id) {
      var key = id.replace(/^dc-/, '');
      if (params.has(key)) _writeVal(id, params.get(key));
    });
    if (window.__DealCalc && window.__DealCalc.setSharedUtilityAllowance) {
      var allowance = null;
      if (params.has('utilityAllowance')) {
        try { allowance = JSON.parse(params.get('utilityAllowance')) || {}; } catch (_) { allowance = {}; }
      }
      window.__DealCalc.setSharedUtilityAllowance(allowance, {
        countyFips: params.get('county-select'), regime: params.get('rent-limit-regime')
      });
    }
    if (window.__DealCalc && window.__DealCalc.setSharedRentSchedule) {
      var schedule = null;
      if (params.has('rentSchedule')) {
        try { schedule = JSON.parse(params.get('rentSchedule')) || {}; } catch (_) { schedule = {}; }
      } else if (params.get('mode-rental') !== 'ownership') {
        // Legacy links carried a manual grid. Preserve it and the D2 allowance lookup.
        // A For-sale deal file carries no rent schedule because it leaves rental inputs out (PC-2), not because it
        // is a legacy grid: its rental side keeps the page's own mix, as on a fresh page (release check 2 Dec 2026).
        var preference = _getEl('dc-unit-mix-source');
        if (preference) preference.value = 'manual';
      }
      window.__DealCalc.setSharedRentSchedule(schedule, {
        countyFips: params.get('county-select'), regime: params.get('rent-limit-regime')
      });
    }
    if (window.__DealCalc && window.__DealCalc.endSharedScenario) window.__DealCalc.endSharedScenario();
    // Verify after values and independently loaded sources have settled. Late
    // source loads re-check the claim when their own markData call runs.
    if (_sharedProvenance && window.InputProvenance) window.InputProvenance.restore(_sharedProvenance);
    if (params.has('tr')) _applyTranches(params.get('tr'));
    // The resale picker is re-rendered by each recalculate, so it is looked up
    // afresh for each key, after the id-keyed inputs have settled.
    ATTR_SHARE_KEYS.forEach(function (k) {
      if (!params.has(k.param)) return;
      _whenOptionExists(function () { return document.querySelector(k.selector); }, params.get(k.param));
    });
    // Surface that the scenario came from a URL so the user knows it's not
    // their saved defaults.
    var opened = null;
    try { opened = sessionStorage.getItem(OPENED_KEY); sessionStorage.removeItem(OPENED_KEY); } catch (_) { opened = null; }
    setTimeout(function () {
      _showShareToast(opened ? 'Opened ' + opened + ' ✓' : 'Scenario hydrated from URL ✓', 'info');
    }, 200);
  }

  // ── Toast (matches HNA pattern) ───────────────────────────────────────
  function _showShareToast(message, level) {
    var existing = document.getElementById('dc-share-toast');
    if (existing) existing.remove();
    var toast = document.createElement('div');
    toast.id = 'dc-share-toast';
    var bg = level === 'warn' ? 'var(--warn-dim, #fef3c7)' :
             level === 'info' ? 'var(--accent-dim, #d1f0ed)' :
             'var(--good-dim, #d1fae5)';
    var color = level === 'warn' ? 'var(--warn, #a84608)' :
                level === 'info' ? 'var(--accent, #096e65)' :
                'var(--good, #047857)';
    toast.style.cssText = 'position:fixed;bottom:20px;left:50%;transform:translateX(-50%);' +
      'background:' + bg + ';color:' + color + ';padding:10px 18px;border-radius:8px;' +
      'box-shadow:0 4px 12px rgba(0,0,0,.15);font-weight:600;font-size:.88rem;z-index:9999;' +
      'border:1px solid currentColor;opacity:0;transition:opacity .2s';
    toast.textContent = message;
    document.body.appendChild(toast);
    setTimeout(function () { toast.style.opacity = '1'; }, 10);
    setTimeout(function () {
      toast.style.opacity = '0';
      setTimeout(function () { toast.remove(); }, 250);
    }, 2400);
  }

  // ── Public — Copy share link ──────────────────────────────────────────
  function copyLink() {
    try {
      var url = _shareUrl(_serialize());
      // Update browser bar so the user sees the encoded state too
      try { window.history.replaceState(null, '', url); } catch (_) {}
      // Copy to clipboard
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(url).then(function () {
          _showShareToast('Share link copied to clipboard ✓');
        }).catch(function () {
          _fallbackCopy(url);
        });
      } else {
        _fallbackCopy(url);
      }
    } catch (e) {
      console.warn('[DealCalc] share copy failed', e);
      _showShareToast('Copy failed — see console', 'warn');
    }
  }
  function _fallbackCopy(text) {
    var ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    try {
      document.execCommand('copy');
      _showShareToast('Share link copied ✓');
    } catch (_) {
      _showShareToast('Copy failed — link is in the URL bar', 'warn');
    }
    ta.remove();
  }

  // ── Outputs carried in the JSON export ──────────────────────────────
  // The figures a reader acts on, per mode. Values are the text the page
  // displays ("$291,723", "1.15x"); an output the page shows as "—", leaves
  // empty, hides, or does not render is null — never 0, which would read as
  // a computed zero (AGENTS.md: an unmeasurable quantity is null).
  // Ownership exports carry no rental output (PC-2).
  // ── Public — Download deal file (the Export JSON snapshot) ──────────────────────────────────────────────
  function buildReportMeta(result) {
    return window.DealCalculatorReportMeta ? window.DealCalculatorReportMeta.buildReportMeta(result)
      : { unavailableReason: 'The report metadata module is unavailable.' };
  }
  // The lender schedules as the engine computed them (construction draws, conversion test, the lender's 15-year
  // budget and its stress cases, reserves, soft loans, exit paths) and CHFA's operating minimums, unrounded, with
  // each part's own reason when it cannot be computed. They are a member tool on the public site (HA #3019), so a
  // file made there carries a reason in their place, not the figures; the member site's files carry them.
  var LENDER_MEMBER_ONLY = 'The lender schedules are a member tool. Open this deal file on the member site to see and export them.';
  function lenderSchedules(result) {
    if (window.DcMemberGate && window.DcMemberGate.memberOnly && window.DcMemberGate.memberOnly()) {
      return { schedules: null, chfaMinimums: null, unavailableReason: LENDER_MEMBER_ONLY };
    }
    var s = result && result.schedules;
    if (!s) return { schedules: null, chfaMinimums: null, unavailableReason: 'The lender schedules are unavailable: the deal calculation did not finish.' };
    return { schedules: s, chfaMinimums: (result.costBasis && result.costBasis.chfaMinimums) || null, unavailableReason: null };
  }
  // The lender schedules' headline figures, as CSV rows after the outputs: one row each, the value unrounded,
  // empty with a reason when it cannot be computed (never 0).
  function lenderRows(ls) {
    var rows = [];
    function slug(t, i) { var k = String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, ''); return k || String(i + 1); }
    function money(v) { return (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US'); }
    // reason: the schedule's own validation reason; when it is given the figure was rejected, so it is withheld even
    // if a number was computed (Codex P2 on #3167). none: what an empty value means when there is no reason.
    function add(key, v, style, reason, none) {
      var ok = !reason && typeof v === 'number' && isFinite(v);
      reason = ok ? '' : (reason || none || 'Not computed for this deal.');
      rows.push(['lender.' + key, ok ? v : '', ok ? (style === 'ratio' ? v.toFixed(3) + 'x' : style === 'month' ? 'Month ' + v : style === 'year' ? 'Year ' + v : money(v)) : 'Unavailable — ' + reason, reason]);
    }
    if (!ls || !ls.schedules) { add('schedules', null, null, ls && ls.unavailableReason); return rows; }
    var s = ls.schedules, d = s.draw || {}, cv = s.conversion || {}, b = s.budget || {}, st = s.stress || {}, rs = s.reserves || {}, ex = s.exit || {};
    add('peakConstructionLoan', d.peakBalance, null, d.reason); add('peakMonth', d.peakMonth, 'month', d.reason);
    add('constructionInterest', d.totalInterest, null, d.reason); add('constructionInterestVsBudget', d.interestVsBudget, null, d.reason);
    (cv.cases || []).forEach(function (c, i) {
      add('conversion.' + slug(c.label, i) + '.permanentLoan', c.permanent, null, cv.reason || c.reason);
      add('conversion.' + slug(c.label, i) + '.netShort', c.netShort, null, cv.reason || c.reason);
    });
    add('budget.lowestDscr', b.lowestDscr, 'ratio', b.coverageReason || b.reason); add('budget.lowestYear', b.lowestYear, 'year', b.coverageReason || b.reason);
    (st.cases || []).forEach(function (c, i) { add('stress.' + slug(c.label, i) + '.lowestDscr', c.lowestDscr, 'ratio', c.reason || st.reason); });
    var rep = rs.replacement || {};
    add('reserves.replacementFirstShortYear', rep.firstShort, 'year', rep.reason, rep.rows ? 'The replacement reserve never runs short.' : null);
    (ex.capRange || []).forEach(function (c, i) {
      var at = 'exit.cap' + (typeof c.cap === 'number' ? (c.cap * 100).toFixed(2).replace('.', '_') + 'pct' : String(i + 1));
      // A case's own reason (debt at the exit unknown) leaves its value standing, as the panel shows it.
      add(at + '.value', c.value, null, ex.reason || ex.valueReason, c.reason);
      add(at + '.afterDebt', c.afterDebt, null, ex.reason || ex.valueReason, c.reason);
    });
    var mp = ex.minimumPrice || {}, rf = ex.refinance || {}, hd = ex.hold || {};
    add('exit.minimumPrice', mp.price, null, ex.reason || mp.reason); add('exit.refinanceCashOut', rf.cashOut, null, ex.reason || rf.reason);
    add('exit.holdCashFlow', hd.cumulativeCashFlow, null, ex.reason || hd.reason);
    return rows;
  }
  function buildSnapshot() {
    var result = window.__DealCalc && window.__DealCalc.getResult ? window.__DealCalc.getResult() : null;
    var snapshot = {
      exportedAt: new Date().toISOString(),
      dealMode: _dealMode(),
      // The share link's own fragment form: the query form drew HTTP 414 (Codex delta check D1).
      url: _shareUrl(_serialize()),
      inputProvenance: _provenanceMap(),
      reportMeta: buildReportMeta(result),
      // The mortgage rate's basis: placeholder (the page's 6.50%, not sourced) until the Treasury hint or a person
      // writes the field; the reason says whether the Treasury rate failed to load.
      permRate: window.__DealCalc && window.__DealCalc.getPermRateStatus ? window.__DealCalc.getPermRateStatus() : null,
      inputs: {},
      tranches: [],
      // Added after `inputs`; importers that read only inputs/tranches are
      // unaffected. Unrounded values, presentation and reasons travel together.
      outputs: window.__DealCalc && window.__DealCalc.getOutputRecords
        ? window.__DealCalc.getOutputRecords(result, _dealMode()) : {}
    };
    if (snapshot.dealMode === 'rental') {
      snapshot.loanObligations = result ? result.obligations : null;
      snapshot.debtCoverage = result ? result.coverage : null;
      // DOH's Permanent Financing Sources view, as displayed.
      snapshot.permanentFinancing = window.__DealCalc && window.__DealCalc.getPermanentFinancing
        ? window.__DealCalc.getPermanentFinancing() : null;
      snapshot.dohSchedules = window.__DealCalc && window.__DealCalc.getDohSchedules
        ? window.__DealCalc.getDohSchedules() : null;
      snapshot.rentLimits = window.__DealCalc ? window.__DealCalc.getRentLimitsMetadata() : null;
      snapshot.rentSchedule = window.__DealCalc && window.__DealCalc.getRentScheduleMetadata ? window.__DealCalc.getRentScheduleMetadata() : null;
      snapshot.utilityAllowance = window.__DealCalc && window.__DealCalc.getUtilityAllowanceMetadata
        ? window.__DealCalc.getUtilityAllowanceMetadata() : { applied: false, reason: 'subject_project_unavailable' };
      snapshot.lenderSchedules = lenderSchedules(result);
      // The gap-filler box's suggestions, as shown: never counted in the outputs above (null when the box is hidden).
      snapshot.suggestedSources = window.__DealCalc && window.__DealCalc.getGapFillers ? window.__DealCalc.getGapFillers() : null;
    }
    _exportedKeys().forEach(function (id) {
      var v = _readVal(id);
      if (v != null) snapshot.inputs[id.replace(/^dc-/, '')] = v;
    });
    ATTR_SHARE_KEYS.forEach(function (k) {
      var el = document.querySelector(k.selector);
      if (el && el.value) snapshot.inputs[k.param] = el.value;
    });
    var trStr = _exportedTranches();
    if (trStr) {
      snapshot.tranches = trStr.split(';').map(function (s) {
        var p = s.split(':');
        return {
          program: p[0], amount: p[1], mode: p[2], rate: p[3], term: p[4],
          cashflowPayPct: p[5], accrueMode: p[6], priority: p[7], loanType: p[8], maturity: p[9], ioYears: p[10],
          fundSource: p[11] || null, doh: p[12] === undefined ? null : p[12],
          activity: p[13] || null, status: p[14] || null, stateRequest: p[15] ? p[15] === 'yes' : null,
          pathway: p[16] || null
        };
      });
    }
    return snapshot;
  }

  // The deal file keeps `url` in the query form ("?units=60&..."): it is read
  // as data by the importers (dealFileQuery, the Deal workbook, Submittal
  // review), never fetched, so its length costs nothing.
  // The deal file is this snapshot. Its `url` query is the deal: Open deal
  // file, Deal workbook and Submittal review all reload from it, and the
  // results are recomputed on opening, never read back from the file.
  function exportJson() {
    try {
      var snapshot = buildSnapshot();
      var blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
      var a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = 'deal-' + snapshot.exportedAt.slice(0, 10) + '.coho.json';
      document.body.appendChild(a);
      a.click();
      setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
      _showShareToast('Deal file downloaded ✓');
    } catch (e) {
      console.warn('[DealCalc] JSON export failed', e);
      _showShareToast('Deal file download failed — see console', 'warn');
    }
  }

  // ── Public — Open deal file ───────────────────────────────────────────
  // The calculator settings a deal file carries, or null when it is not one.
  function dealFileQuery(snap) {
    if (!snap || typeof snap !== 'object' || !snap.inputs || typeof snap.inputs !== 'object' || typeof snap.url !== 'string') return null;
    var u;
    try { u = new URL(snap.url, window.location.href); } catch (_) { return null; }
    // Saved on either calculator page: the rental one or the for-sale one (rent or own, 4 Dec 2026).
    if (!/(^|\/)(deal|for-sale)-calculator(\.html)?$/.test(u.pathname)) return null;
    var hash = u.hash.replace(/^#/, '');
    var query = hash.indexOf(SHARE_HASH_PREFIX) === 0 ? hash.slice(SHARE_HASH_PREFIX.length) : u.search.replace(/^\?/, '');
    return query ? query : null;
  }
  var OPENED_KEY = 'dc-opened-deal-file';
  var MAX_FILE_BYTES = 5 * 1024 * 1024;
  // Reloads this page with the file's settings, so the deal opens exactly as a
  // share link does, on this address (the public site or the member site).
  function openDealFile(file) {
    if (!file) return Promise.resolve(false);
    if (file.size > MAX_FILE_BYTES) { _showShareToast('That file is too large to be a deal file.', 'warn'); return Promise.resolve(false); }
    return file.text().then(function (text) {
      var snap = null;
      try { snap = JSON.parse(text); } catch (_) { snap = null; }
      var query = dealFileQuery(snap);
      if (!query) { _showShareToast('That file is not a Deal Calculator deal file.', 'warn'); return false; }
      try { sessionStorage.setItem(OPENED_KEY, file.name); } catch (_) { /* toast falls back to the share-link wording */ }
      // Reload with the deal in the fragment, which the server never sees
      // (in the query a full deal drew HTTP 414). Only the fragment would
      // change, which does not reload by itself, so reload explicitly.
      window.history.replaceState(null, '', window.location.pathname + '#' + SHARE_HASH_PREFIX + query);
      window.location.reload();
      return true;
    }, function () {
      _showShareToast('That file could not be read.', 'warn');
      return false;
    });
  }

  // The CSV's leading rows, in the same four columns (audit CP-J01, 17 Dec 2026: a saved CSV named no place, no
  // input and no source, so it could not be tied to a deal or a date). The place, the deal type and when it was made;
  // every input the deal file holds; and each dated source the inputs were read from. The output rows follow,
  // unchanged, so a reader keyed on the metric column finds every one where it was.
  function contextRows(snapshot) {
    var sel = document.getElementById('dc-county-select');
    var county = sel && sel.selectedIndex > 0 ? sel.value : '';
    var rows = [
      ['context.place', county, _reportPlace(), county ? '' : 'No county picked.'],
      ['context.dealType', snapshot.dealMode, snapshot.dealMode === 'ownership' ? 'For-sale ownership deal' : 'Rental (LIHTC) deal', ''],
      ['context.exportedAt', snapshot.exportedAt, new Date(snapshot.exportedAt).toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }), ''],
      ['context.link', snapshot.url, 'Opens this deal in the calculator', '']
    ];
    Object.keys(snapshot.inputs).forEach(function (key) {
      var el = document.getElementById('dc-' + key), shown = '';
      if (el && el.tagName === 'SELECT' && el.selectedIndex > -1 && el.options[el.selectedIndex]) shown = el.options[el.selectedIndex].text.replace(/\s+/g, ' ').trim();
      rows.push(['input.' + key, snapshot.inputs[key], shown, '']);
    });
    // The rate row says when it is the page's placeholder, not a sourced rate (release check, 31 Dec 2026).
    var pr = snapshot.permRate;
    if (snapshot.dealMode === 'rental' && pr && pr.placeholder) {
      rows.push(['input.rate.basis', 'placeholder', 'Mortgage rate ' + (pr.value != null ? pr.value.toFixed(2) + '%' : '') + ': placeholder, not sourced', pr.reason || '']);
    }
    var meta = snapshot.reportMeta || {};
    (meta.sources || []).forEach(function (src, i) {
      var dated = [src.vintage, src.effectiveDate ? 'effective ' + src.effectiveDate : '', src.geography].filter(Boolean).join(' · ');
      rows.push(['source.' + (i + 1), src.sourceUrl || '', [src.source, dated].filter(Boolean).join(' · ') +
        (src.fields && src.fields.length ? ' (used for: ' + src.fields.map(function (x) { return x.definition; }).join('; ') + ')' : ''),
        src.vintage || src.effectiveDate ? '' : 'The source gives no date.']);
    });
    // The PDF says so when no field has a confirmed source; the CSV must say the same, not go silent.
    if (meta.unavailableReason || !(meta.sources && meta.sources.length)) {
      rows.push(['source.unavailable', '', '', meta.unavailableReason || 'No source-confirmed fields are available.']);
    }
    return rows;
  }
  // The gap-filler suggestions as text lines, one per source, each saying it is not counted. [] when there are none.
  function _money(v) { return (v < 0 ? '-$' : '$') + Math.round(Math.abs(v)).toLocaleString('en-US'); }
  // What the if-awarded figure counts (paul's card, 31 Dec 2026): a state credit entered but not yet awarded too.
  function ifWhat(ss) { return ss && ss.statePending ? 'the sources that fit, and any entered but not yet awarded' : 'the sources that fit'; }
  function suggestedLines(ss) {
    if (!ss || !ss.rows || !ss.rows.length) return [];
    var lines = ss.rows.map(function (r) { return (r.fitLabel || r.fit) + '. ' + r.source + ': ' + r.text + (r.url ? ' ' + r.url : ''); });
    if (ss.gapWithFits != null) lines.push('Gap if these come through (' + ifWhat(ss) + '): ' + (Math.abs(ss.gapWithFits) < 1000 ? 'covered' : ss.gapWithFits > 0 ? _money(ss.gapWithFits) : _money(-ss.gapWithFits) + ' overfunded') +
      (ss.stateCreditPrice ? ', counting the state credit as awarded at $' + Number(ss.stateCreditPrice).toFixed(2) : '') + '. This is not the deal\u2019s gap: none of them is counted.');
    if (ss.rules) lines.push(ss.rules);
    return lines;
  }
  function suggestedRows(ss) {
    if (!ss || !ss.rows || !ss.rows.length) return [];
    var out = [['suggested.note', 'not counted', ss.note, '']];
    ss.rows.forEach(function (r) {
      out.push(['suggested.' + r.key, r.amount != null ? r.amount : (r.annualCredit != null ? r.annualCredit : ''),
        (r.fitLabel || r.fit) + '. ' + r.source + (r.annualCredit != null ? ' (a year)' : '') + ': ' + r.text + ' Not counted.', '']);
    });
    if (ss.gapWithFits != null) out.push(['suggested.gapWithFits', ss.gapWithFits, 'Gap if these come through (' + ifWhat(ss) + '); not counted in the funding gap', '']);
    return out;
  }
  // The report's sections, with the suggested sources last: the PDF says, as the CSV and JSON do, that none is counted.
  function reportSectionsFor(snapshot) {
    var sections = reportSections(snapshot.reportMeta), lines = suggestedLines(snapshot.suggestedSources);
    if (!lines.length) return sections;
    return sections.concat([{ key: 'suggested-sources', heading: 'Usual gap fillers (suggested, not counted)',
      entries: [snapshot.suggestedSources.note].concat(lines).map(function (t) { return { text: t, fieldIds: [] }; }) }]);
  }
  function buildCsv(snapshot) {
    snapshot = snapshot || buildSnapshot();
    function cell(value) { return '"' + String(value == null ? '' : value).replace(/"/g, '""') + '"'; }
    var rows = [['metric', 'value', 'display', 'unavailable_reason']].concat(contextRows(snapshot));
    Object.keys(snapshot.outputs).forEach(function (key) {
      var output = snapshot.outputs[key];
      rows.push([key, output.value, output.display, output.unavailableReason]);
    });
    if (snapshot.dealMode === 'rental') rows = rows.concat(lenderRows(snapshot.lenderSchedules));
    if (snapshot.dealMode === 'rental') rows = rows.concat(suggestedRows(snapshot.suggestedSources));
    // The middle-income credit's limits, beside its equity row (Codex audit #3273).
    var mi = snapshot.reportMeta && snapshot.reportMeta.mihtc;
    if (snapshot.dealMode === 'rental' && mi) {
      if (mi.counted === false) rows.push(['mihtc_counted', 'no', 'Not counted in the sources', mi.notCountedReason || '']);
      rows.push(['mihtc_conditional', mi.conditional ? 'yes' : 'no', mi.conditional ? 'Could not be requested as it stands' : 'Screening estimate', '']);
      mi.limits.forEach(function (line, i) { rows.push(['mihtc_limit_' + (i + 1), '', line, '']); });
    }
    return rows.map(function (row) { return row.map(cell).join(','); }).join('\r\n') + '\r\n';
  }
  function exportCsv() {
    var blob = new Blob([buildCsv()], { type: 'text/csv;charset=utf-8' });
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = 'deal-calculator-outputs.csv';
    document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 1500);
    _showShareToast('CSV downloaded ✓');
  }

  function reportSections(report) {
    return report.unavailableReason
      ? [{ key: 'unavailable', heading: 'Report disclosures', entries: [{ text: 'unavailable — ' + report.unavailableReason, fieldIds: [] }] }]
      : window.DealCalculatorReportMeta.sections(report);
  }
  function printReport(report, sections) {
    var id = 'dc-print-report-meta', block = document.getElementById(id);
    if (!block) {
      block = document.createElement('section'); block.id = id;
      document.body.appendChild(block);
      var style = document.createElement('style');
      style.textContent = '#' + id + '{display:none} @media print { #' + id +
        '{display:block!important;break-before:page;color:#000;background:#fff;font:11pt/1.4 sans-serif}' +
        '#' + id + ' h2{break-after:avoid} #' + id + ' p{white-space:pre-wrap;overflow-wrap:anywhere;break-inside:auto} }';
      document.head.appendChild(style);
    }
    block.replaceChildren();
    (sections || reportSections(report)).forEach(function (section) {
      var heading = document.createElement('h2'); heading.textContent = section.heading; block.appendChild(heading);
      (section.entries.length ? section.entries : [{ text: section.empty }]).forEach(function (entry) {
        var paragraph = document.createElement('p'); paragraph.textContent = entry.text; block.appendChild(paragraph);
      });
    });
    window.print();
  }
  // footerSpace: room kept free at the foot of each page for a page footer (the deal report has one).
  function appendReportPages(pdf, report, footerSpace, sections) {
    var margin = 40, pageW = pdf.internal.pageSize.getWidth(), pageH = pdf.internal.pageSize.getHeight();
    var bottom = pageH - margin - (footerSpace || 0);
    var y = margin;
    pdf.addPage();
    function write(text, size) {
      pdf.setFontSize(size);
      // Standard PDF fonts do not cover these mathematical Unicode glyphs.
      var printable = String(text).replace(/[‐‑‒–—−]/g, '-').replace(/≤/g, '<=').replace(/≥/g, '>=');
      pdf.splitTextToSize(printable, pageW - margin * 2).forEach(function (line) {
        if (y + size > bottom) { pdf.addPage(); y = margin; }
        pdf.text(line, margin, y); y += size * 1.4;
      });
      y += 8;
    }
    (sections || reportSections(report)).forEach(function (section) {
      if (y + 50 > bottom) { pdf.addPage(); y = margin; }
      write(section.heading, 14);
      (section.entries.length ? section.entries : [{ text: section.empty }]).forEach(function (entry) { write(entry.text, 10); });
    });
  }

  // The project's town, when the deal has one: the town the share link names (_serialize keeps a place only when it
  // lies in the county the inputs use), by name. '' for a county deal. The report names the town as the place and
  // the county as the rent and income limits' area, as the page's step bar and banner do (QA F1, Codex on HA #3272).
  function _reportTown() {
    try {
      var g = String(_serialize().get('geoid') || '');
      if (!/^08\d{5}$/.test(g)) return '';
      var name = '';
      var w = window.LabStep && window.LabStep.working && window.LabStep.working();
      if (w && w.geoid === g && w.label && w.label !== g) name = w.label;
      var U = window.JurisdictionUrlContext, c = !name && U && U.resolveSync ? U.resolveSync() : null;
      if (c && (c.placeGeoid === g || c.geoid === g) && c.displayName) name = c.displayName;
      if (!name && window.LabStep && window.LabStep.nameFor) name = window.LabStep.nameFor(g);
      return String(name || '').replace(/\s*\((city|town|CDP|city and county)\)\s*$/i, '').trim();
    } catch (_) { return ''; }
  }
  // The place as a reader says it: the town and its county, or the county alone, without the HUD area suffix.
  function _reportPlace() {
    var sel = document.getElementById('dc-county-select');
    var t = sel && sel.selectedIndex > 0 && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
    var county = t ? t.split(/\s+[-–—]\s+/)[0] : '';
    var town = county ? _reportTown() : '';
    return county ? (town ? town + ', ' + county : county) : 'the selected county';
  }
  // The report's second line: place, deal type and when it was made.
  function _reportSubtitle() {
    var parts = [];
    var sel = document.getElementById('dc-county-select');
    var county = sel && sel.selectedIndex > 0 && sel.options[sel.selectedIndex] ? sel.options[sel.selectedIndex].text : '';
    var town = county ? _reportTown() : '';
    parts.push(county ? (town ? town + ' (rent and income limits: ' + county + ')' : county) : 'No county picked');
    parts.push(_dealMode() === 'ownership' ? 'For-sale ownership deal' : 'Rental (LIHTC) deal');
    parts.push('Made ' + new Date().toLocaleString('en-US', { year: 'numeric', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' }));
    return parts.join('  |  ');
  }

  // ── Public — Export PDF (deal report; page picture, then print, as fallbacks) ─────────
  async function exportPdf(filename) {
    var outFile = filename || 'deal-calculator-scenario.pdf';
    var btn = document.getElementById('dc-share-pdf');
    var snapshot;
    try {
      if (btn) btn.disabled = true;
      // The PDF libraries load on the first press (js/components/lazy-libs.js); if they cannot, print below.
      // The deal is read after the wait, so the report and DealReportPdf's own read of the result are one deal
      // even if an input changes while the libraries load (Codex P2, #3219).
      if (window.CohoLazy && (!window.jspdf || !window.html2canvas)) {
        _showShareToast('Getting the PDF ready…', 'info');
        try { await window.CohoLazy.load('pdf'); } catch (_) { /* the check below falls back to print */ }
      }
      snapshot = buildSnapshot();
      if (!window.jspdf || (!window.DealReportPdf && !window.html2canvas)) {
        _showShareToast('PDF libs not loaded — using print dialog', 'warn');
        printReport(snapshot.reportMeta, reportSectionsFor(snapshot));
        return;
      }
      _showShareToast('Generating PDF…', 'info');
      var jsPDF = window.jspdf.jsPDF;
      var node = document.querySelector('main') || document.body;
      // The deal report: the page written out as text and real tables
      // (js/deal-report-pdf.js). The page picture below is the fallback.
      if (window.DealReportPdf) {
        try {
          var report = (await window.DealReportPdf.build(jsPDF, {
            title: 'Deal Calculator report',
            subtitle: _reportSubtitle(),
            place: _reportPlace(),
            link: snapshot.url,
            snapshot: snapshot,
            sections: reportSectionsFor(snapshot)
          })).pdf;
          if (snapshot.rentLimits && typeof report.setProperties === 'function') {
            report.setProperties({ title: 'Deal Calculator report', subject: JSON.stringify({ rentLimits: snapshot.rentLimits, utilityAllowance: snapshot.utilityAllowance, rentSchedule: snapshot.rentSchedule }) });
          }
          window.DealReportPdf.finish(report, 'COHO Analytics Deal Calculator report');
          report.save(outFile);
          _showShareToast('PDF downloaded ✓');
          return;
        } catch (reportErr) {
          console.warn('[DealCalc] deal report PDF failed; making a page picture instead', reportErr);
          if (!window.html2canvas) throw reportErr;
        }
      }
      var bg = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#ffffff';
      var rentLimits = snapshot.rentLimits;
      // Draw every chart now: a background tab holds back the animation frame
      // Chart.js waits for, so the capture could take a blank chart.
      if (window.Chart && window.Chart.instances) {
        Object.keys(window.Chart.instances).forEach(function (k) {
          var ch = window.Chart.instances[k];
          if (!ch || !ch.canvas || !node.contains(ch.canvas)) return;
          try { ch.stop(); ch.resize(); ch.update('none'); } catch (_) { /* keep exporting */ }
        });
      }
      // A browser canvas comes back blank past about 32,000 px a side (65,535 in
      // Chromium); on a phone this page is ~47,000 px tall, so cap the scale; on a phone or
      // tablet also keep the whole capture under 16 million pixels (iPhone Safari).
      var tall = Math.max(1, node.scrollHeight || (node.getBoundingClientRect ? node.getBoundingClientRect().height : 0) || 1);
      var canvas = await window.html2canvas(node, { scale: Math.min(1.5, 30000 / tall, window.innerWidth < 800 ? Math.sqrt(16000000 / (tall * Math.max(1, node.scrollWidth || 1))) : Infinity), useCORS: true, backgroundColor: bg });
      var pdf = new jsPDF({ orientation: 'p', unit: 'pt', format: 'letter' });
      if (rentLimits && typeof pdf.setProperties === 'function') {
        pdf.setProperties({ subject: JSON.stringify({ rentLimits: rentLimits, utilityAllowance: snapshot.utilityAllowance, rentSchedule: snapshot.rentSchedule }) });
      }
      var pageW = pdf.internal.pageSize.getWidth();
      var pageH = pdf.internal.pageSize.getHeight();
      // One page-sized JPEG slice per page. The calculator is about 28,000
      // px tall; one PNG of all of it, placed again on every page, was
      // larger than the PDF writer can hold, so the download always fell
      // back to the print dialog.
      var sliceH = Math.floor(canvas.width * (pageH / pageW));
      for (var top = 0, pageNo = 0; top < canvas.height; top += sliceH, pageNo++) {
        var h = Math.min(sliceH, canvas.height - top);
        var slice = document.createElement('canvas');
        slice.width = canvas.width;
        slice.height = h;
        var sctx = slice.getContext && slice.getContext('2d');
        if (!sctx) {
          // No 2D canvas (a test DOM): place the whole capture, offset per page.
          if (pageNo > 0) pdf.addPage();
          pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 0, -top * (pageW / canvas.width), pageW, canvas.height * (pageW / canvas.width));
          continue;
        }
        sctx.fillStyle = bg || '#ffffff';
        sctx.fillRect(0, 0, slice.width, h);
        sctx.drawImage(canvas, 0, top, canvas.width, h, 0, 0, canvas.width, h);
        if (pageNo > 0) pdf.addPage();
        pdf.addImage(slice.toDataURL('image/jpeg', 0.85), 'JPEG', 0, 0, pageW, h * (pageW / canvas.width));
      }
      appendReportPages(pdf, snapshot.reportMeta, 0, reportSectionsFor(snapshot));
      pdf.save(outFile);
      _showShareToast('PDF downloaded ✓');
    } catch (e) {
      console.warn('[DealCalc] PDF export failed; falling back to print()', e);
      _showShareToast('PDF generation failed — using print dialog', 'warn');
      printReport(snapshot ? snapshot.reportMeta : buildReportMeta(), snapshot ? reportSectionsFor(snapshot) : null);
    } finally {
      if (btn) btn.disabled = false;
    }
  }

  // ── F214 — Open IC Summary with geoid + back-link to this scenario ─
  function openIcSummary() {
    try {
      // 1. The place this calculation analyses, as the share link names it: the
      //    address's place, else the saved project's, and either only while it
      //    lies in the county the inputs use; otherwise that county itself
      //    (Codex content QA C01 and its review on #2963, 22 Nov 2026).
      var ser = _serialize();
      var picked = String(ser.get('county-select') || '').replace(/\D/g, '');
      var geoid = String(ser.get('geoid') || ser.get('fips') || '').replace(/\D/g, '') || (picked.length === 5 ? picked : '');
      if (!geoid) {
        _showShareToast('⚠ No active jurisdiction. Pick one in HNA or Deal Calc first.', 'warn');
        return;
      }
      // 2. Encode the current Deal Calc URL (with serialized scenario)
      //    as a `dc` back-link so IC Summary can render a "View deal
      //    underwriting" pill that takes the reader back here.
      // Both the deal link and its ride on the summary page sit in fragments,
      // so neither request carries the deal (see SHARE_HASH_PREFIX).
      var dcUrl = _shareUrl(ser);
      var icUrl = window.location.origin + window.location.pathname.replace(/(deal|for-sale)-calculator(\.html)?$/, 'ic-summary.html') +
        '?geoid=' + encodeURIComponent(geoid) + '#dc=' + encodeURIComponent(dcUrl);
      // 3. Open in a new tab so the user keeps the Deal Calc state alive.
      window.open(icUrl, '_blank', 'noopener');
    } catch (e) {
      console.warn('[DealCalc] openIcSummary failed', e);
      _showShareToast('IC Summary open failed — see console', 'warn');
    }
  }

  // ── Wire buttons + hydrate on DOM ready ───────────────────────────────
  function _initButtons() {
    var btnCopy = document.getElementById('dc-share-copy');
    var btnPdf  = document.getElementById('dc-share-pdf');
    var btnJson = document.getElementById('dc-share-json');
    var btnIc   = document.getElementById('dc-share-ic');
    if (btnCopy) btnCopy.addEventListener('click', copyLink);
    if (btnPdf)  btnPdf.addEventListener('click', function () { exportPdf(); });
    if (btnJson) btnJson.addEventListener('click', exportJson);
    var btnOpen = document.getElementById('dc-share-open'), fileIn = document.getElementById('dc-open-file');
    if (btnOpen && fileIn) {
      btnOpen.addEventListener('click', function () { fileIn.value = ''; fileIn.click(); });
      fileIn.addEventListener('change', function () { openDealFile(fileIn.files && fileIn.files[0]); });
    }
    var btnCsv = document.getElementById('dc-share-csv');
    if (btnCsv) btnCsv.addEventListener('click', exportCsv);
    if (btnIc)   btnIc.addEventListener('click', openIcSummary);
  }
  function _init() {
    _initButtons();
    // Opening another share link in a tab already on the calculator changes
    // only the fragment, which does not reload the page: reload so the new
    // deal opens on a clean page, exactly as a first visit does. (Copy link's
    // replaceState does not fire hashchange.)
    window.addEventListener('hashchange', function () {
      if (String(window.location.hash || '').replace(/^#/, '').indexOf(SHARE_HASH_PREFIX) === 0) window.location.reload();
    });
    // Hydrate after Deal Calc's own init has populated defaults. Delay long
    // enough for __DealCalc.init() to complete (~200ms typical).
    setTimeout(_hydrate, 350);
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', _init);
  } else {
    _init();
  }

  // Public API
  window.__DealCalcShare = { copyLink: copyLink, exportPdf: exportPdf, exportJson: exportJson, openDealFile: openDealFile, dealFileQuery: dealFileQuery, exportCsv: exportCsv, buildCsv: buildCsv, openIcSummary: openIcSummary, buildSnapshot: buildSnapshot, buildReportMeta: buildReportMeta,
    shareKeys: shareKeys, auditInputs: auditInputs, serialize: function () { return _serialize().toString(); },
    hydrate: _hydrate };
})();
