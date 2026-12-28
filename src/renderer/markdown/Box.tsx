// A box you write one comment in: its field, and the keys that leave it and do what its first button says.

import { type KeyboardEvent, useRef } from "react";
import { sendKey } from "../parts/SendFrame.js";
import { type FieldProps, MarkdownField, type Quiet, useMarkdownSwitch } from "./Field.js";

type Box = Omit<FieldProps, "field" | "lines"> & {
  quiet?: Quiet;
  onSend: () => void;
  onLeave: () => void;
};

/** The field, the switch for how its text shows, and the keys of what is around both. */
export function useWritingBox({ onSend, onLeave, ...props }: Box) {
  const field = useRef<HTMLElement>(null);
  const { asMarkdown, markdownSwitch, onKey } = useMarkdownSwitch();
  const onKeyDown = (e: KeyboardEvent) => {
    // The keys of the view around it are letters typed here, and its ⌘↵ sends what this is a part of.
    e.stopPropagation();
    if (sendKey(e)) {
      e.preventDefault();
      if (!e.repeat) onSend();
      return;
    }
    // Esc is an input method's while it suggests, and the / menu's while that is open.
    if (e.defaultPrevented || e.nativeEvent.isComposing) return;
    if (e.key === "Escape") onLeave();
    else if (!onKey(e.nativeEvent)) return;
    e.preventDefault();
  };
  const written = (
    <div className="kd-prose-short" data-words={props.value.trim() === "" ? undefined : ""}>
      <MarkdownField {...props} field={field} lines={false} asMarkdown={asMarkdown} />
    </div>
  );
  return { written, markdownSwitch, onKeyDown, field };
}

/** The first of the fields `which` finds in `within` that shows: the preview stays, hidden, behind the markdown. */
export const fieldIn = (within: Element | null, which: string): HTMLElement | null =>
  [...(within?.querySelectorAll<HTMLElement>(which) ?? [])].find(
    (el) => el.closest<HTMLElement>(".kd-prose-place")?.hidden !== true,
  ) ?? null;

/** The first field in `within` that has words in it, to give the focus back to. */
export const wordsIn = (within: Element | null) => fieldIn(within, "[data-words] :is(textarea, .kd-prose)");
