# 2890. A session that makes a template draws its draft, and main keeps it

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Making a template with help ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)) is one
[template draft](2880-a-template-draft-is-a-file-in-the-profile.md) and one talk with Claude, shown as a session or as
a view. Claude draws the draft in that talk and changes it as you say what to change, and the draft is kept as it goes,
so that Finish later loses nothing. Before any view shows this, something has to say which session makes which draft,
tell Claude what the session is for, and get what Claude draws into the draft's file. The draft can also be tried with
other data before it is saved, and the picked board names three sets: "Last week", "Week 51" and "A week with no
orders".

## Decision

- **The talk is a session like any other, with one more fact:** the template draft it makes. Main keeps the draft's id
  with the open session (`makes`), so it is still that session after a restart, and passes `--makes-template` at each
  start of it. There is no second kind of process and no second chat.
- **Claude is told in its prompt, and draws with the tools it has.** The session's prompt gets a few lines
  (`TEMPLATE_MAKING_PROMPT`): ask first, draw one surface without waiting, keep all that differs between uses in
  `$data`, name the example data, and leave saving to you. The draft is a surface on the stage like any other, so the
  stage, patches and comments work as they do everywhere.
- **The draft is what Claude itself shows without waiting.** Each time it opens or patches such a surface, the
  session host hands main the surface's source, printed the way Save as template prints it, with its data. A surface
  that waits for your reply is a part of the talk, and a subagent's is its own, so neither is taken. When Claude shows
  two, the one drawn last is the draft: the prompt tells it to keep to one.
- **Main writes the draft's file, from the host's message.** Not the window: a session draws whether or not a window
  shows it, and a draft that waited for a page to copy it would miss what was drawn meanwhile. The message is checked
  where it enters main, the same caps hold as for the window's own write, and it goes through the same one-at-a-time
  queue, so a drawing that comes while the draft is saved finds it gone.
- **Claude names the example data, with a tool of MoonVane's own, `template_examples`.** It gives a name for the data
  the draft shows and up to two more sets of the same shape. The first set's data is taken from the open surface, not
  from Claude's call, so the first is always the one it drew from. The sets are kept in the draft's file, three at
  most, each with a name. The tool is there only in a session that makes a template, and needs no approval: it writes
  nothing but those sets into the draft of its own session.
- **The draft's file says where its talk is:** the folder, and the Claude Code session, once the talk has one. With
  that, the draft's session can be had again after it was archived: `template-drafts:talk` answers with the open
  session, else starts one that goes on with that Claude Code session in that folder, else starts a new one whose
  first message is what you asked for. The window gives a folder only for a talk that begins, and main checks it as it
  checks any folder a session starts in.
- **A draft that is gone ends the keeping, not the session.** After Name and save, or a delete, what the session
  draws is a surface like any other; main notes in its log that there was no draft to keep it in.

What we didn't pick: a tool that Claude calls to save the draft, which it would forget or call with something other
than what you see; the window writing the draft from the stage, as above; example data made by MoonVane from the
first set, which gives sets nobody would name and can't make a true edge for a shape it doesn't understand; and a
session kind with its own tools in place of the surface tools, which would be a second way to draw.

## Consequences

- Reopening the talk from History starts an ordinary session, which keeps nothing in the draft. Only
  `template-drafts:talk` goes on with it as the draft's session.
- The first set's data is as the draft showed it when Claude named the sets. The prompt tells Claude to name them
  again when what the draft asks for changes; until it does, the sets are from before.
- A session with a draft is told so for as long as it is open, also after its draft was saved. What the bench shows
  then is the view's to say (plan LB11).
- Nothing in the window starts such a session yet: the way in is still to be picked.
