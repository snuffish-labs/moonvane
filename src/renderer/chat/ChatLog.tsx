import { STEERED_FLAG, type TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type ReactNode, type UIEvent, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { ClaudeTurn } from "./ClaudeTurn.js";
import { EndedEarly, endedEarly } from "./EndedEarly.js";
import { ResultLine } from "./Markdown.js";
import { useTurnEnd } from "./motion.js";
import {
  elapsed,
  groupTurns,
  nowDoing,
  type ToolResults,
  type Turn,
  toolResults,
  turnEnding,
  turnResult,
} from "./turn.js";
import { isYours, SessionNote, UserMessage } from "./UserMessage.js";
import { useWaited } from "./WaitingBand.js";

/** Text that stops changing this long is done; the turn is then wrapping up (hooks, bookkeeping). */
const QUIET_MS = 2500;
/** How close to the bottom, in pixels, still counts as reading the newest output. */
const PIN_SLACK = 48;
const TICK_MS = 500;

/** What Claude is doing now, from the newest part of the conversation. */
export function phaseOf(messages: readonly UIMessage[], results: ToolResults, quietMs: number): string {
  // Your message sent into the running turn doesn't change what Claude is doing.
  const last = messages.findLast((m) => !m.metadata?.[STEERED_FLAG]);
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

/** Under your words while Claude works: the chat's one spinner, the time since the turn started, and Stop. */
function Working({ since, onStop }: { since: number; onStop: () => void }) {
  const secs = Math.max(0, Math.floor((useNow() - since) / 1000));
  return (
    <div className="kd-turn-state">
      <Spark size={16} spinner="working" />
      <span className="kd-turn-state-text">
        <strong>Working</strong>
        {secs >= 2 && <span className="kd-turn-time">{elapsed(secs)}</span>}
      </span>
      <Button variant="secondary" kbd="Esc" onClick={onStop}>
        Stop
      </Button>
    </div>
  );
}

/** Under your words while Claude waits for you: since when, and what for. */
function WaitsForYou({ since, what }: { since: number | undefined; what: string }) {
  return (
    <div className="kd-turn-state">
      <StatusRing state="waiting" size={16} />
      <span className="kd-turn-state-text">
        <strong>Waiting for you</strong>
        <span className="kd-turn-time">{[useWaited(since), what].filter(Boolean).join(", ")}</span>
      </span>
    </div>
  );
}

/** Under your words once the turn is over: how it ended, when and after how long. */
function Ending({ info }: { info: TurnInfo }) {
  const ending = turnEnding(info, Date.now());
  const line = useTurnEnd(ending !== null);
  if (!ending) return null;
  return (
    <div ref={line} className="kd-turn-state">
      <StatusRing state={ending.end === "stopped" ? "idle" : ending.end} size={16} />
      <span className="kd-turn-state-text">
        <strong>{ending.title}</strong>
        <span className="kd-turn-time">{ending.detail}</span>
      </span>
    </div>
  );
}

interface ChatLogProps {
  messages: readonly UIMessage[];
  /** A turn is running. */
  busy: boolean;
  /** Claude is at work: busy, and nothing (a card, a screen) is waiting on the user. */
  working: boolean;
  onStop: () => void;
  /** Rewinds to just before one of the user's messages; undefined while the chat can't be rewound. */
  onRewind: ((message: UIMessage) => void) | undefined;
  /** An empty chat's starter chips: a label, and what it puts in the message box. */
  starters: readonly (readonly [label: string, text: string])[];
  onStarter: (text: string) => void;
  /** What the running turn waits for you with, and since when; null while nothing does. */
  waiting: { since: number | undefined; what: string } | null;
  /** Surfaces drawn in the conversation, and the Phase done card, on Claude's side after the newest turn. */
  cards: ReactNode;
}

/**
 * The conversation in two sides, a row per turn, oldest first: your words and how the turn goes on the left, what
 * Claude did on the right. It follows new output only while the reader is at the bottom; scrolling up unpins it.
 */
export function ChatLog(props: ChatLogProps) {
  const { messages, busy, working } = props;
  const results = useMemo(() => toolResults(messages), [messages]);
  const turns = useMemo(() => groupTurns(messages), [messages]);
  // A `! <cmd>` run has no turn times, so its line counts from when the chat went busy.
  const [busySince, setBusySince] = useState(() => Date.now());
  useEffect(() => {
    if (busy) setBusySince(Date.now());
  }, [busy]);
  // A surface reply can add a turn while the one before it still runs.
  const live = busy ? (turns.findLast((t) => t.info && t.info.endedAt === undefined) ?? turns.at(-1)) : undefined;
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_SLACK;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: new output or cards move the bottom.
  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, props.cards, working]);
  // What stands under the log (a queued message, a growing message box) takes its height from the log's bottom.
  const log = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const resized = new ResizeObserver(() => {
      if (pinned.current) end.current?.scrollIntoView({ block: "end" });
    });
    if (log.current) resized.observe(log.current);
    return () => resized.disconnect();
  }, []);

  const yours = (m: UIMessage) =>
    m.role === "user" ? (
      <UserMessage key={m.id} message={m} onRewind={props.onRewind} />
    ) : (
      <SessionNote key={m.id} message={m} />
    );

  const row = (t: Turn) => {
    const isRunning = working && t === live;
    const result = turnResult(t);
    // Your messages sent into the running turn stand on your side too, though Claude read them midway.
    const mine = t.rest.filter(isYours);
    const claudes = t.rest.filter((m) => !isYours(m));
    return (
      <div key={t.user?.id ?? "before"} className="kd-turn">
        <div className="kd-turn-mine">
          <div className="kd-turn-stick">
            {(t.user || mine.length > 0) && (
              <div className="kd-turn-words">
                <h3 className="kd-sr-only">You</h3>
                {t.user && yours(t.user)}
                {mine.map(yours)}
              </div>
            )}
            {isRunning && <Working since={t.info?.startedAt ?? busySince} onStop={props.onStop} />}
            {props.waiting && t === live && <WaitsForYou {...props.waiting} />}
            {t.info && <Ending info={t.info} />}
          </div>
        </div>
        <div className="kd-turn-claude">
          {(isRunning || claudes.length > 0 || endedEarly(t)) && <h3 className="kd-sr-only">Claude</h3>}
          {isRunning && <Now messages={messages} results={results} />}
          {result && <ResultLine source={result.source} />}
          <EndedEarly turn={t} results={results} newest={t === turns.at(-1)} onRewind={props.onRewind} />
          {claudes.length > 0 && (
            <ClaudeTurn
              messages={claudes}
              results={results}
              live={t === live}
              result={result?.key ?? null}
              info={t.info}
            />
          )}
        </div>
      </div>
    );
  };

  return (
    <div ref={log} className="kd-chat" aria-live="polite" onScroll={onScroll}>
      {turns.map(row)}
      {/* Its own row, so a card keeps what is typed in it when a new turn starts above. */}
      <div className="kd-turn kd-turn-tail">
        <div className="kd-turn-mine" />
        <div className="kd-turn-claude">
          {messages.length === 0 && !working && (
            <div className="kd-starters">
              {props.starters.map(([label, text]) => (
                <Button key={text} variant="secondary" onClick={() => props.onStarter(text)}>
                  {label}
                </Button>
              ))}
            </div>
          )}
          {props.cards}
        </div>
      </div>
      <div ref={end} />
    </div>
  );
}
