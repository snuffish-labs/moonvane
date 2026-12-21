import type { UIMessage } from "@tanstack/ai";
import { Fragment, type ReactNode, type UIEvent, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Spark } from "../../ui/components/Spark.js";
import { ClaudeTurn } from "./ClaudeTurn.js";
import { finalReplies, groupTurns, type ToolResults, toolResults, turnEnding } from "./turn.js";
import { SessionNote, UserMessage } from "./UserMessage.js";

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
  if (part.type === "tool-call") return results.has(part.id) ? "Thinking" : `Running ${part.name}`;
  if (part.type === "text") return quietMs < QUIET_MS ? "Writing" : "Finishing up";
  return "Thinking";
}

/** `42s`, then `3m 07s`. */
export function elapsed(secs: number): string {
  return secs < 60 ? `${secs}s` : `${Math.floor(secs / 60)}m ${String(secs % 60).padStart(2, "0")}s`;
}

/** The live status line: the Twinkle spinner, what Claude is doing, time since the turn started, and Stop. */
interface WorkingProps {
  messages: readonly UIMessage[];
  results: ToolResults;
  /** When the turn started, so a card answered mid-turn doesn't reset the time. */
  since: number;
  onStop: () => void;
}

function Working({ messages, results, since, onStop }: WorkingProps) {
  const [now, setNow] = useState(() => Date.now());
  const [lastChange, setLastChange] = useState(now);
  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(tick);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: any new output restarts the quiet timer.
  useEffect(() => setLastChange(Date.now()), [messages]);
  const secs = Math.max(0, Math.floor((now - since) / 1000));
  return (
    <div className="kd-working">
      <Spark size={14} spinner="working" />
      <span role="status">{phaseOf(messages, results, now - lastChange)}…</span>
      {secs >= 2 && <span className="kd-working-time">{elapsed(secs)}</span>}
      <span className="kd-working-stop">
        <Button variant="secondary" kbd="Esc" onClick={onStop}>
          Stop
        </Button>
      </span>
    </div>
  );
}

interface ChatLogProps {
  messages: readonly UIMessage[];
  /** A turn is running. */
  busy: boolean;
  /** The Working line shows: busy, and nothing (a card, a screen) is waiting on the user. */
  working: boolean;
  onStop: () => void;
  /** Rewinds to just before one of the user's messages; undefined while the chat can't be rewound. */
  onRewind: ((message: UIMessage) => void) | undefined;
  /** An empty chat's starter chips: a label, and what it puts in the message box. */
  starters: readonly (readonly [label: string, text: string])[];
  onStarter: (text: string) => void;
  /** The session's cards waiting for an answer, after the newest message. */
  cards: ReactNode;
  /** Messages sent while Claude works, waiting for the turn to end; they show after the Working line. */
  queued: readonly { id: string; text: string }[];
  /** Send now on a queued message: it goes into the running turn instead of after it. */
  onSendNow: (id: string) => void;
}

/**
 * The conversation, oldest first, then the cards, the Working line and the messages queued behind it. It follows new output only while the reader
 * is at the bottom; scrolling up to read unpins it.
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
  const running = turns.findLast((t) => t.info !== null && t.info.endedAt === undefined);
  const since = running?.info?.startedAt ?? busySince;
  const end = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const onScroll = (e: UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < PIN_SLACK;
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: new output, cards or the Working line move the bottom.
  useEffect(() => {
    if (pinned.current) end.current?.scrollIntoView({ block: "end" });
  }, [messages, props.cards, working, props.queued]);

  const message = (m: UIMessage) => {
    if (m.role === "assistant") {
      const live = busy && m === messages.at(-1);
      return <ClaudeTurn key={m.id} message={m} results={results} live={live} replies={replies} />;
    }
    if (m.role === "user") return <UserMessage key={m.id} message={m} onRewind={props.onRewind} />;
    return <SessionNote key={m.id} message={m} />;
  };

  return (
    <div className="kd-chat" aria-live="polite" onScroll={onScroll}>
      {messages.length === 0 && !working && (
        <div className="kd-starters">
          {props.starters.map(([label, text]) => (
            <Button key={text} variant="secondary" onClick={() => props.onStarter(text)}>
              {label}
            </Button>
          ))}
        </div>
      )}
      {turns.map((t) => {
        const ending = t.info && turnEnding(t.info, Date.now());
        return (
          <Fragment key={t.user?.id ?? "before"}>
            {t.user && message(t.user)}
            {t.rest.map(message)}
            {ending && <div className="kd-turn-end">{ending}</div>}
          </Fragment>
        );
      })}
      {props.cards}
      {working && <Working messages={messages} results={results} since={since} onStop={props.onStop} />}
      {props.queued.map((q) => (
        <div key={q.id} className="kd-msg kd-msg-user kd-msg-queued" data-who="You · queued">
          {q.text}
          <span className="kd-send-now">
            <Button variant="secondary" onClick={() => props.onSendNow(q.id)}>
              Send now
            </Button>
          </span>
        </div>
      ))}
      <div ref={end} />
    </div>
  );
}
