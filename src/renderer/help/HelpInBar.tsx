import type { ReactNode, RefObject } from "react";
import { HelpButton, KeyHints } from "../../ui/components/KeysFooter.js";
import { toggleHelp } from "./helping.js";
import { useHelpHints, useHelpKeys } from "./use-help-keys.js";

/**
 * Help in the status bar, for a session's chat, which has no keys footer (board HL-chat): the way to it at the bar's end,
 * and its own keys in the place of the bar's words while it is on. `says`: the words are news, and stay.
 */
export function HelpInBar({ words, says, children }: { words: ReactNode; says: boolean; children: ReactNode }) {
  const own = useHelpHints();
  return (
    <>
      {own && !says ? <KeyHints hints={own} /> : words}
      {children}
      <HelpButton on={own !== null} onToggle={toggleHelp} />
    </>
  );
}

function Keys({ bar }: { bar: RefObject<HTMLElement | null> }) {
  useHelpKeys(bar);
  return null;
}

/** Help's keys while a chat shows, apart from what names them: the command line takes that place, and help stays on. */
export const ChatHelpKeys = ({ chat, bar }: { chat: boolean; bar: RefObject<HTMLElement | null> }) =>
  chat && <Keys bar={bar} />;
