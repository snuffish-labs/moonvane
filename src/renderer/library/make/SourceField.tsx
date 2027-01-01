// The source of a template's draft as you change it (plan LB11; picture A-2-mistake): its lines with their numbers, each
// mistake under the line it is in.

import { baseKeymap, splitBlock } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { keymap } from "prosemirror-keymap";
import { Fragment, type Node, Schema, Slice } from "prosemirror-model";
import { EditorState, TextSelection } from "prosemirror-state";
import { Decoration, DecorationSet, EditorView } from "prosemirror-view";
import { useLayoutEffect, useRef } from "react";
import type { Mistake } from "../shelves.js";
import { type HighlightSpan, highlightKdl } from "./kdl-highlight.js";

const schema = new Schema({
  nodes: {
    doc: { content: "line+" },
    line: { content: "text*", toDOM: () => ["div", { class: "kd-make-line" }, 0], parseDOM: [{ tag: "div" }] },
    text: {},
  },
});

const linesOf = (text: string): Node[] =>
  text.split(/\r\n?|\n/).map((line) => schema.node("line", null, line === "" ? [] : [schema.text(line)]));
const docOf = (text: string): Node => schema.node("doc", null, linesOf(text));
const sourceOf = (doc: Node): string => doc.textBetween(0, doc.content.size, "\n");

/** Where line `line` ends in the document, and where it begins; null past the last. */
function lineAt(doc: Node, line: number): { from: number; to: number } | null {
  if (line < 1 || line > doc.childCount) return null;
  let from = 0;
  for (let i = 0; i < line - 1; i += 1) from += doc.child(i).nodeSize;
  return { from, to: from + doc.child(line - 1).nodeSize };
}

/** Attributes for one syntax span: a `--code-*` role or a quiet frontmatter tone. */
const spanAttrs = (span: HighlightSpan) =>
  "role" in span
    ? { class: "kd-code", "data-kind": span.role }
    : { class: "kd-make-meta", ...(span.meta === "faint" ? { "data-faint": "" } : {}) };

/** Syntax decorations for every line and the leading frontmatter band. */
function syntaxMarks(doc: Node): Decoration[] {
  const texts: string[] = [];
  for (let i = 0; i < doc.childCount; i += 1) texts.push(doc.child(i).textContent);
  const highlighted = highlightKdl(texts);
  const marks: Decoration[] = [];
  let offset = 0;
  for (let i = 0; i < doc.childCount; i += 1) {
    const from = offset;
    const to = from + doc.child(i).nodeSize;
    offset = to;
    const line = highlighted[i];
    if (!line) continue;
    if (line.frontmatter) {
      marks.push(
        Decoration.node(from, to, {
          "data-frontmatter": "",
          ...(line.frontmatter === "end" ? { "data-frontmatter-end": "" } : {}),
        }),
      );
    }
    for (const span of line.spans) {
      if (span.from < span.to) marks.push(Decoration.inline(from + 1 + span.from, from + 1 + span.to, spanAttrs(span)));
    }
  }
  return marks;
}

/** Each line with a mistake, marked, with what is wrong under it. */
function mistakeMarks(doc: Node, mistakes: readonly Mistake[]): Decoration[] {
  return mistakes.flatMap(({ line, col, message }) => {
    const at = lineAt(doc, line);
    if (!at) return [];
    const says = () => {
      const under = document.createElement("div");
      under.className = "kd-make-mistake";
      under.contentEditable = "false";
      under.textContent = `Column ${col}: ${message}`;
      return under;
    };
    return [
      Decoration.node(at.from, at.to, { "data-mistake": "" }),
      Decoration.widget(at.to, says, { side: -1, key: `${line}:${col} ${message}` }),
    ];
  });
}

/** Syntax colours for every line, the frontmatter band, and each line with a mistake and what is wrong under it. */
const marksOf = (doc: Node, mistakes: readonly Mistake[]): DecorationSet =>
  DecorationSet.create(doc, [...syntaxMarks(doc), ...mistakeMarks(doc, mistakes)]);

const stateOf = (text: string) =>
  EditorState.create({
    doc: docOf(text),
    plugins: [
      history(),
      keymap({ "Mod-z": undo, "Shift-Mod-z": redo, "Mod-y": redo, Enter: splitBlock }),
      keymap(baseKeymap),
    ],
  });

/** Puts in the plain text of what is pasted or dropped: what a page or an editor has beside it has no place in a source. */
function takesText(view: EditorView, from: DataTransfer | null): boolean {
  const text = from?.getData("text/plain") ?? "";
  if (text !== "") view.dispatch(view.state.tr.replaceSelection(new Slice(Fragment.from(linesOf(text)), 1, 1)));
  return true;
}

export function SourceField(props: {
  label: string;
  text: string;
  mistakes: readonly Mistake[];
  onText: (text: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const view = useRef<EditorView | null>(null);
  const now = useRef(props);
  now.current = props;
  useLayoutEffect(() => {
    if (!host.current) return;
    const made: EditorView = new EditorView(
      { mount: host.current },
      {
        state: stateOf(now.current.text),
        attributes: () => ({
          class: "kd-make-source-text",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": now.current.label,
          "aria-invalid": String(now.current.mistakes.length > 0),
          spellcheck: "false",
          tabindex: "0",
        }),
        decorations: (state) => marksOf(state.doc, now.current.mistakes),
        clipboardTextSerializer: (slice) => slice.content.textBetween(0, slice.content.size, "\n"),
        handlePaste: (on, e) => takesText(on, e.clipboardData),
        handleDrop: (on, e) => {
          const at = on.posAtCoords({ left: e.clientX, top: e.clientY });
          if (at) on.dispatch(on.state.tr.setSelection(TextSelection.near(on.state.doc.resolve(at.pos))));
          return takesText(on, e.dataTransfer);
        },
        handleDOMEvents: {
          // Esc, ⌘↵ and ⌘S are the view's around it.
          keydown: (_, e) => !e.isComposing && (e.key === "Escape" || (e.key === "Enter" && (e.metaKey || e.ctrlKey))),
        },
        dispatchTransaction(tr) {
          made.updateState(made.state.apply(tr));
          if (tr.docChanged) now.current.onText(sourceOf(made.state.doc));
        },
      },
    );
    view.current = made;
    return () => {
      made.destroy();
      view.current = null;
    };
  }, []);
  // Another text than the one written here: what Claude drew. The caret stays on its line.
  useLayoutEffect(() => {
    const made = view.current;
    if (!made || props.text === sourceOf(made.state.doc)) return;
    const { $head } = made.state.selection;
    const [line, col] = [$head.index(0) + 1, $head.parentOffset];
    const next = stateOf(props.text);
    const at = lineAt(next.doc, Math.min(line, next.doc.childCount));
    const caret = at ? Math.min(at.from + 1 + col, at.to - 1) : 1;
    made.updateState(next.apply(next.tr.setSelection(TextSelection.create(next.doc, caret))));
  }, [props.text]);
  // The mistakes were found after the text was drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view reads them from `now`.
  useLayoutEffect(() => view.current?.updateState(view.current.state), [props.mistakes]);
  return (
    <div className="kd-make-source">
      <div ref={host} />
    </div>
  );
}
