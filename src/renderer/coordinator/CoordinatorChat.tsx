// A coordinator's conversation (plan CO4): the ordinary chat, with links that follow and open its sessions, and with how
// it stands between two turns, which its sessions decide.

import { useCallback, useEffect, useState, useSyncExternalStore } from "react";
import type { SessionInfo } from "../../main/sessions/sessions.js";
import { type Waiting, waitsForReply } from "../../shared/cards.js";
import type { AtWork, DecidedBy, Decided as Decision, ItsTurn } from "../../shared/decided.js";
import { startedInOf } from "../../shared/folders.js";
import { FOUND_CONFLICT } from "../../shared/forecast.js";
import type { OpenPull } from "../../shared/landing.js";
import { shortName } from "../../shared/session-name.js";
import { ChatColumn, type ChatColumnProps } from "../chat/ChatColumn.js";
import { inWords } from "../chat/Stopped.js";
import { saidBy } from "../chat/said.js";
import { SessionLinksContext } from "../chat/session-links.js";
import type { TurnWords } from "../chat/TurnState.js";
import { groupTurns, type Turn } from "../chat/turn.js";
import { useWaited } from "../chat/WaitingBand.js";
import { clockTime } from "../clock.js";
import { errorText } from "../error-text.js";
import { type StoppableViews, useStartAgain, useStopped } from "../session/SessionChat.js";
import type { SessionSnapshot, SessionViews } from "../session/session-views.js";
import { usePlans } from "../session/use-plans.js";
import { stoppedAlone } from "../window/coordinator-rows.js";
import { nameOf } from "../window/sessions.js";
import { type Asked, Decided, decidedIn } from "./Decided.js";
import { limitNotice, wakesAt } from "./limit-words.js";
import { allDone, inPlan, nowIn, ringOf, startedBy } from "./overview-words.js";
import { draftKey, type RuleDrafts } from "./rule-drafts.js";
import { UnderTurn } from "./UnderTurn.js";
import { WayOutLine } from "./WayOutLine.js";

/** Tells what waits in Needs you, now and on each change; returns an unsubscribe. */
type WatchQueue = (fn: (waiting: readonly Waiting[]) => void) => () => void;

/** What coordinators decided without you, now and on each change, and taking one of those back. */
export interface Decisions {
  watch: (fn: (by: DecidedBy) => void, onError: (err: Error) => void) => () => void;
  /** Without `turn` it takes back nothing while its session works with that message, and says what it does. */
  takeBack: (decision: string, turn?: ItsTurn) => Promise<AtWork | null>;
}

interface CoordinatorChatProps extends ChatColumnProps {
  views: StoppableViews & Pick<SessionViews, "limits">;
  /** The coordinator's session. */
  id: string;
  watchQueue: WatchQueue;
  decided: Decisions;
  /** Shows a session. */
  onOpen: (session: string) => void;
  onNeedsYou: () => void;
  /** Shows a session to write to it. */
  onReply: (session: string) => void;
  /** Lets new sessions start past the share of the 5-hour window, for today. */
  onRaise: () => Promise<void>;
  /** The rules you are writing on its Rules page. */
  drafts: RuleDrafts;
  /** Opens that page at one of them. */
  onDraft: (key: string) => void;
  /** Shows its Landing. */
  onLanding: () => void;
  onPulls: () => void;
  /** Shows a pull request, on GitHub while its repository's are in no list here. */
  onPull: (pull: OpenPull) => void;
}

/** What of its sessions waits for you, in the order it is told in. */
type Waits = { session: string; what: "card" | "screen" | "question"; since: number };

/** Whether all a turn sent went under what you wrote in the message it answers; a word stands on one line. */
function toldIn({ user }: Turn, made: readonly Decision[]): boolean {
  if (!user || saidBy(user)) return false;
  const text = user.parts.map((p) => (p.type === "text" ? p.content : "")).join("\n");
  const line = text.replace(/\s+/g, " ");
  return made.every((d) => !d.rule && d.answered === undefined && line.includes(d.word));
}

const kindOf = ({ card }: Waiting): Waits["what"] => (card.kind === "surface" ? "screen" : "card");

/** `on #42's card and 1 more`. */
function onWhat([first, ...more]: readonly Waits[], nameIn: (session: string) => string): string {
  if (!first) return "";
  return `on ${shortName(nameIn(first.session))}'s ${first.what}${more.length > 0 ? ` and ${more.length} more` : ""}`;
}

/** What goes on without a coordinator that stopped, and that nothing is decided. `n` of its sessions haven't stopped. */
function withoutIt(n: number): string {
  const sessions = n === 1 ? "session keeps" : `${inWords(n)} sessions keep`;
  const on = `Your ${sessions} running, and nothing is watching ${n === 1 ? "it" : "them"}.`;
  return `${n === 0 ? "" : `${on} Cards still reach Needs you. `}Nothing is decided without you while it is stopped.`;
}

/** What a coordinator decided without you, what of it you haven't seen, and taking one back, which may ask first; `onProblem` hears why not. */
function useDecided(
  { watch, takeBack }: Decisions,
  self: SessionInfo | undefined,
  sessions: readonly SessionSnapshot[],
  onProblem: (problem: string | null) => void,
  { land, onLanded }: Pick<ChatColumnProps, "land" | "onLanded">,
) {
  /** By the coordinator's link; null until it has been read. */
  const [all, setAll] = useState<DecidedBy | null>(null);
  useEffect(
    () => watch(setAll, (err) => onProblem(`Couldn't read what it decided without you: ${errorText(err)}`)),
    [watch, onProblem],
  );
  const own = (self?.link !== undefined && all?.[self.link]) || [];
  // What Needs you's row counts: the newest that still stand.
  const unseen = self?.decided ? own.filter((d) => !d.back).slice(-self.decided.count) : [];
  // Look finds nothing once you have seen it all. What is decided after that isn't what you came for.
  const nothing = land === "decided" && all !== null && unseen.length === 0;
  useEffect(() => {
    if (nothing) onLanded?.();
  }, [nothing, onLanded]);
  const [asked, setAsked] = useState<Asked | null>(null);
  const about = asked && own.find((d) => d.id === asked.decision && !d.back);
  // Once that turn is over there is nothing to ask, and Take back is as it was.
  const asks = about && sessions.some(({ info }) => info.link === about.session && info.activeAt === asked.since);
  return {
    ...{ own, unseen, asked: asks ? asked : null },
    takeBack: (decision: string, turn?: ItsTurn) => {
      onProblem(null);
      setAsked(null);
      takeBack(decision, turn).then(
        (atWork) => atWork && setAsked({ decision, ...atWork }),
        (err: unknown) => onProblem(`Couldn't take it back: ${errorText(err)}`),
      );
    },
    keep: () => setAsked(null),
  };
}

export function CoordinatorChat(props: CoordinatorChatProps) {
  const { views, id, watchQueue, decided, onOpen, onNeedsYou, onReply, onRaise, drafts, onDraft, ...rests } = props;
  const { onLanding, onPulls, onPull, ...chat } = rests;
  const sessions = useSyncExternalStore(views.subscribe, views.getSnapshot);
  const [queue, setQueue] = useState<readonly Waiting[]>([]);
  useEffect(() => watchQueue(setQueue), [watchQueue]);
  const self = sessions.find((s) => s.info.id === id)?.info;
  /** Why what was decided can't be shown or taken back, or the limit not raised. */
  const [problem, setProblem] = useState<string | null>(null);
  const { own, unseen, asked, takeBack, keep } = useDecided(decided, self, sessions, setProblem, chat);
  const raise = () => {
    setProblem(null);
    onRaise().catch((err: unknown) => setProblem(`Couldn't raise it for today: ${errorText(err)}`));
  };
  const its = startedBy(sessions, id);
  const plans = usePlans(its.map((s) => s.info.id));
  const waits = queue.filter((w) => its.some((s) => s.info.id === w.sessionId)).toSorted((a, b) => a.since - b.since);
  // Of a session whose card waits, that is the ask to answer, as in Needs you.
  const questions = its
    .flatMap(({ info }) =>
      waitsForReply(info) && !waits.some((w) => w.sessionId === info.id)
        ? [{ session: info.id, name: shortName(nameOf(info)), ...info.asked }]
        : [],
    )
    .toSorted((a, b) => a.at - b.at);
  // A card stops its session's turn, so it is told first.
  const waiting: Waits[] = [
    ...waits.map((w) => ({ session: w.sessionId, what: kindOf(w), since: w.since })),
    ...questions.map((q) => ({ session: q.session, what: "question" as const, since: q.at })),
  ];
  const waited = useWaited(waiting[0]?.since);
  const kept = useSyncExternalStore(drafts.subscribe, () => drafts.of(id));
  const nameIn = (session: string) => its.flatMap((s) => (s.info.id === session ? [nameOf(s.info)] : []))[0] ?? "";
  const running = its.filter((s) => s.status !== "Stopped" && s.info.state !== "queued").length;
  const stopped = useStopped(views, id, chat, { next: withoutIt(running) });
  const { failed, start } = useStartAgain(views);
  const [oldest] = its
    .filter((s) => stoppedAlone(s.info))
    .toSorted((a, b) => (a.info.stoppedAt ?? 0) - (b.info.stoppedAt ?? 0));
  const again = oldest && {
    name: shortName(nameOf(oldest.info)),
    onStart: () => void start(oldest.info.id),
    onOpen: () => onOpen(oldest.info.id),
  };
  const landed = allDone(its, sessions, plans);
  const isAllDone = landed !== null;
  const find = useCallback(
    (link: string) => {
      const named = sessions.find((s) => s.info.link === link);
      if (!named) return null;
      // Its work may go on in another session by now, such as its plan's next phase, unless it still waits for you itself.
      const session = named.ring === "waiting" ? named : nowIn(named, sessions);
      const { wayOut } = named.info;
      // While others still work, what it left to push is no news.
      const now = isAllDone && wayOut && (
        <WayOutLine info={{ ...nowIn(named, sessions).info, wayOut }} onPull={onPull} />
      );
      const shown = inPlan(session, plans.get(session.info.id));
      return { ring: ringOf(shown), status: shown.status, open: () => onOpen(session.info.id), now };
    },
    [sessions, plans, onOpen, onPull, isAllDone],
  );
  const asleep = (endedAt: number): TurnWords =>
    again
      ? { ring: "waiting", title: "Waiting for you", detail: "no rule lets me restart a session" }
      : landed
        ? { ring: "done", title: "Done", detail: landed.words }
        : {
            ring: "idle",
            title: "Asleep",
            detail: `since ${clockTime(endedAt, Date.now())}, until ${wakesAt(views.limits, id, sessions)}`,
          };
  const rest = (endedAt: number): TurnWords =>
    waiting.length > 0
      ? {
          ring: "waiting",
          title: "Waiting for you",
          detail: [waited, onWhat(waiting, nameIn)].filter(Boolean).join(", "),
        }
      : asleep(endedAt);
  const problems = [
    ...(failed === null ? [] : [`Couldn't start it again: ${failed}`]),
    ...(problem === null ? [] : [problem]),
  ];
  const [question] = questions;
  const makeRule = () => {
    const asking = its.find((s) => s.info.id === question?.session);
    if (!question || !asking || !self) return;
    const { session, name, at, passedOn } = question;
    onDraft(drafts.begin(id, startedInOf(asking.info, self), { session, name, at }, passedOn?.rule ?? ""));
  };
  /** Under a question about a conflict, while it waits: where that is from, and that there is time to choose. */
  const forecast = ({ user }: Turn) => {
    const wake = user && saidBy(user)?.wake;
    if (wake?.headline !== FOUND_CONFLICT || chat.cards[0]?.kind !== "question") return null;
    const pushed = its.every((s) => s.info.branch?.pushed === false) ? " · nothing is pushed" : "";
    return (
      <p className="kd-under-caption">
        From the merge forecast at {clockTime(wake.at, Date.now())}
        {pushed}
      </p>
    );
  };
  /** What a turn decided. Its keys act on the newest turn alone, whose rows you see. */
  const did = (turn: Turn, newest: boolean) => {
    const made = decidedIn(turn.rest, own);
    if (made.length === 0) return newest ? forecast(turn) : null;
    // What Archive asks has the keys before what stands here.
    const keys = chat.visible && newest && !chat.onKeep;
    return (
      <Decided
        decided={made}
        sessions={sessions.map((s) => s.info)}
        told={toldIn(turn, made)}
        // ↵ replies to a session that asks, and else opens the one that stopped, where there is one.
        keys={{ takeBack: keys, open: keys && !asked && !question && (stopped.ended !== undefined || !again) }}
        asked={made.some((d) => d.id === asked?.decision) ? asked : null}
        visible={chat.visible && !chat.onKeep}
        onTakeBack={takeBack}
        onKeep={keep}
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
        lookAt={(turn) => decidedIn(turn.rest, unseen).length > 0}
        // Nothing wakes one that stopped, so its turn says how it ended, and starting it again comes first.
        rest={stopped.ended ? undefined : rest}
        under={
          <UnderTurn
            cards={waits.length > 0}
            question={
              question && {
                name: question.name,
                onReply: () => onReply(question.session),
                // One that is saved already would only be refused as there.
                onRule: kept.saved.includes(draftKey(question)) ? null : makeRule,
              }
            }
            drafted={kept.drafts.some((d) => d.from !== null)}
            stopped={stopped.ended ? undefined : again}
            limit={limitNotice(views.limits, id, sessions, Date.now())}
            messages={stopped.ended ? [] : chat.messages}
            decided={decidedIn(groupTurns(chat.messages).at(-1)?.rest ?? [], own).length > 0}
            keys={chat.visible}
            onNeedsYou={onNeedsYou}
            onRaise={raise}
            next={(!stopped.ended && landed?.next) || null}
            {...{ onLanding, onPulls }}
          />
        }
      />
    </SessionLinksContext.Provider>
  );
}
