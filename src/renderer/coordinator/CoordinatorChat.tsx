// A coordinator's conversation (plan CO4): the ordinary chat, with links that follow and open its sessions, and with how
// it stands between two turns, which its sessions decide.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { Waiting } from "../../shared/cards.js";
import type { DecidedBy } from "../../shared/decided.js";
import { shortName } from "../../shared/session-name.js";
import { ChatColumn, type ChatColumnProps } from "../chat/ChatColumn.js";
import { inWords } from "../chat/Stopped.js";
import { SessionLinksContext } from "../chat/session-links.js";
import type { TurnWords } from "../chat/TurnState.js";
import { groupTurns, type Turn } from "../chat/turn.js";
import { useWaited } from "../chat/WaitingBand.js";
import { clockTime } from "../clock.js";
import { type StoppableViews, useStartAgain, useStopped } from "../session/SessionChat.js";
import { errorText } from "../window/actions.js";
import { nameOf } from "../window/sessions.js";
import { Decided, decidedIn } from "./Decided.js";
import { allDone, nowIn, ringOf, startedBy, stoppedAlone } from "./overview-words.js";
import { UnderTurn } from "./UnderTurn.js";

/** Tells what waits in Needs you, now and on each change; returns an unsubscribe. */
type WatchQueue = (fn: (waiting: readonly Waiting[]) => void) => () => void;

/** What coordinators decided without you, now and on each change, and taking one of those back. */
export interface Decisions {
  watch: (fn: (by: DecidedBy) => void, onError: (err: Error) => void) => () => void;
  takeBack: (decision: string) => Promise<void>;
}

interface CoordinatorChatProps extends ChatColumnProps {
  views: StoppableViews;
  /** The coordinator's session. */
  id: string;
  watchQueue: WatchQueue;
  decided: Decisions;
  /** Shows a session. */
  onOpen: (session: string) => void;
  onNeedsYou: () => void;
  /** Shows its Landing. */
  onLanding: () => void;
}

/** `on #42's card and 1 more`. */
function onWhat(waits: readonly Waiting[], nameIn: (session: string) => string): string {
  const [first, ...more] = waits;
  if (!first) return "";
  const what = first.card.kind === "screen" || first.card.kind === "surface" ? "screen" : "card";
  return `on ${shortName(nameIn(first.sessionId))}'s ${what}${more.length > 0 ? ` and ${more.length} more` : ""}`;
}

/** What goes on without a coordinator that stopped, and that nothing is decided. `n` of its sessions haven't stopped. */
function withoutIt(n: number): string {
  const sessions = n === 1 ? "session keeps" : `${inWords(n)} sessions keep`;
  const on = `Your ${sessions} running, and nothing is watching ${n === 1 ? "it" : "them"}.`;
  return `${n === 0 ? "" : `${on} Cards still reach Needs you. `}Nothing is decided without you while it is stopped.`;
}

export function CoordinatorChat(props: CoordinatorChatProps) {
  const { views, id, watchQueue, decided, onOpen, onNeedsYou, onLanding, ...chat } = props;
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const [queue, setQueue] = useState<readonly Waiting[]>([]);
  useEffect(() => watchQueue(setQueue), [watchQueue]);
  const [decisions, setDecisions] = useState<DecidedBy>({});
  /** Why what was decided can't be shown or taken back. */
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(
    () => decided.watch(setDecisions, (err) => setProblem(`Couldn't read what it decided without you: ${err.message}`)),
    [decided],
  );
  const self = sessions.find((s) => s.info.id === id)?.info;
  const link = self?.link;
  const own = (link !== undefined && decisions[link]) || [];
  // What Needs you's row counts: the newest that still stand.
  const unseen = self?.decided ? own.filter((d) => !d.back).slice(-self.decided.count) : [];
  const takeBack = (decision: string) => {
    setProblem(null);
    decided.takeBack(decision).catch((err: unknown) => setProblem(`Couldn't take it back: ${errorText(err)}`));
  };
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
  const running = its.filter((s) => s.status !== "Stopped").length;
  const stopped = useStopped(views, id, chat, withoutIt(running));
  const { failed, start } = useStartAgain(views);
  const [oldest] = its
    .filter((s) => stoppedAlone(s.info))
    .toSorted((a, b) => (a.info.stoppedAt ?? 0) - (b.info.stoppedAt ?? 0));
  const again = oldest && {
    name: shortName(nameOf(oldest.info)),
    onStart: () => void start(oldest.info.id),
    onOpen: () => onOpen(oldest.info.id),
  };
  const landed = allDone(its.map((s) => nowIn(s, sessions)));
  const asleep = (endedAt: number): TurnWords =>
    again
      ? { ring: "waiting", title: "Waiting for you", detail: "no rule lets me restart a session" }
      : landed
        ? { ring: "done", title: "Done", detail: landed.words }
        : { ring: "idle", title: "Asleep", detail: `since ${clockTime(endedAt, Date.now())}, until something happens` };
  const rest = (endedAt: number): TurnWords =>
    waits.length > 0
      ? {
          ring: "waiting",
          title: "Waiting for you",
          detail: [waited, onWhat(waits, nameIn)].filter(Boolean).join(", "),
        }
      : asleep(endedAt);
  const problems = [
    ...(failed === null ? [] : [`Couldn't start it again: ${failed}`]),
    ...(problem === null ? [] : [problem]),
  ];
  /** What a turn decided. Its keys act on the newest turn alone, whose rows you see. */
  const did = ({ rest: messages }: Turn, newest: boolean) => {
    const made = decidedIn(messages, own);
    if (made.length === 0) return null;
    const keys = chat.visible && newest;
    return (
      <Decided
        decided={made}
        sessions={sessions.map((s) => s.info)}
        // ↵ opens the session that stopped where there is one.
        keys={{ takeBack: keys, open: keys && (stopped.ended !== undefined || !again) }}
        onTakeBack={takeBack}
        onOpen={onOpen}
      />
    );
  };
  return (
    <SessionLinksContext.Provider value={find}>
      <ChatColumn
        {...stopped}
        errors={[...stopped.errors, ...problems]}
        did={did}
        lookAt={unseen.length > 0 ? (turn) => decidedIn(turn.rest, unseen).length > 0 : undefined}
        // Nothing wakes one that stopped, so its turn says how it ended, and starting it again comes first.
        rest={stopped.ended ? undefined : rest}
        under={
          <UnderTurn
            waits={waits}
            stopped={stopped.ended ? undefined : again}
            messages={stopped.ended ? [] : chat.messages}
            decided={decidedIn(groupTurns(chat.messages).at(-1)?.rest ?? [], own).length > 0}
            keys={chat.visible}
            onNeedsYou={onNeedsYou}
            onLanding={landed?.toPush && !stopped.ended ? onLanding : undefined}
          />
        }
      />
    </SessionLinksContext.Provider>
  );
}
