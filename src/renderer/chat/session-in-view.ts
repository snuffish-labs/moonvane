import { createContext } from "react";

/**
 * Whether the session a chat is in is the one you are at: its own tabs may hide the chat, but you haven't gone to another
 * session or view.
 */
export const InViewContext = createContext(true);
