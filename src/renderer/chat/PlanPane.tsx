// The Plan pane beside the session's chat (board I · 1 A phase ends, plan HO2b): the plan's phases as rows, read from
// its file, with this session's phase marked and what comes next.

import type { PlanView } from "../../plans.js";
import { Button } from "../../ui/components/Button.js";
import { StatusRing } from "../../ui/components/StatusRing.js";

/** "612k tokens", as the strip's meter writes them. */
const tokensOf = (tokens: number) => `${Math.round(tokens / 1000)}k tokens`;

/**
 * What a phase's row says under its name: this session's phase with what its context holds, the first phase not done
 * after it as Next, and the rest as done or not started.
 */
function stateOf(plan: PlanView, number: number, done: boolean, tokens: number | null): string {
  if (number === plan.current) return tokens === null ? `Session ${number}` : `Session ${number} · ${tokensOf(tokens)}`;
  if (done) return "Done";
  const next = plan.phases.find((p) => p.number > plan.current && !p.done);
  return next?.number === number ? "Next" : "Not started";
}

/**
 * The pane: its header names the plan and how many phases it has, with Screens (back to vc's stage) and Review; the
 * rows follow the plan file as it changes. `tokens` is this session's context, from the strip's meter.
 */
export function PlanPane(props: {
  plan: PlanView;
  tokens: number | null;
  onScreens: () => void;
  onReview: () => void;
}) {
  const { plan, tokens } = props;
  const phases = `${plan.phases.length} ${plan.phases.length === 1 ? "phase" : "phases"}`;
  return (
    // Named apart from the strip, which is the Plan region too.
    <section className="kd-plan-pane" aria-label="Plan pane">
      <header className="kd-plan-pane-head">
        <h2 className="kd-plan-pane-title">Plan</h2>
        <span className="kd-plan-pane-sub">{plan.title ? `${plan.title} · ${phases}` : phases}</span>
        <span className="kd-plan-pane-gap" />
        <Button variant="quiet" onClick={props.onScreens}>
          Screens
        </Button>
        <Button variant="quiet" onClick={props.onReview}>
          Review
        </Button>
      </header>
      <div className="kd-plan-pane-body">
        <p className="kd-plan-pane-note">
          Read from the headings and checkboxes in <code>{plan.file}</code>. Each phase runs in its own session; a
          handoff joins them.
        </p>
        <ol className="kd-plan-rows">
          {plan.phases.map((p) => (
            <li key={p.number} className="kd-plan-row" aria-current={p.number === plan.current ? "step" : undefined}>
              <StatusRing state={p.done ? "done" : "idle"} size={14} />
              <span className="kd-plan-row-text">
                <span className="kd-plan-row-name">
                  {/* The ring is decorative, and this session's row says its session, not that it is done. */}
                  {p.done && p.number === plan.current && <span className="kd-sr-only">Done: </span>}
                  <span className="kd-plan-row-number">{p.number}</span>
                  {p.name}
                </span>
                <span className="kd-plan-row-state">{stateOf(plan, p.number, p.done, tokens)}</span>
              </span>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
