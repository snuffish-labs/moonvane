# 2784. A template says its name and its use in comment lines

- **Status:** Accepted
- **Date:** 2026-12-31

## Context

A new session's prompt listed each template of the project kit by its file and its surface's title
([#2774](https://github.com/snuffish-labs/moonvane/issues/2774)). A title names one case, such as *Late orders last
week*, and says nothing of when the template fits. The library for templates
([#2773](https://github.com/snuffish-labs/moonvane/issues/2773)) also needs a name a person can change without changing
the surface.

## Decision

- **A template's file may begin with `# template: <name>` and `# when: <what it is for>`.** The prompt lists the
  template by that name, with what it is for. A file without them goes by its surface's title.
- **They are comments, not props of the surface.** The DSL reads past a comment, so nothing Claude writes or the window
  draws changes, and every file from before still reads. `when` is a prop already, for what shows a node.
- **Only the lines before the surface count,** and the first of each. Copy DSL already puts `# $data:` there.
- **What a template is for is cut at 120 characters,** as a title is: the index costs every session.

What we didn't pick: a file beside each template, which a rename or a move in git can lose, and the name in the file's
name alone, which has no room for what a template is for.

## Consequences

- A name or a use is text from the folder that goes into Claude's prompt, as a title is. The kit is read only in a
  folder the user trusts.
- Nothing writes the lines yet. Save as template gets them with LB3 and LB4.
