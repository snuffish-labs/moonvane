// The Plan pane beside the session's chat (HO2b, board I-Plan): the plan's phases as rows, read from its file, with this
// session's phase marked and what comes next.

import { type CSSProperties, useLayoutEffect, useRef } from "react";
import type { PlanView } from "../../main/plans/plans.js";
import { Button } from "../../ui/components/Button.js";
import { Divider } from "../../ui/components/Divider.js";
import { ContextMenu } from "../../ui/components/Menu.js";
import { StatusRing } from "../../ui/components/StatusRing.js";
import { useKeys } from "../bound-keys.js";
import { Findable } from "../find/Findable.js";
import { type PanelRange, usePanelSize, useWidth } from "../panel-size.js";
import { MaximizeIcon } from "../window/MaximizeIcon.js";
import { useCoversChat } from "../window/maximize.js";

/**
 * What a phase's row says under its name: how it stands, then the tokens its session holds, or used when it wrote its
 * handoff. The first phase not done after this session's is Next, else the first one left before it.
 */
function stateOf(plan: PlanView, phase: PlanView["phases"][number], held: number | null): string {
  const { number, done } = phase;
  const current = number === plan.current;
  const handoff = plan.handoffs.find((h) => h.number === number);
  const left = plan.phases.filter((p) => !p.done && p.number !== plan.current);
  const next = left.find((p) => p.number > plan.current) ?? left[0];
  const tokens = current ? held : (handoff?.tokens ?? null);
  const state = () => {
    if (done) return "Done";
    if (current && (!handoff || handoff.midPhase)) return "Under way";
    if (handoff) return "Handed off";
    return next === phase ? "Next" : "Not started";
  };
  return tokens === null ? state() : `${state()} · ${Math.round(tokens / 1000)}k tokens`;
}

/**
 * The pane's width in pixels beside what else is in `room` (DESIGN.md › Divider): the chat keeps 280, and a workspace
 * `split` in panes, whose chats share what is left, 45%.
 */
function planRange(room: number, split: boolean): PanelRange {
  if (room === 0) return { usual: 640, min: 420, max: 640 };
  return { usual: Math.min(640, room * 0.55), min: 420, max: split ? room * 0.55 : room - 280 };
}

/**
 * The pane: its header counts the phases done and has the stage's own Hide and Maximize; under it the plan file, and
 * rows that follow it as it changes. The strip names the plan. `tokens` is this session's context, from the strip's
 * meter; a handoff's link opens it in the handoff sheet.
 */
export function PlanPane(props: {
  plan: PlanView;
  tokens: number | null;
  /** Whether the pane fills the session, over the chat (TL14), and what its Maximize or Restore does. */
  maximized: boolean;
  onMaximize: () => void;
  /** The workspace beside it is laid out in panes. */
  split: boolean;
  onHide: () => void;
  onOpenHandoff: (file: string) => void;
  /** While the start stands over the session's view, the pane lies under its scrim and takes no clicks or focus. */
  covered: boolean;
}) {
  const { plan, tokens, maximized, onMaximize } = props;
  const chips = useKeys();
  const pane = useRef<HTMLElement>(null);
  useCoversChat(maximized, pane, onMaximize);
  const beside = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    beside.current = pane.current?.parentElement ?? null;
  }, []);
  const width = usePanelSize("plan", planRange(useWidth(beside), props.split));
  const done = plan.phases.filter((p) => p.done).length;
  return (
    // Named apart from the strip, which is the Plan region too.
    <section
      ref={pane}
      className="kd-plan-pane"
      aria-label="Plan pane"
      tabIndex={-1}
      data-maximized={maximized || undefined}
      inert={props.covered}
      data-covered={props.covered || undefined}
      style={{ "--plan-width": `${width.value}px` } as CSSProperties}
    >
      {!maximized && <Divider {...width} className="kd-plan-divider" what="plan" dir="row" side="after" step={16} />}
      <Findable>
        <header className="kd-plan-pane-head">
          <h2 className="kd-plan-pane-title">Plan</h2>
          <span className="kd-plan-pane-sub">
            {done} of {plan.phases.length} done
          </span>
          <span className="kd-plan-pane-gap" />
          <Button variant="quiet" onClick={props.onHide}>
            Hide plan
          </Button>
          <Button variant="quiet" kbd={chips("session.maximize")} onClick={onMaximize}>
            <MaximizeIcon maximized={maximized} />
            {maximized ? "Restore" : "Maximize"}
          </Button>
        </header>
        <div className="kd-plan-pane-body">
          <p className="kd-plan-pane-file">{plan.file}</p>
          <ol className="kd-plan-rows">
            {plan.phases.map((p) => {
              const handoff = plan.handoffs.find((h) => h.number === p.number);
              const handoffLabel = handoff?.midPhase ? "Mid-phase handoff" : `Handoff ${p.number} → ${p.number + 1}`;
              const body = (
                <>
                  <StatusRing state={p.done ? "done" : "idle"} size={14} />
                  <span className="kd-plan-row-text">
                    <span className="kd-plan-row-name">
                      <span className="kd-plan-row-number">{p.number}</span>
                      {p.name}
                    </span>
                    <span className="kd-plan-row-state">
                      {stateOf(plan, p, tokens)}
                      {handoff && (
                        <button
                          type="button"
                          className="kd-plan-row-handoff"
                          onClick={() => props.onOpenHandoff(handoff.file)}
                        >
                          {handoffLabel}
                        </button>
                      )}
                    </span>
                  </span>
                </>
              );
              return (
                <li
                  key={p.number}
                  className="kd-plan-row"
                  aria-current={p.number === plan.current ? "step" : undefined}
                >
                  {handoff ? (
                    <ContextMenu
                      className="kd-plan-menu"
                      top={{ kind: "none", label: handoffLabel }}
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
      </Findable>
    </section>
  );
}
