# 1750. The Tour plays the app itself in a sealed frame

- **Status:** Accepted
- **Date:** 2026-12-25
- **Amended by:** [1813. A pointer plays each demonstration](1813-a-pointer-plays-each-demonstration.md) (point 6),
  [2813. A tour starts before you pick it](2813-tours-start-before-you-pick-them.md) (what it costs)

## Context

MoonVane has about 220 features a user can reach, and Snuffish isn't sure which. Snuffish asked for a place inside the app
that lists every feature and demonstrates each one ([#1748](https://github.com/snuffish-labs/moonvane/issues/1748)), and
set three rules on 2026-12-25. It lives in the app. It covers every feature. A demonstration uses example data: it never
starts a real session, uses tokens, changes files, sessions, settings or Needs you, or sends anything to Azure DevOps or
GitHub, and it must be clear that what you see is an example.

Snuffish picked the first of three drawn directions the same day: the app itself, running on example data. The window can
already do that outside the app. `npm run demo` and the board comparisons start the built page on a stub bridge with
made-up sessions, and about 190 boards are drawn that way.

Running a second copy of the app inside the window raises what decision
[1666](1666-the-main-window-changes-the-settings.md) asked to be decided on its own: a new way to draw a page in the
page. Three things in the code shape the answer.

- **The page can't be framed.** Its content policy (`PAGE_CSP` in `src/main/app/shell.ts`) says `frame-ancestors 'none'`.
- **A frame has no way to main.** It gets no preload, and main answers only the top frame of the app's own page.
- **The window keeps things in `localStorage`:** the sidebar's width, the order of rows, what you marked as viewed. A
  frame of the same origin shares that storage, so an example in which a step resizes the sidebar would resize yours.

## Decision

**A demonstration plays the app's own built page in a frame, on example data, and the frame is sealed off the way a
drawing with code is** ([decision 0095](0095-drawings-with-code-run-sealed.md)).

1. **A page of its own.** The example is another page of the same build. It installs the example bridge and then starts
   the same app. The app's own page stays as it is and still can't be framed.
2. **An origin of its own.** Main serves the example from a scheme of its own, so it has another origin and another
   process than the window. It shares no storage with your window, and its own storage starts empty each time it loads.
3. **No way to main.** The example gets no preload. Its bridge is the example one, which only answers from made-up data.
   Main keeps refusing every sender but the top frame of the app's page, and a test holds that for every channel.
4. **Nothing from outside.** The example's content policy names only its own scheme, and the page's policy lets the window
   frame that scheme and nothing more. The window has no network in any case (decision 0095).
5. **One typed message each way.** The Tour tells the example which demonstration and step to show, and how the window
   looks: theme, accent, density, text size. The example answers that it got there or what went wrong. Each side checks
   what arrives. The example can ask the Tour for nothing else.
6. **No focus you didn't give.** The keyboard goes into the example when you press in it or move into it with Tab, and
   Esc gives it back.
7. **It says it is an example.** A dashed frame with a bar that says EXAMPLE, and that nothing in it is yours.

The example data and the stub bridge move from the tests into the app, as a part that loads only when the Tour shows an
example. The tests and `npm run demo` use the same copy.

## Consequences

- The window frames a second kind of page. It is MoonVane's own code on made-up data, so it is far less than a drawing
  with code, which is Claude's. It gets the same wall anyway, because the wall is what keeps a demonstration from
  touching your work, and a rule that holds by construction needs no care in each demonstration.
- The app ships about 120 kB more, which is today's data and bridge minified, and more as demonstrations are added.
  None of it loads at first paint, and the total size budget rises by what it measures.
- While an example shows, the app is loaded twice. Its process takes about 170 MB, and it appears about 0.2 seconds after
  you pick a feature, both measured on Linux when it was built.
- The example bridge has to keep up with the real one. A demonstration that no longer plays fails a test, since every
  one of them is played on each change.
- What stops at the window's edge can only be shown: a folder picker, a link that opens in the browser, the clipboard.
  The example answers with a made-up result and says so. Seven features happen outside the window altogether and are
  listed with the reason.
- We turned down a panel that points at the real controls in your own window. It can't demonstrate anything without
  acting on your work, and with no sessions and no sign-in it has nothing to point at.
- We turned down a gallery of recordings. It adds about 100 MB to the installer by our estimate, shows the app as it
  was when recorded, and a recording that no longer matches fails no test.
- We turned down a frame of the app's own origin with its storage swapped out. It is less to build, but one missed key
  in `localStorage` would change your window from inside an example.
