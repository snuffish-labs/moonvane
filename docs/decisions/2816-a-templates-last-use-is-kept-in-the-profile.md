# 2816. A template's last use is kept in the profile, and gives it the prompt's room

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

The Library shows when a template was last used ([#2779](https://github.com/snuffish-labs/moonvane/issues/2779)), and
Settings gets a say in which templates a session's prompt lists and how many
([#2778](https://github.com/snuffish-labs/moonvane/issues/2778)). Until now the prompt took 20 templates for both
shelves, the project's first and then your own, by file name. With more than that, which ones it lists was an
accident of their names.

## Decision

- **A use is kept in `template-uses.json` in the profile,** by the path of the template's file, as a time in ms. Not
  in the template's file: a project's template is in a repository, and using it must not change it. Not in
  `settings.json`: it changes with every use and isn't a choice.
- **A rename and a move through MoonVane carry the use along, and a delete drops it,** as they do for
  `untoldTemplates`. A copy starts as never used.
- **Main names the used templates to a session host, the last used first** (`--used-template`), with the paths the
  session has them at. The host needs the order, not the times.
- **`templatesToldMost` replaces the fixed 20,** for both shelves together. With room for all, the order is the one
  there was. With more than that, the ones used last get the room, the last used first, and then the rest in the order
  there was. So a template of your own that you use can be listed before a project's that you never used.
- **`templatesTold: "none"` is a most of 0.** The host then lists no template, and Claude gets no `surface_template`
  tool, since that is there only when the prompt lists one of your own. The kit's tokens and macros are still read
  and listed: surfaces that use them must still open.
- **`templatesTold: "all"` passes no `--untold-template`.** `untoldTemplates` stays as it is in the file, so `chosen`
  brings your choices back.
- **The offer to save is one sentence in the prompt, only when `offerToSaveTemplate` is on:** 134 characters, 28
  words. Claude decides what "the same kind of surface" is; MoonVane counts nothing.

What we didn't pick: the host reading the profile's file itself, which gives a session a path in the profile to
depend on; counting uses, which favours an old habit over this week's work; and MoonVane counting surfaces by their
shape to make the offer, which needs a rule for "the same kind" that Claude already has a better sense of.

## Consequences

- A session that runs keeps the list it started with. A use counts from the next session.
- A template renamed, moved or deleted outside MoonVane leaves its entry behind, which does nothing.
- A file that can't be read at start is said once, and every template counts as never used until its next use.
- Nothing in the window calls `templates.used` or sets these settings yet: the Library and Settings do.
