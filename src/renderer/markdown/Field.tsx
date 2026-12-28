// The field every longer text is written in (plan ME): as it will look, or as the markdown it is. Both are the same text.

import type { TextEditorAdapter, TriggerMenuInput } from "@ui-sdk/react/trigger-menu";
import {
  type ChangeEvent,
  type ComponentProps,
  type ReactNode,
  type RefObject,
  Suspense,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Kbd } from "../../ui/components/Kbd.js";
import { isKey, useKeys } from "../bound-keys.js";
import { lazyView } from "../lazy-view.js";
import "./field.css";

export type FieldProps = {
  value: string;
  onChange: (value: string) => void;
  /** What a screen reader calls it. */
  label: string;
  /** The text is kept as HTML, which only holds lines, headings, lists and a few looks for words. */
  lines: boolean;
  /** What has the focus while you write. */
  field: RefObject<HTMLElement | null>;
  /** Reads a picture in the text, as a data URL. */
  picture?: ((src: string) => Promise<string>) | undefined;
  /** What an empty field asks for, in place of what it can do. */
  hint?: string;
  disabled?: boolean;
  /** What signs such as @ list, and what they mark. */
  signs?: Signs;
};

export type Signs = {
  /** The field as markdown, with its lists. */
  input: (props: ComponentProps<typeof TriggerMenuInput>) => ReactNode;
  /** The lists over the text as it looks. */
  lists: (editor: TextEditorAdapter) => ReactNode;
  /** Whom `text` names, by where it says so. */
  marked: (text: string) => { from: number; to: number }[];
};

/** What the ways a text shows share. */
export type Shared = {
  caret: RefObject<number | null>;
  /** The next to show takes the focus. */
  focus: RefObject<boolean>;
  /** You typed before the preview was there, which then lists what a sign you typed asks for. */
  early: RefObject<boolean>;
  /** It shows without taking the focus. */
  quiet: boolean;
};

const Preview = lazyView(async () => (await import("./Preview.js")).Preview);

/** Stands in for the preview while its code loads: what you type is in the text, and isn't a shortcut. */
function Loading({ value, onChange, label, field, caret, focus, early, disabled }: FieldProps & Shared) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const { current } = ref;
    if (!current) return;
    field.current = current;
    if (focus.current) current.focus({ preventScroll: true });
    current.setSelectionRange(current.value.length, current.value.length);
    return () => {
      caret.current = current.selectionStart;
    };
  }, [field, caret, focus]);
  return (
    <textarea
      ref={ref}
      className="kd-prose-loading"
      value={value}
      disabled={disabled}
      aria-label={label}
      aria-busy="true"
      onChange={(e) => {
        early.current = true;
        onChange(e.target.value);
      }}
      onFocus={() => {
        focus.current = true;
      }}
    />
  );
}

function Markdown(props: FieldProps & Shared) {
  const { value, onChange, label, field, caret, focus, hint, disabled, signs } = props;
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const { current } = ref;
    if (!current) return;
    field.current = current;
    const at = caret.current ?? current.value.length;
    if (focus.current) current.focus();
    focus.current = true;
    current.setSelectionRange(at, at);
    return () => {
      caret.current = current.selectionStart;
    };
  }, [field, caret, focus]);
  const input = {
    ...{ ref, className: "kd-prose-markdown", rows: 5, "aria-label": label, value },
    ...{ placeholder: hint ?? "", disabled: disabled === true },
    onChange: (e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value),
  };
  return signs ? signs.input(input) : <textarea {...input} />;
}

export function MarkdownField({
  asMarkdown,
  quiet = false,
  ...props
}: FieldProps & { asMarkdown: boolean; quiet?: boolean }) {
  const caret = useRef<number | null>(null);
  const focus = useRef(!quiet);
  const shared = { ...props, quiet, caret, focus, early: useRef(false) };
  return (
    <>
      <Suspense fallback={!asMarkdown && <Loading {...shared} />}>
        <Preview {...shared} hidden={asMarkdown} />
      </Suspense>
      {asMarkdown && <Markdown {...shared} />}
    </>
  );
}

/** Whether the text shows as markdown, the switch for it, and its key, which the field's own keys ask first. */
export function useMarkdownSwitch() {
  const [asMarkdown, setAsMarkdown] = useState(false);
  const chip = useKeys()("write.markdown");
  const onKey = (e: KeyboardEvent): boolean => {
    if (e.repeat || !isKey(e, "write.markdown")) return false;
    setAsMarkdown(!asMarkdown);
    return true;
  };
  const markdownSwitch = (
    <div className="kd-prose-switch">
      <fieldset className="kd-prose-ways" aria-label="How the text shows">
        {[false, true].map((markdown) => (
          <button
            key={String(markdown)}
            type="button"
            aria-pressed={asMarkdown === markdown}
            onClick={() => setAsMarkdown(markdown)}
          >
            {markdown ? "Markdown" : "Preview"}
          </button>
        ))}
      </fieldset>
      <Kbd keys={chip} />
    </div>
  );
  return { asMarkdown, markdownSwitch, onKey };
}
