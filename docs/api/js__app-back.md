# `js/app-back.js`

app-back.js — a Back button for the site when it runs as a Home Screen app.

paul, 28 Dec 2026: "when added to home page on iphone there is no back button ... when the site is shared to the
home screen so it opens like an app". Since iOS 26 every site added to an iPhone or iPad Home Screen opens as a web
app, with no Safari bar and so no back arrow, and a site cannot opt out ("By default, every website added to the
Home Screen opens as a web app", webkit.org, News from WWDC25). Loaded only in that mode, by js/navigation.js on the
public pages and hub/nav.js on the hub pages, both of which draw `.site-header .brand`.

_No documented symbols — module has a file-header comment only._
