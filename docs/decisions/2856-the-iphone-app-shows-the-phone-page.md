# 2856. The iPhone app shows the phone page in a web view

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

On 2026-12-24 Snuffish picked a web page on the Home Screen over a native app
([1651](1651-the-phone-page-comes-from-moonvane-over-tailscale.md)). On 2026-12-31 they asked for an app after all: with
React Native and Expo, with today's code, free, and only for themselves.

What bears on how:

- **The way in lets only its own page through.** `PhoneDoor` takes its own cookie and its own page's origin. Screens written
  in React Native would need a second sign-in, and whoever gets through can approve commands on the computer.
- **A free Apple account is enough to install it,** but the app
  [stops opening after seven days](https://developer.apple.com/support/compare-memberships/) until it is installed again, and
  such an app can't get notifications sent to it.

## Decision

**`apps/iphone` is an Expo app that shows the page MoonVane already serves, in a web view.** Only what comes before the page
is written for the app: connecting to a computer, and what to check when it doesn't answer.

- **The door stays as it is.** The app has no sign-in of its own. It keeps the computer's address, and the web view keeps the
  page's cookie.
- **It goes only to HTTPS addresses under `ts.net`.** Every other link opens in Safari.
- **It is no npm workspace.** It has its own lockfile, so installing the desktop app fetches nothing of Expo or React Native.
- **The page on the Home Screen stays,** since it is the one that gets notifications.

Two other ways were left out. Screens in React Native for the list, the cards and the sessions would be a second copy of the
phone page, with a second sign-in. [Expo's DOM components](https://docs.expo.dev/guides/dom-components/) would put the page's
code inside the app, but then it no longer comes from the computer's address, so the door would refuse it.

## Consequences

- A change to the phone page reaches the app without a new install.
- Building it takes a Mac with Xcode, and Snuffish installs it again every week.
- **It hasn't run on an iPhone yet.** Whether the web view keeps the pairing after the app is closed is the open question. If
  it doesn't, this record needs a new one.
