import { useRef } from "react";
import { type KeyHint, KeysFooter } from "../../ui/components/KeysFooter.js";
import { toggleHelp } from "./helping.js";
import { useHelpHints, useHelpKeys } from "./use-help-keys.js";

/** A view's keys footer, with the key that turns help on; while it is on, the footer has help's own keys (board HL-on). */
export function HelpKeys({ hints, className }: { hints: readonly KeyHint[]; className?: string }) {
  const at = useRef<HTMLDivElement>(null);
  useHelpKeys(at);
  const own = useHelpHints();
  return (
    <div ref={at} className={className}>
      <KeysFooter hints={own ?? hints} help={{ on: own !== null, onToggle: toggleHelp }} />
    </div>
  );
}
