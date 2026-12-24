// The tabs over a coordinator's view: its conversation, and the pages that take the conversation's and the overview's
// place. The conversation stays as it is behind them, and takes no keys there.

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { sheetOpen } from "../chat/answer-key.js";
import { windowKey } from "../keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { useUncovered } from "../window/maximize.js";

/** In the order they stand in. */
export const COORDINATOR_TABS = ["Conversation", "Landing", "Rules"] as const;
export type CoordinatorTab = (typeof COORDINATOR_TABS)[number];

/**
 * The tab shown of the session `shown`, when it is a coordinator: its conversation, until you pick another. Whatever
 * else you go to and come back from, and when it starts again, you land on the conversation. `covered`: another view stands over all of it.
 * `onWrite` is what ⌘L does on another tab.
 */
export function useCoordinatorTab(
  shown: SessionSnapshot | undefined,
  covered: boolean,
  mac: boolean,
  onWrite: (id: string) => void,
) {
  const [open, setOpen] = useState<{ id: string; tab: CoordinatorTab } | null>(null);
  /** A rule you began to type, by the coordinator's session: it waits there while you look at something else. */
  const [drafts, setDrafts] = useState<Readonly<Record<string, string | null>>>({});
  const id = shown?.info.id;
  // What a start asks of you, such as a folder's trust, is in the conversation.
  const starting = shown?.starting === true;
  useEffect(() => setOpen((was) => (was?.id === id && !starting ? was : null)), [id, starting]);
  const tab = shown?.info.coordinator && !starting && open?.id === id && open ? open.tab : "Conversation";
  const onPage = tab !== "Conversation";
  // At once, so the message box is there before the key that asked focuses it.
  useUncovered(onPage, () => flushSync(() => setOpen(null)));
  const write = useRef(onWrite);
  write.current = onWrite;
  useEffect(() => {
    if (!onPage || id === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "l" || sheetOpen()) return;
      e.preventDefault();
      write.current(id);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPage, id, mac]);
  const showOf = useCallback((of: string, next: CoordinatorTab) => setOpen({ id: of, tab: next }), []);
  const setDraft = useCallback(
    (text: string | null) => id !== undefined && setDrafts((all) => ({ ...all, [id]: text })),
    [id],
  );
  return {
    tab,
    onPage,
    /** Whether the conversation is behind something. */
    covered: covered || onPage,
    show: (next: CoordinatorTab) => id !== undefined && showOf(id, next),
    /** The same of a coordinator that is only now to be shown. */
    showOf,
    draft: (id === undefined ? null : drafts[id]) ?? null,
    setDraft,
  };
}
