/**
 * app-back.js — a Back button for the site when it runs as a Home Screen app.
 *
 * paul, 28 Dec 2026: "when added to home page on iphone there is no back button ... when the site is shared to the
 * home screen so it opens like an app". Since iOS 26 every site added to an iPhone or iPad Home Screen opens as a web
 * app, with no Safari bar and so no back arrow, and a site cannot opt out ("By default, every website added to the
 * Home Screen opens as a web app", webkit.org, News from WWDC25). Loaded only in that mode, by js/navigation.js on the
 * public pages and hub/nav.js on the hub pages, both of which draw `.site-header .brand`.
 */
(function () {
  'use strict';
  function appMode() {
    try {
      return window.navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches ||
        window.matchMedia('(display-mode: fullscreen)').matches;
    } catch (e) { return false; }
  }
  if (!appMode()) return;
  document.documentElement.classList.add('home-screen-app');
  // On a phone the header row has room for the arrow only (the word would push Menu onto a second row), so the
  // word "Back" shows from 480px up and a screen reader always hears it.
  var css = document.createElement('style');
  css.textContent = '.app-back{display:inline-flex;align-items:center;justify-content:center;gap:2px;min-height:44px;min-width:44px;' +
    'padding:0 8px 0 2px;margin:0 4px 0 -8px;border:0;border-radius:8px;background:none;color:inherit;font:inherit;font-size:16px;' +
    'font-weight:600;line-height:1;cursor:pointer;flex-shrink:0}' +
    '.app-back:focus-visible{outline:2px solid currentColor;outline-offset:2px}' +
    '.app-back span{margin-left:2px}' +
    '@media (max-width:479px){.app-back{padding:0}.app-back span{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}}' +
    // Narrow phones (iPhone mini and SE are 375px wide): the arrow takes the header's left padding and the wordmark
    // a size down, so Menu and the dark-mode button stay on the one row.
    '@media (max-width:399px){.home-screen-app .site-header{padding-left:2px}.app-back{margin:0 -4px 0 0}' +
    '.home-screen-app .site-header .brand,.home-screen-app .site-header .brand a{font-size:16px}}';
  document.head.appendChild(css);
  function root() {
    var s = document.querySelector('script[src*="js/app-back.js"]');
    return s ? s.getAttribute('src').replace(/js\/app-back\.js.*$/, '') : '';
  }
  function onHome() {
    var file = location.pathname.split('/').pop() || '';
    return /^(index\.html)?$/.test(file) && (!location.hash || location.hash === '#/' || location.hash === '#');
  }
  function place() {
    var brand = document.querySelector('.site-header .brand');
    var old = document.querySelector('.app-back');
    var want = history.length > 1 || !onHome();
    if (!want) { if (old) old.parentNode.removeChild(old); return; }
    if (!brand || (old && old.nextSibling === brand)) return;
    var b = old || document.createElement('button');
    if (!old) {
      b.type = 'button';
      b.className = 'app-back';
      b.setAttribute('aria-label', 'Back');
      b.innerHTML = '<svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M15 18l-6-6 6-6"/></svg><span>Back</span>';
      b.addEventListener('click', function () {
        var before = location.href;
        if (history.length > 1) history.back();
        // Nothing behind this page (the app opened here, or the history was cleared): go Home instead.
        setTimeout(function () { if (location.href === before && document.visibilityState === 'visible') location.href = root() + 'index.html'; }, 450);
      });
    }
    brand.parentNode.insertBefore(b, brand);
  }
  function watch() {
    place();
    window.addEventListener('hashchange', place);
    window.addEventListener('pageshow', place);
    // The header is drawn by script after load on some pages, and redrawn on others; put the button back each time.
    var n = 0, t = setInterval(function () { place(); if (++n > 20) clearInterval(t); }, 250);
    if (window.MutationObserver) new MutationObserver(function () { if (!document.querySelector('.app-back') || document.querySelector('.app-back').nextSibling !== document.querySelector('.site-header .brand')) place(); }).observe(document.body, { childList: true, subtree: true });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();
})();
