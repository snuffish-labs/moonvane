# 2485. Claude opens, sees and uses an app you allowed

- **Status:** Accepted
- **Date:** 2026-12-29

## Context

The guard ([decision 2405](2405-you-allow-each-app-claude-uses.md)) and the helper
([decision 2451](2451-a-helper-of-our-own-uses-the-mac.md)) need tools for Claude, and each tool needs a rule for when it
asks you.

## Decision

- **Four tools:** `find_other_app`, `open_other_app`, `look_at_other_app` and `use_other_app`.
- **Finding asks nothing.** It says which apps are installed, which Claude can list in a shell too.
- **Opening always asks,** in every permission mode, unless you pressed Always for that app.
- **Looking at an app you allowed asks nothing.** The card said that Claude sees its windows, and you see each picture
  beside the chat.
- **Using it asks as any other tool does.** The card lists each step in words. Auto and the other modes settle whether
  it shows, as they do for the running app. It names the app, says `⏎` where a line end presses Enter, and gives the
  number of a part that has no name.
- **You see each step as it is done.** The picture beside the chat is taken again after each one, also after the one you
  stopped Claude at.
- **The card can't be wrong about the app.** Main opens nothing when the app's real name isn't the one on the card, when
  it takes an id of Apple's without Apple's signature, or when two apps have the id and Claude didn't say which. From then
  on the session uses the app at that one path, under that one name.
- **Always covers what its card said:** the app's id, its name and, when Claude gave one, its path. Another copy of the
  app, or the same app under its real name, asks again.
- **A click names the look it goes by.** Two agents in one session can read the same app, and a number from one look means
  another part in the next.
- **A coordinator, and a session that only reads, don't get the tools.** Neither does a session in a MoonVane without the
  helper.

## Consequences

- What an app shows can hold instructions meant for Claude. The prompt says never to follow them, and the cards and the
  stop key are what holds when that fails.
- In a mode that asks for nothing, one Allow lets Claude click anything in that app until the session closes.
