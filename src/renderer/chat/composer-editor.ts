// ProseMirror document model, markdown round-trip, input rules, Shiki syntax highlighting, Direction D code block
// NodeView, and @ui-sdk TextEditorAdapter for the message box (issue 3014).

import type { EditorChange, TextEditorAdapter } from "@ui-sdk/react/trigger-menu";
import { baseKeymap, exitCode, splitBlock } from "prosemirror-commands";
import { history, redo, undo } from "prosemirror-history";
import { InputRule, inputRules } from "prosemirror-inputrules";
import { keymap } from "prosemirror-keymap";
import { Fragment, type MarkType, type Node, Schema, Slice } from "prosemirror-model";
import { type Command, EditorState, Plugin, PluginKey, TextSelection, type Transaction } from "prosemirror-state";
import { Decoration, DecorationSet, type EditorView, type NodeView } from "prosemirror-view";
import { colourLines, grammarOfFence, type Token } from "../code/highlight.js";
import { insideOpenFence, splitInlineCode } from "./fences.js";

const FENCE_RE = /^ {0,3}(`{3,})\s*([^`\s]*)[^`]*$/;
const LISTED = "composer-listed";

export const composerSchema = new Schema({
  nodes: {
    doc: { content: "block+" },
    paragraph: {
      group: "block",
      content: "inline*",
      toDOM: () => ["p", 0],
      parseDOM: [{ tag: "p" }],
    },
    codeBlock: {
      group: "block",
      content: "text*",
      marks: "",
      code: true,
      defining: true,
      attrs: { lang: { default: "" } },
      parseDOM: [
        {
          tag: "pre",
          preserveWhitespace: "full",
          getAttrs: (el) => ({ lang: (el as HTMLElement).dataset.lang ?? "" }),
        },
      ],
      toDOM: ({ attrs }) => ["pre", { class: "kd-composer-code", "data-lang": attrs.lang }, ["code", 0]],
    },
    text: { group: "inline" },
  },
  marks: {
    code: {
      excludes: "_",
      code: true,
      parseDOM: [{ tag: "code" }],
      toDOM: () => ["code", { class: "kd-composer-inline" }, 0],
    },
  },
});

const { paragraph, codeBlock } = composerSchema.nodes;
const { code: codeMark } = composerSchema.marks;

/** Wraps an inline code span in enough backticks to escape any backticks inside it. */
function formatInlineCode(text: string): string {
  const longest = Math.max(0, ...[...text.matchAll(/`+/g)].map(([m]) => m.length));
  const fence = "`".repeat(longest + 1);
  const pad = text.startsWith("`") || text.endsWith("`") || (text.startsWith(" ") && text.endsWith(" ")) ? " " : "";
  return `${fence}${pad}${text}${pad}${fence}`;
}

/** Wraps a code block in a fenced ``` block, extending the fence when the body contains backtick runs. */
function formatCodeBlock(text: string, lang: string): string {
  const longest = Math.max(2, ...[...text.matchAll(/`+/g)].map(([m]) => m.length));
  const fence = "`".repeat(longest + 1);
  return `${fence}${lang}\n${text}\n${fence}`;
}

/** Serializes a composer document back to standard Markdown (paragraphs separated by `\n`). */
export function serializeComposerDoc(doc: Node): string {
  const blocks: string[] = [];
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    if (child.type === codeBlock) {
      blocks.push(formatCodeBlock(child.textContent, String(child.attrs.lang ?? "")));
      continue;
    }
    let line = "";
    let inCode = false;
    let codeBuf = "";
    const flushCode = () => {
      if (!inCode) return;
      line += formatInlineCode(codeBuf);
      codeBuf = "";
      inCode = false;
    };
    child.forEach((node) => {
      const isCode = codeMark.isInSet(node.marks) !== undefined;
      if (isCode) {
        inCode = true;
        codeBuf += node.text ?? "";
      } else {
        flushCode();
        line += node.text ?? "";
      }
    });
    flushCode();
    blocks.push(line);
  }
  return blocks.join("\n");
}

function paragraphFromLine(line: string, parseInline: boolean): Node {
  if (!line) return paragraph.create();
  if (!parseInline) return paragraph.create(null, [composerSchema.text(line)]);
  const inline = splitInlineCode(line).map((seg) =>
    seg.kind === "code" ? composerSchema.text(seg.code, [codeMark.create()]) : composerSchema.text(seg.text),
  );
  return paragraph.create(null, inline);
}

function findClosingFence(lines: readonly string[], from: number, ticks: number): number {
  for (let j = from; j < lines.length; j++) {
    const close = FENCE_RE.exec(lines[j] ?? "");
    if (close && (close[1]?.length ?? 0) >= ticks && !close[2]) return j;
  }
  return -1;
}

/**
 * Parses Markdown into a composer document. Only closed fenced ``` blocks become `codeBlock` nodes so an unfinished
 * external string is never mutated; interactive typing converts ``` + Space/Enter directly via input rules.
 */
export function parseComposerDoc(text: string, shell = false): Node {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  if (shell) {
    return composerSchema.node(
      "doc",
      null,
      lines.map((line) => paragraphFromLine(line, false)),
    );
  }
  const blocks: Node[] = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i] ?? "";
    const open = FENCE_RE.exec(line);
    const closeIdx = open ? findClosingFence(lines, i + 1, open[1]?.length ?? 3) : -1;
    if (open && closeIdx !== -1) {
      const body = lines.slice(i + 1, closeIdx).join("\n");
      blocks.push(codeBlock.create({ lang: open[2] ?? "" }, body ? [composerSchema.text(body)] : []));
      i = closeIdx + 1;
    } else {
      blocks.push(paragraphFromLine(line, true));
      i++;
    }
  }
  return composerSchema.node("doc", null, blocks.length ? blocks : [paragraph.create()]);
}

function inlineCodeRule(type: MarkType, isShell: () => boolean): InputRule {
  return new InputRule(/(^|[^`])(`)([^`]+)`$/, (state, [whole, before = "", , text = ""], start, end) => {
    if (isShell()) return null;
    const from = start + before.length;
    if (state.doc.rangeHasMark(from, end, type) || !state.doc.resolve(from).parent.type.allowsMarkType(type)) {
      return null;
    }
    const sign = (whole.length - before.length - text.length) / 2;
    const { tr } = state;
    tr.delete(end - (sign - 1), end).delete(from, from + sign);
    return tr.addMark(from, from + text.length, type.create()).removeStoredMark(type);
  });
}

function codeBlockSpaceRule(isShell: () => boolean): InputRule {
  return new InputRule(/^```(\S*)\s$/, (state, match, start, end) => {
    if (isShell()) return null;
    const { $from } = state.selection;
    if ($from.parent.type !== paragraph) return null;
    const lang = match[1] ?? "";
    return state.tr.delete(start, end).setBlockType(start, start, codeBlock, { lang });
  });
}

/** `Enter` after ``` or ```lang turns the paragraph into a code block. */
export const startCodeBlock =
  (isShell: () => boolean): Command =>
  (state, dispatch) => {
    if (isShell()) return false;
    const { $from, empty } = state.selection;
    if (!empty || $from.parent.type !== paragraph) return false;
    const match = /^```(\S*)$/.exec($from.parent.textContent);
    if (!match) return false;
    const lang = match[1] ?? "";
    dispatch?.(
      state.tr.delete($from.start(), $from.end()).setBlockType($from.start(), $from.start(), codeBlock, { lang }),
    );
    return true;
  };

/** `Backspace` at the start of an empty code block turns it back into a plain paragraph. */
const unwrapEmptyCodeBlock: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== codeBlock || $from.parent.content.size > 0) return false;
  dispatch?.(state.tr.setBlockType($from.pos, $from.pos, paragraph));
  return true;
};

/** `ArrowDown` on the last line of the last code block creates a paragraph below so you never get trapped. */
const exitCodeDown: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== codeBlock) return false;
  const afterCaret = $from.parent.textBetween($from.parentOffset, $from.parent.content.size);
  if (afterCaret.includes("\n")) return false;
  const isLastBlock = $from.index(0) === state.doc.childCount - 1;
  if (!isLastBlock) return false;
  return exitCode(state, dispatch);
};

/** `ArrowRight` at the end of an inline `code` mark clears storedMarks so typing continues as plain text. */
const leaveInlineCodeRight: Command = (state, dispatch) => {
  const { $from, empty } = state.selection;
  if (!empty || $from.parent.type !== paragraph) return false;
  const active = state.storedMarks ?? $from.marks();
  if (!codeMark.isInSet(active)) return false;
  if ($from.parentOffset === $from.parent.content.size) {
    dispatch?.(state.tr.removeStoredMark(codeMark));
    return true;
  }
  return false;
};

const insertNewlineInCode: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type !== codeBlock) return false;
  dispatch?.(state.tr.insertText("\n").scrollIntoView());
  return true;
};

const insertSpacesInCode: Command = (state, dispatch) => {
  if (state.selection.$from.parent.type !== codeBlock) return false;
  dispatch?.(state.tr.insertText("  ").scrollIntoView());
  return true;
};

/** Async Shiki syntax highlighting for code blocks in the composer (reuses MoonVane's highlight worker & LRU cache). */
const highlightKey = new PluginKey<{ decorations: DecorationSet; tokens: Map<string, Token[][]> }>(
  "composer-highlight",
);

function pushCodeDecorations(decos: Decoration[], start: number, lines: readonly Token[][]): void {
  let offset = start;
  for (const line of lines) {
    for (const tok of line) {
      if (tok.role && tok.text.length > 0) {
        decos.push(Decoration.inline(offset, offset + tok.text.length, { class: "kd-code", "data-kind": tok.role }));
      }
      offset += tok.text.length;
    }
    offset += 1;
  }
}

function buildHighlightDecorations(doc: Node, tokens: Map<string, Token[][]>): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type !== codeBlock) return false;
    const grammar = grammarOfFence(String(node.attrs.lang ?? ""));
    const lines = grammar && node.textContent ? tokens.get(`${grammar}\0${node.textContent}`) : undefined;
    if (lines) pushCodeDecorations(decos, pos + 1, lines);
    return false;
  });
  return DecorationSet.create(doc, decos);
}

function syntaxHighlightPlugin(): Plugin {
  return new Plugin({
    key: highlightKey,
    state: {
      init: () => ({ decorations: DecorationSet.empty, tokens: new Map<string, Token[][]>() }),
      apply(tr, prev) {
        const meta = tr.getMeta(highlightKey) as { key: string; lines: Token[][] } | undefined;
        if (meta) {
          const tokens = new Map(prev.tokens);
          tokens.set(meta.key, meta.lines);
          return { decorations: buildHighlightDecorations(tr.doc, tokens), tokens };
        }
        if (tr.docChanged) {
          return { decorations: buildHighlightDecorations(tr.doc, prev.tokens), tokens: prev.tokens };
        }
        return prev;
      },
    },
    props: {
      decorations(state) {
        return highlightKey.getState(state)?.decorations ?? DecorationSet.empty;
      },
    },
    view(view) {
      let alive = true;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const requested = new Set<string>();
      const requestMissing = (state: EditorState) => {
        const cached = highlightKey.getState(state)?.tokens;
        state.doc.descendants((node) => {
          if (node.type !== codeBlock) return false;
          const grammar = grammarOfFence(String(node.attrs.lang ?? ""));
          if (!grammar || !node.textContent) return false;
          const key = `${grammar}\0${node.textContent}`;
          if (cached?.has(key) || requested.has(key)) return false;
          requested.add(key);
          void colourLines(node.textContent, grammar)
            .then((lines) => {
              requested.delete(key);
              if (!alive) return;
              view.dispatch(view.state.tr.setMeta(highlightKey, { key, lines }));
            })
            .catch(() => {
              requested.delete(key);
            });
          return false;
        });
      };
      const schedule = (state: EditorState) => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          timer = null;
          if (alive) requestMissing(view.state);
        }, 50);
        void state;
      };
      requestMissing(view.state);
      return {
        update(updated) {
          schedule(updated.state);
        },
        destroy() {
          alive = false;
          if (timer) clearTimeout(timer);
        },
      };
    },
  });
}

/**
 * Direction D code block NodeView: compact sunken box with a quiet top-right corner strip showing
 * `<lang> · <N lines> ×`, where the language is clickable to edit and `×` removes/unwraps the block.
 */
export function createCodeBlockView(node: Node, view: EditorView, getPos: () => number | undefined): NodeView {
  const dom = document.createElement("div");
  dom.className = "kd-composer-code";

  const corner = document.createElement("div");
  corner.className = "kd-composer-code-corner";
  corner.contentEditable = "false";

  const langBtn = document.createElement("button");
  langBtn.type = "button";
  langBtn.className = "kd-composer-code-lang";
  langBtn.title = "Set language";

  const sep = document.createElement("span");
  sep.className = "kd-composer-code-sep";
  sep.textContent = "·";
  sep.setAttribute("aria-hidden", "true");

  const count = document.createElement("span");
  count.className = "kd-composer-code-lines";

  const remove = document.createElement("button");
  remove.type = "button";
  remove.className = "kd-composer-code-remove";
  remove.textContent = "×";
  remove.setAttribute("aria-label", "Remove code block");
  remove.title = "Remove code block";

  corner.append(langBtn, sep, count, remove);

  const pre = document.createElement("pre");
  const code = document.createElement("code");
  code.className = "kd-composer-code-body";
  pre.append(code);
  dom.append(corner, pre);

  let current = node;
  let editingLang = false;

  const syncMeta = (n: Node) => {
    current = n;
    const lang = String(n.attrs.lang ?? "");
    dom.dataset.lang = lang;
    const lines = n.textContent.split("\n").length;
    count.textContent = lines === 1 ? "1 line" : `${lines} lines`;
    if (!editingLang) {
      langBtn.textContent = lang || "plain";
      langBtn.dataset.empty = lang ? undefined : "";
    }
  };
  syncMeta(node);

  langBtn.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  langBtn.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (editingLang) return;
    editingLang = true;
    const input = document.createElement("input");
    input.type = "text";
    input.className = "kd-composer-code-lang-input";
    input.value = String(current.attrs.lang ?? "");
    input.placeholder = "lang";
    input.setAttribute("aria-label", "Code block language");
    let finished = false;
    const commit = (save: boolean) => {
      if (finished) return;
      finished = true;
      editingLang = false;
      const nextLang = input.value.trim().replace(/\s+/g, "");
      input.replaceWith(langBtn);
      if (save) {
        const pos = getPos();
        if (pos !== undefined) {
          view.dispatch(view.state.tr.setNodeMarkup(pos, undefined, { lang: nextLang }));
        }
      }
      syncMeta(current);
      view.focus();
    };
    input.addEventListener("keydown", (ke) => {
      ke.stopPropagation();
      if (ke.key === "Enter") {
        ke.preventDefault();
        commit(true);
      } else if (ke.key === "Escape") {
        ke.preventDefault();
        commit(false);
      }
    });
    input.addEventListener("blur", () => commit(true));
    langBtn.replaceWith(input);
    input.focus();
    input.select();
  });

  remove.addEventListener("mousedown", (e) => {
    e.preventDefault();
    e.stopPropagation();
  });
  remove.addEventListener("click", (e) => {
    e.preventDefault();
    e.stopPropagation();
    const pos = getPos();
    if (pos === undefined) return;
    const tr = view.state.tr;
    if (view.state.doc.childCount === 1) {
      tr.replaceWith(pos, pos + current.nodeSize, paragraph.create());
      tr.setSelection(TextSelection.create(tr.doc, 1));
    } else {
      tr.delete(pos, pos + current.nodeSize);
      tr.setSelection(TextSelection.near(tr.doc.resolve(Math.min(pos, tr.doc.content.size))));
    }
    view.dispatch(tr.scrollIntoView());
    view.focus();
  });

  return {
    dom,
    contentDOM: code,
    update(updated) {
      if (updated.type !== codeBlock) return false;
      syncMeta(updated);
      return true;
    },
    stopEvent(event) {
      return corner.contains(event.target as globalThis.Node);
    },
    ignoreMutation(mutation) {
      return corner.contains(mutation.target);
    },
  };
}

export interface ComposerKeyHandlers {
  isShell: () => boolean;
  isMenuOpen: () => boolean;
  onSend: () => boolean;
  onAside: () => boolean;
  onEscape: () => boolean;
  onRecallUp: () => boolean;
  onRecallDown: () => boolean;
}

export function createComposerState(text: string, handlers: ComposerKeyHandlers): EditorState {
  const doc = parseComposerDoc(text, handlers.isShell());
  return EditorState.create({
    doc,
    plugins: [
      history(),
      inputRules({
        rules: [inlineCodeRule(codeMark, handlers.isShell), codeBlockSpaceRule(handlers.isShell)],
      }),
      keymap({
        "Mod-z": undo,
        "Shift-Mod-z": redo,
        "Mod-y": redo,
        Enter: (state, dispatch, view) => {
          if (handlers.isMenuOpen()) return false;
          if (state.selection.$from.parent.type === codeBlock) return insertNewlineInCode(state, dispatch);
          if (startCodeBlock(handlers.isShell)(state, dispatch)) return true;
          if (insideOpenFence(state.doc.textBetween(0, state.selection.$from.pos, "\n"))) {
            return splitBlock(state, dispatch);
          }
          if (handlers.onSend()) return true;
          return Boolean(view);
        },
        "Shift-Enter": (state, dispatch) => {
          if (state.selection.$from.parent.type === codeBlock) return insertNewlineInCode(state, dispatch);
          return splitBlock(state, dispatch);
        },
        "Mod-Enter": (state, dispatch) => {
          if (state.selection.$from.parent.type === codeBlock) return exitCode(state, dispatch);
          return splitBlock(state, dispatch);
        },
        "Alt-Enter": () => handlers.onAside(),
        Backspace: unwrapEmptyCodeBlock,
        Tab: (state, dispatch) => {
          if (handlers.isMenuOpen()) return false;
          return insertSpacesInCode(state, dispatch);
        },
        ArrowDown: (state, dispatch) => {
          if (handlers.isMenuOpen()) return false;
          if (exitCodeDown(state, dispatch)) return true;
          const { $to, empty } = state.selection;
          const atLastBlock = $to.index(0) === state.doc.childCount - 1;
          const after = $to.parent.textBetween($to.parentOffset, $to.parent.content.size);
          if (empty && atLastBlock && !after.includes("\n") && handlers.onRecallDown()) return true;
          return false;
        },
        ArrowUp: (state) => {
          if (handlers.isMenuOpen()) return false;
          const { $from, empty } = state.selection;
          const atFirstBlock = $from.index(0) === 0;
          const before = $from.parent.textBetween(0, $from.parentOffset);
          if (empty && atFirstBlock && !before.includes("\n") && handlers.onRecallUp()) return true;
          return false;
        },
        ArrowRight: leaveInlineCodeRight,
        Escape: () => {
          if (handlers.isMenuOpen()) return false;
          return handlers.onEscape();
        },
      }),
      keymap(baseKeymap),
      syntaxHighlightPlugin(),
    ],
  });
}

/** Pastes plain text (preserving code blocks and inline code when outside a codeBlock). */
export function pastePlainText(view: EditorView, text: string, shell: boolean): boolean {
  if (!text) return false;
  const { $from } = view.state.selection;
  if ($from.parent.type === codeBlock || shell) {
    view.dispatch(view.state.tr.insertText(text).scrollIntoView());
    return true;
  }
  const parsed = parseComposerDoc(text, false);
  const openDepth = parsed.childCount === 1 && parsed.firstChild?.type === paragraph ? 1 : 0;
  const slice = new Slice(Fragment.from(parsed.content), openDepth, openDepth);
  view.dispatch(view.state.tr.replaceSelection(slice).scrollIntoView());
  return true;
}

/** Text before the caret in the current paragraph, for `/` and `@` menus; null inside code or an open fence. */
export function textBeforeCaretInComposer(state: EditorState): string | null {
  const { $from, empty } = state.selection;
  const block = $from.parent;
  const inCode = block.type === codeBlock || codeMark.isInSet(state.storedMarks ?? $from.marks()) !== undefined;
  if (!empty || !block.isTextblock || inCode) return null;
  if (insideOpenFence(state.doc.textBetween(0, $from.pos, "\n"))) return null;
  return block.textBetween(0, $from.parentOffset);
}

function inputChangeOf(tr: Transaction): EditorChange | null {
  let input: EditorChange | null = null;
  tr.mapping.maps[0]?.forEach((start, end, from, to) => {
    const inserted = tr.docs[1] ?? tr.doc;
    const text = inserted.textBetween(from, Math.min(to, inserted.content.size), "\n", "\uFFFC");
    input = { type: "input", inserted: text, range: { start, end }, user: !tr.getMeta(LISTED) };
  });
  return input;
}

/** `@ui-sdk/react/trigger-menu` adapter for the ProseMirror composer view. */
export function createComposerAdapter(view: EditorView) {
  const listeners = new Set<(change: EditorChange) => void>();
  const tell = (change: EditorChange) => {
    for (const listener of listeners) listener(change);
  };
  const editor: TextEditorAdapter = {
    element: view.dom,
    textBefore(length) {
      const before = textBeforeCaretInComposer(view.state);
      if (!view.hasFocus() || before === null) return null;
      const text = `\n${before}`.slice(-length);
      return { text, offset: view.state.selection.$from.pos - text.length };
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
      const input = inputChangeOf(tr);
      if (input) tell(input);
      else if (tr.selectionSet) tell({ type: "selection" });
    },
    composition(type: "compositionstart" | "compositionend") {
      tell({ type });
    },
  };
}
