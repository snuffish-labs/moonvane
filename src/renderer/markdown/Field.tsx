// The field every longer text is written in (plan ME): as it will look, or as the markdown it is. Both are the same text.

import { type RefObject, Suspense, useEffect, useLayoutEffect, useRef, useState } from "react";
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
};

const Preview = lazyView(async () => (await import("./Preview.js")).Preview);

/** Takes the focus while the code for the preview loads, so that what you type isn't a shortcut. */
function Loading({ value, label }: { value: string; label: string }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus({ preventScroll: true }), []);
  return <textarea ref={ref} className="kd-prose-loading" readOnly value={value} aria-label={label} aria-busy="true" />;
}

function Markdown(props: FieldProps & { caret: RefObject<number | null> }) {
  const { value, onChange, label, field, caret } = props;
  const ref = useRef<HTMLTextAreaElement>(null);
  useLayoutEffect(() => {
    const { current } = ref;
    if (!current) return;
    field.current = current;
    const at = caret.current ?? current.value.length;
    current.focus();
    current.setSelectionRange(at, at);
    return () => {
      caret.current = current.selectionStart;
    };
  }, [field, caret]);
  return (
    <textarea
      ref={ref}
      className="kd-prose-markdown"
      rows={5}
      aria-label={label}
      value={value}
      onChange={(e) => onChange(e.target.value)}
    />
  );
}

export function MarkdownField({ asMarkdown, ...props }: FieldProps & { asMarkdown: boolean }) {
  const caret = useRef<number | null>(null);
  return (
    <>
      <Suspense fallback={!asMarkdown && <Loading value={props.value} label={props.label} />}>
        <Preview {...props} caret={caret} hidden={asMarkdown} />
      </Suspense>
      {asMarkdown && <Markdown {...props} caret={caret} />}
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
