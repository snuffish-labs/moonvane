# 2240. Markdown is edited as it looks, and only what you change is written anew

- **Status:** Accepted
- **Date:** 2026-12-28

## Context

Edit on an item's description swapped the formatted text for its markdown in a plain field. Snuffish asked for an editor
where the text looks as it will be read, wherever such text is written
([#2234](https://github.com/snuffish-labs/moonvane/issues/2234)), and wondered if TanStack Markdown, which draws the text
you read, could be it.

The texts are shared with others, on GitHub and in Azure DevOps. An editor that reads a text and writes all of it back in
its own style changes lines nobody touched, and loses what it doesn't know. We tried it on 559 texts of this repository's
issues and pull requests, each read and written back without a change:

| | Written back as it was | Texts whose HTML comments were lost | gzip |
| --- | --- | --- | --- |
| Tiptap, `@tiptap/markdown` | 48 | 202 of 203 | 172 kB |
| Milkdown | 40 | 0 | 174 kB |
| Lexical, `@lexical/markdown` | 53 | 203 of 203 | 189 kB |
| ProseMirror, remark's parser, untouched parts copied | 559 | 0 | 121 kB |

TanStack Markdown can't write markdown, and doesn't say where in the source a part stands.

## Decision

- **ProseMirror's own packages edit, and remark's parser (`mdast-util-from-markdown` with GFM) reads.** The parser says
  where each part stands in the source. ProseMirror never changes a part of a document in place, so a part that is the
  same object as when it was read is untouched, and is copied from the source as it was.
- **What it can't draw stands as it was written.** An HTML comment, `<details>` or a footnote is a small piece of source in
  the text, never left out.
- **You can write in the markdown too.** Snuffish picked direction A, *The text and nothing else*, from
  [three](https://claude.ai/artifact/AR4U1vqG8oucdE2vLAW5Se) on 2026-12-28, and asked for a switch between Preview and
  Markdown. Both hold the same text.
- **A text Azure DevOps keeps as HTML gets a smaller editor:** headings, lists, bold, italic, code and links. The rest can't
  be sent there without changing it. A comment there is sent as the same HTML, so its marks are looks and not signs.
- **TanStack Markdown still draws what you read,** and the editor's own code loads when you start to write.

## Consequences

- A paragraph you change keeps its other words as they were. What you change is written in one style:
  `**bold**`, `-` for a point, and `*italic*`, or `_italic_` in a text that writes it so.
- Undo starts anew when you change the text in the other view.
- We own the menus and the table's controls, which Tiptap and Milkdown have ready.
