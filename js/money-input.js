/* Dollar entry boxes show commas (paul, 6 Dec 2026: "dollars should have commas everywhere").
 *
 * Mark a box with data-money (data-money="signed" where it may go below zero) and leave it type="number"
 * in the markup, so the page works as before if this file does not load. Here the box becomes a text box
 * with a number keypad that shows 20,000,000 instead of 20000000.
 *
 * Nothing that reads the box changes: the box's own .value hands back the plain number ("20000000"),
 * exactly what a number box gave, so the math, share links, deal files, saved deals and the PDF read the
 * same digits. Text that is not a number reads as "", as a number box does. Writing .value shows the
 * commas, except while the person is typing in the box; commas come back when they leave it.
 * Arrow keys still step the number by the box's step, within its min and max, as a number box does.
 * A form read with new FormData(form) gets the plain number as well (see the 'formdata' listener).
 */
(function (root) {
  'use strict';
  var doc = root.document;
  var Input = root.HTMLInputElement;
  var proto = Input && Object.getOwnPropertyDescriptor(Input.prototype, 'value');
  if (!doc || !proto || !proto.get || !proto.set) return;

  var NUMBER = /^-?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?$/i;
  var PLAIN = /^(-?)(\d+)(\.\d*)?$/;

  /** What a number box would report for this text: the number with commas, spaces and $ taken out, or "". */
  function plain(text) {
    var s = String(text == null ? '' : text).replace(/[,\s$]/g, '');
    return NUMBER.test(s) ? s : '';
  }
  /** The text to show: commas between thousands; anything else (blank, 1e21, half-typed) as given. */
  function shown(text) {
    var s = String(text == null ? '' : text);
    var m = PLAIN.exec(s.replace(/[,\s]/g, ''));
    if (!m) return s;
    return m[1] + m[2].replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (m[3] || '');
  }

  function fire(el, type) {
    var ev;
    try { ev = new root.Event(type, { bubbles: true }); } catch (e) { ev = doc.createEvent('Event'); ev.initEvent(type, true, false); }
    el.dispatchEvent(ev);
  }

  function enhance(el) {
    if (!el || el.__cohoMoney || el.tagName !== 'INPUT') return;
    el.__cohoMoney = true;
    var raw = proto.get.call(el);
    if (el.type === 'number') el.setAttribute('type', 'text');
    if (el.type !== 'text') return;
    el.setAttribute('inputmode', el.getAttribute('data-money') === 'signed' ? 'text' : 'decimal');
    if (!el.hasAttribute('autocomplete')) el.setAttribute('autocomplete', 'off');
    Object.defineProperty(el, 'value', {
      configurable: true,
      get: function () { return plain(proto.get.call(el)); },
      set: function (v) {
        var s = v == null ? '' : String(v);
        proto.set.call(el, doc.activeElement === el ? s : shown(s));
      }
    });
    proto.set.call(el, shown(raw));
    el.addEventListener('blur', function () {
      var now = proto.get.call(el), next = shown(now);
      if (next !== now) proto.set.call(el, next);
    });
    el.addEventListener('keydown', function (e) {
      if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || el.readOnly || el.disabled) return;
      var step = Number(el.getAttribute('step')); if (!(step > 0)) step = 1;
      var n = Number(el.value) || 0;
      n = e.key === 'ArrowUp' ? n + step : n - step;
      var min = el.getAttribute('min'), max = el.getAttribute('max');
      if (min !== null && min !== '' && n < Number(min)) n = Number(min);
      if (max !== null && max !== '' && n > Number(max)) n = Number(max);
      e.preventDefault();
      el.value = String(Math.round(n * 1e6) / 1e6);
      fire(el, 'input'); fire(el, 'change');
    });
  }

  // A form read with new FormData(form) (the deal hub reads its forms that way) gets the plain number too:
  // building the entry list fires 'formdata', and each name whose controls are all dollar boxes is rewritten.
  doc.addEventListener('formdata', function (e) {
    var form = e.target, fd = e.formData;
    if (!form || !fd || !form.elements) return;
    var names = {};
    Array.prototype.forEach.call(form.elements, function (el) { if (el.__cohoMoney && el.name) names[el.name] = true; });
    Object.keys(names).forEach(function (name) {
      var all = Array.prototype.filter.call(form.elements, function (el) { return el.name === name && !el.disabled; });
      if (!all.length || !all.every(function (el) { return el.__cohoMoney; })) return;
      fd.delete(name);
      all.forEach(function (el) { fd.append(name, el.value); });
    });
  }, true);

  function sweep(node) {
    if (!node || node.nodeType !== 1) return;
    if (node.matches && node.matches('input[data-money]')) enhance(node);
    if (node.querySelectorAll) Array.prototype.forEach.call(node.querySelectorAll('input[data-money]'), enhance);
  }

  if (root.MutationObserver) {
    new root.MutationObserver(function (records) {
      records.forEach(function (r) { Array.prototype.forEach.call(r.addedNodes, sweep); });
    }).observe(doc.documentElement, { childList: true, subtree: true });
  }
  sweep(doc.documentElement);
  if (doc.readyState === 'loading') doc.addEventListener('DOMContentLoaded', function () { sweep(doc.documentElement); });

  root.CohoMoneyInput = { enhance: enhance, sweep: sweep, plain: plain, shown: shown };
})(typeof window !== 'undefined' ? window : this);
