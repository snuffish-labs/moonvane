// The editor itself (plan ME): ProseMirror's view of a text, with what it does on typing, pasting and the / menu.

import { history } from "prosemirror-history";
import { Fragment, type Node, Slice } from "prosemirror-model";
import { type Command, EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "prosemirror-state";
import { isInTable, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { ranked } from "../fuzzy.js";
import { safeHref } from "../parts/safe-href.js";
import { type Kind, kindsOf } from "./commands.js";
import { asLines, type Format, MARKDOWN } from "./format.js";
import { keys, typingRules } from "./rules.js";
import { BARE, marks, nodes, schema } from "./schema.js";

/** The / menu: where its sign stands, and which of what it lists is picked. */
type Adding = { at: number; picked: number };
const ADDING = new PluginKey<Adding | null>("adding");

/** What the / menu lists for what is typed after the sign; null when it isn't open. */
export function addingIn(state: EditorState, onlyLines: boolean): (Adding & { kinds: Kind[]; to: number }) | null {
  const adding = ADDING.getState(state);
  if (!adding) return null;
  const { from: to } = state.selection;
  const kinds = kindsOf(onlyLines).filter((kind) => kind.id !== "text");
  const found = ranked(kinds, state.doc.textBetween(adding.at + 1, to), (kind) => kind.name);
  return found.length === 0 ? null : { ...adding, kinds: found, to, picked: Math.min(adding.picked, found.length - 1) };
}

/** Takes the sign and what was typed after it out of the text, and makes the kind there. */
export function addKind(view: EditorView, { at, to }: { at: number; to: number }, kind: Kind): void {
  view.dispatch(view.state.tr.delete(at, to));
  kind.run(view.state, view.dispatch, view);
  view.focus();
}

/** The same, until something else is typed; it closes where its sign is gone or the caret has left the word after it. */
function nextAdding(tr: Transaction, was: Adding | null, state: EditorState): Adding | null {
  const said: Adding | null | undefined = tr.getMeta(ADDING);
  if (said !== undefined) return said;
  if (!was) return null;
  const at = tr.mapping.map(was.at, -1);
  const { $from, empty } = state.selection;
  if (
    !empty ||
    at < $from.start() ||
    $from.pos <= at ||
    !/^\/[\p{L}\p{N}]*$/u.test(state.doc.textBetween(at, $from.pos))
  )
    return null;
  return { at, picked: tr.docChanged ? 0 : was.picked };
}

function addMenu(onlyLines: boolean): Plugin {
  return new Plugin<Adding | null>({
    key: ADDING,
    state: { init: () => null, apply: (tr, was, _, state) => nextAdding(tr, was, state) },
    props: {
      handleTextInput(view, from, to, text) {
        const { $from } = view.state.selection;
        const before = $from.parent.textBetween(0, $from.parentOffset, undefined, " ").slice(-1);
        const opens = text === "/" && /^\s?$/.test(before) && $from.parent.type !== nodes.codeBlock;
        if (!opens || isInTable(view.state)) return false;
        view.dispatch(view.state.tr.insertText(text, from, to).setMeta(ADDING, { at: from, picked: 0 }));
        return true;
      },
      handleKeyDown(view, e) {
        const adding = addingIn(view.state, onlyLines);
        if (!adding || e.isComposing || e.metaKey || e.ctrlKey || e.altKey) return false;
        const { at, picked, kinds } = adding;
        const pick = (next: number) =>
          view.dispatch(view.state.tr.setMeta(ADDING, { at, picked: (next + kinds.length) % kinds.length }));
        const kind = kinds[picked];
        if (e.key === "ArrowDown") pick(picked + 1);
        else if (e.key === "ArrowUp") pick(picked - 1);
        else if (e.key === "Escape") view.dispatch(view.state.tr.setMeta(ADDING, null));
        else if ((e.key === "Enter" || e.key === "Tab") && kind) addKind(view, adding, kind);
        else return false;
        return true;
      },
    },
  });
}

/** A line to go on writing on after a table, code or a kept part that ends the text. */
const lineBelow = new Plugin({
  appendTransaction: (_, __, state) => (needsLine(state.doc) ? state.tr.insert(state.doc.content.size, line()) : null),
});
const line = () => nodes.paragraph.create();
const needsLine = (doc: Node) => BARE.has(doc.lastChild?.type);
export const withLine = (doc: Node): Node => (needsLine(doc) ? doc.copy(doc.content.addToEnd(line())) : doc);

/** Shows which cell you write in, and gives a table's bars and handles their room. */
const markedCell = new Plugin({
  props: {
    decorations(state) {
      if (!isInTable(state)) return null;
      const { $from } = state.selection;
      const marked = Array.from({ length: $from.depth }, (_, i) => i + 1).flatMap((depth) => {
        const { type } = $from.node(depth);
        const [from, to] = [$from.before(depth), $from.after(depth)];
        if (type === nodes.table) return [Decoration.node(from, to, { "data-tools": "" })];
        return type === nodes.cell || type === nodes.header ? [Decoration.node(from, to, { "data-on": "" })] : [];
      });
      return DecorationSet.create(state.doc, marked);
    },
  },
});

/** A link and code take no other look in a line of HTML, so words made one lose what else they had. */
const plainLinks = new Plugin({
  appendTransaction(changes, _, state) {
    if (!changes.some((tr) => tr.docChanged)) return null;
    const { tr } = state;
    state.doc.descendants((node, pos) => {
      const link = marks.link.isInSet(node.marks);
      const only = link ?? marks.code.isInSet(node.marks);
      if (!only || node.marks.length === 1) return;
      for (const mark of node.marks) if (mark !== only) tr.removeMark(pos, pos + node.nodeSize, mark);
    });
    return tr.docChanged ? tr : null;
  },
});

const boxClick = (view: EditorView, target: EventTarget | null): boolean => {
  if (!(target instanceof Element) || !target.matches(".kd-prose-box")) return false;
  const $at = view.state.doc.resolve(view.posAtDOM(target, 0));
  for (let depth = $at.depth; depth > 0; depth--) {
    const item = $at.node(depth);
    if (item.type !== nodes.item) continue;
    view.dispatch(view.state.tr.setNodeAttribute($at.before(depth), "checked", !item.attrs.checked));
    return true;
  }
  return false;
};

/** Selected words with an address pasted over them become a link to it. */
function linkOver(view: EditorView, text: string): boolean {
  const { empty, from, to, $from } = view.state.selection;
  const href = /\s/.test(text.trim()) ? null : safeHref(text.trim());
  if (empty || href === null || !$from.parent.type.allowsMarkType(marks.link)) return false;
  view.dispatch(view.state.tr.addMark(from, to, marks.link.create({ href })));
  return true;
}

/** What is copied or cut as a document of its own; null for a part of a table, which can't stand alone. */
function docOf({ content }: Slice): Node | null {
  const inline = content.firstChild?.isInline ? Fragment.from(nodes.paragraph.create(null, content)) : content;
  return nodes.doc.validContent(inline) ? nodes.doc.create(null, inline) : null;
}

/** A slice whose first and last lines run into the text around it. */
const sliceOf = (doc: Node) => {
  const [first, last] = [doc.firstChild, doc.lastChild];
  const isOpen = (node: Node | null) => node?.type === nodes.paragraph;
  return new Slice(doc.content, isOpen(first) ? 1 : 0, isOpen(last) ? 1 : 0);
};

export const stateOf = (doc: Node, onlyLines: boolean): EditorState =>
  EditorState.create({
    doc: withLine(doc),
    plugins: [
      addMenu(onlyLines),
      typingRules(onlyLines),
      ...keys(onlyLines),
      history(),
      lineBelow,
      ...(onlyLines ? [plainLinks] : [markedCell, tableEditing()]),
    ],
  });

/** What the view does with a press or a paste, apart from its keys. */
export const propsOf = ({ onlyLines }: Format) => ({
  handleClick: (view: EditorView, _: number, e: MouseEvent) => boxClick(view, e.target),
  handlePaste: (view: EditorView, e: ClipboardEvent) => linkOver(view, e.clipboardData?.getData("text/plain") ?? ""),
  /** Text that comes without a look is read as markdown, unless it is pasted as plain. */
  clipboardTextParser: (text: string, _: unknown, plain: boolean) =>
    plain
      ? new Slice(
          Fragment.from(
            text.split(/\r?\n/).map((said) => nodes.paragraph.create(null, said ? schema.text(said) : null)),
          ),
          1,
          1,
        )
      : sliceOf(MARKDOWN.read(text).doc),
  clipboardTextSerializer: (slice: Slice) => {
    const doc = docOf(slice);
    return doc ? MARKDOWN.read("").write(doc) : slice.content.textBetween(0, slice.content.size, "\n");
  },
  transformPasted: (slice: Slice) => {
    if (!onlyLines) return slice;
    const doc = docOf(slice);
    return doc ? sliceOf(asLines(doc)) : Slice.empty;
  },
});

/** Whether there is nothing in the text yet, so that it says what it can do. */
export const isEmpty = (doc: Node) =>
  doc.childCount === 1 && doc.firstChild?.type === nodes.paragraph && doc.firstChild.content.size === 0;

/** Where in the text it was read from the caret stands, near enough to go on there. */
export const offsetOf = (state: EditorState, write: (doc: Node) => string): number =>
  write(state.doc.cut(0, state.selection.from)).trimEnd().length;

/** The caret at `offset` of the text, as near as its marks allow. */
export function caretAt(doc: Node, text: string, { read }: Format, offset: number): TextSelection {
  const size = offset >= text.trimEnd().length ? doc.content.size : read(text.slice(0, offset)).doc.content.size;
  const at = doc.resolve(Math.min(Math.max(size - 1, 0), doc.content.size));
  const near = TextSelection.near(at, -1);
  return near instanceof TextSelection ? near : TextSelection.create(doc, 1);
}

/** Whether a command could do something now. */
export const can = (state: EditorState, command: Command) => command(state);
