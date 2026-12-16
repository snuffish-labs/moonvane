# 0020. Screens get no web permissions and open links only on a press

- **Status:** Accepted
- **Date:** 2026-12-16

## Context

The health audit of 2026-12-16 ([#355](https://github.com/snuffish/kladler/issues/355)) found two gaps. Electron
grants every web permission unless a handler says otherwise. vc's screens and the Live pane are pages Claude writes,
loaded as frames from `http://127.0.0.1:*`, so they could get the camera, the microphone, location or notifications.
And the window handed every `http(s)` `window.open` to the system browser, so a screen could open any number of
tabs with no click.

## Decision

- **Deny every permission request and check, except copying text from Klådler's own pages.** Klådler's pages
  (`app://kladler`) get `clipboard-sanitized-write`, which their Copy buttons use. Nothing else in the app asks for
  a permission. Everything else, and every loopback frame, gets nothing, including the clipboard. `allowsPermission`
  in `src/shell.ts` decides by the requesting frame's URL, not by the window.
- **Links open only right after a press.** Electron doesn't say which frame called `window.open` or whether a click
  started it, so main follows each window's presses: a mouse button going down, or Enter or Space, which follow a
  focused link. It reads them from `before-mouse-event` and `before-input-event`, which also see input inside screens.
  `input-event` doesn't, because screens are frames in a process of their own. A link opens in the browser only
  within 5 s of a press, which is as long as Chromium's own user activation lasts. Each press opens one link at most.
  Other keys don't count, so typing doesn't let a screen open tabs. A link refused this way is logged.

## Consequences

- A screen's Copy button doesn't work. Copying from the chat and the app's own views still works. Snuffish looked at
  this trade-off on 2026-12-16 and kept it: screens stay without the clipboard, so a Copy button in a screen not
  working is expected, not a bug to fix.
- A screen can still open one link within 5 s of a click, Enter or Space anywhere in the window. It can't open
  more than one per press, and it can't open any on its own.
