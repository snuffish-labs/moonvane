# 0008. Klådler serves vc's page, and how the Live pane trusts it

- **Status:** Accepted
- **Date:** 2026-12-15

## Context

Until plan step 0d4a the window loaded vc's page from vc's own loopback server, `http://127.0.0.1:<port>/`. Klådler's
renderer (0d4b on) must come from Klådler, and since 0d3 the page talks to its session over a port from main, so it
no longer needs vc's server at all. But vc's screens and the Live pane are frames on vc's other loopback ports, and
both trust only vc's page:

- Screens (and the Live port's pages) name vc's page origins in `frame-ancestors`.
- The Live port lets in only same-site browser requests (`liveRequestAllowed`), so that no web page can reach the
  user's local app through vc. A page on Klådler's own scheme is cross-site to it, so the Live frame would be refused.

## Decision

- The window loads `app://kladler/`. `app` is registered as a standard, secure scheme, and main serves only vc's built
  `index.html` and `/assets/<name>` from it (`pageFile`), with vc's own content security policy, except that frames
  may come from any port on 127.0.0.1 (screens and Live pick their ports when vc starts).
- Main starts vc with `KLADLER_PAGE_ORIGIN=app://kladler`. vc then adds that origin to the ones allowed to frame
  screens and Live.
- For Live, main makes a random key at launch, gives it to vc as `KLADLER_LIVE_KEY` (vc removes it from its
  environment, so Claude Code and its commands never inherit it), and adds it as the header `x-kladler-live` to the
  page's own frame loads to 127.0.0.1: direct child frames of the window's page, never a frame inside one, never a
  fetch. A frame inside the Live pane can't navigate the pane's frame to get the key either: the browser lets only
  the pane's origin or the page's do that (checked by hand in Electron 45). The Live port lets in a request that carries the key, after the
  same Host and Origin checks as before. A web page can't add a header to a frame load, and a fetch with a custom
  header is preflighted, which the Live port refuses. So the header marks Klådler's own window. The proxy strips the
  header before it forwards, so the user's app never sees it.
- Klådler's page makes the Live pane a third-party frame, where Chromium sends no `SameSite=Lax` or `Strict`
  cookie, and cookies without the attribute count as Lax: an app's login would not stick. Run by Klådler, the Live
  proxy rewrites the app's cookies to `SameSite=None; Secure` (127.0.0.1 counts as secure). That doesn't open the
  app to other sites, because the Live port refuses their requests itself.

Other ways we looked at:

- **Keep loading the page from vc's port.** No work now, but 0d4b's renderer needs its own origin anyway.
- **Accept `Sec-Fetch-Site: cross-site` frame loads.** Any web site could then load the user's app through Live.
- **A secret in the Live URL's path.** Apps in the pane use absolute paths (`/static/...`), so a prefix breaks them.

## Consequences

- vc's server now serves the page only to vc's own browser app, which goes in 0d5.
- Screens get the key header too. That's harmless: a local process can already call the Live port without a
  browser's checks, so the key protects only against web pages, and they never see it.
- The page origin is `app://kladler` on every launch, so its local storage persists between runs.
