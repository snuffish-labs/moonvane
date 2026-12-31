# 2880. A template draft is a file in the profile, and has a name of its own

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

Making a template with help ([#2789](https://github.com/snuffish-labs/moonvane/issues/2789)) keeps what you make from
the first sentence, before it has a name or a shelf, and lists it in the Library's Drafts until you name and save it.
That needs a place for a template that isn't one yet, and a word for it. The glossary already has a *draft*: what
Claude writes for someone else and only you post.

## Decision

- **It is called a template draft.** `TemplateDraft` in code, `templateDrafts` on the bridge, `template-drafts:*` on
  the channels and `template-drafts` in the profile. The Library's shelf still says Drafts, where nothing else is
  meant. A draft, with no other word, stays the one that only you post.
- **One JSON file each, in `template-drafts` in the profile.** Never in a project's folder, so a template that isn't
  done is not committed by accident, and a draft needs no folder to be in.
- **Not a `.kdl` file, and not in `library`.** A draft holds what you asked for beside its source, and its source may
  be empty or wrong for a while. As JSON in a folder of its own, no code that lists templates can take it for one: a
  draft is told to no session and offered nowhere because nothing reads it there, not because something filters it.
- **Main names a draft by an id it makes,** a UUID, and takes nothing else from the window: never a path or a file
  name. Only a file called `<id>.json` is a draft. A link by such a name is listed, so it can be deleted, and never
  read.
- **Name and save is the path Save as template has,** with a name and a shelf: the same function answers both. The
  template is written first, and the draft's file is removed only after that. A save that is refused leaves the draft.
  A draft that is saved is removed, not put in the trash: it is on the shelf now. Main makes one change to the drafts
  at a time, so nothing is written to a draft while it is saved; what was asked meanwhile finds the draft gone, and
  says so.
- **Deleting a draft moves its file to the system's trash,** as deleting a template does.
- **A draft's source is text to main.** Listing parses it for a title and its first error. Nothing runs it: a draft
  whose surface holds a `sandbox` is listed like any other, and whether it may be drawn is the window's question, by
  the Drawings with code setting, as for a template.
- **Main tells the window after each change it makes** (`template-drafts:changed`), and doesn't watch the folder.
  Nothing but MoonVane writes there in normal use, and a watcher is one more thing to fail.
- **A draft is small on purpose:** at most 16,000 characters of what you asked for and 1,000,000 of source, checked
  where they enter main, since the window writes a draft again and again as the talk goes.

What we didn't pick: a `drafts` folder inside `library`, which every reader of the shelf would have to skip; a draft
as a `.kdl` file with its sentence in a comment, which can't be empty and reads as a template to anyone who finds it;
one `drafts.json` for all, which is rewritten whole for every change of one; and the plain name "draft", which would
have two meanings in one app.

## Consequences

- A draft is on this computer only. Nothing sends it anywhere, and another computer's MoonVane doesn't have it.
- A draft changed by hand in the profile shows at the next list, not at once.
- A draft is checked without a project's macros, since it belongs to no project, as Save as template checks a
  surface. One drawn with a project's macro lists with an error, and isn't saved as it is.
- The draft doesn't say which talk it belongs to, or how far it has come beyond whether anything is drawn. The view
  over this (plan LB11) adds what it needs to the file, which is why it is JSON.
- Nothing in the window calls these yet: the Library's Drafts shelf does.
