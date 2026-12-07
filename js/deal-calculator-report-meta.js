/** Report disclosures from the page's existing provenance and methodology registries. */
(function (root) {
  'use strict';
  var LIMITATIONS = 'Screening only — not underwriting, an appraisal or a formal market study.';
  function present(value) { return value != null && String(value).trim() !== ''; }
  function text(value) { return present(value) ? String(value) : 'unavailable'; }
  function visible(el) {
    for (var node = el; node && node.nodeType === 1; node = node.parentElement) {
      if (node.hidden || root.getComputedStyle(node).display === 'none') return false;
    }
    return true;
  }
  function fieldValue(el, record) {
    if ('value' in el) return present(el.value) ? el.value : null;
    // Non-input source displays were bound when the source was applied.
    // Retain that record instead of scraping their formatted markup.
    return present(record.origin.value) ? record.origin.value : null;
  }
  // A for-sale deal reports only what bears on it (Codex audit #3275, 6 Dec 2026): inputs in the page's rental-only
  // parts (LIHTC set-aside and mix, rents, vacancy, operating budget, debt, basis) are left out, while the budget's
  // amounts (and contingency used) stay, since they set the development cost; their basis columns go.
  function rentalOnly(el) {
    var doc = el.ownerDocument || root.document;
    var modeEl = doc.querySelector('input[name="dc-deal-mode"]:checked');
    if (!(modeEl && modeEl.value === 'ownership')) return false;
    if (/^dc-cost-[a-z0-9_]+(-used)?$/.test(el.id)) return false;
    if (/^dc-cost-[a-z0-9_]+-(basis|eligible)$/.test(el.id)) return true;
    return !!(el.closest && el.closest('[data-dc-mode="rental"]'));
  }
  function mihtcLine(m) {
    if (!m || !m.limits || !m.limits.length) return '';
    return 'Middle-income credit (MIHTC): ' + (m.conditional ? 'a conditional estimate that could not be requested as it stands. ' : '') + m.limits.join(' ');
  }
  function buildReportMeta(result) {
    result = result || (root.__DealCalc && root.__DealCalc.getResult ? root.__DealCalc.getResult() : null);
    var doc = root.document, scope = doc.getElementById('dealCalcMount') || doc;
    var report = { sources: [], assumptions: [], needsSource: [], methodology: [], limitations: LIMITATIONS, sharedUnverified: [] };
    // The middle-income credit's limits travel with its equity in every export (Codex audit #3273).
    var mi = result && result.costBasis && result.costBasis.mihtc;
    if (mi && mi.entered) {
      report.mihtc = { annual: mi.annual, equity: mi.equity, conditional: !!mi.conditional, belowMinimum: !!mi.belowMinimum,
        cappedAnnual: !!mi.cappedAnnual, rateRaised: !!mi.rateRaised, methodThreeRun: false, payInTimingModeled: false,
        reason: mi.reason || null, limits: (mi.limits || []).slice() };
      report.limitations = LIMITATIONS + ' ' + mihtcLine(report.mihtc);
    }
    report.outputs = root.__DealCalc && root.__DealCalc.getOutputRecords
      ? root.__DealCalc.getOutputRecords(result) : {};
    var sourceIndex = new Map();
    scope.querySelectorAll('[data-provenance]').forEach(function (el) {
      var record = root.InputProvenance && root.InputProvenance.get(el);
      if (!record || rentalOnly(el)) return;
      var meta = record.origin.meta;
      var entry = root.DealCalculatorInputRegistry && root.DealCalculatorInputRegistry.get(el.id) || {};
      var field = { id: el.id, value: fieldValue(el, record), definition: entry.definition || meta.definition || el.id, status: record.status };
      if (record.sharedUnverified) {
        report.sharedUnverified.push(Object.assign({}, field, { verified: false, notice: 'From shared link — not re-checked here.', senderClaim: record.senderClaim || null,
          senderOriginalValue: record.senderOriginalValue == null ? null : record.senderOriginalValue }));
      }
      if (record.status === 'data' && !record.sharedUnverified) {
        var source = { source: meta.source, sourceUrl: meta.sourceUrl, vintage: meta.vintage, geography: meta.geography,
          effectiveDate: meta.effectiveDate || null, countyFips: meta.countyFips || null };
        var key = JSON.stringify(source);
        if (!sourceIndex.has(key)) {
          source.fields = []; sourceIndex.set(key, source); report.sources.push(source);
        }
        sourceIndex.get(key).fields.push(field);
      } else if (['assumption', 'illustrative', 'yours'].indexOf(record.status) !== -1) {
        report.assumptions.push(field);
      } else if (record.status === 'needs-source') {
        report.needsSource.push(Object.assign({}, field, { reason: meta.why || entry.why || 'A source has not been supplied.' }));
      }
    });
    if (!root.InputProvenance) report.needsSource.push({ id: 'input-provenance', value: null,
      definition: 'Input sources and assumptions', reason: 'The input provenance registry is unavailable.' });
    var registry = root.MethodologyExplainer && root.MethodologyExplainer.REGISTRY || {};
    doc.querySelectorAll('[data-methodology-key]').forEach(function (el) {
      if (!visible(el)) return;
      var key = el.dataset.methodologyKey, entry = registry[key] || {};
      var contextEl = el.methodologyContext ? el : doc.getElementById(entry.contextElementId) || el;
      var context = typeof contextEl.methodologyContext === 'function' ? contextEl.methodologyContext() : contextEl.methodologyContext;
      var calculation = entry.compute ? entry.compute(context) : null;
      var reason = calculation && calculation.unavailableReason || 'A current with-your-numbers explanation is not available for this figure.';
      var available = calculation && typeof calculation.result === 'number' && Number.isFinite(calculation.result) && !calculation.unavailableReason;
      report.methodology.push({ id: el.id || null, key: key, title: entry.title || key,
        what: entry.what || 'Explanation unavailable.', how: entry.how || 'Method unavailable.',
        caveats: entry.caveats || null,
        source: entry.source || null, currentSource: context && context.sources || null,
        withYourNumbers: available ? { result: calculation.result, formattedResult: calculation.formattedResult, text: calculation.text, unavailableReason: null }
          : { result: null, formattedResult: null, text: 'unavailable — ' + reason, unavailableReason: reason } });
    });
    return report;
  }
  // Both text-PDF and print render this same ordered content, from one captured record.
  function sections(report) {
    function fieldLine(field) { return field.definition + ': ' + text(field.value) + ' [' + field.status + ']'; }
    function item(content, fields) { return { text: content, fieldIds: (fields || []).map(function (field) { return field.id; }).filter(Boolean) }; }
    var shared = new Map(report.sharedUnverified.map(function (field) { return [field.id, field]; }));
    var assumptions = new Map(report.assumptions.map(function (field) { return [field.id, field]; }));
    shared.forEach(function (field, id) { assumptions.set(id, field); });
    return [
      { key: 'sources', heading: 'Sources & vintages', entries: report.sources.map(function (source) {
        return item(source.source + ' · ' + text(source.sourceUrl) + ' · Vintage: ' + text(source.vintage) +
          ' · Geography: ' + text(source.geography) + (source.effectiveDate ? ' · Effective: ' + source.effectiveDate : '') +
          ' · Fields: ' + source.fields.map(function (field) { return field.definition; }).filter(function (definition, index, all) { return all.indexOf(definition) === index; }).join('; '), source.fields);
      }), empty: 'No source-confirmed fields are available.' },
      { key: 'assumptions', heading: 'Assumptions you should review', entries: Array.from(assumptions.values()).map(function (field) {
        return item(fieldLine(field) + (shared.has(field.id) ? ' · ' + field.notice + ' Sender claimed source: ' + text(field.senderClaim) +
          (field.senderOriginalValue != null ? ' · Sender original value: ' + field.senderOriginalValue : '') : ''), [field]);
      }), empty: 'No assumptions, illustrative values or personal entries to review.' },
      { key: 'needsSource', heading: 'Missing sources', entries: report.needsSource.map(function (field) {
        return item(field.definition + ' — ' + field.reason, [field]);
      }), empty: 'No fields are waiting for a source.' },
      { key: 'methodology', heading: 'How each figure was calculated', entries: report.methodology.map(function (figure) {
        return item(figure.title + '\nWhat: ' + figure.what + '\nHow: ' + figure.how +
          '\nWith your numbers: ' + figure.withYourNumbers.text +
          (figure.currentSource || figure.source ? '\nInputs: ' + (figure.currentSource || figure.source) : '') +
          (figure.caveats ? '\nCaveats: ' + figure.caveats : ''), [figure]);
      }), empty: 'No figures with methodology are visible in this view.' },
      { key: 'limitations', heading: 'Limitations', entries: [item(report.limitations)] }
    ];
  }
  root.DealCalculatorReportMeta = { buildReportMeta: buildReportMeta, sections: sections, mihtcLine: mihtcLine, rentalOnly: rentalOnly };
}(window));
