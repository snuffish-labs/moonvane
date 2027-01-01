# 2944. Your change to a draft's source reaches its session, and Claude draws nothing over it unseen

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2890. A session that makes a template draws its draft, and main keeps it](2890-a-session-that-makes-a-template-draws-its-draft.md)

## Context

The view for making a template ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)) lets you change the
draft's source while you and Claude talk about it. Record 2890 left open how: while the draft's session is open the
draft is what its surface shows, so a source written to the file alone lasts until Claude draws next, and Claude then
goes on from a surface that isn't the one you see. You and Claude can also change the draft in the same second.

## Decision

- **The file first, then the surface.** `template-drafts:write` writes the draft's file as before, and main hands the same
  text to the draft's open session. The session host puts it on the draft's surface, in place. There is no second way
  to write a draft.
- **At each start the session gets your source,** once its stage is back, when you wrote it after the session last drew. You
  can change a draft while its session is stopped, and its stage is as Claude left it. The file says whose source it
  holds (`mine`), so what Claude drew and main couldn't keep is never put back to an older file.
- **What you wrote wins over what was drawn without it.** Each change has an id, and what the host says of its draft
  carries the id of your last change it has. Main keeps no draft from a host that hasn't got your last one yet.
- **Claude hears of it.** A `UserPromptSubmit` hook gives Claude the source as it is now with your next message. When Claude
  opens, patches or closes the draft's surface before that, the tool refuses and answers with the source, and Claude
  draws again from it. Each agent is told for itself, so a subagent that was told leaves the main one still to hear.
  What they were told is part of the stage that a rewind brings back.
- **A source that can't be drawn stays in the file.** The surface keeps the last one that could, and the view says what is
  wrong. When Claude draws anew meanwhile, the view offers yours back.
- **Your own drawing with code is kept while those are off,** as one that was open when you turned them off is: it stands
  on the surface and doesn't run.

What we didn't pick: a message to Claude for each change, which would fill the talk while you type; merging your text with
what Claude draws, since a patch names blocks that may be gone; and locking the source while Claude works, which can
take minutes.

## Consequences

- Claude can be refused more than once while you go on typing during its turn.
- Data over about 50,000 characters is left out of what Claude is told, and Claude is told to patch, so the data stays.
- When you give the surface another id, the draft moves to that, and a surface that had the id gives way.
