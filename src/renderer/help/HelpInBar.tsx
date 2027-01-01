import { type ReactNode, useRef } from "react";
import { HelpButton, KeyHints } from "../../ui/components/KeysFooter.js";
import { toggleHelp } from "./helping.js";
import { useHelpKeys } from "./use-help-keys.js";

/**
 * Help in the status bar, for a session's chat, which has no keys footer (board HL-chat): the way to it at the bar's end,
 * and its own keys in the place of the bar's words while it is on. `says`: the words are news, and stay.
 */
export function HelpInBar({ words, says, children }: { words: ReactNode; says: boolean; children: ReactNode }) {
  const at = useRef<HTMLButtonElement>(null);
  const own = useHelpKeys(at);
  return (
    <>
      {own && !says ? <KeyHints hints={own} /> : words}
      {children}
      <HelpButton ref={at} on={own !== null} onToggle={toggleHelp} />
    </>
  );
}
