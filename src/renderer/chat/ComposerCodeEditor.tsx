// Lazy-loaded ProseMirror editor for Composer (issue 3014, Direction D): live inline `code` pills and compact sunken
// code blocks with Shiki syntax colours and top-right language/line-count/remove controls.

import type { TextEditorAdapter } from "@ui-sdk/react/trigger-menu";
import { TextSelection } from "prosemirror-state";
import { EditorView } from "prosemirror-view";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { providerName } from "../parts/provider-badge.js";
import type { ComposerProps } from "./Composer.js";
import {
  createCodeBlockView,
  createComposerAdapter,
  createComposerState,
  parseComposerDoc,
  pastePlainText,
  serializeComposerDoc,
  textBeforeCaretInComposer,
} from "./composer-editor.js";

export interface ComposerCodeEditorProps {
  composer: ComposerProps;
  shell: boolean;
  handoff: { caret: number; focused: boolean };
  boxRef: RefObject<HTMLElement | null>;
  menuOpen: RefObject<boolean>;
  onAdapter: (adapter: TextEditorAdapter | undefined) => void;
  onBeforeCaret: (before: string) => void;
  onSend: () => boolean;
  onAside: () => boolean;
  recall: { stepUp: () => boolean; stepDown: () => boolean; forget: () => void };
  onAttach: (files: FileList | null | undefined) => boolean;
  onMenuModEnter: () => void;
}

/** Maps a plain-text character offset (from the textarea before handoff) onto a ProseMirror document position. */
function posForTextOffset(doc: EditorView["state"]["doc"], offset: number): number {
  let remaining = Math.max(0, offset);
  let pos = 1;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    const len = child.textContent.length;
    if (remaining <= len) return Math.min(pos + remaining, doc.content.size);
    remaining -= len + 1;
    pos += child.nodeSize;
  }
  return Math.max(1, doc.content.size - 1);
}

export default function ComposerCodeEditor(props: ComposerCodeEditorProps) {
  const { value, disabled, provider, placeholder = `Message ${providerName(provider)}`, focusSignal } = props.composer;
  const host = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const shown = useRef(value);
  const now = useRef(props);
  now.current = props;

  useLayoutEffect(() => {
    const mount = host.current;
    if (!mount) return;
    shown.current = now.current.composer.value;

    const state = createComposerState(now.current.composer.value, {
      isShell: () => now.current.shell,
      isMenuOpen: () => now.current.menuOpen.current,
      onSend: () => now.current.onSend(),
      onAside: () => now.current.onAside(),
      onEscape: () => now.current.composer.onEscape(),
      onRecallUp: () => now.current.recall.stepUp(),
      onRecallDown: () => now.current.recall.stepDown(),
    });

    let adapterHandle: ReturnType<typeof createComposerAdapter> | null = null;
    const view = new EditorView(mount, {
      state,
      editable: () => !now.current.composer.disabled,
      attributes: () => {
        const defaultLabel = `Message ${providerName(now.current.composer.provider)}`;
        return {
          class: "kd-composer-box kd-composer-rich",
          role: "textbox",
          "aria-multiline": "true",
          "aria-label": defaultLabel,
          ...(now.current.composer.viewFocus !== false ? { "data-view-focus": "" } : {}),
          ...(now.current.composer.value === ""
            ? { "data-placeholder": now.current.composer.placeholder ?? defaultLabel }
            : {}),
        };
      },
      nodeViews: {
        codeBlock: (node, v, getPos) => createCodeBlockView(node, v, getPos),
      },
      handleKeyDown(_v, e) {
        if (e.isComposing) return false;
        if (now.current.menuOpen.current && e.key === "Enter" && (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
          e.preventDefault();
          now.current.onMenuModEnter();
          return true;
        }
        // A held Enter that opened this chat isn't meant to send what stands in the box.
        if (e.key === "Enter" && e.repeat && !e.shiftKey && !e.altKey && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          return true;
        }
        return false;
      },
      handlePaste(v, e) {
        const text = e.clipboardData?.getData("text/plain") ?? "";
        if (now.current.onAttach(e.clipboardData?.files) && !text) {
          e.preventDefault();
          return true;
        }
        if (text) {
          e.preventDefault();
          return pastePlainText(v, text, now.current.shell);
        }
        return false;
      },
      handleDOMEvents: {
        compositionstart: () => {
          adapterHandle?.composition("compositionstart");
          return false;
        },
        compositionend: () => {
          adapterHandle?.composition("compositionend");
          return false;
        },
      },
      dispatchTransaction(tr) {
        const next = view.state.apply(tr);
        view.updateState(next);
        if (tr.docChanged) {
          const serialized = serializeComposerDoc(next.doc);
          shown.current = serialized;
          now.current.recall.forget();
          now.current.composer.onChange(serialized);
        }
        now.current.onBeforeCaret(textBeforeCaretInComposer(next) ?? "");
        adapterHandle?.changed(tr);
      },
    });

    adapterHandle = createComposerAdapter(view);
    viewRef.current = view;
    now.current.boxRef.current = view.dom;
    now.current.onAdapter(adapterHandle.editor);

    const targetPos = posForTextOffset(view.state.doc, now.current.handoff.caret);
    view.dispatch(view.state.tr.setSelection(TextSelection.near(view.state.doc.resolve(targetPos))));
    if (now.current.handoff.focused) {
      view.focus();
    }
    now.current.onBeforeCaret(textBeforeCaretInComposer(view.state) ?? "");

    return () => {
      now.current.onAdapter(undefined);
      if (now.current.boxRef.current === view.dom) now.current.boxRef.current = null;
      viewRef.current = null;
      view.destroy();
    };
  }, []);

  // Sync external value changes (clear on send, history recall, starters, rewind).
  useEffect(() => {
    const view = viewRef.current;
    if (!view || value === shown.current) return;
    shown.current = value;
    const doc = parseComposerDoc(value, props.shell);
    const tr = view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content);
    tr.setSelection(TextSelection.atEnd(tr.doc));
    view.dispatch(tr);
  }, [value, props.shell]);

  // Keep attributes (placeholder, disabled) in sync without calling setProps on every keystroke.
  const isEmpty = value === "";
  const viewFocus = props.composer.viewFocus !== false;
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const defaultLabel = `Message ${providerName(now.current.composer.provider)}`;
    view.setProps({
      editable: () => !disabled,
      attributes: () => ({
        class: "kd-composer-box kd-composer-rich",
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": defaultLabel,
        ...(viewFocus ? { "data-view-focus": "" } : {}),
        ...(isEmpty ? { "data-placeholder": placeholder } : {}),
      }),
    });
  }, [disabled, placeholder, isEmpty, viewFocus]);

  // Focus with caret at the end when focusSignal increments (⌘L).
  useEffect(() => {
    const view = viewRef.current;
    if (!view || focusSignal === 0) return;
    view.focus();
    view.dispatch(view.state.tr.setSelection(TextSelection.atEnd(view.state.doc)));
  }, [focusSignal]);

  return <div ref={host} className="kd-composer-rich-host" />;
}
