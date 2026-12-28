// A field that takes one line until you write in it (board ME-comment), such as a comment's.

import {
  type FocusEvent,
  type KeyboardEvent,
  type ReactNode,
  type RefObject,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { sendKey } from "../parts/SendFrame.js";
import { type FieldProps, MarkdownField, useMarkdownSwitch } from "./Field.js";

type Resting = Omit<FieldProps, "field" | "hint"> & {
  field?: RefObject<HTMLElement | null>;
  /** What the empty field asks for. */
  hint: string;
  /** What stands in the empty field's line, such as its key. */
  aside?: ReactNode;
  /** You began to write, or left it empty. */
  onWriting?: (writing: boolean) => void;
  /** What ⌘↵ and Esc do, where nothing around the field answers to them. */
  onSend?: () => void;
  onLeave?: () => void;
};

/** The field, the switch for how its text shows, which comes as you write, and what goes on what is around both. */
export function useRestingField({ aside, onWriting, onSend, onLeave, ...props }: Resting) {
  const own = useRef<HTMLElement>(null);
  const { value, onChange, label, hint, disabled, field = own } = props;
  const [writing, setWriting] = useState(false);
  const { asMarkdown, markdownSwitch, onKey } = useMarkdownSwitch();
  const rest = useRef<HTMLTextAreaElement>(null);
  const atRest = value === "" && (!writing || disabled === true);
  useLayoutEffect(() => {
    if (atRest) field.current = rest.current;
  }, [atRest, field]);
  const write = (next: boolean) => {
    setWriting(next);
    onWriting?.(next);
  };
  // What you wrote was sent from elsewhere, such as its sheet.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only as the text goes, not as the focus does
  useEffect(() => {
    if (writing && value === "" && !field.current?.contains(document.activeElement)) write(false);
  }, [value]);
  const around = {
    onBlur: ({ target, relatedTarget, currentTarget }: FocusEvent) => {
      // Another window has the focus while the field is still the one that had it here.
      const stays = relatedTarget instanceof Node && currentTarget.contains(relatedTarget);
      if (writing && value.trim() === "" && !stays && document.activeElement !== target) write(false);
    },
    onKeyDown: (e: KeyboardEvent) => {
      // Esc and ↵ belong to an input method's suggestions while they show, and a sheet opened from here has its own keys.
      if (e.nativeEvent.isComposing || !(e.target instanceof Node && e.currentTarget.contains(e.target))) return;
      if (uses(e, field.current?.contains(e.target) === true)) e.stopPropagation();
    },
  };
  /** Answers to a key, and says whether it is used up. */
  const uses = (e: KeyboardEvent, inField: boolean): boolean => {
    // Also over an open list, which has every other key it uses.
    if (inField && onSend && sendKey(e)) {
      if (!e.repeat) onSend();
    } else if (e.defaultPrevented) return true;
    else if (inField && onLeave && e.key === "Escape") onLeave();
    else if (atRest || !onKey(e.nativeEvent)) return false;
    e.preventDefault();
    return true;
  };
  const written = atRest ? (
    <div className="kd-prose-rest">
      <textarea
        ref={rest}
        rows={1}
        aria-label={label}
        placeholder={hint}
        value={value}
        disabled={disabled}
        onFocus={() => write(true)}
        onChange={(e) => onChange(e.target.value)}
      />
      {!disabled && aside}
    </div>
  ) : (
    // biome-ignore lint/a11y/noStaticElementInteractions: it only notes that the field in it has the focus
    <div className="kd-prose-short" onFocus={() => writing || write(true)}>
      <MarkdownField {...props} field={field} asMarkdown={asMarkdown} quiet={!writing} />
    </div>
  );
  return { written, markdownSwitch: atRest || disabled ? null : markdownSwitch, around };
}
