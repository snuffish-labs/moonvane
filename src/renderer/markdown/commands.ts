// What the editor's keys and menus do to the text (plan ME).

import { lift, setBlockType, wrapIn } from "prosemirror-commands";
import type { Node, NodeType } from "prosemirror-model";
import { liftListItem, wrapInList } from "prosemirror-schema-list";
import { type Command, type EditorState, TextSelection, type Transaction } from "prosemirror-state";
import {
  addColumnAfter,
  addRowAfter,
  deleteColumn,
  deleteRow,
  deleteTable,
  goToNextCell,
  isInTable,
  moveTableColumn,
  moveTableRow,
  selectedRect,
  TableMap,
} from "prosemirror-tables";
import { nodes } from "./schema.js";

/** How far up the block of `type` around the caret is; null when there is none. */
export function depthOf(state: EditorState, type: NodeType): number | null {
  const { $from } = state.selection;
  for (let depth = $from.depth; depth > 0; depth--) if ($from.node(depth).type === type) return depth;
  return null;
}

type ListKind = { ordered: boolean; task: boolean };

/** Makes the points of the innermost list around the selection points of another kind. */
function changeList(state: EditorState, { ordered, task }: ListKind, tr = state.tr): Transaction | null {
  const { $from } = tr.selection;
  let depth = $from.depth;
  while (depth > 0 && $from.node(depth).type !== nodes.list) depth--;
  if (depth === 0) return null;
  const list = $from.node(depth);
  const at = $from.before(depth);
  tr.setNodeMarkup(at, null, { ...list.attrs, ordered });
  list.forEach((item, offset) => {
    const checked = task ? (item.attrs.checked ?? false) : null;
    tr.setNodeMarkup(at + 1 + offset, null, { ...item.attrs, checked });
  });
  return tr;
}

const toList =
  (kind: ListKind): Command =>
  (state, dispatch) => {
    const inList = depthOf(state, nodes.list) !== null;
    if (inList) {
      const tr = changeList(state, kind);
      if (tr) dispatch?.(tr);
      return tr !== null;
    }
    // A point starts with a paragraph, whatever it was before.
    const plain = asParagraphs(state);
    return wrapInList(nodes.list)(
      plain.state,
      dispatch &&
        ((wrapped) => {
          for (const step of wrapped.steps) plain.tr.step(step);
          dispatch(changeList(state, kind, plain.tr) ?? plain.tr);
        }),
    );
  };

/** The state with the selected blocks as paragraphs, and the change that makes them so. */
function asParagraphs(state: EditorState): { state: EditorState; tr: Transaction } {
  let tr = state.tr;
  setBlockType(nodes.paragraph)(state, (made) => {
    tr = made;
  });
  return { state: state.apply(tr), tr };
}

/** Out of the list or the quote it is in, else a plain paragraph. */
const toText: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type !== nodes.paragraph) return setBlockType(nodes.paragraph)(state, dispatch);
  return liftListItem(nodes.item)(state, dispatch) || lift(state, dispatch);
};

export const toHeading =
  (level: number, onlyLines: boolean): Command =>
  (state, dispatch) =>
    onlyLines && depthOf(state, nodes.item) !== null ? false : setBlockType(nodes.heading, { level })(state, dispatch);

/** Puts `node` where the caret is: in the place of an empty paragraph, else after the block it is in. */
const add =
  (make: () => Node): Command =>
  (state, dispatch) => {
    const { $from } = state.selection;
    if (isInTable(state) || !$from.parent.isTextblock || $from.parent.type === nodes.codeBlock) return false;
    const isEmpty = $from.parent.content.size === 0;
    const at = isEmpty ? $from.before() : $from.after();
    const node = make();
    // A point starts with words, so what is added there comes after them.
    const isFirst = $from.depth > 1 && $from.node(-1).type === nodes.item && $from.index(-1) === 0;
    const from = isEmpty && isFirst ? $from.after() : at;
    const { tr } = state;
    tr.replaceWith(from, isEmpty && !isFirst ? $from.after() : from, node);
    // Into its first cell, or on after a line.
    tr.setSelection(TextSelection.near(tr.doc.resolve(from + (node.isAtom ? node.nodeSize : 1))));
    dispatch?.(tr.scrollIntoView());
    return true;
  };

const newTable = () => {
  const row = (type: NodeType) => nodes.row.create(null, [type.create(), type.create()]);
  return nodes.table.create(null, [row(nodes.header), row(nodes.cell), row(nodes.cell)]);
};

/** A kind of block, as the menus name it. `sign`: how markdown writes it. */
export type Kind = {
  id: string;
  name: string;
  sign: string;
  run: Command;
  /** Only adds one; the selected text can't be made one. */
  adds?: true;
};

const KINDS = (onlyLines: boolean): Kind[] => [
  { id: "text", name: "Text", sign: "", run: toText },
  { id: "h1", name: "Heading 1", sign: "#", run: toHeading(1, onlyLines) },
  { id: "h2", name: "Heading 2", sign: "##", run: toHeading(2, onlyLines) },
  { id: "h3", name: "Heading 3", sign: "###", run: toHeading(3, onlyLines) },
  { id: "bullets", name: "Bulleted list", sign: "-", run: toList({ ordered: false, task: false }) },
  { id: "numbers", name: "Numbered list", sign: "1.", run: toList({ ordered: true, task: false }) },
  ...(onlyLines
    ? []
    : ([
        { id: "table", name: "Table", sign: "| |", run: add(newTable), adds: true },
        { id: "tasks", name: "Task list", sign: "[ ]", run: toList({ ordered: false, task: true }) },
        { id: "code", name: "Code block", sign: "```", run: setBlockType(nodes.codeBlock) },
        { id: "quote", name: "Quote", sign: ">", run: wrapIn(nodes.quote) },
        { id: "rule", name: "Divider", sign: "---", run: add(() => nodes.rule.create()), adds: true },
      ] satisfies Kind[])),
];
const OF_LINES = KINDS(true);
const OF_MARKDOWN = KINDS(false);
export const kindsOf = (onlyLines: boolean): readonly Kind[] => (onlyLines ? OF_LINES : OF_MARKDOWN);

/** The kind the caret stands in, by its id. */
export function kindAt(state: EditorState): string {
  const { parent } = state.selection.$from;
  if (parent.type === nodes.heading) return `h${parent.attrs.level}`;
  if (parent.type === nodes.codeBlock) return "code";
  const [list, quote] = [depthOf(state, nodes.list), depthOf(state, nodes.quote)];
  if (list !== null && list > (quote ?? 0)) {
    const { $from } = state.selection;
    if ($from.node(list).attrs.ordered) return "numbers";
    return $from.node(list + 1).attrs.checked === null ? "bullets" : "tasks";
  }
  return quote === null ? "text" : "quote";
}

type Aligns = readonly unknown[];

/** A change to the columns of the table around the caret, which moves how each is set along with them. */
const columns =
  (command: Command, change: (align: Aligns, from: number, to: number) => Aligns): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { table, tableStart, left, right } = selectedRect(state);
    return command(
      state,
      dispatch &&
        ((tr) => {
          const at = tr.mapping.map(tableStart - 1, -1);
          const full = Array.from(
            { length: table.firstChild?.childCount ?? 0 },
            (_, i) => table.attrs.align[i] ?? null,
          );
          if (tr.doc.nodeAt(at)?.type === nodes.table) tr.setNodeAttribute(at, "align", change(full, left, right));
          dispatch(tr);
        }),
    );
  };

const moved = (list: Aligns, from: number, to: number) => {
  const rest = list.filter((_, i) => i !== from);
  return [...rest.slice(0, to), list[from], ...rest.slice(to)];
};

/** Goes to the end of the table's last row, or its last column, so what is added comes after it. */
const fromEnd =
  (end: "right" | "bottom", command: Command): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { map, tableStart, left, top } = selectedRect(state);
    const cell = map.map[end === "right" ? map.width * (top + 1) - 1 : map.width * (map.height - 1) + left] ?? 0;
    const moved = state.apply(state.tr.setSelection(TextSelection.near(state.doc.resolve(tableStart + cell + 1))));
    return command(
      moved,
      dispatch &&
        ((tr) => {
          const { tr: own } = state;
          for (const step of tr.steps) own.step(step);
          dispatch(own);
        }),
    );
  };

export const addColumn = fromEnd(
  "right",
  columns(addColumnAfter, (align) => [...align, null]),
);
export const addRow = fromEnd("bottom", addRowAfter);

/** Keeps the caret in the cell it was in, which is now in another row or column. */
const following =
  (command: Command, to: { row: number; column: number }): Command =>
  (state, dispatch) => {
    const { tableStart } = selectedRect(state);
    return command(
      state,
      dispatch &&
        ((tr) => {
          const at = tr.mapping.map(tableStart - 1, -1);
          const table = tr.doc.nodeAt(at);
          const cell = table && TableMap.get(table).positionAt(to.row, to.column, table);
          if (cell !== null) tr.setSelection(TextSelection.near(tr.doc.resolve(at + cell + 2)));
          dispatch(tr);
        }),
    );
  };

export const moveColumn =
  (by: -1 | 1): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { left, top, map } = selectedRect(state);
    const to = left + by;
    if (to < 0 || to >= map.width) return false;
    const move = moveTableColumn({ from: left, to, select: false });
    const withAlign = columns(move, (align) => moved(align, left, to));
    return following(withAlign, { row: top, column: to })(state, dispatch);
  };

/** Never the header, which markdown has first in every table. */
export const moveRow =
  (by: -1 | 1): Command =>
  (state, dispatch) => {
    if (!isInTable(state)) return false;
    const { left, top, map } = selectedRect(state);
    const to = top + by;
    if (top === 0 || to < 1 || to >= map.height) return false;
    return following(moveTableRow({ from: top, to, select: false }), { row: to, column: left })(state, dispatch);
  };

export const removeColumn: Command = (state, dispatch) => {
  if (!isInTable(state)) return false;
  const { map, left, right } = selectedRect(state);
  if (map.width === right - left) return deleteTable(state, dispatch);
  return columns(deleteColumn, (align, from, to) => align.filter((_, i) => i < from || i >= to))(state, dispatch);
};
export const removeRow: Command = (state, dispatch) =>
  isInTable(state) && selectedRect(state).top > 0 && deleteRow(state, dispatch);

/** The cell under this one, in a new row past the last. */
export const cellUnder: Command = (state, dispatch, view) => {
  if (!isInTable(state)) return false;
  const { map, tableStart, left, top } = selectedRect(state);
  const under = map.map[(top + 1) * map.width + left];
  if (under === undefined) {
    if (!view) return false;
    addRowAfter(state, view.dispatch);
    return cellUnder(view.state, view.dispatch, view);
  }
  dispatch?.(state.tr.setSelection(TextSelection.near(state.doc.resolve(tableStart + under + 1))).scrollIntoView());
  return true;
};

/** The next cell, in a new row past the last. */
export const nextCell: Command = (state, dispatch, view) => {
  if (goToNextCell(1)(state, dispatch)) return true;
  if (!isInTable(state) || !view) return false;
  addRowAfter(state, view.dispatch);
  return goToNextCell(1)(view.state, view.dispatch);
};
