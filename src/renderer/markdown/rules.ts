// What typing does in the editor (plan ME): markdown's marks turn into what they stand for, and the keys.

import {
  baseKeymap,
  chainCommands,
  createParagraphNear,
  exitCode,
  liftEmptyBlock,
  newlineInCode,
  splitBlock,
  toggleMark,
} from "prosemirror-commands";
import { redo, undo } from "prosemirror-history";
import {
  InputRule,
  inputRules,
  textblockTypeInputRule,
  undoInputRule,
  wrappingInputRule,
} from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import type { MarkType, Node } from "prosemirror-model";
import { liftListItem, sinkListItem, splitListItem } from "prosemirror-schema-list";
import { type Command, type EditorState, type Plugin, TextSelection } from "prosemirror-state";
import { goToNextCell, isInTable } from "prosemirror-tables";
import { isMac } from "../keys.js";
import { cellUnder, depthOf, nextCell } from "./commands.js";
import { BARE, marks, nodes, schema } from "./schema.js";

/** Marked words, once their last sign is typed. `rule` has what stands before them, then their first sign, then them. */
function markRule(rule: RegExp, type: MarkType): InputRule {
  return new InputRule(rule, (state, [whole, before = "", , text = ""], start, end) => {
    const from = start + before.length;
    if (state.doc.rangeHasMark(from, end, marks.code) || !state.doc.resolve(from).parent.type.allowsMarkType(type))
      return null;
    // The last sign isn't in the text yet, so the signs around the words are one longer than what is there.
    const sign = (whole.length - before.length - text.length) / 2;
    const { tr } = state;
    tr.delete(end - (sign - 1), end).delete(from, from + sign);
    return tr.addMark(from, from + text.length, type.create()).removeStoredMark(type);
  });
}

/** Turns the point the caret starts into a task, from `[ ]` before its words. */
const taskRule = new InputRule(/^\[([ xX])\]\s$/, (state, [, box], start, end) => {
  const { $from } = state.selection;
  const checked = box !== " ";
  const tr = state.tr.delete(start, end);
  if ($from.depth < 3 || $from.node(-1).type !== nodes.item) {
    const range = tr.selection.$from.blockRange();
    return range && tr.wrap(range, [{ type: nodes.list }, { type: nodes.item, attrs: { checked } }]);
  }
  return tr.setNodeAttribute($from.before(-1), "checked", checked);
});

const lineRule = new InputRule(/^(?:---|\*\*\*|___)$/, (state, _, start) => {
  const { $from } = state.selection;
  if ($from.parent.type !== nodes.paragraph || $from.parentOffset !== $from.parent.content.size) return null;
  const tr = state.tr.replaceWith(start - 1, $from.after(), [nodes.rule.create(), nodes.paragraph.create()]);
  return tr.setSelection(TextSelection.near(tr.doc.resolve(start + 1)));
});

const linkRule = new InputRule(/\[([^\]]+)\]\(([^()\s]+)\)$/, (state, [, text = "", href], start, end) =>
  state.tr.replaceWith(start, end, schema.text(text, [marks.link.create({ href })])),
);

/** A list goes on from the one before it. */
const joins = (ordered: boolean) => (match: RegExpMatchArray, before: Node) =>
  before.type === nodes.list &&
  before.attrs.ordered === ordered &&
  (!ordered || before.attrs.start + before.childCount === Number(match[1]));

export function typingRules(onlyLines: boolean): Plugin {
  const heading = onlyLines ? /^(#{1,3})\s$/ : /^(#{1,6})\s$/;
  return inputRules({
    rules: [
      textblockTypeInputRule(heading, nodes.heading, (match) => ({ level: match[1]?.length })),
      wrappingInputRule(/^\s*[-*+]\s$/, nodes.list, null, joins(false)),
      wrappingInputRule(
        /^\s*(\d+)[.)]\s$/,
        nodes.list,
        (match) => ({ ordered: true, start: onlyLines ? 1 : Number(match[1]) }),
        joins(true),
      ),
      markRule(/(^|[^*])(\*\*)([^*\s](?:[^*]*[^*\s])?)\*\*$/, marks.strong),
      markRule(/(^|[^*])(\*)([^*\s](?:[^*]*[^*\s])?)\*$/, marks.em),
      markRule(/(^|[^`])(`)([^`]+)`$/, marks.code),
      linkRule,
      ...(onlyLines
        ? []
        : [
            taskRule,
            lineRule,
            wrappingInputRule(/^\s*>\s$/, nodes.quote),
            textblockTypeInputRule(/^```(\S*)\s$/, nodes.codeBlock, (match) => ({ info: match[1] })),
            markRule(/(^|[^\w_])(__)([^_\s](?:[^_]*[^_\s])?)__$/, marks.strong),
            markRule(/(^|[^\w_])(_)([^_\s](?:[^_]*[^_\s])?)_$/, marks.em),
            markRule(/(^|[^~])(~~)([^~\s](?:[^~]*[^~\s])?)~~$/, marks.strike),
          ]),
    ],
  });
}

const atStart: (command: Command) => Command = (command) => (state, dispatch, view) =>
  state.selection.empty && state.selection.$from.parentOffset === 0 && command(state, dispatch, view);

/** ⌫ at the start of a heading or of code makes it plain words, before it joins the block over it. */
const plainAgain: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.parent.type !== nodes.heading && !($from.parent.type === nodes.codeBlock && !$from.parent.content.size))
    return false;
  dispatch?.(state.tr.setBlockType($from.pos, $from.pos, nodes.paragraph));
  return true;
};

/** ⌫ at the start of a point takes it out of its list, before it joins the point over it. */
const outOfList: Command = (state, dispatch) => {
  const { $from } = state.selection;
  if ($from.depth < 3 || $from.node(-1).type !== nodes.item || $from.index(-1) !== 0) return false;
  return liftListItem(nodes.item)(state, dispatch);
};

/** ↵ after three backticks starts code, in the language named after them. */
const startCode: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const [all, info] = /^```(\S*)$/.exec($from.parent.textContent) ?? [];
  if (!empty || all === undefined || $from.parent.type !== nodes.paragraph) return false;
  dispatch?.(
    state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), nodes.codeBlock, { info }),
  );
  return true;
};

/** ↵ on an empty last line of code goes on after it. */
const leaveCode: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  const text = $from.parent.textContent;
  if (!empty || $from.parent.type !== nodes.codeBlock || $from.parentOffset !== text.length || !text.endsWith("\n"))
    return false;
  const next = state.apply(state.tr.delete($from.pos - 1, $from.pos));
  return exitCode(next, (tr) => {
    const own = state.tr.delete($from.pos - 1, $from.pos);
    for (const step of tr.steps) own.step(step);
    dispatch?.(own.setSelection(TextSelection.near(own.doc.resolve(own.mapping.map($from.after()) + 1))));
  });
};

/** A new point after this one. A task that follows a done one isn't done. */
const nextPoint: Command = (state, dispatch) => {
  const depth = depthOf(state, nodes.item);
  const isTask = depth !== null && state.selection.$from.node(depth).attrs.checked !== null;
  return splitListItem(nodes.item, isTask ? { checked: false } : undefined)(state, dispatch);
};

const newLine: Command = (state, dispatch) => {
  if (isInTable(state)) return true;
  dispatch?.(state.tr.replaceSelectionWith(nodes.break.create()).scrollIntoView());
  return true;
};

const indentCode: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type !== nodes.codeBlock) return false;
  dispatch?.(state.tr.insertText("  "));
  return true;
};

const isFirstLine = ({ selection: { $from } }: EditorState) =>
  $from.depth === 0 ? $from.pos === 0 : $from.index(0) === 0 && ($from.depth < 2 || $from.index(1) === 0);

/** ↑ over a table, code or a kept part that comes first has nowhere to go, so it makes a line there. */
const lineAbove: Command = (state, dispatch, view) => {
  const first = state.doc.firstChild;
  if (!first || !BARE.has(first.type) || !isFirstLine(state)) return false;
  if (state.selection.$from.depth > 0 && !view?.endOfTextblock("up")) return false;
  const tr = state.tr.insert(0, nodes.paragraph.create());
  dispatch?.(tr.setSelection(TextSelection.create(tr.doc, 1)));
  return true;
};

/** The editor's keys. ⌘↵ and Esc aren't among them: they are the field's, which saves or leaves on them. */
export function keys(onlyLines: boolean): Plugin[] {
  const { "Mod-Enter": _, ...base } = baseKeymap;
  const mod = isMac() ? "Meta" : "Ctrl";
  const enter = onlyLines
    ? chainCommands(nextPoint, liftListItem(nodes.item), splitBlock)
    : chainCommands(
        cellUnder,
        startCode,
        leaveCode,
        newlineInCode,
        nextPoint,
        createParagraphNear,
        liftEmptyBlock,
        splitBlock,
      );
  return [
    keymap({
      [`${mod}-b`]: toggleMark(marks.strong),
      [`${mod}-i`]: toggleMark(marks.em),
      [`${mod}-e`]: toggleMark(marks.code),
      [`${mod}-z`]: undo,
      [`Shift-${mod}-z`]: redo,
      Enter: enter,
      "Shift-Enter": onlyLines ? enter : chainCommands(newlineInCode, newLine),
      Tab: onlyLines ? () => false : chainCommands(nextCell, indentCode, sinkListItem(nodes.item)),
      "Shift-Tab": onlyLines ? () => false : chainCommands(goToNextCell(-1), liftListItem(nodes.item)),
      Backspace: chainCommands(undoInputRule, atStart(chainCommands(plainAgain, outOfList))),
      ArrowUp: lineAbove,
    }),
    keymap(base),
  ];
}
