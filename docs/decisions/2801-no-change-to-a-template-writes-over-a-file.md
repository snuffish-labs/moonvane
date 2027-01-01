# 2801. No change to a template writes over a file

- **Status:** Accepted, amended by [2932](2932-a-change-to-a-template-is-a-draft-that-knows-it.md) (saving a draft
  writes over the template it changes, with the old content in the trash)
- **Date:** 2026-12-31

## Context

The window can now save a surface under a name, and rename, describe, copy, move and delete a template
([#2776](https://github.com/snuffish-labs/moonvane/issues/2776)). A template is a plain file, often in a repository,
and its name is its file's name. Two templates can want one name, a move can land on a file that is there, and a
delete can be a slip. The library's rule is that nothing is written over or deleted without a way back
([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)).

## Decision

- **A new file is made with `wx`, and a taken name gets a number.** Save, copy, rename and move all go through one
  function in core's `kit.ts`. `tokens.kdl` and `macros.kdl` count as taken on both shelves, since a template of your
  own may move to a project's.
- **A rename or a move writes the new file first, then removes the old one.** If the second step fails, the template is
  there twice, never zero times. The file is named after the name, so git sees a rename as one.
- **A name that gives the file it has changes only the line.** So does what a template is for. That rewrite is one
  rename of a file written beside it, so a crash leaves the old file whole. Only the `# template:` and `# when:` lines
  the file begins with change; its other comments and its surface stay as they are.
- **Delete moves the file to the system's trash** (`shell.trashItem`), also for a file git has. Only main does it.
- **A copy gets its name from the window.** Main has no word of its own for it.
- **A project's template is changed only where its kit is read** ([decision 2795](2795-the-window-lists-a-kit-only-where-trust-is-remembered.md)),
  since each change reads the file. Writing a new file to a project needs no trust, as Save as template never did.
- **A kit's `tokens.kdl` and `macros.kdl` are no templates.** Main refuses those two names on a project's shelf, so a
  rename or a delete can't reach the kit's own files.
- **Your choice of what Claude is told goes along.** `untoldTemplates` has a template by its path, so a rename and a
  move change the entry and a delete drops it.

What we didn't pick: asking before a file is replaced, which needs a view and still loses the old file, and a trash of
MoonVane's own, which nobody would look in.

## Consequences

- Renaming to a name another template has gives `name-2.kdl`. The window can say so; main doesn't refuse.
- A template moved from a project keeps its macro calls. Outside that project it lists with an error.
- A change made outside MoonVane leaves `untoldTemplates` as it was: an entry whose file is gone does nothing.
- Writing source back over a template, for an editor, is not here (plan LB7).
