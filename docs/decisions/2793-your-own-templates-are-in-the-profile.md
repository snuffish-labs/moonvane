# 2793. Your own templates are in the profile, and Claude gets one from MoonVane

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A template belonged to one folder: its kit, `.moonvane/surfaces/`. What you use in every project had no place
([#2775](https://github.com/snuffish-labs/moonvane/issues/2775)). The library for templates
([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)) gives you a shelf of your own beside the project's.
Three things had to be settled: where that shelf is, how Claude reads a template that isn't in its session's folder,
and where your choice of what Claude is told is kept.

## Decision

- **Your own shelf is `library` in the profile folder.** One `.kdl` file per template, in the kit's format. It is apart
  from `~/.moonvane/surfaces/`, which holds the sessions' surface records, and deleting the profile resets it with the
  rest. Main names the folder to each session host (`--own-templates`).
- **Every session is told of them, with no trust card.** They are your own files, so a folder without a kit, and one you
  didn't trust, lists them too. The project's come first, and the 20 templates a prompt takes are for both shelves
  together ([decision 2816](2816-a-templates-last-use-is-kept-in-the-profile.md) made that number a setting). A project's kit is still read only in a folder you trust.
- **Claude gets one's source from a tool of MoonVane's own, `surface_template`.** It returns one `.kdl` file that is
  itself in that folder, by its name, and is there only in a session whose prompt lists one. So no approval card asks
  about a read outside the session's folder, Claude reads nothing else of the profile, and a change to the shelf asks
  as any write outside the folder does.
- **What Claude isn't told of is a setting, `untoldTemplates`,** a list of template files by path. A project's file is
  shared through git, and the choice is yours alone, so it isn't a line in the file. A project's template goes by its
  path in the repository, so a session in a worktree MoonVane made of it keeps the same choice.
- **A template with a `sandbox` is code, on either shelf.** `surface_template` hands its source out as text and says
  when drawings with code are off. Opening it goes through `surface_open`, which refuses a `sandbox` then, as for any
  surface Claude writes. Nothing else runs one.

What we didn't pick:

- **The folder among those the session works in** (`additionalDirectories`). Claude could then read and edit
  everything in it, without a card in a mode that accepts edits.
- **An allow rule for `Read` in that folder.** It hangs on how Claude Code resolves a path, links included, which
  MoonVane doesn't decide.
- **Each template's source in the prompt.** Every session would pay for every template.
- **A second kit folder in your home folder**, such as `~/.moonvane/surfaces/`: MoonVane's `.jsonl` records are there.

## Consequences

- A session started before a template was added, or before you changed what Claude is told, keeps its list: the
  shelves are read once, when it starts.
- An own template that uses a macro is listed only in a project whose kit defines that macro. Elsewhere a notice in
  the chat says it was left out.
- Claude can ask for a template in your shelf by its file name when you name it, also one the prompt had no room
  for. Not one in `untoldTemplates`: the tool answers as for a file that isn't there, so what you keep from Claude
  stays kept. A link in the shelf is no template: the prompt leaves it out and says why.
- The tool is one more in Claude's view, in the sessions that list a template of your own.
