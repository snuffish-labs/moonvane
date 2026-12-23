// The Plan pane beside the session's chat (board I · 1 A phase ends, plan HO2b): the plan's phases as rows, read from
// its file, with this session's phase marked and what comes next.

import { type CSSProperties, useLayoutEffect, useRef } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { type PanelRange, usePanelSize, useWidth } from "../panel-size.js";
import { MaximizeIcon } from "../window/MaximizeIcon.js";
import { useCoversChat } from "../window/maximize.js";

/** "612k tokens", as the strip's meter writes them. */
const tokensOf = (tokens: number) => `${Math.round(tokens / 1000)}k tokens`;

const sessionOf = (number: number, tokens: number | null) =>
  tokens === null ? `Session ${number}` : `Session ${number} · ${tokensOf(tokens)}`;

/**
 * What a phase's row says under its name: this session's phase with what its context holds, an earlier one that wrote
 * a handoff with what it used then, the first phase not done after this one as Next, and the rest as done or not
 * started.
 */
function stateOf(plan: PlanView, number: number, done: boolean, tokens: number | null): string {
  if (number === plan.current) return sessionOf(number, tokens);
  const handoff = plan.handoffs.find((h) => h.number === number);
  if (handoff) return sessionOf(number, handoff.tokens);
  if (done) return "Done";
  const next = plan.phases.find((p) => p.number > plan.current && !p.done);
  return next?.number === number ? "Next" : "Not started";
}

/** A phase's handoff as a link that opens it; this session's phase says when it has none yet. */
function HandoffLine(props: {
  plan: PlanView;
  number: number;
  handoff: PlanView["handoffs"][number] | undefined;
  onOpen: (file: string) => void;
}) {
  const { plan, number, handoff } = props;
  if (handoff)
    return (
      <button type="button" className="kd-plan-row-handoff" onClick={() => props.onOpen(handoff.file)}>
        Handoff {number} → {number + 1}
      </button>
    );
  return number === plan.current ? <span className="kd-plan-row-note">Handoff not written yet</span> : null;
}

/**
 * The pane's width in pixels beside what else is in `room` (DESIGN.md › Divider): the chat keeps 280, and a workspace
 * `split` in panes, whose chats share what is left, 45%.
 */
function planRange(room: number | null, split: boolean): PanelRange {
  if (room === null) return { usual: 640, min: 420, max: 640 };
  return { usual: Math.min(640, room * 0.55), min: 420, max: split ? room * 0.55 : room - 280 };
}

/**
 * The pane: its header names the plan and how many phases it has, with Screens (back to vc's stage) and Review; the
 * rows follow the plan file as it changes. `tokens` is this session's context, from the strip's meter; a handoff's
 * link opens it in the handoff sheet.
 */
export function PlanPane(props: {
  plan: PlanView;
  tokens: number | null;
  /** Whether the pane fills the session, over the chat (TL14), and what its Maximize or Restore does. */
  maximized: boolean;
  onMaximize: () => void;
  /** The workspace beside it is laid out in panes. */
  split: boolean;
  onScreens: () => void;
  onReview: () => void;
  onOpenHandoff: (file: string) => void;
  /** While the session starts, the pane lies under the starting state's scrim and takes no clicks or focus. */
  starting: boolean;
}) {
  const { plan, tokens, maximized, onMaximize } = props;
  const pane = useRef<HTMLElement>(null);
  useCoversChat(maximized, pane, onMaximize);
  const beside = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    beside.current = pane.current?.parentElement ?? null;
  }, []);
  const width = usePanelSize("plan", planRange(useWidth(beside), props.split));
  const phases = `${plan.phases.length} ${plan.phases.length === 1 ? "phase" : "phases"}`;
  const named = plan.title ? `${plan.title} · ${phases}` : phases;
  return (
    // Named apart from the strip, which is the Plan region too.
    <section
      ref={pane}
      className="kd-plan-pane"
      aria-label="Plan pane"
      tabIndex={-1}
      data-maximized={maximized || undefined}
      inert={props.starting}
      style={{ "--plan-width": `${width.value}px` } as CSSProperties}
    >
      {!maximized && <Divider {...width} className="kd-plan-divider" what="plan" dir="row" side="after" step={16} />}
      <header className="kd-plan-pane-head">
        <h2 className="kd-plan-pane-title">Plan</h2>
        <span className="kd-plan-pane-sub" title={named}>
          {named}
        </span>
        <span className="kd-plan-pane-gap" />
        <Button variant="quiet" onClick={props.onScreens}>
          Screens
        </Button>
        <Button variant="quiet" onClick={props.onReview}>
          Review
        </Button>
        <Button variant="quiet" {...(maximized ? { kbd: "Esc" } : {})} onClick={onMaximize}>
          <MaximizeIcon maximized={maximized} />
          {maximized ? "Restore" : "Maximize"}
        </Button>
      </header>
      <div className="kd-plan-pane-body">
        <p className="kd-plan-pane-note">
          Read from the headings and checkboxes in <code>{plan.file}</code>. Each phase runs in its own session; a
          handoff joins them.
        </p>
        <ol className="kd-plan-rows">
          {plan.phases.map((p) => {
            const handoff = plan.handoffs.find((h) => h.number === p.number);
            const body = (
              <>
                <StatusRing state={p.done ? "done" : "idle"} size={14} />
                <span className="kd-plan-row-text">
                  <span className="kd-plan-row-name">
                    {/* The ring is decorative, and this session's row says its session, not that it is done. */}
                    {p.done && p.number === plan.current && <span className="kd-sr-only">Done: </span>}
                    <span className="kd-plan-row-number">{p.number}</span>
                    {p.name}
                  </span>
                  <span className="kd-plan-row-state">{stateOf(plan, p.number, p.done, tokens)}</span>
                  <HandoffLine plan={plan} number={p.number} handoff={handoff} onOpen={props.onOpenHandoff} />
                </span>
              </>
            );
            return (
              <li key={p.number} className="kd-plan-row" aria-current={p.number === plan.current ? "step" : undefined}>
                {handoff ? (
                  <ContextMenu
                    className="kd-plan-menu"
                    top={{ kind: "none", label: `Handoff ${p.number} → ${p.number + 1}` }}
                    groups={[[{ label: "Open handoff", onSelect: () => props.onOpenHandoff(handoff.file) }]]}
                  >
                    {body}
                  </ContextMenu>
                ) : (
                  <div className="kd-plan-menu">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
