// The subagents bar and panel (plan M2 SM4, docs/design/README.md "Subagents"): what each agent Claude started is
// doing, from the session's own reports, with Stop and a note to Claude about one agent.

import type { SubagentInfo, SubagentStep } from "@kladler/core/protocol";
import { Dialog, DialogBackdrop, DialogContent } from "@ui-sdk/react/dialog";
import { useEffect, useRef, useState } from "react";
import type { SubagentSlot } from "visual-companion/session-view";
import { Button } from "../../ui/components/Button.js";
import { Kbd } from "../../ui/components/Kbd.js";
import { type RingState, StatusRing } from "../../ui/components/StatusRing.js";
import { modKey, windowKey } from "../keys.js";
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

/** The strip above the message box while agents run: how many, the newest and its tool now. */
function Bar(props: { running: SubagentInfo[]; onOpen: (id: string) => void; onStop?: (id: string) => void }) {
  const { running, onOpen, onStop } = props;
  const now = useNow(true);
  const newest = running.at(-1);
  if (!newest) return null;
  const tool = lastTool(newest);
  return (
    <div className="kd-agents-bar">
      <button type="button" className="kd-agents-open" onClick={() => onOpen(newest.id)}>
        <StatusRing state="working" size={12} />
        <span className="kd-agents-count">
          {running.length === 1 ? "1 agent running" : `${running.length} agents running`}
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
    </div>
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
  selected: string | null;
  onSelect: (id: string) => void;
  onClose: () => void;
}) {
  const { slot, selected, onSelect, onClose } = props;
  const list = slot.list;
  const now = useNow(list.some((s) => s.status === "running"));
  const current = list.find((s) => s.id === selected) ?? list.at(-1);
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
      <DialogContent className="kd-sheet kd-agents" aria-label="Subagents">
        <header className="kd-sheet-bar">
          <h2 className="kd-sheet-title">Subagents</h2>
          <Button variant="quiet" kbd="Esc" onClick={onClose}>
            Close
          </Button>
        </header>
        <div className="kd-agents-body">
          <nav className="kd-agents-list" aria-label="Agents">
            {list.length === 0 && <p className="kd-agent-meta">No agents in this session yet.</p>}
            {[...list].reverse().map((s) => (
              <button
                key={s.id}
                type="button"
                className="kd-agents-item"
                aria-current={s.id === current?.id || undefined}
                onClick={() => onSelect(s.id)}
              >
                <StatusRing state={STATUS[s.status].ring} size={12} />
                <span className="kd-agents-item-text">
                  <span className="kd-agents-item-name">{agentTitle(s)}</span>
                  <span className="kd-agent-meta">{agentStats(s, now)}</span>
                </span>
              </button>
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

/**
 * The bar while agents run, and the panel it opens; ⇧⌘A opens the panel too, but only from the session shown, since
 * every session's view stays mounted behind it.
 */
export function Subagents({ slot }: { slot: SubagentSlot }) {
  const [open, setOpen] = useState<{ id: string | null } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (windowKey(e, mac) !== "⇧a" || root.current?.closest("[hidden]") !== null) return;
      e.preventDefault();
      setOpen({ id: null });
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
  return (
    <div ref={root} className="kd-agents-slot">
      <Bar
        running={slot.list.filter((s) => s.status === "running")}
        onOpen={(id) => setOpen({ id })}
        {...(slot.stop ? { onStop: slot.stop } : {})}
      />
      {open && (
        <Panel slot={slot} selected={open.id} onSelect={(id) => setOpen({ id })} onClose={() => setOpen(null)} />
      )}
    </div>
  );
}
