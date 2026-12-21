// The subagents bar and panel (plan M2 SM4, docs/design/README.md "Subagents"): what each agent Claude started is
// doing, from the session's own reports, with Stop and a note to Claude about one agent.

import type { Card, SubagentInfo, SubagentStep } from "@moonvane/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useEffect, useRef, useState } from "react";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { ContextMenu, type MenuAction } from "../../ui/components/Menu.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, windowKey } from "../keys.js";
import type { SubagentSlot } from "../session/types.js";
import { elapsed } from "./ChatLog.js";
import { ReplyMarkdown } from "./Markdown.js";
import "./subagents.css";

const mac = navigator.userAgent.includes("Macintosh");

/** Re-renders every second while `on`, for the times. */
function useNow(on: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!on) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [on]);
  return now;
}

/** How near its end, in px, the log counts as at its end, so it keeps following new steps. */
const END_SLACK = 48;

const tokens = (n: number) => (n >= 1000 ? `${(n / 1000).toFixed(n >= 10_000 ? 0 : 1)}k` : String(n));

/** `Explore · Find the auth code`, or just the description. */
export const agentTitle = (s: SubagentInfo) => [s.agentType, s.description].filter(Boolean).join(" · ") || "Subagent";

const STATUS: Record<SubagentInfo["status"], { word: string; ring: RingState }> = {
  running: { word: "Running", ring: "working" },
  completed: { word: "Done", ring: "done" },
  failed: { word: "Failed", ring: "idle" },
  stopped: { word: "Stopped", ring: "idle" },
};

/** `Running · 34s · 12 tools · 18k tokens`, with `background` when it runs beside the turn. */
export function agentStats(s: SubagentInfo, now: number): string {
  const parts = [STATUS[s.status].word];
  if (s.background) parts.push("background");
  parts.push(elapsed(Math.max(0, Math.floor(((s.endedAt ?? now) - s.startedAt) / 1000))));
  if (s.toolUses) parts.push(`${s.toolUses} tool${s.toolUses === 1 ? "" : "s"}`);
  if (s.tokens) parts.push(`${tokens(s.tokens)} tokens`);
  return parts.join(" · ");
}

/** The latest tool call, as `Read · src/app.ts`. */
function lastTool(s: SubagentInfo): string | null {
  const step = s.steps.findLast((st) => st.kind === "tool");
  return step?.kind === "tool" ? `${step.name} · ${step.detail}` : null;
}

/** The right-click menu of board B2 for an agent: Open, as its click does, and Stop where it runs and can be stopped. */
function agentMenu(s: SubagentInfo, open: MenuAction, stop: ((id: string) => void) | undefined): MenuAction[][] {
  return [[open, ...(stop && s.status === "running" ? [{ label: "Stop", onSelect: () => stop(s.id) }] : [])]];
}

/** The strip above the message box while agents run: how many, the newest and its tool now. */
function Bar(props: {
  running: SubagentInfo[];
  /** How many cards agents asked are waiting for the user. */
  waiting: number;
  onOpen: (id: string) => void;
  onStop?: (id: string) => void;
}) {
  const { running, waiting, onOpen, onStop } = props;
  const now = useNow(true);
  const newest = running.at(-1);
  if (!newest) return null;
  const tool = lastTool(newest);
  return (
    <ContextMenu
      className="kd-agents-bar"
      top={{ kind: "none", label: agentTitle(newest) }}
      groups={agentMenu(
        newest,
        { label: "Open", keys: modKey(mac, "A", true), onSelect: () => onOpen(newest.id) },
        onStop,
      )}
    >
      <button type="button" className="kd-agents-open" onClick={() => onOpen(newest.id)}>
        <StatusRing state={waiting > 0 ? "waiting" : "working"} size={12} />
        <span className="kd-agents-count">
          {running.length === 1 ? "1 agent running" : `${running.length} agents running`}
          {waiting > 0 && ` · ${waiting} waiting`}
        </span>
        <span className="kd-agents-now">
          {agentTitle(newest)}
          {tool && ` · ${tool}`}
        </span>
        <span className="kd-agents-time">{elapsed(Math.max(0, Math.floor((now - newest.startedAt) / 1000)))}</span>
        <Kbd keys={modKey(mac, "A", true)} />
      </button>
      {onStop && (
        <Button variant="quiet" aria-label={`Stop ${agentTitle(newest)}`} onClick={() => onStop(newest.id)}>
          Stop
        </Button>
      )}
    </ContextMenu>
  );
}

function Step(props: { step: SubagentStep; pinned: boolean; onPin: () => void }) {
  const { step, pinned, onPin } = props;
  return (
    <div className="kd-agent-step" data-pinned={pinned || undefined}>
      {step.kind === "text" ? (
        <div className="kd-agent-text">
          <ReplyMarkdown source={step.text} />
        </div>
      ) : (
        <div className="kd-tool" data-status={step.status === "error" ? "error" : undefined}>
          <span className="kd-tool-text">
            {step.name} · {step.detail}
          </span>
        </div>
      )}
      <Button variant="quiet" aria-pressed={pinned} onClick={onPin}>
        {pinned ? "Pinned" : "Pin"}
      </Button>
    </div>
  );
}

/** The note to Claude about one agent, with the steps pinned to quote. ⌘↵ sends. */
function Note(props: { agent: SubagentInfo; pins: number; disabled: boolean; onSend: (text: string) => void }) {
  const { agent, pins, disabled, onSend } = props;
  const [text, setText] = useState("");
  // biome-ignore lint/correctness/useExhaustiveDependencies: another agent starts with an empty note.
  useEffect(() => setText(""), [agent.id]);
  const send = () => {
    if (!text.trim() || disabled) return;
    onSend(text);
    setText("");
  };
  return (
    <div className="kd-agent-note">
      <textarea
        className="kd-sheet-message"
        aria-label="Note to Claude about this agent"
        placeholder={`Tell Claude about ${agentTitle(agent)}`}
        value={text}
        rows={2}
        disabled={disabled}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || !(e.metaKey || e.ctrlKey) || e.nativeEvent.isComposing) return;
          e.preventDefault();
          send();
        }}
      />
      <div className="kd-agent-note-foot">
        <span>{pins ? `${pins} pinned step${pins === 1 ? "" : "s"} go with it` : "Pin steps to quote them"}</span>
        <Button variant="primary" kbd={modKey(mac, "↵")} disabled={disabled || !text.trim()} onClick={send}>
          Send to Claude
        </Button>
      </div>
    </div>
  );
}

/** Steps pinned to quote in a note, by agent: kept while the user looks at other agents. */
type Pins = Record<string, number[]>;

/** One agent's work: its prompt, steps, result and the note box. It follows new steps while scrolled to the end. */
function AgentLog(props: {
  agent: SubagentInfo;
  slot: SubagentSlot;
  now: number;
  pins: number[];
  onPin: (n: number) => void;
}) {
  const { agent, slot, now, pins, onPin } = props;
  const { stop, note } = slot;
  const log = useRef<HTMLDivElement>(null);
  const atEnd = useRef(true);
  // biome-ignore lint/correctness/useExhaustiveDependencies: a new step or the end moves the log, if it was at its end.
  useEffect(() => {
    const el = log.current;
    if (el && atEnd.current) el.scrollTop = el.scrollHeight;
  }, [agent.steps.length, agent.status]);
  return (
    <section className="kd-agent" aria-label={agentTitle(agent)}>
      <header className="kd-agent-head">
        <div>
          <h3 className="kd-agent-title">{agentTitle(agent)}</h3>
          <p className="kd-agent-meta">{agentStats(agent, now)}</p>
        </div>
        {stop && agent.status === "running" && (
          <Button variant="secondary" onClick={() => stop(agent.id)}>
            Stop
          </Button>
        )}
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
          <details className="kd-agent-prompt">
            <summary>Prompt</summary>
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
              pinned={pins.includes(n)}
              onPin={() => onPin(n)}
            />
          );
        })}
        {agent.status !== "running" && (agent.result || agent.summary) && (
          <div className="kd-agent-result">
            <p className="kd-sheet-label">{agent.result ? "Result" : "Summary"}</p>
            <ReplyMarkdown source={agent.result ?? agent.summary ?? ""} />
          </div>
        )}
      </div>
      <Note agent={agent} pins={pins.length} disabled={!stop} onSend={(text) => note(agent.id, text, pins)} />
    </section>
  );
}

/** Every agent of the session, newest first, beside the chosen one's work. */
function Panel(props: {
  slot: SubagentSlot;
  /** The agents with a card waiting for the user. */
  asking: ReadonlySet<string>;
  selected: string | null;
  onSelect: (id: string) => void;
  /** Stops every running agent; undefined when none runs or the session can't take it. */
  onStopAll: (() => void) | undefined;
  onClose: () => void;
}) {
  const { slot, asking, selected, onSelect, onStopAll, onClose } = props;
  const list = slot.list;
  const now = useNow(list.some((s) => s.status === "running"));
  const current = list.find((s) => s.id === selected) ?? list.at(-1);
  const shown = current?.id;
  // Opened on no agent in particular, it stays on the first it shows: a newer one must not take a note being written.
  useEffect(() => {
    if (shown && shown !== selected) onSelect(shown);
  }, [shown, selected, onSelect]);
  const [pins, setPins] = useState<Pins>({});
  const sent = slot.noteSent;
  useEffect(() => {
    if (sent) setPins((p) => ({ ...p, [sent.id]: [] }));
  }, [sent]);
  const pin = (id: string) => (n: number) =>
    setPins((p) => {
      const list = p[id] ?? [];
      return { ...p, [id]: list.includes(n) ? list.filter((x) => x !== n) : [...list, n] };
    });
  return slot.overlay(
    <Dialog open onOpenChange={(next) => !next && onClose()}>
      <DialogBackdrop className="kd-scrim" />
      <DialogContent
        className="kd-sheet kd-agents"
        aria-label="Subagents"
        onKeyDown={(e) => {
          // Stopped here: on the window, the session view takes ⌘. as "stop Claude's whole turn".
          if (windowKey(e.nativeEvent, mac) !== "." || !onStopAll) return;
          e.preventDefault();
          e.stopPropagation();
          onStopAll();
        }}
      >
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Subagents</h2>
          {onStopAll && (
            <Button variant="secondary" kbd={modKey(mac, ".")} onClick={onStopAll}>
              Stop all
            </Button>
          )}
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-agents-body">
          <nav className="kd-agents-list" aria-label="Agents">
            {list.length === 0 && <p className="kd-agent-meta">No agents in this session yet.</p>}
            {[...list].reverse().map((s) => (
              <ContextMenu
                key={s.id}
                className="kd-agents-menu"
                top={{ kind: "none", label: agentTitle(s) }}
                groups={agentMenu(s, { label: "Open", onSelect: () => onSelect(s.id) }, slot.stop)}
              >
                <button
                  type="button"
                  className="kd-agents-item"
                  aria-current={s.id === current?.id || undefined}
                  onClick={() => onSelect(s.id)}
                >
                  <StatusRing state={asking.has(s.id) ? "waiting" : STATUS[s.status].ring} size={12} />
                  <span className="kd-agents-item-text">
                    <span className="kd-agents-item-name">{agentTitle(s)}</span>
                    <span className="kd-agent-meta">
                      {asking.has(s.id) ? `Waiting for you · ${agentStats(s, now)}` : agentStats(s, now)}
                    </span>
                  </span>
                </button>
              </ContextMenu>
            ))}
          </nav>
          {current ? (
            <AgentLog
              key={current.id}
              agent={current}
              slot={slot}
              now={now}
              pins={pins[current.id] ?? []}
              onPin={pin(current.id)}
            />
          ) : (
            <p className="kd-agent-meta">Agents Claude starts show here.</p>
          )}
        </div>
      </DialogContent>
    </Dialog>,
  );
}

/** Space a, the leader's Subagents, asks the shown session's panel to open as ⇧⌘A does (decision 0016). */
export const OPEN_SUBAGENTS = "kd-open-subagents";

/**
 * The bar while agents run, and the panel it opens; ⇧⌘A opens the panel, but only from the session shown, since every
 * session's view stays mounted behind it. In the panel, ⌘. stops every running agent. An agent's card waits in the chat and
 * in Needs you like any other; here it counts as waiting.
 */
export function Subagents({ slot, cards }: { slot: SubagentSlot; cards: readonly Card[] }) {
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const running = slot.list.filter((s) => s.status === "running");
  const asking = new Set(cards.flatMap((c) => ("agent" in c && c.agent ? [c.agent] : [])));
  const { stop } = slot;
  const stopAll =
    stop && running.length > 0
      ? () => {
          for (const s of running) stop(s.id);
        }
      : undefined;
  useEffect(() => {
    // A pane beside the shown session (WS3) is quiet, not hidden: its keys are the shown session's.
    const shown = () => root.current?.closest("[hidden], [data-quiet]") === null;
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "⇧a" || !shown()) return;
      e.preventDefault();
      setOpen({ id: null });
    };
    const onLeader = () => shown() && setOpen({ id: null });
    window.addEventListener("keydown", onKey);
    window.addEventListener(OPEN_SUBAGENTS, onLeader);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener(OPEN_SUBAGENTS, onLeader);
    };
  }, []);
  return (
    <div ref={root} className="kd-agents-slot">
      <Bar
        running={running}
        waiting={running.filter((s) => asking.has(s.id)).length}
        onOpen={(id) => setOpen({ id })}
        {...(stop ? { onStop: stop } : {})}
      />
      {open && (
        <Panel
          slot={slot}
          asking={asking}
          selected={open.id}
          onSelect={(id) => setOpen({ id })}
          onStopAll={stopAll}
          onClose={() => setOpen(null)}
        />
      )}
    </div>
  );
}
