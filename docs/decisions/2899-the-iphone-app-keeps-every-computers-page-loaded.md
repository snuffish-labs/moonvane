# 2899. The iPhone app keeps every computer's page loaded

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Snuffish picked a row of computers over every page of the iPhone app, each with how many cards wait there
([#2870](https://github.com/snuffish-labs/moonvane/issues/2870)). The app shows MoonVane's own page in a web view
([2856](2856-the-iphone-app-shows-the-phone-page.md)), and only that page's cookie lets it ask what waits. The app itself has
no way in.

## Decision

**Each computer has a web view of its own that stays loaded behind the one that shows.** Its page follows its computer as
always, and tells the app one thing: how many cards wait. The app takes nothing but a number.

- **The door stays as it is.** No second sign-in, and nothing new to ask `PhoneDoor` for.
- **The pages behind are seen through, not taken away,** since iOS may stop a web page that isn't on the screen.

Two other ways were left out. Asking each computer for its count from the app needs a sign-in of the app's own, and whoever
gets through that door can approve commands. Loading a page only when you go to it is lighter, but then nothing says that
another computer waits, which is what the row is for.

## Consequences

- Going to another computer is at once, and its page is as you left it.
- Each computer in the row costs the phone a page's memory and an open connection while the app is open.
- A computer with a MoonVane from before this shows no number until it is updated.
- **It hasn't run on an iPhone yet.** If iOS stops the pages behind after all, their numbers stand still until you go there,
  and this record needs a new one.
