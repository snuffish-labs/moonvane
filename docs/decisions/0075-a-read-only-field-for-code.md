# 0075. A review's code is a read-only text field, not an editor engine

- **Status:** Accepted
- **Date:** 2026-12-23

## Context

A review's diff should read like an editor: a cursor in the code, the platform's own keys to move and select with, and
comments that start from what is selected (tracking issue
[#1354](https://github.com/snuffish-labs/moonvane/issues/1354)). Until now the lines were plain elements, so there was
a selection by mouse and no cursor.

Three ways were open. The sizes are minified JavaScript, measured on 2026-12-23. The renderer had 1,642 kB of it, against
a budget of 1,660 kB.

| Way | Adds | What it means |
| --- | --- | --- |
| Our own lines as one `contenteditable` field that refuses every edit | 6 kB | Chromium moves the cursor and selects. Drafts, threads, suggestions, wrapping and colours stay as they are |
| CodeMirror 6.44 (state, view, commands), and with its merge view | 280 kB, 317 kB | The lines, the gutter and everything between them are built again as its decorations and widgets |
| Monaco 0.58 | 4,646 kB | The same, with VS Code's own look, and a worker |

## Decision

- **Each file's lines are one text field**, with `contenteditable`, `role="textbox"` and `aria-multiline`. Its cursor, its
  keys on each platform, its word and line selection and its scrolling are the browser's. MoonVane adds none of its own,
  apart from ⇥, which leaves for the next control from the cursor's line instead of from the file's top.
- **Nothing written changes a line.** `beforeinput`, paste, cut and drop are refused, wherever the focus is while the
  cursor stands in the code. An input method writes before it can be refused, so its line is drawn again and the cursor
  put back. A comment's own box stands inside the field and takes its typing.
- **What stands between the lines isn't editable**, so the browser steps over it.
- **Numbers, signs and the + are drawn by the style, not elements**, so the cursor never goes into them. The words
  *added* and *removed* are said through the drawn text's alternative.
- **Split view opens one of its sides at a time** ([decision 0076](0076-split-opens-one-side.md)), since its two sides run
  through each other in the page.
- **A whole file is the same kind of field**: the peek's code and a code block opened large (`whole-file.ts`). Its far
  lines are drawn only as they come near, so its cursor is kept as a line and a column. A code block inside a reply stays
  plain text, since a selection couldn't run from the words around it into a field.

CodeMirror 6 stays the way back if a screen reader or an input method can't be made to work.

## Consequences

- Chromium tells screen readers that a `contenteditable` field can be written in, whatever its `aria-readonly` says. The
  field's description says *Read-only* in words.
- A key with no meaning in a review does nothing in the code, and shortcuts without a modifier go on working there,
  since `typing()` knows a read-only field.
- React and the browser share the field's elements. Lines are only redrawn whole, and `useCodeField` puts the selection
  back when colours arrive or a gap opens.
- What the browser can't do in a read-only field, such as several cursors or a rectangle of code, isn't there.
