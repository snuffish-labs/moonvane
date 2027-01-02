import {
  type CutBy,
  type Noted,
  type ProposalCard,
  type ProviderId,
  type RunningTask,
  STEERED_FLAG,
  TURN_FLAG,
  type TurnInfo,
} from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import {
  Fragment,
  type ReactNode,
  type Ref,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";
import { awaited, startedFirst, tasksWords } from "../../shared/still-runs.js";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { Folded } from "../find/unfold.js";
import { providerName } from "../parts/provider-badge.js";
import type { Land } from "../window/route.js";
import { AgentsContext } from "./agents.js";
import { useArrival } from "./arrival.js";
import { CameHome } from "./CameHome.js";
import { ClaudeTurn } from "./ClaudeTurn.js";
import { Compacting, CompactRow } from "./CompactRow.js";
import { EndedEarly, endedEarly } from "./EndedEarly.js";
import { FoldRow } from "./FoldRow.js";
import { newsOf } from "./folded.js";
import { turnIn, useFolding } from "./folding.js";
import { GrowsContext } from "./image-reading.js";
import { useLogPlace } from "./log-place.js";
import { ResultLine } from "./Markdown.js";
import { Missed } from "./Missed.js";
import { useBecomesSpark } from "./moon.js";
import { useTurnEnd } from "./motion.js";
import { NotedGroups } from "./NotedGroups.js";
import { notedIn } from "./noted.js";
import { ProposedSessions } from "./Proposal.js";
import { RemoveAsk, RemovedRow } from "./RemoveTurn.js";
import { type RewindFiles, useRewinding } from "./RewindFiles.js";
import { type Stopped, StoppedBand } from "./Stopped.js";
import { saidBy } from "./said.js";
import { InViewContext } from "./session-in-view.js";
import { NewestTurnContext } from "./session-links.js";
import { TurnState, type TurnWords } from "./TurnState.js";
import { thenStarted, thenYou } from "./then.js";
import {
  betweenTurns,
  elapsed,
  groupTurns,
  homeOf,
  idOf,
  isCompacting,
  isRemoved,
  leadLine,
  nowDoing,
  removable,
  type ToolResults,
  type Turn,
  toolResults,
  turnEnding,
  turnResult,
} from "./turn.js";
import { useTurnKeys } from "./turn-keys.js";
import { isYours, SessionNote, SurfaceTitles, surfaceReplyOf, UserMessage } from "./UserMessage.js";
import { useWaited } from "./WaitingBand.js";

/** Text that stops changing this long is done; the turn is then wrapping up (hooks, bookkeeping). */
const QUIET_MS = 2500;
const TICK_MS = 500;

/** What Claude is doing now, from the newest part of the conversation. */
export function phaseOf(messages: readonly UIMessage[], results: ToolResults, quietMs: number): string {
  // Your message sent into the running turn doesn't change what Claude is doing, nor does a notice in it.
  const last = messages.findLast((m) => m.role !== "system" && !m.metadata?.[STEERED_FLAG]);
  const asked = messages.findLast((m) => m.role === "user" && !m.metadata?.[STEERED_FLAG]);
  const compacting = (asked?.metadata?.[TURN_FLAG] as TurnInfo | undefined)?.compacting;
  if (compacting) return compacting.asked ? "Summing up the conversation" : "Compacting the conversation";
  const part = last?.role === "assistant" ? last.parts.at(-1) : undefined;
  if (!part) return "Starting";
  if (part.type === "tool-call" || part.type === "tool-result") {
    // Calls run side by side, so one can still work after another's result is in.
    const running = last?.parts.findLast((p) => p.type === "tool-call" && !results.has(p.id));
    return running?.type === "tool-call" ? nowDoing(running) : "Thinking";
  }
  if (part.type === "text") return quietMs < QUIET_MS ? "Writing" : "Finishing up";
  return "Thinking";
}

/** The time, ticking while the turn runs. */
function useNow(): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(tick);
  }, []);
  return now;
}

/** On top of Claude's side while it works: what it is doing. */
function Now({ messages, results }: { messages: readonly UIMessage[]; results: ToolResults }) {
  const now = useNow();
  const [lastChange, setLastChange] = useState(now);
  // biome-ignore lint/correctness/useExhaustiveDependencies: any new output restarts the quiet timer.
  useEffect(() => setLastChange(Date.now()), [messages]);
  return (
    <p className="kd-turn-now" role="status">
      {phaseOf(messages, results, now - lastChange)}
    </p>
  );
}

/** Of a session that went on without MoonVane, by how that closed (boards QA-moves and QA-crash). */
const WENT_ON: Record<CutBy, string> = {
  quit: "In the build you left. It moves here when the turn ends.",
  crash: "Went on while MoonVane was closed. The session restarts when the turn ends.",
};

/** Under your words while Claude works: the chat's one spinner, the time since the turn started, and Stop. */
function Working(props: { since: number; esc: boolean; wentOn: CutBy | undefined; onStop: () => void }) {
  const { since, esc, wentOn, onStop } = props;
  const secs = Math.max(0, Math.floor((useNow() - since) / 1000));
  const line = useBecomesSpark();
  return (
    <div ref={line} className="kd-turn-state">
      <Spark size={16} spinner="working" />
      <span className="kd-turn-state-text">
        <strong>Working</strong>
        {secs >= 2 && <span className="kd-turn-time">{elapsed(secs)}</span>}
        {wentOn && <span className="kd-turn-build">{WENT_ON[wentOn]}</span>}
      </span>
      <Button variant="secondary" {...(esc ? { kbd: "Esc" } : {})} onClick={onStop}>
        Stop
      </Button>
    </div>
  );
}

/** Under your words while Claude waits for you: since when, and what for. */
function WaitsForYou({ since, what }: { since: number | undefined; what: string }) {
  const detail = [useWaited(since), what].filter(Boolean).join(", ");
  return <TurnState ring="waiting" title="Waiting for you" detail={detail} />;
}

/** Under your words once the turn is done, while what it started and goes on after still runs. */
function StillRunning({ tasks, line }: { tasks: readonly RunningTask[]; line: Ref<HTMLDivElement> }) {
  const detail = [tasksWords(tasks), useWaited(startedFirst(tasks))].filter(Boolean).join(", ");
  return <TurnState line={line} ring="working" title="Still running" detail={detail} />;
}

/**
 * Under your words once the turn is over: how it ended, when and after how long. `rest` says it in other words where the
 * turn is done and the newest, and `stillRuns` is what runs on after that one.
 */
function Ending({ info, rest, stillRuns = [] }: { info: TurnInfo } & Pick<ChatLogProps, "rest" | "stillRuns">) {
  const ending = turnEnding(info, Date.now());
  const line = useTurnEnd(ending !== null);
  if (!ending) return null;
  const words = ending.end === "done" && info.endedAt !== undefined && rest?.(info.endedAt);
  const waitsFor = awaited(stillRuns);
  if (!words && ending.end === "done" && waitsFor.length > 0) return <StillRunning tasks={waitsFor} line={line} />;
  if (stillRuns.length > waitsFor.length) ending.detail += ", a server still runs";
  return <TurnState line={line} {...(words || { ...ending, ring: ending.end === "stopped" ? "idle" : ending.end })} />;
}

export interface ChatLogProps {
  /** The session's provider backend; absent defaults to Claude. */
  provider?: ProviderId | undefined;
  messages: readonly UIMessage[];
  /** A turn is running. */
  busy: boolean;
  /** Claude is at work: busy, and nothing (a card, a screen) is waiting on the user. */
  working: boolean;
  /** How many messages you have sent that didn't wait in the queue. */
  sent: number;
  onStop: () => void;
  /** Whether the strip over the message box shows. */
  onMissed: (missed: boolean) => void;
  /** Rewinds to just before one of the user's messages; undefined while the chat can't be rewound. */
  onRewind: ((message: UIMessage, putBack?: readonly string[]) => void) | undefined;
  /** What changed in the session's folder since a message, and how it goes back; without it a rewind leaves the files. */
  rewindFiles?: RewindFiles | undefined;
  /** Removes the turn one of the user's messages began, once they said so; undefined while none can be. */
  onRemove?: ((message: UIMessage) => void) | undefined;
  /** Brings the removed turn back. */
  onPutBack?: (() => void) | undefined;
  /** The window's keys act on this chat. */
  visible?: boolean;
  /** What the running turn waits for you with, since when, and the sessions it proposes; null while nothing does. */
  waiting: {
    since: number | undefined;
    what: string;
    /** `keys` and `held` as its card in the band has them. */
    proposal?: { card: ProposalCard; keys: boolean; held: boolean } | null;
  } | null;
  /** The session's checklist and the choices Claude made, each part shown in its turn. */
  checklist?: readonly Noted[] | undefined;
  /** Surfaces drawn in the conversation, and the Phase done card, on Claude's side after the newest turn. */
  cards: ReactNode;
  /** The turn in which you ask an earlier phase's session, after the newest. */
  asked?: ReactNode;
  /** What stands over the conversation, and scrolls with it. */
  over?: ReactNode;
  /** You write a note on what it shows, so it doesn't follow what comes. */
  holds?: boolean;
  /** How the newest turn stands once it is done and none runs, given when it ended; without it, how it ended. */
  rest?: ((endedAt: number) => TurnWords) | undefined;
  /** What runs beside the turns now, which the newest one says once it is over. */
  stillRuns?: readonly RunningTask[] | undefined;
  /** The session still runs in the build you left. */
  wentOn?: CutBy | undefined;
  /** What MoonVane shows that a turn did, under Claude's side of it. */
  did?: ((turn: Turn, newest: boolean) => ReactNode) | undefined;
  /** Whether a turn has what Needs you's Look goes to, which is in the newest that does. */
  lookAt?: ((turn: Turn) => boolean) | undefined;
  /** What the way into the session asked for, such as Look; `onLanded` says that it is done. */
  land?: Land | null | undefined;
  onLanded?: (() => void) | undefined;
  /** What MoonVane draws under the newest turn, on Claude's side, while none runs. */
  under?: ReactNode;
  /** What archiving the session asks or says, under the turn that runs, or else the newest. */
  archiving?: ReactNode;
  /** Esc keeps the session while that asks, and doesn't stop the turn. */
  onKeep?: (() => void) | undefined;
  /** An older turn that ended with a question in the chat says so on its row. */
  asks?: boolean;
  /** What the newest turn's report asks stands over the message box, so the report leaves it out. */
  asksBelow?: boolean;
  /** The session stopped; undefined while it can go on. */
  ended?: Stopped | undefined;
}

const NOTHING_NOTED: readonly Noted[] = [];

/** Whether what stopped the session also cut its newest turn short, so that the turn says so. */
const cutShort = (turn: Turn | undefined, ended: Stopped | undefined): boolean =>
  ended !== undefined && turn?.info?.end === "error" && [undefined, ended.error].includes(turn.info.error);

/** The turn you are asked about removing, and what its rows and the question do. */
function useRemoving(props: ChatLogProps, turns: readonly Turn[], rewinds: boolean) {
  const { messages, onRemove, onPutBack, onKeep, stillRuns = [], visible = false } = props;
  const [id, setId] = useState<string | null>(null);
  // The chat as you said so. It changes once the turn is gone or back, or with why it couldn't be.
  const [said, setSaid] = useState<ChatLogProps["messages"] | null>(null);
  const going = said === messages;
  const can = useMemo(() => removable(messages), [messages]);
  // The same on each render, so the older rows aren't drawn again.
  const asks = useCallback((m: UIMessage) => setId(m.id), []);
  // The question goes for good once a turn starts, or archiving or a rewind asks.
  const held = onRemove === undefined || onKeep !== undefined || rewinds;
  useEffect(() => {
    if (held) setId(null);
  }, [held]);
  useEffect(() => {
    if (said !== null && !going) {
      setSaid(null);
      setId(null);
    }
  }, [said, going]);
  const at = held ? -1 : turns.findIndex((t) => t.user?.id === id);
  const user = turns[at]?.user;
  return {
    removing: turns[at],
    ask: (message: string) => (onRemove && !going && can.has(message) ? asks : undefined),
    putBack:
      onPutBack && !going
        ? () => {
            setSaid(messages);
            onPutBack();
          }
        : undefined,
    question: user && (
      <RemoveAsk
        key={user.id}
        after={turns.length - at - 1}
        runs={stillRuns.length > 0}
        going={going}
        keys={visible}
        onKeep={() => setId(null)}
        onRemove={() => {
          setSaid(messages);
          onRemove?.(user);
        }}
      />
    ),
  };
}

/** The question about one turn, on rewinding to it or removing it, and what the rows do that ask it. */
function useTurnQuestion(props: ChatLogProps, turns: readonly Turn[]) {
  const { asked, rewind, question } = useRewinding({
    onRewind: props.onRewind,
    files: props.rewindFiles,
    held: props.onRewind === undefined || props.onKeep !== undefined,
    keys: props.visible === true,
  });
  const removing = useRemoving(props, turns, asked !== null);
  const rewound = asked === null ? undefined : turns.find((t) => [t.user, ...t.rest].some((m) => m?.id === asked));
  const about = rewound ? { turn: rewound, question } : { turn: removing.removing, question: removing.question };
  return { about, ask: removing.ask, putBack: removing.putBack, rewind };
}

/** Whether what the turn's report asks stands over the message box: only the `settled` one's does. */
const standsBelow = (t: Turn, settled: Turn | null | undefined, { asksBelow }: Pick<ChatLogProps, "asksBelow">) =>
  t === settled && asksBelow === true;

/**
 * The conversation in two sides, a row per turn, oldest first: your words and how the turn goes on the left, what
 * Claude did on the right, the older ones folded. It follows new output only while the reader is at the bottom.
 */
export function ChatLog(props: ChatLogProps) {
  const { messages, busy, working, checklist = NOTHING_NOTED } = props;
  const results = useMemo(() => toolResults(messages), [messages]);
  const turns = useMemo(() => groupTurns(messages), [messages]);
  const keyOf = useTurnKeys(turns);
  const between = useMemo(() => betweenTurns(messages), [messages]);
  const noted = useMemo(() => notedIn(turns, checklist), [turns, checklist]);
  // A `! <cmd>` run has no turn times, so its line counts from when the chat went busy.
  const [busySince, setBusySince] = useState(() => Date.now());
  useEffect(() => {
    if (busy) setBusySince(Date.now());
  }, [busy]);
  // A surface reply can add a turn while the one before it still runs.
  const live = busy ? (turns.findLast((t) => t.info && t.info.endedAt === undefined) ?? turns.at(-1)) : undefined;
  const newest = turns.at(-1);
  const running = new Set(
    useContext(AgentsContext)?.list.flatMap((a) => (a.status === "running" && a.toolUseId ? [a.toolUseId] : [])),
  );
  const asksOn = (t: Turn) =>
    running.size > 0 && t.rest.some((m) => m.parts.some((p) => p.type === "tool-call" && running.has(p.id)));
  const surfaces = useContext(SurfaceTitles);
  const waits = props.waiting?.what;
  const after = awaited(props.stillRuns);
  const runs = after.length > 0 ? tasksWords(after) : undefined;
  const news = useMemo(
    () => (newest && !working ? newsOf(newest, { waits, runs }, surfaces) : null),
    [newest, working, waits, runs, surfaces],
  );
  const place = useLogPlace({
    follows: messages.length > 0 || working,
    inView: useContext(InViewContext),
    holds: props.holds === true,
    messages,
    cards: props.cards,
    working,
    news: newest && news ? `${keyOf(newest)} ${news.what}` : null,
  });
  // Your `/compact` becomes a row, so the turn before it stays the one you read.
  const reads = newest && isCompacting(newest) ? turns.at(-2) : newest;
  const must = turns.filter((t) => [newest, live, reads].includes(t) || asksOn(t)).map(keyOf);
  const replied = Boolean(newest?.user && surfaceReplyOf(newest.user));
  const folding = useFolding({ log: place.log, must, sent: props.sent, replied, pinned: place.pinned });
  const { look: lookAgain, missed } = place;
  const { onMissed } = props;
  useEffect(() => onMissed(missed), [missed, onMissed]);
  // Opening an older turn puts more under you, or less, without a scroll.
  useLayoutEffect(() => {
    if (folding.opened > 0) lookAgain();
  }, [folding.opened, lookAgain]);
  const today = new Date().toDateString();
  const { about, ask, putBack, rewind } = useTurnQuestion(props, turns);

  const yours = (m: UIMessage) =>
    m.role === "user" ? (
      <UserMessage key={m.id} message={m} onRewind={rewind} onRemove={ask(m.id)} />
    ) : (
      <SessionNote key={m.id} message={m} />
    );

  const words = ({ user, rest }: Turn) => {
    // Your messages sent into the running turn stand on your side too, though Claude read them midway.
    const mine = rest.filter(isYours);
    if (!user && mine.length === 0) return null;
    const theirs = user !== null && saidBy(user) !== undefined;
    return (
      <div className="kd-turn-words">
        {!theirs && <h3 className="kd-sr-only">You</h3>}
        {user && yours(user)}
        {theirs && mine.length > 0 && <h3 className="kd-said-by">You</h3>}
        {mine.map(yours)}
      </div>
    );
  };

  // The newest turn once none runs.
  const settled = busy ? undefined : newest;
  const cut = cutShort(settled, props.ended) ? props.ended : undefined;
  /** The turn whose files went with the folder of its session. */
  const gone = cut?.state === undefined ? undefined : settled;
  /** The session stopped after an older turn, and you started it again before the next. */
  const againAfter = (t: Turn) => {
    const next = turns[turns.indexOf(t) + 1]?.user;
    return next ? saidBy(next)?.again : undefined;
  };
  /** How the turn goes, under your words. */
  const state = (t: Turn) => (
    <>
      {working && t === live && (
        <Working
          since={t.info?.startedAt ?? busySince}
          esc={!props.onKeep}
          wentOn={props.wentOn}
          onStop={props.onStop}
        />
      )}
      {props.waiting && t === live && <WaitsForYou {...props.waiting} />}
      {t === settled && cut ? (
        <TurnState ring="error" title={cut.state ?? "Ended with an error"} detail={cut.when} />
      ) : (
        t.info && <Ending info={t.info} {...(t === settled && { rest: props.rest, stillRuns: props.stillRuns })} />
      )}
    </>
  );

  /** What MoonVane draws under a turn, on Claude's side. */
  const under = (t: Turn) => (
    <>
      {t === settled && props.under}
      {t === (live ?? newest) && props.archiving}
    </>
  );

  /** Your side of a turn; a `/compact` that runs says so in place of your words. */
  const mine = (t: Turn) => {
    const compacting = isCompacting(t);
    return (
      <div
        className="kd-turn-mine"
        data-said={t.user && saidBy(t.user)?.who}
        data-compact={compacting ? "" : undefined}
      >
        <div className="kd-turn-stick">
          {compacting && <Compacting tokens={t.info?.compacting?.tokens} />}
          {words(compacting ? { ...t, user: null } : t)}
          {state(t)}
        </div>
      </div>
    );
  };

  const refOf = (t: Turn) => (t === newest ? place.newest : undefined);
  const row = (t: Turn) => {
    const isRunning = working && t === live;
    const result = turnResult(t) ?? leadLine(t);
    const claudes = t.rest.filter((m) => !isYours(m));
    const did = props.did?.(t, t === newest) ?? null;
    const its = noted.get(t);
    return (
      <div ref={refOf(t)} className="kd-turn" data-turn={keyOf(t)}>
        {mine(t)}
        <div className="kd-turn-claude">
          {(isRunning || claudes.length > 0 || endedEarly(t)) && (
            <h3 className="kd-sr-only">{providerName(props.provider)}</h3>
          )}
          {isRunning && <Now messages={messages} results={results} />}
          {t === about.turn && about.question}
          {result && <ResultLine source={result.source} newest={t === newest} />}
          {t === settled && cut ? (
            <StoppedBand {...cut} />
          ) : (
            <EndedEarly
              turn={t}
              results={results}
              newest={t === newest}
              again={againAfter(t)}
              onRewind={rewind}
              provider={props.provider}
            />
          )}
          <NewestTurnContext.Provider value={t === newest}>
            {its && <NotedGroups noted={its} live={t === live} provider={props.provider} />}
            {claudes.length > 0 && (
              <ClaudeTurn
                messages={claudes}
                asked={t.user}
                results={results}
                live={t === live}
                result={result?.key ?? null}
                info={t.info}
                listed={did !== null}
                folderGone={t === gone}
                asksBelow={standsBelow(t, settled, props)}
                provider={props.provider}
              />
            )}
          </NewestTurnContext.Provider>
          {props.waiting?.proposal && t === live && <ProposedSessions {...props.waiting.proposal} />}
          {did}
          {under(t)}
        </div>
      </div>
    );
  };

  /** The compacts, the removed turn and the coming home before the turn `next`, or after the newest one. */
  const rowsBefore = (next: string | null) =>
    between.get(next)?.map((m) => {
      const home = homeOf(m);
      if (home) return <CameHome key={m.id} {...home} today={today} />;
      return isRemoved(m) ? (
        <RemovedRow key={m.id} onPutBack={putBack} />
      ) : (
        <CompactRow key={m.id} message={m} open={folding.stands(m.id)} today={today} onToggle={folding.toggle} />
      );
    });

  /** An older turn has its row, folded or not; the newest, one that still runs and a trimmed log's first have none. */
  const folds = (t: Turn): t is Turn & { user: UIMessage } => t.user !== null && !must.includes(keyOf(t));

  const stands = (t: Turn) => !folds(t) || folding.stands(keyOf(t));
  const landed = () => props.onLanded?.();
  const looks = props.land === "decided";
  const look = looks ? turns.findLast((t) => props.lookAt?.(t)) : undefined;
  useArrival(
    looks,
    look !== undefined,
    () => {
      if (look && !stands(look)) folding.toggle(keyOf(look));
      const list = () => look && turnIn(place.log.current, keyOf(look))?.querySelector("[data-decided]");
      return place.goTo(list, landed);
    },
    landed,
  );

  const jump = () => {
    place.jump();
    // The button goes, and the arrow keys go on from here.
    place.log.current?.focus({ preventScroll: true });
  };

  return (
    <GrowsContext.Provider value={place.grows}>
      <div
        ref={place.log}
        className="kd-chat"
        tabIndex={-1}
        aria-live="polite"
        onScroll={place.onScroll}
        onScrollEnd={place.onScrollEnd}
      >
        {turns.map((t, i) => {
          return (
            <Fragment key={keyOf(t)}>
              {rowsBefore(idOf(t))}
              {folds(t) && (
                <FoldRow
                  turn={t}
                  turnKey={keyOf(t)}
                  surface={surfaces.get(t.user.id)}
                  again={againAfter(t)}
                  asks={props.asks === true}
                  then={thenYou(t, turns.slice(i + 1), Date.now())}
                  began={thenStarted(t, turns.slice(i + 1), Date.now())}
                  open={stands(t)}
                  today={today}
                  onToggle={folding.toggle}
                  onRewind={rewind}
                  onRemove={ask(t.user.id)}
                />
              )}
              {t === about.turn && !stands(t) && (
                <div className="kd-turn kd-turn-asked">
                  <div className="kd-turn-mine" data-said={t.user && saidBy(t.user)?.who} />
                  <div className="kd-turn-claude">{about.question}</div>
                </div>
              )}
              <Folded open={stands(t)} onUnfold={() => folding.toggle(keyOf(t))}>
                {() => row(t)}
              </Folded>
            </Fragment>
          );
        })}
        {rowsBefore(null)}
        {props.asked}
        {/* Its own row, so a card keeps what is typed in it when a new turn starts above. */}
        <div className="kd-turn kd-turn-tail">
          <div className="kd-turn-mine" />
          <div className="kd-turn-claude">
            {props.ended && !cut && <StoppedBand {...props.ended} />}
            {props.cards}
          </div>
        </div>
        <div ref={place.end}>{props.over}</div>
      </div>
      <Missed news={missed ? news : null} onJump={jump} />
    </GrowsContext.Provider>
  );
}
