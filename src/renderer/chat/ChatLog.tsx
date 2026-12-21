import type { TurnInfo } from "@moonvane/core/protocol";
import type { UIMessage } from "@tanstack/ai";
import { type ReactNode, type UIEvent, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { ClaudeTurn } from "./ClaudeTurn.js";
import { ResultLine } from "./Markdown.js";
import {
  finalReplies,
  groupTurns,
  nowDoing,
  type ToolResults,
  type Turn,
  toolResults,
  turnEnding,
  turnResult,
} from "./turn.js";
import { isYours, SessionNote, UserMessage } from "./UserMessage.js";

/** Text that stops changing this long is done; the turn is then wrapping up (hooks, bookkeeping). */
const QUIET_MS = 2500;
/** How close to the bottom, in pixels, still counts as reading the newest output. */
const PIN_SLACK = 48;
const TICK_MS = 500;

/** What Claude is doing now, from the newest part of the conversation. */
export function phaseOf(messages: readonly UIMessage[], results: ToolResults, quietMs: number): string {
  const last = messages.at(-1);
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

/** `42s`, then `3m 07s`. */
export function elapsed(secs: number): string {
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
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

/** Under your words once the turn is over: how it ended, when and after how long. */
function Ending({ info }: { info: TurnInfo }) {
  const ending = turnEnding(info, Date.now());
  if (!ending) return null;
  return (
    <div className="kd-turn-state">
      {ending.end === "error" ? (
        <span className="kd-tool-x">✗</span>
      ) : (
        <StatusRing state={ending.end === "done" ? "done" : "idle"} size={16} />
      )}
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
  /** The session's cards waiting for an answer, on Claude's side after the newest turn. */
  cards: ReactNode;
  /** Messages sent while Claude works, waiting for the turn to end; they stand on your side after the newest turn. */
  queued: readonly { id: string; text: string }[];
  /** Send now on a queued message: it goes into the running turn instead of after it. */
  onSendNow: (id: string) => void;
}

/**
 * The conversation in two sides, a row per turn, oldest first: your words and how the turn goes on the left, what
 * Claude did on the right. It follows new output only while the reader is at the bottom; scrolling up unpins it.
 */
export function ChatLog(props: ChatLogProps) {
  const { messages, busy, working } = props;
  const results = useMemo(() => toolResults(messages), [messages]);
  const replies = useMemo(() => finalReplies(messages, busy), [messages, busy]);
  const turns = useMemo(() => groupTurns(messages), [messages]);
  // A `! <cmd>` run has no turn times, so its line counts from when the chat went busy.
  const [busySince, setBusySince] = useState(() => Date.now());
  useEffect(() => {
    if (busy) setBusySince(Date.now());
  }, [busy]);
  const running = working ? (turns.findLast((t) => t.info && t.info.endedAt === undefined) ?? turns.at(-1)) : undefined;
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_SLACK;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: new output, cards or queued messages move the bottom.
  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, props.cards, working, props.queued]);

  const message = (m: UIMessage, result: string | null) => {
    if (m.role === "assistant") {
      const live = busy && m === messages.at(-1);
      return <ClaudeTurn key={m.id} message={m} results={results} live={live} replies={replies} result={result} />;
    }
    if (m.role === "user") return <UserMessage key={m.id} message={m} onRewind={props.onRewind} />;
    return <SessionNote key={m.id} message={m} />;
  };

  const row = (t: Turn) => {
    const isRunning = t === running;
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
                {t.user && message(t.user, null)}
                {mine.map((m) => message(m, null))}
              </div>
            )}
            {isRunning && <Working since={t.info?.startedAt ?? busySince} onStop={props.onStop} />}
            {t.info && <Ending info={t.info} />}
          </div>
        </div>
        <div className="kd-turn-claude">
          {(isRunning || claudes.length > 0) && <h3 className="kd-sr-only">Claude</h3>}
          {isRunning && <Now messages={messages} results={results} />}
          {result && <ResultLine source={result.source} />}
          {claudes.map((m) => message(m, result?.key ?? null))}
        </div>
      </div>
    );
  };

  return (
    <div className="kd-chat" aria-live="polite" onScroll={onScroll}>
      {turns.map(row)}
      {/* Its own row, so a card keeps what is typed in it when a new turn starts above. */}
      <div className="kd-turn kd-turn-tail">
        <div className="kd-turn-mine">
          <div className="kd-turn-stick">
            {props.queued.map((q) => (
              <div key={q.id} className="kd-msg-queued">
                <h3 className="kd-queued-label">Queued</h3>
                <div className="kd-msg kd-msg-user">{q.text}</div>
                <Button variant="secondary" onClick={() => props.onSendNow(q.id)}>
                  Send now
                </Button>
              </div>
            ))}
          </div>
        </div>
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
