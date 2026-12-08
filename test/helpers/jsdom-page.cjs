/**
 * jsdom with a browser's page-load order, for tests that run a page's scripts.
 *
 * In a browser a page's own <script> runs while the document is still
 * "loading", and DOMContentLoaded reaches each listener once. Most page
 * scripts here rely on that:
 *
 *   if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
 *   else init();
 *
 * jsdom 31 hands back a document that is already "interactive" (jsdom 30 said
 * "loading"), and fires its DOMContentLoaded a moment later. So a script a test
 * evaluates after construction runs init at once, before the test has put its
 * stubs and markup in place; and a test that dispatches DOMContentLoaded
 * itself, as many here do, also gets jsdom's own one and runs init twice.
 *
 * The JSDOM exported here keeps document.readyState at "loading" until the
 * first DOMContentLoaded (the test's or jsdom's), then reads the real value,
 * and lets only that first DOMContentLoaded through. Use it in place of
 * require('jsdom') in a test that evaluates page scripts after construction.
 */
'use strict';

const jsdom = require('jsdom');

function browserLoadOrder(window) {
  const doc = window.document;
  let seen = false;
  // Capture on the window runs before any listener on the document.
  window.addEventListener('DOMContentLoaded', (event) => {
    if (seen) { event.stopImmediatePropagation(); return; }
    seen = true;
    if (Object.prototype.hasOwnProperty.call(doc, 'readyState')) delete doc.readyState;
  }, true);
  if (doc.readyState === 'interactive') {
    Object.defineProperty(doc, 'readyState', { configurable: true, get: () => 'loading' });
  }
  return window;
}

class JSDOM extends jsdom.JSDOM {
  constructor(...args) {
    super(...args);
    browserLoadOrder(this.window);
  }
}

exports.JSDOM = JSDOM;
exports.VirtualConsole = jsdom.VirtualConsole;
exports.CookieJar = jsdom.CookieJar;
exports.ResourceLoader = jsdom.ResourceLoader;
exports.browserLoadOrder = browserLoadOrder;
