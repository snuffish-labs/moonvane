// The editor itself (plan ME): ProseMirror's view of a text, with what it does on typing, pasting and the / menu.

import { history } from "prosemirror-history";
import { Fragment, type Node, type ResolvedPos, Slice } from "prosemirror-model";
import { EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "prosemirror-state";
import { isInTable, tableEditing } from "prosemirror-tables";
import { Decoration, DecorationSet, type EditorView } from "prosemirror-view";
import { ranked } from "../fuzzy.js";
import { safeHref } from "../parts/safe-href.js";
import { type Kind, kindsOf } from "./commands.js";
import { asLines, type Format, hasOnlyLines, MARKDOWN } from "./format.js";
import { keys, signsInPoints, typingRules } from "./rules.js";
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

/** Keeps each point one line where the text can hold nothing else, with the caret where it was in its words. */
const flatPoints = new Plugin({
  appendTransaction(_, __, state) {
    if (hasOnlyLines(state.doc)) return null;
    const { $from, $to } = state.selection;
    const flat = asLines(state.doc);
    const [was, now] = [wordsIn(state.doc), wordsIn(flat)];
    const moved = ({ pos }: ResolvedPos) => {
      const at = was.findLastIndex((start) => start <= pos);
      return (now[at] ?? 1) + pos - (was[at] ?? pos);
    };
    const tr = state.tr.replaceWith(0, state.doc.content.size, flat.content);
    return tr.setSelection(TextSelection.between(tr.doc.resolve(moved($from)), tr.doc.resolve(moved($to))));
  },
});

/** Where the words of each block start. */
function wordsIn(doc: Node): number[] {
  const starts: number[] = [];
  doc.descendants((node, pos) => {
    if (node.isTextblock) starts.push(pos + 1);
  });
  return starts;
}

/** A task starts with words in markdown, so one that starts with a heading or code is a point. */
const plainTasks = new Plugin({
  appendTransaction(_, __, state) {
    const { tr } = state;
    state.doc.descendants((node, pos) => {
      const isTask = node.type === nodes.item && node.attrs.checked !== null;
      if (isTask && node.firstChild?.type !== nodes.paragraph) tr.setNodeAttribute(pos, "checked", null);
    });
    return tr.docChanged ? tr : null;
  },
});

export const boxClick = (view: EditorView, target: EventTarget | null): boolean => {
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

/** The block that all of what is copied was in, which is copied as words alone; null for more than one. */
function wordsOf({ content, openStart, openEnd }: Slice): Node | null {
  let node = content.childCount === 1 ? content.firstChild : null;
  for (let depth = 1; node && !node.isTextblock; depth++)
    node = node.childCount === 1 && depth < Math.min(openStart, openEnd) ? node.firstChild : null;
  return openStart > 0 && openEnd > 0 ? node : null;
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
      ...(onlyLines ? [signsInPoints] : []),
      typingRules(onlyLines),
      ...keys(onlyLines),
      history(),
      lineBelow,
      ...(onlyLines ? [flatPoints, plainLinks] : [plainTasks, markedCell, tableEditing()]),
    ],
  });

/** What the view does with a press or a paste, apart from its keys. */
export const propsOf = ({ onlyLines }: Format) => ({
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
    const words = wordsOf(slice);
    if (words?.type === nodes.codeBlock) return words.textContent;
    if (words) return MARKDOWN.read("").write(nodes.doc.create(null, nodes.paragraph.create(null, words.content)));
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

/** Where in the text the block the caret is in ends: another put there leaves the words around the caret as they are. */
export function underCaret({ doc, selection: { $to } }: EditorState, write: (doc: Node) => string): [number, number] {
  const at = write(doc.cut(0, $to.depth === 0 ? $to.pos : $to.after(1))).trimEnd().length;
  return [at, at];
}

/** The caret at `offset` of the text, as near as its marks allow. */
export function caretAt(doc: Node, text: string, { read }: Format, offset: number): TextSelection {
  const size = offset >= text.trimEnd().length ? doc.content.size : read(text.slice(0, offset)).doc.content.size;
  const at = doc.resolve(Math.min(Math.max(size - 1, 0), doc.content.size));
  const near = TextSelection.near(at, -1);
  return near instanceof TextSelection ? near : TextSelection.create(doc, 1);
}
