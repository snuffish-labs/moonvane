// The tabs over a coordinator's view: its conversation, and the pages that take the conversation's and the overview's
// place. The conversation stays as it is behind them, and takes no keys there.

import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useState } from "react";
import { flushSync } from "react-dom";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey } from "../bound-keys.js";
import type { SessionSnapshot } from "../session/session-views.js";
import { useUncovered } from "../window/maximize.js";
import { chatOf, type Go } from "../window/route.js";
import { CONVERSATION, type CoordinatorTab, type Page } from "./place.js";

/** What you began to type on the Notes page for one repository; null for what you didn't. */
export type NoteDrafts = {
  added: { subject: string; text: string } | null;
  edited: { note: string; text: string } | null;
};
export const NO_NOTES: NoteDrafts = { added: null, edited: null };

/**
 * The tab shown of the session `shown`, when it is a coordinator: the one its `page` says, and its conversation once it
 * starts again. On another tab, the key of the message box goes there.
 */
export function useCoordinatorTab(shown: SessionSnapshot | undefined, page: Page, go: Go, mac: boolean) {
  /** The notes you began to type, by the coordinator's session and folder: they wait there while you look elsewhere. */
  const [notes, setNotes] = useState<Readonly<Record<string, Readonly<Record<string, NoteDrafts>>>>>({});
  const id = shown?.info.id;
  const show = useCallback((next: Page) => id !== undefined && go({ view: "session", id, page: next }), [id, go]);
  const { tab } = page;
  const onPage = tab !== "Conversation";
  // What a start asks of you, such as a folder's trust, is in the conversation. Only as it starts, asks or fails, so
  // that you can look at another tab meanwhile.
  const start = shown?.card?.kind === "trust" ? "asks" : shown?.covered ? "covers" : shown?.starting ? "starts" : null;
  const toConversation = useEffectEvent(() => onPage && show(CONVERSATION));
  useLayoutEffect(() => {
    if (id !== undefined && start !== null) toConversation();
  }, [id, start]);
  // At once, so the message box is there before the key that asked focuses it.
  useUncovered(onPage, () => flushSync(() => show(CONVERSATION)));
  useEffect(() => {
    if (!onPage || id === undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (!isKey(e, "session.message", mac) || sheetOpen()) return;
      e.preventDefault();
      go(chatOf(id, "message"));
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onPage, id, mac, go]);
  const draftNote = useCallback(
    (folder: string, part: Partial<NoteDrafts>) =>
      id !== undefined &&
      setNotes((all) => ({ ...all, [id]: { ...all[id], [folder]: { ...(all[id]?.[folder] ?? NO_NOTES), ...part } } })),
    [id],
  );
  return {
    tab,
    onPage,
    show: (next: CoordinatorTab) => show({ tab: next }),
    /** The key of the draft Rules opened at. */
    draft: tab === "Rules" ? page.draft : undefined,
    notes: (id === undefined ? undefined : notes[id]) ?? {},
    draftNote,
  };
}
