# 2932. A change to a template is a draft that knows its template

- **Status:** Accepted
- **Date:** 2027-01-01
- **Amends:** [2801. No change to a template writes over a file](2801-no-change-to-a-template-writes-over-a-file.md)

## Context

You could rename, describe, copy, move and delete a template, but not change what it draws without an editor outside
MoonVane ([#2780](https://github.com/snuffish-labs/moonvane/issues/2780)). From three drawn directions the user picked on
2027-01-01 to do it in the view for making a template, where Claude can change it or you write the source yourself. That
view works on [template drafts](2880-a-template-draft-is-a-file-in-the-profile.md), each with
[a talk of its own](2890-a-session-that-makes-a-template-draws-its-draft.md). What was missing is a draft that starts
from a template and goes back to it, and a save that writes over a file, which 2801 left out.

## Decision

- **A change is a template draft with one more fact:** the template it changes (`of` in the draft's file), by the path
  of its file and what that held when the draft was made. It begins as the whole file, so the example data comes along.
  Nothing else is new: it lists, is written, has its talk and is deleted as any draft, and it is there after a quit.
- **One draft for each template.** Asked for again, it is the one that is there, with what you changed so far. One in
  which nothing was changed or asked yet takes the template as it is now.
- **The draft goes on with its template when MoonVane renames, describes or moves that.** Its path follows, and the new
  name or use goes into the draft too, so that a save doesn't bring the old one back. A change made outside MoonVane isn't
  followed.
- **A template that is deleted leaves its draft,** which can then only be saved as a new one. When a file of that name is
  there again, the draft is of that one: updating a template from a surface deletes it and saves another in its place.
- **A save writes only over what the draft was made from.** When the file holds anything else, nothing is written, and the
  window gets what it holds now. Main looks before it puts the old content in the trash, and again after.
- **What the template held goes to the system's trash first,** as a file of the template's name, one for each save that
  changes something. Without that copy, nothing is written. The copy is made in the profile: Linux's trash doesn't take a
  file from every other disk, such as the one the temporary folder may be on.
- **Source with a mistake isn't saved,** and the refusal names the line. It is checked with the macros of the
  project's kit, or with none for one of your own, as the list does it. Saving the draft as a new template on that
  project's shelf takes those macros too, where the kit is read.
- **A template in a worktree MoonVane made gets no draft,** as it gets no other change but a delete
  ([2941](2941-a-worktrees-templates-are-read-by-its-own-trust.md)): it can be changed once its repository's folder has it.
- **A file keeps its line endings.** A text field gives every line the same one, so a file with Windows line endings gets
  them back.
- **The first message of its talk has the template in it,** as [using a template](2874-a-template-is-used-with-a-message.md)
  does, and says that it is one you have. So Claude needs no way to read a shelf, and the session host nothing new. What
  Claude draws comes back without the lines that say a template's name and use, so main keeps those of the draft.

What we didn't pick:

- **Writing to the template as you type,** with a way back in the window. Each half-done change would be what the next
  session starts from.
- **A write the window could ask for by itself,** for any template. Only a draft's save needs one.
- **Writing both versions into one file** when someone changed it outside. It would be no template until you mend it.

## Consequences

- Leaving the view asks nothing: the change stays in Drafts.
- Ten saves of one template leave ten files in the trash, which you empty as you do your own.
- When the template was changed outside, the draft can be saved as a new template or deleted. Taking in the other change
  is done by hand, until a view offers more.
- Claude's drawing has the kit's macros opened into what they stand for. So a template that used a macro no longer does
  once Claude changed it; one you change in its source still does.
- Saving a draft as a new template in a worktree MoonVane made takes no macros: it is refused there when it uses one.
- A template whose source is too long for one message, 20,000 characters with what you ask, can only be changed in its
  source.
