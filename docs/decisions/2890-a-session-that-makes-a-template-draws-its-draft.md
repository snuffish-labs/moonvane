# 2890. A session that makes a template draws its draft, and main keeps it

- **Status:** Accepted
- **Date:** 2026-12-31
- **Amended by:** [2944. Your change to a draft's source reaches its session, and Claude draws nothing over it unseen](2944-your-change-to-a-drafts-source-reaches-its-session.md)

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
- **The draft is one surface: the first that Claude itself shows without waiting.** Each time that surface opens or
  is patched, by Claude or by a subagent it gave a part of it, the session host hands main its source, printed the way
  Save as template prints it: with the data it shows in a comment at its top, but for its live feeds, which MoonVane
  reads again wherever a surface is shown. A surface that waits for your reply is a part of the talk, and one a
  subagent opened is its own, so neither is the draft. Only a surface Claude opens begins the draft, never one it
  patches: a question that waited when the session stopped is open again afterwards and waits no more. Any other surface Claude shows, a table of the fields or two
  layouts to compare, is not kept, and the tool's answer tells Claude so: without that, the last thing shown would
  write over the draft. At each later start main names the surface the draft holds (`--draft-surface`), so a session
  that goes on keeps to it; a session server, which starts a session again without main, keeps that flag as the host
  last said it. The draft's surface is the draft only while the conversation has it. Closed, or cut away by a rewind,
  it gives way: the next surface Claude opens without waiting is the draft then.
- **Main writes the draft's file, from the host's message.** Not the window: a session draws whether or not a window
  shows it, and a draft that waited for a page to copy it would miss what was drawn meanwhile. The message is checked
  where it enters main, the same caps hold as for the window's own write, and it goes through the same one-at-a-time
  queue. The host says its last draft and its last example data again to a MoonVane that comes to a session already
  running, so what Claude drew while MoonVane was closed is kept too. Said again with nothing new, they leave the
  file as it is, so a draft isn't the one changed last only because MoonVane came back to its session. After a rewind it hands the draft on as its
  surface is then, so the draft goes back with the conversation. A rewind to before the first drawing leaves the draft
  as it was: the talk never empties a draft.
- **Claude names the example data, with a tool of MoonVane's own, `template_examples`.** It gives a name for the data
  the draft shows and up to two more sets of the same shape. The first set is the data the draft is drawn with, and
  that data is kept once, in the draft's source: the draft's file keeps only Claude's name for it (`shown`) beside the
  other sets (`others`). So the first set can't differ from what the draft shows, whichever of the host's two
  messages comes last, and it holds no feed's data. The other sets are two at most, each with a name of 80 characters
  at most, and have 1,000,000 characters of their own, apart from the source's: a set Claude was told is kept never
  stops a later drawing from being kept. The tool refuses more, so Claude is never told that something was kept which
  main then refuses. The tool is there only in a session that makes a template, and needs no approval: it writes
  nothing but that name and those sets into the draft of its own session.
- **The draft's file says where its talk is:** the folder, and the Claude Code session, once the talk has one. With
  that, the draft's session can be had again after it was archived: `template-drafts:talk` answers with the open
  session, else starts one that goes on with that Claude Code session in that folder, else starts a new one whose
  first message is what you asked for. The window gives a folder only for a talk that begins, and main checks it as it
  checks any folder a session starts in. History's Reopen of that Claude Code session starts the draft's session too,
  so there is one session for a draft whichever way you come to it.
- **A draft that is saved or deleted ends the keeping, not the session.** Main takes the draft from the session, so
  its next start is an ordinary one, and tells the host (`template-draft-gone`), once it is ready when it was still
  starting. From then on the tools' answers tell
  Claude that what it draws is no longer kept in a draft, so it doesn't say that it is. A session server that hears
  it starts the session as an ordinary one too.

What we didn't pick: a tool that Claude calls to save the draft, which it would forget or call with something other
than what you see; the window writing the draft from the stage, as above; example data made by MoonVane from the
first set, which gives sets nobody would name and can't make a true edge for a shape it doesn't understand; the
first set's data kept a second time beside its name, which two messages would have to keep the same and which took a
feed's data with it; and a session kind with its own tools in place of the surface tools, which would be a second way
to draw.

## Consequences

- While the draft's surface is open, it is fixed by its id. A surface Claude opens under another id is not the
  draft then, even when it is meant as a new version: Claude is told at once, and the draft stays as it was.
- Claude is also told when the draft's surface was opened as one that waits for a reply, which is a question and not
  kept, and when the draft with its data is more than main keeps.
- The other sets are as Claude named them. The prompt tells Claude to name them again when what the draft asks for
  changes; until it does, they have the shape from before.
- A draft whose talk was in a folder that is gone, or whose talk Claude Code no longer has, has no session to go on
  with: `template-drafts:talk` says which, in History's Reopen's words, and starts nothing. It can still be named and
  saved, or deleted. Beginning a new talk on
  a draft that has one is the view's to add (plan LB11, with Start over).
- While a draft's session is open, the draft is what its surface shows. A source the window writes
  (`template-drafts:write`) lasts until the session next says its draft: at Claude's next drawing, or when MoonVane
  comes back to a session that ran on. A view that lets you change the source during the talk has to change the
  surface, not the file.
- What tries a draft with its first set reads that set's data from the source's comment, as the Library reads a
  template's own data.
- A drawing main can't keep, when the draft's file can't be written or was changed by hand, leaves the draft as it
  was, and only main's log says so until a view shows the draft beside its session.
- Nothing in the window starts such a session yet: the way in is still to be picked.
