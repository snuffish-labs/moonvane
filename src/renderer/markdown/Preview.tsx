// The text you write in as it will look (plan ME, boards ME-select, ME-add and ME-table). It loads when you first write.

import { Selection } from "prosemirror-state";
import { EditorView, type NodeViewConstructor } from "prosemirror-view";
import { useEffect, useLayoutEffect, useReducer, useRef, useState } from "react";
import { sendKey } from "../parts/SendFrame.js";
import { AddMenu } from "./AddMenu.js";
import { addingIn, boxClick, caretAt, isEmpty, offsetOf, propsOf, stateOf, underCaret } from "./editor.js";
import { type FieldProps, isFree, type Shared, takesFocus } from "./Field.js";
import { LINES, MARKDOWN } from "./format.js";
import { SelectionMenu } from "./SelectionMenu.js";
import { markedIn, signsIn } from "./signs.js";
import { TableTools } from "./TableTools.js";
import "./write.css";

/** What an empty field says it can do. */
const HINTS = {
  markdown: "Write, or press / for a table, a task list or code",
  lines: "Write, or press / for a heading or a list",
};

/** What stays in sight around the caret: under it, what the text is saved or posted with. */
const ROOM = { top: 5, right: 5, bottom: 80, left: 5 };

/** An end you may be about to go on from, which reads as nothing by itself: a space, a new line, or a mark such as # or -. */
const UNFINISHED = /(?:^|\n) *(?:[-*+]|\d{1,9}[.)]|#{1,6})$|[ \n]$/;

/** A picture once `read` has it, which never asks its address from the page; until then, and if it can't, its name. */
const pictureView =
  (read: () => FieldProps["picture"]): NodeViewConstructor =>
  ({ attrs }) => {
    const dom = document.createElement("span");
    dom.className = "kd-prose-picture";
    dom.textContent = attrs.alt || "Picture";
    dom.title = attrs.src;
    read()?.(attrs.src).then(
      (src) => {
        const img = document.createElement("img");
        img.src = src;
        img.alt = attrs.alt;
        dom.replaceChildren(img);
      },
      (err: unknown) => {
        dom.title = `${attrs.src}: ${err instanceof Error ? err.message : String(err)}`;
      },
    );
    return { dom, ignoreMutation: () => true };
  };

export function Preview(props: FieldProps & Shared & { hidden: boolean }) {
  const {
    value,
    onChange,
    label,
    lines,
    field,
    hidden,
    caret,
    focus,
    early,
    left,
    picture,
    hint,
    disabled = false,
    signs,
    quiet,
    selected,
  } = props;
  const marked = signs?.marked;
  const format = lines ? LINES : MARKDOWN;
  const host = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<EditorView | null>(null);
  const [, draw] = useReducer((n: number) => n + 1, 0);
  const [pressing, setPressing] = useState(false);
  /** The text the view shows, and what writes it. */
  const shown = useRef<Pick<ReturnType<typeof textOf>, "text" | "write">>({ text: value, write: () => value });
  const lists = useRef<ReturnType<typeof signsIn> | null>(null);
  const unfinished = useRef(false);
  const now = useRef({ onChange, picture, label, hint, disabled, marked, quiet });
  useLayoutEffect(() => {
    now.current = { onChange, picture, label, hint, disabled, marked, quiet };
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: one view for as long as the field stands; what it reads later is in refs
  useLayoutEffect(() => {
    if (!host.current) return;
    // The view knows only after this whether it has the focus.
    const moved = () =>
      queueMicrotask(() => {
        lists.current?.moved();
        draw();
      });
    // It is read as if a letter came after it, which goes again below.
    unfinished.current = early.current && (caret.current ?? value.length) === value.length && UNFINISHED.test(value);
    const { doc, write } = textOf(unfinished.current ? `${value}x` : value, format);
    shown.current = { text: value, write };
    const made: EditorView = new EditorView(
      { mount: host.current },
      {
        ...propsOf(format),
        state: stateOf(doc, format.onlyLines),
        nodeViews: { image: pictureView(() => now.current.picture) },
        scrollMargin: ROOM,
        scrollThreshold: ROOM,
        editable: () => !now.current.disabled,
        decorations: (state) => now.current.marked && markedIn(state, now.current.marked),
        attributes: (state) => {
          const adding = addingIn(state, format.onlyLines);
          const hint = now.current.hint ?? HINTS[format.onlyLines ? "lines" : "markdown"];
          return {
            ...{ class: "kd-prose kd-md kd-comment-md", role: "textbox", "aria-multiline": "true", tabindex: "0" },
            "aria-label": now.current.label,
            ...(now.current.disabled && { "aria-disabled": "true" }),
            ...(isEmpty(state.doc) && { "data-hint": hint, "aria-placeholder": hint }),
            ...(adding && {
              "aria-controls": "kd-prose-adds",
              "aria-activedescendant": `kd-prose-adds-${adding.picked}`,
            }),
          };
        },
        dispatchTransaction(tr) {
          made.updateState(made.state.apply(tr));
          if (tr.docChanged) {
            const text = shown.current.write(made.state.doc);
            if (text !== shown.current.text) {
              shown.current.text = text;
              now.current.onChange(text);
            }
          }
          lists.current?.changed(tr);
          draw();
        },
        handleDOMEvents: {
          // Esc and ⌘↵ are the field's, unless the / menu is open. ProseMirror would take them, though it does nothing.
          keydown: (_, e) =>
            !e.isComposing && (sendKey(e) || (e.key === "Escape" && !addingIn(made.state, format.onlyLines))),
          click: (view, e) => boxClick(view, e.target),
          focus: () => moved(),
          blur: () => moved(),
        },
      },
    );
    lists.current = signsIn(made);
    setView(made);
    return () => {
      // The field stands on, without its view, while another of the window's views shows.
      caret.current = offsetOf(made.state, shown.current.write);
      focus.current = takesFocus(now.current.quiet);
      made.destroy();
      setView(null);
    };
  }, []);

  // Another text than the one written here, such as theirs once it changed, or what was typed as markdown.
  useLayoutEffect(() => {
    if (!view || hidden || value === shown.current.text) return;
    const { doc, ...text } = textOf(value, format);
    shown.current = text;
    view.updateState(stateOf(doc, format.onlyLines));
    // What was put in, such as a suggestion, is what you go on with.
    view.dispatch(view.state.tr.setSelection(Selection.atEnd(view.state.doc)));
    draw();
  }, [view, hidden, value, format]);

  // Whom it names is known once they are read, it is off while what it says is sent, and a reply can become another.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the view asks for both itself
  useLayoutEffect(() => {
    if (view) view.updateState(view.state);
  }, [view, marked, disabled, label, hint]);

  useLayoutEffect(() => {
    if (!view) return;
    if (left.current && !hidden) focus.current = false;
    left.current = false;
  }, [view, hidden, left, focus]);

  // It takes the caret from the markdown it was, and gives it back before that is drawn.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as it is shown and hidden, not as the text changes
  useLayoutEffect(() => {
    if (!view || hidden) return;
    field.current = view.dom;
    focus.current ??= isFree();
    if (selected) selected.current = () => underCaret(view.state, shown.current.write);
    const { state, dom } = view;
    // What it is posted with stands under it, so a field that isn't long shows whole.
    if (focus.current && dom.offsetHeight < window.innerHeight / 2) dom.scrollIntoView?.({ block: "nearest" });
    const at = caret.current ?? value.length;
    const tr = state.tr.setSelection(caretAt(state.doc, value, format, at));
    if (unfinished.current) {
      const { to } = tr.setSelection(Selection.atEnd(state.doc)).selection;
      tr.delete(to - 1, to);
      unfinished.current = false;
    }
    view.dispatch(tr.scrollIntoView());
    if (focus.current) view.focus();
    focus.current = quiet !== "always";
    return () => {
      if (!view.isDestroyed) caret.current = offsetOf(view.state, shown.current.write);
    };
  }, [view, hidden]);

  useEffect(() => {
    if (!view) return;
    if (early.current) lists.current?.typed();
    early.current = false;
  }, [view, early]);

  // The menus stand by the words, which move as the window's width changes.
  useEffect(() => {
    if (!view) return;
    const sized = new ResizeObserver(draw);
    sized.observe(view.dom);
    const release = () => setPressing(false);
    window.addEventListener("pointerup", release);
    return () => {
      sized.disconnect();
      window.removeEventListener("pointerup", release);
    };
  }, [view]);

  return (
    <div
      className="kd-prose-place"
      hidden={hidden}
      onPointerDown={(e) => setPressing(view?.dom.contains(e.target as Node) === true)}
    >
      <div ref={host} />
      {view && !hidden && (
        <>
          <SelectionMenu view={view} onlyLines={format.onlyLines} pressing={pressing} />
          <AddMenu view={view} onlyLines={format.onlyLines} />
          {!format.onlyLines && <TableTools view={view} />}
          {signs && lists.current && signs.lists(lists.current.editor)}
        </>
      )}
    </div>
  );
}

function textOf(text: string, format: typeof MARKDOWN) {
  const { doc, write } = format.read(text);
  return { doc, text, write };
}
