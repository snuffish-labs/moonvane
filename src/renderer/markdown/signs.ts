// What @, # and ! list in a text as it looks: the lists of @ui-sdk's TriggerMenu, which reads and writes the editor here.

import type { EditorChange, TextEditorAdapter } from "@ui-sdk/react/trigger-menu";
import type { Node } from "prosemirror-model";
import { type EditorState, TextSelection, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { marks, nodes } from "./schema.js";

/** Marks a change the list made itself, which opens no list. */
const LISTED = "listed";

/** The words of a block, a character for each place in it. */
const wordsOf = (block: Node, to = block.content.size) =>
  block.textBetween(0, to, undefined, (leaf) => (leaf.type === nodes.break ? "\n" : "\uFFFC"));

/** What `tr` put where, for the lists; null when it changed no text. */
function inputOf(tr: Transaction): EditorChange | null {
  let input: EditorChange | null = null;
  tr.mapping.maps[0]?.forEach((start, end, from, to) => {
    const inserted = tr.docs[1] ?? tr.doc;
    const text = inserted.textBetween(from, Math.min(to, inserted.content.size), "\n", "\uFFFC");
    input = { type: "input", inserted: text, range: { start, end }, user: !tr.getMeta(LISTED) };
  });
  return input;
}

/** The lists' way into the view, and what tells them of each change. Places in the document are its offsets. */
export function signsIn(view: EditorView) {
  const listeners = new Set<(change: EditorChange) => void>();
  const tell = (change: EditorChange) => {
    for (const listener of listeners) listener(change);
  };
  const editor: TextEditorAdapter = {
    element: view.dom,
    textBefore(length) {
      const { $from, empty } = view.state.selection;
      const block = $from.parent;
      const isCode = block.type === nodes.codeBlock || marks.code.isInSet(view.state.storedMarks ?? $from.marks());
      if (!view.hasFocus() || !empty || !block.isTextblock || isCode) return null;
      // The line starts anew with its block.
      const text = `\n${wordsOf(block, $from.parentOffset)}`.slice(-length);
      return { text, offset: $from.pos - text.length };
    },
    selection: () => (view.hasFocus() ? { start: view.state.selection.from, end: view.state.selection.to } : null),
    rectAt(offset) {
      if (offset > view.state.doc.content.size) return null;
      const { left, top, bottom } = view.coordsAtPos(offset);
      return { x: left, y: top, width: 0, height: bottom - top };
    },
    replace({ start, end }, content) {
      const text = typeof content === "string" ? content : content.label;
      const tr = view.state.tr.insertText(text, start, end).setMeta(LISTED, true);
      view.dispatch(tr.setSelection(TextSelection.create(tr.doc, start + text.length)).scrollIntoView());
      view.focus();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    composing: () => view.composing,
  };
  return {
    editor,
    changed(tr: Transaction) {
      const input = inputOf(tr);
      if (input) tell(input);
      else if (tr.selectionSet) tell({ type: "selection" });
    },
    /** Says that what is before the caret was typed just now. */
    typed() {
      const { from } = view.state.selection;
      const inserted = view.state.doc.textBetween(Math.max(0, from - 1), from);
      tell({
        type: "input",
        inserted,
        range: { start: from - inserted.length, end: from - inserted.length },
        user: true,
      });
    },
    moved: () => tell({ type: "selection" }),
  };
}

/** Marks whom the text names. Nobody is named in code. */
export function markedIn({ doc }: EditorState, marked: (text: string) => { from: number; to: number }[]) {
  const found: Decoration[] = [];
  doc.descendants((block, pos) => {
    if (!block.isTextblock) return true;
    if (block.type === nodes.codeBlock) return false;
    let words = wordsOf(block);
    block.forEach((node, at) => {
      if (marks.code.isInSet(node.marks))
        words = words.slice(0, at) + " ".repeat(node.nodeSize) + words.slice(at + node.nodeSize);
    });
    for (const { from, to } of marked(words))
      found.push(Decoration.inline(pos + 1 + from, pos + 1 + to, { class: "kd-prose-named" }));
    return false;
  });
  return DecorationSet.create(doc, found);
}
