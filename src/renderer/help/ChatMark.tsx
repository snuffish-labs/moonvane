import { createContext, useContext } from "react";
import { HelpMark } from "./HelpMark.js";
import type { HelpPart } from "./parts.js";

/** Whether help stands on the chat around it: the one the window's keys act on, which the status bar's ⇧F1 is for. */
export const HelpedChat = createContext(false);

/** The ? on a part of a session's chat (board HL-chat). Chats stand side by side, and a review has one beside it too. */
export function ChatMark({ part }: { part: HelpPart }) {
  return useContext(HelpedChat) && <HelpMark part={part} />;
}
