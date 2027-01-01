// The subagents pane beside the chat (plan SG2, docs/design/README.md "Subagents"): what each agent Claude started is
// doing, from the session's own reports, with Stop and a note to Claude about one agent.

import type { Card, SubagentInfo, SubagentStep } from "@moonvane/core/protocol";
import { type KeyboardEvent, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { EmptyPicture } from "../../ui/components/EmptyState.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { sheetOpen } from "../../ui/sheet-open.js";
import { isKey, useKeys } from "../bound-keys.js";
import { ChatMark } from "../help/ChatMark.js";
import { isMac, modKey, typing } from "../keys.js";
import type { SubagentSlot } from "../session/types.js";
import { uncoverChat } from "../window/maximize.js";
import { AgentList, agentTree, type Waits } from "./AgentList.js";
import { AgentsContext, agentsAtWork, agentTitle, type SessionAgents, taskOf, useNow } from "./agents.js";
import { ReplyMarkdown } from "./Markdown.js";
import { commentPreview } from "./markdown-profiles.js";
import { OPEN_SUBAGENTS } from "./open-subagents.js";
import { Mark } from "./Receipt.js";
import { timeOf } from "./turn.js";
import "./subagents.css";

/** How near its end, in px, the log counts as at its end, so it keeps following new steps. */
const END_SLACK = 48;

const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** `Explore · working for 34s · 12 tools · 18k tokens`, with `background` when it runs beside the turn. */
export function agentStats(s: SubagentInfo, now: number): string {
  const how = { running: "working for", completed: "done in", failed: "failed after", stopped: "stopped after" };
  const parts = [`${how[s.status]} ${timeOf(s, now)}`];
  if (s.agentType) parts.unshift(s.agentType);
  if (s.background) parts.push("background");
  if (s.toolUses) parts.push(`${s.toolUses} tool${s.toolUses === 1 ? "" : "s"}`);
  if (s.tokens) parts.push(`${tokens(s.tokens)} tokens`);
  return parts.join(" · ");
}

/** A step as one line, for its quote. */
const stepLine = (step: SubagentStep) =>
  step.kind === "text" ? commentPreview(step.text) : `${step.name} · ${step.detail}`;

/** A step, which a click quotes in the note; its button is the keyboard's way to the same. */
function Step(props: { step: SubagentStep; quoted: boolean; onQuote: () => void }) {
  const { step, quoted, onQuote } = props;
  // A letter in the note draws every step again, and there can be hundreds.
  const line = useMemo(() => stepLine(step), [step]);
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents: the button in it takes the keys.
    <div
      className="kd-agent-step"
      data-quoted={quoted || undefined}
      onClick={(e) => {
        // A code block's dialog and menu are inside the step for React, and not on the page.
        if (!(e.target instanceof Element && e.currentTarget.contains(e.target))) return;
        // A link opens, and marking text to copy it ends in a click too.
        if (!e.target.closest("a, button, summary") && getSelection()?.isCollapsed !== false) onQuote();
      }}
    >
      {step.kind === "text" ? (
        <div className="kd-agent-text">
          <ReplyMarkdown source={step.text} />
        </div>
      ) : (
        <div className="kd-tool" data-status={step.status === "error" ? "error" : undefined}>
          {step.status === "running" && <Mark status="running" />}
          <span className="kd-tool-text">{line}</span>
        </div>
      )}
      <button
        type="button"
        className="kd-agent-quote"
        aria-label={`Quote ${line}`}
        aria-pressed={quoted}
        onClick={onQuote}
      >
        {quoted ? "quoted" : "quote"}
      </button>
    </div>
  );
}

/** A note to Claude about an agent, not sent yet, and the numbers of the steps it quotes. */
type Draft = { text: string; quotes: number[] };
const NO_DRAFT: Draft = { text: "", quotes: [] };

/** The note to Claude about one agent, under the steps it quotes. ⌘↵ sends. */
function Note(props: {
  text: string;
  quotes: { n: number; line: string }[];
  disabled: boolean;
  onText: (text: string) => void;
  onSend: () => void;
}) {
  const { text, quotes, disabled, onText } = props;
  const send = () => {
    if (text.trim() && !disabled) props.onSend();
  };
  return (
    <div className="kd-agent-note">
      {quotes.length > 0 && (
        <ul className="kd-agent-quotes" aria-label="Quoted in the note">
          {quotes.map(({ n, line }) => (
            <li key={n}>
              “<span>{line}</span>”
            </li>
          ))}
        </ul>
      )}
      <textarea
        className="kd-sheet-message"
        aria-label="Note to Claude about this agent"
        placeholder="Tell Claude about this agent"
        value={text}
        rows={2}
        disabled={disabled}
        onChange={(e) => onText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
      />
      <div className="kd-agent-note-foot">
        <span>Click a step to quote it</span>
        <Button variant="primary" kbd={modKey(isMac(), "↵")} disabled={disabled || !text.trim()} onClick={send}>
          Send to Claude
        </Button>
      </div>
    </div>
  );
}

/** One agent's work: its prompt, steps, result and the note box. It follows new steps while scrolled to the end. */
function AgentLog(props: {
  agent: SubagentInfo;
  slot: SubagentSlot;
  now: number;
  draft: Draft;
  onDraft: (draft: Draft) => void;
}) {
  const { agent, slot, now, draft, onDraft } = props;
  const { quotes } = draft;
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step or the end moves the log, if it was at its end.
  useEffect(() => {
    const el = log.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [agent.steps.length, agent.status]);
  return (
    <section className="kd-agent" aria-label={agentTitle(agent)}>
      <header>
        <h2 className="kd-agent-title">
          {taskOf(agent)}
          <ChatMark part="chat.subagents" />
        </h2>
        <p className="kd-agent-meta">{agentStats(agent, now)}</p>
      </header>
      <div
        ref={log}
        className="kd-agent-log"
        onScroll={(e) => {
          const el = e.currentTarget;
          atEnd.current = el.scrollHeight - el.scrollTop - el.clientHeight < END_SLACK;
        }}
      >
        {agent.prompt && (
          <details className="kd-agent-prompt" open={agent.status !== "running"}>
            <summary>What Claude asked it</summary>
            <ReplyMarkdown source={agent.prompt} />
          </details>
        )}
        {agent.droppedSteps > 0 && <p className="kd-agent-meta">{agent.droppedSteps} earlier steps are not kept.</p>}
        {agent.steps.map((st, i) => {
          const n = agent.droppedSteps + i;
          return (
            <Step
              key={st.kind === "tool" ? st.id : `t${n}`}
              step={st}
              quoted={quotes.includes(n)}
              onQuote={() =>
                onDraft({ ...draft, quotes: quotes.includes(n) ? quotes.filter((x) => x !== n) : [...quotes, n] })
              }
            />
          );
        })}
        {agent.status !== "running" && (agent.result || agent.summary) && (
          <div className="kd-agent-result">
            <h3 className="kd-agent-found">{agent.status === "completed" ? "What it found" : "How it ended"}</h3>
            <ReplyMarkdown source={agent.result ?? agent.summary ?? ""} />
          </div>
        )}
      </div>
      <Note
        text={draft.text}
        quotes={quotes.flatMap((n) => {
          const step = agent.steps[n - agent.droppedSteps];
          return step ? [{ n, line: stepLine(step) }] : [];
        })}
        disabled={!slot.stop}
        onText={(text) => onDraft({ ...draft, text })}
        onSend={() => {
          slot.note(agent.id, draft.text, quotes);
          onDraft({ ...draft, text: "" });
        }}
      />
    </section>
  );
}

/** How many wait, work and have ended, those there are of each. */
function countOf(list: readonly SubagentInfo[], waits: Waits): string {
  const waiting = list.filter((s) => waits.has(s.id)).length;
  const working = agentsAtWork(list.filter((s) => !waits.has(s.id)));
  const parts: [number, string][] = [
    [waiting, waiting === 1 ? "waits" : "wait"],
    [working, working === 1 ? "works" : "work"],
    [list.length - waiting - working, "ended"],
  ];
  return parts.flatMap(([n, word]) => (n > 0 ? [`${n} ${word}`] : [])).join(" · ");
}

/** Whether no other key is held, so ⌘⌫ and ⌘↵ stay the window's. */
const bare = (e: KeyboardEvent) => !(e.metaKey || e.ctrlKey || e.altKey || e.shiftKey);

/** Whether a key is still the pane's: a menu of a row is inside the pane for React, and not on the page. */
const ownKey = (e: KeyboardEvent) =>
  !(e.defaultPrevented || e.nativeEvent.isComposing) && e.currentTarget.contains(e.target as Node);

/** The pane beside the chat: every agent of the session, or the one that was opened. */
function Pane(props: {
  slot: SubagentSlot;
  waits: Waits;
  /** The one card the chat shows, which Review goes to. */
  front: Card | undefined;
  drafts: Record<string, Draft>;
  onDraft: (id: string, draft: Draft) => void;
  /** Stops every running agent; undefined when none runs or the session can't take it. */
  onStopAll: (() => void) | undefined;
  onReview: () => void;
  onAsk: () => void;
}) {
  const { slot, waits, front, drafts, onReview, onAsk } = props;
  const { list, shown, show } = slot;
  const chips = useKeys();
  const pane = useRef<HTMLElement>(null);
  const now = useNow(list.some((s) => s.status === "running"));
  const agent = list.find((s) => s.id === shown?.id);
  const left = useRef<string | null>(null);
  // Each time it is asked for, so its keys work at once; back among all, the row of the agent that was open.
  useEffect(() => {
    const row = shown?.id === null && left.current;
    const at = row && pane.current?.querySelector<HTMLElement>(`[data-agent="${CSS.escape(row)}"]`);
    (at || pane.current)?.focus({ preventScroll: !at });
    left.current = shown?.id ?? null;
  }, [shown]);
  // The button goes with the agent it stopped, and the focus with the button, which would leave the pane's keys dead.
  const keep = () => pane.current?.focus({ preventScroll: true });
  const stop =
    slot.stop &&
    ((id: string) => {
      slot.stop?.(id);
      keep();
    });
  const onStopAll =
    props.onStopAll &&
    (() => {
      props.onStopAll?.();
      keep();
    });
  const close = () => show(null);
  const back = () => show({ id: null });
  // Another card's answer isn't given from here: a click on Review must not end on a card that asks something else.
  const asks = (agent ? [agent] : list).some((s) => front && waits.get(s.id) === front);
  const enter = asks ? onReview : list.length === 0 ? onAsk : undefined;
  // Taken also when the last has just ended: on the window the same key may stop Claude's whole turn.
  const stopKey = list.length > 0 ? () => onStopAll?.() : undefined;
  const onKey = (e: KeyboardEvent<HTMLElement>) => {
    if (!ownKey(e)) return;
    const act = isKey(e.nativeEvent, "subagents.stop")
      ? stopKey
      : bare(e) &&
        {
          Escape: close,
          Backspace: agent && !typing(e.target) ? back : undefined,
          // On a button it is that button's.
          Enter: e.target === e.currentTarget ? enter : undefined,
        }[e.key];
    if (!act) return;
    e.preventDefault();
    e.stopPropagation();
    act();
  };
  const closeButton = (
    <Button variant="quiet" kbd="Esc" onClick={close}>
      Close
    </Button>
  );
  return (
    <section ref={pane} className="kd-agents" aria-label="Subagents" tabIndex={-1} onKeyDown={onKey}>
      {agent ? (
        <>
          <div className="kd-agents-head">
            <Button variant="quiet" kbd="⌫" onClick={back}>
              ‹ All {list.length}
            </Button>
            <span className="kd-agents-gap" />
            {asks ? (
              <Button variant="secondary" kbd="↵" onClick={onReview}>
                Review
              </Button>
            ) : (
              stop &&
              agent.status === "running" && (
                <Button variant="secondary" onClick={() => stop(agent.id)}>
                  Stop
                </Button>
              )
            )}
            {closeButton}
          </div>
          <AgentLog
            key={agent.id}
            agent={agent}
            slot={slot}
            now={now}
            draft={drafts[agent.id] ?? NO_DRAFT}
            onDraft={(d) => props.onDraft(agent.id, d)}
          />
        </>
      ) : (
        <>
          <div className="kd-agents-head">
            <h2 className="kd-agents-title">
              Subagents
              <ChatMark part="chat.subagents" />
            </h2>
            <span className="kd-agent-meta">{countOf(list, waits)}</span>
            <span className="kd-agents-gap" />
            {onStopAll && (
              <Button variant="quiet" kbd={chips("subagents.stop")} onClick={onStopAll}>
                Stop all
              </Button>
            )}
            {closeButton}
          </div>
          {list.length === 0 ? (
            <div className="kd-empty">
              <EmptyPicture scene="agents" />
              <p className="kd-empty-text">
                <b>No subagents in this session.</b>
                <br />
                Claude starts one when a part of the work can go on by itself.
              </p>
              <Button variant="secondary" kbd="↵" onClick={onAsk}>
                Ask Claude to use some
              </Button>
            </div>
          ) : (
            <AgentList
              nodes={agentTree(list, waits)}
              waits={waits}
              front={front}
              now={now}
              stop={stop}
              onOpen={(id) => show({ id })}
              onReview={onReview}
            />
          )}
        </>
      )}
    </section>
  );
}

/** The card each agent waits on; of several the oldest, which the chat shows first and a Map would drop. */
const waitsOf = (cards: readonly Card[]): Waits =>
  new Map([...cards].reverse().flatMap((c) => ("agent" in c && c.agent ? [[c.agent, c]] : [])));

/**
 * The pane, and the session's agents for the rows of the receipts in `children`, which open it. Its key opens it too, but
 * only from the session shown, since every session's view stays mounted behind it. In the pane, Stop all's key stops
 * every running agent. An agent's card waits in the chat and in Needs you like any other; here it counts as waiting. One that runs
 * without a row, such as one another agent started, is counted over the message box.
 */
export function Subagents(props: {
  slot: SubagentSlot;
  cards: readonly Card[];
  /** The calls in the chat that asked a subagent, which have a row. */
  calls: ReadonlySet<string>;
  /** Puts the words that ask for subagents in the message box, for the user to finish. */
  onAsk: () => void;
  children?: ReactNode;
}) {
  const { slot, cards, calls } = props;
  const chips = useKeys();
  const { list, stop, show, noteSent } = slot;
  // Kept while the pane is closed, and while the user looks at other agents.
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  // The agent whose note from here is on its way: a surface's section sends notes too, and they take no quotes from here.
  const sending = useRef<string | null>(null);
  useEffect(() => {
    if (!noteSent || noteSent.id !== sending.current) return;
    sending.current = null;
    setDrafts((all) => ({ ...all, [noteSent.id]: { ...(all[noteSent.id] ?? NO_DRAFT), quotes: [] } }));
  }, [noteSent]);
  const root = useRef<HTMLDivElement>(null);
  const running = list.filter((s) => s.status === "running");
  const rest = running.filter((s) => s.toolUseId === null || !calls.has(s.toolUseId));
  const newest = rest.at(-1);
  const agents = useMemo<SessionAgents>(
    () => ({ list, stop, asking: waitsOf(cards), open: (id) => show({ id }) }),
    [list, stop, cards, show],
  );
  const stopAll =
    stop && running.length > 0
      ? () => {
          for (const s of running) stop(s.id);
        }
      : undefined;
  useEffect(() => {
    // A pane beside the shown session (WS3) is quiet, not hidden: its keys are the shown session's.
    const shown = () => root.current?.closest("[hidden], [data-quiet]") === null;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.defaultPrevented || !isKey(e, "session.subagents") || !shown() || sheetOpen()) return;
      e.preventDefault();
      show({ id: null });
    };
    const onLeader = () => shown() && show({ id: null });
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SUBAGENTS, onLeader);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SUBAGENTS, onLeader);
    };
  }, [show]);
  const review = () => {
    uncoverChat();
    root.current?.closest(".kd-column")?.querySelector<HTMLElement>(".kd-band")?.focus();
  };
  return (
    <>
      <AgentsContext.Provider value={agents}>{props.children}</AgentsContext.Provider>
      <div ref={root} className="kd-agents-slot">
        {newest && (
          <div className="kd-agents-rest">
            {rest.some((s) => agents.asking.has(s.id)) ? (
              <StatusRing state="waiting" size={12} />
            ) : (
              <Mark status="running" />
            )}
            <span>
              {rest.length === 1 ? "1 more subagent running" : `${rest.length} more subagents running`}
              {rest.some((s) => agents.asking.has(s.id)) && ", waiting for you"}
            </span>
            <Button variant="quiet" kbd={chips("session.subagents")} onClick={() => agents.open(newest.id)}>
              Subagents
            </Button>
          </div>
        )}
        {slot.shown &&
          slot.pane(
            <Pane
              slot={{
                ...slot,
                note: (id, text, quotes) => {
                  sending.current = id;
                  slot.note(id, text, quotes);
                },
              }}
              waits={agents.asking}
              front={cards[0]}
              drafts={drafts}
              onDraft={(id, draft) => setDrafts((all) => ({ ...all, [id]: draft }))}
              onStopAll={stopAll}
              onReview={review}
              onAsk={() => {
                uncoverChat();
                props.onAsk();
              }}
            />,
          )}
      </div>
    </>
  );
}
