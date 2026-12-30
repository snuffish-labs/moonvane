# 2507. A scheduled run asks before it opens another app, also one you always allow

- **Status:** Accepted
- **Date:** 2026-12-30
- **Amends:** [2434. A scheduled run asks before it sends, and only you can schedule one](2434-a-scheduled-run-asks-before-it-sends.md),
  whose runs opened an app you always allow by themselves

## Context

Claude can click and type in an app you allowed ([decision 2485](2485-claude-uses-an-app-you-allowed.md)). A click can send,
buy or delete, and MoonVane can't tell which. The key that stops Claude ([decision 2405](2405-you-allow-each-app-claude-uses.md))
is what holds against a wrong one. A scheduled run starts with nobody at the computer, so nobody presses it. With an
Always for the app, a run in Auto would open it and click without asking anyone.

## Decision

- **Opening an app asks every time in a session that started on a schedule,** whatever its mode, also with an Always for that
  app. The card waits in Needs you, so somebody is there when Claude starts to click.
- **That card offers no Always,** since it wouldn't count there. The one you gave before still counts in the sessions you start.
- **Clicks and keys ask as they do anywhere.** Claude can only use an app that the same session opened, so your yes to
  opening it comes before all of them.

What we didn't pick:

- **No tools for other apps in a scheduled run.** Then none could prepare its work in an app and wait for you there.
- **A card for each click.** You would answer dozens for one task, and the first yes already says that you are there.

## Consequences

- A run that needs an app each night waits for you each time.
- Somebody can allow it and walk away. That is so in a session you start too.
