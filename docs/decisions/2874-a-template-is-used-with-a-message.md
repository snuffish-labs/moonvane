# 2874. A template is used with a message, which carries its source where that fits

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A template can be used from the stage's Templates tab and from New session
([#2779](https://github.com/snuffish-labs/moonvane/issues/2779)). A use must also work in a session that started
before the template was saved, and for a template that is too large for one message. A session knows the templates
its prompt listed when it started, and gets `surface_template` only when that list has one of your own
([2793](2793-your-own-templates-are-in-the-profile.md), [2816](2816-a-templates-last-use-is-kept-in-the-profile.md)).
A session in a worktree, a coordinator's and a scheduled one don't work in the folder the project's templates are in.

## Decision

- **Using a template sends the session a message,** written by `templateMessage` in
  `src/renderer/parts/use-template.ts`. Claude then opens the surface with `surface_open`, with this case's content.
  The window opens nothing itself: the template's example data isn't the case's, and only Claude has that.
- **A project's template, in a session that works in that folder, is named by its file** under `.moonvane/surfaces/`.
  Claude reads it there, at any size.
- **Any other goes in the message as source.** That reaches a session that started before the template was saved, one
  whose prompt doesn't list it, and one that works in another folder.
- **One of your own that is too large for a message is named for `surface_template`,** and the message says to stop
  and say so where the session has no such tool or the tool has no such file.
- **A project's that large, for a session in another folder, isn't sent.** The window says so, and to move it to your
  own.
- **Core is left as it is.** The session host hands out `surface_template` as 2793 and 2816 say, and a use changes
  nothing there.
- **A use is kept once the message is on its way,** with `templates.used`. One that can't be kept is said on its own
  and stops nothing: the session has the message by then.

What we didn't pick: handing every session `surface_template` so that a use only ever names a file, which gives the
tool to sessions whose prompt lists no template of yours and undoes *kept from Claude*; and the window opening the
surface itself from the template, which shows the example's data as if it were this case's.

## Consequences

- The source of a template is in the chat, as a message of yours, where it goes in the message.
- A template kept from Claude can still be used: the use is the user's own, and its source goes in the message.
- One of your own that is too large for a message can't be used in a session whose prompt listed none of yours.
  Claude says so there. Handing the tool out wherever main names the folder would close this.
- A cloud session and a plan take no template, and New session says so before it starts either.
