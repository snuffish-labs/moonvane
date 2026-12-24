# 1666. The main window changes the settings, and only its own page can

- **Status:** Accepted
- **Date:** 2026-12-24

## Context

Settings has been a window of its own, and main refused its channels to every other page. Snuffish wants Settings inside
the main window (2026-12-24, [#1661](https://github.com/snuffish-labs/moonvane/issues/1661)). The channels do more than
change the look: they sign in and out, remove Claude Code's permission rules, set a project's permission mode and pair a
phone that can answer approvals.

The main window is also where Claude's text, pull requests and work items show, so more of what it draws comes from
others. A script that got into its page could use whatever the page can. It could already answer approvals there, which
lets a session run commands, so the settings add to what is at stake but don't open a new kind of risk.

## Decision

**The settings, sign-in and phone channels answer the main window's page.** Four things guard them:

- **Only the page itself.** Main checks that the sender is the main window, that the frame is its top frame, and that its
  address is exactly MoonVane's page. A frame inside it, the answer panel and any other page are refused.
- **A token goes in and never comes out.** The page sends a token once. What main answers names the account, never the
  token.
- **Main checks each change** (`changeOf`), as before. The page can't trust a folder or name a project Claude Code hasn't
  worked in.
- **No script but MoonVane's own runs in the page.** Its content policy allows no inline or outside script, and a drawing
  with code runs in a frame of another origin and process
  ([decision 0095](0095-drawings-with-code-run-sealed.md)).

## Consequences

- One wall fewer: a hole in the main page now reaches the settings too. What draws others' text there has to stay strict
  about it, and a new way to draw HTML in the page is a decision of its own.
- The Settings window is still answered until Settings has moved. Then its page, its preload and its part of the check go.
- We turned down a separate view laid over the main window, which would keep the old wall. It would be a second page to
  load and theme, with focus and keys to pass between the two.
