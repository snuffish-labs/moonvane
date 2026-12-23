# 0073. Code has thirteen roles, and variables stay plain

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

[Decision 0024](0024-shiki-code-view.md) maps Shiki's scopes onto eight `--code-*` roles. In a C# file that leaves
properties and parameters in the text's own colour, operators in the punctuation's grey, and a comment in the same grey
as a bracket. The diff board (plan step DX3) reads easier because more of the code says what it is, and because a
comment doesn't look like code.

## Decision

- **Eight roles become thirteen:** keyword, function, type, attribute, string, number, operator, property, parameter,
  tag, punctuation, comment and a doc comment's words. An attribute has a role of its own in the type's colour. The
  colours are in [`DESIGN.md`](../../DESIGN.md).
- **Variables stay plain, on purpose.** They are most of the names in a file. In `--fg` they are the calm base the
  other roles stand out from, and what a selection or a search lands on stays easy to read. A field counts as a
  variable where the grammar can't tell the two apart.
- **Parameters, comments and doc comments are italic,** in JetBrains Mono Italic, bundled beside the upright font. A
  slant tells a comment from punctuation where the two share a grey, and a parameter from a string or an error where
  colour alone wouldn't.
- **A doc comment is part comment, part markup:** its words are the doc role, its tags the tag role and its brackets
  punctuation. A token also says whether it is inside a comment or a string, so the sticky scroll line, the name under
  the pointer and the list of symbols still skip a tag in a comment.
- **Every place that shows code takes the same roles:** the chat, the code view, a surface's code and the diffs.
- **Code on a stronger ground takes a darker step in Latte** (`--word-*`): a diff's changed words, a review's
  line under the pointer or with the cursor, the line a peek opens at and a surface's line with a comment.

The rest of 0024 stands.

## Consequences

- Each role is at least 4.5:1 on every ground it stands on. Three of the board's Latte values were just under it on
  `--surface` and `--surface-sunken`, where the chat shows code, and are one step darker in one channel: function
  `#155ded`, string `#0f7a00` and tag `#007389`.
- Punctuation and comments are quieter than they were. Under a selection, which is there for a moment, they come down
  to about 2.6:1 in Mocha, and a parameter or a keyword to about 2.8:1 in Latte.
- The italic is one more font file to load where code has a comment or a parameter, 22 KB for Latin text. It comes from
  the font package MoonVane already bundles.
- A string's quotes take the string's colour, and a type is yellow where it was teal.
