// A coordinator's conversation (plan CO4): the ordinary chat, with links that follow and open its sessions, and with how
// it stands between two turns, which its sessions decide.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Waiting } from "../../shared/cards.js";
import { shortName } from "../../shared/session-name.js";
import { ChatColumn, type ChatColumnProps } from "../chat/ChatColumn.js";
import { SessionLinksContext } from "../chat/session-links.js";
import type { TurnWords } from "../chat/TurnState.js";
import { useWaited } from "../chat/WaitingBand.js";
import { clockTime } from "../clock.js";
import type { SessionViews } from "../session/session-views.js";
import { nameOf } from "../window/sessions.js";
import { ringOf, startedBy } from "./overview-words.js";
import { UnderTurn } from "./UnderTurn.js";

/** Tells what waits in Needs you, now and on each change; returns an unsubscribe. */
type WatchQueue = (fn: (waiting: readonly Waiting[]) => void) => () => void;

interface CoordinatorChatProps extends ChatColumnProps {
  views: Pick<SessionViews, "subscribe" | "getSnapshot">;
  /** The coordinator's session. */
  id: string;
  watchQueue: WatchQueue;
  /** Shows a session. */
  onOpen: (session: string) => void;
  onNeedsYou: () => void;
}

/** `on #42's card and 1 more`. */
function onWhat(waits: readonly Waiting[], nameIn: (session: string) => string): string {
  const [first, ...more] = waits;
  if (!first) return "";
  const what = first.card.kind === "screen" || first.card.kind === "surface" ? "screen" : "card";
  return `on ${shortName(nameIn(first.sessionId))}'s ${what}${more.length > 0 ? ` and ${more.length} more` : ""}`;
}

export function CoordinatorChat(props: CoordinatorChatProps) {
  const { views, id, watchQueue, onOpen, onNeedsYou, ...chat } = props;
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const [queue, setQueue] = useState<readonly Waiting[]>([]);
  useEffect(() => watchQueue(setQueue), [watchQueue]);
  const its = startedBy(sessions, id);
  const waits = queue.filter((w) => its.some((s) => s.info.id === w.sessionId)).toSorted((a, b) => a.since - b.since);
  const waited = useWaited(waits[0]?.since);
  const find = useCallback(
    (link: string) => {
      const session = sessions.find((s) => s.info.link === link);
      if (!session) return null;
      return { ring: ringOf(session), status: session.status, open: () => onOpen(session.info.id) };
    },
    [sessions, onOpen],
  );
  const nameIn = (session: string) => its.flatMap((s) => (s.info.id === session ? [nameOf(s.info)] : []))[0] ?? "";
  const rest = (endedAt: number): TurnWords =>
    waits.length > 0
      ? {
          ring: "waiting",
          title: "Waiting for you",
          detail: [waited, onWhat(waits, nameIn)].filter(Boolean).join(", "),
        }
      : { ring: "idle", title: "Asleep", detail: `since ${clockTime(endedAt, Date.now())}, until something happens` };
  return (
    <SessionLinksContext.Provider value={find}>
      <ChatColumn
        {...chat}
        // Nothing wakes one that stopped, so its turn says how it ended.
        rest={chat.stopped ? undefined : rest}
        under={<UnderTurn waits={waits} messages={chat.messages} onNeedsYou={onNeedsYou} />}
      />
    </SessionLinksContext.Provider>
  );
}
